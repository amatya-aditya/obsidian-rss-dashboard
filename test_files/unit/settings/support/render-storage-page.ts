/** Test-only renderer: draws the native Storage page as plain rows so tests can exercise them. */
import {
  createStorageSettingsPage,
  type StorageSettingsPagePlugin,
} from "../../../../src/settings/storage-search-definitions";
import { renderDefinitionGroups } from "../render-display-page";

export { getHiddenUserStateHint } from "../../../../src/settings/tabs/storage-settings-sections";

/** Draws the page the way Obsidian does; an action redraws it all. */
export function renderStoragePage(
  containerEl: HTMLElement,
  plugin: StorageSettingsPagePlugin,
): void {
  let cleanup = (): void => {};
  const draw = (): void => {
    cleanup();
    containerEl.empty();
    cleanup = renderDefinitionGroups(
      containerEl,
      createStorageSettingsPage(plugin, draw).items as Parameters<
        typeof renderDefinitionGroups
      >[1],
      { read: () => undefined, write: async () => false },
      draw,
    );
  };
  draw();
}
