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

  it.each(["secret-invalid", "storage-failed"] as const)(
    "does not pull while the connection status is %s",
    async (status) => {
      const settings = settingsForSetup();
      settings.freshRss!.status = status;
      const { setup } = createSetup(settings);
      const owner = {
        signal: new AbortController().signal,
        beginCommit: vi.fn(),
        throwIfInactive: vi.fn(),
      };

      await expect(setup.syncNow(owner)).resolves.toEqual({
        outcome: "connection-required",
      });
    },
  );
});
