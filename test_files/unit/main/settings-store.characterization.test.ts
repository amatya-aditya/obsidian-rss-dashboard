/**
 * Characterization tests for the settings store in main.ts (#563).
 *
 * The settings store is everything that reads and writes the settings object
 * to disk: loading at startup and after a synced change (the bootstrap
 * pointer, the vault metadata location, the null-load and failed-load
 * guards, normalization and the startup save), saving through the metadata
 * location with their content recorded for the watcher, the watcher that reloads a synced
 * `data.json` or `user-state.json`, and moving the metadata location. These
 * tests pin what that does today, bugs included, through the plugin's public
 * surface, so the code can move into its own module (ADR 0015, step 7)
 * without these tests changing.
 *
 * Seams used here all stay on the plugin: `loadData`/`saveData`, captured
 * `vault.on` handlers, `initializeSettingsBackedServices()`, the backup
 * service, the refresh scheduler and the feed storage repository. Services
 * being rebuilt is observed through the identity of `plugin.feedParser`.
 */
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
  type MockInstance,
} from "vitest";
import { App, type PluginManifest } from "obsidian";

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
import { withSyncNonce } from "../../../src/services/storage-json";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type FeedItem,
  type RssDashboardSettings,
} from "../../../src/types/types";

type VaultHandler = (...args: unknown[]) => void;

interface VaultAdapterStub {
  read(path: string): Promise<string>;
  write(path: string, content: string): Promise<void>;
  exists(path: string): Promise<boolean>;
  mkdir(path: string): Promise<void>;
  remove(path: string): Promise<void>;
}

/** Members that stay on the plugin, reached here as test seams. */
interface PluginSeams {
  initializeSettingsBackedServices(): void;
  ensureAutoRefreshScheduler(): { reschedule(): void };
  backupService: { performAutoBackups(): Promise<void> };
  feedStorageRepository: {
    hydrateSettings(...args: unknown[]): Promise<unknown>;
    persistSettings(...args: unknown[]): Promise<unknown>;
    stageV2Destination(
      settings: RssDashboardSettings,
      fingerprint: string,
    ): Promise<void>;
  };
}

const PLUGIN_DIR = "plugins/rss-dashboard";
const VAULT_FOLDER = "Synced/RSS";
const UNREADABLE_WARNING =
  "Could not read plugin metadata from the configured vault folder. Settings were not loaded and nothing has been overwritten.";

function manifest(dir: string | undefined): PluginManifest {
  return {
    id: "rss-dashboard",
    name: "RSS Dashboard",
    version: "2.7.0",
    minAppVersion: "1.8.7",
    author: "test",
    description: "test",
    dir,
  };
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function vaultFiles(app: App): Map<string, string> {
  return (app.vault as unknown as { filesOnDisk: Map<string, string> })
    .filesOnDisk;
}

function feed(title: string, folder: string, extra: Partial<Feed> = {}): Feed {
  return {
    title,
    url: `https://example.com/${title}.xml`,
    folder,
    feedId: title,
    items: [],
    lastUpdated: 0,
    ...extra,
  };
}

function item(guid: string, title = "Item"): FeedItem {
  return {
    title,
    link: `https://example.com/${guid}`,
    description: "",
    pubDate: "2026-01-01T00:00:00Z",
    guid,
    read: false,
    starred: false,
    tags: [],
    feedTitle: "Feed",
    feedUrl: "https://example.com/rss.xml",
    coverImage: "",
  };
}

/**
 * Saved settings for an existing install on Shard storage v2, the writable
 * mode at the 3.0 cutoff (ADR 0024). The long startup delay keeps the
 * automatic refresh out of the timer tests.
 */
function savedSettings(
  overrides: Partial<RssDashboardSettings> = {},
): RssDashboardSettings {
  return {
    ...clone(DEFAULT_SETTINGS),
    lastShownVersion: "2.7.0",
    storageMode: "vault-shards-v2",
    startupRefreshDelaySeconds: 3600,
    ...overrides,
  };
}

function pointer(folder = VAULT_FOLDER): Record<string, unknown> {
  return {
    metadataStorageMode: "vault-location",
    metadataStorageFolder: folder,
    metadataStorageSchemaVersion: 2,
  };
}

describe("settings store (issue #563)", () => {
  let app: App;
  let plugin: RssDashboardPlugin;
  let storedData: unknown;
  let loadData: Mock<() => Promise<unknown>>;
  let saveData: Mock<(data: unknown) => Promise<void>>;
  let handlers: Record<string, VaultHandler>;
  let noticeSpy: MockInstance<typeof console.debug>;

  function adapter(): VaultAdapterStub {
    return app.vault.adapter as unknown as VaultAdapterStub;
  }

  function seams(): PluginSeams {
    return plugin as unknown as PluginSeams;
  }

  function notices(): string[] {
    return noticeSpy.mock.calls
      .filter((args) => args[0] === "[Stub Notice]")
      .map((args) => String(args[1]));
  }

  function savedPayloads(): Record<string, unknown>[] {
    return saveData.mock.calls.map(
      ([payload]) => payload as Record<string, unknown>,
    );
  }

  /** Reloads the watcher started, not counting the load in onload. */
  function watcherReloads(): number {
    return loadData.mock.calls.length - 1;
  }

  function createPlugin(
    data: unknown,
    dir: string | null = PLUGIN_DIR,
  ): RssDashboardPlugin {
    if (
      typeof data === "object" &&
      data !== null &&
      "storageMode" in data &&
      data.storageMode === "vault-shards-v2"
    ) {
      const settings = data as Partial<RssDashboardSettings>;
      const metadataFolder =
        settings.metadataStorageFolder?.trim() || ".rss-dashboard-data";
      vaultFiles(app).set(
        `${metadataFolder}/user-state.json`,
        JSON.stringify({ version: 5, states: {} }),
      );
      const storageFolder =
        settings.storageFolder?.trim() || ".rss-dashboard-data/feeds";
      for (const currentFeed of settings.feeds ?? []) {
        currentFeed.feedId ??= currentFeed.title;
        vaultFiles(app).set(
          `${storageFolder}/${currentFeed.feedId}.json`,
          JSON.stringify({
            version: 1,
            feedId: currentFeed.feedId,
            feedUrl: currentFeed.url,
            updatedAt: 0,
            items: currentFeed.items ?? [],
          }),
        );
      }
    }
    storedData = data;
    plugin = new RssDashboardPlugin(app, manifest(dir ?? undefined));
    loadData = vi.fn(() => Promise.resolve(clone(storedData)));
    saveData = vi.fn(() => Promise.resolve());
    plugin.loadData = loadData;
    plugin.saveData = saveData;
    return plugin;
  }

  async function writeVaultSettings(
    folder: string,
    settings: RssDashboardSettings,
  ): Promise<void> {
    await adapter().mkdir(folder);
    await adapter().write(`${folder}/data.json`, JSON.stringify(settings));
    await adapter().write(
      `${folder}/user-state.json`,
      JSON.stringify({ version: 5, states: {} }),
    );
    await adapter().mkdir(settings.storageFolder);
    for (const currentFeed of settings.feeds) {
      if (!currentFeed.feedId) continue;
      await adapter().write(
        `${settings.storageFolder}/${currentFeed.feedId}.json`,
        JSON.stringify({
          version: 1,
          feedId: currentFeed.feedId,
          feedUrl: currentFeed.url,
          updatedAt: 0,
          items: currentFeed.items,
        }),
      );
    }
  }

  beforeEach(() => {
    vi.restoreAllMocks();
    noticeSpy = vi.spyOn(console, "debug").mockImplementation(() => {});
    app = App.createMock();
    handlers = {};
    // Capture the vault watcher so tests can simulate synced changes.
    app.vault.on = vi.fn((event: string, callback: VaultHandler) => {
      handlers[event] = callback;
      return {};
    }) as unknown as typeof app.vault.on;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  // ─── Loading ──────────────────────────────────────────────────────────────

  describe("loading", () => {
    it("reads the full settings from the vault folder the bootstrap pointer names", async () => {
      await writeVaultSettings(
        VAULT_FOLDER,
        savedSettings({
          ...pointer(),
          refreshInterval: 45,
          feeds: [feed("from-vault", "RSS")],
        } as Partial<RssDashboardSettings>),
      );
      createPlugin(pointer());

      await plugin.loadSettings();

      expect(plugin.settings.refreshInterval).toBe(45);
      expect(plugin.settings.metadataStorageMode).toBe("vault-location");
      expect(plugin.settings.feeds.map((f) => f.title)).toEqual(["from-vault"]);
    });

    it("treats a missing data.json as a fresh install: no save, storage inside the plugin folder, and the release recorded", async () => {
      createPlugin(null);

      await plugin.loadSettings();

      expect(saveData).not.toHaveBeenCalled();
      expect(plugin.settings.lastShownVersion).toBe("2.7.0");
      expect(plugin.settings.metadataStorageFolder).toBe(`${PLUGIN_DIR}/data`);
      expect(plugin.settings.storageFolder).toBe(`${PLUGIN_DIR}/data/feeds`);
      // Nothing saved, so the services were not built either.
      expect(plugin.feedParser).toBeUndefined();
    });

    it("finds the plugin folder through the config folder when the manifest has no dir", async () => {
      createPlugin(null, null);

      await plugin.loadSettings();

      expect(plugin.settings.metadataStorageFolder).toBe(
        `${app.vault.configDir}/plugins/rss-dashboard/data`,
      );
      expect(plugin.settings.storageFolder).toBe(
        `${app.vault.configDir}/plugins/rss-dashboard/data/feeds`,
      );
    });

    it("lets a fresh install save after its null load", async () => {
      createPlugin(null);
      await plugin.loadSettings();
      const persist = vi.spyOn(
        seams().feedStorageRepository,
        "persistSettings",
      );

      await plugin.saveSettings();

      expect(persist).toHaveBeenCalledTimes(1);
    });

    describe("when a second device holds only the pointer to the plugin folder's data (#2034)", () => {
      it("flags the missing plugin-folder data and writes nothing", async () => {
        createPlugin(pointer(`${PLUGIN_DIR}/data`));
        const writeSpy = vi.spyOn(adapter(), "write");

        await plugin.loadSettings();

        expect(plugin.isPluginFolderDataMissing).toBe(true);
        expect(saveData).not.toHaveBeenCalled();
        expect(writeSpy).not.toHaveBeenCalled();
      });

      it("does not flag a missing user-chosen vault folder", async () => {
        createPlugin(pointer());

        await plugin.loadSettings();

        expect(plugin.isPluginFolderDataMissing).toBe(false);
      });

      it("does not flag a data.json that exists but cannot be read", async () => {
        createPlugin(pointer(`${PLUGIN_DIR}/data`));
        await adapter().mkdir(`${PLUGIN_DIR}/data`);
        await adapter().write(`${PLUGIN_DIR}/data/data.json`, "{ not json");

        await plugin.loadSettings();

        expect(plugin.isPluginFolderDataMissing).toBe(false);
      });

      it("matches a pointer written under another config folder name", async () => {
        createPlugin(pointer(".my-config/plugins/rss-dashboard/data"));

        await plugin.loadSettings();

        expect(plugin.isPluginFolderDataMissing).toBe(true);
      });

      it("does not flag a reload that keeps the feeds already shown", async () => {
        await writeVaultSettings(
          `${PLUGIN_DIR}/data`,
          savedSettings({
            ...pointer(`${PLUGIN_DIR}/data`),
            feeds: [feed("kept", "RSS")],
          } as Partial<RssDashboardSettings>),
        );
        createPlugin(pointer(`${PLUGIN_DIR}/data`));
        await plugin.loadSettings();
        await adapter().remove(`${PLUGIN_DIR}/data/data.json`);

        await plugin.loadSettings();

        expect(plugin.isPluginFolderDataMissing).toBe(false);
        expect(plugin.settings.feeds.map((f) => f.title)).toEqual(["kept"]);
      });

      it("clears the flag once the data arrives", async () => {
        createPlugin(pointer(`${PLUGIN_DIR}/data`));
        await plugin.loadSettings();
        await writeVaultSettings(
          `${PLUGIN_DIR}/data`,
          savedSettings(
            pointer(`${PLUGIN_DIR}/data`) as Partial<RssDashboardSettings>,
          ),
        );

        await plugin.loadSettings();

        expect(plugin.isPluginFolderDataMissing).toBe(false);
      });
    });

    describe("when a path names another config folder's plugin folder (#2028)", () => {
      const OTHER = ".other-config/plugins/rss-dashboard";

      it("reads the data from this device's plugin folder and writes nothing", async () => {
        await writeVaultSettings(
          `${PLUGIN_DIR}/data`,
          savedSettings({
            ...pointer(`${OTHER}/data`),
            storageFolder: `${OTHER}/data/feeds`,
            refreshInterval: 45,
          } as Partial<RssDashboardSettings>),
        );
        createPlugin(pointer(`${OTHER}/data`));
        const writeSpy = vi.spyOn(adapter(), "write");

        await plugin.loadSettings();

        expect(plugin.settings.refreshInterval).toBe(45);
        expect(plugin.settings.metadataStorageFolder).toBe(
          `${PLUGIN_DIR}/data`,
        );
        expect(plugin.settings.storageFolder).toBe(`${PLUGIN_DIR}/data/feeds`);
        expect(saveData).not.toHaveBeenCalled();
        expect(
          writeSpy.mock.calls.filter(([path]) =>
            String(path).endsWith("data.json"),
          ),
        ).toEqual([]);
      });

      it("never rewrites a vault folder the user chose that contains plugins/rss-dashboard", async () => {
        const chosen = "Notes/plugins/rss-dashboard";
        await writeVaultSettings(
          chosen,
          savedSettings({
            ...pointer(chosen),
            storageFolder: `${chosen}/feeds`,
          } as Partial<RssDashboardSettings>),
        );
        createPlugin(pointer(chosen));

        await plugin.loadSettings();

        expect(plugin.settings.metadataStorageFolder).toBe(chosen);
        expect(plugin.settings.storageFolder).toBe(`${chosen}/feeds`);
      });
    });

    describe("when the vault metadata the pointer names can't be read", () => {
      beforeEach(() => {
        createPlugin(pointer());
      });

      it("warns once, writes nothing, and keeps the pointer's location over the defaults", async () => {
        const writeSpy = vi.spyOn(adapter(), "write");

        await plugin.loadSettings();

        expect(notices()).toEqual([UNREADABLE_WARNING]);
        expect(saveData).not.toHaveBeenCalled();
        expect(writeSpy).not.toHaveBeenCalled();
        expect(plugin.settings.metadataStorageMode).toBe("vault-location");
        expect(plugin.settings.metadataStorageFolder).toBe(VAULT_FOLDER);
        // Not a fresh install: storage stays where the defaults put it, and
        // the release isn't recorded.
        expect(plugin.settings.storageFolder).toBe(
          DEFAULT_SETTINGS.storageFolder,
        );
        expect(plugin.settings.lastShownVersion).toBe(
          DEFAULT_SETTINGS.lastShownVersion,
        );
        expect(plugin.settings.feeds).not.toBe(DEFAULT_SETTINGS.feeds);
        // Treated like a null load: no startup save, so no services built.
        expect(plugin.feedParser).toBeUndefined();
      });

      it("skips the startup save even when the pointer's own fields would need one", async () => {
        // Legacy JSON storage has no user-state.json to wait for, so only
        // the unreadable-metadata guard keeps this load from saving.
        storedData = {
          ...pointer(),
          storageMode: "legacy-json",
          refreshInterval: -5,
        };

        await plugin.loadSettings();

        expect(plugin.feedParser).toBeUndefined();
      });

      it("blocks every save path until a later load succeeds", async () => {
        await plugin.loadSettings();
        const writeSpy = vi.spyOn(adapter(), "write");

        await plugin.saveSettings();
        await plugin.getMetadataSaveCallback()({ anything: true });
        await plugin.revertMetadataToPluginDefault();

        expect(saveData).not.toHaveBeenCalled();
        expect(writeSpy).not.toHaveBeenCalled();
        expect(plugin.settings.metadataStorageMode).toBe("vault-location");

        await writeVaultSettings(
          VAULT_FOLDER,
          savedSettings(pointer() as Partial<RssDashboardSettings>),
        );
        await plugin.loadSettings();
        // v2 skips `saveData` when the metadata is unchanged, so the reopened
        // gate is observed at the persistence seam instead.
        const persist = vi.spyOn(
          seams().feedStorageRepository,
          "persistSettings",
        );
        await plugin.saveSettings();

        expect(persist).toHaveBeenCalled();
      });

      describe("the lasting explanation (#2042)", () => {
        it("reports an absent file in a visible folder as absent, with that folder, and writes nothing", async () => {
          const writeSpy = vi.spyOn(adapter(), "write");

          await plugin.loadSettings();

          expect(plugin.settingsLoadIssue).toEqual({
            reason: "absent",
            folder: VAULT_FOLDER,
          });
          expect(saveData).not.toHaveBeenCalled();
          expect(writeSpy).not.toHaveBeenCalled();
        });

        it("reports a corrupt file as unreadable, with that folder, and writes nothing", async () => {
          await adapter().mkdir(VAULT_FOLDER);
          await adapter().write(`${VAULT_FOLDER}/data.json`, "{ nope");
          const writeSpy = vi.spyOn(adapter(), "write");

          await plugin.loadSettings();

          expect(plugin.settingsLoadIssue).toEqual({
            reason: "unreadable",
            folder: VAULT_FOLDER,
          });
          expect(plugin.isPluginFolderDataMissing).toBe(false);
          expect(saveData).not.toHaveBeenCalled();
          expect(writeSpy).not.toHaveBeenCalled();
        });

        it("keeps reporting the issue when a reload cannot read the folder and keeps the live settings", async () => {
          await writeVaultSettings(
            VAULT_FOLDER,
            savedSettings({
              ...pointer(),
              feeds: [feed("kept", "RSS")],
            } as Partial<RssDashboardSettings>),
          );
          await plugin.loadSettings();
          expect(plugin.settingsLoadIssue).toBeNull();
          await adapter().remove(`${VAULT_FOLDER}/data.json`);

          await plugin.loadSettings();

          expect(plugin.settingsLoadIssue?.reason).toBe("absent");
          expect(plugin.settings.feeds.map((f) => f.title)).toEqual(["kept"]);
        });

        it("clears the issue once a later load succeeds", async () => {
          await plugin.loadSettings();
          expect(plugin.settingsLoadIssue).not.toBeNull();
          await writeVaultSettings(
            VAULT_FOLDER,
            savedSettings(pointer() as Partial<RssDashboardSettings>),
          );

          await plugin.loadSettings();

          expect(plugin.settingsLoadIssue).toBeNull();
        });

        it("reports a load that throws as an error without naming a folder", async () => {
          vi.spyOn(
            seams().feedStorageRepository,
            "hydrateSettings",
          ).mockRejectedValue(new Error("boom"));

          await plugin.loadSettings();

          expect(plugin.settingsLoadIssue).toEqual({ reason: "error" });
        });
      });

      it("warns again only after a successful load in between", async () => {
        await plugin.loadSettings();
        await plugin.loadSettings();
        expect(notices()).toEqual([UNREADABLE_WARNING]);

        await writeVaultSettings(
          VAULT_FOLDER,
          savedSettings(pointer() as Partial<RssDashboardSettings>),
        );
        await plugin.loadSettings();
        await app.vault.adapter.remove(`${VAULT_FOLDER}/data.json`);
        await plugin.loadSettings();

        expect(notices()).toEqual([UNREADABLE_WARNING, UNREADABLE_WARNING]);
      });
    });

    describe("the startup save", () => {
      it("preserves the saved site-icon preference without saving unchanged settings", async () => {
        const settings = savedSettings();
        settings.display.useDomainIconsRss = false;
        delete (settings.display as unknown as Record<string, unknown>)
          .useDomainFavicons;
        createPlugin(settings);

        await plugin.loadSettings();

        expect(saveData).not.toHaveBeenCalled();
        expect(plugin.settings.display.useDomainIconsRss).toBe(false);
        expect("useDomainFavicons" in plugin.settings.display).toBe(false);
      });

      describe("when a load changes settings", () => {
        async function normalizedSettings(
          overrides: Partial<RssDashboardSettings> = {},
        ): Promise<RssDashboardSettings> {
          createPlugin(savedSettings(overrides));
          await plugin.loadSettings();
          // A deprecated vault is read-only, so there is no save to harvest a
          // normalized payload from; the load normalizes the live settings in
          // memory, which is what a subsequent load reads.
          return clone(plugin.settings);
        }

        it("doesn't save when loading changed nothing", async () => {
          const settings = await normalizedSettings();
          await adapter().mkdir(".rss-dashboard-data");
          await adapter().write(
            ".rss-dashboard-data/user-state.json",
            JSON.stringify({ version: 1, states: {} }),
          );
          createPlugin(settings);

          await plugin.loadSettings();

          expect(saveData).not.toHaveBeenCalled();
          // The recovery baseline needs the backup service, so the first load
          // builds the services even when it saves nothing (#1519).
          expect(plugin.feedParser).toBeDefined();
        });

        it("normalizes a legacy value in memory but saves nothing on a read-only vault", async () => {
          const settings = await normalizedSettings();
          createPlugin({
            ...settings,
            storageMode: "legacy-json",
            refreshInterval: -5,
          });

          await plugin.loadSettings();

          expect(saveData).not.toHaveBeenCalled();
          expect(plugin.settings.refreshInterval).toBe(0);
        });

        it("merges duplicate articles in memory but saves nothing on a read-only vault", async () => {
          const settings = await normalizedSettings();
          const item = {
            title: "Same",
            link: "https://example.com/same",
            description: "",
            pubDate: "2026-09-01T00:00:00Z",
            guid: "https://example.com/same",
            read: false,
            starred: false,
            tags: [],
            feedTitle: "dupes",
            feedUrl: "https://example.com/dupes.xml",
            coverImage: "",
          };
          const dupes = settings.feeds;
          dupes.push(
            feed("dupes", "Uncategorized", {
              items: [item, { ...item, read: true }],
            }),
          );
          const withDupes = await normalizedSettings({ feeds: dupes });
          expect(withDupes.feeds[0]?.items).toHaveLength(1);
          const raw = clone(withDupes);
          const [dupeFeed] = raw.feeds;
          if (dupeFeed) dupeFeed.items = [item, { ...item, read: true }];
          createPlugin({ ...raw, storageMode: "legacy-json" });

          await plugin.loadSettings();

          expect(saveData).not.toHaveBeenCalled();
          expect(plugin.settings.feeds[0]?.items).toHaveLength(1);
          expect(plugin.settings.feeds[0]?.items[0]?.read).toBe(true);
        });

        it("doesn't save a null load, even with user-state.json already there", async () => {
          // Rules out the missing-user-state guard, leaving only the null one.
          await adapter().mkdir(`${PLUGIN_DIR}/data`);
          await adapter().write(
            `${PLUGIN_DIR}/data/user-state.json`,
            JSON.stringify({ version: 1, states: {} }),
          );
          createPlugin(null);
          const persist = vi.spyOn(
            seams().feedStorageRepository,
            "persistSettings",
          );

          await plugin.loadSettings();

          expect(persist).not.toHaveBeenCalled();
        });

        /**
         * Makes hydration report a repair, so the load has a real reason to
         * save: in shard storage a normalized value alone is not one (#1519).
         */
        function hydrationRepairs(): void {
          const repository = seams().feedStorageRepository;
          const hydrate = repository.hydrateSettings.bind(repository);
          vi.spyOn(repository, "hydrateSettings").mockImplementation(
            async (...args: unknown[]) => ({
              ...((await hydrate(...args)) as Record<string, unknown>),
              didChange: true,
            }),
          );
        }

        it("doesn't save a Shard storage v2 load whose user-state.json hasn't arrived", async () => {
          const settings = await normalizedSettings();
          createPlugin({
            ...settings,
            storageMode: "vault-shards-v2",
            refreshInterval: -5,
          });
          vaultFiles(app).delete(
            `${settings.metadataStorageFolder}/user-state.json`,
          );
          hydrationRepairs();
          const persist = vi.spyOn(
            seams().feedStorageRepository,
            "persistSettings",
          );

          await plugin.loadSettings();

          expect(persist).not.toHaveBeenCalled();
          expect(plugin.settings.refreshInterval).toBe(0);
        });

        it("saves the same Shard storage v2 load once user-state.json is there", async () => {
          const settings = await normalizedSettings();
          await adapter().mkdir(".rss-dashboard-data");
          await adapter().write(
            ".rss-dashboard-data/user-state.json",
            JSON.stringify({ version: 1, states: {} }),
          );
          createPlugin({
            ...settings,
            storageMode: "vault-shards-v2",
            refreshInterval: -5,
          });
          hydrationRepairs();
          const persist = vi.spyOn(
            seams().feedStorageRepository,
            "persistSettings",
          );

          await plugin.loadSettings();

          expect(persist).toHaveBeenCalledTimes(1);
        });

        it("doesn't save a Shard storage v2 load whose only change is a normalized value, though it normalizes it in memory", async () => {
          const settings = await normalizedSettings();
          await adapter().mkdir(".rss-dashboard-data");
          await adapter().write(
            ".rss-dashboard-data/user-state.json",
            JSON.stringify({ version: 1, states: {} }),
          );
          createPlugin({
            ...settings,
            storageMode: "vault-shards-v2",
            refreshInterval: -5,
          });
          const persist = vi.spyOn(
            seams().feedStorageRepository,
            "persistSettings",
          );

          await plugin.loadSettings();

          // Persist could not write it: its metadata baseline is captured after
          // normalization, and the save only reopened every unchanged shard.
          expect(persist).not.toHaveBeenCalled();
          expect(plugin.settings.refreshInterval).toBe(0);
        });
      });
    });

    describe("after onload has built the services", () => {
      beforeEach(async () => {
        createPlugin(savedSettings());
        await plugin.onload();
      });

      afterEach(() => {
        plugin.onunload();
      });

      it("rebinds the services to the reloaded settings and keeps a queued background import", async () => {
        const parser = plugin.feedParser;
        const saver = plugin.articleSaver;
        plugin.backgroundImportQueue = [
          {
            title: "queued",
            url: "https://example.com/q.xml",
            folder: "",
            lastUpdated: 0,
          },
        ];

        await plugin.loadSettings();

        expect(plugin.feedParser).not.toBe(parser);
        expect(plugin.articleSaver).not.toBe(saver);
        expect(plugin.backgroundImportQueue.map((f) => f.url)).toEqual([
          "https://example.com/q.xml",
        ]);
      });

      it("asks the automatic refresh to reschedule after a load", async () => {
        const reschedule = vi.spyOn(
          seams().ensureAutoRefreshScheduler(),
          "reschedule",
        );

        await plugin.loadSettings();

        // The load reschedules once after replacing settings.
        expect(reschedule).toHaveBeenCalledTimes(1);
      });

      it("repairs a feed's missing folder on the first load and on reload", async () => {
        plugin.onunload();
        createPlugin(
          savedSettings({
            feeds: [feed("orphan", "Missing folder")],
            folders: [],
          }),
        );
        await plugin.onload();
        expect(plugin.settings.folders.map((f) => f.name)).toContain(
          "Missing folder",
        );

        await plugin.loadSettings();

        expect(plugin.settings.folders.map((f) => f.name)).toContain(
          "Missing folder",
        );
      });
    });

    describe("overlapping loads", () => {
      type Hydration = {
        didChange: boolean;
        shardCount: number;
        userStateLoaded: boolean;
      };
      const done: Hydration = {
        didChange: false,
        shardCount: 0,
        userStateLoaded: true,
      };

      function holdHydrations(): {
        spy: MockInstance;
        settle: Array<(outcome: Hydration | Error) => void>;
      } {
        const settle: Array<(outcome: Hydration | Error) => void> = [];
        const spy = vi
          .spyOn(seams().feedStorageRepository, "hydrateSettings")
          .mockImplementation(
            () =>
              new Promise((resolve, reject) => {
                settle.push((outcome) =>
                  outcome instanceof Error ? reject(outcome) : resolve(outcome),
                );
              }),
          );
        return { spy, settle };
      }

      it("keeps the newer load's settings without saving unchanged data when an older load finishes last", async () => {
        createPlugin(savedSettings({ refreshInterval: 10 }));
        const { spy, settle } = holdHydrations();

        const older = plugin.loadSettings();
        await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
        storedData = savedSettings({ refreshInterval: 20 });
        const newer = plugin.loadSettings();
        await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
        settle[1]?.(done);
        await newer;
        settle[0]?.(done);
        await older;

        expect(plugin.settings.refreshInterval).toBe(20);
        expect(savedPayloads()).toEqual([]);
      });

      it("blocks saves while a load is still running", async () => {
        createPlugin(savedSettings());
        await plugin.loadSettings();
        const { spy, settle } = holdHydrations();
        const persist = vi.spyOn(
          seams().feedStorageRepository,
          "persistSettings",
        );

        const loading = plugin.loadSettings();
        await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
        await plugin.saveSettings();
        expect(persist).not.toHaveBeenCalled();

        settle[0]?.(done);
        await loading;
      });

      it("drops an older load whose data arrives after a newer load finished", async () => {
        createPlugin(savedSettings({ refreshInterval: 10 }));
        let releaseOlder: ((data: unknown) => void) | undefined;
        loadData.mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              releaseOlder = resolve;
            }),
        );

        const older = plugin.loadSettings();
        storedData = savedSettings({ refreshInterval: 20 });
        await plugin.loadSettings();
        releaseOlder?.(savedSettings({ refreshInterval: 10 }));
        await older;

        expect(plugin.settings.refreshInterval).toBe(20);
      });

      it("ignores an older load's failure once a newer load has started", async () => {
        createPlugin(savedSettings({ refreshInterval: 10 }));
        const { spy, settle } = holdHydrations();

        const older = plugin.loadSettings();
        await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
        storedData = savedSettings({ refreshInterval: 20 });
        const newer = plugin.loadSettings();
        await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
        settle[0]?.(new Error("older failed"));
        await older;
        settle[1]?.(done);
        await newer;

        expect(notices()).toEqual([]);
        expect(plugin.settings.refreshInterval).toBe(20);
        await plugin.saveSettings();
        expect(saveData).toHaveBeenCalled();
      });
    });
  });

  // ─── A failed load (#447, fixed) ──────────────────────────────────────────

  describe("a failed load", () => {
    it("shows the error, falls back to a private copy of the defaults, and blocks every save path", async () => {
      createPlugin(savedSettings());
      loadData.mockRejectedValueOnce(new Error("Load failed"));
      const writeSpy = vi.spyOn(adapter(), "write");

      await plugin.loadSettings();
      const persist = vi.spyOn(
        seams().feedStorageRepository,
        "persistSettings",
      );

      expect(notices()).toEqual(["Error loading settings: Load failed"]);
      expect(plugin.settings).toEqual(DEFAULT_SETTINGS);
      expect(plugin.settings).not.toBe(DEFAULT_SETTINGS);
      expect(plugin.settings.display).not.toBe(DEFAULT_SETTINGS.display);

      await plugin.saveSettings();
      await plugin.getMetadataSaveCallback()({ anything: true });
      await plugin.migrateMetadataToVaultLocation();
      expect(persist).not.toHaveBeenCalled();
      expect(saveData).not.toHaveBeenCalled();
      expect(writeSpy).not.toHaveBeenCalled();
      // The move is skipped silently, with no "already using" notice.
      expect(notices()).toHaveLength(1);
      expect(plugin.settings.metadataStorageMode).toBe("plugin-default");
    });

    it("reports a thrown non-Error as an unknown error", async () => {
      createPlugin(savedSettings());
      loadData.mockRejectedValueOnce("nope");

      await plugin.loadSettings();

      expect(notices()).toEqual(["Error loading settings: Unknown error"]);
    });

    it("rebinds services that were already built to the fallback settings", async () => {
      createPlugin(savedSettings());
      await plugin.onload();
      const parser = plugin.feedParser;
      loadData.mockRejectedValueOnce(new Error("Reload failed"));

      await plugin.loadSettings();

      expect(plugin.feedParser).not.toBe(parser);
      await plugin.ensureFolderExists("After failure", { saveSettings: false });
      expect(plugin.settings.folders.map((f) => f.name)).toContain(
        "After failure",
      );
      plugin.onunload();
    });

    it("builds no services on a first load", async () => {
      createPlugin(savedSettings());
      loadData.mockRejectedValueOnce(new Error("Load failed"));

      await plugin.loadSettings();

      expect(plugin.feedParser).toBeUndefined();
    });
  });

  // ─── Saving ───────────────────────────────────────────────────────────────

  describe("saving", () => {
    it("writes the full settings through saveData when metadata is in the plugin folder", async () => {
      createPlugin(savedSettings());
      await plugin.loadSettings();
      saveData.mockClear();
      plugin.settings.refreshInterval = 120;

      await plugin.saveSettings();

      expect(saveData).toHaveBeenCalledTimes(1);
      expect(savedPayloads()[0]).toEqual(
        expect.objectContaining({
          refreshInterval: 120,
          metadataStorageMode: "plugin-default",
          feeds: [],
        }),
      );
    });

    it("writes pretty-printed data.json in the vault folder, then only the three-field bootstrap pointer", async () => {
      createPlugin(savedSettings());
      await plugin.loadSettings();
      saveData.mockClear();
      Object.assign(plugin.settings, pointer());
      let fileWhenPointerSaved: string | undefined;
      saveData.mockImplementation(async () => {
        fileWhenPointerSaved = await adapter().read(
          `${VAULT_FOLDER}/data.json`,
        );
      });

      await plugin.saveSettings();

      const written = await adapter().read(`${VAULT_FOLDER}/data.json`);
      expect(written.startsWith('{\n  "')).toBe(true);
      expect(JSON.parse(written)).toEqual(
        expect.objectContaining({
          ...pointer(),
          storageMode: "vault-shards-v2",
        }),
      );
      expect(fileWhenPointerSaved).toBe(written);
      expect(savedPayloads()).toEqual([pointer()]);
    });

    it.each([
      ["/Synced/RSS/", "Synced/RSS/data.json"],
      ["  ", ".rss-dashboard-data/data.json"],
    ])("normalizes the vault folder %j to %s", async (folder, expectedPath) => {
      createPlugin(savedSettings());
      await plugin.loadSettings();
      Object.assign(plugin.settings, pointer(folder));

      await plugin.saveSettings();

      expect(await adapter().exists(expectedPath)).toBe(true);
    });

    it("refuses a vault folder path that is a file, and saves no pointer", async () => {
      createPlugin(savedSettings());
      await plugin.loadSettings();
      saveData.mockClear();
      await adapter().mkdir("Synced");
      await adapter().write(VAULT_FOLDER, "not a folder");
      Object.assign(plugin.settings, pointer());

      await expect(plugin.saveSettings()).rejects.toThrow(
        `Metadata storage path points to a file, not a folder: ${VAULT_FOLDER}`,
      );
      expect(saveData).not.toHaveBeenCalled();
    });

    it("resolves the location when the callback runs, not when it was created", async () => {
      createPlugin(savedSettings());
      await plugin.loadSettings();
      saveData.mockClear();
      const callback = plugin.getMetadataSaveCallback();
      plugin.settings = { ...plugin.settings, ...pointer("Later") };

      await callback({ written: "as given" });

      expect(await adapter().read("Later/data.json")).toBe(
        JSON.stringify({ written: "as given" }, null, 2),
      );
      expect(savedPayloads()).toEqual([pointer("Later")]);
    });

    it("skips the pointer when a load starts while the vault copy is being written", async () => {
      createPlugin(savedSettings());
      await plugin.loadSettings();
      saveData.mockClear();
      Object.assign(plugin.settings, pointer());
      // The reload never finishes, so its flag stays set.
      loadData.mockImplementationOnce(() => new Promise(() => {}));
      const write = adapter().write.bind(adapter());
      vi.spyOn(adapter(), "write").mockImplementation(async (path, data) => {
        void plugin.loadSettings();
        await write(path, data);
      });

      await plugin.getMetadataSaveCallback()({ anything: true });

      expect(await adapter().exists(`${VAULT_FOLDER}/data.json`)).toBe(true);
      expect(saveData).not.toHaveBeenCalled();
    });

    it("passes its options to the storage repository", async () => {
      createPlugin(savedSettings());
      await plugin.loadSettings();
      const persist = vi.spyOn(
        seams().feedStorageRepository,
        "persistSettings",
      );

      await plugin.saveSettings({ forceAllShards: true });

      expect(persist).toHaveBeenCalledWith(
        plugin.settings,
        expect.any(Function),
        { forceAllShards: true },
      );
    });

    // Built by hand, as onload would, but without onload's startup save,
    // which would already have taken this session's backup snapshot.
    describe("with the services built and no save yet this session", () => {
      let backups: Mock<() => Promise<void>>;
      let reschedule: MockInstance;
      let order: string[];

      beforeEach(() => {
        createPlugin(null);
        plugin.settings = savedSettings({
          autoBackup: {
            backupDataJson: true,
            backupOpml: false,
            backupUserdata: false,
          },
        } as Partial<RssDashboardSettings>);
        seams().initializeSettingsBackedServices();
        order = [];
        saveData.mockImplementation(() => {
          order.push("saveData");
          return Promise.resolve();
        });
        backups = vi.fn(() => {
          order.push("backup");
          return Promise.resolve();
        });
        seams().backupService.performAutoBackups = backups;
        reschedule = vi
          .spyOn(seams().ensureAutoRefreshScheduler(), "reschedule")
          .mockImplementation(() => {
            order.push("reschedule");
          });
      });

      it("persists, then records the change for backup, then reschedules the automatic refresh", async () => {
        await plugin.saveSettings();
        await plugin.saveSettings();

        // One recovery snapshot per session; later saves wait for unload. The
        // second save rewrites no metadata, so only its reschedule is observed.
        expect(order).toEqual([
          "saveData",
          "backup",
          "reschedule",
          "reschedule",
        ]);
      });

      it("logs a failed backup and still resolves", async () => {
        const failure = new Error("disk full");
        backups.mockRejectedValueOnce(failure);
        const errorSpy = vi
          .spyOn(console, "error")
          .mockImplementation(() => {});

        await expect(plugin.saveSettings()).resolves.toBeUndefined();

        expect(errorSpy).toHaveBeenCalledWith(
          "[RSS Dashboard] Backup after save failed:",
          failure,
        );
        expect(reschedule).toHaveBeenCalledTimes(1);
      });

      it("rethrows a failed persist, with no backup and no reschedule", async () => {
        const failure = new Error("write failed");
        saveData.mockRejectedValueOnce(failure);

        await expect(plugin.saveSettings()).rejects.toBe(failure);

        expect(backups).not.toHaveBeenCalled();
        expect(reschedule).not.toHaveBeenCalled();
      });
    });
  });

  // ─── The metadata watcher ─────────────────────────────────────────────────

  describe("the metadata watcher", () => {
    let redraws: MockInstance;

    async function start(settings: RssDashboardSettings): Promise<void> {
      vi.useFakeTimers();
      createPlugin(settings);
      redraws = vi
        .spyOn(plugin, "refreshDashboardViews")
        .mockResolvedValue(undefined);
      await plugin.onload();
    }

    afterEach(() => {
      plugin.onunload();
    });

    describe("with metadata in the plugin folder", () => {
      beforeEach(async () => {
        await start(savedSettings({ storageMode: "vault-shards-v2" }));
      });

      it.each([
        ["modify", ".rss-dashboard-data/data.json", true],
        ["modify", ".rss-dashboard-data/user-state.json", true],
        ["create", ".rss-dashboard-data/data.json", true],
        ["modify", "/.rss-dashboard-data/data.json/", true],
        ["modify", `${PLUGIN_DIR}/data.json`, false],
        ["modify", ".rss-dashboard-data/feeds/feed-1.json", true],
        ["create", ".rss-dashboard-data/feeds/feed-1.json", true],
        ["modify", ".rss-dashboard-data/feeds/sub/feed-1.json", false],
        ["modify", ".rss-dashboard-data/feeds/feed-1.txt", false],
        ["delete", ".rss-dashboard-data/feeds/feed-1.json", false],
        ["modify", ".rss-dashboard-data/backup.json", false],
        ["modify", "notes/data.json", false],
      ])("on %s of %s, reloads: %s", async (event, path, reloads) => {
        if (path.endsWith("user-state.json")) {
          vaultFiles(app).set(
            path.replace(/^\//, ""),
            JSON.stringify({ version: 5, states: { changed: { read: true } } }),
          );
        }
        handlers[event]?.({ path });
        await vi.advanceTimersByTimeAsync(1_500);

        expect(watcherReloads()).toBe(reloads ? 1 : 0);
        expect(redraws).toHaveBeenCalledTimes(reloads ? 2 : 0);
      });

      it("accepts a bare path string, and ignores a file with no path", async () => {
        handlers.modify?.({ name: "data.json" });
        await vi.advanceTimersByTimeAsync(1_500);
        expect(watcherReloads()).toBe(0);

        handlers.modify?.(".rss-dashboard-data/data.json");
        await vi.advanceTimersByTimeAsync(1_500);
        expect(watcherReloads()).toBe(1);
      });

      it("reloads on a rename to or from a watched path", async () => {
        handlers.rename?.({ path: ".rss-dashboard-data/data.json" }, "a.json");
        await vi.advanceTimersByTimeAsync(1_500);
        vaultFiles(app).set(
          ".rss-dashboard-data/user-state.json",
          JSON.stringify({ version: 5, states: { changed: { read: true } } }),
        );
        handlers.rename?.(
          { path: "b.json" },
          ".rss-dashboard-data/user-state.json",
        );
        await vi.advanceTimersByTimeAsync(1_500);
        handlers.rename?.({ path: "c.json" }, "d.json");
        await vi.advanceTimersByTimeAsync(1_500);

        expect(watcherReloads()).toBe(2);
      });

      it("waits 1.5 s after the last event, restarting the wait on each one", async () => {
        handlers.modify?.({ path: ".rss-dashboard-data/data.json" });
        await vi.advanceTimersByTimeAsync(1_000);
        handlers.modify?.({ path: ".rss-dashboard-data/user-state.json" });
        await vi.advanceTimersByTimeAsync(1_499);
        expect(watcherReloads()).toBe(0);

        await vi.advanceTimersByTimeAsync(1);
        expect(watcherReloads()).toBe(1);
      });

      it("finishes the reload before redrawing the dashboards without saving unchanged settings", async () => {
        const order: string[] = [];
        saveData.mockImplementation(() => {
          order.push("saveData");
          return Promise.resolve();
        });
        redraws.mockImplementation(() => {
          order.push(`redraw:${plugin.settings.refreshInterval}`);
          return Promise.resolve();
        });
        storedData = savedSettings({
          refreshInterval: 77,
          storageMode: "vault-shards-v2",
        });

        handlers.modify?.({ path: ".rss-dashboard-data/data.json" });
        await vi.advanceTimersByTimeAsync(1_500);

        expect(order).toEqual(["redraw:0", "redraw:77"]);
      });

      it("reloads once for an external change right after the plugin's own save", async () => {
        Object.assign(plugin.settings, pointer(".rss-dashboard-data"));
        await plugin.saveSettings();

        await adapter().write(
          ".rss-dashboard-data/data.json",
          JSON.stringify(savedSettings({ refreshInterval: 91 })),
        );
        handlers.modify?.({ path: ".rss-dashboard-data/data.json" });
        await vi.advanceTimersByTimeAsync(1_500);

        expect(watcherReloads()).toBe(1);
      });

      it("skips the plugin's own save however late its events arrive", async () => {
        Object.assign(plugin.settings, pointer(".rss-dashboard-data"));
        await plugin.saveSettings();

        await vi.advanceTimersByTimeAsync(30_000);
        handlers.modify?.({ path: ".rss-dashboard-data/data.json" });
        handlers.create?.({ path: ".rss-dashboard-data/data.json" });
        await vi.advanceTimersByTimeAsync(1_500);

        expect(watcherReloads()).toBe(0);
      });

      it("skips a synced copy that differs only in key order, nonce or pad", async () => {
        Object.assign(plugin.settings, pointer(".rss-dashboard-data"));
        await plugin.saveSettings();
        const written = JSON.parse(
          await adapter().read(".rss-dashboard-data/data.json"),
        ) as Record<string, unknown>;

        await adapter().write(
          ".rss-dashboard-data/data.json",
          JSON.stringify(
            withSyncNonce(
              Object.fromEntries(Object.entries(written).reverse()),
            ),
          ),
        );
        handlers.modify?.({ path: ".rss-dashboard-data/data.json" });
        await vi.advanceTimersByTimeAsync(1_500);

        expect(watcherReloads()).toBe(0);
      });

      it("reloads when a watched file that held recorded content goes missing", async () => {
        Object.assign(plugin.settings, pointer(".rss-dashboard-data"));
        await plugin.saveSettings();

        await adapter().remove(".rss-dashboard-data/data.json");
        handlers.modify?.({ path: ".rss-dashboard-data/data.json" });
        await vi.advanceTimersByTimeAsync(1_500);

        expect(watcherReloads()).toBe(1);
      });

      it("reloads when a watched file becomes unparseable", async () => {
        Object.assign(plugin.settings, pointer(".rss-dashboard-data"));
        await plugin.saveSettings();

        await adapter().write(".rss-dashboard-data/data.json", "{not json");
        handlers.modify?.({ path: ".rss-dashboard-data/data.json" });
        await vi.advanceTimersByTimeAsync(1_500);

        expect(watcherReloads()).toBe(1);
      });

      it("keeps the record of a write that fails", async () => {
        Object.assign(plugin.settings, pointer(".rss-dashboard-data"));
        await plugin.saveSettings();
        const before = await adapter().read(".rss-dashboard-data/data.json");
        vi.spyOn(adapter(), "write").mockRejectedValueOnce(new Error("boom"));
        plugin.settings.refreshInterval = 123;
        await expect(plugin.saveSettings()).rejects.toThrow("boom");

        handlers.modify?.({ path: ".rss-dashboard-data/data.json" });
        await vi.advanceTimersByTimeAsync(1_500);

        expect(await adapter().read(".rss-dashboard-data/data.json")).toBe(
          before,
        );
        expect(watcherReloads()).toBe(0);
      });

      it("ignores the watched files the plugin itself writes while saving", async () => {
        Object.assign(plugin.settings, pointer(".rss-dashboard-data"));
        const write = adapter().write.bind(adapter());
        vi.spyOn(adapter(), "write").mockImplementation(async (path, data) => {
          await write(path, data);
          handlers.modify?.({ path });
        });

        await plugin.saveSettings();
        await vi.advanceTimersByTimeAsync(1_500);

        expect(watcherReloads()).toBe(0);
      });

      it("never runs a waiting reload after the plugin unloads", async () => {
        handlers.modify?.({ path: ".rss-dashboard-data/data.json" });
        plugin.onunload();

        await vi.advanceTimersByTimeAsync(5_000);

        expect(watcherReloads()).toBe(0);
        expect(redraws).not.toHaveBeenCalled();
      });
    });

    describe("feed shard watching (#1412)", () => {
      const feedId = "feed-1";
      const shardPath = `.rss-dashboard-data/feeds/${feedId}.json`;

      beforeEach(async () => {
        await adapter().mkdir(".rss-dashboard-data/feeds");
      });

      function makeShardJson(items: unknown[]): string {
        return JSON.stringify(
          {
            version: 2,
            feedId,
            feedUrl: "https://example.com/rss.xml",
            updatedAt: Date.now(),
            items,
          },
          null,
          2,
        );
      }

      it("reloads and redraws when an external modify brings new shard content", async () => {
        const initialShard = makeShardJson([
          { guid: "item-1", title: "Item 1" },
        ]);
        await adapter().write(shardPath, initialShard);

        const current = savedSettings({
          storageMode: "vault-shards-v2",
          feeds: [feed("Feed 1", "RSS", { feedId })],
        });
        await start(current);

        const updatedShard = makeShardJson([
          { guid: "item-1", title: "Item 1" },
          { guid: "item-2", title: "Item 2" },
        ]);
        await adapter().write(shardPath, updatedShard);

        handlers.modify?.({ path: shardPath });
        await vi.advanceTimersByTimeAsync(1_500);

        expect(watcherReloads()).toBe(1);
        expect(redraws).toHaveBeenCalledTimes(2);
        expect(plugin.settings.feeds[0]?.items).toHaveLength(2);
      });

      it("ignores a shard event when the file text matches the hydration baseline", async () => {
        const initialShard = makeShardJson([
          { guid: "item-1", title: "Item 1" },
        ]);
        await adapter().write(shardPath, initialShard);

        const current = savedSettings({
          storageMode: "vault-shards-v2",
          feeds: [feed("Feed 1", "RSS", { feedId })],
        });
        await start(current);

        handlers.modify?.({ path: shardPath });
        await vi.advanceTimersByTimeAsync(1_500);

        expect(watcherReloads()).toBe(0);
        expect(redraws).not.toHaveBeenCalled();
      });

      it("does not reload on the plugin's own shard writes", async () => {
        const initialShard = makeShardJson([
          { guid: "item-1", title: "Item 1" },
        ]);
        await adapter().write(shardPath, initialShard);

        const current = savedSettings({
          storageMode: "vault-shards-v2",
          feeds: [
            feed("Feed 1", "RSS", {
              feedId,
              items: [item("item-1", "Item 1")],
            }),
          ],
        });
        await start(current);

        // Simulate plugin updating items and saving
        plugin.settings.feeds[0].items = [
          item("item-1", "Item 1"),
          item("item-2", "Item 2"),
        ];
        await plugin.saveSettings();

        // Shard write fires modify event
        handlers.modify?.({ path: shardPath });
        await vi.advanceTimersByTimeAsync(1_500);

        expect(watcherReloads()).toBe(0);
      });

      it("reloads when a synced shard changes right after a plugin save", async () => {
        const initialShard = makeShardJson([
          { guid: "item-1", title: "Item 1" },
        ]);
        await adapter().write(shardPath, initialShard);

        const current = savedSettings({
          storageMode: "vault-shards-v2",
          feeds: [feed("Feed 1", "RSS", { feedId })],
        });
        await start(current);

        await plugin.saveSettings();

        const updatedShard = makeShardJson([
          { guid: "item-2", title: "Item 2" },
        ]);
        await adapter().write(shardPath, updatedShard);

        handlers.modify?.({ path: shardPath });
        await vi.advanceTimersByTimeAsync(1_500);

        expect(watcherReloads()).toBe(1);
      });

      it("collapses a burst of multiple shard events and a data.json event inside 1.5 s into one reload", async () => {
        const current = savedSettings({
          storageMode: "vault-shards-v2",
          feeds: [
            feed("Feed 1", "RSS", { feedId: "feed-1" }),
            feed("Feed 2", "RSS", { feedId: "feed-2" }),
          ],
        });
        await start(current);

        await adapter().write(
          ".rss-dashboard-data/feeds/feed-1.json",
          makeShardJson([{ guid: "item-1" }]),
        );
        await adapter().write(
          ".rss-dashboard-data/feeds/feed-2.json",
          makeShardJson([{ guid: "item-2" }]),
        );

        handlers.modify?.({ path: ".rss-dashboard-data/feeds/feed-1.json" });
        await vi.advanceTimersByTimeAsync(500);
        handlers.modify?.({ path: ".rss-dashboard-data/feeds/feed-2.json" });
        await vi.advanceTimersByTimeAsync(500);
        handlers.modify?.({ path: ".rss-dashboard-data/data.json" });
        await vi.advanceTimersByTimeAsync(1_499);
        expect(watcherReloads()).toBe(0);

        await vi.advanceTimersByTimeAsync(1);
        expect(watcherReloads()).toBe(1);
      });

      it.each(["legacy-json", "vault-shards"] as const)(
        "does not react to shard paths in %s mode",
        async (storageMode) => {
          const current = savedSettings({
            storageMode,
            feeds: [feed("Feed 1", "RSS", { feedId })],
          });
          await start(current);

          handlers.modify?.({ path: shardPath });
          await vi.advanceTimersByTimeAsync(1_500);

          expect(watcherReloads()).toBe(0);
        },
      );
    });

    it("watches the configured vault folder, not the default one, and reads it at event time", async () => {
      await writeVaultSettings(
        VAULT_FOLDER,
        savedSettings(pointer() as Partial<RssDashboardSettings>),
      );
      await start(pointer() as unknown as RssDashboardSettings);
      // An external change to the vault copy reloads; the content this device
      // loaded does not (#1413).
      handlers.modify?.({ path: `${VAULT_FOLDER}/data.json` });
      await vi.advanceTimersByTimeAsync(1_500);
      expect(watcherReloads()).toBe(0);

      await writeVaultSettings(
        VAULT_FOLDER,
        savedSettings({
          ...pointer(),
          refreshInterval: 61,
        } as Partial<RssDashboardSettings>),
      );
      handlers.modify?.({ path: `${VAULT_FOLDER}/data.json` });
      await vi.advanceTimersByTimeAsync(1_500);
      expect(watcherReloads()).toBe(1);

      handlers.modify?.({ path: ".rss-dashboard-data/data.json" });
      await vi.advanceTimersByTimeAsync(1_500);
      expect(watcherReloads()).toBe(1);

      await adapter().write(
        `${VAULT_FOLDER}/user-state.json`,
        JSON.stringify({ version: 5, states: { changed: { read: true } } }),
      );
      handlers.modify?.({ path: `/${VAULT_FOLDER}/user-state.json` });
      await vi.advanceTimersByTimeAsync(1_500);
      expect(watcherReloads()).toBe(2);

      plugin.settings.metadataStorageFolder = "/Elsewhere/";
      handlers.modify?.({ path: "Elsewhere/data.json" });
      await vi.advanceTimersByTimeAsync(1_500);
      expect(watcherReloads()).toBe(3);
    });

    it("reloads a synced X that returns after Y, once the reload recorded Y (#1413)", async () => {
      const folderFile = `${VAULT_FOLDER}/data.json`;
      const variant = (refreshInterval: number) =>
        savedSettings({
          ...pointer(),
          refreshInterval,
        } as Partial<RssDashboardSettings>);
      await writeVaultSettings(VAULT_FOLDER, variant(30));
      await start(pointer() as unknown as RssDashboardSettings);
      await plugin.saveSettings();
      const wrote = await adapter().read(folderFile);
      const reloadsBefore = watcherReloads();

      await adapter().write(folderFile, JSON.stringify(variant(61)));
      handlers.modify?.({ path: folderFile });
      await vi.advanceTimersByTimeAsync(1_500);
      expect(watcherReloads()).toBe(reloadsBefore + 1);

      await adapter().write(folderFile, wrote);
      handlers.modify?.({ path: folderFile });
      await vi.advanceTimersByTimeAsync(1_500);
      expect(watcherReloads()).toBe(reloadsBefore + 2);
    });

    it("skips the plugin's own user-state.json save, and reloads an external edit right after it (#1413)", async () => {
      await start(
        savedSettings({
          ...pointer(),
          storageMode: "vault-shards-v2",
        } as Partial<RssDashboardSettings>),
      );
      const path = `${VAULT_FOLDER}/user-state.json`;
      const settings = savedSettings({
        ...pointer(),
        storageMode: "vault-shards-v2",
        feeds: [
          feed("a", "RSS", {
            feedId: "feed-a",
            items: [
              {
                id: "i1",
                guid: "g1",
                title: "t",
                link: "https://example.com/1",
                description: "",
                pubDate: new Date(0).toISOString(),
                read: false,
                starred: true,
                tags: [],
                saved: false,
                mediaType: "article",
              } as unknown as Feed["items"][number],
            ],
          }),
        ],
      });
      const repository = (
        plugin as unknown as {
          feedStorageRepository: {
            saveUserStateFromFeeds(
              settings: RssDashboardSettings,
            ): Promise<void>;
          };
        }
      ).feedStorageRepository;
      await repository.saveUserStateFromFeeds(settings);
      expect(await adapter().exists(path)).toBe(true);
      const reloadsBefore = watcherReloads();

      handlers.create?.({ path: `${path}.tmp` });
      handlers.rename?.({ path }, `${path}.tmp`);
      handlers.modify?.({ path });
      await vi.advanceTimersByTimeAsync(1_500);
      expect(watcherReloads()).toBe(reloadsBefore);

      const external = JSON.parse(await adapter().read(path)) as {
        states: Record<string, { read?: boolean }>;
      };
      for (const entry of Object.values(external.states)) entry.read = true;
      await adapter().write(path, JSON.stringify(external));
      handlers.modify?.({ path });
      await vi.advanceTimersByTimeAsync(1_500);
      expect(watcherReloads()).toBe(reloadsBefore + 1);
    });

    it("reloads a returning copy of old content after a failed read dropped the record (#1413)", async () => {
      const file = `${VAULT_FOLDER}/data.json`;
      await writeVaultSettings(
        VAULT_FOLDER,
        savedSettings(pointer() as Partial<RssDashboardSettings>),
      );
      await start(pointer() as unknown as RssDashboardSettings);
      const original = await adapter().read(file);
      await adapter().remove(file);
      handlers.modify?.({ path: file });
      await vi.advanceTimersByTimeAsync(1_500);
      const reloadsBefore = watcherReloads();

      await adapter().write(file, original);
      handlers.create?.({ path: file });
      await vi.advanceTimersByTimeAsync(1_500);

      expect(watcherReloads()).toBe(reloadsBefore + 1);
    });

    it("keeps the settings already in memory when a reload can't read the vault folder", async () => {
      await writeVaultSettings(
        VAULT_FOLDER,
        savedSettings({
          ...pointer(),
          refreshInterval: 77,
          feeds: [feed("kept", "RSS")],
        } as Partial<RssDashboardSettings>),
      );
      await start(pointer() as unknown as RssDashboardSettings);
      // A startup save opens the watcher's own-write window; let it expire so
      // the assertion is about the reload.
      await vi.advanceTimersByTimeAsync(3_000);
      await adapter().remove(`${VAULT_FOLDER}/data.json`);

      handlers.modify?.({ path: `${VAULT_FOLDER}/data.json` });
      await vi.advanceTimersByTimeAsync(1_500);

      expect(watcherReloads()).toBe(1);
      expect(notices()).toEqual([UNREADABLE_WARNING]);
      expect(plugin.settings.refreshInterval).toBe(77);
      expect(plugin.settings.feeds.map((kept) => kept.title)).toEqual(["kept"]);

      // The failed reload blocks saving, so it cannot overwrite the copy the
      // plugin still holds with the defaults it would have swapped in.
      saveData.mockClear();
      await plugin.saveSettings();
      expect(saveData).not.toHaveBeenCalled();
    });

    it("registers no watcher when the vault has no event API", async () => {
      vi.useFakeTimers();
      createPlugin(savedSettings());
      (app.vault as unknown as { on: unknown }).on = undefined;
      const registerEvent = vi.spyOn(plugin, "registerEvent");

      await expect(plugin.onload()).resolves.toBeUndefined();

      // The import announcer, active-leaf-change handler and the two tag chip
      // radius listeners (radius changed, window opened), plus podcast and
      // YouTube timestamp link listeners for new windows.
      expect(registerEvent).toHaveBeenCalledTimes(6);
    });
  });

  // ─── An external settings change (#1400) ──────────────────────────────────

  describe("an external settings change", () => {
    let reloads: MockInstance;
    let redraws: MockInstance;

    async function start(
      settings: RssDashboardSettings,
      dir: string | null = PLUGIN_DIR,
    ): Promise<void> {
      vi.useFakeTimers();
      createPlugin(settings, dir);
      reloads = vi.spyOn(plugin, "loadSettings");
      redraws = vi
        .spyOn(plugin, "refreshDashboardViews")
        .mockResolvedValue(undefined);
      await plugin.onload();
      // The startup load is not a reaction to an external change.
      reloads.mockClear();
    }

    /** The same snapshot as Obsidian Sync would hand over: another key order. */
    function reorderKeys<T>(value: T): T {
      if (Array.isArray(value)) {
        return value.map((entry) => reorderKeys(entry)) as unknown as T;
      }
      if (value !== null && typeof value === "object") {
        return Object.fromEntries(
          Object.entries(value as Record<string, unknown>)
            .reverse()
            .map(([key, entry]) => [key, reorderKeys(entry)]),
        ) as T;
      }
      return value;
    }

    afterEach(() => {
      plugin.onunload();
    });

    it("reloads once after 1.5 s and redraws when the plugin's data.json differs", async () => {
      await start(savedSettings());
      storedData = savedSettings({ refreshInterval: 77 });

      await plugin.onExternalSettingsChange();
      await vi.advanceTimersByTimeAsync(1_499);
      expect(reloads).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);
      expect(reloads).toHaveBeenCalledTimes(1);
      expect(redraws).toHaveBeenCalledTimes(2);
      expect(plugin.settings.refreshInterval).toBe(77);
    });

    it("doesn't reload for the same content in another key order or with new sync stamps", async () => {
      await start(savedSettings());
      storedData = reorderKeys(withSyncNonce(clone(savedSettings())));

      await plugin.onExternalSettingsChange();
      await vi.advanceTimersByTimeAsync(1_500);

      expect(reloads).not.toHaveBeenCalled();
      expect(redraws).not.toHaveBeenCalled();
    });

    it("doesn't reload when the callback follows the plugin's own save", async () => {
      await start(savedSettings());
      saveData.mockImplementation((data) => {
        // Obsidian's saveData writes the file the next loadData would read.
        storedData = clone(data);
        return Promise.resolve();
      });
      plugin.settings.refreshInterval = 120;
      await plugin.saveSettings();

      await plugin.onExternalSettingsChange();
      await vi.advanceTimersByTimeAsync(1_500);

      expect(reloads).not.toHaveBeenCalled();
    });

    it("reloads when the callback's content differs from the last write", async () => {
      await start(savedSettings());
      storedData = savedSettings({ refreshInterval: 88 });

      await plugin.onExternalSettingsChange();
      await vi.advanceTimersByTimeAsync(1_500);

      expect(reloads).toHaveBeenCalledTimes(1);
      expect(plugin.settings.refreshInterval).toBe(88);
    });

    it("shares one reload when a second change arrives during the wait", async () => {
      await start(savedSettings());

      storedData = savedSettings({ refreshInterval: 66 });
      await plugin.onExternalSettingsChange();
      await vi.advanceTimersByTimeAsync(1_000);
      storedData = savedSettings({ refreshInterval: 77 });
      await plugin.onExternalSettingsChange();
      await vi.advanceTimersByTimeAsync(1_499);
      expect(reloads).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);
      expect(reloads).toHaveBeenCalledTimes(1);
      expect(plugin.settings.refreshInterval).toBe(77);
    });

    it("shares one reload with a vault watcher event inside the wait", async () => {
      await start(savedSettings());
      storedData = savedSettings({ refreshInterval: 77 });

      handlers.modify?.({ path: ".rss-dashboard-data/data.json" });
      await plugin.onExternalSettingsChange();
      await vi.advanceTimersByTimeAsync(1_500);

      expect(reloads).toHaveBeenCalledTimes(1);
    });

    it("restores the previous comparison baseline after a failed save", async () => {
      await start(savedSettings());
      plugin.settings.refreshInterval = 120;
      saveData.mockRejectedValueOnce(new Error("write failed"));

      await expect(plugin.saveSettings()).rejects.toThrow("write failed");

      await plugin.onExternalSettingsChange();
      await vi.advanceTimersByTimeAsync(1_500);

      expect(reloads).not.toHaveBeenCalled();
    });

    it("keeps the current settings and blocks saves when the synced pointer names an unreadable folder", async () => {
      await writeVaultSettings(
        VAULT_FOLDER,
        savedSettings({
          ...pointer(),
          refreshInterval: 77,
          feeds: [feed("kept", "RSS")],
        } as Partial<RssDashboardSettings>),
      );
      await start(pointer() as unknown as RssDashboardSettings);
      storedData = pointer("Missing/RSS");

      await plugin.onExternalSettingsChange();
      await vi.advanceTimersByTimeAsync(1_500);

      expect(reloads).toHaveBeenCalledTimes(1);
      expect(redraws).toHaveBeenCalledTimes(2);
      expect(notices()).toEqual([UNREADABLE_WARNING]);
      expect(plugin.settings.metadataStorageFolder).toBe(VAULT_FOLDER);
      expect(plugin.settings.refreshInterval).toBe(77);
      expect(plugin.settings.feeds.map((kept) => kept.title)).toEqual(["kept"]);

      saveData.mockClear();
      await plugin.saveSettings();
      expect(saveData).not.toHaveBeenCalled();
    });

    it("recovers when the pending folder's data.json arrives", async () => {
      await writeVaultSettings(
        VAULT_FOLDER,
        savedSettings({
          ...pointer(),
          refreshInterval: 77,
          feeds: [feed("kept", "RSS")],
        } as Partial<RssDashboardSettings>),
      );
      await start(pointer() as unknown as RssDashboardSettings);
      await vi.advanceTimersByTimeAsync(3_000);
      storedData = pointer("Missing/RSS");
      await plugin.onExternalSettingsChange();
      await vi.advanceTimersByTimeAsync(1_500);
      expect(reloads).toHaveBeenCalledTimes(1);
      expect(plugin.settings.metadataStorageFolder).toBe(VAULT_FOLDER);
      expect(plugin.settings.feeds.map((kept) => kept.title)).toEqual(["kept"]);

      // The pointer moved to a folder that did not exist yet; Sync delivers
      // its data.json later. The old settings still name the previous
      // folder, so only the pending folder makes this event match.
      await writeVaultSettings(
        "Missing/RSS",
        savedSettings({
          ...pointer("Missing/RSS"),
          refreshInterval: 99,
          feeds: [feed("new", "RSS")],
        } as Partial<RssDashboardSettings>),
      );
      handlers.create?.({ path: "Missing/RSS/data.json" });
      await vi.advanceTimersByTimeAsync(1_500);

      expect(reloads).toHaveBeenCalledTimes(2);
      expect(plugin.settings.metadataStorageFolder).toBe("Missing/RSS");
      expect(plugin.settings.refreshInterval).toBe(99);
      expect(plugin.settings.feeds.map((next) => next.title)).toEqual(["new"]);

      // The successful load opened the write gate again. v2 skips `saveData`
      // when the metadata is unchanged, so observe the reopened gate at the
      // persistence seam.
      const persist = vi.spyOn(
        seams().feedStorageRepository,
        "persistSettings",
      );
      await plugin.saveSettings();
      expect(persist).toHaveBeenCalled();
    });

    it("still reloads for an event in the old folder while a pending folder is set", async () => {
      await writeVaultSettings(
        VAULT_FOLDER,
        savedSettings({
          ...pointer(),
          refreshInterval: 77,
          feeds: [feed("kept", "RSS")],
        } as Partial<RssDashboardSettings>),
      );
      await start(pointer() as unknown as RssDashboardSettings);
      await vi.advanceTimersByTimeAsync(3_000);
      storedData = pointer("Missing/RSS");
      await plugin.onExternalSettingsChange();
      await vi.advanceTimersByTimeAsync(1_500);
      expect(reloads).toHaveBeenCalledTimes(1);

      await writeVaultSettings(
        VAULT_FOLDER,
        savedSettings({
          ...pointer(),
          refreshInterval: 77,
          feeds: [feed("kept", "RSS"), feed("added", "RSS")],
        } as Partial<RssDashboardSettings>),
      );
      handlers.modify?.({ path: `${VAULT_FOLDER}/data.json` });
      await vi.advanceTimersByTimeAsync(1_500);

      expect(reloads).toHaveBeenCalledTimes(2);
      expect(plugin.settings.refreshInterval).toBe(77);
    });

    it("reloads for the plugin's own data.json through the callback, not the vault watcher", async () => {
      await start(savedSettings());

      // Obsidian doesn't index the config folder, so a watcher event for it
      // is not a signal the plugin can rely on (probe #1403, row c1).
      handlers.modify?.({ path: `${PLUGIN_DIR}/data.json` });
      await vi.advanceTimersByTimeAsync(1_500);
      expect(reloads).not.toHaveBeenCalled();

      storedData = savedSettings({ refreshInterval: 77 });
      await plugin.onExternalSettingsChange();
      await vi.advanceTimersByTimeAsync(1_500);

      expect(reloads).toHaveBeenCalledTimes(1);
      expect(plugin.settings.refreshInterval).toBe(77);
    });
  });

  // ─── Moving the metadata location ─────────────────────────────────────────

  describe("moving metadata to a vault folder", () => {
    beforeEach(async () => {
      createPlugin(
        savedSettings({
          metadataStorageFolder: VAULT_FOLDER,
          feeds: [feed("kept", "RSS")],
        }),
      );
      await plugin.loadSettings();
      saveData.mockClear();
    });

    it("copies the settings there, switches to the vault location, saves the pointer, and says where", async () => {
      const writes: Array<{ path: string; mode: unknown }> = [];
      const write = adapter().write.bind(adapter());
      vi.spyOn(adapter(), "write").mockImplementation(async (path, data) => {
        writes.push({
          path,
          mode: (JSON.parse(data) as Record<string, unknown>)
            .metadataStorageMode,
        });
        await write(path, data);
      });

      await plugin.migrateMetadataToVaultLocation();

      // The copy goes out before the switch, then the save rewrites it.
      expect(writes).toEqual([
        { path: `${VAULT_FOLDER}/data.json`, mode: "plugin-default" },
        { path: `${VAULT_FOLDER}/data.json`, mode: "vault-location" },
      ]);
      expect(plugin.settings.metadataStorageMode).toBe("vault-location");
      expect(savedPayloads()).toEqual([
        {
          metadataStorageMode: "vault-location",
          metadataStorageFolder: VAULT_FOLDER,
          metadataStorageSchemaVersion:
            DEFAULT_SETTINGS.metadataStorageSchemaVersion,
        },
      ]);
      const stored = JSON.parse(
        await adapter().read(`${VAULT_FOLDER}/data.json`),
      ) as RssDashboardSettings;
      expect(stored.feeds.map((f) => f.title)).toEqual(["kept"]);
      expect(notices()).toEqual([
        `Metadata migrated to vault location: ${VAULT_FOLDER}`,
      ]);
    });

    it("uses the default vault folder when none is set", async () => {
      plugin.settings.metadataStorageFolder = "";

      await plugin.migrateMetadataToVaultLocation();

      expect(await adapter().exists(".rss-dashboard-data/data.json")).toBe(
        true,
      );
      expect(notices()).toEqual([
        "Metadata migrated to vault location: .rss-dashboard-data",
      ]);
    });

    it("says so and changes nothing when metadata is already in the vault", async () => {
      plugin.settings.metadataStorageMode = "vault-location";
      const writeSpy = vi.spyOn(adapter(), "write");

      await plugin.migrateMetadataToVaultLocation();

      expect(notices()).toEqual([
        "Already using vault location for metadata storage",
      ]);
      expect(writeSpy).not.toHaveBeenCalled();
      expect(saveData).not.toHaveBeenCalled();
    });

    it("stays in the plugin folder, says why, and rethrows when the folder path is a file", async () => {
      await adapter().mkdir("Synced");
      await adapter().write(VAULT_FOLDER, "not a folder");

      await expect(plugin.migrateMetadataToVaultLocation()).rejects.toThrow(
        "points to a file",
      );

      expect(plugin.settings.metadataStorageMode).toBe("plugin-default");
      expect(saveData).not.toHaveBeenCalled();
      expect(notices()).toEqual([
        `Vault migration failed: Metadata storage path points to a file, not a folder: ${VAULT_FOLDER}`,
      ]);
    });

    it("switches back when the save after the switch fails", async () => {
      saveData.mockRejectedValueOnce(new Error("pointer failed"));

      await expect(plugin.migrateMetadataToVaultLocation()).rejects.toThrow(
        "pointer failed",
      );

      expect(plugin.settings.metadataStorageMode).toBe("plugin-default");
      expect(notices()).toEqual(["Vault migration failed: pointer failed"]);
    });

    it("records its first copy, so the watcher doesn't reload for it (#1413)", async () => {
      vi.useFakeTimers();
      await plugin.onload();
      plugin.settings.metadataStorageFolder = ".rss-dashboard-data";
      saveData.mockClear();
      const loadsBefore = loadData.mock.calls.length;
      const write = adapter().write.bind(adapter());
      vi.spyOn(adapter(), "write").mockImplementation(async (path, data) => {
        await write(path, data);
        handlers.modify?.({ path });
      });

      await plugin.migrateMetadataToVaultLocation();
      await vi.advanceTimersByTimeAsync(1_500);

      expect(loadData.mock.calls.length - loadsBefore).toBe(0);
      plugin.onunload();
    });
  });

  describe("reverting metadata to the plugin folder", () => {
    beforeEach(async () => {
      await writeVaultSettings(
        VAULT_FOLDER,
        savedSettings({
          ...pointer(),
          feeds: [feed("kept", "RSS")],
        } as Partial<RssDashboardSettings>),
      );
      createPlugin(pointer());
      // Obsidian's saveData persists what the next loadData reads; mirror that
      // so the v2 unseen-change merge sees the plugin's own write, not the
      // stale bootstrap pointer.
      saveData.mockImplementation((data) => {
        storedData = clone(data);
        return Promise.resolve();
      });
      await plugin.loadSettings();
      saveData.mockClear();
    });

    it("saves the full settings to the plugin folder, trashes the vault copy, saves again, and says so", async () => {
      await plugin.revertMetadataToPluginDefault();

      expect(plugin.settings.metadataStorageMode).toBe("plugin-default");
      const payloads = savedPayloads();
      expect(payloads).toHaveLength(2);
      // The first write is the settings object itself, before persistence
      // strips or stamps anything.
      expect(payloads[0]).toBe(plugin.settings);
      expect(payloads[1]).toEqual(
        expect.objectContaining({
          metadataStorageMode: "plugin-default",
          feeds: [expect.objectContaining({ title: "kept" })],
        }),
      );
      expect(await adapter().exists(`${VAULT_FOLDER}/data.json`)).toBe(false);
      expect(notices()).toEqual([
        "Metadata reverted to plugin default location",
      ]);
    });

    it("leaves a data.json in a dot folder behind, since Obsidian doesn't index it", async () => {
      await writeVaultSettings(
        ".rss-dashboard-data",
        savedSettings(
          pointer(".rss-dashboard-data") as Partial<RssDashboardSettings>,
        ),
      );
      plugin.settings.metadataStorageFolder = ".rss-dashboard-data";

      await plugin.revertMetadataToPluginDefault();

      expect(await adapter().exists(".rss-dashboard-data/data.json")).toBe(
        true,
      );
      expect(notices()).toEqual([
        "Metadata reverted to plugin default location",
      ]);
    });

    it("doesn't trash a folder named data.json", async () => {
      await app.vault.adapter.remove(`${VAULT_FOLDER}/data.json`);
      await app.vault.createFolder(`${VAULT_FOLDER}/data.json`);
      const trash = vi.spyOn(app.fileManager, "trashFile");

      await plugin.revertMetadataToPluginDefault();

      expect(trash).not.toHaveBeenCalled();
      expect(notices()).toEqual([
        "Metadata reverted to plugin default location",
      ]);
    });

    it("finishes when trashing the vault copy fails", async () => {
      vi.spyOn(app.fileManager, "trashFile").mockRejectedValue(
        new Error("locked"),
      );

      await expect(
        plugin.revertMetadataToPluginDefault(),
      ).resolves.toBeUndefined();

      expect(plugin.settings.metadataStorageMode).toBe("plugin-default");
      expect(notices()).toEqual([
        "Metadata reverted to plugin default location",
      ]);
    });

    it("says so and changes nothing when metadata is already in the plugin folder", async () => {
      plugin.settings.metadataStorageMode = "plugin-default";

      await plugin.revertMetadataToPluginDefault();

      expect(notices()).toEqual([
        "Already using plugin default for metadata storage",
      ]);
      expect(saveData).not.toHaveBeenCalled();
      expect(await adapter().exists(`${VAULT_FOLDER}/data.json`)).toBe(true);
    });

    it("switches back to the vault, says why, and rethrows when the plugin folder write fails", async () => {
      saveData.mockRejectedValueOnce(new Error("disk full"));

      await expect(plugin.revertMetadataToPluginDefault()).rejects.toThrow(
        "disk full",
      );

      expect(plugin.settings.metadataStorageMode).toBe("vault-location");
      expect(await adapter().exists(`${VAULT_FOLDER}/data.json`)).toBe(true);
      expect(notices()).toEqual(["Revert failed: disk full"]);
    });
  });

  // ─── The 3.0 read-only cutoff (ADR 0024, #1986) ──────────────────────────

  describe("the read-only cutoff", () => {
    it("exposes a read-only signal that is distinct from a failed load", async () => {
      createPlugin(
        savedSettings({
          storageMode: "legacy-json",
          refreshInterval: 10,
          feeds: [feed("kept", "RSS")],
        }),
      );

      await plugin.loadSettings();

      expect(plugin.isReadOnlyStorage).toBe(true);
      // The load succeeded (not a failed load): the stored value, not the
      // default, is what the settings show.
      expect(plugin.settings.refreshInterval).toBe(10);
      expect(plugin.settings.feeds.map((f) => f.title)).toEqual(["kept"]);
    });

    it("suppresses a generic save on a deprecated vault, so a restart restores the prior durable state", async () => {
      createPlugin(
        savedSettings({ storageMode: "legacy-json", refreshInterval: 10 }),
      );
      await plugin.loadSettings();
      saveData.mockClear();
      plugin.settings.refreshInterval = 999;

      await plugin.saveSettings();

      expect(saveData).not.toHaveBeenCalled();
    });

    it("writes Shard storage v2 through the importer route while the gate is active", async () => {
      createPlugin(
        savedSettings({
          storageMode: "legacy-json",
          feeds: [feed("kept", "RSS")],
        }),
      );
      await plugin.loadSettings();

      const repository = seams().feedStorageRepository;
      const stageV2Destination = repository.stageV2Destination.bind(repository);
      const stageSpy = vi
        .spyOn(repository, "stageV2Destination")
        .mockImplementation(async (settings, fingerprint) => {
          expect(plugin.isReadOnlyStorage).toBe(true);
          expect(plugin.settings.storageMode).toBe("legacy-json");
          await stageV2Destination(settings, fingerprint);
        });

      await plugin.migrateToVaultShardsV2();

      expect(stageSpy).toHaveBeenCalledOnce();
      expect(plugin.settings.storageMode).toBe("vault-shards-v2");
      expect(plugin.settings.metadataStorageMode).toBe("vault-location");
      // The v2 dataset is staged into a separate destination.
      expect(await adapter().exists(".rss-dashboard-data-v2/data.json")).toBe(
        true,
      );
    });

    it("exports the last saved source state from a deprecated vault", async () => {
      const source = feed("kept", "RSS", {
        items: [
          {
            ...item("one"),
            read: true,
            playbackProgress: { position: 42, duration: 90, lastUpdated: 7 },
          },
        ],
      });
      createPlugin(
        savedSettings({
          storageMode: "legacy-json",
          feeds: [source],
        }),
      );
      await plugin.loadSettings();
      const sessionItem = plugin.settings.feeds[0].items[0];
      sessionItem.read = false;
      sessionItem.playbackProgress = {
        position: 13,
        duration: 90,
        lastUpdated: 9,
      };

      const bundle = plugin.getPortableDataBundle();

      expect(bundle).toBeDefined();
      expect(bundle.storageMode).toBe("legacy-json");
      expect(bundle.shards[0].items[0].read).toBe(true);
      expect(bundle.shards[0].items[0].playbackProgress?.position).toBe(42);
      expect(plugin.settings.feeds[0].items[0].read).toBe(false);
      expect(plugin.settings.feeds[0].items[0].playbackProgress?.position).toBe(
        13,
      );
    });

    it("marks a portable export incomplete when a deprecated shard is unreadable", async () => {
      createPlugin(
        savedSettings({
          storageMode: "vault-shards",
          feeds: [
            feed("Unreadable feed", "RSS", {
              feedId: "unreadable-feed",
              items: [item("readable-in-memory-item")],
            }),
          ],
        }),
      );
      await plugin.loadSettings();
      const bundle = await plugin.getPortableDataBundleForExport();

      expect(bundle.incomplete).toEqual({
        reason: "unreadable-source-data",
        affectedFeedTitles: ["Unreadable feed"],
      });
    });

    it("blocks generic repository writes even when their snapshot targets v2", async () => {
      createPlugin(
        savedSettings({
          storageMode: "legacy-json",
          feeds: [feed("kept", "RSS")],
        }),
      );
      await plugin.loadSettings();

      // Generic repository writes cannot bypass the live read-only gate by
      // passing a v2 snapshot. The frozen importer has its own staging writer.
      const repository = seams().feedStorageRepository;
      const v2Snapshot = {
        ...clone(plugin.settings),
        storageMode: "vault-shards-v2",
        metadataStorageMode: "plugin-default",
      } as RssDashboardSettings;
      const rawSaveData = vi.fn(() => Promise.resolve());

      await expect(
        repository.persistSettings(v2Snapshot, rawSaveData, {
          forceAllShards: true,
          forceMetadata: true,
        }),
      ).rejects.toThrow(/read-only/);

      // The live vault is still deprecated, so the generic gate stays active.
      expect(rawSaveData).not.toHaveBeenCalled();
      expect(plugin.settings.storageMode).toBe("legacy-json");
      expect(plugin.isReadOnlyStorage).toBe(true);
      saveData.mockClear();
      await plugin.saveSettings();
      expect(saveData).not.toHaveBeenCalled();
    });

    it("takes no recovery baseline or unload snapshot on a read-only vault", async () => {
      createPlugin(
        savedSettings({
          storageMode: "legacy-json",
          autoBackup: {
            backupDataJson: true,
            backupOpml: true,
            backupUserdata: true,
          },
        }),
      );
      await plugin.loadSettings();
      // Build the services the way onload would, so the backup seam exists;
      // the read-only load still took no baseline.
      seams().initializeSettingsBackedServices();
      const backups = vi.fn(() => Promise.resolve());
      seams().backupService.performAutoBackups = backups;

      await (
        plugin as unknown as {
          autoBackupCoordinator: { flushOnUnload(): Promise<void> };
        }
      ).autoBackupCoordinator.flushOnUnload();

      expect(backups).not.toHaveBeenCalled();
    });
  });
});
