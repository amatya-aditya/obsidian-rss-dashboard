/**
 * Overlapping saves and empty writes never damage `user-state.json` (#2091).
 *
 * Every snapshot write goes through one sibling temporary file. Podcast
 * playback and closing the Reader can start a second save while the first is
 * still replacing the snapshot. These tests drive the plugin facade over an
 * adapter whose writes empty the file first and fill it later, as a real file
 * system does, and assert on what lands in the vault.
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

const METADATA_FOLDER = "rss-dashboard-data";
const SHARD_FOLDER = `${METADATA_FOLDER}/feeds`;
const SHARD_PATH = `${SHARD_FOLDER}/feed-1.json`;
const USER_STATE_PATH = `${METADATA_FOLDER}/user-state.json`;
const USER_STATE_TEMP_PATH = `${USER_STATE_PATH}.tmp`;
const PLUGIN_DIR = "plugins/rss-dashboard";
const FEED_URL = "https://example.com/feed.xml";
const GUID = "guid-1";
const SECOND_GUID = "guid-2";
const IO_DELAY_MS = 5;

interface VaultAdapterStub {
  write(path: string, content: string): Promise<void>;
  rename(oldPath: string, newPath: string): Promise<void>;
  remove(path: string): Promise<void>;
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

interface SnapshotStub {
  states: Record<string, { read?: boolean }>;
}

function delay(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, IO_DELAY_MS));
}

let app: App;
/** The snapshot text after each replacement, in order. */
let landedSnapshots: string[];

/**
 * Gives snapshot writes and removals a duration. `onSnapshotRemoved` runs once,
 * while the first save sits between writing its temporary file and renaming it.
 */
function slowSnapshotIo(onSnapshotRemoved: () => void): void {
  const target = adapter(app);
  const write = target.write.bind(target);
  const remove = target.remove.bind(target);
  const rename = target.rename.bind(target);
  let removed = false;

  vi.spyOn(target, "write").mockImplementation(async (path, content) => {
    if (path !== USER_STATE_TEMP_PATH) return write(path, content);
    await write(path, "");
    await delay();
    return write(path, content);
  });
  vi.spyOn(target, "remove").mockImplementation(async (path) => {
    if (path === USER_STATE_PATH && !removed) {
      removed = true;
      onSnapshotRemoved();
    }
    if (path === USER_STATE_PATH) await delay();
    return remove(path);
  });
  vi.spyOn(target, "rename").mockImplementation(async (from, to) => {
    await rename(from, to);
    if (to === USER_STATE_PATH) {
      landedSnapshots.push(adapterFiles(app).get(USER_STATE_PATH) ?? "");
    }
  });
}

async function startPlugin(): Promise<RssDashboardPlugin> {
  const plugin = new RssDashboardPlugin(app, manifest());
  plugin.loadData = vi
    .fn()
    .mockImplementation(() => Promise.resolve(structuredClone(settings())));
  plugin.saveData = vi.fn().mockResolvedValue(undefined);
  await plugin.loadSettings();
  return plugin;
}

function markRead(plugin: RssDashboardPlugin, guid: string): void {
  const target = plugin.settings.feeds[0].items.find(
    (entry) => entry.guid === guid,
  );
  if (!target) throw new Error(`No loaded article ${guid}`);
  target.read = true;
}

beforeEach(async () => {
  vi.restoreAllMocks();
  landedSnapshots = [];
  app = App.createMock();
  await adapter(app).mkdir(SHARD_FOLDER);
  await adapter(app).write(
    SHARD_PATH,
    JSON.stringify({
      version: 1,
      feedId: "feed-1",
      feedUrl: FEED_URL,
      updatedAt: 0,
      items: [item(), item({ guid: SECOND_GUID })],
    }),
  );
  await adapter(app).write(
    USER_STATE_PATH,
    JSON.stringify({ version: 3, states: {} }),
  );
  vi.spyOn(console, "debug").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("article-state saves over unreliable file writes (#2091)", () => {
  it("keeps the snapshot whole and both changes when a second save starts mid-replacement", async () => {
    const plugin = await startPlugin();
    let second: Promise<void> | undefined;
    slowSnapshotIo(() => {
      markRead(plugin, SECOND_GUID);
      second = plugin.saveArticleStateNow();
    });

    markRead(plugin, GUID);
    const results = [plugin.saveArticleStateNow()];
    await Promise.allSettled(results);
    if (second) results.push(second);
    const outcomes = await Promise.allSettled(results);

    expect(outcomes.map((outcome) => outcome.status)).toEqual([
      "fulfilled",
      "fulfilled",
    ]);
    expect(landedSnapshots).toHaveLength(2);
    expect(landedSnapshots).not.toContain("");
    const saved = JSON.parse(
      adapterFiles(app).get(USER_STATE_PATH) ?? "{}",
    ) as SnapshotStub;
    expect(saved.states[`feed-1:${GUID}`]?.read).toBe(true);
    expect(saved.states[`feed-1:${SECOND_GUID}`]?.read).toBe(true);
    expect(adapterFiles(app).has(USER_STATE_TEMP_PATH)).toBe(false);
  });

  it("still writes a waiting save after the save before it fails", async () => {
    const plugin = await startPlugin();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(adapter(app), "write").mockRejectedValueOnce(
      new Error("disk full"),
    );

    markRead(plugin, GUID);
    const first = plugin.saveArticleStateNow();
    const second = plugin.saveArticleStateNow();

    await expect(first).rejects.toThrow("disk full");
    await expect(second).resolves.toBeUndefined();
    const saved = JSON.parse(
      adapterFiles(app).get(USER_STATE_PATH) ?? "{}",
    ) as SnapshotStub;
    expect(saved.states[`feed-1:${GUID}`]?.read).toBe(true);
  });

  /** Makes the next `count` temporary snapshot writes land as empty files. */
  function emptyNextTempWrites(count: number): void {
    const target = adapter(app);
    const write = target.write.bind(target);
    let left = count;
    vi.spyOn(target, "write").mockImplementation(async (path, content) => {
      if (path !== USER_STATE_TEMP_PATH || left === 0) {
        return write(path, content);
      }
      left -= 1;
      return write(path, "");
    });
  }

  it("repeats a lone write that lands empty instead of replacing the snapshot with it", async () => {
    const plugin = await startPlugin();
    emptyNextTempWrites(1);

    markRead(plugin, GUID);
    await plugin.saveArticleStateNow();

    const saved = JSON.parse(
      adapterFiles(app).get(USER_STATE_PATH) ?? "{}",
    ) as SnapshotStub;
    expect(saved.states[`feed-1:${GUID}`]?.read).toBe(true);
  });

  it("keeps the old snapshot and reports a failure when every write lands empty", async () => {
    const plugin = await startPlugin();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const before = adapterFiles(app).get(USER_STATE_PATH);
    emptyNextTempWrites(3);

    markRead(plugin, GUID);
    await expect(plugin.saveArticleStateNow()).rejects.toThrow(
      "kept the existing file",
    );
    expect(adapterFiles(app).get(USER_STATE_PATH)).toBe(before);
    expect(adapterFiles(app).has(USER_STATE_TEMP_PATH)).toBe(false);

    await plugin.saveArticleStateNow();
    const saved = JSON.parse(
      adapterFiles(app).get(USER_STATE_PATH) ?? "{}",
    ) as SnapshotStub;
    expect(saved.states[`feed-1:${GUID}`]?.read).toBe(true);
  });

  it("keeps the new state recoverable when the final rename fails", async () => {
    const plugin = await startPlugin();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(adapter(app), "rename").mockRejectedValueOnce(
      new Error("rename failed"),
    );

    markRead(plugin, GUID);
    await expect(plugin.saveArticleStateNow()).rejects.toThrow("rename failed");

    const recovered = JSON.parse(
      adapterFiles(app).get(USER_STATE_TEMP_PATH) ?? "{}",
    ) as SnapshotStub;
    expect(recovered.states[`feed-1:${GUID}`]?.read).toBe(true);
  });
});
