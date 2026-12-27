import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import * as obsidian from "obsidian";
import { EditFeedModal } from "../../../src/modals/feed-manager/edit-feed-modal";
import { applyFeedRetentionLimits } from "../../../src/services/feed-parser";
import * as feedPreviewLoader from "../../../src/modals/feed-manager/feed-preview-loader";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import { lucideIconId } from "../test-icon-helpers";
import type { Feed, FeedItem, Tag } from "../../../src/types/types";
import type RssDashboardPlugin from "../../../main";

type MockApp = ReturnType<(typeof obsidian.App)["createMock"]>;

/**
 * Test fixture for article/item objects created by makeArticle().
 * Represents a minimal FeedItem-like structure for test mocking.
 */
type ArticleTestFixture = {
  title: string;
  link: string;
  description: string;
  pubDate: string;
  guid: string;
  feedTitle: string;
  feedUrl: string;
  coverImage: string;
  read: boolean;
  saved: boolean;
  starred: boolean;
  tags: Tag[];
  [key: string]: unknown;
};

/**
 * Test fixture for plugin mock objects.
 * Represents the partial plugin interface used in EditFeedModal tests.
 */
type PluginTestFixture = {
  app: MockApp;
  settings: {
    feeds: Feed[];
    folders: unknown[];
    maxItems: number;
    storageMode?: string;
    corsProxyEnabled: boolean;
    corsProxyUrl: string;
    articleSaving: { savedTemplates: unknown[] };
  };
  getFeedLocalStorageAddress?: (feed: Feed) => unknown;
  ensureFolderExists: (path: string) => Promise<void>;
  saveSettings: () => Promise<void>;
  notifyFiltersUpdated: () => void;
  refreshSelectedFeed?: (feed: Feed) => Promise<void>;
};

function createMockApp(): MockApp {
  return (
    obsidian.App as typeof obsidian.App & { createMock(): MockApp }
  ).createMock();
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

function flushPromises(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function getSelectBySettingName(
  containerEl: HTMLElement,
  name: string,
): HTMLSelectElement {
  const settingEl = getSettingByName(containerEl, name);
  const selectEl = settingEl.querySelector("select");
  if (!(selectEl instanceof HTMLSelectElement)) {
    throw new Error(`Select not found for setting: ${name}`);
  }
  return selectEl;
}

function getNumberInputBySettingName(
  containerEl: HTMLElement,
  name: string,
): HTMLInputElement {
  const settingEl = getSettingByName(containerEl, name);
  const inputEl = settingEl.querySelector('input[type="number"]');
  if (!(inputEl instanceof HTMLInputElement)) {
    throw new Error(`Number input not found for setting: ${name}`);
  }
  return inputEl;
}

function getButtonByText(
  containerEl: HTMLElement,
  label: string,
): HTMLButtonElement {
  const buttonEl = Array.from(containerEl.querySelectorAll("button")).find(
    (button) => button.textContent === label,
  );
  if (!(buttonEl instanceof HTMLButtonElement)) {
    throw new Error(`Button not found: ${label}`);
  }
  return buttonEl;
}

function getToggleBySettingName(
  containerEl: HTMLElement,
  name: string,
): HTMLInputElement {
  const settingEl = getSettingByName(containerEl, name);
  const toggleEl = settingEl.querySelector('input[type="checkbox"]');
  if (!(toggleEl instanceof HTMLInputElement)) {
    throw new Error(`Toggle not found for setting: ${name}`);
  }
  return toggleEl;
}

function getTextInputBySettingName(
  containerEl: HTMLElement,
  name: string,
): HTMLInputElement {
  const settingEl = getSettingByName(containerEl, name);
  const inputEl = settingEl.querySelector('input[type="text"]');
  if (!(inputEl instanceof HTMLInputElement)) {
    throw new Error(`Text input not found for setting: ${name}`);
  }
  return inputEl;
}

function getLocalStorageStatus(containerEl: HTMLElement): HTMLElement {
  const statusEl = containerEl.querySelector(".rss-edit-feed-storage-status");
  if (!(statusEl instanceof HTMLElement)) {
    throw new Error("Local storage status not found");
  }
  return statusEl;
}

function getLocalStorageFeedId(containerEl: HTMLElement): HTMLElement {
  const feedIdEl = containerEl.querySelector(".rss-edit-feed-storage-feed-id");
  if (!(feedIdEl instanceof HTMLElement)) {
    throw new Error("Local storage feed ID text not found");
  }
  return feedIdEl;
}

function getLocalStorageCopyButton(containerEl: HTMLElement): HTMLElement {
  const buttonEl = containerEl.querySelector(
    ".rss-edit-feed-storage-copy-button",
  );
  if (!(buttonEl instanceof HTMLElement)) {
    throw new Error("Local storage copy button not found");
  }
  return buttonEl;
}

function getTagTrigger(containerEl: HTMLElement): HTMLButtonElement {
  const trigger = containerEl.querySelector(
    ".rss-dashboard-tag-multi-select-trigger",
  );
  if (!(trigger instanceof HTMLButtonElement)) {
    throw new Error("Tag trigger not found");
  }
  return trigger;
}

function getOpenTagOption(name: string): HTMLButtonElement {
  const option = Array.from(
    document.body.querySelectorAll<HTMLButtonElement>(
      ".rss-dashboard-tag-multi-select-menu-option",
    ),
  ).find((el) => el.getAttribute("data-tag-name") === name);
  if (!(option instanceof HTMLButtonElement)) {
    throw new Error(`Tag option not found: ${name}`);
  }
  return option;
}

function makeArticle(
  guid: string,
  pubDate: string,
  overrides: Record<string, unknown> = {},
): ArticleTestFixture {
  return {
    title: guid,
    link: `https://example.com/${guid}`,
    description: "",
    pubDate,
    guid,
    feedTitle: "Old title",
    feedUrl: `https://example.com/${guid}`,
    coverImage: "",
    read: false,
    saved: false,
    starred: false,
    tags: [],
    ...overrides,
  } as ArticleTestFixture;
}

function asRssDashboardPlugin(plugin: PluginTestFixture): RssDashboardPlugin {
  return plugin as unknown as RssDashboardPlugin;
}

const AUTO_DELETE_TEST_NOW_MS = Date.parse("2026-05-01T00:00:00Z");

function makeServerFeedItems(): FeedItem[] {
  return [
    makeArticle("very-old-read", "2026-03-01T00:00:00Z", { read: true }),
    makeArticle("mid-read", "2026-04-10T00:00:00Z", { read: true }),
    makeArticle("recent-read", "2026-04-28T00:00:00Z", { read: true }),
    makeArticle("old-unread", "2026-03-01T00:00:00Z", { read: false }),
  ] as FeedItem[];
}

function getItemsForDuration(duration: number) {
  return applyFeedRetentionLimits(
    {
      title: "Old title",
      url: "https://example.com/old.xml",
      folder: "Tech",
      items: makeServerFeedItems(),
      lastUpdated: 0,
      autoDeleteDuration: duration,
      maxItemsLimit: 0,
    } as Feed,
    { nowMs: AUTO_DELETE_TEST_NOW_MS },
  ).items;
}

beforeEach(() => {
  installObsidianDomPolyfills();
  document.body.empty();
  Object.defineProperty(window, "innerWidth", {
    value: 1400,
    configurable: true,
  });
  vi.restoreAllMocks();
});

describe("EditFeedModal", () => {
  it("removes the native close button in the mobile layout", () => {
    Object.defineProperty(window, "innerWidth", {
      value: 500,
      configurable: true,
    });
    const app = createMockApp();
    const feed: Feed = {
      title: "Example feed",
      url: "https://example.com/feed.xml",
      folder: "Tech",
      items: [],
      lastUpdated: 0,
    };
    const plugin = {
      app,
      settings: {
        feeds: [feed],
        folders: [],
        maxItems: 50,
        corsProxyEnabled: false,
        corsProxyUrl: "",
        articleSaving: { savedTemplates: [] },
      },
      ensureFolderExists: vi.fn(async () => {}),
      saveSettings: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    };
    const modal = new EditFeedModal(
      app,
      asRssDashboardPlugin(plugin),
      feed,
      vi.fn(),
    );

    modal.open();

    expect(modal.modalEl.querySelector(".modal-header-button")).toBeNull();
    expect(modal.containerEl.isConnected).toBe(true);
  });

  it("keeps the native close button in the desktop layout", () => {
    const app = createMockApp();
    const feed: Feed = {
      title: "Example feed",
      url: "https://example.com/feed.xml",
      folder: "Tech",
      items: [],
      lastUpdated: 0,
    };
    const plugin = {
      app,
      settings: {
        feeds: [feed],
        folders: [],
        maxItems: 50,
        corsProxyEnabled: false,
        corsProxyUrl: "",
        articleSaving: { savedTemplates: [] },
      },
      ensureFolderExists: vi.fn(async () => {}),
      saveSettings: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    };
    const modal = new EditFeedModal(
      app,
      asRssDashboardPlugin(plugin),
      feed,
      vi.fn(),
    );

    modal.open();

    expect(modal.modalEl.querySelector(".modal-header-button")).not.toBeNull();
  });

  it.each([false, true])(
    "keeps duplicate URL edits open without changing data, and lets the user correct the URL (pre-existing duplicate: %s)",
    async (hasDuplicate) => {
      const app = createMockApp();
      const feed: Feed = {
        title: "Existing feed",
        url: "https://example.com/feed.xml",
        folder: "Tech",
        items: [makeArticle("one", "2026-09-01T00:00:00Z")],
        lastUpdated: 0,
        lastRefreshAttemptCompletedAt: 123,
        lastFetchError: "Timed out",
      };
      const other: Feed = {
        ...feed,
        url: "https://example.com/other.xml",
        items: [],
      };
      const plugin: PluginTestFixture = {
        app,
        settings: {
          feeds: [feed, other],
          folders: [],
          maxItems: 50,
          corsProxyEnabled: false,
          corsProxyUrl: "",
          articleSaving: { savedTemplates: [] },
        },
        ensureFolderExists: vi.fn(async () => {}),
        saveSettings: vi.fn(async () => {}),
        notifyFiltersUpdated: vi.fn(),
      };
      if (hasDuplicate) {
        plugin.settings.feeds.push({
          ...feed,
          title: "Duplicate feed",
          items: [],
        });
      }
      const before = structuredClone(plugin.settings);
      const onSave = vi.fn();
      const modal = new EditFeedModal(
        app,
        asRssDashboardPlugin(plugin),
        feed,
        onSave,
      );
      const close = vi.spyOn(modal, "close");
      const notice = vi.spyOn(console, "debug").mockImplementation(() => {});
      modal.open();

      for (const [name, value] of [
        ["Feed URL", other.url],
        ["Title", "Edited title"],
        ["Folder", "New folder"],
      ]) {
        const input = getTextInputBySettingName(modal.contentEl, name);
        input.value = value;
        input.dispatchEvent(new Event("input"));
      }
      const excludeToggle = getToggleBySettingName(
        modal.contentEl,
        "Exclude from refresh",
      );
      excludeToggle.checked = true;
      excludeToggle.dispatchEvent(new Event("change"));
      getButtonByText(modal.contentEl, "Save").click();
      await flushPromises();

      expect(notice).toHaveBeenCalledWith(
        "[Stub Notice]",
        "This feed URL already exists",
      );
      expect(plugin.settings).toEqual(before);
      expect(plugin.ensureFolderExists).not.toHaveBeenCalled();
      expect(plugin.saveSettings).not.toHaveBeenCalled();
      expect(plugin.notifyFiltersUpdated).not.toHaveBeenCalled();
      expect(onSave).not.toHaveBeenCalled();
      expect(close).not.toHaveBeenCalled();

      const urlInput = getTextInputBySettingName(modal.contentEl, "Feed URL");
      urlInput.value = feed.url;
      urlInput.dispatchEvent(new Event("input"));
      getButtonByText(modal.contentEl, "Save").click();
      await flushPromises();

      expect(feed).toMatchObject({
        title: "Edited title",
        url: before.feeds[0].url,
        folder: "New folder",
        excludeFromRefresh: true,
        lastRefreshAttemptCompletedAt: 123,
        lastFetchError: "Timed out",
      });
      expect(plugin.settings.feeds.slice(1)).toEqual(before.feeds.slice(1));
      expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
      expect(onSave).toHaveBeenCalledTimes(1);
      expect(close).toHaveBeenCalledTimes(1);
    },
  );

  it("persists the Article content shown first choice and clears it", async () => {
    const app = createMockApp();
    const feed: Feed = {
      title: "Example feed",
      url: "https://example.com/feed.xml",
      folder: "Tech",
      items: [],
      lastUpdated: 0,
    };
    const plugin: PluginTestFixture = {
      app,
      settings: {
        feeds: [feed],
        folders: [],
        maxItems: 50,
        corsProxyEnabled: false,
        corsProxyUrl: "",
        articleSaving: { savedTemplates: [] },
      },
      ensureFolderExists: vi.fn(async () => {}),
      saveSettings: vi.fn(async () => {}),
      refreshSelectedFeed: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    };

    const modal = new EditFeedModal(
      app,
      asRssDashboardPlugin(plugin),
      feed,
      vi.fn(),
    );
    modal.open();
    const select = getSelectBySettingName(
      modal.contentEl,
      "Article content shown first",
    );
    expect(select.value).toBe("");
    select.value = "rss";
    select.dispatchEvent(new Event("change"));
    getButtonByText(modal.contentEl, "Save").click();
    await flushPromises();
    expect(feed.articleContentFirst).toBe("rss");

    const reopened = new EditFeedModal(
      app,
      asRssDashboardPlugin(plugin),
      feed,
      vi.fn(),
    );
    reopened.open();
    const again = getSelectBySettingName(
      reopened.contentEl,
      "Article content shown first",
    );
    expect(again.value).toBe("rss");
    again.value = "";
    again.dispatchEvent(new Event("change"));
    getButtonByText(reopened.contentEl, "Save").click();
    await flushPromises();
    expect(feed.articleContentFirst).toBeUndefined();
  });

  it("saves where new episodes go in the queue, and since when", async () => {
    const feed = {
      title: "Show",
      url: "https://example.com/show.xml",
      folder: "",
      items: [],
      lastUpdated: 0,
      mediaType: "podcast",
    } as Feed;
    const plugin = {
      app: createMockApp(),
      settings: {
        feeds: [feed],
        folders: [],
        maxItems: 50,
        corsProxyEnabled: false,
        corsProxyUrl: "",
        articleSaving: { savedTemplates: [] },
      },
      ensureFolderExists: vi.fn(async () => {}),
      saveSettings: vi.fn(async () => {}),
      refreshSelectedFeed: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    };
    const choose = async (value: string) => {
      const modal = new EditFeedModal(
        createMockApp(),
        asRssDashboardPlugin(plugin),
        feed,
        vi.fn(),
      );
      modal.open();
      const select = getSelectBySettingName(
        modal.contentEl,
        "Auto-add to queue",
      );
      select.value = value;
      select.dispatchEvent(new Event("change"));
      getButtonByText(modal.contentEl, "Save").click();
      await flushPromises();
    };

    const before = Date.now();
    await choose("end");
    const since = feed.autoQueue?.since ?? 0;
    expect(feed.autoQueue?.position).toBe("end");
    expect(since).toBeGreaterThanOrEqual(before);

    feed.autoQueue = { position: "end", since: since - 5000 };
    await choose("next");
    expect(feed.autoQueue).toEqual({ position: "next", since: since - 5000 });

    await choose("");
    expect(feed.autoQueue).toBeUndefined();
  });

  it("does not offer the queue for a feed with only articles", () => {
    const feed = {
      title: "News",
      url: "https://example.com/news.xml",
      folder: "",
      items: [],
      lastUpdated: 0,
      mediaType: "article",
    } as Feed;
    const modal = new EditFeedModal(
      createMockApp(),
      asRssDashboardPlugin({
        app: createMockApp(),
        settings: {
          feeds: [feed],
          folders: [],
          maxItems: 50,
          corsProxyEnabled: false,
          corsProxyUrl: "",
          articleSaving: { savedTemplates: [] },
        },
        ensureFolderExists: vi.fn(async () => {}),
        saveSettings: vi.fn(async () => {}),
        refreshSelectedFeed: vi.fn(async () => {}),
        notifyFiltersUpdated: vi.fn(),
      }),
      feed,
      vi.fn(),
    );
    modal.open();
    expect(modal.contentEl.textContent).not.toContain("Auto-add to queue");
  });

  it("persists an encoding change and immediately refreshes the feed", async () => {
    const app = createMockApp();
    const feed: Feed = {
      title: "Example feed",
      url: "https://example.com/feed.xml",
      folder: "Tech",
      items: [],
      lastUpdated: 0,
    };
    const refreshSelectedFeed = vi.fn(async () => {});
    const plugin: PluginTestFixture = {
      app,
      settings: {
        feeds: [feed],
        folders: [],
        maxItems: 50,
        corsProxyEnabled: false,
        corsProxyUrl: "",
        articleSaving: { savedTemplates: [] },
      },
      ensureFolderExists: vi.fn(async () => {}),
      saveSettings: vi.fn(async () => {}),
      refreshSelectedFeed,
      notifyFiltersUpdated: vi.fn(),
    };

    const modal = new EditFeedModal(
      app,
      asRssDashboardPlugin(plugin),
      feed,
      vi.fn(),
    );
    modal.open();

    const encodingSelect = getSelectBySettingName(
      modal.contentEl,
      "Feed encoding",
    );
    expect(encodingSelect.value).toBe("auto");
    encodingSelect.value = "windows-1251";
    encodingSelect.dispatchEvent(new Event("change"));

    getButtonByText(modal.contentEl, "Save").click();
    await flushPromises();

    expect(feed.feedEncoding).toBe("windows-1251");
    expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
    expect(refreshSelectedFeed).toHaveBeenCalledWith(feed);
  });

  it("loads the feed when Enter is pressed in the URL field", () => {
    const app = createMockApp();
    const feed: Feed = {
      title: "Existing feed",
      url: "https://example.com/feed.xml",
      folder: "Tech",
      items: [],
      lastUpdated: 0,
    } as Feed;
    const plugin = {
      app,
      settings: {
        feeds: [feed],
        folders: [],
        maxItems: 50,
        corsProxyEnabled: false,
        corsProxyUrl: "",
        media: {},
        articleSaving: { savedTemplates: [] },
      },
      ensureFolderExists: vi.fn(async () => {}),
      saveSettings: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
      refreshSelectedFeed: vi.fn(async () => {}),
    } as unknown as RssDashboardPlugin;

    const modal = new EditFeedModal(app, plugin, feed, vi.fn());
    modal.open();

    const handleLoadFeedSpy = vi
      .spyOn(
        modal as unknown as { handleLoadFeed: () => Promise<void> },
        "handleLoadFeed",
      )
      .mockResolvedValue(undefined);

    const urlSetting = getSettingByName(modal.contentEl, "Feed URL");
    const urlInput = urlSetting.querySelector(
      'input[type="text"]',
    ) as HTMLInputElement;

    urlInput.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );

    expect(handleLoadFeedSpy).toHaveBeenCalledTimes(1);
  });

  it("renders storage status text and feed ID for shard mode", () => {
    const app = createMockApp();
    const feed: Feed = {
      title: "Old title",
      url: "https://example.com/old.xml",
      folder: "Tech",
      items: [],
      lastUpdated: 0,
      feedId: "feed-123",
    } as unknown as Feed;

    const plugin = {
      app,
      settings: {
        feeds: [feed],
        folders: [],
        maxItems: 50,
        storageMode: "vault-shards",
        corsProxyEnabled: false,
        corsProxyUrl: "",
        articleSaving: { savedTemplates: [] },
      },
      getFeedLocalStorageAddress: vi.fn(() => ({
        mode: "vault-shards",
        address: "RSS Data/Feeds/feed-123.json",
      })),
      ensureFolderExists: vi.fn(async () => {}),
      saveSettings: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    };

    const modal = new EditFeedModal(
      app,
      asRssDashboardPlugin(plugin),
      feed,
      vi.fn(),
    );
    modal.open();

    expect(getLocalStorageStatus(modal.contentEl).textContent).toBe(
      "Stored in shard storage",
    );
    expect(getLocalStorageFeedId(modal.contentEl).textContent).toBe(
      "Feed ID: feed-123",
    );
  });

  it("copies the resolved local storage address when the copy icon is clicked", async () => {
    const app = createMockApp();
    const feed: Feed = {
      title: "Old title",
      url: "https://example.com/old.xml",
      folder: "Tech",
      items: [],
      lastUpdated: 0,
      feedId: "feed-123",
    } as unknown as Feed;
    const writeTextSpy = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextSpy },
      configurable: true,
    });

    const plugin = {
      app,
      settings: {
        feeds: [feed],
        folders: [],
        maxItems: 50,
        storageMode: "vault-shards",
        corsProxyEnabled: false,
        corsProxyUrl: "",
        articleSaving: { savedTemplates: [] },
      },
      getFeedLocalStorageAddress: vi.fn(() => ({
        mode: "vault-shards",
        address: "RSS Data/Feeds/feed-123.json",
      })),
      ensureFolderExists: vi.fn(async () => {}),
      saveSettings: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    };

    const modal = new EditFeedModal(
      app,
      asRssDashboardPlugin(plugin),
      feed,
      vi.fn(),
    );
    modal.open();

    getLocalStorageCopyButton(modal.contentEl).click();
    await flushPromises();

    expect(writeTextSpy).toHaveBeenCalledWith("RSS Data/Feeds/feed-123.json");
  });

  it("renders the copy-address control as a native button", () => {
    const app = createMockApp();
    const feed: Feed = {
      title: "Old title",
      url: "https://example.com/old.xml",
      folder: "Tech",
      items: [],
      lastUpdated: 0,
    };
    const plugin = {
      app,
      settings: {
        feeds: [feed],
        folders: [],
        maxItems: 50,
        storageMode: "vault-shards",
        corsProxyEnabled: false,
        corsProxyUrl: "",
        articleSaving: { savedTemplates: [] },
      },
      getFeedLocalStorageAddress: vi.fn(() => ({
        mode: "vault-shards",
        address: "RSS Data/Feeds/feed-123.json",
      })),
      ensureFolderExists: vi.fn(async () => {}),
      saveSettings: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    };
    const modal = new EditFeedModal(
      app,
      asRssDashboardPlugin(plugin),
      feed,
      vi.fn(),
    );
    modal.open();

    const button = getLocalStorageCopyButton(modal.contentEl);
    expect(button.tagName).toBe("BUTTON");
    expect(button.getAttribute("type")).toBe("button");
    expect(button.getAttribute("aria-label")).toBe(
      "Copy local storage address",
    );
    expect(button.hasAttribute("role")).toBe(false);
    expect(button.hasAttribute("tabindex")).toBe(false);
  });

  it("opens with the per-feed controls expanded and highlighted when requested", () => {
    const app = createMockApp();
    const feed: Feed = {
      title: "Old title",
      url: "https://example.com/old.xml",
      folder: "Tech",
      items: [],
      lastUpdated: 0,
    } as unknown as Feed;

    const plugin = {
      app,
      settings: {
        feeds: [feed],
        folders: [],
        maxItems: 50,
        corsProxyEnabled: false,
        corsProxyUrl: "",
        articleSaving: { savedTemplates: [] },
      },
      ensureFolderExists: vi.fn(async () => {}),
      saveSettings: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    };

    const modal = new EditFeedModal(
      app,
      asRssDashboardPlugin(plugin),
      feed,
      vi.fn(),
      { expandSection: "per-feed", highlightSection: "per-feed" },
    );
    modal.open();

    const details = modal.contentEl.querySelector(
      ".rss-per-feed-controls-details",
    ) as HTMLDetailsElement;
    const autoDeleteSetting = getSettingByName(
      modal.contentEl,
      "Auto delete articles duration",
    );

    expect(details.open).toBe(true);
    expect(details.classList.contains("rss-per-feed-controls-highlight")).toBe(
      true,
    );
    expect(
      autoDeleteSetting.classList.contains(
        "rss-per-feed-auto-delete-highlight",
      ),
    ).toBe(true);
  });

  it("pre-selects explicit Off and persists -1 on Save", async () => {
    const app = createMockApp();
    const feed: Feed = {
      title: "Old title",
      url: "https://example.com/old.xml",
      folder: "Tech",
      items: [],
      lastUpdated: 0,
      scanInterval: -1,
    } as unknown as Feed;

    const plugin = {
      app,
      settings: {
        feeds: [feed],
        folders: [],
        maxItems: 50,
        corsProxyEnabled: false,
        corsProxyUrl: "",
        articleSaving: { savedTemplates: [] },
      },
      ensureFolderExists: vi.fn(async () => {}),
      saveSettings: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    };

    const modal = new EditFeedModal(
      app,
      asRssDashboardPlugin(plugin),
      feed,
      vi.fn(),
    );
    modal.open();

    const scanIntervalSelect = getSelectBySettingName(
      modal.contentEl,
      "Auto-refresh interval",
    );
    expect(scanIntervalSelect.value).toBe("-1");

    getButtonByText(modal.contentEl, "Save").click();
    await flushPromises();

    expect(feed.scanInterval).toBe(-1);
    expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
  });

  it("persists inherited auto-refresh as 0 on Save", async () => {
    const app = createMockApp();
    const feed: Feed = {
      title: "Old title",
      url: "https://example.com/old.xml",
      folder: "Tech",
      items: [],
      lastUpdated: 0,
      scanInterval: 15,
    } as unknown as Feed;

    const plugin = {
      app,
      settings: {
        feeds: [feed],
        folders: [],
        maxItems: 50,
        corsProxyEnabled: false,
        corsProxyUrl: "",
        articleSaving: { savedTemplates: [] },
      },
      ensureFolderExists: vi.fn(async () => {}),
      saveSettings: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    };

    const modal = new EditFeedModal(
      app,
      asRssDashboardPlugin(plugin),
      feed,
      vi.fn(),
    );
    modal.open();

    const scanIntervalSelect = getSelectBySettingName(
      modal.contentEl,
      "Auto-refresh interval",
    );
    scanIntervalSelect.value = "0";
    scanIntervalSelect.dispatchEvent(new Event("change"));

    getButtonByText(modal.contentEl, "Save").click();
    await flushPromises();

    expect(feed.scanInterval).toBe(0);
    expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
  });

  it("persists exclude-from-refresh when enabled", async () => {
    const app = createMockApp();
    const feed: Feed = {
      title: "Old title",
      url: "https://example.com/old.xml",
      folder: "Tech",
      items: [],
      lastUpdated: 0,
      excludeFromRefresh: false,
    } as unknown as Feed;

    const plugin = {
      app,
      settings: {
        feeds: [feed],
        folders: [],
        maxItems: 50,
        corsProxyEnabled: false,
        corsProxyUrl: "",
        articleSaving: { savedTemplates: [] },
      },
      ensureFolderExists: vi.fn(async () => {}),
      saveSettings: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    };

    const modal = new EditFeedModal(
      app,
      asRssDashboardPlugin(plugin),
      feed,
      vi.fn(),
    );
    modal.open();

    const excludeToggle = getToggleBySettingName(
      modal.contentEl,
      "Exclude from refresh",
    );
    excludeToggle.checked = true;
    excludeToggle.dispatchEvent(new Event("change"));

    getButtonByText(modal.contentEl, "Save").click();
    await flushPromises();

    expect(feed.excludeFromRefresh).toBe(true);
    expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
  });

  it("persists auto-delete duration when changing from disabled to a preset", async () => {
    const app = createMockApp();
    const feed: Feed = {
      title: "Old title",
      url: "https://example.com/old.xml",
      folder: "Tech",
      items: [],
      lastUpdated: 0,
      autoDeleteDuration: 0,
    } as unknown as Feed;

    const plugin = {
      app,
      settings: {
        feeds: [feed],
        folders: [],
        maxItems: 50,
        corsProxyEnabled: false,
        corsProxyUrl: "",
        articleSaving: { savedTemplates: [] },
      },
      ensureFolderExists: vi.fn(async () => {}),
      saveSettings: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    };

    const modal = new EditFeedModal(
      app,
      asRssDashboardPlugin(plugin),
      feed,
      vi.fn(),
    );
    modal.open();

    const autoDeleteSelect = getSelectBySettingName(
      modal.contentEl,
      "Auto delete articles duration",
    );
    autoDeleteSelect.value = "30";
    autoDeleteSelect.dispatchEvent(new Event("change"));

    getButtonByText(modal.contentEl, "Save").click();
    await flushPromises();

    expect(feed.autoDeleteDuration).toBe(30);
    expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
  });

  it("persists auto-delete duration when changing from a preset to disabled", async () => {
    const app = createMockApp();
    const feed: Feed = {
      title: "Old title",
      url: "https://example.com/old.xml",
      folder: "Tech",
      items: [],
      lastUpdated: 0,
      autoDeleteDuration: 30,
    } as unknown as Feed;

    const plugin = {
      app,
      settings: {
        feeds: [feed],
        folders: [],
        maxItems: 50,
        corsProxyEnabled: false,
        corsProxyUrl: "",
        articleSaving: { savedTemplates: [] },
      },
      ensureFolderExists: vi.fn(async () => {}),
      saveSettings: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    };

    const modal = new EditFeedModal(
      app,
      asRssDashboardPlugin(plugin),
      feed,
      vi.fn(),
    );
    modal.open();

    const autoDeleteSelect = getSelectBySettingName(
      modal.contentEl,
      "Auto delete articles duration",
    );
    autoDeleteSelect.value = "0";
    autoDeleteSelect.dispatchEvent(new Event("change"));

    getButtonByText(modal.contentEl, "Save").click();
    await flushPromises();

    expect(feed.autoDeleteDuration).toBe(0);
    expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
  });

  it("persists the latest preset auto-delete duration after toggling between timeframes", async () => {
    const app = createMockApp();
    const feed: Feed = {
      title: "Old title",
      url: "https://example.com/old.xml",
      folder: "Tech",
      items: [],
      lastUpdated: 0,
      autoDeleteDuration: 30,
    } as unknown as Feed;

    const plugin = {
      app,
      settings: {
        feeds: [feed],
        folders: [],
        maxItems: 50,
        corsProxyEnabled: false,
        corsProxyUrl: "",
        articleSaving: { savedTemplates: [] },
      },
      ensureFolderExists: vi.fn(async () => {}),
      saveSettings: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    };

    const modal = new EditFeedModal(
      app,
      asRssDashboardPlugin(plugin),
      feed,
      vi.fn(),
    );
    modal.open();

    const autoDeleteSelect = getSelectBySettingName(
      modal.contentEl,
      "Auto delete articles duration",
    );
    autoDeleteSelect.value = "7";
    autoDeleteSelect.dispatchEvent(new Event("change"));
    autoDeleteSelect.value = "30";
    autoDeleteSelect.dispatchEvent(new Event("change"));

    getButtonByText(modal.contentEl, "Save").click();
    await flushPromises();

    expect(feed.autoDeleteDuration).toBe(30);
    expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
  });

  it("persists a custom auto-delete duration on save", async () => {
    const app = createMockApp();
    const feed: Feed = {
      title: "Old title",
      url: "https://example.com/old.xml",
      folder: "Tech",
      items: [],
      lastUpdated: 0,
      autoDeleteDuration: 0,
    } as unknown as Feed;

    const plugin = {
      app,
      settings: {
        feeds: [feed],
        folders: [],
        maxItems: 50,
        corsProxyEnabled: false,
        corsProxyUrl: "",
        articleSaving: { savedTemplates: [] },
      },
      ensureFolderExists: vi.fn(async () => {}),
      saveSettings: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    };

    const modal = new EditFeedModal(
      app,
      asRssDashboardPlugin(plugin),
      feed,
      vi.fn(),
    );
    modal.open();

    const autoDeleteSelect = getSelectBySettingName(
      modal.contentEl,
      "Auto delete articles duration",
    );
    autoDeleteSelect.value = "custom";
    autoDeleteSelect.dispatchEvent(new Event("change"));

    const customInput = getNumberInputBySettingName(
      modal.contentEl,
      "Auto delete articles duration",
    );
    customInput.value = "45";
    customInput.dispatchEvent(new Event("change"));

    getButtonByText(modal.contentEl, "Save").click();
    await flushPromises();

    expect(feed.autoDeleteDuration).toBe(45);
    expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
  });

  it.each([
    {
      label: "applies a newly enabled 30-day window immediately",
      initialDuration: 0,
      initialItems: getItemsForDuration(0),
      selections: ["30"],
      expectedDuration: 30,
      expectedGuids: ["recent-read", "mid-read"],
    },
    {
      label: "keeps current items when switching from 30 days to disabled",
      initialDuration: 30,
      initialItems: getItemsForDuration(30),
      selections: ["0"],
      expectedDuration: 0,
      expectedGuids: ["recent-read", "mid-read", "old-unread", "very-old-read"],
    },
    {
      label:
        "prunes additional old items when tightening from 30 days to 7 days",
      initialDuration: 30,
      initialItems: getItemsForDuration(30),
      selections: ["7"],
      expectedDuration: 7,
      expectedGuids: ["recent-read"],
    },
    {
      label:
        "does not restore previously retained old items when loosening from 7 days to 30 days",
      initialDuration: 7,
      initialItems: getItemsForDuration(7),
      selections: ["30"],
      expectedDuration: 30,
      expectedGuids: ["recent-read", "mid-read"],
    },
    {
      label:
        "applies the latest timeframe after toggling from custom to preset",
      initialDuration: 45,
      initialItems: getItemsForDuration(45),
      selections: ["custom", "45", "7"],
      expectedDuration: 7,
      expectedGuids: ["recent-read"],
    },
  ])(
    "$label",
    async ({
      initialDuration,
      initialItems,
      selections,
      expectedDuration,
      expectedGuids,
    }) => {
      vi.spyOn(Date, "now").mockReturnValue(AUTO_DELETE_TEST_NOW_MS);

      const app = createMockApp();
      const feed: Feed = {
        title: "Old title",
        url: "https://example.com/old.xml",
        folder: "Tech",
        items: initialItems,
        lastUpdated: 0,
        autoDeleteDuration: initialDuration,
        maxItemsLimit: 0,
      } as unknown as Feed;

      const refreshSelectedFeed = vi.fn(async (targetFeed: Feed) => {
        targetFeed.items = getItemsForDuration(
          targetFeed.autoDeleteDuration ?? 0,
        );
      });

      const plugin = {
        app,
        settings: {
          feeds: [feed],
          folders: [],
          maxItems: 50,
          corsProxyEnabled: false,
          corsProxyUrl: "",
          articleSaving: { savedTemplates: [] },
        },
        ensureFolderExists: vi.fn(async () => {}),
        saveSettings: vi.fn(async () => {}),
        refreshSelectedFeed,
        notifyFiltersUpdated: vi.fn(),
      };

      const modal = new EditFeedModal(
        app,
        asRssDashboardPlugin(plugin),
        feed,
        vi.fn(),
      );
      modal.open();

      const autoDeleteSelect = getSelectBySettingName(
        modal.contentEl,
        "Auto delete articles duration",
      );

      for (const selection of selections) {
        if (selection === "custom") {
          autoDeleteSelect.value = "custom";
          autoDeleteSelect.dispatchEvent(new Event("change"));
          continue;
        }

        const customValue = Number.parseInt(selection, 10);
        if (autoDeleteSelect.value === "custom" && !Number.isNaN(customValue)) {
          const customInput = getNumberInputBySettingName(
            modal.contentEl,
            "Auto delete articles duration",
          );
          customInput.value = selection;
          customInput.dispatchEvent(new Event("change"));
          continue;
        }

        autoDeleteSelect.value = selection;
        autoDeleteSelect.dispatchEvent(new Event("change"));
      }

      getButtonByText(modal.contentEl, "Save").click();
      await flushPromises();

      expect(feed.autoDeleteDuration).toBe(expectedDuration);
      expect(refreshSelectedFeed).toHaveBeenCalledTimes(1);
      expect(feed.items.map((item) => item.guid)).toEqual(expectedGuids);
    },
  );

  it("pre-fills values and persists updates on Save", async () => {
    const app = createMockApp();
    const feed: Feed = {
      title: "Old title",
      url: "https://example.com/old.xml",
      folder: "Tech",
      items: [
        {
          title: "Item",
          link: "https://example.com",
          pubDate: "2020-01-01",
          feedTitle: "Old title",
        } as unknown as ArticleTestFixture,
      ],
      lastUpdated: 0,
    };

    const plugin = {
      app,
      settings: {
        feeds: [feed],
        folders: [],
        maxItems: 50,
        corsProxyEnabled: false,
        corsProxyUrl: "",
        articleSaving: { savedTemplates: [] },
      },
      ensureFolderExists: vi.fn(async () => {}),
      saveSettings: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    };

    const onSave = vi.fn();
    const modal = new EditFeedModal(
      app,
      asRssDashboardPlugin(plugin),
      feed,
      onSave,
    );
    const closeSpy = vi.spyOn(modal, "close");
    modal.open();

    const urlSetting = getSettingByName(modal.contentEl, "Feed URL");
    const urlInput = urlSetting.querySelector(
      'input[type="text"]',
    ) as HTMLInputElement;
    expect(urlInput.value).toBe("https://example.com/old.xml");

    const titleSetting = getSettingByName(modal.contentEl, "Title");
    const titleInput = titleSetting.querySelector(
      'input[type="text"]',
    ) as HTMLInputElement;
    titleInput.value = "New title";
    titleInput.dispatchEvent(new Event("input"));

    const saveBtn = getButtonByText(modal.contentEl, "Save");
    saveBtn.click();
    await flushPromises();

    expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
    expect(plugin.notifyFiltersUpdated).toHaveBeenCalledTimes(1);
    expect(feed.title).toBe("New title");
    expect(feed.items[0].feedTitle).toBe("New title");
    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("Cancel closes without persisting", async () => {
    const app = createMockApp();
    const feed: Feed = {
      title: "T",
      url: "u",
      folder: "",
      items: [],
      lastUpdated: 0,
    } as unknown as Feed;

    const plugin = {
      app,
      settings: {
        feeds: [feed],
        folders: [],
        maxItems: 50,
        corsProxyEnabled: false,
        corsProxyUrl: "",
        articleSaving: { savedTemplates: [] },
      },
      ensureFolderExists: vi.fn(async () => {}),
      saveSettings: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    };

    const modal = new EditFeedModal(
      app,
      asRssDashboardPlugin(plugin),
      feed,
      vi.fn(),
    );
    const closeSpy = vi.spyOn(modal, "close");
    modal.open();

    const cancelBtn = getButtonByText(modal.contentEl, "Cancel");
    cancelBtn.click();
    await flushPromises();

    expect(plugin.saveSettings).toHaveBeenCalledTimes(0);
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it("shows a Mastodon conversion notice and routes to the configured Mastodon folder in Edit", async () => {
    const app = createMockApp();
    const feed: Feed = {
      title: "Old title",
      url: "https://example.com/old.xml",
      folder: "Uncategorized",
      items: [],
      lastUpdated: 0,
    } as unknown as Feed;

    vi.spyOn(feedPreviewLoader, "resolveAndLoadPreview").mockResolvedValue({
      detectedType: "rss",
      inputUrl: "https://mastodon.social/@user",
      finalUrl: "https://mastodon.social/@user.rss",
      isMastodonConversion: true,
      title: "Mastodon timeline",
      latestPubDate: "2026-05-01T00:00:00.000Z",
      hasEntries: true,
    });

    const plugin = {
      app,
      settings: {
        feeds: [feed],
        folders: [],
        maxItems: 50,
        corsProxyEnabled: false,
        corsProxyUrl: "",
        articleSaving: { savedTemplates: [] },
        media: {
          defaultMastodonFolder: "Social/Mastodon",
          defaultYouTubeFolder: "Videos",
          defaultPodcastFolder: "Podcast",
          defaultRssFolder: "RSS",
        },
      },
      ensureFolderExists: vi.fn(async () => {}),
      saveSettings: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    };

    const modal = new EditFeedModal(
      app,
      asRssDashboardPlugin(plugin),
      feed,
      vi.fn(),
    );
    modal.open();

    const urlInput = getTextInputBySettingName(modal.contentEl, "Feed URL");
    urlInput.value = "https://mastodon.social/@user";
    urlInput.dispatchEvent(new Event("input"));

    getButtonByText(modal.contentEl, "Load").click();
    await flushPromises();

    const folderInput = getTextInputBySettingName(modal.contentEl, "Folder");
    expect(folderInput.value).toBe("Social/Mastodon");

    const statusSetting = getSettingByName(modal.contentEl, "Status");
    expect(statusSetting.textContent).toContain(
      "Mastodon > RSS auto-discovery",
    );
  });

  it("preserves a custom folder in Edit when loading a Mastodon feed", async () => {
    const app = createMockApp();
    const feed: Feed = {
      title: "Old title",
      url: "https://example.com/old.xml",
      folder: "My Custom Folder",
      items: [],
      lastUpdated: 0,
    } as unknown as Feed;

    vi.spyOn(feedPreviewLoader, "resolveAndLoadPreview").mockResolvedValue({
      detectedType: "rss",
      inputUrl: "https://mastodon.social/@user",
      finalUrl: "https://mastodon.social/@user.rss",
      isMastodonConversion: true,
      title: "Mastodon timeline",
      latestPubDate: "2026-05-01T00:00:00.000Z",
      hasEntries: true,
    });

    const plugin = {
      app,
      settings: {
        feeds: [feed],
        folders: [],
        maxItems: 50,
        corsProxyEnabled: false,
        corsProxyUrl: "",
        articleSaving: { savedTemplates: [] },
        media: {
          defaultMastodonFolder: "Social/Mastodon",
          defaultYouTubeFolder: "Videos",
          defaultPodcastFolder: "Podcast",
          defaultRssFolder: "RSS",
        },
      },
      ensureFolderExists: vi.fn(async () => {}),
      saveSettings: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    };

    const modal = new EditFeedModal(
      app,
      asRssDashboardPlugin(plugin),
      feed,
      vi.fn(),
    );
    modal.open();

    const urlInput = getTextInputBySettingName(modal.contentEl, "Feed URL");
    urlInput.value = "https://mastodon.social/@user";
    urlInput.dispatchEvent(new Event("input"));

    getButtonByText(modal.contentEl, "Load").click();
    await flushPromises();

    const folderInput = getTextInputBySettingName(modal.contentEl, "Folder");
    expect(folderInput.value).toBe("My Custom Folder");
  });

  it("renders tag multi-select with pre-populated values and does not open confirm modal if customTags are unchanged on save", async () => {
    const app = createMockApp();
    const feed: Feed = {
      title: "Old title",
      url: "https://example.com/old.xml",
      folder: "Uncategorized",
      items: [],
      lastUpdated: 0,
      customTags: ["News"],
    } as unknown as Feed;

    const plugin: PluginTestFixture = {
      app,
      settings: {
        feeds: [feed],
        folders: [],
        maxItems: 50,
        availableTags: [
          { name: "News", color: "#111122" },
          { name: "Tech", color: "#228811" },
        ],
        articleSaving: { savedTemplates: [] },
        corsProxyEnabled: false,
        corsProxyUrl: "",
      } as PluginTestFixture["settings"],
      ensureFolderExists: vi.fn(async () => {}),
      saveSettings: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    };

    const rssPlugin = plugin as unknown as RssDashboardPlugin;

    const modal = new EditFeedModal(app, rssPlugin, feed, vi.fn());
    modal.open();

    const trigger = getTagTrigger(modal.contentEl);
    expect(trigger.textContent).toContain("News");

    // Click save without changing anything
    getButtonByText(modal.contentEl, "Save").click();
    await flushPromises();

    // Should save directly and not open confirmation
    expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
    expect(feed.customTags).toEqual(["News"]);
  });

  it("opens TagApplicationConfirmModal on save when customTags change, and processes apply_existing", async () => {
    const app = createMockApp();
    const feed: Feed = {
      title: "Old title",
      url: "https://example.com/old.xml",
      folder: "Uncategorized",
      items: [{ title: "Item 1", tags: [{ name: "Tech", color: "#228811" }] }],
      lastUpdated: 0,
      customTags: ["Tech"],
    } as unknown as Feed;

    const plugin: PluginTestFixture = {
      app,
      settings: {
        feeds: [feed],
        folders: [],
        maxItems: 50,
        availableTags: [
          { name: "News", color: "#111122" },
          { name: "Tech", color: "#228811" },
        ],
        articleSaving: { savedTemplates: [] },
        corsProxyEnabled: false,
        corsProxyUrl: "",
      } as PluginTestFixture["settings"],
      ensureFolderExists: vi.fn(async () => {}),
      saveSettings: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    };

    const rssPlugin = plugin as unknown as RssDashboardPlugin;

    const modal = new EditFeedModal(app, rssPlugin, feed, vi.fn());
    modal.open();

    const trigger = getTagTrigger(modal.contentEl);
    trigger.click();
    getOpenTagOption("News").click();
    getOpenTagOption("Tech").click();

    const { TagApplicationConfirmModal } =
      await import("../../../src/modals/feed-manager/tag-application-confirm-modal");
    const mockWaitForClose = vi
      .spyOn(TagApplicationConfirmModal.prototype, "waitForClose")
      .mockResolvedValue("apply_existing");
    const mockOpen = vi
      .spyOn(TagApplicationConfirmModal.prototype, "open")
      .mockImplementation(() => {});

    getButtonByText(modal.contentEl, "Save").click();
    await flushPromises();

    expect(mockOpen).toHaveBeenCalledTimes(1);
    expect(mockWaitForClose).toHaveBeenCalledTimes(1);

    // After applying retroactively: News should be applied, Tech should be removed from items
    expect(feed.customTags).toEqual(["News"]);
    expect(feed.items[0].tags).toEqual([{ name: "News", color: "#111122" }]);
    expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
  });

  it("opens TagApplicationConfirmModal on save when customTags change, and processes future_only", async () => {
    const app = createMockApp();
    const feed: Feed = {
      title: "Old title",
      url: "https://example.com/old.xml",
      folder: "Uncategorized",
      items: [{ title: "Item 1", tags: [{ name: "Tech", color: "#228811" }] }],
      lastUpdated: 0,
      customTags: ["Tech"],
    } as unknown as Feed;

    const plugin: PluginTestFixture = {
      app,
      settings: {
        feeds: [feed],
        folders: [],
        maxItems: 50,
        availableTags: [
          { name: "News", color: "#111122" },
          { name: "Tech", color: "#228811" },
        ],
        articleSaving: { savedTemplates: [] },
        corsProxyEnabled: false,
        corsProxyUrl: "",
      } as PluginTestFixture["settings"],
      ensureFolderExists: vi.fn(async () => {}),
      saveSettings: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    };

    const rssPlugin = plugin as unknown as RssDashboardPlugin;

    const modal = new EditFeedModal(app, rssPlugin, feed, vi.fn());
    modal.open();

    const trigger = getTagTrigger(modal.contentEl);
    trigger.click();
    getOpenTagOption("News").click();
    getOpenTagOption("Tech").click();

    const { TagApplicationConfirmModal } =
      await import("../../../src/modals/feed-manager/tag-application-confirm-modal");
    const mockWaitForClose = vi
      .spyOn(TagApplicationConfirmModal.prototype, "waitForClose")
      .mockResolvedValue("future_only");
    const mockOpen = vi
      .spyOn(TagApplicationConfirmModal.prototype, "open")
      .mockImplementation(() => {});

    getButtonByText(modal.contentEl, "Save").click();
    await flushPromises();

    expect(mockOpen).toHaveBeenCalledTimes(1);
    expect(mockWaitForClose).toHaveBeenCalledTimes(1);

    // Only customTags on feed should update, items remain untouched
    expect(feed.customTags).toEqual(["News"]);
    expect(feed.items[0].tags).toEqual([{ name: "Tech", color: "#228811" }]);
    expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
  });

  it("opens TagApplicationConfirmModal on save when customTags change, and processes cancel_save", async () => {
    const app = createMockApp();
    const feed: Feed = {
      title: "Old title",
      url: "https://example.com/old.xml",
      folder: "Uncategorized",
      items: [{ title: "Item 1", tags: [{ name: "Tech", color: "#228811" }] }],
      lastUpdated: 0,
      customTags: ["Tech"],
    } as unknown as Feed;

    const plugin: PluginTestFixture = {
      app,
      settings: {
        feeds: [feed],
        folders: [],
        maxItems: 50,
        availableTags: [
          { name: "News", color: "#111122" },
          { name: "Tech", color: "#228811" },
        ],
        articleSaving: { savedTemplates: [] },
        corsProxyEnabled: false,
        corsProxyUrl: "",
      } as PluginTestFixture["settings"],
      ensureFolderExists: vi.fn(async () => {}),
      saveSettings: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    };

    const rssPlugin = plugin as unknown as RssDashboardPlugin;

    const modal = new EditFeedModal(app, rssPlugin, feed, vi.fn());
    modal.open();

    const trigger = getTagTrigger(modal.contentEl);
    trigger.click();
    getOpenTagOption("News").click();
    getOpenTagOption("Tech").click();

    const { TagApplicationConfirmModal } =
      await import("../../../src/modals/feed-manager/tag-application-confirm-modal");
    vi.spyOn(
      TagApplicationConfirmModal.prototype,
      "waitForClose",
    ).mockResolvedValue("cancel_save");
    const mockOpen = vi
      .spyOn(TagApplicationConfirmModal.prototype, "open")
      .mockImplementation(() => {});

    getButtonByText(modal.contentEl, "Save").click();
    await flushPromises();

    expect(mockOpen).toHaveBeenCalledTimes(1);

    // Reverts selection, does not save feed settings or change items
    expect(feed.customTags).toEqual(["Tech"]);
    expect(feed.items[0].tags).toEqual([{ name: "Tech", color: "#228811" }]);
    expect(plugin.saveSettings).not.toHaveBeenCalled();
  });

  it("renders Save, Cancel, and Delete buttons with expected classes, icons, and layout container", () => {
    const app = createMockApp();
    const feed: Feed = {
      title: "Example feed",
      url: "https://example.com/rss.xml",
      folder: "",
      items: [],
      lastUpdated: 0,
      maxItemsLimit: 100,
    };
    const plugin = {
      app,
      settings: {
        feeds: [feed],
        folders: [],
        maxItems: 100,
        corsProxyEnabled: false,
        corsProxyUrl: "",
        articleSaving: { savedTemplates: [] },
      } as PluginTestFixture["settings"],
      ensureFolderExists: vi.fn(async () => {}),
      saveSettings: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    };

    const modal = new EditFeedModal(
      app,
      asRssDashboardPlugin(plugin),
      feed,
      vi.fn(),
    );
    modal.open();

    expect(modal.modalEl.classList.contains("rss-edit-feed-modal")).toBe(true);

    const actionsContainer = modal.contentEl.querySelector(
      ".rss-edit-feed-actions",
    );
    expect(actionsContainer).not.toBeNull();

    const saveBtn = modal.contentEl.querySelector(
      ".rss-edit-feed-save-button",
    ) as HTMLButtonElement;
    expect(saveBtn).not.toBeNull();
    expect(saveBtn.textContent).toBe("Save");
    expect(saveBtn.classList.contains("rss-dashboard-primary-button")).toBe(
      true,
    );

    const cancelBtn = modal.contentEl.querySelector(
      ".rss-edit-feed-cancel-button",
    ) as HTMLButtonElement;
    expect(cancelBtn).not.toBeNull();
    expect(cancelBtn.textContent).toBe("Cancel");
    expect(cancelBtn.classList.contains("rss-dashboard-cancel-button")).toBe(
      true,
    );
    expect(cancelBtn.classList.contains("rss-dashboard-danger-button")).toBe(
      false,
    );

    const deleteBtn = modal.contentEl.querySelector(
      ".rss-edit-feed-delete-button",
    ) as HTMLButtonElement;
    expect(deleteBtn).not.toBeNull();
    expect(deleteBtn.classList.contains("rss-dashboard-danger-button")).toBe(
      true,
    );

    const iconSpan = deleteBtn.querySelector(".rss-edit-feed-delete-icon");
    expect(iconSpan).not.toBeNull();
    // Obsidian resolves "trash" to its lucide id "trash-2".
    expect(lucideIconId(iconSpan as HTMLElement)).toBe("trash-2");
    expect(deleteBtn.textContent).toContain("Delete");
  });

  it("opens confirmation modal on clicking Delete, and cancels deletion when Cancel is clicked", async () => {
    const app = createMockApp();
    const feed: Feed = {
      title: "My Feed",
      url: "https://example.com/rss.xml",
      folder: "",
      items: [],
      lastUpdated: 0,
      maxItemsLimit: 100,
    };
    const onDelete = vi.fn();
    const plugin = {
      app,
      settings: {
        feeds: [feed],
        folders: [],
        maxItems: 100,
        corsProxyEnabled: false,
        corsProxyUrl: "",
        articleSaving: { savedTemplates: [] },
      } as unknown as PluginTestFixture["settings"] & { feeds: Feed[] },
      ensureFolderExists: vi.fn(async () => {}),
      saveSettings: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    };

    const modal = new EditFeedModal(
      app,
      asRssDashboardPlugin(plugin),
      feed,
      vi.fn(),
      {
        onDelete,
      },
    );
    const closeModalSpy = vi.spyOn(modal, "close");
    modal.open();

    const deleteBtn = modal.contentEl.querySelector(
      ".rss-edit-feed-delete-button",
    ) as HTMLButtonElement;
    deleteBtn.click();
    await flushPromises();

    // Confirm modal should be open in document body
    const confirmModalEl = document.body.querySelector(
      ".rss-dashboard-confirm-modal",
    );
    expect(confirmModalEl).not.toBeNull();
    expect(confirmModalEl?.textContent).toContain(
      'Are you sure you want to delete the feed "My Feed"?',
    );

    // Click Cancel in the confirm modal
    const cancelConfirmBtn = getButtonByText(
      confirmModalEl as HTMLElement,
      "Cancel",
    );
    cancelConfirmBtn.click();
    await flushPromises();

    expect(onDelete).not.toHaveBeenCalled();
    expect(closeModalSpy).not.toHaveBeenCalled();
    expect(plugin.saveSettings).not.toHaveBeenCalled();
  });

  it("deletes the feed via onDelete callback when confirmed", async () => {
    const app = createMockApp();
    const feed: Feed = {
      title: "My Feed",
      url: "https://example.com/rss.xml",
      folder: "",
      items: [],
      lastUpdated: 0,
      maxItemsLimit: 100,
    };
    const onDelete = vi.fn();
    const plugin = {
      app,
      settings: {
        feeds: [feed],
        folders: [],
        maxItems: 100,
        corsProxyEnabled: false,
        corsProxyUrl: "",
        articleSaving: { savedTemplates: [] },
      } as unknown as PluginTestFixture["settings"] & { feeds: Feed[] },
      ensureFolderExists: vi.fn(async () => {}),
      saveSettings: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    };

    const modal = new EditFeedModal(
      app,
      asRssDashboardPlugin(plugin),
      feed,
      vi.fn(),
      {
        onDelete,
      },
    );
    const closeModalSpy = vi.spyOn(modal, "close");
    modal.open();

    const deleteBtn = modal.contentEl.querySelector(
      ".rss-edit-feed-delete-button",
    ) as HTMLButtonElement;
    deleteBtn.click();
    await flushPromises();

    const confirmModalEl = document.body.querySelector(
      ".rss-dashboard-confirm-modal",
    );
    const confirmDeleteBtn = getButtonByText(
      confirmModalEl as HTMLElement,
      "Delete",
    );
    confirmDeleteBtn.click();
    await flushPromises();

    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(closeModalSpy).toHaveBeenCalledTimes(1);
  });

  it("falls back to default deletion when onDelete option is not provided", async () => {
    const app = createMockApp();
    const feed: Feed = {
      title: "My Feed",
      url: "https://example.com/rss.xml",
      folder: "",
      items: [],
      lastUpdated: 0,
      maxItemsLimit: 100,
    };
    const onSave = vi.fn();
    const removeCachedImages = vi.fn(async () => {});
    const plugin = {
      app,
      settings: {
        feeds: [feed],
        folders: [],
        maxItems: 100,
        corsProxyEnabled: false,
        corsProxyUrl: "",
        articleSaving: { savedTemplates: [] },
      } as unknown as PluginTestFixture["settings"] & { feeds: Feed[] },
      removeCachedImagesForDeletedFeed: removeCachedImages,
      ensureFolderExists: vi.fn(async () => {}),
      saveSettings: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    };

    const modal = new EditFeedModal(
      app,
      asRssDashboardPlugin(plugin),
      feed,
      onSave,
    );
    const closeModalSpy = vi.spyOn(modal, "close");
    modal.open();

    const deleteBtn = modal.contentEl.querySelector(
      ".rss-edit-feed-delete-button",
    ) as HTMLButtonElement;
    deleteBtn.click();
    await flushPromises();

    const confirmModalEl = document.body.querySelector(
      ".rss-dashboard-confirm-modal",
    );
    const confirmDeleteBtn = getButtonByText(
      confirmModalEl as HTMLElement,
      "Delete",
    );
    confirmDeleteBtn.click();
    await flushPromises();

    expect(plugin.settings.feeds).not.toContain(feed);
    expect(removeCachedImages).toHaveBeenCalledWith(feed);
    expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(closeModalSpy).toHaveBeenCalledTimes(1);
  });

  it("truncates items using effective date (respects firstSeenMs when useFirstSeenDateFallback is enabled)", async () => {
    const app = createMockApp();
    // Create 12 items: 1 undated with recent firstSeenMs, 11 dated items from oldest to newest
    const undatedItem = makeArticle("undated-item", "", {
      firstSeenMs: 1700000000000, // Timestamp between mid-item and recent-item
    }) as unknown as FeedItem;
    const veryOldItem = makeArticle(
      "very-old-item",
      "2015-01-01T00:00:00Z",
    ) as unknown as FeedItem;
    const oldItem1 = makeArticle(
      "old-item-1",
      "2018-01-01T00:00:00Z",
    ) as unknown as FeedItem;
    const oldItem2 = makeArticle(
      "old-item-2",
      "2019-01-01T00:00:00Z",
    ) as unknown as FeedItem;
    const oldItem3 = makeArticle(
      "old-item-3",
      "2020-01-01T00:00:00Z",
    ) as unknown as FeedItem;
    const midItem1 = makeArticle(
      "mid-item-1",
      "2021-01-01T00:00:00Z",
    ) as unknown as FeedItem;
    const midItem2 = makeArticle(
      "mid-item-2",
      "2022-01-01T00:00:00Z",
    ) as unknown as FeedItem;
    const midItem3 = makeArticle(
      "mid-item-3",
      "2023-01-01T00:00:00Z",
    ) as unknown as FeedItem;
    const recentItem1 = makeArticle(
      "recent-item-1",
      "2024-01-01T00:00:00Z",
    ) as unknown as FeedItem;
    const recentItem2 = makeArticle(
      "recent-item-2",
      "2024-08-01T00:00:00Z",
    ) as unknown as FeedItem;
    const recentItem3 = makeArticle(
      "recent-item-3",
      "2024-12-01T00:00:00Z",
    ) as unknown as FeedItem;

    const feed: Feed = {
      title: "Test feed",
      url: "https://example.com/feed.xml",
      folder: "Tech",
      items: [
        veryOldItem,
        oldItem1,
        oldItem2,
        oldItem3,
        midItem1,
        midItem2,
        undatedItem,
        midItem3,
        recentItem1,
        recentItem2,
        recentItem3,
      ],
      lastUpdated: 0,
      maxItemsLimit: 0,
    } as unknown as Feed;

    const plugin: PluginTestFixture = {
      app,
      settings: {
        feeds: [feed],
        folders: [],
        maxItems: 50,
        useFirstSeenDateFallback: true,
        corsProxyEnabled: false,
        corsProxyUrl: "",
        articleSaving: { savedTemplates: [] },
      } as PluginTestFixture["settings"] & {
        useFirstSeenDateFallback: boolean;
      },
      ensureFolderExists: vi.fn(async () => {}),
      saveSettings: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    };

    const modal = new EditFeedModal(
      app,
      asRssDashboardPlugin(plugin),
      feed,
      vi.fn(),
    );
    modal.open();

    const maxItemsSelect = getSelectBySettingName(
      modal.contentEl,
      "Max items limit",
    );
    // Change from unlimited to 10 items
    maxItemsSelect.value = "10";
    maxItemsSelect.dispatchEvent(new Event("change"));

    getButtonByText(modal.contentEl, "Save").click();
    await flushPromises();

    // Should keep 10 most recent by effective date:
    // With useFirstSeenDateFallback, undated-item uses firstSeenMs (1700000000000 ≈ 2023-11-14)
    // So ordering should be: recentItem3, recentItem2, recentItem1, undatedItem, midItem3, ...
    // After keeping top 10, should drop the oldest 1 (veryOldItem)
    const guids = feed.items.map((item) => item.guid);
    expect(guids.length).toBe(10);
    expect(guids).not.toContain("very-old-item");
    expect(guids).toContain("undated-item");
    expect(guids).toContain("recent-item-3");
    expect(guids).toContain("old-item-1");
  });

  it("truncates fully-dated feeds using pubDate (regression test)", async () => {
    const app = createMockApp();
    // Create 12 fully-dated items to verify sorting and truncation works correctly
    const veryOldItem = makeArticle(
      "very-old-item",
      "2015-01-01T00:00:00Z",
    ) as unknown as FeedItem;
    const oldItem1 = makeArticle(
      "old-item-1",
      "2018-01-01T00:00:00Z",
    ) as unknown as FeedItem;
    const oldItem2 = makeArticle(
      "old-item-2",
      "2019-01-01T00:00:00Z",
    ) as unknown as FeedItem;
    const oldItem3 = makeArticle(
      "old-item-3",
      "2020-01-01T00:00:00Z",
    ) as unknown as FeedItem;
    const midItem1 = makeArticle(
      "mid-item-1",
      "2021-01-01T00:00:00Z",
    ) as unknown as FeedItem;
    const midItem2 = makeArticle(
      "mid-item-2",
      "2022-01-01T00:00:00Z",
    ) as unknown as FeedItem;
    const midItem3 = makeArticle(
      "mid-item-3",
      "2023-01-01T00:00:00Z",
    ) as unknown as FeedItem;
    const recentItem1 = makeArticle(
      "recent-item-1",
      "2024-01-01T00:00:00Z",
    ) as unknown as FeedItem;
    const recentItem2 = makeArticle(
      "recent-item-2",
      "2024-08-01T00:00:00Z",
    ) as unknown as FeedItem;
    const recentItem3 = makeArticle(
      "recent-item-3",
      "2024-12-01T00:00:00Z",
    ) as unknown as FeedItem;
    const extraItem1 = makeArticle(
      "extra-item-1",
      "2024-07-01T00:00:00Z",
    ) as unknown as FeedItem;
    const extraItem2 = makeArticle(
      "extra-item-2",
      "2024-06-01T00:00:00Z",
    ) as unknown as FeedItem;

    const feed: Feed = {
      title: "Test feed",
      url: "https://example.com/feed.xml",
      folder: "Tech",
      items: [
        veryOldItem,
        oldItem1,
        oldItem2,
        oldItem3,
        midItem1,
        midItem2,
        midItem3,
        recentItem1,
        extraItem1,
        extraItem2,
        recentItem2,
        recentItem3,
      ],
      lastUpdated: 0,
      maxItemsLimit: 0,
    } as unknown as Feed;

    const plugin: PluginTestFixture = {
      app,
      settings: {
        feeds: [feed],
        folders: [],
        maxItems: 50,
        useFirstSeenDateFallback: false,
        corsProxyEnabled: false,
        corsProxyUrl: "",
        articleSaving: { savedTemplates: [] },
      } as PluginTestFixture["settings"] & {
        useFirstSeenDateFallback: boolean;
      },
      ensureFolderExists: vi.fn(async () => {}),
      saveSettings: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    };

    const modal = new EditFeedModal(
      app,
      asRssDashboardPlugin(plugin),
      feed,
      vi.fn(),
    );
    modal.open();

    const maxItemsSelect = getSelectBySettingName(
      modal.contentEl,
      "Max items limit",
    );
    // Change from unlimited to 10 items to trigger truncation
    maxItemsSelect.value = "10";
    maxItemsSelect.dispatchEvent(new Event("change"));

    getButtonByText(modal.contentEl, "Save").click();
    await flushPromises();

    // Should keep 10 most recent by pubDate
    // Sorted descending: recentItem3, recentItem2, extraItem1, extraItem2, recentItem1, midItem3, midItem2, midItem1, oldItem3, oldItem2
    // So should drop: oldItem1, veryOldItem
    const guids = feed.items.map((item) => item.guid);
    expect(guids.length).toBe(10);
    expect(guids).not.toContain("very-old-item");
    expect(guids).not.toContain("old-item-1");
    expect(guids).toContain("recent-item-3");
    expect(guids).toContain("old-item-2");
    // Verify order: most recent first
    expect(guids[0]).toBe("recent-item-3");
    expect(guids[1]).toBe("recent-item-2");
  });
});

describe("EditFeedModal article template replacement", () => {
  function openWithAssignedTemplate() {
    const app = createMockApp();
    const feed: Feed = {
      title: "Example feed",
      url: "https://example.com/feed.xml",
      folder: "Tech",
      items: [],
      lastUpdated: 0,
      customTemplate: "one",
    };
    const plugin = {
      app,
      settings: {
        feeds: [feed],
        folders: [],
        maxItems: 50,
        corsProxyEnabled: false,
        corsProxyUrl: "",
        articleSaving: {
          savedTemplates: [
            { id: "one", name: "Current", template: "Current body" },
            { id: "two", name: "Selected", template: "Selected body" },
          ],
        },
      },
      ensureFolderExists: vi.fn(async () => {}),
      saveSettings: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    };
    const modal = new EditFeedModal(
      app,
      asRssDashboardPlugin(plugin),
      feed,
      vi.fn(),
    );
    modal.open();
    const select = getSelectBySettingName(modal.contentEl, "Article template");
    select.value = "two";
    select.dispatchEvent(new Event("change"));
    return { modal, feed, select };
  }

  function replacementDialog(): HTMLElement {
    const dialog = document.body.querySelector<HTMLElement>(
      ".rss-dashboard-template-dialog",
    );
    if (!dialog) throw new Error("Replacement dialog was not opened");
    return dialog;
  }

  it("asks before replacing the feed's template, naming the feed and both templates", () => {
    openWithAssignedTemplate();

    expect(replacementDialog().textContent).toContain(
      'Replace "Current" with "Selected" for Example feed?',
    );
  });

  it("keeps the current template, in the dropdown and after Save, when the replacement is declined", async () => {
    const { modal, feed, select } = openWithAssignedTemplate();

    getButtonByText(replacementDialog(), "Keep current template").click();
    await flushPromises();

    expect(select.value).toBe("one");
    getButtonByText(modal.contentEl, "Save").click();
    await flushPromises();
    expect(feed.customTemplate).toBe("one");
  });

  it("assigns the selected template after Save when the replacement is confirmed", async () => {
    const { modal, feed, select } = openWithAssignedTemplate();

    getButtonByText(replacementDialog(), "Replace template").click();
    await flushPromises();

    expect(select.value).toBe("two");
    getButtonByText(modal.contentEl, "Save").click();
    await flushPromises();
    expect(feed.customTemplate).toBe("two");
  });
});

describe("EditFeedModal stored feed errors", () => {
  afterEach(() => {
    // Close through the host's own button first, so AccessibleModal releases
    // its focus-trap listener and MutationObserver.
    document
      .querySelectorAll<HTMLElement>(".modal-container .modal-header-button")
      .forEach((button) => button.click());
    document.querySelectorAll(".modal-container").forEach((el) => el.remove());
  });

  function openWith(feed: Feed): EditFeedModal {
    const app = createMockApp();
    const plugin = {
      app,
      settings: {
        feeds: [feed],
        folders: [],
        maxItems: 50,
        corsProxyEnabled: false,
        corsProxyUrl: "",
        articleSaving: { savedTemplates: [] },
      },
      ensureFolderExists: vi.fn(async () => {}),
      saveSettings: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    };
    const modal = new EditFeedModal(
      app,
      asRssDashboardPlugin(plugin),
      feed,
      vi.fn(),
    );
    modal.open();
    return modal;
  }

  function errorSection(modal: EditFeedModal): HTMLElement | null {
    return modal.contentEl.querySelector<HTMLElement>(
      ".rss-dashboard-feed-error-section",
    );
  }

  it("shows no error area for a feed with no stored failure", () => {
    const modal = openWith({
      title: "Healthy feed",
      url: "https://example.com/feed.xml",
      folder: "",
      items: [],
      lastUpdated: 0,
    });

    expect(errorSection(modal)).toBeNull();
  });

  it("shows the stored refresh failure, labelled, without re-checking the feed", () => {
    const modal = openWith({
      title: "Failed feed",
      url: "https://example.com/feed.xml",
      folder: "",
      items: [],
      lastUpdated: 0,
      lastFetchError: "HTTP 500",
    });

    const section = errorSection(modal);
    expect(section?.textContent).toContain("Last refresh failed");
    expect(section?.textContent).toContain("HTTP 500");
  });

  it("shows the stored import failure, which survives a restart", () => {
    const modal = openWith({
      title: "Import-failed feed",
      url: "https://example.com/feed.xml",
      folder: "",
      items: [],
      lastUpdated: 0,
      importStatus: "timed_out",
      importError: "Timed out",
    });

    const section = errorSection(modal);
    expect(section?.textContent).toContain("Import failed");
    expect(section?.textContent).toContain("Timed out");
  });

  it("shows both kinds when both are stored, refresh first", () => {
    const modal = openWith({
      title: "Doubly failed feed",
      url: "https://example.com/feed.xml",
      folder: "",
      items: [],
      lastUpdated: 0,
      lastFetchError: "HTTP 500",
      importStatus: "failed",
      importError: "merge failed",
    });

    const labels = Array.from(
      modal.contentEl.querySelectorAll(".rss-dashboard-feed-error-kind-label"),
    ).map((el) => el.textContent);

    expect(labels).toEqual(["Last refresh failed", "Import failed"]);
  });

  it("labels each stored error as a named read-only group", () => {
    const modal = openWith({
      title: "Failed feed",
      url: "https://example.com/feed.xml",
      folder: "",
      items: [],
      lastUpdated: 0,
      lastFetchError: "HTTP 500",
    });

    const group = modal.contentEl.querySelector<HTMLElement>(
      '.rss-dashboard-feed-error-kind[role="group"]',
    );
    const labelId = group?.getAttribute("aria-labelledby") ?? "";
    expect(labelId).not.toBe("");
    expect(modal.contentEl.querySelector(`h4#${labelId}`)?.textContent).toBe(
      "Last refresh failed",
    );
  });

  it("keeps the error area separate from the Load Status line", () => {
    const modal = openWith({
      title: "Failed feed",
      url: "https://example.com/feed.xml",
      folder: "",
      items: [],
      lastUpdated: 0,
      lastFetchError: "HTTP 500",
    });

    const statusSetting = getSettingByName(modal.contentEl, "Status");
    expect(statusSetting.textContent).not.toContain("HTTP 500");
  });
});
