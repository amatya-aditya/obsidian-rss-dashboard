import { describe, expect, it } from "vitest";
import type {
  DeletedArticles,
  Feed,
  FeedItem,
  PlaybackQueue,
} from "../../../src/types/types";
import {
  deleteArticles,
  dropDeletedArticles,
  hasNewerDeletedArticles,
  mergeDeletedArticles,
  noteListedArticles,
  restoreArticles,
  restoreHeldArticles,
  withoutDeletedArticles,
} from "../../../src/services/deleted-articles";
import { applyFeedRetentionLimits } from "../../../src/services/feed-parser/feed-retention";
import { addToQueue } from "../../../src/services/playback-queue";

const DAY = 24 * 60 * 60 * 1000;
const NOW = 1_798_000_000_000;

function article(name: string, extra: Partial<FeedItem> = {}): FeedItem {
  return {
    guid: `https://example.com/${name}`,
    link: `https://example.com/${name}`,
    title: name,
    pubDate: new Date(NOW).toISOString(),
    read: false,
    starred: false,
    tags: [],
    ...extra,
  } as unknown as FeedItem;
}

function feedOf(items: FeedItem[], extra: Partial<Feed> = {}): Feed {
  return {
    feedId: "feed-1",
    title: "Example",
    url: "https://example.com/feed.xml",
    folder: "News",
    items,
    lastUpdated: NOW,
    ...extra,
  } as Feed;
}

function settingsOf(
  feeds: Feed[],
  deletedArticles?: DeletedArticles,
): {
  feeds: Feed[];
  deletedArticles?: DeletedArticles;
  feedRemovals?: unknown;
  playbackQueue?: PlaybackQueue;
} {
  return { feeds, ...(deletedArticles && { deletedArticles }) };
}

const titles = (feed: Feed) => feed.items.map((item) => item.title);

describe("the record of deleted articles", () => {
  it("takes a deleted article out of its feed and leaves the others", () => {
    const [first, second] = [article("a"), article("b")];
    const feed = feedOf([first, second]);
    const record = deleteArticles(undefined, [{ feed, item: first }], NOW);

    expect(withoutDeletedArticles(record, feed, feed.items)).toEqual([second]);
  });

  it("deletes only in the named feed when two feeds carry the same article", () => {
    const feed = feedOf([article("a")]);
    const other = feedOf([article("a")], { feedId: "feed-2" });
    const settings = settingsOf(
      [feed, other],
      deleteArticles(undefined, [{ feed, item: feed.items[0] }], NOW),
    );

    expect(dropDeletedArticles(settings)).toBe(true);
    expect(settings.feeds.map((entry) => entry.items.length)).toEqual([0, 1]);
  });

  it("knows an article whose id is relative to the feed by its full address", () => {
    const feed = feedOf([]);
    const record = deleteArticles(
      undefined,
      [{ feed, item: { guid: "/a", link: "" } }],
      NOW,
    );

    expect(withoutDeletedArticles(record, feed, [article("a")])).toEqual([]);
  });

  it("holds no address or title, and about 8 characters for each article of a batch", () => {
    const items = Array.from({ length: 1000 }, (_, index) =>
      article(`story-${index}`),
    );
    const feed = feedOf(items);
    const text = JSON.stringify(
      deleteArticles(
        undefined,
        items.map((item) => ({ feed, item })),
        NOW,
      ),
    );

    expect(text).not.toContain("example.com");
    expect(text).not.toContain("story");
    expect(text.length).toBeLessThan(8_100);
    expect(
      withoutDeletedArticles(JSON.parse(text), feed, [
        ...items,
        article("other"),
      ]),
    ).toHaveLength(1);
  });

  it("brings an article back when it is restored, also with a clock that is behind", () => {
    const feed = feedOf([article("a")]);
    const refs = [{ feed, item: feed.items[0] }];
    const deleted = deleteArticles(undefined, refs, NOW);
    const restored = restoreArticles(deleted, refs, NOW - DAY);

    expect(withoutDeletedArticles(restored, feed, feed.items)).toHaveLength(1);
    expect(
      withoutDeletedArticles(
        deleteArticles(restored, refs, NOW - 2 * DAY),
        feed,
        feed.items,
      ),
    ).toHaveLength(0);
  });

  it("reaches the same record on both devices, whichever side joins the other", () => {
    const feed = feedOf([article("a"), article("b")]);
    const [a, b] = feed.items.map((item) => ({ feed, item }));
    const here = deleteArticles(undefined, [a], NOW);
    const there = restoreArticles(
      deleteArticles(undefined, [a, b], NOW - DAY),
      [a],
      NOW - DAY / 2,
    );
    const joined = mergeDeletedArticles(here, there, NOW);

    expect(joined).toEqual(mergeDeletedArticles(there, here, NOW));
    expect(withoutDeletedArticles(joined, feed, feed.items)).toEqual([]);
    expect(hasNewerDeletedArticles(joined, there, NOW)).toBe(true);
    expect(hasNewerDeletedArticles(there, joined, NOW)).toBe(false);
  });

  it("does not write back an entry that is old enough for another device to have dropped", () => {
    const feed = feedOf([article("a")]);
    const record = deleteArticles(
      undefined,
      [{ feed, item: feed.items[0] }],
      NOW - 121 * DAY,
    );

    expect(hasNewerDeletedArticles(record, undefined, NOW)).toBe(false);
  });

  it.each([
    ["text", "broken"],
    ["a list", []],
    ["wrong values", { deleted: { "feed-1": { soon: "abcdefgh", 5: 7 } } }],
    ["a cut hash", { deleted: { "feed-1": { 5: "abc" } } }],
  ])("ignores a damaged record: %s", (_name, damaged) => {
    const feed = feedOf([article("a")]);

    expect(withoutDeletedArticles(damaged, feed, feed.items)).toBe(feed.items);
    expect(mergeDeletedArticles(damaged, undefined, NOW)).toBeUndefined();
  });
});

describe("how long an article stays deleted", () => {
  const key = "https://example.com/a";

  function deletedAt(time: number) {
    const feed = feedOf([article("a")]);
    return settingsOf(
      [feed],
      deleteArticles(undefined, [{ feed, item: feed.items[0] }], time),
    );
  }

  function isStillDeleted(settings: ReturnType<typeof deletedAt>): boolean {
    const [feed] = settings.feeds;
    return (
      withoutDeletedArticles(settings.deletedArticles, feed, [article("a")])
        .length === 0
    );
  }

  it("stays for as long as the feed lists the article, over any number of years", () => {
    const settings = deletedAt(NOW);
    for (let days = 7; days < 1000; days += 7) {
      noteListedArticles(
        settings,
        settings.feeds[0],
        new Set([key]),
        NOW + days * DAY,
      );
      settings.deletedArticles = mergeDeletedArticles(
        settings.deletedArticles,
        undefined,
        NOW + days * DAY,
      );
    }

    expect(isStillDeleted(settings)).toBe(true);
  });

  it("stays for at least 90 days after the feed stopped listing it, then goes", () => {
    const settings = deletedAt(NOW);
    const [feed] = settings.feeds;
    const lastListed = NOW + 29 * DAY;
    noteListedArticles(settings, feed, new Set([key]), lastListed);

    noteListedArticles(settings, feed, new Set(), lastListed + 90 * DAY);
    expect(isStillDeleted(settings)).toBe(true);

    noteListedArticles(settings, feed, new Set(), lastListed + 121 * DAY);
    expect(settings.deletedArticles).toBeUndefined();
  });

  it("leaves the settings alone at a refresh soon after the delete", () => {
    const settings = deletedAt(NOW);
    const before = settings.deletedArticles;
    noteListedArticles(
      settings,
      settings.feeds[0],
      new Set([key]),
      NOW + 29 * DAY,
    );

    expect(settings.deletedArticles).toBe(before);
  });

  it("keeps the entry of a feed that is not refreshed", () => {
    const settings = deletedAt(NOW);
    const joined = mergeDeletedArticles(
      settings.deletedArticles,
      undefined,
      NOW + 300 * DAY,
    );

    expect(joined).toEqual(settings.deletedArticles);
  });
});

describe("deleted articles in the settings", () => {
  it("takes a deleted article out of the queue as well", () => {
    const feed = feedOf([article("a"), article("b")]);
    const settings = settingsOf([feed]);
    settings.playbackQueue = addToQueue(
      undefined,
      feed.items.map(({ guid }) => ({ feedId: "feed-1", guid })),
      "end",
    );
    settings.deletedArticles = deleteArticles(undefined, [
      { feed, item: feed.items[0] },
    ]);

    dropDeletedArticles(settings);

    expect(settings.playbackQueue?.entries).toEqual([
      { feedId: "feed-1", guid: "https://example.com/b" },
    ]);
  });

  it("forgets the articles of a feed the user deleted", () => {
    const feed = feedOf([article("a")]);
    const settings = settingsOf(
      [],
      deleteArticles(undefined, [{ feed, item: feed.items[0] }], NOW),
    );
    settings.feedRemovals = { deleted: { "feed-1": NOW }, restored: {} };

    dropDeletedArticles(settings);

    expect(settings.deletedArticles).toBeUndefined();
  });

  it("brings back what a restored backup holds and nothing else", () => {
    const feed = feedOf([article("a"), article("b")]);
    const settings = settingsOf(
      [feedOf([article("a")])],
      deleteArticles(
        undefined,
        feed.items.map((item) => ({ feed, item })),
        NOW,
      ),
    );

    restoreHeldArticles(settings);

    expect(
      withoutDeletedArticles(settings.deletedArticles, feed, feed.items).map(
        ({ title }) => title,
      ),
    ).toEqual(["a"]);
  });
});

describe("deleted articles and the article limit", () => {
  it("does not let an older article in when a listed one is deleted", () => {
    const items = ["new", "middle", "old"].map((name, index) =>
      article(name, {
        pubDate: new Date(NOW - index * DAY).toISOString(),
      }),
    );
    const feed = feedOf(items, { maxItemsLimit: 2 });
    const deletedArticles = deleteArticles(
      undefined,
      [{ feed, item: items[0] }],
      NOW,
    );

    expect(
      titles(
        applyFeedRetentionLimits(feed, {
          nowMs: NOW,
          protections: { deletedArticles },
        }),
      ),
    ).toEqual(["middle"]);
  });

  it("takes out a deleted article that another device starred meanwhile", () => {
    const feed = feedOf([article("a", { starred: true })]);
    const deletedArticles = deleteArticles(
      undefined,
      [{ feed, item: feed.items[0] }],
      NOW,
    );

    expect(
      applyFeedRetentionLimits(feed, { protections: { deletedArticles } })
        .items,
    ).toEqual([]);
  });
});
