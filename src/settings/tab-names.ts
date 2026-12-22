/**
 * Settings page names.
 *
 * A separate zero-dependency module so other code can import them without
 * pulling in the Obsidian PluginSettingTab class.
 */

/** Pages a command or button can open, by the name each is declared with. */
export const NATIVE_PAGE_NAMES = [
  "Display",
  "General",
  "Sidebar",
  "Media",
  "Article saving",
  "Highlights",
  "Rules",
  "Tags",
  "Storage",
  "Import/Export",
  "About",
] as const;

export type NativePageName = (typeof NATIVE_PAGE_NAMES)[number];
