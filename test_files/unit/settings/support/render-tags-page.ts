/** Test-only renderer: draws the native Tags page as plain rows so tests can exercise its rows. */
import type RssDashboardPlugin from "../../../../main";
import { createTagsSettingsPage } from "../../../../src/settings/tags-search-definitions";
import { renderDefinitionGroups } from "../render-display-page";

// ── Tab renderer ──────────────────────────────────────────────────────────────

/** Draws the page the way Obsidian does; a redraw replaces every row. */
export function renderTagsSettingsTab(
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
      createTagsSettingsPage(plugin, () => {
        onRefresh();
        draw();
      }).items as Parameters<typeof renderDefinitionGroups>[1],
      {
        read: () => undefined,
        write: async () => false,
      },
      draw,
    );
  };
  draw();
}
