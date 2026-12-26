/**
 * @vitest-environment jsdom
 * Two devices that share a record of deleted folders, so a sidebar folder that
 * is deleted on one does not come back from the other (#2290).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Folder, RssDashboardSettings } from "../../../src/types/types";
import { SETTINGS_ANCESTOR_STORAGE_KEY } from "../../../src/utils/settings-loader";
import {
  type Device,
  feed,
  FOLDER,
  sharedFiles,
  startDevice,
  syncFiles,
  syncUntilQuiet,
} from "./two-device-sync";

const DATA_PATH = `${FOLDER}/data.json`;
const DAY_MS = 24 * 60 * 60 * 1000;

function folder(name: string, subfolders: Folder[] = []): Folder {
  const now = Date.now();
  return { name, subfolders, createdAt: now, modifiedAt: now };
}

function paths(folders: Folder[], parent = ""): string[] {
  return folders.flatMap((entry) => [
    `${parent}${entry.name}`,
    ...paths(entry.subfolders, `${parent}${entry.name}/`),
  ]);
}

/** The folder tree, and each feed with the folder it is in. */
function state({ plugin }: Device): { folders: string[]; feeds: string[] } {
  return {
    folders: paths(plugin.settings.folders),
    feeds: plugin.settings.feeds.map(
      (entry) => `${entry.feedId}@${entry.folder}`,
    ),
  };
}

async function addFolder(device: Device, ...added: Folder[]): Promise<void> {
  device.plugin.settings.folders.push(...added);
  await device.plugin.saveSettings();
}

async function addFeedIn(
  device: Device,
  id: string,
  path: string,
): Promise<void> {
  device.plugin.settings.feeds.push({ ...feed(id), folder: path });
  await device.plugin.saveSettings();
}

async function moveFeed(
  device: Device,
  id: string,
  path: string,
): Promise<void> {
  const moved = device.plugin.settings.feeds.find((f) => f.feedId === id);
  if (moved) moved.folder = path;
  await device.plugin.saveSettings();
}

/** Deletes a top-level folder and its feeds, as the sidebar does. */
async function deleteFolder(device: Device, name: string): Promise<void> {
  const { settings } = device.plugin;
  settings.feeds = settings.feeds.filter(
    (entry) => entry.folder !== name && !entry.folder.startsWith(`${name}/`),
  );
  settings.folders = settings.folders.filter((entry) => entry.name !== name);
  await device.plugin.saveSettings();
}

/** Renames a top-level folder and the path of its feeds, as the sidebar does. */
async function renameFolder(
  device: Device,
  from: string,
  to: string,
): Promise<void> {
  const { settings } = device.plugin;
  for (const entry of settings.folders) {
    if (entry.name === from) entry.name = to;
  }
  for (const entry of settings.feeds) {
    if (entry.folder === from) entry.folder = to;
  }
  await device.plugin.saveSettings();
}

async function touchSettings(device: Device): Promise<void> {
  device.plugin.settings.refreshInterval += 5;
  await device.plugin.saveSettings();
}

/** Leaves the device as a version from before the record would. */
function forgetRecord(device: Device): void {
  const { feedRemovals: _removals, ...file } = JSON.parse(
    device.files.get(DATA_PATH) ?? "{}",
  ) as Partial<RssDashboardSettings>;
  device.files.set(DATA_PATH, JSON.stringify(file));
  const stored = device.app.loadLocalStorage(
    SETTINGS_ANCESTOR_STORAGE_KEY,
  ) as Record<string, unknown>;
  const { feedRemovals: _copy, ...ancestor } = stored;
  device.app.saveLocalStorage(SETTINGS_ANCESTOR_STORAGE_KEY, ancestor);
}

describe("a folder deleted on one of two devices (#2290)", () => {
  let a: Device;
  let b: Device;

  beforeEach(async () => {
    vi.spyOn(console, "debug").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    a = await startDevice();
    b = await startDevice(sharedFiles(a.files));
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** Both devices settle, stay settled after more saves, and agree. */
  async function expectBoth(folders: string[], feeds: string[]): Promise<void> {
    for (const device of [a, b]) {
      expect(await syncUntilQuiet(a, b)).toBe(true);
      expect(state(a)).toEqual({ folders, feeds });
      expect(state(b)).toEqual({ folders, feeds });
      await touchSettings(device);
    }
    expect(await syncUntilQuiet(a, b)).toBe(true);
    expect(state(a)).toEqual({ folders, feeds });
    expect(state(b)).toEqual({ folders, feeds });
  }

  /** A folder that both devices have written and received. */
  async function shareFolder(...added: Folder[]): Promise<void> {
    await addFolder(a, ...added);
    await syncUntilQuiet(a, b);
    await touchSettings(b);
    await syncUntilQuiet(a, b);
  }

  it("stays deleted when the other device had just added it", async () => {
    await addFolder(b, folder("Z"));
    await syncFiles(b, a);
    expect(state(a).folders).toEqual(["Z"]);

    await deleteFolder(a, "Z");

    await expectBoth([], ["feed-x@", "feed-y@"]);
  });

  it("stays deleted with the feed that was in it", async () => {
    await addFolder(b, folder("Z"));
    await addFeedIn(b, "feed-z", "Z");
    await syncFiles(b, a);

    await deleteFolder(a, "Z");

    await expectBoth([], ["feed-x@", "feed-y@"]);
  });

  it("stays deleted when the other device's clock is ahead", async () => {
    const ahead = folder("Z");
    ahead.createdAt = Date.now() + DAY_MS;
    await addFolder(b, ahead);
    await syncFiles(b, a);

    await deleteFolder(a, "Z");

    await expectBoth([], ["feed-x@", "feed-y@"]);
  });

  it("stays deleted when all feeds and folders go", async () => {
    await addFolder(b, folder("Z"), folder("W", [folder("Sub")]));
    await syncFiles(b, a);

    a.plugin.settings.feeds = [];
    a.plugin.settings.folders = [];
    await a.plugin.saveSettings();

    await expectBoth([], []);
  });

  it("stays deleted when the other device pinned it while apart", async () => {
    await shareFolder(folder("Z"));
    b.plugin.settings.folders[0].pinned = true;
    await b.plugin.saveSettings();

    await deleteFolder(a, "Z");

    await expectBoth([], ["feed-x@", "feed-y@"]);
  });

  it("stays deleted after a restart, when an older file arrived while closed", async () => {
    await shareFolder(folder("Z"));
    const older = sharedFiles(a.files);
    await deleteFolder(a, "Z");
    for (const [path, content] of older) a.files.set(path, content);

    const { synced } = a;
    a = await startDevice(undefined, a);
    a.synced = synced;

    await expectBoth([], ["feed-x@", "feed-y@"]);
  });

  it("leaves no old name behind when a just-added folder is renamed", async () => {
    await addFolder(b, folder("Z"));
    await addFeedIn(b, "feed-z", "Z");
    await syncFiles(b, a);

    await renameFolder(a, "Z", "Y");

    await expectBoth(["Y"], ["feed-x@", "feed-y@", "feed-z@Y"]);
  });

  it("writes no folder names into the record", async () => {
    await shareFolder(folder("Secret plans"));
    await deleteFolder(a, "Secret plans");

    expect(a.files.get(DATA_PATH)).toContain("feedRemovals");
    expect(a.files.get(DATA_PATH)).not.toContain("Secret plans");
  });

  describe("while the other device put a feed in it", () => {
    beforeEach(() => shareFolder(folder("Z", [folder("Sub")])));

    it("keeps a new feed, at the top level", async () => {
      await addFeedIn(b, "feed-z", "Z");
      await deleteFolder(a, "Z");

      await expectBoth([], ["feed-x@", "feed-y@", "feed-z@"]);
    });

    it("keeps a feed that was moved into its subfolder, at the top level", async () => {
      await moveFeed(b, "feed-y", "Z/Sub");
      await deleteFolder(a, "Z");

      await expectBoth([], ["feed-x@", "feed-y@"]);
    });

    it("keeps the feed when the other device's file arrives first", async () => {
      await moveFeed(b, "feed-y", "Z");
      await deleteFolder(a, "Z");
      await syncFiles(b, a);

      await expectBoth([], ["feed-x@", "feed-y@"]);
    });

    it.each(["deleting", "other"])(
      "puts a moved feed back in its earlier folder, %s device's file last",
      async (last) => {
        await addFolder(a, folder("News"));
        await moveFeed(a, "feed-y", "News");
        await syncUntilQuiet(a, b);
        await touchSettings(b);
        await syncUntilQuiet(a, b);
        await moveFeed(b, "feed-y", "Z");
        await deleteFolder(a, "Z");
        if (last === "deleting") await syncFiles(b, a);

        await expectBoth(["News"], ["feed-x@", "feed-y@News"]);
      },
    );

    it("keeps the feed in a new subfolder, at the top level", async () => {
      b.plugin.settings.folders[0].subfolders.push(folder("New"));
      await moveFeed(b, "feed-y", "Z/New");
      await deleteFolder(a, "Z");

      await expectBoth([], ["feed-x@", "feed-y@"]);
    });

    it("keeps the articles of the feed", async () => {
      await moveFeed(b, "feed-y", "Z");
      await deleteFolder(a, "Z");
      await syncUntilQuiet(a, b);

      for (const { plugin } of [a, b]) {
        expect(plugin.settings.feeds.map((f) => f.items.length)).toEqual([
          1, 1,
        ]);
      }
    });
  });

  it("follows a rename when the other device edited a feed in the folder", async () => {
    await shareFolder(folder("Z"));
    await moveFeed(a, "feed-y", "Z");
    await syncUntilQuiet(a, b);
    await touchSettings(b);
    await syncUntilQuiet(a, b);
    b.plugin.settings.feeds[1].autoDeleteDuration = 7;
    await b.plugin.saveSettings();

    await renameFolder(a, "Z", "Y");
    await syncFiles(b, a);

    await expectBoth(["Y"], ["feed-x@", "feed-y@Y"]);
  });

  describe("and made again on purpose", () => {
    beforeEach(async () => {
      await shareFolder(folder("Z"));
      await deleteFolder(a, "Z");
      await syncUntilQuiet(a, b);
    });

    it("stays on both devices", async () => {
      await vi.advanceTimersByTimeAsync(1000);
      await addFolder(b, folder("Z"));
      await expectBoth(["Z"], ["feed-x@", "feed-y@"]);
    });

    it("stays when a backup puts back the old folder", async () => {
      await addFolder(b, { ...folder("Z"), createdAt: 1, modifiedAt: 1 });
      await expectBoth(["Z"], ["feed-x@", "feed-y@"]);
    });

    it("goes again when it is deleted once more", async () => {
      await addFolder(b, folder("Z"));
      await syncUntilQuiet(a, b);
      await deleteFolder(b, "Z");
      await expectBoth([], ["feed-x@", "feed-y@"]);
    });
  });

  it("keeps a folder made after another device deleted one with that name", async () => {
    await addFolder(a, folder("Z"));
    await deleteFolder(a, "Z");
    await vi.advanceTimersByTimeAsync(1000);
    await addFolder(b, folder("Z"));

    await expectBoth(["Z"], ["feed-x@", "feed-y@"]);
  });

  it("records no delete for a folder that an import leaves out", async () => {
    await shareFolder(folder("Z"));
    a.plugin.settings.folders = [];
    await a.plugin.saveSettings({ replacesFolderList: true });

    expect(a.plugin.settings.feedRemovals).toBeUndefined();
  });

  it("gives way to an older version that keeps the folder", async () => {
    await addFolder(b, folder("Z"));
    await syncFiles(b, a);
    await deleteFolder(a, "Z");

    for (let round = 0; round < 12; round += 1) {
      await syncFiles(a, b);
      // The older version takes no notice of the record.
      forgetRecord(b);
      if (!state(b).folders.includes("Z")) {
        delete b.plugin.settings.feedRemovals;
        await addFolder(b, { ...folder("Z"), createdAt: 1 });
      }
      await syncFiles(b, a);
    }

    expect(state(a).folders).toEqual(["Z"]);
  });
});
