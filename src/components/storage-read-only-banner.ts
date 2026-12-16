import type { RssDashboardSettings } from "../types/types";
import { describeReadOnlyStorageMode } from "../utils/storage-deprecation-prompt";

/** Persistent actions for Legacy JSON and Shard storage v1 at the 3.0 cutoff. */
export function renderStorageReadOnlyBanner(
  parent: HTMLElement,
  options: {
    isReadOnly: boolean;
    storageMode: RssDashboardSettings["storageMode"];
    onMigrate: () => void;
    onExport: () => void;
  },
): HTMLElement | null {
  if (!options.isReadOnly) return null;
  const banner = parent.createDiv({
    cls: "rss-storage-read-only-banner",
    attr: { role: "region", "aria-label": "Storage read-only actions" },
  });
  banner.createDiv({
    cls: "rss-storage-read-only-message",
    text: `${describeReadOnlyStorageMode(options.storageMode)} is no longer writable in RSS Dashboard 3.0. Articles remain readable; read marks and playback progress are temporary until you migrate or export.`,
  });
  const actions = banner.createDiv({ cls: "rss-storage-read-only-actions" });
  actions
    .createEl("button", { text: "Migrate storage" })
    .addEventListener("click", options.onMigrate);
  actions
    .createEl("button", { text: "Export readable data" })
    .addEventListener("click", options.onExport);
  return banner;
}
