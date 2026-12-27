/**
 * @vitest-environment jsdom
 * Playing time and the history note on two devices that share a vault (#2296).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { summarizePlaying } from "../../../src/services/playing-time";
import type { PlaybackRecords } from "../../../src/services/playback-records";
import type { FeedItem } from "../../../src/types/types";
import {
  type Device,
  FOLDER,
  sharedFiles,
  startDevice,
  syncUntilQuiet,
} from "./two-device-sync";

const HISTORY = "RSS Dashboard/Playback history";

function records({ plugin }: Device): PlaybackRecords {
  const { records: value } = plugin.playbackQueue;
  if (!value) throw new Error("The plugin records nothing.");
  return value;
}

function itemOf({ plugin }: Device): FeedItem {
  const item = plugin.settings.feeds[0]?.items[0];
  if (!item) throw new Error("The device has no article.");
  return item;
}

async function listen(device: Device, seconds: number): Promise<void> {
  records(device).played(itemOf(device), "podcast", seconds, seconds * 2);
  await records(device).time.flush();
}

async function totals(device: Device) {
  const all = await records(device).time.records();
  return summarizePlaying(all, "all", new Date()).total;
}

const timeFiles = ({ files }: Device, folder = FOLDER) =>
  [...files.keys()].filter((path) =>
    path.startsWith(`${folder}/playing-time/`),
  );

describe("playing time on two devices (#2296)", () => {
  let a: Device;
  let b: Device;

  beforeEach(async () => {
    vi.spyOn(console, "debug").mockImplementation(() => undefined);
    a = await startDevice();
    b = await startDevice(sharedFiles(a.files));
    for (const { plugin } of [a, b]) {
      plugin.settings.media.countPlayingTime = true;
    }
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("shows the same totals on both, and counts nothing twice", async () => {
    await listen(a, 600);
    await listen(b, 300);
    for (let round = 0; round < 3; round += 1) {
      expect(await syncUntilQuiet(a, b)).toBe(true);
      expect(await totals(a)).toMatchObject({ listened: 900, saved: 900 });
      expect(await totals(b)).toEqual(await totals(a));
    }
    expect(timeFiles(a)).toHaveLength(2);
  });

  it("keeps the totals after a restart, also when the file was not written", async () => {
    records(a).played(itemOf(a), "video", 600, 600);
    const restarted = await startDevice(undefined, a);
    expect(await totals(restarted)).toMatchObject({ watched: 600 });
  });

  it("reads its own file when the local copy is gone", async () => {
    await listen(a, 600);
    a.app.saveLocalStorage("rss-dashboard-playing-time", null);
    const restarted = await startDevice(undefined, a);
    restarted.plugin.settings.media.countPlayingTime = true;
    await records(restarted).time.start();
    await listen(restarted, 60);
    expect(await totals(restarted)).toMatchObject({ listened: 660 });
  });

  it("clears both devices on a reset, and counts again after it", async () => {
    await listen(a, 600);
    await listen(b, 300);
    await syncUntilQuiet(a, b);
    await records(a).time.reset();
    expect(await totals(a)).toMatchObject({ listened: 0 });
    await syncUntilQuiet(a, b);
    expect(await totals(b)).toMatchObject({ listened: 0 });

    await listen(b, 60);
    await syncUntilQuiet(a, b);
    expect(await totals(a)).toMatchObject({ listened: 60 });
    expect(await totals(b)).toMatchObject({ listened: 60 });
  });

  it("takes the files along when the metadata folder changes", async () => {
    await listen(a, 600);
    await listen(b, 300);
    await syncUntilQuiet(a, b);
    a.plugin.settings.metadataStorageFolder = "Sync/moved";
    expect(await totals(a)).toMatchObject({ listened: 900 });
    expect(timeFiles(a, "Sync/moved")).toHaveLength(2);
  });

  it("takes a finish back on the day it was counted, and keeps the hours", async () => {
    await listen(a, 600);
    records(a).finished(itemOf(a), "podcast", "key");
    expect(await totals(a)).toMatchObject({ listened: 600, podcasts: 1 });
    vi.setSystemTime(Date.now() + 24 * 60 * 60 * 1000);
    const change = records(a).notFinished(itemOf(a), "podcast", "key");
    await vi.runAllTimersAsync();
    await change;
    expect(await totals(a)).toMatchObject({ listened: 600, podcasts: 0 });
  });

  it("counts nothing until the setting is turned on", async () => {
    a.plugin.settings.media.countPlayingTime = undefined;
    await listen(a, 600);
    records(a).finished(itemOf(a), "podcast", "key");
    expect(await totals(a)).toMatchObject({ listened: 0, podcasts: 0 });
    expect(timeFiles(a)).toEqual([]);
  });
});

describe("the history note (#2296)", () => {
  let device: Device;

  beforeEach(async () => {
    vi.spyOn(console, "debug").mockImplementation(() => undefined);
    device = await startDevice();
    device.plugin.settings.media.writeHistoryNote = true;
  });

  afterEach(() => vi.restoreAllMocks());

  const settle = () =>
    vi.waitFor(() => new Promise((resolve) => setTimeout(resolve, 20)));
  const notes = ({ files }: Device) =>
    [...files].filter(([path]) => path.startsWith(HISTORY));
  const lines = (from: Device) =>
    notes(from).flatMap(([, text]) =>
      text.split("\n").filter((line) => line.startsWith("- ")),
    );

  it("creates no note while both settings are off", async () => {
    device.plugin.settings.media.writeHistoryNote = undefined;
    const before = device.files.size;
    records(device).finished(itemOf(device), "podcast", "key");
    await settle();
    expect(notes(device)).toEqual([]);
    expect(
      [...device.files.keys()].filter((path) => path.endsWith(".md")),
    ).toEqual([]);
    expect(device.files.size).toBeGreaterThanOrEqual(before);
  });

  it("adds one line for an item, also after a restart, and Undo removes it", async () => {
    const item = itemOf(device);
    const undo = records(device).finished(item, "podcast", "key");
    await settle();
    expect(notes(device)[0]?.[0]).toMatch(/\/\d{4}-\d{2} \w+ \w{4}\.md$/);
    expect(lines(device)).toEqual([
      expect.stringMatching(
        /^- \d{4}-\d{2}-\d{2} · \[feed-x\]\(https:\/\/feed-x\.test\/1\) · feed-x · Podcast$/,
      ),
    ]);

    const restarted = await startDevice(undefined, device);
    restarted.plugin.settings.media.writeHistoryNote = true;
    records(restarted).finished(itemOf(restarted), "podcast", "key");
    await settle();
    expect(lines(restarted)).toHaveLength(1);

    undo();
    await settle();
    expect(lines(device)).toEqual([]);
  });

  it("keeps the line of an item that was not finished after all, and says so", async () => {
    const item = itemOf(device);
    records(device).finished(item, "podcast", "key");
    await settle();
    // Twice on one day is one line, and that line is the one to mark.
    records(device).finished(item, "podcast", "key");
    await records(device).notFinished(item, "podcast", "key");
    await settle();
    expect(lines(device)).toEqual([
      expect.stringMatching(/ · Podcast · Not finished$/),
    ]);
    expect(records(device).historyNote()?.path).toBe(notes(device)[0]?.[0]);
  });

  it("stays inside the vault", async () => {
    device.plugin.settings.media.historyNoteFolder = "../elsewhere";
    records(device).finished(itemOf(device), "video", "key");
    await settle();
    expect(lines(device)).toHaveLength(1);
  });
});
