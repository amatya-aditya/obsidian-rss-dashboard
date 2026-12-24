/**
 * @vitest-environment jsdom
 * A device deletes a feed, and then receives a settings file that the other
 * device wrote before it saw the delete (#2244).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  deliverOneWay,
  type Device,
  feed,
  feedState,
  FOLDER,
  SETTLE_MS,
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

    expect(a.files.get(DATA_PATH)).not.toContain("feed-y");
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

  it("agrees when the other device renamed the feed before it saw the delete", async () => {
    await deleteFeedOnA("feed-y");
    b.plugin.settings.feeds[1].title = "Renamed";
    await b.plugin.saveSettings();
    await deliverOneWay(b, a);

    await expectSettled(["feed-x:1", "Renamed:1"]);
  });
});
