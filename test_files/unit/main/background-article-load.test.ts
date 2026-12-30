/**
 * Obsidian waits for `onload()`, so the articles load behind it (#2093). These
 * tests hold the feed files back and look at what the plugin does meanwhile:
 * above all, that nothing saves the half-loaded list.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as obsidian from "obsidian";
import {
  App,
  WorkspaceLeaf,
  type Command,
  type MockApp,
  type PluginManifest,
} from "obsidian";

vi.mock("../../../src/modals/whats-new-modal", () => ({
  WhatsNewModal: class {
    open = vi.fn();
  },
}));

vi.mock("../../../src/modals/storage-migration-modal", () => ({
  StorageMigrationModal: class {
    open = vi.fn();
  },
}));

import RssDashboardPlugin from "../../../main";
import { seedCompleteV2Storage } from "./seed-complete-v2-storage";
import { RssDashboardView } from "../../../src/views/dashboard-view";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type FeedItem,
  type RssDashboardSettings,
} from "../../../src/types/types";

const CONFIG_DIR = ".vault-config";
const PLUGIN_DIR = `${CONFIG_DIR}/plugins/rss-dashboard`;
const POINTER_PATH = `${PLUGIN_DIR}/data.json`;
const METADATA_FOLDER = "rss-dashboard-data";
const SHARD_FOLDER = `${METADATA_FOLDER}/feeds`;
const DATA_PATH = `${METADATA_FOLDER}/data.json`;
const USER_STATE_PATH = `${METADATA_FOLDER}/user-state.json`;
const VERSION = "2.7.0";

function shardPath(feedId: string): string {
  return `${SHARD_FOLDER}/${feedId}.json`;
}

function isShardPath(path: string): boolean {
  return path.startsWith(`${SHARD_FOLDER}/`) && path.endsWith(".json");
}

function item(feedId: string, guid: string): FeedItem {
  return {
    title: guid,
    link: `https://example.com/${feedId}/${guid}`,
    description: "",
    pubDate: new Date().toISOString(),
    guid,
    read: false,
    starred: false,
    tags: [],
    feedTitle: feedId,
    feedUrl: `https://example.com/${feedId}.xml`,
    coverImage: "",
  };
}

function feed(feedId: string, guids: string[]): Feed {
  return {
    title: feedId,
    url: `https://example.com/${feedId}.xml`,
    folder: "",
    lastUpdated: 0,
    feedId,
    items: guids.map((guid) => item(feedId, guid)),
  };
}

function v2Settings(feeds: Feed[]): RssDashboardSettings {
  const base = JSON.parse(
    JSON.stringify(DEFAULT_SETTINGS),
  ) as RssDashboardSettings;
  base.lastShownVersion = VERSION;
  base.storageMode = "vault-shards-v2";
  base.storageFolder = SHARD_FOLDER;
  base.metadataStorageMode = "vault-location";
  base.metadataStorageFolder = METADATA_FOLDER;
  // An hour: the startup refresh must not fire during a test.
  base.startupRefreshDelaySeconds = 3600;
  base.feeds = feeds;
  return base;
}

function manifest(): PluginManifest {
  return {
    id: "rss-dashboard",
    name: "RSS Dashboard",
    version: VERSION,
    minAppVersion: "1.8.7",
    author: "test",
    description: "test",
    dir: PLUGIN_DIR,
  };
}

/**
 * A vault that holds a complete Shard storage v2 setup, and a gate that keeps
 * the feed files after the first one unread until `release()`.
 */
function slowVault(edit: (settings: RssDashboardSettings) => void = () => {}) {
  const app = App.createMock();
  const settings = v2Settings([
    feed("feed-a", ["a1", "a2"]),
    feed("feed-b", ["b1"]),
    feed("feed-c", ["c1", "c2", "c3"]),
  ]);
  edit(settings);
  seedCompleteV2Storage(app, settings);
  app.vault.addFolderOnDisk(METADATA_FOLDER);
  app.vault.filesOnDisk.set(DATA_PATH, JSON.stringify(settings));
  app.vault.filesOnDisk.set(
    POINTER_PATH,
    JSON.stringify({
      metadataStorageMode: settings.metadataStorageMode,
      metadataStorageFolder: settings.metadataStorageFolder,
      metadataStorageSchemaVersion: settings.metadataStorageSchemaVersion,
    }),
  );

  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const adapter = app.vault.adapter as unknown as {
    read: (path: string) => Promise<string>;
  };
  const read = adapter.read.bind(adapter);
  vi.spyOn(adapter, "read").mockImplementation(async (path: string) => {
    if (isShardPath(path) && path !== shardPath("feed-a")) await gate;
    return read(path);
  });
  return { app, release };
}

function createPlugin(app: MockApp): RssDashboardPlugin {
  const plugin = new RssDashboardPlugin(app, manifest());
  plugin.loadData = vi.fn(async () => {
    const text = app.vault.filesOnDisk.get(POINTER_PATH);
    return text === undefined ? null : JSON.parse(text);
  });
  plugin.saveData = vi.fn(async (data: unknown) => {
    app.vault.filesOnDisk.set(POINTER_PATH, JSON.stringify(data));
  });
  return plugin;
}

function guidsOf(plugin: RssDashboardPlugin): string[][] {
  return plugin.settings.feeds.map((f) => f.items.map((i) => i.guid));
}

function storedGuids(app: MockApp, feedId: string): string[] {
  const text = app.vault.filesOnDisk.get(shardPath(feedId)) ?? "{}";
  return (JSON.parse(text) as { items: FeedItem[] }).items.map((i) => i.guid);
}

const ALL_GUIDS = [["a1", "a2"], ["b1"], ["c1", "c2", "c3"]];

describe("articles load behind Obsidian's start (#2093)", () => {
  let started: RssDashboardPlugin[];

  /** Starts the plugin and stops while two of the three feeds are unread. */
  async function startSlowly(
    edit?: (settings: RssDashboardSettings) => void,
    beforeLoad: (plugin: RssDashboardPlugin) => void = () => {},
  ) {
    const { app, release } = slowVault(edit);
    const plugin = createPlugin(app);
    started.push(plugin);
    beforeLoad(plugin);
    await plugin.onload();
    await vi.advanceTimersByTimeAsync(0);
    const finish = async (): Promise<void> => {
      const loaded = new Promise<void>((resolve) =>
        plugin.whenArticlesLoaded(resolve),
      );
      release();
      await loaded;
      await vi.advanceTimersByTimeAsync(0);
    };
    return {
      app,
      plugin,
      release,
      finish,
      disk: new Map(app.vault.filesOnDisk),
    };
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "debug").mockImplementation(() => undefined);
    started = [];
  });

  afterEach(() => {
    for (const plugin of started) plugin.onunload();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("ends onload with the feed list in memory while the feed files are still being read", async () => {
    const { plugin, finish } = await startSlowly();

    expect(plugin.areArticlesLoading).toBe(true);
    expect(plugin.settings.feeds.map((f) => f.feedId)).toEqual([
      "feed-a",
      "feed-b",
      "feed-c",
    ]);

    await finish();

    expect(plugin.areArticlesLoading).toBe(false);
    expect(guidsOf(plugin)).toEqual(ALL_GUIDS);
  });

  it("writes nothing for a save made meanwhile, and saves the changed setting with every article afterwards", async () => {
    const { app, plugin, disk, finish } = await startSlowly();

    plugin.settings.refreshInterval = 123;
    await plugin.saveSettings({ forceAllShards: true, forceMetadata: true });
    await plugin.flushPendingWrites();
    expect(new Map(app.vault.filesOnDisk)).toEqual(disk);

    await finish();
    await plugin.saveSettings();

    const stored = JSON.parse(app.vault.filesOnDisk.get(DATA_PATH) ?? "{}") as {
      refreshInterval: number;
    };
    expect(stored.refreshInterval).toBe(123);
    expect(
      ["feed-a", "feed-b", "feed-c"].map((id) => storedGuids(app, id)),
    ).toEqual(ALL_GUIDS);
  });

  it("writes nothing and runs nothing that waited when the plugin unloads before the load ends", async () => {
    const { app, plugin, disk, release } = await startSlowly((settings) => {
      settings.startupRefreshDelaySeconds = 0;
    });
    const waiting = vi.fn();
    plugin.whenArticlesLoaded(waiting);
    // A file that changes just before the unload must not start a reload.
    app.vault.trigger("modify", { path: DATA_PATH });

    plugin.onunload();
    release();
    await vi.advanceTimersByTimeAsync(60_000);
    await plugin.saveSettings();

    expect(new Map(app.vault.filesOnDisk)).toEqual(disk);
    expect(waiting).not.toHaveBeenCalled();
    expect(plugin.loadData).toHaveBeenCalledTimes(1);
  });

  it("loads a change that Sync delivers to a feed file already read", async () => {
    const { app, plugin, finish } = await startSlowly();
    const delivered = JSON.parse(
      app.vault.filesOnDisk.get(shardPath("feed-a")) ?? "{}",
    ) as { items: FeedItem[] };
    delivered.items.push(item("feed-a", "a3"));
    app.vault.externalWrite(shardPath("feed-a"), JSON.stringify(delivered));
    // Longer than the wait before a delivery is judged.
    await vi.advanceTimersByTimeAsync(5_000);

    await finish();
    await vi.advanceTimersByTimeAsync(5_000);

    expect(guidsOf(plugin)).toEqual([["a1", "a2", "a3"], ["b1"], ALL_GUIDS[2]]);
    expect(plugin.isStagedArrivalReadOnly).toBe(false);
  });

  it("does not load twice when Obsidian indexes the vault meanwhile (#2076)", async () => {
    const { app, plugin, finish } = await startSlowly();
    const reload = vi.spyOn(plugin, "loadSettings");
    for (const feedId of ["feed-a", "feed-b", "feed-c"]) {
      const path = shardPath(feedId);
      const stat = await app.vault.adapter.stat(path);
      app.vault.trigger("create", { path, stat });
    }
    app.vault.trigger("create", { path: DATA_PATH });
    app.vault.trigger("create", { path: USER_STATE_PATH });
    await vi.advanceTimersByTimeAsync(5_000);

    await finish();
    await vi.advanceTimersByTimeAsync(5_000);

    expect(reload).not.toHaveBeenCalled();
  });

  it("starts the startup refresh only after the load, and keeps the stored articles", async () => {
    const requests = vi.spyOn(obsidian, "requestUrl").mockImplementation((() =>
      Promise.resolve({
        status: 200,
        headers: {},
        text: '<rss version="2.0"><channel><title>f</title><item><title>new</title><link>https://example.com/new</link><guid>new</guid></item></channel></rss>',
        arrayBuffer: new ArrayBuffer(0),
      })) as unknown as typeof obsidian.requestUrl);
    const { plugin, finish } = await startSlowly((settings) => {
      settings.startupRefreshDelaySeconds = 0;
      settings.refreshInterval = 60;
    });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(requests).not.toHaveBeenCalled();

    await finish();
    await vi.advanceTimersByTimeAsync(30_000);

    expect(requests).toHaveBeenCalled();
    guidsOf(plugin).forEach((guids, index) => {
      expect(guids).toEqual(expect.arrayContaining(ALL_GUIDS[index] ?? []));
    });
  });

  it("asks FreshRSS for nothing until the articles are loaded", async () => {
    const requests = vi
      .spyOn(obsidian, "requestUrl")
      .mockImplementation((() =>
        Promise.reject(
          new Error("offline"),
        )) as unknown as typeof obsidian.requestUrl);
    const pulls: boolean[] = [];
    const { plugin, finish } = await startSlowly((settings) => {
      settings.startupRefreshDelaySeconds = 0;
      settings.refreshInterval = 60;
      settings.freshRss = {
        ...structuredClone(DEFAULT_SETTINGS.freshRss),
        status: "connected",
      } as RssDashboardSettings["freshRss"];
    });
    vi.spyOn(plugin, "refreshFeeds").mockImplementation(async () => {
      pulls.push(plugin.areArticlesLoading);
    });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(pulls).toEqual([]);
    expect(requests).not.toHaveBeenCalled();

    await finish();
    await vi.advanceTimersByTimeAsync(30_000);

    expect(pulls.length).toBeGreaterThan(0);
    expect(pulls).not.toContain(true);
  });

  it("runs a command that was given meanwhile once the articles are there", async () => {
    const commands = new Map<string, Command>();
    vi.spyOn(
      obsidian.Plugin.prototype as unknown as {
        addCommand: (command: Command) => Command;
      },
      "addCommand",
    ).mockImplementation((command) => {
      commands.set(command.id, command);
      return command;
    });
    const { plugin, finish } = await startSlowly();
    const refresh = vi
      .spyOn(plugin, "refreshFeeds")
      .mockResolvedValue(undefined);

    commands.get("refresh-feeds")?.callback?.();
    expect(refresh).not.toHaveBeenCalled();
    expect(commands.get("toggle-sidebar")?.checkCallback?.(true)).toBe(false);

    await finish();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  describe("an open dashboard tab", () => {
    async function openTab() {
      const started = await startSlowly();
      const leaf = new (
        WorkspaceLeaf as unknown as new (app: MockApp) => WorkspaceLeaf
      )(started.app);
      const view = new RssDashboardView(leaf, started.plugin);
      view.app = started.app;
      await view.onOpen();
      return { ...started, view };
    }

    it("shows a loading message, then the articles", async () => {
      const { view, finish } = await openTab();
      const loading = () =>
        view.containerEl.querySelector(".rss-dashboard-articles-loading");
      expect(loading()?.textContent).toBe("Loading articles…");
      expect(loading()?.getAttribute("role")).toBe("status");
      expect(
        view.containerEl.querySelector(".rss-dashboard-layout"),
      ).toBeNull();

      await finish();

      expect(loading()).toBeNull();
      expect(view.waitsForArticles).toBe(false);
      expect(view.containerEl.textContent).toContain("c3");
    });

    it("stays closed when it was closed meanwhile", async () => {
      const { view, finish } = await openTab();
      await view.onClose();

      await finish();

      expect(
        view.containerEl.querySelector(".rss-dashboard-layout"),
      ).toBeNull();
    });
  });
});
