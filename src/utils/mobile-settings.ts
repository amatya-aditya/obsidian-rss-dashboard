/**
 * What a phone or tablet uses in place of a shared setting (#2287). Settings
 * sync to every device, so a value meant for this device is never stored in
 * them.
 */
import { Platform } from "obsidian";
import type { RssDashboardSettings } from "../types/types";

const MOBILE_MAX_ITEMS = 50;
const MOBILE_MIN_REFRESH_MINUTES = 60;

/** Starts collapsed at every plugin load. */
let isMobileSidebarCollapsed = true;

/** The item limit for a feed without its own. 0 means unlimited. */
export function getDefaultItemLimit(
  settings: Pick<RssDashboardSettings, "maxItems">,
): number {
  return Platform.isMobile
    ? Math.min(settings.maxItems, MOBILE_MAX_ITEMS)
    : settings.maxItems;
}

/** The minutes between automatic refreshes. 0 means off. */
export function getGlobalRefreshInterval(
  settings: Pick<RssDashboardSettings, "refreshInterval">,
): number {
  return Platform.isMobile && settings.refreshInterval > 0
    ? Math.max(settings.refreshInterval, MOBILE_MIN_REFRESH_MINUTES)
    : settings.refreshInterval;
}

export function isSidebarCollapsed(
  settings: Pick<RssDashboardSettings, "sidebarCollapsed">,
): boolean {
  return Platform.isMobile
    ? isMobileSidebarCollapsed
    : settings.sidebarCollapsed;
}

/** Returns whether the settings changed and need a save. */
export function toggleSidebarCollapsed(
  settings: Pick<RssDashboardSettings, "sidebarCollapsed">,
): boolean {
  if (Platform.isMobile) {
    isMobileSidebarCollapsed = !isMobileSidebarCollapsed;
    return false;
  }
  settings.sidebarCollapsed = !settings.sidebarCollapsed;
  return true;
}
