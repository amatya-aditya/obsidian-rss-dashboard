/** Native Settings search definitions for the first Display migration slice. */
import type { Setting, SettingDefinitionItem } from "obsidian";
import { DEFAULT_SETTINGS } from "../types/types";
import type { RssDashboardSettings } from "../types/types";
import {
  ARTICLE_TITLE_SIZE_ROW,
  SHOW_SUMMARY_ROW,
  addArticleTitleSizeSlider,
  type DisplaySectionsPlugin,
} from "./tabs/display-settings-sections";

export const DISPLAY_SEARCH_KEYS = {
  showSummary: "display.showSummary",
  articleTitleScale: "display.articleTitleScale",
} as const;

const LEGACY_SETTINGS_HEADING = "All settings";

export interface DisplaySettingDefinitionOptions {
  plugin: DisplaySectionsPlugin;
  renderLegacySettings: (setting: Setting) => void | (() => void);
}

export function createDisplaySettingDefinitions(
  options: DisplaySettingDefinitionOptions,
): SettingDefinitionItem[] {
  const { plugin, renderLegacySettings } = options;
  return [
    {
      type: "page",
      name: "Display",
      items: [
        {
          type: "group",
          heading: "Dashboard",
          items: [
            {
              name: SHOW_SUMMARY_ROW.name,
              desc: SHOW_SUMMARY_ROW.desc,
              control: { type: "toggle", key: DISPLAY_SEARCH_KEYS.showSummary },
            },
            {
              name: ARTICLE_TITLE_SIZE_ROW.name,
              desc: ARTICLE_TITLE_SIZE_ROW.desc,
              render: (setting) => {
                setting.setName(ARTICLE_TITLE_SIZE_ROW.name);
                setting.setDesc(ARTICLE_TITLE_SIZE_ROW.desc);
                addArticleTitleSizeSlider(setting, plugin);
              },
            },
          ],
        },
      ],
    },
    {
      type: "group",
      heading: LEGACY_SETTINGS_HEADING,
      items: [
        {
          name: LEGACY_SETTINGS_HEADING,
          searchable: false,
          render: renderLegacySettings,
        },
      ],
    },
  ];
}

function readPath(source: unknown, key: string): unknown {
  let current: unknown = source;
  for (const segment of key.split(".")) {
    if (typeof current !== "object" || current === null) return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

function writePath(
  target: RssDashboardSettings,
  key: string,
  value: unknown,
): void {
  const segments = key.split(".");
  let current = target as unknown as Record<string, unknown>;
  for (const segment of segments.slice(0, -1)) {
    const next = current[segment];
    if (typeof next !== "object" || next === null) {
      throw new Error(`Unknown settings path: ${key}`);
    }
    current = next as Record<string, unknown>;
  }
  const last = segments[segments.length - 1];
  if (last === undefined) throw new Error(`Unknown settings path: ${key}`);
  current[last] = value;
}

export function readDisplaySettingValue(
  settings: RssDashboardSettings,
  key: string,
): unknown {
  const value = readPath(settings, key);
  return value === undefined ? readPath(DEFAULT_SETTINGS, key) : value;
}

export function writeDisplaySettingValue(
  settings: RssDashboardSettings,
  key: string,
  value: unknown,
): void {
  if (!(Object.values(DISPLAY_SEARCH_KEYS) as string[]).includes(key)) {
    throw new Error(`Unknown settings path: ${key}`);
  }
  writePath(settings, key, value);
}
