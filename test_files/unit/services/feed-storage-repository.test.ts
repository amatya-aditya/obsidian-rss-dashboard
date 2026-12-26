import { describe, it, expect, beforeEach, vi } from "vitest";
import { App } from "obsidian";
import { FeedStorageRepository } from "../../../src/services/feed-storage-repository";
import {
  DEFAULT_SETTINGS,
  type AutoBackupSettings,
  type Feed,
  type FeedItem,
  type RssDashboardSettings,
} from "../../../src/types/types";
import { applyFeedRetentionLimits } from "../../../src/services/feed-parser/feed-retention";
import {
  createFeedShard,
  getFeedShardPath,
} from "../../../src/services/feed-storage-shard";

const BACKUP_ALL: AutoBackupSettings = {
  feedList: true,
  fullBackup: false,
  folder: "",
};
const BACKUP_NONE: AutoBackupSettings = {
  feedList: false,
  fullBackup: false,
  folder: "",
};

interface VaultAdapterStub {
  write(path: string, content: string): Promise<void>;
  read(path: string): Promise<string>;
}

function vaultAdapter(app: App): VaultAdapterStub {
  return app.vault.adapter as unknown as VaultAdapterStub;
}

function cloneSettings(): RssDashboardSettings {
  return JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as RssDashboardSettings;
}

function makeFeed(overrides?: Partial<Feed>): Feed {
  return {
    title: "Example Feed",
    url: "https://example.com/feed.xml",
    folder: "RSS",
    items: [
      {
        title: "Article 1",
        link: "https://example.com/articles/1",
        description: "One",
        pubDate: "2026-01-01T00:00:00Z",
        guid: "https://example.com/articles/1",
        read: false,
        starred: false,
        tags: [],
        feedTitle: "Example Feed",
        feedUrl: "https://example.com/feed.xml",
        coverImage: "",
      },
    ],
    lastUpdated: 0,
    ...overrides,
  };
}

function makeItem(overrides?: Partial<FeedItem>): FeedItem {
  return { ...makeFeed().items[0], ...overrides };
}

describe("FeedStorageRepository", () => {
  let app: App;
  let repository: FeedStorageRepository;
  let saveData: import("vitest").Mock<(...args: unknown[]) => Promise<void>>;

  beforeEach(() => {
    app = App.createMock();
    repository = new FeedStorageRepository(app);
    saveData = vi
      .fn<(...args: unknown[]) => Promise<void>>()
      .mockResolvedValue(undefined);
  });

  it("loads only a structurally valid orphaned Shard v2 file", async () => {
    const settings = cloneSettings();
    settings.storageMode = "vault-shards-v2";
    await app.vault.createFolder(".rss-dashboard-data");
    await app.vault.createFolder(settings.storageFolder);
    const feed = makeFeed({ feedId: "orphan-feed" });
    const shardPath = getFeedShardPath(settings.storageFolder, "orphan-feed");
    await vaultAdapter(app).write(
      shardPath,
      JSON.stringify(createFeedShard(feed, true)),
    );
    await vaultAdapter(app).write(
      ".rss-dashboard-data/user-state.json",
      JSON.stringify({
        version: 3,
        states: {
          "orphan-feed:https://example.com/articles/1": {
            read: true,
            starred: true,
            tags: ["recovered"],
            saved: true,
          },
        },
      }),
    );

    const recovered = await repository.readVerifiedOrphanFeedItems(
      settings,
      "orphan-feed",
      "https://example.com/feed.xml",
    );
    expect(recovered).toMatchObject([
      {
        guid: "https://example.com/articles/1",
        read: true,
        starred: true,
        tags: ["recovered"],
        saved: true,
      },
    ]);
    await expect(
      repository.readVerifiedOrphanFeedItems(
        settings,
        "../data",
        "https://example.com/feed.xml",
      ),
    ).resolves.toBeNull();

    const originalShard = await vaultAdapter(app).read(shardPath);
    await expect(
      repository.readVerifiedOrphanFeedItems(
        settings,
        "orphan-feed",
        "https://different.example.com/feed.xml",
      ),
    ).resolves.toBeNull();
    await expect(vaultAdapter(app).read(shardPath)).resolves.toBe(
      originalShard,
    );

    await vaultAdapter(app).write(
      shardPath,
      JSON.stringify({
        ...createFeedShard(feed, true),
        feedId: "another-feed",
      }),
    );
    await expect(
      repository.readVerifiedOrphanFeedItems(
        settings,
        "orphan-feed",
        "https://example.com/feed.xml",
      ),
    ).resolves.toBeNull();
  });

  it.each(["legacy-json", "vault-shards"] as const)(
    "does not persist settings from deprecated mode %s",
    async (storageMode) => {
      const settings = cloneSettings();
      settings.storageMode = storageMode;
      settings.feeds = [makeFeed()];
      const write = vi.spyOn(app.vault.adapter, "write");

      const result = await repository.persistSettings(settings, saveData);

      expect(result).toEqual({
        metadataSaved: false,
        shardWriteCount: 0,
        shardDeleteCount: 0,
      });
      expect(settings.feeds[0].feedId).toBeUndefined();
      expect(saveData).not.toHaveBeenCalled();
      expect(write).not.toHaveBeenCalled();
    },
  );

  it.each(["legacy-json", "vault-shards"] as const)(
    "does not apply any bundle import while the receiving vault is %s",
    async (storageMode) => {
      const receivingSettings = cloneSettings();
      receivingSettings.storageMode = storageMode;
      receivingSettings.feeds = [makeFeed({ feedId: "kept-feed" })];
      const originalSettings = JSON.stringify(receivingSettings);
      const sourceSettings = cloneSettings();
      sourceSettings.storageMode = "vault-shards-v2";
      sourceSettings.feeds = [makeFeed({ feedId: "incoming-feed" })];

      await repository.importPortableDataBundle(
        repository.buildPortableDataBundle(sourceSettings),
        receivingSettings,
        saveData,
      );
      await repository.importFeedBundle(
        repository.buildFeedBundle(sourceSettings),
        receivingSettings,
        saveData,
      );
      await repository.importSettingsBundle(
        repository.buildSettingsBundle(sourceSettings),
        receivingSettings,
        saveData,
      );

      expect(JSON.stringify(receivingSettings)).toBe(originalSettings);
      expect(saveData).not.toHaveBeenCalled();
    },
  );

  it("returns data.json as the feed local address in legacy mode", () => {
    const settings = cloneSettings();
    settings.storageMode = "legacy-json";

    const address = repository.getFeedLocalStorageAddress(settings, makeFeed());

    expect(address).toEqual({
      mode: "legacy-json",
      address: "data.json",
    });
  });

  it("returns the normalized shard path as the feed local address in shard mode", () => {
    const settings = cloneSettings();
    settings.storageMode = "vault-shards";
    settings.storageFolder = "/RSS Data/Feeds/";

    const address = repository.getFeedLocalStorageAddress(
      settings,
      makeFeed({ feedId: "feed-1" }),
    );

    expect(address).toEqual({
      mode: "vault-shards",
      address: "RSS Data/Feeds/feed-1.json",
    });
  });

  it("treats vault-shards-v2 as shard-backed storage for feed addresses", () => {
    const settings = cloneSettings();
    settings.storageMode = "vault-shards-v2";
    settings.storageFolder = "/RSS Data/Feeds/";

    const address = repository.getFeedLocalStorageAddress(
      settings,
      makeFeed({ feedId: "feed-1" }),
    );

    expect(address).toEqual({
      mode: "vault-shards-v2",
      address: "RSS Data/Feeds/feed-1.json",
    });
  });

  it("returns an empty address in shard mode when a feed has no feed ID yet", () => {
    const settings = cloneSettings();
    settings.storageMode = "vault-shards";

    const address = repository.getFeedLocalStorageAddress(
      settings,
      makeFeed({ feedId: "" }),
    );

    expect(address).toEqual({
      mode: "vault-shards",
      address: "",
    });
  });

  it("captures only structurally readable v1 shards and accepts an empty shard", async () => {
    const settings = cloneSettings();
    settings.storageMode = "vault-shards";
    settings.storageFolder = "legacy-shards";
    settings.feeds = [makeFeed({ feedId: "feed-1" })];
    const adapter = app.vault.adapter as unknown as {
      mkdir(path: string): Promise<void>;
      write(path: string, content: string): Promise<void>;
    };
    await adapter.mkdir(settings.storageFolder);
    await adapter.write("legacy-shards/feed-1.json", "not valid JSON");

    const unreadable = await repository.captureDeprecatedShardJson(settings);
    expect(unreadable.has("feed-1")).toBe(false);

    const emptyShard = JSON.stringify({
      version: 1,
      feedId: "feed-1",
      feedUrl: settings.feeds[0].url,
      updatedAt: 0,
      items: [],
    });
    await adapter.write("legacy-shards/feed-1.json", emptyShard);
    const readable = await repository.captureDeprecatedShardJson(settings);

    expect(readable.get("feed-1")).toBe(emptyShard);
  });

  describe("v2 migration destination verification", () => {
    function destinationSettings(): RssDashboardSettings {
      const settings = cloneSettings();
      settings.storageMode = "vault-shards-v2";
      settings.storageFolder = "migration/Data/feeds";
      settings.metadataStorageMode = "vault-location";
      settings.metadataStorageFolder = "migration/Data";
      settings.metadataStorageSchemaVersion = 2;
      settings.feeds = [
        makeFeed({
          feedId: "feed-1",
          items: [makeItem({ guid: "article-1", read: true })],
        }),
      ];
      return settings;
    }

    it("rejects parseable metadata that does not describe the migrated settings", async () => {
      const settings = destinationSettings();
      await repository.stageV2Destination(settings, "migration-1");
      await vaultAdapter(app).write("migration/Data/data.json", "{}\n");

      await expect(
        repository.verifyV2Destination(settings, "migration-1"),
      ).rejects.toThrow(/metadata.*incomplete|metadata.*does not match/i);
    });

    it("rejects a parseable shard that omits source articles", async () => {
      const settings = destinationSettings();
      await repository.stageV2Destination(settings, "migration-1");
      await vaultAdapter(app).write(
        "migration/Data/feeds/feed-1.json",
        JSON.stringify({ feedId: "feed-1", items: [] }),
      );

      await expect(
        repository.verifyV2Destination(settings, "migration-1"),
      ).rejects.toThrow(/shard.*incomplete|shard.*does not match/i);
    });

    it("rejects a missing article-state file when the source has article state", async () => {
      const settings = destinationSettings();
      await repository.stageV2Destination(settings, "migration-1");
      await (
        app.vault.adapter as unknown as { remove(path: string): Promise<void> }
      ).remove("migration/Data/user-state.json");

      await expect(
        repository.verifyV2Destination(settings, "migration-1"),
      ).rejects.toThrow(/article state.*missing|user-state\.json.*missing/i);
    });

    it("preserves an existing destination dataset and blocks before writes", async () => {
      const settings = destinationSettings();
      const adapter = app.vault.adapter as unknown as {
        mkdir(path: string): Promise<void>;
        write(path: string, content: string): Promise<void>;
        read(path: string): Promise<string>;
        exists(path: string): Promise<boolean>;
      };
      const originalMetadata = '{"otherDataset":true}\n';
      await adapter.mkdir("migration/Data");
      await adapter.write("migration/Data/data.json", originalMetadata);

      await expect(
        repository.stageV2Destination(settings, "migration-1"),
      ).rejects.toThrow(/Migration destination.*migration\/Data/);

      await expect(adapter.read("migration/Data/data.json")).resolves.toBe(
        originalMetadata,
      );
      await expect(
        adapter.exists("migration/Data/feeds/feed-1.json"),
      ).resolves.toBe(false);
    });

    it("resumes only a matching partial migration and removes its marker after completion", async () => {
      const settings = destinationSettings();
      const adapter = app.vault.adapter as unknown as {
        read(path: string): Promise<string>;
        write(path: string, content: string): Promise<void>;
        exists(path: string): Promise<boolean>;
      };
      await repository.stageV2Destination(settings, "migration-1");
      await adapter.write("migration/Data/feeds/feed-1.json", "partial");

      await expect(
        repository.stageV2Destination(settings, "migration-1"),
      ).resolves.toBeUndefined();
      await expect(
        repository.verifyV2Destination(settings, "migration-1"),
      ).resolves.toBeUndefined();

      await expect(
        repository.stageV2Destination(settings, "different-migration"),
      ).rejects.toThrow(/Migration destination/);
      await repository.completeV2MigrationDestination(settings, "migration-1");
      await expect(
        adapter.exists("migration/Data/.rss-dashboard-v2-migration.json"),
      ).resolves.toBe(false);
    });
  });

  it("hydrates feed items from vault shards when shard storage is enabled", async () => {
    const settings = cloneSettings();
    settings.storageMode = "vault-shards";
    settings.storageFolder = "RSS Data/Feeds";
    settings.feeds = [
      makeFeed({
        feedId: "feed-1",
        items: [],
      }),
    ];

    await app.vault.adapter.mkdir("RSS Data/Feeds");
    await vaultAdapter(app).write(
      "RSS Data/Feeds/feed-1.json",
      JSON.stringify({
        version: 1,
        feedId: "feed-1",
        feedUrl: settings.feeds[0].url,
        updatedAt: Date.now(),
        items: [makeFeed().items[0]],
      }),
    );

    const result = await repository.hydrateSettings(settings);

    expect(result.shardCount).toBe(1);
    expect(settings.feeds[0].items).toHaveLength(1);
    expect(settings.feeds[0].items[0].guid).toBe(
      "https://example.com/articles/1",
    );
  });

  it("restores the previous readable shard when a changed write silently stores no items", async () => {
    const settings = cloneSettings();
    settings.storageMode = "vault-shards-v2";
    settings.storageFolder = "RSS Data/Feeds";
    settings.feeds = [makeFeed({ feedId: "feed-1" })];
    await app.vault.adapter.mkdir(settings.storageFolder);
    const path = "RSS Data/Feeds/feed-1.json";
    const originalWrite = vaultAdapter(app).write.bind(app.vault.adapter);
    await originalWrite(
      path,
      JSON.stringify({
        version: 1,
        feedId: "feed-1",
        feedUrl: settings.feeds[0].url,
        updatedAt: 1,
        items: settings.feeds[0].items,
      }),
    );
    await repository.hydrateSettings(settings);
    const priorShard = await vaultAdapter(app).read(path);
    settings.feeds[0].items = [
      ...settings.feeds[0].items,
      makeItem({ guid: "fresh-article" }),
    ];

    let corruptNextWrite = true;
    vi.spyOn(app.vault.adapter, "write").mockImplementation(
      async (writePath, content) => {
        if (writePath === path && corruptNextWrite) {
          corruptNextWrite = false;
          await originalWrite(
            writePath,
            JSON.stringify({
              version: 1,
              feedId: "feed-1",
              feedUrl: settings.feeds[0].url,
              updatedAt: 2,
              items: [],
            }),
          );
          return;
        }
        await originalWrite(writePath, content);
      },
    );

    await expect(
      repository.persistSettings(settings, saveData, { forceAllShards: true }),
    ).rejects.toThrow("Feed shard write could not be verified.");

    expect(await vaultAdapter(app).read(path)).toBe(priorShard);
    expect(saveData).not.toHaveBeenCalled();
  });

  describe("overlapping saves of one feed (#2204)", () => {
    const FOLDER = "RSS Data/Feeds";
    const PATH = `${FOLDER}/feed-1.json`;

    /** Obsidian runs its file operations one at a time and takes real time. */
    function slowDownAdapter(): void {
      const adapter = app.vault.adapter as unknown as VaultAdapterStub;
      const write = adapter.write.bind(adapter);
      const read = adapter.read.bind(adapter);
      let queue: Promise<unknown> = Promise.resolve();
      const pause = () =>
        new Promise<void>((resolve) => window.setTimeout(resolve, 1));
      vi.spyOn(adapter, "write").mockImplementation((path, content) => {
        const run = queue.then(pause).then(() => write(path, content));
        queue = run;
        return run;
      });
      vi.spyOn(adapter, "read").mockImplementation(async (path) => {
        await pause();
        return read(path);
      });
    }

    async function savedFeed(): Promise<RssDashboardSettings> {
      const settings = cloneSettings();
      settings.storageMode = "vault-shards-v2";
      settings.storageFolder = FOLDER;
      settings.feeds = [makeFeed({ feedId: "feed-1" })];
      await repository.persistSettings(settings, saveData, {});
      slowDownAdapter();
      return settings;
    }

    async function storedCover(): Promise<string | undefined> {
      const shard = JSON.parse(await vaultAdapter(app).read(PATH)) as {
        items: FeedItem[];
      };
      return shard.items[0]?.coverImage;
    }

    it("keeps a change saved while the save before it is checked", async () => {
      const settings = await savedFeed();
      const article = settings.feeds[0].items[0];
      const adapter = vaultAdapter(app);
      const write = vi.mocked(adapter.write).getMockImplementation()!;
      let second: Promise<unknown> | undefined;
      vi.mocked(adapter.write).mockImplementation(async (path, content) => {
        await write(path, content);
        if (path !== PATH || second) return;
        article.coverImage = "second";
        second = repository.persistSettings(settings, saveData, {});
        // Time for an overlapping save to write before the first reads back.
        await new Promise((resolve) => window.setTimeout(resolve, 50));
      });

      article.coverImage = "first";
      await repository.persistSettings(settings, saveData, {});
      await second;

      expect(await storedCover()).toBe("second");
      // The next start loads the same article.
      const restarted = cloneSettings();
      restarted.storageMode = "vault-shards-v2";
      restarted.storageFolder = FOLDER;
      restarted.feeds = [makeFeed({ feedId: "feed-1", items: [] })];
      await new FeedStorageRepository(app).hydrateSettings(restarted);
      expect(restarted.feeds[0].items[0]?.coverImage).toBe("second");
    });

    it("still saves the newer change after the save before it failed", async () => {
      const settings = await savedFeed();
      const article = settings.feeds[0].items[0];
      vi.mocked(vaultAdapter(app).write).mockRejectedValueOnce(
        new Error("disk full"),
      );

      article.coverImage = "first";
      const failing = repository.persistSettings(settings, saveData, {});
      const failure = expect(failing).rejects.toThrow("disk full");
      article.coverImage = "second";
      await repository.persistSettings(settings, saveData, {});
      await failure;

      expect(await storedCover()).toBe("second");
    });

    it("does not bring back the file of a feed deleted during its save", async () => {
      const settings = await savedFeed();
      settings.feeds[0].items[0].coverImage = "first";
      const save = repository.persistSettings(settings, saveData, {});
      await new Promise((resolve) => window.setTimeout(resolve, 2));

      await repository.persistSettings(
        { ...settings, feeds: [] },
        saveData,
        {},
      );
      await save;

      expect(await app.vault.adapter.exists(PATH)).toBe(false);
    });
  });

  it("accepts a verified empty Shard v2 file", async () => {
    const settings = cloneSettings();
    settings.storageMode = "vault-shards-v2";
    settings.storageFolder = "RSS Data/Feeds";
    settings.feeds = [makeFeed({ feedId: "empty-feed", items: [] })];

    await repository.persistSettings(settings, saveData, {
      forceAllShards: true,
    });

    const shard = JSON.parse(
      await vaultAdapter(app).read("RSS Data/Feeds/empty-feed.json"),
    ) as { feedId: string; items: unknown[] };
    expect(shard).toMatchObject({ feedId: "empty-feed", items: [] });
  });

  it("drops nullish shard items on hydrate without failing the load (issue #1171)", async () => {
    const settings = cloneSettings();
    settings.storageMode = "vault-shards-v2";
    settings.storageFolder = "RSS Data/Feeds";
    settings.feeds = [makeFeed({ feedId: "feed-1", items: [] })];
    await app.vault.adapter.mkdir("RSS Data/Feeds");
    await vaultAdapter(app).write(
      "RSS Data/Feeds/feed-1.json",
      JSON.stringify({
        version: 1,
        feedId: "feed-1",
        feedUrl: settings.feeds[0].url,
        updatedAt: Date.now(),
        items: [makeFeed().items[0], null],
      }),
    );

    const result = await repository.hydrateSettings(settings);

    expect(settings.feeds[0].items).toHaveLength(1);
    expect(settings.feeds[0].items[0].guid).toBe(
      "https://example.com/articles/1",
    );
    expect(repository.getFeedShardHealth(settings.feeds[0])).not.toBe(
      "corrupt",
    );
    expect(result.didChange).toBe(true);

    // The repaired shard must reach disk, not just memory.
    await repository.persistSettings(settings, vi.fn());
    const onDisk = JSON.parse(
      await vaultAdapter(app).read("RSS Data/Feeds/feed-1.json"),
    ) as { items: unknown[] };
    expect(onDisk.items).toHaveLength(1);
  });

  it("drops non-object and guid-less shard items on hydrate (issue #1171)", async () => {
    const settings = cloneSettings();
    settings.storageMode = "vault-shards-v2";
    settings.storageFolder = "RSS Data/Feeds";
    settings.feeds = [makeFeed({ feedId: "feed-1", items: [] })];
    await app.vault.adapter.mkdir("RSS Data/Feeds");
    await vaultAdapter(app).write(
      "RSS Data/Feeds/feed-1.json",
      JSON.stringify({
        version: 1,
        feedId: "feed-1",
        feedUrl: settings.feeds[0].url,
        updatedAt: Date.now(),
        items: [makeFeed().items[0], "text", 7, [], {}, { title: "x" }],
      }),
    );

    await repository.hydrateSettings(settings);

    expect(settings.feeds[0].items).toHaveLength(1);
  });

  it("reports a missing shard after hydration", async () => {
    const settings = cloneSettings();
    settings.storageMode = "vault-shards";
    settings.feeds = [makeFeed({ feedId: "feed-1", items: [] })];

    await repository.hydrateSettings(settings);

    expect(repository.getFeedShardHealth(settings.feeds[0])).toBe("missing");
  });

  it("reports a corrupted shard after hydration", async () => {
    const settings = cloneSettings();
    settings.storageMode = "vault-shards";
    settings.storageFolder = "RSS Data/Feeds";
    settings.feeds = [makeFeed({ feedId: "feed-1", items: [] })];
    await app.vault.createFolder("RSS Data/Feeds");
    await vaultAdapter(app).write("RSS Data/Feeds/feed-1.json", "not json");

    await repository.hydrateSettings(settings);

    expect(repository.getFeedShardHealth(settings.feeds[0])).toBe("corrupt");
  });

  it("reports a shard for another feed as corrupted", async () => {
    const settings = cloneSettings();
    settings.storageMode = "vault-shards";
    settings.storageFolder = "RSS Data/Feeds";
    settings.feeds = [makeFeed({ feedId: "feed-1", items: [] })];
    await app.vault.createFolder("RSS Data/Feeds");
    await vaultAdapter(app).write(
      "RSS Data/Feeds/feed-1.json",
      JSON.stringify({
        version: 1,
        feedId: "feed-2",
        feedUrl: settings.feeds[0].url,
        updatedAt: Date.now(),
        items: [],
      }),
    );

    await repository.hydrateSettings(settings);

    expect(repository.getFeedShardHealth(settings.feeds[0])).toBe("corrupt");
  });

  it("marks a missing shard as rebuilt once its feed has articles to write again", async () => {
    const settings = cloneSettings();
    settings.storageMode = "vault-shards-v2";
    settings.storageFolder = "RSS Data/Feeds";
    const feed = makeFeed({ feedId: "feed-1", items: [] });
    settings.feeds = [feed];

    await repository.hydrateSettings(settings);
    expect(repository.getFeedShardHealth(feed)).toBe("missing");

    // A refresh repopulates the feed that failed to hydrate.
    feed.items = [makeItem()];
    await repository.persistSettings(settings, saveData);

    expect(repository.getFeedShardHealth(feed)).toBe("rebuilt");
    expect(
      await vaultAdapter(app).read("RSS Data/Feeds/feed-1.json"),
    ).toContain("Article 1");
  });

  describe("shards that have not arrived yet (sync still pending)", () => {
    function adapterHas(path: string): Promise<boolean> {
      return (
        app.vault.adapter as unknown as {
          exists(path: string): Promise<boolean>;
        }
      ).exists(path);
    }

    it("does not create an empty shard for a feed whose shard was missing at startup", async () => {
      const settings = cloneSettings();
      settings.storageMode = "vault-shards-v2";
      settings.storageFolder = "RSS Data/Feeds";
      const feed = makeFeed({ feedId: "feed-1", items: [] });
      settings.feeds = [feed];

      await repository.hydrateSettings(settings);
      settings.refreshInterval += 1; // any unrelated settings save
      const result = await repository.persistSettings(settings, saveData);

      expect(result.shardWriteCount).toBe(0);
      expect(await adapterHas("RSS Data/Feeds/feed-1.json")).toBe(false);
      expect(repository.getFeedShardHealth(feed)).toBe("missing");
    });

    it("keeps a shard that sync delivers after startup instead of overwriting it with empty data", async () => {
      const settings = cloneSettings();
      settings.storageMode = "vault-shards-v2";
      settings.storageFolder = "RSS Data/Feeds";
      settings.feeds = [makeFeed({ feedId: "feed-1", items: [] })];

      await repository.hydrateSettings(settings);
      const deliveredShard = JSON.stringify({
        version: 1,
        feedId: "feed-1",
        feedUrl: "https://example.com/feed.xml",
        updatedAt: Date.now(),
        items: [makeItem()],
      });
      await app.vault.createFolder("RSS Data/Feeds");
      await vaultAdapter(app).write(
        "RSS Data/Feeds/feed-1.json",
        deliveredShard,
      );

      await repository.persistSettings(settings, saveData);

      expect(await vaultAdapter(app).read("RSS Data/Feeds/feed-1.json")).toBe(
        deliveredShard,
      );
    });

    it("keeps a valid shard another device changed on disk when this device's copy of the feed is unchanged", async () => {
      const settings = cloneSettings();
      settings.storageMode = "vault-shards-v2";
      settings.storageFolder = "RSS Data/Feeds";
      settings.feeds = [makeFeed({ feedId: "feed-1" })];
      await repository.persistSettings(settings, saveData, {
        forceAllShards: true,
        forceMetadata: true,
      });
      const newerShard = JSON.stringify({
        version: 1,
        feedId: "feed-1",
        feedUrl: "https://example.com/feed.xml",
        updatedAt: Date.now(),
        items: [
          makeItem(),
          makeItem({ guid: "newer", title: "Newer article" }),
        ],
      });
      await vaultAdapter(app).write("RSS Data/Feeds/feed-1.json", newerShard);

      const result = await repository.persistSettings(settings, saveData);

      expect(result.shardWriteCount).toBe(0);
      expect(await vaultAdapter(app).read("RSS Data/Feeds/feed-1.json")).toBe(
        newerShard,
      );
    });

    it("repair skips feeds with nothing to rebuild from and keeps their warning", async () => {
      const settings = cloneSettings();
      settings.storageMode = "vault-shards-v2";
      settings.storageFolder = "RSS Data/Feeds";
      const unloaded = makeFeed({ feedId: "feed-1", items: [] });
      const loaded = makeFeed({
        feedId: "feed-2",
        url: "https://example.com/two.xml",
      });
      settings.feeds = [unloaded, loaded];
      await app.vault.createFolder("RSS Data/Feeds");
      await vaultAdapter(app).write(
        "RSS Data/Feeds/feed-2.json",
        JSON.stringify({ version: 1, feedId: "feed-2", items: [makeItem()] }),
      );
      await repository.hydrateSettings(settings);

      const result = await repository.repairVaultShards(settings, saveData);

      expect(result).toEqual({ skippedFeedCount: 1 });
      expect(await adapterHas("RSS Data/Feeds/feed-1.json")).toBe(false);
      expect(repository.getFeedShardHealth(unloaded)).toBe("missing");
      expect(repository.getFeedShardHealth(loaded)).toBeNull();
    });

    it("previews article loss before repair and rebuilds from the loaded articles", async () => {
      const settings = cloneSettings();
      settings.storageMode = "vault-shards-v2";
      settings.storageFolder = "RSS Data/Feeds";
      const twoArticles = [
        makeItem(),
        makeItem({ guid: "second", title: "Article 2" }),
      ];
      const shrinking = makeFeed({
        feedId: "feed-2",
        title: "Shrinking",
        items: twoArticles,
      });
      settings.feeds = [
        makeFeed({ feedId: "feed-1", title: "Unloaded", items: [] }),
        shrinking,
      ];
      await repository.persistSettings(settings, saveData, {
        forceAllShards: true,
        forceMetadata: true,
      });
      await (
        app.vault.adapter as unknown as { remove(path: string): Promise<void> }
      ).remove("RSS Data/Feeds/feed-1.json");
      await repository.hydrateSettings(settings);
      shrinking.items = twoArticles.slice(0, 1);
      const shardBefore = await vaultAdapter(app).read(
        "RSS Data/Feeds/feed-2.json",
      );

      const preview = await repository.previewRepairVaultShards(settings);

      expect(preview).toEqual({
        rewriteCount: 1,
        skippedFeedTitles: ["Unloaded"],
        shrinkingFeeds: [
          { title: "Shrinking", onDiskCount: 2, afterRepairCount: 1 },
        ],
      });
      expect(await vaultAdapter(app).read("RSS Data/Feeds/feed-2.json")).toBe(
        shardBefore,
      );

      const result = await repository.repairVaultShards(settings, saveData);
      const repairedShard = JSON.parse(
        await vaultAdapter(app).read("RSS Data/Feeds/feed-2.json"),
      ) as { items: FeedItem[] };

      expect(result).toEqual({ skippedFeedCount: 1 });
      expect(repairedShard.items).toHaveLength(1);
      expect(repairedShard.items[0].guid).toBe(twoArticles[0].guid);
      expect(repository.getFeedShardHealth(shrinking)).toBeNull();
    });

    it("counts the feeds this device has not loaded and has nothing to rebuild from", async () => {
      const settings = cloneSettings();
      settings.storageMode = "vault-shards-v2";
      settings.storageFolder = "RSS Data/Feeds";
      settings.feeds = [
        makeFeed({ feedId: "feed-1", items: [] }),
        makeFeed({ feedId: "feed-2", url: "https://example.com/two.xml" }),
      ];
      await app.vault.createFolder("RSS Data/Feeds");
      await vaultAdapter(app).write(
        "RSS Data/Feeds/feed-2.json",
        JSON.stringify({ version: 1, feedId: "feed-2", items: [makeItem()] }),
      );

      await repository.hydrateSettings(settings);

      expect(repository.countUnloadedFeeds(settings)).toBe(1);
    });

    it("does not create an empty user-state.json before sync delivers the real one", async () => {
      const settings = cloneSettings();
      settings.storageMode = "vault-shards-v2";
      settings.storageFolder = "RSS Data/Feeds";
      settings.metadataStorageFolder = "RSS Data";
      settings.feeds = [makeFeed({ feedId: "feed-1", items: [] })];

      await repository.hydrateSettings(settings);
      await repository.persistSettings(settings, saveData, {
        forceMetadata: true,
      });

      expect(await adapterHas("RSS Data/user-state.json")).toBe(false);
    });
  });

  describe("hidden storage folder detection", () => {
    it("flags a hidden storage folder when no feed's shard is present", async () => {
      const settings = cloneSettings();
      settings.storageMode = "vault-shards-v2";
      settings.storageFolder = ".rss-dashboard-data/feeds";
      settings.feeds = [
        makeFeed({ feedId: "feed-1", items: [] }),
        makeFeed({ feedId: "feed-2", items: [] }),
      ];

      await repository.hydrateSettings(settings);

      expect(repository.isShardFolderHiddenFromSync()).toBe(true);
    });

    it("does not flag a visible storage folder whose shards are missing", async () => {
      const settings = cloneSettings();
      settings.storageMode = "vault-shards-v2";
      settings.storageFolder = "rss-dashboard-data/feeds";
      settings.feeds = [makeFeed({ feedId: "feed-1", items: [] })];

      await repository.hydrateSettings(settings);

      expect(repository.isShardFolderHiddenFromSync()).toBe(false);
    });

    it("does not flag a hidden storage folder when some shards loaded", async () => {
      const settings = cloneSettings();
      settings.storageMode = "vault-shards-v2";
      settings.storageFolder = ".rss-dashboard-data/feeds";
      settings.feeds = [
        makeFeed({ feedId: "feed-1", items: [] }),
        makeFeed({ feedId: "feed-2", items: [] }),
      ];
      await app.vault.createFolder(".rss-dashboard-data/feeds");
      await vaultAdapter(app).write(
        ".rss-dashboard-data/feeds/feed-2.json",
        JSON.stringify({ version: 1, feedId: "feed-2", items: [] }),
      );

      await repository.hydrateSettings(settings);

      expect(repository.isShardFolderHiddenFromSync()).toBe(false);
    });
  });

  it("recreates a shard removed externally even when feed data is unchanged", async () => {
    const settings = cloneSettings();
    settings.storageMode = "vault-shards-v2";
    settings.storageFolder = "RSS Data/Feeds";
    settings.feeds = [makeFeed({ feedId: "feed-1" })];

    await repository.persistSettings(settings, saveData, {
      forceAllShards: true,
      forceMetadata: true,
    });
    await (
      app.vault.adapter as unknown as { remove(path: string): Promise<void> }
    ).remove("RSS Data/Feeds/feed-1.json");

    const result = await repository.persistSettings(settings, saveData);

    expect(result.shardWriteCount).toBe(1);
    expect(
      await (
        app.vault.adapter as unknown as {
          exists(path: string): Promise<boolean>;
        }
      ).exists("RSS Data/Feeds/feed-1.json"),
    ).toBe(true);
  });

  it("recreates a shard corrupted externally even when feed data is unchanged", async () => {
    const settings = cloneSettings();
    settings.storageMode = "vault-shards-v2";
    settings.storageFolder = "RSS Data/Feeds";
    settings.feeds = [makeFeed({ feedId: "feed-1" })];

    await repository.persistSettings(settings, saveData, {
      forceAllShards: true,
      forceMetadata: true,
    });
    await vaultAdapter(app).write("RSS Data/Feeds/feed-1.json", "not json");

    const result = await repository.persistSettings(settings, saveData);

    expect(result.shardWriteCount).toBe(1);
    expect(
      await vaultAdapter(app).read("RSS Data/Feeds/feed-1.json"),
    ).toContain('"feedId": "feed-1"');
    expect(repository.getFeedShardHealth(settings.feeds[0])).toBe("rebuilt");
  });

  it("repairs shards idempotently when the storage folder already exists", async () => {
    const settings = cloneSettings();
    settings.storageMode = "vault-shards-v2";
    settings.storageFolder = "RSS Data/Feeds";
    settings.feeds = [makeFeed({ feedId: "feed-1" })];

    await app.vault.createFolder("RSS Data/Feeds");

    await repository.repairVaultShards(settings, saveData);
    saveData.mockClear();

    await expect(
      repository.repairVaultShards(settings, saveData),
    ).resolves.toEqual({
      skippedFeedCount: 0,
    });
    expect(saveData).toHaveBeenCalledTimes(1);
  });

  it("builds a portable bundle with metadata and shards", () => {
    const settings = cloneSettings();
    settings.storageMode = "vault-shards";
    settings.storageFolder = "RSS Data/Feeds";
    settings.feeds = [makeFeed({ feedId: "feed-1" })];

    const bundle = repository.buildPortableDataBundle(settings);

    expect(bundle.metadata.storageMode).toBe("vault-shards");
    expect(bundle.metadata.feeds[0]).not.toHaveProperty("items");
    expect(bundle.shards).toHaveLength(1);
    expect(bundle.markdownMirrorFallbackPlanned).toBe(true);
  });

  it("builds a feed bundle with feeds, folders, tags, and shards but no app settings", () => {
    const settings = cloneSettings();
    settings.storageMode = "vault-shards";
    settings.storageFolder = "RSS Data/Feeds";
    settings.feeds = [makeFeed({ feedId: "feed-1" })];
    settings.availableTags = [{ name: "example-tag", color: "#ffffff" }];

    const bundle = repository.buildFeedBundle(settings);

    expect(bundle.feeds).toHaveLength(1);
    expect(bundle.feeds[0]).not.toHaveProperty("items");
    expect(bundle.feeds[0].feedId).toBe("feed-1");
    expect(bundle.folders).toEqual(settings.folders);
    expect(bundle.availableTags).toEqual(settings.availableTags);
    expect(bundle.shards).toHaveLength(1);
    expect(bundle.shards[0].feedId).toBe("feed-1");
    expect(bundle).not.toHaveProperty("storageMode");
    expect(bundle).not.toHaveProperty("display");
    expect(bundle).not.toHaveProperty("autoBackup");
  });

  it("builds a settings bundle with app preferences but no feeds, folders, or tags", () => {
    const settings = cloneSettings();
    settings.storageMode = "vault-shards";
    settings.storageFolder = "RSS Data/Feeds";
    settings.feeds = [makeFeed({ feedId: "feed-1" })];
    settings.availableTags = [{ name: "example-tag", color: "#ffffff" }];

    const bundle = repository.buildSettingsBundle(settings);

    expect(bundle.settings.storageMode).toBe("vault-shards");
    expect(bundle.settings.autoBackup).toEqual(settings.autoBackup);
    expect(bundle.settings).not.toHaveProperty("feeds");
    expect(bundle.settings).not.toHaveProperty("folders");
    expect(bundle.settings).not.toHaveProperty("availableTags");
  });

  it("composes the portable data bundle from the feed bundle and settings bundle unchanged", () => {
    const settings = cloneSettings();
    settings.storageMode = "vault-shards";
    settings.storageFolder = "RSS Data/Feeds";
    settings.feeds = [makeFeed({ feedId: "feed-1" })];
    settings.availableTags = [{ name: "example-tag", color: "#ffffff" }];

    const feedBundle = repository.buildFeedBundle(settings);
    const settingsBundle = repository.buildSettingsBundle(settings);
    const portableBundle = repository.buildPortableDataBundle(settings);

    expect(portableBundle.storageMode).toBe(settings.storageMode);
    expect(portableBundle.storageFolder).toBe(settings.storageFolder);
    expect(portableBundle.metadataStorageMode).toBe(
      settingsBundle.metadataStorageMode,
    );
    expect(portableBundle.metadataStorageFolder).toBe(
      settingsBundle.metadataStorageFolder,
    );
    expect(portableBundle.metadata.feeds).toEqual(feedBundle.feeds);
    expect(portableBundle.metadata.folders).toEqual(feedBundle.folders);
    expect(portableBundle.metadata.availableTags).toEqual(
      feedBundle.availableTags,
    );
    expect(portableBundle.metadata.autoBackup).toEqual(
      settingsBundle.settings.autoBackup,
    );
    expect(portableBundle.shards).toHaveLength(feedBundle.shards.length);
    expect(portableBundle.shards[0].feedId).toBe(feedBundle.shards[0].feedId);
    expect(portableBundle.shards[0].items).toEqual(feedBundle.shards[0].items);
    expect(portableBundle.markdownMirrorFallbackPlanned).toBe(true);
  });

  it("imports a portable bundle and restores metadata plus shard items", async () => {
    const settings = cloneSettings();
    settings.storageMode = "vault-shards-v2";
    settings.storageFolder = "Receiving Data/Feeds";
    settings.feeds = [makeFeed({ feedId: "old-feed", items: [] })];

    const bundle = {
      version: 1,
      exportedAt: Date.now(),
      storageMode: "vault-shards-v2",
      metadata: {
        ...cloneSettings(),
        storageMode: "vault-shards-v2",
        storageFolder: "Imported Data/Feeds",
        feeds: [
          {
            ...makeFeed({
              feedId: "feed-1",
              title: "Imported Feed",
              url: "https://example.com/imported.xml",
              items: [],
            }),
          },
        ].map((feed) => {
          const { items: _items, ...persisted } = feed;
          void _items;
          return persisted;
        }),
      },
      shards: [
        {
          version: 1,
          feedId: "feed-1",
          feedUrl: "https://example.com/imported.xml",
          updatedAt: Date.now(),
          items: [makeFeed().items[0]],
        },
      ],
      markdownMirrorFallbackPlanned: true,
    };

    await repository.importPortableDataBundle(bundle, settings, saveData);

    expect(settings.storageMode).toBe("vault-shards-v2");
    expect(settings.storageFolder).toBe("Imported Data/Feeds");
    expect(settings.feeds).toHaveLength(1);
    expect(settings.feeds[0].feedId).toBe("feed-1");
    expect(settings.feeds[0].items).toHaveLength(1);
    expect(
      await vaultAdapter(app).read("Imported Data/Feeds/feed-1.json"),
    ).toContain('"feedId": "feed-1"');
  });

  it("imports a Legacy JSON bundle into the receiving v2 storage locations", async () => {
    const sourceSettings = cloneSettings();
    sourceSettings.storageMode = "legacy-json";
    sourceSettings.storageFolder = "Legacy Data/Feeds";
    sourceSettings.metadataStorageMode = "vault-location";
    sourceSettings.metadataStorageFolder = "Legacy Data";
    sourceSettings.feeds = [makeFeed({ feedId: "feed-1" })];
    const bundle = repository.buildPortableDataBundle(sourceSettings);

    const receivingSettings = cloneSettings();
    receivingSettings.storageMode = "vault-shards-v2";
    receivingSettings.storageFolder = "Receiving Data/Feeds";
    receivingSettings.metadataStorageMode = "vault-location";
    receivingSettings.metadataStorageFolder = "Receiving Data";

    await repository.importPortableDataBundle(
      bundle,
      receivingSettings,
      saveData,
    );

    expect(receivingSettings.storageMode).toBe("vault-shards-v2");
    expect(receivingSettings.storageFolder).toBe("Receiving Data/Feeds");
    expect(receivingSettings.metadataStorageMode).toBe("vault-location");
    expect(receivingSettings.metadataStorageFolder).toBe("Receiving Data");
    expect(
      await vaultAdapter(app).read("Receiving Data/Feeds/feed-1.json"),
    ).toContain('"feedId": "feed-1"');
    await expect(
      vaultAdapter(app).read("Legacy Data/Feeds/feed-1.json"),
    ).rejects.toThrow();
  });

  describe("two-way FreshRSS sync in a portable bundle (#2282)", () => {
    const inFile = {
      endpoint: "https://file.example/api/greader.php",
      remoteUserId: "file-user",
      enabledAt: 1,
    };
    const inVault = {
      endpoint: "https://vault.example/api/greader.php",
      remoteUserId: "vault-user",
      enabledAt: 2,
    };

    function makeVault(): RssDashboardSettings {
      const settings = cloneSettings();
      settings.storageMode = "vault-shards-v2";
      settings.feeds = [makeFeed({ feedId: "feed-1" })];
      return settings;
    }

    function makeBundleWithSyncOn() {
      const source = makeVault();
      source.freshRssTwoWay = inFile;
      source.maxItems = 123;
      const bundle = repository.buildPortableDataBundle(source);
      expect(bundle.metadata.freshRssTwoWay).toEqual(inFile);
      return bundle;
    }

    it("stays off, while the other preferences are restored", async () => {
      const settings = makeVault();

      await repository.importPortableDataBundle(
        makeBundleWithSyncOn(),
        settings,
        saveData,
      );

      expect(settings.freshRssTwoWay).toBeUndefined();
      expect(settings.maxItems).toBe(123);
    });

    it("stays on for this vault's own account", async () => {
      const settings = makeVault();
      settings.freshRssTwoWay = inVault;

      await repository.importPortableDataBundle(
        makeBundleWithSyncOn(),
        settings,
        saveData,
      );

      expect(settings.freshRssTwoWay).toEqual(inVault);
    });

    it("stays off when the import fails and is undone", async () => {
      const settings = makeVault();
      const failingSave = vi
        .fn(async (_data: unknown) => {})
        .mockRejectedValueOnce(new Error("save failed"));

      await expect(
        repository.importPortableDataBundle(
          makeBundleWithSyncOn(),
          settings,
          failingSave,
        ),
      ).rejects.toThrow("save failed");

      expect(settings.freshRssTwoWay).toBeUndefined();
    });
  });

  it("rejects portable bundle imports with unsupported schema versions", async () => {
    const settings = cloneSettings();
    settings.storageMode = "vault-shards-v2";
    settings.feeds = [makeFeed({ feedId: "feed-1" })];

    await expect(
      repository.importPortableDataBundle(
        {
          version: 999,
          exportedAt: Date.now(),
          storageMode: "vault-shards",
          metadata: {
            ...cloneSettings(),
            feeds: [],
          },
          shards: [],
          markdownMirrorFallbackPlanned: true,
        },
        settings,
        saveData,
      ),
    ).rejects.toThrow("Unsupported portable bundle version");
  });

  it("restores previous settings when import persistence fails", async () => {
    const settings = cloneSettings();
    settings.storageMode = "vault-shards-v2";
    settings.storageFolder = "Receiving Data/Feeds";
    settings.feeds = [makeFeed({ feedId: "legacy-feed" })];

    const bundle = {
      version: 1,
      exportedAt: Date.now(),
      storageMode: "vault-shards-v2",
      metadata: {
        ...cloneSettings(),
        storageMode: "vault-shards-v2",
        storageFolder: "Imported Data/Feeds",
        feeds: [
          {
            ...makeFeed({
              feedId: "feed-1",
              title: "Imported Feed",
              items: [],
            }),
          },
        ].map((feed) => {
          const { items: _items, ...persisted } = feed;
          void _items;
          return persisted;
        }),
      },
      shards: [
        {
          version: 1,
          feedId: "feed-1",
          feedUrl: "https://example.com/feed.xml",
          updatedAt: Date.now(),
          items: [makeFeed().items[0]],
        },
      ],
      markdownMirrorFallbackPlanned: true,
    };

    saveData
      .mockRejectedValueOnce(new Error("save failed"))
      .mockResolvedValue(undefined);

    await expect(
      repository.importPortableDataBundle(bundle, settings, saveData),
    ).rejects.toThrow("save failed");

    expect(settings.storageMode).toBe("vault-shards-v2");
    expect(settings.storageFolder).toBe("Receiving Data/Feeds");
    expect(settings.feeds[0].feedId).toBe("legacy-feed");
    expect(settings.feeds[0].items).toHaveLength(1);
  });

  describe("importFeedBundle", () => {
    it("applies feeds, folders, and tags but leaves app settings untouched", async () => {
      const settings = cloneSettings();
      settings.storageMode = "vault-shards-v2";
      settings.autoBackup = { ...BACKUP_ALL };
      settings.feeds = [makeFeed({ feedId: "old-feed", items: [] })];

      const bundle = {
        version: 1,
        exportedAt: Date.now(),
        feeds: [
          {
            ...makeFeed({
              feedId: "feed-1",
              title: "Imported Feed",
              url: "https://example.com/imported.xml",
            }),
          },
        ].map((feed) => {
          const { items: _items, ...persisted } = feed;
          void _items;
          return persisted;
        }),
        folders: [
          {
            name: "Imported Folder",
            subfolders: [],
            createdAt: Date.now(),
            modifiedAt: Date.now(),
          },
        ],
        availableTags: [{ name: "imported-tag", color: "#123456" }],
        shards: [
          {
            version: 1,
            feedId: "feed-1",
            feedUrl: "https://example.com/imported.xml",
            updatedAt: Date.now(),
            items: [makeFeed().items[0]],
          },
        ],
      };

      await repository.importFeedBundle(bundle, settings, saveData);

      expect(settings.feeds).toHaveLength(1);
      expect(settings.feeds[0].feedId).toBe("feed-1");
      expect(settings.feeds[0].items).toHaveLength(1);
      expect(settings.folders).toEqual(bundle.folders);
      expect(settings.availableTags).toEqual(bundle.availableTags);
      expect(settings.storageMode).toBe("vault-shards-v2");
      expect(settings.autoBackup).toEqual(BACKUP_ALL);
    });

    it("ignores settings-shaped fields present in the input", async () => {
      const settings = cloneSettings();
      settings.storageMode = "vault-shards-v2";
      settings.autoBackup = { ...BACKUP_ALL };
      settings.feeds = [makeFeed({ feedId: "old-feed", items: [] })];

      const bundle = {
        version: 1,
        exportedAt: Date.now(),
        feeds: [],
        folders: [],
        availableTags: [],
        shards: [],
        storageMode: "vault-shards",
        autoBackup: { ...BACKUP_NONE },
      };

      await repository.importFeedBundle(bundle, settings, saveData);

      expect(settings.storageMode).toBe("vault-shards-v2");
      expect(settings.autoBackup).toEqual(BACKUP_ALL);
    });

    it("rejects feed bundle imports with unsupported schema versions", async () => {
      const settings = cloneSettings();
      settings.feeds = [makeFeed({ feedId: "feed-1" })];

      await expect(
        repository.importFeedBundle(
          {
            version: 999,
            exportedAt: Date.now(),
            feeds: [],
            folders: [],
            availableTags: [],
            shards: [],
          },
          settings,
          saveData,
        ),
      ).rejects.toThrow("Unsupported feed bundle version");
    });

    it("restores previous feeds, folders, and tags when persistence fails", async () => {
      const settings = cloneSettings();
      settings.storageMode = "vault-shards-v2";
      settings.feeds = [makeFeed({ feedId: "legacy-feed" })];
      const previousFolders = cloneSettings().folders;
      const previousTags = [{ name: "kept-tag", color: "#000000" }];
      settings.availableTags = previousTags;

      const bundle = {
        version: 1,
        exportedAt: Date.now(),
        feeds: [
          {
            ...makeFeed({ feedId: "feed-1", items: [] }),
          },
        ].map((feed) => {
          const { items: _items, ...persisted } = feed;
          void _items;
          return persisted;
        }),
        folders: [
          {
            name: "New Folder",
            subfolders: [],
            createdAt: Date.now(),
            modifiedAt: Date.now(),
          },
        ],
        availableTags: [{ name: "new-tag", color: "#ffffff" }],
        shards: [
          {
            version: 1,
            feedId: "feed-1",
            feedUrl: "https://example.com/feed.xml",
            updatedAt: Date.now(),
            items: [makeFeed().items[0]],
          },
        ],
      };

      saveData
        .mockRejectedValueOnce(new Error("save failed"))
        .mockResolvedValue(undefined);

      await expect(
        repository.importFeedBundle(bundle, settings, saveData),
      ).rejects.toThrow("save failed");

      expect(settings.feeds[0].feedId).toBe("legacy-feed");
      expect(settings.folders).toEqual(previousFolders);
      expect(settings.availableTags).toEqual(previousTags);
    });

    it("round-trips a feed bundle exported via buildFeedBundle with no data loss", async () => {
      const settings = cloneSettings();
      settings.storageMode = "vault-shards-v2";
      settings.storageFolder = "RSS Data/Feeds";
      settings.feeds = [makeFeed({ feedId: "feed-1" })];
      settings.availableTags = [{ name: "example-tag", color: "#ffffff" }];

      const bundle = repository.buildFeedBundle(settings);

      const target = cloneSettings();
      target.storageMode = "vault-shards-v2";
      target.storageFolder = "RSS Data/Feeds";
      target.feeds = [];
      target.availableTags = [];

      await repository.importFeedBundle(bundle, target, saveData);

      expect(target.feeds).toHaveLength(1);
      expect(target.feeds[0].feedId).toBe("feed-1");
      expect(target.feeds[0].items).toEqual(settings.feeds[0].items);
      expect(target.folders).toEqual(settings.folders);
      expect(target.availableTags).toEqual(settings.availableTags);
    });
  });

  describe("a bundle from a device with another config folder (#2028)", () => {
    const OWN = ".obsidian/plugins/rss-dashboard";
    const OTHER = ".obsidian-mobile/plugins/rss-dashboard";

    function receiver(): RssDashboardSettings {
      const receiving = cloneSettings();
      receiving.storageMode = "vault-shards-v2";
      receiving.storageFolder = `${OWN}/data/feeds`;
      receiving.metadataStorageMode = "vault-location";
      receiving.metadataStorageFolder = `${OWN}/data`;
      receiving.autoBackup = { ...BACKUP_NONE };
      return receiving;
    }

    function sender(storage: string, metadata: string): RssDashboardSettings {
      const source = cloneSettings();
      source.storageMode = "vault-shards-v2";
      source.storageFolder = storage;
      source.metadataStorageMode = "vault-location";
      source.metadataStorageFolder = metadata;
      source.feeds = [makeFeed({ feedId: "feed-1" })];
      return source;
    }

    beforeEach(() => {
      // The repository learns this device's plugin folder from the settings
      // store through this call; an import maps paths only after it.
      repository.configureDeviceLocalJournal({
        pluginDir: OWN,
        pluginId: "rss-dashboard",
        isPersistenceSuppressed: () => false,
        getStorageMode: () => "vault-shards-v2",
      });
    });

    it("lands a portable data bundle in this device's plugin folder", async () => {
      const bundle = repository.buildPortableDataBundle(
        sender(`${OTHER}/data/feeds`, `${OTHER}/data`),
      );
      const receiving = receiver();

      await repository.importPortableDataBundle(bundle, receiving, saveData);

      expect(receiving.storageFolder).toBe(`${OWN}/data/feeds`);
      expect(receiving.metadataStorageFolder).toBe(`${OWN}/data`);
      expect(
        await vaultAdapter(app).read(`${OWN}/data/feeds/feed-1.json`),
      ).toContain('"feedId": "feed-1"');
    });

    it("lands a settings bundle in this device's plugin folder", async () => {
      const bundle = repository.buildSettingsBundle(
        sender(`${OTHER}/data/feeds`, `${OTHER}/data`),
      );
      const receiving = receiver();

      await repository.importSettingsBundle(bundle, receiving, saveData);

      expect(receiving.storageFolder).toBe(`${OWN}/data/feeds`);
      expect(receiving.metadataStorageFolder).toBe(`${OWN}/data`);
    });

    it("keeps a vault folder the sender chose, even when it contains plugins/rss-dashboard", async () => {
      const chosen = "Notes/plugins/rss-dashboard";
      const bundle = repository.buildSettingsBundle(
        sender(`${chosen}/feeds`, chosen),
      );
      const receiving = receiver();

      await repository.importSettingsBundle(bundle, receiving, saveData);

      expect(receiving.storageFolder).toBe(`${chosen}/feeds`);
      expect(receiving.metadataStorageFolder).toBe(chosen);
    });
  });

  describe("importSettingsBundle", () => {
    it("keeps receiving v2 locations when importing Legacy JSON settings", async () => {
      const sourceSettings = cloneSettings();
      sourceSettings.storageMode = "legacy-json";
      sourceSettings.storageFolder = "Legacy Data/Feeds";
      sourceSettings.metadataStorageMode = "vault-location";
      sourceSettings.metadataStorageFolder = "Legacy Data";
      const bundle = repository.buildSettingsBundle(sourceSettings);

      const receivingSettings = cloneSettings();
      receivingSettings.storageMode = "vault-shards-v2";
      receivingSettings.storageFolder = "Receiving Data/Feeds";
      receivingSettings.metadataStorageMode = "vault-location";
      receivingSettings.metadataStorageFolder = "Receiving Data";

      await repository.importSettingsBundle(
        bundle,
        receivingSettings,
        saveData,
      );

      expect(receivingSettings.storageMode).toBe("vault-shards-v2");
      expect(receivingSettings.storageFolder).toBe("Receiving Data/Feeds");
      expect(receivingSettings.metadataStorageMode).toBe("vault-location");
      expect(receivingSettings.metadataStorageFolder).toBe("Receiving Data");
    });

    it("applies app settings but leaves feeds, folders, and tags untouched", async () => {
      const settings = cloneSettings();
      settings.storageMode = "vault-shards-v2";
      settings.storageFolder = "Current Data/Feeds";
      settings.metadataStorageMode = "vault-location";
      settings.metadataStorageFolder = "Current Data";
      settings.autoBackup = { ...BACKUP_NONE };
      const previousFeeds = [makeFeed({ feedId: "kept-feed" })];
      settings.feeds = previousFeeds;
      const previousFolders = settings.folders;
      const previousTags = settings.availableTags;

      const bundle = {
        version: 1,
        exportedAt: Date.now(),
        metadataStorageMode: "vault-location" as const,
        metadataStorageFolder: "RSS Data/Meta",
        settings: {
          ...cloneSettings(),
          storageMode: "vault-shards-v2" as const,
          storageFolder: "RSS Data/Feeds",
          autoBackup: { ...BACKUP_ALL },
        },
      };
      delete (bundle.settings as unknown as Record<string, unknown>).feeds;
      delete (bundle.settings as unknown as Record<string, unknown>).folders;
      delete (bundle.settings as unknown as Record<string, unknown>)
        .availableTags;

      await repository.importSettingsBundle(bundle, settings, saveData);

      expect(settings.storageMode).toBe("vault-shards-v2");
      expect(settings.storageFolder).toBe("RSS Data/Feeds");
      expect(settings.autoBackup).toEqual(BACKUP_ALL);
      expect(settings.metadataStorageMode).toBe("vault-location");
      expect(settings.metadataStorageFolder).toBe("RSS Data/Meta");
      expect(settings.feeds).toBe(previousFeeds);
      expect(settings.folders).toEqual(previousFolders);
      expect(settings.availableTags).toEqual(previousTags);
    });

    it("ignores feed, folder, and tag-shaped fields present in the input", async () => {
      const settings = cloneSettings();
      const previousFeeds = [makeFeed({ feedId: "kept-feed" })];
      settings.feeds = previousFeeds;

      const bundle = {
        version: 1,
        exportedAt: Date.now(),
        settings: cloneSettings(),
      };
      (bundle.settings as unknown as Record<string, unknown>).feeds = [
        makeFeed({ feedId: "smuggled-feed" }),
      ];
      (bundle.settings as unknown as Record<string, unknown>).folders = [];
      (bundle.settings as unknown as Record<string, unknown>).availableTags =
        [];

      await repository.importSettingsBundle(bundle, settings, saveData);

      expect(settings.feeds).toBe(previousFeeds);
      expect(settings.feeds[0].feedId).toBe("kept-feed");
    });

    it("rejects settings bundle imports with unsupported schema versions", async () => {
      const settings = cloneSettings();

      await expect(
        repository.importSettingsBundle(
          {
            version: 999,
            exportedAt: Date.now(),
            settings: cloneSettings(),
          },
          settings,
          saveData,
        ),
      ).rejects.toThrow("Unsupported settings bundle version");
    });

    it("restores previous app settings when persistence fails", async () => {
      const settings = cloneSettings();
      settings.storageMode = "vault-shards-v2";
      settings.autoBackup = { ...BACKUP_NONE };
      settings.feeds = [makeFeed({ feedId: "kept-feed" })];

      const bundle = {
        version: 1,
        exportedAt: Date.now(),
        settings: {
          ...cloneSettings(),
          storageMode: "vault-shards-v2" as const,
          autoBackup: { ...BACKUP_ALL },
        },
      };

      saveData
        .mockRejectedValueOnce(new Error("save failed"))
        .mockResolvedValue(undefined);

      await expect(
        repository.importSettingsBundle(bundle, settings, saveData),
      ).rejects.toThrow("save failed");

      expect(settings.storageMode).toBe("vault-shards-v2");
      expect(settings.autoBackup).toEqual(BACKUP_NONE);
      expect(settings.feeds[0].feedId).toBe("kept-feed");
    });

    it("keeps the keys a partial settings group omits (#1214)", async () => {
      const settings = cloneSettings();
      settings.articleSaving = {
        ...settings.articleSaving,
        fetchTimeout: 42,
        saveVersion: "fetched",
      };
      const previousTemplates = settings.articleSaving.savedTemplates;
      const previousDefaultTemplate = settings.articleSaving.defaultTemplate;

      const bundleSettings = { ...cloneSettings() } as unknown as Record<
        string,
        unknown
      >;
      delete bundleSettings.feeds;
      delete bundleSettings.folders;
      delete bundleSettings.availableTags;
      bundleSettings.articleSaving = { defaultFolder: "saved-articles/" };
      delete bundleSettings.media;

      await repository.importSettingsBundle(
        { version: 1, exportedAt: Date.now(), settings: bundleSettings },
        settings,
        saveData,
      );

      expect(settings.articleSaving.defaultFolder).toBe("saved-articles/");
      expect(settings.articleSaving.fetchTimeout).toBe(42);
      expect(settings.articleSaving.saveVersion).toBe("fetched");
      expect(settings.articleSaving.defaultTemplate).toBe(
        previousDefaultTemplate,
      );
      expect(settings.articleSaving.savedTemplates).toEqual(previousTemplates);
      expect(settings.media).toEqual(cloneSettings().media);
    });

    it("restores whole nested groups when persistence fails after a partial-group merge (#1214)", async () => {
      const settings = cloneSettings();
      settings.articleSaving = { ...settings.articleSaving, fetchTimeout: 42 };
      const bundleSettings = { ...cloneSettings() } as unknown as Record<
        string,
        unknown
      >;
      bundleSettings.articleSaving = { defaultFolder: "saved-articles/" };
      saveData
        .mockRejectedValueOnce(new Error("save failed"))
        .mockResolvedValue(undefined);

      await expect(
        repository.importSettingsBundle(
          { version: 1, exportedAt: Date.now(), settings: bundleSettings },
          settings,
          saveData,
        ),
      ).rejects.toThrow("save failed");

      expect(settings.articleSaving.fetchTimeout).toBe(42);
      expect(settings.articleSaving.defaultFolder).toBe(
        cloneSettings().articleSaving.defaultFolder,
      );
    });

    it("round-trips a settings bundle exported via buildSettingsBundle with no data loss", async () => {
      const settings = cloneSettings();
      settings.storageMode = "vault-shards-v2";
      settings.storageFolder = "RSS Data/Feeds";
      settings.autoBackup = { ...BACKUP_ALL };

      const bundle = repository.buildSettingsBundle(settings);

      const target = cloneSettings();
      target.feeds = [makeFeed({ feedId: "kept-feed" })];

      await repository.importSettingsBundle(bundle, target, saveData);

      expect(target.storageMode).toBe("vault-shards-v2");
      expect(target.storageFolder).toBe("RSS Data/Feeds");
      expect(target.autoBackup).toEqual(BACKUP_ALL);
      expect(target.feeds[0].feedId).toBe("kept-feed");
    });
  });
});

describe("findOrphanedUserState", () => {
  let app: App;
  let repository: FeedStorageRepository;

  function stubExists(result: boolean) {
    const adapter = app.vault.adapter as unknown as {
      exists: (path: string) => Promise<boolean>;
    };
    return vi.spyOn(adapter, "exists").mockResolvedValue(result);
  }

  beforeEach(() => {
    app = App.createMock();
    repository = new FeedStorageRepository(app);
  });

  it("reports nothing while shard storage v2 is active, since the file is in use", async () => {
    const settings = cloneSettings();
    settings.storageMode = "vault-shards-v2";
    settings.metadataStorageFolder = ".rss-dashboard-data";
    stubExists(true);

    await expect(
      repository.findOrphanedUserState(settings),
    ).resolves.toBeNull();
  });

  it("reports the leftover file after reverting to legacy JSON", async () => {
    const settings = cloneSettings();
    settings.storageMode = "legacy-json";
    settings.metadataStorageFolder = ".rss-dashboard-data";
    stubExists(true);

    await expect(repository.findOrphanedUserState(settings)).resolves.toBe(
      ".rss-dashboard-data/user-state.json",
    );
  });

  it("reports the leftover file after stepping down to shard storage v1", async () => {
    const settings = cloneSettings();
    settings.storageMode = "vault-shards";
    settings.metadataStorageFolder = ".rss-dashboard-data";
    stubExists(true);

    await expect(repository.findOrphanedUserState(settings)).resolves.toBe(
      ".rss-dashboard-data/user-state.json",
    );
  });

  it("reports nothing when no such file is present", async () => {
    const settings = cloneSettings();
    settings.storageMode = "legacy-json";
    settings.metadataStorageFolder = ".rss-dashboard-data";
    stubExists(false);

    await expect(
      repository.findOrphanedUserState(settings),
    ).resolves.toBeNull();
  });

  it("falls back to the default metadata folder when none is configured", async () => {
    const settings = cloneSettings();
    settings.storageMode = "legacy-json";
    settings.metadataStorageFolder = "";
    stubExists(true);

    await expect(repository.findOrphanedUserState(settings)).resolves.toBe(
      ".rss-dashboard-data/user-state.json",
    );
  });
});

describe("shard storage v2 user-state.json persistence (issue #278)", () => {
  let app: App;
  let repository: FeedStorageRepository;
  const userStatePath = ".rss-dashboard-data/user-state.json";

  beforeEach(async () => {
    vi.restoreAllMocks();
    app = App.createMock();
    repository = new FeedStorageRepository(app);
    // The folders the tests seed shard and user-state files into.
    await app.vault.adapter.mkdir(".rss-dashboard-data/feeds");
  });

  function v2Settings(): RssDashboardSettings {
    const settings = cloneSettings();
    settings.storageMode = "vault-shards-v2";
    settings.metadataStorageFolder = ".rss-dashboard-data";
    return settings;
  }

  async function readUserState(): Promise<{
    version: number;
    states: Record<
      string,
      {
        read?: boolean;
        starred?: boolean;
        tags?: unknown[];
        saved?: boolean;
        savedFilePath?: string;
        playbackProgress?: {
          position: number;
          duration: number;
          lastUpdated: number;
        };
      }
    >;
    unattributedLegacyStates?: Record<
      string,
      { read?: boolean; starred?: boolean }
    >;
    missingSinceByStateKey?: Record<string, number>;
    unattributedFirstObservedAtByGuid?: Record<string, number>;
    unrecognizedFeedSinceByFeedId?: Record<string, number>;
  }> {
    const raw = await vaultAdapter(app).read(userStatePath);
    return JSON.parse(raw) as {
      version: number;
      states: Record<
        string,
        {
          read?: boolean;
          starred?: boolean;
          tags?: unknown[];
          saved?: boolean;
          savedFilePath?: string;
          playbackProgress?: {
            position: number;
            duration: number;
            lastUpdated: number;
          };
        }
      >;
      unattributedLegacyStates?: Record<
        string,
        { read?: boolean; starred?: boolean }
      >;
      missingSinceByStateKey?: Record<string, number>;
      unattributedFirstObservedAtByGuid?: Record<string, number>;
      unrecognizedFeedSinceByFeedId?: Record<string, number>;
    };
  }

  async function writeFeedShard(
    settings: RssDashboardSettings,
    feedId: string,
    items: Feed["items"],
  ): Promise<void> {
    await vaultAdapter(app).write(
      `${settings.storageFolder}/${feedId}.json`,
      JSON.stringify({
        version: 1,
        feedId,
        feedUrl: "https://example.com/feed.xml",
        updatedAt: Date.now(),
        items,
      }),
    );
  }

  it("does not drop a feed's article state when its shard is corrupt and it hydrates with no items", async () => {
    const settings = v2Settings();
    settings.feeds = [
      makeFeed({ feedId: "feed-ok", items: [] }),
      makeFeed({ feedId: "feed-corrupt", items: [] }),
    ];

    await vaultAdapter(app).write(
      ".rss-dashboard-data/feeds/feed-corrupt.json",
      "{not valid json",
    );
    await vaultAdapter(app).write(
      userStatePath,
      JSON.stringify({
        version: 2,
        states: { "feed-corrupt:guid-1": { starred: true } },
      }),
    );

    await repository.hydrateSettings(settings);
    await repository.saveUserStateFromFeeds(settings);

    const written = await readUserState();
    expect(written.states["feed-corrupt:guid-1"]).toMatchObject({
      starred: true,
    });
  });

  it("keeps state when a corrupt shard leaves a stale in-memory item list in place", async () => {
    const settings = v2Settings();
    // The feed already has items in memory (defaults) when its shard fails.
    const staleItem = { ...makeFeed().items[0], guid: "guid-1" };
    settings.feeds = [makeFeed({ feedId: "feed-1", items: [staleItem] })];

    await vaultAdapter(app).write(
      ".rss-dashboard-data/feeds/feed-1.json",
      "{not valid json",
    );
    await vaultAdapter(app).write(
      userStatePath,
      JSON.stringify({
        version: 2,
        states: { "feed-1:guid-1": { read: true, starred: true } },
      }),
    );

    await repository.hydrateSettings(settings);
    await repository.saveUserStateFromFeeds(settings);

    const written = await readUserState();
    expect(written.states["feed-1:guid-1"]).toMatchObject({
      read: true,
      starred: true,
    });
    expect(settings.feeds[0].items[0].read).toBe(true);
  });

  it("does not drop state for an item that real retention pruning removed from a feed", async () => {
    const settings = v2Settings();
    const saveData = vi
      .fn<(...args: unknown[]) => Promise<void>>()
      .mockResolvedValue(undefined);
    const base = makeFeed().items[0];
    const oldItem = {
      ...base,
      guid: "guid-old",
      pubDate: "2020-01-01T00:00:00Z",
      read: true,
    };
    const newItem = {
      ...base,
      guid: "guid-new",
      pubDate: "2026-01-01T00:00:00Z",
    };
    const feed = makeFeed({
      feedId: "feed-1",
      maxItemsLimit: 1,
      items: [oldItem, newItem],
    });
    settings.feeds = [feed];

    await repository.persistSettings(settings, saveData);
    expect((await readUserState()).states["feed-1:guid-old"]).toMatchObject({
      read: true,
    });

    settings.feeds = [applyFeedRetentionLimits(feed)];
    expect(settings.feeds[0].items.map((item) => item.guid)).toEqual([
      "guid-new",
    ]);

    await repository.persistSettings(settings, saveData);

    expect((await readUserState()).states["feed-1:guid-old"]).toMatchObject({
      read: true,
    });
  });

  it("migrates version-2 state values to version 4 without changing them", async () => {
    const settings = v2Settings();
    settings.storageFolder = ".rss-dashboard-data/feeds";
    settings.feeds = [makeFeed({ feedId: "feed-1", items: [] })];
    const state = {
      read: false,
      starred: true,
      tags: [],
      saved: true,
      savedFilePath: "Saved/article.md",
      playbackProgress: { position: 12, duration: 60, lastUpdated: 42 },
    };

    await vaultAdapter(app).write(
      userStatePath,
      JSON.stringify({ version: 2, states: { "feed-1:guid-1": state } }),
    );

    await repository.saveUserStateFromFeeds(settings);

    const written = await readUserState();
    expect(written.version).toBe(5);
    expect(written.states["feed-1:guid-1"]).toEqual(state);
  });

  it("starts and expires missing-state cleanup only after a proved empty shard", async () => {
    const settings = v2Settings();
    settings.storageFolder = ".rss-dashboard-data/feeds";
    settings.feeds = [makeFeed({ feedId: "feed-1", items: [] })];
    const baseTime = Date.parse("2026-01-01T00:00:00Z");
    const horizon = 90 * 24 * 60 * 60 * 1000;
    vi.spyOn(Date, "now").mockReturnValue(baseTime);

    await writeFeedShard(settings, "feed-1", []);
    await vaultAdapter(app).write(
      userStatePath,
      JSON.stringify({
        version: 2,
        states: { "feed-1:guid-old": { starred: true } },
      }),
    );

    await repository.hydrateSettings(settings);
    await repository.saveUserStateFromFeeds(settings);
    let written = await readUserState();
    expect(written.states["feed-1:guid-old"]).toEqual({ starred: true });
    expect(written.missingSinceByStateKey?.["feed-1:guid-old"]).toBe(baseTime);

    vi.spyOn(Date, "now").mockReturnValue(baseTime + horizon - 1);
    await repository.saveUserStateFromFeeds(settings);
    expect((await readUserState()).states["feed-1:guid-old"]).toEqual({
      starred: true,
    });

    vi.spyOn(Date, "now").mockReturnValue(baseTime + horizon);
    await repository.saveUserStateFromFeeds(settings);
    written = await readUserState();
    expect(written.states["feed-1:guid-old"]).toBeUndefined();
    expect(written.missingSinceByStateKey?.["feed-1:guid-old"]).toBeUndefined();
  });

  it("expires every supported article-state signal through the same lifecycle", async () => {
    const settings = v2Settings();
    settings.storageFolder = ".rss-dashboard-data/feeds";
    settings.feeds = [makeFeed({ feedId: "feed-1", items: [] })];
    const states = {
      "feed-1:read": { read: true },
      "feed-1:starred": { starred: true },
      "feed-1:tagged": { tags: [{ name: "keep", color: "#fff" }] },
      "feed-1:saved": { saved: true },
      "feed-1:saved-file": { savedFilePath: "Saved/article.md" },
      "feed-1:playback": {
        playbackProgress: { position: 12, duration: 60, lastUpdated: 42 },
      },
    };
    const baseTime = Date.parse("2026-01-01T00:00:00Z");
    const horizon = 90 * 24 * 60 * 60 * 1000;
    vi.spyOn(Date, "now").mockReturnValue(baseTime);

    await writeFeedShard(settings, "feed-1", []);
    await vaultAdapter(app).write(
      userStatePath,
      JSON.stringify({ version: 2, states }),
    );
    await repository.hydrateSettings(settings);
    await repository.saveUserStateFromFeeds(settings);

    vi.spyOn(Date, "now").mockReturnValue(baseTime + horizon);
    await repository.saveUserStateFromFeeds(settings);

    expect((await readUserState()).states).toEqual({});
  });

  it("clears a missing marker when a later proved hydrate contains the article", async () => {
    const settings = v2Settings();
    settings.storageFolder = ".rss-dashboard-data/feeds";
    settings.feeds = [makeFeed({ feedId: "feed-1", items: [] })];
    const baseTime = Date.parse("2026-01-01T00:00:00Z");
    vi.spyOn(Date, "now").mockReturnValue(baseTime);

    await writeFeedShard(settings, "feed-1", []);
    await vaultAdapter(app).write(
      userStatePath,
      JSON.stringify({
        version: 2,
        states: { "feed-1:guid-reappeared": { starred: true } },
      }),
    );
    await repository.hydrateSettings(settings);
    await repository.saveUserStateFromFeeds(settings);
    expect(
      (await readUserState()).missingSinceByStateKey?.[
        "feed-1:guid-reappeared"
      ],
    ).toBe(baseTime);

    await writeFeedShard(settings, "feed-1", [
      { ...makeFeed().items[0], guid: "guid-reappeared" },
    ]);
    await repository.hydrateSettings(settings);
    await repository.saveUserStateFromFeeds(settings);

    const written = await readUserState();
    expect(written.states["feed-1:guid-reappeared"]).toMatchObject({
      starred: true,
    });
    expect(
      written.missingSinceByStateKey?.["feed-1:guid-reappeared"],
    ).toBeUndefined();
  });

  it.each(["missing", "corrupt", "never-hydrated"] as const)(
    "preserves state and creates no deletion metadata for a %s shard",
    async (shardStatus) => {
      const settings = v2Settings();
      settings.storageFolder = ".rss-dashboard-data/feeds";
      settings.feeds = [makeFeed({ feedId: "feed-1", items: [] })];
      await vaultAdapter(app).write(
        userStatePath,
        JSON.stringify({
          version: 2,
          states: { "feed-1:guid-preserved": { starred: true } },
        }),
      );
      if (shardStatus === "corrupt") {
        await vaultAdapter(app).write(
          ".rss-dashboard-data/feeds/feed-1.json",
          "{not valid json",
        );
      }
      if (shardStatus !== "never-hydrated") {
        await repository.hydrateSettings(settings);
      }

      await repository.saveUserStateFromFeeds(settings);

      const written = await readUserState();
      expect(written.states["feed-1:guid-preserved"]).toEqual({
        starred: true,
      });
      expect(written.missingSinceByStateKey).toBeUndefined();
    },
  );

  it("never overwrites a user-state.json that exists but cannot be read", async () => {
    const settings = v2Settings();
    settings.feeds = [
      makeFeed({
        feedId: "feed-1",
        items: [{ ...makeFeed().items[0], guid: "guid-1", starred: true }],
      }),
    ];
    const corrupt = "{not valid json";
    await vaultAdapter(app).write(userStatePath, corrupt);

    await repository.saveUserStateFromFeeds(settings);

    expect(await vaultAdapter(app).read(userStatePath)).toBe(corrupt);
  });

  it("keeps a read-then-unread article unread after a real persist and rehydrate", async () => {
    const settings = v2Settings();
    const saveData = vi
      .fn<(...args: unknown[]) => Promise<void>>()
      .mockResolvedValue(undefined);
    const item = { ...makeFeed().items[0], guid: "guid-toggle", read: true };
    settings.feeds = [makeFeed({ feedId: "feed-1", items: [item] })];

    await repository.persistSettings(settings, saveData);
    item.read = false;
    await repository.persistSettings(settings, saveData);

    expect((await readUserState()).states["feed-1:guid-toggle"].read).toBe(
      false,
    );

    // A fresh repository stands in for a restart: nothing is remembered but
    // what was written to the vault.
    const restarted = new FeedStorageRepository(app);
    const reloaded = v2Settings();
    reloaded.feeds = [makeFeed({ feedId: "feed-1", items: [] })];
    await restarted.hydrateSettings(reloaded);

    expect(reloaded.feeds[0].items[0].guid).toBe("guid-toggle");
    expect(reloaded.feeds[0].items[0].read).toBe(false);
  });

  it("preserves starred state and tags independently across a real persist and rehydrate (GH Issue #334)", async () => {
    const settings = v2Settings();
    const saveData = vi
      .fn<(...args: unknown[]) => Promise<void>>()
      .mockResolvedValue(undefined);
    const item: FeedItem = {
      ...makeFeed().items[0],
      guid: "guid-star-tag-independence",
      starred: false,
      tags: [],
    };
    settings.feeds = [makeFeed({ feedId: "feed-1", items: [item] })];

    // Tag the article without starring it; the tag must survive on its own.
    item.tags = [{ name: "Favorite", color: "#111111" }];
    await repository.persistSettings(settings, saveData);

    let written = await readUserState();
    expect(written.states["feed-1:guid-star-tag-independence"]).toEqual({
      read: false,
      starred: false,
      saved: false,
      tags: [{ name: "Favorite", color: "#111111" }],
    });

    // Star the article without touching its tags; both must now persist.
    item.starred = true;
    await repository.persistSettings(settings, saveData);

    written = await readUserState();
    expect(written.states["feed-1:guid-star-tag-independence"]).toEqual({
      read: false,
      starred: true,
      saved: false,
      tags: [{ name: "Favorite", color: "#111111" }],
    });

    // Unstar the article; its tag must be untouched by the star change.
    item.starred = false;
    await repository.persistSettings(settings, saveData);

    written = await readUserState();
    expect(written.states["feed-1:guid-star-tag-independence"]).toEqual({
      read: false,
      starred: false,
      saved: false,
      tags: [{ name: "Favorite", color: "#111111" }],
    });

    // A fresh repository stands in for a restart: nothing is remembered but
    // what was written to the vault.
    const restarted = new FeedStorageRepository(app);
    const reloaded = v2Settings();
    reloaded.feeds = [makeFeed({ feedId: "feed-1", items: [] })];
    await restarted.hydrateSettings(reloaded);

    expect(reloaded.feeds[0].items[0].guid).toBe("guid-star-tag-independence");
    expect(reloaded.feeds[0].items[0].starred).toBe(false);
    expect(reloaded.feeds[0].items[0].tags).toEqual([
      { name: "Favorite", color: "#111111" },
    ]);
  });

  describe("feed removal versus unrecognized feed state (issue #374)", () => {
    const saveData = vi
      .fn<(...args: unknown[]) => Promise<void>>()
      .mockResolvedValue(undefined);

    it("keeps article state for a feed this device has never had", async () => {
      const settings = v2Settings();
      settings.feeds = [makeFeed({ feedId: "feed-kept", items: [] })];

      await vaultAdapter(app).write(
        userStatePath,
        JSON.stringify({
          version: 2,
          states: {
            "feed-kept:guid-1": { starred: true },
            "feed-elsewhere:guid-1": { starred: true },
          },
        }),
      );

      await repository.persistSettings(settings, saveData);

      const written = await readUserState();
      expect(written.states["feed-kept:guid-1"]).toEqual({ starred: true });
      expect(written.states["feed-elsewhere:guid-1"]).toEqual({
        starred: true,
      });
    });

    it("never lets two devices with different feed lists erase each other's state", async () => {
      // Two repositories over one vault stand in for two devices, or two
      // plugin folders, sharing user-state.json but not their feed lists.
      const desktop = v2Settings();
      desktop.feeds = [
        makeFeed({
          feedId: "desktop-feed",
          items: [makeItem({ guid: "desktop-guid", read: true })],
        }),
      ];
      const phone = v2Settings();
      phone.feeds = [
        makeFeed({
          feedId: "phone-feed",
          url: "https://example.com/phone.xml",
          items: [makeItem({ guid: "phone-guid", starred: true })],
        }),
      ];
      const phoneRepository = new FeedStorageRepository(app);

      await repository.persistSettings(desktop, saveData);
      await phoneRepository.persistSettings(phone, saveData);
      await repository.persistSettings(desktop, saveData);

      const written = await readUserState();
      expect(written.states["desktop-feed:desktop-guid"]?.read).toBe(true);
      expect(written.states["phone-feed:phone-guid"]?.starred).toBe(true);
    });

    it("removes a feed's article state and shard as soon as this device removes the feed", async () => {
      const settings = v2Settings();
      settings.storageFolder = ".rss-dashboard-data/feeds";
      settings.feeds = [
        makeFeed({
          feedId: "feed-kept",
          items: [makeItem({ guid: "kept-guid", starred: true })],
        }),
        makeFeed({
          feedId: "feed-removed",
          url: "https://example.com/removed.xml",
          items: [makeItem({ guid: "removed-guid", starred: true })],
        }),
      ];
      await repository.persistSettings(settings, saveData);

      settings.feeds = settings.feeds.filter(
        (f) => f.feedId !== "feed-removed",
      );
      await repository.persistSettings(settings, saveData);

      const written = await readUserState();
      expect(written.states["feed-kept:kept-guid"]?.starred).toBe(true);
      expect(written.states["feed-removed:removed-guid"]).toBeUndefined();
      expect(
        await (
          app.vault.adapter as unknown as {
            exists: (path: string) => Promise<boolean>;
          }
        ).exists(".rss-dashboard-data/feeds/feed-removed.json"),
      ).toBe(false);
    });

    function threeStarredFeeds(): Feed[] {
      return ["feed-a", "feed-b", "feed-c"].map((feedId) =>
        makeFeed({
          feedId,
          url: `https://example.com/${feedId}.xml`,
          folder: feedId === "feed-a" ? "Keep" : "Drop",
          items: [makeItem({ guid: `${feedId}-guid`, starred: true })],
        }),
      );
    }

    it("removes the state of every feed when a folder of feeds is deleted at once", async () => {
      const settings = v2Settings();
      settings.feeds = threeStarredFeeds();
      await repository.persistSettings(settings, saveData);

      settings.feeds = settings.feeds.filter((f) => f.folder !== "Drop");
      await repository.persistSettings(settings, saveData);

      const written = await readUserState();
      expect(Object.keys(written.states)).toEqual(["feed-a:feed-a-guid"]);
    });

    it("removes nothing when the sidebar re-sorts the same feeds", async () => {
      const settings = v2Settings();
      settings.feeds = threeStarredFeeds();
      await repository.persistSettings(settings, saveData);

      // Sorting a folder filters its feeds out, then pushes them back sorted.
      const dropFeeds = settings.feeds.filter((f) => f.folder === "Drop");
      settings.feeds = settings.feeds.filter((f) => f.folder !== "Drop");
      settings.feeds.push(...dropFeeds.reverse());
      await repository.persistSettings(settings, saveData);

      const written = await readUserState();
      expect(Object.keys(written.states).sort()).toEqual([
        "feed-a:feed-a-guid",
        "feed-b:feed-b-guid",
        "feed-c:feed-c-guid",
      ]);
    });

    it("keeps a feed's state when a synced feed list without it is reloaded", async () => {
      const settings = v2Settings();
      settings.feeds = threeStarredFeeds();
      await repository.persistSettings(settings, saveData);

      // Another device's data.json arrives without feed-c and is reloaded.
      const reloaded = v2Settings();
      reloaded.feeds = threeStarredFeeds().filter((f) => f.feedId !== "feed-c");
      await repository.hydrateSettings(reloaded);
      await repository.persistSettings(reloaded, saveData);

      const written = await readUserState();
      expect(written.states["feed-c:feed-c-guid"]).toEqual({
        read: false,
        starred: true,
        saved: false,
      });
    });

    it("applies a removal on the next successful save when the first save was skipped", async () => {
      const settings = v2Settings();
      settings.feeds = threeStarredFeeds();
      await repository.persistSettings(settings, saveData);
      const healthy = await vaultAdapter(app).read(userStatePath);

      // An unreadable user-state.json is never overwritten, so the save that
      // follows the removal is skipped.
      await vaultAdapter(app).write(userStatePath, "{ not json");
      settings.feeds = settings.feeds.filter((f) => f.feedId !== "feed-c");
      await repository.persistSettings(settings, saveData);
      expect(await vaultAdapter(app).read(userStatePath)).toBe("{ not json");

      await vaultAdapter(app).write(userStatePath, healthy);
      await repository.persistSettings(settings, saveData);

      const written = await readUserState();
      expect(written.states["feed-c:feed-c-guid"]).toBeUndefined();
      expect(written.states["feed-b:feed-b-guid"]?.starred).toBe(true);
    });

    describe("replacing the feed list is not a feed removal", () => {
      function exportOf(feeds: Feed[]): RssDashboardSettings {
        const exported = v2Settings();
        exported.feeds = JSON.parse(JSON.stringify(feeds)) as Feed[];
        return exported;
      }

      it("keeps state for a feed that a feed bundle import drops", async () => {
        const settings = v2Settings();
        settings.feeds = threeStarredFeeds();
        await repository.persistSettings(settings, saveData);
        const bundle = repository.buildFeedBundle(
          exportOf(settings.feeds.filter((f) => f.feedId !== "feed-c")),
        );

        await repository.importFeedBundle(bundle, settings, saveData);

        const written = await readUserState();
        expect(written.states["feed-c:feed-c-guid"]?.starred).toBe(true);
        expect(written.unrecognizedFeedSinceByFeedId?.["feed-c"]).toEqual(
          expect.any(Number),
        );
      });

      it("keeps state for a feed that a portable data bundle import drops, and still deletes its shard", async () => {
        const settings = v2Settings();
        settings.storageFolder = ".rss-dashboard-data/feeds";
        settings.feeds = threeStarredFeeds();
        await repository.persistSettings(settings, saveData);
        const exported = exportOf(
          settings.feeds.filter((f) => f.feedId !== "feed-c"),
        );
        exported.storageFolder = settings.storageFolder;
        const bundle = repository.buildPortableDataBundle(exported);

        await repository.importPortableDataBundle(bundle, settings, saveData);

        const written = await readUserState();
        expect(written.states["feed-c:feed-c-guid"]?.starred).toBe(true);
        expect(
          await (
            app.vault.adapter as unknown as {
              exists: (path: string) => Promise<boolean>;
            }
          ).exists(".rss-dashboard-data/feeds/feed-c.json"),
        ).toBe(false);
      });

      it("brings a dropped feed's state back when a later import lists the feed again", async () => {
        const settings = v2Settings();
        settings.feeds = threeStarredFeeds();
        await repository.persistSettings(settings, saveData);
        const fullBundle = repository.buildFeedBundle(exportOf(settings.feeds));
        const partialBundle = repository.buildFeedBundle(
          exportOf(settings.feeds.filter((f) => f.feedId !== "feed-c")),
        );

        await repository.importFeedBundle(partialBundle, settings, saveData);
        await repository.importFeedBundle(fullBundle, settings, saveData);

        const written = await readUserState();
        expect(written.states["feed-c:feed-c-guid"]?.starred).toBe(true);
        expect(written.unrecognizedFeedSinceByFeedId).toBeUndefined();
      });

      it("still treats a delete after an import as a feed removal", async () => {
        const settings = v2Settings();
        settings.feeds = threeStarredFeeds();
        await repository.persistSettings(settings, saveData);
        await repository.importFeedBundle(
          repository.buildFeedBundle(exportOf(settings.feeds)),
          settings,
          saveData,
        );

        settings.feeds = settings.feeds.filter((f) => f.feedId !== "feed-b");
        await repository.persistSettings(settings, saveData);

        const written = await readUserState();
        expect(written.states["feed-b:feed-b-guid"]).toBeUndefined();
      });
    });

    describe("expiry of unrecognized feed state", () => {
      const baseTime = Date.parse("2026-01-01T00:00:00Z");
      const horizon = 90 * 24 * 60 * 60 * 1000;

      async function seedStateFor(feedIds: string[]): Promise<void> {
        await vaultAdapter(app).write(
          userStatePath,
          JSON.stringify({
            version: 3,
            states: Object.fromEntries(
              feedIds.map((feedId) => [`${feedId}:guid-1`, { starred: true }]),
            ),
          }),
        );
      }

      function feedWithoutItems(feedId: string): Feed {
        return makeFeed({
          feedId,
          url: `https://example.com/${feedId}.xml`,
          items: [],
        });
      }

      it("expires state for a feed this device never lists once 90 days pass", async () => {
        const settings = v2Settings();
        settings.feeds = [feedWithoutItems("feed-here")];
        await seedStateFor(["feed-here", "feed-elsewhere"]);

        vi.spyOn(Date, "now").mockReturnValue(baseTime);
        await repository.persistSettings(settings, saveData);
        vi.spyOn(Date, "now").mockReturnValue(baseTime + horizon - 1);
        await repository.persistSettings(settings, saveData);
        expect((await readUserState()).states["feed-elsewhere:guid-1"]).toEqual(
          { starred: true },
        );

        vi.spyOn(Date, "now").mockReturnValue(baseTime + horizon);
        await repository.persistSettings(settings, saveData);

        const written = await readUserState();
        expect(written.states["feed-elsewhere:guid-1"]).toBeUndefined();
        expect(written.states["feed-here:guid-1"]).toEqual({ starred: true });
      });

      it("restarts the clock when an unrecognized feed joins this device's list and later leaves it", async () => {
        const settings = v2Settings();
        settings.feeds = [feedWithoutItems("feed-here")];
        await seedStateFor(["feed-here", "feed-arriving"]);

        vi.spyOn(Date, "now").mockReturnValue(baseTime);
        await repository.persistSettings(settings, saveData);

        // The synced feed list that includes the feed arrives 60 days later.
        const later = baseTime + horizon * (2 / 3);
        vi.spyOn(Date, "now").mockReturnValue(later);
        const arrived = v2Settings();
        arrived.feeds = [
          feedWithoutItems("feed-here"),
          feedWithoutItems("feed-arriving"),
        ];
        await repository.hydrateSettings(arrived);
        await repository.persistSettings(arrived, saveData);
        let written = await readUserState();
        expect(written.states["feed-arriving:guid-1"]).toEqual({
          starred: true,
        });
        expect(written.unrecognizedFeedSinceByFeedId).toBeUndefined();

        // A later reload drops it again: a fresh 90-day clock, not the old one.
        const dropped = v2Settings();
        dropped.feeds = [feedWithoutItems("feed-here")];
        await repository.hydrateSettings(dropped);
        await repository.persistSettings(dropped, saveData);
        vi.spyOn(Date, "now").mockReturnValue(baseTime + horizon);
        await repository.persistSettings(dropped, saveData);

        written = await readUserState();
        expect(written.states["feed-arriving:guid-1"]).toEqual({
          starred: true,
        });
        expect(written.unrecognizedFeedSinceByFeedId?.["feed-arriving"]).toBe(
          later,
        );
      });

      it("restarts the clock when the stored timestamp is not a valid time", async () => {
        const settings = v2Settings();
        settings.feeds = [feedWithoutItems("feed-here")];
        await vaultAdapter(app).write(
          userStatePath,
          JSON.stringify({
            version: 3,
            states: { "feed-elsewhere:guid-1": { starred: true } },
            unrecognizedFeedSinceByFeedId: { "feed-elsewhere": "soon" },
          }),
        );

        vi.spyOn(Date, "now").mockReturnValue(baseTime + horizon * 2);
        await repository.persistSettings(settings, saveData);

        const written = await readUserState();
        expect(written.states["feed-elsewhere:guid-1"]).toEqual({
          starred: true,
        });
        expect(written.unrecognizedFeedSinceByFeedId?.["feed-elsewhere"]).toBe(
          baseTime + horizon * 2,
        );
      });
    });

    it("keeps a removed feed's state when the feed returns before the removal is saved", async () => {
      const settings = v2Settings();
      settings.feeds = threeStarredFeeds();
      await repository.persistSettings(settings, saveData);
      const healthy = await vaultAdapter(app).read(userStatePath);

      await vaultAdapter(app).write(userStatePath, "{ not json");
      const removed = settings.feeds.find((f) => f.feedId === "feed-c") as Feed;
      settings.feeds = settings.feeds.filter((f) => f !== removed);
      await repository.persistSettings(settings, saveData);

      settings.feeds.push(removed);
      await vaultAdapter(app).write(userStatePath, healthy);
      await repository.persistSettings(settings, saveData);

      const written = await readUserState();
      expect(written.states["feed-c:feed-c-guid"]?.starred).toBe(true);
    });
  });

  it("does not clobber preserved state with default flags when a feed's items become available mid-session", async () => {
    const settings = v2Settings();
    // "feed-1" starts with no items in memory (its shard failed to read, or
    // hadn't synced yet), so its preserved state can't be applied to any
    // item by hydrateSettings this session.
    settings.feeds = [makeFeed({ feedId: "feed-1", items: [] })];

    await vaultAdapter(app).write(
      userStatePath,
      JSON.stringify({
        version: 2,
        states: {
          "feed-1:guid-1": { read: true, starred: true },
        },
      }),
    );

    // A save while the feed is still empty must preserve the entry untouched.
    await repository.saveUserStateFromFeeds(settings);
    let written = await readUserState();
    expect(written.states["feed-1:guid-1"]).toEqual({
      read: true,
      starred: true,
    });

    // The feed's shard now reads successfully mid-session (e.g. a refresh),
    // populating it with a freshly parsed item that carries only parser
    // defaults, not the previously persisted read/starred state.
    settings.feeds[0].items = [
      { ...makeFeed().items[0], guid: "guid-1", read: false, starred: false },
    ];

    await repository.saveUserStateFromFeeds(settings);
    written = await readUserState();

    expect(written.states["feed-1:guid-1"]).toEqual({
      read: true,
      starred: true,
    });
    expect(settings.feeds[0].items[0].read).toBe(true);
    expect(settings.feeds[0].items[0].starred).toBe(true);
  });

  it("keeps independent state for two feeds that carry an identical GUID", async () => {
    const settings = v2Settings();
    const sharedGuid = "https://example.com/shared-guid";
    settings.feeds = [
      makeFeed({
        feedId: "feed-a",
        items: [
          {
            ...makeFeed().items[0],
            guid: sharedGuid,
            starred: true,
            read: false,
          },
        ],
      }),
      makeFeed({
        feedId: "feed-b",
        items: [
          {
            ...makeFeed().items[0],
            guid: sharedGuid,
            starred: false,
            read: true,
          },
        ],
      }),
    ];

    await repository.saveUserStateFromFeeds(settings);

    const written = await readUserState();
    expect(written.states[`feed-a:${sharedGuid}`]).toMatchObject({
      starred: true,
      read: false,
    });
    expect(written.states[`feed-b:${sharedGuid}`]).toMatchObject({
      starred: false,
      read: true,
    });
  });

  it("persists an explicit false when an article is marked read then unread, and keeps the entry", async () => {
    const settings = v2Settings();
    const item = { ...makeFeed().items[0], guid: "guid-toggle", read: true };
    settings.feeds = [makeFeed({ feedId: "feed-1", items: [item] })];

    await repository.saveUserStateFromFeeds(settings);
    let written = await readUserState();
    expect(written.states["feed-1:guid-toggle"]).toMatchObject({ read: true });

    item.read = false;
    await repository.saveUserStateFromFeeds(settings);
    written = await readUserState();

    expect(written.states["feed-1:guid-toggle"]).toBeDefined();
    expect(written.states["feed-1:guid-toggle"].read).toBe(false);
  });

  it("re-hydrates an explicit unread state instead of treating the missing entry as never-read", async () => {
    const settings = v2Settings();
    settings.storageMode = "vault-shards-v2";
    const item = { ...makeFeed().items[0], guid: "guid-toggle", read: false };
    settings.feeds = [makeFeed({ feedId: "feed-1", items: [item] })];

    await vaultAdapter(app).write(
      userStatePath,
      JSON.stringify({
        version: 2,
        states: {
          "feed-1:guid-toggle": { read: false, starred: true },
        },
      }),
    );

    // Simulate another device's stale in-memory copy still marking it read,
    // then re-hydrating from the persisted (explicit-false) state.
    item.read = true;
    await repository.hydrateSettings(settings);

    expect(settings.feeds[0].items[0].read).toBe(false);
    expect(settings.feeds[0].items[0].starred).toBe(true);
  });

  it("migrates a legacy bare-GUID user-state.json to the feed-qualified shape without losing state", async () => {
    const settings = v2Settings();
    settings.storageFolder = ".rss-dashboard-data/feeds";
    const item = { ...makeFeed().items[0], guid: "guid-legacy" };
    settings.feeds = [makeFeed({ feedId: "feed-1", items: [] })];

    await vaultAdapter(app).write(
      ".rss-dashboard-data/feeds/feed-1.json",
      JSON.stringify({
        version: 1,
        feedId: "feed-1",
        feedUrl: settings.feeds[0].url,
        updatedAt: Date.now(),
        items: [item],
      }),
    );
    await vaultAdapter(app).write(
      userStatePath,
      JSON.stringify({
        version: 1,
        states: {
          "guid-legacy": { starred: true, read: true },
        },
      }),
    );

    await repository.hydrateSettings(settings);

    expect(settings.feeds[0].items[0].starred).toBe(true);
    expect(settings.feeds[0].items[0].read).toBe(true);

    await repository.saveUserStateFromFeeds(settings);
    const written = await readUserState();

    expect(written.version).toBe(5);
    expect(written.states["guid-legacy"]).toBeUndefined();
    expect(written.states["feed-1:guid-legacy"]).toMatchObject({
      starred: true,
      read: true,
    });
  });

  it("retains legacy bare-GUID state for a feed that has not hydrated yet, then attributes it once it does", async () => {
    const settings = v2Settings();
    // "feed-late" isn't configured/hydrated in this session yet.
    settings.feeds = [makeFeed({ feedId: "feed-ready", items: [] })];

    await vaultAdapter(app).write(
      userStatePath,
      JSON.stringify({
        version: 1,
        states: {
          "guid-late": { starred: true },
        },
      }),
    );

    await repository.saveUserStateFromFeeds(settings);
    let written = await readUserState();
    expect(written.states["guid-late"]).toBeUndefined();
    expect(written.unattributedLegacyStates?.["guid-late"]).toEqual({
      starred: true,
    });

    settings.feeds.push(
      makeFeed({
        feedId: "feed-late",
        items: [],
      }),
    );
    await writeFeedShard(settings, "feed-late", [
      { ...makeFeed().items[0], guid: "guid-late" },
    ]);
    await repository.hydrateSettings(settings);
    await repository.saveUserStateFromFeeds(settings);
    written = await readUserState();

    expect(written.states["feed-late:guid-late"]).toMatchObject({
      starred: true,
    });
    expect(written.unattributedLegacyStates?.["guid-late"]).toBeUndefined();
  });

  it("does not let an unproved in-memory item claim legacy state, then expires it", async () => {
    const settings = v2Settings();
    settings.storageFolder = ".rss-dashboard-data/feeds";
    settings.feeds = [
      makeFeed({
        feedId: "feed-stale",
        items: [{ ...makeFeed().items[0], guid: "guid-legacy" }],
      }),
    ];
    const baseTime = Date.parse("2026-01-01T00:00:00Z");
    const horizon = 90 * 24 * 60 * 60 * 1000;
    vi.spyOn(Date, "now").mockReturnValue(baseTime);
    await vaultAdapter(app).write(
      userStatePath,
      JSON.stringify({
        version: 1,
        states: { "guid-legacy": { starred: true } },
      }),
    );

    await repository.hydrateSettings(settings);
    await repository.saveUserStateFromFeeds(settings);
    let written = await readUserState();
    expect(written.states["feed-stale:guid-legacy"]).toBeUndefined();
    expect(written.unattributedLegacyStates?.["guid-legacy"]).toEqual({
      starred: true,
    });
    expect(written.unattributedFirstObservedAtByGuid?.["guid-legacy"]).toBe(
      baseTime,
    );

    vi.spyOn(Date, "now").mockReturnValue(baseTime + horizon);
    await repository.saveUserStateFromFeeds(settings);
    written = await readUserState();
    expect(written.unattributedLegacyStates?.["guid-legacy"]).toBeUndefined();
    expect(
      written.unattributedFirstObservedAtByGuid?.["guid-legacy"],
    ).toBeUndefined();
  });
});

describe("user-state.json health flag", () => {
  const userStatePath = ".rss-dashboard-data/user-state.json";
  let app: App;

  beforeEach(async () => {
    vi.restoreAllMocks();
    app = App.createMock();
    // The folder the tests seed user-state.json into.
    await app.vault.adapter.mkdir(".rss-dashboard-data");
  });

  function v2Settings(): RssDashboardSettings {
    const settings = cloneSettings();
    settings.storageMode = "vault-shards-v2";
    settings.feeds = [
      makeFeed({
        feedId: "feed-1",
        items: [{ ...makeFeed().items[0], guid: "guid-1", starred: true }],
      }),
    ];
    return settings;
  }

  it("reports unreadable and notifies once when hydrate finds a corrupt file", async () => {
    const onUserStateHealthChange = vi.fn();
    const repository = new FeedStorageRepository(app, {
      onUserStateHealthChange,
    });
    await vaultAdapter(app).write(userStatePath, "{not valid json");

    expect(repository.isUserStateUnreadable()).toBe(false);
    await repository.hydrateSettings(v2Settings());

    expect(repository.isUserStateUnreadable()).toBe(true);
    expect(onUserStateHealthChange).toHaveBeenCalledTimes(1);
  });

  it("keeps the flag set without re-notifying while the file stays corrupt", async () => {
    const onUserStateHealthChange = vi.fn();
    const repository = new FeedStorageRepository(app, {
      onUserStateHealthChange,
    });
    const settings = v2Settings();
    await vaultAdapter(app).write(userStatePath, "{not valid json");

    await repository.hydrateSettings(settings);
    await repository.saveUserStateFromFeeds(settings);
    await repository.saveUserStateFromFeeds(settings);

    expect(repository.isUserStateUnreadable()).toBe(true);
    expect(onUserStateHealthChange).toHaveBeenCalledTimes(1);
  });

  it("clears the flag and notifies once the file is readable again", async () => {
    const onUserStateHealthChange = vi.fn();
    const repository = new FeedStorageRepository(app, {
      onUserStateHealthChange,
    });
    const settings = v2Settings();
    await vaultAdapter(app).write(userStatePath, "{not valid json");
    await repository.hydrateSettings(settings);

    await vaultAdapter(app).write(
      userStatePath,
      JSON.stringify({ version: 2, states: {} }),
    );
    await repository.saveUserStateFromFeeds(settings);

    expect(repository.isUserStateUnreadable()).toBe(false);
    expect(onUserStateHealthChange).toHaveBeenCalledTimes(2);
  });

  it("stays healthy when there is simply no user-state.json yet", async () => {
    const onUserStateHealthChange = vi.fn();
    const repository = new FeedStorageRepository(app, {
      onUserStateHealthChange,
    });
    const settings = v2Settings();

    await repository.hydrateSettings(settings);
    await repository.saveUserStateFromFeeds(settings);

    expect(repository.isUserStateUnreadable()).toBe(false);
    expect(onUserStateHealthChange).not.toHaveBeenCalled();
  });
});

describe("removing a feed deletes its shard file", () => {
  let app: App;
  let repository: FeedStorageRepository;
  const saveData = vi
    .fn<(...args: unknown[]) => Promise<void>>()
    .mockResolvedValue(undefined);

  beforeEach(() => {
    vi.restoreAllMocks();
    app = App.createMock();
    repository = new FeedStorageRepository(app);
  });

  async function shardExists(feedId: string): Promise<boolean> {
    const adapter = app.vault.adapter as unknown as {
      exists: (path: string) => Promise<boolean>;
    };
    return adapter.exists(`.rss-dashboard-data/feeds/${feedId}.json`);
  }

  for (const storageMode of ["vault-shards-v2"] as const) {
    it(`removes the shard from disk after the feed is deleted (${storageMode})`, async () => {
      const settings = cloneSettings();
      settings.storageMode = storageMode;
      settings.feeds = [
        makeFeed({ feedId: "feed-keep" }),
        makeFeed({
          feedId: "feed-delete",
          url: "https://example.com/other.xml",
        }),
      ];

      await repository.persistSettings(settings, saveData);
      expect(await shardExists("feed-delete")).toBe(true);

      settings.feeds = settings.feeds.filter((f) => f.feedId !== "feed-delete");
      await repository.persistSettings(settings, saveData);

      expect(await shardExists("feed-delete")).toBe(false);
      expect(await shardExists("feed-keep")).toBe(true);
    });
  }

  it("removes shards from the previous folder when the storage folder changes", async () => {
    const settings = cloneSettings();
    settings.storageMode = "vault-shards-v2";
    settings.feeds = [makeFeed({ feedId: "feed-1" })];

    await repository.persistSettings(settings, saveData);
    expect(await shardExists("feed-1")).toBe(true);

    settings.storageFolder = ".rss-dashboard-data/moved-feeds";
    await repository.persistSettings(settings, saveData);

    expect(await shardExists("feed-1")).toBe(false);
    const adapter = app.vault.adapter as unknown as {
      exists: (path: string) => Promise<boolean>;
    };
    expect(
      await adapter.exists(".rss-dashboard-data/moved-feeds/feed-1.json"),
    ).toBe(true);
  });

  describe("the previous storage folder after a folder change", () => {
    const adapter = () =>
      app.vault.adapter as unknown as {
        exists: (path: string) => Promise<boolean>;
        write: (path: string, content: string) => Promise<void>;
      };

    async function moveFeeds(from: string, to: string, extraFile?: string) {
      const settings = cloneSettings();
      settings.storageMode = "vault-shards-v2";
      settings.storageFolder = from;
      settings.metadataStorageFolder = ".rss-dashboard-data";
      settings.feeds = [makeFeed({ feedId: "feed-1" })];
      await repository.persistSettings(settings, saveData);
      if (extraFile) await adapter().write(extraFile, "user content");

      settings.storageFolder = to;
      await repository.persistSettings(settings, saveData);
    }

    it("is removed once the move leaves it empty", async () => {
      await moveFeeds(".rss-dashboard-data/feeds", ".rss-test/feeds");

      expect(await adapter().exists(".rss-dashboard-data/feeds")).toBe(false);
      expect(await adapter().exists(".rss-test/feeds/feed-1.json")).toBe(true);
    });

    it("keeps its parent while the parent still holds user-state.json", async () => {
      await moveFeeds(
        ".rss-dashboard-data/feeds",
        ".rss-test/feeds",
        ".rss-dashboard-data/user-state.json",
      );

      expect(
        await adapter().exists(".rss-dashboard-data/user-state.json"),
      ).toBe(true);
      expect(await adapter().exists(".rss-dashboard-data")).toBe(true);
    });

    it("removes a parent folder the move left empty", async () => {
      await moveFeeds(".rss-test/feeds", ".rss-test2/feeds");

      expect(await adapter().exists(".rss-test")).toBe(false);
    });

    it("sends a visible folder to the user's trash rather than deleting it", async () => {
      const trashFile = vi.spyOn(app.fileManager, "trashFile");

      await moveFeeds("RSS Data/Feeds", "RSS Data/Moved");

      expect(trashFile).toHaveBeenCalledWith(
        expect.objectContaining({ path: "RSS Data/Feeds" }),
      );
      expect(await adapter().exists("RSS Data/Feeds")).toBe(false);
    });

    it("is kept when it still contains a file that is not a moved shard", async () => {
      await moveFeeds(
        ".rss-dashboard-data/feeds",
        ".rss-test/feeds",
        ".rss-dashboard-data/feeds/notes.txt",
      );

      expect(
        await adapter().exists(".rss-dashboard-data/feeds/notes.txt"),
      ).toBe(true);
    });
  });

  it("still trashes an indexed shard through the file manager", async () => {
    const settings = cloneSettings();
    settings.storageMode = "vault-shards-v2";
    settings.storageFolder = "RSS Data/Feeds";
    settings.feeds = [
      makeFeed({ feedId: "feed-keep" }),
      makeFeed({ feedId: "feed-delete", url: "https://example.com/other.xml" }),
    ];
    await repository.persistSettings(settings, saveData);

    // Outside a dot-folder Obsidian indexes the file, giving it a TFile. The
    // stub doesn't index adapter writes, so recreate the shard through the vault.
    await app.vault.adapter.remove("RSS Data/Feeds/feed-delete.json");
    await app.vault.create("RSS Data/Feeds/feed-delete.json", "{}");
    const trashSpy = vi.spyOn(app.fileManager, "trashFile");
    const removeSpy = vi.spyOn(app.vault.adapter, "remove");

    settings.feeds = settings.feeds.filter((f) => f.feedId !== "feed-delete");
    await repository.persistSettings(settings, saveData);

    expect(trashSpy).toHaveBeenCalledTimes(1);
    expect(removeSpy).not.toHaveBeenCalled();
    expect(
      await app.vault.adapter.exists("RSS Data/Feeds/feed-delete.json"),
    ).toBe(false);
  });
});
