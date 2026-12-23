/** Native Highlights settings page: persistent highlight preferences, searchable. */
import type {
  Setting,
  SettingDefinition,
  SettingDefinitionGroup,
  SettingDefinitionPage,
} from "obsidian";
import { t } from "../i18n";
import { DEFAULT_SETTINGS } from "../types/types";
import {
  createRowBuilders,
  writeBoundValue,
  type Binding,
  type SettingsWriteState,
} from "./setting-rows";
import {
  buildDefaultHighlights,
  renderHighlightWordList,
  renderNewHighlightWordForm,
  createHighlightViewRefreshers,
} from "./tabs/highlights-settings-sections";
import type { HighlightsSettingsPlugin } from "./tabs/highlights-settings-plugin";

export type HighlightsSettingsPagePlugin = HighlightsSettingsPlugin &
  SettingsWriteState;

type PreferenceKey =
  | "enabled"
  | "highlightInTitles"
  | "highlightInSummaries"
  | "highlightInContent";

function preferenceBinding(
  key: PreferenceKey,
): Binding<HighlightsSettingsPagePlugin> {
  return {
    read: (plugin) =>
      plugin.settings.highlights?.[key] ?? DEFAULT_SETTINGS.highlights[key],
    write: async (plugin, value) => {
      const highlights = (plugin.settings.highlights ??=
        buildDefaultHighlights());
      highlights[key] = value as boolean;
      await plugin.saveSettings();
      await createHighlightViewRefreshers(plugin).rerenderHighlightViews();
    },
  };
}

const BINDINGS: Record<string, Binding<HighlightsSettingsPagePlugin>> = {
  "highlights.enabled": preferenceBinding("enabled"),
  "highlights.highlightInTitles": preferenceBinding("highlightInTitles"),
  "highlights.highlightInSummaries": preferenceBinding("highlightInSummaries"),
  "highlights.highlightInContent": preferenceBinding("highlightInContent"),
};

export function isHighlightsSettingKey(key: string): boolean {
  return key.startsWith("highlights.");
}

export function readHighlightsSettingValue(
  plugin: HighlightsSettingsPagePlugin,
  key: string,
): unknown {
  return BINDINGS[key]?.read(plugin);
}

export function writeHighlightsSettingValue(
  plugin: HighlightsSettingsPagePlugin,
  key: string,
  value: unknown,
): Promise<boolean> {
  return writeBoundValue(BINDINGS, plugin, key, value);
}

function customBlock(
  name: string,
  desc: string,
  rows: ReturnType<typeof createRowBuilders>,
  draw: (containerEl: HTMLElement, disabled: boolean, setting: Setting) => void,
): SettingDefinition {
  const block = rows.custom(name, desc, (setting, disabled) => {
    setting
      .setClass("rss-dashboard-settings-reviewed")
      .setClass("rss-dashboard-settings-custom-block")
      .setDisabled(disabled);
    draw(setting.controlEl, disabled, setting);
  });
  return {
    ...block,
    searchable: false,
  };
}

function createHighlightingGroup(
  rows: ReturnType<typeof createRowBuilders>,
): SettingDefinitionGroup {
  return {
    type: "group",
    heading: t("Highlighting"),
    items: [
      rows.toggle(
        t("Enable word highlighting"),
        t(
          "Highlight specified words in article titles, summaries, and content",
        ),
        "highlights.enabled",
      ),
    ],
  };
}

function createLocationsGroup(
  rows: ReturnType<typeof createRowBuilders>,
): SettingDefinitionGroup {
  return {
    type: "group",
    heading: t("Highlight locations"),
    items: [
      {
        name: "Choose where to apply highlights",
        searchable: false,
        render: (setting) => {
          setting.settingEl.empty();
          setting.settingEl.removeClass("setting-item");
          setting.settingEl.createEl("p", {
            text: t("Choose where to apply highlights:"),
            cls: "rss-dashboard-settings-description",
          });
        },
      },
      rows.toggle(
        t("Highlight in titles"),
        t("Apply highlights to article titles in the list/card view"),
        "highlights.highlightInTitles",
      ),
      rows.toggle(
        t("Highlight in summaries"),
        t("Apply highlights to article summaries in card view and feed view"),
        "highlights.highlightInSummaries",
      ),
      rows.toggle(
        t("Highlight in content"),
        t("Apply highlights to article content in reader view"),
        "highlights.highlightInContent",
      ),
    ],
  };
}

function createWordListGroup(
  plugin: HighlightsSettingsPagePlugin,
  rows: ReturnType<typeof createRowBuilders>,
  refresh: () => void,
): SettingDefinitionGroup {
  return {
    type: "group",
    heading: t("Highlight words"),
    items: [
      customBlock(
        t("Highlight word list"),
        t("Words and phrases to highlight in articles:"),
        rows,
        (containerEl, isDisabled, setting) => {
          // Set while drawing: the page definition can be older than the list.
          if (!plugin.settings.highlights?.words.length) {
            setting.setDesc(t("No words yet. Add one below."));
          }
          renderHighlightWordList(
            containerEl,
            plugin,
            refresh,
            createHighlightViewRefreshers(plugin),
            isDisabled,
          );
        },
      ),
    ],
  };
}

function createAddWordGroup(
  plugin: HighlightsSettingsPagePlugin,
  rows: ReturnType<typeof createRowBuilders>,
  refresh: () => void,
): SettingDefinitionGroup {
  return {
    type: "group",
    heading: t("Add new word"),
    items: [
      customBlock(
        t("New word"),
        t("Add a word or phrase to the highlight list."),
        rows,
        (containerEl, isDisabled) =>
          renderNewHighlightWordForm(
            containerEl,
            plugin,
            refresh,
            createHighlightViewRefreshers(plugin),
            isDisabled,
          ),
      ),
    ],
  };
}

export function createHighlightsSettingsPage(
  plugin: HighlightsSettingsPagePlugin,
  refresh: () => void = () => {},
): SettingDefinitionPage {
  const rows = createRowBuilders(plugin);
  return {
    type: "page",
    name: "Highlights",
    items: [
      createHighlightingGroup(rows),
      createLocationsGroup(rows),
      createWordListGroup(plugin, rows, refresh),
      createAddWordGroup(plugin, rows, refresh),
    ],
  };
}
