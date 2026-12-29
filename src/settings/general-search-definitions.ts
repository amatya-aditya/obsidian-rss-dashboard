/** Native General settings page: every General preference, searchable. */
import { Platform } from "obsidian";
import type {
  SettingDefinition,
  SettingDefinitionGroup,
  SettingDefinitionPage,
} from "obsidian";
import type { ReaderViewLocation, ViewLocation } from "../types/types";
import { RSS_READER_VIEW_TYPE } from "../views/reader-view";
import {
  createRowBuilders,
  writeBoundValue,
  type Binding,
  type RowBuilders,
} from "./setting-rows";
import { createPhoneAccessRows } from "./tabs/general-settings-phone-access";
import {
  createProxyRowState,
  mountProxyCheckRow,
  mountProxyUrlRow,
} from "./tabs/general-settings-proxy-section";
import {
  mountAutoDeleteDuration,
  mountFeedRefreshTimeout,
  mountMaxItems,
  mountPageSize,
  mountRefreshInterval,
  renderActiveDashboard,
  mountStartupDelay,
  syncSwipeNavigation,
  updateRetentionProtection,
  type GeneralPagePlugin,
  type RetentionProtectionKey,
} from "./tabs/general-settings-sections";

export type GeneralSettingsPagePlugin = GeneralPagePlugin;

type Plugin = GeneralSettingsPagePlugin;

import {
  isSourceOn,
  setSourceOn,
  type DiscoverSourceId,
} from "../discover/source-switches";
const VIEW_STYLE = "general.viewStyle";
const VIEW_LOCATION = "general.viewLocation";
const READER_VIEW_LOCATION = "general.readerViewLocation";
const SAVED_ARTICLE_LOCATION = "general.savedArticleOpenLocation";
const USE_WEB_VIEWER = "general.useWebViewer";
const SWIPE_BETWEEN_PANELS = "general.swipeBetweenPanels";
const ARTICLE_ROW_SWIPES = "general.articleRowSwipes";
const FIRST_SEEN_FALLBACK = "general.useFirstSeenDateFallback";
const CORS_PROXY_ENABLED = "general.corsProxyEnabled";
const DISCOVER_KAGI = "general.discoverKagi";
const DISCOVER_APPLE = "general.discoverApplePodcasts";
const DISCOVER_BEAR = "general.discoverBearBlog";

const PROTECTION_ROWS: {
  key: RetentionProtectionKey;
  name: string;
  desc: string;
}[] = [
  {
    key: "protectStarred",
    name: "Protect starred articles",
    desc: "Keep starred articles when retention limits are applied",
  },
  {
    key: "protectSaved",
    name: "Protect saved articles",
    desc: "Keep articles saved to your vault when retention limits are applied",
  },
  {
    key: "protectTagged",
    name: "Protect tagged articles",
    desc: "Keep articles that have at least one tag when retention limits are applied",
  },
  {
    key: "protectUnread",
    name: "Protect unread articles",
    desc: "Keep unread articles when retention limits are applied",
  },
];

const protectionRowKey = (key: RetentionProtectionKey) => `general.${key}`;

function discoverSourceValue(id: DiscoverSourceId): Binding<Plugin> {
  return {
    read: (plugin) => isSourceOn(plugin.settings, id),
    write: async (plugin, value) => {
      setSourceOn(plugin.settings, id, value as boolean);
      await plugin.saveSettings();
      await renderActiveDashboard(plugin);
    },
  };
}

const BINDINGS: Record<string, Binding<Plugin>> = {
  [VIEW_STYLE]: {
    read: (plugin) => plugin.settings.viewStyle,
    write: async (plugin, value) => {
      plugin.settings.viewStyle = value as "list" | "card" | "feed";
      await plugin.saveSettings();
      await renderActiveDashboard(plugin);
    },
  },
  [VIEW_LOCATION]: {
    read: (plugin) => plugin.settings.viewLocation,
    write: async (plugin, value) => {
      plugin.settings.viewLocation = value as ViewLocation;
      await plugin.saveSettings();
    },
  },
  [READER_VIEW_LOCATION]: {
    read: (plugin) => {
      const stored = plugin.settings.readerViewLocation;
      // Desktop-only locations fall back to the main view on mobile.
      return Platform.isMobile &&
        (stored === "main-tab" ||
          stored === "left-sidebar" ||
          stored === "right-sidebar")
        ? "main"
        : stored || "main";
    },
    write: async (plugin, value) => {
      plugin.settings.readerViewLocation = value as ReaderViewLocation;
      await plugin.saveSettings();
    },
  },
  [SAVED_ARTICLE_LOCATION]: {
    read: (plugin) => plugin.settings.savedArticleOpenLocation || "main",
    write: async (plugin, value) => {
      plugin.settings.savedArticleOpenLocation = value as ViewLocation;
      await plugin.saveSettings();
    },
  },
  [USE_WEB_VIEWER]: {
    read: (plugin) => plugin.settings.useWebViewer || false,
    write: async (plugin, value) => {
      plugin.settings.useWebViewer = value as boolean;
      await plugin.saveSettings();
    },
  },
  [SWIPE_BETWEEN_PANELS]: {
    read: (plugin) => plugin.settings.display.swipeBetweenPanels,
    write: async (plugin, value) => {
      plugin.settings.display.swipeBetweenPanels = value as boolean;
      await plugin.saveSettings();
      await syncSwipeNavigation(plugin, RSS_READER_VIEW_TYPE);
    },
  },
  [ARTICLE_ROW_SWIPES]: {
    read: (plugin) => plugin.settings.display.articleRowSwipes,
    write: async (plugin, value) => {
      plugin.settings.display.articleRowSwipes =
        value as Plugin["settings"]["display"]["articleRowSwipes"];
      await plugin.saveSettings();
      await renderActiveDashboard(plugin);
    },
  },
  [FIRST_SEEN_FALLBACK]: {
    read: (plugin) => plugin.settings.useFirstSeenDateFallback,
    write: async (plugin, value) => {
      plugin.settings.useFirstSeenDateFallback = value as boolean;
      await plugin.saveSettings();
    },
  },
  [DISCOVER_KAGI]: discoverSourceValue("kagi"),
  [DISCOVER_APPLE]: discoverSourceValue("apple"),
  [DISCOVER_BEAR]: discoverSourceValue("bear"),
  [CORS_PROXY_ENABLED]: {
    read: (plugin) => plugin.settings.corsProxyEnabled ?? false,
    write: async (plugin, value) => {
      plugin.settings.corsProxyEnabled = value as boolean;
      await plugin.saveSettings();
    },
    // The Proxy URL rows show only while the proxy is on.
    updatesRows: true,
  },
  ...Object.fromEntries(
    PROTECTION_ROWS.map(({ key }) => [
      protectionRowKey(key),
      {
        read: (plugin: Plugin) => plugin.settings[key],
        write: (plugin: Plugin, value: unknown) =>
          updateRetentionProtection(plugin, key, value as boolean),
        // Declining the confirmation leaves the stored value, so redraw.
        updatesRows: true,
      } satisfies Binding<Plugin>,
    ]),
  ),
};

export function isGeneralSettingKey(key: string): boolean {
  return key.startsWith("general.");
}

export function readGeneralSettingValue(plugin: Plugin, key: string): unknown {
  return BINDINGS[key]?.read(plugin);
}

export function writeGeneralSettingValue(
  plugin: Plugin,
  key: string,
  value: unknown,
): Promise<boolean> {
  return writeBoundValue(BINDINGS, plugin, key, value);
}

/** A row that is on the page but not in Settings search. */
function hidden(definition: SettingDefinition): SettingDefinition {
  return { ...definition, searchable: false };
}

function createViewGroup(
  plugin: Plugin,
  { toggle, dropdown, custom }: RowBuilders,
  refresh: () => void,
): SettingDefinitionGroup {
  const readerOptions: Record<string, string> = {
    main: Platform.isMobile ? "Main view" : "Main view (split)",
  };
  if (!Platform.isMobile) {
    readerOptions["main-tab"] = "Main view (tab)";
    readerOptions["right-sidebar"] = "Right sidebar";
    readerOptions["left-sidebar"] = "Left sidebar";
  }
  readerOptions.inline = "Inline (inside dashboard)";

  return {
    type: "group",
    heading: "View style and locations",
    items: [
      hidden(
        custom(
          "Keyboard shortcuts",
          "Open the reference of the plugin's keyboard shortcuts",
          (setting) => {
            // Opening a reference changes nothing, so it works while writes are blocked.
            setting.addButton((button) =>
              button
                .setButtonText("View")
                .onClick(() => plugin.openShortcutHelp()),
            );
          },
        ),
      ),
      dropdown(
        "View style",
        "Choose between list, card, and feed view for articles",
        VIEW_STYLE,
        { list: "List view", card: "Card view", feed: "Feed view" },
      ),
      dropdown(
        "Dashboard view location",
        "Choose where to open the RSS Dashboard",
        VIEW_LOCATION,
        {
          main: "Main view",
          "right-sidebar": "Right sidebar",
          "left-sidebar": "Left sidebar",
        },
      ),
      dropdown(
        "Reader view location",
        "Choose where to open articles/media when clicked",
        READER_VIEW_LOCATION,
        readerOptions,
      ),
      dropdown(
        "Saved article open location",
        "Choose where to open saved article files",
        SAVED_ARTICLE_LOCATION,
        {
          main: "Main view (split)",
          "right-sidebar": "Right sidebar",
          "left-sidebar": "Left sidebar",
          inline: "Inline (inside dashboard)",
        },
      ),
      toggle(
        "Use web viewer",
        "Use web viewer core plugin for articles when available",
        USE_WEB_VIEWER,
      ),
      {
        ...custom(
          "Results shown per page",
          "Number of articles shown per page across all dashboard views. All shows every article on one page. Mixed appears when the views have different sizes from an earlier version; choosing a size sets them all to it.",
          (setting, disabled) =>
            mountPageSize(setting, plugin, disabled, refresh),
        ),
        aliases: ["page size", "pagination"],
      },
    ],
  };
}

/** Mobile only: swipe navigation, and on phones the ways to open the dashboard. */
function createMobileGroup(
  plugin: Plugin,
  rows: RowBuilders,
): SettingDefinitionGroup[] {
  if (!Platform.isMobile) return [];
  return [
    {
      type: "group",
      heading: "Mobile navigation",
      items: [
        rows.toggle(
          "Swipe between panels",
          "Swipe right to open the sidebar and left to return to the article, and swipe right in the reader to go back to the dashboard. This turns off Obsidian's own swipe gestures, such as swipe-to-open-sidebar, inside this plugin's views and relies on Obsidian internals, so an Obsidian update could change it. If a sidebar reader location is saved from desktop use, mobile opens articles in main view instead.",
          SWIPE_BETWEEN_PANELS,
        ),
        rows.dropdown(
          "Swipe article rows",
          "In list view, swipe an article right to mark it read or unread, and left to star or unstar it. A swipe that starts on an article does not move between panels or open Obsidian's sidebars.",
          ARTICLE_ROW_SWIPES,
          { off: "Off", compact: "Compact list only", all: "All lists" },
        ),
        ...createPhoneAccessRows(plugin.app, rows),
      ],
    },
  ];
}

function createGlobalFeedsGroup(
  plugin: Plugin,
  { toggle, custom }: RowBuilders,
  refresh: () => void,
): SettingDefinitionGroup {
  return {
    type: "group",
    heading: "Global feeds",
    items: [
      {
        ...custom(
          "Auto-refresh interval",
          "How often to refresh all feeds automatically, in minutes. Off by default. A feed can override this in its edit dialog. A phone or tablet uses at least 60 minutes, even if this value is lower.",
          (setting, disabled) =>
            mountRefreshInterval(setting, plugin, disabled, refresh),
        ),
        aliases: ["polling"],
      },
      custom(
        "Startup refresh delay",
        "Delay before the first refresh after Obsidian opens, in seconds. The default is 5. A value that is not a number of zero or more is ignored.",
        (setting, disabled) =>
          mountStartupDelay(setting, plugin, disabled, refresh),
      ),
      custom(
        "Feed refresh timeout",
        "Maximum time for one feed refresh attempt, in seconds. Use 0 for no deadline. Allowed values are 0 or 5 to 120. A feed can override this timeout.",
        (setting, disabled) =>
          mountFeedRefreshTimeout(setting, plugin, disabled, refresh),
      ),
      custom(
        "Max item limit",
        "Most articles to keep per feed, counted in items. Used for new feeds and as the fallback for feeds without their own limit. The default is 50, and the unlimited option means no limit. Protected articles do not count against it. A phone or tablet uses at most 50 for the feeds you add there.",
        (setting, disabled) =>
          mountMaxItems(setting, plugin, disabled, refresh),
      ),
      toggle(
        "Kagi in Discover",
        "Show small channels and new blog posts from Kagi. Lists are loaded while Discover is open and kept for a day.",
        DISCOVER_KAGI,
      ),
      toggle(
        "Apple Podcasts in Discover",
        "Show the top podcasts from Apple. The list is loaded while Discover is open and kept for a day.",
        DISCOVER_APPLE,
      ),
      toggle(
        "Bear Blog in Discover",
        "Show trending posts from Bear Blog. The list is loaded while Discover is open and kept for a day.",
        DISCOVER_BEAR,
      ),
    ],
  };
}

function createRetentionGroups(
  plugin: Plugin,
  { toggle, custom }: RowBuilders,
  refresh: () => void,
): SettingDefinitionGroup[] {
  return [
    {
      type: "group",
      heading: "Data retention",
      items: [
        {
          ...custom(
            "Default auto delete duration (new feeds)",
            "Days to keep articles before auto-delete, for new feeds. The default is 30, and a feed can override it. Auto-delete removes every article older than this cutoff, read or unread, unless a retention protection below applies. This also limits the timeframe window for shown articles.",
            (setting, disabled) =>
              mountAutoDeleteDuration(setting, plugin, disabled, refresh),
          ),
          aliases: ["delete old articles"],
        },
        toggle(
          "Use first-seen date for undated items",
          "When an article has no publish date (common with some proxied feeds), use the date it was first seen instead of hiding it from sorting and auto-delete. Off by default. Display and filters follow the setting right away; auto-delete uses it on the next feed refresh.",
          FIRST_SEEN_FALLBACK,
        ),
      ],
    },
    {
      type: "group",
      heading: "Protected from auto-deletion",
      items: PROTECTION_ROWS.map(({ key, name, desc }) =>
        toggle(name, desc, protectionRowKey(key)),
      ),
    },
  ];
}

function createProxyGroup(
  plugin: Plugin,
  { toggle, custom }: RowBuilders,
  refresh: () => void,
): SettingDefinitionGroup {
  const items: SettingDefinition[] = [
    toggle(
      "Enable CORS proxy",
      "On by default, set to auto. When a direct fetch fails (for example a block on iOS), the plugin retries through a third-party CORS proxy, so the feed or article URL is sent to that proxy. Turn this off to keep fetches direct.",
      CORS_PROXY_ENABLED,
    ),
  ];
  if (plugin.settings.corsProxyEnabled) {
    const state = createProxyRowState(plugin, refresh);
    items.push(
      custom(
        "Proxy URL",
        "Base URL of the CORS proxy. The default, auto, tries each built-in proxy in turn when a direct fetch fails, relaying the URL to those third-party services. Pick one proxy or enter your own to use only that.",
        (setting, disabled) =>
          mountProxyUrlRow(setting, plugin, state, disabled),
      ),
      // The check buttons only read, so they stay usable while writes are blocked.
      hidden(
        custom("Test proxy connections", "", (setting) =>
          mountProxyCheckRow(setting, plugin, state),
        ),
      ),
    );
  }
  return { type: "group", heading: "Proxy", items };
}

export function createGeneralSettingsPage(
  plugin: Plugin,
  refresh: () => void = () => {},
): SettingDefinitionPage {
  const rows = createRowBuilders(plugin);
  return {
    type: "page",
    name: "General",
    items: [
      createViewGroup(plugin, rows, refresh),
      ...createMobileGroup(plugin, rows),
      createGlobalFeedsGroup(plugin, rows, refresh),
      ...createRetentionGroups(plugin, rows, refresh),
      createProxyGroup(plugin, rows, refresh),
    ],
  };
}
