import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setRequestUrlHandler, TFolder, type App } from "obsidian";
import {
  DEFAULT_SETTINGS,
  type RssDashboardSettings,
} from "../../../src/types/types";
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
      getAbstractFileByPath: vi.fn(() => new TFolder("metadata")),
      createFolder: vi.fn(async () => undefined),
    },
    ...appOverrides,
  } as unknown as App;
  const saveSettings = vi.fn(async () => undefined);
  const setup = new FreshRssConnectionSetup(app, () => settings, saveSettings);
  return { setup, app, adapter, files, saveSettings };
}

describe("FreshRSS connection setup integration", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    setRequestUrlHandler(null);
  });
  afterEach(() => setRequestUrlHandler(null));

  it("tests the connection and activates only the version-2 vault sidecar scope", async () => {
    const requests: { url: string; method: string }[] = [];
    setRequestUrlHandler(async (request) => {
      requests.push(request);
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
});
