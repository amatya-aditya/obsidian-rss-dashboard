/**
 * Draws the native Display page the way Obsidian does: a heading per group, a
 * row per definition, declarative controls bound through the store bindings.
 */
import { Setting } from "obsidian";
import type { SettingDefinitionGroup } from "obsidian";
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
  });
  return page.items as SettingDefinitionGroup[];
}

/** Draws definition groups the way Obsidian does; returns the rows' cleanup. */
export function renderDefinitionGroups(
  containerEl: HTMLElement,
  groups: SettingDefinitionGroup[],
  store: {
    read: (key: string) => unknown;
    write: (key: string, value: unknown) => Promise<boolean>;
  },
  onRefresh: () => void = () => {},
): () => void {
  const cleanups: Array<() => void> = [];
  for (const group of groups) {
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
        if (await store.write(control.key, value)) {
          onRefresh();
        }
      };
      if (control.type === "toggle") {
        setting.addToggle((toggle) =>
          toggle
            .setValue(store.read(control.key) as boolean)
            .setDisabled(disabled)
            .onChange(change),
        );
      } else if (control.type === "dropdown") {
        setting.addDropdown((dropdown) => {
          for (const [value, label] of Object.entries(control.options)) {
            dropdown.addOption(value, label);
          }
          dropdown
            .setValue(store.read(control.key) as string)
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

export function renderDisplayPage(
  containerEl: HTMLElement,
  plugin: unknown,
  onRefresh: () => void = () => {},
): () => void {
  const owner = plugin as DisplaySettingsPagePlugin;
  return renderDefinitionGroups(
    containerEl,
    displayPageGroups(owner, onRefresh),
    {
      read: (key) => readDisplaySettingValue(owner, key),
      write: (key, value) => writeDisplaySettingValue(owner, key, value),
    },
    onRefresh,
  );
}
