import { beforeEach, describe, expect, it, vi } from "vitest";
import { ArticleDeletionService } from "../../../src/services/article-deletion-service";
import { dropDeletedArticles } from "../../../src/services/deleted-articles";
import { addToQueue, queueEntries } from "../../../src/services/playback-queue";
import type {
  RecentlyDeletedArticle,
  RecentlyDeletedStore,
} from "../../../src/services/recently-deleted-store";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type FeedItem,
  type RssDashboardSettings,
} from "../../../src/types/types";

function article(guid: string, changes: Partial<FeedItem> = {}): FeedItem {
  return {
    guid,
    title: guid,
    link: guid,
    description: "",
    pubDate: "2026-01-01T00:00:00.000Z",
    read: false,
    starred: false,
    tags: [],
    feedTitle: "Feed",
    feedUrl: "https://feed.test/rss",
    coverImage: "",
    ...changes,
  };
}

function memoryStore(): RecentlyDeletedStore & {
  kept: RecentlyDeletedArticle[];
} {
  const store = {
    kept: [] as RecentlyDeletedArticle[],
    add: async (articles: readonly RecentlyDeletedArticle[]) => {
      store.kept.push(...articles);
    },
    remove: async (keys: readonly { feedId: string; guid: string }[]) => {
      store.kept = store.kept.filter(
        (kept) =>
          !keys.some(
            ({ feedId, guid }) => feedId === kept.feedId && guid === kept.guid,
          ),
      );
    },
    removeOlderThan: async (time: number) => {
      store.kept = store.kept.filter(({ deletedAt }) => deletedAt >= time);
    },
    list: async () => [...store.kept].reverse(),
  };
  return store;
}

function setup(items: FeedItem[], feedChanges: Partial<Feed> = {}) {
  const settings: RssDashboardSettings = {
    ...structuredClone(DEFAULT_SETTINGS),
    folders: [
      {
        name: "News",
        autoTags: [{ name: "Daily" }],
        subfolders: [],
      },
    ],
    feeds: [
      {
        feedId: "feed-1",
        title: "Feed",
        url: "https://feed.test/rss",
        folder: "News",
        lastUpdated: 1,
        items,
        ...feedChanges,
      },
    ],
  };
  const options = {
    getSettings: () => settings,
    saveSettings: vi.fn(async () => {}),
    isReadOnly: vi.fn(() => false),
    keepCopy: vi.fn(),
    sendReadStates: vi.fn(),
    recentlyDeleted: memoryStore(),
  };
  const guids = () => settings.feeds[0]?.items.map(({ guid }) => guid);
  return {
    settings,
    options,
    guids,
    service: new ArticleDeletionService(options),
  };
}

describe("ArticleDeletionService (#2407)", () => {
  let one: FeedItem;
  let two: FeedItem;
  let three: FeedItem;

  beforeEach(() => {
    one = article("https://feed.test/1");
    two = article("https://feed.test/2", { read: true, starred: true });
    three = article("https://feed.test/3");
  });

  it("puts the last delete back in place, with its state", () => {
    const { service, guids, settings } = setup([one, two, three]);

    expect(service.delete([{ ...one }, { ...two }])).toBe(2);
    expect(guids()).toEqual([three.guid]);

    expect(service.undo()).toHaveLength(2);
    expect(settings.feeds[0]?.items).toEqual([one, two, three]);
    expect(service.canUndo()).toBe(false);
  });

  it("keeps only the newest delete for Undo", () => {
    const { service, guids } = setup([one, two, three]);
    service.delete([one]);
    service.delete([three]);

    service.undo();

    expect(guids()).toEqual([two.guid, three.guid]);
    expect(service.undo()).toHaveLength(0);
  });

  it("restores the queue places", () => {
    const { service, settings } = setup([one, two, three]);
    const refs = [one, two, three].map(({ guid }) => ({
      feedId: "feed-1",
      guid,
    }));
    settings.playbackQueue = addToQueue(undefined, refs, "end");

    service.delete([two]);
    expect(queueEntries(settings.playbackQueue)).toHaveLength(2);

    service.undo();
    expect(
      queueEntries(settings.playbackQueue).map(({ guid }) => guid),
    ).toEqual(refs.map(({ guid }) => guid));
  });

  it("does not put back an article a refresh or Sync already returned", () => {
    const { service, settings, guids } = setup([one, two]);
    service.delete([one]);
    settings.feeds[0]?.items.push({ ...one });

    service.undo();

    expect(guids()).toEqual([two.guid, one.guid]);
  });

  it("skips a feed that was deleted meanwhile", () => {
    const { service, settings } = setup([one]);
    service.delete([one]);
    settings.feeds = [];

    expect(service.undo()).toHaveLength(0);
  });

  it("sends only unread articles to FreshRSS as read, and back on Undo", () => {
    const { service, options } = setup([one, two]);
    const change = (read: boolean) => [
      { feedUrl: one.feedUrl, guid: one.guid, changes: { read } },
    ];

    service.delete([one, two]);
    expect(options.sendReadStates).toHaveBeenLastCalledWith(change(true));

    service.undo();
    expect(options.sendReadStates).toHaveBeenLastCalledWith(change(false));
  });

  it("finds an article that names an address its feed no longer has", () => {
    const { service, guids } = setup([one, two]);
    expect(service.delete([{ ...one, feedUrl: "https://old.test/rss" }])).toBe(
      1,
    );
    expect(guids()).toEqual([two.guid]);
  });

  it("changes nothing while storage is read-only", () => {
    const { service, options, guids } = setup([one]);
    options.isReadOnly.mockReturnValue(true);

    expect(service.delete([one])).toBe(0);
    expect(guids()).toEqual([one.guid]);
    expect(options.saveSettings).not.toHaveBeenCalled();
  });

  it("saves once for deletes made while a save runs", async () => {
    const { service, options } = setup([one, two, three]);
    let finish = (): void => {};
    options.saveSettings.mockImplementationOnce(
      () => new Promise<void>((resolve) => (finish = resolve)),
    );
    service.delete([one]);
    await vi.waitFor(() =>
      expect(options.saveSettings).toHaveBeenCalledTimes(1),
    );
    service.delete([two]);
    service.delete([three]);
    expect(options.keepCopy).toHaveBeenCalledTimes(3);
    finish();

    await vi.waitFor(() =>
      expect(options.saveSettings).toHaveBeenCalledTimes(2),
    );
  });

  it("counts what the user marked, not what a feed or folder tagged", () => {
    const tagged = (guid: string, name: string) =>
      article(guid, { tags: [{ name, color: "#111111" }] });
    const queued = article("queued");
    const items = [
      article("plain"),
      tagged("folder", "daily"),
      tagged("feed", "Work"),
      tagged("own", "Later"),
      article("starred", { starred: true }),
      article("saved", { saved: true }),
      queued,
    ];
    const { service, settings } = setup(items, { customTags: ["work"] });
    settings.playbackQueue = addToQueue(
      undefined,
      [{ feedId: "feed-1", guid: queued.guid }],
      "end",
    );

    expect(service.countKept(items)).toBe(4);
    expect(service.countKept(items.slice(0, 3))).toBe(0);
  });

  it("does not count the default tag of a podcast feed", () => {
    const episode = article("episode", { tags: [{ name: "Podcast" }] });
    const { service } = setup([episode], { mediaType: "podcast" });
    expect(service.countKept([episode])).toBe(0);
  });

  describe("recently deleted", () => {
    const titles = async (service: ArticleDeletionService) =>
      (await service.listRecentlyDeleted()).map(({ item }) => item.title);

    it("restores one article from an earlier delete, with its state", async () => {
      const { service, guids, settings, options } = setup([one, two, three]);
      service.delete([two]);
      service.delete([three]);
      const list = await service.listRecentlyDeleted();
      expect(list.map(({ guid }) => guid)).toEqual([three.guid, two.guid]);
      expect(list[1]?.feedTitle).toBe("Feed");

      expect(list[1] && service.restore(list[1])).toBe(true);
      expect(guids()).toEqual([one.guid, two.guid]);
      expect(settings.feeds[0]?.items[1]?.starred).toBe(true);
      expect(await titles(service)).toEqual([three.title]);
      expect(options.keepCopy).toHaveBeenCalledTimes(3);

      // The next save takes out what the record still calls deleted.
      dropDeletedArticles(settings);
      expect(guids()).toEqual([one.guid, two.guid]);
    });

    it("puts the article back in its place by date", async () => {
      const newest = article("n", { pubDate: "2026-03-01T00:00:00.000Z" });
      const middle = article("m", { pubDate: "2026-02-01T00:00:00.000Z" });
      const { service, guids } = setup([newest, middle, one]);
      service.delete([middle]);
      const [deleted] = await service.listRecentlyDeleted();
      if (deleted) service.restore(deleted);
      expect(guids()).toEqual(["n", "m", one.guid]);
    });

    it("leaves the list when Undo brings an article back", async () => {
      const { service } = setup([one, two]);
      service.delete([one]);
      service.undo();
      expect(await titles(service)).toEqual([]);
    });

    it("forgets an article after 30 days, which stays deleted", async () => {
      vi.useFakeTimers();
      try {
        const { service, guids, settings } = setup([one, two]);
        service.delete([one]);
        vi.setSystemTime(Date.now() + 29 * 86_400_000);
        expect(await titles(service)).toEqual([one.title]);
        vi.setSystemTime(Date.now() + 2 * 86_400_000);
        expect(await titles(service)).toEqual([]);

        // The feed still lists it, so a refresh stores it again.
        settings.feeds[0]?.items.push(article(one.guid));
        dropDeletedArticles(settings);
        expect(guids()).toEqual([two.guid]);
      } finally {
        vi.useRealTimers();
      }
    });

    it("cannot restore into a feed that is gone", async () => {
      const { service, settings } = setup([one]);
      service.delete([one]);
      settings.feeds = [];
      const [deleted] = await service.listRecentlyDeleted();
      expect(deleted && service.hasFeedOf(deleted)).toBe(false);
      expect(deleted && service.restore(deleted)).toBe(false);
    });

    it("still deletes when the device cannot keep the article", async () => {
      const { service, options, guids } = setup([one, two]);
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      options.recentlyDeleted.add = () => Promise.reject(new Error("full"));
      expect(service.delete([one])).toBe(1);
      expect(guids()).toEqual([two.guid]);
      await vi.waitFor(() => expect(logged).toHaveBeenCalled());
      logged.mockRestore();
    });
  });
});
