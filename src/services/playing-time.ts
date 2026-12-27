/** Seconds, except for the two counts of finished items. */
export interface PlayingCounts {
  listened: number;
  watched: number;
  /** Time won by playing podcasts faster than normal. */
  saved: number;
  podcasts: number;
  videos: number;
}

/**
 * One device's own totals (#2296). A bucket is a day, "2026-12-26", or for
 * older time a month, "2026-12". In it the counts are kept by feed id.
 */
export interface PlayingRecord {
  /** When this record began. A reset after it makes the record void. */
  since: number;
  /** The last reset this device knows of. */
  resetAt: number;
  buckets: Record<string, Record<string, PlayingCounts>>;
}

export type PlayingRange = "week" | "month" | "year" | "all";

export interface PlayingBar {
  label: string;
  listened: number;
  watched: number;
}

export interface PlayingSummary {
  total: PlayingCounts;
  bars: PlayingBar[];
  /** The most played first. */
  feeds: { feedId: string; listened: number; watched: number }[];
}

/** Days stay apart this long, enough for the week and the month. */
const DAYS_KEPT_APART = 62;
const DAY_MS = 24 * 60 * 60 * 1000;

const COUNT_KEYS = [
  "listened",
  "watched",
  "saved",
  "podcasts",
  "videos",
] as const;

const DAY_OR_MONTH = /^\d{4}-\d{2}(-\d{2})?$/;

export function newPlayingRecord(now: number, resetAt = 0): PlayingRecord {
  // Later than the reset, even when this device's clock is behind.
  return { since: Math.max(now, resetAt + 1), resetAt, buckets: {} };
}

function noCounts(): PlayingCounts {
  return { listened: 0, watched: 0, saved: 0, podcasts: 0, videos: 0 };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function addTo(target: PlayingCounts, counts: Partial<PlayingCounts>): void {
  for (const key of COUNT_KEYS) {
    // An undo on another day than the finish must not leave less than nothing.
    target[key] = Math.max(0, target[key] + (counts[key] ?? 0));
  }
}

export function addPlayed(
  record: PlayingRecord,
  bucket: string,
  feedId: string,
  counts: Partial<PlayingCounts>,
): void {
  const feeds = (record.buckets[bucket] ??= {});
  addTo((feeds[feedId] ??= noCounts()), counts);
}

/** Reads a device's file or local copy; null when it is damaged. */
export function readPlayingRecord(value: unknown): PlayingRecord | null {
  if (!isRecord(value) || typeof value.since !== "number") return null;
  const record: PlayingRecord = {
    since: value.since,
    resetAt: typeof value.resetAt === "number" ? value.resetAt : 0,
    buckets: {},
  };
  for (const [bucket, feeds] of Object.entries(
    isRecord(value.buckets) ? value.buckets : {},
  )) {
    if (!DAY_OR_MONTH.test(bucket) || !isRecord(feeds)) continue;
    for (const [feedId, stored] of Object.entries(feeds)) {
      if (!isRecord(stored)) continue;
      const counts: Partial<PlayingCounts> = {};
      for (const key of COUNT_KEYS) {
        const count = stored[key];
        if (typeof count === "number" && Number.isFinite(count)) {
          counts[key] = count;
        }
      }
      addPlayed(record, bucket, feedId, counts);
    }
  }
  return record;
}

/** The record as text, in whole seconds and without the zeros. */
export function writePlayingRecord(record: PlayingRecord): string {
  const buckets = Object.fromEntries(
    Object.entries(record.buckets).map(([bucket, feeds]) => [
      bucket,
      Object.fromEntries(
        Object.entries(feeds).map(([feedId, counts]) => [
          feedId,
          Object.fromEntries(
            COUNT_KEYS.map((key) => [key, Math.round(counts[key])]).filter(
              ([, count]) => count !== 0,
            ),
          ),
        ]),
      ),
    ]),
  );
  return JSON.stringify({ version: 1, ...record, buckets });
}

/** Adds everything in `other` to `record`. */
export function addRecord(record: PlayingRecord, other: PlayingRecord): void {
  for (const [bucket, feeds] of Object.entries(other.buckets)) {
    for (const [feedId, counts] of Object.entries(feeds)) {
      addPlayed(record, bucket, feedId, counts);
    }
  }
}

/** A day's key in the device's own time zone. */
export function dayKey(date: Date): string {
  const two = (value: number): string => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** Joins old days into their months, so that the record stays small. */
export function joinOldDays(record: PlayingRecord, now: number): void {
  const oldest = dayKey(new Date(now - DAYS_KEPT_APART * DAY_MS));
  for (const [bucket, feeds] of Object.entries(record.buckets)) {
    if (bucket.length === 7 || bucket >= oldest) continue;
    for (const [feedId, counts] of Object.entries(feeds)) {
      addPlayed(record, bucket.slice(0, 7), feedId, counts);
    }
    delete record.buckets[bucket];
  }
}

export function latestReset(records: readonly PlayingRecord[]): number {
  return Math.max(0, ...records.map(({ resetAt }) => resetAt));
}

interface RangeBars {
  labels: string[];
  /** The bar a bucket belongs to, or -1 when it is outside the range. */
  barOf: (bucket: string) => number;
}

function weekBars(now: Date, firstDayOfWeek: number): RangeBars {
  const offset = (now.getDay() - firstDayOfWeek + 7) % 7;
  const days = Array.from(
    { length: 7 },
    (_, index) =>
      new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() - offset + index,
      ),
  );
  const keys = days.map(dayKey);
  return {
    labels: days.map((day) =>
      day.toLocaleDateString(undefined, { weekday: "short" }),
    ),
    barOf: (bucket) => keys.indexOf(bucket),
  };
}

function monthBars(now: Date): RangeBars {
  const month = dayKey(now).slice(0, 7);
  const length = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const starts = [1, 8, 15, 22, 29].filter((day) => day <= length);
  return {
    labels: starts.map((day) => {
      const last = Math.min(day + 6, length);
      return last === day ? String(day) : `${day}-${last}`;
    }),
    barOf: (bucket) =>
      bucket.length === 10 && bucket.startsWith(month)
        ? Math.floor((Number(bucket.slice(8)) - 1) / 7)
        : -1,
  };
}

function yearBars(now: Date): RangeBars {
  const year = String(now.getFullYear());
  return {
    labels: Array.from({ length: 12 }, (_, month) =>
      new Date(now.getFullYear(), month, 1).toLocaleDateString(undefined, {
        month: "short",
      }),
    ),
    barOf: (bucket) =>
      bucket.startsWith(year) ? Number(bucket.slice(5, 7)) - 1 : -1,
  };
}

function allBars(now: Date, buckets: readonly string[]): RangeBars {
  const years = buckets.map((bucket) => Number(bucket.slice(0, 4)));
  const first = Math.min(now.getFullYear(), ...years);
  const last = Math.max(now.getFullYear(), ...years);
  return {
    labels: Array.from({ length: last - first + 1 }, (_, index) =>
      String(first + index),
    ),
    barOf: (bucket) => Number(bucket.slice(0, 4)) - first,
  };
}

/** Adds the devices' records together for one range. */
export function summarizePlaying(
  records: readonly PlayingRecord[],
  range: PlayingRange,
  now: Date,
  firstDayOfWeek = 1,
): PlayingSummary {
  const resetAt = latestReset(records);
  const valid = records.filter(({ since }) => since > resetAt);
  const { labels, barOf } = {
    week: () => weekBars(now, firstDayOfWeek),
    month: () => monthBars(now),
    year: () => yearBars(now),
    all: () =>
      allBars(
        now,
        valid.flatMap(({ buckets }) => Object.keys(buckets)),
      ),
  }[range]();

  const total = noCounts();
  const bars = labels.map((label) => ({ label, listened: 0, watched: 0 }));
  const feeds = new Map<string, PlayingCounts>();
  for (const { buckets } of valid) {
    for (const [bucket, byFeed] of Object.entries(buckets)) {
      const bar = bars[barOf(bucket)];
      if (!bar) continue;
      for (const [feedId, counts] of Object.entries(byFeed)) {
        addTo(total, counts);
        bar.listened += counts.listened;
        bar.watched += counts.watched;
        const feed = feeds.get(feedId) ?? noCounts();
        addTo(feed, counts);
        feeds.set(feedId, feed);
      }
    }
  }
  return {
    total,
    bars,
    feeds: [...feeds]
      .map(([feedId, { listened, watched }]) => ({ feedId, listened, watched }))
      .filter(({ listened, watched }) => listened + watched > 0)
      .sort(
        (left, right) =>
          right.listened + right.watched - (left.listened + left.watched),
      ),
  };
}
