import { beforeEach, describe, expect, it, vi } from "vitest";
import { App, TFile } from "obsidian";
import { FinishedItems } from "../../../src/services/finished-items";
import { FinishedMediaNotes } from "../../../src/services/finished-media-notes";
import { PlaybackQueueService } from "../../../src/services/playback-queue-service";
import { PlaybackRecords } from "../../../src/services/playback-records";
import { dayKey } from "../../../src/services/playing-time";
import type { PlayingTimeService } from "../../../src/services/playing-time-service";
import {
  DEFAULT_SETTINGS,
  type FeedItem,
  type RssDashboardSettings,
} from "../../../src/types/types";
import { QueuePlayback } from "../../../src/views/queue-playback";
import { queueFeed, queueItem } from "./playback-queue-fixtures";

const FEED = "https://show.example/feed";

describe("what a finished item leaves behind (#2296)", () => {
  let a: FeedItem;
  let b: FeedItem;
  let queue: PlaybackQueueService;
  let settings: RssDashboardSettings;
  let time: { [key: string]: ReturnType<typeof vi.fn> };
  let notes: FinishedMediaNotes;
  let properties: Record<string, unknown>;
  let playback: QueuePlayback;
  const saveNote = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    a = queueItem({ guid: "a", feedUrl: FEED });
    b = queueItem({ guid: "b", feedUrl: FEED });
    settings = {
      ...structuredClone(DEFAULT_SETTINGS),
      feeds: [queueFeed(FEED, [a, b])],
    };
    time = {
      add: vi.fn(),
      countFinished: vi.fn(),
      writeSoon: vi.fn(),
      isCounting: vi.fn(() => true),
    };
    properties = { title: "a" };
    const app = {
      ...App.createMock(),
      fileManager: {
        processFrontMatter: vi.fn(
          async (_note: TFile, edit: (values: typeof properties) => void) =>
            edit(properties),
        ),
      },
    } as unknown as App;
    saveNote.mockResolvedValue(new TFile());
    notes = new FinishedMediaNotes(app, {
      getSettings: () => settings,
      isReadOnly: () => false,
      getDeviceName: () => "Test 1234",
      findNote: () => Promise.resolve(null),
      saveNote,
    });
    queue = new PlaybackQueueService({
      getSettings: () => settings,
      saveSettings: () => Promise.resolve(),
      setRead: (item, read) => (item.read = read),
      setPosition: () => {},
      isReadOnly: () => false,
      records: new PlaybackRecords(
        time as unknown as PlayingTimeService,
        notes,
        new FinishedItems(app),
        () => settings,
      ),
    });
    playback = new QueuePlayback(queue, {
      play: vi.fn(),
      openQueue: vi.fn(),
      startsNext: () => true,
    });
  });

  it("counts an item that was never queued, and leaves playback to the player", () => {
    expect(playback.handleEnded(a)).toBe(false);
    expect(time.countFinished).toHaveBeenCalledExactlyOnceWith(
      `id-${FEED}`,
      "podcasts",
      1,
      dayKey(new Date()),
    );
  });

  it("counts a queued item once, and Undo takes it back", () => {
    queue.add(a, "end");
    const change = queue.finish(a);
    expect(time.countFinished).toHaveBeenCalledTimes(1);
    expect(queue.hasFinished(a)).toBe(true);
    change?.undo();
    expect(time.countFinished).toHaveBeenLastCalledWith(
      `id-${FEED}`,
      "podcasts",
      -1,
      dayKey(new Date()),
    );
    expect(queue.hasFinished(a)).toBe(false);
  });

  it("marks an item as not finished once the notice is gone", async () => {
    settings.media.saveNoteWhenFinished = true;
    queue.add(a, "end");
    queue.finish(a);
    await queue.markNotFinished(a);
    await notes.settled();
    expect(a.read).toBe(false);
    expect(queue.isQueued(a)).toBe(false);
    expect(queue.hasFinished(a)).toBe(false);
    expect(time.countFinished).toHaveBeenLastCalledWith(
      `id-${FEED}`,
      "podcasts",
      -1,
      dayKey(new Date()),
    );
  });

  it("does not count a removed item", () => {
    queue.add(a, "end");
    queue.remove([a]);
    expect(time.countFinished).not.toHaveBeenCalled();
  });

  it("reports playing time for the item that played, when the player moves on", () => {
    vi.useFakeTimers();
    for (let second = 0; second <= 4; second += 1) {
      playback.notePlaying(a, second * 2, 2);
      vi.advanceTimersByTime(1000);
    }
    expect(time.add).not.toHaveBeenCalled();
    playback.notePlaying(b, 0, 1);
    vi.useRealTimers();
    expect(time.add).toHaveBeenCalledExactlyOnceWith(`id-${FEED}`, {
      listened: 4,
      saved: 4,
    });
    expect(time.writeSoon).toHaveBeenCalled();
  });

  it("saves a note with the finish date and length only when asked", async () => {
    playback.handleEnded(a);
    await notes.settled();
    expect(saveNote).not.toHaveBeenCalled();

    settings.media.saveNoteWhenFinished = true;
    queue.add(b, "end");
    const change = queue.finish(b);
    await notes.settled();
    expect(saveNote).toHaveBeenCalledExactlyOnceWith(b);
    expect(properties).toEqual({
      title: "a",
      finished: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) as string,
      length_minutes: 10,
    });

    change?.undo();
    await notes.settled();
    expect(properties).not.toHaveProperty("finished");
  });
});
