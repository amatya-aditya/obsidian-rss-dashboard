/**
 * @vitest-environment jsdom
 * Two devices that share a vault folder through a file sync, one of which
 * deletes what the other just changed (#2239). Every shared file is copied
 * whole, as Obsidian Sync does, until neither device writes any more.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App, type PluginManifest } from "obsidian";
import RssDashboardPlugin from "../../../main";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type Folder,
  type RssDashboardSettings,
} from "../../../src/types/types";
import { seedCompleteV2Storage } from "./seed-complete-v2-storage";

// Without the shared record of deleted feeds (#2259), as between devices on
// versions from before it. A test turns it on to run with the record.
const record = vi.hoisted(() => ({ isOn: false }));
vi.mock(import("../../../src/services/feed-removals"), async (original) => {
  const module = await original();
  return {
    ...module,
    recordFeedRemovals: (...args) => {
      if (record.isOn) module.recordFeedRemovals(...args);
    },
  };
});

const WITH_AND_WITHOUT = [
  { isOn: false, name: "without the record" },
  { isOn: true, name: "with the record" },
];

const FOLDER = "Sync/rss";
const SHARDS = `${FOLDER}/feeds`;
const SETTLE_MS = 5000;
const MAX_ROUNDS = 12;

interface Device {
  plugin: RssDashboardPlugin;
  files: Map<string, string>;
  /** The shared files as the last sync left them on this device. */
  synced: Map<string, string>;
  reload(path: string): void;
}

function feed(id: string): Feed {
  const url = `https://${id}.test/feed.xml`;
  return {
    feedId: id,
    title: id,
    url,
    folder: "",
    lastUpdated: 1,
    items: [
      {
        guid: `guid-${id}`,
        title: id,
        link: `https://${id}.test/1`,
        description: "",
        pubDate: "2026-01-01T00:00:00.000Z",
        read: false,
        starred: false,
        tags: [],
        feedTitle: id,
        feedUrl: url,
        coverImage: "",
      },
    ],
  };
}

function folder(name: string): Folder {
  return { name, subfolders: [], createdAt: 1, modifiedAt: 1 };
}

async function startDevice(shared?: Map<string, string>): Promise<Device> {
  const app = App.createMock();
  const files = (app.vault as unknown as { filesOnDisk: Map<string, string> })
    .filesOnDisk;
  const seed: RssDashboardSettings = {
    ...structuredClone(DEFAULT_SETTINGS),
    storageMode: "vault-shards-v2",
    storageFolder: SHARDS,
    metadataStorageMode: "vault-location",
    metadataStorageFolder: FOLDER,
    startupRefreshDelaySeconds: 3600,
    feeds: [feed("feed-x"), feed("feed-y")],
    folders: [folder("News")],
  };
  if (shared) {
    for (const [path, content] of shared) files.set(path, content);
  } else {
    seedCompleteV2Storage(app, seed);
    const feeds = seed.feeds.map((entry) => ({ ...entry, items: undefined }));
    files.set(`${FOLDER}/data.json`, JSON.stringify({ ...seed, feeds }));
  }
  const plugin = new RssDashboardPlugin(app, {
    id: "rss-dashboard",
    name: "RSS Dashboard",
    version: "2.7.0",
    minAppVersion: "1.8.7",
    author: "test",
    description: "test",
    dir: "plugins/rss-dashboard",
  } as PluginManifest);
  let pointer: unknown = {
    metadataStorageMode: "vault-location",
    metadataStorageFolder: FOLDER,
  };
  plugin.loadData = vi.fn(async () => structuredClone(pointer));
  plugin.saveData = vi.fn(async (data: unknown) => {
    pointer = structuredClone(data);
  });
  vi.spyOn(plugin, "refreshDashboardViews").mockResolvedValue(undefined);
  await plugin.loadSettings();
  const store = (
    plugin as unknown as {
      settingsStore: { scheduleMetadataReload(path: string): void };
    }
  ).settingsStore;
  return {
    plugin,
    files,
    synced: sharedFiles(files),
    reload: (path) => store.scheduleMetadataReload(path),
  };
}

function sharedFiles(files: Map<string, string>): Map<string, string> {
  return new Map([...files].filter(([path]) => path.startsWith(`${FOLDER}/`)));
}

/** Copies what changed on one device since the last sync; returns how much. */
async function syncFiles(from: Device, to: Device): Promise<number> {
  const now = sharedFiles(from.files);
  const changed = [...new Set([...now.keys(), ...from.synced.keys()])].filter(
    (path) => now.get(path) !== from.synced.get(path),
  );
  for (const path of changed) {
    const content = now.get(path);
    if (content === undefined) to.files.delete(path);
    else to.files.set(path, content);
    to.reload(path);
  }
  from.synced = now;
  to.synced = sharedFiles(to.files);
  await vi.advanceTimersByTimeAsync(SETTLE_MS);
  return changed.length;
}

/** Syncs both ways until neither device writes; false when that never ends. */
async function syncUntilQuiet(a: Device, b: Device): Promise<boolean> {
  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const sent = await syncFiles(a, b);
    if (sent + (await syncFiles(b, a)) === 0) return true;
  }
  return false;
}

function feedState({ plugin }: Device): string[] {
  return plugin.settings.feeds.map(
    (entry) => `${entry.title}:${entry.items.length}`,
  );
}

function folderNames({ plugin }: Device): string[] {
  return plugin.settings.folders.map((entry) => entry.name);
}

describe("two devices after one deletes what the other changed (#2239)", () => {
  let a: Device;
  let b: Device;

  beforeEach(async () => {
    record.isOn = false;
    vi.spyOn(console, "debug").mockImplementation(() => undefined);
    a = await startDevice();
    b = await startDevice(sharedFiles(a.files));
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function deleteFeedOnA(id: string): Promise<void> {
    a.plugin.settings.feeds = a.plugin.settings.feeds.filter(
      (entry) => entry.feedId !== id,
    );
    await a.plugin.saveSettings();
  }

  it("agrees on a feed that the other device renamed, with its articles", async () => {
    b.plugin.settings.feeds[1].title = "Renamed";
    await b.plugin.saveSettings();
    await syncFiles(b, a);
    await deleteFeedOnA("feed-y");

    expect(await syncUntilQuiet(a, b)).toBe(true);

    expect(feedState(b)).toEqual(["feed-x:1", "Renamed:1"]);
    expect(feedState(a)).toEqual(feedState(b));
    expect(a.plugin.stagedArrivalRecoveryIssues).toEqual([]);

    // Any later save here tells the other device that this one has the feed.
    a.plugin.settings.refreshInterval += 5;
    await a.plugin.saveSettings();
    await syncUntilQuiet(a, b);
    await deleteFeedOnA("feed-y");
    expect(await syncUntilQuiet(a, b)).toBe(true);
    expect(feedState(a)).toEqual(["feed-x:1"]);
    expect(feedState(b)).toEqual(["feed-x:1"]);
  });

  it.each(WITH_AND_WITHOUT)(
    // With the record of deletes the folder stays deleted (#2290).
    "agrees on a folder that the other device added, $name",
    async ({ isOn }) => {
      record.isOn = isOn;
      b.plugin.settings.folders.push(folder("Added"));
      await b.plugin.saveSettings();
      await syncFiles(b, a);
      a.plugin.settings.folders = a.plugin.settings.folders.filter(
        (entry) => entry.name !== "Added",
      );
      await a.plugin.saveSettings();

      expect(await syncUntilQuiet(a, b)).toBe(true);

      expect(folderNames(b)).toEqual(isOn ? ["News"] : ["News", "Added"]);
      expect(folderNames(a)).toEqual(folderNames(b));
    },
  );

  it.each(WITH_AND_WITHOUT)(
    "still deletes a feed that the other device did not change, $name",
    async ({ isOn }) => {
      record.isOn = isOn;
      a.plugin.settings.refreshInterval += 5;
      await a.plugin.saveSettings();
      await syncUntilQuiet(a, b);
      await deleteFeedOnA("feed-y");

      expect(await syncUntilQuiet(a, b)).toBe(true);

      expect(feedState(a)).toEqual(["feed-x:1"]);
      expect(feedState(b)).toEqual(["feed-x:1"]);
    },
  );
});
