/** Native Tags settings page: every Tags preference, with the tag editor as one searchable row. */
import type {
  SettingDefinition,
  SettingDefinitionGroup,
  SettingDefinitionPage,
} from "obsidian";
import { createRowBuilders } from "./setting-rows";
import {
  createTagDefaultsSession,
  getAutoTagSettings,
  mountApplyDefaults,
  mountAutoTagRow,
  mountDefaultColorRow,
  mountDefaultsPreview,
  mountResetAllTags,
  mountResetTagNames,
  mountTagShape,
  mountTagsEditor,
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
  const session = createTagDefaultsSession(plugin);

  const autoTagging: SettingDefinitionGroup = {
    type: "group",
    heading: "Auto tagging",
    items: [
      ...getAutoTagSettings(plugin).map((config) =>
        custom(config.name, config.description, (setting, disabled) =>
          mountAutoTagRow(setting, context(disabled), config),
        ),
      ),
      unsearchable(
        custom(
          "Reset tag names",
          "Restore all tag names to their out-of-the-box defaults.",
          (setting, disabled) => mountResetTagNames(setting, context(disabled)),
        ),
      ),
    ],
  };

  const shape: SettingDefinitionGroup = {
    type: "group",
    heading: "Tag shape",
    items: [
      custom(
        "Tag shape",
        "Sets the corner shape of every tag chip in the dashboard, reader, tag menus, and podcast views.",
        (setting, disabled) => mountTagShape(setting, context(disabled)),
      ),
    ],
  };

  const defaults: SettingDefinitionGroup = {
    type: "group",
    heading: "Tag appearance defaults",
    items: [
      {
        ...custom("Background", "", (setting, disabled) =>
          mountDefaultColorRow(
            setting,
            context(disabled),
            session,
            "background",
          ),
        ),
        aliases: ["color", "colour"],
      },
      {
        ...custom("Text", "", (setting, disabled) =>
          mountDefaultColorRow(setting, context(disabled), session, "text"),
        ),
        aliases: ["color", "colour"],
      },
      unsearchable(
        custom(
          "Preview",
          "Preview the new defaults here. Nothing changes until you apply.",
          (setting) => mountDefaultsPreview(setting, session),
        ),
      ),
      unsearchable(
        custom(
          "Apply tag defaults",
          "Choose whether existing tags change too, or only new ones.",
          (setting, disabled) =>
            mountApplyDefaults(setting, context(disabled), session),
        ),
      ),
      unsearchable(
        custom(
          "Reset all tags to defaults",
          "Clear every tag's background and text overrides.",
          (setting, disabled) => mountResetAllTags(setting, context(disabled)),
        ),
      ),
    ],
  };

  const editor: SettingDefinitionGroup = {
    type: "group",
    heading: "Tags editor",
    items: [
      {
        ...custom(
          "Tags editor",
          "Add, edit and delete your tags.",
          (setting, disabled) => mountTagsEditor(setting, context(disabled)),
        ),
        aliases: ["label"],
      },
    ],
  };

  return {
    type: "page",
    name: "Tags",
    items: [autoTagging, shape, defaults, editor],
  };
}
