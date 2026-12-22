/**
 * Settings tab name constants and pure helpers.
 *
 * Extracted into a separate zero-dependency module so tests can import these
 * without pulling in the Obsidian PluginSettingTab class.
 */

/** The ordered list of settings tab names. */
export const SETTINGS_TAB_NAMES = [
  "General",
  "Import/Export",
  "About",
] as const;

/** Pages Obsidian renders natively, by the name each page is declared with. */
export const NATIVE_PAGE_NAMES = [
  "Display",
  "Sidebar",
  "Media",
  "Article saving",
  "Highlights",
  "Rules",
  "Tags",
  "Storage",
] as const;

export type NativePageName = (typeof NATIVE_PAGE_NAMES)[number];

/** Returns true if @param name is a native settings page name. */
export function isNativeSettingsPage(name: string): name is NativePageName {
  return (NATIVE_PAGE_NAMES as readonly string[]).includes(name);
}

export type SettingsTabName = (typeof SETTINGS_TAB_NAMES)[number];

/** Returns true if @param name is a known settings tab name. */
export function isValidSettingsTab(name: string): name is SettingsTabName {
  return (SETTINGS_TAB_NAMES as readonly string[]).includes(name);
}

/** Returns the default tab shown when the settings panel is first opened. */
export function getInitialTab(): SettingsTabName {
  return SETTINGS_TAB_NAMES[0];
}
