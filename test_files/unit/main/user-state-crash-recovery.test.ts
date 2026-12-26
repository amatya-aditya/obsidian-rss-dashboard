/**
 * A device crash can empty `user-state.json` right after a save. These tests
 * damage the saved files, start the real plugin on them again and check that
 * the read, starred and tag marks return (#2268).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App, type MockApp, type PluginManifest } from "obsidian";

vi.mock("../../../src/modals/whats-new-modal", () => ({
  WhatsNewModal: class {
    open = vi.fn();
  },
}));

import RssDashboardPlugin from "../../../main";
import {
  DEFAULT_SETTINGS,
  type FeedItem,
  type RssDashboardSettings,
} from "../../../src/types/types";

const PLUGIN_DIR = ".vault-config/plugins/rss-dashboard";
const POINTER_PATH = `${PLUGIN_DIR}/data.json`;
const LOCAL_FOLDER = `${PLUGIN_DIR}/device-local`;
const JOURNAL_PATH = `${LOCAL_FOLDER}/user-state-journal.jsonl`;
const COPY_PATHS = [
  `${LOCAL_FOLDER}/user-state-copy-a.json`,
  `${LOCAL_FOLDER}/user-state-copy-b.json`,
];
const FOLDER = "rss-dashboard-data";
const USER_STATE_PATH = `${FOLDER}/user-state.json`;
const FEED_URL = "https://example.com/feed-a.xml";
const GUIDS = ["a1", "a2", "a3", "a4"];
const HOUR_MS = 60 * 60 * 1000;

const MANIFEST: PluginManifest = {
  id: "rss-dashboard",
  name: "RSS Dashboard",
  version: "2.7.0",
  minAppVersion: "1.8.7",
  author: "test",
  description: "test",
  dir: PLUGIN_DIR,
};

function item(guid: string): Omit<FeedItem, "read" | "starred" | "tags"> {
  return {
    title: guid,
    link: `https://example.com/${guid}`,
    description: "",
    pubDate: "2026-01-01T00:00:00Z",
    guid,
    feedTitle: "feed-a",
    feedUrl: FEED_URL,
    coverImage: "",
  };
}

function vaultFiles(): Map<string, string> {
  const settings = JSON.parse(
    JSON.stringify(DEFAULT_SETTINGS),
  ) as RssDashboardSettings;
  settings.lastShownVersion = MANIFEST.version;
  settings.storageMode = "vault-shards-v2";
  settings.storageFolder = `${FOLDER}/feeds`;
  settings.metadataStorageMode = "vault-location";
  settings.metadataStorageFolder = FOLDER;
  settings.startupRefreshDelaySeconds = 3600;
  settings.feeds = [
    {
      title: "feed-a",
      url: FEED_URL,
      folder: "",
      lastUpdated: 0,
      feedId: "feed-a",
      items: [],
    },
  ];
  return new Map([
    [`${FOLDER}/data.json`, JSON.stringify(settings)],
    [
      `${FOLDER}/feeds/feed-a.json`,
      JSON.stringify({
        version: 1,
        feedId: "feed-a",
        feedUrl: FEED_URL,
        updatedAt: 0,
        items: GUIDS.map(item),
      }),
    ],
    [USER_STATE_PATH, JSON.stringify({ version: 5, states: {} })],
    [
      POINTER_PATH,
      JSON.stringify({
        metadataStorageMode: "vault-location",
        metadataStorageFolder: FOLDER,
        metadataStorageSchemaVersion: settings.metadataStorageSchemaVersion,
      }),
    ],
  ]);
}

describe("user-state.json after a device crash (#2268)", () => {
  let running: RssDashboardPlugin[];
  /** Obsidian keeps local storage outside the vault, so it outlives a crash. */
  let localStorage: Map<string, unknown>;

  async function start(
    files: Map<string, string>,
    settleMs = 5000,
  ): Promise<{
    app: MockApp;
    plugin: RssDashboardPlugin;
  }> {
    const app = App.createMock();
    app.loadLocalStorage = (key: string) => localStorage.get(key);
    app.saveLocalStorage = (key: string, value: unknown) => {
      localStorage.set(key, value);
    };
    for (const [path, text] of files) {
      const folders = path.split("/").slice(0, -1);
      folders.forEach((_, index) =>
        app.vault.addFolderOnDisk(folders.slice(0, index + 1).join("/")),
      );
      app.vault.filesOnDisk.set(path, text);
    }
    const plugin = new RssDashboardPlugin(app, MANIFEST);
    plugin.addStatusBarItem = vi.fn(() => document.createElement("div"));
    plugin.loadData = vi.fn(async () => {
      const text = app.vault.filesOnDisk.get(POINTER_PATH);
      return text === undefined ? null : JSON.parse(text);
    });
    plugin.saveData = vi.fn(async (data: unknown) => {
      app.vault.filesOnDisk.set(POINTER_PATH, JSON.stringify(data));
    });
    plugin.refreshDashboardViews = vi.fn(async () => undefined);
    await plugin.onload();
    running.push(plugin);
    await vi.advanceTimersByTimeAsync(settleMs);
    return { app, plugin };
  }

  async function star(plugin: RssDashboardPlugin, guid: string) {
    await plugin.updateArticle(guid, FEED_URL, { starred: true }, false);
    await plugin.flushPendingWrites();
    await vi.advanceTimersByTimeAsync(5000);
  }

  function starred(plugin: RssDashboardPlugin): string[] {
    return plugin.settings.feeds
      .flatMap((feed) => feed.items)
      .filter((entry) => entry.starred)
      .map((entry) => entry.guid);
  }

  /** The files after `a1` was starred, then `a2` two hours later. */
  async function twoStarsOnDisk(): Promise<Map<string, string>> {
    const { app, plugin } = await start(vaultFiles());
    await star(plugin, "a1");
    vi.setSystemTime(Date.now() + 2 * HOUR_MS);
    await star(plugin, "a2");
    return new Map(app.vault.filesOnDisk);
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "debug").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    running = [];
    localStorage = new Map();
  });

  afterEach(() => {
    for (const plugin of running) plugin.onunload();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each([
    ["empty", ""],
    ["filled with zero bytes", "\0".repeat(400)],
    ["cut off", '{"version":5,"states":{"feed-a:a1":{"st'],
  ])(
    "restores every mark and stays writable when the file is %s",
    async (_name, damaged) => {
      const files = await twoStarsOnDisk();
      files.set(USER_STATE_PATH, damaged);

      const { app, plugin } = await start(files);

      expect(starred(plugin)).toEqual(["a1", "a2"]);
      expect(JSON.stringify(vi.mocked(console.debug).mock.calls)).toContain(
        "marks were restored from a copy on this device",
      );
      expect(plugin.isStorageWriteBlocked).toBe(false);
      const saved = JSON.parse(
        app.vault.filesOnDisk.get(USER_STATE_PATH) ?? "",
      ) as { states: Record<string, unknown> };
      expect(Object.keys(saved.states)).toEqual(["feed-a:a1", "feed-a:a2"]);

      await star(plugin, "a3");
      const next = await start(new Map(app.vault.filesOnDisk));
      expect(starred(next.plugin)).toEqual(["a1", "a2", "a3"]);
    },
  );

  it("restores from the older copy when the crash also damaged the newer copy", async () => {
    const files = await twoStarsOnDisk();
    const newest = COPY_PATHS.find((path) =>
      files.get(path)?.includes("feed-a:a2"),
    );
    if (!newest) throw new Error("no copy holds the second star");
    files.set(newest, "");
    files.set(USER_STATE_PATH, "");
    // Without the journal, only the copies can bring a mark back.
    files.delete(JOURNAL_PATH);

    const { plugin } = await start(files);

    expect(starred(plugin)).toEqual(["a1"]);
    expect(plugin.isStorageWriteBlocked).toBe(false);
  });

  it("writes at most one copy an hour, however often marks change", async () => {
    const { app, plugin } = await start(vaultFiles());
    await star(plugin, "a1");
    await star(plugin, "a2");
    const copies = COPY_PATHS.filter((path) => app.vault.filesOnDisk.has(path));

    expect(copies).toHaveLength(1);
    expect(app.vault.filesOnDisk.get(copies[0])).not.toContain("feed-a:a2");
  });

  it("keeps the damaged text when it was not empty", async () => {
    const files = await twoStarsOnDisk();
    files.set(USER_STATE_PATH, "half a file");

    const { app } = await start(files);

    expect(
      app.vault.filesOnDisk.get(`${LOCAL_FOLDER}/user-state-damaged.txt`),
    ).toBe("half a file");
  });

  it("does not use a copy that belongs to another metadata folder", async () => {
    const files = await twoStarsOnDisk();
    for (const path of COPY_PATHS) {
      const text = files.get(path);
      if (text) files.set(path, text.replaceAll(USER_STATE_PATH, "other.json"));
    }
    files.set(USER_STATE_PATH, "");

    const { plugin } = await start(files);

    expect(plugin.isStorageWriteBlocked).toBe(true);
    expect(plugin.userStateRecovery).toEqual({ hasCopy: false });
  });

  it("waits for a missing file, then restores it when the user chooses to", async () => {
    const files = await twoStarsOnDisk();
    files.delete(USER_STATE_PATH);
    const { app, plugin } = await start(files);

    expect(app.vault.filesOnDisk.has(USER_STATE_PATH)).toBe(false);
    expect(plugin.isStorageWriteBlocked).toBe(true);
    expect(plugin.userStateRecovery).toEqual({ hasCopy: true });

    await plugin.restoreUserState("copy");

    expect(starred(plugin)).toEqual(["a1", "a2"]);
    expect(plugin.isStorageWriteBlocked).toBe(false);
    expect(plugin.userStateRecovery).toBeNull();
  });

  it("starts without the file when no copy is usable, and keeps what the journal holds", async () => {
    const files = await twoStarsOnDisk();
    for (const path of COPY_PATHS) files.delete(path);
    files.set(USER_STATE_PATH, "");
    const { app, plugin } = await start(files);
    expect(plugin.isStorageWriteBlocked).toBe(true);

    await plugin.restoreUserState("empty");

    expect(plugin.isStorageWriteBlocked).toBe(false);
    expect(starred(plugin)).toEqual(["a1", "a2"]);
    await star(plugin, "a4");
    const next = await start(new Map(app.vault.filesOnDisk));
    expect(starred(next.plugin)).toEqual(["a1", "a2", "a4"]);
  });

  it("loads a newer file that sync delivers after the restore, before it saves", async () => {
    const files = await twoStarsOnDisk();
    const arrived = JSON.parse(files.get(USER_STATE_PATH) ?? "") as {
      states: Record<string, unknown>;
      checkpointByDevice: Record<string, number>;
    };
    files.set(USER_STATE_PATH, "");
    const { app, plugin } = await start(files, 0);
    expect(app.vault.filesOnDisk.get(USER_STATE_PATH)).toBe("");
    arrived.states["feed-a:a3"] = { starred: true };
    arrived.checkpointByDevice["device-b"] = 7;
    app.vault.filesOnDisk.set(USER_STATE_PATH, JSON.stringify(arrived));

    await star(plugin, "a4");

    expect(starred(plugin)).toEqual(["a1", "a2", "a3", "a4"]);
    const next = await start(new Map(app.vault.filesOnDisk));
    expect(starred(next.plugin)).toEqual(["a1", "a2", "a3", "a4"]);
  });

  it("prefers the copy with a known age after the clock was set back", async () => {
    const files = await twoStarsOnDisk();
    const older = COPY_PATHS.find(
      (path) => !files.get(path)?.includes("feed-a:a2"),
    );
    if (!older) throw new Error("no copy without the second star");
    const copy = JSON.parse(files.get(older) ?? "") as { savedAt: number };
    copy.savedAt = Date.now() + 1000 * HOUR_MS;
    files.set(older, JSON.stringify(copy));
    files.set(USER_STATE_PATH, "");
    files.delete(JOURNAL_PATH);

    const { app, plugin } = await start(files);

    expect(starred(plugin)).toEqual(["a1", "a2"]);
    vi.setSystemTime(Date.now() + 2 * HOUR_MS);
    await star(plugin, "a3");
    expect(app.vault.filesOnDisk.get(older)).toContain("feed-a:a3");
  });

  it("restores when a crash left only a damaged temporary file", async () => {
    const files = await twoStarsOnDisk();
    files.delete(USER_STATE_PATH);
    files.set(`${USER_STATE_PATH}.tmp`, "");

    const { plugin } = await start(files);

    expect(starred(plugin)).toEqual(["a1", "a2"]);
    expect(plugin.isStorageWriteBlocked).toBe(false);
  });

  it("restores when the user chooses to while a reload is running", async () => {
    const files = await twoStarsOnDisk();
    files.delete(USER_STATE_PATH);
    const { plugin } = await start(files);

    const retry = plugin.retryStagedStorageRecovery();
    const restore = plugin.restoreUserState("copy");
    await vi.advanceTimersByTimeAsync(5000);
    await Promise.all([retry, restore]);

    expect(starred(plugin)).toEqual(["a1", "a2"]);
    expect(plugin.isStorageWriteBlocked).toBe(false);
  });

  it("never replaces a file that arrived before the user chose", async () => {
    const files = await twoStarsOnDisk();
    const arrived = files.get(USER_STATE_PATH) ?? "";
    files.delete(USER_STATE_PATH);
    const { app, plugin } = await start(files);
    app.vault.filesOnDisk.set(USER_STATE_PATH, arrived);

    await plugin.restoreUserState("empty");

    const saved = JSON.parse(
      app.vault.filesOnDisk.get(USER_STATE_PATH) ?? "",
    ) as { states: Record<string, unknown> };
    expect(Object.keys(saved.states)).toEqual(["feed-a:a1", "feed-a:a2"]);
  });

  describe("a file over the Obsidian Sync Standard limit (#2276)", () => {
    const TEMP_PATH = `${USER_STATE_PATH}.tmp`;
    const OVER_LIMIT = 5 * 1024 * 1024 + 1;

    /** Two stars on disk, and `entries` marks of a feed that is gone. */
    async function largeFiles(
      entries: Record<string, unknown>,
    ): Promise<Map<string, string>> {
      const files = await twoStarsOnDisk();
      const saved = JSON.parse(files.get(USER_STATE_PATH) ?? "") as {
        states: Record<string, unknown>;
      };
      Object.assign(saved.states, entries);
      files.set(USER_STATE_PATH, JSON.stringify(saved));
      return files;
    }

    const oneHugeMark = () => ({
      "gone:g1": { read: true, tags: [{ name: "x".repeat(OVER_LIMIT) }] },
    });

    function notices(): string {
      return vi
        .mocked(console.debug)
        .mock.calls.map((call) => String(call[1]))
        .join("\n");
    }

    it("writes over the file and never moves or removes it", async () => {
      const { app, plugin } = await start(await largeFiles(oneHugeMark()));
      const { adapter } = app.vault;
      const remove = vi.spyOn(adapter, "remove");
      const rename = vi.spyOn(adapter, "rename");

      await star(plugin, "a3");

      expect(app.vault.filesOnDisk.get(USER_STATE_PATH)).toContain("feed-a:a3");
      expect(app.vault.filesOnDisk.has(TEMP_PATH)).toBe(false);
      expect(remove).not.toHaveBeenCalledWith(USER_STATE_PATH);
      expect(rename.mock.calls.flat()).not.toContain(USER_STATE_PATH);
    });

    it("still replaces a small file through a rename", async () => {
      const { app, plugin } = await start(await twoStarsOnDisk());
      const rename = vi.spyOn(app.vault.adapter, "rename");

      await star(plugin, "a3");

      expect(rename).toHaveBeenCalledWith(TEMP_PATH, USER_STATE_PATH);
    });

    it("has every mark after the app stops at any step of a save", async () => {
      const { app, plugin } = await start(await largeFiles(oneHugeMark()));
      const { adapter } = app.vault;
      const crashes: Map<string, string>[] = [];
      const capture = () => crashes.push(new Map(app.vault.filesOnDisk));
      const write = adapter.write.bind(adapter);
      vi.spyOn(adapter, "write").mockImplementation(async (path, text) => {
        if (path === USER_STATE_PATH || path === TEMP_PATH) {
          capture();
          for (const damaged of ["", text.slice(0, text.length / 2)]) {
            crashes.push(new Map(app.vault.filesOnDisk).set(path, damaged));
          }
        }
        await write(path, text);
        capture();
      });

      await star(plugin, "a3");
      expect(crashes.length).toBeGreaterThanOrEqual(8);

      for (const files of crashes) {
        // Without the older copies, only the file or its temporary file is left.
        for (const path of COPY_PATHS) files.delete(path);
        const next = await start(files);
        expect(starred(next.plugin)).toEqual(["a1", "a2", "a3"]);
        expect(next.plugin.isStorageWriteBlocked).toBe(false);
        const saved = next.app.vault.filesOnDisk.get(USER_STATE_PATH) ?? "";
        expect(saved).toContain("gone:g1");
        expect(() => void JSON.parse(saved)).not.toThrow();
      }
    });

    it("keeps the temporary file when the write over the file fails", async () => {
      const { app, plugin } = await start(await largeFiles(oneHugeMark()));
      const { adapter } = app.vault;
      const write = adapter.write.bind(adapter);
      vi.spyOn(adapter, "write").mockImplementation((path, text) =>
        write(path, path === USER_STATE_PATH ? "" : text),
      );

      await star(plugin, "a3");

      expect(app.vault.filesOnDisk.get(USER_STATE_PATH)).toBe("");
      const files = new Map(app.vault.filesOnDisk);
      for (const path of COPY_PATHS) files.delete(path);
      const next = await start(files);
      expect(starred(next.plugin)).toEqual(["a1", "a2", "a3"]);
      expect(next.app.vault.filesOnDisk.get(USER_STATE_PATH)).toContain(
        "gone:g1",
      );
    });

    it("says once that the file is too large to sync", async () => {
      const { plugin } = await start(await largeFiles(oneHugeMark()));

      await star(plugin, "a3");
      await star(plugin, "a4");

      expect(
        notices().match(
          /user-state\.json, is 5\.0 MB\. Obsidian Sync Standard/g,
        ),
      ).toHaveLength(1);
    });

    it("drops the indentation, and says nothing while that keeps the file under the limit", async () => {
      const marks = Object.fromEntries(
        Array.from({ length: 2000 }, (_, index) => [
          `gone:https://example.com/${"x".repeat(2540)}/${index}`,
          { read: true, starred: false, saved: false },
        ]),
      );
      const { app, plugin } = await start(await largeFiles(marks));

      await star(plugin, "a3");

      const saved = app.vault.filesOnDisk.get(USER_STATE_PATH) ?? "";
      expect(saved).toContain("feed-a:a3");
      expect(saved).not.toContain("\n");
      expect(JSON.stringify(JSON.parse(saved), null, 2).length).toBeGreaterThan(
        OVER_LIMIT,
      );
      expect(notices()).not.toContain("Obsidian Sync Standard");
    });
  });
});
