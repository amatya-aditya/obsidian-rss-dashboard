/**
 * An edit made while synced files load is kept (#2227). A reload replaces the
 * settings object and suppresses saves while it runs, so an edit to the replaced
 * object was dropped and one to the loaded object was never written. These tests
 * hold the reload open at a chosen step, edit through the plugin facade, and
 * assert what is in memory and on disk once it finishes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App, type PluginManifest } from "obsidian";
import RssDashboardPlugin from "../../../main";
import { EditFeedModal } from "../../../src/modals/feed-manager/edit-feed-modal";
import { TagApplicationConfirmModal } from "../../../src/modals/feed-manager/tag-application-confirm-modal";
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
    items: [],
  };
  base.storageMode = "vault-shards-v2";
  base.storageFolder = SHARD_FOLDER;
  base.metadataStorageMode = "plugin-default";
  base.metadataStorageFolder = METADATA_FOLDER;
  base.startupRefreshDelaySeconds = 3600;
  const other: Feed = {
    ...feed,
    title: "Other Feed",
    url: "https://example.com/other.xml",
    feedId: "feed-2",
  };
  base.feeds = [feed, other];
  return base;
}

function adapter(app: App): VaultAdapterStub {
  return app.vault.adapter as unknown as VaultAdapterStub;
}

let app: App;
/** The plugin's own `data.json`. */
let dataFile: RssDashboardSettings;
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
  await adapter(app).write(
    `${SHARD_FOLDER}/feed-2.json`,
    JSON.stringify({
      version: 1,
      feedId: "feed-2",
      feedUrl: "https://example.com/other.xml",
      updatedAt: 0,
      items: [item("guid-other")],
    }),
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
  dataFile = settings();
  plugin.loadData = vi
    .fn()
    .mockImplementation(() => Promise.resolve(structuredClone(dataFile)));
  plugin.saveData = vi.fn().mockImplementation((data) => {
    dataFile = structuredClone(data as RssDashboardSettings);
    return Promise.resolve();
  });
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

/** Another device's copy of the first feed's shard arriving through sync. */
async function syncInArticle(guid = "guid-new"): Promise<void> {
  await adapter(app).write(
    SHARD_PATH,
    JSON.stringify({
      version: 1,
      feedId: "feed-1",
      feedUrl: FEED_URL,
      updatedAt: 1,
      items: [item(guid), item(GUID_A), item(GUID_B)],
    }),
  );
  modifyHandler?.({ path: SHARD_PATH });
}

/** `data.json` as another device holds it, before the edits made here. */
async function syncedCopy(
  plugin: RssDashboardPlugin,
): Promise<RssDashboardSettings> {
  // A first real save gives the file the form another device would send.
  plugin.settings.refreshInterval += 5;
  await plugin.saveSettings();
  return structuredClone(dataFile);
}

async function deliverSettings(
  plugin: RssDashboardPlugin,
  file: RssDashboardSettings,
): Promise<void> {
  dataFile = structuredClone(file);
  await plugin.onExternalSettingsChange();
}

/** A feed another device added, as `data.json` lists it. */
function syncedFeed(feedId: string): Feed {
  return {
    title: feedId,
    url: `https://example.com/${feedId}.xml`,
    folder: "",
    lastUpdated: 0,
    feedId,
    items: [],
  };
}

async function syncInShard(feedId: string): Promise<void> {
  const path = `${SHARD_FOLDER}/${feedId}.json`;
  await adapter(app).write(
    path,
    JSON.stringify({
      version: 1,
      feedId,
      feedUrl: `https://example.com/${feedId}.xml`,
      updatedAt: 1,
      items: [item(`guid-${feedId}`)],
    }),
  );
  modifyHandler?.({ path });
}

interface Hold {
  reached: () => boolean;
  release: () => void;
}

/** Holds the reload open at its read of `data.json`, before it replaces the settings. */
function holdBeforeReplacing(plugin: RssDashboardPlugin): Hold {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  let held = false;
  const load = plugin.loadData.bind(plugin);
  plugin.loadData = async () => {
    const data: unknown = await load();
    held = true;
    await gate;
    return data;
  };
  return { reached: () => held, release: () => release() };
}

/** Holds the reload open at its last shard read, after it replaced the settings. */
function holdAfterReplacing(): Hold {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  let held = false;
  const read = adapter(app).read.bind(adapter(app));
  vi.spyOn(adapter(app), "read").mockImplementation(async (path) => {
    if (path.endsWith("/feed-2.json") && !held) {
      held = true;
      await gate;
    }
    return read(path);
  });
  return { reached: () => held, release: () => release() };
}

const HOLDS: [string, (plugin: RssDashboardPlugin) => Hold][] = [
  ["before the load replaces the settings", holdBeforeReplacing],
  ["after the load replaced the settings", holdAfterReplacing],
];

function feedById(plugin: RssDashboardPlugin, feedId: string): Feed {
  const found = plugin.settings.feeds.find((entry) => entry.feedId === feedId);
  if (!found) throw new Error(`missing ${feedId}`);
  return found;
}

function guids(feed: Feed): string[] {
  return feed.items.map((entry) => entry.guid).sort();
}

function titlesOnDisk(): string[] {
  return dataFile.feeds.map((feed) => feed.title);
}

async function renameOther(plugin: RssDashboardPlugin): Promise<void> {
  const other = feedById(plugin, "feed-2");
  await plugin.editFeed(other, "Renamed", other.url, "");
}

async function addFeed(plugin: RssDashboardPlugin): Promise<void> {
  plugin.settings.feeds.push({
    title: "Added",
    url: "https://example.com/added.xml",
    folder: "",
    lastUpdated: 0,
    feedId: "feed-3",
    items: [{ ...item("guid-added"), feedTitle: "Added" }],
  });
  await plugin.saveSettings();
}

describe("edits made while synced files load (#2227)", () => {
  describe.each(HOLDS)("%s", (_name, hold) => {
    it("keeps a rename and saves it", async () => {
      const plugin = await startPlugin();
      vi.useFakeTimers();
      const load = hold(plugin);
      await syncInArticle();
      await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS);
      expect(load.reached()).toBe(true);

      await renameOther(plugin);
      load.release();
      await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS * 2);

      expect(feedById(plugin, "feed-2").title).toBe("Renamed");
      expect(feedById(plugin, "feed-2").items[0].feedTitle).toBe("Renamed");
      expect(titlesOnDisk()).toEqual(["Example Feed", "Renamed"]);
      // The load itself still did its work.
      expect(guids(feedById(plugin, "feed-1"))).toContain("guid-new");
    });

    it("keeps an added feed with its articles and saves both", async () => {
      const plugin = await startPlugin();
      vi.useFakeTimers();
      const load = hold(plugin);
      await syncInArticle();
      await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS);
      expect(load.reached()).toBe(true);

      await addFeed(plugin);
      load.release();
      await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS * 2);

      expect(guids(feedById(plugin, "feed-3"))).toEqual(["guid-added"]);
      expect(titlesOnDisk()).toContain("Added");
      expect(await adapter(app).read(`${SHARD_FOLDER}/feed-3.json`)).toContain(
        "guid-added",
      );
    });

    it("keeps an edit when another device's data.json is what loads", async () => {
      const plugin = await startPlugin();
      vi.useFakeTimers();
      // A first real save gives the file the form another device would send.
      plugin.settings.refreshInterval += 5;
      await plugin.saveSettings();
      const delivered = structuredClone(dataFile);
      delivered.feeds[0].title = "Renamed elsewhere";
      dataFile = delivered;
      await plugin.onExternalSettingsChange();
      const load = hold(plugin);
      await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS);
      expect(load.reached()).toBe(true);

      await renameOther(plugin);
      load.release();
      await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS * 2);

      const both = ["Renamed elsewhere", "Renamed"];
      expect(plugin.settings.feeds.map((feed) => feed.title)).toEqual(both);
      expect(titlesOnDisk()).toEqual(both);
    });

    it("keeps an added feed with its articles when another device's data.json loads", async () => {
      const plugin = await startPlugin();
      vi.useFakeTimers();
      // A first real save gives the file the form another device would send.
      plugin.settings.refreshInterval += 5;
      await plugin.saveSettings();
      const delivered = structuredClone(dataFile);
      delivered.feeds[0].title = "Renamed elsewhere";
      dataFile = delivered;
      await plugin.onExternalSettingsChange();
      const load = hold(plugin);
      await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS);
      expect(load.reached()).toBe(true);

      await addFeed(plugin);
      load.release();
      await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS * 2);

      expect(guids(feedById(plugin, "feed-3"))).toEqual(["guid-added"]);
      expect(titlesOnDisk()).toContain("Added");
      expect(await adapter(app).read(`${SHARD_FOLDER}/feed-3.json`)).toContain(
        "guid-added",
      );
    });

    it("keeps a changed setting and a deleted feed", async () => {
      const plugin = await startPlugin();
      vi.useFakeTimers();
      const load = hold(plugin);
      await syncInArticle();
      await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS);
      expect(load.reached()).toBe(true);

      const interval = plugin.settings.refreshInterval + 5;
      plugin.settings.refreshInterval = interval;
      plugin.settings.feeds = plugin.settings.feeds.filter(
        (feed) => feed.feedId !== "feed-2",
      );
      await plugin.saveSettings();
      load.release();
      await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS * 2);

      expect(plugin.settings.refreshInterval).toBe(interval);
      expect(dataFile.refreshInterval).toBe(interval);
      expect(plugin.settings.feeds.map((feed) => feed.feedId)).toEqual([
        "feed-1",
      ]);
      expect(titlesOnDisk()).toEqual(["Example Feed"]);
    });
  });

  it("keeps an added feed when more synced files arrive during the load", async () => {
    const plugin = await startPlugin();
    vi.useFakeTimers();
    const load = holdAfterReplacing();
    await syncInArticle();
    await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS);
    expect(load.reached()).toBe(true);

    await addFeed(plugin);
    modifyHandler?.({ path: USER_STATE_PATH });
    load.release();
    await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS * 3);

    expect(guids(feedById(plugin, "feed-3"))).toEqual(["guid-added"]);
    expect(titlesOnDisk()).toContain("Added");
    expect(await adapter(app).read(`${SHARD_FOLDER}/feed-3.json`)).toContain(
      "guid-added",
    );
  });

  it("keeps edits when a second reload waits for the one that is running", async () => {
    const plugin = await startPlugin();
    vi.useFakeTimers();
    // A first real save gives the file the form another device would send.
    plugin.settings.refreshInterval += 5;
    await plugin.saveSettings();
    const delivered = structuredClone(dataFile);
    delivered.feeds[0].title = "Renamed elsewhere";
    dataFile = delivered;
    await plugin.onExternalSettingsChange();
    const load = holdBeforeReplacing(plugin);
    await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS);
    expect(load.reached()).toBe(true);

    await renameOther(plugin);
    await addFeed(plugin);
    // The shard's own reload is due while the first one still runs.
    await syncInArticle();
    await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS * 2);
    load.release();
    await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS * 2);

    const all = ["Renamed elsewhere", "Renamed", "Added"];
    expect(plugin.settings.feeds.map((feed) => feed.title)).toEqual(all);
    expect(titlesOnDisk()).toEqual(all);
    expect(guids(feedById(plugin, "feed-3"))).toEqual(["guid-added"]);
    expect(guids(feedById(plugin, "feed-1"))).toContain("guid-new");
  });

  it("applies an edit begun on a feed that a reload has since replaced", async () => {
    const plugin = await startPlugin();
    vi.useFakeTimers();
    // What an open Edit feed window holds while the files arrive.
    const opened = feedById(plugin, "feed-2");
    await syncInArticle();
    await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS * 2);
    expect(feedById(plugin, "feed-2")).not.toBe(opened);

    await plugin.editFeed(opened, "Renamed", opened.url, "");

    expect(feedById(plugin, "feed-2").title).toBe("Renamed");
    expect(feedById(plugin, "feed-2").items[0].feedTitle).toBe("Renamed");
    expect(titlesOnDisk()).toEqual(["Example Feed", "Renamed"]);
  });

  it("keeps every edit when two more reloads wait for the one that is running", async () => {
    const plugin = await startPlugin();
    vi.useFakeTimers();
    const synced = await syncedCopy(plugin);
    await renameOther(plugin);
    const load = holdAfterReplacing();
    await syncInArticle();
    await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS);
    expect(load.reached()).toBe(true);

    // The other device's file, sent before it had the rename made here.
    synced.feeds[0].title = "Renamed elsewhere";
    await deliverSettings(plugin, synced);
    await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS);
    await syncInArticle("guid-later");
    await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS);
    load.release();
    await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS * 2);

    const both = ["Renamed elsewhere", "Renamed"];
    expect(plugin.settings.feeds.map((feed) => feed.title)).toEqual(both);
    expect(titlesOnDisk()).toEqual(both);
  });

  describe("while a synced feed still waits for its articles", () => {
    /** Delivers a feed whose shard has not arrived yet. */
    async function deliverFeedWithoutShard(): Promise<{
      plugin: RssDashboardPlugin;
      synced: RssDashboardSettings;
    }> {
      const plugin = await startPlugin();
      vi.useFakeTimers();
      const synced = await syncedCopy(plugin);
      await renameOther(plugin);
      synced.feeds.push(syncedFeed("feed-y"));
      await deliverSettings(plugin, synced);
      await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS * 2);
      expect(plugin.settings.feeds.map((feed) => feed.title)).toEqual([
        "Example Feed",
        "Renamed",
        "feed-y",
      ]);
      expect(titlesOnDisk()).toContain("Renamed");
      return { plugin, synced };
    }

    it("keeps what a second synced file adds and renames", async () => {
      const { plugin, synced } = await deliverFeedWithoutShard();

      synced.feeds[0].title = "Renamed elsewhere";
      synced.feeds.push(syncedFeed("feed-z"));
      await deliverSettings(plugin, synced);
      await syncInShard("feed-y");
      await syncInShard("feed-z");
      await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS * 3);

      const all = ["Renamed elsewhere", "Renamed", "feed-y", "feed-z"];
      expect(plugin.settings.feeds.map((feed) => feed.title)).toEqual(all);
      expect(titlesOnDisk()).toEqual(all);
      expect(guids(feedById(plugin, "feed-z"))).toEqual(["guid-feed-z"]);
      expect(await adapter(app).read(`${SHARD_FOLDER}/feed-z.json`)).toContain(
        "guid-feed-z",
      );
    });

    it("keeps a rename when user-state.json is missing during a later load", async () => {
      const { plugin } = await deliverFeedWithoutShard();

      const userState = await adapter(app).read(USER_STATE_PATH);
      await app.vault.adapter.remove(USER_STATE_PATH);
      await syncInArticle();
      await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS * 2);
      await adapter(app).write(USER_STATE_PATH, userState);
      modifyHandler?.({ path: USER_STATE_PATH });
      await syncInShard("feed-y");
      await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS * 3);

      const all = ["Example Feed", "Renamed", "feed-y"];
      expect(plugin.settings.feeds.map((feed) => feed.title)).toEqual(all);
      expect(titlesOnDisk()).toEqual(all);
    });

    it("keeps the later of two renames", async () => {
      const { plugin } = await deliverFeedWithoutShard();

      const other = feedById(plugin, "feed-2");
      await plugin.editFeed(other, "Renamed again", other.url, "");
      await syncInShard("feed-y");
      await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS * 3);

      const all = ["Example Feed", "Renamed again", "feed-y"];
      expect(plugin.settings.feeds.map((feed) => feed.title)).toEqual(all);
      expect(titlesOnDisk()).toEqual(all);
    });

    it("keeps a feed deleted that was renamed before", async () => {
      const { plugin } = await deliverFeedWithoutShard();

      plugin.settings.feeds = plugin.settings.feeds.filter(
        (feed) => feed.feedId !== "feed-2",
      );
      await plugin.saveSettings();
      await syncInShard("feed-y");
      await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS * 3);

      const all = ["Example Feed", "feed-y"];
      expect(plugin.settings.feeds.map((feed) => feed.title)).toEqual(all);
      expect(titlesOnDisk()).toEqual(all);
    });
  });

  it("keeps every feed when the settings file was half synced at first", async () => {
    const plugin = await startPlugin();
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const synced = await syncedCopy(plugin);
    vi.mocked(plugin.loadData).mockRejectedValueOnce(
      new SyntaxError("Unexpected end of JSON input"),
    );
    await syncInArticle();
    await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS * 2);
    expect(plugin.settings.feeds).toEqual([]);

    synced.feeds[0].title = "Renamed elsewhere";
    await deliverSettings(plugin, synced);
    await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS * 2);

    const all = ["Renamed elsewhere", "Other Feed"];
    expect(plugin.settings.feeds.map((feed) => feed.title)).toEqual(all);
    expect(titlesOnDisk()).toEqual(all);
  });

  it("saves an edit made while user-state.json was missing with the next save", async () => {
    const plugin = await startPlugin();
    vi.useFakeTimers();
    await app.vault.adapter.remove(USER_STATE_PATH);
    const load = holdAfterReplacing();
    await syncInArticle();
    await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS);
    await renameOther(plugin);
    load.release();
    await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS * 2);

    expect(feedById(plugin, "feed-2").title).toBe("Renamed");
    expect(titlesOnDisk()).toEqual(["Example Feed", "Other Feed"]);
    expect(await app.vault.adapter.exists(USER_STATE_PATH)).toBe(false);

    await plugin.saveSettings();
    expect(titlesOnDisk()).toEqual(["Example Feed", "Renamed"]);
  });

  it("keeps the settings and the edit when saving it fails", async () => {
    const plugin = await startPlugin();
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const load = holdAfterReplacing();
    await syncInArticle();
    await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS);
    await renameOther(plugin);
    const save = vi
      .spyOn(plugin, "saveSettings")
      .mockRejectedValueOnce(new Error("shard could not be verified"));
    load.release();
    await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS * 2);
    expect(save).toHaveBeenCalled();
    save.mockRestore();

    expect(plugin.settings.feeds.map((feed) => feed.title)).toEqual([
      "Example Feed",
      "Renamed",
    ]);
    await plugin.saveSettings();
    expect(titlesOnDisk()).toEqual(["Example Feed", "Renamed"]);
  });

  it("saves an Edit feed window that was open while synced files loaded", async () => {
    const plugin = await startPlugin();
    const opened = feedById(plugin, "feed-2");
    const modal = new EditFeedModal(app, plugin, opened, () => undefined);
    modal.open();
    vi.useFakeTimers();
    await syncInArticle();
    await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS * 2);
    expect(feedById(plugin, "feed-2")).not.toBe(opened);

    (modal as unknown as { title: string }).title = "Renamed in the window";
    modal.contentEl
      .querySelector<HTMLButtonElement>(".rss-edit-feed-save-button")
      ?.click();
    await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS);

    expect(feedById(plugin, "feed-2").title).toBe("Renamed in the window");
    expect(titlesOnDisk()).toEqual(["Example Feed", "Renamed in the window"]);
  });

  it("keeps synced feed changes that an open Edit feed window did not touch (#2240)", async () => {
    const plugin = await startPlugin();
    vi.useFakeTimers();
    const synced = await syncedCopy(plugin);
    const modal = new EditFeedModal(
      app,
      plugin,
      feedById(plugin, "feed-2"),
      () => undefined,
    );
    modal.open();
    Object.assign(synced.feeds[1], {
      title: "Renamed elsewhere",
      folder: "News",
      scanInterval: 60,
      maxItemsLimit: 40,
    });
    await deliverSettings(plugin, synced);
    await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS * 2);

    Object.assign(modal, { refreshTimeoutSeconds: 90, maxItemsLimit: 70 });
    modal.contentEl
      .querySelector<HTMLButtonElement>(".rss-edit-feed-save-button")
      ?.click();
    await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS);

    expect(dataFile.feeds[1]).toMatchObject({
      title: "Renamed elsewhere",
      folder: "News",
      scanInterval: 60,
      maxItemsLimit: 70,
      refreshTimeoutSeconds: 90,
    });
  });

  it("lets a save that is still writing finish before it loads", async () => {
    const plugin = await startPlugin();
    vi.useFakeTimers();
    await syncInArticle();
    await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS - 10);

    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const write = adapter(app).write.bind(adapter(app));
    vi.spyOn(adapter(app), "write").mockImplementation(
      async (path, content) => {
        if (path.endsWith("/feed-2.json")) await gate;
        return write(path, content);
      },
    );
    const renamed = renameOther(plugin);
    await vi.advanceTimersByTimeAsync(100);
    release();
    await renamed;
    await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS * 2);

    expect(feedById(plugin, "feed-2").title).toBe("Renamed");
    expect(titlesOnDisk()).toEqual(["Example Feed", "Renamed"]);
    expect(guids(feedById(plugin, "feed-1"))).toContain("guid-new");
  });

  it("saves nothing when nothing was edited during the load", async () => {
    const plugin = await startPlugin();
    vi.useFakeTimers();
    const save = vi.spyOn(plugin, "saveSettings");
    await syncInArticle();
    await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS * 2);

    expect(guids(feedById(plugin, "feed-1"))).toContain("guid-new");
    expect(save).not.toHaveBeenCalled();
  });
});

describe("an Edit feed window that stays open while files sync (#2240)", () => {
  beforeEach(() => {
    vi.spyOn(console, "debug").mockImplementation(() => undefined);
    vi.spyOn(TagApplicationConfirmModal.prototype, "open").mockImplementation(
      () => undefined,
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  interface WindowState {
    title: string;
    customTags: string[];
    folderInput: HTMLInputElement;
    titleInput: HTMLInputElement;
  }

  async function openWindow() {
    const plugin = await startPlugin();
    vi.useFakeTimers();
    feedById(plugin, "feed-2").customTags = ["a"];
    const synced = await syncedCopy(plugin);
    const deliver = async (change: () => void): Promise<void> => {
      change();
      await deliverSettings(plugin, synced);
      await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS * 2);
    };
    await deliver(() => (synced.refreshInterval += 1));
    const feed = feedById(plugin, "feed-2");
    const modal = new EditFeedModal(app, plugin, feed, () => undefined);
    modal.open();
    const save = async (): Promise<void> => {
      modal.contentEl
        .querySelector<HTMLButtonElement>(".rss-edit-feed-save-button")
        ?.click();
      await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS * 2);
    };
    const state = modal as unknown as WindowState;
    return { plugin, synced, deliver, modal, state, save };
  }

  it("keeps a synced tag and title after the tag question was cancelled", async () => {
    const { synced, deliver, state, save } = await openWindow();
    await deliver(() =>
      Object.assign(synced.feeds[1], {
        customTags: ["a", "synced"],
        title: "Synced title",
      }),
    );
    const answer = vi.spyOn(
      TagApplicationConfirmModal.prototype,
      "waitForClose",
    );
    state.customTags = ["a", "mine"];
    answer.mockResolvedValueOnce("cancel_save");
    await save();
    expect(state.title).toBe(state.titleInput.value);

    // The tag picker hands over its whole selection, which began at "a".
    state.customTags = ["a", "mine", "more"];
    answer.mockResolvedValueOnce("future_only");
    await save();

    expect(dataFile.feeds[1]).toMatchObject({
      title: "Synced title",
      customTags: ["a", "synced", "mine", "more"],
    });
  });

  it("stays open when the feed is deleted elsewhere during the tag question", async () => {
    const { synced, deliver, modal, state, save } = await openWindow();
    let answer: (choice: "future_only") => void = () => undefined;
    vi.spyOn(
      TagApplicationConfirmModal.prototype,
      "waitForClose",
    ).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const close = vi.spyOn(modal, "close");
    state.customTags = ["a", "mine"];
    await save();
    await deliver(() => synced.feeds.splice(1, 1));

    answer("future_only");
    await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS);

    expect(close).not.toHaveBeenCalled();
  });

  it("keeps a setting that syncs while a new folder is created", async () => {
    const { plugin, synced, deliver, state, save } = await openWindow();
    let created: () => void = () => undefined;
    const waiting = new Promise<void>((resolve) => (created = resolve));
    const ensureFolder = plugin.ensureFolderExists.bind(plugin);
    vi.spyOn(plugin, "ensureFolderExists").mockImplementation(async (path) => {
      const isCreated = await ensureFolder(path);
      await waiting;
      return isCreated;
    });
    state.folderInput.value = "Mine";
    await save();
    await deliver(() => Object.assign(synced.feeds[1], { scanInterval: 60 }));

    created();
    await vi.advanceTimersByTimeAsync(RELOAD_DEBOUNCE_MS * 2);

    expect(dataFile.feeds[1]).toMatchObject({
      folder: "Mine",
      scanInterval: 60,
    });
  });
});
