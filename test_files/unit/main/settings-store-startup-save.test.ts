/**
 * Regression test for the startup save in the settings store: a load that
 * changed nothing must not write to disk, even when the feed articles come
 * from the shard files instead of `data.json`.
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
import {
  DEFAULT_SETTINGS,
  type FeedItem,
  type RssDashboardSettings,
} from "../../../src/types/types";

interface PluginSeams {
  feedStorageRepository: {
    hydrateSettings(...args: unknown[]): Promise<unknown>;
  };
}

const manifest: PluginManifest = {
  id: "rss-dashboard",
  name: "RSS Dashboard",
  version: "2.7.0",
  minAppVersion: "1.8.7",
  author: "test",
  description: "test",
  dir: "plugins/rss-dashboard",
};

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function article(title: string): FeedItem {
  return {
    title,
    link: `https://example.com/${title}`,
    description: "",
    pubDate: "2026-09-01T00:00:00Z",
    guid: `https://example.com/${title}`,
    read: false,
    starred: false,
    tags: [],
    feedTitle: "shards",
    feedUrl: "https://example.com/shards.xml",
    coverImage: "",
  };
}

describe("settings store startup save", () => {
  let plugin: RssDashboardPlugin;
  let saveData: Mock<(data: unknown) => Promise<void>>;

  /** Builds a plugin whose `data.json` is `data`, with saves recorded. */
  function createPlugin(data: unknown, app = App.createMock()): void {
    plugin = new RssDashboardPlugin(app, manifest);
    plugin.loadData = vi.fn(() => Promise.resolve(clone(data)));
    saveData = vi.fn(() => Promise.resolve());
    plugin.saveData = saveData;
  }

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(console, "debug").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("doesn't save a load that changed nothing when articles are filled in from shards", async () => {
    // A writable v2 install whose articles live in shards, not data.json.
    createPlugin({
      ...clone(DEFAULT_SETTINGS),
      lastShownVersion: "2.7.0",
      storageMode: "vault-shards-v2",
      startupRefreshDelaySeconds: 3600,
      feeds: [
        {
          title: "shards",
          url: "https://example.com/shards.xml",
          folder: "Uncategorized",
          items: [],
          lastUpdated: 0,
        },
      ],
    });

    // The shard files hold the articles, and nothing in them needed repair.
    vi.spyOn(
      (plugin as unknown as PluginSeams).feedStorageRepository,
      "hydrateSettings",
    ).mockImplementation((settings) => {
      const target = settings as RssDashboardSettings;
      const [feed] = target.feeds;
      if (feed) feed.items = [article("one"), article("two")];
      return Promise.resolve({
        didChange: false,
        shardCount: 1,
        userStateLoaded: true,
      });
    });

    await plugin.loadSettings();

    expect(plugin.settings.feeds[0]?.items).toHaveLength(2);
    expect(saveData).not.toHaveBeenCalled();
  });

  it("clears saved metadata in memory but saves nothing on a read-only vault", async () => {
    const data = clone(DEFAULT_SETTINGS);
    data.storageMode = "legacy-json";
    data.feeds = [
      {
        title: "Saved feed",
        url: "https://example.com/saved.xml",
        folder: "Uncategorized",
        items: [
          {
            ...article("missing-path"),
            saved: true,
            savedFilePath: undefined,
            read: true,
            starred: true,
            tags: [
              { name: "sAvEd", color: "blue" },
              { name: "Keep", color: "green" },
            ],
          },
        ],
        lastUpdated: 0,
      },
    ];
    createPlugin(data);

    await plugin.loadSettings();

    const item = plugin.settings.feeds[0]?.items[0];
    expect(item).toMatchObject({
      saved: false,
      read: true,
      starred: true,
      tags: [{ name: "Keep", color: "green" }],
    });
    expect(item?.savedFilePath).toBeUndefined();
    expect(saveData).not.toHaveBeenCalled();
  });

  it("drops old prompt deferrals in memory without saving a read-only source", async () => {
    const data = {
      ...clone(DEFAULT_SETTINGS),
      storageMode: "legacy-json",
      storageMigrationDismissedUntil: "4.0.0",
      storageMigrationDeferralCount: 3,
    } as unknown as RssDashboardSettings;
    createPlugin(data);

    await plugin.loadSettings();

    const loaded = plugin.settings as unknown as Record<string, unknown>;
    expect(loaded.storageMigrationDismissedUntil).toBeUndefined();
    expect(loaded.storageMigrationDeferralCount).toBeUndefined();
    expect(plugin.isReadOnlyStorage).toBe(true);
    expect(saveData).not.toHaveBeenCalled();
  });

  it("does not check whether a valid recorded note path exists during settings load", async () => {
    const data = clone(DEFAULT_SETTINGS);
    data.storageMode = "legacy-json";
    data.feeds = [
      {
        title: "Saved feed",
        url: "https://example.com/saved.xml",
        folder: "Uncategorized",
        items: [
          {
            ...article("missing-file"),
            saved: true,
            savedFilePath: "Saved/missing-file.md",
          },
        ],
        lastUpdated: 0,
      },
    ];
    const app = App.createMock();
    const lookup = vi.spyOn(app.vault, "getAbstractFileByPath");
    createPlugin(data, app);

    await plugin.loadSettings();

    expect(lookup).not.toHaveBeenCalledWith("Saved/missing-file.md");
    expect(plugin.settings.feeds[0]?.items[0]).toMatchObject({
      saved: true,
      savedFilePath: "Saved/missing-file.md",
    });
  });
});
