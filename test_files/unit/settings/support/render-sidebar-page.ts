/** Test-only renderer: draws the native Sidebar page as plain rows so tests can exercise its rows. */
import type RssDashboardPlugin from "../../../../main";
import {
  createSidebarSettingsPage,
  readSidebarSettingValue,
  writeSidebarSettingValue,
} from "../../../../src/settings/sidebar-search-definitions";
import {
  moveIconOrder,
  normalizeHexColor,
} from "../../../../src/settings/tabs/sidebar-settings-sections";
import { renderDefinitionGroups } from "../render-display-page";

export { moveIconOrder, normalizeHexColor };

// ── Tab renderer ──────────────────────────────────────────────────────────────

/** Draws the page the way Obsidian does; a dependent change redraws it all. */
export function renderSidebarSettingsTab(
  containerEl: HTMLElement,
  plugin: RssDashboardPlugin,
  onRefresh: () => void,
): void {
  let cleanup = (): void => {};
  const draw = (): void => {
    cleanup();
    containerEl.empty();
    cleanup = renderDefinitionGroups(
      containerEl,
      createSidebarSettingsPage(plugin, () => {
        onRefresh();
        draw();
      }).items as Parameters<typeof renderDefinitionGroups>[1],
      {
        read: (key) => readSidebarSettingValue(plugin, key),
        write: (key, value) => writeSidebarSettingValue(plugin, key, value),
      },
      draw,
    );
  };
  draw();
}
