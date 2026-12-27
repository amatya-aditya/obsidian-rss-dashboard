import { describe, expect, it, vi } from "vitest";
import { App } from "obsidian";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type RssDashboardSettings,
} from "../../../src/types/types";
import type { FreshRssHttpClient } from "../../../src/services/freshrss-connection-service";
import type { FreshRssSidecarFile } from "../../../src/services/freshrss-connection-scope-repository";
import { FreshRssSyncCoordinator } from "../../../src/services/freshrss-sync-coordinator";
import { digestSettings } from "../../../src/services/settings-group-merge";
import { loadAndNormalizeSettings } from "../../../src/utils/settings-normalization";
import { FeedStorageRepository } from "../../../src/services/feed-storage-repository";
import {
  createFeedShard,
  getFeedShardPath,
} from "../../../src/services/feed-storage-shard";
import { FreshRssConnectionScopeRepository } from "../../../src/services/freshrss-connection-scope-repository";

const endpoint = "https://reader.example.test/greader.php";
const scope = { endpoint, remoteUserId: "remote-user" };
const credentials = { username: "reader", apiPassword: "api-secret" };

function makeSettings(): RssDashboardSettings {
  const settings = structuredClone(DEFAULT_SETTINGS);
  settings.storageMode = "vault-shards-v2";
  settings.metadataStorageMode = "vault-location";
  settings.metadataStorageFolder = "metadata";
  settings.metadataStorageSchemaVersion = 2;
  settings.media.defaultRssFolder = "Imported RSS";
  return settings;
}

function makeFeed(overrides: Partial<Feed> = {}): Feed {
  return {
    feedId: "local-only-feed",
    title: "Keep my local feed",
    url: "https://local.example.test/rss.xml",
    folder: "Local folder",
    items: [],
    lastUpdated: 10,
    ...overrides,
  };
}

function makeSidecar(): FreshRssSidecarFile {
  return {
    version: 2,
    scope,
    pendingFacetMutations: [],
    feedBindings: [],
    articleBindings: [],
    checkpoints: [],
    continuations: [],
  };
}

function makeOwner(signal = new AbortController().signal) {
  return {
    signal,
    beginCommit: vi.fn(),
    throwIfInactive: vi.fn(() => {
      if (signal.aborted) throw new Error("sync stopped");
    }),
  };
}

describe("FreshRSS inbound sync", () => {
  it("imports bounded article history into Core and records its remote bindings", async () => {
    const settings = makeSettings();
    settings.feeds = [makeFeed()];
    const sidecar = makeSidecar();
    const request = vi
      .fn<FreshRssHttpClient["request"]>()
      .mockResolvedValueOnce({ status: 200, text: "Auth=session-token" })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ userId: scope.remoteUserId }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({
          subscriptions: [
            {
              id: "feed/6",
              title: "Remote title",
              url: "https://feed.example.test/rss.xml",
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ itemRefs: [{ id: "article/42" }] }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({
          items: [
            {
              id: "article/42",
              title: "New article",
              alternate: [{ href: "https://article.example.test/42" }],
              content: { content: "<p>Article body</p>" },
              published: 1_800_000_000,
            },
          ],
        }),
      });
    const commitEvents: string[] = [];
    const saveSettings = vi.fn(async () => {
      commitEvents.push("settings");
    });
    const sidecarRepository = {
      read: vi.fn(async () => sidecar),
      write: vi.fn(async (next: FreshRssSidecarFile) => {
        commitEvents.push("sidecar");
        Object.assign(sidecar, next);
      }),
    };
    const owner = makeOwner();
    const queueEvents: string[][] = [];
    const autoQueue = vi.fn((arrived: readonly { feedUrl: string }[]) => {
      queueEvents.push([...commitEvents]);
      return arrived.length;
    });
    const coordinator = new FreshRssSyncCoordinator({
      httpClient: { request },
      getSettings: () => settings,
      saveSettings,
      verifyPersistedFeeds: async () => {
        commitEvents.push("verified");
      },
      sidecarRepository,
      autoQueue,
    });

    await expect(
      coordinator.run({ endpoint, credentials, scope, owner }),
    ).resolves.toMatchObject({
      queuedCount: 1,
      outcome: "synced",
      createdFeedCount: 1,
      linkedFeedCount: 0,
      importedArticleCount: 1,
      partial: false,
    });

    expect(settings.feeds).toHaveLength(2);
    expect(settings.feeds[0]).toMatchObject({
      feedId: "local-only-feed",
      title: "Keep my local feed",
      folder: "Local folder",
    });
    expect(settings.feeds[1]).toMatchObject({
      title: "Remote title",
      url: "https://feed.example.test/rss.xml",
      folder: "Imported RSS",
      items: [
        {
          guid: "article/42",
          title: "New article",
          link: "https://article.example.test/42",
          description: "<p>Article body</p>",
          read: false,
        },
      ],
    });
    // The merge of a synced file sees no edit once another device loaded it (#2271).
    const pulled = structuredClone(settings.feeds.slice(1));
    const loaded = loadAndNormalizeSettings({
      ...settings,
      feeds: structuredClone(pulled),
    });
    expect(digestSettings({ feeds: loaded.feeds }).feeds).toEqual(
      digestSettings({ feeds: pulled }).feeds,
    );
    expect(sidecar.feedBindings).toEqual([
      { feedId: settings.feeds[1]?.feedId, remoteSubscriptionId: "feed/6" },
    ]);
    expect(sidecar.articleBindings).toEqual([
      {
        feedId: settings.feeds[1]?.feedId,
        guid: "article/42",
        remoteArticleId: "article/42",
      },
    ]);
    expect(sidecar.checkpoints).toHaveLength(1);
    // The queue takes the new article after the commit, in a save of its own.
    expect(autoQueue).toHaveBeenCalledExactlyOnceWith([
      { feedUrl: "https://feed.example.test/rss.xml", guid: "article/42" },
    ]);
    expect(queueEvents).toEqual([["settings", "verified", "sidecar"]]);
    expect(commitEvents).toEqual([
      "settings",
      "verified",
      "sidecar",
      "settings",
    ]);
    expect(owner.beginCommit).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "https://reader.example.test/greader.php/reader/api/0/stream/items/ids?output=json&n=50&s=feed%2F6",
        signal: owner.signal,
      }),
    );
  });

  it("continues beyond 50 IDs in the same refresh and deduplicates a repeat pull", async () => {
    const settings = makeSettings();
    settings.maxItems = 100;
    const sidecar = makeSidecar();
    const canonicalId = (decimalId: number) =>
      `tag:google.com,2005:reader/item/${decimalId.toString(16).padStart(16, "0")}`;
    const subscriptionResponse = JSON.stringify({
      subscriptions: [
        {
          id: "feed/6",
          title: "Remote title",
          url: "https://feed.example.test/rss.xml",
        },
      ],
    });
    const request = vi.fn<FreshRssHttpClient["request"]>();
    const queueRun = (includeContents: boolean) => {
      const responses = [
        { status: 200, text: "Auth=session-token" },
        { status: 200, text: JSON.stringify({ userId: scope.remoteUserId }) },
        { status: 200, text: subscriptionResponse },
        {
          status: 200,
          text: JSON.stringify({
            itemRefs: Array.from({ length: 50 }, (_, index) => ({
              id: String(index + 1),
            })),
            continuation: "next-page",
          }),
        },
      ];
      if (includeContents) {
        responses.push({
          status: 200,
          text: JSON.stringify({
            items: Array.from({ length: 50 }, (_, index) => ({
              id: canonicalId(index + 1),
              title: `Article ${index + 1}`,
              alternate: [
                { href: `https://article.example.test/${index + 1}` },
              ],
            })),
          }),
        });
      }
      responses.push({
        status: 200,
        text: JSON.stringify({
          itemRefs: Array.from({ length: 5 }, (_, index) => ({
            id: String(index + 51),
          })),
        }),
      });
      if (includeContents) {
        responses.push({
          status: 200,
          text: JSON.stringify({
            items: Array.from({ length: 5 }, (_, index) => ({
              id: canonicalId(index + 51),
              title: `Article ${index + 51}`,
              alternate: [
                { href: `https://article.example.test/${index + 51}` },
              ],
            })),
          }),
        });
      }
      for (const response of responses) {
        request.mockResolvedValueOnce(response);
      }
    };
    queueRun(true);
    queueRun(false);
    const coordinator = new FreshRssSyncCoordinator({
      httpClient: { request },
      getSettings: () => settings,
      saveSettings: vi.fn(async () => undefined),
      verifyPersistedFeeds: async () => undefined,
      sidecarRepository: {
        read: vi.fn(async () => sidecar),
        write: vi.fn(async (next: FreshRssSidecarFile) => {
          Object.assign(sidecar, next);
        }),
      },
    });

    await expect(
      coordinator.run({ endpoint, credentials, scope, owner: makeOwner() }),
    ).resolves.toMatchObject({
      outcome: "synced",
      importedArticleCount: 55,
      partial: false,
    });
    await expect(
      coordinator.run({ endpoint, credentials, scope, owner: makeOwner() }),
    ).resolves.toMatchObject({
      outcome: "synced",
      importedArticleCount: 0,
      partial: false,
    });

    expect(settings.feeds[0]?.items).toHaveLength(55);
    expect(sidecar.articleBindings).toHaveLength(55);
    expect(
      sidecar.articleBindings.map((binding) => binding.remoteArticleId),
    ).toEqual(Array.from({ length: 55 }, (_, index) => canonicalId(index + 1)));
    expect(sidecar.continuations).toEqual([]);
    expect(sidecar.checkpoints).toHaveLength(1);
    const idRequests = request.mock.calls.filter(([requestOptions]) =>
      requestOptions.url.includes("/stream/items/ids?"),
    );
    // The repeat pull stops at the newest article of the completed pull.
    expect(idRequests).toHaveLength(3);
    expect(idRequests[1]?.[0].url).toContain("&c=next-page");
    expect(
      request.mock.calls.filter(([requestOptions]) =>
        requestOptions.url.endsWith("/stream/items/contents"),
      ),
    ).toHaveLength(2);
    expect(request.mock.calls[4]?.[0].body).toContain("i=1");
    expect(request.mock.calls[4]?.[0].body).toContain("i=50");
    expect(request.mock.calls[6]?.[0].body).toBe(
      `output=json&${Array.from({ length: 5 }, (_, index) => `i=${index + 51}`).join("&")}`,
    );
  });

  it("retries after a failed shard save and reloads the imported article once", async () => {
    const settings = makeSettings();
    const existing = {
      ...makeFeed({
        feedId: "local-feed",
        title: "Remote title",
        url: "https://feed.example.test/rss.xml",
      }).items[0],
      guid: "existing-article",
    };
    settings.feeds = [
      makeFeed({
        feedId: "local-feed",
        title: "Remote title",
        url: "https://feed.example.test/rss.xml",
        items: [existing],
      }),
    ];
    const sidecar = makeSidecar();
    const shardPath = "feeds/local-feed.json";
    const persistedFiles = new Map([
      [shardPath, JSON.stringify({ feedId: "local-feed", items: [existing] })],
    ]);
    let failFirstSave = true;
    const saveSettings = vi.fn(async () => {
      if (failFirstSave) {
        failFirstSave = false;
        const previousShard = persistedFiles.get(shardPath);
        persistedFiles.set(
          shardPath,
          JSON.stringify({ feedId: "local-feed", items: [] }),
        );
        if (previousShard) persistedFiles.set(shardPath, previousShard);
        throw new Error("Feed shard write could not be verified.");
      }
      persistedFiles.set(
        shardPath,
        JSON.stringify({
          feedId: "local-feed",
          items: structuredClone(settings.feeds[0]?.items ?? []),
        }),
      );
    });
    const sidecarRepository = {
      read: vi.fn(async () => sidecar),
      write: vi.fn(async (next: FreshRssSidecarFile) => {
        Object.assign(sidecar, next);
      }),
    };
    const createHttpClient = () => {
      const request = vi
        .fn<FreshRssHttpClient["request"]>()
        .mockResolvedValueOnce({ status: 200, text: "Auth=session-token" })
        .mockResolvedValueOnce({
          status: 200,
          text: JSON.stringify({ userId: scope.remoteUserId }),
        })
        .mockResolvedValueOnce({
          status: 200,
          text: JSON.stringify({
            subscriptions: [
              {
                id: "feed/6",
                title: "Remote title",
                url: "https://feed.example.test/rss.xml",
              },
            ],
          }),
        })
        .mockResolvedValueOnce({
          status: 200,
          text: JSON.stringify({ itemRefs: [{ id: "article/42" }] }),
        })
        .mockResolvedValueOnce({
          status: 200,
          text: JSON.stringify({
            items: [
              {
                id: "article/42",
                title: "Imported article",
                alternate: [{ href: "https://article.example.test/42" }],
                content: { content: "Article body" },
              },
            ],
          }),
        });
      return { request };
    };
    const failedCoordinator = new FreshRssSyncCoordinator({
      httpClient: createHttpClient(),
      getSettings: () => settings,
      saveSettings,
      verifyPersistedFeeds: async () => undefined,
      sidecarRepository,
    });

    await expect(
      failedCoordinator.run({
        endpoint,
        credentials,
        scope,
        owner: makeOwner(),
      }),
    ).rejects.toThrow("Feed shard write could not be verified.");
    expect(
      (
        JSON.parse(persistedFiles.get(shardPath) ?? "{}") as {
          items: Feed["items"];
        }
      ).items.map((item) => item.guid),
    ).toEqual(["existing-article"]);
    expect(sidecar.feedBindings).toEqual([]);
    expect(sidecar.articleBindings).toEqual([]);
    expect(sidecar.checkpoints).toEqual([]);

    // Recreate settings from the feed metadata and shard read from disk.
    const reloadedShard = JSON.parse(persistedFiles.get(shardPath) ?? "{}") as {
      items: Feed["items"];
    };
    const restartedSettings = makeSettings();
    restartedSettings.feeds = [
      makeFeed({
        feedId: "local-feed",
        title: "Remote title",
        url: "https://feed.example.test/rss.xml",
        items: structuredClone(reloadedShard.items),
      }),
    ];
    const retryCoordinator = new FreshRssSyncCoordinator({
      httpClient: createHttpClient(),
      getSettings: () => restartedSettings,
      saveSettings: async () => {
        persistedFiles.set(
          shardPath,
          JSON.stringify({
            feedId: "local-feed",
            items: structuredClone(restartedSettings.feeds[0]?.items ?? []),
          }),
        );
      },
      verifyPersistedFeeds: async (feeds) => {
        expect(feeds.map((feed) => feed.feedId)).toEqual(["local-feed"]);
        const persistedShard = JSON.parse(
          persistedFiles.get(shardPath) ?? "{}",
        ) as { items: Feed["items"] };
        expect(persistedShard.items.map((item) => item.guid)).toContain(
          "article/42",
        );
      },
      sidecarRepository,
    });

    await expect(
      retryCoordinator.run({
        endpoint,
        credentials,
        scope,
        owner: makeOwner(),
      }),
    ).resolves.toMatchObject({ outcome: "synced", importedArticleCount: 1 });
    const persistedShard = JSON.parse(
      persistedFiles.get(shardPath) ?? "{}",
    ) as { items: Feed["items"] };
    expect(persistedShard.items.map((item) => item.guid).sort()).toEqual([
      "article/42",
      "existing-article",
    ]);
    expect(sidecar.articleBindings).toEqual([
      {
        feedId: "local-feed",
        guid: "article/42",
        remoteArticleId: "article/42",
      },
    ]);
    expect(sidecar.checkpoints).toHaveLength(1);
  });

  it("keeps the real shard and sidecar unchanged on adapter failure, then retries after reload", async () => {
    const app = App.createMock();
    const storage = new FeedStorageRepository(app);
    const settings = makeSettings();
    settings.storageFolder = "RSS Dashboard Data/Feeds";
    settings.metadataStorageFolder = "RSS Dashboard Data/Metadata";
    await app.vault.createFolder("RSS Dashboard Data");
    await app.vault.createFolder(settings.storageFolder);
    await app.vault.createFolder(settings.metadataStorageFolder);
    const adapter = app.vault.adapter;
    const sidecarRepository = new FreshRssConnectionScopeRepository(adapter, {
      sidecarPath: `${settings.metadataStorageFolder}/freshrss-state.json`,
      createQuarantinePath: () =>
        `${settings.metadataStorageFolder}/freshrss-state.quarantine.json`,
    });
    await sidecarRepository.activate(scope);
    await storage.hydrateSettings(settings);

    const request = vi.fn<FreshRssHttpClient["request"]>();
    const queueRun = (includeContents: boolean) => {
      const responses = [
        { status: 200, text: "Auth=session-token" },
        { status: 200, text: JSON.stringify({ userId: scope.remoteUserId }) },
        {
          status: 200,
          text: JSON.stringify({
            subscriptions: [
              {
                id: "feed/6",
                title: "Remote title",
                url: "https://feed.example.test/rss.xml",
              },
            ],
          }),
        },
        {
          status: 200,
          text: JSON.stringify({
            itemRefs: [{ id: "https://article.example.test/42" }],
          }),
        },
      ];
      if (includeContents) {
        responses.push({
          status: 200,
          text: JSON.stringify({
            items: [
              {
                id: "https://article.example.test/42",
                title: "Remote article",
                alternate: [{ href: "https://article.example.test/42" }],
              },
            ],
          }),
        });
      }
      for (const response of responses) {
        request.mockResolvedValueOnce(response);
      }
    };
    queueRun(true);
    queueRun(true);
    queueRun(false);
    let currentSettings = settings;
    const saveSettings = async () => {
      await storage.persistSettings(currentSettings, async () => undefined);
    };
    const verifyPersistedFeeds = async (feeds: readonly Feed[]) => {
      for (const feed of feeds) {
        const persisted = JSON.parse(
          await adapter.read(
            getFeedShardPath(currentSettings.storageFolder, feed.feedId ?? ""),
          ),
        ) as { items: Feed["items"] };
        expect(persisted.items.map((item) => item.guid)).toEqual(
          feed.items.map((item) => item.guid),
        );
      }
    };
    const coordinator = new FreshRssSyncCoordinator({
      httpClient: { request },
      getSettings: () => currentSettings,
      saveSettings,
      verifyPersistedFeeds,
      sidecarRepository,
    });

    const targetFolder = settings.storageFolder;
    const adapterWrite = vi.spyOn(adapter, "write");
    const originalWrite = adapter.write.bind(adapter);
    let faultHit = false;
    adapterWrite.mockImplementation(async (path, contents) => {
      if (!faultHit && path.startsWith(`${targetFolder}/`)) {
        faultHit = true;
        throw new Error("injected shard adapter failure");
      }
      await originalWrite(path, contents);
    });

    await expect(
      coordinator.run({ endpoint, credentials, scope, owner: makeOwner() }),
    ).rejects.toThrow("injected shard adapter failure");
    expect(faultHit).toBe(true);
    expect(currentSettings.feeds).toEqual([]);
    await expect(sidecarRepository.read(scope)).resolves.toMatchObject({
      feedBindings: [],
      articleBindings: [],
      checkpoints: [],
      continuations: [],
    });
    adapterWrite.mockRestore();

    await expect(
      coordinator.run({ endpoint, credentials, scope, owner: makeOwner() }),
    ).resolves.toMatchObject({ outcome: "synced", importedArticleCount: 1 });
    await expect(sidecarRepository.read(scope)).resolves.toMatchObject({
      feedBindings: [{ remoteSubscriptionId: "feed/6" }],
      articleBindings: [{ remoteArticleId: "https://article.example.test/42" }],
      checkpoints: [{ remoteSubscriptionId: "feed/6" }],
    });

    const reloadedSettings = structuredClone(currentSettings);
    reloadedSettings.feeds = reloadedSettings.feeds.map((feed) => ({
      ...feed,
      items: [],
    }));
    await storage.hydrateSettings(reloadedSettings);
    currentSettings = reloadedSettings;
    expect(currentSettings.feeds[0]?.items).toHaveLength(1);

    await expect(
      coordinator.run({ endpoint, credentials, scope, owner: makeOwner() }),
    ).resolves.toMatchObject({ outcome: "synced", importedArticleCount: 0 });
    expect(currentSettings.feeds[0]?.items).toHaveLength(1);
    expect((await sidecarRepository.read(scope))?.articleBindings).toHaveLength(
      1,
    );
  });

  it("matches an existing feed without replacing its local settings or article state", async () => {
    const settings = makeSettings();
    settings.feeds = [
      makeFeed({
        feedId: "local-feed",
        title: "My local title",
        url: "https://feed.example.test/rss.xml",
        folder: "My folder",
        autoDeleteDuration: 3,
        maxItemsLimit: 7,
        excludeFromRefresh: false,
        items: [
          {
            title: "Saved locally",
            link: "https://article.example.test/saved",
            description: "Keep this content",
            pubDate: "2026-01-01T00:00:00.000Z",
            guid: "local-article",
            read: true,
            starred: true,
            saved: true,
            savedFilePath: "Saved Notes/saved-article.md",
            tags: [{ name: "Personal" }],
            feedTitle: "My local title",
            feedUrl: "https://feed.example.test/rss.xml",
            coverImage: "",
          },
        ],
      }),
      makeFeed({ feedId: "unrelated-feed" }),
    ];
    const sidecar = makeSidecar();
    const request = vi
      .fn<FreshRssHttpClient["request"]>()
      .mockResolvedValueOnce({ status: 200, text: "Auth=session-token" })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ userId: scope.remoteUserId }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({
          subscriptions: [
            {
              id: "feed/6",
              title: "Remote title",
              url: "https://feed.example.test/rss.xml",
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ itemRefs: [{ id: "article/new" }] }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({
          items: [
            {
              id: "article/new",
              title: "Updated remotely",
              alternate: [{ href: "https://article.example.test/saved" }],
            },
          ],
        }),
      });
    const coordinator = new FreshRssSyncCoordinator({
      httpClient: { request },
      getSettings: () => settings,
      saveSettings: vi.fn(async () => undefined),
      verifyPersistedFeeds: async () => undefined,
      sidecarRepository: {
        read: vi.fn(async () => sidecar),
        write: vi.fn(async (next: FreshRssSidecarFile) => {
          Object.assign(sidecar, next);
        }),
      },
    });

    await expect(
      coordinator.run({ endpoint, credentials, scope, owner: makeOwner() }),
    ).resolves.toMatchObject({
      outcome: "synced",
      createdFeedCount: 0,
      linkedFeedCount: 1,
      importedArticleCount: 0,
    });

    expect(settings.feeds).toHaveLength(2);
    expect(settings.feeds[0]).toMatchObject({
      feedId: "local-feed",
      title: "My local title",
      folder: "My folder",
      autoDeleteDuration: 3,
      maxItemsLimit: 7,
      excludeFromRefresh: true,
    });
    expect(settings.feeds[0]?.items).toEqual([
      expect.objectContaining({
        guid: "local-article",
        title: "Updated remotely",
        read: true,
        starred: true,
        saved: true,
        savedFilePath: "Saved Notes/saved-article.md",
        tags: [expect.objectContaining({ name: "Personal" })],
      }),
    ]);
    expect(settings.feeds[1]?.feedId).toBe("unrelated-feed");
    expect(sidecar.feedBindings).toEqual([
      { feedId: "local-feed", remoteSubscriptionId: "feed/6" },
    ]);
    expect(sidecar.articleBindings).toEqual([
      {
        feedId: "local-feed",
        guid: "local-article",
        remoteArticleId: "article/new",
      },
    ]);
  });

  it("keeps what the user added and deleted while the pull ran", async () => {
    const settings = makeSettings();
    settings.feeds = [
      makeFeed({ feedId: "kept", url: "https://kept.test/rss" }),
      makeFeed({ feedId: "deleted", url: "https://deleted.test/rss" }),
    ];
    const request = vi
      .fn<FreshRssHttpClient["request"]>()
      .mockResolvedValueOnce({ status: 200, text: "Auth=session-token" })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ userId: scope.remoteUserId }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({
          subscriptions: [
            {
              id: "feed/6",
              title: "Remote title",
              url: "https://feed.example.test/rss.xml",
            },
          ],
        }),
      })
      .mockImplementationOnce(async () => {
        settings.feeds.splice(1, 1);
        settings.feeds.push(
          makeFeed({ feedId: "added", url: "https://added.test/rss" }),
        );
        return { status: 200, text: JSON.stringify({ itemRefs: [] }) };
      });
    const coordinator = new FreshRssSyncCoordinator({
      httpClient: { request },
      getSettings: () => settings,
      saveSettings: vi.fn(async () => undefined),
      verifyPersistedFeeds: async () => undefined,
      sidecarRepository: {
        read: vi.fn(async () => makeSidecar()),
        write: vi.fn(async () => undefined),
      },
    });

    await expect(
      coordinator.run({ endpoint, credentials, scope, owner: makeOwner() }),
    ).resolves.toMatchObject({ outcome: "synced", createdFeedCount: 1 });

    expect(settings.feeds.map((entry) => entry.title)).toContain(
      "Remote title",
    );
    expect(settings.feeds.map((entry) => entry.feedId)).toEqual([
      "kept",
      expect.any(String),
      "added",
    ]);
  });

  it("clears a failed or interrupted direct import once FreshRSS owns the feed", async () => {
    const settings = makeSettings();
    settings.feeds = [
      makeFeed({
        url: "https://feed.example.test/rss.xml",
        importStatus: "failed",
        importError: "HTTP 500",
        importPending: true,
      }),
    ];
    const sidecar = makeSidecar();
    const request = vi
      .fn<FreshRssHttpClient["request"]>()
      .mockResolvedValueOnce({ status: 200, text: "Auth=session-token" })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ userId: scope.remoteUserId }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({
          subscriptions: [
            {
              id: "feed/6",
              title: "Remote title",
              url: "https://feed.example.test/rss.xml",
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ itemRefs: [] }),
      });
    const coordinator = new FreshRssSyncCoordinator({
      httpClient: { request },
      getSettings: () => settings,
      saveSettings: vi.fn(async () => undefined),
      verifyPersistedFeeds: async () => undefined,
      sidecarRepository: {
        read: vi.fn(async () => sidecar),
        write: vi.fn(async () => undefined),
      },
    });

    await expect(
      coordinator.run({ endpoint, credentials, scope, owner: makeOwner() }),
    ).resolves.toMatchObject({ outcome: "synced", linkedFeedCount: 1 });

    const feed = settings.feeds[0];
    expect(feed?.excludeFromRefresh).toBe(true);
    expect(feed?.importStatus).toBeUndefined();
    expect(feed?.importError).toBeUndefined();
    expect(feed?.importPending).toBeUndefined();
  });

  it("applies the existing feed's item limit to newly imported history", async () => {
    const settings = makeSettings();
    settings.protectUnread = false;
    settings.feeds = [
      makeFeed({
        feedId: "local-feed",
        title: "My local title",
        url: "https://feed.example.test/rss.xml",
        maxItemsLimit: 1,
        items: [
          {
            title: "Older article",
            link: "https://article.example.test/older",
            description: "Older content",
            pubDate: "2026-11-01T00:00:00.000Z",
            guid: "older-article",
            read: true,
            feedTitle: "My local title",
            feedUrl: "https://feed.example.test/rss.xml",
            coverImage: "",
          },
        ],
      }),
    ];
    const sidecar = makeSidecar();
    const request = vi
      .fn<FreshRssHttpClient["request"]>()
      .mockResolvedValueOnce({ status: 200, text: "Auth=session-token" })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ userId: scope.remoteUserId }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({
          subscriptions: [
            {
              id: "feed/6",
              title: "Remote title",
              url: "https://feed.example.test/rss.xml",
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ itemRefs: [{ id: "article/new" }] }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({
          items: [
            {
              id: "article/new",
              title: "New article",
              published: Date.parse("2026-12-01T00:00:00.000Z") / 1000,
            },
          ],
        }),
      });
    const coordinator = new FreshRssSyncCoordinator({
      httpClient: { request },
      getSettings: () => settings,
      saveSettings: vi.fn(async () => undefined),
      verifyPersistedFeeds: async () => undefined,
      sidecarRepository: {
        read: vi.fn(async () => sidecar),
        write: vi.fn(async (next: FreshRssSidecarFile) => {
          Object.assign(sidecar, next);
        }),
      },
    });

    await expect(
      coordinator.run({ endpoint, credentials, scope, owner: makeOwner() }),
    ).resolves.toMatchObject({ outcome: "synced", importedArticleCount: 1 });

    expect(settings.feeds[0]?.maxItemsLimit).toBe(1);
    expect(settings.feeds[0]?.items.map((item) => item.guid)).toEqual([
      "article/new",
    ]);
  });

  it("recreates a subscription whose saved local feed binding is stale", async () => {
    const settings = makeSettings();
    settings.defaultAutoDeleteDuration = 0;
    const sidecar = makeSidecar();
    const orphanItem = {
      title: "Kept local article",
      link: "https://article.example.test/old",
      description: "Verified shard content",
      pubDate: "2026-01-01T00:00:00.000Z",
      guid: "https://article.example.test/old",
      feedTitle: "Remote title",
      feedUrl: "https://feed.example.test/rss.xml",
      coverImage: "",
    };
    sidecar.feedBindings = [
      { feedId: "deleted-feed", remoteSubscriptionId: "feed/6" },
    ];
    sidecar.articleBindings = [
      {
        feedId: "deleted-feed",
        guid: "https://article.example.test/old",
        remoteArticleId: "https://article.example.test/old",
      },
    ];
    const request = vi
      .fn<FreshRssHttpClient["request"]>()
      .mockResolvedValueOnce({ status: 200, text: "Auth=session-token" })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ userId: scope.remoteUserId }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({
          subscriptions: [
            {
              id: "feed/6",
              title: "Remote title",
              url: "https://feed.example.test/rss.xml",
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({
          itemRefs: [
            { id: "https://article.example.test/old" },
            { id: "https://article.example.test/new" },
          ],
        }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({
          items: [
            {
              id: "https://article.example.test/new",
              title: "Remote article",
              alternate: [{ href: "https://article.example.test/new" }],
            },
          ],
        }),
      });
    let replacementShardVerified = false;
    const coordinator = new FreshRssSyncCoordinator({
      httpClient: { request },
      getSettings: () => settings,
      saveSettings: vi.fn(async () => undefined),
      verifyPersistedFeeds: async (feeds) => {
        expect(feeds[0]?.items.map((item) => item.guid)).toEqual([
          "https://article.example.test/new",
          "https://article.example.test/old",
        ]);
        replacementShardVerified = true;
      },
      sidecarRepository: {
        read: vi.fn(async () => sidecar),
        write: vi.fn(async (next: FreshRssSidecarFile) => {
          expect(replacementShardVerified).toBe(true);
          Object.assign(sidecar, next);
        }),
      },
      readOrphanFeedItems: vi.fn(async (feedId, expectedFeedUrl) =>
        feedId === "deleted-feed" && expectedFeedUrl === orphanItem.feedUrl
          ? [orphanItem]
          : null,
      ),
    });

    await expect(
      coordinator.run({ endpoint, credentials, scope, owner: makeOwner() }),
    ).resolves.toMatchObject({ outcome: "synced", createdFeedCount: 1 });
    expect(settings.feeds).toHaveLength(1);
    expect(settings.feeds[0]).toMatchObject({
      feedId: "deleted-feed",
      title: "Remote title",
      url: "https://feed.example.test/rss.xml",
      folder: "Imported RSS",
    });
    expect(settings.feeds[0]?.items.map((item) => item.guid)).toEqual([
      "https://article.example.test/new",
      "https://article.example.test/old",
    ]);
    expect(sidecar.feedBindings).toEqual([
      { feedId: settings.feeds[0]?.feedId, remoteSubscriptionId: "feed/6" },
    ]);
    expect(sidecar.articleBindings).toEqual([
      {
        feedId: "deleted-feed",
        guid: "https://article.example.test/old",
        remoteArticleId: "https://article.example.test/old",
      },
      {
        feedId: "deleted-feed",
        guid: "https://article.example.test/new",
        remoteArticleId: "https://article.example.test/new",
      },
    ]);
    expect(
      request.mock.calls.filter(([requestOptions]) =>
        requestOptions.url.endsWith("/stream/items/contents"),
      ),
    ).toHaveLength(1);
  });

  it("leaves a URL-mismatched orphan shard unbound when replacing a stale feed", async () => {
    const app = App.createMock();
    const storage = new FeedStorageRepository(app);
    const settings = makeSettings();
    settings.defaultAutoDeleteDuration = 0;
    settings.storageFolder = "RSS Dashboard Data/Feeds";
    settings.metadataStorageFolder = "RSS Dashboard Data/Metadata";
    await app.vault.createFolder("RSS Dashboard Data");
    await app.vault.createFolder(settings.storageFolder);
    await app.vault.createFolder(settings.metadataStorageFolder);
    await storage.hydrateSettings(settings);

    const orphanItem = {
      title: "Preserved but unbound article",
      link: "https://article.example.test/orphan",
      description: "Keep the orphan shard intact",
      pubDate: "2026-01-01T00:00:00.000Z",
      guid: "https://article.example.test/orphan",
      feedTitle: "Different feed",
      feedUrl: "https://different.example.test/rss.xml",
      coverImage: "",
    };
    const orphanFeed = makeFeed({
      feedId: "deleted-feed",
      url: "https://different.example.test/rss.xml",
      items: [orphanItem],
    });
    const orphanShardPath = getFeedShardPath(
      settings.storageFolder,
      "deleted-feed",
    );
    const adapter = app.vault.adapter;
    await adapter.write(
      orphanShardPath,
      JSON.stringify(createFeedShard(orphanFeed, true)),
    );
    const originalOrphanShard = await adapter.read(orphanShardPath);

    const sidecarRepository = new FreshRssConnectionScopeRepository(adapter, {
      sidecarPath: `${settings.metadataStorageFolder}/freshrss-state.json`,
      createQuarantinePath: () =>
        `${settings.metadataStorageFolder}/freshrss-state.quarantine.json`,
    });
    await sidecarRepository.activate(scope);
    const sidecar = makeSidecar();
    sidecar.feedBindings = [
      { feedId: "deleted-feed", remoteSubscriptionId: "feed/6" },
    ];
    sidecar.articleBindings = [
      {
        feedId: "deleted-feed",
        guid: orphanItem.guid,
        remoteArticleId: orphanItem.guid,
      },
    ];
    await sidecarRepository.write(sidecar);
    const request = vi
      .fn<FreshRssHttpClient["request"]>()
      .mockResolvedValueOnce({ status: 200, text: "Auth=session-token" })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ userId: scope.remoteUserId }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({
          subscriptions: [
            {
              id: "feed/6",
              title: "Remote title",
              url: "https://feed.example.test/rss.xml",
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ itemRefs: [], continuation: null }),
      });
    const saveSettings = async () => {
      await storage.persistSettings(settings, async () => undefined);
    };
    const coordinator = new FreshRssSyncCoordinator({
      httpClient: { request },
      getSettings: () => settings,
      saveSettings,
      verifyPersistedFeeds: async (feeds) => {
        for (const feed of feeds) {
          const persisted = JSON.parse(
            await adapter.read(
              getFeedShardPath(settings.storageFolder, feed.feedId ?? ""),
            ),
          ) as { items: Feed["items"] };
          expect(persisted.items.map((item) => item.guid)).toEqual(
            feed.items.map((item) => item.guid),
          );
        }
      },
      sidecarRepository,
      readOrphanFeedItems: (feedId, expectedFeedUrl) =>
        storage.readVerifiedOrphanFeedItems(settings, feedId, expectedFeedUrl),
    });

    await expect(
      coordinator.run({ endpoint, credentials, scope, owner: makeOwner() }),
    ).resolves.toMatchObject({ outcome: "synced", createdFeedCount: 1 });

    expect(settings.feeds).toHaveLength(1);
    expect(settings.feeds[0]?.feedId).toBeTruthy();
    expect(settings.feeds[0]?.feedId).not.toBe("deleted-feed");
    expect(settings.feeds[0]?.items).toEqual([]);
    expect(await adapter.read(orphanShardPath)).toBe(originalOrphanShard);
    await expect(sidecarRepository.read(scope)).resolves.toMatchObject({
      feedBindings: [
        { feedId: settings.feeds[0]?.feedId, remoteSubscriptionId: "feed/6" },
      ],
      articleBindings: [],
    });
  });

  it("recovers a matching orphan shard through storage and sidecar reload without duplicates", async () => {
    const app = App.createMock();
    const storage = new FeedStorageRepository(app);
    const settings = makeSettings();
    settings.defaultAutoDeleteDuration = 0;
    settings.storageFolder = "RSS Dashboard Data/Feeds";
    settings.metadataStorageFolder = "RSS Dashboard Data/Metadata";
    await app.vault.createFolder("RSS Dashboard Data");
    await app.vault.createFolder(settings.storageFolder);
    await app.vault.createFolder(settings.metadataStorageFolder);
    await storage.hydrateSettings(settings);

    const orphanItem = {
      title: "Saved local article",
      link: "https://article.example.test/old",
      description: "Keep this verified local article",
      pubDate: "2026-01-01T00:00:00.000Z",
      guid: "https://article.example.test/old",
      feedTitle: "Old feed title",
      feedUrl: "https://feed.example.test/rss.xml",
      coverImage: "",
      read: true,
      starred: true,
    };
    const orphanFeed = makeFeed({
      feedId: "deleted-feed",
      url: "https://feed.example.test/rss.xml",
      items: [orphanItem],
    });
    const orphanShardPath = getFeedShardPath(
      settings.storageFolder,
      "deleted-feed",
    );
    const adapter = app.vault.adapter;
    await adapter.write(
      orphanShardPath,
      JSON.stringify(createFeedShard(orphanFeed, true)),
    );
    await adapter.write(
      `${settings.metadataStorageFolder}/user-state.json`,
      JSON.stringify({
        version: 3,
        states: {
          [`deleted-feed:${orphanItem.guid}`]: { read: true, starred: true },
        },
      }),
    );

    const sidecarRepository = new FreshRssConnectionScopeRepository(adapter, {
      sidecarPath: `${settings.metadataStorageFolder}/freshrss-state.json`,
      createQuarantinePath: () =>
        `${settings.metadataStorageFolder}/freshrss-state.quarantine.json`,
    });
    await sidecarRepository.activate(scope);
    const seededSidecar = makeSidecar();
    seededSidecar.feedBindings = [
      { feedId: "deleted-feed", remoteSubscriptionId: "feed/6" },
    ];
    seededSidecar.articleBindings = [
      {
        feedId: "deleted-feed",
        guid: orphanItem.guid,
        remoteArticleId: orphanItem.guid,
      },
    ];
    await sidecarRepository.write(seededSidecar);

    let currentSettings = settings;
    const saveSettings = async () => {
      await storage.persistSettings(currentSettings, async () => undefined);
    };
    const verifyPersistedFeeds = async (feeds: readonly Feed[]) => {
      for (const feed of feeds) {
        const persisted = JSON.parse(
          await adapter.read(
            getFeedShardPath(currentSettings.storageFolder, feed.feedId ?? ""),
          ),
        ) as { feedUrl: string; items: Feed["items"] };
        expect(persisted.feedUrl).toBe(feed.url);
        expect(persisted.items.map((item) => item.guid).sort()).toEqual(
          feed.items.map((item) => item.guid).sort(),
        );
      }
    };
    const request = vi.fn<FreshRssHttpClient["request"]>();
    const queueRun = (includeContents: boolean) => {
      const responses = [
        { status: 200, text: "Auth=session-token" },
        {
          status: 200,
          text: JSON.stringify({ userId: scope.remoteUserId }),
        },
        {
          status: 200,
          text: JSON.stringify({
            subscriptions: [
              {
                id: "feed/6",
                title: "Remote title",
                url: "https://feed.example.test/rss.xml",
              },
            ],
          }),
        },
        {
          status: 200,
          text: JSON.stringify({
            itemRefs: [
              { id: orphanItem.guid },
              { id: "https://article.example.test/new" },
            ],
          }),
        },
      ];
      if (includeContents) {
        responses.push({
          status: 200,
          text: JSON.stringify({
            items: [
              {
                id: "https://article.example.test/new",
                title: "New remote article",
                alternate: [{ href: "https://article.example.test/new" }],
              },
            ],
          }),
        });
      }
      responses.forEach((response) => request.mockResolvedValueOnce(response));
    };
    queueRun(true);
    queueRun(false);
    const coordinator = new FreshRssSyncCoordinator({
      httpClient: { request },
      getSettings: () => currentSettings,
      saveSettings,
      verifyPersistedFeeds,
      sidecarRepository,
      readOrphanFeedItems: (feedId, expectedFeedUrl) =>
        storage.readVerifiedOrphanFeedItems(
          currentSettings,
          feedId,
          expectedFeedUrl,
        ),
    });

    await expect(
      coordinator.run({ endpoint, credentials, scope, owner: makeOwner() }),
    ).resolves.toMatchObject({ outcome: "synced", importedArticleCount: 1 });
    expect(currentSettings.feeds[0]?.feedId).toBe("deleted-feed");
    expect(currentSettings.feeds[0]?.items).toMatchObject([
      { guid: "https://article.example.test/new" },
      { guid: orphanItem.guid, read: true, starred: true },
    ]);
    await expect(sidecarRepository.read(scope)).resolves.toMatchObject({
      feedBindings: [
        { feedId: "deleted-feed", remoteSubscriptionId: "feed/6" },
      ],
      articleBindings: [
        { feedId: "deleted-feed", guid: orphanItem.guid },
        { feedId: "deleted-feed", guid: "https://article.example.test/new" },
      ],
    });

    const reloadedSettings = structuredClone(currentSettings);
    reloadedSettings.feeds = reloadedSettings.feeds.map((feed) => ({
      ...feed,
      items: [],
    }));
    await storage.hydrateSettings(reloadedSettings);
    currentSettings = reloadedSettings;
    expect(currentSettings.feeds[0]?.items).toMatchObject([
      { guid: "https://article.example.test/new" },
      { guid: orphanItem.guid, read: true, starred: true },
    ]);

    await expect(
      coordinator.run({ endpoint, credentials, scope, owner: makeOwner() }),
    ).resolves.toMatchObject({ outcome: "synced", importedArticleCount: 0 });
    expect(currentSettings.feeds[0]?.items).toHaveLength(2);
    await expect(sidecarRepository.read(scope)).resolves.toMatchObject({
      articleBindings: [
        { feedId: "deleted-feed", guid: orphanItem.guid },
        { feedId: "deleted-feed", guid: "https://article.example.test/new" },
      ],
    });
    expect(
      request.mock.calls.filter(([requestOptions]) =>
        requestOptions.url.endsWith("/stream/items/contents"),
      ),
    ).toHaveLength(1);
  });

  it("does not import when the authenticated account differs from the saved scope", async () => {
    const settings = makeSettings();
    const sidecar = makeSidecar();
    const request = vi
      .fn<FreshRssHttpClient["request"]>()
      .mockResolvedValueOnce({ status: 200, text: "Auth=session-token" })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ userId: "different-user" }),
      });
    const saveSettings = vi.fn(async () => undefined);
    const sidecarRepository = {
      read: vi.fn(async () => sidecar),
      write: vi.fn(async () => undefined),
    };
    const coordinator = new FreshRssSyncCoordinator({
      httpClient: { request },
      getSettings: () => settings,
      saveSettings,
      verifyPersistedFeeds: async () => undefined,
      sidecarRepository,
    });

    await expect(
      coordinator.run({ endpoint, credentials, scope, owner: makeOwner() }),
    ).resolves.toEqual({ outcome: "scope-mismatch" });
    expect(request).toHaveBeenCalledTimes(2);
    expect(sidecarRepository.read).not.toHaveBeenCalled();
    expect(sidecarRepository.write).not.toHaveBeenCalled();
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it("does not persist if the operation is stopped while fetching article IDs", async () => {
    const settings = makeSettings();
    const sidecar = makeSidecar();
    const controller = new AbortController();
    const request = vi.fn<FreshRssHttpClient["request"]>(async (input) => {
      if (input.url.endsWith("ClientLogin"))
        return { status: 200, text: "Auth=session-token" };
      if (input.url.endsWith("user-info?output=json"))
        return {
          status: 200,
          text: JSON.stringify({ userId: scope.remoteUserId }),
        };
      if (input.url.endsWith("subscription/list?output=json"))
        return {
          status: 200,
          text: JSON.stringify({
            subscriptions: [
              {
                id: "feed/6",
                title: "Remote title",
                url: "https://feed.example.test/rss.xml",
              },
            ],
          }),
        };
      controller.abort();
      return { status: 200, text: JSON.stringify({ itemRefs: [] }) };
    });
    const saveSettings = vi.fn(async () => undefined);
    const sidecarRepository = {
      read: vi.fn(async () => sidecar),
      write: vi.fn(async () => undefined),
    };
    const coordinator = new FreshRssSyncCoordinator({
      httpClient: { request },
      getSettings: () => settings,
      saveSettings,
      verifyPersistedFeeds: async () => undefined,
      sidecarRepository,
    });
    const owner = makeOwner(controller.signal);

    await expect(
      coordinator.run({ endpoint, credentials, scope, owner }),
    ).rejects.toThrow("sync stopped");
    expect(settings.feeds).toEqual([]);
    expect(sidecarRepository.write).not.toHaveBeenCalled();
    expect(saveSettings).not.toHaveBeenCalled();
    expect(owner.beginCommit).not.toHaveBeenCalled();
  });

  it("finishes persistence if Stop arrives after the commit lock is held", async () => {
    const settings = makeSettings();
    const sidecar = makeSidecar();
    const controller = new AbortController();
    let finishSave: (() => void) | undefined;
    const saveSettings = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finishSave = resolve;
        }),
    );
    const request = vi
      .fn<FreshRssHttpClient["request"]>()
      .mockResolvedValueOnce({ status: 200, text: "Auth=session-token" })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ userId: scope.remoteUserId }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({
          subscriptions: [
            {
              id: "feed/6",
              title: "Remote title",
              url: "https://feed.example.test/rss.xml",
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ itemRefs: [] }),
      });
    const coordinator = new FreshRssSyncCoordinator({
      httpClient: { request },
      getSettings: () => settings,
      saveSettings,
      verifyPersistedFeeds: async () => undefined,
      sidecarRepository: {
        read: vi.fn(async () => sidecar),
        write: vi.fn(async (next: FreshRssSidecarFile) => {
          Object.assign(sidecar, next);
        }),
      },
    });
    const owner = makeOwner(controller.signal);

    const run = coordinator.run({ endpoint, credentials, scope, owner });
    await vi.waitFor(() => expect(saveSettings).toHaveBeenCalledOnce());
    expect(owner.beginCommit).toHaveBeenCalledOnce();
    controller.abort();
    finishSave?.();

    await expect(run).resolves.toMatchObject({ outcome: "synced" });
    expect(settings.feeds).toHaveLength(1);
  });

  it("restores Core and sidecar state when persisting imported feeds fails", async () => {
    const settings = makeSettings();
    const sidecar = makeSidecar();
    const request = vi
      .fn<FreshRssHttpClient["request"]>()
      .mockResolvedValueOnce({ status: 200, text: "Auth=session-token" })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ userId: scope.remoteUserId }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({
          subscriptions: [
            {
              id: "feed/6",
              title: "Remote title",
              url: "https://feed.example.test/rss.xml",
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ itemRefs: [] }),
      });
    const saveSettings = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error("settings write failed"))
      .mockResolvedValueOnce(undefined);
    const coordinator = new FreshRssSyncCoordinator({
      httpClient: { request },
      getSettings: () => settings,
      saveSettings,
      verifyPersistedFeeds: async () => undefined,
      sidecarRepository: {
        read: vi.fn(async () => sidecar),
        write: vi.fn(async (next: FreshRssSidecarFile) => {
          Object.assign(sidecar, next);
        }),
      },
    });

    await expect(
      coordinator.run({ endpoint, credentials, scope, owner: makeOwner() }),
    ).rejects.toThrow("settings write failed");
    expect(settings.feeds).toEqual([]);
    expect(sidecar.feedBindings).toEqual([]);
    expect(sidecar.checkpoints).toEqual([]);
    expect(saveSettings).toHaveBeenCalledTimes(2);
  });

  it("records a partial run without advancing a subscription checkpoint", async () => {
    const settings = makeSettings();
    const sidecar = makeSidecar();
    const request = vi
      .fn<FreshRssHttpClient["request"]>()
      .mockResolvedValueOnce({ status: 200, text: "Auth=session-token" })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ userId: scope.remoteUserId }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({
          subscriptions: [
            {
              id: "feed/6",
              title: "Remote title",
              url: "https://feed.example.test/rss.xml",
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({
          itemRefs: [{ id: "article/1" }],
          continuation: "cursor-1",
        }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({
          items: [{ id: "article/1", title: "Newest article" }],
        }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ itemRefs: [], continuation: "cursor-2" }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ itemRefs: [], continuation: "cursor-3" }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ itemRefs: [], continuation: "cursor-4" }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ itemRefs: [], continuation: "cursor-5" }),
      });
    const coordinator = new FreshRssSyncCoordinator({
      httpClient: { request },
      getSettings: () => settings,
      saveSettings: vi.fn(async () => undefined),
      verifyPersistedFeeds: async () => undefined,
      sidecarRepository: {
        read: vi.fn(async () => sidecar),
        write: vi.fn(async (next: FreshRssSidecarFile) => {
          Object.assign(sidecar, next);
        }),
      },
    });

    await expect(
      coordinator.run({ endpoint, credentials, scope, owner: makeOwner() }),
    ).resolves.toMatchObject({ outcome: "synced", partial: true });
    expect(sidecar.feedBindings).toHaveLength(1);
    expect(sidecar.checkpoints).toEqual([]);
    expect(sidecar.continuations).toEqual([
      { remoteSubscriptionId: "feed/6", cursor: "cursor-5" },
    ]);
    expect(request).toHaveBeenCalledTimes(9);

    request
      .mockResolvedValueOnce({ status: 200, text: "Auth=session-token" })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ userId: scope.remoteUserId }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({
          subscriptions: [
            {
              id: "feed/6",
              title: "Remote title",
              url: "https://feed.example.test/rss.xml",
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({
          itemRefs: [{ id: "article/1" }],
          continuation: "cursor-1",
        }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ itemRefs: [], continuation: null }),
      });

    await expect(
      coordinator.run({ endpoint, credentials, scope, owner: makeOwner() }),
    ).resolves.toMatchObject({ outcome: "synced", partial: false });

    const idRequests = request.mock.calls.filter(([requestOptions]) =>
      requestOptions.url.includes("/stream/items/ids?"),
    );
    expect(idRequests).toHaveLength(7);
    expect(idRequests[6]?.[0].url).toContain("&c=cursor-5");
    expect(sidecar.continuations).toEqual([]);
    expect(sidecar.checkpoints).toMatchObject([
      { remoteSubscriptionId: "feed/6" },
    ]);
  });

  it("retries a failed later page from the last committed cursor", async () => {
    const settings = makeSettings();
    settings.feeds = [
      makeFeed({ feedId: "local-feed", excludeFromRefresh: true }),
    ];
    const sidecar = makeSidecar();
    sidecar.feedBindings = [
      { feedId: "local-feed", remoteSubscriptionId: "feed/6" },
    ];
    sidecar.checkpoints = [
      { remoteSubscriptionId: "feed/6", completedAtMs: 123 },
    ];
    sidecar.continuations = [
      { remoteSubscriptionId: "feed/6", cursor: "cursor-before" },
    ];
    sidecar.headMarkers = [
      { remoteSubscriptionId: "feed/6", remoteArticleId: "article/1" },
    ];
    sidecar.articleBindings = [
      {
        feedId: "local-feed",
        guid: "article/1",
        remoteArticleId: "article/1",
      },
    ];
    const request = vi
      .fn<FreshRssHttpClient["request"]>()
      .mockResolvedValueOnce({ status: 200, text: "Auth=session-token" })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ userId: scope.remoteUserId }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({
          subscriptions: [
            {
              id: "feed/6",
              title: "Remote title",
              url: "https://local.example.test/rss.xml",
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({
          itemRefs: [{ id: "article/1" }],
          continuation: "cursor-head",
        }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ itemRefs: [], continuation: "cursor-page-1" }),
      })
      .mockResolvedValueOnce({ status: 503, text: "unavailable" });
    const coordinator = new FreshRssSyncCoordinator({
      httpClient: { request },
      getSettings: () => settings,
      saveSettings: vi.fn(async () => undefined),
      verifyPersistedFeeds: async () => undefined,
      sidecarRepository: {
        read: vi.fn(async () => sidecar),
        write: vi.fn(async (next: FreshRssSidecarFile) => {
          Object.assign(sidecar, next);
        }),
      },
    });

    await expect(
      coordinator.run({ endpoint, credentials, scope, owner: makeOwner() }),
    ).resolves.toMatchObject({ outcome: "synced", failedFeedCount: 1 });
    expect(sidecar.feedBindings).toEqual([
      { feedId: "local-feed", remoteSubscriptionId: "feed/6" },
    ]);
    expect(sidecar.checkpoints).toEqual([
      { remoteSubscriptionId: "feed/6", completedAtMs: 123 },
    ]);
    expect(sidecar.continuations).toEqual([
      { remoteSubscriptionId: "feed/6", cursor: "cursor-before" },
    ]);
    expect(settings.feeds[0]?.items).toEqual([]);

    request
      .mockResolvedValueOnce({ status: 200, text: "Auth=session-token" })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ userId: scope.remoteUserId }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({
          subscriptions: [
            {
              id: "feed/6",
              title: "Remote title",
              url: "https://local.example.test/rss.xml",
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({
          itemRefs: [{ id: "article/1" }],
          continuation: "cursor-head",
        }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ itemRefs: [], continuation: null }),
      });

    await expect(
      coordinator.run({ endpoint, credentials, scope, owner: makeOwner() }),
    ).resolves.toMatchObject({ outcome: "synced", partial: false });
    const idRequests = request.mock.calls.filter(([requestOptions]) =>
      requestOptions.url.includes("/stream/items/ids?"),
    );
    expect(idRequests.map(([requestOptions]) => requestOptions.url)).toEqual([
      expect.not.stringContaining("&c="),
      expect.stringContaining("&c=cursor-before"),
      expect.stringContaining("&c=cursor-page-1"),
      expect.not.stringContaining("&c="),
      expect.stringContaining("&c=cursor-before"),
    ]);
    expect(sidecar.continuations).toEqual([]);
    expect(sidecar.checkpoints).toMatchObject([
      { remoteSubscriptionId: "feed/6" },
    ]);
  });

  it("skips an article with ambiguous local link matches and leaves it retryable", async () => {
    const settings = makeSettings();
    const first = {
      title: "First local copy",
      link: "https://article.example.test/same",
      description: "First content",
      pubDate: "2026-01-01T00:00:00.000Z",
      guid: "local-one",
      read: true,
      feedTitle: "My feed",
      feedUrl: "https://feed.example.test/rss.xml",
      coverImage: "",
    };
    const second = { ...first, title: "Second local copy", guid: "local-two" };
    settings.feeds = [
      makeFeed({
        feedId: "local-feed",
        title: "My feed",
        url: "https://feed.example.test/rss.xml",
        excludeFromRefresh: true,
        items: [first, second],
      }),
    ];
    const sidecar = makeSidecar();
    sidecar.feedBindings = [
      { feedId: "local-feed", remoteSubscriptionId: "feed/6" },
    ];
    const request = vi
      .fn<FreshRssHttpClient["request"]>()
      .mockResolvedValueOnce({ status: 200, text: "Auth=session-token" })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ userId: scope.remoteUserId }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({
          subscriptions: [
            {
              id: "feed/6",
              title: "Remote title",
              url: "https://feed.example.test/rss.xml",
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ itemRefs: [{ id: "local-one" }] }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({
          items: [
            {
              id: "local-one",
              title: "Remote article",
              alternate: [{ href: "https://article.example.test/same" }],
            },
          ],
        }),
      });
    const coordinator = new FreshRssSyncCoordinator({
      httpClient: { request },
      getSettings: () => settings,
      saveSettings: vi.fn(async () => undefined),
      verifyPersistedFeeds: async () => undefined,
      sidecarRepository: {
        read: vi.fn(async () => sidecar),
        write: vi.fn(async (next: FreshRssSidecarFile) => {
          Object.assign(sidecar, next);
        }),
      },
    });

    await expect(
      coordinator.run({ endpoint, credentials, scope, owner: makeOwner() }),
    ).resolves.toMatchObject({
      outcome: "synced",
      partial: true,
      ambiguousArticleCount: 1,
    });
    expect(settings.feeds[0]?.items).toEqual([first, second]);
    expect(sidecar.articleBindings).toEqual([]);
    expect(sidecar.checkpoints).toEqual([]);
  });

  it("keeps local feeds and cached articles when a remote subscription disappears", async () => {
    const cached = {
      title: "Cached article",
      link: "https://article.example.test/cached",
      description: "Available offline",
      pubDate: "2026-01-01T00:00:00.000Z",
      guid: "cached-article",
      read: true,
      starred: true,
      feedTitle: "My feed",
      feedUrl: "https://feed.example.test/rss.xml",
      coverImage: "",
    };
    const settings = makeSettings();
    settings.feeds = [
      makeFeed({
        feedId: "local-feed",
        url: "https://feed.example.test/rss.xml",
        excludeFromRefresh: true,
        items: [cached],
      }),
    ];
    const sidecar = makeSidecar();
    sidecar.feedBindings = [
      { feedId: "local-feed", remoteSubscriptionId: "feed/6" },
    ];
    sidecar.articleBindings = [
      {
        feedId: "local-feed",
        guid: "cached-article",
        remoteArticleId: "article/cached",
      },
    ];
    const request = vi
      .fn<FreshRssHttpClient["request"]>()
      .mockResolvedValueOnce({ status: 200, text: "Auth=session-token" })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ userId: scope.remoteUserId }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ subscriptions: [] }),
      });
    const coordinator = new FreshRssSyncCoordinator({
      httpClient: { request },
      getSettings: () => settings,
      saveSettings: vi.fn(async () => undefined),
      verifyPersistedFeeds: async () => undefined,
      sidecarRepository: {
        read: vi.fn(async () => sidecar),
        write: vi.fn(async (next: FreshRssSidecarFile) => {
          Object.assign(sidecar, next);
        }),
      },
    });

    await expect(
      coordinator.run({ endpoint, credentials, scope, owner: makeOwner() }),
    ).resolves.toMatchObject({ outcome: "synced", partial: false });
    expect(settings.feeds).toEqual([
      expect.objectContaining({
        feedId: "local-feed",
        excludeFromRefresh: true,
        items: [cached],
      }),
    ]);
    expect(sidecar.feedBindings).toEqual([
      { feedId: "local-feed", remoteSubscriptionId: "feed/6" },
    ]);
    expect(request).toHaveBeenCalledTimes(3);
  });

  it("does not duplicate an article on repeated pulls", async () => {
    const settings = makeSettings();
    const sidecar = makeSidecar();
    const subscriptionResponse = JSON.stringify({
      subscriptions: [
        {
          id: "feed/6",
          title: "Remote title",
          url: "https://feed.example.test/rss.xml",
        },
      ],
    });
    const remoteDecimalId = "42";
    const canonicalArticleId =
      "tag:google.com,2005:reader/item/000000000000002a";
    const idsResponse = JSON.stringify({ itemRefs: [{ id: remoteDecimalId }] });
    const request = vi
      .fn<FreshRssHttpClient["request"]>()
      .mockResolvedValueOnce({ status: 200, text: "Auth=session-token" })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ userId: scope.remoteUserId }),
      })
      .mockResolvedValueOnce({ status: 200, text: subscriptionResponse })
      .mockResolvedValueOnce({ status: 200, text: idsResponse })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({
          items: [
            {
              id: canonicalArticleId,
              title: "One article",
              alternate: [{ href: "https://article.example.test/42" }],
            },
          ],
        }),
      })
      .mockResolvedValueOnce({ status: 200, text: "Auth=session-token" })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ userId: scope.remoteUserId }),
      })
      .mockResolvedValueOnce({ status: 200, text: subscriptionResponse })
      .mockResolvedValueOnce({ status: 200, text: idsResponse });
    const coordinator = new FreshRssSyncCoordinator({
      httpClient: { request },
      getSettings: () => settings,
      saveSettings: vi.fn(async () => undefined),
      verifyPersistedFeeds: async () => undefined,
      sidecarRepository: {
        read: vi.fn(async () => sidecar),
        write: vi.fn(async (next: FreshRssSidecarFile) => {
          Object.assign(sidecar, next);
        }),
      },
    });

    await coordinator.run({ endpoint, credentials, scope, owner: makeOwner() });
    await coordinator.run({ endpoint, credentials, scope, owner: makeOwner() });

    expect(settings.feeds).toHaveLength(1);
    expect(settings.feeds[0]?.items).toHaveLength(1);
    expect(settings.feeds[0]?.items[0]?.guid).toBe(canonicalArticleId);
    expect(sidecar.articleBindings).toEqual([
      {
        feedId: settings.feeds[0]?.feedId,
        guid: canonicalArticleId,
        remoteArticleId: canonicalArticleId,
      },
    ]);
    expect(request).toHaveBeenCalledTimes(9);
  });

  it("does not contact FreshRSS when the vault has not migrated to supported storage", async () => {
    const settings = makeSettings();
    settings.storageMode = "legacy-json";
    const request = vi.fn<FreshRssHttpClient["request"]>();
    const sidecarRepository = {
      read: vi.fn(),
      write: vi.fn(),
    };
    const coordinator = new FreshRssSyncCoordinator({
      httpClient: { request },
      getSettings: () => settings,
      saveSettings: vi.fn(async () => undefined),
      verifyPersistedFeeds: async () => undefined,
      sidecarRepository,
    });

    await expect(
      coordinator.run({ endpoint, credentials, scope, owner: makeOwner() }),
    ).resolves.toEqual({ outcome: "storage-migration-required" });
    expect(request).not.toHaveBeenCalled();
    expect(sidecarRepository.read).not.toHaveBeenCalled();
  });

  describe("configuration changed while a pull is running", () => {
    function emptyPullRequests(onLastRequest: () => void) {
      return vi
        .fn<FreshRssHttpClient["request"]>()
        .mockResolvedValueOnce({ status: 200, text: "Auth=session-token" })
        .mockResolvedValueOnce({
          status: 200,
          text: JSON.stringify({ userId: scope.remoteUserId }),
        })
        .mockResolvedValueOnce({
          status: 200,
          text: JSON.stringify({
            subscriptions: [
              {
                id: "feed/6",
                title: "Remote title",
                url: "https://feed.example.test/rss.xml",
              },
            ],
          }),
        })
        .mockImplementationOnce(async () => {
          onLastRequest();
          return { status: 200, text: JSON.stringify({ itemRefs: [] }) };
        });
    }

    it("records the success on the configuration the pull started with", async () => {
      const settings = makeSettings();
      settings.freshRss = {
        endpoint,
        credentialReference: "ref-a",
        status: "connected",
      };
      const sidecar = makeSidecar();
      const coordinator = new FreshRssSyncCoordinator({
        httpClient: { request: emptyPullRequests(() => undefined) },
        getSettings: () => settings,
        saveSettings: async () => undefined,
        verifyPersistedFeeds: async () => undefined,
        sidecarRepository: {
          read: vi.fn(async () => sidecar),
          write: vi.fn(async () => undefined),
        },
      });

      await coordinator.run({
        endpoint,
        credentials,
        scope,
        owner: makeOwner(),
      });

      expect(settings.freshRss.lastSuccessfulPullAt).toEqual(
        expect.any(Number),
      );
    });

    it("does not stamp a success on a configuration saved during the pull", async () => {
      const settings = makeSettings();
      settings.freshRss = {
        endpoint,
        credentialReference: "ref-a",
        status: "connected",
      };
      const replacement = {
        endpoint,
        credentialReference: "ref-b",
        status: "test-required" as const,
      };
      const sidecar = makeSidecar();
      const coordinator = new FreshRssSyncCoordinator({
        httpClient: {
          request: emptyPullRequests(() => {
            settings.freshRss = replacement;
          }),
        },
        getSettings: () => settings,
        saveSettings: async () => undefined,
        verifyPersistedFeeds: async () => undefined,
        sidecarRepository: {
          read: vi.fn(async () => sidecar),
          write: vi.fn(async () => undefined),
        },
      });

      await coordinator.run({
        endpoint,
        credentials,
        scope,
        owner: makeOwner(),
      });

      expect(replacement).not.toHaveProperty("lastSuccessfulPullAt");
    });

    it("does not roll a failed pull back onto a different configuration", async () => {
      const settings = makeSettings();
      settings.freshRss = {
        endpoint,
        credentialReference: "ref-a",
        status: "connected",
        lastSuccessfulPullAt: 100,
      };
      const replacement = {
        endpoint,
        credentialReference: "ref-b",
        status: "connected" as const,
        lastSuccessfulPullAt: 777,
      };
      const sidecar = makeSidecar();
      const coordinator = new FreshRssSyncCoordinator({
        httpClient: {
          request: emptyPullRequests(() => {
            settings.freshRss = replacement;
          }),
        },
        getSettings: () => settings,
        saveSettings: vi
          .fn<() => Promise<void>>()
          .mockRejectedValueOnce(new Error("settings write failed"))
          .mockResolvedValue(undefined),
        verifyPersistedFeeds: async () => undefined,
        sidecarRepository: {
          read: vi.fn(async () => sidecar),
          write: vi.fn(async () => undefined),
        },
      });

      await expect(
        coordinator.run({ endpoint, credentials, scope, owner: makeOwner() }),
      ).rejects.toThrow("settings write failed");

      expect(replacement.lastSuccessfulPullAt).toBe(777);
    });
  });

  describe("recovering a server-unavailable connection", () => {
    function unavailableHarness(
      saveSettings: () => Promise<void> = async () => undefined,
      write: () => Promise<void> = async () => undefined,
    ) {
      const settings = makeSettings();
      settings.freshRss = {
        endpoint,
        credentialReference: "ref-a",
        status: "server-unavailable",
      };
      const sidecar = makeSidecar();
      const request = vi
        .fn<FreshRssHttpClient["request"]>()
        .mockResolvedValueOnce({ status: 200, text: "Auth=session-token" })
        .mockResolvedValueOnce({
          status: 200,
          text: JSON.stringify({ userId: scope.remoteUserId }),
        })
        .mockResolvedValueOnce({
          status: 200,
          text: JSON.stringify({ subscriptions: [] }),
        });
      const coordinator = new FreshRssSyncCoordinator({
        httpClient: { request },
        getSettings: () => settings,
        saveSettings,
        verifyPersistedFeeds: async () => undefined,
        sidecarRepository: {
          read: vi.fn(async () => sidecar),
          write: vi.fn(write),
        },
      });
      return { settings, coordinator };
    }

    it("saves the connection as connected after the pull", async () => {
      const saveSettings = vi.fn(async () => undefined);
      const { settings, coordinator } = unavailableHarness(saveSettings);

      await coordinator.run({
        endpoint,
        credentials,
        scope,
        owner: makeOwner(),
      });

      expect(settings.freshRss?.status).toBe("connected");
      expect(saveSettings).toHaveBeenCalled();
    });

    it("restores the status when the settings save fails", async () => {
      const { settings, coordinator } = unavailableHarness(
        vi
          .fn<() => Promise<void>>()
          .mockRejectedValueOnce(new Error("settings write failed"))
          .mockResolvedValue(undefined),
      );

      await expect(
        coordinator.run({ endpoint, credentials, scope, owner: makeOwner() }),
      ).rejects.toThrow("settings write failed");

      expect(settings.freshRss?.status).toBe("server-unavailable");
    });

    it("restores the status when the sidecar write fails", async () => {
      const { settings, coordinator } = unavailableHarness(
        async () => undefined,
        vi
          .fn<() => Promise<void>>()
          .mockRejectedValueOnce(new Error("sidecar write failed"))
          .mockResolvedValue(undefined),
      );

      await expect(
        coordinator.run({ endpoint, credentials, scope, owner: makeOwner() }),
      ).rejects.toThrow("sidecar write failed");

      expect(settings.freshRss?.status).toBe("server-unavailable");
    });

    it("leaves a status that changed during the pull alone", async () => {
      const { settings, coordinator } = unavailableHarness(async () => {
        settings.freshRss!.status = "credentials-rejected";
      });

      await coordinator.run({
        endpoint,
        credentials,
        scope,
        owner: makeOwner(),
      });

      expect(settings.freshRss?.status).toBe("credentials-rejected");
    });

    it("does not change the status when the account is a different user", async () => {
      const { settings, coordinator } = unavailableHarness();

      await expect(
        coordinator.run({
          endpoint,
          credentials,
          scope: { ...scope, remoteUserId: "someone-else" },
          owner: makeOwner(),
        }),
      ).resolves.toEqual({ outcome: "scope-mismatch" });

      expect(settings.freshRss?.status).toBe("server-unavailable");
    });
  });
});

/** Serves one subscription newest first, paging by item ID as FreshRSS does. */
function createHistoryHarness(initialIds: number[]) {
  const settings = makeSettings();
  settings.maxItems = 20_000;
  settings.defaultAutoDeleteDuration = 0;
  settings.freshRss = {
    endpoint,
    credentialReference: "freshrss-test",
    status: "connected",
  };
  const server = {
    ids: [...initialIds].sort((a, b) => b - a),
    failIdsAfterCursor: null as string | null,
  };
  const idPageCursors: (string | null)[] = [];
  const requestedContentIds: number[] = [];
  const canonicalId = (id: number) =>
    `tag:google.com,2005:reader/item/${id.toString(16).padStart(16, "0")}`;
  const respond = (body: unknown) => ({
    status: 200,
    text: JSON.stringify(body),
  });
  const request: FreshRssHttpClient["request"] = async (options) => {
    const url = new URL(options.url);
    if (url.pathname.endsWith("/accounts/ClientLogin")) {
      return { status: 200, text: "Auth=session-token" };
    }
    if (url.pathname.endsWith("/user-info")) {
      return respond({ userId: scope.remoteUserId });
    }
    if (url.pathname.endsWith("/subscription/list")) {
      return respond({
        subscriptions: [
          {
            id: "feed/6",
            title: "Remote title",
            url: "https://feed.example.test/rss.xml",
          },
        ],
      });
    }
    if (url.pathname.endsWith("/stream/items/ids")) {
      const cursor = url.searchParams.get("c");
      idPageCursors.push(cursor);
      if (cursor !== null && cursor === server.failIdsAfterCursor) {
        return { status: 503, text: "unavailable" };
      }
      const limit = Number(url.searchParams.get("n"));
      const page = server.ids
        .filter((id) => cursor === null || id < Number(cursor))
        .slice(0, limit);
      return respond({
        itemRefs: page.map((id) => ({ id: String(id) })),
        ...(page.length === limit ? { continuation: String(page.at(-1)) } : {}),
      });
    }
    if (url.pathname.endsWith("/stream/items/contents")) {
      const ids = new URLSearchParams(options.body).getAll("i").map(Number);
      requestedContentIds.push(...ids);
      return respond({
        items: ids.map((id) => ({
          id: canonicalId(id),
          title: `Article ${id}`,
          alternate: [{ href: `https://article.example.test/${id}` }],
          published: 1_700_000_000 + id,
        })),
      });
    }
    throw new Error(`Unexpected request: ${url.pathname}`);
  };

  // The real repository covers saving and reloading pull progress.
  const files = new Map<string, string>();
  const repository = new FreshRssConnectionScopeRepository(
    {
      exists: async (path) => files.has(path),
      read: async (path) => files.get(path) ?? "",
      write: async (path, contents) => {
        files.set(path, contents);
      },
    },
    {
      sidecarPath: "sidecar.json",
      createQuarantinePath: () => "quarantine.json",
    },
  );
  const sidecarWrite = vi.fn((next: FreshRssSidecarFile) =>
    repository.write(next),
  );
  const saveSettings = vi.fn(async () => undefined);
  const coordinator = new FreshRssSyncCoordinator({
    httpClient: { request },
    getSettings: () => settings,
    saveSettings,
    verifyPersistedFeeds: async () => undefined,
    sidecarRepository: {
      read: (readScope) => repository.read(readScope),
      write: sidecarWrite,
    },
  });

  return {
    settings,
    server,
    repository,
    sidecarWrite,
    idPageCursors,
    requestedContentIds,
    publish(ids: number[]) {
      server.ids = [...ids, ...server.ids].sort((a, b) => b - a);
    },
    async pull() {
      idPageCursors.length = 0;
      await repository.activate(scope);
      return coordinator.run({
        endpoint,
        credentials,
        scope,
        owner: makeOwner(),
      });
    },
    importedIds(): number[] {
      return (settings.feeds[0]?.items ?? [])
        .map((item) => Number(item.title.replace("Article ", "")))
        .sort((a, b) => b - a);
    },
    readSidecar: () => repository.read(scope),
  };
}

function idRange(first: number, last: number): number[] {
  return Array.from({ length: last - first + 1 }, (_, index) => first + index);
}

const complete = { outcome: "synced", partial: false, limitedFeedCount: 0 };
const limited = { outcome: "synced", partial: true, limitedFeedCount: 1 };

describe("FreshRSS pulls larger than the per-refresh budget", () => {
  it("completes every repeat pull once a 260-article subscription is imported", async () => {
    const harness = createHistoryHarness(idRange(1, 260));

    await expect(harness.pull()).resolves.toMatchObject({
      ...limited,
      importedArticleCount: 250,
    });
    expect(harness.settings.freshRss?.lastSuccessfulPullAt).toBeUndefined();
    await expect(harness.pull()).resolves.toMatchObject({
      ...complete,
      importedArticleCount: 10,
    });

    for (let repeat = 0; repeat < 3; repeat++) {
      harness.settings.freshRss!.lastSuccessfulPullAt = 1;
      await expect(harness.pull()).resolves.toMatchObject({
        ...complete,
        importedArticleCount: 0,
      });
      expect(harness.idPageCursors).toEqual([null]);
      expect(harness.settings.freshRss?.lastSuccessfulPullAt).toBeGreaterThan(
        1,
      );
    }
    expect(harness.importedIds()).toEqual(harness.server.ids);
  });

  it("imports new head articles on every refresh while a backlog resumes", async () => {
    const harness = createHistoryHarness(idRange(1, 1000));
    await expect(harness.pull()).resolves.toMatchObject(limited);

    let nextId = 1001;
    let result = await harness.pull();
    for (let refresh = 0; refresh < 10; refresh++) {
      const newIds = [nextId, nextId + 1, nextId + 2];
      nextId += 3;
      harness.publish(newIds);
      result = await harness.pull();
      expect(harness.importedIds()).toEqual(expect.arrayContaining(newIds));
      expect(harness.idPageCursors.length).toBeLessThanOrEqual(5);
    }

    expect(result).toMatchObject(complete);
    expect(harness.importedIds()).toEqual(harness.server.ids);
  });

  it("closes a multi-page gap of new articles without skipping any", async () => {
    const harness = createHistoryHarness(idRange(1, 20));
    await expect(harness.pull()).resolves.toMatchObject(complete);

    harness.publish(idRange(21, 180));
    await expect(harness.pull()).resolves.toMatchObject({
      ...complete,
      importedArticleCount: 160,
    });

    expect(harness.importedIds()).toEqual(harness.server.ids);
  });

  it("closes overlapping gaps when more than one budget arrives between pulls", async () => {
    const harness = createHistoryHarness(idRange(1, 600));
    await expect(harness.pull()).resolves.toMatchObject(limited);
    harness.publish(idRange(601, 900));
    await expect(harness.pull()).resolves.toMatchObject(limited);
    harness.publish(idRange(901, 1200));
    await expect(harness.pull()).resolves.toMatchObject(limited);

    let refreshes = 0;
    while ((await harness.pull()).outcome === "synced") {
      refreshes++;
      if ((await harness.readSidecar())?.continuations?.length === 0) break;
      expect(refreshes).toBeLessThan(10);
    }

    expect(harness.importedIds()).toEqual(harness.server.ids);
    expect(harness.requestedContentIds).toHaveLength(1200);
    expect(new Set(harness.requestedContentIds).size).toBe(1200);
    await expect(harness.pull()).resolves.toMatchObject(complete);
  });

  it("keeps new head articles and the saved cursor when a backlog page fails", async () => {
    const harness = createHistoryHarness(idRange(1, 400));
    await expect(harness.pull()).resolves.toMatchObject(limited);

    harness.publish([401]);
    // The backlog resumes after article 151, the last one of the first pull.
    harness.server.failIdsAfterCursor = "151";
    await expect(harness.pull()).resolves.toMatchObject({
      outcome: "synced",
      partial: true,
      failedFeedCount: 1,
      importedArticleCount: 1,
    });
    expect(harness.importedIds()).toEqual(idRange(151, 401).reverse());

    harness.server.failIdsAfterCursor = null;
    await expect(harness.pull()).resolves.toMatchObject({
      ...complete,
      importedArticleCount: 150,
    });
    expect(harness.idPageCursors).toEqual([null, "151", "101", "51", "1"]);
    expect(harness.importedIds()).toEqual(harness.server.ids);
  });

  it("repeats an interrupted pull without gaps when saving its progress fails", async () => {
    const harness = createHistoryHarness(idRange(1, 400));
    await expect(harness.pull()).resolves.toMatchObject(limited);
    const before = await harness.readSidecar();

    harness.publish(idRange(401, 700));
    harness.sidecarWrite.mockImplementationOnce(async (next) => {
      await harness.repository.write(next);
      throw new Error("sidecar write failed");
    });
    await expect(harness.pull()).rejects.toThrow("sidecar write failed");
    expect(await harness.readSidecar()).toEqual(before);
    expect(harness.importedIds()).toEqual(idRange(151, 400).reverse());

    while ((await harness.readSidecar())?.continuations?.length) {
      await harness.pull();
    }
    expect(harness.importedIds()).toEqual(harness.server.ids);
  });

  it("restores an empty position when the first progress save fails", async () => {
    const harness = createHistoryHarness(idRange(1, 10));
    harness.sidecarWrite.mockImplementationOnce(async (next) => {
      await harness.repository.write(next);
      throw new Error("sidecar write failed");
    });
    await expect(harness.pull()).rejects.toThrow("sidecar write failed");

    await expect(harness.pull()).resolves.toMatchObject({
      ...complete,
      importedArticleCount: 10,
    });
  });

  it("walks the full history again when the last known newest article was purged", async () => {
    const harness = createHistoryHarness(idRange(1, 120));
    await expect(harness.pull()).resolves.toMatchObject(complete);

    harness.server.ids = harness.server.ids.filter((id) => id !== 120);
    harness.publish([121]);
    await expect(harness.pull()).resolves.toMatchObject({
      ...complete,
      importedArticleCount: 1,
    });
    await expect(harness.pull()).resolves.toMatchObject(complete);
    expect(harness.idPageCursors).toEqual([null]);
  });

  it("does not import articles again after local retention removed them", async () => {
    const harness = createHistoryHarness(idRange(1, 300));
    harness.settings.maxItems = 30;
    harness.settings.protectUnread = false;
    await harness.pull();
    await expect(harness.pull()).resolves.toMatchObject(complete);
    expect(harness.importedIds()).toEqual(idRange(271, 300).reverse());

    harness.publish([301]);
    await expect(harness.pull()).resolves.toMatchObject({
      ...complete,
      importedArticleCount: 1,
    });
    expect(harness.importedIds()).toEqual(idRange(272, 301).reverse());
    expect(new Set(harness.requestedContentIds).size).toBe(301);
    expect(harness.requestedContentIds).toHaveLength(301);
  });

  it("counts only the articles a pull adds after an account switch", async () => {
    const harness = createHistoryHarness(idRange(1, 60));
    harness.settings.maxItems = 30;
    harness.settings.protectUnread = false;
    await expect(harness.pull()).resolves.toMatchObject({
      ...complete,
      importedArticleCount: 30,
    });

    await harness.repository.activate({ ...scope, remoteUserId: "other" });
    await harness.repository.activate(scope);
    harness.publish([61]);

    await expect(harness.pull()).resolves.toMatchObject({
      ...complete,
      importedArticleCount: 1,
    });
    expect(harness.importedIds()).toEqual(idRange(32, 61).reverse());
  });

  it("imports the whole history again for a feed the user deleted locally", async () => {
    const harness = createHistoryHarness(idRange(1, 260));
    await harness.pull();
    harness.settings.feeds = [];

    await expect(harness.pull()).resolves.toMatchObject({
      ...limited,
      importedArticleCount: 250,
    });
    await expect(harness.pull()).resolves.toMatchObject(complete);
    expect(harness.importedIds()).toEqual(harness.server.ids);
  });

  it("retries an ambiguous backlog article instead of treating it as imported", async () => {
    const harness = createHistoryHarness(idRange(1, 260));
    await harness.pull();
    const feed = harness.settings.feeds[0];
    const copy = {
      ...feed.items[0],
      title: "Article 5",
      link: "https://article.example.test/5",
    };
    const imported = feed.items;
    feed.items = [
      ...imported,
      { ...copy, guid: "local-one" },
      { ...copy, guid: "local-two" },
    ];

    for (let repeat = 0; repeat < 2; repeat++) {
      harness.publish([261 + repeat]);
      await expect(harness.pull()).resolves.toMatchObject({
        outcome: "synced",
        ambiguousArticleCount: 1,
      });
    }

    const current = harness.settings.feeds[0];
    current.items = current.items.filter(
      (item) => !item.guid.startsWith("local-"),
    );
    await expect(harness.pull()).resolves.toMatchObject({
      ...complete,
      importedArticleCount: 1,
    });
    expect(harness.importedIds()).toEqual(harness.server.ids);
  });

  it("recovers head articles missed by progress saved without a newest-article marker", async () => {
    const harness = createHistoryHarness(idRange(1, 300));
    await harness.pull();
    const { headMarkers: _headMarkers, ...saved } =
      (await harness.readSidecar())!;
    await harness.repository.write({ ...saved, headMarkers: [] });

    harness.publish([301, 302]);
    await harness.pull();
    await expect(harness.pull()).resolves.toMatchObject(complete);
    expect(harness.importedIds()).toEqual(harness.server.ids);
  });
});
