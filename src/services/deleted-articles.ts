import type {
  DeletedArticles,
  DeletedArticleTimes,
  Feed,
  FeedItem,
  PlaybackQueue,
} from "../types/types";
import { canonicalizeItemIdentityUrl } from "../utils/url-utils";
import { removedFeedIds } from "./feed-removals";
import { queueEntries, removeFromQueue } from "./playback-queue";
import { hashText } from "./storage-json";

const DAY_MS = 24 * 60 * 60 * 1000;

/** The settings key of the record in `data.json`. */
export const DELETED_ARTICLES_KEY = "deletedArticles";

/** How long an entry stays after its feed was last seen to list the article. */
const UNLISTED_LIFETIME_MS = 90 * DAY_MS;

/**
 * How old an entry gets before a refresh that lists the article renews it. This
 * keeps the settings file from changing at every refresh.
 */
const RENEWAL_AGE_MS = 30 * DAY_MS;

/**
 * An entry this old goes even without a refresh that proves the article is
 * gone, for a feed that is never refreshed on any device.
 */
const MAX_LIFETIME_MS = 365 * DAY_MS;

const HASH_LENGTH = 8;
const HASH_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

type Identity = Pick<FeedItem, "guid" | "link">;
type FeedRef = Pick<Feed, "feedId" | "url">;
/** The time of each article, by its hash. */
type Times = Map<string, number>;
type TimesByFeed = Map<string, Times>;

interface Decoded {
  deleted: TimesByFeed;
  restored: TimesByFeed;
}

/** One article of a feed, for the functions that change the record. */
export interface ArticleRef {
  feed: FeedRef;
  item: Identity;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Files can be damaged, so anything that is not a time and hashes is skipped. */
function decodeTimes(value: unknown): TimesByFeed {
  const byFeed: TimesByFeed = new Map();
  if (!isRecord(value)) return byFeed;
  for (const [feedId, groups] of Object.entries(value)) {
    if (!isRecord(groups)) continue;
    const times: Times = new Map();
    for (const [key, hashes] of Object.entries(groups)) {
      const time = Number(key);
      if (!Number.isFinite(time) || typeof hashes !== "string") continue;
      for (
        let start = 0;
        start + HASH_LENGTH <= hashes.length;
        start += HASH_LENGTH
      ) {
        const hash = hashes.slice(start, start + HASH_LENGTH);
        times.set(hash, Math.max(time, times.get(hash) ?? time));
      }
    }
    if (times.size > 0) byFeed.set(feedId, times);
  }
  return byFeed;
}

/** The record is replaced and never changed in place, so this can be kept. */
const decodedRecords = new WeakMap<object, Decoded>();

function decode(value: unknown): Decoded {
  if (!isRecord(value)) return { deleted: new Map(), restored: new Map() };
  const known = decodedRecords.get(value);
  if (known) return known;
  const decoded = {
    deleted: decodeTimes(value.deleted),
    restored: decodeTimes(value.restored),
  };
  decodedRecords.set(value, decoded);
  return decoded;
}

/**
 * Articles deleted together share one time, so a time with all its hashes takes
 * about 8 characters for each article. Sorted, so equal records are equal text.
 */
function encodeTimes(byFeed: TimesByFeed): DeletedArticleTimes {
  const encoded: DeletedArticleTimes = {};
  for (const feedId of [...byFeed.keys()].sort()) {
    const groups = new Map<number, string[]>();
    for (const [hash, time] of byFeed.get(feedId) ?? []) {
      const group = groups.get(time);
      if (group) group.push(hash);
      else groups.set(time, [hash]);
    }
    if (groups.size === 0) continue;
    encoded[feedId] = Object.fromEntries(
      [...groups]
        .sort(([left], [right]) => left - right)
        .map(([time, hashes]) => [String(time), hashes.sort().join("")]),
    );
  }
  return encoded;
}

function encode({ deleted, restored }: Decoded): DeletedArticles | undefined {
  const record = {
    deleted: encodeTimes(deleted),
    restored: encodeTimes(restored),
  };
  const isEmpty = [record.deleted, record.restored].every(
    (times) => Object.keys(times).length === 0,
  );
  return isEmpty ? undefined : record;
}

function copyOf({ deleted, restored }: Decoded): Decoded {
  const copy = (byFeed: TimesByFeed): TimesByFeed =>
    new Map([...byFeed].map(([feedId, times]) => [feedId, new Map(times)]));
  return { deleted: copy(deleted), restored: copy(restored) };
}

function timesOf(byFeed: TimesByFeed, feedId: string): Times {
  const times = byFeed.get(feedId) ?? new Map<string, number>();
  byFeed.set(feedId, times);
  return times;
}

function addLatest(target: TimesByFeed, source: TimesByFeed): void {
  for (const [feedId, times] of source) {
    const known = timesOf(target, feedId);
    for (const [hash, time] of times) {
      known.set(hash, Math.max(time, known.get(hash) ?? time));
    }
  }
}

function dropOlderThan(byFeed: TimesByFeed, oldest: number): void {
  for (const times of byFeed.values()) {
    for (const [hash, time] of times) {
      if (time < oldest) times.delete(hash);
    }
  }
}

/**
 * Joins two records: the later time stands for each article. The order of the
 * sides makes no difference, so all devices reach the same record.
 */
export function mergeDeletedArticles(
  left: unknown,
  right: unknown,
  now = Date.now(),
): DeletedArticles | undefined {
  const merged = copyOf(decode(left));
  const other = decode(right);
  addLatest(merged.deleted, other.deleted);
  addLatest(merged.restored, other.restored);
  dropOlderThan(merged.deleted, now - MAX_LIFETIME_MS);
  dropOlderThan(merged.restored, now - MAX_LIFETIME_MS);
  return encode(merged);
}

/**
 * Whether `record` holds a delete or restore that `other` lacks. An entry old
 * enough for a refresh to have dropped it is no such difference. Otherwise two
 * devices would write it back and drop it in turns.
 */
export function hasNewerDeletedArticles(
  record: unknown,
  other: unknown,
  now = Date.now(),
): boolean {
  const [mine, theirs] = [decode(record), decode(other)];
  const isNewer = (left: TimesByFeed, right: TimesByFeed): boolean =>
    [...left].some(([feedId, times]) =>
      [...times].some(
        ([hash, time]) =>
          now - time < UNLISTED_LIFETIME_MS &&
          time > (right.get(feedId)?.get(hash) ?? 0),
      ),
    );
  return (
    isNewer(mine.deleted, theirs.deleted) ||
    isNewer(mine.restored, theirs.restored)
  );
}

/** The last 48 bits of the hash in 8 characters. The record holds no address. */
function hashOfKey(key: string): string {
  let rest = parseInt(hashText(key).slice(-12), 16);
  let hash = "";
  for (let index = 0; index < HASH_LENGTH; index += 1) {
    hash += HASH_ALPHABET[rest % HASH_ALPHABET.length];
    rest = Math.floor(rest / HASH_ALPHABET.length);
  }
  return hash;
}

/** An old article can have an address that is relative to its feed. */
/** Every save asks for the hash of every article in a feed with deletes. */
const knownHashes = new WeakMap<
  Identity,
  { id: string; feedUrl: string; hash: string }
>();

function hashOfArticle(item: Identity, feedUrl: string): string | null {
  const id = item.guid || item.link || "";
  if (!id) return null;
  const known = knownHashes.get(item);
  if (known?.id === id && known.feedUrl === feedUrl) return known.hash;
  const hash = computeHash(id, feedUrl);
  knownHashes.set(item, { id, feedUrl, hash });
  return hash;
}

function computeHash(id: string, feedUrl: string): string {
  let absolute = id;
  if (!/^[a-z][a-z\d+.-]*:/i.test(id)) {
    try {
      absolute = new URL(id, feedUrl).href;
    } catch {
      // An id that is no address stands for itself.
    }
  }
  return hashOfKey(canonicalizeItemIdentityUrl(absolute));
}

function isDeletedHash(
  decoded: Decoded,
  feedId: string,
  hash: string,
): boolean {
  const deletedAt = decoded.deleted.get(feedId)?.get(hash);
  if (deletedAt === undefined) return false;
  return deletedAt > (decoded.restored.get(feedId)?.get(hash) ?? 0);
}

/** The feed's articles without the deleted ones; the same list if none is. */
export function withoutDeletedArticles(
  record: unknown,
  feed: FeedRef,
  items: FeedItem[],
): FeedItem[] {
  const { feedId } = feed;
  const decoded = decode(record);
  if (!feedId || !decoded.deleted.has(feedId)) return items;
  const kept = items.filter((item) => {
    const hash = hashOfArticle(item, feed.url);
    return hash === null || !isDeletedHash(decoded, feedId, hash);
  });
  return kept.length === items.length ? items : kept;
}

/**
 * Notes articles as deleted or put back. The time is after the change it
 * answers, also when this device's clock is behind the one that made it.
 */
function stamp(
  record: unknown,
  articles: readonly ArticleRef[],
  kind: keyof Decoded,
  now: number,
): DeletedArticles | undefined {
  const next = copyOf(decode(record));
  const opposite = kind === "deleted" ? next.restored : next.deleted;
  for (const { feed, item } of articles) {
    const { feedId } = feed;
    const hash = hashOfArticle(item, feed.url);
    if (!feedId || hash === null) continue;
    const answered = opposite.get(feedId)?.get(hash) ?? 0;
    timesOf(next[kind], feedId).set(hash, Math.max(now, answered + 1));
  }
  return encode(next);
}

export function deleteArticles(
  record: unknown,
  articles: readonly ArticleRef[],
  now = Date.now(),
): DeletedArticles | undefined {
  return stamp(record, articles, "deleted", now);
}

/** Puts back those of the articles that the record calls deleted. */
export function restoreArticles(
  record: unknown,
  articles: readonly ArticleRef[],
  now = Date.now(),
): DeletedArticles | undefined {
  const decoded = decode(record);
  const deleted = articles.filter(({ feed, item }) => {
    if (!feed.feedId || !decoded.deleted.has(feed.feedId)) return false;
    const hash = hashOfArticle(item, feed.url);
    return hash !== null && isDeletedHash(decoded, feed.feedId, hash);
  });
  if (deleted.length === 0) return record as DeletedArticles | undefined;
  return stamp(record, deleted, "restored", now);
}

interface ArticleSettings {
  feeds: Feed[];
  feedRemovals?: unknown;
  deletedArticles?: DeletedArticles;
  playbackQueue?: PlaybackQueue;
}

function setRecord(
  settings: ArticleSettings,
  record: DeletedArticles | undefined,
): void {
  if (record) settings.deletedArticles = record;
  else delete settings.deletedArticles;
}

/**
 * Takes what a successful refresh saw into the record. An article the feed
 * still lists stays deleted, however long ago that was. One that the feed has
 * not listed for `UNLISTED_LIFETIME_MS` cannot come back, so its entry goes.
 * `listedKeys` are the canonical identities of all articles in the feed.
 */
export function noteListedArticles(
  settings: ArticleSettings,
  feed: FeedRef,
  listedKeys: ReadonlySet<string>,
  now = Date.now(),
): void {
  const { feedId } = feed;
  const decoded = decode(settings.deletedArticles);
  const times = feedId ? decoded.deleted.get(feedId) : undefined;
  if (!feedId || !times) return;
  const aged = [...times].filter(([, time]) => now - time > RENEWAL_AGE_MS);
  if (aged.length === 0) return;

  const listed = new Set([...listedKeys].map(hashOfKey));
  const next = copyOf(decoded);
  let didChange = false;
  for (const [hash, time] of aged) {
    if (!isDeletedHash(decoded, feedId, hash)) continue;
    if (listed.has(hash)) {
      timesOf(next.deleted, feedId).set(hash, now);
    } else if (now - time > UNLISTED_LIFETIME_MS + RENEWAL_AGE_MS) {
      next.deleted.get(feedId)?.delete(hash);
    } else {
      continue;
    }
    didChange = true;
  }
  if (didChange) setRecord(settings, encode(next));
}

/** A deleted feed needs no entries: its articles went with it. */
function forgetDeletedFeeds(settings: ArticleSettings): void {
  const decoded = decode(settings.deletedArticles);
  const gone = [...removedFeedIds(settings.feedRemovals)].filter(
    (feedId) => decoded.deleted.has(feedId) || decoded.restored.has(feedId),
  );
  if (gone.length === 0) return;
  const next = copyOf(decoded);
  for (const feedId of gone) {
    next.deleted.delete(feedId);
    next.restored.delete(feedId);
  }
  setRecord(settings, encode(next));
}

function dropQueuedOfDeletedArticles(settings: ArticleSettings): void {
  const decoded = decode(settings.deletedArticles);
  const urls = new Map(settings.feeds.map((feed) => [feed.feedId, feed.url]));
  const queued = queueEntries(settings.playbackQueue).filter(
    ({ feedId, guid }) => {
      const url = urls.get(feedId);
      if (url === undefined || !decoded.deleted.has(feedId)) return false;
      const hash = hashOfArticle({ guid, link: "" }, url);
      return hash !== null && isDeletedHash(decoded, feedId, hash);
    },
  );
  if (queued.length === 0) return;
  const queue = removeFromQueue(settings.playbackQueue, queued);
  if (queue) settings.playbackQueue = queue;
  else delete settings.playbackQueue;
}

/**
 * Takes the deleted articles out of the feeds and the queue. A load and a save
 * both do this, so an article that a synced feed file still holds, or that
 * another device changed meanwhile, stays deleted. Returns whether it took any
 * article out of a feed.
 */
export function dropDeletedArticles(settings: ArticleSettings): boolean {
  if (!settings.deletedArticles) return false;
  forgetDeletedFeeds(settings);
  let didDrop = false;
  for (const feed of settings.feeds) {
    const kept = withoutDeletedArticles(
      settings.deletedArticles,
      feed,
      feed.items,
    );
    if (kept === feed.items) continue;
    feed.items = kept;
    didDrop = true;
  }
  dropQueuedOfDeletedArticles(settings);
  return didDrop;
}

/** Every article the feeds hold is back, as after restoring a backup. */
export function restoreHeldArticles(settings: ArticleSettings): void {
  setRecord(
    settings,
    restoreArticles(
      settings.deletedArticles,
      settings.feeds.flatMap((feed) =>
        feed.items.map((item) => ({ feed, item })),
      ),
    ),
  );
}
