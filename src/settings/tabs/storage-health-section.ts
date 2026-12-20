/** Settings → Storage report of the storage health check (#318). */
import { Notice, Setting, type App } from "obsidian";
import {
  createCleanupRows,
  type StorageCleanupApi,
} from "./storage-cleanup-section";
import {
  hasMismatch,
  type StorageHealthReport,
  type StorageHealthResult,
} from "../../services/storage-health-check";

export interface StorageHealthPlugin {
  app?: App;
  storageCleanup?: StorageCleanupApi;
  checkStorageHealth(): Promise<StorageHealthResult>;
}

const ORPHAN_NOTE =
  "These don't affect loading. Don't delete them while another device is still syncing.";
const MISSING_NOTE =
  "Use Repair/rebuild storage under Storage actions to rewrite shards for feeds with articles loaded on this device.";
const SYNC_NOTE = "This check can't tell whether remote sync has finished.";

interface ReportGroup {
  title: string;
  note?: string;
  lines: string[];
}

function count(value: number, one: string, many: string): string {
  return `${value} ${value === 1 ? one : many}`;
}

function summarize(report: StorageHealthReport): string {
  const counts = [
    `${report.matched.length} matched`,
    `${report.missing.length} missing`,
    count(report.orphans.length, "possible orphan", "possible orphans"),
    count(report.other.length, "other file", "other files"),
  ].join(", ");
  const time = new Date(report.checkedAt).toLocaleTimeString();
  const folder = report.folderMissing
    ? ` The shard folder ${report.folder} is missing.`
    : "";
  return `${counts}. Checked at ${time}.${folder}${
    hasMismatch(report) ? ` ${SYNC_NOTE}` : ""
  }`;
}

function reportGroups(report: StorageHealthReport): ReportGroup[] {
  const groups: ReportGroup[] = [
    { title: "Matched", lines: report.matched },
    {
      title: "Missing shards",
      note: MISSING_NOTE,
      lines: report.missing.map(
        (shard) => `${shard.feedName}: ${shard.path || "no shard file name"}`,
      ),
    },
    {
      title: "Possible orphan shards",
      note: ORPHAN_NOTE,
      lines: report.orphans,
    },
    { title: "Other unrecognized files", lines: report.other },
  ];
  return groups.filter((group) => group.lines.length > 0);
}

function reportText(report: StorageHealthReport): string {
  return [
    "RSS Dashboard storage health report (includes feed names and file paths)",
    `Folder: ${report.folder}`,
    summarize(report),
    ...reportGroups(report).flatMap((group) => [
      "",
      `${group.title} (${group.lines.length})`,
      ...group.lines,
    ]),
  ].join("\n");
}

export function renderStorageHealthSection(
  containerEl: HTMLElement,
  plugin: StorageHealthPlugin,
): void {
  const setting = new Setting(containerEl).setName("Storage health check");
  const detailsEl = containerEl.createDiv("rss-dashboard-storage-health");
  let latest: StorageHealthReport | null = null;
  let running = false;
  let copyButton: HTMLButtonElement | null = null;
  const cleanupRows = createCleanupRows(detailsEl, plugin, () => run());

  const run = async (): Promise<void> => {
    if (running) return;
    running = true;
    latest = null;
    if (copyButton) copyButton.disabled = true;
    setting.setDesc("Checking shard files…");
    detailsEl.empty();
    const result = await plugin.checkStorageHealth();
    running = false;
    if (result.kind === "unavailable") {
      setting.setDesc(`Check unavailable: ${result.reason}`);
      return;
    }
    latest = result;
    if (copyButton) copyButton.disabled = false;
    setting.setDesc(summarize(result));
    for (const group of reportGroups(result)) {
      const groupEl = detailsEl.createEl("details");
      groupEl.createEl("summary", {
        text: `${group.title} (${group.lines.length})`,
      });
      if (group.note) {
        groupEl.createEl("p", { text: group.note });
      }
      const listEl = groupEl.createEl("ul");
      for (const line of group.lines) {
        listEl.createEl("li", { text: line });
      }
    }
    await cleanupRows.render(result);
  };

  const copy = async (): Promise<void> => {
    if (!latest) return;
    try {
      await navigator.clipboard.writeText(reportText(latest));
      new Notice("Report copied. It includes feed names and file paths.");
    } catch {
      new Notice("Could not copy the report.");
    }
  };

  setting.addButton((button) =>
    button.setButtonText("Check now").onClick(() => {
      void run();
    }),
  );
  setting.addButton((button) => {
    button
      .setButtonText("Copy report")
      .setTooltip("Copies feed names and file paths")
      .onClick(() => {
        void copy();
      });
    copyButton = button.buttonEl;
    copyButton.disabled = true;
  });

  void run();
}
