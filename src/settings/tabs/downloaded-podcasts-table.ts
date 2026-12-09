/**
 * The Downloaded podcasts table in Media settings (#1912).
 *
 * Every render derives its rows from the audio files inside the configured
 * podcast folder (ADR 0048), reuses the episode controls' Delete/Undo actions
 * so both surfaces agree about a file, and shows the device-local download time
 * only as extra information — never as a reason to hide a row.
 */
import { Setting, TFolder, setIcon, type App } from "obsidian";
import type { Feed, MediaSettings } from "../../types/types";
import type { PodcastDownloadService } from "../../services/podcast-download-service";
import type { PodcastDownloadRecordStore } from "../../services/podcast-download-records";
import {
  PODCAST_DOWNLOAD_INITIAL_ROWS,
  buildPodcastDownloadInventory,
  type PodcastDownloadGroup,
  type PodcastDownloadRow,
} from "../../services/podcast-download-inventory";
import { normalizedPodcastAudioFolder } from "../../services/podcast-download-paths";
import { describePodcastAudioAction } from "../../components/podcast-audio-state";
import { createSettingsGroup } from "../settings-layout";
import { settingsUiCompatibility } from "../settings-ui-compat";
import { formatBytes } from "../../utils/format-bytes";

/** The persistent local-storage statement the issue requires under the heading. */
export const DOWNLOADED_PODCASTS_CALLOUT =
  "Downloaded podcast audio is stored in this vault and may not sync to your other devices.";

/** Says what the folder setting means for this table, in the issue's words. */
export const DOWNLOADED_PODCASTS_HELPER =
  "Changing this folder does not move existing downloads. Only audio files inside this folder appear in the table below.";

const EMPTY_FOLDER_TEXT = "No podcast audio in this folder yet.";
const MISSING_FOLDER_TEXT =
  "This folder does not exist yet. A download will create it.";

export interface DownloadedPodcastsPlugin {
  app: App;
  settings: { feeds?: Feed[]; media: MediaSettings };
  podcastDownloadService?: PodcastDownloadService;
  podcastDownloadRecords?: PodcastDownloadRecordStore;
}

export interface DownloadedPodcastsSection {
  /** Re-lists the folder, e.g. after the folder setting was committed. */
  refresh(): void;
  /** Stops following the download service when the tab is torn down. */
  cleanup(): void;
}

function formatSize(bytes: number): string {
  return bytes > 0 ? formatBytes(bytes) : "0 B";
}

function plural(count: number, one: string, many: string): string {
  return count === 1 ? one : many;
}

class DownloadedPodcastsView {
  /** Groups the reader asked to see in full; kept across re-renders. */
  private readonly expanded = new Set<string>();
  private pendingFocusPath: string | null = null;

  constructor(
    private readonly plugin: DownloadedPodcastsPlugin,
    private readonly body: HTMLElement,
    private readonly service: PodcastDownloadService,
  ) {}

  render(): void {
    const active = this.body.ownerDocument.activeElement;
    const focusPath =
      this.pendingFocusPath ??
      active?.getAttribute("data-downloads-path") ??
      null;
    const focusDirectory = active?.getAttribute("data-downloads-directory");
    this.pendingFocusPath = null;
    this.body.empty();

    const folder = this.folder();
    const inventory = this.inventory(folder);

    this.renderStatus(folder, inventory.fileCount, inventory.totalSize);
    if (inventory.fileCount > 0) {
      const table = this.body.createEl("table", {
        cls: "rss-dashboard-downloads-table",
      });
      table.createEl("caption", {
        cls: "rss-dashboard-downloads-caption",
        text: "Downloaded podcast audio in this folder",
      });
      this.renderColumnLabels(table);
      for (const group of inventory.groups) this.renderGroup(table, group);
    }

    this.restoreFocus(focusPath, focusDirectory ?? null);
  }

  private folder(): string {
    return normalizedPodcastAudioFolder(
      this.plugin.settings.media.podcastAudioFolder ?? "",
    );
  }

  private inventory(folder: string) {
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

  private renderStatus(
    folder: string,
    fileCount: number,
    totalSize: number,
  ): void {
    let text: string;
    if (fileCount > 0) {
      text = `${fileCount} ${plural(fileCount, "file", "files")} · ${formatSize(totalSize)} in this folder`;
    } else if (
      this.plugin.app.vault.getAbstractFileByPath(folder) instanceof TFolder
    ) {
      text = EMPTY_FOLDER_TEXT;
    } else {
      text = MISSING_FOLDER_TEXT;
    }
    this.body.createDiv({ cls: "rss-dashboard-downloads-summary", text });
  }

  private renderColumnLabels(table: HTMLTableElement): void {
    const row = table.createEl("thead").createEl("tr");
    for (const label of ["Episode", "Size", "Action"]) {
      row.createEl("th", {
        cls: "rss-dashboard-downloads-column-label",
        attr: { scope: "col" },
        text: label,
      });
    }
  }

  private renderGroup(
    table: HTMLTableElement,
    group: PodcastDownloadGroup,
  ): void {
    const body = table.createEl("tbody", {
      cls: "rss-dashboard-downloads-group",
    });
    const header = body.createEl("tr").createEl("th", {
      cls: "rss-dashboard-downloads-group-header",
      attr: { colspan: "3", scope: "rowgroup" },
    });
    header.createSpan({
      cls: "rss-dashboard-downloads-group-name",
      text: group.label,
    });
    header.createSpan({
      cls: "rss-dashboard-downloads-group-meta",
      text: `${group.fileCount} ${plural(group.fileCount, "episode", "episodes")} · ${formatSize(group.totalSize)}`,
    });

    const expanded = this.expanded.has(group.directory);
    const visible = expanded
      ? group.rows
      : group.rows.slice(0, PODCAST_DOWNLOAD_INITIAL_ROWS);
    for (const row of visible) this.renderRow(body, row);
    if (!expanded && group.rows.length > PODCAST_DOWNLOAD_INITIAL_ROWS) {
      this.renderReveal(body, group);
    }
  }

  private renderRow(
    body: HTMLTableSectionElement,
    row: PodcastDownloadRow,
  ): void {
    const pending = this.service.isPathDeletionPending(row.path);
    const tableRow = body.createEl("tr", {
      cls: `rss-dashboard-downloads-row${pending ? " is-pending" : ""}`,
    });
    tableRow.createEl("th", {
      cls: "rss-dashboard-downloads-title",
      attr: { scope: "row" },
      text: row.title,
    });
    tableRow.createEl("td", {
      cls: "rss-dashboard-downloads-size",
      text: formatSize(row.size),
    });
    this.renderAction(
      tableRow.createEl("td", { cls: "rss-dashboard-downloads-actions" }),
      row,
      pending,
    );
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
      cls: "rss-dashboard-downloads-action",
      attr: {
        type: "button",
        "aria-label": pending
          ? `Undo delete of ${row.title}`
          : `Delete ${row.title} audio`,
        "data-downloads-path": row.path,
      },
    });
    setIcon(button, action.icon);
    button.createSpan({ text: action.label });
    if (action.destructive) {
      button.addClass("is-destructive");
      settingsUiCompatibility.markDestructiveElement(button);
    }

    button.addEventListener("click", () => {
      // The action re-renders the row, so focus has to follow it there.
      this.pendingFocusPath = row.path;
      const changed = pending
        ? this.service.undoDeletePath(row.path)
        : this.service.queueDeletePath(row.path);
      if (!changed) this.render();
    });
  }

  private renderReveal(
    body: HTMLTableSectionElement,
    group: PodcastDownloadGroup,
  ): void {
    const cell = body.createEl("tr").createEl("td", {
      attr: { colspan: "3" },
    });
    const button = cell.createEl("button", {
      cls: "rss-dashboard-downloads-reveal",
      attr: {
        type: "button",
        "data-downloads-directory": group.directory,
      },
    });
    button.setText(`Show all ${group.fileCount} episodes`);
    button.addEventListener("click", () => {
      this.expanded.add(group.directory);
      this.pendingFocusPath =
        group.rows[PODCAST_DOWNLOAD_INITIAL_ROWS]?.path ?? null;
      this.render();
    });
  }

  /**
   * A re-render replaces every node, including whichever one had focus, so each
   * control carries its identity: a row action by file path, a group's reveal
   * control by its directory.
   */
  private restoreFocus(path: string | null, directory: string | null): void {
    if (!path && directory === null) return;
    const attribute = path ? "data-downloads-path" : "data-downloads-directory";
    const target = Array.from(
      this.body.querySelectorAll<HTMLElement>(`[${attribute}]`),
    ).find((candidate) =>
      path
        ? candidate.getAttribute(attribute) === path
        : candidate.getAttribute(attribute) === directory,
    );
    target?.focus({ preventScroll: true });
  }
}

/**
 * Renders the table's heading, statements and rows. Returns null when the
 * plugin has no download service to read, so a stripped-down host renders the
 * rest of the Media tab unchanged.
 */
export function renderDownloadedPodcastsSection(
  containerEl: HTMLElement,
  plugin: DownloadedPodcastsPlugin,
): DownloadedPodcastsSection | null {
  const service = plugin.podcastDownloadService;
  if (!service) return null;

  const group = createSettingsGroup(containerEl);
  new Setting(group).setName("Downloaded podcasts").setHeading();
  group.createDiv({
    cls: "rss-dashboard-downloads-callout",
    text: DOWNLOADED_PODCASTS_CALLOUT,
  });
  group.createDiv({
    cls: "rss-dashboard-downloads-helper",
    text: DOWNLOADED_PODCASTS_HELPER,
  });

  const view = new DownloadedPodcastsView(
    plugin,
    group.createDiv({ cls: "rss-dashboard-downloads" }),
    service,
  );
  const unsubscribe = service.subscribe(() => view.render());
  view.render();

  return {
    refresh: () => view.render(),
    cleanup: () => {
      unsubscribe();
    },
  };
}
