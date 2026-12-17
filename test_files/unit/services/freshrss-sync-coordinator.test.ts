import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type RssDashboardSettings,
} from "../../../src/types/types";
import type { FreshRssHttpClient } from "../../../src/services/freshrss-connection-service";
import type { FreshRssSidecarFile } from "../../../src/services/freshrss-connection-scope-repository";
import { FreshRssSyncCoordinator } from "../../../src/services/freshrss-sync-coordinator";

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
    const coordinator = new FreshRssSyncCoordinator({
      httpClient: { request },
      getSettings: () => settings,
      saveSettings,
      verifyPersistedFeeds: async () => {
        commitEvents.push("verified");
      },
      sidecarRepository,
    });

    await expect(
      coordinator.run({ endpoint, credentials, scope, owner }),
    ).resolves.toMatchObject({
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
    expect(saveSettings).toHaveBeenCalledOnce();
    expect(commitEvents).toEqual(["settings", "verified", "sidecar"]);
    expect(owner.beginCommit).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "https://reader.example.test/greader.php/reader/api/0/stream/items/ids?output=json&n=50&s=feed%2F6",
        signal: owner.signal,
      }),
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
      importedArticleCount: 1,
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
    const sidecar = makeSidecar();
    sidecar.feedBindings = [
      { feedId: "deleted-feed", remoteSubscriptionId: "feed/6" },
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
        text: JSON.stringify({ itemRefs: [] }),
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
    ).resolves.toMatchObject({ outcome: "synced", createdFeedCount: 1 });
    expect(settings.feeds).toHaveLength(1);
    expect(settings.feeds[0]).toMatchObject({
      title: "Remote title",
      url: "https://feed.example.test/rss.xml",
      folder: "Imported RSS",
    });
    expect(sidecar.feedBindings).toEqual([
      { feedId: settings.feeds[0]?.feedId, remoteSubscriptionId: "feed/6" },
    ]);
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
        text: JSON.stringify({ itemRefs: [], continuation: "next-page" }),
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
    expect(request).toHaveBeenCalledTimes(4);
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
});
