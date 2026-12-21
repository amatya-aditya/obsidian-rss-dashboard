/** Test-only renderer: draws the native Highlights page as plain rows so tests can exercise the word list and add form. */
import { Setting } from "obsidian";
import type { SettingDefinition, SettingDefinitionGroup } from "obsidian";
import type RssDashboardPlugin from "../../../../main";
import {
  createHighlightsSettingsPage,
  readHighlightsSettingValue,
  writeHighlightsSettingValue,
} from "../../../../src/settings/highlights-search-definitions";
import {
  buildDefaultHighlights,
  isHighlightWordDuplicate,
} from "../../../../src/settings/tabs/highlights-settings-sections";

export { buildDefaultHighlights, isHighlightWordDuplicate };

// ── Tab renderer ──────────────────────────────────────────────────────────────

export function renderHighlightsSettingsTab(
  containerEl: HTMLElement,
  plugin: RssDashboardPlugin,
  onRefresh: () => void,
): void {
  const page = createHighlightsSettingsPage(plugin, onRefresh);
  for (const item of page.items ?? []) {
    if (!("items" in item)) continue;
    const group = item as SettingDefinitionGroup;
    new Setting(containerEl).setName(group.heading as string).setHeading();
    for (const row of group.items ?? []) {
      const item = row as SettingDefinition;
      if (!("name" in item)) continue;
      const setting = new Setting(containerEl).setName(item.name);
      if (typeof item.desc === "string") setting.setDesc(item.desc);
      if ("render" in item && item.render) {
        const render = item.render;
        render(setting, {} as Parameters<typeof render>[1]);
      }
      if (!("control" in item) || !item.control) continue;
      const control = item.control;
      if (control.type === "toggle") {
        setting.addToggle((toggle) =>
          toggle
            .setValue(
              readHighlightsSettingValue(plugin, control.key) as boolean,
            )
            .setDisabled(control.disabled === true)
            .onChange((value) =>
              writeHighlightsSettingValue(plugin, control.key, value),
            ),
        );
      }
    }
  }
}
