/**
 * Phase 2 (Red) — settings-loader unit tests
 *
 * FAILING OUTPUT (before settings-loader is implemented):
 * Cannot find module '../../../src/utils/settings-loader'
 *
 * These tests are RED until the three pure functions are extracted in Phase 3.
 * Each test covers one targeted scenario without any settings-loader code existing yet.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type FeedItem,
  type RssDashboardSettings,
} from "../../../src/types/types";
import type { DeepPartial } from "../../../src/types/deep-partial";

vi.mock("../../../src/utils/settings-loader", { spy: true });

vi.mock("../../../src/utils/settings-migration", () => ({
  migrateDisplaySettings: vi.fn(),
  migrateDefaultFilterToDashboardMultiFilters: vi.fn(),
  migrateKeywordRulesSettings: vi.fn().mockReturnValue(false),
  migrateMediaVideoTagSettings: vi.fn().mockReturnValue(false),
  migrateMediaDefaultTagArrays: vi.fn().mockReturnValue(false),
  removeObsoleteSettingsKeys: vi.fn().mockReturnValue(false),
}));

vi.mock("../../../src/utils/url-utils", () => ({
  canonicalizeItemIdentityUrl: vi.fn((url: string) => url),
}));

vi.mock("../../../src/utils/validation", () => ({
  normalizeRefreshIntervalMinutes: vi.fn((v: number) => v),
}));

function createFeedItem(overrides: Partial<FeedItem> = {}): FeedItem {
  return {
    title: "Item",
    link: "https://example.com/item",
    description: "",
    pubDate: "Mon, 01 Jan 2024 00:00:00 GMT",
    guid: "item-guid",
    read: false,
    starred: false,
    tags: [],
    feedTitle: "Feed",
    feedUrl: "https://example.com/feed.xml",
    coverImage: "",
    content: "",
    ...overrides,
  };
}

function createFeed(overrides: Partial<Feed> = {}): Feed {
  return {
    title: "Feed",
    url: "https://example.com/feed.xml",
    folder: "Inbox",
    items: [],
    lastUpdated: 0,
    mediaType: "article",
    ...overrides,
  };
}

describe("settings-loader", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ── loadAndNormalizeSettings ─────────────────────────────────────────────────

  describe("loadAndNormalizeSettings", () => {
    it("defaults the version status bar off and preserves an explicit saved value", async () => {
      const { loadAndNormalizeSettings } =
        await import("../../../src/utils/settings-loader");

      const withoutPreference = loadAndNormalizeSettings({
        display: {},
      });
      const explicitlyEnabled = loadAndNormalizeSettings({
        display: { showVersionInStatusBar: true },
      });
      const explicitlyDisabled = loadAndNormalizeSettings({
        display: { showVersionInStatusBar: false },
      });

      expect(withoutPreference.display.showVersionInStatusBar).toBe(false);
      expect(explicitlyEnabled.display.showVersionInStatusBar).toBe(true);
      expect(explicitlyDisabled.display.showVersionInStatusBar).toBe(false);
    });

    it("defaults chapter markers on and repairs a non-boolean saved value", async () => {
      const { loadAndNormalizeSettings } =
        await import("../../../src/utils/settings-loader");

      expect(
        loadAndNormalizeSettings({ media: {} }).media.showPodcastChapterMarkers,
      ).toBe(true);
      expect(
        loadAndNormalizeSettings({
          media: { showPodcastChapterMarkers: false },
        }).media.showPodcastChapterMarkers,
      ).toBe(false);
      expect(
        loadAndNormalizeSettings({
          media: { showPodcastChapterMarkers: "false" as unknown as boolean },
        }).media.showPodcastChapterMarkers,
      ).toBe(true);
    });

    it("defaults the sleep timer band on and repairs a non-boolean saved value", async () => {
      const { loadAndNormalizeSettings } =
        await import("../../../src/utils/settings-loader");

      expect(
        loadAndNormalizeSettings({ media: {} }).media.showPodcastSleepTimerBand,
      ).toBe(true);
      expect(
        loadAndNormalizeSettings({
          media: { showPodcastSleepTimerBand: false },
        }).media.showPodcastSleepTimerBand,
      ).toBe(false);
      expect(
        loadAndNormalizeSettings({
          media: { showPodcastSleepTimerBand: "false" as unknown as boolean },
        }).media.showPodcastSleepTimerBand,
      ).toBe(true);
    });

    it("defaults podcast retention off at 30 days and repairs a stored window", async () => {
      const { loadAndNormalizeSettings } =
        await import("../../../src/utils/settings-loader");

      const fresh = loadAndNormalizeSettings({ media: {} }).media;
      expect(fresh.podcastDownloadAutoDelete).toBe(false);
      expect(fresh.podcastDownloadRetentionDays).toBe(30);
      expect(
        loadAndNormalizeSettings({
          media: { podcastDownloadAutoDelete: "on" as unknown as boolean },
        }).media.podcastDownloadAutoDelete,
      ).toBe(false);
      // 0 is not a window: off is the only way to disable the rule.
      expect(
        loadAndNormalizeSettings({
          media: { podcastDownloadRetentionDays: 0 },
        }).media.podcastDownloadRetentionDays,
      ).toBe(1);
      expect(
        loadAndNormalizeSettings({
          media: { podcastDownloadRetentionDays: 10_000 },
        }).media.podcastDownloadRetentionDays,
      ).toBe(365);
      expect(
        loadAndNormalizeSettings({
          media: { podcastDownloadRetentionDays: 45 },
        }).media.podcastDownloadRetentionDays,
      ).toBe(45);
    });

    it("defaults invalid image cache limits while retaining a valid unlimited preference", async () => {
      const { loadAndNormalizeSettings } =
        await import("../../../src/utils/settings-loader");

      // Saved data can hold a partial `display` group; the loader merges it
      // with the defaults.
      const result = loadAndNormalizeSettings({
        display: {
          imageCacheLimitMiB: 0,
          imageCacheUnlimited: true,
        },
      });

      expect(result.display.imageCacheLimitMiB).toBe(100);
      expect(result.display.imageCacheUnlimited).toBe(true);
    });

    it("caps persisted image cache limits at one GiB", async () => {
      const { loadAndNormalizeSettings } =
        await import("../../../src/utils/settings-loader");

      const result = loadAndNormalizeSettings({
        display: { imageCacheLimitMiB: 2_048 },
      });

      expect(result.display.imageCacheLimitMiB).toBe(1_024);
    });
    it("merges DEFAULT_SETTINGS with raw data", async () => {
      const { loadAndNormalizeSettings } =
        await import("../../../src/utils/settings-loader");

      const raw = { maxItems: 42 };
      const result = loadAndNormalizeSettings(raw);

      expect(result.maxItems).toBe(42);
      expect(result.refreshInterval).toBe(DEFAULT_SETTINGS.refreshInterval);
    });

    it("normalizes refreshInterval via normalizeRefreshIntervalMinutes", async () => {
      const { normalizeRefreshIntervalMinutes } =
        await import("../../../src/utils/validation");
      const { loadAndNormalizeSettings } =
        await import("../../../src/utils/settings-loader");
      (
        normalizeRefreshIntervalMinutes as ReturnType<typeof vi.fn>
      ).mockReturnValue(15);

      const raw = { refreshInterval: 7 };
      const result = loadAndNormalizeSettings(raw);

      expect(normalizeRefreshIntervalMinutes).toHaveBeenCalledWith(7);
      expect(result.refreshInterval).toBe(15);
    });

    it("applies defaultAutoDeleteDuration to feeds missing autoDeleteDuration", async () => {
      const { loadAndNormalizeSettings } =
        await import("../../../src/utils/settings-loader");

      const raw: Partial<RssDashboardSettings> = {
        defaultAutoDeleteDuration: 14,
        feeds: [createFeed({ title: "No Duration" })],
      };
      const result = loadAndNormalizeSettings(raw);

      expect(result.feeds[0].autoDeleteDuration).toBe(14);
    });

    it("applies maxItems to feeds missing maxItemsLimit", async () => {
      const { loadAndNormalizeSettings } =
        await import("../../../src/utils/settings-loader");

      const raw: Partial<RssDashboardSettings> = {
        maxItems: 75,
        feeds: [createFeed({ title: "No Limit" })],
      };
      const result = loadAndNormalizeSettings(raw);

      expect(result.feeds[0].maxItemsLimit).toBe(75);
    });

    it("seeds a missing refresh-attempt completion timestamp from a successful parse", async () => {
      const { loadAndNormalizeSettings } =
        await import("../../../src/utils/settings-loader");

      const result = loadAndNormalizeSettings({
        feeds: [createFeed({ lastUpdated: 123_456 })],
      });

      expect(result.feeds[0].lastRefreshAttemptCompletedAt).toBe(123_456);
    });

    it("keeps a valid persisted refresh-attempt completion timestamp and seeds zero otherwise", async () => {
      const { loadAndNormalizeSettings } =
        await import("../../../src/utils/settings-loader");

      const result = loadAndNormalizeSettings({
        feeds: [
          createFeed({ lastUpdated: 10, lastRefreshAttemptCompletedAt: 99 }),
          createFeed({ url: "https://example.com/new.xml", lastUpdated: 0 }),
          createFeed({
            url: "https://example.com/invalid.xml",
            lastRefreshAttemptCompletedAt: Number.NaN,
          }),
        ],
      });

      expect(
        result.feeds.map((feed) => feed.lastRefreshAttemptCompletedAt),
      ).toEqual([99, 0, 0]);
    });

    it("normalizes all five page-size fields to allArticlesPageSize", async () => {
      const { loadAndNormalizeSettings } =
        await import("../../../src/utils/settings-loader");

      const raw = {
        allArticlesPageSize: 20,
        unreadArticlesPageSize: 99,
        readArticlesPageSize: 50,
        savedArticlesPageSize: 10,
        starredArticlesPageSize: 30,
      };
      const result = loadAndNormalizeSettings(raw);

      expect(result.unreadArticlesPageSize).toBe(20);
      expect(result.readArticlesPageSize).toBe(20);
      expect(result.savedArticlesPageSize).toBe(20);
      expect(result.starredArticlesPageSize).toBe(20);
    });

    it("normalizes invalid availableTags to defaults", async () => {
      const { loadAndNormalizeSettings } =
        await import("../../../src/utils/settings-loader");

      const raw = {
        availableTags: null as unknown as RssDashboardSettings["availableTags"],
      };
      const result = loadAndNormalizeSettings(raw);

      expect(Array.isArray(result.availableTags)).toBe(true);
      expect(result.availableTags.length).toBeGreaterThan(0);
      expect(
        result.availableTags.map((tag) => tag.name.toLowerCase()),
      ).toContain("video");
    });

    it("inherits savedArticleOpenLocation from readerViewLocation when missing", async () => {
      const { loadAndNormalizeSettings } =
        await import("../../../src/utils/settings-loader");

      const raw: Partial<RssDashboardSettings> = {
        readerViewLocation: "left-sidebar",
      };
      const result = loadAndNormalizeSettings(raw);

      expect(result.savedArticleOpenLocation).toBe("left-sidebar");
    });

    it("keeps saved articles in the split main view when Reader tabs are selected", async () => {
      const { loadAndNormalizeSettings } =
        await import("../../../src/utils/settings-loader");

      const result = loadAndNormalizeSettings({
        readerViewLocation: "main-tab",
      });

      expect(result.readerViewLocation).toBe("main-tab");
      expect(result.savedArticleOpenLocation).toBe("main");
    });

    it("migrates external-browser readerViewLocation to main", async () => {
      const { loadAndNormalizeSettings } =
        await import("../../../src/utils/settings-loader");

      const raw = { readerViewLocation: "external-browser" };
      const result = loadAndNormalizeSettings(
        raw as unknown as DeepPartial<RssDashboardSettings>,
      );

      expect(result.readerViewLocation).toBe("main");
      expect(result.savedArticleOpenLocation).toBe("main");
    });

    it("migrates external-browser savedArticleOpenLocation to main", async () => {
      const { loadAndNormalizeSettings } =
        await import("../../../src/utils/settings-loader");

      const raw = {
        readerViewLocation: "right-sidebar",
        savedArticleOpenLocation: "external-browser",
      };
      const result = loadAndNormalizeSettings(
        raw as unknown as DeepPartial<RssDashboardSettings>,
      );

      expect(result.savedArticleOpenLocation).toBe("main");
    });

    it("sets startupRefreshDelaySeconds to 5 when missing", async () => {
      const { loadAndNormalizeSettings } =
        await import("../../../src/utils/settings-loader");

      const raw = {};
      const result = loadAndNormalizeSettings(raw);

      expect(result.startupRefreshDelaySeconds).toBe(5);
    });

    it("falls back to default for invalid startupRefreshDelaySeconds", async () => {
      const { loadAndNormalizeSettings } =
        await import("../../../src/utils/settings-loader");

      const raw = { startupRefreshDelaySeconds: -3 };
      const result = loadAndNormalizeSettings(raw);

      expect(result.startupRefreshDelaySeconds).toBe(
        DEFAULT_SETTINGS.startupRefreshDelaySeconds,
      );
    });

    it("preserves global refresh completion without seeding it from the legacy timestamp", async () => {
      const { loadAndNormalizeSettings } =
        await import("../../../src/utils/settings-loader");

      const preserved = loadAndNormalizeSettings({
        lastRefreshTimestamp: 123,
        lastGlobalRefreshCompletedAt: 456,
      });
      const legacyOnly = loadAndNormalizeSettings({
        lastRefreshTimestamp: 123,
      });

      expect(preserved.lastGlobalRefreshCompletedAt).toBe(456);
      expect(legacyOnly.lastGlobalRefreshCompletedAt).toBe(0);
    });

    it("infers legacy-json for existing installations missing storageMode (has feeds)", async () => {
      const { loadAndNormalizeSettings } =
        await import("../../../src/utils/settings-loader");

      const raw = { feeds: [createFeed()] };
      const result = loadAndNormalizeSettings(raw);

      expect(result.storageMode).toBe("legacy-json");
    });

    it("infers legacy-json for existing installations missing storageMode (has refresh history)", async () => {
      const { loadAndNormalizeSettings } =
        await import("../../../src/utils/settings-loader");

      const raw = { lastRefreshTimestamp: 123456789 };
      const result = loadAndNormalizeSettings(raw);

      expect(result.storageMode).toBe("legacy-json");
    });

    it("defaults to vault-shards-v2 for fresh installations missing storageMode", async () => {
      const { loadAndNormalizeSettings } =
        await import("../../../src/utils/settings-loader");

      const raw = {}; // Fresh install
      const result = loadAndNormalizeSettings(raw);

      expect(result.storageMode).toBe("vault-shards-v2");
    });

    it("normalizes missing or non-boolean retention protection fields to default values", async () => {
      const { loadAndNormalizeSettings } =
        await import("../../../src/utils/settings-loader");

      const emptyResult = loadAndNormalizeSettings({});
      expect(emptyResult.protectStarred).toBe(true);
      expect(emptyResult.protectSaved).toBe(true);
      expect(emptyResult.protectTagged).toBe(false);
      expect(emptyResult.protectUnread).toBe(false);

      const invalidRaw = {
        protectStarred: "invalid" as unknown as boolean,
        protectSaved: null as unknown as boolean,
        protectTagged: 123 as unknown as boolean,
        protectUnread: undefined,
      };
      const normalizedResult = loadAndNormalizeSettings(invalidRaw);
      expect(normalizedResult.protectStarred).toBe(true);
      expect(normalizedResult.protectSaved).toBe(true);
      expect(normalizedResult.protectTagged).toBe(false);
      expect(normalizedResult.protectUnread).toBe(false);
    });

    it("preserves explicitly configured retention protection boolean values", async () => {
      const { loadAndNormalizeSettings } =
        await import("../../../src/utils/settings-loader");

      const configured = {
        protectStarred: false,
        protectSaved: false,
        protectTagged: true,
        protectUnread: true,
      };
      const result = loadAndNormalizeSettings(configured);
      expect(result.protectStarred).toBe(false);
      expect(result.protectSaved).toBe(false);
      expect(result.protectTagged).toBe(true);
      expect(result.protectUnread).toBe(true);
    });
  });

  // ── migrateSettings ──────────────────────────────────────────────────────────

  describe("migrateSettings", () => {
    it("drops a permanent storage-migration dismissal so the prompt returns", async () => {
      const { loadAndNormalizeSettings, migrateSettings } =
        await import("../../../src/utils/settings-loader");

      const settings = loadAndNormalizeSettings({
        storageMode: "legacy-json",
        storageMigrationDismissedPermanently: true,
        storageMigrationDismissedUntil: "4.0.0",
        storageMigrationDeferralCount: 2,
      } as unknown as Partial<RssDashboardSettings> & Record<string, unknown>);
      const didChange = migrateSettings(settings);

      expect(didChange).toBe(true);
      const normalized = settings as unknown as Record<string, unknown>;
      expect(normalized.storageMigrationDismissedPermanently).toBeUndefined();
      expect(normalized.storageMigrationDismissedUntil).toBeUndefined();
      expect(normalized.storageMigrationDeferralCount).toBeUndefined();
    });

    it("migrates savePath to articleSaving.defaultFolder", async () => {
      const { migrateSettings } =
        await import("../../../src/utils/settings-loader");

      const settings = {
        ...DEFAULT_SETTINGS,
        savePath: "/vault/Articles",
      } as unknown as RssDashboardSettings & Record<string, unknown>;
      migrateSettings(settings as unknown as RssDashboardSettings);

      expect(settings.articleSaving.defaultFolder).toBe("/vault/Articles");
      expect(settings.savePath).toBeUndefined();
    });

    it("migrates legacy template to articleSaving.defaultTemplate", async () => {
      const { migrateSettings } =
        await import("../../../src/utils/settings-loader");

      const settings = {
        ...DEFAULT_SETTINGS,
        template: "# {{title}}",
      } as unknown as RssDashboardSettings & Record<string, unknown>;
      migrateSettings(settings as unknown as RssDashboardSettings);

      expect(settings.articleSaving.defaultTemplate).toBe("# {{title}}");
      expect(settings.template).toBeUndefined();
    });

    it("migrates addSavedTag to articleSaving.addSavedTag", async () => {
      const { migrateSettings } =
        await import("../../../src/utils/settings-loader");

      const settings = {
        ...DEFAULT_SETTINGS,
        addSavedTag: true,
        articleSaving: {
          ...DEFAULT_SETTINGS.articleSaving,
          addSavedTag: undefined,
        },
      } as unknown as RssDashboardSettings & Record<string, unknown>;
      migrateSettings(settings as unknown as RssDashboardSettings);

      expect(settings.articleSaving.addSavedTag).toBe(true);
      expect(settings.addSavedTag).toBeUndefined();
    });

    it("initializes missing dashboardMultiFilters from defaults", async () => {
      const { migrateSettings } =
        await import("../../../src/utils/settings-loader");

      const settings = {
        ...DEFAULT_SETTINGS,
        dashboardMultiFilters: undefined,
      } as unknown as RssDashboardSettings;
      migrateSettings(settings);

      expect(settings.dashboardMultiFilters).toEqual(
        DEFAULT_SETTINGS.dashboardMultiFilters,
      );
    });

    it("normalizes dashboardMultiFilters.logic to 'OR' when invalid", async () => {
      const { migrateSettings } =
        await import("../../../src/utils/settings-loader");

      const settings = {
        ...DEFAULT_SETTINGS,
        dashboardMultiFilters: {
          statusFilters: [],
          tagFilters: [],
          logic: "INVALID",
        },
      } as unknown as RssDashboardSettings;
      migrateSettings(settings);

      expect(settings.dashboardMultiFilters.logic).toBe("OR");
    });

    it("migrates useDomainFavicons in display to useDomainIconsRss in display", async () => {
      const { migrateSettings } =
        await import("../../../src/utils/settings-loader");

      const settings = {
        ...DEFAULT_SETTINGS,
        display: {
          ...DEFAULT_SETTINGS.display,
          useDomainFavicons: true,
        },
        media: {
          ...DEFAULT_SETTINGS.media,
          useDomainIconsRss: false,
        },
      } as unknown as RssDashboardSettings & Record<string, unknown>;

      const changed = migrateSettings(
        settings as unknown as RssDashboardSettings,
      );

      expect(changed).toBe(true);
      expect(settings.display.useDomainIconsRss).toBe(true);
      expect(
        (settings.display as unknown as Record<string, unknown>)
          .useDomainFavicons,
      ).toBeUndefined();
    });
  });

  // ── dedupeAndNormalizeFeedItems ──────────────────────────────────────────────

  describe("dedupeAndNormalizeFeedItems", () => {
    it("merges duplicate GUIDs, preferring longer content", async () => {
      const { dedupeAndNormalizeFeedItems } =
        await import("../../../src/utils/settings-loader");

      const feeds: Feed[] = [
        createFeed({
          items: [
            createFeedItem({
              guid: "item-1",
              title: "Short",
              content: "Short body",
              link: "https://example.com/1",
            }),
            createFeedItem({
              guid: "item-1",
              title: "Short",
              content: "Much longer body content",
              link: "https://example.com/1",
            }),
          ],
        }),
      ];

      const changed = dedupeAndNormalizeFeedItems(feeds);

      expect(changed).toBe(true);
      expect(feeds[0].items).toHaveLength(1);
      expect(feeds[0].items[0].content).toBe("Much longer body content");
    });

    it("keeps the provenance marker of whichever cover the merge keeps (#1330)", async () => {
      const { dedupeAndNormalizeFeedItems } =
        await import("../../../src/utils/settings-loader");

      const feeds: Feed[] = [
        createFeed({
          items: [
            createFeedItem({
              guid: "item-3",
              title: "A",
              link: "https://example.com/3",
              coverImage: "",
            }),
            createFeedItem({
              guid: "item-3",
              title: "A",
              link: "https://example.com/3",
              coverImage: "https://page.example.com/hero.jpg",
              coverImageFromPage: true,
            }),
          ],
        }),
      ];

      dedupeAndNormalizeFeedItems(feeds);

      expect(feeds[0].items).toHaveLength(1);
      expect(feeds[0].items[0].coverImage).toBe(
        "https://page.example.com/hero.jpg",
      );
      expect(feeds[0].items[0].coverImageFromPage).toBe(true);
    });

    it("merges tags without duplicates", async () => {
      const { dedupeAndNormalizeFeedItems } =
        await import("../../../src/utils/settings-loader");

      const feeds: Feed[] = [
        createFeed({
          items: [
            createFeedItem({
              guid: "item-2",
              title: "A",
              link: "https://example.com/2",
              tags: [{ name: "tech", color: "#000000" }],
            }),
            createFeedItem({
              guid: "item-2",
              title: "A",
              link: "https://example.com/2",
              tags: [
                { name: "tech", color: "#000000" },
                { name: "news", color: "#111111" },
              ],
            }),
          ],
        }),
      ];

      dedupeAndNormalizeFeedItems(feeds);

      const tags = feeds[0].items[0].tags ?? [];
      const tagNames = tags.map((t: { name: string }) => t.name);
      expect(tagNames).toContain("tech");
      expect(tagNames).toContain("news");
      expect(tagNames.filter((n: string) => n === "tech")).toHaveLength(1);
    });

    it("sorts items newest-first", async () => {
      const { dedupeAndNormalizeFeedItems } =
        await import("../../../src/utils/settings-loader");

      const feeds: Feed[] = [
        createFeed({
          items: [
            createFeedItem({
              guid: "old",
              title: "Old",
              link: "https://example.com/old",
              pubDate: "Mon, 01 Jan 2024 00:00:00 GMT",
            }),
            createFeedItem({
              guid: "new",
              title: "New",
              link: "https://example.com/new",
              pubDate: "Mon, 01 Apr 2024 00:00:00 GMT",
            }),
          ],
        }),
      ];

      dedupeAndNormalizeFeedItems(feeds);

      expect(feeds[0].items[0].guid).toBe("new");
      expect(feeds[0].items[1].guid).toBe("old");
    });

    it("sorts an undated item to the bottom when useFirstSeenDateFallback is off", async () => {
      const { dedupeAndNormalizeFeedItems } =
        await import("../../../src/utils/settings-loader");

      const feeds: Feed[] = [
        createFeed({
          items: [
            createFeedItem({
              guid: "undated",
              title: "Undated",
              link: "https://example.com/undated",
              pubDate: "",
              firstSeenMs: Date.now(),
            }),
            createFeedItem({
              guid: "old",
              title: "Old",
              link: "https://example.com/old",
              pubDate: "Mon, 01 Jan 2024 00:00:00 GMT",
            }),
          ],
        }),
      ];

      dedupeAndNormalizeFeedItems(feeds);

      expect(feeds[0].items.map((i) => i.guid)).toEqual(["old", "undated"]);
    });

    it("sorts an undated item by firstSeenMs when useFirstSeenDateFallback is on", async () => {
      const { dedupeAndNormalizeFeedItems } =
        await import("../../../src/utils/settings-loader");

      const feeds: Feed[] = [
        createFeed({
          items: [
            createFeedItem({
              guid: "old",
              title: "Old",
              link: "https://example.com/old",
              pubDate: "Mon, 01 Jan 2024 00:00:00 GMT",
            }),
            createFeedItem({
              guid: "undated-recent",
              title: "Undated recent",
              link: "https://example.com/undated-recent",
              pubDate: "",
              firstSeenMs: Date.parse("Mon, 01 Apr 2024 00:00:00 GMT"),
            }),
          ],
        }),
      ];

      dedupeAndNormalizeFeedItems(feeds, { useFirstSeenDateFallback: true });

      expect(feeds[0].items.map((i) => i.guid)).toEqual([
        "undated-recent",
        "old",
      ]);
    });

    it("orders items identically to feed-retention.ts's byNewest (via applyFeedRetentionLimits)", async () => {
      const { dedupeAndNormalizeFeedItems } =
        await import("../../../src/utils/settings-loader");
      const { applyFeedRetentionLimits } =
        await import("../../../src/services/feed-parser/feed-retention");

      const items: FeedItem[] = [
        // RFC 822 obsolete named-zone edge case (Date.parse alone is NaN in
        // some engines; getPubDateMs normalizes it before parsing).
        createFeedItem({
          guid: "rfc822-cst",
          title: "RFC 822 CST",
          link: "https://example.com/rfc822-cst",
          pubDate: "Fri, 06 May 1983 09:00:00 CST",
        }),
        // RFC 3339 / ISO 8601 date.
        createFeedItem({
          guid: "rfc3339",
          title: "RFC 3339",
          link: "https://example.com/rfc3339",
          pubDate: "2024-06-01T00:00:00Z",
        }),
        // Tied-effective-date pair, distinguished only by guid tie-break.
        createFeedItem({
          guid: "tied-z",
          title: "Tied z",
          link: "https://example.com/tied-z",
          pubDate: "2024-01-05T00:00:00Z",
        }),
        createFeedItem({
          guid: "tied-a",
          title: "Tied a",
          link: "https://example.com/tied-a",
          pubDate: "2024-01-05T00:00:00Z",
        }),
      ];

      const feeds: Feed[] = [createFeed({ items: [...items] })];
      dedupeAndNormalizeFeedItems(feeds);
      const loaderOrder = feeds[0].items.map((i) => i.guid);

      const retentionOrder = applyFeedRetentionLimits(
        createFeed({ items: [...items] }),
      ).items.map((i) => i.guid);

      expect(loaderOrder).toEqual(retentionOrder);
    });

    it("canonicalizes item GUIDs via canonicalizeItemIdentityUrl", async () => {
      const { canonicalizeItemIdentityUrl } =
        await import("../../../src/utils/url-utils");
      (
        canonicalizeItemIdentityUrl as ReturnType<typeof vi.fn>
      ).mockImplementation((url: string) => url.replace(/^https?:/, "https:"));
      const { dedupeAndNormalizeFeedItems } =
        await import("../../../src/utils/settings-loader");

      const feeds: Feed[] = [
        createFeed({
          items: [
            createFeedItem({
              guid: "http://example.com/item",
              title: "Item",
              link: "http://example.com/item",
            }),
          ],
        }),
      ];

      dedupeAndNormalizeFeedItems(feeds);

      expect(feeds[0].items[0].guid).toBe("https://example.com/item");
    });

    it("merges YouTube duplicate entries (yt:video: vs watch URL vs shorts URL) on startup", async () => {
      // Regression test: shards can contain paired duplicates for the same
      // YouTube video stored under different GUID forms. dedupeAndNormalizeFeedItems
      // must collapse them to a single item using the canonical yt:video: key,
      // merging read/starred state from both entries.
      const { canonicalizeItemIdentityUrl } =
        await import("../../../src/utils/url-utils");

      // Mock canonicalizeItemIdentityUrl to perform YouTube normalisation so this
      // test exercises the deduplication logic without depending on the full
      // url-utils implementation (unit isolation).
      const YT_VIDEO_ID_RE = /^[-_A-Za-z0-9]{11}$/;
      (
        canonicalizeItemIdentityUrl as ReturnType<typeof vi.fn>
      ).mockImplementation((id: string): string => {
        if (id.startsWith("yt:video:")) {
          const videoId = id.slice("yt:video:".length);
          return YT_VIDEO_ID_RE.test(videoId) ? `yt:video:${videoId}` : id;
        }
        try {
          const u = new URL(id);
          const host = u.hostname.toLowerCase();
          if (
            host === "www.youtube.com" ||
            host === "youtube.com" ||
            host === "m.youtube.com"
          ) {
            const v = u.searchParams.get("v");
            if (v && YT_VIDEO_ID_RE.test(v)) return `yt:video:${v}`;
            const m = u.pathname.match(
              /^\/shorts\/([-_A-Za-z0-9]{11})(?:[/?#]|$)/,
            );
            if (m) return `yt:video:${m[1]}`;
          }
        } catch {
          // not a URL
        }
        return id;
      });

      const { dedupeAndNormalizeFeedItems } =
        await import("../../../src/utils/settings-loader");

      const feeds: Feed[] = [
        createFeed({
          items: [
            // Older entry – URL form guid, user has read this one
            createFeedItem({
              guid: "https://www.youtube.com/shorts/4slngTaicg8",
              title: "60% of people have a drinking problem",
              link: "https://www.youtube.com/shorts/4slngTaicg8",
              read: true,
              starred: false,
              pubDate: "2026-05-12 18:11:59",
            }),
            // Duplicate entry – yt:video form from a different parsing path
            createFeedItem({
              guid: "yt:video:4slngTaicg8",
              title: "60% of people have a drinking problem",
              link: "https://www.youtube.com/shorts/4slngTaicg8",
              read: false,
              starred: false,
              pubDate: "2026-05-12T18:11:59+00:00",
            }),
          ],
        }),
      ];

      const changed = dedupeAndNormalizeFeedItems(feeds);

      expect(changed).toBe(true);
      expect(feeds[0].items).toHaveLength(1);
      // Canonical guid must be the yt:video: form
      expect(feeds[0].items[0].guid).toBe("yt:video:4slngTaicg8");
      // read state must be merged (true | false = true)
      expect(feeds[0].items[0].read).toBe(true);
    });

    it("merges three YouTube entries for the same video (watch, shorts, yt:video) to one", async () => {
      // Edge case: a feed might accumulate all three GUID forms for one video.
      const { canonicalizeItemIdentityUrl } =
        await import("../../../src/utils/url-utils");

      const YT_VIDEO_ID_RE = /^[-_A-Za-z0-9]{11}$/;
      (
        canonicalizeItemIdentityUrl as ReturnType<typeof vi.fn>
      ).mockImplementation((id: string): string => {
        if (id.startsWith("yt:video:")) {
          const videoId = id.slice("yt:video:".length);
          return YT_VIDEO_ID_RE.test(videoId) ? `yt:video:${videoId}` : id;
        }
        try {
          const u = new URL(id);
          const host = u.hostname.toLowerCase();
          if (
            host === "www.youtube.com" ||
            host === "youtube.com" ||
            host === "m.youtube.com"
          ) {
            const v = u.searchParams.get("v");
            if (v && YT_VIDEO_ID_RE.test(v)) return `yt:video:${v}`;
            const m = u.pathname.match(
              /^\/shorts\/([-_A-Za-z0-9]{11})(?:[/?#]|$)/,
            );
            if (m) return `yt:video:${m[1]}`;
          }
        } catch {
          // not a URL
        }
        return id;
      });

      const { dedupeAndNormalizeFeedItems } =
        await import("../../../src/utils/settings-loader");

      const feeds: Feed[] = [
        createFeed({
          items: [
            createFeedItem({
              guid: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
              starred: true,
            }),
            createFeedItem({
              guid: "https://www.youtube.com/shorts/dQw4w9WgXcQ",
              read: true,
            }),
            createFeedItem({ guid: "yt:video:dQw4w9WgXcQ" }),
          ],
        }),
      ];

      dedupeAndNormalizeFeedItems(feeds);

      expect(feeds[0].items).toHaveLength(1);
      expect(feeds[0].items[0].guid).toBe("yt:video:dQw4w9WgXcQ");
      expect(feeds[0].items[0].read).toBe(true);
      expect(feeds[0].items[0].starred).toBe(true);
    });
  });
});
