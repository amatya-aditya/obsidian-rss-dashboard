/** The plugin surface the Sidebar tab sections read and write. */
import type { App, WorkspaceLeaf } from "obsidian";
import type { Feed, RssDashboardSettings } from "../../types/types";

export interface SidebarSettingsPlugin {
  app: App;
  settings: RssDashboardSettings;
  saveSettings(): Promise<void>;
  /** Stored feeds that fetch from their own source, not through FreshRSS. */
  getDirectFeeds(): Promise<Feed[]>;
  getActiveDashboardView(): Promise<{
    leaf: WorkspaceLeaf;
    /** Redraws the sidebar, and the drawer that a phone shows instead. */
    refreshSidebarOnly(): void;
    render(): void;
  } | null>;
}
