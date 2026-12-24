/**
 * #2230: Obsidian Sync Standard skips files over 5 MB and says so only in its
 * own log, so the plugin names the feeds whose file is over that limit.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "obsidian";
import { FeedStorageRepository } from "../../../src/services/feed-storage-repository";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type RssDashboardSettings,
} from "../../../src/types/types";

const LIMIT = 5 * 1024 * 1024;
const saveData = () => Promise.resolve();

function feedWithText(feedId: string, title: string, text: string): Feed {
  const url = `https://example.com/${feedId}.xml`;
  return {
    title,
    url,
    folder: "",
    feedId,
    lastUpdated: 0,
    items: [
      {
        title: "Episode",
        link: `https://example.com/${feedId}/1`,
        description: text,
        pubDate: "2026-01-01T00:00:00Z",
        guid: `${feedId}-1`,
        read: false,
        starred: false,
        tags: [],
        feedTitle: title,
        feedUrl: url,
        coverImage: "",
      },
    ],
  };
}

function settingsFor(
  feeds: Feed[],
  storageFolder = "RSS Data/Feeds",
): RssDashboardSettings {
  const settings = JSON.parse(
    JSON.stringify(DEFAULT_SETTINGS),
  ) as RssDashboardSettings;
  settings.storageMode = "vault-shards-v2";
  settings.storageFolder = storageFolder;
  settings.metadataStorageFolder = "RSS Data";
  settings.feeds = feeds;
  return settings;
}

describe("feed files over the Obsidian Sync Standard limit", () => {
  let app: App;
  let repository: FeedStorageRepository;
  let log: import("vitest").MockInstance;

  /** The messages the Notice stub logged, oldest first. */
  const notices = () =>
    log.mock.calls
      .filter((call) => call[0] === "[Stub Notice]")
      .map((call) => String(call[1]));

  beforeEach(() => {
    app = App.createMock();
    repository = new FeedStorageRepository(app);
    log = vi.spyOn(console, "debug").mockImplementation(() => undefined);
  });

  afterEach(() => {
    log.mockRestore();
  });

  it("names the feed in a notice when its file grows over the limit, once", async () => {
    const small = feedWithText("small", "Small feed", "x");
    const podcast = feedWithText("podcast", "The Changelog", "x");
    const settings = settingsFor([small, podcast]);
    await repository.persistSettings(settings, saveData);
    expect(notices()).toEqual([]);
    expect(repository.getLargeShardBytes(podcast)).toBeNull();

    podcast.items[0].description = "x".repeat(LIMIT);
    await repository.persistSettings(settings, saveData);

    expect(notices()).toHaveLength(1);
    expect(notices()[0]).toContain('"The Changelog" (5.0 MB)');
    expect(notices()[0]).not.toContain("Small feed");
    expect(repository.getLargeShardBytes(podcast)).toBeGreaterThan(LIMIT);
    expect(repository.getLargeShardBytes(small)).toBeNull();

    podcast.items[0].description = "y".repeat(LIMIT);
    await repository.persistSettings(settings, saveData);
    expect(notices()).toHaveLength(1);
  });

  it("names every feed one save takes over the limit in a single notice", async () => {
    const settings = settingsFor([
      feedWithText("one", "First podcast", "x".repeat(LIMIT)),
      feedWithText("two", "Second podcast", "x".repeat(LIMIT)),
    ]);
    await repository.persistSettings(settings, saveData);

    expect(notices()).toHaveLength(1);
    expect(notices()[0]).toContain("First podcast");
    expect(notices()[0]).toContain("Second podcast");
  });

  it("still names a feed over the limit when a later feed cannot be written", async () => {
    const settings = settingsFor([
      feedWithText("podcast", "Podcast", "x".repeat(LIMIT)),
      feedWithText("broken", "Broken", "x"),
    ]);
    const adapter = app.vault.adapter;
    const write = adapter.write.bind(adapter);
    vi.spyOn(adapter, "write").mockImplementation((path, data) =>
      path.endsWith("broken.json")
        ? Promise.reject(new Error("disk full"))
        : write(path, data),
    );

    await expect(
      repository.persistSettings(settings, saveData),
    ).rejects.toThrow();
    expect(notices()).toHaveLength(1);
    expect(notices()[0]).toContain("Podcast");
  });

  it("names a deleted feed again when it comes back with a large file", async () => {
    const feed = feedWithText("podcast", "Podcast", "x".repeat(LIMIT));
    await repository.persistSettings(settingsFor([feed]), saveData);
    await repository.persistSettings(settingsFor([]), saveData);
    await repository.persistSettings(settingsFor([feed]), saveData);
    expect(notices()).toHaveLength(2);
  });

  it("counts bytes, so text with multi-byte characters reaches the limit sooner", async () => {
    const feed = feedWithText("kana", "Kana", "あ".repeat(LIMIT / 3));
    await repository.persistSettings(settingsFor([feed]), saveData);
    expect(repository.getLargeShardBytes(feed)).toBeGreaterThan(LIMIT);
  });

  it("clears the warning when the file is small enough again", async () => {
    const feed = feedWithText("podcast", "Podcast", "x".repeat(LIMIT));
    const settings = settingsFor([feed]);
    await repository.persistSettings(settings, saveData);

    feed.items[0].description = "short";
    await repository.persistSettings(settings, saveData);
    expect(repository.getLargeShardBytes(feed)).toBeNull();
  });

  it("marks a large file again after a restart, without another notice", async () => {
    const feed = feedWithText("podcast", "Podcast", "x".repeat(LIMIT));
    await repository.persistSettings(settingsFor([feed]), saveData);
    log.mockClear();

    const restarted = new FeedStorageRepository(app);
    const settings = settingsFor([{ ...feed, items: [] }]);
    await restarted.hydrateSettings(settings);

    expect(restarted.getLargeShardBytes(settings.feeds[0])).toBeGreaterThan(
      LIMIT,
    );
    expect(notices()).toEqual([]);
  });

  it("stays quiet while the storage folder is hidden, and warns once it moves to a visible folder", async () => {
    const feed = feedWithText("podcast", "Podcast", "x".repeat(LIMIT));
    const settings = settingsFor([feed], ".rss-dashboard-data/feeds");
    await repository.persistSettings(settings, saveData);
    expect(notices()).toEqual([]);
    expect(repository.getLargeShardBytes(feed)).toBeNull();

    settings.storageFolder = "RSS Data/Feeds";
    await repository.persistSettings(settings, saveData);
    expect(notices()).toHaveLength(1);
    expect(repository.getLargeShardBytes(feed)).toBeGreaterThan(LIMIT);
  });
});
