import type { Feed, FeedRemovals, Folder, PlaybackQueue } from "../types/types";
import { type DeletedTimes, folderCreationTimes } from "./folder-removals";
import { queueEntries, removeFromQueue } from "./playback-queue";

/**
 * How long a record is kept. A device that was away longer can bring a deleted
 * feed back, so this is far above a normal time apart.
 */
export const FEED_REMOVAL_LIFETIME_MS = 365 * 24 * 60 * 60 * 1000;

/** The settings key of the record in `data.json`. */
export const FEED_REMOVALS_KEY = "feedRemovals";

type Times = ReadonlyMap<string, number>;

function readTimes(value: unknown): Times {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return new Map();
  }
  return new Map(
    Object.entries(value).filter(
      (entry): entry is [string, number] =>
        typeof entry[1] === "number" && Number.isFinite(entry[1]),
    ),
  );
}

/** The record as a file or device-local storage holds it, which can be damaged. */
function read(value: unknown): { deleted: Times; restored: Times } {
  const { deleted, restored } = (value ?? {}) as Record<string, unknown>;
  return { deleted: readTimes(deleted), restored: readTimes(restored) };
}

function latest(left: Times, right: Times): Map<string, number> {
  const times = new Map(left);
  for (const [feedId, time] of right) {
    times.set(feedId, Math.max(time, times.get(feedId) ?? time));
  }
  return times;
}

/**
 * Joins two records: the later time stands for each feed. The order of the
 * sides makes no difference, so all devices reach the same record. Entries past
 * their lifetime go; returns undefined when none is left.
 */
export function mergeFeedRemovals(
  left: unknown,
  right: unknown,
  now = Date.now(),
): FeedRemovals | undefined {
  const [first, second] = [read(left), read(right)];
  const deleted = latest(first.deleted, second.deleted);
  const restored = latest(first.restored, second.restored);
  for (const feedId of new Set([...deleted.keys(), ...restored.keys()])) {
    const time = Math.max(deleted.get(feedId) ?? 0, restored.get(feedId) ?? 0);
    if (now - time <= FEED_REMOVAL_LIFETIME_MS) continue;
    deleted.delete(feedId);
    restored.delete(feedId);
  }
  if (deleted.size === 0 && restored.size === 0) return undefined;
  return {
    deleted: Object.fromEntries(deleted),
    restored: Object.fromEntries(restored),
  };
}

/** When each feed and folder was deleted that was not restored since. */
export function removalTimes(removals: unknown): DeletedTimes {
  const { deleted, restored } = read(removals);
  return new Map(
    [...deleted].filter(([key, time]) => time > (restored.get(key) ?? 0)),
  );
}

/**
 * The ids of the feeds that are deleted, and not restored since. Folders are in
 * the same record under keys that match no feed id (#2290).
 */
export function removedFeedIds(removals: unknown): Set<string> {
  return new Set(removalTimes(removals).keys());
}

/** The ids of the feeds the record says anything about, a delete or a restore. */
export function recordedFeedIds(removals: unknown): Set<string> {
  const { deleted, restored } = read(removals);
  return new Set([...deleted.keys(), ...restored.keys()]);
}

/** Whether `removals` holds a delete or restore that `other` lacks. */
export function hasNewerFeedRemovals(
  removals: unknown,
  other: unknown,
): boolean {
  const [mine, theirs] = [read(removals), read(other)];
  const isNewer = (left: Times, right: Times): boolean =>
    [...left].some(([feedId, time]) => time > (right.get(feedId) ?? 0));
  return (
    isNewer(mine.deleted, theirs.deleted) ||
    isNewer(mine.restored, theirs.restored)
  );
}

/**
 * Notes that feeds are back. The time is after the delete even when this
 * device's clock is behind the one that deleted it.
 */
export function restoreFeeds(
  removals: unknown,
  feedIds: readonly string[],
  now = Date.now(),
): FeedRemovals | undefined {
  const { deleted } = read(removals);
  const restored = Object.fromEntries(
    feedIds.map((feedId) => [
      feedId,
      Math.max(now, (deleted.get(feedId) ?? 0) + 1),
    ]),
  );
  return mergeFeedRemovals(removals, { restored }, now);
}

/**
 * Brings the record up to date before a save: a feed that `previous` listed and
 * `current` does not was deleted here, and a listed feed that the record calls
 * deleted was put back here, for example from a backup. Loads take deleted
 * feeds out of the list, so only the user can have added it. Folders follow the
 * same rules by their keys. `madeAt` has the time each was made, so that a
 * delete is always later, also when another device's clock is ahead.
 */
export function stampFeedRemovals(
  previous: readonly string[],
  current: readonly string[],
  removals: unknown,
  now = Date.now(),
  madeAt: ReadonlyMap<string, number> = new Map(),
): FeedRemovals | undefined {
  const listed = new Set(current);
  const removed = removedFeedIds(removals);
  const { restored } = read(removals);
  const deleted: Record<string, number> = {};
  for (const feedId of previous) {
    if (listed.has(feedId) || removed.has(feedId)) continue;
    deleted[feedId] = Math.max(
      now,
      (restored.get(feedId) ?? 0) + 1,
      (madeAt.get(feedId) ?? 0) + 1,
    );
  }
  return restoreFeeds(
    mergeFeedRemovals(removals, { deleted }, now),
    [...listed].filter((feedId) => removed.has(feedId)),
    now,
  );
}

/** The lists and record that this device last loaded, saved or merged. */
export interface KnownFeeds {
  feedIds: string[];
  /** When each folder was made, by its key in the record. */
  folders: ReadonlyMap<string, number>;
  removals?: FeedRemovals;
}

interface FeedListSettings {
  feeds: readonly Partial<Feed>[];
  folders: readonly Folder[];
  feedRemovals?: FeedRemovals;
  playbackQueue?: PlaybackQueue;
}

function feedIdsOf(feeds: readonly Partial<Feed>[]): string[] {
  return feeds.flatMap((feed) => (feed.feedId ? [feed.feedId] : []));
}

export function knownFeedsOf(settings: FeedListSettings): KnownFeeds {
  return {
    feedIds: feedIdsOf(settings.feeds),
    folders: folderCreationTimes(settings.folders),
    removals: settings.feedRemovals,
  };
}

/**
 * Takes the articles of deleted feeds out of the queue (#2398). It goes by the
 * record of deletes, so an entry whose feed is merely not here yet stays.
 */
function dropQueuedOfDeletedFeeds(settings: FeedListSettings): void {
  const deleted = removedFeedIds(settings.feedRemovals);
  if (deleted.size === 0) return;
  const queued = queueEntries(settings.playbackQueue).filter(({ feedId }) =>
    deleted.has(feedId),
  );
  if (queued.length === 0) return;
  const queue = removeFromQueue(settings.playbackQueue, queued);
  if (queue) settings.playbackQueue = queue;
  else delete settings.playbackQueue;
}

/**
 * Notes in the settings which feeds and folders the user deleted or put back
 * since `known`. A renamed or moved folder counts as deleted at its old path.
 * Every way to do so ends in a save or a reload, so none has to do this itself.
 */
export function recordFeedRemovals(
  settings: FeedListSettings,
  known: KnownFeeds,
): void {
  const removals = stampFeedRemovals(
    [...known.feedIds, ...known.folders.keys()],
    [
      ...feedIdsOf(settings.feeds),
      ...folderCreationTimes(settings.folders).keys(),
    ],
    // An import can replace the settings with ones from before a delete.
    mergeFeedRemovals(known.removals, settings.feedRemovals),
    Date.now(),
    known.folders,
  );
  if (removals) settings.feedRemovals = removals;
  else delete settings.feedRemovals;
  dropQueuedOfDeletedFeeds(settings);
}
