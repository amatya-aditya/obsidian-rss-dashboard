import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../../src/types/types";
import { buildReadOnlySettingsSnapshot } from "../../../src/utils/storage-cutoff-snapshot";

describe("read-only storage cutoff snapshot", () => {
  it("keeps last-saved preferences and overlays current read and playback state", () => {
    const lastSaved = structuredClone(DEFAULT_SETTINGS);
    lastSaved.storageMode = "vault-shards";
    lastSaved.refreshInterval = 20;
    lastSaved.feeds = [
      {
        title: "Saved feed title",
        url: "https://example.com/feed.xml",
        folder: "Saved folder",
        lastUpdated: 0,
        items: [
          {
            title: "Saved article",
            guid: "article-1",
            link: "https://example.com/article",
            read: false,
            starred: false,
            feedTitle: "Saved feed title",
            feedUrl: "https://example.com/feed.xml",
            description: "Saved source content",
            pubDate: "2026-01-01",
            coverImage: "",
          },
        ],
      },
    ];
    const current = structuredClone(lastSaved);
    current.refreshInterval = 90;
    current.feeds[0].items[0].read = true;
    current.feeds[0].items[0].playbackProgress = {
      position: 45,
      duration: 120,
      lastUpdated: 45,
    };
    current.feeds[0].items[0].description = "Unsaved temporary content";

    const snapshot = buildReadOnlySettingsSnapshot(lastSaved, current);

    expect(snapshot.refreshInterval).toBe(20);
    expect(snapshot.feeds[0].items[0]).toMatchObject({
      read: true,
      playbackProgress: { position: 45, duration: 120 },
      description: "Saved source content",
    });
    expect(lastSaved.refreshInterval).toBe(20);
  });

  it("drops temporary playback progress when the current session cleared it", () => {
    const lastSaved = structuredClone(DEFAULT_SETTINGS);
    lastSaved.feeds = [
      {
        title: "Feed",
        url: "https://example.com/feed.xml",
        folder: "",
        lastUpdated: 0,
        items: [
          {
            title: "Article",
            guid: "article-1",
            link: "https://example.com/article",
            read: true,
            starred: false,
            feedTitle: "Feed",
            feedUrl: "https://example.com/feed.xml",
            description: "",
            pubDate: "2026-01-01",
            coverImage: "",
            playbackProgress: { position: 15, duration: 120, lastUpdated: 15 },
          },
        ],
      },
    ];
    const current = structuredClone(lastSaved);
    delete current.feeds[0].items[0].playbackProgress;

    const snapshot = buildReadOnlySettingsSnapshot(lastSaved, current);

    expect(snapshot.feeds[0].items[0].playbackProgress).toBeUndefined();
  });
});
