import { beforeEach, describe, expect, it, vi } from "vitest";
import { App, type PluginManifest } from "obsidian";

import RssDashboardPlugin from "../../../main";
import { addToQueue, queueEntries } from "../../../src/services/playback-queue";
import { DEFAULT_SETTINGS, type Feed } from "../../../src/types/types";

// Any config folder name works; the plugin must follow manifest.dir.
const PLUGIN_DIR = "my-config/plugins/rss-dashboard";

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

function sampleFeed(): Feed {
  return {
    title: "Test Feed",
    url: "https://example.com/feed.xml",
    folder: "Uncategorized",
    feedId: "feed-1",
    items: [
      {
        title: "Test Article",
        link: "https://example.com/1",
        description: "Test description",
        pubDate: "2024-01-01T00:00:00Z",
        guid: "https://example.com/1",
        read: true,
        starred: true,
        tags: [],
        feedTitle: "Test Feed",
        feedUrl: "https://example.com/feed.xml",
        coverImage: "",
      },
    ],
    lastUpdated: Date.now(),
    mediaType: "article",
  };
}

interface Launch {
  plugin: RssDashboardPlugin;
  app: App;
  persisted: () => unknown;
}

// Each launch gets its own plugin instance over a shared vault, the way a
// restart re-reads data.json and the vault files the last session wrote.
async function launch(app: App, data: unknown): Promise<Launch> {
  let persisted: unknown = data;
  const plugin = new RssDashboardPlugin(app, manifest());
  plugin.loadData = vi.fn().mockResolvedValue(data);
  plugin.saveData = vi.fn().mockImplementation(async (next: unknown) => {
    persisted = JSON.parse(JSON.stringify(next));
  });
  await plugin.loadSettings();
  return { plugin, app, persisted: () => persisted };
}

async function addFeedAndSave(plugin: RssDashboardPlugin): Promise<void> {
  // A null load shares the default list, so a push would reach later tests.
  plugin.settings.feeds = [...plugin.settings.feeds, sampleFeed()];
  await plugin.saveSettings();
}

beforeEach(() => {
  vi.restoreAllMocks();
});

describe("Storage location for a fresh install", () => {
  it("starts with FreshRSS-compatible metadata and retains it after restart", async () => {
    const app = App.createMock();
    const first = await launch(app, null);

    expect(first.plugin.settings.metadataStorageMode).toBe("vault-location");
    expect(first.plugin.settings.metadataStorageSchemaVersion).toBe(2);
    expect(await first.plugin.testFreshRssConnection()).not.toBe(
      "storage-migration-required",
    );
    await addFeedAndSave(first.plugin);
    expect(first.persisted()).toMatchObject({
      metadataStorageMode: "vault-location",
      metadataStorageFolder: `${PLUGIN_DIR}/data`,
      metadataStorageSchemaVersion: 2,
    });

    const restarted = await launch(app, first.persisted());
    expect(restarted.plugin.settings.metadataStorageMode).toBe(
      "vault-location",
    );
    expect(restarted.plugin.settings.metadataStorageSchemaVersion).toBe(2);
    expect(restarted.plugin.settings.feeds[0]?.items[0]).toMatchObject({
      read: true,
      starred: true,
    });
  });

  it("keeps feed shards and article state inside the plugin folder", async () => {
    const app = App.createMock();
    const { plugin } = await launch(app, null);

    await addFeedAndSave(plugin);

    const adapter = app.vault.adapter;
    expect(await adapter.exists(`${PLUGIN_DIR}/data/feeds/feed-1.json`)).toBe(
      true,
    );
    expect(await adapter.exists(`${PLUGIN_DIR}/data/user-state.json`)).toBe(
      true,
    );
    expect(await adapter.exists(".rss-dashboard-data/user-state.json")).toBe(
      false,
    );
    expect(await adapter.exists(".rss-dashboard-data/feeds/feed-1.json")).toBe(
      false,
    );
  });

  it("starts with an empty queue after a reinstall, and not after a restart (#2398)", async () => {
    const app = App.createMock();
    const first = await launch(app, null);
    await addFeedAndSave(first.plugin);
    first.plugin.settings.playbackQueue = addToQueue(
      undefined,
      [{ feedId: "feed-1", guid: "https://example.com/1" }],
      "end",
    );
    await first.plugin.saveSettings();
    const restarted = await launch(app, first.persisted());
    expect(queueEntries(restarted.plugin.settings.playbackQueue)).toHaveLength(
      1,
    );

    // An uninstall takes the plugin's folder, and not Obsidian's own storage.
    const reinstalled = await launch(app, null);
    expect(reinstalled.plugin.settings.playbackQueue).toBeUndefined();
    await addFeedAndSave(reinstalled.plugin);
    const again = await launch(app, reinstalled.persisted());
    expect(again.plugin.settings.playbackQueue).toBeUndefined();
  });

  it("finds its articles and read state again after a restart", async () => {
    const app = App.createMock();
    const first = await launch(app, null);
    await addFeedAndSave(first.plugin);

    const { plugin } = await launch(app, first.persisted());

    expect(plugin.settings.storageFolder).toBe(`${PLUGIN_DIR}/data/feeds`);
    expect(plugin.settings.metadataStorageFolder).toBe(`${PLUGIN_DIR}/data`);
    const [item] = plugin.settings.feeds[0]?.items ?? [];
    expect(item?.read).toBe(true);
    expect(item?.starred).toBe(true);
  });

  it("initializes empty article state for a new Shard v2 install", async () => {
    const app = App.createMock();
    const first = await launch(app, null);
    const feed = sampleFeed();
    feed.items = feed.items.map((item) => ({
      ...item,
      read: false,
      starred: false,
      tags: [],
    }));
    first.plugin.settings.feeds = [feed];

    await first.plugin.saveSettings();

    expect(
      await app.vault.adapter.exists(`${PLUGIN_DIR}/data/user-state.json`),
    ).toBe(true);
    const restarted = await launch(app, first.persisted());
    expect(restarted.plugin.isStorageWriteBlocked).toBe(false);
  });

  it("stays writable when only a setting was changed before the first feed (#2301)", async () => {
    const app = App.createMock();
    const first = await launch(app, null);
    first.plugin.settings.viewStyle = "list";
    await first.plugin.saveSettings();

    const second = await launch(app, first.persisted());
    expect(second.plugin.settings.viewStyle).toBe("list");
    expect(second.plugin.isStorageWriteBlocked).toBe(false);
    await addFeedAndSave(second.plugin);

    const third = await launch(app, second.persisted());
    expect(third.plugin.isStorageWriteBlocked).toBe(false);
    expect(third.plugin.settings.feeds[0]?.items[0]).toMatchObject({
      read: true,
      starred: true,
    });
  });

  it("leaves a missing file to the user when the first folder is one that syncs (#2301)", async () => {
    const app = App.createMock();
    const { plugin } = await launch(app, null);
    plugin.settings.metadataStorageFolder = "RSS";
    await plugin.saveSettings();

    expect(await app.vault.adapter.exists("RSS/data.json")).toBe(true);
    expect(await app.vault.adapter.exists("RSS/user-state.json")).toBe(false);
  });

  it("does not create missing state for a non-null synced install", async () => {
    const app = App.createMock();
    const first = await launch(app, null);
    await addFeedAndSave(first.plugin);
    await app.vault.adapter.remove(`${PLUGIN_DIR}/data/user-state.json`);

    const restarted = await launch(app, first.persisted());
    expect(restarted.plugin.isStorageWriteBlocked).toBe(true);
    await restarted.plugin.saveSettings();

    expect(
      await app.vault.adapter.exists(`${PLUGIN_DIR}/data/user-state.json`),
    ).toBe(false);
  });

  it("leaves an existing install on its current storage folder", async () => {
    const app = App.createMock();
    await app.vault.adapter.mkdir(".rss-dashboard-data");
    await app.vault.adapter.write(
      ".rss-dashboard-data/user-state.json",
      JSON.stringify({ version: 5, states: {} }),
    );
    const existing = JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as Record<
      string,
      unknown
    >;
    // Older data.json files may not record the folders at all.
    delete existing.storageFolder;
    delete existing.metadataStorageFolder;
    const { plugin } = await launch(app, existing);

    await addFeedAndSave(plugin);

    expect(plugin.settings.storageFolder).toBe(".rss-dashboard-data/feeds");
    expect(plugin.settings.metadataStorageFolder).toBe(".rss-dashboard-data");
    expect(plugin.settings.metadataStorageMode).toBe("plugin-default");
    expect(plugin.settings.metadataStorageSchemaVersion).toBe(1);
    expect(await plugin.testFreshRssConnection()).toBe(
      "storage-migration-required",
    );
    expect(
      await app.vault.adapter.exists(".rss-dashboard-data/user-state.json"),
    ).toBe(true);
  });

  it("leaves a user-chosen storage folder alone", async () => {
    const app = App.createMock();
    const { plugin } = await launch(app, {
      ...JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
      storageFolder: "RSS/feeds",
      metadataStorageFolder: "RSS",
    });

    expect(plugin.settings.storageFolder).toBe("RSS/feeds");
    expect(plugin.settings.metadataStorageFolder).toBe("RSS");
  });
});
