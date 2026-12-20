/** Draws the native Article saving page the way Obsidian does. */
import type { SettingDefinitionGroup } from "obsidian";
import {
  createArticleSavingSettingsPage,
  readArticleSavingSettingValue,
  writeArticleSavingSettingValue,
  type ArticleSavingPagePlugin,
} from "../../../src/settings/article-saving-search-definitions";
import { renderDefinitionGroups } from "./render-display-page";

export function articleSavingPageGroups(
  plugin: ArticleSavingPagePlugin,
  refresh: () => void = () => {},
): SettingDefinitionGroup[] {
  return createArticleSavingSettingsPage(plugin, refresh)
    .items as SettingDefinitionGroup[];
}

export function renderArticleSavingPage(
  containerEl: HTMLElement,
  plugin: unknown,
  onRefresh: () => void = () => {},
): () => void {
  const owner = plugin as ArticleSavingPagePlugin;
  let cleanup = (): void => {};
  // Like the tab's update(): a dependent change redraws the whole page.
  const draw = (): void => {
    cleanup();
    containerEl.empty();
    cleanup = renderDefinitionGroups(
      containerEl,
      articleSavingPageGroups(owner, () => {
        onRefresh();
        draw();
      }),
      {
        read: (key) => readArticleSavingSettingValue(owner, key),
        write: (key, value) =>
          writeArticleSavingSettingValue(owner, key, value),
      },
      draw,
    );
  };
  draw();
  return () => cleanup();
}
