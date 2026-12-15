import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, type Feed } from "../../../src/types/types";
import type { FreshRssSidecarFile } from "../../../src/services/freshrss-connection-scope-repository";
import type { FreshRssConnectionScope } from "../../../src/services/freshrss-connection-service";
import {
  FreshRssConnectionScopeRepository,
  type FreshRssConnectionScopeStore,
} from "../../../src/services/freshrss-connection-scope-repository";
import {
  FreshRssPendingWriteTracker,
  queueFreshRssReadStateChanges,
} from "../../../src/services/freshrss-article-state";

const scope: FreshRssConnectionScope = {
  endpoint: "https://reader.example.test/greader.php",
  remoteUserId: "remote-user",
};

const feed: Feed = {
  feedId: "local-feed",
  title: "Feed",
  url: "https://feed.example.test/rss.xml",
  folder: "RSS",
  items: [],
  lastUpdated: 0,
};

function createSettings() {
  const settings = structuredClone(DEFAULT_SETTINGS);
  settings.freshRss = {
    endpoint: scope.endpoint,
    credentialReference: "secret-reference",
    status: "connected",
    stateSyncMode: "receive-only",
  };
  settings.feeds = [feed];
  return settings;
}

function createSidecar(): FreshRssSidecarFile {
  return {
    version: 2,
    scope,
    pendingFacetMutations: [],
    feedBindings: [{ feedId: feed.feedId!, remoteSubscriptionId: "feed/6" }],
    articleBindings: [
      { feedId: feed.feedId!, guid: "article-1", remoteArticleId: "remote/1" },
    ],
    checkpoints: [],
  };
}

function serializedStore(initial: string | null) {
  let contents = initial;
  const store: FreshRssConnectionScopeStore = {
    exists: vi.fn(async () => contents !== null),
    read: vi.fn(async () => {
      if (contents === null) throw new Error("missing sidecar");
      return contents;
    }),
    write: vi.fn(async (_path, value) => {
      contents = value;
    }),
  };
  return { store, getContents: () => contents };
}

function repository(store: FreshRssConnectionScopeStore) {
  return new FreshRssConnectionScopeRepository(store, {
    sidecarPath: "sidecar.json",
    createQuarantinePath: () => "quarantine.json",
  });
}

describe("FreshRSS local read-state queue", () => {
  it("drains queued sidecar writes, including work added while draining", async () => {
    const tracker = new FreshRssPendingWriteTracker();
    let finishFirst: (() => void) | undefined;
    let finishSecond: (() => void) | undefined;
    const first = new Promise<void>((resolve) => {
      finishFirst = resolve;
    });
    const second = new Promise<void>((resolve) => {
      finishSecond = resolve;
    });
    void tracker.track(first);
    let drained = false;
    const drain = tracker.flush().then(() => {
      drained = true;
    });
    void tracker.track(second);

    finishFirst?.();
    await Promise.resolve();
    expect(drained).toBe(false);
    finishSecond?.();
    await drain;
    expect(drained).toBe(true);
  });

  it("coalesces repeated local choices to the latest desired state", async () => {
    const sidecar = createSidecar();
    const sidecarRepository = {
      readActiveScope: vi.fn(async () => scope),
      read: vi.fn(async () => sidecar),
      write: vi.fn(async (next: FreshRssSidecarFile) => {
        Object.assign(sidecar, next);
      }),
    };
    const settings = createSettings();

    await queueFreshRssReadStateChanges({
      settings,
      changes: [
        {
          feedUrl: feed.url,
          guid: "article-1",
          changes: { read: true },
        },
      ],
      sidecarRepository,
    });
    await queueFreshRssReadStateChanges({
      settings,
      changes: [
        {
          feedUrl: feed.url,
          guid: "article-1",
          changes: { read: false },
        },
      ],
      sidecarRepository,
    });

    expect(sidecar.pendingFacetMutations).toHaveLength(1);
    expect(sidecar.pendingFacetMutations[0]).toMatchObject({
      remoteArticleId: "remote/1",
      facet: "read",
      desiredState: false,
      attemptCount: 0,
      lastError: null,
    });
    expect(sidecarRepository.write).toHaveBeenCalledTimes(2);
  });

  it("keeps a pending mutation readable after the repository is reopened", async () => {
    const initial = JSON.stringify(createSidecar());
    const { store, getContents } = serializedStore(initial);
    await queueFreshRssReadStateChanges({
      settings: createSettings(),
      changes: [
        {
          feedUrl: feed.url,
          guid: "article-1",
          changes: { read: true },
        },
      ],
      sidecarRepository: repository(store),
    });

    const reopened = repository(store);
    await expect(reopened.read(scope)).resolves.toMatchObject({
      pendingFacetMutations: [
        { remoteArticleId: "remote/1", desiredState: true },
      ],
    });
    expect(JSON.parse(getContents() ?? "{}")).toHaveProperty(
      "pendingFacetMutations.0.operationId",
    );
  });

  it("does not bind a mutation to another endpoint or an unbound article", async () => {
    const sidecar = createSidecar();
    const sidecarRepository = {
      readActiveScope: vi.fn(async () => scope),
      read: vi.fn(async () => sidecar),
      write: vi.fn(async (next: FreshRssSidecarFile) => {
        Object.assign(sidecar, next);
      }),
    };
    const settings = createSettings();
    settings.freshRss!.endpoint = "https://other.example.test/greader.php";

    await queueFreshRssReadStateChanges({
      settings,
      changes: [
        {
          feedUrl: feed.url,
          guid: "article-1",
          changes: { read: true },
        },
      ],
      sidecarRepository,
    });
    settings.freshRss!.endpoint = scope.endpoint;
    await queueFreshRssReadStateChanges({
      settings,
      changes: [
        {
          feedUrl: feed.url,
          guid: "not-bound",
          changes: { read: true },
        },
        {
          feedUrl: feed.url,
          guid: "article-1",
          changes: { starred: true },
        },
      ],
      sidecarRepository,
    });

    expect(sidecarRepository.write).not.toHaveBeenCalled();
    expect(sidecar.pendingFacetMutations).toEqual([]);
  });
});
