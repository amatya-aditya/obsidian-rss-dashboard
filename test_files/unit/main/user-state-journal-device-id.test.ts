/**
 * Per-device journal identity (#2126).
 *
 * Two devices that sync one vault share `user-state.json`, whose checkpoint map
 * is keyed by device ID. These tests start the plugin on separate stub devices
 * and assert that article changes survive a sync, a restart, and an upgrade
 * from the ID that was derived from the vault path.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App, type PluginManifest } from "obsidian";
import RssDashboardPlugin from "../../../main";
import {
  DEFAULT_SETTINGS,
  type FeedItem,
  type RssDashboardSettings,
} from "../../../src/types/types";

const METADATA_FOLDER = "rss-dashboard-data";
const SHARD_FOLDER = `${METADATA_FOLDER}/feeds`;
const SHARD_PATH = `${SHARD_FOLDER}/feed-1.json`;
const USER_STATE_PATH = `${METADATA_FOLDER}/user-state.json`;
const PLUGIN_DIR = "plugins/rss-dashboard";
const JOURNAL_FOLDER = `${PLUGIN_DIR}/device-local`;
const JOURNAL_PATH = `${JOURNAL_FOLDER}/user-state-journal.jsonl`;
const FEED_URL = "https://example.com/feed.xml";
const GUID = "guid-1";
const SECOND_GUID = "guid-2";

/** The ID released versions derived from the stub's path, `/test/vault`. */
const PATH_HASH_DEVICE_ID = "device-d275a24d";

interface VaultAdapterStub {
  getBasePath: () => string;
  exists(path: string): Promise<boolean>;
  read(path: string): Promise<string>;
  write(path: string, content: string): Promise<void>;
  mkdir(path: string): Promise<void>;
}

interface LocalStorageApi {
  loadLocalStorage: (key: string) => unknown;
  saveLocalStorage: (key: string, value: unknown) => void;
}

interface SnapshotStub {
  version: number;
  checkpointSequence?: number;
  checkpointByDevice?: Record<string, number>;
  states: Record<string, Record<string, unknown>>;
}

interface SettingsStoreSeam {
  settingsStore: {
    recordArticleStateChanges(
      changes: readonly {
        feedId: string;
        guid: string;
        changes: Record<string, unknown>;
      }[],
    ): Promise<void>;
  };
}

const manifest: PluginManifest = {
  id: "rss-dashboard",
  name: "RSS Dashboard",
  version: "2.9.0",
  minAppVersion: "1.13.4",
  author: "test",
  description: "test",
  dir: PLUGIN_DIR,
};

function item(guid: string): FeedItem {
  return {
    title: "Article",
    link: `https://example.com/${guid}`,
    description: "",
    pubDate: "2026-01-01T00:00:00Z",
    guid,
    read: false,
    starred: false,
    tags: [],
    feedTitle: "Example Feed",
    feedUrl: FEED_URL,
    coverImage: "",
  };
}

function settings(): RssDashboardSettings {
  const base = structuredClone(DEFAULT_SETTINGS);
  base.storageMode = "vault-shards-v2";
  base.storageFolder = SHARD_FOLDER;
  base.metadataStorageMode = "plugin-default";
  base.metadataStorageFolder = METADATA_FOLDER;
  base.startupRefreshDelaySeconds = 3600;
  base.feeds = [
    {
      title: "Example Feed",
      url: FEED_URL,
      folder: "",
      lastUpdated: 0,
      feedId: "feed-1",
      items: [item(GUID), item(SECOND_GUID)],
    },
  ];
  return base;
}

function adapter(app: App): VaultAdapterStub {
  return app.vault.adapter as unknown as VaultAdapterStub;
}

/** One device: its own vault copy and its own Obsidian local storage. */
async function createDevice(options: { mobile?: boolean } = {}): Promise<App> {
  const app = App.createMock();
  // Mobile exposes no vault path; the stub needs the member to build errors.
  if (options.mobile) adapter(app).getBasePath = () => "";
  await adapter(app).mkdir(SHARD_FOLDER);
  await adapter(app).mkdir(JOURNAL_FOLDER);
  await adapter(app).write(
    SHARD_PATH,
    JSON.stringify({
      version: 1,
      feedId: "feed-1",
      feedUrl: FEED_URL,
      updatedAt: 0,
      items: [item(GUID), item(SECOND_GUID)],
    }),
  );
  await writeSnapshot(app, { version: 5, states: {} });
  return app;
}

async function writeSnapshot(app: App, file: SnapshotStub): Promise<void> {
  await adapter(app).write(USER_STATE_PATH, JSON.stringify(file));
}

async function readSnapshot(app: App): Promise<SnapshotStub> {
  return JSON.parse(await adapter(app).read(USER_STATE_PATH)) as SnapshotStub;
}

async function writeJournal(
  app: App,
  records: { seq: number; guid: string; changes: Record<string, unknown> }[],
): Promise<void> {
  const lines = records.map((record) =>
    JSON.stringify({
      ...record,
      deviceId: PATH_HASH_DEVICE_ID,
      timestamp: 1_760_000_000_000,
      feedId: "feed-1",
    }),
  );
  await adapter(app).write(JOURNAL_PATH, `${lines.join("\n")}\n`);
}

async function journalRecords(
  app: App,
): Promise<{ seq: number; deviceId: string }[]> {
  if (!(await adapter(app).exists(JOURNAL_PATH))) return [];
  const raw = await adapter(app).read(JOURNAL_PATH);
  return raw
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as { seq: number; deviceId: string });
}

async function journalDeviceIds(app: App): Promise<string[]> {
  return (await journalRecords(app)).map((record) => record.deviceId);
}

async function startPlugin(app: App): Promise<RssDashboardPlugin> {
  const plugin = new RssDashboardPlugin(app, manifest);
  plugin.loadData = vi.fn(() => Promise.resolve(settings()));
  plugin.saveData = vi.fn(() => Promise.resolve());
  await plugin.loadSettings();
  return plugin;
}

function article(plugin: RssDashboardPlugin, guid: string): FeedItem {
  const found = plugin.settings.feeds[0].items.find(
    (entry) => entry.guid === guid,
  );
  if (!found) throw new Error(`No article ${guid}`);
  return found;
}

/** Changes an article and saves it to the shared `user-state.json`. */
async function changeAndSave(
  plugin: RssDashboardPlugin,
  guid: string,
  changes: Partial<FeedItem>,
): Promise<void> {
  Object.assign(article(plugin, guid), changes);
  await plugin.queueArticleStateSave([{ feedUrl: FEED_URL, guid, changes }]);
  await plugin.flushPendingWrites();
}

/** Changes an article and quits before the shared file is saved. */
async function changeAndQuit(
  plugin: RssDashboardPlugin,
  guid: string,
  changes: Record<string, unknown>,
): Promise<void> {
  const { settingsStore } = plugin as unknown as SettingsStoreSeam;
  await settingsStore.recordArticleStateChanges([
    { feedId: "feed-1", guid, changes },
  ]);
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(console, "debug").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("journal device identity (#2126)", () => {
  it("keeps both computers' changes when they sync a vault at the same path", async () => {
    const computerA = await createDevice();
    const computerB = await createDevice();

    await changeAndQuit(await startPlugin(computerB), GUID, { read: true });

    const pluginA = await startPlugin(computerA);
    await changeAndSave(pluginA, SECOND_GUID, { read: true });
    await changeAndSave(pluginA, SECOND_GUID, { starred: true });
    await writeSnapshot(computerB, await readSnapshot(computerA));

    const restartedB = await startPlugin(computerB);

    expect(article(restartedB, GUID).read).toBe(true);
    expect(article(restartedB, SECOND_GUID).starred).toBe(true);
  });

  it.each([
    { platform: "desktop", mobile: false },
    { platform: "mobile", mobile: true },
  ])("keeps one ID across restarts on $platform", async ({ mobile }) => {
    const device = await createDevice({ mobile });

    await changeAndSave(await startPlugin(device), GUID, { read: true });
    await changeAndSave(await startPlugin(device), GUID, { starred: true });
    await changeAndQuit(await startPlugin(device), GUID, { read: false });

    const { checkpointByDevice = {} } = await readSnapshot(device);
    expect(Object.keys(checkpointByDevice)).toHaveLength(1);
    expect(new Set(await journalDeviceIds(device))).toEqual(
      new Set(Object.keys(checkpointByDevice)),
    );
  });

  it("replays changes left under the old ID at upgrade exactly once", async () => {
    const device = await createDevice();
    await writeSnapshot(device, {
      version: 5,
      checkpointSequence: 1,
      checkpointByDevice: { [PATH_HASH_DEVICE_ID]: 1 },
      states: { [`feed-1:${GUID}`]: { read: true } },
    });
    await writeJournal(device, [
      // Already saved: the snapshot holds a newer value.
      { seq: 1, guid: GUID, changes: { read: false } },
      // Still pending when the old version closed.
      { seq: 2, guid: GUID, changes: { starred: true } },
    ]);

    const upgraded = await startPlugin(device);
    expect(article(upgraded, GUID).read).toBe(true);
    expect(article(upgraded, GUID).starred).toBe(true);

    await changeAndSave(upgraded, GUID, { starred: false });
    const restarted = await startPlugin(device);
    expect(article(restarted, GUID).read).toBe(true);
    expect(article(restarted, GUID).starred).toBe(false);
  });

  it("removes saved records left under the old ID from the journal", async () => {
    const device = await createDevice();
    await writeSnapshot(device, {
      version: 5,
      checkpointSequence: 1,
      checkpointByDevice: { [PATH_HASH_DEVICE_ID]: 1 },
      states: { [`feed-1:${GUID}`]: { read: true } },
    });
    await writeJournal(device, [
      { seq: 1, guid: GUID, changes: { read: true } },
    ]);

    await changeAndSave(await startPlugin(device), GUID, { starred: true });
    await startPlugin(device);

    expect(await journalDeviceIds(device)).not.toContain(PATH_HASH_DEVICE_ID);
  });

  it("does not replay changes a version 3 state file already holds", async () => {
    const device = await createDevice();
    await writeSnapshot(device, {
      version: 3,
      checkpointSequence: 2,
      states: { [`feed-1:${GUID}`]: { read: true } },
    });
    await writeJournal(device, [
      { seq: 1, guid: GUID, changes: { read: false } },
    ]);

    expect(article(await startPlugin(device), GUID).read).toBe(true);
    expect(article(await startPlugin(device), GUID).read).toBe(true);
  });

  it("keeps unsaved mobile changes when a version 4 state file syncs in", async () => {
    const device = await createDevice({ mobile: true });
    await changeAndQuit(await startPlugin(device), GUID, { read: true });
    // The single counter belongs to whichever desktop wrote the file.
    await writeSnapshot(device, {
      version: 4,
      checkpointSequence: 10,
      states: {},
    });

    expect(article(await startPlugin(device), GUID).read).toBe(true);
  });

  it("keeps the ID through a factory reset", async () => {
    const device = await createDevice();
    const plugin = await startPlugin(device);
    await changeAndSave(plugin, GUID, { read: true });

    (
      plugin as unknown as { clearFactoryResetLocalStorage(): void }
    ).clearFactoryResetLocalStorage();
    await changeAndSave(await startPlugin(device), GUID, { starred: true });

    const { checkpointByDevice = {} } = await readSnapshot(device);
    expect(Object.keys(checkpointByDevice)).toHaveLength(1);
  });

  it("still keeps unsaved changes when local storage is unavailable", async () => {
    const device = await createDevice();
    // Other features keep their own keys, so only the journal's key fails.
    const unavailable = (key: string) => {
      if (key.includes("journal")) throw new Error("Storage unavailable");
      return null;
    };
    Object.assign(device, {
      loadLocalStorage: unavailable,
      saveLocalStorage: unavailable,
    } satisfies LocalStorageApi);

    await changeAndQuit(await startPlugin(device), GUID, { read: true });

    expect(article(await startPlugin(device), GUID).read).toBe(true);
  });
});

describe("journal cleanup with another device's records (#2129)", () => {
  /** A device whose own checkpoint is above the other device's sequences. */
  async function createDeviceWithHighCheckpoint(): Promise<App> {
    const device = await createDevice();
    const plugin = await startPlugin(device);
    await changeAndSave(plugin, SECOND_GUID, { read: true });
    await changeAndSave(plugin, SECOND_GUID, { starred: true });
    await changeAndSave(plugin, SECOND_GUID, { starred: false });
    return device;
  }

  /** What a tool that syncs the whole plugin folder does to the journal. */
  async function copyJournal(from: App, to: App): Promise<void> {
    await adapter(to).write(
      JOURNAL_PATH,
      await adapter(from).read(JOURNAL_PATH),
    );
  }

  it("keeps another device's unsaved changes when a load ends without a save", async () => {
    const deviceA = await createDeviceWithHighCheckpoint();
    const deviceB = await createDevice();
    await changeAndQuit(await startPlugin(deviceB), GUID, { read: true });
    const [deviceIdB] = await journalDeviceIds(deviceB);
    await copyJournal(deviceB, deviceA);

    await startPlugin(deviceA);

    expect(await journalDeviceIds(deviceA)).toEqual([deviceIdB]);
    await copyJournal(deviceA, deviceB);
    expect(article(await startPlugin(deviceB), GUID).read).toBe(true);
  });

  it("removes another device's changes only after a later read shows them saved", async () => {
    const deviceA = await createDeviceWithHighCheckpoint();
    const deviceB = await createDevice();
    await changeAndQuit(await startPlugin(deviceB), GUID, { read: true });
    const [deviceIdB] = await journalDeviceIds(deviceB);
    await copyJournal(deviceB, deviceA);
    const pluginA = await startPlugin(deviceA);

    await changeAndSave(pluginA, SECOND_GUID, { starred: true });

    expect(
      (await readSnapshot(deviceA)).states[`feed-1:${GUID}`],
    ).toMatchObject({ read: true });
    expect(await journalDeviceIds(deviceA)).toContain(deviceIdB);

    const restartedA = await startPlugin(deviceA);

    expect(article(restartedA, GUID).read).toBe(true);
    expect(await journalDeviceIds(deviceA)).not.toContain(deviceIdB);
  });

  it("keeps another device's change that arrives while this device is running", async () => {
    const deviceA = await createDevice();
    const deviceB = await createDevice();
    await changeAndQuit(await startPlugin(deviceB), GUID, { read: true });
    const [deviceIdB] = await journalDeviceIds(deviceB);
    const pluginA = await startPlugin(deviceA);
    await copyJournal(deviceB, deviceA);

    await changeAndSave(pluginA, SECOND_GUID, { starred: true });
    await changeAndSave(pluginA, SECOND_GUID, { read: true });

    // A never loaded B's change, so the state file must not claim it.
    const { checkpointByDevice = {} } = await readSnapshot(deviceA);
    expect(checkpointByDevice[deviceIdB]).toBeUndefined();
    expect(await journalDeviceIds(deviceA)).toContain(deviceIdB);

    const restartedA = await startPlugin(deviceA);
    expect(article(restartedA, GUID).read).toBe(true);
    expect(article(restartedA, SECOND_GUID).starred).toBe(true);

    await changeAndSave(restartedA, SECOND_GUID, { starred: false });
    expect(article(await startPlugin(deviceA), GUID).read).toBe(true);
    expect(await journalDeviceIds(deviceA)).not.toContain(deviceIdB);
  });

  it("removes saved old-ID records on a device that has saved nothing itself", async () => {
    const device = await createDevice();
    await writeSnapshot(device, {
      version: 5,
      checkpointSequence: 1,
      checkpointByDevice: { [PATH_HASH_DEVICE_ID]: 1 },
      states: { [`feed-1:${GUID}`]: { read: true } },
    });
    await writeJournal(device, [
      { seq: 1, guid: GUID, changes: { read: true } },
      { seq: 2, guid: GUID, changes: { starred: true } },
    ]);

    const plugin = await startPlugin(device);

    expect(article(plugin, GUID).starred).toBe(true);
    // Only the record the state file does not cover yet is left.
    expect(await journalRecords(device)).toMatchObject([
      { seq: 2, deviceId: PATH_HASH_DEVICE_ID },
    ]);
  });
});
