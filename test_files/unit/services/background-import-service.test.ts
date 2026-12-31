/**
 * Phase 2 (Red) — BackgroundImportService unit tests
 *
 * FAILING OUTPUT (before BackgroundImportService is implemented):
 * Cannot find module '../../../src/services/background-import-service'
 *
 * These tests are RED until BackgroundImportService is implemented in Phase 3.
 * Each test covers a targeted scenario without any service code existing yet.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Platform } from "obsidian";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type FeedIngestionCandidate,
  type FeedMetadata,
} from "../../../src/types/types";
// Static import: vi.mock is hoisted above it, so this is the spied module.
// Importing inside each test put the cold load of the service's module graph
// inside the first test's timeout; under CPU load it overran, and the
// half-loaded module then failed every later test in the file.
import {
  BackgroundImportService,
  type BackgroundImportServiceDeps,
} from "../../../src/services/background-import-service";
import { BACKGROUND_IMPORT_FEED_REQUEST_TIMEOUT_MS } from "../../../src/services/feed-timeout";
import type { ImportBatchSummary } from "../../../src/services/import-announcements";
import { createImportStatusBarItem } from "../../../src/services/background-import-runner";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

// Testable interface for accessing private members of BackgroundImportService
interface TestableBackgroundImportService {
  createPlaceholderFeed: (candidate: FeedIngestionCandidate) => Feed;
  parseFeedWithTimeout: (url: string) => Promise<Feed>;
  mergeBackgroundImportedFeed: (
    feedMetadata: FeedMetadata,
    parsedFeed: Feed,
  ) => void;
  updateBackgroundImportProgress: (
    current: number,
    total: number,
    currentFeedTitle: string,
  ) => void;
  processBackgroundImportWorker: (
    saveEvery: number,
    renderEvery: number,
    shouldRenderDuringImport: boolean,
  ) => Promise<void>;
  processBackgroundImportQueue: () => Promise<void>;
  backgroundImportQueue: FeedMetadata[];
  backgroundImportTotalCount: number;
  backgroundImportInFlightUrls: Set<string>;
  backgroundImportProcessedCount: number;
  backgroundImportSignal: AbortSignal | null;
  importStatusBarItem: HTMLElement | null;
  ownsGlobalOperation: boolean;
}

// Minimal mock interface for feedParser at test boundary
interface TestFeedParser {
  parseFeed: (url: string) => Promise<Feed>;
}

vi.mock("../../../src/services/background-import-service", { spy: true });

describe("BackgroundImportService", () => {
  function makeSettings(overrides: Record<string, unknown> = {}) {
    return {
      ...DEFAULT_SETTINGS,
      defaultAutoDeleteDuration: 30,
      maxItems: 50,
      feeds: [] as Feed[],
      media: {
        ...DEFAULT_SETTINGS.media,
        defaultYouTubeFolder: "Videos",
        defaultPodcastFolder: "Podcasts",
      },
      ...overrides,
    };
  }

  function makeDeps(
    settingsOverrides: Record<string, unknown> = {},
  ): BackgroundImportServiceDeps & {
    _settings: ReturnType<typeof makeSettings>;
  } {
    const settings = makeSettings(settingsOverrides);
    return {
      getSettings: () => settings,
      feedParser: { parseFeed: vi.fn() } as unknown as TestFeedParser,
      getView: vi.fn().mockResolvedValue(null),
      saveSettings: vi.fn().mockResolvedValue(undefined),
      ensureFolderExists: vi.fn().mockResolvedValue(false),
      addStatusBarItem: vi.fn(() => createDiv()),
      _settings: settings, // exposed for test assertions
    };
  }

  /** A completion callback that resolves once the import queue drains. */
  function drained(): {
    promise: Promise<void>;
    onImportQueueDrained: () => void;
  } {
    let resolve: () => void = () => {};
    const promise = new Promise<void>((r) => (resolve = r));
    return { promise, onImportQueueDrained: () => resolve() };
  }

  beforeEach(() => {
    installObsidianDomPolyfills();
    vi.clearAllMocks();
  });

  // ── createPlaceholderFeed ────────────────────────────────────────────────────

  describe("createPlaceholderFeed", () => {
    it("sets folder to defaultYouTubeFolder when mediaType is 'video' and no folder is provided", async () => {
      const deps = makeDeps();
      const service = new BackgroundImportService(deps);

      const placeholder = (
        service as unknown as TestableBackgroundImportService
      ).createPlaceholderFeed({
        title: "Test Video Feed",
        url: "https://youtube.com/feeds/videos.xml",
        mediaType: "video",
      });

      expect(placeholder.mediaType).toBe("video");
      expect(placeholder.folder).toBe("Videos");
    });

    it("sets folder to defaultPodcastFolder when mediaType is 'podcast' and no folder is provided", async () => {
      const deps = makeDeps();
      const service = new BackgroundImportService(deps);

      const placeholder = (
        service as unknown as TestableBackgroundImportService
      ).createPlaceholderFeed({
        title: "Test Podcast",
        url: "https://podcast.example.com/feed.xml",
        mediaType: "podcast",
      });

      expect(placeholder.mediaType).toBe("podcast");
      expect(placeholder.folder).toBe("Podcasts");
    });

    it("falls back to settings.defaultAutoDeleteDuration when candidate has no autoDeleteDuration", async () => {
      const deps = makeDeps({ defaultAutoDeleteDuration: 14 });
      const service = new BackgroundImportService(deps);

      const placeholder = (
        service as unknown as TestableBackgroundImportService
      ).createPlaceholderFeed({
        title: "No Duration",
        url: "https://example.com/feed.xml",
      });

      expect(placeholder.autoDeleteDuration).toBe(14);
    });

    it("falls back to settings.maxItems when candidate has no maxItemsLimit", async () => {
      const deps = makeDeps({ maxItems: 75 });
      const service = new BackgroundImportService(deps);

      const placeholder = (
        service as unknown as TestableBackgroundImportService
      ).createPlaceholderFeed({
        title: "No Limit",
        url: "https://example.com/feed.xml",
      });

      expect(placeholder.maxItemsLimit).toBe(75);
    });

    it("gives a feed the phone's item limit (#2287)", () => {
      const wasMobile = Platform.isMobile;
      Platform.isMobile = true;
      try {
        const service = new BackgroundImportService(
          makeDeps({ maxItems: 200 }),
        );

        const placeholder = (
          service as unknown as TestableBackgroundImportService
        ).createPlaceholderFeed({
          title: "No Limit",
          url: "https://example.com/feed.xml",
        });

        expect(placeholder.maxItemsLimit).toBe(50);
      } finally {
        Platform.isMobile = wasMobile;
      }
    });

    it("preserves an explicit Off scanInterval sentinel from the candidate", async () => {
      const deps = makeDeps();
      const service = new BackgroundImportService(deps);

      const placeholder = (
        service as unknown as TestableBackgroundImportService
      ).createPlaceholderFeed({
        title: "Refresh Off",
        url: "https://example.com/refresh-off.xml",
        scanInterval: -1,
      });

      expect(placeholder.scanInterval).toBe(-1);
    });

    it("preserves exclude-from-refresh from the candidate", async () => {
      const deps = makeDeps();
      const service = new BackgroundImportService(deps);

      const placeholder = (
        service as unknown as TestableBackgroundImportService
      ).createPlaceholderFeed({
        title: "Muted Feed",
        url: "https://example.com/muted.xml",
        excludeFromRefresh: true,
      });

      expect(placeholder.excludeFromRefresh).toBe(true);
    });

    it("preserves an explicit article mediaType instead of relying on the default fallback", async () => {
      const deps = makeDeps();
      const service = new BackgroundImportService(deps);

      const placeholder = (
        service as unknown as TestableBackgroundImportService
      ).createPlaceholderFeed({
        title: "Typed Article",
        url: "https://example.com/article.xml",
        mediaType: "article",
      });

      expect(placeholder.mediaType).toBe("article");
      expect(placeholder.folder).toBe("Uncategorized");
    });

    // GH: bulk "Add all feeds" with Root explicitly selected silently
    // reassigned every feed to "Uncategorized" (and, for video/podcast
    // feeds, on from there to Videos/Podcast) because an explicit "" folder
    // was treated the same as "no folder specified".
    it("keeps an explicit Root (empty-string) folder instead of defaulting to Uncategorized", async () => {
      const deps = makeDeps();
      const service = new BackgroundImportService(deps);

      const placeholder = (
        service as unknown as TestableBackgroundImportService
      ).createPlaceholderFeed({
        title: "Root Article",
        url: "https://example.com/root-article.xml",
        mediaType: "article",
        folder: "",
      });

      expect(placeholder.folder).toBe("");
    });

    it("keeps an explicit Root (empty-string) folder for a video feed instead of defaulting to the Videos folder", async () => {
      const deps = makeDeps();
      const service = new BackgroundImportService(deps);

      const placeholder = (
        service as unknown as TestableBackgroundImportService
      ).createPlaceholderFeed({
        title: "Root Video Feed",
        url: "https://youtube.com/feeds/videos.xml",
        mediaType: "video",
        folder: "",
      });

      expect(placeholder.mediaType).toBe("video");
      expect(placeholder.folder).toBe("");
    });

    it("keeps an explicit Root (empty-string) folder for a podcast feed instead of defaulting to the Podcast folder", async () => {
      const deps = makeDeps();
      const service = new BackgroundImportService(deps);

      const placeholder = (
        service as unknown as TestableBackgroundImportService
      ).createPlaceholderFeed({
        title: "Root Podcast",
        url: "https://podcast.example.com/feed.xml",
        mediaType: "podcast",
        folder: "",
      });

      expect(placeholder.mediaType).toBe("podcast");
      expect(placeholder.folder).toBe("");
    });
  });

  describe("feed refresh timeout inheritance for imported feeds", () => {
    it("leaves new Update feeds inheriting globally and preserves duplicate overrides", async () => {
      const existingFeed: Feed = {
        title: "Existing feed",
        url: "https://example.com/existing.xml",
        folder: "Inbox",
        items: [],
        lastUpdated: 0,
        mediaType: "article",
        refreshTimeoutSeconds: 17,
      };
      const deps = makeDeps({
        feeds: [existingFeed],
        feedRefreshTimeoutSeconds: 5,
      });
      const done = drained();
      deps.feedParser.parseFeed = vi.fn().mockResolvedValue({
        title: "New feed",
        url: "https://example.com/new.xml",
        folder: "Inbox",
        items: [],
        lastUpdated: 0,
        mediaType: "article",
      });
      const service = new BackgroundImportService({ ...deps, ...done });

      const result = await service.ingestFeedsForBackgroundImport(
        [
          { title: "Duplicate feed", url: existingFeed.url },
          { title: "New feed", url: "https://example.com/new.xml" },
        ],
        { mode: "update" },
      );
      await done.promise;

      expect(result).toMatchObject({ addedCount: 1, skippedCount: 1 });
      expect(deps._settings.feeds).toHaveLength(2);
      expect(deps._settings.feeds[0]).toBe(existingFeed);
      expect(existingFeed.refreshTimeoutSeconds).toBe(17);
      expect(deps._settings.feeds[1]).not.toHaveProperty(
        "refreshTimeoutSeconds",
      );
    });

    it("recreates Replace feeds without carrying their prior timeout overrides", async () => {
      const replacedFeed: Feed = {
        title: "Old feed",
        url: "https://example.com/feed.xml",
        folder: "Inbox",
        items: [],
        lastUpdated: 0,
        mediaType: "article",
        refreshTimeoutSeconds: 23,
      };
      const deps = makeDeps({
        feeds: [replacedFeed],
        feedRefreshTimeoutSeconds: 5,
      });
      const done = drained();
      deps.feedParser.parseFeed = vi.fn().mockResolvedValue({
        title: "Imported feed",
        url: replacedFeed.url,
        folder: "Inbox",
        items: [],
        lastUpdated: 0,
        mediaType: "article",
      });
      const service = new BackgroundImportService({ ...deps, ...done });

      const result = await service.ingestFeedsForBackgroundImport(
        [{ title: "Imported feed", url: replacedFeed.url }],
        { mode: "overwrite" },
      );
      await done.promise;

      expect(result).toMatchObject({ addedCount: 1, skippedCount: 0 });
      expect(deps._settings.feeds).toHaveLength(1);
      expect(deps._settings.feeds[0]).not.toBe(replacedFeed);
      expect(deps._settings.feeds[0]).not.toHaveProperty(
        "refreshTimeoutSeconds",
      );
    });
  });

  describe("feed names (#2123)", () => {
    async function importWithName(name: string) {
      const stored: Feed = {
        title: name,
        url: "https://example.com/feed.xml",
        folder: "Inbox",
        items: [],
        lastUpdated: 0,
      };
      const deps = makeDeps({ feeds: [stored] });
      deps.feedParser.parseFeed = vi.fn().mockResolvedValue({
        ...stored,
        title: "Website title",
        items: [{ title: "Article", guid: "a", feedTitle: "Website title" }],
      });
      const service = new BackgroundImportService(
        deps,
      ) as unknown as TestableBackgroundImportService;
      service.backgroundImportQueue = [{ ...stored }];
      service.backgroundImportTotalCount = 1;
      await service.processBackgroundImportWorker(1, 1, false);
      const feed = deps._settings.feeds[0];
      return [feed?.title, feed?.items[0]?.feedTitle];
    }

    it("keeps the imported name on the feed and its articles", async () => {
      expect(await importWithName("My name")).toEqual(["My name", "My name"]);
    });

    it("takes the website title when the import had no name", async () => {
      expect(await importWithName("Unnamed feed")).toEqual([
        "Website title",
        "Website title",
      ]);
    });
  });

  it("keeps starred articles imported while the first fetch was waiting", async () => {
    const url = "https://example.com/feed.xml";
    const stored: Feed = {
      title: "My name",
      url,
      folder: "Inbox",
      items: [],
      lastUpdated: 0,
    };
    const article = (guid: string, starred: boolean) => ({
      title: guid,
      link: `https://example.com/${guid}`,
      description: "",
      pubDate: "Mon, 01 Jan 2024 00:00:00 GMT",
      guid,
      read: false,
      starred,
      tags: [],
      feedTitle: "Website title",
      feedUrl: url,
      coverImage: "",
    });
    const deps = makeDeps({
      feeds: [
        {
          ...stored,
          items: [
            article("old", true),
            article("a", true),
            // The feed has this one under its own ID (#2180).
            {
              ...article("c", true),
              guid: "reader/item/c",
              starredImportedAt: 1,
            },
          ],
        },
      ],
    });
    deps.feedParser.parseFeed = vi.fn().mockResolvedValue({
      ...stored,
      items: [article("a", false), article("b", false), article("c", false)],
    });
    const service = new BackgroundImportService(
      deps,
    ) as unknown as TestableBackgroundImportService;
    service.backgroundImportQueue = [{ ...stored }];
    service.backgroundImportTotalCount = 1;
    await service.processBackgroundImportWorker(1, 1, false);

    const items = deps._settings.feeds[0]?.items ?? [];
    expect(
      Object.fromEntries(items.map((item) => [item.guid, item.starred])),
    ).toEqual({ old: true, a: true, b: false, "reader/item/c": true });
  });

  describe("parseFeedWithTimeout", () => {
    it("reports a successfully hydrated imported feed for post-import work", async () => {
      const onFeedImported = vi.fn();
      const importedFeed: Feed = {
        title: "Imported Feed",
        url: "https://example.com/imported.xml",
        folder: "Inbox",
        items: [
          {
            title: "Article",
            link: "https://example.com/article",
            description: "",
            pubDate: "2026-08-21",
            guid: "article",
            read: false,
            starred: false,
            tags: [],
            feedTitle: "Imported Feed",
            feedUrl: "https://example.com/imported.xml",
            coverImage: "https://example.com/cover.jpg",
          },
        ],
        lastUpdated: 0,
        mediaType: "article",
      };
      const deps = makeDeps({
        feeds: [
          {
            ...importedFeed,
            items: [],
          },
        ],
      });
      deps.feedParser.parseFeed = vi.fn().mockResolvedValue(importedFeed);
      const service = new BackgroundImportService({
        ...deps,
        onFeedImported,
      });

      (
        service as unknown as TestableBackgroundImportService
      ).backgroundImportQueue = [deps._settings.feeds[0]];
      (
        service as unknown as TestableBackgroundImportService
      ).backgroundImportTotalCount = 1;

      await (
        service as unknown as TestableBackgroundImportService
      ).processBackgroundImportWorker(1, 1, false);

      expect(onFeedImported).toHaveBeenCalledWith(
        expect.objectContaining({
          url: "https://example.com/imported.xml",
          items: [
            expect.objectContaining({
              coverImage: "https://example.com/cover.jpg",
            }),
          ],
        }),
      );
    });

    it("does not retry timeout failures", async () => {
      const deps = makeDeps();
      const parsedFeed: Feed = {
        title: "Recovered Feed",
        url: "https://example.com/recovered.xml",
        folder: "Inbox",
        items: [],
        lastUpdated: 0,
        mediaType: "video",
      };
      deps.feedParser.parseFeed = vi
        .fn()
        .mockRejectedValueOnce(new Error("Timed out"))
        .mockResolvedValueOnce(parsedFeed);
      const service = new BackgroundImportService(deps);

      await expect(
        (
          service as unknown as TestableBackgroundImportService
        ).parseFeedWithTimeout("https://example.com/recovered.xml"),
      ).rejects.toThrow("Timed out");
      expect(deps.feedParser.parseFeed).toHaveBeenCalledTimes(1);
    });

    it("keeps the initial import fetch on its independent 30-second timeout", async () => {
      vi.useFakeTimers();
      const deps = makeDeps({ feedRefreshTimeoutSeconds: 5 });
      deps.feedParser.parseFeed = vi
        .fn()
        .mockImplementation(() => new Promise<Feed>(() => {}));
      const service = new BackgroundImportService(deps);
      const parsePromise = (
        service as unknown as TestableBackgroundImportService
      ).parseFeedWithTimeout("https://example.com/slow.xml");
      let timedOut = false;
      void parsePromise.catch((error: unknown) => {
        timedOut = error instanceof Error && error.message === "Timed out";
      });

      try {
        expect(BACKGROUND_IMPORT_FEED_REQUEST_TIMEOUT_MS).toBe(30_000);
        await vi.advanceTimersByTimeAsync(5_000);
        expect(timedOut).toBe(false);
        await vi.advanceTimersByTimeAsync(24_999);
        expect(timedOut).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(timedOut).toBe(true);
      } finally {
        vi.useRealTimers();
      }
    });

    it("marks a feed as timed out after exhausting the hard timeout", async () => {
      const deps = makeDeps({
        feeds: [
          {
            title: "Slow Feed",
            url: "https://example.com/slow.xml",
            folder: "Inbox",
            items: [],
            lastUpdated: 0,
            mediaType: "article",
          },
        ],
      });
      deps.feedParser.parseFeed = vi
        .fn()
        .mockRejectedValue(new Error("Timed out"));
      const service = new BackgroundImportService(deps);

      (
        service as unknown as TestableBackgroundImportService
      ).backgroundImportQueue = [deps._settings.feeds[0]];
      (
        service as unknown as TestableBackgroundImportService
      ).backgroundImportTotalCount = 1;
      await (
        service as unknown as TestableBackgroundImportService
      ).processBackgroundImportWorker(1, 1, false);

      const updatedFeed = deps._settings.feeds[0] as Feed & {
        importStatus?: string;
        importError?: string;
      };

      expect(deps.feedParser.parseFeed).toHaveBeenCalledTimes(1);
      expect(updatedFeed.importStatus).toBe("timed_out");
      expect(updatedFeed.importError).toBeTruthy();
    });
  });

  // ── mergeBackgroundImportedFeed ──────────────────────────────────────────────

  describe("mergeBackgroundImportedFeed", () => {
    it("keeps the stored title and takes author and items from parsedFeed", async () => {
      const existingFeed: Feed = {
        title: "Old Title",
        url: "https://example.com/feed.xml",
        folder: "Inbox",
        items: [],
        lastUpdated: 0,
        mediaType: "article",
      };
      const deps = makeDeps();
      deps._settings.feeds = [existingFeed];
      const service = new BackgroundImportService(deps);

      const feedMetadata = {
        title: "Old Title",
        url: "https://example.com/feed.xml",
        folder: "Inbox",
        lastUpdated: 0,
      };
      const parsedFeed: Feed = {
        title: "New Title",
        url: "https://example.com/feed.xml",
        folder: "Inbox",
        author: "Author Name",
        items: [
          {
            guid: "1",
            title: "Article 1",
            link: "https://example.com/1",
            description: "Body",
            content: "Body",
            pubDate: "Mon, 01 Jan 2024 00:00:00 GMT",
            read: false,
            starred: false,
            tags: [],
            feedTitle: "New Title",
            feedUrl: "https://example.com/feed.xml",
            coverImage: "",
          },
        ],
        lastUpdated: 0,
        mediaType: "article",
      };

      (
        service as unknown as TestableBackgroundImportService
      ).mergeBackgroundImportedFeed(feedMetadata, parsedFeed);

      expect(deps._settings.feeds[0].title).toBe("Old Title");
      expect(deps._settings.feeds[0].author).toBe("Author Name");
      expect(deps._settings.feeds[0].items).toHaveLength(1);
    });

    it.each([
      [
        "carries the parsed feed language onto the stored feed",
        undefined,
        "de-DE",
        "de-DE",
      ],
      [
        "keeps the stored language when the parse has none",
        "fr-CA",
        undefined,
        "fr-CA",
      ],
      [
        "prefers the parsed language over the stored one",
        "fr-CA",
        "de-DE",
        "de-DE",
      ],
    ] as const)("%s", (_name, storedLanguage, parsedLanguage, expected) => {
      const url = "https://example.com/feed.xml";
      const base: Feed = {
        title: "Feed",
        url,
        folder: "Inbox",
        items: [],
        lastUpdated: 0,
        mediaType: "article",
      };
      const deps = makeDeps();
      deps._settings.feeds = [{ ...base, language: storedLanguage }];
      const service = new BackgroundImportService(deps);

      (
        service as unknown as TestableBackgroundImportService
      ).mergeBackgroundImportedFeed(
        { title: "Feed", url, folder: "Inbox", lastUpdated: 0 },
        { ...base, language: parsedLanguage },
      );

      expect(deps._settings.feeds[0].language).toBe(expected);
    });

    it("is a no-op when the feed URL is not in settings.feeds", async () => {
      const deps = makeDeps();
      deps._settings.feeds = [];
      const service = new BackgroundImportService(deps);

      const feedMetadata = {
        title: "Missing",
        url: "https://missing.example.com/feed.xml",
        folder: "Inbox",
        lastUpdated: 0,
      };
      const parsedFeed: Feed = {
        title: "Missing",
        url: "https://missing.example.com/feed.xml",
        folder: "Inbox",
        items: [],
        lastUpdated: 0,
        mediaType: "article",
      };

      expect(() =>
        (
          service as unknown as TestableBackgroundImportService
        ).mergeBackgroundImportedFeed(feedMetadata, parsedFeed),
      ).not.toThrow();
      expect(deps._settings.feeds).toHaveLength(0);
    });
  });

  // ── updateBackgroundImportProgress ──────────────────────────────────────────

  describe("updateBackgroundImportProgress", () => {
    it("updates the .import-statusbar-text span with current/total and feed title", async () => {
      const statusBarItem = createImportStatusBarItem(
        () => document.body.createDiv(),
        10,
      );
      const textSpan = statusBarItem.querySelector<HTMLElement>(
        ".import-statusbar-text",
      )!;

      const deps = makeDeps();
      deps.addStatusBarItem = vi.fn(() => statusBarItem);
      const service = new BackgroundImportService(deps);
      (
        service as unknown as TestableBackgroundImportService
      ).importStatusBarItem = statusBarItem;

      (
        service as unknown as TestableBackgroundImportService
      ).updateBackgroundImportProgress(3, 10, "My Feed");

      expect(textSpan.textContent).toContain("3/10");
      expect(textSpan.textContent).toContain("My Feed");
      expect(textSpan.getAttribute("role")).toBe("progressbar");
      expect(textSpan.getAttribute("aria-label")).toBe(
        "Background import progress",
      );
      expect(textSpan.getAttribute("aria-valuemin")).toBe("0");
      expect(textSpan.getAttribute("aria-valuemax")).toBe("10");
      expect(textSpan.getAttribute("aria-valuenow")).toBe("3");
      expect(textSpan.getAttribute("aria-valuetext")).toBe(
        "3 of 10 feeds processed. Currently fetching My Feed.",
      );
      expect(textSpan.hasAttribute("aria-live")).toBe(false);
    });
  });

  // ── processBackgroundImportFeed error logging ───────────────────────────────

  describe("processBackgroundImportFeed error handling", () => {
    it("logs a per-feed failure with the feed URL instead of throwing", async () => {
      const consoleErrorSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      const deps = makeDeps({
        feeds: [
          {
            title: "Broken Feed",
            url: "https://example.com/broken.xml",
            folder: "Inbox",
            items: [],
            lastUpdated: 0,
            mediaType: "article",
          },
        ],
      });
      deps.feedParser.parseFeed = vi
        .fn()
        .mockRejectedValue(new Error("Network unreachable"));
      const service = new BackgroundImportService(deps);

      (
        service as unknown as TestableBackgroundImportService
      ).backgroundImportQueue = [deps._settings.feeds[0]];
      (
        service as unknown as TestableBackgroundImportService
      ).backgroundImportTotalCount = 1;

      await expect(
        (
          service as unknown as TestableBackgroundImportService
        ).processBackgroundImportWorker(1, 1, false),
      ).resolves.not.toThrow();

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining("https://example.com/broken.xml"),
      );
      const updatedFeed = deps._settings.feeds[0] as Feed & {
        importStatus?: string;
      };
      expect(updatedFeed.importStatus).toBe("failed");
    });
  });

  // ── background import failure surfacing ─────────────────────────────────────
  //
  // GH #1140: startBackgroundImport queues a *copy* of each feed, and
  // importBackgroundFeed records importStatus/importError on that copy.
  // The copy is shifted off the queue and discarded, so the feed the sidebar
  // renders keeps no failure state and looks like an ordinary empty feed.

  describe("background import failure surfacing", () => {
    function placeholder(overrides: Partial<Feed> = {}): Feed {
      return {
        title: "Local fail",
        url: "http://127.0.0.1:8791/fail",
        folder: "Inbox",
        items: [],
        lastUpdated: 0,
        mediaType: "article",
        importPending: true,
        ...overrides,
      };
    }

    it("records a failed import on the feed the sidebar renders, not only the queued copy", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const feed = placeholder();
      const deps = makeDeps({ feeds: [feed] });
      deps.feedParser.parseFeed = vi
        .fn()
        .mockRejectedValue(new Error("Request failed, status 500"));
      const done = drained();
      const service = new BackgroundImportService({ ...deps, ...done });

      service.startBackgroundImport([feed]);
      await done.promise;

      const rendered = deps._settings.feeds[0];
      expect(rendered.importPending).toBeUndefined();
      expect(rendered.importStatus).toBe("failed");
      expect(rendered.importError).toContain("status 500");
    });

    it("records a timed-out import on the feed the sidebar renders", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const feed = placeholder({ url: "http://127.0.0.1:8791/slow" });
      const deps = makeDeps({ feeds: [feed] });
      deps.feedParser.parseFeed = vi
        .fn()
        .mockRejectedValue(new Error("Timed out"));
      const done = drained();
      const service = new BackgroundImportService({ ...deps, ...done });

      service.startBackgroundImport([feed]);
      await done.promise;

      const rendered = deps._settings.feeds[0];
      expect(rendered.importStatus).toBe("timed_out");
      expect(rendered.importError).toBe("Timed out");
    });

    it("clears a previous import failure when a later import succeeds", async () => {
      const feed = placeholder({
        importStatus: "failed",
        importError: "Request failed, status 500",
      });
      const deps = makeDeps({ feeds: [feed] });
      deps.feedParser.parseFeed = vi.fn().mockResolvedValue({ ...feed });
      const done = drained();
      const service = new BackgroundImportService({ ...deps, ...done });

      service.startBackgroundImport([feed]);
      await done.promise;

      const rendered = deps._settings.feeds[0];
      expect(rendered.importStatus).toBeUndefined();
      expect(rendered.importError).toBeUndefined();
    });
  });

  // ── background import batch summary ─────────────────────────────────────────
  //
  // GH #1308: the batch, not each feed, is the user-meaningful import event.
  // The service reports one summary when the queue drains, so the plugin emits
  // a single failure message however many feeds failed.

  describe("background import batch summary", () => {
    function batchFeed(url: string): Feed {
      return {
        title: url,
        url,
        folder: "Inbox",
        items: [],
        lastUpdated: 0,
        mediaType: "article",
      };
    }

    it("reports one summary for the batch, counting every failing feed once", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const ok = batchFeed("https://example.com/ok.xml");
      const failedA = batchFeed("https://example.com/a.xml");
      const failedB = batchFeed("https://example.com/b.xml");
      const deps = makeDeps({ feeds: [ok, failedA, failedB] });
      const batches: ImportBatchSummary[] = [];
      const service = new BackgroundImportService({
        ...deps,
        onImportQueueDrained: (summary) => batches.push(summary),
      });
      deps.feedParser.parseFeed = vi.fn((url: string) =>
        url === ok.url
          ? Promise.resolve({ ...ok })
          : Promise.reject(new Error("Request failed, status 500")),
      );

      service.startBackgroundImport([ok, failedA, failedB]);

      await vi.waitFor(() => expect(batches).toHaveLength(1));
      expect(batches[0]).toEqual({
        processedCount: 3,
        failed: 2,
        timedOut: 0,
        lastError: "Request failed, status 500",
      });
    });

    it("counts a timed-out feed separately from a failed one", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const failed = batchFeed("https://example.com/fail.xml");
      const slow = batchFeed("https://example.com/slow.xml");
      const deps = makeDeps({ feeds: [failed, slow] });
      const batches: ImportBatchSummary[] = [];
      const service = new BackgroundImportService({
        ...deps,
        onImportQueueDrained: (summary) => batches.push(summary),
      });
      deps.feedParser.parseFeed = vi.fn((url: string) =>
        Promise.reject(
          new Error(url === slow.url ? "Timed out" : "Network unreachable"),
        ),
      );

      service.startBackgroundImport([failed, slow]);

      await vi.waitFor(() => expect(batches).toHaveLength(1));
      expect(batches[0]).toMatchObject({
        processedCount: 2,
        failed: 1,
        timedOut: 1,
      });
    });

    it("reports a clean summary for a batch that settled with no failures", async () => {
      const feed = batchFeed("https://example.com/ok.xml");
      const deps = makeDeps({ feeds: [feed] });
      const batches: ImportBatchSummary[] = [];
      const service = new BackgroundImportService({
        ...deps,
        onImportQueueDrained: (summary) => batches.push(summary),
      });
      deps.feedParser.parseFeed = vi.fn().mockResolvedValue({ ...feed });

      service.startBackgroundImport([feed]);

      await vi.waitFor(() => expect(batches).toHaveLength(1));
      expect(batches[0]).toEqual({
        processedCount: 1,
        failed: 0,
        timedOut: 0,
        lastError: undefined,
      });
    });

    it("does not carry one batch's failures into the next", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const broken = batchFeed("https://example.com/broken.xml");
      const ok = batchFeed("https://example.com/ok.xml");
      const deps = makeDeps({ feeds: [broken, ok] });
      const batches: ImportBatchSummary[] = [];
      const service = new BackgroundImportService({
        ...deps,
        onImportQueueDrained: (summary) => batches.push(summary),
      });

      deps.feedParser.parseFeed = vi
        .fn()
        .mockRejectedValue(new Error("Network unreachable"));
      service.startBackgroundImport([broken]);
      await vi.waitFor(() => expect(batches).toHaveLength(1));
      expect(batches[0].failed).toBe(1);

      deps.feedParser.parseFeed = vi.fn().mockResolvedValue({ ...ok });
      service.startBackgroundImport([ok]);
      await vi.waitFor(() => expect(batches).toHaveLength(2));
      expect(batches[1]).toEqual({
        processedCount: 1,
        failed: 0,
        timedOut: 0,
        lastError: undefined,
      });
    });
  });

  // ── processBackgroundImportQueue completion signaling ───────────────────────

  describe("processBackgroundImportQueue", () => {
    it("clears the import worker timers when unload cancels a pending request", async () => {
      vi.useFakeTimers();
      try {
        const feed: Feed = {
          title: "Feed",
          url: "https://example.com/feed.xml",
          folder: "Inbox",
          items: [],
          lastUpdated: 0,
          mediaType: "article",
        };
        const deps = makeDeps({ feeds: [feed] });
        const controller = new AbortController();
        const service = new BackgroundImportService({
          ...deps,
          isGlobalOperationCancelled: () => controller.signal.aborted,
        });
        deps.feedParser.parseFeed = vi.fn(
          (_url, _existingFeed, options) =>
            new Promise<Feed>((_resolve, reject) => {
              options?.signal?.addEventListener(
                "abort",
                () => reject(new DOMException("Aborted", "AbortError")),
                { once: true },
              );
            }),
        );
        const testable = service as unknown as TestableBackgroundImportService;
        testable.backgroundImportSignal = controller.signal;
        testable.backgroundImportQueue = [{ ...feed, importStatus: "pending" }];
        testable.backgroundImportTotalCount = 1;

        const queue = testable.processBackgroundImportQueue();
        await vi.advanceTimersByTimeAsync(0);
        expect(deps.feedParser.parseFeed).toHaveBeenCalled();
        expect(vi.getTimerCount()).toBeGreaterThan(0);

        controller.abort();
        await queue;

        expect(vi.getTimerCount()).toBe(0);
        expect(deps.saveSettings).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it("calls onImportQueueDrained with the batch summary instead of showing a Notice", async () => {
      const onImportQueueDrained = vi.fn();
      const feed: Feed = {
        title: "Feed",
        url: "https://example.com/feed.xml",
        folder: "Inbox",
        items: [],
        lastUpdated: 0,
        mediaType: "article",
      };
      const deps = makeDeps({ feeds: [feed] });
      deps.feedParser.parseFeed = vi.fn().mockResolvedValue(feed);
      const service = new BackgroundImportService({
        ...deps,
        onImportQueueDrained,
      });

      (
        service as unknown as TestableBackgroundImportService
      ).backgroundImportQueue = [{ ...feed, importStatus: "pending" }];
      (
        service as unknown as TestableBackgroundImportService
      ).backgroundImportTotalCount = 1;

      await (
        service as unknown as TestableBackgroundImportService
      ).processBackgroundImportQueue();

      expect(onImportQueueDrained).toHaveBeenCalledWith({
        processedCount: 1,
        failed: 0,
        timedOut: 0,
        lastError: undefined,
      });
    });

    it("does not call onImportQueueDrained when the run was cancelled", async () => {
      const onImportQueueDrained = vi.fn();
      const feed: Feed = {
        title: "Feed",
        url: "https://example.com/feed.xml",
        folder: "Inbox",
        items: [],
        lastUpdated: 0,
        mediaType: "article",
      };
      const deps = makeDeps({ feeds: [feed] });
      deps.feedParser.parseFeed = vi.fn().mockResolvedValue(feed);
      const service = new BackgroundImportService({
        ...deps,
        isGlobalOperationCancelled: () => true,
        onImportQueueDrained,
      });

      (
        service as unknown as TestableBackgroundImportService
      ).backgroundImportQueue = [{ ...feed, importStatus: "pending" }];
      (
        service as unknown as TestableBackgroundImportService
      ).backgroundImportTotalCount = 1;

      await (
        service as unknown as TestableBackgroundImportService
      ).processBackgroundImportQueue();

      expect(onImportQueueDrained).not.toHaveBeenCalled();
      expect(deps.saveSettings).not.toHaveBeenCalled();
    });

    it("does not self-restart when the run owned and cancelled the global operation, even though endGlobalOperation resets the cancellation flag", async () => {
      const feed: Feed = {
        title: "Feed",
        url: "https://example.com/feed.xml",
        folder: "Inbox",
        items: [],
        lastUpdated: 0,
        mediaType: "article",
      };
      const deps = makeDeps({ feeds: [feed] });
      deps.feedParser.parseFeed = vi.fn().mockResolvedValue(feed);

      // Mirrors main.ts: cancelGlobalRefresh() sets the flag true, and
      // endGlobalOperation() (called from this service's finally block)
      // unconditionally resets it back to false.
      let cancelled = true;
      const endGlobalOperation = vi.fn(async () => {
        cancelled = false;
      });
      const isGlobalOperationCancelled = vi.fn(() => cancelled);

      const service = new BackgroundImportService({
        ...deps,
        endGlobalOperation,
        isGlobalOperationCancelled,
      });
      const testable = service as unknown as TestableBackgroundImportService;
      testable.ownsGlobalOperation = true;
      testable.backgroundImportSignal = new AbortController().signal;
      // A cancelled worker returns without shifting its feed off the queue,
      // so one item remains when the finally block runs.
      testable.backgroundImportQueue = [{ ...feed, importStatus: "pending" }];
      testable.backgroundImportTotalCount = 1;

      const processQueueSpy = vi.spyOn(
        testable,
        "processBackgroundImportQueue",
      );

      await testable.processBackgroundImportQueue();
      // Flush the microtask queue so a wrongful `void this.processBackgroundImportQueue()`
      // recursive call (fire-and-forget) has a chance to register on the spy.
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(endGlobalOperation).toHaveBeenCalledTimes(1);
      expect(processQueueSpy).toHaveBeenCalledTimes(1);
    });

    it("stops reporting cancelled-but-never-fetched feeds as pending import once the run finishes draining", async () => {
      // Regression test: a cancelled worker returns without shifting its
      // claimed feed off backgroundImportQueue, so backgroundImportQueuedUrls
      // (which isFeedPendingImport() reads) used to keep those URLs marked
      // "pending" forever — silently excluding them from every future global
      // refresh (main.ts's getRefreshableFeeds()) until the exact same feed
      // happened to be re-queued and this time drain without cancellation.
      const feedA: Feed = {
        title: "Feed A",
        url: "https://example.com/a.xml",
        folder: "Inbox",
        items: [],
        lastUpdated: 0,
        mediaType: "article",
      };
      const feedB: Feed = {
        title: "Feed B",
        url: "https://example.com/b.xml",
        folder: "Inbox",
        items: [],
        lastUpdated: 0,
        mediaType: "article",
      };
      const deps = makeDeps({ feeds: [feedA, feedB] });
      deps.feedParser.parseFeed = vi.fn().mockResolvedValue(feedA);
      const service = new BackgroundImportService({
        ...deps,
        // Cancelled from the very start: neither worker ever shifts a feed
        // off the queue, so both stay stuck exactly as in the bug report.
        isGlobalOperationCancelled: () => true,
      });

      service.startBackgroundImport([feedA, feedB]);
      await vi.waitFor(() => expect(service.isBackgroundImporting).toBe(false));

      expect(service.isFeedPendingImport(feedA.url)).toBe(false);
      expect(service.isFeedPendingImport(feedB.url)).toBe(false);
      expect(
        (service as unknown as TestableBackgroundImportService)
          .backgroundImportQueue,
      ).toHaveLength(0);
    });
  });

  // ── resuming interrupted imports ─────────────────────────────────────────────

  describe("resumePendingImports", () => {
    it("drops an interrupted import of a feed FreshRSS now owns, without fetching its source", async () => {
      const linked: Feed = {
        feedId: "linked",
        title: "Linked",
        url: "https://linked.example.test/feed.xml",
        folder: "",
        items: [],
        lastUpdated: 0,
        excludeFromRefresh: true,
        importPending: true,
      };
      const direct: Feed = {
        ...linked,
        feedId: "direct",
        title: "Direct",
        url: "https://direct.example.test/feed.xml",
      };
      const deps = makeDeps({ feeds: [linked, direct] });
      const parseFeed = vi.fn(async (url: string) => ({ ...direct, url }));
      deps.feedParser = { parseFeed };
      const { promise, onImportQueueDrained } = drained();
      const service = new BackgroundImportService({
        ...deps,
        onImportQueueDrained,
        isFreshRssLinkedFeed: async (feed) => feed.feedId === "linked",
      });

      service.resumePendingImports();
      await promise;

      expect(parseFeed.mock.calls.map(([url]) => url)).toEqual([direct.url]);
      for (const feed of deps._settings.feeds) {
        expect(feed.importPending).toBeUndefined();
        expect(feed.importStatus).toBeUndefined();
      }
    });

    const placeholder = (): Feed => ({
      title: "Imported",
      url: "https://example.com/imported.xml",
      folder: "Inbox",
      items: [],
      lastUpdated: 0,
      mediaType: "article",
      importPending: true,
    });
    const parsed = (): Feed => ({
      ...placeholder(),
      importPending: undefined,
      items: [
        {
          title: "Item",
          link: "https://example.com/item",
          description: "",
          pubDate: new Date(0).toISOString(),
          guid: "item-1",
          read: false,
          starred: false,
          tags: [],
          feedTitle: "Imported",
          feedUrl: "https://example.com/imported.xml",
          coverImage: "",
        },
      ],
    });

    it("marks new placeholders as pending until their first fetch succeeds", async () => {
      const deps = makeDeps({ feeds: [] });
      const done = drained();
      deps.feedParser.parseFeed = vi.fn().mockResolvedValue(parsed());
      const service = new BackgroundImportService({ ...deps, ...done });

      await service.ingestFeedsForBackgroundImport([
        { title: "Imported", url: "https://example.com/imported.xml" },
      ]);
      await done.promise;

      const feed = deps._settings.feeds[0];
      expect(feed.items).toHaveLength(1);
      expect(feed.importPending).toBeUndefined();
    });

    it("fetches placeholders left pending by an interrupted import", async () => {
      const deps = makeDeps({ feeds: [placeholder()] });
      const done = drained();
      deps.feedParser.parseFeed = vi.fn().mockResolvedValue(parsed());
      const service = new BackgroundImportService({ ...deps, ...done });

      expect(service.resumePendingImports()).toBe(1);
      await done.promise;

      const feed = deps._settings.feeds[0];
      expect(vi.mocked(deps.feedParser.parseFeed).mock.calls[0]?.[0]).toBe(
        "https://example.com/imported.xml",
      );
      expect(feed.items).toHaveLength(1);
      expect(feed.importPending).toBeUndefined();
      expect(deps.saveSettings).toHaveBeenCalled();
    });

    it("stops treating a feed as pending once its import fails", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const deps = makeDeps({ feeds: [placeholder()] });
      const done = drained();
      deps.feedParser.parseFeed = vi.fn().mockRejectedValue(new Error("Gone"));
      const service = new BackgroundImportService({ ...deps, ...done });

      service.resumePendingImports();
      await done.promise;

      expect(deps._settings.feeds[0].importPending).toBeUndefined();
    });

    it("keeps the pending mark when an unload cancels the fetch", async () => {
      const deps = makeDeps({ feeds: [placeholder()] });
      const controller = new AbortController();
      deps.feedParser.parseFeed = vi.fn(
        (_url, _existingFeed, options) =>
          new Promise<Feed>((_resolve, reject) => {
            options?.signal?.addEventListener(
              "abort",
              () => reject(new DOMException("Aborted", "AbortError")),
              { once: true },
            );
          }),
      );
      const service = new BackgroundImportService({
        ...deps,
        beginGlobalOperation: () => controller.signal,
        isGlobalOperationCancelled: () => controller.signal.aborted,
      });

      service.resumePendingImports();
      await vi.waitFor(() =>
        expect(deps.feedParser.parseFeed).toHaveBeenCalled(),
      );
      controller.abort();
      await vi.waitFor(() =>
        expect(
          service.isFeedPendingImport("https://example.com/imported.xml"),
        ).toBe(false),
      );

      expect(deps._settings.feeds[0].importPending).toBe(true);
      expect(deps.saveSettings).not.toHaveBeenCalled();
    });

    it("waits for a later load when another global operation is running", () => {
      const deps = makeDeps({ feeds: [placeholder()] });
      const service = new BackgroundImportService({
        ...deps,
        beginGlobalOperation: () => null,
      });

      expect(service.resumePendingImports()).toBe(0);
      expect(deps.feedParser.parseFeed).not.toHaveBeenCalled();
    });

    it("does nothing when no import was interrupted", () => {
      const deps = makeDeps({
        feeds: [{ ...placeholder(), importPending: undefined }],
      });
      const service = new BackgroundImportService(deps);

      expect(service.resumePendingImports()).toBe(0);
    });
  });

  // ── retrying a failed import ─────────────────────────────────────────────────

  describe("retryFeedImport", () => {
    function importFailedFeed(overrides: Partial<Feed> = {}): Feed {
      return {
        title: "Broken feed",
        url: "https://example.com/broken.xml",
        folder: "Inbox",
        items: [],
        lastUpdated: 0,
        mediaType: "article",
        importStatus: "failed",
        importError: "Request failed, status 500",
        ...overrides,
      };
    }

    function parsedFeed(feed: Feed): Feed {
      return {
        ...feed,
        importStatus: undefined,
        importError: undefined,
        importPending: undefined,
        items: [
          {
            title: "Article",
            link: "https://example.com/article",
            description: "",
            pubDate: new Date(0).toISOString(),
            guid: "article-1",
            read: false,
            starred: false,
            tags: [],
            feedTitle: feed.title,
            feedUrl: feed.url,
            coverImage: "",
          },
        ],
      };
    }

    it("moves an import-failed feed back to pending while the retry runs", async () => {
      const feed = importFailedFeed();
      const deps = makeDeps({ feeds: [feed] });
      let resolveParse: ((value: Feed) => void) | undefined;
      deps.feedParser.parseFeed = vi.fn(
        () =>
          new Promise<Feed>((resolve) => {
            resolveParse = resolve;
          }),
      );
      const service = new BackgroundImportService(deps);

      service.retryFeedImport(feed);
      await vi.waitFor(() =>
        expect(vi.mocked(deps.feedParser.parseFeed)).toHaveBeenCalled(),
      );

      const stored = deps._settings.feeds[0];
      expect(stored.importStatus).toBe("pending");
      expect(stored.importError).toBeUndefined();
      expect(stored.importPending).toBe(true);
      expect(service.isFeedPendingImport(feed.url)).toBe(true);

      resolveParse?.(parsedFeed(feed));
      await vi.waitFor(() =>
        expect(service.isFeedPendingImport(feed.url)).toBe(false),
      );
    });

    it("clears the recorded failure once the retry succeeds", async () => {
      const feed = importFailedFeed();
      const deps = makeDeps({ feeds: [feed] });
      const done = drained();
      deps.feedParser.parseFeed = vi.fn().mockResolvedValue(parsedFeed(feed));
      const service = new BackgroundImportService({ ...deps, ...done });

      service.retryFeedImport(feed);
      await done.promise;

      const stored = deps._settings.feeds[0];
      expect(stored.items).toHaveLength(1);
      expect(stored.importStatus).toBeUndefined();
      expect(stored.importError).toBeUndefined();
      expect(stored.importPending).toBeUndefined();
    });

    it("records the failure again when the retry fails", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const feed = importFailedFeed();
      const deps = makeDeps({ feeds: [feed] });
      const done = drained();
      deps.feedParser.parseFeed = vi
        .fn()
        .mockRejectedValue(new Error("Request failed, status 500"));
      const service = new BackgroundImportService({ ...deps, ...done });

      service.retryFeedImport(feed);
      await done.promise;

      const stored = deps._settings.feeds[0];
      expect(stored.importStatus).toBe("failed");
      expect(stored.importError).toContain("status 500");
    });

    it("re-imports even when the feed is excluded from ordinary refreshes", async () => {
      const feed = importFailedFeed({ excludeFromRefresh: true });
      const deps = makeDeps({ feeds: [feed] });
      const done = drained();
      deps.feedParser.parseFeed = vi.fn().mockResolvedValue(parsedFeed(feed));
      const service = new BackgroundImportService({ ...deps, ...done });

      service.retryFeedImport(feed);
      await done.promise;

      expect(vi.mocked(deps.feedParser.parseFeed)).toHaveBeenCalledWith(
        feed.url,
        null,
        expect.objectContaining({ signal: expect.anything() }),
      );
      expect(deps._settings.feeds[0].importStatus).toBeUndefined();
    });

    it("does not start a second import for a feed already in the pipeline", async () => {
      const feed = importFailedFeed();
      const deps = makeDeps({ feeds: [feed] });
      let resolveParse: ((value: Feed) => void) | undefined;
      deps.feedParser.parseFeed = vi.fn(
        () =>
          new Promise<Feed>((resolve) => {
            resolveParse = resolve;
          }),
      );
      const service = new BackgroundImportService(deps);

      service.retryFeedImport(feed);
      await vi.waitFor(() =>
        expect(vi.mocked(deps.feedParser.parseFeed)).toHaveBeenCalledTimes(1),
      );

      service.retryFeedImport(feed);
      expect(vi.mocked(deps.feedParser.parseFeed)).toHaveBeenCalledTimes(1);

      resolveParse?.(parsedFeed(feed));
      await vi.waitFor(() =>
        expect(service.isFeedPendingImport(feed.url)).toBe(false),
      );
    });
  });
});
