/** Test-only renderer: draws the native General page as plain rows so tests can exercise them. */
import {
  createGeneralSettingsPage,
  readGeneralSettingValue,
  writeGeneralSettingValue,
  type GeneralSettingsPagePlugin,
} from "../../../../src/settings/general-search-definitions";
import type { GeneralSettingsPlugin } from "../../../../src/settings/tabs/general-settings-plugin";
import { renderDefinitionGroups } from "../render-display-page";
export type { GeneralSettingsPlugin };
export {
  AUTO_DELETE_PRESETS,
  isPresetAutoDeleteDuration,
  isPresetMaxItems,
  MAX_ITEMS_PRESETS,
} from "../../../../src/settings/tabs/general-settings-sections";
export {
  REFRESH_INTERVAL_PRESETS,
  isPresetRefreshInterval,
} from "../../../../src/utils/refresh-intervals";
/** Draws the page the way Obsidian does; a refresh redraws it all. */
export function renderGeneralSettingsTab(
  containerEl: HTMLElement,
  plugin: GeneralSettingsPlugin | GeneralSettingsPagePlugin,
): () => void {
  const pagePlugin = plugin as GeneralSettingsPagePlugin;
  let cleanup = (): void => {};
  const draw = (): void => {
    cleanup();
    containerEl.empty();
    cleanup = renderDefinitionGroups(
      containerEl,
      createGeneralSettingsPage(pagePlugin, draw).items as Parameters<
        typeof renderDefinitionGroups
      >[1],
      {
        read: (key) => readGeneralSettingValue(pagePlugin, key),
        write: (key, value) => writeGeneralSettingValue(pagePlugin, key, value),
      },
      draw,
    );
  };
  draw();
  return () => cleanup();
}
