/** Native Rules settings page: one searchable entry point to the keyword rules editor. */
import type {
  SettingDefinition,
  SettingDefinitionGroup,
  SettingDefinitionPage,
} from "obsidian";
import { renderKeywordFilterEditor } from "../components/keyword-filter-editor";
import { t } from "../i18n";
import type { AutoReadRuleMode } from "../modals/auto-read-rule-confirm-modal";
import type { KeywordFilterRule, RssDashboardSettings } from "../types/types";
import { createRowBuilders, type SettingsWriteState } from "./setting-rows";

/** The plugin surface the Rules page reads and writes. */
export interface RulesSettingsPagePlugin extends SettingsWriteState {
  settings: RssDashboardSettings;
  saveSettings(): Promise<void>;
  notifyFiltersUpdated(payload: { source: string; timestamp: number }): void;
  chooseAutoReadMode(rule: KeywordFilterRule): Promise<AutoReadRuleMode>;
}

/** Terms users know the rules by that the row's own text does not contain. */
const ALIASES = ["keyword filter", "filter rules"];

function lockControls(containerEl: HTMLElement): void {
  containerEl
    .querySelectorAll<HTMLButtonElement | HTMLInputElement | HTMLSelectElement>(
      "button, input, select, textarea",
    )
    .forEach((control) => {
      control.disabled = true;
    });
}

/** The stored rules, read fresh so a replaced settings object is never edited stale. */
function currentKeywordRules(plugin: RulesSettingsPagePlugin) {
  return (plugin.settings.keywordRules ??= {
    includeLogic: "AND",
    bypassAll: false,
    rules: [],
  });
}

/** Mounts the editor and redraws only it after a change. */
function mountEditor(
  plugin: RulesSettingsPagePlugin,
  containerEl: HTMLElement,
  disabled: boolean,
): void {
  const keywordRules = currentKeywordRules(plugin);
  renderKeywordFilterEditor({
    containerEl,
    state: {
      includeLogic: keywordRules.includeLogic,
      rules: keywordRules.rules,
    },
    onChange: (next) => {
      // A page opened before storage became blocked still gets here.
      if (plugin.isStorageWriteBlocked) {
        mountEditor(plugin, containerEl, true);
        return;
      }
      const stored = currentKeywordRules(plugin);
      stored.includeLogic = next.includeLogic;
      stored.rules = next.rules;
      void (async () => {
        await plugin.saveSettings();
        plugin.notifyFiltersUpdated({
          source: "settings-rules-tab",
          timestamp: Date.now(),
        });
      })();
      mountEditor(plugin, containerEl, false);
    },
    onEnableAutoRead: (rule) => plugin.chooseAutoReadMode(rule),
  });
  if (disabled) lockControls(containerEl);
}

/** A paragraph that is on the page but not in Settings search. */
function note(name: string, text: string): SettingDefinition {
  return {
    name,
    searchable: false,
    render: (setting) => {
      setting.settingEl.empty();
      setting.settingEl.removeClass("setting-item");
      setting.settingEl.createEl("p", {
        cls: "rss-dashboard-settings-description",
        text,
      });
    },
  };
}

function createKeywordRulesGroup(
  plugin: RulesSettingsPagePlugin,
): SettingDefinitionGroup {
  const rows = createRowBuilders(plugin);
  const editor = rows.custom(
    t("Keyword rules"),
    t(
      "Create global include/exclude keyword rules. Rules are case-insensitive, and per-feed settings can optionally override these global rules.",
    ),
    (setting, disabled) => {
      setting
        .setClass("rss-dashboard-settings-reviewed")
        .setClass("rss-dashboard-settings-custom-block")
        .setDisabled(disabled);
      const editorEl = setting.controlEl.createDiv({
        cls: "rss-keyword-filter-editor",
      });
      mountEditor(plugin, editorEl, disabled);
    },
  );
  return {
    type: "group",
    heading: t("Keyword rules"),
    items: [
      { ...editor, aliases: ALIASES },
      note(
        "Rule fields",
        t(
          "Each rule can search four fields: title (the article title), preview (the preview text the feed supplied, shown on cards and in the feed view, even when summaries are hidden), content (the article body, or the feed description when there is none), and URL (the article link). Partial matches the keyword anywhere in a field. Exact matches it only as a whole word.",
        ),
      ),
      note(
        "Bypass keyword rules",
        t(
          "The bypass keyword rules option in the dashboard filter menu turns off all keyword rules at once, including per-feed rules, so it also passes every article.",
        ),
      ),
      note(
        "Opening an article",
        t(
          "Opening an article can fetch a page description, which changes the preview text shown on its card. Keyword rules ignore that fetched description: the preview scope matches only the text the feed supplied. Opening an article therefore never changes whether a rule includes or excludes it. Rules are re-checked every time the article list is drawn, and immediately after a rule is edited.",
        ),
      ),
    ],
  };
}

export function createRulesSettingsPage(
  plugin: RulesSettingsPagePlugin,
): SettingDefinitionPage {
  return {
    type: "page",
    name: "Rules",
    items: [createKeywordRulesGroup(plugin)],
  };
}
