/**
 * A save never writes an older article list over a synced one it has not
 * loaded (#2228). A synced shard fires `modify` and the watcher reloads after a
 * 1.5 s debounce; renaming the feed inside that window rewrites every article's
 * feed title, so the save writes the shard. These tests drive the plugin facade
 * through a mocked vault adapter and assert what is on disk and in memory.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App, type PluginManifest } from "obsidian";
import RssDashboardPlugin from "../../../main";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type FeedItem,
  type RssDashboardSettings,
} from "../../../src/types/types";

// The default folder: the watcher matches it in plugin-default mode.
const METADATA_FOLDER = ".rss-dashboard-data";
const SHARD_FOLDER = `${METADATA_FOLDER}/feeds`;
const SHARD_PATH = `${SHARD_FOLDER}/feed-1.json`;
const USER_STATE_PATH = `${METADATA_FOLDER}/user-state.json`;
const FEED_URL = "https://example.com/feed.xml";
const GUID_A = "guid-a";
const GUID_B = "guid-b";
const RELOAD_DEBOUNCE_MS = 1_500;

interface VaultAdapterStub {
  read(path: string): Promise<string>;
  write(path: string, content: string): Promise<void>;
  rename(oldPath: string, newPath: string): Promise<void>;
  mkdir(path: string): Promise<void>;
}

interface StoreSeams {
  registerVaultMetadataChangeListeners(
    registerEvent: (ref: unknown) => void,
  ): void;
}

function item(guid: string): FeedItem {
  return {
    title: guid,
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
  const base = JSON.parse(
    JSON.stringify(DEFAULT_SETTINGS),
  ) as RssDashboardSettings;
  const feed: Feed = {
    title: "Example Feed",
    url: FEED_URL,
    folder: "",
    lastUpdated: 0,
    feedId: "feed-1",
    items: [item(GUID_A), item(GUID_B)],
  };
  base.storageMode = "vault-shards-v2";
  base.storageFolder = SHARD_FOLDER;
  base.metadataStorageMode = "plugin-default";
  base.metadataStorageFolder = METADATA_FOLDER;
  base.startupRefreshDelaySeconds = 3600;
  base.feeds = [feed];
  return base;
}

function adapter(app: App): VaultAdapterStub {
  return app.vault.adapter as unknown as VaultAdapterStub;
}

let app: App;
let modifyHandler: ((file: { path: string }) => void) | undefined;

beforeEach(() => {
  vi.restoreAllMocks();
  modifyHandler = undefined;
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function startPlugin(): Promise<RssDashboardPlugin> {
  app = App.createMock();
  await adapter(app).mkdir(SHARD_FOLDER);
  await adapter(app).write(
    SHARD_PATH,
    JSON.stringify({
      version: 1,
      feedId: "feed-1",
      feedUrl: FEED_URL,
      updatedAt: 0,
      items: [item(GUID_A), item(GUID_B)],
    }),
  );
  await adapter(app).write(
    USER_STATE_PATH,
    JSON.stringify({ version: 3, states: {} }),
  );
  const plugin = new RssDashboardPlugin(app, {
    id: "rss-dashboard",
    name: "RSS Dashboard",
    version: "2.7.0",
    minAppVersion: "1.8.7",
    author: "test",
    description: "test",
    dir: "plugins/rss-dashboard",
  } as PluginManifest);
  plugin.loadData = vi.fn().mockResolvedValue(structuredClone(settings()));
  plugin.saveData = vi.fn().mockResolvedValue(undefined);
  vi.spyOn(console, "debug").mockImplementation(() => undefined);
  await plugin.loadSettings();
  // Capture the watcher's modify handler the way onload() registers it.
  (app.vault as unknown as { on: unknown }).on = (
    event: string,
    callback: (file: { path: string }) => void,
  ) => {
    if (event === "modify") modifyHandler = callback;
    return {};
  };
  (
    plugin as unknown as { settingsStore: StoreSeams }
  ).settingsStore.registerVaultMetadataChangeListeners(() => undefined);
  return plugin;
}

/** Another device's copy of the shard arriving through sync. */
async function syncInShard(items: FeedItem[]): Promise<void> {
  await adapter(app).write(
    SHARD_PATH,
    JSON.stringify({
      version: 1,
      feedId: "feed-1",
      feedUrl: FEED_URL,
      updatedAt: 1,
      items,
    }),
  );
  modifyHandler?.({ path: SHARD_PATH });
}

async function shardOnDisk(): Promise<FeedItem[]> {
  return (
    JSON.parse(await adapter(app).read(SHARD_PATH)) as { items: FeedItem[] }
  ).items;
}

function guids(items: readonly FeedItem[]): string[] {
  return items.map((entry) => entry.guid).sort();
}

async function rename(plugin: RssDashboardPlugin): Promise<void> {
  await plugin.editFeed(plugin.settings.feeds[0], "Renamed", FEED_URL, "");
}

describe("save against an unseen synced shard change (#2228)", () => {
  it.each([0, 600, 1_400])(
    "keeps synced articles when the feed is renamed %i ms after they arrive",
    async (delay) => {
      const plugin = await startPlugin();
      vi.useFakeTimers();

      await syncInShard([item("guid-new"), item(GUID_A), item(GUID_B)]);
      await vi.advanceTimersByTimeAsync(delay);
      await rename(plugin);

      const all = [GUID_A, GUID_B, "guid-new"];
      expect(guids(await shardOnDisk())).toEqual(all);
      expect(guids(plugin.settings.feeds[0].items)).toEqual(all);
      expect(
        (await shardOnDisk()).every((entry) => entry.feedTitle === "Renamed"),
      ).toBe(true);

      await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS * 2);
      expect(plugin.settings.feeds[0].title).toBe("Renamed");
      expect(guids(plugin.settings.feeds[0].items)).toEqual(all);
    },
  );

  it("shows the synced star of an article that the save loads", async () => {
    const plugin = await startPlugin();
    vi.useFakeTimers();
    await adapter(app).write(
      USER_STATE_PATH,
      JSON.stringify({
        version: 3,
        states: { "feed-1:guid-new": { starred: true } },
      }),
    );
    await syncInShard([item("guid-new"), item(GUID_A), item(GUID_B)]);
    await rename(plugin);

    const added = plugin.settings.feeds[0].items.find(
      (entry) => entry.guid === "guid-new",
    );
    expect(added?.starred).toBe(true);
    expect(await adapter(app).read(USER_STATE_PATH)).toContain(
      '"starred": true',
    );
  });

  it("keeps articles each device added and drops the ones either removed", async () => {
    const plugin = await startPlugin();
    vi.useFakeTimers();
    // This device removed A and refreshed in a new article; the other device
    // removed B and refreshed in a different one.
    const feed = plugin.settings.feeds[0];
    feed.items = [
      item("guid-here"),
      ...feed.items.filter((i) => i.guid !== GUID_A),
    ];
    await syncInShard([item("guid-there"), item(GUID_A)]);
    await rename(plugin);

    expect(guids(await shardOnDisk())).toEqual(["guid-here", "guid-there"]);
  });

  it("takes a synced article edit this device did not make", async () => {
    const plugin = await startPlugin();
    vi.useFakeTimers();
    await syncInShard([
      { ...item(GUID_A), description: "corrected" },
      item(GUID_B),
    ]);
    await rename(plugin);

    const edited = (await shardOnDisk()).find((i) => i.guid === GUID_A);
    expect(edited?.description).toBe("corrected");
    expect(edited?.feedTitle).toBe("Renamed");
  });

  it("writes its own articles over a synced file that is not a shard", async () => {
    const plugin = await startPlugin();
    vi.useFakeTimers();
    await adapter(app).write(SHARD_PATH, "{ broken");
    await rename(plugin);

    expect(guids(await shardOnDisk())).toEqual([GUID_A, GUID_B]);
  });
});
