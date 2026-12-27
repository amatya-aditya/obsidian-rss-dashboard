import { describe, expect, it } from "vitest";
import {
  addPlayed,
  joinOldDays,
  newPlayingRecord,
  readPlayingRecord,
  summarizePlaying,
  writePlayingRecord,
  type PlayingRecord,
} from "../../../src/services/playing-time";

/** A Saturday. */
const NOW = new Date(2026, 11, 26, 12);

function record(
  entries: [
    bucket: string,
    feedId: string,
    listened: number,
    watched?: number,
  ][],
  since = 1000,
): PlayingRecord {
  const result = newPlayingRecord(since);
  for (const [bucket, feedId, listened, watched = 0] of entries) {
    addPlayed(result, bucket, feedId, { listened, watched });
  }
  return result;
}

describe("summarizePlaying", () => {
  it("adds the devices together", () => {
    const summary = summarizePlaying(
      [
        record([["2026-12-26", "a", 600]]),
        record([
          ["2026-12-26", "a", 300],
          ["2026-12-25", "b", 0, 1200],
        ]),
      ],
      "week",
      NOW,
    );
    expect(summary.total).toMatchObject({ listened: 900, watched: 1200 });
    expect(summary.bars.map(({ listened }) => listened)).toEqual([
      0, 0, 0, 0, 0, 900, 0,
    ]);
    expect(summary.feeds.map(({ feedId }) => feedId)).toEqual(["b", "a"]);
  });

  it("starts the week on the given day", () => {
    const records = [record([["2026-12-20", "a", 60]])];
    expect(summarizePlaying(records, "week", NOW, 0).total.listened).toBe(60);
    expect(summarizePlaying(records, "week", NOW, 1).total.listened).toBe(0);
  });

  it("splits the month, the year and all time into bars", () => {
    const records = [
      record([
        ["2026-12-01", "a", 1],
        ["2026-12-31", "a", 2],
        ["2026-03", "a", 4],
        ["2024-05", "a", 8],
      ]),
    ];
    const listened = (range: "month" | "year" | "all") =>
      summarizePlaying(records, range, NOW).bars.map((bar) => bar.listened);
    expect(listened("month")).toEqual([1, 0, 0, 0, 2]);
    expect(listened("year")).toEqual([0, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 3]);
    expect(listened("all")).toEqual([8, 0, 7]);
  });

  it("leaves out what was counted before the last reset on any device", () => {
    const old = record([["2026-12-26", "a", 600]], 1000);
    const reset = newPlayingRecord(5000, 5000);
    addPlayed(reset, "2026-12-26", "a", { listened: 60 });
    expect(summarizePlaying([old, reset], "all", NOW).total.listened).toBe(60);
  });
});

describe("the stored record", () => {
  it("survives writing and reading", () => {
    const before = record([["2026-12-26", "a", 600.4]]);
    const after = readPlayingRecord(JSON.parse(writePlayingRecord(before)));
    expect(after?.since).toBe(1000);
    expect(after?.buckets["2026-12-26"]?.a).toMatchObject({
      listened: 600,
      watched: 0,
    });
  });

  it("reads damaged content as far as it makes sense", () => {
    expect(readPlayingRecord(null)).toBeNull();
    expect(readPlayingRecord({ buckets: {} })).toBeNull();
    expect(
      readPlayingRecord({
        since: 1,
        buckets: { nonsense: { a: {} }, "2026-12": { a: { listened: "x" } } },
      }),
    ).toMatchObject({ buckets: { "2026-12": { a: { listened: 0 } } } });
  });

  it("joins old days into their month and loses nothing", () => {
    const value = record([
      ["2026-09-01", "a", 10],
      ["2026-09-02", "a", 20],
      ["2026-12-20", "a", 5],
    ]);
    joinOldDays(value, NOW.getTime());
    expect(Object.keys(value.buckets).sort()).toEqual([
      "2026-09",
      "2026-12-20",
    ]);
    expect(value.buckets["2026-09"]?.a?.listened).toBe(30);
  });

  it("never goes below zero", () => {
    const value = newPlayingRecord(1);
    addPlayed(value, "2026-12-26", "a", { podcasts: -1 });
    expect(value.buckets["2026-12-26"]?.a?.podcasts).toBe(0);
  });
});
