/** Native Tags settings page: every Tags preference, with the tag list as one searchable row. */
import type {
  SettingDefinition,
  SettingDefinitionGroup,
  SettingDefinitionPage,
} from "obsidian";
import { createRowBuilders } from "./setting-rows";
import {
  getAutoTagSettings,
  mountAutoTagRow,
  mountDefaultColorRow,
  mountResetTagNames,
  mountTagList,
  mountTagShape,
  mountUseDefaultsEverywhere,
  type TagsRowContext,
  type TagsSettingsPlugin,
} from "./tabs/tags-settings-tab";

/** A row that is on the page but not in Settings search. */
function unsearchable(row: SettingDefinition): SettingDefinition {
  return { ...row, searchable: false };
}

export function createTagsSettingsPage(
  plugin: TagsSettingsPlugin,
  refresh: () => void = () => {},
): SettingDefinitionPage {
  const { custom } = createRowBuilders(plugin);
  const context = (disabled: boolean): TagsRowContext => ({
    plugin,
    refresh,
    disabled,
  });

  const tags: SettingDefinitionGroup = {
    type: "group",
    items: [
      {
        ...custom(
          "Your tags",
          "Select a tag to edit or delete it.",
          (setting, disabled) => mountTagList(setting, context(disabled)),
        ),
        aliases: ["label", "tags editor", "add new tag"],
      },
    ],
  };

  const autoTagging: SettingDefinitionGroup = {
    type: "group",
    heading: "Tag each new article with",
    items: getAutoTagSettings(plugin).map((config) => ({
      ...custom(config.name, config.description, (setting, disabled) =>
        mountAutoTagRow(setting, context(disabled), config),
      ),
      aliases: ["auto tagging", "automatic tag", "default tag"],
    })),
  };

  const look: SettingDefinitionGroup = {
    type: "group",
    heading: "Tag look",
    items: [
      custom("Tag shape", "Applies to every tag.", (setting, disabled) =>
        mountTagShape(setting, context(disabled)),
      ),
      ...(["Background", "Text"] as const).map((name) => ({
        ...custom(name, "The color of new tags.", (setting, disabled) =>
          mountDefaultColorRow(setting, context(disabled), name),
        ),
        aliases: ["color", "colour"],
      })),
      unsearchable(
        custom(
          "Use this look on existing tags too",
          "New colors do not change the tags you already have.",
          (setting, disabled) =>
            mountUseDefaultsEverywhere(setting, context(disabled)),
        ),
      ),
    ],
  };

  const reset: SettingDefinitionGroup = {
    type: "group",
    heading: "Reset",
    items: [
      unsearchable(
        custom(
          "Reset automatic tags",
          "Restore the original tag for each feed type.",
          (setting, disabled) => mountResetTagNames(setting, context(disabled)),
        ),
      ),
    ],
  };

  return {
    type: "page",
    name: "Tags",
    items: [tags, autoTagging, look, reset],
  };
}
