/**
 * @vitest-environment jsdom
 * Two devices that share a record of deleted feeds, so a delete on one holds on
 * the other whatever it knew or changed (#2259).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Feed, RssDashboardSettings } from "../../../src/types/types";
import {
  deliverOneWay,
  type Device,
  feed,
  feedState,
  FOLDER,
  sharedFiles,
  SHARDS,
  startDevice,
  syncFiles,
  syncUntilQuiet,
} from "./two-device-sync";

const DATA_PATH = `${FOLDER}/data.json`;
const DAY_MS = 24 * 60 * 60 * 1000;

type StoredSettings = Partial<RssDashboardSettings> & { feeds: Feed[] };

function dataFile(device: Device): StoredSettings {
  return JSON.parse(device.files.get(DATA_PATH) ?? "{}") as StoredSettings;
}

async function removeFeed(device: Device, id: string): Promise<void> {
  const { settings } = device.plugin;
  settings.feeds = settings.feeds.filter((entry) => entry.feedId !== id);
  await device.plugin.saveSettings();
}

async function addFeed(device: Device, entry: Feed): Promise<void> {
  device.plugin.settings.feeds.push(entry);
  await device.plugin.saveSettings();
}

async function touchSettings(device: Device): Promise<void> {
  device.plugin.settings.refreshInterval += 5;
  await device.plugin.saveSettings();
}

describe("a feed deleted on one of two devices (#2259)", () => {
  let a: Device;
  let b: Device;

  beforeEach(async () => {
    vi.spyOn(console, "debug").mockImplementation(() => undefined);
    a = await startDevice();
    b = await startDevice(sharedFiles(a.files));
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function expectBoth(expected: string[]): Promise<void> {
    expect(await syncUntilQuiet(a, b)).toBe(true);
    expect(feedState(a)).toEqual(expected);
    expect(feedState(b)).toEqual(expected);
    for (const device of [a, b]) {
      expect(device.plugin.stagedArrivalRecoveryIssues).toEqual([]);
    }
  }

  it("stays deleted when the other device had just added it", async () => {
    await addFeed(b, feed("feed-z"));
    await syncFiles(b, a);
    expect(feedState(a)).toContain("feed-z:1");
    await removeFeed(a, "feed-z");

    await syncFiles(a, b);

    expect(feedState(b)).toEqual(["feed-x:1", "feed-y:1"]);
    await expectBoth(["feed-x:1", "feed-y:1"]);
  });

  it("stays deleted when all feeds go before the other device sent anything", async () => {
    await addFeed(b, feed("feed-z"));
    await syncFiles(b, a);
    a.plugin.settings.feeds = [];
    await a.plugin.saveSettings();

    await expectBoth([]);
  });

  it("stays deleted when the other device renamed it while apart", async () => {
    b.plugin.settings.feeds[1].title = "Renamed";
    await b.plugin.saveSettings();
    await removeFeed(a, "feed-y");

    await expectBoth(["feed-x:1"]);
  });

  it("stays deleted when the renamed feed's file arrives first", async () => {
    await removeFeed(a, "feed-y");
    b.plugin.settings.feeds[1].title = "Renamed";
    await b.plugin.saveSettings();
    await deliverOneWay(b, a);

    expect(feedState(a)).toEqual(["feed-x:1"]);
    await expectBoth(["feed-x:1"]);
  });

  it("removes the article file that the other device still wrote", async () => {
    await removeFeed(a, "feed-y");
    b.plugin.settings.feeds[1].items.push({
      ...feed("feed-y").items[0],
      guid: "guid-new",
    });
    await touchSettings(b);
    await deliverOneWay(b, a);
    await expectBoth(["feed-x:1"]);
    await touchSettings(a);
    await touchSettings(b);
    await expectBoth(["feed-x:1"]);

    expect(a.files.has(`${SHARDS}/feed-y.json`)).toBe(false);
    expect(b.files.has(`${SHARDS}/feed-y.json`)).toBe(false);
  });

  it("stays deleted after a restart, when an older file arrived while closed", async () => {
    await addFeed(b, feed("feed-z"));
    await syncUntilQuiet(a, b);
    const older = sharedFiles(b.files);
    await removeFeed(a, "feed-z");
    // The older file replaces the one that holds the record, articles included.
    for (const [path, content] of older) a.files.set(path, content);
    const synced = a.synced;
    a = await startDevice(undefined, a);
    a.synced = synced;

    expect(feedState(a)).toEqual(["feed-x:1", "feed-y:1"]);
    await expectBoth(["feed-x:1", "feed-y:1"]);
  });

  it("stays deleted when a device returns after months apart", async () => {
    await addFeed(b, feed("feed-z"));
    await syncFiles(b, a);
    await touchSettings(b);
    await removeFeed(a, "feed-z");
    await vi.advanceTimersByTimeAsync(200 * DAY_MS);
    await touchSettings(b);

    await syncFiles(b, a);

    expect(feedState(a)).toEqual(["feed-x:1", "feed-y:1"]);
    await expectBoth(["feed-x:1", "feed-y:1"]);
  });

  it("writes no names or addresses into the record", async () => {
    await removeFeed(a, "feed-y");

    expect(dataFile(a).feedRemovals?.deleted).toEqual({
      "feed-y": expect.any(Number) as number,
    });
  });

  it("records no delete for a feed that an import leaves out", async () => {
    a.plugin.settings.feeds = [feed("feed-x")];
    await a.plugin.saveSettings({ replacesFeedList: true });

    expect(dataFile(a).feeds).toHaveLength(1);
    expect(dataFile(a).feedRemovals).toBeUndefined();
  });

  describe("and added back on purpose", () => {
    beforeEach(async () => {
      await removeFeed(a, "feed-y");
      await syncUntilQuiet(a, b);
      await vi.advanceTimersByTimeAsync(1000);
    });

    it("keeps the feed when it is added again as a new feed", async () => {
      await addFeed(a, { ...feed("feed-y"), feedId: "feed-y2" });

      await expectBoth(["feed-x:1", "feed-y:1"]);
    });

    it("keeps a feed that a backup restores with its old id", async () => {
      await addFeed(a, feed("feed-y"));

      await expectBoth(["feed-x:1", "feed-y:1"]);
    });

    it("keeps a feed that the other device restores", async () => {
      await addFeed(b, feed("feed-y"));

      await expectBoth(["feed-x:1", "feed-y:1"]);
    });

    it("keeps a restored feed when a file from before the restore arrives", async () => {
      await touchSettings(b);
      await addFeed(a, feed("feed-y"));

      await syncFiles(b, a);

      expect(feedState(a)).toEqual(["feed-x:1", "feed-y:1"]);
      await expectBoth(["feed-x:1", "feed-y:1"]);
    });

    it("keeps a restored feed when the restored settings hold an old record", async () => {
      const { settings } = a.plugin;
      settings.feeds.push(feed("feed-y"));
      delete settings.feedRemovals;
      await a.plugin.saveSettings();

      await expectBoth(["feed-x:1", "feed-y:1"]);
    });

    it("removes the feed again when it is deleted once more", async () => {
      await addFeed(b, feed("feed-y"));
      await syncUntilQuiet(a, b);
      await removeFeed(b, "feed-y");

      await expectBoth(["feed-x:1"]);
    });
  });

  it("gives way to an older version that keeps the feed", async () => {
    await removeFeed(a, "feed-y");
    // An older version keeps the record it does not know, and the feed.
    let writes = 0;
    for (; writes < 10; writes += 1) {
      const file = dataFile(a);
      if (file.feeds.some((entry) => entry.feedId === "feed-y")) break;
      const { items: _items, ...entry } = feed("feed-y");
      a.files.set(
        DATA_PATH,
        JSON.stringify({ ...file, feeds: [...file.feeds, entry] }),
      );
      a.files.set(
        `${SHARDS}/feed-y.json`,
        b.files.get(`${SHARDS}/feed-y.json`) ?? "",
      );
      a.reload(`${SHARDS}/feed-y.json`);
      a.reload(DATA_PATH);
      await vi.advanceTimersByTimeAsync(5000);
    }

    expect(writes).toBeGreaterThan(1);
    expect(writes).toBeLessThan(10);
    expect(feedState(a)).toEqual(["feed-x:1", "feed-y:1"]);
    await touchSettings(a);
    expect(feedState(a)).toEqual(["feed-x:1", "feed-y:1"]);
  });
});
