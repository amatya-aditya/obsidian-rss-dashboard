/**
 * Shard storage v2 arrival-order scenarios through the real plugin (#1429).
 *
 * A "desktop" plugin saves a Shard storage v2 vault; the `SyncSimulator`
 * delivers its files to a running "mobile" plugin started through
 * `plugin.onload()`, so Obsidian's own vault events reach the real watcher wiring instead of hand-called handlers. Fake timers
 * decide when each file lands relative to the 1.5 s reload debounce.
 *
 * What the watcher tests already pin (the 1.5 s debounce, rename handling,
 * own-write recognition, per-path reload decisions) lives in
 * `settings-store.characterization.test.ts` and is not repeated. These tests
 * add the arrival orders it cannot show with hand-called handlers. The
 * bootstrap pointer is delivered before startup only; a pointer arriving
 * later is not exercised here.
 *
 * A shard renamed away keeps its feed's articles loaded and flagged missing
 * (#1441). The delete tests pin the intended local-wins policy for a shard
 * another device deleted (#1440). The shard of a feed that an arriving
 * data.json removes is deleted by the next save only while it is still the file
 * this device last wrote or read (#1444).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App, type MockApp, type PluginManifest } from "obsidian";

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
import { buildFixtureFiles } from "../../../scripts/generate-fixture-vault.mjs";
import type { FeedStorageRepository } from "../../../src/services/feed-storage-repository";
import { SyncSimulator } from "../sync-simulator";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type FeedItem,
  type RssDashboardSettings,
} from "../../../src/types/types";
import { startWithArticles } from "./start-with-articles";

const CONFIG_DIR = ".vault-config";
const PLUGIN_DIR = `${CONFIG_DIR}/plugins/rss-dashboard`;
const POINTER_PATH = `${PLUGIN_DIR}/data.json`;
// A visible folder: Sync skips dot-folders, so the default one never travels.
const METADATA_FOLDER = "rss-dashboard-data";
const SHARD_FOLDER = `${METADATA_FOLDER}/feeds`;
const DATA_PATH = `${METADATA_FOLDER}/data.json`;
const USER_STATE_PATH = `${METADATA_FOLDER}/user-state.json`;
const RELOAD_MS = 1_500;
const VERSION = "2.7.0";

function shardPath(feedId: string): string {
  return `${SHARD_FOLDER}/${feedId}.json`;
}

function feedUrl(feedId: string): string {
  return `https://example.com/${feedId}.xml`;
}

function item(feedId: string, guid: string, extra: Partial<FeedItem> = {}) {
  return {
    title: guid,
    link: `https://example.com/${feedId}/${guid}`,
    description: "",
    pubDate: "2026-01-01T00:00:00Z",
    guid,
    read: false,
    starred: false,
    tags: [],
    feedTitle: feedId,
    feedUrl: feedUrl(feedId),
    coverImage: "",
    ...extra,
  } satisfies FeedItem;
}

function feed(feedId: string, guids: string[]): Feed {
  return {
    title: feedId,
    url: feedUrl(feedId),
    folder: "",
    lastUpdated: 0,
    feedId,
    items: guids.map((guid) => item(feedId, guid)),
  };
}

function v2Settings(
  feeds: Feed[],
  mode: RssDashboardSettings["storageMode"] = "vault-shards-v2",
): RssDashboardSettings {
  const base = JSON.parse(
    JSON.stringify(DEFAULT_SETTINGS),
  ) as RssDashboardSettings;
  base.lastShownVersion = VERSION;
  base.storageMode = mode;
  base.storageFolder = SHARD_FOLDER;
  // The supported sync setup (#1401 DEC-020): a bootstrap pointer in the
  // plugin folder, the settings in a visible vault folder.
  base.metadataStorageMode = "vault-location";
  base.metadataStorageFolder = METADATA_FOLDER;
  base.startupRefreshDelaySeconds = 3600;
  base.feeds = feeds;
  return base;
}

interface Device {
  app: MockApp;
  plugin: RssDashboardPlugin;
  redraws: ReturnType<typeof vi.fn>;
}

function manifest(version = VERSION, minAppVersion = "1.8.7"): PluginManifest {
  return {
    id: "rss-dashboard",
    name: "RSS Dashboard",
    version,
    minAppVersion,
    author: "test",
    description: "test",
    dir: PLUGIN_DIR,
  };
}

/**
 * Starts a plugin through `onload()` on `app`. `loadData`/`saveData` read and
 * write the bootstrap `data.json` on that vault's disk, as Obsidian does, so
 * a delivered pointer file is what the next load reads.
 */
async function startDevice(
  app: MockApp,
  version?: string,
  minAppVersion?: string,
): Promise<Device> {
  const plugin = new RssDashboardPlugin(app, manifest(version, minAppVersion));
  plugin.addStatusBarItem = vi.fn(() => document.createElement("div"));
  plugin.loadData = vi.fn(async () => {
    const text = app.vault.filesOnDisk.get(POINTER_PATH);
    return text === undefined ? null : JSON.parse(text);
  });
  plugin.saveData = vi.fn(async (data: unknown) => {
    app.vault.filesOnDisk.set(POINTER_PATH, JSON.stringify(data));
  });
  const redraws = vi.fn(async () => undefined);
  plugin.refreshDashboardViews = redraws;
  await startWithArticles(plugin);
  return { app, plugin, redraws };
}

/** A desktop that saved `feeds` as Shard storage v2, every file written. */
async function savedDesktop(
  feeds: Feed[],
  mode?: RssDashboardSettings["storageMode"],
): Promise<Device> {
  const app = App.createMock();
  const settings = v2Settings(feeds, mode);
  app.vault.addFolderOnDisk(METADATA_FOLDER);
  app.vault.filesOnDisk.set(DATA_PATH, JSON.stringify(settings));
  for (const currentFeed of feeds) {
    if (!currentFeed.feedId) throw new Error("fixture feed ID missing");
    app.vault.filesOnDisk.set(
      shardPath(currentFeed.feedId),
      JSON.stringify({
        version: 1,
        feedId: currentFeed.feedId,
        feedUrl: currentFeed.url,
        updatedAt: 0,
        items: currentFeed.items.map((currentItem) => {
          const {
            read: _read,
            starred: _starred,
            tags: _tags,
            ...content
          } = currentItem;
          void _read;
          void _starred;
          void _tags;
          return content;
        }),
      }),
    );
  }
  app.vault.filesOnDisk.set(
    USER_STATE_PATH,
    JSON.stringify({ version: 5, states: {} }),
  );
  app.vault.filesOnDisk.set(
    POINTER_PATH,
    JSON.stringify({
      metadataStorageMode: settings.metadataStorageMode,
      metadataStorageFolder: settings.metadataStorageFolder,
      metadataStorageSchemaVersion: settings.metadataStorageSchemaVersion,
    }),
  );
  const desktop = await startDevice(app);
  await desktop.plugin.saveSettings({
    forceAllShards: true,
    forceMetadata: true,
  });
  return desktop;
}

function feedOf(device: Device, feedId: string): Feed | undefined {
  return device.plugin.settings.feeds.find((f) => f.feedId === feedId);
}

function guidsOf(device: Device, feedId: string): string[] {
  return (feedOf(device, feedId)?.items ?? []).map((i) => i.guid);
}

function starredOf(device: Device, feedId: string): string[] {
  return (feedOf(device, feedId)?.items ?? [])
    .filter((i) => i.starred)
    .map((i) => i.guid);
}

function filesIn(vault: MockApp["vault"], folder: string): string[] {
  return [...vault.filesOnDisk.keys()]
    .filter((path) => path.startsWith(`${folder}/`))
    .sort();
}

async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(RELOAD_MS);
}

describe("Shard storage v2 arrival orders through the real plugin (#1429)", () => {
  let devices: Device[];

  /**
   * A mobile that already holds the first sync of `feeds`, started through
   * `onload()`, plus the desktop it syncs from.
   */
  async function pairedDevices(
    baseline: Feed[],
    mode?: RssDashboardSettings["storageMode"],
  ): Promise<{
    desktop: Device;
    mobile: Device;
    sync: SyncSimulator;
  }> {
    const desktop = await savedDesktop(baseline, mode);
    const mobileApp = App.createMock();
    const sync = new SyncSimulator(desktop.app, mobileApp);
    await sync.deliver();
    const mobile = await startDevice(mobileApp);
    devices.push(desktop, mobile);
    return { desktop, mobile, sync };
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "debug").mockImplementation(() => undefined);
    devices = [];
  });

  afterEach(() => {
    for (const device of devices) device.plugin.onunload();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** The desktop adds `feed-b` and stars `a1`, each synced file written. */
  async function desktopAddsFeedBAndStarsA1(desktop: Device): Promise<void> {
    desktop.plugin.settings.feeds.push(feed("feed-b", ["b1", "b2"]));
    await desktop.plugin.saveSettings({ forceAllShards: true });
    await desktop.plugin.updateArticle(
      "a1",
      feedUrl("feed-a"),
      { starred: true },
      false,
    );
    await desktop.plugin.flushPendingWrites();
  }

  it("shows the new feed empty when data.json lands before its shard, then fills it when the shard and user-state.json arrive", async () => {
    const { desktop, mobile, sync } = await pairedDevices([
      feed("feed-a", ["a1", "a2"]),
    ]);
    await desktopAddsFeedBAndStarsA1(desktop);
    const redrawsBefore = mobile.redraws.mock.calls.length;

    await sync.deliver({ only: [DATA_PATH] });
    await settle();
    expect(guidsOf(mobile, "feed-a")).toEqual(["a1", "a2"]);
    expect(feedOf(mobile, "feed-b")).toBeDefined();
    expect(guidsOf(mobile, "feed-b")).toEqual([]);
    expect(mobile.plugin.isStagedArrivalReadOnly).toBe(true);
    expect(mobile.plugin.stagedArrivalRecoveryIssues).toContain(
      "feed-b: feed shard is missing",
    );
    expect(starredOf(mobile, "feed-a")).toEqual([]);
    expect(mobile.redraws.mock.calls.length).toBe(redrawsBefore + 2);

    await sync.deliver({ only: [shardPath("feed-b")] });
    await settle();
    expect(guidsOf(mobile, "feed-b")).toEqual(["b1", "b2"]);
    expect(mobile.plugin.isStagedArrivalReadOnly).toBe(false);
    expect(starredOf(mobile, "feed-a")).toEqual([]);

    await sync.deliver({ only: [USER_STATE_PATH] });
    await settle();
    expect(starredOf(mobile, "feed-a")).toEqual(["a1"]);
    expect(guidsOf(mobile, "feed-b")).toEqual(["b1", "b2"]);
  });

  it("reloads once for a wave that lands data.json, a shard and user-state.json in one tick", async () => {
    const { desktop, mobile, sync } = await pairedDevices([
      feed("feed-a", ["a1", "a2"]),
    ]);
    await desktopAddsFeedBAndStarsA1(desktop);
    const loads = vi.spyOn(mobile.plugin, "loadSettings");
    const redrawsBefore = mobile.redraws.mock.calls.length;

    // The caller picks the order; a real one is unconstrained (#1430).
    sync.deliverWave({
      order: [USER_STATE_PATH, shardPath("feed-b"), DATA_PATH],
    });
    await settle();

    expect(loads).toHaveBeenCalledTimes(1);
    expect(mobile.redraws.mock.calls.length).toBe(redrawsBefore + 2);
    expect(guidsOf(mobile, "feed-b")).toEqual(["b1", "b2"]);
    expect(starredOf(mobile, "feed-a")).toEqual(["a1"]);
  });

  it("applies a late user-state.json to articles that are already loaded, without a restart", async () => {
    const { desktop, mobile, sync } = await pairedDevices([
      feed("feed-a", ["a1", "a2"]),
    ]);
    await desktopAddsFeedBAndStarsA1(desktop);

    const delivery = sync.deliver({
      order: [DATA_PATH, shardPath("feed-b"), USER_STATE_PATH],
      delayMs: 5 * RELOAD_MS,
    });
    // The delivery sleeps between files under fake timers; the first two
    // files land and reload before user-state.json arrives.
    await vi.advanceTimersByTimeAsync(6 * RELOAD_MS);
    expect(guidsOf(mobile, "feed-b")).toEqual(["b1", "b2"]);
    expect(starredOf(mobile, "feed-a")).toEqual([]);

    await vi.advanceTimersByTimeAsync(5 * RELOAD_MS);
    await delivery;
    await settle();
    expect(starredOf(mobile, "feed-a")).toEqual(["a1"]);
  });

  it("keeps a v2 receiver read-only until user-state.json arrives, then revalidates automatically", async () => {
    const desktop = await savedDesktop([feed("feed-a", ["a1", "a2"])]);
    const mobileApp = App.createMock();
    const sync = new SyncSimulator(desktop.app, mobileApp);
    await sync.deliver({
      only: [DATA_PATH, POINTER_PATH, shardPath("feed-a")],
    });
    const mobile = await startDevice(mobileApp);
    devices.push(desktop, mobile);

    expect(mobile.plugin.isStagedArrivalReadOnly).toBe(true);
    expect(mobile.plugin.stagedArrivalRecoveryIssues).toContain(
      "user-state.json is missing",
    );
    const metadataBefore = mobile.app.vault.filesOnDisk.get(DATA_PATH);
    const shardBefore = mobile.app.vault.filesOnDisk.get(shardPath("feed-a"));

    await mobile.plugin.updateArticle(
      "a1",
      feedUrl("feed-a"),
      { read: true },
      false,
    );
    await mobile.plugin.saveSettings();
    expect(feedOf(mobile, "feed-a")?.items[0]?.read).toBe(false);
    expect(mobile.app.vault.filesOnDisk.get(DATA_PATH)).toBe(metadataBefore);
    expect(mobile.app.vault.filesOnDisk.get(shardPath("feed-a"))).toBe(
      shardBefore,
    );

    await sync.deliver({ only: [USER_STATE_PATH] });
    await settle();
    expect(mobile.plugin.isStagedArrivalReadOnly).toBe(false);
    expect(mobile.plugin.stagedArrivalRecoveryIssues).toEqual([]);
  });

  it("keeps a v2 receiver read-only for a missing shard and revalidates when it arrives", async () => {
    const desktop = await savedDesktop([
      feed("feed-a", ["a1"]),
      feed("feed-b", ["b1"]),
    ]);
    const mobileApp = App.createMock();
    const sync = new SyncSimulator(desktop.app, mobileApp);
    await sync.deliver({
      only: [DATA_PATH, POINTER_PATH, shardPath("feed-a"), USER_STATE_PATH],
    });
    const mobile = await startDevice(mobileApp);
    devices.push(desktop, mobile);

    expect(mobile.plugin.isStagedArrivalReadOnly).toBe(true);
    expect(mobile.plugin.stagedArrivalRecoveryIssues).toContain(
      "feed-b: feed shard is missing",
    );
    await sync.deliver({ only: [shardPath("feed-b")] });
    await settle();
    expect(mobile.plugin.isStagedArrivalReadOnly).toBe(false);
    expect(guidsOf(mobile, "feed-b")).toEqual(["b1"]);
  });

  it.each(["metadata", "user-state", "feed shard"] as const)(
    "holds a healthy v2 receiver read-only as soon as an external %s change is confirmed",
    async (event) => {
      const { desktop, mobile, sync } = await pairedDevices([
        feed("feed-a", ["a1"]),
      ]);
      const load = mobile.plugin.loadSettings.bind(mobile.plugin);
      let heldBeforeLoad = false;
      let pendingStatusWasVisibleBeforeLoad = false;
      let writesStayedBlocked = false;
      vi.spyOn(mobile.plugin, "loadSettings").mockImplementation(async () => {
        heldBeforeLoad = mobile.plugin.isStagedArrivalReadOnly;
        pendingStatusWasVisibleBeforeLoad =
          mobile.plugin.stagedArrivalRecoveryIssues.includes(
            "External v2 files are being validated",
          );
        const filesAtHold = new Map(mobile.app.vault.filesOnDisk);
        mobile.plugin.settings.startupRefreshDelaySeconds = 10;
        await mobile.plugin.saveSettings();
        await mobile.plugin.updateArticle(
          "a1",
          feedUrl("feed-a"),
          { read: true },
          false,
        );
        await mobile.plugin.flushPendingWrites();
        writesStayedBlocked =
          mobile.app.vault.filesOnDisk.size === filesAtHold.size &&
          [...filesAtHold].every(
            ([file, content]) =>
              mobile.app.vault.filesOnDisk.get(file) === content,
          ) &&
          feedOf(mobile, "feed-a")?.items[0]?.read === false;
        await load();
      });
      let path: string;
      if (event === "metadata") {
        desktop.plugin.settings.startupRefreshDelaySeconds += 60;
        await desktop.plugin.saveSettings();
        path = DATA_PATH;
      } else if (event === "user-state") {
        await desktop.plugin.updateArticle(
          "a1",
          feedUrl("feed-a"),
          { starred: true },
          false,
        );
        await desktop.plugin.flushPendingWrites();
        path = USER_STATE_PATH;
      } else {
        const article = desktop.plugin.settings.feeds[0]?.items[0];
        if (!article) throw new Error("fixture article missing");
        article.title = "Updated by sender";
        await desktop.plugin.saveSettings({ forceAllShards: true });
        path = shardPath("feed-a");
      }

      await sync.deliver({ only: [path] });
      for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();

      expect(mobile.plugin.isStagedArrivalReadOnly).toBe(false);

      await settle();

      expect(heldBeforeLoad).toBe(true);
      expect(pendingStatusWasVisibleBeforeLoad).toBe(true);
      expect(writesStayedBlocked).toBe(true);
      expect(mobile.plugin.isStagedArrivalReadOnly).toBe(false);
      expect(mobile.plugin.stagedArrivalRecoveryIssues).toEqual([]);
    },
  );

  it("does not hold a healthy v2 receiver for its own metadata write echo", async () => {
    const { mobile } = await pairedDevices([feed("feed-a", ["a1"])]);
    const loads = vi.spyOn(mobile.plugin, "loadSettings");
    mobile.plugin.settings.startupRefreshDelaySeconds += 60;
    await mobile.plugin.saveSettings();
    for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();

    expect(mobile.plugin.isStagedArrivalReadOnly).toBe(false);
    expect(mobile.plugin.stagedArrivalRecoveryIssues).toEqual([]);

    await settle();
    expect(loads).not.toHaveBeenCalled();
  });

  it("keeps the hold after an older validation when a newer v2 event arrives", async () => {
    const { desktop, mobile, sync } = await pairedDevices([
      feed("feed-a", ["a1"]),
    ]);
    await desktop.plugin.updateArticle(
      "a1",
      feedUrl("feed-a"),
      { starred: true },
      false,
    );
    await desktop.plugin.flushPendingWrites();
    await sync.deliver({ only: [USER_STATE_PATH] });
    for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
    expect(mobile.plugin.isStagedArrivalReadOnly).toBe(false);

    const repository = (
      mobile.plugin as unknown as {
        feedStorageRepository: FeedStorageRepository;
      }
    ).feedStorageRepository;
    const hydrate = repository.hydrateSettings.bind(repository);
    let releaseHydrate!: () => void;
    let markHydrateStarted!: () => void;
    const hydrationGate = new Promise<void>((resolve) => {
      releaseHydrate = resolve;
    });
    const hydrationStarted = new Promise<void>((resolve) => {
      markHydrateStarted = resolve;
    });
    vi.spyOn(repository, "hydrateSettings").mockImplementationOnce(
      async (...args) => {
        markHydrateStarted();
        await hydrationGate;
        return await hydrate(...args);
      },
    );

    await vi.advanceTimersByTimeAsync(RELOAD_MS);
    await hydrationStarted;
    expect(mobile.plugin.isStagedArrivalReadOnly).toBe(true);

    const article = desktop.plugin.settings.feeds[0]?.items[0];
    if (!article) throw new Error("fixture article missing");
    article.title = "Updated during validation";
    await desktop.plugin.saveSettings({ forceAllShards: true });
    await sync.deliver({ only: [shardPath("feed-a")] });
    for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();

    releaseHydrate();
    for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
    expect(mobile.plugin.isStagedArrivalReadOnly).toBe(true);

    await settle();
    expect(mobile.plugin.isStagedArrivalReadOnly).toBe(false);
    expect(feedOf(mobile, "feed-a")?.items[0]?.title).toBe(
      "Updated during validation",
    );
  });

  it("skips the unload backup when an external v2 event is confirmed before reload", async () => {
    const { desktop, mobile, sync } = await pairedDevices([
      feed("feed-a", ["a1"]),
    ]);
    desktop.plugin.settings.autoBackup = {
      feedList: true,
      fullBackup: false,
      folder: "",
    };
    await desktop.plugin.saveSettings();
    await sync.deliver({ only: [DATA_PATH] });
    await settle();

    await mobile.plugin.updateArticle(
      "a1",
      feedUrl("feed-a"),
      { starred: true },
      false,
    );
    await mobile.plugin.flushPendingWrites();
    const backupService = (
      mobile.plugin as unknown as {
        backupService: { backUpFeedList(): Promise<void> };
      }
    ).backupService;
    const backup = vi.spyOn(backupService, "backUpFeedList");
    backup.mockClear();
    let holdWasActiveAtUnload = false;
    const flushPendingDeletions = vi.spyOn(
      mobile.plugin.podcastDownloadService,
      "flushPendingDeletions",
    );
    vi.spyOn(mobile.plugin, "loadSettings").mockImplementation(async () => {
      holdWasActiveAtUnload = mobile.plugin.isStorageWriteBlocked;
      mobile.plugin.onunload();
    });

    const article = desktop.plugin.settings.feeds[0]?.items[0];
    if (!article) throw new Error("fixture article missing");
    article.title = "New external shard";
    await desktop.plugin.saveSettings({ forceAllShards: true });
    await sync.deliver({ only: [shardPath("feed-a")] });
    for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
    expect(mobile.plugin.isStagedArrivalReadOnly).toBe(false);

    await settle();

    expect(holdWasActiveAtUnload).toBe(true);
    expect(backup).not.toHaveBeenCalled();
    expect(flushPendingDeletions).not.toHaveBeenCalled();
  });

  it("preserves a saved local settings edit during the hold and writes it after revalidation", async () => {
    const { desktop, mobile, sync } = await pairedDevices([
      feed("feed-a", ["a1"]),
    ]);
    feedOf(mobile, "feed-a")!.title = "Renamed on receiver";
    await mobile.plugin.saveSettings();
    await mobile.plugin.flushPendingWrites();

    desktop.plugin.settings.feeds.push(feed("feed-b", ["b1"]));
    await desktop.plugin.saveSettings({ forceAllShards: true });
    await desktop.plugin.flushPendingWrites();
    await sync.deliver({ only: [DATA_PATH] });
    await settle();

    expect(mobile.plugin.isStagedArrivalReadOnly).toBe(true);
    expect(guidsOf(mobile, "feed-b")).toEqual([]);
    expect(feedOf(mobile, "feed-a")?.title).toBe("Renamed on receiver");
    expect(
      (
        JSON.parse(mobile.app.vault.filesOnDisk.get(DATA_PATH) ?? "{}") as {
          feeds: Feed[];
        }
      ).feeds.find((entry) => entry.feedId === "feed-a")?.title,
    ).toBe("feed-a");

    await sync.deliver({ only: [shardPath("feed-b")] });
    await settle();

    expect(mobile.plugin.isStagedArrivalReadOnly).toBe(false);
    expect(guidsOf(mobile, "feed-b")).toEqual(["b1"]);
    expect(feedOf(mobile, "feed-a")?.title).toBe("Renamed on receiver");
    expect(
      (
        JSON.parse(mobile.app.vault.filesOnDisk.get(DATA_PATH) ?? "{}") as {
          feeds: Feed[];
        }
      ).feeds.find((entry) => entry.feedId === "feed-a")?.title,
    ).toBe("Renamed on receiver");
  });

  it("keeps a newly delivered feed from the committed fixture while recovering a late shard", async () => {
    const fixtureFiles = buildFixtureFiles() as Record<string, string>;
    const source = App.createMock();
    const mobileApp = App.createMock();
    for (const [path, content] of Object.entries(fixtureFiles)) {
      if (
        path === ".obsidian/plugins/rss-dashboard/data.json" ||
        path === DATA_PATH ||
        path === USER_STATE_PATH ||
        path.startsWith(`${SHARD_FOLDER}/`)
      ) {
        const vaultPath =
          path === ".obsidian/plugins/rss-dashboard/data.json"
            ? POINTER_PATH
            : path;
        source.vault.filesOnDisk.set(vaultPath, content);
        mobileApp.vault.filesOnDisk.set(vaultPath, content);
      }
    }
    const sync = new SyncSimulator(source, mobileApp);
    const mobile = await startDevice(mobileApp, "3.0.0-dev", "1.13.4");
    devices.push(mobile);
    const existingFeed = feedOf(mobile, "fx-rss-tech");
    if (!existingFeed) throw new Error("fixture feed missing");
    existingFeed.title = "Renamed on receiver";
    await mobile.plugin.saveSettings();
    await mobile.plugin.flushPendingWrites();

    const metadata: RssDashboardSettings = JSON.parse(fixtureFiles[DATA_PATH]);
    const template = metadata.feeds[0];
    if (!template) throw new Error("fixture feed missing in metadata");
    const templateFeedId = template.feedId;
    if (!templateFeedId) throw new Error("fixture feed ID missing in metadata");
    const newFeed = {
      ...template,
      feedId: "fx-sync-sim",
      title: "Sync simulation feed",
      url: "https://example.com/rss-dashboard-fixture/sync-sim/feed.xml",
      siteUrl: "https://example.com/rss-dashboard-fixture/sync-sim/",
    };
    const incomingSettings = {
      ...metadata,
      feeds: [...metadata.feeds, newFeed],
    };
    source.vault.filesOnDisk.set(DATA_PATH, JSON.stringify(incomingSettings));
    // Model a receiver whose persisted merge ancestor has already observed
    // the settings-only feed while its loaded settings still predate it.
    const settingsStore = (
      mobile.plugin as unknown as {
        settingsStore: {
          ancestor: {
            record(file: Record<string, unknown>): void;
          };
        };
      }
    ).settingsStore;
    settingsStore.ancestor.record(
      incomingSettings as unknown as Record<string, unknown>,
    );
    const userState: {
      version: number;
      states: Record<string, { read?: boolean; starred?: boolean }>;
    } = JSON.parse(fixtureFiles[USER_STATE_PATH]);
    source.vault.filesOnDisk.set(
      USER_STATE_PATH,
      JSON.stringify({
        ...userState,
        states: {
          ...userState.states,
          "fx-sync-sim:https://example.com/rss-dashboard-fixture/sync-sim/1": {
            read: true,
            starred: true,
          },
        },
      }),
    );

    await sync.deliver({ only: [DATA_PATH] });
    await vi.advanceTimersByTimeAsync(300);
    await sync.deliver({ only: [USER_STATE_PATH] });
    await settle();
    expect(mobile.plugin.isStagedArrivalReadOnly).toBe(true);
    expect(feedOf(mobile, "fx-sync-sim")).toBeDefined();
    expect(guidsOf(mobile, "fx-sync-sim")).toEqual([]);
    expect(feedOf(mobile, "fx-rss-tech")?.title).toBe("Renamed on receiver");

    await vi.advanceTimersByTimeAsync(5_000);

    const templateShard: {
      version: number;
      feedUrl: string;
      updatedAt: number;
      items: FeedItem[];
    } = JSON.parse(fixtureFiles[shardPath(templateFeedId)]);
    const shardItem = templateShard.items[0];
    if (!shardItem) throw new Error("fixture shard item missing");
    source.vault.filesOnDisk.set(
      shardPath("fx-sync-sim"),
      JSON.stringify({
        ...templateShard,
        feedId: "fx-sync-sim",
        feedUrl: newFeed.url,
        items: [
          {
            ...shardItem,
            title: "Arrived by simulated Sync",
            link: "https://example.com/rss-dashboard-fixture/sync-sim/1",
            guid: "https://example.com/rss-dashboard-fixture/sync-sim/1",
          },
        ],
      }),
    );
    await sync.deliver({ only: [shardPath("fx-sync-sim")] });
    await settle();
    expect(mobile.plugin.isStagedArrivalReadOnly).toBe(false);
    expect(guidsOf(mobile, "fx-sync-sim")).toEqual([
      "https://example.com/rss-dashboard-fixture/sync-sim/1",
    ]);
    expect(feedOf(mobile, "fx-rss-tech")?.title).toBe("Renamed on receiver");
  });

  it("keeps corrupt v2 payloads read-only and reports each damaged file", async () => {
    const desktop = await savedDesktop([feed("feed-a", ["a1"])]);
    const mobileApp = App.createMock();
    const sync = new SyncSimulator(desktop.app, mobileApp);
    await sync.deliver();
    mobileApp.vault.externalWrite(shardPath("feed-a"), "not json");
    const mobile = await startDevice(mobileApp);
    devices.push(desktop, mobile);

    expect(mobile.plugin.isStagedArrivalReadOnly).toBe(true);
    expect(mobile.plugin.stagedArrivalRecoveryIssues).toContain(
      "feed-a: feed shard is corrupt",
    );
  });

  it("skips a stale automatic backup on unload while staged storage is read-only", async () => {
    const desktop = await savedDesktop([feed("feed-a", ["a1"])]);
    desktop.plugin.settings.autoBackup = {
      feedList: true,
      fullBackup: false,
      folder: "",
    };
    await desktop.plugin.saveSettings();
    const mobileApp = App.createMock();
    const sync = new SyncSimulator(desktop.app, mobileApp);
    await sync.deliver();
    const mobile = await startDevice(mobileApp);
    devices.push(desktop, mobile);
    const backupService = (
      mobile.plugin as unknown as {
        backupService: { backUpFeedList(): Promise<void> };
      }
    ).backupService;
    const backup = vi.spyOn(backupService, "backUpFeedList");

    await mobile.plugin.updateArticle(
      "a1",
      feedUrl("feed-a"),
      { starred: true },
      false,
    );
    await mobile.plugin.flushPendingWrites();
    backup.mockClear();
    mobile.app.vault.externalRename(
      shardPath("feed-a"),
      `${SHARD_FOLDER}/feed-a-staged.json`,
    );
    await settle();
    expect(mobile.plugin.isStagedArrivalReadOnly).toBe(true);

    const flushPendingDeletions = vi.spyOn(
      mobile.plugin.podcastDownloadService,
      "flushPendingDeletions",
    );
    mobile.plugin.onunload();
    await Promise.resolve();
    await Promise.resolve();
    expect(backup).not.toHaveBeenCalled();
    expect(flushPendingDeletions).not.toHaveBeenCalled();
  });

  it("loads a shard that arrives after startup for a feed that had none", async () => {
    const desktop = await savedDesktop([
      feed("feed-a", ["a1", "a2"]),
      feed("feed-b", ["b1", "b2"]),
    ]);
    const mobileApp = App.createMock();
    const sync = new SyncSimulator(desktop.app, mobileApp);
    await sync.deliver({
      only: [DATA_PATH, POINTER_PATH, shardPath("feed-a"), USER_STATE_PATH],
    });
    const mobile = await startDevice(mobileApp);
    devices.push(desktop, mobile);
    const loads = vi.spyOn(mobile.plugin, "loadSettings");

    expect(guidsOf(mobile, "feed-b")).toEqual([]);

    await sync.deliver({ only: [shardPath("feed-b")] });
    await settle();

    expect(loads).toHaveBeenCalledTimes(1);
    expect(guidsOf(mobile, "feed-b")).toEqual(["b1", "b2"]);
    expect(guidsOf(mobile, "feed-a")).toEqual(["a1", "a2"]);
  });

  it("lets a later data.json that lists no feeds win, and does not bring them back when an old shard lands after it or on the next save", async () => {
    const { desktop, mobile, sync } = await pairedDevices([
      feed("feed-a", ["a1", "a2"]),
    ]);
    desktop.plugin.settings.feeds = [];
    await desktop.plugin.saveSettings({ forceAllShards: true });
    const staleShard = mobile.app.vault.filesOnDisk.get(shardPath("feed-a"));
    if (staleShard === undefined) throw new Error("baseline shard missing");

    await sync.deliver({ only: [DATA_PATH] });
    await settle();
    expect(mobile.plugin.settings.feeds).toEqual([]);

    mobile.app.vault.externalWrite(shardPath("feed-a"), staleShard);
    await settle();
    expect(mobile.plugin.settings.feeds).toEqual([]);

    await mobile.plugin.saveSettings();
    const saved = JSON.parse(
      mobile.app.vault.filesOnDisk.get(DATA_PATH) ?? "{}",
    ) as Partial<RssDashboardSettings>;
    expect(saved.feeds).toEqual([]);
    expect(mobile.plugin.settings.feeds).toEqual([]);
  });

  it("reloads a shard a sync replaced by deleting then creating it, in separate events or in one", async () => {
    const { mobile } = await pairedDevices([feed("feed-a", ["a1", "a2"])]);
    const vault = mobile.app.vault;
    const path = shardPath("feed-a");
    const original = vault.filesOnDisk.get(path);
    if (original === undefined) throw new Error("baseline shard missing");
    const shard = JSON.parse(original);
    shard.items.push(item("feed-a", "a3"));

    // A delete alone raises no watched event: the articles stay as loaded.
    vault.externalDelete(path);
    await settle();
    expect(guidsOf(mobile, "feed-a")).toEqual(["a1", "a2"]);

    // The create that follows is new content, so it reloads.
    vault.externalWrite(path, JSON.stringify(shard));
    await settle();
    expect(guidsOf(mobile, "feed-a")).toEqual(["a1", "a2", "a3"]);

    // A delete and a create inside one watcher tick arrive as one modify.
    shard.items.push(item("feed-a", "a4"));
    vault.externalTick(() => {
      vault.externalDelete(path);
      vault.externalWrite(path, JSON.stringify(shard));
    });
    await settle();
    expect(guidsOf(mobile, "feed-a")).toEqual(["a1", "a2", "a3", "a4"]);
  });

  it("keeps the loaded articles and flags the shard missing after an external rename, and writes nothing over it", async () => {
    const { mobile } = await pairedDevices([feed("feed-a", ["a1", "a2"])]);
    const vault = mobile.app.vault;
    const renamed = `${SHARD_FOLDER}/feed-a-old.json`;

    // An external rename arrives as a create at the new path, then a delete.
    vault.externalRename(shardPath("feed-a"), renamed);
    await settle();
    expect(guidsOf(mobile, "feed-a")).toEqual(["a1", "a2"]);
    expect(mobile.plugin.getFeedShardHealth(feedOf(mobile, "feed-a")!)).toBe(
      "missing",
    );

    // A save must not recreate the shard: the renamed file may be the only
    // copy a sync client or the user is about to put back.
    await mobile.plugin.updateArticle(
      "a1",
      feedUrl("feed-a"),
      { read: true },
      false,
    );
    await mobile.plugin.saveSettings();
    expect(filesIn(vault, SHARD_FOLDER)).toEqual([renamed]);
  });

  it("loads the shard normally and clears the missing flag when it is renamed back", async () => {
    const { mobile } = await pairedDevices([feed("feed-a", ["a1", "a2"])]);
    const vault = mobile.app.vault;
    const renamed = `${SHARD_FOLDER}/feed-a-old.json`;

    vault.externalRename(shardPath("feed-a"), renamed);
    await settle();
    vault.externalRename(renamed, shardPath("feed-a"));
    await settle();

    expect(guidsOf(mobile, "feed-a")).toEqual(["a1", "a2"]);
    expect(
      mobile.plugin.getFeedShardHealth(feedOf(mobile, "feed-a")!),
    ).toBeNull();
    expect(filesIn(vault, SHARD_FOLDER)).toEqual([shardPath("feed-a")]);
  });

  it("blocks Repair while a required shard is missing and resumes after restoration", async () => {
    const { mobile } = await pairedDevices([feed("feed-a", ["a1", "a2"])]);
    const vault = mobile.app.vault;
    const renamed = `${SHARD_FOLDER}/feed-a-old.json`;

    vault.externalRename(shardPath("feed-a"), renamed);
    await settle();
    await mobile.plugin.repairVaultShards();

    expect(mobile.plugin.isStagedArrivalReadOnly).toBe(true);
    expect(filesIn(vault, SHARD_FOLDER)).toEqual([renamed]);
    expect(guidsOf(mobile, "feed-a")).toEqual(["a1", "a2"]);

    vault.externalRename(renamed, shardPath("feed-a"));
    await settle();
    expect(mobile.plugin.isStagedArrivalReadOnly).toBe(false);
    expect(filesIn(vault, SHARD_FOLDER)).toEqual([shardPath("feed-a")]);
  });

  it("keeps showing a shard another device deleted, and the next save writes it back", async () => {
    const { mobile } = await pairedDevices([feed("feed-a", ["a1", "a2"])]);
    const vault = mobile.app.vault;

    // Intended local-wins policy (#1440): a shard's absence never removes a
    // feed or its articles; only the feed list in data.json does. The watcher
    // subscribes to no delete event on purpose, since a reload would empty
    // the feed and a prompt rewrite could resurrect the shard of a feed whose
    // removal has not yet arrived.
    vault.externalDelete(shardPath("feed-a"));
    await settle();
    expect(guidsOf(mobile, "feed-a")).toEqual(["a1", "a2"]);

    await mobile.plugin.updateArticle(
      "a1",
      feedUrl("feed-a"),
      { read: true },
      false,
    );
    await mobile.plugin.saveSettings();
    expect(filesIn(vault, SHARD_FOLDER)).toEqual([shardPath("feed-a")]);
  });

  /** The desktop drops `feed-a`; its removing data.json is not yet delivered. */
  async function desktopRemovesFeedA(desktop: Device): Promise<void> {
    desktop.plugin.settings.feeds = [];
    await desktop.plugin.saveSettings({ forceAllShards: true });
  }

  function readOrThrow(vault: MockApp["vault"], path: string): string {
    const text = vault.filesOnDisk.get(path);
    if (text === undefined) throw new Error(`baseline missing: ${path}`);
    return text;
  }

  /** The feed-a shard as it is on disk, with one more article appended. */
  function feedAShardWithA3(vault: MockApp["vault"]): string {
    const shard = JSON.parse(readOrThrow(vault, shardPath("feed-a")));
    shard.items.push(item("feed-a", "a3"));
    return JSON.stringify(shard);
  }

  async function markA1Read(device: Device): Promise<void> {
    await device.plugin.updateArticle(
      "a1",
      feedUrl("feed-a"),
      { read: true },
      false,
    );
  }

  it("deletes the orphan shard on the next save after the data.json that removes its feed arrives, even when a save rewrote a deleted shard first", async () => {
    const { desktop, mobile, sync } = await pairedDevices([
      feed("feed-a", ["a1", "a2"]),
    ]);
    const vault = mobile.app.vault;
    await desktopRemovesFeedA(desktop);

    // The shard is deleted here and a save writes it back from memory.
    vault.externalDelete(shardPath("feed-a"));
    await settle();
    await markA1Read(mobile);
    await mobile.plugin.saveSettings();
    expect(filesIn(vault, SHARD_FOLDER)).toEqual([shardPath("feed-a")]);

    // The data.json that removes the feed lands afterwards and wins.
    await sync.deliver({ only: [DATA_PATH] });
    await settle();
    expect(mobile.plugin.settings.feeds).toEqual([]);

    // Hydration only records; the next shard-writing save deletes.
    expect(filesIn(vault, SHARD_FOLDER)).toEqual([shardPath("feed-a")]);
    await mobile.plugin.saveSettings();
    expect(filesIn(vault, SHARD_FOLDER)).toEqual([]);
  });

  it("deletes the shard this device read when the removing data.json arrives", async () => {
    const { desktop, mobile, sync } = await pairedDevices([
      feed("feed-a", ["a1", "a2"]),
    ]);
    await desktopRemovesFeedA(desktop);

    await sync.deliver({ only: [DATA_PATH] });
    await settle();
    await mobile.plugin.saveSettings();

    expect(filesIn(mobile.app.vault, SHARD_FOLDER)).toEqual([]);
  });

  it("keeps a shard another device rewrote before the removing data.json arrived", async () => {
    const { desktop, mobile, sync } = await pairedDevices([
      feed("feed-a", ["a1", "a2"]),
    ]);
    const vault = mobile.app.vault;
    const rewritten = feedAShardWithA3(vault);
    await desktopRemovesFeedA(desktop);

    // Both land inside one reload debounce, so this device never reads the
    // rewritten shard before the feed list drops its feed.
    vault.externalWrite(shardPath("feed-a"), rewritten);
    await sync.deliver({ only: [DATA_PATH] });
    await settle();
    expect(mobile.plugin.settings.feeds).toEqual([]);
    await mobile.plugin.saveSettings();

    expect(filesIn(vault, SHARD_FOLDER)).toEqual([shardPath("feed-a")]);
    expect(vault.filesOnDisk.get(shardPath("feed-a"))).toBe(rewritten);
  });

  it.each([
    { damage: "missing", expected: [] as string[] },
    { damage: "corrupt", expected: [shardPath("feed-a")] },
  ])(
    "deletes nothing and raises no error when the shard is $damage at save time",
    async ({ damage, expected }) => {
      const { desktop, mobile, sync } = await pairedDevices([
        feed("feed-a", ["a1", "a2"]),
      ]);
      const vault = mobile.app.vault;
      await desktopRemovesFeedA(desktop);
      await sync.deliver({ only: [DATA_PATH] });
      await settle();

      if (damage === "missing") {
        vault.externalDelete(shardPath("feed-a"));
      } else {
        vault.externalWrite(shardPath("feed-a"), "{ not json");
      }
      await settle();
      await expect(mobile.plugin.saveSettings()).resolves.not.toThrow();

      expect(filesIn(vault, SHARD_FOLDER)).toEqual(expected);
      expect(vault.filesOnDisk.get(shardPath("feed-a"))).toBe(
        damage === "missing" ? undefined : "{ not json",
      );
    },
  );

  it("leaves Shard storage v1 read-only, so a synced removal is not written and its shard is kept", async () => {
    const { desktop, mobile, sync } = await pairedDevices(
      [feed("feed-a", ["a1", "a2"])],
      "vault-shards",
    );

    // Seed the v1 shard the way a previous writable session would have left
    // it: pairedDevices can no longer create it by saving a deprecated mode.
    const shard = JSON.stringify({
      version: 1,
      feedId: "feed-a",
      feedUrl: feedUrl("feed-a"),
      updatedAt: 0,
      items: [item("feed-a", "a1"), item("feed-a", "a2")],
    });
    mobile.app.vault.filesOnDisk.set(shardPath("feed-a"), shard);

    // Another device removed the feed and synced a data.json that no longer
    // lists it. v1 is read-only, so this device writes that file directly
    // instead of producing it through a plugin save.
    desktop.app.vault.filesOnDisk.set(
      DATA_PATH,
      JSON.stringify(v2Settings([], "vault-shards")),
    );
    await sync.deliver({ only: [DATA_PATH] });
    await settle();

    expect(mobile.plugin.settings.feeds).toEqual([]);

    const saveDataMock = mobile.plugin.saveData as ReturnType<typeof vi.fn>;
    const savesBefore = saveDataMock.mock.calls.length;
    await mobile.plugin.saveSettings();

    expect(saveDataMock).toHaveBeenCalledTimes(savesBefore);
    expect(mobile.app.vault.filesOnDisk.get(DATA_PATH)).toBe(
      JSON.stringify(v2Settings([], "vault-shards")),
    );
    expect(mobile.app.vault.filesOnDisk.get(shardPath("feed-a"))).toBe(shard);
  });

  it("leaves the orphan shard after a restart, which the storage health check owns (#318)", async () => {
    const { desktop, mobile, sync } = await pairedDevices([
      feed("feed-a", ["a1", "a2"]),
    ]);
    const vault = mobile.app.vault;
    await desktopRemovesFeedA(desktop);
    await sync.deliver({ only: [DATA_PATH] });
    await settle();

    // The record is in memory only: a restarted plugin has no baseline.
    mobile.plugin.onunload();
    const restarted = await startDevice(mobile.app);
    devices.push(restarted);
    await restarted.plugin.saveSettings();

    expect(restarted.plugin.settings.feeds).toEqual([]);
    expect(filesIn(vault, SHARD_FOLDER)).toEqual([shardPath("feed-a")]);
  });

  it("deletes the shard of a feed removed on this device", async () => {
    const { mobile } = await pairedDevices([feed("feed-a", ["a1", "a2"])]);

    mobile.plugin.settings.feeds = [];
    await mobile.plugin.saveSettings();

    expect(filesIn(mobile.app.vault, SHARD_FOLDER)).toEqual([]);
  });

  it("keeps the articles of a feed a stale data.json hid when it returns and another device had changed its shard", async () => {
    const { mobile } = await pairedDevices([feed("feed-a", ["a1", "a2"])]);
    const vault = mobile.app.vault;
    const withFeedA = readOrThrow(vault, DATA_PATH);
    const rewritten = feedAShardWithA3(vault);
    // A file from before the feed was added: it does not list the feed, and it
    // records no delete, which would keep the feed deleted (#2259).
    const stale = { ...(JSON.parse(withFeedA) as object), feeds: [] };

    vault.externalWrite(DATA_PATH, JSON.stringify(stale));
    await settle();
    expect(mobile.plugin.settings.feeds).toEqual([]);
    vault.externalWrite(shardPath("feed-a"), rewritten);
    await settle();
    await mobile.plugin.saveSettings();

    vault.externalWrite(DATA_PATH, withFeedA);
    await settle();
    expect(guidsOf(mobile, "feed-a")).toEqual(["a1", "a2", "a3"]);
    await mobile.plugin.saveSettings();
    expect(guidsOf(mobile, "feed-a")).toEqual(["a1", "a2", "a3"]);
    expect(filesIn(vault, SHARD_FOLDER)).toEqual([shardPath("feed-a")]);
  });

  it("deletes an untouched shard while its feed is hidden, so the feed returns without articles", async () => {
    const { desktop, mobile, sync } = await pairedDevices([
      feed("feed-a", ["a1", "a2"]),
    ]);
    const vault = mobile.app.vault;
    const withFeedA = readOrThrow(vault, DATA_PATH);
    await desktopRemovesFeedA(desktop);

    await sync.deliver({ only: [DATA_PATH] });
    await settle();
    await mobile.plugin.saveSettings();
    expect(filesIn(vault, SHARD_FOLDER)).toEqual([]);

    // Pinned as decided in #1444 (exact-content check): a shard this device
    // left untouched is deleted, so a feed that a stale data.json hid comes
    // back without articles. Only a shard another device changed survives.
    vault.externalWrite(DATA_PATH, withFeedA);
    await settle();
    expect(guidsOf(mobile, "feed-a")).toEqual([]);
  });
});
