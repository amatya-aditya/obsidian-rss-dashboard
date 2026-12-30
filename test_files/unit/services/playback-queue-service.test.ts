import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  canAutoQueue,
  PlaybackQueueService,
  queuedMediaKind,
} from "../../../src/services/playback-queue-service";
import {
  DEFAULT_SETTINGS,
  type FeedItem,
  type KeywordFilterRule,
  type RssDashboardSettings,
} from "../../../src/types/types";
import { addToQueue } from "../../../src/services/playback-queue";
import { queueFeed, queueItem } from "./playback-queue-fixtures";

const FEED = "https://show.example/feed";

describe("PlaybackQueueService", () => {
  let settings: RssDashboardSettings;
  let readOnly: boolean;
  const setRead = vi.fn((item: FeedItem, read: boolean) => {
    item.read = read;
  });
  const setPosition = vi.fn();
  let queue: PlaybackQueueService;
  const [a, b, c] = ["a", "b", "c"].map((guid) =>
    queueItem({ guid, feedUrl: FEED }),
  ) as [FeedItem, FeedItem, FeedItem];
  const order = () => queue.items().map(({ item }) => item.guid);

  beforeEach(() => {
    vi.clearAllMocks();
    for (const item of [a, b, c]) {
      item.read = false;
      delete item.playbackProgress;
    }
    readOnly = false;
    settings = {
      feeds: [queueFeed(FEED, [a, b, c])],
    } as unknown as RssDashboardSettings;
    queue = new PlaybackQueueService({
      getSettings: () => settings,
      saveSettings: () => Promise.resolve(),
      setRead,
      setPosition,
      isReadOnly: () => readOnly,
    });
  });

  it("adds to the end or the top, and moves an item that is queued", () => {
    queue.add(a, "end");
    queue.add(b, "end");
    queue.add(c, "next");
    expect(order()).toEqual(["c", "a", "b"]);
    queue.add(c, "end");
    expect(order()).toEqual(["a", "b", "c"]);
  });

  it("takes podcasts and videos, and nothing else", () => {
    expect(queuedMediaKind(a)).toBe("podcast");
    const article = queueItem({
      guid: "x",
      feedUrl: FEED,
      mediaType: "article",
      audioUrl: undefined,
      enclosure: undefined,
    });
    expect(queuedMediaKind(article)).toBeNull();
    expect(queue.add(article, "end")).toBeNull();
  });

  describe("adding all", () => {
    beforeEach(() => {
      settings.keywordRules = structuredClone(DEFAULT_SETTINGS.keywordRules);
    });

    it("adds what is not finished or queued, in the given order, and undoes it", () => {
      b.playbackProgress = { position: 100, duration: 100, lastUpdated: 1 };
      queue.add(c, "end");
      expect(queue.addable([a, b, c])).toEqual([a]);
      const change = queue.addAll([a, b, c]);
      expect(order()).toEqual(["c", "a"]);
      expect(queue.addAll([a, b, c])).toBeNull();
      change?.undo();
      expect(order()).toEqual(["c"]);
      queue.addAll([a, b, c], true);
      expect(order()).toEqual(["c", "a", "b"]);
    });

    it("adds nothing in a read-only vault", () => {
      readOnly = true;
      expect(queue.addAll([a, b, c])).toBeNull();
      expect(order()).toEqual([]);
    });

    it("lists the podcasts and videos of several feeds, the oldest first", () => {
      const other = "https://other.example/feed";
      const at = (guid: string, day: string, overrides = {}) =>
        queueItem({
          guid,
          feedUrl: FEED,
          pubDate: `2026-03-${day}T00:00:00Z`,
          ...overrides,
        });
      const article = { mediaType: "article", audioUrl: undefined } as const;
      const feeds = [
        queueFeed(FEED, [at("new", "09"), at("old", "01")]),
        queueFeed(other, [
          at("middle", "05", { feedUrl: other }),
          at("text", "04", { ...article, enclosure: undefined }),
        ]),
      ];
      expect(queue.mediaIn(feeds).map(({ guid }) => guid)).toEqual([
        "old",
        "middle",
        "new",
      ]);
    });
  });

  describe("automatic adding", () => {
    const SINCE = Date.parse("2026-03-01T00:00:00Z");
    const episode = (guid: string, overrides: Partial<FeedItem> = {}) =>
      queueItem({
        guid,
        feedUrl: FEED,
        pubDate: "2026-03-02T00:00:00Z",
        read: false,
        ...overrides,
      });

    function arrive(...items: FeedItem[]): number {
      const feed = settings.feeds[0];
      feed.items = [...feed.items, ...items];
      return queue.autoAdd(items);
    }

    beforeEach(() => {
      settings.keywordRules = structuredClone(DEFAULT_SETTINGS.keywordRules);
      settings.feeds[0].autoQueue = { position: "end", since: SINCE };
    });

    it("adds what the refresh found, and redraws once", () => {
      const listener = vi.fn();
      queue.subscribe(listener);
      expect(arrive(episode("new"))).toBe(1);
      expect(order()).toEqual(["new"]);
      expect(listener).toHaveBeenCalledTimes(1);
    });

    it("adds nothing for a feed that is not set to", () => {
      delete settings.feeds[0].autoQueue;
      expect(arrive(episode("new"))).toBe(0);
      expect(settings.playbackQueue).toBeUndefined();
    });

    it("leaves out episodes from before it was turned on", () => {
      const old = episode("old", { pubDate: "2026-02-28T00:00:00Z" });
      const undatedOld = episode("undated-old", {
        pubDate: "",
        firstSeenMs: SINCE - 1,
      });
      const undatedNew = episode("undated-new", {
        pubDate: "",
        firstSeenMs: SINCE + 1,
      });
      expect(arrive(old, undatedOld, undatedNew)).toBe(1);
      expect(order()).toEqual(["undated-new"]);
    });

    it("leaves out read and played episodes, and plain articles", () => {
      const read = episode("read", { read: true });
      const played = episode("played", {
        playbackProgress: { position: 600, duration: 600, lastUpdated: 1 },
      } as Partial<FeedItem>);
      const article = episode("article", {
        mediaType: "article",
        audioUrl: undefined,
        enclosure: undefined,
      });
      expect(arrive(read, played, article)).toBe(0);
    });

    it("leaves out episodes that a keyword rule hides", () => {
      settings.keywordRules.rules = [
        {
          id: "r",
          type: "exclude",
          keyword: "Trailer",
          matchMode: "partial",
          applyToTitle: true,
          enabled: true,
        } as unknown as KeywordFilterRule,
      ];
      expect(arrive(episode("t", { title: "Trailer" }), episode("full"))).toBe(
        1,
      );
      expect(order()).toEqual(["full"]);
    });

    it("changes nothing while the storage is read-only", () => {
      readOnly = true;
      expect(arrive(episode("new"))).toBe(0);
    });

    it("is offered for feeds with something to play", () => {
      const article = queueItem({
        mediaType: "article",
        audioUrl: undefined,
        enclosure: undefined,
      });
      expect(canAutoQueue(queueFeed(FEED, [a]))).toBe(true);
      expect(canAutoQueue(queueFeed(FEED, [article]))).toBe(false);
      expect(
        canAutoQueue({ ...queueFeed(FEED, []), mediaType: "podcast" }),
      ).toBe(true);
    });
  });

  it("puts the exact order back on Undo", () => {
    for (const item of [a, b, c]) queue.add(item, "end");
    queue.reorder([c, b, a])?.undo();
    expect(order()).toEqual(["a", "b", "c"]);
    queue.remove([b])?.undo();
    expect(order()).toEqual(["a", "b", "c"]);
    const change = queue.clear();
    expect(order()).toEqual([]);
    change?.undo();
    expect(order()).toEqual(["a", "b", "c"]);
  });

  it("takes an added item out again on Undo, and keeps what came later", () => {
    queue.add(a, "end");
    const change = queue.add(b, "next");
    queue.add(c, "end");
    change?.undo();
    expect(order()).toEqual(["a", "c"]);
    queue.add(a, "end")?.undo();
    expect(order()).toEqual(["a", "c"]);
  });

  it("marks a finished item as read, and Undo takes both back", () => {
    queue.add(a, "end");
    const change = queue.finish(a);
    expect(order()).toEqual([]);
    expect(a.read).toBe(true);
    change?.undo();
    expect(order()).toEqual(["a"]);
    expect(a.read).toBe(false);
  });

  it("leaves an item that was already read alone", () => {
    a.read = true;
    queue.add(a, "end");
    queue.finish(a)?.undo();
    expect(setRead).not.toHaveBeenCalled();
  });

  it("plays an item again from its start after it was played to the end", () => {
    a.playbackProgress = { position: 599, duration: 600, lastUpdated: 1 };
    queue.add(a, "end");
    expect(setPosition).toHaveBeenCalledWith(a, 0, 600);
  });

  it("returns to the interrupted item after one that is not in the queue", () => {
    for (const item of [a, b]) queue.add(item, "end");
    const player = {};
    queue.notePlayer(player, b);
    queue.notePlayer(player, c);
    expect(queue.upNext(c).map(({ item }) => item.guid)).toEqual(["b", "a"]);
  });

  it("does not list an item that has no article here, but counts it", () => {
    queue.add(a, "end");
    queue.add(b, "end");
    settings.feeds = [queueFeed(FEED, [b])];
    expect(order()).toEqual(["b"]);
    expect(queue.missingCount()).toBe(1);
    expect(queue.unavailableCount()).toBe(0);
    expect(queue.removeUnavailable()).toBeNull();
    expect(queue.missingCount()).toBe(1);
  });

  it("removes only the items whose feed is gone, and can undo it (#2398)", () => {
    queue.add(a, "end");
    queue.add(b, "end");
    const listed = queueFeed(FEED, [b]);
    settings.feeds = [listed];
    settings.playbackQueue = addToQueue(
      settings.playbackQueue,
      [{ feedId: "gone", guid: "x" }],
      "next",
    );
    expect([queue.unavailableCount(), queue.missingCount()]).toEqual([1, 1]);

    const change = queue.removeUnavailable();
    expect([queue.unavailableCount(), queue.missingCount()]).toEqual([0, 1]);
    expect(order()).toEqual(["b"]);

    change?.undo();
    expect(queue.unavailableCount()).toBe(1);

    readOnly = true;
    expect(queue.removeUnavailable()).toBeNull();
  });

  it("changes nothing while storage is read-only", () => {
    queue.add(a, "end");
    readOnly = true;
    expect(queue.add(b, "end")).toBeNull();
    expect(queue.remove([a])).toBeNull();
    expect(queue.finish(a)).toBeNull();
    expect(order()).toEqual(["a"]);
  });

  it("tells listeners when a player takes another item, and only then", () => {
    const listener = vi.fn();
    queue.subscribe(listener);
    const player = {};
    queue.notePlayer(player, a);
    queue.notePlayer(player, a);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("hands a start request to the item it was made for, once", () => {
    queue.requestStart(a);
    expect(queue.takeStartRequest(a)).toBe(true);
    expect(queue.takeStartRequest(a)).toBe(false);
    queue.requestStart(a);
    expect(queue.takeStartRequest(b)).toBe(false);
    expect(queue.takeStartRequest(a)).toBe(false);
  });
});
