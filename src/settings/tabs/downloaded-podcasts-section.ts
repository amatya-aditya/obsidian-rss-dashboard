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
 *
 * #1915 adds the one thing that turns a download time into a decision: an
 * eligible row carries its expiry countdown beside the title, and a text Keep
 * action sits next to Delete so the listener can exempt a file from automatic
 * deletion (#1912's list stays the only place both are set).
 */
import { Setting, TFolder, setIcon, setTooltip, type App } from "obsidian";
import type { Feed, MediaSettings } from "../../types/types";
import type { PodcastDownloadService } from "../../services/podcast-download-service";
import type { PodcastDownloadRecordStore } from "../../services/podcast-download-records";
import type { PodcastDownloadRetention } from "../../services/podcast-download-retention";
import {
  PODCAST_RETENTION_MAX_DAYS,
  PODCAST_RETENTION_MIN_DAYS,
  parsePodcastRetentionDays,
} from "../../utils/podcast-retention-days";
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

/** The hooks a row's controls carry, in the order focus falls back through. */
const ROW_FOCUS_HOOKS = [
  "data-downloads-path",
  "data-downloads-keep",
  "data-downloads-select",
];

export interface DownloadedPodcastsPlugin {
  app: App;
  settings: { feeds?: Feed[]; media: MediaSettings };
  isReadOnlyStorage?: boolean;
  notifyReadOnlyCommandBlocked?(): void;
  saveSettings?(): Promise<void>;
  podcastDownloadService?: PodcastDownloadService;
  podcastDownloadRecords?: PodcastDownloadRecordStore;
  podcastDownloadRetention?: PodcastDownloadRetention;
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
  /**
   * Which hook the pending row focus belongs to. A row now carries two
   * controls, so a path alone would hand focus back to Delete after a Keep
   * toggle — and a second Enter would then delete the file.
   */
  private pendingFocusHook: string | null = null;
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
      active?.getAttribute("data-downloads-keep") ??
      active?.getAttribute("data-downloads-select") ??
      null;
    const focusHook =
      this.pendingFocusHook ?? this.hookHolding(active, focusPath);
    const focusDirectory =
      this.pendingFocusDirectory ??
      active?.getAttribute("data-downloads-directory") ??
      null;
    this.pendingFocusPath = null;
    this.pendingFocusHook = null;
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

    this.restoreFocus(focusPath, focusHook, focusDirectory);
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
    const title = rowTitle(row);
    const name = element.createDiv({ cls: "rss-dashboard-downloads-name" });
    // The title ellipsizes, so the whole text rides on it as its accessible
    // name and hover tooltip (#1758). It sits on the title span rather than on
    // the cell so the countdown beside it stays announced on its own.
    const nameText = name.createSpan({
      cls: "rss-dashboard-downloads-name-text",
      text: title,
    });
    if (title) setTooltip(nameText, title);
    const countdown = this.plugin.podcastDownloadRetention?.expiryLabel(row);
    if (countdown) {
      // Beside the ellipsizing title, never inside it: the title truncates and
      // the countdown keeps its whole width (#1915).
      name.createSpan({
        cls: "rss-dashboard-downloads-countdown",
        text: countdown,
      });
    }
    element.createDiv({
      cls: "rss-dashboard-downloads-size",
      text: formatSize(row.size),
    });
    this.renderActions(element, row, pending);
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

  private renderActions(
    host: HTMLElement,
    row: PodcastDownloadRow,
    pending: boolean,
  ): void {
    const cell = host.createDiv({ cls: "rss-dashboard-downloads-actions" });
    this.renderKeep(cell, row);
    this.renderAction(cell, row, pending);
  }

  /**
   * Keep exempts a file from automatic deletion only (#1915). It is a text
   * action beside Delete rather than an icon, and it flips back so a mark made
   * by mistake never strands the file.
   */
  private renderKeep(host: HTMLElement, row: PodcastDownloadRow): void {
    const retention = this.plugin.podcastDownloadRetention;
    if (!retention) return;
    const kept = retention.isKept(row.path);
    const button = host.createEl("button", {
      cls: `rss-dashboard-downloads-action rss-dashboard-downloads-keep${kept ? " is-muted" : ""}`,
      text: kept ? "Kept" : "Keep",
      attr: {
        type: "button",
        "aria-label": this.plugin.isReadOnlyStorage
          ? `Podcast retention changes unavailable for ${row.title} while storage is read-only`
          : kept
            ? `Stop keeping ${row.title}`
            : `Keep ${row.title}`,
        "data-downloads-keep": row.path,
      },
    });
    button.disabled = this.plugin.isReadOnlyStorage === true;
    if (this.plugin.isReadOnlyStorage) {
      setTooltip(
        button,
        "Podcast retention changes are unavailable while storage is read-only",
      );
    }
    button.addEventListener("click", () => {
      if (this.plugin.isReadOnlyStorage) {
        this.plugin.notifyReadOnlyCommandBlocked?.();
        return;
      }
      this.pendingFocusPath = row.path;
      this.pendingFocusHook = "data-downloads-keep";
      retention.setKept(row.path, !kept);
      this.render();
    });
  }

  private renderAction(
    host: HTMLElement,
    row: PodcastDownloadRow,
    pending: boolean,
  ): void {
    const action = describePodcastAudioAction(
      pending ? "deletion-pending" : "available",
      this.service.isStorageReadOnly,
    );
    const button = host.createEl("button", {
      cls: `rss-dashboard-downloads-action${action.destructive ? " is-destructive" : ""}`,
      text: action.label,
      attr: {
        type: "button",
        "aria-label": pending
          ? this.service.isStorageReadOnly
            ? `Podcast deletion paused for ${row.title}`
            : `Undo delete of ${row.title}`
          : this.service.isStorageReadOnly
            ? `Podcast audio changes unavailable for ${row.title} while storage is read-only`
            : `Delete ${row.title} audio`,
        "data-downloads-path": row.path,
      },
    });
    button.disabled = this.service.isStorageReadOnly;
    if (this.service.isStorageReadOnly) setTooltip(button, action.title);
    button.addEventListener("click", () => {
      this.pendingFocusPath = row.path;
      this.pendingFocusHook = "data-downloads-path";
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
      attr: {
        type: "button",
        "data-downloads-delete-selected": "",
      },
    });
    clear.disabled = this.service.isStorageReadOnly;
    if (this.service.isStorageReadOnly) {
      setTooltip(
        clear,
        "Podcast deletion is paused while storage is read-only",
      );
    }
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
   * group's checkbox or collapse control by its directory. A row carries two
   * controls, so the hook that held focus is remembered with the path.
   */
  private restoreFocus(
    path: string | null,
    hook: string | null,
    directory: string | null,
  ): void {
    if (path) {
      const target = this.findByAttribute(
        hook ? [hook] : ROW_FOCUS_HOOKS,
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

  /** The row hook on `element` that holds `value`, so focus returns to it. */
  private hookHolding(
    element: Element | null,
    value: string | null,
  ): string | null {
    if (!element || value === null) return null;
    return (
      ROW_FOCUS_HOOKS.find((hook) => element.getAttribute(hook) === value) ??
      null
    );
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
  renderRetentionSettings(folderSection, plugin, () => refreshList());

  const service = plugin.podcastDownloadService;
  if (!service) return INERT_SECTION;

  const listSection = createSettingsGroup(containerEl);
  listSection.addClass("rss-dashboard-downloads-section");
  new Setting(listSection).setName("Downloaded podcasts").setHeading();

  // The note is one surface and one list: the vault statement, what Keep
  // exempts from, and why the sync caveat is true read as the remarks the list
  // below them carries. Keep lives here rather than in a line of its own under
  // the heading because a kept row's countdown goes quiet and nothing else on
  // screen would say why (#1961); it is offered on every row, including while
  // automatic deletion is off, because a mark outlives the toggle (ADR 0050).
  const note = listSection.createDiv({ cls: "rss-dashboard-downloads-note" });
  const remarks = note.createEl("ul", {
    cls: "rss-dashboard-downloads-remarks",
  });
  remarks.createEl("li", {
    cls: "rss-dashboard-downloads-callout",
    text: DOWNLOADED_PODCASTS_CALLOUT,
  });
  const keepRemark = remarks.createEl("li", {
    cls: "rss-dashboard-downloads-keep-help",
  });
  keepRemark.createEl("strong", { text: "Keep" });
  keepRemark.appendText(" exempts an episode from automatic deletion; ");
  keepRemark.createEl("strong", { text: "Delete" });
  keepRemark.appendText(" still removes it.");
  // Why the sync caveat is true, without a plan name or a byte limit in the UI:
  // Obsidian's plans change, so the numbers stay Obsidian's to state.
  const caveat = remarks.createEl("li", {
    cls: "rss-dashboard-downloads-caveat",
  });
  caveat.appendText(
    "Obsidian Sync limits how large a single file can be, so a long episode may stay on this device. See ",
  );
  caveat.createEl("a", {
    text: "Sync plans",
    href: OBSIDIAN_SYNC_PLANS_URL,
    attr: { target: "_blank", rel: "noopener noreferrer" },
  });
  caveat.appendText(".");
  // The tally names what is on disk, which is a fact about the list rather than
  // a rule about it, so it is the list's own line under the note instead of a
  // fourth remark (#1961). It is a status region because it changes on a
  // download, a delete or a folder commit, and nothing else would announce that.
  const statusSlot = listSection.createDiv({
    cls: "rss-dashboard-downloads-status",
    attr: { role: "status" },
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

/**
 * The retention rule's two settings, beneath the folder they apply to (#1915).
 *
 * The toggle is the only way to disable the rule — there is no "0 days" — and
 * the days field is revealed while it is on, which is what keeps a 324px pane
 * short. The field commits on blur or Enter, not per keystroke: an emptied or
 * unreadable entry restores the stored window instead of writing one.
 */
function renderRetentionSettings(
  containerEl: HTMLElement,
  plugin: DownloadedPodcastsPlugin,
  refreshList: () => void,
): void {
  const retention = plugin.podcastDownloadRetention;
  if (!retention) return;

  let daysSetting: Setting | null = null;
  const commit = (): void => {
    // Turning the rule on has to expire what is already old without a restart,
    // and a new window re-letters every countdown in the list below.
    retention.sweep();
    refreshList();
  };

  const readOnly = plugin.isReadOnlyStorage === true;
  const autoDeleteSetting = new Setting(containerEl)
    .setName("Automatically delete downloads")
    .setDesc(
      `Delete podcast audio automatically once it has been on this device longer than the days below. Only audio this device recorded a download for is aged, and an episode you keep is never deleted automatically.${readOnly ? " Unavailable while storage is read-only." : ""}`,
    )
    .addToggle((toggle) =>
      toggle.setValue(retention.enabled).onChange(async (value) => {
        if (readOnly) {
          plugin.notifyReadOnlyCommandBlocked?.();
          toggle.setValue(retention.enabled);
          return;
        }
        plugin.settings.media.podcastDownloadAutoDelete = value;
        await plugin.saveSettings?.();
        if (daysSetting) daysSetting.settingEl.hidden = !value;
        commit();
      }),
    );
  autoDeleteSetting.setDisabled(readOnly);
  const autoDeleteInput =
    autoDeleteSetting.controlEl.querySelector<HTMLInputElement>(
      'input[type="checkbox"]',
    );
  if (autoDeleteInput) autoDeleteInput.disabled = readOnly;

  daysSetting = new Setting(containerEl)
    .setName("Days to keep downloads")
    .setDesc(
      `Audio older than this many days moves to the trash when Obsidian closes. Between 1 and 365 days.${readOnly ? " Unavailable while storage is read-only." : ""}`,
    )
    .addText((text) => {
      text.setValue(String(retention.days));
      text.inputEl.type = "number";
      text.inputEl.min = String(PODCAST_RETENTION_MIN_DAYS);
      text.inputEl.max = String(PODCAST_RETENTION_MAX_DAYS);
      text.onChange(async (value) => {
        if (readOnly) {
          plugin.notifyReadOnlyCommandBlocked?.();
          text.setValue(String(retention.days));
          return;
        }
        const days = parsePodcastRetentionDays(value);
        if (days === null) return;
        plugin.settings.media.podcastDownloadRetentionDays = days;
        await plugin.saveSettings?.();
      });
      text.inputEl.addEventListener("change", () => {
        const days = parsePodcastRetentionDays(text.inputEl.value);
        // A blank or unreadable entry restores the window that is stored.
        text.setValue(String(days ?? retention.days));
        if (days !== null) commit();
      });
    });
  daysSetting.settingEl.addClass("rss-dashboard-downloads-days");
  daysSetting.settingEl.hidden = !retention.enabled;
  daysSetting.setDisabled(readOnly);
}
