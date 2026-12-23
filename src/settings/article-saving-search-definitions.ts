/** Native Article saving settings page: every Article saving preference, searchable. */
import { normalizePath } from "obsidian";
import type {
  Setting,
  SettingDefinition,
  SettingDefinitionGroup,
  SettingDefinitionPage,
} from "obsidian";
import { t } from "../i18n";
import { DEFAULT_SETTINGS, type SaveVersion } from "../types/types";
import {
  isSaveVersion,
  resolveSaveVersion,
  SAVE_VERSION_OPTIONS,
} from "../utils/save-version";
import { VaultFolderSuggest } from "../components/folder-suggest";
import { addInputClearButton } from "../utils/input-clear-button";
import { addSettingsSlider } from "./settings-slider";
import {
  createRowBuilders,
  FILES_ARRIVING_REASON,
  READ_ONLY_REASON,
  writeBoundValue,
  type Binding,
  type RowBuilders,
  type SettingsWriteState,
} from "./setting-rows";
import {
  DefaultTemplateControls,
  mountSavedTemplates,
  mountTemplatePrecedenceNote,
  mountTemplateVariables,
  type ArticleSavingPluginLike,
} from "./tabs/article-saving-templates-section";

export type ArticleSavingPagePlugin = ArticleSavingPluginLike &
  SettingsWriteState;

const BINDINGS: Record<string, Binding<ArticleSavingPagePlugin>> = {
  "articleSaving.addSavedTag": {
    read: (plugin) => plugin.settings.articleSaving.addSavedTag,
    write: async (plugin, value) => {
      plugin.settings.articleSaving.addSavedTag = value as boolean;
      await plugin.saveSettings();
    },
  },
  "articleSaving.saveVersion": {
    read: (plugin) => resolveSaveVersion(plugin.settings.articleSaving),
    write: async (plugin, value) => {
      if (!isSaveVersion(value)) return;
      plugin.settings.articleSaving.saveVersion = value;
      await plugin.saveSettings();
    },
  },
};

export function isArticleSavingSettingKey(key: string): boolean {
  return key.startsWith("articleSaving.");
}

export function readArticleSavingSettingValue(
  plugin: ArticleSavingPagePlugin,
  key: string,
): unknown {
  return BINDINGS[key]?.read(plugin);
}

/** Returns true when the change affects how other rows are drawn. */
export function writeArticleSavingSettingValue(
  plugin: ArticleSavingPagePlugin,
  key: string,
  value: unknown,
): Promise<boolean> {
  return writeBoundValue(BINDINGS, plugin, key, value);
}

/** The label of a save version in the Default save version dropdown. */
function saveVersionOptionLabel(version: SaveVersion): string {
  switch (version) {
    case "rss":
      return t("RSS content");
    case "fetched":
      return t("Fetched content");
  }
}

/** A block that is not a preference: left out of Settings search. */
function block(
  name: string,
  mount: (setting: Setting) => void,
): SettingDefinition {
  return { name, searchable: false, render: (setting) => void mount(setting) };
}

function createSavingGroup(
  plugin: ArticleSavingPagePlugin,
  { toggle, dropdown, custom }: RowBuilders,
  refresh: () => void,
): SettingDefinitionGroup {
  return {
    type: "group",
    heading: t("Saving"),
    items: [
      custom(
        t("Save path"),
        t(
          "Default folder to save articles. Leave it blank to save to the vault root.",
        ),
        (setting, disabled) => {
          setting.setClass("rss-dashboard-settings-full-width");
          setting.setClass("rss-dashboard-article-saving-row");
          setting.addText((text) => {
            text
              .setValue(plugin.settings.articleSaving.defaultFolder)
              .setDisabled(disabled)
              .onChange(async (value) => {
                if (plugin.isStorageWriteBlocked) {
                  text.setValue(plugin.settings.articleSaving.defaultFolder);
                  return;
                }
                const normalized = normalizePath(value.trim());
                plugin.settings.articleSaving.defaultFolder =
                  normalized === "/" ? "" : normalized;
                await plugin.saveSettings();
              });
            new VaultFolderSuggest(plugin.app, text.inputEl);
            addInputClearButton(text.inputEl, { label: t("Clear folder") });
          });
        },
      ),
      toggle(
        t("Add saved tag"),
        t("Automatically add the saved tag to saved articles"),
        "articleSaving.addSavedTag",
      ),
      dropdown(
        t("Default save version"),
        t(
          "Choose what {{content}} saves. RSS content is the feed item's content, falling back to the feed description, then the summary. Fetched content is the article page; if fetching fails, the RSS content is saved and marked as a fallback. {{content}} controls placement in the template; {{summary}} keeps its existing output.",
        ),
        "articleSaving.saveVersion",
        Object.fromEntries(
          SAVE_VERSION_OPTIONS.map(({ value }) => [
            value,
            saveVersionOptionLabel(value),
          ]),
        ),
      ),
      custom(
        t("Fetch timeout"),
        t(
          "Timeout in seconds for fetching full article content (prevents hanging)",
        ),
        (setting, disabled) => {
          setting.setClass("rss-dashboard-article-saving-row");
          const defaultTimeout = DEFAULT_SETTINGS.articleSaving.fetchTimeout;
          addSettingsSlider(setting, {
            value: plugin.settings.articleSaving.fetchTimeout || defaultTimeout,
            defaultValue: defaultTimeout,
            min: 5,
            max: 30,
            disabled,
            format: (value) => t("{value} seconds", { value }),
            apply: async (value) => {
              if (plugin.isStorageWriteBlocked) {
                // A page drawn before storage became blocked snaps back.
                refresh();
                return;
              }
              plugin.settings.articleSaving.fetchTimeout = value;
              await plugin.saveSettings();
            },
          });
        },
      ),
    ],
  };
}

function createDefaultTemplateGroup(
  plugin: ArticleSavingPagePlugin,
  { custom }: RowBuilders,
  controls: DefaultTemplateControls,
): SettingDefinitionGroup {
  const blockedReason = !plugin.isStorageWriteBlocked
    ? ""
    : plugin.isReadOnlyStorage
      ? READ_ONLY_REASON
      : FILES_ARRIVING_REASON;
  return {
    type: "group",
    heading: t("Default template"),
    items: [
      block("Template precedence", mountTemplatePrecedenceNote),
      custom(
        t("Default article template"),
        // The hint follows the box; this is the text before the first edit.
        "",
        (setting, disabled) => {
          setting.setClass("rss-dashboard-article-saving-row");
          controls.mountBox(setting, disabled, blockedReason);
        },
      ),
      block("Template actions", (setting) =>
        controls.mountActions(setting, plugin.isStorageWriteBlocked),
      ),
      block("Template variables", mountTemplateVariables),
    ],
  };
}

function createSavedTemplatesGroup(
  plugin: ArticleSavingPagePlugin,
  refresh: () => void,
): SettingDefinitionGroup {
  return {
    type: "group",
    heading: t("Saved templates"),
    items: [
      block("Saved templates", (setting) =>
        mountSavedTemplates(
          setting,
          plugin,
          refresh,
          plugin.isStorageWriteBlocked,
        ),
      ),
    ],
  };
}

export function createArticleSavingSettingsPage(
  plugin: ArticleSavingPagePlugin,
  refresh: () => void = () => {},
): SettingDefinitionPage {
  const rows = createRowBuilders(plugin);
  const controls = new DefaultTemplateControls(plugin, refresh);
  return {
    type: "page",
    name: "Article saving",
    items: [
      createSavingGroup(plugin, rows, refresh),
      createDefaultTemplateGroup(plugin, rows, controls),
      createSavedTemplatesGroup(plugin, refresh),
    ],
  };
}
