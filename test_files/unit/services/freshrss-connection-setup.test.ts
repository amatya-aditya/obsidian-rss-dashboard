import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setRequestUrlHandler, TFolder, type App } from "obsidian";
import {
  DEFAULT_SETTINGS,
  type RssDashboardSettings,
} from "../../../src/types/types";
import {
  createFeedShard,
  getFeedShardPath,
} from "../../../src/services/feed-storage-shard";
import { FreshRssConnectionSetup } from "../../../src/services/freshrss-connection-setup";

const endpoint = "https://reader.example.test/greader.php";
const credentials = JSON.stringify({
  username: "reader",
  apiPassword: "api-secret",
});

function settingsForSetup(): RssDashboardSettings {
  return {
    ...structuredClone(DEFAULT_SETTINGS),
    freshRss: {
      endpoint,
      credentialReference: "managed-ref",
      status: "test-required" as const,
    },
    storageMode: "vault-shards-v2" as const,
    metadataStorageMode: "vault-location" as const,
    metadataStorageFolder: "metadata",
    metadataStorageSchemaVersion: 2,
  };
}

function createSetup(
  settings: ReturnType<typeof settingsForSetup>,
  appOverrides: object = {},
) {
  const files = new Map<string, string>();
  const adapter = {
    exists: vi.fn(async (path: string) => files.has(path)),
    read: vi.fn(async (path: string) => {
      const value = files.get(path);
      if (value === undefined) throw new Error("missing");
      return value;
    }),
    write: vi.fn(async (path: string, value: string) => {
      files.set(path, value);
    }),
  };
  const app = {
    secretStorage: { getSecret: vi.fn(() => credentials) },
    vault: {
      adapter,
      getAbstractFileByPath: vi.fn(() => new TFolder()),
      createFolder: vi.fn(async () => undefined),
    },
    ...appOverrides,
  } as unknown as App;
  const saveSettings = vi.fn(async () => {
    for (const feed of settings.feeds) {
      if (!feed.feedId) continue;
      files.set(
        getFeedShardPath(settings.storageFolder, feed.feedId),
        JSON.stringify(createFeedShard(feed, true), null, 2),
      );
    }
  });
  const setup = new FreshRssConnectionSetup(app, () => settings, saveSettings);
  return { setup, app, adapter, files, saveSettings };
}

function makeOwner() {
  return {
    signal: new AbortController().signal,
    beginCommit: vi.fn(),
    throwIfInactive: vi.fn(),
  };
}

function sidecarFor(remoteUserId: string, linkedFeedId?: string): string {
  return JSON.stringify({
    version: 2,
    scope: { endpoint, remoteUserId },
    pendingFacetMutations: [],
    feedBindings: linkedFeedId
      ? [{ feedId: linkedFeedId, remoteSubscriptionId: "feed/6" }]
      : [],
    articleBindings: [],
    checkpoints: [],
  });
}

describe("FreshRSS connection setup integration", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    setRequestUrlHandler(null);
  });
  afterEach(() => setRequestUrlHandler(null));

  it("loads linked feed IDs from the active local sidecar scope", async () => {
    const settings = settingsForSetup();
    settings.freshRss!.status = "connected";
    const { setup, files } = createSetup(settings);
    files.set(
      "metadata/freshrss-state.json",
      JSON.stringify({
        version: 2,
        scope: { endpoint, remoteUserId: "remote-user" },
        pendingFacetMutations: [],
        feedBindings: [
          { feedId: "linked-feed", remoteSubscriptionId: "feed/6" },
        ],
        articleBindings: [],
        checkpoints: [],
      }),
    );

    await expect(setup.getLinkedFeedIds()).resolves.toEqual(
      new Set(["linked-feed"]),
    );
  });

  it("tests the connection and activates only the version-2 vault sidecar scope", async () => {
    const requests: string[] = [];
    setRequestUrlHandler(async (request) => {
      requests.push(request.url);
      if (request.url.endsWith("ClientLogin"))
        return { status: 200, text: "Auth=session" };
      if (request.url.endsWith("user-info?output=json"))
        return { status: 200, text: '{"userId":"remote-user"}' };
      return { status: 200, text: "write-token" };
    });
    const settings = settingsForSetup();
    const { setup, adapter, files, saveSettings } = createSetup(settings);

    await expect(setup.testConnection()).resolves.toBe("connected");
    expect(requests).toHaveLength(3);
    expect(adapter.write).toHaveBeenCalledTimes(1);
    expect(adapter.write).toHaveBeenCalledWith(
      "metadata/freshrss-state.json",
      expect.any(String),
    );
    const sidecar = JSON.parse(
      files.get("metadata/freshrss-state.json") ?? "{}",
    );
    expect(sidecar).toMatchObject({
      version: 2,
      scope: { endpoint, remoteUserId: "remote-user" },
    });
    expect(sidecar).not.toHaveProperty("credential");
    expect(sidecar).not.toHaveProperty("authToken");
    expect(settings.freshRss).toEqual({
      endpoint,
      credentialReference: "managed-ref",
      status: "connected",
    });
    expect(saveSettings).toHaveBeenCalledOnce();
  });

  it("does not resolve secrets or request the server when Shards v2 metadata is unavailable", async () => {
    const settings = settingsForSetup();
    settings.storageMode = "vault-shards";
    const secretStorage = { getSecret: vi.fn(() => credentials) };
    const { setup, adapter } = createSetup(settings, { secretStorage });

    await expect(setup.testConnection()).resolves.toBe(
      "storage-migration-required",
    );
    expect(secretStorage.getSecret).not.toHaveBeenCalled();
    expect(adapter.write).not.toHaveBeenCalled();
  });

  it("ignores a successful response if the metadata folder changes while testing", async () => {
    let finishLogin:
      ((response: { status: number; text: string }) => void) | undefined;
    let requestStarted: (() => void) | undefined;
    const started = new Promise<void>((resolve) => {
      requestStarted = resolve;
    });
    let requestCount = 0;
    setRequestUrlHandler(() => {
      requestCount += 1;
      if (requestCount === 1) {
        return new Promise((resolve) => {
          finishLogin = resolve;
          requestStarted?.();
        });
      }
      return Promise.resolve({ status: 200, text: '{"userId":"remote-user"}' });
    });
    const settings = settingsForSetup();
    const { setup, adapter, saveSettings } = createSetup(settings);
    const pending = setup.testConnection();
    await started;
    settings.metadataStorageFolder = "changed-metadata";
    finishLogin?.({ status: 200, text: "Auth=session" });

    await expect(pending).resolves.toBe("test-required");
    expect(adapter.write).not.toHaveBeenCalled();
    expect(saveSettings).not.toHaveBeenCalled();
    expect(settings.freshRss?.status).toBe("test-required");
    setRequestUrlHandler(null);
  });

  it("runs the hidden inbound sync through SecretStorage and the active sidecar scope", async () => {
    setRequestUrlHandler(async (request) => {
      if (request.url.endsWith("ClientLogin"))
        return { status: 200, text: "Auth=session" };
      if (request.url.endsWith("user-info?output=json"))
        return { status: 200, text: '{"userId":"remote-user"}' };
      if (request.url.endsWith("subscription/list?output=json"))
        return {
          status: 200,
          text: JSON.stringify({
            subscriptions: [
              {
                id: "feed/6",
                title: "Imported feed",
                url: "https://feed.example.test/rss.xml",
              },
            ],
          }),
        };
      if (request.url.includes("stream/items/ids"))
        return { status: 200, text: JSON.stringify({ itemRefs: [] }) };
      return { status: 200, text: "{}" };
    });
    const settings = settingsForSetup();
    settings.freshRss!.status = "connected";
    const { setup, files, saveSettings } = createSetup(settings);
    files.set(
      "metadata/freshrss-state.json",
      JSON.stringify({
        version: 2,
        scope: { endpoint, remoteUserId: "remote-user" },
        pendingFacetMutations: [],
        feedBindings: [],
        articleBindings: [],
        checkpoints: [],
      }),
    );
    const signal = new AbortController().signal;
    const owner = {
      signal,
      beginCommit: vi.fn(),
      throwIfInactive: vi.fn(),
    };
    const originalSidecar = files.get("metadata/freshrss-state.json");
    saveSettings
      .mockImplementationOnce(async () => undefined)
      .mockImplementationOnce(async () => undefined);

    await expect(setup.syncNow(owner)).rejects.toThrow(
      "FreshRSS feed shard write could not be verified.",
    );
    expect(settings.feeds).toEqual([]);
    expect(files.get("metadata/freshrss-state.json")).toBe(originalSidecar);
    expect(
      [...files.keys()].some(
        (path) => path.endsWith(".json") && path.includes("feeds/"),
      ),
    ).toBe(false);

    const retryOwner = {
      signal,
      beginCommit: vi.fn(),
      throwIfInactive: vi.fn(),
    };
    await expect(setup.syncNow(retryOwner)).resolves.toMatchObject({
      outcome: "synced",
      createdFeedCount: 1,
      importedArticleCount: 0,
    });

    expect(settings.feeds).toHaveLength(1);
    expect(settings.feeds[0]).toMatchObject({
      title: "Imported feed",
      folder: "RSS",
      excludeFromRefresh: true,
    });
    const shardPath = getFeedShardPath(
      settings.storageFolder,
      settings.feeds[0]?.feedId ?? "",
    );
    expect(JSON.parse(files.get(shardPath) ?? "{}")).toMatchObject({
      feedId: settings.feeds[0]?.feedId,
      items: [],
    });
    expect(
      JSON.parse(files.get("metadata/freshrss-state.json") ?? "{}"),
    ).toMatchObject({
      feedBindings: [
        { feedId: settings.feeds[0]?.feedId, remoteSubscriptionId: "feed/6" },
      ],
    });
    expect(saveSettings).toHaveBeenCalledTimes(5);
    expect(settings.freshRss?.lastPullAttemptAt).toEqual(expect.any(Number));
    expect(settings.freshRss?.lastSuccessfulPullAt).toEqual(expect.any(Number));
    expect(owner.beginCommit).toHaveBeenCalledOnce();
    expect(retryOwner.beginCommit).toHaveBeenCalledOnce();
  });

  it("restores the prior pull attempt time when saving the attempt fails", async () => {
    const requests: string[] = [];
    setRequestUrlHandler(async (request) => {
      requests.push(request.url);
      return { status: 200, text: "" };
    });
    const settings = settingsForSetup();
    settings.freshRss!.status = "connected";
    settings.freshRss!.lastPullAttemptAt = 123;
    const { setup, app, saveSettings } = createSetup(settings);
    saveSettings.mockRejectedValueOnce(new Error("vault write failed"));
    const owner = {
      signal: new AbortController().signal,
      beginCommit: vi.fn(),
      throwIfInactive: vi.fn(),
    };

    await expect(setup.syncNow(owner)).resolves.toEqual({
      outcome: "storage-failed",
    });

    expect(settings.freshRss?.lastPullAttemptAt).toBe(123);
    expect(app.secretStorage.getSecret).not.toHaveBeenCalled();
    expect(requests).toEqual([]);
  });

  it("distinguishes missing and unreadable SecretStorage entries without making requests", async () => {
    let requestCount = 0;
    setRequestUrlHandler(async () => {
      requestCount += 1;
      return { status: 200, text: "" };
    });
    const settings = settingsForSetup();
    settings.freshRss!.status = "connected";
    const missing = createSetup(settings, {
      secretStorage: { getSecret: vi.fn(() => null) },
    });
    const unreadable = createSetup(settings, {
      secretStorage: {
        getSecret: vi.fn(() => {
          throw new Error("SecretStorage unavailable");
        }),
      },
    });
    const owner = {
      signal: new AbortController().signal,
      beginCommit: vi.fn(),
      throwIfInactive: vi.fn(),
    };

    await expect(missing.setup.syncNow(owner)).resolves.toEqual({
      outcome: "credentials-unavailable",
    });
    await expect(unreadable.setup.syncNow(owner)).resolves.toEqual({
      outcome: "secret-read-error",
    });
    expect(requestCount).toBe(0);
  });

  describe("saving configuration", () => {
    it("restores the previous configuration when settings cannot be saved", async () => {
      const settings = settingsForSetup();
      const previous = settings.freshRss;
      const { setup, saveSettings } = createSetup(settings);
      saveSettings.mockRejectedValueOnce(new Error("disk full"));

      await expect(
        setup.saveConfiguration("https://other.example.test/api", "other-ref"),
      ).rejects.toThrow("disk full");

      expect(settings.freshRss).toBe(previous);
    });

    it("removes a configuration that never existed when saving fails", async () => {
      const settings = settingsForSetup();
      delete settings.freshRss;
      const { setup, saveSettings } = createSetup(settings);
      saveSettings.mockRejectedValueOnce(new Error("disk full"));

      await expect(
        setup.saveConfiguration(endpoint, "managed-ref"),
      ).rejects.toThrow("disk full");

      expect(settings.freshRss).toBeUndefined();
    });

    it("keeps a configuration that replaced the failed save", async () => {
      const settings = settingsForSetup();
      const { setup, saveSettings } = createSetup(settings);
      const replacement = {
        endpoint,
        credentialReference: "newer-ref",
        status: "test-required" as const,
      };
      saveSettings.mockImplementationOnce(async () => {
        settings.freshRss = replacement;
        throw new Error("disk full");
      });

      await expect(
        setup.saveConfiguration("https://other.example.test/api", "other-ref"),
      ).rejects.toThrow("disk full");

      expect(settings.freshRss).toBe(replacement);
    });
  });

  it.each([
    "test-required",
    "credentials-rejected",
    "secret-unavailable",
    "secret-read-error",
    "secret-invalid",
    "storage-failed",
    "storage-migration-required",
  ] as const)(
    "does not pull while the connection status is %s",
    async (status) => {
      const requests: string[] = [];
      setRequestUrlHandler(async (request) => {
        requests.push(request.url);
        return { status: 200, text: "" };
      });
      const settings = settingsForSetup();
      settings.freshRss!.status = status;
      const { setup, files, saveSettings } = createSetup(settings);
      files.set("metadata/freshrss-state.json", sidecarFor("remote-user"));

      await expect(setup.syncNow(makeOwner())).resolves.toEqual({
        outcome: "test-required",
      });
      expect(requests).toEqual([]);
      expect(saveSettings).not.toHaveBeenCalled();
      expect(settings.freshRss?.status).toBe(status);
    },
  );

  it("asks for configuration when the credential reference is missing", async () => {
    const settings = settingsForSetup();
    settings.freshRss = {
      endpoint,
      credentialReference: "",
      status: "credentials-unconfigured",
    };
    const { setup } = createSetup(settings);

    await expect(setup.syncNow(makeOwner())).resolves.toEqual({
      outcome: "connection-required",
    });
  });

  describe("recovering from server-unavailable", () => {
    function unavailableSettings() {
      const settings = settingsForSetup();
      settings.freshRss!.status = "server-unavailable";
      return settings;
    }

    function serveAccount(
      userId: string,
      requests: string[] = [],
      subscriptionTitle = "Imported feed",
    ) {
      setRequestUrlHandler(async (request) => {
        requests.push(request.url);
        if (request.url.endsWith("ClientLogin"))
          return { status: 200, text: "Auth=session" };
        if (request.url.endsWith("user-info?output=json"))
          return { status: 200, text: JSON.stringify({ userId }) };
        if (request.url.endsWith("subscription/list?output=json"))
          return {
            status: 200,
            text: JSON.stringify({
              subscriptions: [
                {
                  id: "feed/6",
                  title: subscriptionTitle,
                  url: "https://feed.example.test/rss.xml",
                },
              ],
            }),
          };
        if (request.url.includes("stream/items/ids"))
          return { status: 200, text: JSON.stringify({ itemRefs: [] }) };
        return { status: 200, text: "{}" };
      });
    }

    it("pulls once the server is back and records the connection as connected", async () => {
      serveAccount("remote-user");
      const settings = unavailableSettings();
      const { setup, files, saveSettings } = createSetup(settings);
      files.set("metadata/freshrss-state.json", sidecarFor("remote-user"));

      await expect(setup.syncNow(makeOwner())).resolves.toMatchObject({
        outcome: "synced",
      });

      expect(settings.freshRss?.status).toBe("connected");
      expect(settings.feeds).toHaveLength(1);
      expect(saveSettings).toHaveBeenCalled();
    });

    it("keeps cached articles and the status while the server is still down", async () => {
      setRequestUrlHandler(async () => {
        throw new Error("connect ECONNREFUSED");
      });
      const settings = unavailableSettings();
      const cached = {
        feedId: "linked-feed",
        title: "Linked",
        url: "https://feed.example.test/rss.xml",
        folder: "RSS",
        lastUpdated: 1,
        excludeFromRefresh: true,
        items: [
          {
            title: "Cached",
            link: "https://feed.example.test/a",
            description: "",
            pubDate: "2026-01-01T00:00:00.000Z",
            guid: "guid-a",
            read: false,
            feedTitle: "Linked",
            feedUrl: "https://feed.example.test/rss.xml",
            coverImage: "",
          },
        ],
      };
      settings.feeds = [structuredClone(cached)];
      const { setup, files } = createSetup(settings);
      const sidecar = sidecarFor("remote-user");
      files.set("metadata/freshrss-state.json", sidecar);

      await expect(setup.syncNow(makeOwner())).resolves.toEqual({
        outcome: "server-unavailable",
      });

      expect(settings.freshRss?.status).toBe("server-unavailable");
      expect(settings.feeds).toEqual([cached]);
      expect(files.get("metadata/freshrss-state.json")).toBe(sidecar);
    });

    it("rolls the status back when the pull cannot be saved", async () => {
      serveAccount("remote-user");
      const settings = unavailableSettings();
      const { setup, files, saveSettings } = createSetup(settings);
      files.set("metadata/freshrss-state.json", sidecarFor("remote-user"));
      saveSettings
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new Error("disk full"));

      await expect(setup.syncNow(makeOwner())).rejects.toThrow("disk full");

      expect(settings.freshRss?.status).toBe("server-unavailable");
      expect(settings.feeds).toEqual([]);
    });

    it("does not mark a configuration saved during the pull as connected", async () => {
      serveAccount("remote-user");
      const settings = unavailableSettings();
      const { setup, files } = createSetup(settings);
      files.set("metadata/freshrss-state.json", sidecarFor("remote-user"));
      const pending = setup.syncNow(makeOwner());
      await setup.saveConfiguration(endpoint, "newer-ref");

      await pending;

      expect(settings.freshRss).toMatchObject({
        credentialReference: "newer-ref",
        status: "test-required",
      });
    });

    it("never pulls when the first test never verified an account", async () => {
      const requests: string[] = [];
      serveAccount("remote-user", requests);
      const settings = unavailableSettings();
      const { setup } = createSetup(settings);

      await expect(setup.syncNow(makeOwner())).resolves.toEqual({
        outcome: "test-required",
      });
      expect(requests).toEqual([]);
      expect(settings.freshRss?.status).toBe("server-unavailable");
    });

    it("never pulls from an endpoint other than the verified one", async () => {
      const requests: string[] = [];
      serveAccount("remote-user", requests);
      const settings = unavailableSettings();
      settings.freshRss!.endpoint = "https://other.example.test/greader.php";
      const { setup, files } = createSetup(settings);
      files.set("metadata/freshrss-state.json", sidecarFor("remote-user"));

      await expect(setup.syncNow(makeOwner())).resolves.toEqual({
        outcome: "scope-mismatch",
      });
      expect(requests).toEqual([]);
      expect(settings.freshRss?.status).toBe("server-unavailable");
    });

    it("never imports a different remote user's articles after a secret change", async () => {
      const settings = unavailableSettings();
      settings.feeds = [
        {
          feedId: "linked-feed",
          title: "Linked",
          url: "https://feed.example.test/rss.xml",
          folder: "RSS",
          lastUpdated: 1,
          excludeFromRefresh: true,
          items: [],
        },
      ];
      serveAccount("someone-else");
      const { setup, files, saveSettings } = createSetup(settings);
      const sidecar = sidecarFor("remote-user", "linked-feed");
      files.set("metadata/freshrss-state.json", sidecar);

      await expect(setup.syncNow(makeOwner())).resolves.toEqual({
        outcome: "scope-mismatch",
      });

      expect(settings.freshRss?.status).toBe("server-unavailable");
      expect(settings.feeds[0]?.items).toEqual([]);
      expect(files.get("metadata/freshrss-state.json")).toBe(sidecar);
      expect(saveSettings).toHaveBeenCalledTimes(1);
    });

    it("accepts a changed secret that identifies as the verified user", async () => {
      serveAccount("remote-user");
      const settings = unavailableSettings();
      settings.freshRss!.credentialReference = "rotated-ref";
      const { setup, files } = createSetup(settings);
      files.set("metadata/freshrss-state.json", sidecarFor("remote-user"));

      await expect(setup.syncNow(makeOwner())).resolves.toMatchObject({
        outcome: "synced",
      });
      expect(settings.freshRss?.status).toBe("connected");
    });

    it("needs a new test after the endpoint is changed away and back", async () => {
      const requests: string[] = [];
      serveAccount("remote-user", requests);
      const settings = unavailableSettings();
      const { setup, files } = createSetup(settings);
      files.set("metadata/freshrss-state.json", sidecarFor("remote-user"));
      await setup.saveConfiguration(
        "https://other.example.test/greader.php",
        "managed-ref",
      );
      settings.freshRss!.status = "server-unavailable";
      await setup.saveConfiguration(endpoint, "managed-ref");

      await expect(setup.syncNow(makeOwner())).resolves.toEqual({
        outcome: "test-required",
      });
      expect(requests).toEqual([]);
    });
  });
});
