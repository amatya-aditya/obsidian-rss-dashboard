/** Native Display settings page: every Display preference, searchable. */
import type {
  Setting,
  SettingDefinition,
  SettingDefinitionGroup,
  SettingDefinitionItem,
} from "obsidian";
import { DEFAULT_SETTINGS } from "../types/types";
import type { RssDashboardSettings } from "../types/types";
import {
  loadLeftHandedLayout,
  saveLeftHandedLayout,
} from "../utils/left-handed-layout";
import { prefersReducedMotion } from "../utils/motion-preference";
import { formatDateWithRelative } from "../utils/platform-utils";
import {
  addArticleTitleSizeSlider,
  addCardSpacingSlider,
  addCardsPerRowSlider,
  addClearImageCacheButton,
  addImageCacheLimitSlider,
  describeImageCacheSize,
  type DisplaySectionsPlugin,
} from "./tabs/display-settings-sections";
import {
  addStartupFiltersButton,
  type StartupFiltersPlugin,
} from "./tabs/display-startup-filters-menu";

export type DisplaySettingsPagePlugin = DisplaySectionsPlugin &
  StartupFiltersPlugin & {
    isStorageWriteBlocked: boolean;
    isReadOnlyStorage: boolean;
    applyReaderFormatToOpenViews(): Promise<void>;
  };

export interface DisplaySettingDefinitionOptions {
  plugin: DisplaySettingsPagePlugin;
  /** Redraws the page after an action changes what it shows. */
  refresh: () => void;
  renderLegacySettings: (setting: Setting) => void | (() => void);
}

const LEGACY_SETTINGS_HEADING = "All settings";
const READ_ONLY_REASON = "Unavailable while vault storage is read-only.";
const FILES_ARRIVING_REASON = "Unavailable while synced files are arriving.";

/** A sample of the absolute article date format, so the example cannot drift from it. */
const ABSOLUTE_DATE_EXAMPLE = formatDateWithRelative(
  new Date(2026, 4, 9, 11, 39),
).title;

interface Binding {
  read(plugin: DisplaySettingsPagePlugin): unknown;
  write(plugin: DisplaySettingsPagePlugin, value: unknown): Promise<void>;
  /** Other rows' disabled state depends on this value. */
  updatesRows?: boolean;
}

async function rerenderDashboard(
  plugin: DisplaySettingsPagePlugin,
): Promise<void> {
  const view = await plugin.getActiveDashboardView();
  if (!view) return;
  await plugin.app.workspace.revealLeaf(view.leaf);
  view.render();
}

type DisplayKey = keyof RssDashboardSettings["display"];
type ReaderKey = keyof RssDashboardSettings["readerFormat"];

function setDisplay(
  plugin: DisplaySettingsPagePlugin,
  key: DisplayKey,
  value: unknown,
): void {
  (plugin.settings.display as unknown as Record<string, unknown>)[key] = value;
}

/** A display.* value that is saved and, by default, redraws the Dashboard. */
function displayBinding(
  key: DisplayKey,
  afterSave: (
    plugin: DisplaySettingsPagePlugin,
  ) => Promise<void> = rerenderDashboard,
): Binding {
  return {
    read: (plugin) =>
      plugin.settings.display[key] ?? DEFAULT_SETTINGS.display[key],
    write: async (plugin, value) => {
      setDisplay(plugin, key, value);
      await plugin.saveSettings();
      await afterSave(plugin);
    },
  };
}

function readerBinding(key: ReaderKey): Binding {
  return {
    // Dropdown values are strings; the two percentages are stored as numbers.
    read: (plugin) =>
      String(
        plugin.settings.readerFormat[key] ?? DEFAULT_SETTINGS.readerFormat[key],
      ),
    write: async (plugin, value) => {
      (plugin.settings.readerFormat as unknown as Record<string, unknown>)[
        key
      ] =
        typeof DEFAULT_SETTINGS.readerFormat[key] === "number"
          ? Number(value)
          : value;
      await plugin.saveSettings();
      await plugin.applyReaderFormatToOpenViews();
    },
  };
}

const saveOnly = async (): Promise<void> => {};

const BINDINGS: Record<string, Binding> = {
  "display.showCoverImage": {
    ...displayBinding("showCoverImage"),
    updatesRows: true,
  },
  "display.showFetchAllCoversButton": displayBinding(
    "showFetchAllCoversButton",
  ),
  "display.allowImageCaching": {
    read: (plugin) => plugin.settings.display.allowImageCaching,
    write: async (plugin, value) => {
      await plugin.setImageCachingEnabled(value as boolean);
      await rerenderDashboard(plugin);
    },
  },
  "display.imageCacheUnlimited": {
    read: (plugin) => plugin.settings.display.imageCacheUnlimited,
    write: (plugin, value) =>
      plugin.setImageCacheLimit(
        plugin.settings.display.imageCacheLimitMiB,
        value as boolean,
      ),
    updatesRows: true,
  },
  "display.showSummary": displayBinding("showSummary"),
  "display.cardPressAnimation": displayBinding(
    "cardPressAnimation",
    async (plugin) => {
      const view = await plugin.getActiveDashboardView();
      view?.refreshCardPressAnimation?.();
    },
  ),
  "display.showFilterStatusBar": displayBinding("showFilterStatusBar"),
  "display.showVersionInStatusBar": {
    read: (plugin) => plugin.settings.display.showVersionInStatusBar,
    write: async (plugin, value) => {
      await plugin.versionStatusBar?.setEnabled(value as boolean);
    },
  },
  "display.paginationPosition": displayBinding("paginationPosition"),
  "display.autoMarkReadOnOpen": displayBinding("autoMarkReadOnOpen", saveOnly),
  "display.articleDateStyle": displayBinding("articleDateStyle"),
  // Per device, so it is kept outside the synced settings.
  "display.leftHandedLayout": {
    read: (plugin) => loadLeftHandedLayout(plugin.app),
    write: async (plugin, value) => {
      saveLeftHandedLayout(plugin.app, value as boolean);
      await rerenderDashboard(plugin);
    },
  },
  "display.showFetchedContentFirst": displayBinding(
    "showFetchedContentFirst",
    saveOnly,
  ),
  "readerFormat.fontScalePct": readerBinding("fontScalePct"),
  "readerFormat.lineHeightPct": readerBinding("lineHeightPct"),
  "readerFormat.fontFamily": readerBinding("fontFamily"),
  "readerFormat.textAlign": readerBinding("textAlign"),
  "readerFormat.paragraphSpacing": readerBinding("paragraphSpacing"),
  "display.mobileShowCardToolbar": displayBinding("mobileShowCardToolbar"),
  "display.mobileShowListToolbar": displayBinding("mobileShowListToolbar"),
  "display.mobileListToolbarStyle": displayBinding("mobileListToolbarStyle"),
};

export function readDisplaySettingValue(
  plugin: DisplaySettingsPagePlugin,
  key: string,
): unknown {
  return BINDINGS[key]?.read(plugin);
}

/** Returns true when the change affects how other rows are drawn. */
export async function writeDisplaySettingValue(
  plugin: DisplaySettingsPagePlugin,
  key: string,
  value: unknown,
): Promise<boolean> {
  const binding = BINDINGS[key];
  if (!binding) throw new Error(`Unknown settings path: ${key}`);
  if (plugin.isStorageWriteBlocked) return false;
  await binding.write(plugin, value);
  return binding.updatesRows ?? false;
}

function percentOptions(values: number[]): Record<string, string> {
  return Object.fromEntries(values.map((n) => [String(n), `${n}%`]));
}

type RowBuilders = ReturnType<typeof createRowBuilders>;

/** Row factories that share the page's read-only state. */
function createRowBuilders(plugin: DisplaySettingsPagePlugin) {
  const blocked = plugin.isStorageWriteBlocked;
  const blockedReason = plugin.isReadOnlyStorage
    ? READ_ONLY_REASON
    : FILES_ARRIVING_REASON;
  const describe = (desc: string, reason?: string): string => {
    const why = blocked ? blockedReason : reason;
    return why ? `${desc.replace(/\.?$/, ".")} ${why}` : desc;
  };

  const toggle = (
    name: string,
    desc: string,
    key: string,
    reason?: string,
  ): SettingDefinition => ({
    name,
    desc: describe(desc, reason),
    control: {
      type: "toggle",
      key,
      disabled: blocked || reason !== undefined,
    },
  });
  const dropdown = (
    name: string,
    desc: string,
    key: string,
    options: Record<string, string>,
  ): SettingDefinition => ({
    name,
    desc: describe(desc),
    control: { type: "dropdown", key, options, disabled: blocked },
  });
  const custom = (
    name: string,
    desc: string,
    add: (setting: Setting, disabled: boolean) => void | (() => void),
    reason?: string,
  ): SettingDefinition => ({
    name,
    desc: describe(desc, reason),
    render: (setting) => {
      // Named first: the slider labels its inputs from the row name.
      setting.setName(name).setDesc(describe(desc, reason));
      return add(setting, blocked || reason !== undefined);
    },
  });

  return { toggle, dropdown, custom };
}

function createDashboardGroup(
  plugin: DisplaySettingsPagePlugin,
  rows: RowBuilders,
  refresh: () => void,
): SettingDefinitionGroup {
  const { toggle, dropdown, custom } = rows;
  const display = plugin.settings.display;
  const pressDesc = "Cards shrink slightly while pressed on touch devices";

  return {
    type: "group",
    heading: "Dashboard",
    items: [
      toggle(
        "Show cover images",
        "Display cover-image previews in dashboard card and feed views. Turning this off reduces remote image loading and can improve browsing performance.",
        "display.showCoverImage",
      ),
      toggle(
        "Show fetch all covers button",
        "Show a button in the dashboard header that fetches cover images for every card on the page. It needs cover images to be shown.",
        "display.showFetchAllCoversButton",
        display.showCoverImage ? undefined : "Show cover images is off.",
      ),
      toggle(
        "Allow image caching",
        "Store card and feed preview images locally to improve browsing performance. Each image is limited to one megabyte and uses additional vault storage. RSS Dashboard does not include this cache in feed or settings sync, but a sync tool that copies plugin files may copy it.",
        "display.allowImageCaching",
      ),
      custom(
        "Image cache limit",
        "Maximum storage for cached dashboard preview images, in MiB. Lowering this limit removes least-recently-used cached images immediately.",
        (setting, disabled) =>
          addImageCacheLimitSlider(setting, plugin, disabled),
        display.imageCacheUnlimited ? "No cache size limit is on." : undefined,
      ),
      toggle(
        "No cache size limit",
        "Do not limit total image-cache storage. The one-megabyte limit for each image still applies.",
        "display.imageCacheUnlimited",
      ),
      // An action, not a preference: unsearchable, and usable while read-only.
      {
        name: "Clear image cache",
        desc: describeImageCacheSize(plugin),
        searchable: false,
        render: (setting) => {
          setting.setName("Clear image cache");
          return addClearImageCacheButton(setting, plugin, refresh);
        },
      },
      toggle(
        "Show summary",
        "Display the content summary in card view and feed view",
        "display.showSummary",
      ),
      custom(
        "Cards per row",
        "Set card columns in dashboard card view (0 = auto)",
        (setting, disabled) => addCardsPerRowSlider(setting, plugin, disabled),
      ),
      custom(
        "Card spacing",
        "Adjust the spacing between cards in dashboard card view",
        (setting, disabled) => addCardSpacingSlider(setting, plugin, disabled),
      ),
      custom(
        "Article title size",
        "Scale the title text in the dashboard article list (card, list, and feed views)",
        (setting, disabled) =>
          addArticleTitleSizeSlider(setting, plugin, disabled),
      ),
      toggle(
        "Card press animation",
        // The host window decides reduced motion; no element exists yet.
        prefersReducedMotion(window)
          ? `${pressDesc}. Off while your system reduces motion`
          : pressDesc,
        "display.cardPressAnimation",
      ),
      toggle(
        "Show filter status bar",
        "Show the dashboard status bar with retrieved and filtered article counts",
        "display.showFilterStatusBar",
      ),
      toggle(
        "Show version in status bar",
        "Display the plugin version, build identifier, and build timestamp in Obsidian's status bar.",
        "display.showVersionInStatusBar",
      ),
      dropdown(
        "Pagination position",
        "Choose whether dashboard pagination appears above or below the articles",
        "display.paginationPosition",
        { bottom: "Bottom", top: "Top" },
      ),
      toggle(
        'Automatically mark article "read" upon opening',
        "When an article is opened, it will be automatically marked as read",
        "display.autoMarkReadOnOpen",
      ),
      dropdown(
        "Article date display",
        `Choose whether article dates are shown as relative ('2 days ago') or absolute ('${ABSOLUTE_DATE_EXAMPLE}').`,
        "display.articleDateStyle",
        {
          relative: "Relative (e.g. '2 days ago')",
          absolute: `Absolute (e.g. '${ABSOLUTE_DATE_EXAMPLE}')`,
        },
      ),
      toggle(
        "Left-handed layout",
        "Mirror the article footer in card and feed view so the read action sits within left-thumb reach on the right. This setting is per device. Turning it on here does not change your other devices.",
        "display.leftHandedLayout",
      ),
      custom(
        "Startup filters",
        "Choose which status and tag filters to apply when opening the dashboard. With and, an article must match every selected filter; with or, matching any one is enough. Applying also resets the default filter to all.",
        (setting, disabled) =>
          addStartupFiltersButton(setting, plugin, disabled),
      ),
    ],
  };
}

function addResetReaderFormatButton(
  setting: Setting,
  plugin: DisplaySettingsPagePlugin,
  refresh: () => void,
  disabled: boolean,
): void {
  setting.addButton((button) =>
    button
      .setButtonText("Reset")
      .setDisabled(disabled)
      .onClick(async () => {
        // Storage can become blocked while the row is on screen.
        if (!plugin.isStorageWriteBlocked) {
          plugin.settings.readerFormat = { ...DEFAULT_SETTINGS.readerFormat };
          await plugin.saveSettings();
          await plugin.applyReaderFormatToOpenViews();
        }
        refresh();
      }),
  );
}

/** The Reader rows, shared by the native page and the Reader settings modal. */
export function createReaderGroup(
  plugin: DisplaySettingsPagePlugin,
  refresh: () => void,
  rows: RowBuilders = createRowBuilders(plugin),
): SettingDefinitionGroup {
  const { toggle, dropdown, custom } = rows;
  return {
    type: "group",
    heading: "Reader",
    items: [
      toggle(
        "Show fetched content first",
        "Open articles on the fetched page instead of the RSS content once it loads. An article you have already started reading stays on the RSS content. A feed can override this in its feed options.",
        "display.showFetchedContentFirst",
      ),
      dropdown(
        "Font size",
        "Choose the reader body font size preset",
        "readerFormat.fontScalePct",
        percentOptions([80, 90, 100, 110, 120, 130, 150, 175, 200]),
      ),
      dropdown(
        "Line height",
        "Choose the reader line height preset",
        "readerFormat.lineHeightPct",
        percentOptions([100, 110, 120, 130, 140, 150, 160, 180, 200]),
      ),
      dropdown(
        "Font",
        "Choose the reader font family",
        "readerFormat.fontFamily",
        {
          default: "Theme default",
          serif: "Serif",
          sans: "Sans",
          mono: "Mono",
        },
      ),
      dropdown(
        "Alignment",
        "Choose how reader paragraphs align",
        "readerFormat.textAlign",
        { justify: "Justify", left: "Left" },
      ),
      dropdown(
        "Paragraph spacing",
        "Choose the spacing between reader paragraphs",
        "readerFormat.paragraphSpacing",
        {
          default: "Theme default",
          tight: "Tight",
          normal: "Normal",
          loose: "Loose",
        },
      ),
      {
        ...custom(
          "Reset reader format",
          "Restore the reader format defaults",
          (setting, disabled) =>
            addResetReaderFormatButton(setting, plugin, refresh, disabled),
        ),
        searchable: false,
      },
    ],
  };
}

function createMobileToolbarGroup(rows: RowBuilders): SettingDefinitionGroup {
  const { toggle, dropdown } = rows;
  return {
    type: "group",
    heading: "Mobile toolbar",
    items: [
      toggle(
        "Show toolbar in card view (mobile)",
        "Show per-article action buttons in card view on mobile",
        "display.mobileShowCardToolbar",
      ),
      toggle(
        "Show toolbar in list view",
        "Show per-article action buttons in list view",
        "display.mobileShowListToolbar",
      ),
      dropdown(
        "List toolbar style",
        "Choose how action buttons are laid out in list view, on desktop and mobile. Minimal shows only the read toggle; save, star, and tags stay in the right-click menu and the article header.",
        "display.mobileListToolbarStyle",
        {
          "left-grid": "Left grid (2x2)",
          "bottom-row": "Bottom row",
          minimal: "Minimal (read/unread only)",
        },
      ),
    ],
  };
}

function createDisplayPageGroups(
  plugin: DisplaySettingsPagePlugin,
  refresh: () => void,
): SettingDefinitionGroup[] {
  const rows = createRowBuilders(plugin);
  return [
    createDashboardGroup(plugin, rows, refresh),
    createReaderGroup(plugin, refresh, rows),
    createMobileToolbarGroup(rows),
  ];
}

export function createDisplaySettingDefinitions(
  options: DisplaySettingDefinitionOptions,
): SettingDefinitionItem[] {
  const { plugin, refresh, renderLegacySettings } = options;
  return [
    {
      type: "page",
      name: "Display",
      items: createDisplayPageGroups(plugin, refresh),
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
