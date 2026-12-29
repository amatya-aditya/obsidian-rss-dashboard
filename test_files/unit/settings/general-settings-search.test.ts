import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as obsidian from "obsidian";
import {
  Platform,
  Setting,
  __resetObsidianVersion,
  __setObsidianVersion,
} from "obsidian";
import type { SettingDefinitionRender } from "obsidian";
import {
  createGeneralSettingsPage,
  isGeneralSettingKey,
  readGeneralSettingValue,
  writeGeneralSettingValue,
  type GeneralSettingsPagePlugin,
} from "../../../src/settings/general-search-definitions";
import { RetentionChangeConfirmModal } from "../../../src/settings/modals/settings-modals";
import { DEFAULT_SETTINGS } from "../../../src/types/types";
import type { RssDashboardSettings } from "../../../src/types/types";
import { ProxyCheckStore } from "../../../src/utils/proxy-check";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
installObsidianDomPolyfills();

/** Group, row name and the stored values it edits, in page order. */
const INVENTORY: [string, string, string[]][] = [
  ["View style and locations", "View style", ["viewStyle"]],
  ["View style and locations", "Dashboard view location", ["viewLocation"]],
  ["View style and locations", "Reader view location", ["readerViewLocation"]],
  [
    "View style and locations",
    "Saved article open location",
    ["savedArticleOpenLocation"],
  ],
  ["View style and locations", "Use web viewer", ["useWebViewer"]],
  [
    "View style and locations",
    "Results shown per page",
    [
      "allArticlesPageSize",
      "unreadArticlesPageSize",
      "readArticlesPageSize",
      "savedArticlesPageSize",
      "starredArticlesPageSize",
    ],
  ],
  ["Global feeds", "Auto-refresh interval", ["refreshInterval"]],
  ["Global feeds", "Startup refresh delay", ["startupRefreshDelaySeconds"]],
  ["Global feeds", "Feed refresh timeout", ["feedRefreshTimeoutSeconds"]],
  ["Global feeds", "Max item limit", ["maxItems"]],
  // Optional and on when absent, so it has no stored default.
  ["Global feeds", "Kagi in Discover", []],
  ["Global feeds", "Apple Podcasts in Discover", []],
  ["Global feeds", "Bear Blog in Discover", []],
  [
    "Data retention",
    "Default auto delete duration (new feeds)",
    ["defaultAutoDeleteDuration"],
  ],
  [
    "Data retention",
    "Use first-seen date for undated items",
    ["useFirstSeenDateFallback"],
  ],
  [
    "Protected from auto-deletion",
    "Protect starred articles",
    ["protectStarred"],
  ],
  ["Protected from auto-deletion", "Protect saved articles", ["protectSaved"]],
  [
    "Protected from auto-deletion",
    "Protect tagged articles",
    ["protectTagged"],
  ],
  [
    "Protected from auto-deletion",
    "Protect unread articles",
    ["protectUnread"],
  ],
  ["Proxy", "Enable CORS proxy", ["corsProxyEnabled"]],
  ["Proxy", "Proxy URL", ["corsProxyUrl"]],
];
const MOBILE_ONLY: [string, string, string[]][] = [
  ["Mobile navigation", "Swipe between panels", ["display.swipeBetweenPanels"]],
  ["Mobile navigation", "Swipe article rows", ["display.articleRowSwipes"]],
];
/** Stored values the page does not edit. */
const EXCLUDED = [
  // Written by refreshes, never chosen.
  "lastRefreshTimestamp",
  "lastGlobalRefreshCompletedAt",
];

function createPlugin(
  overrides: Record<string, unknown> = {},
  tweak?: (settings: RssDashboardSettings) => void,
) {
  const settings = JSON.parse(
    JSON.stringify(DEFAULT_SETTINGS),
  ) as RssDashboardSettings;
  tweak?.(settings);
  return {
    app: obsidian.App.createMock(),
    settings,
    isStorageWriteBlocked: false,
    isReadOnlyStorage: false,
    settingTab: null,
    proxyCheckStore: new ProxyCheckStore(),
    saveSettings: vi.fn(async () => {}),
    getActiveDashboardView: vi.fn(async () => null),
    importPortableDataBundleFromFile: vi.fn(),
    exportPortableDataBundle: vi.fn(),
    applyFeedLimitsToAllFeeds: vi.fn(async () => {}),
    refreshFeeds: vi.fn(async () => {}),
    openShortcutHelp: vi.fn(),
    ...overrides,
  };
}
type TestPlugin = ReturnType<typeof createPlugin>;
const asPage = (plugin: TestPlugin) =>
  plugin as unknown as GeneralSettingsPagePlugin;

interface Row {
  name: string;
  searchable?: unknown;
  control?: { key: string; disabled?: boolean };
  render?: SettingDefinitionRender["render"];
}

function rows(
  plugin: TestPlugin,
  refresh?: () => void,
): [string | undefined, Row][] {
  const page = createGeneralSettingsPage(asPage(plugin), refresh);
  return (page.items as { heading?: string; items: Row[] }[]).flatMap((group) =>
    group.items.map((item): [string | undefined, Row] => [group.heading, item]),
  );
}

function draw(plugin: TestPlugin, name: string, refresh?: () => void) {
  const row = rows(plugin, refresh).find(([, item]) => item.name === name)?.[1];
  const setting = new Setting(document.body.appendChild(createDiv()));
  row?.render?.(
    setting,
    {} as Parameters<SettingDefinitionRender["render"]>[1],
  );
  return setting.settingEl;
}

async function settle(): Promise<void> {
  for (let turn = 0; turn < 10; turn++) await Promise.resolve();
}

function choose(select: HTMLSelectElement, value: string): void {
  select.value = value;
  select.dispatchEvent(new Event("change"));
}

describe("General page definitions", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    document.body.empty();
    Platform.isMobile = false;
  });
  afterEach(() => {
    Platform.isMobile = false;
  });

  it("is a page named General, and the old view has no such tab", () => {
    const page = createGeneralSettingsPage(asPage(createPlugin()));

    expect(page.name).toBe("General");
  });

  it("lists each preference once, in its group", () => {
    const listed = rows(createPlugin()).filter(
      ([, row]) => row.searchable !== false,
    );

    expect(listed.map(([group, row]) => [group, row.name])).toEqual(
      INVENTORY.map(([group, name]) => [group, name]),
    );
  });

  it("accounts for every stored general value, so a new one needs a row", () => {
    const pattern =
      /PageSize$|^protect|refresh|^cors|AutoDelete|maxItems|ViewLocation|viewStyle|OpenLocation|WebViewer|FirstSeen/i;
    const stored = [
      ...Object.keys(DEFAULT_SETTINGS).filter((key) => pattern.test(key)),
      ...Object.keys(DEFAULT_SETTINGS.display)
        .filter((key) => /swipe/i.test(key))
        .map((key) => `display.${key}`),
    ];
    const covered = [...INVENTORY, ...MOBILE_ONLY].flatMap(
      ([, , keys]) => keys,
    );

    expect([...covered, ...EXCLUDED].sort()).toEqual(stored.sort());
  });

  it("keeps the shortcuts button and proxy check out of Settings search", () => {
    const hidden = rows(createPlugin({}, (s) => (s.corsProxyEnabled = true)))
      .filter(([, row]) => row.searchable === false)
      .map(([, row]) => row.name);

    expect(hidden).toEqual(["Keyboard shortcuts", "Test proxy connections"]);
  });

  it("shows the Proxy URL rows only while the CORS proxy is on", () => {
    const names = (enabled: boolean) =>
      rows(createPlugin({}, (s) => (s.corsProxyEnabled = enabled))).map(
        ([, row]) => row.name,
      );

    expect(names(false)).not.toContain("Proxy URL");
    expect(names(true)).toContain("Proxy URL");
  });

  it("has no Swipe between panels row, or group, on desktop", () => {
    expect(rows(createPlugin()).map(([, row]) => row.name)).not.toContain(
      "Swipe between panels",
    );
    expect(rows(createPlugin()).map(([group]) => group)).not.toContain(
      "Mobile navigation",
    );
  });

  it("lists Swipe between panels on mobile, right after the view group", () => {
    Platform.isMobile = true;
    const listed = rows(createPlugin());

    expect(
      listed.find(([, row]) => row.name === "Swipe between panels")?.[0],
    ).toBe("Mobile navigation");
    const groups = [...new Set(listed.map(([group]) => group))];
    expect(groups.slice(0, 2)).toEqual([
      "View style and locations",
      "Mobile navigation",
    ]);
  });

  describe("ways to open the dashboard on a phone", () => {
    const BAR_ROW = "Open from the bottom bar";
    const LINK_ROW = "Open from the home screen";
    const names = () => rows(createPlugin()).map(([, row]) => row.name);

    afterEach(() => {
      Platform.isPhone = false;
      __resetObsidianVersion();
    });

    it("lists them under Mobile navigation on a phone", () => {
      __setObsidianVersion("1.16.2");
      Platform.isMobile = true;
      Platform.isPhone = true;

      const listed = rows(createPlugin())
        .filter(([group]) => group === "Mobile navigation")
        .map(([, row]) => row.name);

      expect(listed).toEqual([
        "Swipe between panels",
        "Swipe article rows",
        BAR_ROW,
        LINK_ROW,
      ]);
    });

    it("lists neither on a tablet or on desktop", () => {
      __setObsidianVersion("1.16.2");
      expect(names()).not.toContain(LINK_ROW);

      Platform.isMobile = true;
      expect(names()).not.toContain(BAR_ROW);
      expect(names()).not.toContain(LINK_ROW);
    });

    it("leaves out the bottom bar where Obsidian cannot change it", () => {
      __setObsidianVersion("1.16.1");
      Platform.isMobile = true;
      Platform.isPhone = true;

      expect(names()).not.toContain(BAR_ROW);
      expect(names()).toContain(LINK_ROW);
    });

    it("copies a link that names the vault, also while storage is blocked", async () => {
      Platform.isMobile = true;
      Platform.isPhone = true;
      const writeText = vi.fn(async () => {});
      vi.stubGlobal("navigator", { clipboard: { writeText } });
      const plugin = createPlugin({ isStorageWriteBlocked: true });
      plugin.app.vault.getName = () => "My vault";

      const button = draw(plugin, LINK_ROW).querySelector("button");
      expect(button?.textContent).toBe("Copy link");
      expect(button?.disabled).toBe(false);
      button?.click();
      await settle();

      expect(writeText).toHaveBeenCalledWith(
        "obsidian://rss-dashboard?vault=My%20vault",
      );
      vi.unstubAllGlobals();
    });
  });

  it("owns the general. keys and reads and writes them through bindings", async () => {
    const plugin = createPlugin();

    expect(isGeneralSettingKey("general.viewStyle")).toBe(true);
    expect(isGeneralSettingKey("display.viewStyle")).toBe(false);
    expect(readGeneralSettingValue(asPage(plugin), "general.viewStyle")).toBe(
      DEFAULT_SETTINGS.viewStyle,
    );

    await writeGeneralSettingValue(asPage(plugin), "general.viewStyle", "card");

    expect(plugin.settings.viewStyle).toBe("card");
    expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
  });

  it("redraws after the CORS proxy toggle so the Proxy URL row can appear", async () => {
    const plugin = createPlugin({}, (s) => (s.corsProxyEnabled = false));

    expect(
      await writeGeneralSettingValue(
        asPage(plugin),
        "general.corsProxyEnabled",
        true,
      ),
    ).toBe(true);
    expect(plugin.settings.corsProxyEnabled).toBe(true);
  });
});

describe("General page while storage is blocked", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    document.body.empty();
    Platform.isMobile = false;
  });

  it("disables every control that writes, with the reason", () => {
    const plugin = createPlugin({
      isStorageWriteBlocked: true,
      isReadOnlyStorage: true,
    });
    const writing = rows(plugin).filter(
      ([, row]) => row.name !== "Keyboard shortcuts",
    );

    for (const [, row] of writing) {
      if (row.control) expect(row.control.disabled, row.name).toBe(true);
    }
    const interval = draw(plugin, "Auto-refresh interval");
    expect(interval.querySelector("select")?.disabled).toBe(true);
    expect(interval.textContent).toContain("read-only");
  });

  it("refuses a bound write, including from a page drawn earlier", async () => {
    const plugin = createPlugin();
    Object.assign(plugin, { isStorageWriteBlocked: true });

    const redraws = await writeGeneralSettingValue(
      asPage(plugin),
      "general.useWebViewer",
      true,
    );

    expect(redraws).toBe(false);
    expect(plugin.saveSettings).not.toHaveBeenCalled();
    expect(plugin.settings.useWebViewer).toBe(DEFAULT_SETTINGS.useWebViewer);
  });

  it("refuses a custom row change made after storage became blocked, and redraws", async () => {
    const refresh = vi.fn();
    const plugin = createPlugin();
    const row = draw(plugin, "Auto-refresh interval", refresh);
    Object.assign(plugin, { isStorageWriteBlocked: true });

    choose(row.querySelector("select") as HTMLSelectElement, "30");
    await settle();

    expect(plugin.settings.refreshInterval).toBe(
      DEFAULT_SETTINGS.refreshInterval,
    );
    expect(plugin.saveSettings).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalled();
  });

  it("does not open the retention confirmation, or drop a protection", async () => {
    const open = vi
      .spyOn(RetentionChangeConfirmModal.prototype, "open")
      .mockImplementation(() => {});
    const plugin = createPlugin({}, (s) => (s.protectSaved = true));
    Object.assign(plugin, { isStorageWriteBlocked: true });

    await writeGeneralSettingValue(
      asPage(plugin),
      "general.protectSaved",
      false,
    );
    const duration = draw(plugin, "Default auto delete duration (new feeds)");
    choose(duration.querySelector("select") as HTMLSelectElement, "1");
    await settle();

    expect(open).not.toHaveBeenCalled();
    expect(plugin.settings.protectSaved).toBe(true);
    expect(plugin.saveSettings).not.toHaveBeenCalled();
  });

  it("keeps the shortcut reference usable", () => {
    const plugin = createPlugin({
      isStorageWriteBlocked: true,
      isReadOnlyStorage: true,
    });
    const row = draw(plugin, "Keyboard shortcuts");

    row.querySelector("button")?.click();

    expect(plugin.openShortcutHelp).toHaveBeenCalledTimes(1);
  });
});
