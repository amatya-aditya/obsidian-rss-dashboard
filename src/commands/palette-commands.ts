import type { Plugin as ObsidianPlugin } from "obsidian";
import { NATIVE_PAGE_NAMES, type NativePageName } from "../settings/tab-names";
import {
  RSS_DASHBOARD_VIEW_TYPE,
  type RssDashboardView,
} from "../views/dashboard-view";
import { RSS_READER_VIEW_TYPE, type ReaderView } from "../views/reader-view";

type Command = Parameters<ObsidianPlugin["addCommand"]>[0];

/** The dashboard view methods the palette commands call (DEC-007). */
export type DashboardCommandTarget = Pick<
  RssDashboardView,
  | "actionFocusSearch"
  | "actionClearFilters"
  | "actionSetStatusFilter"
  | "actionShowStarred"
  | "actionSetViewStyle"
  | "actionSetAllFoldersCollapsed"
  | "actionMarkAllAsRead"
  | "actionMarkAllAsUnread"
  | "actionToggleAutoScroll"
>;

/** The reader view methods the palette commands call (DEC-007). */
export type ReaderCommandTarget = Pick<
  ReaderView,
  | "actionNavigateNext"
  | "actionNavigatePrevious"
  | "actionToggleArticleOpen"
  | "actionToggleStarStatus"
  | "actionToggleReadStatus"
  | "actionToggleTagsMenu"
  | "actionOpenOriginal"
  | "actionToggleAutoScroll"
>;

/** What the commands need from the plugin; the plugin class satisfies it. */
export interface PaletteCommandPlugin {
  app: {
    workspace: { getLeavesOfType: (type: string) => unknown[] };
  };
  addCommand: (command: Command) => unknown;
  getActiveDashboardView: () => Promise<DashboardCommandTarget | null>;
  getActiveReaderView: () => Promise<ReaderCommandTarget | null>;
  openSettingsToTab: (pageName: NativePageName) => Promise<void>;
  openShortcutHelp: () => void;
  toggleVideoFocusMode: () => void;
  togglePodcastChapterMarkers: () => void;
  articleDeletion: { canUndo: () => boolean };
  undoArticleDelete: () => void;
}

/** Turns a settings page name into its command id segment. */
function slugifyPageName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function registerSettingsCommands(plugin: PaletteCommandPlugin): void {
  // Command ids are a contract, so they keep their old "tab" ids and order:
  // General and Storage first, then the pages as Settings lists them.
  const names: NativePageName[] = [
    "General",
    "Storage",
    ...NATIVE_PAGE_NAMES.filter(
      (name) => name !== "General" && name !== "Storage",
    ),
  ];
  for (const pageName of names) {
    plugin.addCommand({
      id: `open-settings-${slugifyPageName(pageName)}`,
      name: `Open settings: ${pageName.toLowerCase()}`,
      callback: () => {
        void plugin.openSettingsToTab(pageName);
      },
    });
  }
}

/**
 * Adds a command that is listed only while a view of `viewType` is open.
 * With `checking` true it only reports availability and changes nothing.
 */
function addViewCommand<T>(
  plugin: PaletteCommandPlugin,
  viewType: string,
  getView: () => Promise<T | null>,
  id: string,
  name: string,
  run: (view: T) => void,
): void {
  plugin.addCommand({
    id,
    name,
    checkCallback: (checking: boolean) => {
      if (plugin.app.workspace.getLeavesOfType(viewType).length === 0) {
        return false;
      }
      if (!checking) {
        void getView().then((view) => {
          if (view) run(view);
        });
      }
      return true;
    },
  });
}

function registerDashboardCommands(plugin: PaletteCommandPlugin): void {
  const add = (
    id: string,
    name: string,
    run: (view: DashboardCommandTarget) => void,
  ): void =>
    addViewCommand(
      plugin,
      RSS_DASHBOARD_VIEW_TYPE,
      () => plugin.getActiveDashboardView(),
      id,
      name,
      run,
    );

  add("dashboard-focus-search", "Focus article search", (v) =>
    v.actionFocusSearch(),
  );
  add("dashboard-clear-filters", "Clear dashboard filters", (v) =>
    v.actionClearFilters(),
  );
  add("dashboard-filter-all", "Show all articles", (v) =>
    v.actionSetStatusFilter("all"),
  );
  add("dashboard-filter-unread", "Show unread articles", (v) =>
    v.actionSetStatusFilter("unread"),
  );
  add("dashboard-filter-read", "Show read articles", (v) =>
    v.actionSetStatusFilter("read"),
  );
  add("dashboard-filter-starred", "Show starred articles", (v) =>
    v.actionShowStarred(),
  );
  add("dashboard-view-list", "Switch to list view", (v) =>
    v.actionSetViewStyle("list"),
  );
  add("dashboard-view-card", "Switch to card view", (v) =>
    v.actionSetViewStyle("card"),
  );
  add("dashboard-view-feed", "Switch to feed view", (v) =>
    v.actionSetViewStyle("feed"),
  );
  add("dashboard-collapse-all-folders", "Collapse all folders", (v) =>
    v.actionSetAllFoldersCollapsed(true),
  );
  add("dashboard-expand-all-folders", "Expand all folders", (v) =>
    v.actionSetAllFoldersCollapsed(false),
  );
  // Parity with the header-menu buttons: no confirmation (DEC-013).
  add("dashboard-mark-all-read", "Mark all articles in view as read", (v) =>
    v.actionMarkAllAsRead(),
  );
  add("dashboard-mark-all-unread", "Mark all articles in view as unread", (v) =>
    v.actionMarkAllAsUnread(),
  );
}

function registerReaderCommands(plugin: PaletteCommandPlugin): void {
  const add = (
    id: string,
    name: string,
    run: (view: ReaderCommandTarget) => void,
  ): void =>
    addViewCommand(
      plugin,
      RSS_READER_VIEW_TYPE,
      () => plugin.getActiveReaderView(),
      id,
      name,
      run,
    );

  add("reader-next-article", "Go to next article in reader", (v) =>
    v.actionNavigateNext(),
  );
  add("reader-previous-article", "Go to previous article in reader", (v) =>
    v.actionNavigatePrevious(),
  );
  add("reader-close", "Close reader", (v) => v.actionToggleArticleOpen());
  add("reader-toggle-star", "Toggle starred in reader", (v) =>
    v.actionToggleStarStatus(),
  );
  add("reader-toggle-read", "Toggle read in reader", (v) =>
    v.actionToggleReadStatus(),
  );
  add("reader-open-tags", "Open tags menu in reader", (v) =>
    v.actionToggleTagsMenu(),
  );
  add("reader-open-original", "Open original article in browser", (v) =>
    v.actionOpenOriginal(),
  );
}

/**
 * Adds the command that starts or stops auto-scroll (#2373), in the inline
 * Reader when it shows an article, otherwise in the Reader view.
 */
function registerAutoScrollCommand(plugin: PaletteCommandPlugin): void {
  plugin.addCommand({
    id: "toggle-reader-auto-scroll",
    name: "Toggle auto-scroll in reader",
    checkCallback: (checking: boolean) => {
      const { workspace } = plugin.app;
      const open = [RSS_DASHBOARD_VIEW_TYPE, RSS_READER_VIEW_TYPE].some(
        (type) => workspace.getLeavesOfType(type).length > 0,
      );
      if (!open) return false;
      if (!checking) {
        void (async () => {
          const dashboard = await plugin.getActiveDashboardView();
          if (dashboard?.actionToggleAutoScroll()) return;
          (await plugin.getActiveReaderView())?.actionToggleAutoScroll();
        })();
      }
      return true;
    },
  });
}

/**
 * Adds the global command that opens the keyboard shortcut reference. It is
 * available from any view, like the settings commands.
 */
function registerShortcutHelpCommand(plugin: PaletteCommandPlugin): void {
  plugin.addCommand({
    id: "show-keyboard-shortcuts",
    name: "Show keyboard shortcuts",
    callback: () => {
      plugin.openShortcutHelp();
    },
  });
}

/**
 * Adds the global command that flips Video Focus mode. It is available from
 * any view, like the settings commands, and delegates the flip to the plugin so
 * the Settings → Media toggle and the `Shift+F` keymap action stay in step.
 * The command id keeps toggle-youtube-focus-mode for hotkey compatibility (#1538).
 */
function registerFocusModeCommand(plugin: PaletteCommandPlugin): void {
  plugin.addCommand({
    // Keep toggle-youtube-focus-mode id for compatibility with existing user hotkeys (#1538).
    id: "toggle-youtube-focus-mode",
    name: "Toggle video focus mode",
    callback: () => {
      void plugin.toggleVideoFocusMode();
    },
  });
}

/**
 * Adds the global command that flips podcast chapter markers. It is always
 * listed, like the focus-mode command, and delegates the flip to the plugin so
 * the Settings → Media toggle and every open player stay in step.
 */
function registerChapterMarkersCommand(plugin: PaletteCommandPlugin): void {
  plugin.addCommand({
    id: "toggle-podcast-chapter-markers",
    name: "Toggle podcast chapter markers",
    callback: () => {
      void plugin.togglePodcastChapterMarkers();
    },
  });
}

/** Adds the command that takes back the last delete, after its notice is gone. */
function registerUndoDeleteCommand(plugin: PaletteCommandPlugin): void {
  plugin.addCommand({
    id: "undo-article-delete",
    name: "Undo last article delete",
    checkCallback: (checking: boolean) => {
      if (!plugin.articleDeletion.canUndo()) return false;
      if (!checking) plugin.undoArticleDelete();
      return true;
    },
  });
}

/**
 * Registers the settings, dashboard, reader, shortcut-help, focus-mode,
 * chapter-marker and undo-delete palette commands. The ids are a test contract (see the
 * testing docs); none sets a default hotkey (DEC-004).
 */
export function registerPaletteCommands(plugin: PaletteCommandPlugin): void {
  registerSettingsCommands(plugin);
  registerDashboardCommands(plugin);
  registerReaderCommands(plugin);
  registerAutoScrollCommand(plugin);
  registerShortcutHelpCommand(plugin);
  registerFocusModeCommand(plugin);
  registerChapterMarkersCommand(plugin);
  registerUndoDeleteCommand(plugin);
}
