/** Native Sidebar settings page: every Sidebar preference, searchable. */
import type {
  SettingDefinition,
  SettingDefinitionGroup,
  SettingDefinitionPage,
} from "obsidian";
import { DEFAULT_SETTINGS } from "../types/types";
import { getIconById } from "../utils/sidebar-icon-registry";
import {
  createRowBuilders,
  writeBoundValue,
  type Binding,
  type RowBuilders,
  type SettingsWriteState,
} from "./setting-rows";
import {
  applyDomainIconToggle,
  DOMAIN_ICON_TOGGLES,
  type DomainIconKey,
} from "./tabs/sidebar-feed-icon-settings";
import {
  BADGE_ROWS,
  badgeDescription,
  iconDescription,
  mountBadgeSetting,
  mountIconRow,
  mountResetIconsButton,
  mountSpacingSetting,
  currentIconOrder,
  isToolbarHidden,
  refreshSidebar,
  type IconRowsContext,
  type SpacingKey,
} from "./tabs/sidebar-settings-sections";
import type { SidebarSettingsPlugin } from "./tabs/sidebar-settings-plugin";

export type SidebarSettingsPagePlugin = SidebarSettingsPlugin &
  SettingsWriteState;

type Plugin = SidebarSettingsPagePlugin;

function displayToggle(
  key: "hideDefaultRssIcon" | "hideEmptyFeeds" | "hideToolbarEntirely",
  updatesRows = false,
): Binding<Plugin> {
  return {
    read: (plugin) => plugin.settings.display[key] ?? false,
    write: async (plugin, value) => {
      plugin.settings.display[key] = value as boolean;
      await plugin.saveSettings();
      await refreshSidebar(plugin);
    },
    updatesRows,
  };
}

function domainIconToggle(key: DomainIconKey): Binding<Plugin> {
  return {
    read: (plugin) => !!plugin.settings.display[key],
    write: (plugin, value) => applyDomainIconToggle(plugin, key, !!value),
    // Declining the clearing prompt leaves the stored value, so redraw.
    updatesRows: true,
  };
}

const HIDE_DEFAULT_RSS_ICON = "sidebar.hideDefaultRssIcon";
const HIDE_EMPTY_FEEDS = "sidebar.hideEmptyFeeds";
const domainIconRowKey = (key: DomainIconKey) => `sidebar.${key}`;

const BINDINGS: Record<string, Binding<Plugin>> = {
  [HIDE_DEFAULT_RSS_ICON]: displayToggle("hideDefaultRssIcon"),
  [HIDE_EMPTY_FEEDS]: displayToggle("hideEmptyFeeds"),
  // Stored inverted: the page shows "show", the setting records "hide".
  "sidebar.showFeedFetchErrorBadges": {
    read: (plugin) => !plugin.settings.display.hideFeedFetchErrorBadges,
    write: async (plugin, value) => {
      plugin.settings.display.hideFeedFetchErrorBadges = !value;
      await plugin.saveSettings();
      await refreshSidebar(plugin);
    },
  },
  "sidebar.showQueueInSidebar": {
    read: (plugin) => plugin.settings.display.showQueueInSidebar ?? true,
    write: async (plugin, value) => {
      plugin.settings.display.showQueueInSidebar = value as boolean;
      await plugin.saveSettings();
      await refreshSidebar(plugin);
    },
  },
  // The icon rows are disabled while the toolbar is hidden, so redraw them.
  "sidebar.hideToolbarEntirely": displayToggle("hideToolbarEntirely", true),
  ...Object.fromEntries(
    DOMAIN_ICON_TOGGLES.map(({ settingKey }) => [
      domainIconRowKey(settingKey),
      domainIconToggle(settingKey),
    ]),
  ),
};

export function isSidebarSettingKey(key: string): boolean {
  return key.startsWith("sidebar.");
}

export function readSidebarSettingValue(plugin: Plugin, key: string): unknown {
  return BINDINGS[key]?.read(plugin);
}

export function writeSidebarSettingValue(
  plugin: Plugin,
  key: string,
  value: unknown,
): Promise<boolean> {
  return writeBoundValue(BINDINGS, plugin, key, value);
}

/** A row of text that is on the page but not in Settings search. */
function note(
  { custom }: RowBuilders,
  name: string,
  desc: string,
): SettingDefinition {
  return { ...custom(name, desc, () => {}), searchable: false };
}

function createSidebarGroup(rows: RowBuilders): SettingDefinitionGroup {
  return {
    type: "group",
    heading: "Sidebar",
    items: [
      rows.toggle(
        "Hide default RSS icon",
        "Hide the default RSS icon for regular feeds in the sidebar. This also hides the fallback icon on Mastodon feeds.",
        HIDE_DEFAULT_RSS_ICON,
      ),
      rows.toggle(
        "Hide empty feeds/no unread articles",
        "Hide feeds in the sidebar if they have zero articles or zero unread articles",
        HIDE_EMPTY_FEEDS,
      ),
      rows.toggle(
        "Show feed fetch error badges",
        "Show a warning icon in the sidebar for feeds that failed to fetch",
        "sidebar.showFeedFetchErrorBadges",
      ),
      rows.toggle(
        "Show Queue in the sidebar",
        "Show the playback queue below All feeds. When this is off, open the queue from the player or with the Open queue command.",
        "sidebar.showQueueInSidebar",
      ),
    ],
  };
}

function createUnreadBadgesGroup(
  plugin: Plugin,
  { custom }: RowBuilders,
  refresh: () => void,
): SettingDefinitionGroup {
  return {
    type: "group",
    heading: "Unread badges",
    items: BADGE_ROWS.map((row) =>
      custom(row.label, badgeDescription(row), (setting, disabled) =>
        mountBadgeSetting(setting, plugin, row, refresh, disabled),
      ),
    ),
  };
}

function createIconVisibilityGroup(
  plugin: Plugin,
  rows: RowBuilders,
  refresh: () => void,
): SettingDefinitionGroup {
  const context: IconRowsContext = { plugin, refresh, draggedIconId: null };
  const order = currentIconOrder(plugin);
  const icons = order.flatMap((id) => getIconById(id) ?? []);
  return {
    type: "group",
    heading: "Icon visibility",
    items: [
      note(
        rows,
        "Toolbar icons",
        "Choose which icons appear in the sidebar header toolbar and in what order.",
      ),
      rows.toggle(
        "Hide toolbar entirely",
        "Hide all icons in the sidebar header",
        "sidebar.hideToolbarEntirely",
      ),
      ...icons.map((icon, index) =>
        rows.custom(icon.label, iconDescription(icon), (setting, disabled) =>
          mountIconRow(
            setting,
            context,
            icon,
            { index, count: icons.length },
            disabled || isToolbarHidden(plugin),
          ),
        ),
      ),
      {
        ...rows.custom(
          "Reset icon order & visibility",
          "",
          (setting, disabled) =>
            mountResetIconsButton(setting, plugin, refresh, disabled),
        ),
        searchable: false,
      },
    ],
  };
}

function createFeedIconsGroup(rows: RowBuilders): SettingDefinitionGroup {
  return {
    type: "group",
    heading: "Feed icons",
    items: [
      note(
        rows,
        "YouTube profile images",
        "YouTube RSS feeds do not provide channel profile images. Videos will always use the default video play icon.",
      ),
      ...DOMAIN_ICON_TOGGLES.map(({ settingName, settingDesc, settingKey }) =>
        rows.toggle(settingName, settingDesc, domainIconRowKey(settingKey)),
      ),
    ],
  };
}

function spacingGroup(
  heading: string,
  plugin: Plugin,
  { custom }: RowBuilders,
  refresh: () => void,
  sliders: {
    name: string;
    desc: string;
    key: SpacingKey;
    max: number;
  }[],
): SettingDefinitionGroup {
  return {
    type: "group",
    heading,
    items: sliders.map(({ name, desc, key, max }) =>
      custom(name, desc, (setting, disabled) =>
        mountSpacingSetting(
          setting,
          plugin,
          refresh,
          { key, min: 0, max, defaultValue: DEFAULT_SETTINGS.display[key] },
          disabled,
        ),
      ),
    ),
  };
}

export function createSidebarSettingsPage(
  plugin: Plugin,
  refresh: () => void = () => {},
): SettingDefinitionPage {
  const rows = createRowBuilders(plugin);
  return {
    type: "page",
    name: "Sidebar",
    items: [
      createSidebarGroup(rows),
      createUnreadBadgesGroup(plugin, rows, refresh),
      createIconVisibilityGroup(plugin, rows, refresh),
      createFeedIconsGroup(rows),
      spacingGroup("Sidebar padding", plugin, rows, refresh, [
        {
          name: "Left padding",
          desc: "Adjust left padding for folder and feed rows in the sidebar",
          key: "sidebarItemPaddingLeft",
          max: 40,
        },
        {
          name: "Right padding",
          desc: "Adjust right padding for folder and feed rows in the sidebar",
          key: "sidebarItemPaddingRight",
          max: 40,
        },
      ]),
      spacingGroup("Row spacing", plugin, rows, refresh, [
        {
          name: "Sidebar row spacing",
          desc: "Adjust the height between folder and feed rows in the sidebar",
          key: "sidebarRowSpacing",
          max: 44,
        },
        {
          name: "Sidebar row indentation",
          desc: "Adjust the indentation of feeds nested inside folders in the sidebar",
          key: "sidebarRowIndentation",
          max: 50,
        },
      ]),
    ],
  };
}
