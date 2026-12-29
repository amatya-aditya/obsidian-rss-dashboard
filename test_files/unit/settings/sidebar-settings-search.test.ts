import { beforeEach, describe, expect, it, vi } from "vitest";
import * as obsidian from "obsidian";
import { Setting } from "obsidian";
import type { SettingDefinitionRender } from "obsidian";
import {
  createSidebarSettingsPage,
  readSidebarSettingValue,
  writeSidebarSettingValue,
  type SidebarSettingsPagePlugin,
} from "../../../src/settings/sidebar-search-definitions";
import { SIDEBAR_ICONS } from "../../../src/utils/sidebar-icon-registry";
import { DEFAULT_SETTINGS } from "../../../src/types/types";
import type { RssDashboardSettings } from "../../../src/types/types";
import { showDomainIconToggleConfirm } from "../../../src/utils/domain-icon-helpers";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

vi.mock("../../../src/utils/domain-icon-helpers", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../../../src/utils/domain-icon-helpers")
  >()),
  showDomainIconToggleConfirm: vi.fn(async () => true),
}));

installObsidianDomPolyfills();

/** Group, name, the stored values the row edits, and its control key if declarative. */
const INVENTORY: [string, string, string[], string?][] = [
  [
    "Sidebar",
    "Hide default RSS icon",
    ["hideDefaultRssIcon"],
    "hideDefaultRssIcon",
  ],
  [
    "Sidebar",
    "Hide empty feeds/no unread articles",
    ["hideEmptyFeeds"],
    "hideEmptyFeeds",
  ],
  [
    "Sidebar",
    "Show feed fetch error badges",
    ["hideFeedFetchErrorBadges"],
    "showFeedFetchErrorBadges",
  ],
  [
    "Sidebar",
    "Show Queue in the sidebar",
    // On when absent, so the defaults do not list it.
    [],
    "showQueueInSidebar",
  ],
  [
    "Unread badges",
    "All feeds badge",
    ["showAllFeedsUnreadBadges", "allFeedsUnreadBadgeColor"],
  ],
  [
    "Unread badges",
    "Folders badge",
    ["showFolderUnreadBadges", "folderUnreadBadgeColor"],
  ],
  [
    "Unread badges",
    "Feeds badge",
    ["showFeedUnreadBadges", "feedUnreadBadgeColor"],
  ],
  [
    "Icon visibility",
    "Hide toolbar entirely",
    ["hideToolbarEntirely"],
    "hideToolbarEntirely",
  ],
  ...SIDEBAR_ICONS.map((icon): [string, string, string[]] => [
    "Icon visibility",
    icon.label,
    [icon.settingKey],
  ]),
  [
    "Feed icons",
    "Use site icons/favicons for RSS feeds",
    ["useDomainIconsRss"],
    "useDomainIconsRss",
  ],
  [
    "Feed icons",
    "Use album/show artwork for Podcast feeds",
    ["useDomainIconsPodcast"],
    "useDomainIconsPodcast",
  ],
  [
    "Feed icons",
    "Use profile images for Mastodon feeds",
    ["useDomainIconsMastodon"],
    "useDomainIconsMastodon",
  ],
  ["Sidebar padding", "Left padding", ["sidebarItemPaddingLeft"]],
  ["Sidebar padding", "Right padding", ["sidebarItemPaddingRight"]],
  ["Row spacing", "Sidebar row spacing", ["sidebarRowSpacing"]],
  ["Row spacing", "Sidebar row indentation", ["sidebarRowIndentation"]],
];

/** Stored under `display`, in the sidebar's area, with no row of its own. */
const EXCLUDED = [
  // Edited by the order arrows and drag handle inside each icon row.
  "iconOrder",
  // No toolbar icon is registered for it, and the tab never had a control.
  "hideIconDashboard",
  // Remembered defaults for the badge colors; the tab never had a control.
  "allFeedsUnreadBadgeDefaultColor",
  "folderUnreadBadgeDefaultColor",
  "feedUnreadBadgeDefaultColor",
];

/** Which stored display values belong to the Sidebar area. */
const SIDEBAR_STORED_KEY =
  /^(?!mobile)(.*)(sidebar|badge|icon|toolbar|emptyfeeds|fetcherror)/i;

function createPlugin(overrides: Record<string, unknown> = {}) {
  return {
    app: obsidian.App.createMock(),
    settings: JSON.parse(
      JSON.stringify(DEFAULT_SETTINGS),
    ) as RssDashboardSettings,
    isStorageWriteBlocked: false,
    isReadOnlyStorage: false,
    saveSettings: vi.fn(async () => {}),
    getDirectFeeds: vi.fn(async () => []),
    getActiveDashboardView: vi.fn(async () => null),
    ...overrides,
  };
}
type TestPlugin = ReturnType<typeof createPlugin>;

async function settle(): Promise<void> {
  for (let turn = 0; turn < 10; turn++) await Promise.resolve();
}

interface Row {
  name: string;
  searchable?: unknown;
  desc?: string;
  control?: { key: string; disabled?: boolean };
  render?: SettingDefinitionRender["render"];
}

function asPagePlugin(plugin: TestPlugin): SidebarSettingsPagePlugin {
  return plugin as unknown as SidebarSettingsPagePlugin;
}

function groups(plugin: TestPlugin, refresh: () => void = () => {}) {
  return createSidebarSettingsPage(asPagePlugin(plugin), refresh).items as {
    heading: string;
    items: Row[];
  }[];
}

function rows(plugin: TestPlugin, refresh?: () => void): [string, Row][] {
  return groups(plugin, refresh).flatMap((group) =>
    group.items.map((item) => [group.heading, item] as [string, Row]),
  );
}

function draw(
  plugin: TestPlugin,
  name: string,
  refresh: () => void = () => {},
): Setting {
  const row = rows(plugin, refresh).find(([, item]) => item.name === name)?.[1];
  const setting = new Setting(document.body.appendChild(createDiv()));
  row?.render?.(
    setting,
    {} as Parameters<SettingDefinitionRender["render"]>[1],
  );
  return setting;
}

function toggleOf(setting: Setting): HTMLElement {
  return setting.settingEl.querySelector<HTMLElement>(".checkbox-container")!;
}

describe("Sidebar page definitions", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    document.body.empty();
    vi.mocked(showDomainIconToggleConfirm).mockResolvedValue(true);
  });

  it("is a page named Sidebar, and the old view has no such tab", () => {
    const plugin = createPlugin();

    expect(createSidebarSettingsPage(asPagePlugin(plugin)).name).toBe(
      "Sidebar",
    );
  });

  it("lists each preference once, in its group", () => {
    const plugin = createPlugin();
    const listed = rows(plugin).filter(([, row]) => row.searchable !== false);

    expect(listed.map(([group, row]) => [group, row.name])).toEqual(
      INVENTORY.map(([group, name]) => [group, name]),
    );
    for (const [, name, , controlKey] of INVENTORY) {
      const row = listed.find(([, item]) => item.name === name)?.[1];
      if (controlKey) expect(row?.control?.key).toBe(`sidebar.${controlKey}`);
    }
  });

  it("accounts for every stored Sidebar value, so a new one needs a row", () => {
    const stored = Object.keys(DEFAULT_SETTINGS.display).filter((key) =>
      SIDEBAR_STORED_KEY.test(key),
    );

    expect(
      [...INVENTORY.flatMap(([, , keys]) => keys), ...EXCLUDED].sort(),
    ).toEqual(stored.sort());
  });

  it("keeps the notes and the reset button out of Settings search", () => {
    const plugin = createPlugin();
    const hidden = rows(plugin)
      .filter(([, row]) => row.searchable === false)
      .map(([, row]) => row.name);

    expect(hidden).toContain("Reset icon order & visibility");
    expect(hidden).toContain("YouTube profile images");
    expect(hidden.length).toBeGreaterThanOrEqual(3);
  });

  it("reads and writes the declarative toggles on their stored values", async () => {
    const plugin = createPlugin();
    const page = asPagePlugin(plugin);

    expect(
      readSidebarSettingValue(page, "sidebar.showFeedFetchErrorBadges"),
    ).toBe(true);
    await writeSidebarSettingValue(
      page,
      "sidebar.showFeedFetchErrorBadges",
      false,
    );
    expect(plugin.settings.display.hideFeedFetchErrorBadges).toBe(true);

    await writeSidebarSettingValue(page, "sidebar.hideEmptyFeeds", true);
    expect(plugin.settings.display.hideEmptyFeeds).toBe(true);
    expect(plugin.saveSettings).toHaveBeenCalledTimes(2);
  });

  it("changes nothing while storage is blocked, and disables the toggles", async () => {
    const plugin = createPlugin({
      isStorageWriteBlocked: true,
      isReadOnlyStorage: true,
    });

    expect(
      await writeSidebarSettingValue(
        asPagePlugin(plugin),
        "sidebar.hideEmptyFeeds",
        true,
      ),
    ).toBe(false);
    expect(plugin.saveSettings).not.toHaveBeenCalled();
    expect(plugin.settings.display.hideEmptyFeeds).toBe(false);
    expect(
      rows(plugin)
        .filter(([, row]) => row.control)
        .every(([, row]) => row.control?.disabled === true),
    ).toBe(true);
  });

  it("asks the page to redraw after hiding the toolbar, so the icon rows follow", async () => {
    const plugin = createPlugin();

    expect(
      await writeSidebarSettingValue(
        asPagePlugin(plugin),
        "sidebar.hideToolbarEntirely",
        true,
      ),
    ).toBe(true);
  });

  it("puts a feed icon toggle back when its clearing prompt is declined", async () => {
    const plugin = createPlugin();
    plugin.settings.display.useDomainIconsRss = true;
    vi.mocked(showDomainIconToggleConfirm).mockResolvedValue(false);

    const redraw = await writeSidebarSettingValue(
      asPagePlugin(plugin),
      "sidebar.useDomainIconsRss",
      false,
    );

    expect(redraw).toBe(true);
    expect(plugin.settings.display.useDomainIconsRss).toBe(true);
    expect(plugin.saveSettings).not.toHaveBeenCalled();
  });

  it("turns a feed icon toggle off once its clearing prompt is accepted", async () => {
    const plugin = createPlugin();
    plugin.settings.display.useDomainIconsPodcast = true;

    await writeSidebarSettingValue(
      asPagePlugin(plugin),
      "sidebar.useDomainIconsPodcast",
      false,
    );

    expect(plugin.settings.display.useDomainIconsPodcast).toBe(false);
    expect(plugin.saveSettings).toHaveBeenCalled();
  });

  it("keeps each badge row's toggle label and saves its color", async () => {
    const plugin = createPlugin();
    const setting = draw(plugin, "Folders badge");
    const text = setting.settingEl.querySelector<HTMLInputElement>(
      'input[aria-label="Folders badge hex color"]',
    )!;

    expect(
      setting.settingEl.querySelector('[aria-label="Show Folders badge"]'),
    ).not.toBeNull();
    text.value = "#123456";
    text.dispatchEvent(new Event("input"));
    await settle();

    expect(plugin.settings.display.folderUnreadBadgeColor).toBe("#123456");
  });

  it("saves nothing from rows drawn before storage became blocked", async () => {
    const refresh = vi.fn();
    const plugin = createPlugin();
    const badge = draw(plugin, "Feeds badge", refresh);
    const icon = draw(plugin, SIDEBAR_ICONS[0].label, refresh);
    const reset = draw(plugin, "Reset icon order & visibility", refresh);
    const slider = draw(
      plugin,
      "Left padding",
      refresh,
    ).settingEl.querySelector<HTMLInputElement>('input[type="range"]')!;

    plugin.isStorageWriteBlocked = true;
    toggleOf(badge).click();
    toggleOf(icon).click();
    reset.settingEl
      .querySelectorAll("button")
      .forEach((button) => button.click());
    slider.value = "12";
    slider.dispatchEvent(new Event("input"));
    slider.dispatchEvent(new Event("change"));
    await settle();

    expect(plugin.saveSettings).not.toHaveBeenCalled();
    expect(plugin.settings.display.sidebarItemPaddingLeft).toBe(2);
    expect(plugin.settings.display.showFeedUnreadBadges).toBe(true);
    expect(refresh).toHaveBeenCalled();
  });

  it("saves no badge color from the hex box or picker once storage is blocked", async () => {
    const refresh = vi.fn();
    const plugin = createPlugin();
    const setting = draw(plugin, "Folders badge", refresh);
    const text = setting.settingEl.querySelector<HTMLInputElement>(
      'input[aria-label="Folders badge hex color"]',
    )!;
    const picker = setting.settingEl.querySelector<HTMLInputElement>(
      'input[type="color"]',
    )!;

    plugin.isStorageWriteBlocked = true;
    text.value = "#123456";
    text.dispatchEvent(new Event("input"));
    picker.value = "#654321";
    picker.dispatchEvent(new Event("input"));
    picker.dispatchEvent(new Event("change"));
    await settle();

    expect(plugin.saveSettings).not.toHaveBeenCalled();
    expect(plugin.settings.display.folderUnreadBadgeColor).not.toBe("#123456");
    expect(plugin.settings.display.folderUnreadBadgeColor).not.toBe("#654321");
  });

  it("keeps a feed icon on when storage becomes blocked during its clearing prompt", async () => {
    const plugin = createPlugin();
    plugin.settings.display.useDomainIconsRss = true;
    vi.mocked(showDomainIconToggleConfirm).mockImplementation(async () => {
      plugin.isStorageWriteBlocked = true;
      return true;
    });

    await writeSidebarSettingValue(
      asPagePlugin(plugin),
      "sidebar.useDomainIconsRss",
      false,
    );

    expect(plugin.settings.display.useDomainIconsRss).toBe(true);
    expect(plugin.saveSettings).not.toHaveBeenCalled();
  });

  it("gives a row with no description just the read-only reason", () => {
    const plugin = createPlugin({
      isStorageWriteBlocked: true,
      isReadOnlyStorage: true,
    });
    const reset = rows(plugin).find(
      ([, item]) => item.name === "Reset icon order & visibility",
    )![1];

    expect(reset.desc).toMatch(/^[^\s.]/);
    expect(reset.desc).not.toMatch(/^\.|^\s/);
  });

  it("disables the icon rows while the toolbar is hidden", () => {
    const plugin = createPlugin();
    plugin.settings.display.hideToolbarEntirely = true;
    const icon = draw(plugin, SIDEBAR_ICONS[0].label);

    expect(
      icon.settingEl.querySelector<HTMLButtonElement>(
        ".rss-dashboard-icon-order-btn",
      )?.disabled,
    ).toBe(true);
    expect(icon.settingEl.classList.contains("is-disabled")).toBe(true);
  });

  it("moves an icon up through its arrow, saves, and redraws", async () => {
    const refresh = vi.fn();
    const plugin = createPlugin();
    const second = plugin.settings.display.iconOrder[1];
    const label = SIDEBAR_ICONS.find((icon) => icon.id === second)!.label;
    const setting = draw(plugin, label, refresh);

    setting.settingEl
      .querySelector<HTMLButtonElement>(`[aria-label="Move ${label} up"]`)!
      .click();
    await settle();

    expect(plugin.settings.display.iconOrder[0]).toBe(second);
    expect(plugin.saveSettings).toHaveBeenCalled();
    expect(refresh).toHaveBeenCalled();
  });

  it("resets the order and visibility and redraws", async () => {
    const refresh = vi.fn();
    const plugin = createPlugin();
    plugin.settings.display.hideIconSearch = true;
    plugin.settings.display.hideIconToggleSidebar = false;
    plugin.settings.display.hideToolbarEntirely = true;
    plugin.settings.display.iconOrder = [
      ...plugin.settings.display.iconOrder,
    ].reverse();
    const reset = draw(plugin, "Reset icon order & visibility", refresh);

    reset.settingEl.querySelector("button")!.click();
    await settle();

    expect(plugin.settings.display.hideIconSearch).toBe(false);
    expect(plugin.settings.display.hideIconToggleSidebar).toBe(true);
    expect(plugin.settings.display.hideToolbarEntirely).toBe(false);
    expect(plugin.settings.display.iconOrder).toEqual(
      DEFAULT_SETTINGS.display.iconOrder,
    );
    expect(refresh).toHaveBeenCalled();
  });
});
