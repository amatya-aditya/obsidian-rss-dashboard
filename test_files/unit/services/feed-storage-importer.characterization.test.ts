import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { App } from "obsidian";
import {
  migrateDeprecatedVaultToV2,
  MigrationBlockedError,
  type DeprecatedVaultSnapshot,
  type StartupRecordWriter,
  type V2MigrationDestination,
  type V2MigrationWriter,
} from "../../../src/services/feed-storage-importer";
import { FeedStorageRepository } from "../../../src/services/feed-storage-repository";
import {
  type ArticleUserState,
  DEFAULT_SETTINGS,
  type Feed,
  type FeedItem,
  type RssDashboardSettings,
} from "../../../src/types/types";

const destination: V2MigrationDestination = {
  metadataFolder: "RSS Dashboard/Data",
  storageFolder: "RSS Dashboard/Data/feeds",
};

const STORAGE_CUTOFF_FIXTURES = join(
  process.cwd(),
  "test_files",
  "fixtures",
  "storage-cutoff",
);

function capturedSnapshot(
  mode: "legacy-json" | "vault-shards",
): DeprecatedVaultSnapshot {
  const fixtureFolder = mode === "legacy-json" ? "legacy-json" : "shard-v1";
  const pluginDataJson = readFileSync(
    join(STORAGE_CUTOFF_FIXTURES, fixtureFolder, "data.json"),
    "utf8",
  );
  const captured = JSON.parse(pluginDataJson) as {
    feeds: Feed[];
    [key: string]: unknown;
  };
  const settings = {
    ...DEFAULT_SETTINGS,
    ...captured,
    storageMode: mode,
    feeds: captured.feeds.map((feed) => ({ ...feed, items: feed.items ?? [] })),
  } as RssDashboardSettings;
  const shardJsonByFeedId = new Map<string, string>();

  if (mode === "vault-shards") {
    for (const feed of settings.feeds) {
      if (!feed.feedId) continue;
      const shardJson = readFileSync(
        join(
          STORAGE_CUTOFF_FIXTURES,
          "shard-v1",
          "feeds",
          `${feed.feedId}.json`,
        ),
        "utf8",
      );
      const shard = JSON.parse(shardJson) as { items: FeedItem[] };
      feed.items = shard.items;
      shardJsonByFeedId.set(feed.feedId, shardJson);
    }
  }

  return { mode, settings, pluginDataJson, shardJsonByFeedId };
}

function fixtureArticleState(item: FeedItem): ArticleUserState | null {
  if (
    !item.read &&
    !item.starred &&
    !item.tags?.length &&
    !item.autoTagExceptions?.length &&
    !item.saved &&
    !item.autoReadRuleIds?.length &&
    !item.playbackProgress
  ) {
    return null;
  }
  return {
    read: Boolean(item.read),
    starred: Boolean(item.starred),
    saved: Boolean(item.saved),
    ...(item.autoReadRuleIds ? { autoReadRuleIds: item.autoReadRuleIds } : {}),
    ...(item.tags?.length ? { tags: item.tags } : {}),
    ...(item.autoTagExceptions?.length
      ? { autoTagExceptions: item.autoTagExceptions }
      : {}),
    ...(item.savedFilePath ? { savedFilePath: item.savedFilePath } : {}),
    ...(item.playbackProgress
      ? { playbackProgress: item.playbackProgress }
      : {}),
  };
}

function makeSnapshot(
  mode: DeprecatedVaultSnapshot["mode"],
  overrides: Partial<DeprecatedVaultSnapshot> = {},
): DeprecatedVaultSnapshot {
  const feed: Feed = {
    title: "Example Feed",
    url: "https://example.com/feed.xml",
    folder: "RSS",
    feedId: "feed-1",
    lastUpdated: 0,
    items: [
      {
        title: "A read article",
        link: "https://example.com/article",
        description: "Saved article content",
        pubDate: "2026-01-01T00:00:00Z",
        guid: "article-1",
        read: true,
        starred: true,
        tags: [{ name: "kept" }],
        feedTitle: "Example Feed",
        feedUrl: "https://example.com/feed.xml",
        coverImage: "",
        playbackProgress: {
          position: 42,
          duration: 300,
          lastUpdated: 1,
        },
      },
    ],
  };
  const settings = JSON.parse(
    JSON.stringify({
      ...DEFAULT_SETTINGS,
      refreshInterval: 27,
      storageMode: mode,
      storageFolder: "Old Feed Storage/feeds",
      feeds: [feed],
    }),
  ) as RssDashboardSettings;

  return {
    mode,
    settings,
    pluginDataJson: '{ "feeds": ["source bytes"] }\r\n',
    shardJsonByFeedId: new Map([
      [
        "feed-1",
        JSON.stringify({
          feedId: "feed-1",
          items: mode === "vault-shards" ? feed.items : [],
        }),
      ],
    ]),
    ...overrides,
  };
}

function makeWriter(
  events: string[],
  fingerprints: string[] = [],
): V2MigrationWriter {
  return {
    write: vi.fn(async (settings, fingerprint) => {
      fingerprints.push(fingerprint);
      events.push(`write:${settings.storageMode}`);
    }),
    verify: vi.fn(async (settings) => {
      events.push(`verify:${settings.storageMode}`);
    }),
    complete: vi.fn(async (settings) => {
      events.push(`complete:${settings.storageMode}`);
    }),
  };
}

function makeStartup(events: string[]): StartupRecordWriter {
  return {
    preserveBackup: vi.fn(async (content) => {
      events.push(`backup:${content}`);
    }),
    write: vi.fn(async (content) => {
      events.push(`activate:${content}`);
    }),
  };
}

describe("frozen deprecated-storage importer", () => {
  it.each(["legacy-json", "vault-shards"] as const)(
    "migrates the captured %s vault through the real v2 repository writer",
    async (mode) => {
      const snapshot = capturedSnapshot(mode);
      const app = App.createMock();
      const repository = new FeedStorageRepository(app);
      const metadataFolder = `Captured migration/${mode}`;
      const target: V2MigrationDestination = {
        metadataFolder,
        storageFolder: `${metadataFolder}/feeds`,
      };
      const writer: V2MigrationWriter = {
        write: (settings, fingerprint) =>
          repository.stageV2Destination(settings, fingerprint),
        verify: (settings, fingerprint) =>
          repository.verifyV2Destination(settings, fingerprint),
        complete: (settings, fingerprint) =>
          repository.completeV2MigrationDestination(settings, fingerprint),
      };
      let backup: string | null = null;
      let startupRecord = "";
      const migrated = await migrateDeprecatedVaultToV2(
        snapshot,
        target,
        writer,
        {
          preserveBackup: async (content) => {
            backup = content;
          },
          write: async (content) => {
            startupRecord = content;
          },
        },
      );

      const adapter = app.vault.adapter as unknown as {
        read(path: string): Promise<string>;
      };
      const metadata = JSON.parse(
        await adapter.read(`${metadataFolder}/data.json`),
      ) as {
        refreshInterval: number;
        feeds: Array<{ feedId: string }>;
      };
      const sourceArticleCount = snapshot.settings.feeds.reduce(
        (total, feed) => total + (feed.items?.length ?? 0),
        0,
      );
      let destinationArticleCount = 0;
      const expectedStates = new Map<string, ArticleUserState>();

      for (const feed of snapshot.settings.feeds) {
        if (!feed.feedId) continue;
        const shard = JSON.parse(
          await adapter.read(`${target.storageFolder}/${feed.feedId}.json`),
        ) as { items: FeedItem[] };
        destinationArticleCount += shard.items.length;
        for (const item of feed.items ?? []) {
          const state = fixtureArticleState(item);
          if (state) expectedStates.set(`${feed.feedId}:${item.guid}`, state);
        }
      }

      const userState = JSON.parse(
        await adapter.read(`${metadataFolder}/user-state.json`),
      ) as { states: Record<string, ArticleUserState> };

      expect(migrated.storageMode).toBe("vault-shards-v2");
      expect(metadata.refreshInterval).toBe(snapshot.settings.refreshInterval);
      expect(metadata.feeds).toHaveLength(snapshot.settings.feeds.length);
      expect(destinationArticleCount).toBe(sourceArticleCount);
      expect(backup).toBe(snapshot.pluginDataJson);
      expect(JSON.parse(startupRecord)).toMatchObject({
        metadataStorageMode: "vault-location",
        metadataStorageFolder: metadataFolder,
        metadataStorageSchemaVersion: 2,
      });
      expect(expectedStates.size).toBeGreaterThan(0);
      for (const [key, state] of expectedStates) {
        expect(userState.states[key]).toEqual(state);
      }
      expect(
        [...expectedStates.values()].some((state) => state.playbackProgress),
      ).toBe(true);
    },
  );

  it("preserves source data and migrates preferences, article state, and playback progress", async () => {
    const snapshot = makeSnapshot("legacy-json");
    const events: string[] = [];

    const migrated = await migrateDeprecatedVaultToV2(
      snapshot,
      destination,
      makeWriter(events),
      makeStartup(events),
    );

    expect(migrated).toMatchObject({
      storageMode: "vault-shards-v2",
      storageFolder: destination.storageFolder,
      metadataStorageMode: "vault-location",
      metadataStorageFolder: destination.metadataFolder,
      metadataStorageSchemaVersion: 2,
      refreshInterval: 27,
      feeds: [
        {
          items: [
            {
              read: true,
              starred: true,
              tags: [{ name: "kept" }],
              playbackProgress: { position: 42, duration: 300 },
            },
          ],
        },
      ],
    });
    expect(events[0]).toBe("write:vault-shards-v2");
    expect(events[1]).toBe("verify:vault-shards-v2");
    expect(events[2]).toBe(`backup:${snapshot.pluginDataJson}`);
    expect(events[3]).toContain(
      '"metadataStorageFolder": "RSS Dashboard/Data"',
    );
    expect(events[3]).not.toContain("feeds");
    expect(events[4]).toBe("complete:vault-shards-v2");
    expect(snapshot.settings.storageMode).toBe("legacy-json");
  });

  it("does not activate an incomplete destination and can retry from the same source", async () => {
    const snapshot = makeSnapshot("legacy-json");
    const events: string[] = [];
    const writer = makeWriter(events);
    const startup = makeStartup(events);
    vi.mocked(writer.verify).mockRejectedValueOnce(new Error("incomplete"));

    await expect(
      migrateDeprecatedVaultToV2(snapshot, destination, writer, startup),
    ).rejects.toThrow("incomplete");
    expect(startup.preserveBackup).not.toHaveBeenCalled();
    expect(startup.write).not.toHaveBeenCalled();

    await migrateDeprecatedVaultToV2(snapshot, destination, writer, startup);

    expect(writer.write).toHaveBeenCalledTimes(2);
    expect(startup.preserveBackup).toHaveBeenCalledTimes(1);
    expect(startup.write).toHaveBeenCalledTimes(1);
  });

  it("does not activate when preserving the startup backup fails", async () => {
    const snapshot = makeSnapshot("legacy-json");
    const events: string[] = [];
    const writer = makeWriter(events);
    const startup = makeStartup(events);
    vi.mocked(startup.preserveBackup).mockRejectedValueOnce(
      new Error("backup path conflict"),
    );

    await expect(
      migrateDeprecatedVaultToV2(snapshot, destination, writer, startup),
    ).rejects.toThrow("backup path conflict");

    expect(startup.write).not.toHaveBeenCalled();
    expect(writer.complete).not.toHaveBeenCalled();
  });

  it("keeps the retry fingerprint stable when only in-session state changes", async () => {
    const snapshot = makeSnapshot("legacy-json");
    const events: string[] = [];
    const fingerprints: string[] = [];
    const writer = makeWriter(events, fingerprints);
    vi.mocked(writer.verify).mockRejectedValueOnce(new Error("interrupted"));

    await expect(
      migrateDeprecatedVaultToV2(
        snapshot,
        destination,
        writer,
        makeStartup(events),
      ),
    ).rejects.toThrow("interrupted");

    snapshot.settings.feeds[0].items[0].read = false;
    snapshot.settings.refreshInterval += 1;
    await migrateDeprecatedVaultToV2(
      snapshot,
      destination,
      writer,
      makeStartup(events),
    );

    expect(fingerprints).toHaveLength(2);
    expect(fingerprints[1]).toBe(fingerprints[0]);
  });

  it.each([
    ["missing", new Map<string, string>()],
    ["malformed", new Map([["feed-1", "{"]])],
    [
      "for a different feed",
      new Map([["feed-1", '{"feedId":"other","items":[]}']]),
    ],
  ])(
    "blocks an unreadable Shard v1 feed %s before writing or activating anything",
    async (_description, shardJsonByFeedId) => {
      const snapshot = makeSnapshot("vault-shards", { shardJsonByFeedId });
      const events: string[] = [];
      const writer = makeWriter(events);
      const startup = makeStartup(events);

      const migration = migrateDeprecatedVaultToV2(
        snapshot,
        destination,
        writer,
        startup,
      );
      await expect(migration).rejects.toBeInstanceOf(MigrationBlockedError);
      await expect(migration).rejects.toMatchObject({
        affectedFeedTitles: ["Example Feed"],
      });
      expect(writer.write).not.toHaveBeenCalled();
      expect(startup.write).not.toHaveBeenCalled();
      expect(events).toEqual([]);
    },
  );

  it("restores a shard's articles from the captured source when retrying migration", async () => {
    const snapshot = makeSnapshot("vault-shards");
    const sourceFeed = snapshot.settings.feeds[0];
    const sourceItem = sourceFeed.items[0];
    sourceFeed.items = [];
    snapshot.shardJsonByFeedId = new Map([
      ["feed-1", JSON.stringify({ feedId: "feed-1", items: [sourceItem] })],
    ]);
    const app = App.createMock();
    const repository = new FeedStorageRepository(app);

    await migrateDeprecatedVaultToV2(
      snapshot,
      destination,
      {
        write: (settings, fingerprint) =>
          repository.stageV2Destination(settings, fingerprint),
        verify: (settings, fingerprint) =>
          repository.verifyV2Destination(settings, fingerprint),
        complete: (settings, fingerprint) =>
          repository.completeV2MigrationDestination(settings, fingerprint),
      },
      makeStartup([]),
    );

    const adapter = app.vault.adapter as unknown as {
      read(path: string): Promise<string>;
    };
    const shard = JSON.parse(
      await adapter.read(`${destination.storageFolder}/feed-1.json`),
    ) as { items: FeedItem[] };
    const userState = JSON.parse(
      await adapter.read(`${destination.metadataFolder}/user-state.json`),
    ) as { states: Record<string, ArticleUserState> };

    expect(shard.items).toEqual([
      expect.objectContaining({ guid: "article-1" }),
    ]);
    expect(shard.items[0].read).toBeUndefined();
    expect(userState.states["feed-1:article-1"]).toMatchObject({
      read: true,
      starred: true,
      tags: [{ name: "kept" }],
    });
  });

  it("accepts an explicitly read empty Shard v1 feed", async () => {
    const snapshot = makeSnapshot("vault-shards", {
      shardJsonByFeedId: new Map([
        ["feed-1", '{"feedId":"feed-1","items":[]}'],
      ]),
    });
    const events: string[] = [];

    await expect(
      migrateDeprecatedVaultToV2(
        snapshot,
        destination,
        makeWriter(events),
        makeStartup(events),
      ),
    ).resolves.toMatchObject({ storageMode: "vault-shards-v2" });
    expect(events[0]).toBe("write:vault-shards-v2");
  });

  it("refuses a destination nested in the Shard v1 source folder", async () => {
    const snapshot = makeSnapshot("vault-shards");
    const overlapping = {
      metadataFolder: "Old Feed Storage/feeds/new-metadata",
      storageFolder: "New Destination/feeds",
    };

    await expect(
      migrateDeprecatedVaultToV2(
        snapshot,
        overlapping,
        makeWriter([]),
        makeStartup([]),
      ),
    ).rejects.toThrow("overlaps the v1 shard folder");
  });
});
