/**
 * Native Display settings page (#1982 pilot, #2022 full Display slice).
 *
 * Covers the inventory-to-definition contract, the store bindings and their
 * side effects, disabled states, read-only storage, and the legacy view that no
 * longer carries Display settings.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetObsidianVersion,
  __setObsidianVersion,
  Setting,
} from "obsidian";
import type {
  SettingDefinitionGroup,
  SettingDefinitionItem,
  SettingDefinitionPage,
  SettingDefinitionRender,
} from "obsidian";
import { DEFAULT_SETTINGS } from "../../../src/types/types";
import type RssDashboardPlugin from "../../../main";
import { RssDashboardSettingTab } from "../../../src/settings/settings-tab";
import { ProxyCheckStore } from "../../../src/utils/proxy-check";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import { SETTINGS_TAB_NAMES } from "../../../src/settings/tab-names";

type RenderGroup = Parameters<SettingDefinitionRender["render"]>[1];

/**
 * Every Display preference by group: row name, and the stored key it edits
 * (null when it is stored outside display and readerFormat). Actions and
 * informational rows are left out. Another tab gets its own inventory.
 */
const DISPLAY_INVENTORY: Record<string, [string, string | null][]> = {
  Dashboard: [
    ["Show cover images", "display.showCoverImage"],
    ["Show fetch all covers button", "display.showFetchAllCoversButton"],
    ["Allow image caching", "display.allowImageCaching"],
    ["Image cache limit", "display.imageCacheLimitMiB"],
    ["No cache size limit", "display.imageCacheUnlimited"],
    ["Show summary", "display.showSummary"],
    ["Cards per row", "display.cardColumnsPerRow"],
    ["Card spacing", "display.cardSpacing"],
    ["Article title size", "display.articleTitleScale"],
    ["Card press animation", "display.cardPressAnimation"],
    ["Show filter status bar", "display.showFilterStatusBar"],
    ["Show version in status bar", "display.showVersionInStatusBar"],
    ["Pagination position", "display.paginationPosition"],
    [
      'Automatically mark article "read" upon opening',
      "display.autoMarkReadOnOpen",
    ],
    ["Article date display", "display.articleDateStyle"],
    ["Left-handed layout", null],
    ["Startup filters", null],
  ],
  Reader: [
    ["Show fetched content first", "display.showFetchedContentFirst"],
    ["Font size", "readerFormat.fontScalePct"],
    ["Line height", "readerFormat.lineHeightPct"],
    ["Font", "readerFormat.fontFamily"],
    ["Alignment", "readerFormat.textAlign"],
    ["Paragraph spacing", "readerFormat.paragraphSpacing"],
  ],
  "Mobile toolbar": [
    ["Show toolbar in card view (mobile)", "display.mobileShowCardToolbar"],
    ["Show toolbar in list view", "display.mobileShowListToolbar"],
    ["List toolbar style", "display.mobileListToolbarStyle"],
  ],
};

/** Stored values that are not preferences on the Display page. */
const NOT_ON_DISPLAY_PAGE: string[] = [
  "display.showAllFeedsUnreadBadges",
  "display.showFolderUnreadBadges",
  "display.showFeedUnreadBadges",
  "display.allFeedsUnreadBadgeColor",
  "display.folderUnreadBadgeColor",
  "display.feedUnreadBadgeColor",
  "display.allFeedsUnreadBadgeDefaultColor",
  "display.folderUnreadBadgeDefaultColor",
  "display.feedUnreadBadgeDefaultColor",
  "display.filterDisplayStyle",
  "display.swipeBetweenPanels",
  "display.defaultFilter",
  "display.hiddenFilters",
  "display.useDomainIconsPodcast",
  "display.useDomainIconsMastodon",
  "display.useDomainIconsRss",
  "display.hideDefaultRssIcon",
  "display.sidebarRowSpacing",
  "display.sidebarRowIndentation",
  "display.sidebarItemPaddingLeft",
  "display.sidebarItemPaddingRight",
  "display.hideEmptyFeeds",
  "display.hideFeedFetchErrorBadges",
  "display.hideIconDashboard",
  "display.hideIconDiscover",
  "display.hideIconAddFeed",
  "display.hideIconManageFeeds",
  "display.hideIconSearch",
  "display.hideIconTags",
  "display.hideIconAddFolder",
  "display.hideIconSort",
  "display.hideIconCollapseAll",
  "display.hideIconSettings",
  "display.hideIconDivider",
  "display.hideToolbarEntirely",
  "display.iconOrder",
  "display.tagChipRadius",
  // Set from the Reader view itself, not from Settings.
  "readerFormat.paragraphWidth",
];

function cloneSettings(): typeof DEFAULT_SETTINGS {
  return JSON.parse(
    JSON.stringify(DEFAULT_SETTINGS),
  ) as typeof DEFAULT_SETTINGS;
}

function flushPromises(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function createPlugin(display: Record<string, unknown> = {}) {
  const view = { leaf: {}, render: vi.fn() };
  const settings = cloneSettings();
  Object.assign(settings.display, display);
  const revealLeaf = vi.fn(async () => {});
  const plugin = {
    app: { workspace: { revealLeaf }, vault: { configDir: ".obsidian" } },
    manifest: { id: "rss-dashboard", dir: ".obsidian/plugins/rss-dashboard" },
    settings,
    saveSettings: vi.fn(async () => {}),
    notifyFiltersUpdated: vi.fn(),
    getImageCacheSizeBytes: vi.fn(() => 0),
    getActiveDashboardView: vi.fn(async () => view),
    getActiveReaderView: vi.fn(async () => null),
    setImageCachingEnabled: vi.fn(async () => {}),
    setImageCacheLimit: vi.fn(async () => {}),
    clearImageCache: vi.fn(async () => ({ cleared: 0, failed: 0 })),
    proxyCheckStore: new ProxyCheckStore(),
    importPortableDataBundleFromFile: vi.fn(async () => {}),
    exportPortableDataBundle: vi.fn(async () => {}),
    applyFeedLimitsToAllFeeds: vi.fn(async () => {}),
    refreshFeeds: vi.fn(async () => {}),
    settingTab: null,
    isStorageWriteBlocked: false,
    isReadOnlyStorage: false,
    applyReaderFormatToOpenViews: vi.fn(async () => {}),
    versionStatusBar: { setEnabled: vi.fn(async () => {}) },
  };
  const tab = new RssDashboardSettingTab(
    { workspace: { revealLeaf } } as unknown as ConstructorParameters<
      typeof RssDashboardSettingTab
    >[0],
    plugin as unknown as RssDashboardPlugin,
  );
  tab.containerEl = document.body.appendChild(createDiv());
  return {
    tab,
    plugin: plugin as unknown as RssDashboardPlugin,
    raw: plugin,
    view,
  };
}

function displayPage(
  definitions: SettingDefinitionItem[],
): SettingDefinitionPage {
  const page = definitions.find(
    (item): item is SettingDefinitionPage =>
      "type" in item && item.type === "page" && item.name === "Display",
  );
  if (!page) throw new Error("Missing Display page definition");
  return page;
}

function allSettingsGroup(
  definitions: SettingDefinitionItem[],
): SettingDefinitionGroup {
  const group = definitions.find(
    (item): item is SettingDefinitionGroup =>
      "type" in item &&
      item.type === "group" &&
      item.heading === "All settings",
  );
  if (!group) throw new Error("Missing All settings group");
  return group;
}

function pageRows(page: SettingDefinitionPage) {
  return ((page.items ?? []) as SettingDefinitionGroup[]).flatMap(
    (group) => (group.items ?? []) as SettingDefinitionRender[],
  );
}

function row(tab: RssDashboardSettingTab, name: string) {
  const found = pageRows(displayPage(tab.getSettingDefinitions())).find(
    (item) => item.name === name,
  );
  if (!found) throw new Error(`Missing row: ${name}`);
  return found as unknown as {
    name: string;
    desc?: string;
    searchable?: unknown;
    control?: { key: string; disabled?: boolean };
    render?: SettingDefinitionRender["render"];
  };
}

function renderDefinition(
  definition: SettingDefinitionRender,
  hostEl: HTMLElement,
): { settingEl: HTMLElement; cleanup: void | (() => void) } {
  const setting = new Setting(hostEl);
  const cleanup = definition.render(setting, {} as RenderGroup);
  return { settingEl: setting.settingEl, cleanup };
}

function tabButton(surface: HTMLElement, label: string): HTMLButtonElement {
  const button = Array.from(
    surface.querySelectorAll<HTMLButtonElement>(
      ".rss-dashboard-settings-tab-btn",
    ),
  ).find((candidate) => candidate.textContent === label);
  if (!button) throw new Error(`Missing settings tab button: ${label}`);
  return button;
}

function legacySurface(settingEl: HTMLElement): HTMLElement {
  const surface = settingEl.querySelector<HTMLElement>(
    ".rss-dashboard-settings-surface",
  );
  if (!surface) throw new Error("Missing legacy settings surface");
  return surface;
}

beforeEach(() => {
  installObsidianDomPolyfills();
  document.body.empty();
  vi.restoreAllMocks();
  __setObsidianVersion("1.13.4");
});

afterEach(() => {
  __resetObsidianVersion();
  document.body.empty();
});

describe("Display page definitions", () => {
  it("has a searchable native definition for every Display preference, once, in its group", () => {
    const { tab } = createPlugin();
    const page = displayPage(tab.getSettingDefinitions());
    const actual = Object.fromEntries(
      ((page.items ?? []) as SettingDefinitionGroup[]).map((group) => [
        group.heading,
        ((group.items ?? []) as SettingDefinitionRender[])
          // The two actions are not preferences and are left out of search.
          .filter((item) => item.searchable !== false)
          .map((item) => {
            expect(item.searchable).toBeUndefined();
            expect(item.desc).toBeTruthy();
            return item.name;
          }),
      ]),
    );

    expect(actual).toEqual(
      Object.fromEntries(
        Object.entries(DISPLAY_INVENTORY).map(([group, rows]) => [
          group,
          rows.map(([name]) => name),
        ]),
      ),
    );
  });

  it("accounts for every stored display and reader value, so a new one needs a row", () => {
    const stored = (["display", "readerFormat"] as const).flatMap((area) =>
      Object.keys(DEFAULT_SETTINGS[area]).map((key) => `${area}.${key}`),
    );
    const covered = new Set([
      ...Object.values(DISPLAY_INVENTORY).flatMap((rows) =>
        rows.map(([, key]) => key),
      ),
      ...NOT_ON_DISPLAY_PAGE,
    ]);

    expect(stored.filter((key) => !covered.has(key))).toEqual([]);
  });

  it("binds every declarative control to a stored value", () => {
    const { tab } = createPlugin();
    for (const item of pageRows(displayPage(tab.getSettingDefinitions()))) {
      const control = (item as { control?: { key: string } }).control;
      if (control) expect(tab.getControlValue(control.key)).not.toBeUndefined();
    }
  });

  it("keeps the legacy view in one non-searchable All settings block", () => {
    const { tab } = createPlugin();
    const items = allSettingsGroup(tab.getSettingDefinitions()).items ?? [];

    expect(items).toHaveLength(1);
    const legacyRow = items[0] as SettingDefinitionRender;
    expect(legacyRow.name).toBe("All settings");
    expect(legacyRow.searchable).toBe(false);
  });
});

describe("Display page store bindings", () => {
  it("saves a toggle and redraws the Dashboard", async () => {
    const { tab, raw, view } = createPlugin({ showSummary: false });

    expect(tab.getControlValue("display.showSummary")).toBe(false);
    await tab.setControlValue("display.showSummary", true);

    expect(raw.settings.display.showSummary).toBe(true);
    expect(raw.saveSettings).toHaveBeenCalled();
    expect(raw.app.workspace.revealLeaf).toHaveBeenCalledWith(view.leaf);
    expect(view.render).toHaveBeenCalled();
  });

  it("falls back to the default when the stored value is absent", () => {
    const { tab, raw } = createPlugin();
    delete (raw.settings.display as { showSummary?: boolean }).showSummary;

    expect(tab.getControlValue("display.showSummary")).toBe(
      DEFAULT_SETTINGS.display.showSummary,
    );
  });

  it("stores reader percentages as numbers and applies them to open readers", async () => {
    const { tab, raw } = createPlugin();

    await tab.setControlValue("readerFormat.fontScalePct", "130");

    expect(raw.settings.readerFormat.fontScalePct).toBe(130);
    expect(tab.getControlValue("readerFormat.fontScalePct")).toBe("130");
    expect(raw.applyReaderFormatToOpenViews).toHaveBeenCalled();
  });

  it("routes the version toggle and image cache settings through their owners", async () => {
    const { tab, raw } = createPlugin();

    await tab.setControlValue("display.showVersionInStatusBar", true);
    await tab.setControlValue("display.imageCacheUnlimited", true);
    await tab.setControlValue("display.allowImageCaching", true);

    expect(raw.versionStatusBar.setEnabled).toHaveBeenCalledWith(true);
    expect(raw.setImageCacheLimit).toHaveBeenCalledWith(
      DEFAULT_SETTINGS.display.imageCacheLimitMiB,
      true,
    );
    expect(raw.setImageCachingEnabled).toHaveBeenCalledWith(true);
  });

  it("rejects a key it does not own", async () => {
    const { tab } = createPlugin();

    await expect(tab.setControlValue("display.nope", true)).rejects.toThrow(
      "Unknown settings path",
    );
  });
});

describe("Display page disabled states", () => {
  it("disables dependent rows with a reason and redraws when the source changes", async () => {
    const { tab, raw } = createPlugin({ showCoverImage: true });
    const update = vi.fn();
    tab.update = update;
    expect(row(tab, "Show fetch all covers button").control?.disabled).toBe(
      false,
    );

    await tab.setControlValue("display.showCoverImage", false);
    expect(update).toHaveBeenCalledTimes(1);
    const fetchRow = row(tab, "Show fetch all covers button");
    expect(fetchRow.control?.disabled).toBe(true);
    expect(fetchRow.desc).toContain("Show cover images is off.");

    raw.settings.display.imageCacheUnlimited = true;
    expect(row(tab, "Image cache limit").desc).toContain(
      "No cache size limit is on.",
    );
  });

  it.each([
    [true, "vault storage is read-only"],
    [false, "synced files are arriving"],
  ])(
    "locks every row and accepts no change while storage is blocked (read-only: %s)",
    async (isReadOnlyStorage, reason) => {
      const { tab, raw } = createPlugin({ showSummary: false });
      Object.assign(raw, { isStorageWriteBlocked: true, isReadOnlyStorage });

      const hostEl = document.body.appendChild(createDiv());
      for (const item of pageRows(displayPage(tab.getSettingDefinitions()))) {
        // Clearing the cache changes no preference, so it stays usable.
        if (item.name === "Clear image cache") continue;
        const { control, desc } = item as {
          control?: { disabled?: boolean };
          desc?: string;
        };
        expect(desc).toContain(reason);
        if (control) {
          expect(control.disabled).toBe(true);
        } else {
          renderDefinition(item, hostEl);
        }
      }
      const inputs = hostEl.querySelectorAll<HTMLInputElement>("input, button");
      expect(inputs.length).toBeGreaterThan(0);
      inputs.forEach((input) => expect(input.disabled).toBe(true));

      await tab.setControlValue("display.showSummary", true);
      expect(raw.settings.display.showSummary).toBe(false);
      expect(raw.saveSettings).not.toHaveBeenCalled();
    },
  );

  it("writes nothing from a slider drawn before storage became blocked", async () => {
    const { tab, raw } = createPlugin();
    const hostEl = document.body.appendChild(createDiv());
    for (const name of ["Cards per row", "Image cache limit"]) {
      renderDefinition(
        row(tab, name) as unknown as SettingDefinitionRender,
        hostEl,
      );
    }
    Object.assign(raw, { isStorageWriteBlocked: true });

    hostEl
      .querySelectorAll<HTMLInputElement>('input[type="range"]')
      .forEach((range) => {
        range.value = String(Number(range.value) + 1);
        range.dispatchEvent(new Event("input", { bubbles: true }));
      });
    await flushPromises();

    expect(raw.saveSettings).not.toHaveBeenCalled();
    expect(raw.setImageCacheLimit).not.toHaveBeenCalled();
  });

  it("locks Reset reader format but not Clear image cache", () => {
    const { tab, raw } = createPlugin();
    Object.assign(raw, {
      isStorageWriteBlocked: true,
      isReadOnlyStorage: true,
    });
    const hostEl = document.body.appendChild(createDiv());
    const buttonOf = (name: string): HTMLButtonElement => {
      const { settingEl } = renderDefinition(
        row(tab, name) as unknown as SettingDefinitionRender,
        hostEl,
      );
      return settingEl.querySelector("button") as HTMLButtonElement;
    };

    expect(buttonOf("Reset reader format").disabled).toBe(true);
    expect(buttonOf("Clear image cache").disabled).toBe(false);
  });

  it("leaves the two action rows out of Settings search", () => {
    const { tab } = createPlugin();

    expect(row(tab, "Clear image cache").searchable).toBe(false);
    expect(row(tab, "Reset reader format").searchable).toBe(false);
  });

  it("redraws an open native page instead of painting the legacy view over it", () => {
    const { tab } = createPlugin();
    const update = vi.fn();
    tab.update = update;

    tab.refresh();

    expect(update).toHaveBeenCalledTimes(1);
    expect(
      tab.containerEl.querySelector(".rss-dashboard-settings-tab-bar"),
    ).toBeNull();
  });
});

describe("Article title size slider row", () => {
  it("keeps the percentage display and reset button, and applies through the existing Dashboard refresh", async () => {
    const { tab, raw, view } = createPlugin();
    const sliderRow = row(
      tab,
      "Article title size",
    ) as unknown as SettingDefinitionRender;
    const hostEl = document.body.appendChild(createDiv());

    renderDefinition(sliderRow, hostEl);

    const range = hostEl.querySelector<HTMLInputElement>(
      'input[type="range"]',
    ) as HTMLInputElement;
    expect(range.min).toBe("50");
    expect(range.max).toBe("200");
    expect(range.step).toBe("5");
    expect(range.value).toBe("100");
    expect(hostEl.querySelector(".slider-value")?.textContent).toBe("100%");

    const reset = hostEl.querySelector<HTMLButtonElement>(
      'button[aria-label^="Reset "]',
    ) as HTMLButtonElement;
    expect(reset.disabled).toBe(true);

    range.value = "150";
    range.dispatchEvent(new Event("input", { bubbles: true }));
    await flushPromises();

    expect(raw.settings.display.articleTitleScale).toBe(150);
    expect(raw.saveSettings).toHaveBeenCalled();
    expect(raw.app.workspace.revealLeaf).toHaveBeenCalledWith(view.leaf);
    expect(view.render).toHaveBeenCalled();
    expect(hostEl.querySelector(".slider-value")?.textContent).toBe("150%");
    expect(reset.disabled).toBe(false);

    reset.click();
    await flushPromises();

    expect(raw.settings.display.articleTitleScale).toBe(
      DEFAULT_SETTINGS.display.articleTitleScale,
    );
    expect(range.valueAsNumber).toBe(
      DEFAULT_SETTINGS.display.articleTitleScale,
    );
    expect(reset.disabled).toBe(true);
  });
});

describe("legacy All settings block", () => {
  it("mounts the legacy surface without host row chrome or native preferences", () => {
    const { tab } = createPlugin();
    const group = allSettingsGroup(tab.getSettingDefinitions());
    const legacyRow = (group.items ?? [])[0] as SettingDefinitionRender;
    const hostEl = document.body.appendChild(createDiv());
    const { settingEl } = renderDefinition(legacyRow, hostEl);

    expect(settingEl.classList.contains("setting-item")).toBe(false);
    const surface = legacySurface(settingEl);
    expect(
      surface.querySelectorAll(".rss-dashboard-settings-tab-btn"),
    ).toHaveLength(SETTINGS_TAB_NAMES.length);

    expect(
      Array.from(surface.querySelectorAll('[role="tab"]')).map(
        (tabEl) => tabEl.textContent,
      ),
    ).not.toContain("Display");
  });

  it("shows externally updated settings after refreshing the mounted legacy surface", () => {
    const { tab, raw } = createPlugin();
    const group = allSettingsGroup(tab.getSettingDefinitions());
    const legacyRow = (group.items ?? [])[0] as SettingDefinitionRender;
    const hostEl = document.body.appendChild(createDiv());
    const { settingEl } = renderDefinition(legacyRow, hostEl);
    const surface = legacySurface(settingEl);
    tabButton(surface, "General").click();

    const getHideIconToggle = (): HTMLElement | null => {
      const generalContent = surface.querySelector<HTMLElement>(
        ".rss-dashboard-settings-tab-content",
      );
      const row = Array.from(
        generalContent?.querySelectorAll<HTMLElement>(".setting-item") ?? [],
      ).find(
        (candidate) =>
          candidate.querySelector(".setting-item-name")?.textContent ===
          "Use web viewer",
      );
      return row?.querySelector<HTMLElement>(".checkbox-container") ?? null;
    };

    expect(getHideIconToggle()?.classList.contains("is-enabled")).toBe(true);
    raw.settings.useWebViewer = false;
    tab.refresh();

    expect(getHideIconToggle()?.classList.contains("is-enabled")).toBe(false);
    expect(legacySurface(settingEl)).toBe(surface);
  });
});

describe("native pages when storage becomes blocked after drawing", () => {
  it.each(["media.enableApplePodcastsOpen", "display.showSummary"])(
    "redraws so a refused %s control shows the stored value again",
    async (key) => {
      const { tab, raw } = createPlugin();
      const update = vi.fn();
      tab.update = update;
      Object.assign(raw, { isStorageWriteBlocked: true });

      await tab.setControlValue(key, true);

      expect(raw.saveSettings).not.toHaveBeenCalled();
      expect(update).toHaveBeenCalled();
    },
  );
});

// Obsidian's update() leaves a row alone while its control has focus.
describe("redrawing a native page under a focused control", () => {
  it.each([
    [
      "a settings command",
      (tab: RssDashboardSettingTab) => Promise.resolve(tab.refresh()),
    ],
    [
      "a change that redraws other rows",
      (tab: RssDashboardSettingTab) =>
        tab.setControlValue("display.showCoverImage", false),
    ],
  ])("releases focus for %s, then returns it", async (_name, redraw) => {
    const { tab } = createPlugin();
    const row = document.body.appendChild(createDiv({ cls: "setting-item" }));
    const toggle = row.appendChild(
      createDiv({ cls: "checkbox-container", attr: { tabindex: "0" } }),
    );
    // A mouse click focuses the input inside the toggle.
    const input = toggle.appendChild(
      createEl("input", { attr: { type: "checkbox" } }),
    );
    input.focus();
    let focusedDuringUpdate: Element | null = input;
    tab.update = () => {
      focusedDuringUpdate = document.activeElement;
    };

    await redraw(tab);

    expect(toggle.contains(focusedDuringUpdate)).toBe(false);
    expect(document.activeElement).toBe(toggle);
  });
});
