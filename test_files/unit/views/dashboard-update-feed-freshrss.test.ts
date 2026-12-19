import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App, type WorkspaceLeaf } from "obsidian";
import RssDashboardPlugin from "../../../main";
import { RssDashboardView } from "../../../src/views/dashboard-view";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type FeedItem,
  type RssDashboardSettings,
} from "../../../src/types/types";
import type { FreshRssSyncOutcome } from "../../../src/services/freshrss-sync-coordinator";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

const MANIFEST = {
  id: "rss-dashboard",
  name: "RSS Dashboard",
  version: "1.0.0",
  author: "Test",
  description: "Test plugin",
  dir: ".",
} as unknown as ConstructorParameters<typeof RssDashboardPlugin>[1];

const SYNCED: FreshRssSyncOutcome = {
  outcome: "synced",
  createdFeedCount: 0,
  linkedFeedCount: 1,
  ambiguousSubscriptionCount: 0,
  failedFeedCount: 0,
  limitedFeedCount: 0,
  ambiguousArticleCount: 0,
  importedArticleCount: 1,
  partial: false,
};

function createFeed(feedId: string, overrides: Partial<Feed> = {}): Feed {
  const url = `https://${feedId}.example.test/feed.xml`;
  const cached: FeedItem = {
    title: "Cached article",
    link: `https://${feedId}.example.test/cached`,
    description: "Readable offline",
    pubDate: "2026-01-01T00:00:00.000Z",
    guid: `${feedId}-cached`,
    read: true,
    starred: true,
    feedTitle: feedId,
    feedUrl: url,
    coverImage: "",
  };
  return {
    feedId,
    title: feedId,
    url,
    folder: "",
    items: [cached],
    lastUpdated: 0,
    ...overrides,
  };
}

/** The "Update feed" action of the sidebar's feed menu (#1079). */
describe("Dashboard Update feed with FreshRSS", () => {
  let plugin: RssDashboardPlugin;
  let debugSpy: ReturnType<typeof vi.spyOn>;
  let parseFeed: ReturnType<typeof vi.fn>;
  let getLinkedFeedIds: ReturnType<typeof vi.fn>;
  let syncNow: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    installObsidianDomPolyfills();
    debugSpy = vi.spyOn(console, "debug").mockImplementation(() => {});
    plugin = new RssDashboardPlugin(
      new App() as unknown as ConstructorParameters<
        typeof RssDashboardPlugin
      >[0],
      MANIFEST,
    );
    const settings: RssDashboardSettings = structuredClone(DEFAULT_SETTINGS);
    settings.storageMode = "vault-shards-v2";
    settings.freshRss = {
      endpoint: "https://reader.example.test/greader.php",
      credentialReference: "secret-id",
      status: "connected",
    };
    plugin.settings = settings;
    plugin.saveSettings = vi.fn().mockResolvedValue(undefined);

    parseFeed = vi.fn(async (_url: string, feed: Feed) => ({
      ...feed,
      title: `${feed.title} refetched`,
    }));
    getLinkedFeedIds = vi.fn().mockResolvedValue(new Set(["linked"]));
    syncNow = vi.fn().mockResolvedValue(SYNCED);
    // Replace the two network seams: the source-site parser and FreshRSS.
    Object.assign(plugin, {
      feedParser: { parseFeed, refreshFeed: parseFeed },
      freshRssSetup: { getLinkedFeedIds, syncNow },
    });
  });

  afterEach(() => {
    document.body.empty();
    vi.restoreAllMocks();
  });

  async function runFeedAction(
    action: "handleUpdateFeed" | "handleRetryImport",
    feed: Feed,
  ): Promise<void> {
    plugin.settings.feeds = [feed];
    const view = new RssDashboardView(
      { app: plugin.app } as unknown as WorkspaceLeaf,
      plugin,
    );
    vi.spyOn(view, "render").mockImplementation(() => {});
    await (
      view as unknown as Record<typeof action, (feed: Feed) => Promise<void>>
    )[action](feed);
  }

  function updateFeed(feed: Feed): Promise<void> {
    return runFeedAction("handleUpdateFeed", feed);
  }

  function noticeMessages(): string[] {
    return (debugSpy.mock.calls as unknown[][])
      .filter((call) => call[0] === "[Stub Notice]")
      .map((call) => String(call[1]));
  }

  it.each([true, false])(
    "pulls FreshRSS for a linked feed without fetching its source (exclusion marker: %s)",
    async (excludeFromRefresh) => {
      await updateFeed(createFeed("linked", { excludeFromRefresh }));

      expect(syncNow).toHaveBeenCalledOnce();
      expect(parseFeed).not.toHaveBeenCalled();
      expect(noticeMessages()).toEqual([
        expect.stringContaining("FreshRSS pull completed: 1 new article."),
      ]);
    },
  );

  it("keeps cached articles and says what to do when FreshRSS is unreachable", async () => {
    syncNow.mockResolvedValue({ outcome: "server-unavailable" });
    const feed = createFeed("linked", { excludeFromRefresh: true });
    const before = structuredClone(feed);

    await updateFeed(feed);

    expect(parseFeed).not.toHaveBeenCalled();
    expect(plugin.settings.feeds).toEqual([before]);
    expect(noticeMessages()).toEqual([
      expect.stringContaining("Check the FreshRSS endpoint and server"),
    ]);
  });

  it("does not fall back to the source when the link records cannot be read", async () => {
    getLinkedFeedIds.mockRejectedValue(new Error("unreadable"));

    await updateFeed(createFeed("linked", { excludeFromRefresh: true }));

    expect(syncNow).toHaveBeenCalledOnce();
    expect(parseFeed).not.toHaveBeenCalled();
  });

  it("neither pulls nor fetches a linked feed while storage is read-only", async () => {
    plugin.settings.storageMode = "legacy-json";
    vi.spyOn(plugin, "isStorageWriteBlocked", "get").mockReturnValue(true);

    await updateFeed(createFeed("linked", { excludeFromRefresh: true }));

    expect(syncNow).not.toHaveBeenCalled();
    expect(parseFeed).not.toHaveBeenCalled();
    expect(noticeMessages()).toEqual([
      expect.stringContaining("storage is read-only"),
    ]);
  });

  it.each([
    ["a direct feed", false, true],
    ["a direct feed the user excluded from refresh", true, true],
    ["a feed when FreshRSS is not set up", false, false],
  ])(
    "fetches %s from its source with the usual notices",
    async (_name, excludeFromRefresh, hasFreshRss) => {
      if (!hasFreshRss) plugin.settings.freshRss = undefined;
      const feed = createFeed("direct", { excludeFromRefresh });

      await updateFeed(feed);

      expect(syncNow).not.toHaveBeenCalled();
      expect(parseFeed).toHaveBeenCalledExactlyOnceWith(feed.url, feed);
      expect(plugin.settings.feeds[0]?.title).toBe("direct refetched");
      expect(noticeMessages()).toEqual([
        'Updating feed "direct"...',
        'Feed "direct" updated successfully',
      ]);
    },
  );

  it.each([
    ["linked", 1, 0],
    ["direct", 0, 1],
  ])(
    "retries a failed import of a %s feed from its own source",
    async (feedId, pulls, imports) => {
      const retryFeedImport = vi
        .spyOn(plugin, "retryFeedImport")
        .mockImplementation(() => {});

      await runFeedAction(
        "handleRetryImport",
        createFeed(feedId, { importStatus: "failed" }),
      );

      expect(syncNow).toHaveBeenCalledTimes(pulls);
      expect(retryFeedImport).toHaveBeenCalledTimes(imports);
    },
  );

  it("reports a direct feed's fetch error", async () => {
    parseFeed.mockRejectedValue(new Error("HTTP 500"));

    await updateFeed(createFeed("direct"));

    expect(noticeMessages()).toEqual([
      'Updating feed "direct"...',
      'Error updating feed "direct": HTTP 500',
    ]);
  });
});
