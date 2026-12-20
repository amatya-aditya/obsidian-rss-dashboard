/** Draws the native Media page the way Obsidian does. */
import type { SettingDefinitionGroup } from "obsidian";
import {
  createMediaSettingsPage,
  readMediaSettingValue,
  writeMediaSettingValue,
  type MediaSettingsPagePlugin,
} from "../../../src/settings/media-search-definitions";
import { renderDefinitionGroups } from "./render-display-page";

export function mediaPageGroups(
  plugin: MediaSettingsPagePlugin,
): SettingDefinitionGroup[] {
  return createMediaSettingsPage(plugin).items as SettingDefinitionGroup[];
}

export function renderMediaPage(
  containerEl: HTMLElement,
  plugin: unknown,
): () => void {
  const owner = plugin as MediaSettingsPagePlugin;
  let cleanup = (): void => {};
  // Like the tab's update(): a dependent change redraws the whole page.
  const draw = (): void => {
    cleanup();
    containerEl.empty();
    cleanup = renderDefinitionGroups(
      containerEl,
      mediaPageGroups(owner),
      {
        read: (key) => readMediaSettingValue(owner, key),
        write: (key, value) => writeMediaSettingValue(owner, key, value),
      },
      draw,
    );
  };
  draw();
  return () => cleanup();
}
