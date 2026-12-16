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
    text: `${describeReadOnlyStorageMode(options.storageMode)} is read-only in RSS Dashboard 3.0. You can browse articles and play saved audio. Session changes are not saved; migrate to keep working or export the last saved data.`,
  });
  const actions = banner.createDiv({ cls: "rss-storage-read-only-actions" });
  actions
    .createEl("button", { text: "Migrate" })
    .addEventListener("click", options.onMigrate);
  actions
    .createEl("button", { text: "Export" })
    .addEventListener("click", options.onExport);
  return banner;
}
