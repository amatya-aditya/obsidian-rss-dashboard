/**
 * Draws the native Display page the way Obsidian does: a heading per group, a
 * row per definition, declarative controls bound through the store bindings.
 */
import { Setting } from "obsidian";
import type { SettingDefinitionGroup, SettingDefinitionPage } from "obsidian";
import {
  createDisplaySettingDefinitions,
  readDisplaySettingValue,
  writeDisplaySettingValue,
  type DisplaySettingsPagePlugin,
} from "../../../src/settings/display-search-definitions";

export function displayPageGroups(
  plugin: DisplaySettingsPagePlugin,
  refresh: () => void = () => {},
): SettingDefinitionGroup[] {
  const [page] = createDisplaySettingDefinitions({
    plugin,
    refresh,
    renderLegacySettings: () => {},
  }) as [SettingDefinitionPage];
  return page.items as SettingDefinitionGroup[];
}

export function renderDisplayPage(
  containerEl: HTMLElement,
  plugin: unknown,
  onRefresh: () => void = () => {},
): () => void {
  const owner = plugin as DisplaySettingsPagePlugin;
  const cleanups: Array<() => void> = [];
  for (const group of displayPageGroups(owner, onRefresh)) {
    new Setting(containerEl).setName(group.heading as string).setHeading();
    for (const item of group.items ?? []) {
      if (!("name" in item)) continue;
      const setting = new Setting(containerEl).setName(item.name);
      if (typeof item.desc === "string") setting.setDesc(item.desc);
      if ("render" in item && item.render) {
        const { render } = item;
        const cleanup = render(setting, {} as Parameters<typeof render>[1]);
        if (cleanup) cleanups.push(cleanup);
      }
      if (!("control" in item) || !item.control) continue;
      const control = item.control;
      const disabled = control.disabled === true;
      const change = async (value: unknown): Promise<void> => {
        if (await writeDisplaySettingValue(owner, control.key, value)) {
          onRefresh();
        }
      };
      if (control.type === "toggle") {
        setting.addToggle((toggle) =>
          toggle
            .setValue(readDisplaySettingValue(owner, control.key) as boolean)
            .setDisabled(disabled)
            .onChange(change),
        );
      } else if (control.type === "dropdown") {
        setting.addDropdown((dropdown) => {
          for (const [value, label] of Object.entries(control.options)) {
            dropdown.addOption(value, label);
          }
          dropdown
            .setValue(readDisplaySettingValue(owner, control.key) as string)
            .setDisabled(disabled)
            .onChange(change);
        });
      }
      // Obsidian greys out the whole row along with its control.
      if (disabled) setting.setDisabled(true);
    }
  }
  return () => cleanups.forEach((cleanup) => cleanup());
}
