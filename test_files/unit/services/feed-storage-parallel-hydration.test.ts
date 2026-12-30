import { App } from "obsidian";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FeedStorageRepository } from "../../../src/services/feed-storage-repository";
import {
  createFeedShard,
  getFeedShardPath,
} from "../../../src/services/feed-storage-shard";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type RssDashboardSettings,
} from "../../../src/types/types";

/** Feed files are read several at a time at the start (#2093). */
const FEED_COUNT = 20;

function makeFeed(index: number): Feed {
  const url = `https://example.com/${index}.xml`;
  const guid = `article-${index}`;
  return {
    title: `Feed ${index}`,
    url,
    feedId: `feed-${index}`,
    folder: "RSS",
    lastUpdated: 0,
    items: [
      {
        title: guid,
        link: `https://example.com/${guid}`,
        description: "",
        pubDate: "2026-01-01T00:00:00Z",
        guid,
        read: false,
        starred: false,
        tags: [],
        feedTitle: `Feed ${index}`,
        feedUrl: url,
        coverImage: "",
      },
    ],
  };
}

describe("reading the feed files together", () => {
  let app: App;
  let repository: FeedStorageRepository;
  let settings: RssDashboardSettings;
  const pathOf = (index: number): string =>
    getFeedShardPath(settings.storageFolder, `feed-${index}`);
  const guids = (): string[][] =>
    settings.feeds.map((feed) => feed.items.map((item) => item.guid));
  const expected = Array.from({ length: FEED_COUNT }, (_, i) => [
    `article-${i}`,
  ]);

  beforeEach(async () => {
    app = new App();
    repository = new FeedStorageRepository(app);
    settings = {
      ...structuredClone(DEFAULT_SETTINGS),
      storageMode: "vault-shards-v2",
    };
    await app.vault.createFolder(".rss-dashboard-data");
    await app.vault.createFolder(settings.storageFolder);
    await app.vault.createFolder(`${settings.storageFolder}/feeds`);
    for (let i = 0; i < FEED_COUNT; i++) {
      const feed = makeFeed(i);
      settings.feeds.push({ ...feed, items: [] });
      await app.vault.adapter.write(
        pathOf(i),
        JSON.stringify(createFeedShard(feed)),
      );
    }
  });

  /** Makes later files answer first, and counts the reads that run together. */
  function answerInReverse(): { most: () => number } {
    const read = app.vault.adapter.read.bind(app.vault.adapter);
    let running = 0;
    let most = 0;
    let started = 0;
    vi.spyOn(app.vault.adapter, "read").mockImplementation(async (path) => {
      running += 1;
      most = Math.max(most, running);
      const delay = Math.max(1, 12 - started++);
      await new Promise((resolve) => window.setTimeout(resolve, delay));
      running -= 1;
      return read(path);
    });
    return { most: () => most };
  }

  it("reads at most 8 at a time and gives every feed its own articles", async () => {
    const reads = answerInReverse();

    await repository.hydrateSettings(settings);

    expect(guids()).toEqual(expected);
    expect(reads.most()).toBe(8);
  });

  it("keeps the other feeds, and every file, when one file cannot be read", async () => {
    await app.vault.adapter.write(pathOf(3), "{ damaged");
    const read = app.vault.adapter.read.bind(app.vault.adapter);
    vi.spyOn(app.vault.adapter, "read").mockImplementation((path) =>
      path === pathOf(5) ? Promise.reject(new Error("EIO")) : read(path),
    );

    await repository.hydrateSettings(settings);
    await repository.persistSettings(settings, () => Promise.resolve(), {
      forceMetadata: true,
    });

    expect(guids()).toEqual(
      expected.map((own, i) => (i === 3 || i === 5 ? [] : own)),
    );
    vi.restoreAllMocks();
    expect(await app.vault.adapter.read(pathOf(3))).toBe("{ damaged");
    for (const i of [0, 4, 5, 6, FEED_COUNT - 1]) {
      expect(await app.vault.adapter.read(pathOf(i))).toContain(`article-${i}`);
    }
  });

  it("ends every running read before it reports a failed load", async () => {
    let running = 0;
    const stat = app.vault.adapter.stat.bind(app.vault.adapter);
    vi.spyOn(app.vault.adapter, "exists").mockRejectedValue(
      new Error("folder unavailable"),
    );
    const check = vi
      .spyOn(app.vault.adapter, "stat")
      .mockImplementation(async (path) => {
        if (path === pathOf(0)) throw new Error("no stamp");
        running += 1;
        await new Promise((resolve) => window.setTimeout(resolve, 5));
        running -= 1;
        return stat(path);
      });

    await expect(repository.hydrateSettings(settings)).rejects.toThrow(
      "folder unavailable",
    );

    expect(running).toBe(0);
    expect(check.mock.calls.length).toBeLessThanOrEqual(8);
  });
});
