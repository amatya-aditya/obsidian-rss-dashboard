/**
 * Shown on a device whose pointer names the plugin folder's `data/` folder but
 * finds nothing there. Obsidian Sync carries only the plugin folder's top-level
 * files, so the data stayed on the device that set the vault up (#2034).
 */
export function renderPluginFolderDataMissingBanner(
  parent: HTMLElement,
  options: { isMissing: boolean },
): HTMLElement | null {
  if (!options.isMissing) return null;
  return parent.createDiv({
    cls: "rss-plugin-folder-data-missing-banner",
    text: "This device has no feed data. This vault keeps its data in the plugin folder, which is not synced between devices, so the data stays on the device where it was set up. Nothing is saved here. To use your feeds on this device, set the metadata location and feed storage folder to a vault folder on the first device, in the storage settings.",
    attr: { role: "status" },
  });
}
