/**
 * @vitest-environment jsdom
 * Two devices that share a playback queue: a change made on either one while
 * they were apart is kept on both (#2295).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addToQueue,
  queueEntries,
  removeFromQueue,
  reorderQueue,
} from "../../../src/services/playback-queue";
import type { PlaybackQueue } from "../../../src/types/types";
import {
  type Device,
  sharedFiles,
  startDevice,
  syncFiles,
  syncUntilQuiet,
} from "./two-device-sync";

const ref = (guid: string) => ({ feedId: "feed-x", guid });
const order = ({ plugin }: Device) =>
  queueEntries(plugin.settings.playbackQueue).map(({ guid }) => guid);

async function change(
  { plugin }: Device,
  edit: (queue: PlaybackQueue | undefined) => PlaybackQueue | undefined,
): Promise<void> {
  // The clocks of the edits must differ, as they do for a person.
  await vi.advanceTimersByTimeAsync(10);
  plugin.settings.playbackQueue = edit(plugin.settings.playbackQueue);
  await plugin.saveSettings();
}

describe("the playback queue on two devices (#2295)", () => {
  let a: Device;
  let b: Device;

  beforeEach(async () => {
    vi.spyOn(console, "debug").mockImplementation(() => undefined);
    a = await startDevice();
    b = await startDevice(sharedFiles(a.files));
    vi.useFakeTimers();
    await change(a, (queue) =>
      addToQueue(queue, [ref("1"), ref("2"), ref("3")], "end"),
    );
    await syncUntilQuiet(a, b);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function expectBoth(expected: string[]): Promise<void> {
    expect(await syncUntilQuiet(a, b)).toBe(true);
    expect(order(a)).toEqual(expected);
    expect(order(b)).toEqual(expected);
  }

  it("reaches the other device", async () => {
    await expectBoth(["1", "2", "3"]);
  });

  it("keeps an addition and a removal made while apart", async () => {
    await change(a, (queue) => removeFromQueue(queue, [ref("1")]));
    await change(b, (queue) => addToQueue(queue, [ref("4")], "end"));
    await expectBoth(["2", "3", "4"]);
  });

  it("takes the later order when both reordered", async () => {
    await change(a, (queue) => reorderQueue(queue, [ref("3")]));
    await change(b, (queue) => reorderQueue(queue, [ref("2")]));
    await expectBoth(["2", "1", "3"]);
  });

  it("keeps settings the other device changed beside the queue", async () => {
    await change(a, (queue) => addToQueue(queue, [ref("4")], "next"));
    b.plugin.settings.maxItems = 77;
    await b.plugin.saveSettings();
    await expectBoth(["4", "1", "2", "3"]);
    expect(a.plugin.settings.maxItems).toBe(77);
    expect(b.plugin.settings.maxItems).toBe(77);
  });

  it("keeps a change when an older file arrived while the app was closed", async () => {
    await change(b, (queue) => addToQueue(queue, [ref("4")], "end"));
    await change(a, (queue) => removeFromQueue(queue, [ref("2")]));
    // Sync replaces the file before the plugin starts again.
    for (const [path, content] of sharedFiles(b.files)) {
      a.files.set(path, content);
      a.synced.set(path, content);
    }
    await a.plugin.loadSettings();
    expect(order(a)).toEqual(["1", "3", "4"]);
    await syncFiles(a, b);
    await expectBoth(["1", "3", "4"]);
  });
});
