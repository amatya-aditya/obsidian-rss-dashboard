import { describe, expect, it } from "vitest";
import {
  formatLength,
  parseLengthSeconds,
  remainingSeconds,
} from "../../../src/utils/media-length";
import {
  filterQueue,
  isQueueFiltered,
  NO_QUEUE_FILTERS,
  QUEUE_SORTS,
  type QueueFilters,
  type QueueListItem,
} from "../../../src/utils/queue-list";
import { queueItem } from "../services/playback-queue-fixtures";

const entries: QueueListItem[] = [
  {
    item: queueItem({
      guid: "long",
      title: "Bread",
      duration: "1:00:00",
      pubDate: "2026-12-01T00:00:00Z",
      tags: [{ name: "Food", color: "#fff" }],
    }),
    feed: { feedId: "1", title: "Kitchen" },
    kind: "podcast",
  },
  {
    item: queueItem({
      guid: "started",
      title: "Apples",
      duration: "2:00:00",
      pubDate: "2026-12-03T00:00:00Z",
      playbackProgress: { position: 6000, duration: 7200, lastUpdated: 1 },
    }),
    feed: { feedId: "2", title: "Garden" },
    kind: "video",
  },
  {
    item: queueItem({
      guid: "unknown",
      title: "Cider",
      duration: undefined,
      pubDate: "not a date",
    }),
    feed: { feedId: "2", title: "Garden" },
    kind: "twitch",
  },
];

const show = (change: Partial<QueueFilters>, downloaded: string[] = []) =>
  filterQueue(entries, { ...NO_QUEUE_FILTERS, ...change }, ({ guid }) =>
    downloaded.includes(guid),
  ).map(({ item }) => item.guid);

const sorted = (label: string) => {
  const sort = QUEUE_SORTS.find((one) => one.label === label);
  return [...entries].sort(sort?.compare).map(({ item }) => item.guid);
};

describe("queue filters", () => {
  it("searches titles and feeds, whatever the case", () => {
    expect(show({ text: "bread" })).toEqual(["long"]);
    expect(show({ text: " GARDEN " })).toEqual(["started", "unknown"]);
  });

  it("filters by type, progress, download, feed and tag", () => {
    expect(show({ kind: "podcast" })).toEqual(["long"]);
    expect(show({ kind: "video" })).toEqual(["started", "unknown"]);
    expect(show({ progress: "started" })).toEqual(["started"]);
    expect(show({ progress: "unstarted" })).toEqual(["long", "unknown"]);
    expect(show({ downloaded: true }, ["long"])).toEqual(["long"]);
    expect(show({ feedId: "2" })).toEqual(["started", "unknown"]);
    expect(show({ tag: "Food" })).toEqual(["long"]);
  });

  it("combines filters", () => {
    expect(show({ feedId: "2", progress: "started" })).toEqual(["started"]);
  });

  it("counts blank text as no filter", () => {
    expect(isQueueFiltered({ ...NO_QUEUE_FILTERS, text: "  " })).toBe(false);
  });
});

describe("queue sorts", () => {
  it.each([
    ["Newest first", ["started", "long", "unknown"]],
    ["Oldest first", ["long", "started", "unknown"]],
    ["Shortest first", ["started", "long", "unknown"]],
    ["Longest first", ["long", "started", "unknown"]],
    ["Feed", ["started", "unknown", "long"]],
    ["Title", ["started", "long", "unknown"]],
  ])("%s", (label, order) => {
    expect(sorted(label)).toEqual(order);
  });
});

describe("media length", () => {
  it.each([
    ["3600", 3600],
    ["62:05", 3725],
    ["1:02:05", 3725],
    ["", null],
    ["0", null],
    ["about an hour", null],
  ])("reads %s", (text, seconds) => {
    expect(parseLengthSeconds(text)).toBe(seconds);
  });

  it("writes hours and minutes", () => {
    expect([20, 2520, 3600, 3900].map(formatLength)).toEqual([
      "1 min",
      "42 min",
      "1 h",
      "1 h 5 min",
    ]);
  });

  it("counts an item played to its end in full, since it starts over", () => {
    const item = queueItem({
      playbackProgress: { position: 598, duration: 600, lastUpdated: 1 },
    });
    expect(remainingSeconds(item)).toBe(600);
  });
});
