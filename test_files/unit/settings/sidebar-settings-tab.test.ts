import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as obsidian from "obsidian";
import {
  type RssDashboardSettings,
  type Feed,
  DEFAULT_SETTINGS,
} from "../../../src/types/types";
import { renderSidebarSettingsTab } from "../../../src/settings/tabs/sidebar-settings-tab";
import {
  DomainIconToggleConfirmModal,
  collectDomainFeeds,
  fetchDomainFeedIcons,
} from "../../../src/utils/domain-icon-helpers";
import { FeedParser } from "../../../src/services/feed-parser";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import { isToggleOn, setToggle } from "../test-toggle-helpers";
import type RssDashboardPlugin from "../../../main";

function flushPromises(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function getSettingByName(containerEl: HTMLElement, name: string): HTMLElement {
  const settingEls = Array.from(containerEl.querySelectorAll(".setting-item"));
  const match = settingEls.find((el) => {
    const nameEl = el.querySelector(".setting-item-name");
    return nameEl?.textContent === name;
  });
  if (!match) {
    throw new Error(`Setting not found: ${name}`);
  }
  return match as HTMLElement;
}

function cloneSettings(): RssDashboardSettings {
  return JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as RssDashboardSettings;
}

beforeEach(() => {
  installObsidianDomPolyfills();
  document.body.empty();
  vi.restoreAllMocks();
  // 1.8.7 through 1.12.x use the legacy settings controls; pin that branch.
  obsidian.__setObsidianVersion("1.8.7");
});

afterEach(() => {
  obsidian.__resetObsidianVersion();
});

describe("renderSidebarSettingsTab() - domain icon toggles", () => {
  it("shows formatted values for every sidebar layout slider", () => {
    const containerEl = document.body.appendChild(createDiv());
    const plugin = {
      app: obsidian.App.createMock(),
      settings: cloneSettings(),
      saveSettings: vi.fn(async () => {}),
      clearPlaybackProgress: vi.fn(async () => 0),
      getActiveDashboardView: vi.fn(async () => null),
    } as unknown as RssDashboardPlugin;

    renderSidebarSettingsTab(containerEl, plugin, vi.fn());

    const expectedValues = new Map([
      ["Left padding", "2px"],
      ["Right padding", "2px"],
      ["Sidebar row spacing", "10px"],
      ["Sidebar row indentation", "20px"],
    ]);
    for (const [name, value] of expectedValues) {
      expect(
        getSettingByName(containerEl, name).querySelector(
          ".rss-dashboard-slider-value",
        )?.textContent,
      ).toBe(value);
    }
  });

  it("renders each icon visibility setting with its icon name", () => {
    const containerEl = document.body.appendChild(createDiv());
    const plugin = {
      app: obsidian.App.createMock(),
      settings: cloneSettings(),
      saveSettings: vi.fn(async () => {}),
      clearPlaybackProgress: vi.fn(async () => 0),
      getActiveDashboardView: vi.fn(async () => null),
    } as unknown as RssDashboardPlugin;

    renderSidebarSettingsTab(containerEl, plugin, vi.fn());

    const iconRows = Array.from(
      containerEl.querySelectorAll(".rss-dashboard-icon-visibility-row"),
    );
    expect(iconRows.length).toBeGreaterThan(0);
    expect(
      iconRows.map(
        (row) => row.querySelector(".setting-item-name")?.textContent,
      ),
    ).not.toContain("[object DocumentFragment]");
    expect(
      iconRows.map(
        (row) => row.querySelector(".setting-item-name")?.textContent,
      ),
    ).toContain("Discover");
  });

  it("renders and persists the RSS site icons toggle", async () => {
    const containerEl = document.body.appendChild(createDiv());
    const settings = cloneSettings();
    settings.display.useDomainIconsRss = false;
    settings.display.useDomainIconsPodcast = false;
    settings.display.useDomainIconsMastodon = false;

    const plugin = {
      app: obsidian.App.createMock(),
      settings,
      saveSettings: vi.fn(async () => {}),
      clearPlaybackProgress: vi.fn(async () => 0),
      getActiveDashboardView: vi.fn(async () => null),
      getDirectFeeds: vi.fn(async () => settings.feeds),
    } as unknown as RssDashboardPlugin;

    renderSidebarSettingsTab(containerEl, plugin, vi.fn());

    const toggleNames = [
      "Use site icons/favicons for RSS feeds",
      "Use album/show artwork for Podcast feeds",
      "Use profile images for Mastodon feeds",
    ];

    for (const name of toggleNames) {
      const toggle = getSettingByName(containerEl, name).querySelector(
        'input[type="checkbox"]',
      ) as HTMLInputElement;
      expect(isToggleOn(toggle)).toBe(false);
      setToggle(toggle, true);
      await flushPromises();
    }

    expect(plugin.settings.display.useDomainIconsRss).toBe(true);
    expect(plugin.settings.display.useDomainIconsPodcast).toBe(true);
    expect(plugin.settings.display.useDomainIconsMastodon).toBe(true);
    expect(vi.mocked(plugin.saveSettings)).toHaveBeenCalledTimes(6);
  });

  it("renders the YouTube info message", async () => {
    const containerEl = document.body.appendChild(createDiv());
    const settings = cloneSettings();
    const plugin = {
      app: obsidian.App.createMock(),
      settings,
      saveSettings: vi.fn(async () => {}),
      clearPlaybackProgress: vi.fn(async () => 0),
      getActiveDashboardView: vi.fn(async () => null),
      getDirectFeeds: vi.fn(async () => settings.feeds),
    } as unknown as RssDashboardPlugin;

    renderSidebarSettingsTab(containerEl, plugin, vi.fn());

    const setting = getSettingByName(containerEl, "YouTube profile images");
    expect(setting).toBeDefined();
    expect(
      setting.querySelector(".setting-item-description")?.textContent,
    ).toContain("YouTube RSS feeds do not provide channel profile images");
  });

  it("renders and persists the Podcast artwork toggle", async () => {
    const containerEl = document.body.appendChild(createDiv());
    const settings = cloneSettings();
    settings.media.defaultMastodonFolder = "Custom/Mastodon";
    settings.media.defaultYouTubeFolder = "Custom/YouTube";
    settings.media.defaultPodcastFolder = "Custom/Podcast";
    settings.media.defaultRssFolder = "Custom/RSS";
    settings.media.defaultSmallwebFolder = "Custom/Smallweb";

    settings.display.useDomainIconsPodcast = false;
    const plugin = {
      app: obsidian.App.createMock(),
      settings,
      saveSettings: vi.fn(async () => {}),
      clearPlaybackProgress: vi.fn(async () => 0),
      getActiveDashboardView: vi.fn(async () => null),
      getDirectFeeds: vi.fn(async () => settings.feeds),
    } as unknown as RssDashboardPlugin;

    renderSidebarSettingsTab(containerEl, plugin, vi.fn());

    const toggleSetting = getSettingByName(
      containerEl,
      "Use album/show artwork for Podcast feeds",
    );
    const toggle = toggleSetting.querySelector(
      'input[type="checkbox"]',
    ) as HTMLInputElement;
    expect(isToggleOn(toggle)).toBe(false);

    setToggle(toggle, true);
    await flushPromises();

    expect(plugin.settings.display.useDomainIconsPodcast).toBe(true);
    expect(vi.mocked(plugin.saveSettings)).toHaveBeenCalledTimes(2);
  });

  it("looks up icons only for feeds that fetch from their own source", async () => {
    const containerEl = document.body.appendChild(createDiv());
    const settings = cloneSettings();
    settings.display.useDomainIconsRss = false;
    const [linked, direct] = ["linked", "direct"].map((name): Feed => ({
      title: name,
      url: `https://${name}.example.test/feed.xml`,
      folder: "",
      items: [],
      lastUpdated: 0,
    }));
    settings.feeds = [linked, direct];
    const refreshFeed = vi
      .spyOn(FeedParser.prototype, "refreshFeed")
      .mockImplementation(async (feed) => ({ ...feed, iconUrl: "icon.png" }));
    const plugin = {
      app: obsidian.App.createMock(),
      settings,
      saveSettings: vi.fn(async () => {}),
      clearPlaybackProgress: vi.fn(async () => 0),
      getActiveDashboardView: vi.fn(async () => null),
      getDirectFeeds: vi.fn(async () => [direct]),
    } as unknown as RssDashboardPlugin;

    renderSidebarSettingsTab(containerEl, plugin, vi.fn());
    setToggle(
      getSettingByName(
        containerEl,
        "Use site icons/favicons for RSS feeds",
      ).querySelector('input[type="checkbox"]') as HTMLInputElement,
      true,
    );
    await flushPromises();

    expect(refreshFeed.mock.calls.map(([feed]) => feed.url)).toEqual([
      direct.url,
    ]);
    expect(direct.iconUrl).toBe("icon.png");
    expect(linked.iconUrl).toBeUndefined();
  });
});

describe("DomainIconToggleConfirmModal", () => {
  it("renders heading and description text correctly with domain substitution", () => {
    const app = obsidian.App.createMock();
    const modal = new DomainIconToggleConfirmModal(app, {
      domainName: "RSS",
      heading: "Clear RSS icons?",
      description: "Are you sure about RSS?",
      cancelLabel: "Cancel",
      confirmLabel: "Confirm",
    });
    modal.open();

    expect(modal.contentEl.querySelector("h2")?.textContent).toBe(
      "Clear RSS icons?",
    );
    expect(modal.contentEl.querySelector("p")?.textContent).toBe(
      "Are you sure about RSS?",
    );
  });

  it("renders Cancel and Confirm buttons with correct labels", () => {
    const app = obsidian.App.createMock();
    const modal = new DomainIconToggleConfirmModal(app, {
      domainName: "YouTube",
      heading: "Heading",
      description: "Description",
      cancelLabel: "Nah",
      confirmLabel: "Yeah",
    });
    modal.open();

    const buttons = Array.from(modal.contentEl.querySelectorAll("button"));
    expect(buttons[0].textContent).toBe("Nah");
    expect(buttons[1].textContent).toBe("Yeah");
  });

  it("calls optional onConfirm callback when confirmed", async () => {
    const app = obsidian.App.createMock();
    const onConfirm = vi.fn();
    const modal = new DomainIconToggleConfirmModal(app, {
      domainName: "RSS",
      heading: "H",
      description: "D",
      cancelLabel: "C",
      confirmLabel: "K",
      onConfirm,
    });
    modal.open();

    const promise = modal.waitForClose();
    const buttons = Array.from(modal.contentEl.querySelectorAll("button"));
    buttons[1].click(); // Confirm

    await promise;
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("resolves false when Cancel is clicked", async () => {
    const app = obsidian.App.createMock();
    const modal = new DomainIconToggleConfirmModal(app, {
      domainName: "RSS",
      heading: "H",
      description: "D",
      cancelLabel: "Cancel",
      confirmLabel: "Confirm",
    });
    modal.open();

    const promise = modal.waitForClose();
    const buttons = Array.from(modal.contentEl.querySelectorAll("button"));
    buttons[0].click(); // Cancel

    const result = await promise;
    expect(result).toBe(false);
  });

  it("resolves true when Confirm is clicked", async () => {
    const app = obsidian.App.createMock();
    const modal = new DomainIconToggleConfirmModal(app, {
      domainName: "RSS",
      heading: "H",
      description: "D",
      cancelLabel: "Cancel",
      confirmLabel: "Confirm",
    });
    modal.open();

    const promise = modal.waitForClose();
    const buttons = Array.from(modal.contentEl.querySelectorAll("button"));
    buttons[1].click(); // Confirm

    const result = await promise;
    expect(result).toBe(true);
  });

  it("resolves false when closed without clicking buttons", async () => {
    const app = obsidian.App.createMock();
    const modal = new DomainIconToggleConfirmModal(app, {
      domainName: "RSS",
      heading: "H",
      description: "D",
      cancelLabel: "Cancel",
      confirmLabel: "Confirm",
    });
    modal.open();

    const promise = modal.waitForClose();
    modal.close(); // simulate clicking backdrop or escape which calls close()

    const result = await promise;
    expect(result).toBe(false);
  });
});

describe("Icon refresh helpers", () => {
  it("collectDomainFeeds correctly filters feeds matching matchesDomain", () => {
    const feeds = [
      { url: "https://example.com/rss", title: "Feed 1", items: [] },
      { url: "https://youtube.com/channel/123", title: "Feed 2", items: [] },
      { url: "https://example.com/podcast", title: "Feed 3", items: [] },
    ];

    const matchesDomain = (feed: { url: string }) =>
      feed.url.includes("youtube.com");
    const result = collectDomainFeeds(
      feeds as unknown as Feed[],
      matchesDomain,
    );

    expect(result).toHaveLength(3);
    expect(result[0].needsRefresh).toBe(false);
    expect(result[1].needsRefresh).toBe(true);
    expect(result[2].needsRefresh).toBe(false);
  });

  it("fetchDomainFeedIcons refreshes feeds using FeedParser", async () => {
    const feedParserSpy = vi.spyOn(FeedParser.prototype, "refreshFeed");
    feedParserSpy.mockImplementation(async (feed) => ({
      ...feed,
      iconUrl: "https://newicon.png",
    }));

    const entries = [
      {
        feed: {
          url: "https://youtube.com/123",
          title: "YT Feed",
          iconUrl: "",
          items: [],
        },
        needsRefresh: true,
      },
      {
        feed: {
          url: "https://other.com",
          title: "Other Feed",
          iconUrl: "",
          items: [],
        },
        needsRefresh: false,
      },
    ];

    await fetchDomainFeedIcons(
      entries,
      DEFAULT_SETTINGS.display,
      [],
      DEFAULT_SETTINGS.media,
    );

    expect(feedParserSpy).toHaveBeenCalledTimes(1);
    expect(entries[0].feed.iconUrl).toBe("https://newicon.png");
    expect(entries[1].feed.iconUrl).toBe("");

    feedParserSpy.mockRestore();
  });
});

describe("Sidebar display settings - domain icon fields", () => {
  it("does not render the retired sidebar scrollbar toggle", () => {
    const containerEl = document.body.appendChild(createDiv());
    const plugin = {
      app: obsidian.App.createMock(),
      settings: cloneSettings(),
      saveSettings: vi.fn(async () => {}),
      clearPlaybackProgress: vi.fn(async () => 0),
      getActiveDashboardView: vi.fn(async () => null),
    } as unknown as RssDashboardPlugin;

    renderSidebarSettingsTab(containerEl, plugin, vi.fn());

    const settingNames = Array.from(
      containerEl.querySelectorAll(".setting-item-name"),
    ).map((element) => element.textContent);
    expect(settingNames).not.toContain("Show sidebar scrollbar");
  });

  it("defines the domain icon toggle fields in DisplaySettings and check defaults", () => {
    expect(DEFAULT_SETTINGS.display.useDomainIconsRss).toBe(false);
    expect(DEFAULT_SETTINGS.display.useDomainIconsPodcast).toBe(false);
    expect(DEFAULT_SETTINGS.display.useDomainIconsMastodon).toBe(false);

    const settingsCopy = JSON.parse(
      JSON.stringify(DEFAULT_SETTINGS),
    ) as typeof DEFAULT_SETTINGS;
    settingsCopy.display.useDomainIconsRss = true;
    settingsCopy.display.useDomainIconsPodcast = true;

    expect(settingsCopy.display.useDomainIconsRss).toBe(true);
    expect(settingsCopy.display.useDomainIconsPodcast).toBe(true);
  });
});

// The icon visibility rows are the plugin's one parent-conditioned
// `Setting.setDisabled` call, so they pin that the row state is observable.
describe("renderSidebarSettingsTab() - disabled icon rows", () => {
  it("marks the icon visibility section heading", () => {
    const containerEl = document.body.appendChild(createDiv());
    const plugin = {
      app: obsidian.App.createMock(),
      settings: cloneSettings(),
      saveSettings: vi.fn(async () => {}),
      clearPlaybackProgress: vi.fn(async () => 0),
      getActiveDashboardView: vi.fn(async () => null),
    } as unknown as RssDashboardPlugin;

    renderSidebarSettingsTab(containerEl, plugin, vi.fn());

    const heading = containerEl.querySelector(
      '.setting-item-heading[data-rss-settings-section="icon-visibility"]',
    );
    expect(heading?.querySelector(".setting-item-name")?.textContent).toBe(
      "Icon visibility",
    );
  });

  it("disables the icon rows when the toolbar is hidden", async () => {
    const settings = cloneSettings();
    settings.display.hideToolbarEntirely = false;
    const containerEl = document.body.appendChild(createDiv());
    const plugin = {
      app: obsidian.App.createMock(),
      settings,
      saveSettings: vi.fn(async () => {}),
      clearPlaybackProgress: vi.fn(async () => 0),
      getActiveDashboardView: vi.fn(async () => null),
      getDirectFeeds: vi.fn(async () => settings.feeds),
    } as unknown as RssDashboardPlugin;

    renderSidebarSettingsTab(containerEl, plugin, vi.fn());

    const rows = Array.from(
      containerEl.querySelectorAll(".rss-dashboard-icon-visibility-row"),
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.some((row) => row.classList.contains("is-disabled"))).toBe(
      false,
    );

    const hideToggle = getSettingByName(
      containerEl,
      "Hide toolbar entirely",
    ).querySelector('input[type="checkbox"]') as HTMLInputElement;
    setToggle(hideToggle, true);
    await flushPromises();

    expect(
      rows.every((row) => row.classList.contains("is-disabled")),
      "every icon row follows the toolbar toggle",
    ).toBe(true);
  });

  it("starts disabled when the toolbar is already hidden", () => {
    const settings = cloneSettings();
    settings.display.hideToolbarEntirely = true;
    const containerEl = document.body.appendChild(createDiv());
    const plugin = {
      app: obsidian.App.createMock(),
      settings,
      saveSettings: vi.fn(async () => {}),
      clearPlaybackProgress: vi.fn(async () => 0),
      getActiveDashboardView: vi.fn(async () => null),
      getDirectFeeds: vi.fn(async () => settings.feeds),
    } as unknown as RssDashboardPlugin;

    renderSidebarSettingsTab(containerEl, plugin, vi.fn());

    const rows = Array.from(
      containerEl.querySelectorAll(".rss-dashboard-icon-visibility-row"),
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.classList.contains("is-disabled"))).toBe(
      true,
    );
  });

  // Obsidian's Setting.setDisabled only reaches components that already
  // exist, so the row class alone does not make the control inert (#1028).
  it("disables each icon toggle when the toolbar is already hidden", () => {
    const settings = cloneSettings();
    settings.display.hideToolbarEntirely = true;
    const containerEl = document.body.appendChild(createDiv());
    const plugin = {
      app: obsidian.App.createMock(),
      settings,
      saveSettings: vi.fn(async () => {}),
      clearPlaybackProgress: vi.fn(async () => 0),
      getActiveDashboardView: vi.fn(async () => null),
      getDirectFeeds: vi.fn(async () => settings.feeds),
    } as unknown as RssDashboardPlugin;

    renderSidebarSettingsTab(containerEl, plugin, vi.fn());

    const toggles = Array.from(
      containerEl.querySelectorAll(
        ".rss-dashboard-icon-visibility-row .checkbox-container",
      ),
    );
    expect(toggles.length).toBeGreaterThan(0);
    expect(toggles.every((el) => el.classList.contains("is-disabled"))).toBe(
      true,
    );
  });

  it("leaves each icon toggle enabled when the toolbar is shown", () => {
    const settings = cloneSettings();
    settings.display.hideToolbarEntirely = false;
    const containerEl = document.body.appendChild(createDiv());
    const plugin = {
      app: obsidian.App.createMock(),
      settings,
      saveSettings: vi.fn(async () => {}),
      clearPlaybackProgress: vi.fn(async () => 0),
      getActiveDashboardView: vi.fn(async () => null),
      getDirectFeeds: vi.fn(async () => settings.feeds),
    } as unknown as RssDashboardPlugin;

    renderSidebarSettingsTab(containerEl, plugin, vi.fn());

    const toggles = Array.from(
      containerEl.querySelectorAll(
        ".rss-dashboard-icon-visibility-row .checkbox-container",
      ),
    );
    expect(toggles.length).toBeGreaterThan(0);
    expect(toggles.some((el) => el.classList.contains("is-disabled"))).toBe(
      false,
    );
  });
});

describe("Sidebar icon reorder controls with the toolbar hidden", () => {
  function renderIconRowsTab(hideToolbarEntirely: boolean) {
    const containerEl = document.body.appendChild(createDiv());
    const settings = cloneSettings();
    settings.display.hideToolbarEntirely = hideToolbarEntirely;
    const saveSettings = vi.fn(async () => {});
    const plugin = {
      app: obsidian.App.createMock(),
      settings,
      saveSettings,
      clearPlaybackProgress: vi.fn(async () => 0),
      getActiveDashboardView: vi.fn(async () => null),
      getDirectFeeds: vi.fn(async () => settings.feeds),
    } as unknown as RssDashboardPlugin;

    renderSidebarSettingsTab(containerEl, plugin, vi.fn());
    return { containerEl, plugin, saveSettings };
  }

  function getOrderButtons(containerEl: HTMLElement): HTMLButtonElement[] {
    return Array.from(
      containerEl.querySelectorAll<HTMLButtonElement>(
        ".rss-dashboard-icon-order-btn",
      ),
    );
  }

  function getDragHandles(containerEl: HTMLElement): HTMLButtonElement[] {
    return Array.from(
      containerEl.querySelectorAll<HTMLButtonElement>(
        ".rss-dashboard-icon-drag-handle",
      ),
    );
  }

  function getOrderButton(
    containerEl: HTMLElement,
    label: string,
  ): HTMLButtonElement {
    const match = getOrderButtons(containerEl).find(
      (btn) => btn.getAttribute("aria-label") === label,
    );
    if (!match) throw new Error(`Order button not found: ${label}`);
    return match;
  }

  function dropOnRow(
    containerEl: HTMLElement,
    targetId: string,
    fromId: string,
  ): void {
    const row = containerEl.querySelector(
      `.rss-dashboard-icon-visibility-row[data-icon-id="${targetId}"]`,
    );
    if (!row) throw new Error(`Icon row not found: ${targetId}`);
    const drop = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(drop, "dataTransfer", {
      value: { getData: () => fromId },
    });
    row.dispatchEvent(drop);
  }

  function toggleHideToolbar(containerEl: HTMLElement, value: boolean): void {
    const checkbox = getSettingByName(
      containerEl,
      "Hide toolbar entirely",
    ).querySelector<HTMLInputElement>("input[type='checkbox']");
    if (!checkbox) throw new Error("Hide toolbar toggle not found");
    checkbox.checked = value;
    checkbox.dispatchEvent(new Event("change", { bubbles: true }));
  }

  it("disables every arrow and drag handle when the toolbar is hidden at render time", () => {
    const { containerEl } = renderIconRowsTab(true);

    const buttons = getOrderButtons(containerEl);
    const handles = getDragHandles(containerEl);
    expect(buttons.length).toBeGreaterThan(0);
    expect(handles.length).toBeGreaterThan(0);
    expect(buttons.every((btn) => btn.disabled)).toBe(true);
    expect(handles.every((handle) => handle.disabled)).toBe(true);
    expect(
      handles.every((handle) => handle.getAttribute("draggable") === "false"),
    ).toBe(true);
  });

  it("does not reorder or save when a disabled arrow is clicked while the toolbar is hidden", () => {
    const { containerEl, plugin, saveSettings } = renderIconRowsTab(true);
    const orderBefore = [...(plugin.settings.display.iconOrder ?? [])];

    const firstRow = containerEl.querySelector(
      ".rss-dashboard-icon-visibility-row",
    );
    const label = firstRow
      ?.querySelector(".setting-item-name")
      ?.textContent?.trim();
    const down = getOrderButton(containerEl, `Move ${label} down`);
    down.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    expect(plugin.settings.display.iconOrder).toEqual(orderBefore);
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it("does not reorder or save when a row is dropped onto another while the toolbar is hidden", () => {
    const { containerEl, plugin, saveSettings } = renderIconRowsTab(true);
    const orderBefore = [...(plugin.settings.display.iconOrder ?? [])];
    const [firstId, secondId] = orderBefore;
    if (!firstId || !secondId) throw new Error("Expected default icon order");

    dropOnRow(containerEl, secondId, firstId);

    expect(plugin.settings.display.iconOrder).toEqual(orderBefore);
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it("disables the controls when the parent toggle is switched on and restores them when it is switched off", async () => {
    const { containerEl } = renderIconRowsTab(false);

    toggleHideToolbar(containerEl, true);
    await flushPromises();
    expect(getOrderButtons(containerEl).every((btn) => btn.disabled)).toBe(
      true,
    );
    expect(getDragHandles(containerEl).every((h) => h.disabled)).toBe(true);
    expect(
      getDragHandles(containerEl).every(
        (h) => h.getAttribute("draggable") === "false",
      ),
    ).toBe(true);

    toggleHideToolbar(containerEl, false);
    await flushPromises();
    const buttons = getOrderButtons(containerEl);
    const handles = getDragHandles(containerEl);
    expect(handles.every((h) => !h.disabled)).toBe(true);
    expect(handles.every((h) => h.getAttribute("draggable") === "true")).toBe(
      true,
    );
    // Arrows come in up/down pairs per row; the first row's up and the last
    // row's down stay disabled, every other arrow is enabled.
    const disabledCount = buttons.filter((btn) => btn.disabled).length;
    expect(disabledCount).toBe(2);
    expect(buttons[0]?.disabled).toBe(true);
    expect(buttons[buttons.length - 1]?.disabled).toBe(true);
  });

  it("still reorders and saves when the toolbar is shown", () => {
    const { containerEl, plugin, saveSettings } = renderIconRowsTab(false);
    const orderBefore = [...(plugin.settings.display.iconOrder ?? [])];
    const [firstId, secondId] = orderBefore;
    if (!firstId || !secondId) throw new Error("Expected default icon order");

    const firstRowLabel = containerEl
      .querySelector(
        `.rss-dashboard-icon-visibility-row[data-icon-id="${firstId}"] .setting-item-name`,
      )
      ?.textContent?.trim();
    getOrderButton(containerEl, `Move ${firstRowLabel} down`).dispatchEvent(
      new MouseEvent("click", { bubbles: true }),
    );

    expect(plugin.settings.display.iconOrder?.slice(0, 2)).toEqual([
      secondId,
      firstId,
    ]);
    expect(saveSettings).toHaveBeenCalledTimes(1);
  });
});
