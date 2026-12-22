/**
 * Journal checkpoints and synced-reload preservation (#1387).
 *
 * The producer appends a device-local journal record when an article-state
 * change is queued. A coalesced checkpoint folds those records into the shared
 * `user-state.json` snapshot, advances the per-device checkpoint, and keeps
 * this device's records for a while, because a sync tool can still replace the
 * snapshot (#2191). A load trims the journal once hydration has reopened its
 * write gate (#1520). These tests drive the settings-store load/save surface through
 * the plugin facade and assert what is on disk and what survives a reload.
 */
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from "vitest";
import { App, type PluginManifest } from "obsidian";
import RssDashboardPlugin from "../../../main";
import { FeedStorageRepository } from "../../../src/services/feed-storage-repository";
import type { SettingsImportApplier } from "../../../src/services/settings-import-applier";
import { UserStateJournal } from "../../../src/services/user-state-journal";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type FeedItem,
  type RssDashboardSettings,
} from "../../../src/types/types";

const METADATA_FOLDER = "rss-dashboard-data";
const SHARD_FOLDER = `${METADATA_FOLDER}/feeds`;
const SHARD_PATH = `${SHARD_FOLDER}/feed-1.json`;
const USER_STATE_PATH = `${METADATA_FOLDER}/user-state.json`;
const USER_STATE_TEMP_PATH = `${USER_STATE_PATH}.tmp`;
const PLUGIN_DIR = "plugins/rss-dashboard";
const JOURNAL_PATH = `${PLUGIN_DIR}/device-local/user-state-journal.jsonl`;
const FEED_URL = "https://example.com/feed.xml";
const GUID = "guid-1";
const SECOND_GUID = "guid-2";

interface VaultAdapterStub {
  exists(path: string): Promise<boolean>;
  read(path: string): Promise<string>;
  write(path: string, content: string): Promise<void>;
  append(path: string, content: string): Promise<void>;
  rename(oldPath: string, newPath: string): Promise<void>;
  mkdir(path: string): Promise<void>;
}

function manifest(): PluginManifest {
  return {
    id: "rss-dashboard",
    name: "RSS Dashboard",
    version: "2.7.0",
    minAppVersion: "1.8.7",
    author: "test",
    description: "test",
    dir: PLUGIN_DIR,
  };
}

function item(overrides: Partial<FeedItem> = {}): FeedItem {
  return {
    title: "Article",
    link: "https://example.com/a",
    description: "",
    pubDate: "2026-01-01T00:00:00Z",
    guid: GUID,
    read: false,
    starred: false,
    tags: [],
    feedTitle: "Example Feed",
    feedUrl: FEED_URL,
    coverImage: "",
    ...overrides,
  };
}

function feed(items: FeedItem[]): Feed {
  return {
    title: "Example Feed",
    url: FEED_URL,
    folder: "",
    lastUpdated: 0,
    feedId: "feed-1",
    items,
  };
}

function settings(
  overrides: Partial<RssDashboardSettings> = {},
): RssDashboardSettings {
  const base = JSON.parse(
    JSON.stringify(DEFAULT_SETTINGS),
  ) as RssDashboardSettings;
  base.storageMode = "vault-shards-v2";
  base.storageFolder = SHARD_FOLDER;
  base.metadataStorageMode = "plugin-default";
  base.metadataStorageFolder = METADATA_FOLDER;
  base.startupRefreshDelaySeconds = 3600;
  base.feeds = [feed([item(), item({ guid: SECOND_GUID })])];
  return { ...base, ...overrides };
}

function adapter(app: App): VaultAdapterStub {
  return app.vault.adapter as unknown as VaultAdapterStub;
}

function adapterFiles(app: App): Map<string, string> {
  return (app.vault as unknown as { adapterFiles: Map<string, string> })
    .adapterFiles;
}

function shardJson(items: FeedItem[]): string {
  return JSON.stringify({
    version: 1,
    feedId: "feed-1",
    feedUrl: FEED_URL,
    updatedAt: 0,
    items,
  });
}

interface SnapshotStub {
  version: number;
  checkpointSequence?: number;
  checkpointByDevice?: Record<string, number>;
  states: Record<string, Record<string, unknown>>;
}

function snapshot(app: App): SnapshotStub {
  return JSON.parse(
    adapterFiles(app).get(USER_STATE_PATH) ?? "{}",
  ) as SnapshotStub;
}

function journalRecords(app: App): Record<string, unknown>[] {
  const raw = adapterFiles(app).get(JOURNAL_PATH) ?? "";
  return raw
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

let app: App;

beforeEach(async () => {
  vi.restoreAllMocks();
  app = App.createMock();
  await adapter(app).mkdir(SHARD_FOLDER);
  await adapter(app).write(
    SHARD_PATH,
    shardJson([item(), item({ guid: SECOND_GUID })]),
  );
  await adapter(app).write(
    USER_STATE_PATH,
    JSON.stringify({ version: 3, states: {} }),
  );
  vi.spyOn(console, "debug").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function startPlugin(
  overrides: Partial<RssDashboardSettings> = {},
  options: { suppressLoadSave?: boolean } = {},
): Promise<{
  plugin: RssDashboardPlugin;
  saveData: Mock<(data: unknown) => Promise<void>>;
}> {
  const plugin = new RssDashboardPlugin(app, manifest());
  plugin.loadData = vi
    .fn()
    .mockImplementation(() =>
      Promise.resolve(structuredClone(settings(overrides))),
    );
  const saveData = vi.fn<(data: unknown) => Promise<void>>();
  saveData.mockResolvedValue(undefined);
  plugin.saveData = saveData;
  const loadSave = options.suppressLoadSave
    ? vi.spyOn(plugin, "saveSettings").mockResolvedValue(undefined)
    : null;
  try {
    await plugin.loadSettings();
  } finally {
    loadSave?.mockRestore();
  }
  return { plugin, saveData };
}

/**
 * Runs a load that needs no save, the behavior #1519 gives a clean vault, so
 * the journal must be trimmed by the load itself rather than by a later save.
 */
async function loadSettingsWithoutSave(
  plugin: RssDashboardPlugin,
): Promise<void> {
  const save = vi.spyOn(plugin, "saveSettings").mockResolvedValue(undefined);
  try {
    await plugin.loadSettings();
  } finally {
    save.mockRestore();
  }
}

function readOf(plugin: RssDashboardPlugin, guid = GUID): boolean | undefined {
  return plugin.settings.feeds[0].items.find((entry) => entry.guid === guid)
    ?.read;
}

function playbackOf(
  plugin: RssDashboardPlugin,
  guid = SECOND_GUID,
): FeedItem["playbackProgress"] {
  return plugin.settings.feeds[0].items.find((entry) => entry.guid === guid)
    ?.playbackProgress;
}

async function drainMicrotasks(): Promise<void> {
  for (let index = 0; index < 50; index += 1) {
    await Promise.resolve();
  }
}

interface Deferred {
  promise: Promise<void>;
  resolve: () => void;
}

function deferred(): Deferred {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

interface SettingsStoreSeam {
  recordArticleStateChanges(
    changes: readonly {
      feedId: string;
      guid: string;
      changes: Record<string, unknown>;
    }[],
  ): Promise<void>;
}

interface PluginSeams {
  settingsStore: SettingsStoreSeam;
  feedStorageRepository: {
    persistSettings(...args: unknown[]): Promise<unknown>;
  };
}

/** The device id the journal keeps in the stub vault's local storage. */
function thisDeviceId(): string {
  return new UserStateJournal(app, { pluginDir: PLUGIN_DIR }).deviceId;
}

describe("journal checkpoints (#1387)", () => {
  it("writes the shared snapshot and advances the checkpoint, keeping the journal until it is seen on disk", async () => {
    const { plugin } = await startPlugin();
    plugin.settings.feeds[0].items[0].read = true;
    plugin.settings.feeds[0].items[1].starred = true;

    await plugin.queueArticleStateSave([
      { feedUrl: FEED_URL, guid: GUID, changes: { read: true } },
      {
        feedUrl: FEED_URL,
        guid: SECOND_GUID,
        changes: { starred: true },
      },
    ]);
    // The records are durable before any snapshot write.
    expect(journalRecords(app)).toHaveLength(2);

    await plugin.flushPendingWrites();

    const written = snapshot(app);
    expect(written.version).toBe(5);
    expect(written.checkpointSequence).toBe(2);
    expect(written.checkpointByDevice).toBeDefined();
    expect(written.states["feed-1:guid-1"]?.read).toBe(true);
    expect(written.states["feed-1:guid-2"]?.starred).toBe(true);
    // The checkpoint has not yet been read back from disk, so the records
    // covering it stay as the only copy a sync overwrite cannot reach (#1380).
    expect(journalRecords(app)).toHaveLength(2);
  });

  it("restores a read after a sync client replaces the snapshot with an older copy", async () => {
    const { plugin } = await startPlugin();
    plugin.settings.feeds[0].items[0].read = true;
    await plugin.queueArticleStateSave([
      { feedUrl: FEED_URL, guid: GUID, changes: { read: true } },
    ]);
    await plugin.flushPendingWrites();
    expect(snapshot(app).checkpointSequence).toBe(1);

    // A device on an older build uploads its version-3 snapshot late and the
    // sync client writes it over the checkpoint this device just made.
    await adapter(app).write(
      USER_STATE_PATH,
      JSON.stringify({
        version: 3,
        states: { "feed-1:guid-1": { read: false, starred: false } },
      }),
    );

    await plugin.loadSettings();

    expect(readOf(plugin)).toBe(true);
    // The next checkpoint writes the restored read back to the shared file.
    await plugin.queueArticleStateSave([
      { feedUrl: FEED_URL, guid: SECOND_GUID, changes: { starred: true } },
    ]);
    await plugin.flushPendingWrites();
    expect(snapshot(app).states["feed-1:guid-1"]?.read).toBe(true);
  });

  describe("sharing changes a synced file does not hold (#2229)", () => {
    /** Another device's newer copy, which never had this device's changes. */
    async function syncInOtherDevicesFile(): Promise<void> {
      await adapter(app).write(
        USER_STATE_PATH,
        JSON.stringify({
          version: 5,
          checkpointSequence: 7,
          checkpointByDevice: { "other-device": 7 },
          states: { [`feed-1:${SECOND_GUID}`]: { read: true } },
        }),
      );
    }

    async function starFirstArticle(plugin: RssDashboardPlugin): Promise<void> {
      await plugin.updateArticle(GUID, FEED_URL, { starred: true }, false);
      await plugin.flushPendingWrites();
      expect(snapshot(app).states[`feed-1:${GUID}`]?.starred).toBe(true);
    }

    function expectBothDevicesChanges(): void {
      const { states, checkpointByDevice } = snapshot(app);
      expect(states[`feed-1:${GUID}`]?.starred).toBe(true);
      expect(states[`feed-1:${SECOND_GUID}`]?.read).toBe(true);
      expect(checkpointByDevice?.["other-device"]).toBe(7);
      expect(checkpointByDevice?.[thisDeviceId()]).toBeGreaterThan(0);
    }

    it("writes this device's star back without another change", async () => {
      const { plugin } = await startPlugin();
      vi.useFakeTimers();
      await starFirstArticle(plugin);

      await syncInOtherDevicesFile();
      await plugin.loadSettings();
      await vi.advanceTimersByTimeAsync(2_000);

      expectBothDevicesChanges();
    });

    it("writes the star back after a restart", async () => {
      const { plugin } = await startPlugin();
      await starFirstArticle(plugin);
      await syncInOtherDevicesFile();

      vi.useFakeTimers();
      await startPlugin();
      await vi.advanceTimersByTimeAsync(2_000);

      expectBothDevicesChanges();
    });

    it("stops writing once the file holds both devices' changes", async () => {
      const { plugin } = await startPlugin();
      vi.useFakeTimers();
      await starFirstArticle(plugin);
      await syncInOtherDevicesFile();
      await plugin.loadSettings();
      await vi.advanceTimersByTimeAsync(2_000);

      const settled = adapterFiles(app).get(USER_STATE_PATH);
      const save = vi.spyOn(plugin, "saveSettings");
      await plugin.loadSettings();
      await vi.advanceTimersByTimeAsync(10_000);

      expect(save).not.toHaveBeenCalled();
      expect(adapterFiles(app).get(USER_STATE_PATH)).toBe(settled);
    });

    it("writes nothing while user-state.json is missing", async () => {
      const { plugin } = await startPlugin();
      vi.useFakeTimers();
      await starFirstArticle(plugin);
      adapterFiles(app).delete(USER_STATE_PATH);
      await plugin.loadSettings();
      await vi.advanceTimersByTimeAsync(10_000);

      expect(adapterFiles(app).has(USER_STATE_PATH)).toBe(false);
    });
  });

  it("keeps a saved record when a later load reads the checkpoint back from disk", async () => {
    const { plugin } = await startPlugin();
    plugin.settings.feeds[0].items[0].read = true;
    await plugin.queueArticleStateSave([
      { feedUrl: FEED_URL, guid: GUID, changes: { read: true } },
    ]);
    await plugin.flushPendingWrites();
    expect(journalRecords(app)).toHaveLength(1);

    await loadSettingsWithoutSave(plugin);

    expect(readOf(plugin)).toBe(true);
    expect(journalRecords(app)).toHaveLength(1);
  });

  it("keeps the previous checkpoint's records when the next checkpoint finds it intact", async () => {
    const { plugin } = await startPlugin();
    plugin.settings.feeds[0].items[0].read = true;
    await plugin.queueArticleStateSave([
      { feedUrl: FEED_URL, guid: GUID, changes: { read: true } },
    ]);
    await plugin.flushPendingWrites();
    plugin.settings.feeds[0].items[1].starred = true;
    await plugin.queueArticleStateSave([
      { feedUrl: FEED_URL, guid: SECOND_GUID, changes: { starred: true } },
    ]);
    await plugin.flushPendingWrites();

    expect(snapshot(app).checkpointSequence).toBe(2);
    expect(journalRecords(app).map((record) => record.seq)).toEqual([1, 2]);
  });

  it("coalesces a burst of queued changes into one checkpoint", async () => {
    const { plugin } = await startPlugin();
    vi.useFakeTimers();
    const rename = vi.spyOn(adapter(app), "rename");

    for (let index = 0; index < 5; index += 1) {
      await plugin.queueArticleStateSave([
        {
          feedUrl: FEED_URL,
          guid: `guid-burst-${index}`,
          changes: { read: true },
        },
      ]);
    }
    const snapshotWrites = () =>
      rename.mock.calls.filter(([, newPath]) => newPath === USER_STATE_PATH);
    expect(snapshotWrites()).toHaveLength(0);
    expect(journalRecords(app)).toHaveLength(5);

    await vi.advanceTimersByTimeAsync(2_000);
    await drainMicrotasks();

    expect(snapshotWrites()).toHaveLength(1);
    expect(snapshot(app).checkpointSequence).toBe(5);
    expect(journalRecords(app)).toHaveLength(5);
  });

  it("keeps and replays this device's records when only a foreign device has a checkpoint", async () => {
    const { plugin } = await startPlugin();
    vi.useFakeTimers();
    await plugin.queueArticleStateSave([
      { feedUrl: FEED_URL, guid: GUID, changes: { read: true } },
      { feedUrl: FEED_URL, guid: SECOND_GUID, changes: { read: true } },
    ]);
    expect(journalRecords(app)).toHaveLength(2);

    // A phone checkpoints to seq 5 and syncs; its map has no entry for this
    // device, so its checkpoint must not suppress or truncate our records.
    await adapter(app).write(
      USER_STATE_PATH,
      JSON.stringify({
        version: 5,
        checkpointSequence: 5,
        checkpointByDevice: { "device-phone": 5 },
        states: {
          "feed-1:guid-1": { read: false, starred: true, saved: false },
        },
      }),
    );

    await plugin.loadSettings();

    expect(readOf(plugin)).toBe(true);
    expect(readOf(plugin, SECOND_GUID)).toBe(true);
    expect(journalRecords(app)).toHaveLength(2);
  });

  it("keeps this device's record after its entry is read back, leaving the foreign entry", async () => {
    // A phone checkpoints to seq 5 before this device ever writes.
    await adapter(app).write(
      USER_STATE_PATH,
      JSON.stringify({
        version: 5,
        checkpointSequence: 5,
        checkpointByDevice: { "device-phone": 5 },
        states: {
          "feed-1:guid-1": { read: false, starred: false, saved: false },
        },
      }),
    );
    const { plugin } = await startPlugin({}, { suppressLoadSave: true });

    // This device checkpoints its own change.
    plugin.settings.feeds[0].items[0].read = true;
    await plugin.queueArticleStateSave([
      { feedUrl: FEED_URL, guid: GUID, changes: { read: true } },
    ]);
    await plugin.flushPendingWrites();

    const written = snapshot(app);
    expect(written.checkpointByDevice?.["device-phone"]).toBe(5);
    expect(written.checkpointSequence).toBe(5);
    expect(journalRecords(app)).toHaveLength(1);

    await loadSettingsWithoutSave(plugin);

    expect(journalRecords(app)).toHaveLength(1);
    expect(readOf(plugin)).toBe(true);
  });

  it("keeps a record journaled after the load read the journal", async () => {
    const { plugin } = await startPlugin();
    plugin.settings.feeds[0].items[0].read = true;
    await plugin.queueArticleStateSave([
      { feedUrl: FEED_URL, guid: GUID, changes: { read: true } },
    ]);
    await plugin.flushPendingWrites();
    expect(journalRecords(app).map((record) => record.seq)).toEqual([1]);

    // A change that lands between the load's journal read and its truncation
    // carries a higher sequence than the snapshot's checkpoint, so the load
    // must keep it (#1520, AC-004).
    const read = adapter(app).read.bind(adapter(app));
    let appended = false;
    vi.spyOn(adapter(app), "read").mockImplementation(async (path) => {
      const content = await read(path);
      if (path === JOURNAL_PATH && !appended) {
        appended = true;
        await adapter(app).append(
          JOURNAL_PATH,
          `${JSON.stringify({
            seq: 2,
            deviceId: thisDeviceId(),
            timestamp: 1_760_000_000_000,
            feedId: "feed-1",
            guid: SECOND_GUID,
            changes: { starred: true },
          })}\n`,
        );
      }
      return content;
    });

    await loadSettingsWithoutSave(plugin);

    expect(journalRecords(app).map((record) => record.seq)).toEqual([1, 2]);

    // The surviving record replays on the next load.
    const { plugin: reloaded } = await startPlugin();
    expect(
      reloaded.settings.feeds[0].items.find(
        (entry) => entry.guid === SECOND_GUID,
      )?.starred,
    ).toBe(true);
  });

  it("treats a legacy v3 checkpoint as covering this device's path-derived records", async () => {
    // A v3 snapshot only has the global counter; that value belongs to the
    // path-derived ID this device used then (#2126). A stale record at or
    // below it must be skipped: the snapshot already folded the real value.
    await adapter(app).write(
      USER_STATE_PATH,
      JSON.stringify({
        version: 3,
        checkpointSequence: 2,
        states: {
          "feed-1:guid-1": { read: true, starred: false, saved: false },
        },
      }),
    );
    const deviceId = new UserStateJournal(app, { pluginDir: PLUGIN_DIR })
      .legacyCheckpointDeviceId;
    await adapter(app).mkdir(`${PLUGIN_DIR}/device-local`);
    await adapter(app).write(
      JOURNAL_PATH,
      `${JSON.stringify({
        seq: 1,
        deviceId,
        timestamp: 1_760_000_000_000,
        feedId: "feed-1",
        guid: GUID,
        changes: { read: false },
      })}\n`,
    );

    const { plugin } = await startPlugin({}, { suppressLoadSave: true });

    // The stale read:false is skipped because the legacy checkpoint covers it,
    // so the snapshot's read:true wins. The load removes the stale record even
    // though this device has no checkpoint of its own yet (#2129).
    expect(readOf(plugin)).toBe(true);
    expect(journalRecords(app)).toEqual([]);
  });

  it("keeps the journal through a failed settings load and appends or checkpoints nothing", async () => {
    const { plugin } = await startPlugin();
    plugin.settings.feeds[0].items[0].read = true;
    await plugin.queueArticleStateSave([
      { feedUrl: FEED_URL, guid: GUID, changes: { read: true } },
    ]);
    await plugin.flushPendingWrites();
    const pendingRecords = journalRecords(app);
    expect(pendingRecords).toHaveLength(1);

    plugin.loadData = vi.fn().mockRejectedValue(new Error("Load failed"));
    await plugin.loadSettings();
    const before = adapterFiles(app).get(USER_STATE_PATH);
    const write = vi.spyOn(adapter(app), "write");
    const rename = vi.spyOn(adapter(app), "rename");

    await plugin.queueArticleStateSave([
      { feedUrl: FEED_URL, guid: SECOND_GUID, changes: { read: true } },
    ]);
    await plugin.flushPendingWrites();

    // A failed load drops nothing, and the suppressed save appends nothing.
    expect(journalRecords(app)).toEqual(pendingRecords);
    expect(write).not.toHaveBeenCalled();
    expect(rename).not.toHaveBeenCalled();
    expect(adapterFiles(app).get(USER_STATE_PATH)).toBe(before);
  });

  it("keeps the journal when unreadable vault metadata holds the write gate closed", async () => {
    // The bootstrap pointer names a vault folder with no readable data.json, so
    // the load treats its metadata as unreadable and keeps the write gate
    // closed for the rest of the load (#1520, AC-005).
    const metadataFolder = "Synced/RSS";
    await adapter(app).mkdir(metadataFolder);
    await adapter(app).write(
      `${metadataFolder}/user-state.json`,
      JSON.stringify({
        version: 5,
        checkpointSequence: 1,
        checkpointByDevice: { [thisDeviceId()]: 1 },
        states: {
          "feed-1:guid-1": { read: true, starred: false, saved: false },
        },
      }),
    );
    await adapter(app).mkdir(`${PLUGIN_DIR}/device-local`);
    await adapter(app).write(
      JOURNAL_PATH,
      `${JSON.stringify({
        seq: 1,
        deviceId: thisDeviceId(),
        timestamp: 1_760_000_000_000,
        feedId: "feed-1",
        guid: GUID,
        changes: { read: true },
      })}\n`,
    );

    const { plugin } = await startPlugin({
      metadataStorageMode: "vault-location",
      metadataStorageFolder: metadataFolder,
    });

    // The load reads the snapshot and its checkpoint, but unreadable metadata
    // keeps the write gate closed, so nothing is dropped.
    expect(readOf(plugin)).toBe(true);
    expect(journalRecords(app).map((record) => record.seq)).toEqual([1]);
  });

  it("closes the load gate before settling appends so a racing save is suppressed", async () => {
    const { plugin } = await startPlugin();
    const seams = plugin as unknown as PluginSeams;
    const appendGate = deferred();
    const appendToVault = adapter(app).append.bind(adapter(app));
    const append = vi
      .spyOn(adapter(app), "append")
      .mockImplementation(async (path, content) => {
        if (path === JOURNAL_PATH) await appendGate.promise;
        await appendToVault(path, content);
      });
    const loadGate = deferred();
    plugin.loadData = vi.fn(() =>
      loadGate.promise.then(() => structuredClone(settings())),
    );

    // Accepted while the write gate is still open.
    const accepted = seams.settingsStore.recordArticleStateChanges([
      { feedId: "feed-1", guid: GUID, changes: { read: true } },
    ]);
    await vi.waitFor(() =>
      expect(append).toHaveBeenCalledWith(JOURNAL_PATH, expect.any(String)),
    );
    const persist = vi.spyOn(seams.feedStorageRepository, "persistSettings");

    const load = plugin.loadSettings();
    await Promise.resolve();
    const save = plugin.saveSettings();
    appendGate.resolve();
    await accepted;
    await save;

    // The append accepted by the previous state still lands...
    expect(journalRecords(app)).toHaveLength(1);
    // ...but a save requested while the load settles is suppressed instead of
    // writing the previous state over the load.
    expect(persist).not.toHaveBeenCalled();

    loadGate.resolve();
    await load;
  });

  it("flushes pending records through the unload path", async () => {
    const { plugin } = await startPlugin();
    plugin.settings.feeds[0].items[0].read = true;
    await plugin.queueArticleStateSave([
      { feedUrl: FEED_URL, guid: GUID, changes: { read: true } },
    ]);

    plugin.onunload();

    await vi.waitFor(() => expect(snapshot(app).checkpointSequence).toBe(1));
    expect(snapshot(app).states["feed-1:guid-1"]?.read).toBe(true);
    expect(journalRecords(app)).toHaveLength(1);
  });

  it("writes the snapshot through a temporary file and renames it into place", async () => {
    const { plugin } = await startPlugin();
    const rename = vi.spyOn(adapter(app), "rename");
    await plugin.queueArticleStateSave([
      { feedUrl: FEED_URL, guid: GUID, changes: { read: true } },
    ]);

    await plugin.flushPendingWrites();

    const snapshotRename = rename.mock.calls.find(
      ([, newPath]) => newPath === USER_STATE_PATH,
    );
    expect(snapshotRename?.[0]).toBe(USER_STATE_TEMP_PATH);
    expect(await adapter(app).exists(USER_STATE_TEMP_PATH)).toBe(false);
    expect(snapshot(app).checkpointSequence).toBe(1);
  });

  it("keeps the journal when the snapshot write fails", async () => {
    const { plugin } = await startPlugin();
    await plugin.queueArticleStateSave([
      { feedUrl: FEED_URL, guid: GUID, changes: { read: true } },
    ]);
    vi.spyOn(adapter(app), "rename").mockImplementation(
      async (_oldPath, newPath) => {
        if (newPath === USER_STATE_PATH) {
          throw new Error("rename failed");
        }
      },
    );

    await plugin.flushPendingWrites();

    expect(journalRecords(app)).toHaveLength(1);
    expect(snapshot(app).checkpointSequence).toBeUndefined();
  });

  it("restores a queued read and playback position after a reload without a checkpoint", async () => {
    const { plugin } = await startPlugin();
    await plugin.queueArticleStateSave([
      { feedUrl: FEED_URL, guid: GUID, changes: { read: true } },
      {
        feedUrl: FEED_URL,
        guid: SECOND_GUID,
        changes: {
          playbackProgress: { position: 42, duration: 120, lastUpdated: 7 },
        },
      },
    ]);

    const { plugin: reloaded } = await startPlugin();

    expect(readOf(reloaded)).toBe(true);
    expect(playbackOf(reloaded)).toEqual({
      position: 42,
      duration: 120,
      lastUpdated: 7,
    });
  });

  it("journals playback progress from the player before any flush", async () => {
    const { plugin } = await startPlugin();
    vi.useFakeTimers();
    plugin.updatePlaybackProgress(FEED_URL, SECOND_GUID, 33, 90, false);
    // The journal coalesces progress events, so the record lands at the end
    // of the short journal window rather than on the first event.
    await vi.advanceTimersByTimeAsync(500);
    vi.useRealTimers();

    const records = journalRecords(app);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      guid: SECOND_GUID,
      changes: { playbackProgress: { position: 33, duration: 90 } },
    });

    const { plugin: reloaded } = await startPlugin();
    expect(playbackOf(reloaded)?.position).toBe(33);
  });

  it("coalesces a burst of playback progress into one journal record with the last position", async () => {
    const { plugin } = await startPlugin();
    vi.useFakeTimers();

    for (let position = 10; position <= 50; position += 10) {
      plugin.updatePlaybackProgress(
        FEED_URL,
        SECOND_GUID,
        position,
        100,
        false,
      );
    }
    expect(journalRecords(app)).toEqual([]);

    await vi.advanceTimersByTimeAsync(500);

    const records = journalRecords(app);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      guid: SECOND_GUID,
      changes: { playbackProgress: { position: 50, duration: 100 } },
    });
  });

  it("journals a compensating record when the Reader rolls a failed save back", async () => {
    const { plugin } = await startPlugin();
    const item = plugin.settings.feeds[0].items.find(
      (entry) => entry.guid === GUID,
    );
    if (!item) throw new Error("Expected the seeded article");
    vi.spyOn(plugin, "saveSettings").mockRejectedValueOnce(
      new Error("disk full"),
    );

    const updateFromReader = (
      plugin as unknown as {
        updateArticleFromReader(
          article: FeedItem,
          updates: Partial<FeedItem>,
        ): Promise<boolean>;
      }
    ).updateArticleFromReader.bind(plugin);
    const applied = await updateFromReader(item, { read: true });

    expect(applied).toBe(false);
    expect(item.read).toBe(false);
    // The failed intent and the restored state are both durable, in order.
    const records = journalRecords(app);
    expect(records.length).toBeGreaterThanOrEqual(2);
    expect(records[0]).toMatchObject({ changes: { read: true } });
    expect(records[records.length - 1]).toMatchObject({
      changes: { read: false },
    });

    const { plugin: reloaded } = await startPlugin();
    expect(readOf(reloaded)).toBe(false);
  });

  it("does not replay or overwrite an unreadable snapshot", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await adapter(app).write(USER_STATE_PATH, "{not valid json");
    await adapter(app).mkdir(`${PLUGIN_DIR}/device-local`);
    await adapter(app).write(
      JOURNAL_PATH,
      `${JSON.stringify({
        seq: 1,
        deviceId: "device-test",
        timestamp: 1_760_000_000_000,
        feedId: "feed-1",
        guid: GUID,
        changes: { read: true },
      })}\n`,
    );

    const { plugin } = await startPlugin();

    // The snapshot cannot be saved, so its pending state is not presented as
    // durable: the item keeps the snapshot's default (unread) state.
    expect(readOf(plugin)).toBe(false);
    expect(adapterFiles(app).get(USER_STATE_PATH)).toBe("{not valid json");
    expect(journalRecords(app)).toHaveLength(1);
  });
});

describe("journal lines and change numbers that outlive a cleanup (#2158)", () => {
  function line(
    seq: number,
    changes: Record<string, unknown>,
    deviceId = thisDeviceId(),
  ): string {
    return JSON.stringify({
      seq,
      deviceId,
      timestamp: 1_760_000_000_000,
      feedId: "feed-1",
      guid: GUID,
      changes,
    });
  }

  /** Another device's record, which cleanup drops as soon as it is saved. */
  function savedElsewhereLine(): string {
    return line(1, { read: true }, "device-other");
  }

  /** A record that only a newer plugin version can read. */
  function newerVersionLine(seq: number): string {
    return line(seq, { clearedFields: ["futureField"] });
  }

  async function writeJournal(content: string): Promise<void> {
    await adapter(app).mkdir(`${PLUGIN_DIR}/device-local`);
    await adapter(app).write(JOURNAL_PATH, content);
  }

  async function writeSnapshot(checkpoint: number): Promise<void> {
    await adapter(app).write(
      USER_STATE_PATH,
      JSON.stringify({
        version: 5,
        checkpointSequence: checkpoint,
        checkpointByDevice: {
          [thisDeviceId()]: checkpoint,
          "device-other": 1,
        },
        states: {},
      }),
    );
  }

  it("keeps a newer version's line when a load drops the saved records", async () => {
    await writeSnapshot(1);
    await writeJournal(`${savedElsewhereLine()}\n${newerVersionLine(2)}\n`);

    await startPlugin({}, { suppressLoadSave: true });

    expect(adapterFiles(app).get(JOURNAL_PATH)).toBe(
      `${newerVersionLine(2)}\n`,
    );
  });

  it("keeps a damaged line in the middle but drops a torn last line", async () => {
    await writeSnapshot(1);
    await writeJournal(
      [
        savedElsewhereLine(),
        "{damaged",
        line(2, { starred: true }),
        '{"seq":3,"dev',
      ].join("\n"),
    );

    await startPlugin({}, { suppressLoadSave: true });

    expect(adapterFiles(app).get(JOURNAL_PATH)).toBe(
      `{damaged\n${line(2, { starred: true })}\n`,
    );
  });

  it("keeps a newer version's line when an append repairs a torn last line, and numbers above it", async () => {
    await writeJournal(`${newerVersionLine(7)}\n{"seq":8,"dev`);
    const journal = new UserStateJournal(app, { pluginDir: PLUGIN_DIR });

    await journal.append([
      { feedId: "feed-1", guid: GUID, changes: { read: true } },
    ]);

    const lines = (adapterFiles(app).get(JOURNAL_PATH) ?? "").split("\n");
    expect(lines[0]).toBe(newerVersionLine(7));
    expect(JSON.parse(lines[1])).toMatchObject({
      seq: 8,
      changes: { read: true },
    });
  });

  it("keeps a change made while an older snapshot was in place", async () => {
    await writeSnapshot(10);
    await startPlugin({}, { suppressLoadSave: true });

    // A sync tool puts an older copy back, and Obsidian restarts.
    await writeSnapshot(3);
    const { plugin } = await startPlugin({}, { suppressLoadSave: true });
    plugin.settings.feeds[0].items[0].read = true;
    await (
      plugin as unknown as PluginSeams
    ).settingsStore.recordArticleStateChanges([
      { feedId: "feed-1", guid: GUID, changes: { read: true } },
    ]);
    expect(journalRecords(app)).toMatchObject([{ seq: 11 }]);

    // The newer copy returns before the next start.
    await writeSnapshot(10);
    const { plugin: restarted } = await startPlugin(
      {},
      { suppressLoadSave: true },
    );

    expect(readOf(restarted)).toBe(true);
    expect(journalRecords(app)).toHaveLength(1);
  });

  it("continues above its own appended numbers after the journal is emptied", async () => {
    const change = { feedId: "feed-1", guid: GUID, changes: { read: true } };
    const journal = new UserStateJournal(app, { pluginDir: PLUGIN_DIR });
    await journal.append([change, change]);
    await writeJournal("");

    const restarted = new UserStateJournal(app, { pluginDir: PLUGIN_DIR });
    await restarted.append([change]);

    expect(journalRecords(app)).toMatchObject([{ seq: 3 }]);
  });

  it("still journals changes when local storage is unavailable", async () => {
    vi.spyOn(app, "saveLocalStorage").mockImplementation(() => {
      throw new Error("storage unavailable");
    });
    vi.spyOn(app, "loadLocalStorage").mockImplementation(() => {
      throw new Error("storage unavailable");
    });
    const journal = new UserStateJournal(app, { pluginDir: PLUGIN_DIR });

    await journal.append([
      { feedId: "feed-1", guid: GUID, changes: { read: true } },
    ]);

    expect(journalRecords(app)).toMatchObject([{ seq: 1 }]);
  });
});

describe("saved changes outlive another device's snapshot (#2191)", () => {
  const change = (guid: string, changes: Record<string, unknown>) => ({
    feedId: "feed-1",
    guid,
    changes,
  });

  async function changeAndSave(
    plugin: RssDashboardPlugin,
    guid: string,
    changes: Partial<FeedItem>,
  ): Promise<void> {
    const target = plugin.settings.feeds[0].items.find(
      (entry) => entry.guid === guid,
    );
    if (!target) throw new Error("Expected the seeded article");
    Object.assign(target, changes);
    await plugin.queueArticleStateSave([{ feedUrl: FEED_URL, guid, changes }]);
    await plugin.flushPendingWrites();
  }

  /** The newer copy of a device that never received this device's changes. */
  async function deliverOtherDeviceSnapshot(): Promise<void> {
    await adapter(app).write(
      USER_STATE_PATH,
      JSON.stringify({
        version: 5,
        checkpointSequence: 7,
        checkpointByDevice: { "device-other": 7 },
        states: {
          "feed-1:guid-2": { read: true, starred: false, saved: false },
        },
      }),
    );
  }

  it.each([{ obsidian: "open" }, { obsidian: "closed" }])(
    "keeps every separately saved change with Obsidian $obsidian",
    async ({ obsidian }) => {
      const { plugin } = await startPlugin();
      await changeAndSave(plugin, GUID, { read: true });
      await changeAndSave(plugin, GUID, { starred: true });
      await changeAndSave(plugin, SECOND_GUID, { starred: true });

      await deliverOtherDeviceSnapshot();
      let after = plugin;
      if (obsidian === "open") await plugin.loadSettings();
      else after = (await startPlugin()).plugin;

      const [first, second] = after.settings.feeds[0].items;
      expect(first).toMatchObject({ read: true, starred: true });
      // Both devices changed different fields of the second article.
      expect(second).toMatchObject({ read: true, starred: true });

      await after.saveSettings();
      expect(snapshot(app).states).toMatchObject({
        "feed-1:guid-1": { read: true, starred: true },
        "feed-1:guid-2": { read: true, starred: true },
      });
      expect(snapshot(app).checkpointByDevice).toEqual({
        "device-other": 7,
        [thisDeviceId()]: 3,
      });
    },
  );

  it("does not apply a saved change again over a snapshot that holds it", async () => {
    const { plugin } = await startPlugin();
    await changeAndSave(plugin, GUID, { read: true });
    const held = snapshot(app);
    held.states["feed-1:guid-1"].read = false;
    await adapter(app).write(USER_STATE_PATH, JSON.stringify(held));

    const { plugin: restarted } = await startPlugin();

    expect(readOf(restarted)).toBe(false);
  });

  it("keeps only the last of many saved changes to the same field", async () => {
    const journal = new UserStateJournal(app, { pluginDir: PLUGIN_DIR });
    await journal.append([
      change(GUID, { read: true }),
      ...Array.from({ length: 300 }, (_, position) =>
        change(GUID, {
          playbackProgress: { position, duration: 300, lastUpdated: position },
        }),
      ),
    ]);

    await journal.dropCoveredRecords({ [journal.deviceId]: 301 });

    expect(journalRecords(app).map((record) => record.seq)).toEqual([1, 301]);
  });

  it("limits how many saved records it keeps and never drops an unsaved one", async () => {
    const journal = new UserStateJournal(app, { pluginDir: PLUGIN_DIR });
    await journal.append(
      Array.from({ length: 2500 }, (_, index) =>
        change(`guid-${index}`, { read: true }),
      ),
    );

    await journal.dropCoveredRecords({ [journal.deviceId]: 2400 });

    const kept = journalRecords(app).map((record) => record.seq);
    expect(kept).toHaveLength(2100);
    expect(kept[0]).toBe(401);
    expect(kept[2099]).toBe(2500);
  });

  it("drops saved records after 30 days", async () => {
    const journal = new UserStateJournal(app, { pluginDir: PLUGIN_DIR });
    const now = Date.now();
    const clock = vi.spyOn(Date, "now");
    clock.mockReturnValue(now - 31 * 24 * 60 * 60 * 1000);
    await journal.append(
      Array.from({ length: 200 }, (_, index) =>
        change(`guid-${index}`, { read: true }),
      ),
    );
    clock.mockReturnValue(now);
    await journal.append([change("guid-recent", { read: true })]);

    await journal.dropCoveredRecords({ [journal.deviceId]: 201 });

    expect(journalRecords(app).map((record) => record.seq)).toEqual([201]);
  });

  describe("values changed after a record was saved", () => {
    const TAG = { name: "keep", color: "#111111" };

    it("does not bring back a tag removed by a save without a journal record", async () => {
      const { plugin } = await startPlugin();
      plugin.settings.availableTags.push(TAG);
      await changeAndSave(plugin, GUID, { read: true, tags: [TAG] });
      plugin.settings.feeds[0].items[0].tags = [];
      await plugin.saveSettings();

      await deliverOtherDeviceSnapshot();
      const { plugin: restarted } = await startPlugin();

      // The read mark of the same record is still current, so it is kept.
      expect(restarted.settings.feeds[0].items[0]).toMatchObject({
        read: true,
        tags: [],
      });
    });

    it("does not bring back an unread mark after a bulk mark as read", async () => {
      const { plugin } = await startPlugin();
      await changeAndSave(plugin, SECOND_GUID, { read: true });
      await changeAndSave(plugin, SECOND_GUID, { read: false });
      for (const entry of plugin.settings.feeds[0].items) entry.read = true;
      await plugin.saveSettings();

      await deliverOtherDeviceSnapshot();
      const { plugin: restarted } = await startPlugin();

      expect(readOf(restarted, SECOND_GUID)).toBe(true);
    });

    it("forgets a star that another device removed after seeing it", async () => {
      const { plugin } = await startPlugin();
      await changeAndSave(plugin, GUID, { starred: true });
      const seen = snapshot(app);
      seen.states["feed-1:guid-1"].starred = false;
      await adapter(app).write(USER_STATE_PATH, JSON.stringify(seen));
      await startPlugin({}, { suppressLoadSave: true });

      expect(journalRecords(app)).toEqual([]);
    });

    it("drops the records of a deleted feed", async () => {
      const { plugin } = await startPlugin();
      await changeAndSave(plugin, GUID, { read: true });
      const states = snapshot(app).states;
      const journal = new UserStateJournal(app, { pluginDir: PLUGIN_DIR });
      const checkpointByDevice = { [journal.deviceId]: 1 };

      await journal.dropCoveredRecords(checkpointByDevice, {
        states,
        checkpointByDevice,
      });
      expect(journalRecords(app)).toHaveLength(1);

      await journal.dropCoveredRecords(checkpointByDevice, {
        states: {},
        checkpointByDevice,
      });
      expect(journalRecords(app)).toEqual([]);
    });

    it("keeps an unsaved record that differs from the snapshot", async () => {
      const journal = new UserStateJournal(app, { pluginDir: PLUGIN_DIR });
      await journal.append([
        change(GUID, { starred: true }),
        change(GUID, { read: true }),
      ]);
      const checkpointByDevice = { [journal.deviceId]: 1 };

      await journal.dropCoveredRecords(checkpointByDevice, {
        states: {},
        checkpointByDevice,
      });

      expect(journalRecords(app).map((record) => record.seq)).toEqual([2]);
    });

    it("does not rewrite the journal while the playback position moves on", async () => {
      const progress = { position: 10, duration: 90, lastUpdated: 1 };
      const journal = new UserStateJournal(app, { pluginDir: PLUGIN_DIR });
      await journal.append([change(GUID, { playbackProgress: progress })]);
      const checkpointByDevice = { [journal.deviceId]: 1 };
      const rename = vi.spyOn(adapter(app), "rename");

      await journal.dropCoveredRecords(checkpointByDevice, {
        states: {
          "feed-1:guid-1": {
            playbackProgress: { ...progress, position: 12, lastUpdated: 2 },
          },
        },
        checkpointByDevice,
      });

      expect(rename).not.toHaveBeenCalled();
      expect(journalRecords(app)).toHaveLength(1);
    });
  });

  it("lets a device on 2.7.0 undo a saved mark every time", async () => {
    let { plugin } = await startPlugin();
    await changeAndSave(plugin, GUID, { read: true, starred: true });
    await plugin.saveSettings();

    for (let round = 0; round < 3; round += 1) {
      // 2.7.0 writes version 3 without any checkpoint.
      await adapter(app).write(
        USER_STATE_PATH,
        JSON.stringify({
          version: 3,
          states: {
            "feed-1:guid-1": { read: false, starred: false, saved: false },
          },
        }),
      );
      ({ plugin } = await startPlugin());
      expect(plugin.settings.feeds[0].items[0]).toMatchObject({
        read: false,
        starred: false,
      });
    }
  });

  it("still applies a change that was not saved yet over a 2.7.0 file", async () => {
    const { plugin } = await startPlugin();
    await changeAndSave(plugin, GUID, { read: true });
    await plugin.saveSettings();
    await (
      plugin as unknown as PluginSeams
    ).settingsStore.recordArticleStateChanges([
      change(SECOND_GUID, { starred: true }),
    ]);
    await adapter(app).write(
      USER_STATE_PATH,
      JSON.stringify({ version: 3, states: {} }),
    );

    const { plugin: restarted } = await startPlugin();

    expect(restarted.settings.feeds[0].items[1].starred).toBe(true);
  });

  it("does not rewrite the journal for every replaced record", async () => {
    const journal = new UserStateJournal(app, { pluginDir: PLUGIN_DIR });
    await journal.append([
      change(GUID, { read: true }),
      change(GUID, { read: false }),
    ]);
    const rename = vi.spyOn(adapter(app), "rename");

    await journal.dropCoveredRecords({ [journal.deviceId]: 2 });

    expect(rename).not.toHaveBeenCalled();
    expect(journalRecords(app)).toHaveLength(2);
  });
});

describe("kept journal records and a switch back to Shard storage v2 (#2191)", () => {
  const KEEP = { name: "Keep", color: "#ffffff" };

  /** Leaves v2 with one kept record per article, then changes one article in legacy mode. */
  async function legacyPluginWithKeptRecords(): Promise<RssDashboardPlugin> {
    await adapter(app).write(
      USER_STATE_PATH,
      JSON.stringify({
        version: 5,
        states: {
          [`feed-1:${GUID}`]: { starred: true, tags: [KEEP] },
          [`feed-1:${SECOND_GUID}`]: { starred: true, tags: [KEEP] },
        },
      }),
    );
    const { plugin } = await startPlugin();
    for (const guid of [GUID, SECOND_GUID]) {
      await changeArticle(plugin, guid, { read: true });
    }
    expect(journalRecords(app)).toHaveLength(2);
    await plugin.revertToLegacyJsonStorageWithOptions({
      deleteShardFolder: false,
    });

    const { plugin: legacy } = await startPlugin({
      storageMode: "legacy-json",
      feeds: structuredClone(plugin.settings.feeds),
    });
    await changeArticle(legacy, SECOND_GUID, { read: false });
    return legacy;
  }

  async function changeArticle(
    plugin: RssDashboardPlugin,
    guid: string,
    changes: Partial<FeedItem>,
  ): Promise<void> {
    const target = plugin.settings.feeds[0].items.find(
      (entry) => entry.guid === guid,
    );
    Object.assign(target ?? {}, changes);
    await plugin.queueArticleStateSave([{ feedUrl: FEED_URL, guid, changes }]);
    await plugin.flushPendingWrites();
  }

  function expectLegacyStateKept(plugin: RssDashboardPlugin): void {
    expect(
      plugin.settings.feeds[0].items.map(({ guid, read, starred, tags }) => ({
        guid,
        read,
        starred,
        tags: tags?.map((tag) => tag.name),
      })),
    ).toEqual([
      { guid: GUID, read: true, starred: true, tags: ["Keep"] },
      { guid: SECOND_GUID, read: false, starred: true, tags: ["Keep"] },
    ]);
  }

  it("keeps article state when the leftover user-state.json was deleted", async () => {
    const plugin = await legacyPluginWithKeptRecords();
    adapterFiles(app).delete(USER_STATE_PATH);

    await plugin.migrateToVaultShardsV2();

    expectLegacyStateKept(plugin);
    expect(snapshot(app).states[`feed-1:${GUID}`]).toMatchObject({
      read: true,
      starred: true,
    });
  });

  it("keeps article state when the switch uses another folder", async () => {
    const plugin = await legacyPluginWithKeptRecords();
    plugin.settings.storageFolder = "news/feeds";

    await plugin.migrateToVaultShardsV2();

    expectLegacyStateKept(plugin);
  });

  it.each(["overwriting", "replacing"] as const)(
    "keeps article state when a preferences import (%s) switches the storage mode",
    async (kind) => {
      const plugin = await legacyPluginWithKeptRecords();
      adapterFiles(app).delete(USER_STATE_PATH);
      // data.json reads back as last saved, as on a device.
      const saved = vi.mocked(plugin.saveData).mock.lastCall?.[0];
      plugin.loadData = vi.fn().mockResolvedValue(structuredClone(saved));

      const { settingsImportApplier } = plugin as unknown as {
        settingsImportApplier: SettingsImportApplier;
      };
      await settingsImportApplier.applyUserPreferencesImport(
        { storageMode: "vault-shards-v2" },
        kind,
      );

      expect(plugin.settings.storageMode).toBe("vault-shards-v2");
      expectLegacyStateKept(plugin);
    },
  );

  it("keeps a user-state.json that syncs in during the switch", async () => {
    const plugin = await legacyPluginWithKeptRecords();
    plugin.settings.storageFolder = "news/feeds";
    const write = adapter(app).write.bind(adapter(app));
    vi.spyOn(adapter(app), "write").mockImplementation(
      async (path, content) => {
        await write(path, content);
        if (path.startsWith("news/feeds/")) {
          await write(
            "news/user-state.json",
            JSON.stringify({
              version: 5,
              states: { [`feed-1:${GUID}`]: { read: false, saved: true } },
            }),
          );
        }
      },
    );

    await plugin.migrateToVaultShardsV2();

    expect(plugin.settings.feeds[0].items[0].saved).toBe(true);
  });

  it("keeps article state when a settings bundle switches the storage mode", async () => {
    const plugin = await legacyPluginWithKeptRecords();
    const repository = new FeedStorageRepository(app);
    repository.configureDeviceLocalJournal({
      pluginDir: PLUGIN_DIR,
      isPersistenceSuppressed: () => false,
      getStorageMode: () => plugin.settings.storageMode,
    });
    const bundle = repository.buildSettingsBundle({
      ...plugin.settings,
      storageMode: "vault-shards-v2",
      storageFolder: "news/feeds",
      metadataStorageMode: "vault-location",
      metadataStorageFolder: "news",
    });

    await repository.importSettingsBundle(
      bundle,
      plugin.settings,
      vi.fn<(data: unknown) => Promise<void>>().mockResolvedValue(undefined),
    );

    expect(plugin.settings.storageMode).toBe("vault-shards-v2");
    expectLegacyStateKept(plugin);
  });
});
