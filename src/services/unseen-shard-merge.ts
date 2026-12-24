import type { Feed, FeedItem, FeedItemsShard } from "../types/types";
import { dropInvalidShardItems } from "./feed-storage-shard";
import { cloneJson, comparableSnapshotJson } from "./storage-json";

/** Kept in `user-state.json`, so a shard never decides them. */
const ARTICLE_STATE_FIELDS: ReadonlySet<string> = new Set([
  "read",
  "starred",
  "tags",
  "saved",
  "savedFilePath",
  "playbackProgress",
]);

type ItemRecord = Record<string, unknown>;

function parseShardItems(json: string, feedId: string): FeedItem[] | null {
  try {
    const parsed = JSON.parse(json) as Partial<FeedItemsShard> | null;
    if (parsed?.feedId !== feedId || !Array.isArray(parsed.items)) return null;
    return dropInvalidShardItems(parsed.items);
  } catch {
    return null;
  }
}

/** Ignores the order of nested keys, which the baseline has sorted. */
function comparableField(value: unknown): string {
  return comparableSnapshotJson({ value });
}

/** Takes the synced value of every field this device left as it was. */
function adoptSyncedFields(
  live: FeedItem,
  base: FeedItem | undefined,
  synced: FeedItem,
): void {
  const liveRecord = live as unknown as ItemRecord;
  const baseRecord = (base ?? {}) as unknown as ItemRecord;
  const syncedRecord = synced as unknown as ItemRecord;
  const fields = new Set([
    ...Object.keys(baseRecord),
    ...Object.keys(syncedRecord),
  ]);
  for (const field of fields) {
    if (ARTICLE_STATE_FIELDS.has(field)) continue;
    const baseJson = comparableField(baseRecord[field]);
    if (comparableField(liveRecord[field]) !== baseJson) continue;
    if (comparableField(syncedRecord[field]) === baseJson) continue;
    if (syncedRecord[field] === undefined) delete liveRecord[field];
    else liveRecord[field] = cloneJson(syncedRecord[field]);
  }
}

/**
 * Merges a synced shard this device has not loaded into the feed a save is
 * about to write over it (#2228). `baselineJson` is the shard as this device
 * last wrote or loaded it, which tells an article the other device added from
 * one this device removed. An article only one side added stays, one either
 * side removed goes, and a changed field takes the side that changed it, or
 * this device's value when both did. Updates the feed in place and returns the
 * articles it added, which still need their article state, or null when the
 * synced file is not a usable shard.
 */
export function mergeUnseenShard(
  feed: Feed & { feedId: string },
  baselineJson: string,
  syncedJson: string,
): FeedItem[] | null {
  const synced = parseShardItems(syncedJson, feed.feedId);
  const baseline = parseShardItems(baselineJson, feed.feedId);
  if (synced === null || baseline === null) return null;

  const baseByGuid = new Map(baseline.map((item) => [item.guid, item]));
  const liveByGuid = new Map(feed.items.map((item) => [item.guid, item]));
  const syncedGuids = new Set(synced.map((item) => item.guid));
  const isRenamedHere = !baseline.some((item) => item.feedTitle === feed.title);
  const added: FeedItem[] = [];
  const merged = feed.items.filter(
    (item) => !syncedGuids.has(item.guid) && !baseByGuid.has(item.guid),
  );
  for (const item of synced) {
    const live = liveByGuid.get(item.guid);
    const base = baseByGuid.get(item.guid);
    if (live) {
      adoptSyncedFields(live, base, item);
      merged.push(live);
    } else if (!base) {
      // The other device may not know this device's new title yet.
      const newItem = isRenamedHere ? { ...item, feedTitle: feed.title } : item;
      added.push(newItem);
      merged.push(newItem);
    }
  }
  feed.items = merged;
  return added;
}
