import { describe, expect, it, vi } from "vitest";
import { FreshRssNormalRefresh } from "../../../src/services/freshrss-normal-refresh";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type FeedItem,
  type RssDashboardSettings,
} from "../../../src/types/types";
import { getNextRefreshDueAt } from "../../../src/utils/refresh-intervals";
import type { FreshRssSyncOutcome } from "../../../src/services/freshrss-sync-coordinator";

function createFeed(feedId: string, excludeFromRefresh = false): Feed {
  return {
    feedId,
    title: feedId,
    url: `https://${feedId}.example.test/feed.xml`,
    folder: "Local folder",
    items: [],
    lastUpdated: 0,
    excludeFromRefresh,
  };
}

function createSettings(feeds: Feed[]): RssDashboardSettings {
  return {
    ...structuredClone(DEFAULT_SETTINGS),
    feeds,
    freshRss: {
      endpoint: "https://reader.example.test/greader.php",
      credentialReference: "secret-id",
      status: "connected",
    },
  };
}

function createSubject(options: {
  settings: RssDashboardSettings;
  linkedFeedIds?: ReadonlySet<string> | null;
  syncNow?: () => Promise<FreshRssSyncOutcome>;
  events?: string[];
}) {
  const events = options.events ?? [];
  const showNotice = vi.fn((message: string) =>
    events.push(`notice:${message}`),
  );
  const announce = vi.fn((message: string) =>
    events.push(`announce:${message}`),
  );
  const getLinkedFeedIds = vi.fn(async () => {
    events.push("lookup-links");
    return options.linkedFeedIds ?? new Set<string>();
  });
  const syncNow = vi.fn(async () => {
    events.push("fresh-rss-pull");
    return options.syncNow
      ? await options.syncNow()
      : ({
          outcome: "synced",
          createdFeedCount: 0,
          linkedFeedCount: 1,
          ambiguousSubscriptionCount: 0,
          failedFeedCount: 0,
          limitedFeedCount: 0,
          ambiguousArticleCount: 0,
          importedArticleCount: 1,
          partial: false,
        } satisfies FreshRssSyncOutcome);
  });
  const refreshViews = vi.fn(async () => {
    events.push("refresh-views");
  });
  const subject = new FreshRssNormalRefresh({
    getSettings: () => options.settings,
    isReadOnlyStorage: () => false,
    getLinkedFeedIds,
    syncNow,
    refreshViews,
    showNotice,
    announce,
  });
  return { subject, events, getLinkedFeedIds, syncNow, showNotice, announce };
}

describe("FreshRSS normal refresh routing", () => {
  it("pulls FreshRSS before a mixed batch and leaves only direct feeds to RSS", async () => {
    const linked = createFeed("linked-feed", true);
    const direct = createFeed("direct-feed");
    const events: string[] = [];
    const harness = createSubject({
      settings: createSettings([linked, direct]),
      linkedFeedIds: new Set(["linked-feed"]),
      events,
    });

    const directFeeds = await harness.subject.prepare(undefined, "global");

    expect(events.slice(0, 2)).toEqual(["lookup-links", "fresh-rss-pull"]);
    expect(directFeeds).toEqual([direct]);
    expect(harness.syncNow).toHaveBeenCalledOnce();
  });

  it("redraws the dashboard after a pull when every feed is linked", async () => {
    const harness = createSubject({
      settings: createSettings([createFeed("linked-feed", true)]),
      linkedFeedIds: new Set(["linked-feed"]),
    });

    await expect(harness.subject.prepare(undefined, "global")).resolves.toEqual(
      [],
    );
    expect(harness.events.slice(1, 3)).toEqual([
      "fresh-rss-pull",
      "refresh-views",
    ]);
  });

  it("leaves the dashboard alone when a pull did not start", async () => {
    const harness = createSubject({
      settings: createSettings([createFeed("linked-feed", true)]),
      linkedFeedIds: new Set(["linked-feed"]),
      syncNow: async () => ({ outcome: "not-started" }),
    });

    await harness.subject.prepare(undefined, "global");

    expect(harness.events).not.toContain("refresh-views");
  });

  it("routes a linked single-feed refresh through FreshRSS without direct fallback", async () => {
    const linked = createFeed("linked-feed");
    const harness = createSubject({
      settings: createSettings([linked]),
      linkedFeedIds: new Set(["linked-feed"]),
    });

    await expect(
      harness.subject.prepare([linked], "targeted"),
    ).resolves.toEqual([]);
    expect(harness.syncNow).toHaveBeenCalledOnce();
  });

  it("keeps direct feeds refreshing and gives actionable feedback when FreshRSS fails", async () => {
    const linked = createFeed("linked-feed", true);
    const cached: FeedItem = {
      title: "Cached article",
      link: "https://article.example.test/cached",
      description: "Readable offline",
      pubDate: "2026-01-01T00:00:00.000Z",
      guid: "cached-article",
      read: true,
      starred: true,
      feedTitle: linked.title,
      feedUrl: linked.url,
      coverImage: "",
    };
    linked.items = [cached];
    const direct = createFeed("direct-feed");
    const settings = createSettings([linked, direct]);
    const harness = createSubject({
      settings,
      linkedFeedIds: new Set(["linked-feed"]),
      syncNow: async () => {
        throw new Error("vault unavailable");
      },
    });

    await expect(harness.subject.prepare(undefined, "global")).resolves.toEqual(
      [direct],
    );
    expect(settings.feeds[0]?.items).toEqual([cached]);
    expect(harness.showNotice).toHaveBeenCalledWith(
      expect.stringContaining("Check vault storage"),
    );
    expect(harness.announce).toHaveBeenCalledWith(
      expect.stringContaining("Last successful pull:"),
    );
  });

  it("reports partial ambiguity with retry guidance and the last successful pull", async () => {
    const linked = createFeed("linked-feed", true);
    const settings = createSettings([linked]);
    settings.freshRss!.lastSuccessfulPullAt = 1_800_000_000_000;
    const harness = createSubject({
      settings,
      linkedFeedIds: new Set(["linked-feed"]),
      syncNow: async () => ({
        outcome: "synced",
        createdFeedCount: 0,
        linkedFeedCount: 1,
        ambiguousSubscriptionCount: 0,
        ambiguousArticleCount: 1,
        failedFeedCount: 0,
        limitedFeedCount: 0,
        importedArticleCount: 2,
        partial: true,
      }),
    });

    await harness.subject.prepare(undefined, "global");

    expect(harness.showNotice).toHaveBeenCalledWith(
      expect.stringContaining("Resolve the duplicate local matches"),
    );
    expect(harness.announce).toHaveBeenCalledWith(
      expect.stringContaining("Last successful pull:"),
    );
  });

  it("does not poll FreshRSS from per-feed due or failed-only refreshes", async () => {
    const feed = createFeed("direct-feed");
    const harness = createSubject({ settings: createSettings([feed]) });

    await expect(
      harness.subject.prepare([feed], "due"),
    ).resolves.toBeUndefined();
    await expect(
      harness.subject.prepare([feed], "failed"),
    ).resolves.toBeUndefined();
    expect(harness.syncNow).not.toHaveBeenCalled();
  });

  it.each(["due", "failed", "scheduled-direct", "scheduled"] as const)(
    "keeps a linked feed out of a %s direct refresh after its exclusion was cleared",
    async (intent) => {
      const linked = createFeed("linked-feed");
      const direct = createFeed("direct-feed");
      const settings = createSettings([linked, direct]);
      settings.freshRss!.status = "credentials-rejected";
      const harness = createSubject({
        settings,
        linkedFeedIds: new Set(["linked-feed"]),
      });

      await expect(
        harness.subject.prepare([linked, direct], intent),
      ).resolves.toEqual([direct]);
      expect(harness.syncNow).not.toHaveBeenCalled();
    },
  );

  it("pulls on a scheduled refresh while the server was last unavailable", async () => {
    const linked = createFeed("linked-feed");
    const settings = createSettings([linked]);
    settings.freshRss!.status = "server-unavailable";
    const harness = createSubject({
      settings,
      linkedFeedIds: new Set(["linked-feed"]),
    });

    await harness.subject.prepare(undefined, "scheduled");

    expect(harness.syncNow).toHaveBeenCalledOnce();
  });

  it("does not offer a linked feed for direct fetching when the pull is refused", async () => {
    const linked = createFeed("linked-feed", true);
    const direct = createFeed("direct-feed");
    const settings = createSettings([linked, direct]);
    settings.freshRss!.status = "server-unavailable";
    const harness = createSubject({
      settings,
      linkedFeedIds: new Set(["linked-feed"]),
      syncNow: async () => ({ outcome: "test-required" }),
    });

    await expect(
      harness.subject.prepare(undefined, undefined),
    ).resolves.toEqual([direct]);
  });

  it("leaves a linked feed with no automatic due time, so the scheduler does not re-fire", async () => {
    const linked = createFeed("linked-feed");
    linked.scanInterval = 5;
    const harness = createSubject({
      settings: createSettings([linked]),
      linkedFeedIds: new Set(["linked-feed"]),
    });
    expect(getNextRefreshDueAt(linked, 30)).toBe(0);

    await expect(harness.subject.prepare([linked], "due")).resolves.toEqual([]);

    expect(getNextRefreshDueAt(linked, 30)).toBeNull();
  });

  it("refreshes a direct feed the user excluded, without pulling FreshRSS", async () => {
    const excluded = createFeed("direct-feed", true);
    const harness = createSubject({
      settings: createSettings([excluded]),
      linkedFeedIds: new Set(["linked-feed"]),
    });

    await expect(
      harness.subject.prepare([excluded], "targeted"),
    ).resolves.toBeUndefined();
    expect(harness.syncNow).not.toHaveBeenCalled();
  });

  it.each([
    ["listed in the link records", new Set(["linked-feed"]), true],
    ["absent from the link records", new Set(["other-feed"]), false],
  ])("reports a feed %s as known linked: %#", async (_name, ids, expected) => {
    const harness = createSubject({
      settings: createSettings([]),
      linkedFeedIds: ids,
    });

    await expect(
      harness.subject.isKnownLinked(createFeed("linked-feed", true)),
    ).resolves.toBe(expected);
  });

  it("does not call an excluded feed linked when the link records are unreadable", async () => {
    const harness = createSubject({ settings: createSettings([]) });
    harness.getLinkedFeedIds.mockRejectedValue(new Error("unreadable"));

    await expect(
      harness.subject.isKnownLinked(createFeed("direct-feed", true)),
    ).resolves.toBe(false);
  });

  it("treats every unlinked feed as direct, even one excluded from refresh", async () => {
    const linked = createFeed("linked-feed");
    const direct = createFeed("direct-feed");
    const excluded = createFeed("excluded-feed", true);
    const harness = createSubject({
      settings: createSettings([linked, direct, excluded]),
      linkedFeedIds: new Set(["linked-feed"]),
    });

    await expect(harness.subject.getDirectFeeds()).resolves.toEqual([
      direct,
      excluded,
    ]);
  });
});
