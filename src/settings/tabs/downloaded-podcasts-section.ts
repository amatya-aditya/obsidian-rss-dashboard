/**
 * The podcast downloads area in Media settings (#1912).
 *
 * Two sections sit next to the podcast player: **Podcast downloads**, which
 * owns the folder and says what changing it does, and **Downloaded podcasts**,
 * which lists the audio actually present in that folder on this device. The
 * rows are built like the starred-import preview list — a flat grid per row,
 * a bold group row with its own collapse control, and a checkbox on every row
 * so several files can be cleared at once (ADR 0048).
 *
 * Every render derives the rows from the folder, reuses the episode controls'
 * Delete/Undo lifecycle so both surfaces agree about a file, and shows the
 * device-local download time only as extra information.
 */
import { Setting, TFolder, setIcon, type App } from "obsidian";
import type { Feed, MediaSettings } from "../../types/types";
import type { PodcastDownloadService } from "../../services/podcast-download-service";
import type { PodcastDownloadRecordStore } from "../../services/podcast-download-records";
import {
  PODCAST_DOWNLOAD_INITIAL_ROWS,
  buildPodcastDownloadInventory,
  formatDownloadDate,
  type PodcastDownloadGroup,
  type PodcastDownloadInventory,
  type PodcastDownloadRow,
} from "../../services/podcast-download-inventory";
import { normalizedPodcastAudioFolder } from "../../services/podcast-download-paths";
import { describePodcastAudioAction } from "../../components/podcast-audio-state";
import { createSettingsGroup } from "../settings-layout";
import { formatBytes } from "../../utils/format-bytes";
import { PodcastFolderPickerModal } from "../modals/podcast-folder-picker-modal";
import { ConfirmActionModal } from "../modals/settings-modals";
import { VaultFolderSuggest } from "../../components/folder-suggest";

/** The persistent local-storage statement the issue requires under the heading. */
export const DOWNLOADED_PODCASTS_CALLOUT =
  "Downloaded podcast audio is stored in this vault and may not sync to your other devices.";

/** Explains why a downloaded file may not reach the reader's other devices. */
export const OBSIDIAN_SYNC_PLANS_URL = "https://obsidian.md/help/sync/plans";

/** Says what the folder setting means for the list below it. */
export const DOWNLOADED_PODCASTS_HELPER =
  "Changing this folder does not move existing downloads. Only audio files inside this folder appear in the table below.";

const EMPTY_FOLDER_TEXT = "No podcast audio in this folder yet.";
const MISSING_FOLDER_TEXT =
  "This folder does not exist yet. A download will create it.";

export interface DownloadedPodcastsPlugin {
  app: App;
  settings: { feeds?: Feed[]; media: MediaSettings };
  saveSettings?(): Promise<void>;
  podcastDownloadService?: PodcastDownloadService;
  podcastDownloadRecords?: PodcastDownloadRecordStore;
}

export interface DownloadedPodcastsSection {
  /** Re-lists the folder, e.g. after the folder setting was committed. */
  refresh(): void;
  /** Stops following the download service when the tab is torn down. */
  cleanup(): void;
}

const INERT_SECTION: DownloadedPodcastsSection = {
  refresh: () => {},
  cleanup: () => {},
};

function formatSize(bytes: number): string {
  return bytes > 0 ? formatBytes(bytes) : "0 B";
}

function plural(count: number, one: string, many: string): string {
  return count === 1 ? one : many;
}

/** `Nov 29 — Title` when the episode's day is known, the bare title otherwise. */
function rowTitle(row: PodcastDownloadRow): string {
  const day = formatDownloadDate(row.date);
  return day ? `${day} — ${row.title}` : row.title;
}

class DownloadedPodcastsView {
  /** Groups the reader asked to see past the five-row preview. */
  private readonly expanded = new Set<string>();
  /** Groups the reader collapsed entirely. */
  private readonly collapsed = new Set<string>();
  /** Files ticked for the bulk action, keyed by path. */
  private readonly selected = new Set<string>();
  private readonly sizes = new Map<string, number>();
  private readonly groups = new Map<string, string[]>();
  private pendingFocusPath: string | null = null;
  private pendingFocusDirectory: string | null = null;
  /** Unique ids so a group can be named without an `aria-label` tooltip. */
  private groupSeq = 0;

  constructor(
    private readonly plugin: DownloadedPodcastsPlugin,
    private readonly body: HTMLElement,
    private readonly service: PodcastDownloadService,
    /** Where the folder's status line lives, inside the note above the list. */
    private readonly statusSlot: HTMLElement,
  ) {}

  render(): void {
    const active = this.body.ownerDocument.activeElement;
    const focusPath =
      this.pendingFocusPath ??
      active?.getAttribute("data-downloads-path") ??
      active?.getAttribute("data-downloads-select") ??
      null;
    const focusDirectory =
      this.pendingFocusDirectory ??
      active?.getAttribute("data-downloads-directory") ??
      null;
    this.pendingFocusPath = null;
    this.pendingFocusDirectory = null;
    this.body.empty();
    this.sizes.clear();
    this.groups.clear();
    this.groupSeq = 0;

    const folder = this.folder();
    const inventory = this.inventory(folder);
    this.forgetVanishedSelection(inventory);

    this.renderSummary(folder, inventory);
    if (inventory.fileCount > 0) {
      const list = this.body.createDiv({
        cls: "rss-dashboard-downloads-list",
      });
      for (const group of inventory.groups) this.renderGroup(list, group);
      this.renderSelectionBar();
    }

    this.restoreFocus(focusPath, focusDirectory);
  }

  private folder(): string {
    return normalizedPodcastAudioFolder(
      this.plugin.settings.media.podcastAudioFolder ?? "",
    );
  }

  private inventory(folder: string): PodcastDownloadInventory {
    const records = this.plugin.podcastDownloadRecords;
    return buildPodcastDownloadInventory({
      folder,
      files: this.plugin.app.vault.getFiles().map((file) => ({
        path: file.path,
        size: file.stat?.size ?? 0,
      })),
      episodes: (this.plugin.settings.feeds ?? []).flatMap(
        (feed) => feed.items ?? [],
      ),
      downloadedAt: records
        ? (path: string) => records.getDownloadedAt(path)
        : undefined,
    });
  }

  /** A tick for a file that no longer exists would inflate the bulk action. */
  private forgetVanishedSelection(inventory: PodcastDownloadInventory): void {
    if (this.selected.size === 0) return;
    const present = new Set(
      inventory.groups.flatMap((group) => group.rows.map((row) => row.path)),
    );
    for (const path of [...this.selected]) {
      if (!present.has(path)) this.selected.delete(path);
    }
  }

  private renderSummary(
    folder: string,
    inventory: PodcastDownloadInventory,
  ): void {
    let text: string;
    if (inventory.fileCount > 0) {
      text = `Available on this device · ${inventory.fileCount} ${plural(inventory.fileCount, "episode", "episodes")} · ${formatSize(inventory.totalSize)}`;
    } else if (
      this.plugin.app.vault.getAbstractFileByPath(folder) instanceof TFolder
    ) {
      text = EMPTY_FOLDER_TEXT;
    } else {
      text = MISSING_FOLDER_TEXT;
    }
    this.statusSlot.empty();
    this.statusSlot.createDiv({
      cls: "rss-dashboard-downloads-summary",
      text,
    });
  }

  private renderGroup(list: HTMLElement, group: PodcastDownloadGroup): void {
    // Named through `aria-labelledby`, not `aria-label`: Obsidian draws its own
    // tooltip from an `aria-label`, which would pop "Show, N episodes" over the
    // rows whenever the pointer crossed the group.
    const labelId = `rss-dashboard-downloads-group-${(this.groupSeq += 1)}`;
    const container = list.createDiv({
      cls: "rss-dashboard-downloads-group",
      attr: {
        "data-downloads-group": group.directory,
        role: "group",
        "aria-labelledby": labelId,
      },
    });
    this.groups.set(
      group.directory,
      group.rows.map((row) => row.path),
    );
    for (const row of group.rows) this.sizes.set(row.path, row.size);

    const collapsed = this.collapsed.has(group.directory);
    this.renderGroupRow(container, group, collapsed, labelId);
    if (collapsed) return;

    const expanded = this.expanded.has(group.directory);
    const visible = expanded
      ? group.rows
      : group.rows.slice(0, PODCAST_DOWNLOAD_INITIAL_ROWS);
    for (const row of visible) this.renderEpisodeRow(container, row);
    if (!expanded && group.rows.length > PODCAST_DOWNLOAD_INITIAL_ROWS) {
      this.renderReveal(container, group);
    }
  }

  private renderGroupRow(
    container: HTMLElement,
    group: PodcastDownloadGroup,
    collapsed: boolean,
    labelId: string,
  ): void {
    const row = container.createDiv({
      cls: "rss-dashboard-downloads-row rss-dashboard-downloads-row--group",
    });
    const selection = this.groupSelection(group.directory);
    this.createCheckbox(
      row,
      `Select all ${group.fileCount} ${plural(group.fileCount, "episode", "episodes")} in ${group.label}`,
      { checked: selection.all, indeterminate: selection.some },
      (checked) => this.selectGroup(group.directory, checked),
    );
    row
      .createDiv({
        cls: "rss-dashboard-downloads-name",
      })
      .createSpan({
        cls: "rss-dashboard-downloads-name-text",
        attr: { id: labelId },
        text: group.label,
      });
    row.createDiv({
      cls: "rss-dashboard-downloads-meta",
      text: `${group.fileCount} ${plural(group.fileCount, "episode", "episodes")} · ${formatSize(group.totalSize)}`,
    });

    const toggle = row.createEl("button", {
      cls: "rss-dashboard-downloads-toggle",
      attr: {
        type: "button",
        "data-downloads-directory": group.directory,
        "aria-expanded": String(!collapsed),
        "aria-label": `${collapsed ? "Expand" : "Collapse"} ${group.label}`,
      },
    });
    setIcon(toggle, collapsed ? "chevron-right" : "chevron-down");
    toggle.addEventListener("click", () => {
      this.pendingFocusDirectory = group.directory;
      if (collapsed) this.collapsed.delete(group.directory);
      else this.collapsed.add(group.directory);
      this.render();
    });
  }

  private renderEpisodeRow(
    container: HTMLElement,
    row: PodcastDownloadRow,
  ): void {
    const pending = this.service.isPathDeletionPending(row.path);
    const element = container.createDiv({
      cls: `rss-dashboard-downloads-row rss-dashboard-downloads-row--episode${pending ? " is-pending" : ""}${this.selected.has(row.path) ? " is-selected" : ""}`,
    });
    element.setAttribute("data-downloads-row", row.path);
    this.createCheckbox(
      element,
      `Select ${row.title}`,
      { checked: this.selected.has(row.path) },
      (checked) => this.toggleRowSelection(row.path, checked),
      row.path,
    );
    element.createDiv({ cls: "rss-dashboard-downloads-name" }).createSpan({
      cls: "rss-dashboard-downloads-name-text",
      text: rowTitle(row),
    });
    element.createDiv({
      cls: "rss-dashboard-downloads-size",
      text: formatSize(row.size),
    });
    this.renderAction(element, row, pending);
  }

  private createCheckbox(
    host: HTMLElement,
    label: string,
    state: { checked: boolean; indeterminate?: boolean },
    onChange: (checked: boolean) => void,
    selectKey?: string,
  ): void {
    const checkbox = host.createEl("input", {
      cls: "rss-dashboard-downloads-checkbox",
      attr: selectKey
        ? {
            type: "checkbox",
            "aria-label": label,
            "data-downloads-select": selectKey,
          }
        : { type: "checkbox", "aria-label": label },
    });
    checkbox.checked = state.checked;
    checkbox.indeterminate = Boolean(state.indeterminate) && !state.checked;
    checkbox.addEventListener("change", () => onChange(checkbox.checked));
  }

  private renderAction(
    host: HTMLElement,
    row: PodcastDownloadRow,
    pending: boolean,
  ): void {
    const action = describePodcastAudioAction(
      pending ? "deletion-pending" : "available",
    );
    const button = host.createEl("button", {
      cls: `rss-dashboard-downloads-action${action.destructive ? " is-destructive" : ""}`,
      text: action.label,
      attr: {
        type: "button",
        "aria-label": pending
          ? `Undo delete of ${row.title}`
          : `Delete ${row.title} audio`,
        "data-downloads-path": row.path,
      },
    });
    button.addEventListener("click", () => {
      this.pendingFocusPath = row.path;
      const changed = pending
        ? this.service.undoDeletePath(row.path)
        : this.service.queueDeletePath(row.path);
      if (!changed) this.render();
    });
  }

  private renderReveal(
    container: HTMLElement,
    group: PodcastDownloadGroup,
  ): void {
    const row = container.createDiv({
      cls: "rss-dashboard-downloads-row rss-dashboard-downloads-row--reveal",
    });
    const button = row.createEl("button", {
      cls: "rss-dashboard-downloads-reveal",
      text: `Show all ${group.fileCount} episodes`,
      attr: { type: "button", "data-downloads-directory": group.directory },
    });
    button.addEventListener("click", () => {
      this.expanded.add(group.directory);
      this.pendingFocusPath =
        group.rows[PODCAST_DOWNLOAD_INITIAL_ROWS]?.path ?? null;
      this.render();
    });
  }

  private renderSelectionBar(): void {
    const bar = this.body.createDiv({
      cls: "rss-dashboard-downloads-selection",
    });
    bar.createSpan({ cls: "rss-dashboard-downloads-selection-text" });
    const clear = bar.createEl("button", {
      cls: "rss-dashboard-downloads-action rss-dashboard-downloads-selection-delete",
      text: "Delete selected",
      attr: { type: "button", "data-downloads-delete-selected": "" },
    });
    clear.addEventListener("click", () => {
      void this.deleteSelected();
    });
    this.refreshSelectionState();
  }

  private groupSelection(directory: string): {
    all: boolean;
    some: boolean;
  } {
    const paths = this.groups.get(directory) ?? [];
    const selected = paths.filter((path) => this.selected.has(path)).length;
    return {
      all: paths.length > 0 && selected === paths.length,
      some: selected > 0,
    };
  }

  private toggleRowSelection(path: string, checked: boolean): void {
    if (checked) this.selected.add(path);
    else this.selected.delete(path);
    this.refreshSelectionState();
  }

  private selectGroup(directory: string, checked: boolean): void {
    for (const path of this.groups.get(directory) ?? []) {
      if (checked) this.selected.add(path);
      else this.selected.delete(path);
    }
    this.pendingFocusDirectory = directory;
    this.render();
  }

  /** Repaints the ticks, the group boxes and the bulk bar without a rebuild. */
  private refreshSelectionState(): void {
    for (const element of this.body.querySelectorAll<HTMLElement>(
      "[data-downloads-row]",
    )) {
      const path = element.getAttribute("data-downloads-row") ?? "";
      element.toggleClass("is-selected", this.selected.has(path));
    }
    for (const container of this.body.querySelectorAll<HTMLElement>(
      "[data-downloads-group]",
    )) {
      const directory = container.getAttribute("data-downloads-group") ?? "";
      const checkbox = container.querySelector<HTMLInputElement>(
        ".rss-dashboard-downloads-row--group .rss-dashboard-downloads-checkbox",
      );
      if (!checkbox) continue;
      const selection = this.groupSelection(directory);
      checkbox.checked = selection.all;
      checkbox.indeterminate = selection.some && !selection.all;
    }
    this.updateSelectionBar();
  }

  private updateSelectionBar(): void {
    const bar = this.body.querySelector<HTMLElement>(
      ".rss-dashboard-downloads-selection",
    );
    if (!bar) return;
    const text = bar.querySelector<HTMLElement>(
      ".rss-dashboard-downloads-selection-text",
    );
    let total = 0;
    for (const path of this.selected) total += this.sizes.get(path) ?? 0;
    text?.setText(`${this.selected.size} selected · ${formatSize(total)}`);
    bar.hidden = this.selected.size === 0;
  }

  /**
   * Asks before a selection goes to the trash. The confirmation names how many
   * files and how much space are at stake, and cancelling leaves both the queue
   * and the selection exactly as they were.
   */
  private async deleteSelected(): Promise<void> {
    const paths = [...this.selected];
    if (paths.length === 0) return;
    let totalSize = 0;
    for (const path of paths) totalSize += this.sizes.get(path) ?? 0;

    const confirm = new ConfirmActionModal(this.plugin.app, {
      title: "Delete selected podcast audio?",
      message: `${paths.length} selected ${plural(paths.length, "episode", "episodes")} (${formatSize(totalSize)}) will move to the configured trash when Obsidian closes. Each one can be undone until then.`,
      confirmLabel: "Delete selected",
    });
    confirm.open();
    if (!(await confirm.waitForClose())) return;

    this.selected.clear();
    this.service.queueDeletePaths(paths);
    this.render();
  }

  /**
   * A re-render replaces every node, including whichever one had focus, so each
   * control carries its identity: a row action or checkbox by file path, a
   * group's checkbox or collapse control by its directory.
   */
  private restoreFocus(path: string | null, directory: string | null): void {
    if (path) {
      const target = this.findByAttribute(
        ["data-downloads-path", "data-downloads-select"],
        path,
      );
      if (target) {
        target.focus({ preventScroll: true });
        return;
      }
    }
    if (directory === null) return;
    this.findByAttribute(["data-downloads-directory"], directory)?.focus({
      preventScroll: true,
    });
  }

  private findByAttribute(
    attributes: string[],
    value: string,
  ): HTMLElement | null {
    for (const attribute of attributes) {
      const match = Array.from(
        this.body.querySelectorAll<HTMLElement>(`[${attribute}]`),
      ).find((candidate) => candidate.getAttribute(attribute) === value);
      if (match) return match;
    }
    return null;
  }
}

/**
 * Renders the folder setting and, when the plugin can actually read downloads,
 * the downloaded-podcasts list. The folder field is rendered either way: it
 * configures the feature, so a host without the service still shows it rather
 * than silently losing a setting.
 */
export function renderPodcastDownloadsSettings(
  containerEl: HTMLElement,
  plugin: DownloadedPodcastsPlugin,
): DownloadedPodcastsSection {
  // The folder field is rendered first but refreshes the list rendered after
  // it, so both reach the view through this holder.
  let refreshList: () => void = () => {};

  const folderSection = createSettingsGroup(containerEl);
  new Setting(folderSection).setName("Podcast downloads").setHeading();
  renderFolderSetting(folderSection, plugin, () => refreshList());

  const service = plugin.podcastDownloadService;
  if (!service) return INERT_SECTION;

  const listSection = createSettingsGroup(containerEl);
  listSection.addClass("rss-dashboard-downloads-section");
  new Setting(listSection).setName("Downloaded podcasts").setHeading();

  // The note is one surface: the vault statement and the folder's status read
  // as a single remark above the list, not as two loose paragraphs.
  const note = listSection.createDiv({ cls: "rss-dashboard-downloads-note" });
  note.createDiv({
    cls: "rss-dashboard-downloads-callout",
    text: DOWNLOADED_PODCASTS_CALLOUT,
  });
  // Why the sync caveat is true, without a plan name or a byte limit in the UI:
  // Obsidian's plans change, so the numbers stay Obsidian's to state.
  const caveat = note.createDiv({ cls: "rss-dashboard-downloads-caveat" });
  caveat.appendText(
    "Obsidian Sync limits how large a single file can be, so a long episode may stay on this device. See ",
  );
  caveat.createEl("a", {
    text: "Sync plans",
    href: OBSIDIAN_SYNC_PLANS_URL,
    attr: { target: "_blank", rel: "noopener noreferrer" },
  });
  caveat.appendText(".");
  const statusSlot = note.createDiv({
    cls: "rss-dashboard-downloads-status",
  });

  const view = new DownloadedPodcastsView(
    plugin,
    listSection.createDiv({ cls: "rss-dashboard-downloads" }),
    service,
    statusSlot,
  );
  refreshList = () => view.render();
  const unsubscribe = service.subscribe(() => view.render());
  view.render();

  return {
    refresh: () => view.render(),
    cleanup: () => {
      unsubscribe();
    },
  };
}

function renderFolderSetting(
  containerEl: HTMLElement,
  plugin: DownloadedPodcastsPlugin,
  refreshList: () => void,
): void {
  let input: HTMLInputElement | null = null;
  new Setting(containerEl)
    .setName("Podcast audio folder")
    // A folder path is a free-text field, so the row takes the pane's whole
    // control width and the button wraps beneath it instead of sharing a line
    // that leaves the field its ~166px content width (#1937).
    .setClass("rss-dashboard-settings-full-width")
    .setDesc(DOWNLOADED_PODCASTS_HELPER)
    .addText((text) => {
      text
        .setValue(
          plugin.settings.media.podcastAudioFolder ??
            "RSS Dashboard/Saved podcasts",
        )
        .onChange(async (value) => {
          plugin.settings.media.podcastAudioFolder = value;
          await plugin.saveSettings?.();
        });
      input = text.inputEl;
      new VaultFolderSuggest(plugin.app, text.inputEl);
      // A `change` event is the commit: blur or Enter, never each keystroke,
      // so the list below does not re-read the vault while a path is typed.
      text.inputEl.addEventListener("change", refreshList);
    })
    .addButton((button) =>
      button.setButtonText("Choose folder").onClick(() => {
        new PodcastFolderPickerModal(plugin.app, (folder) => {
          plugin.settings.media.podcastAudioFolder = folder.path;
          if (input) input.value = folder.path;
          void plugin.saveSettings?.();
          refreshList();
        }).open();
      }),
    );
}
