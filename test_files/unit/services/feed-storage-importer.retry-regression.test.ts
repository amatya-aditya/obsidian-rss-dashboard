import { App } from "obsidian";
import { describe, expect, it, vi } from "vitest";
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

const sourceArticle: FeedItem = {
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
};

function makeSnapshot(
  shardJsonByFeedId: ReadonlyMap<string, string>,
): DeprecatedVaultSnapshot {
  const feed: Feed = {
    title: "Example Feed",
    url: "https://example.com/feed.xml",
    folder: "RSS",
    feedId: "feed-1",
    lastUpdated: 0,
    items: [],
  };
  const settings = {
    ...DEFAULT_SETTINGS,
    storageMode: "vault-shards",
    storageFolder: "Old Feed Storage/feeds",
    feeds: [feed],
  } as RssDashboardSettings;

  return {
    mode: "vault-shards",
    settings,
    pluginDataJson: '{ "feeds": ["source bytes"] }\r\n',
    shardJsonByFeedId,
  };
}

function makeStartup(events: string[]): StartupRecordWriter {
  return {
    preserveBackup: vi.fn(async () => {
      events.push("preserve-backup");
    }),
    write: vi.fn(async () => {
      events.push("activate-v2");
    }),
  };
}

function makeWriter(events: string[]): V2MigrationWriter {
  return {
    write: vi.fn(
      async (_settings: RssDashboardSettings, _fingerprint: string) => {
        events.push("write-v2");
      },
    ),
    verify: vi.fn(
      async (_settings: RssDashboardSettings, _fingerprint: string) => {
        events.push("verify-v2");
      },
    ),
    complete: vi.fn(
      async (_settings: RssDashboardSettings, _fingerprint: string) => {
        events.push("complete-v2");
      },
    ),
  };
}

describe("Shard v1 migration retry regressions", () => {
  it("restores articles from captured source shards on retry", async () => {
    const snapshot = makeSnapshot(
      new Map([
        [
          "feed-1",
          JSON.stringify({ feedId: "feed-1", items: [sourceArticle] }),
        ],
      ]),
    );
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

  it.each([
    { description: "missing", content: null },
    { description: "malformed", content: "{" },
    {
      description: "for a different feed",
      content: JSON.stringify({ feedId: "other", items: [] }),
    },
    {
      description: "containing an invalid article",
      content: JSON.stringify({ feedId: "feed-1", items: [{}] }),
    },
  ])(
    "blocks a $description source shard before writing or activating",
    async ({ content }) => {
      const sourceShards = new Map<string, string>();
      if (content !== null) sourceShards.set("feed-1", content);
      const snapshot = makeSnapshot(sourceShards);
      const events: string[] = [];
      const writer = makeWriter(events);
      const startup = makeStartup(events);

      await expect(
        migrateDeprecatedVaultToV2(snapshot, destination, writer, startup),
      ).rejects.toBeInstanceOf(MigrationBlockedError);
      expect(writer.write).not.toHaveBeenCalled();
      expect(startup.write).not.toHaveBeenCalled();
      expect(events).toEqual([]);
    },
  );
});
