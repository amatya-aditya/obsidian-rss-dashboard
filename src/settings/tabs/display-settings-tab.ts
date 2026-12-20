/**
 * Legacy Display tab. Preferences live on the native Display page
 * (display-search-definitions.ts); this view keeps the Reader section that the
 * Dashboard and Reader shortcuts open, and the two maintenance actions.
 */
import { createSettingsGroup } from "../settings-layout";
import { Setting } from "obsidian";
import RssDashboardPlugin from "../../../main";
import {
  renderClearImageCacheSetting,
  renderReaderSettings,
} from "./display-settings-sections";

// Re-export pure helpers from sidebar-settings-tab for backward compatibility
export { moveIconOrder, normalizeHexColor } from "./sidebar-settings-tab";

// ── Tab renderer ──────────────────────────────────────────────────────────────

/**
 * @param onRefresh  Callback that re-renders the full settings panel.
 *                   Needed so the Display tab can call display() without
 *                   holding a reference to the parent class.
 */
export function renderDisplaySettingsTab(
  containerEl: HTMLElement,
  plugin: RssDashboardPlugin,
  onRefresh: () => void,
  targetSection?: string,
): () => void {
  const persistReaderFormat = async (): Promise<void> => {
    await plugin.saveSettings();
    await plugin.applyReaderFormatToOpenViews();
  };

  new Setting(containerEl).setName("Dashboard").setHeading();

  const disposeClearImageCache = renderClearImageCacheSetting(
    createSettingsGroup(containerEl),
    plugin,
    onRefresh,
  );

  // Read-only storage locks the preferences; clearing the cache changes none.
  const reader = createSettingsGroup(containerEl);
  reader.inert = Boolean(plugin.isStorageWriteBlocked);

  renderReaderSettings(
    reader,
    plugin,
    onRefresh,
    targetSection,
    persistReaderFormat,
  );

  return disposeClearImageCache;
}
