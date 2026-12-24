/**
 * @vitest-environment jsdom
 * A device deletes a feed, and then receives a settings file that the other
 * device wrote before it saw the delete (#2244).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Feed } from "../../../src/types/types";
import {
  deliverOneWay,
  type Device,
  feed,
  feedState,
  FOLDER,
  SETTLE_MS,
  SHARDS,
  sharedFiles,
  startDevice,
  syncUntilQuiet,
} from "./two-device-sync";

const DATA_PATH = `${FOLDER}/data.json`;

describe("an older settings file that arrives after a feed was deleted (#2244)", () => {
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

  async function deleteFeedOnA(id: string): Promise<void> {
    a.plugin.settings.feeds = a.plugin.settings.feeds.filter(
      (entry) => entry.feedId !== id,
    );
    await a.plugin.saveSettings();
  }

  async function changeSettingOnB(): Promise<void> {
    b.plugin.settings.refreshInterval += 5;
    await b.plugin.saveSettings();
  }

  async function expectSettled(feeds: string[]): Promise<void> {
    expect(await syncUntilQuiet(a, b)).toBe(true);
    for (const device of [a, b]) {
      expect(feedState(device)).toEqual(feeds);
      expect(device.plugin.stagedArrivalRecoveryIssues).toEqual([]);
    }
    a.plugin.settings.maxItems = 77;
    await a.plugin.saveSettings();
    expect(await syncUntilQuiet(a, b)).toBe(true);
    expect(b.plugin.settings.maxItems).toBe(77);
  }

  it("keeps the feed deleted, and both devices can still save", async () => {
    await deleteFeedOnA("feed-y");
    await changeSettingOnB();
    await deliverOneWay(b, a);

    await expectSettled(["feed-x:1"]);
    expect(a.plugin.settings.refreshInterval).toBe(
      b.plugin.settings.refreshInterval,
    );
  });

  it("keeps the feed deleted when several older files arrive", async () => {
    await deleteFeedOnA("feed-y");
    for (let round = 0; round < 7; round += 1) {
      await changeSettingOnB();
      await deliverOneWay(b, a);
      expect(feedState(a)).toEqual(["feed-x:1"]);
    }

    await expectSettled(["feed-x:1"]);
  });

  it("removes the feed from a file that differs in nothing else", async () => {
    await deleteFeedOnA("feed-y");
    a.files.set(DATA_PATH, b.files.get(DATA_PATH) ?? "");
    a.reload(DATA_PATH);
    await vi.advanceTimersByTimeAsync(SETTLE_MS);

    const written = JSON.parse(a.files.get(DATA_PATH) ?? "{}") as {
      feeds: Feed[];
    };
    expect(written.feeds.map((entry) => entry.feedId)).toEqual(["feed-x"]);
    await expectSettled(["feed-x:1"]);
  });

  it("keeps the feed deleted when the file arrives while the app is closed", async () => {
    await deleteFeedOnA("feed-y");
    await changeSettingOnB();
    a.files.set(DATA_PATH, b.files.get(DATA_PATH) ?? "");
    b.synced = sharedFiles(b.files);
    const synced = a.synced;
    a = await startDevice(undefined, a);
    a.synced = synced;

    await expectSettled(["feed-x:1"]);
  });

  it("keeps one feed when it was deleted and added again", async () => {
    await deleteFeedOnA("feed-y");
    a.plugin.settings.feeds.push({ ...feed("feed-y"), feedId: "feed-z" });
    await a.plugin.saveSettings();
    await changeSettingOnB();
    await deliverOneWay(b, a);

    await expectSettled(["feed-x:1", "feed-y:1"]);
  });

  it("keeps the feed deleted when the other device renamed the feed before it saw the delete", async () => {
    await deleteFeedOnA("feed-y");
    b.plugin.settings.feeds[1].title = "Renamed";
    await b.plugin.saveSettings();
    await deliverOneWay(b, a);

    await expectSettled(["feed-x:1"]);
  });

  it("ignores an old article file once both devices agree on the delete", async () => {
    const shard = `${SHARDS}/feed-y.json`;
    const oldShard = b.files.get(shard) ?? "";
    await deleteFeedOnA("feed-y");
    await changeSettingOnB();
    await deliverOneWay(b, a);
    await syncUntilQuiet(a, b);
    await changeSettingOnB();
    await syncUntilQuiet(a, b);

    a.files.set(shard, oldShard);
    a.reload(shard);
    await vi.advanceTimersByTimeAsync(SETTLE_MS);

    await expectSettled(["feed-x:1"]);
  });

  describe("a feed that is added back with its id", () => {
    async function restoreFeedOnB(): Promise<void> {
      b.plugin.settings.feeds.push(feed("feed-y"));
      await b.plugin.saveSettings();
    }

    /** Copies all of one device's files to the other, which is closed. */
    async function restartWithFilesOf(
      from: Device,
      closed: Device,
    ): Promise<Device> {
      const files = sharedFiles(from.files);
      for (const path of sharedFiles(closed.files).keys()) {
        if (!files.has(path)) closed.files.delete(path);
      }
      for (const [path, content] of files) closed.files.set(path, content);
      from.synced = files;
      return startDevice(undefined, closed);
    }

    it("stays when its articles arrive after the list, and the other device closed", async () => {
      await deleteFeedOnA("feed-y");
      await syncUntilQuiet(a, b);
      await restoreFeedOnB();
      await deliverOneWay(b, a, DATA_PATH);
      await deliverOneWay(b, a);
      expect(feedState(a)).toEqual(["feed-x:1", "feed-y:1"]);
      b = await restartWithFilesOf(a, b);

      await expectSettled(["feed-x:1", "feed-y:1"]);
    });

    it("stays when its articles arrive after this device started", async () => {
      await deleteFeedOnA("feed-y");
      await syncUntilQuiet(a, b);
      await restoreFeedOnB();
      a.files.set(DATA_PATH, b.files.get(DATA_PATH) ?? "");
      b.synced.set(DATA_PATH, b.files.get(DATA_PATH) ?? "");
      const synced = a.synced;
      a = await startDevice(undefined, a);
      a.synced = synced;
      await deliverOneWay(b, a);

      await expectSettled(["feed-x:1", "feed-y:1"]);
    });

    it("stays when the other device had deleted it while this one was closed", async () => {
      b.plugin.settings.feeds.splice(1, 1);
      await b.plugin.saveSettings();
      a = await restartWithFilesOf(b, a);
      a.plugin.settings.refreshInterval += 5;
      await a.plugin.saveSettings();
      await syncUntilQuiet(a, b);
      await restoreFeedOnB();
      await deliverOneWay(b, a, DATA_PATH);

      expect(feedState(a)).toEqual(["feed-x:1", "feed-y:0"]);
      await deliverOneWay(b, a);
      await expectSettled(["feed-x:1", "feed-y:1"]);
    });
  });
});
