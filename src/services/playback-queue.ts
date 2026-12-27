import type { PlaybackQueue, PlaybackQueueEntry } from "../types/types";
import { hashText } from "./storage-json";

/**
 * How long a removal is kept. A device that was away longer can bring a removed
 * item back. Shorter than for feeds, because every finished item leaves one.
 */
export const QUEUE_REMOVAL_LIFETIME_MS = 90 * 24 * 60 * 60 * 1000;

/** The settings key of the queue in `data.json`. */
export const PLAYBACK_QUEUE_KEY = "playbackQueue";

/** The part of an article that names it in the queue. */
export type QueueItemRef = PlaybackQueueEntry;

/** One item in all devices' records, short enough to keep after a removal. */
export function queueKey({ feedId, guid }: QueueItemRef): string {
  return hashText(`${feedId}\n${guid}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readTimes(value: unknown): Map<string, number> {
  return new Map(
    Object.entries(isRecord(value) ? value : {}).filter(
      (entry): entry is [string, number] =>
        typeof entry[1] === "number" && Number.isFinite(entry[1]),
    ),
  );
}

interface QueueState {
  entries: Map<string, PlaybackQueueEntry>;
  orderedAt: number;
  added: Map<string, number>;
  removed: Map<string, number>;
}

/** The queue as a file or device-local storage holds it, which can be damaged. */
function read(value: unknown): QueueState {
  const queue = isRecord(value) ? value : {};
  const added = readTimes(queue.added);
  const entries = new Map<string, PlaybackQueueEntry>();
  for (const entry of Array.isArray(queue.entries) ? queue.entries : []) {
    if (!isRecord(entry)) continue;
    const { feedId, guid } = entry;
    if (typeof feedId !== "string" || typeof guid !== "string") continue;
    const key = queueKey({ feedId, guid });
    if (added.has(key)) entries.set(key, { feedId, guid });
  }
  return {
    entries,
    orderedAt: typeof queue.orderedAt === "number" ? queue.orderedAt : 0,
    added,
    removed: readTimes(queue.removed),
  };
}

function write(state: QueueState, now: number): PlaybackQueue | undefined {
  const isQueued = (key: string): boolean =>
    (state.added.get(key) ?? 0) > (state.removed.get(key) ?? 0);
  const queued = [...state.entries].filter(([key]) => isQueued(key));
  const removed = [...state.removed].filter(
    ([key, time]) => !isQueued(key) && now - time <= QUEUE_REMOVAL_LIFETIME_MS,
  );
  if (queued.length === 0 && removed.length === 0) return undefined;
  return {
    entries: queued.map(([, entry]) => entry),
    orderedAt: state.orderedAt,
    added: Object.fromEntries(
      queued.map(([key]) => [key, state.added.get(key) ?? 0]),
    ),
    removed: Object.fromEntries(removed),
  };
}

function latest(
  left: ReadonlyMap<string, number>,
  right: ReadonlyMap<string, number>,
): Map<string, number> {
  const times = new Map(left);
  for (const [key, time] of right) {
    times.set(key, Math.max(time, times.get(key) ?? time));
  }
  return times;
}

/** Whether `left`'s order stands; the same answer whichever side is asked. */
function isOrderFirst(left: QueueState, right: QueueState): boolean {
  if (left.orderedAt !== right.orderedAt) {
    return left.orderedAt > right.orderedAt;
  }
  return [...left.entries.keys()].join() <= [...right.entries.keys()].join();
}

/**
 * Joins two copies of the queue. Items added or removed on either side all
 * count, the later time deciding for each item, and the later reorder stands.
 * An item only the other side has goes after the item it followed there. The
 * order of the sides makes no difference, so all devices reach the same queue.
 */
export function mergePlaybackQueues(
  left: unknown,
  right: unknown,
  now = Date.now(),
): PlaybackQueue | undefined {
  const sides = [read(left), read(right)] as const;
  const [first, second] = isOrderFirst(...sides)
    ? sides
    : ([sides[1], sides[0]] as const);
  const order = [...first.entries.keys()];
  let previous: string | null = null;
  for (const key of second.entries.keys()) {
    if (!first.entries.has(key)) {
      order.splice(previous === null ? 0 : order.indexOf(previous) + 1, 0, key);
    }
    previous = key;
  }
  const all = new Map([...second.entries, ...first.entries]);
  return write(
    {
      entries: new Map(
        order.flatMap((key) => {
          const entry = all.get(key);
          return entry ? [[key, entry] as const] : [];
        }),
      ),
      orderedAt: first.orderedAt,
      added: latest(first.added, second.added),
      removed: latest(first.removed, second.removed),
    },
    now,
  );
}

/** Whether joining `queue` into `other` would change `other`. */
export function hasNewerQueue(
  queue: unknown,
  other: unknown,
  now = Date.now(),
): boolean {
  const canonical = (value: PlaybackQueue | undefined): string => {
    if (!value) return "";
    const times = (record: Record<string, number>): string =>
      Object.entries(record).sort().join(";");
    return [
      value.entries.map(queueKey).join(),
      value.orderedAt,
      times(value.added),
      times(value.removed),
    ].join("|");
  };
  return (
    canonical(mergePlaybackQueues(queue, other, now)) !==
    canonical(mergePlaybackQueues(other, undefined, now))
  );
}

export function queueEntries(queue: unknown): PlaybackQueueEntry[] {
  return [...read(queue).entries.values()];
}

/** Later than the other time, even when this device's clock is behind. */
function after(time: number | undefined, now: number): number {
  return Math.max(now, (time ?? 0) + 1);
}

function insert(
  state: QueueState,
  items: readonly QueueItemRef[],
  position: "next" | "end",
  now: number,
): void {
  const inserted = new Map<string, PlaybackQueueEntry>();
  for (const { feedId, guid } of items) {
    const key = queueKey({ feedId, guid });
    inserted.set(key, { feedId, guid });
    state.added.set(
      key,
      after(
        Math.max(state.removed.get(key) ?? 0, state.added.get(key) ?? 0),
        now,
      ),
    );
  }
  const rest = [...state.entries].filter(([key]) => !inserted.has(key));
  // Moving an item that is already queued is a reorder; adding one is not.
  if (rest.length !== state.entries.size) {
    state.orderedAt = after(state.orderedAt, now);
  }
  state.entries = new Map(
    position === "next" ? [...inserted, ...rest] : [...rest, ...inserted],
  );
}

/** Puts items at the top or the end, moving those already in the queue. */
export function addToQueue(
  queue: unknown,
  items: readonly QueueItemRef[],
  position: "next" | "end",
  now = Date.now(),
): PlaybackQueue | undefined {
  const state = read(queue);
  insert(state, items, position, now);
  return write(state, now);
}

/** Automatic adding stops at this many items. Adding by hand does not. */
export const AUTO_QUEUE_LIMIT = 100;

export interface AutoQueueItem extends QueueItemRef {
  publishedAt: number;
  position: "next" | "end";
}

/**
 * Adds new episodes by themselves, the oldest first at either position. One
 * that is queued, or that left the queue, stays as it is. Each counts as added
 * when it was published, so a removal on a device that this one has not heard
 * from yet is always the later change, and stands.
 */
export function autoAddToQueue(
  queue: unknown,
  items: readonly AutoQueueItem[],
  now = Date.now(),
): { queue: PlaybackQueue | undefined; addedCount: number } {
  const state = read(queue);
  const inserted = {
    next: new Map<string, PlaybackQueueEntry>(),
    end: new Map<string, PlaybackQueueEntry>(),
  };
  let addedCount = 0;
  const oldestFirst = [...items].sort((a, b) => a.publishedAt - b.publishedAt);
  for (const { feedId, guid, publishedAt, position } of oldestFirst) {
    if (state.entries.size + addedCount >= AUTO_QUEUE_LIMIT) break;
    const key = queueKey({ feedId, guid });
    if (state.added.has(key) || state.removed.has(key)) continue;
    inserted[position].set(key, { feedId, guid });
    state.added.set(key, Math.min(publishedAt, now));
    addedCount += 1;
  }
  state.entries = new Map([
    ...inserted.next,
    ...state.entries,
    ...inserted.end,
  ]);
  return { queue: write(state, now), addedCount };
}

export function removeFromQueue(
  queue: unknown,
  items: readonly QueueItemRef[],
  now = Date.now(),
): PlaybackQueue | undefined {
  const state = read(queue);
  for (const item of items) {
    const key = queueKey(item);
    if (!state.entries.has(key)) continue;
    state.removed.set(key, after(state.added.get(key), now));
  }
  return write(state, now);
}

/** Takes a whole new order. Items it leaves out keep their order at the end. */
export function reorderQueue(
  queue: unknown,
  order: readonly QueueItemRef[],
  now = Date.now(),
): PlaybackQueue | undefined {
  const state = read(queue);
  const listed = order.map(queueKey).flatMap((key) => {
    const entry = state.entries.get(key);
    return entry ? [[key, entry] as const] : [];
  });
  state.entries = new Map([...listed, ...state.entries]);
  state.orderedAt = after(state.orderedAt, now);
  return write(state, now);
}

/**
 * Brings back the items and order of an earlier queue as a new change that
 * stands on every device, for Undo. Items added since stay, at the end.
 */
export function restoreQueue(
  queue: unknown,
  earlier: readonly QueueItemRef[],
  now = Date.now(),
): PlaybackQueue | undefined {
  const state = read(queue);
  const missing = earlier.filter((item) => !state.entries.has(queueKey(item)));
  insert(state, missing, "end", now);
  return reorderQueue(write(state, now), earlier, now);
}

/** Makes the queue exactly the one of an imported backup. */
export function replaceQueue(
  queue: unknown,
  imported: unknown,
  now = Date.now(),
): PlaybackQueue | undefined {
  const entries = queueEntries(imported);
  const wanted = new Set(entries.map(queueKey));
  const extra = queueEntries(queue).filter(
    (entry) => !wanted.has(queueKey(entry)),
  );
  return restoreQueue(removeFromQueue(queue, extra, now), entries, now);
}

const guidsByQueue = new WeakMap<PlaybackQueue, ReadonlySet<string>>();

/**
 * The guids of all queued articles, which cleanup must keep. Every change makes
 * a new queue object, so the set is built once for each; cleanup asks per item.
 */
export function queuedGuids(
  queue: PlaybackQueue | undefined,
): ReadonlySet<string> {
  if (!queue) return new Set();
  const known = guidsByQueue.get(queue);
  if (known) return known;
  const guids = new Set(queueEntries(queue).map((entry) => entry.guid));
  guidsByQueue.set(queue, guids);
  return guids;
}
