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

function makeSettings(
  stateSyncMode: "two-way" | "receive-only" = "receive-only",
): RssDashboardSettings {
  const settings = structuredClone(DEFAULT_SETTINGS);
  settings.freshRss = {
    endpoint,
    credentialReference: "secret-reference",
    status: "connected",
    stateSyncMode,
  };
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

function stateSyncHarness(input: {
  settings: RssDashboardSettings;
  sidecar: FreshRssSidecarFile;
  readIds?: string[];
  unreadIds?: string[];
  readPages?: Array<{ ids: string[]; continuation: string | null }>;
  unreadPages?: Array<{ ids: string[]; continuation: string | null }>;
  unavailableUnread?: boolean;
  accountId?: string;
  writeStatus?: number;
  writeStatuses?: number[];
  tokenStatuses?: number[];
  accountIds?: string[];
  retryWaits?: number[];
  retryJitter?: () => number;
  subscriptions?: Array<{ id: string; title: string; url: string }>;
  recentIds?: string[];
  articles?: Array<Record<string, unknown>>;
  onWrite?: () => void;
}) {
  const requests: string[] = [];
  const statePageCounts = new Map<string, number>();
  let loginCount = 0;
  let accountInfoCount = 0;
  let tokenCount = 0;
  const request = vi.fn<FreshRssHttpClient["request"]>(async (request) => {
    requests.push(request.url);
    if (request.url.endsWith("/accounts/ClientLogin")) {
      loginCount += 1;
      return { status: 200, text: `Auth=session-token-${loginCount}` };
    }
    if (request.url.includes("/reader/api/0/user-info")) {
      const accountId = input.accountIds?.[accountInfoCount];
      accountInfoCount += 1;
      return {
        status: 200,
        text: JSON.stringify({
          userId: accountId ?? input.accountId ?? scope.remoteUserId,
        }),
      };
    }
    if (request.url.endsWith("/reader/api/0/token")) {
      tokenCount += 1;
      const status = input.tokenStatuses?.shift() ?? 200;
      return {
        status,
        text: status === 200 ? `fresh-token-${tokenCount}` : "rejected",
      };
    }
    if (request.url.endsWith("/reader/api/0/edit-tag")) {
      input.onWrite?.();
      const status = input.writeStatuses?.shift() ?? input.writeStatus ?? 200;
      return { status, text: status === 200 ? "OK" : "rejected" };
    }
    if (request.url.includes("/reader/api/0/subscription/list")) {
      return {
        status: 200,
        text: JSON.stringify({
          subscriptions: (input.subscriptions ?? []).map((subscription) => ({
            ...subscription,
          })),
        }),
      };
    }
    if (request.url.includes("/reader/api/0/stream/items/ids")) {
      const stream = new URL(request.url).searchParams.get("s");
      if (
        stream === "user/-/state/com.google/unread" &&
        input.unavailableUnread
      ) {
        return { status: 503, text: "temporarily unavailable" };
      }
      const pages =
        stream === "user/-/state/com.google/read"
          ? input.readPages
          : stream === "user/-/state/com.google/unread"
            ? input.unreadPages
            : undefined;
      if (pages) {
        const pageIndex = statePageCounts.get(stream ?? "") ?? 0;
        statePageCounts.set(stream ?? "", pageIndex + 1);
        const page = pages[pageIndex];
        if (!page) return { status: 503, text: "unexpected extra page" };
        return {
          status: 200,
          text: JSON.stringify({
            itemRefs: page.ids.map((id) => ({ id })),
            continuation: page.continuation,
          }),
        };
      }
      const ids =
        stream === "user/-/state/com.google/read"
          ? (input.readIds ?? [])
          : stream === "user/-/state/com.google/unread"
            ? (input.unreadIds ?? [])
            : (input.recentIds ?? []);
      return {
        status: 200,
        text: JSON.stringify({ itemRefs: ids.map((id) => ({ id })) }),
      };
    }
    if (request.url.endsWith("/reader/api/0/stream/items/contents")) {
      return {
        status: 200,
        text: JSON.stringify({ items: input.articles ?? [] }),
      };
    }
    throw new Error(`Unexpected FreshRSS request: ${request.url}`);
  });
  const sidecarRepository = {
    read: vi.fn(async () => input.sidecar),
    write: vi.fn(async (next: FreshRssSidecarFile) => {
      Object.assign(input.sidecar, next);
    }),
  };
  const saveSettings = vi.fn(async () => undefined);
  const waitForRetry = input.retryWaits
    ? async (delayMs: number) => {
        input.retryWaits?.push(delayMs);
      }
    : undefined;
  const coordinator = new FreshRssSyncCoordinator({
    httpClient: { request },
    getSettings: () => input.settings,
    saveSettings,
    sidecarRepository,
    ...(waitForRetry ? { waitForRetry } : {}),
    ...(input.retryJitter ? { retryJitter: input.retryJitter } : {}),
  });
  return { coordinator, request, requests, sidecarRepository, saveSettings };
}

describe("FreshRSS inbound sync", () => {
  it("matches decimal item references with tagged content and read-state IDs across syncs", async () => {
    const settings = makeSettings("two-way");
    const sidecar = makeSidecar();
    const decimalId = "1797374869574281";
    const taggedId = "tag:google.com,2005:reader/item/000662b3f2a11289";
    const harness = stateSyncHarness({
      settings,
      sidecar,
      subscriptions: [
        {
          id: "feed/6",
          title: "Feed",
          url: "https://feed.example.test/rss.xml",
        },
      ],
      recentIds: [decimalId],
      readIds: [decimalId],
      articles: [{ id: taggedId, title: "Imported article" }],
    });

    await expect(
      harness.coordinator.run({
        endpoint,
        credentials,
        scope,
        owner: makeOwner(),
      }),
    ).resolves.toMatchObject({ outcome: "synced", importedArticleCount: 1 });
    expect(settings.feeds[0]?.items[0]).toMatchObject({
      guid: taggedId,
      read: true,
    });
    expect(sidecar.articleBindings).toMatchObject([
      { remoteArticleId: taggedId },
    ]);

    await expect(
      harness.coordinator.run({
        endpoint,
        credentials,
        scope,
        owner: makeOwner(),
      }),
    ).resolves.toMatchObject({ outcome: "synced", importedArticleCount: 0 });
    expect(settings.feeds[0]?.items).toHaveLength(1);
  });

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
    const saveSettings = vi.fn(async () => undefined);
    const sidecarRepository = {
      read: vi.fn(async () => sidecar),
      write: vi.fn(async (next: FreshRssSidecarFile) => {
        Object.assign(sidecar, next);
      }),
    };
    const owner = makeOwner();
    const coordinator = new FreshRssSyncCoordinator({
      httpClient: { request },
      getSettings: () => settings,
      saveSettings,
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
    expect(owner.beginCommit).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "https://reader.example.test/greader.php/reader/api/0/stream/items/ids?output=json&n=50&s=feed%2F6",
        signal: owner.signal,
      }),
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
          items: [{ id: "article/new", title: "New article" }],
        }),
      });
    const coordinator = new FreshRssSyncCoordinator({
      httpClient: { request },
      getSettings: () => settings,
      saveSettings: vi.fn(async () => undefined),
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
      excludeFromRefresh: false,
    });
    expect(settings.feeds[0]?.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          guid: "local-article",
          read: true,
          starred: true,
          tags: [expect.objectContaining({ name: "Personal" })],
        }),
        expect.objectContaining({ guid: "article/new", read: false }),
      ]),
    );
    expect(settings.feeds[1]?.feedId).toBe("unrelated-feed");
    expect(sidecar.feedBindings).toEqual([
      { feedId: "local-feed", remoteSubscriptionId: "feed/6" },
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
      sidecarRepository,
    });

    await expect(
      coordinator.run({ endpoint, credentials, scope, owner: makeOwner() }),
    ).resolves.toEqual({ outcome: "storage-migration-required" });
    expect(request).not.toHaveBeenCalled();
    expect(sidecarRepository.read).not.toHaveBeenCalled();
  });

  it("defaults to two-way and imports remote state for an existing binding", async () => {
    const settings = makeSettings("two-way");
    settings.feeds = [
      makeFeed({
        feedId: "local-feed",
        url: "https://feed.example.test/rss.xml",
        items: [
          {
            title: "Bound article",
            link: "https://article.example.test/1",
            description: "",
            pubDate: "2026-01-01T00:00:00.000Z",
            guid: "article-1",
            read: false,
            feedTitle: "Feed",
            feedUrl: "https://feed.example.test/rss.xml",
            coverImage: "",
          },
        ],
      }),
    ];
    const sidecar = makeSidecar();
    sidecar.feedBindings = [
      { feedId: "local-feed", remoteSubscriptionId: "feed/6" },
    ];
    sidecar.articleBindings = [
      { feedId: "local-feed", guid: "article-1", remoteArticleId: "remote/1" },
    ];
    const harness = stateSyncHarness({
      settings,
      sidecar,
      readIds: ["remote/1"],
    });

    await expect(
      harness.coordinator.run({
        endpoint,
        credentials,
        scope,
        owner: makeOwner(),
      }),
    ).resolves.toMatchObject({ outcome: "synced" });

    expect(settings.feeds[0]?.items[0]?.read).toBe(true);
    expect(
      harness.requests.some((url) => url.includes("state%2Fcom.google%2Fread")),
    ).toBe(true);
    expect(
      harness.requests.some((url) =>
        url.includes("state%2Fcom.google%2Funread"),
      ),
    ).toBe(true);
  });

  it("reconciles paged read state only after both streams finish", async () => {
    const settings = makeSettings("two-way");
    settings.feeds = [
      makeFeed({
        feedId: "local-feed",
        url: "https://feed.example.test/rss.xml",
        items: [
          {
            title: "Bound article",
            link: "https://article.example.test/1",
            description: "",
            pubDate: "2026-01-01T00:00:00.000Z",
            guid: "article-1",
            read: false,
            feedTitle: "Feed",
            feedUrl: "https://feed.example.test/rss.xml",
            coverImage: "",
          },
        ],
      }),
    ];
    const sidecar = makeSidecar();
    sidecar.feedBindings = [
      { feedId: "local-feed", remoteSubscriptionId: "feed/6" },
    ];
    sidecar.articleBindings = [
      { feedId: "local-feed", guid: "article-1", remoteArticleId: "remote/1" },
    ];
    const harness = stateSyncHarness({
      settings,
      sidecar,
      subscriptions: [
        {
          id: "feed/6",
          title: "Feed",
          url: "https://feed.example.test/rss.xml",
        },
      ],
      readPages: [
        { ids: ["other/read"], continuation: "next-read" },
        { ids: ["remote/1"], continuation: null },
      ],
      unreadPages: [{ ids: [], continuation: null }],
    });

    await harness.coordinator.run({
      endpoint,
      credentials,
      scope,
      owner: makeOwner(),
    });

    expect(settings.feeds[0]?.items[0]?.read).toBe(true);
    expect(sidecar.checkpoints).toHaveLength(1);
    expect(
      harness.requests.filter((url) =>
        url.includes("state%2Fcom.google%2Fread"),
      ),
    ).toHaveLength(2);
  });

  it("does not apply a partial state scan or advance its checkpoint", async () => {
    const settings = makeSettings("two-way");
    settings.feeds = [
      makeFeed({
        feedId: "local-feed",
        url: "https://feed.example.test/rss.xml",
        items: [
          {
            title: "Bound article",
            link: "https://article.example.test/1",
            description: "",
            pubDate: "2026-01-01T00:00:00.000Z",
            guid: "article-1",
            read: false,
            feedTitle: "Feed",
            feedUrl: "https://feed.example.test/rss.xml",
            coverImage: "",
          },
        ],
      }),
    ];
    const sidecar = makeSidecar();
    sidecar.feedBindings = [
      { feedId: "local-feed", remoteSubscriptionId: "feed/6" },
    ];
    sidecar.articleBindings = [
      { feedId: "local-feed", guid: "article-1", remoteArticleId: "remote/1" },
    ];
    const harness = stateSyncHarness({
      settings,
      sidecar,
      subscriptions: [
        {
          id: "feed/6",
          title: "Feed",
          url: "https://feed.example.test/rss.xml",
        },
      ],
      readIds: ["remote/1"],
      unavailableUnread: true,
    });

    await expect(
      harness.coordinator.run({
        endpoint,
        credentials,
        scope,
        owner: makeOwner(),
      }),
    ).resolves.toMatchObject({ outcome: "synced", partial: true });

    expect(
      settings.feeds[0]?.items.find((item) => item.guid === "article-1")?.read,
    ).toBe(false);
    expect(sidecar.checkpoints).toEqual([]);
  });

  it("keeps Receive-only imports active without reading or writing article state", async () => {
    const settings = makeSettings("receive-only");
    const sidecar = makeSidecar();
    sidecar.pendingFacetMutations = [
      {
        operationId: "pending-read",
        remoteArticleId: "remote/old",
        facet: "read",
        desiredState: true,
        createdAtMs: 1,
        attemptCount: 0,
        lastError: null,
      },
    ];
    const harness = stateSyncHarness({
      settings,
      sidecar,
      subscriptions: [
        {
          id: "feed/6",
          title: "Remote feed",
          url: "https://feed.example.test/rss.xml",
        },
      ],
      recentIds: ["remote/new"],
      articles: [{ id: "remote/new", title: "Imported article" }],
    });

    await expect(
      harness.coordinator.run({
        endpoint,
        credentials,
        scope,
        owner: makeOwner(),
      }),
    ).resolves.toMatchObject({ outcome: "synced", importedArticleCount: 1 });

    expect(settings.feeds[0]?.items[0]).toMatchObject({
      guid: "remote/new",
      read: false,
    });
    expect(sidecar.pendingFacetMutations).toMatchObject([
      { operationId: "pending-read", desiredState: true },
    ]);
    expect(
      harness.requests.some((url) => url.endsWith("/reader/api/0/token")),
    ).toBe(false);
    expect(
      harness.requests.some((url) => url.endsWith("/reader/api/0/edit-tag")),
    ).toBe(false);
    expect(
      harness.requests.some((url) => url.includes("state%2Fcom.google%2F")),
    ).toBe(false);
  });

  it("sends queued Receive-only changes after switching back to Two-way", async () => {
    const settings = makeSettings("receive-only");
    const sidecar = makeSidecar();
    sidecar.pendingFacetMutations = [
      {
        operationId: "pending-read",
        remoteArticleId: "remote/old",
        facet: "read",
        desiredState: true,
        createdAtMs: 1,
        attemptCount: 0,
        lastError: null,
      },
    ];
    const receiveOnly = stateSyncHarness({ settings, sidecar });
    await receiveOnly.coordinator.run({
      endpoint,
      credentials,
      scope,
      owner: makeOwner(),
    });
    expect(sidecar.pendingFacetMutations).toHaveLength(1);
    expect(receiveOnly.requests.some((url) => url.includes("edit-tag"))).toBe(
      false,
    );

    settings.freshRss!.stateSyncMode = "two-way";
    const twoWay = stateSyncHarness({ settings, sidecar });
    await twoWay.coordinator.run({
      endpoint,
      credentials,
      scope,
      owner: makeOwner(),
    });

    expect(
      twoWay.requests.some((url) => url.endsWith("/reader/api/0/edit-tag")),
    ).toBe(true);
    expect(sidecar.pendingFacetMutations).toEqual([]);
  });

  it("does not send queued mutations when the authenticated account changes", async () => {
    const settings = makeSettings("two-way");
    const sidecar = makeSidecar();
    sidecar.pendingFacetMutations = [
      {
        operationId: "pending-read",
        remoteArticleId: "remote/old",
        facet: "read",
        desiredState: true,
        createdAtMs: 1,
        attemptCount: 0,
        lastError: null,
      },
    ];
    const harness = stateSyncHarness({
      settings,
      sidecar,
      accountId: "another-user",
    });

    await expect(
      harness.coordinator.run({
        endpoint,
        credentials,
        scope,
        owner: makeOwner(),
      }),
    ).resolves.toEqual({ outcome: "scope-mismatch" });
    expect(harness.requests.some((url) => url.includes("edit-tag"))).toBe(
      false,
    );
    expect(sidecar.pendingFacetMutations).toHaveLength(1);
  });

  it("keeps a queued mutation when sync is cancelled during its remote write", async () => {
    const settings = makeSettings("two-way");
    const sidecar = makeSidecar();
    sidecar.pendingFacetMutations = [
      {
        operationId: "pending-read",
        remoteArticleId: "remote/old",
        facet: "read",
        desiredState: true,
        createdAtMs: 1,
        attemptCount: 0,
        lastError: null,
      },
    ];
    const controller = new AbortController();
    const harness = stateSyncHarness({
      settings,
      sidecar,
      onWrite: () => controller.abort(),
    });

    await expect(
      harness.coordinator.run({
        endpoint,
        credentials,
        scope,
        owner: makeOwner(controller.signal),
      }),
    ).rejects.toThrow("sync stopped");
    expect(sidecar.pendingFacetMutations).toMatchObject([
      { operationId: "pending-read", desiredState: true },
    ]);
    expect(harness.sidecarRepository.write).not.toHaveBeenCalled();
  });

  it("retains failed writes and does not replay terminal errors automatically", async () => {
    const settings = makeSettings("two-way");
    const sidecar = makeSidecar();
    sidecar.pendingFacetMutations = [
      {
        operationId: "pending-read",
        remoteArticleId: "remote/old",
        facet: "read",
        desiredState: true,
        createdAtMs: 1,
        attemptCount: 0,
        lastError: null,
      },
    ];
    const first = stateSyncHarness({ settings, sidecar, writeStatus: 422 });

    await expect(
      first.coordinator.run({
        endpoint,
        credentials,
        scope,
        owner: makeOwner(),
      }),
    ).resolves.toEqual({ outcome: "server-unavailable" });
    expect(sidecar.pendingFacetMutations).toMatchObject([
      {
        operationId: "pending-read",
        attemptCount: 1,
        retryDisposition: "manual",
      },
    ]);

    const retry = stateSyncHarness({ settings, sidecar });
    await retry.coordinator.run({
      endpoint,
      credentials,
      scope,
      owner: makeOwner(),
    });
    expect(
      retry.requests.some((url) => url.endsWith("/reader/api/0/token")),
    ).toBe(false);
    expect(
      retry.requests.some((url) => url.endsWith("/reader/api/0/edit-tag")),
    ).toBe(false);
    expect(sidecar.pendingFacetMutations).toHaveLength(1);
  });

  it("keeps a newer local read choice ahead of an in-flight acknowledgement and pull", async () => {
    const settings = makeSettings("two-way");
    settings.feeds = [
      makeFeed({
        feedId: "local-feed",
        url: "https://feed.example.test/rss.xml",
        items: [
          {
            title: "Bound article",
            link: "https://article.example.test/1",
            description: "",
            pubDate: "2026-01-01T00:00:00.000Z",
            guid: "article-1",
            read: true,
            feedTitle: "Feed",
            feedUrl: "https://feed.example.test/rss.xml",
            coverImage: "",
          },
        ],
      }),
    ];
    const sidecar = makeSidecar();
    sidecar.feedBindings = [
      { feedId: "local-feed", remoteSubscriptionId: "feed/6" },
    ];
    sidecar.articleBindings = [
      { feedId: "local-feed", guid: "article-1", remoteArticleId: "remote/1" },
    ];
    sidecar.pendingFacetMutations = [
      {
        operationId: "older-read",
        remoteArticleId: "remote/1",
        facet: "read",
        desiredState: true,
        createdAtMs: 1,
        attemptCount: 0,
        lastError: null,
      },
    ];
    const harness = stateSyncHarness({
      settings,
      sidecar,
      readIds: ["remote/1"],
      subscriptions: [
        {
          id: "feed/6",
          title: "Feed",
          url: "https://feed.example.test/rss.xml",
        },
      ],
      recentIds: ["remote/new"],
      articles: [{ id: "remote/new", title: "New article" }],
      onWrite: () => {
        sidecar.pendingFacetMutations = [
          {
            operationId: "newer-unread",
            remoteArticleId: "remote/1",
            facet: "read",
            desiredState: false,
            createdAtMs: 2,
            attemptCount: 0,
            lastError: null,
          },
        ];
      },
    });

    await harness.coordinator.run({
      endpoint,
      credentials,
      scope,
      owner: makeOwner(),
    });

    expect(sidecar.pendingFacetMutations).toMatchObject([
      { operationId: "newer-unread", desiredState: false },
    ]);
    expect(
      settings.feeds[0]?.items.find((item) => item.guid === "article-1")?.read,
    ).toBe(false);
    expect(settings.feeds[0]?.items).toHaveLength(2);
  });

  it("retries transient read-state writes with bounded backoff", async () => {
    const settings = makeSettings("two-way");
    const sidecar = makeSidecar();
    sidecar.pendingFacetMutations = [
      {
        operationId: "pending-read",
        remoteArticleId: "remote/old",
        facet: "read",
        desiredState: true,
        createdAtMs: 1,
        attemptCount: 0,
        lastError: null,
      },
    ];
    const retryWaits: number[] = [];
    const harness = stateSyncHarness({
      settings,
      sidecar,
      writeStatuses: [503, 503, 200],
      retryWaits,
      retryJitter: () => 0.5,
    });

    await expect(
      harness.coordinator.run({
        endpoint,
        credentials,
        scope,
        owner: makeOwner(),
      }),
    ).resolves.toMatchObject({ outcome: "synced" });

    expect(
      harness.requests.filter((url) => url.endsWith("/reader/api/0/edit-tag")),
    ).toHaveLength(3);
    expect(retryWaits).toEqual([1125, 2125]);
    expect(sidecar.pendingFacetMutations).toEqual([]);
  });

  it("keeps transient mutations pending after retry exhaustion", async () => {
    const settings = makeSettings("two-way");
    const sidecar = makeSidecar();
    sidecar.pendingFacetMutations = [
      {
        operationId: "pending-read",
        remoteArticleId: "remote/old",
        facet: "read",
        desiredState: true,
        createdAtMs: 1,
        attemptCount: 0,
        lastError: null,
      },
    ];
    const retryWaits: number[] = [];
    const harness = stateSyncHarness({
      settings,
      sidecar,
      writeStatus: 503,
      retryWaits,
      retryJitter: () => 0.5,
    });

    await expect(
      harness.coordinator.run({
        endpoint,
        credentials,
        scope,
        owner: makeOwner(),
      }),
    ).resolves.toEqual({ outcome: "server-unavailable" });

    expect(
      harness.requests.filter((url) => url.endsWith("/reader/api/0/edit-tag")),
    ).toHaveLength(4);
    expect(retryWaits).toEqual([1125, 2125, 4125]);
    expect(sidecar.pendingFacetMutations).toMatchObject([
      { operationId: "pending-read", attemptCount: 1 },
    ]);
    expect(sidecar.checkpoints).toEqual([]);
  });

  it("refreshes authentication once after a rejected mutation", async () => {
    const settings = makeSettings("two-way");
    const sidecar = makeSidecar();
    sidecar.pendingFacetMutations = [
      {
        operationId: "pending-read",
        remoteArticleId: "remote/old",
        facet: "read",
        desiredState: true,
        createdAtMs: 1,
        attemptCount: 0,
        lastError: null,
      },
    ];
    const harness = stateSyncHarness({
      settings,
      sidecar,
      writeStatuses: [401, 200],
    });

    await expect(
      harness.coordinator.run({
        endpoint,
        credentials,
        scope,
        owner: makeOwner(),
      }),
    ).resolves.toMatchObject({ outcome: "synced" });

    expect(
      harness.requests.filter((url) => url.endsWith("/accounts/ClientLogin")),
    ).toHaveLength(2);
    expect(
      harness.requests.filter((url) => url.endsWith("/reader/api/0/edit-tag")),
    ).toHaveLength(2);
    const writes = harness.request.mock.calls
      .map(([request]) => request)
      .filter((request) => request.url.endsWith("/reader/api/0/edit-tag"));
    expect(writes.map((request) => request.headers?.Authorization)).toEqual([
      "GoogleLogin auth=session-token-1",
      "GoogleLogin auth=session-token-2",
    ]);
    expect(sidecar.pendingFacetMutations).toEqual([]);
  });

  it("refreshes authentication once when the modification token is rejected", async () => {
    const settings = makeSettings("two-way");
    const sidecar = makeSidecar();
    sidecar.pendingFacetMutations = [
      {
        operationId: "pending-read",
        remoteArticleId: "remote/old",
        facet: "read",
        desiredState: true,
        createdAtMs: 1,
        attemptCount: 0,
        lastError: null,
      },
    ];
    const harness = stateSyncHarness({
      settings,
      sidecar,
      tokenStatuses: [401, 200],
    });

    await expect(
      harness.coordinator.run({
        endpoint,
        credentials,
        scope,
        owner: makeOwner(),
      }),
    ).resolves.toMatchObject({ outcome: "synced" });

    expect(
      harness.requests.filter((url) => url.endsWith("/accounts/ClientLogin")),
    ).toHaveLength(2);
    expect(
      harness.requests.filter((url) => url.endsWith("/reader/api/0/edit-tag")),
    ).toHaveLength(1);
    expect(sidecar.pendingFacetMutations).toEqual([]);
  });

  it("does not replay a mutation after refreshed authentication changes account", async () => {
    const settings = makeSettings("two-way");
    const sidecar = makeSidecar();
    sidecar.pendingFacetMutations = [
      {
        operationId: "pending-read",
        remoteArticleId: "remote/old",
        facet: "read",
        desiredState: true,
        createdAtMs: 1,
        attemptCount: 0,
        lastError: null,
      },
    ];
    const harness = stateSyncHarness({
      settings,
      sidecar,
      writeStatus: 401,
      accountIds: [scope.remoteUserId, "another-user"],
    });

    await expect(
      harness.coordinator.run({
        endpoint,
        credentials,
        scope,
        owner: makeOwner(),
      }),
    ).resolves.toEqual({ outcome: "scope-mismatch" });

    expect(
      harness.requests.filter((url) => url.endsWith("/reader/api/0/edit-tag")),
    ).toHaveLength(1);
    expect(sidecar.pendingFacetMutations).toHaveLength(1);
  });

  it("stops promptly when cancelled during transient retry backoff", async () => {
    vi.useFakeTimers();
    try {
      const settings = makeSettings("two-way");
      const sidecar = makeSidecar();
      sidecar.pendingFacetMutations = [
        {
          operationId: "pending-read",
          remoteArticleId: "remote/old",
          facet: "read",
          desiredState: true,
          createdAtMs: 1,
          attemptCount: 0,
          lastError: null,
        },
      ];
      const controller = new AbortController();
      const harness = stateSyncHarness({ settings, sidecar, writeStatus: 503 });
      const run = harness.coordinator.run({
        endpoint,
        credentials,
        scope,
        owner: makeOwner(controller.signal),
      });
      await vi.advanceTimersByTimeAsync(10);
      controller.abort();

      await expect(run).rejects.toThrow("sync stopped");
      expect(sidecar.pendingFacetMutations).toHaveLength(1);
      expect(harness.sidecarRepository.write).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
