/**
 * Marks the groups on this plugin's settings pages. Obsidian draws a page
 * outside the tab's own element, so CSS has no other way to tell these rows
 * from the rows of other plugins.
 */
import type {
  SettingDefinitionGroup,
  SettingDefinitionItem,
  SettingDefinitionPage,
} from "obsidian";

const ROWS_CLASS = "rss-dashboard-settings-rows";

/** Rows that a page lists outside a group are put in one, to carry the class. */
export function withRowMarkers(
  page: SettingDefinitionPage,
): SettingDefinitionPage {
  if (!page.items) return page;
  const items: SettingDefinitionItem[] = [];
  let loose: SettingDefinitionGroup | null = null;
  for (const item of page.items) {
    if (!("type" in item)) {
      if (!loose) {
        loose = { type: "group", cls: ROWS_CLASS, items: [] };
        items.push(loose);
      }
      loose.items?.push(item);
      continue;
    }
    loose = null;
    items.push(
      item.type === "page"
        ? item
        : { ...item, cls: [item.cls, ROWS_CLASS].filter(Boolean).join(" ") },
    );
  }
  return { ...page, items };
}
