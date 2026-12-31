import { App } from "obsidian";
import { describe, expect, it, vi } from "vitest";
import { FeedStorageRepository } from "../../../src/services/feed-storage-repository";
import { getFeedShardPath } from "../../../src/services/feed-storage-shard";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type RssDashboardSettings,
} from "../../../src/types/types";

/**
 * Saves can overlap. A save that started before a feed was added must not
 * treat that feed, saved by a later save, as a removed one (#2418).
 */
function makeFeed(id: string): Feed {
  const url = `https://example.com/${id}.xml`;
  return {
    title: id,
    url,
    feedId: id,
    folder: "RSS",
    lastUpdated: 0,
    items: [
      {
        title: `${id}-1`,
        link: `https://example.com/${id}/1`,
        description: "",
        pubDate: "2026-01-01T00:00:00Z",
        guid: `${id}-1`,
        read: false,
        starred: false,
        tags: [],
        feedTitle: id,
        feedUrl: url,
        coverImage: "",
      },
    ],
  };
}

describe("a feed added while a save runs", () => {
  it("keeps its file and its stars, also after a restart", async () => {
    const app = new App();
    const repository = new FeedStorageRepository(app);
    const settings: RssDashboardSettings = {
      ...structuredClone(DEFAULT_SETTINGS),
      storageMode: "vault-shards-v2",
      feeds: ["a", "b"].map(makeFeed),
    };
    let data: unknown;
    const save = () =>
      repository.persistSettings(settings, (saved) => {
        data = structuredClone(saved);
        return Promise.resolve();
      });
    await save();

    // The first save stops while it writes a changed feed file.
    let release = (): void => {};
    let reached = (): void => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const writing = new Promise<void>((resolve) => (reached = resolve));
    const write = app.vault.adapter.write.bind(app.vault.adapter);
    let isHeld = false;
    vi.spyOn(app.vault.adapter, "write").mockImplementation(
      async (path, text) => {
        if (!isHeld && path.endsWith("/b.json")) {
          isHeld = true;
          reached();
          await gate;
        }
        return write(path, text);
      },
    );
    settings.feeds[1].items[0].title = "Changed";
    const first = save();
    await writing;

    const added = makeFeed("c");
    added.items[0].starred = true;
    // Listed first: the second save writes it, then waits for the held file.
    settings.feeds.unshift(added);
    const second = save();
    const addedPath = getFeedShardPath(settings.storageFolder, "c");
    await vi.waitFor(async () => {
      expect(await app.vault.adapter.exists(addedPath)).toBe(true);
    });
    release();
    const result = await first;
    await second;

    expect(result.shardDeleteCount).toBe(0);
    expect(
      await app.vault.adapter.exists(
        getFeedShardPath(settings.storageFolder, "c"),
      ),
    ).toBe(true);

    const restarted = structuredClone(data) as RssDashboardSettings;
    for (const feed of restarted.feeds) feed.items = [];
    await new FeedStorageRepository(app).hydrateSettings(restarted);
    expect(
      restarted.feeds.find((feed) => feed.feedId === "c")?.items[0],
    ).toMatchObject({ guid: "c-1", starred: true });
  });
});
