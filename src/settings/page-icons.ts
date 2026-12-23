/**
 * The icon each settings page shows before its name. A page definition has no
 * icon option, so the icon travels in its description and CSS moves it.
 */
import { setIcon } from "obsidian";
import type { SettingDefinitionPage } from "obsidian";

const PAGE_ICONS: Record<string, string> = {
  General: "settings",
  Storage: "database",
  Display: "layout-dashboard",
  Sidebar: "panel-left",
  Media: "play",
  "Article saving": "save",
  Rules: "filter",
  Highlights: "highlighter",
  "Import/Export": "arrow-left-right",
  Tags: "tags",
  FreshRSS: "rss",
  About: "info",
};

export function withPageIcon(
  page: SettingDefinitionPage,
): SettingDefinitionPage {
  const desc = createFragment((fragment) => {
    const icon = fragment.createSpan({
      cls: "rss-dashboard-settings-page-icon",
      attr: { "aria-hidden": "true" },
    });
    setIcon(icon, PAGE_ICONS[page.name] ?? "");
  });
  return { ...page, desc };
}
