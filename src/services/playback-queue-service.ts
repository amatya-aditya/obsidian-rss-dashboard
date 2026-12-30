import type {
  Feed,
  FeedItem,
  PlaybackQueue,
  PlaybackQueueEntry,
  RssDashboardSettings,
} from "../types/types";
import { isPlayedToEnd } from "../utils/media-length";
import { resolveReaderMediaRoute } from "../utils/reader-article-render";
import { resolveVideoSource } from "../utils/video-source";
import { NowPlayingPlayers } from "./now-playing";
import type { PlaybackRecords } from "./playback-records";
import { getEffectiveDateMs } from "./feed-parser/feed-retention.js";
import { KeywordFilterService } from "./keyword-filter-service";
import {
  addToQueue,
  autoAddToQueue,
  type AutoQueueItem,
  queueEntries,
  queueKey,
  removeFromQueue,
  reorderQueue,
  restoreQueue,
} from "./playback-queue";

/**
 * Stands for the queue where the dashboard names what it shows, beside the
 * folders. A folder cannot have this name, because names allow no colon.
 */
export const QUEUE_SCOPE = ":queue";

export type QueuedMediaKind = "podcast" | "video" | "twitch";

/** A queued article that this device has. */
export interface QueuedMedia {
  key: string;
  item: FeedItem;
  feed: Feed;
  kind: QueuedMediaKind;
}

/** What Undo needs to put a change back. */
export interface QueueChange {
  undo: () => void;
}

export interface PlaybackQueueServiceOptions {
  getSettings: () => RssDashboardSettings;
  saveSettings: () => Promise<void>;
  setRead: (item: FeedItem, read: boolean) => void;
  /** Saves a position, so that a finished item starts from its beginning. */
  setPosition: (item: FeedItem, position: number, duration: number) => void;
  isReadOnly: () => boolean;
  /** Hours, history and notes; absent where nothing is recorded (#2296). */
  records?: PlaybackRecords;
}

/** What an article plays as in the queue, or null when it cannot be queued. */
export function queuedMediaKind(item: FeedItem): QueuedMediaKind | null {
  switch (resolveReaderMediaRoute(item)) {
    case "podcast":
      return "podcast";
    case "video-podcast":
      return "video";
    case "video": {
      // A live stream has no end, and no recording to come back to.
      const source = resolveVideoSource(item)?.kind;
      if (source === "youtube") return "video";
      return source === "twitch" ? "twitch" : null;
    }
    default:
      return null;
  }
}

/** Names an article that a refresh found. */
export type ArrivedArticle = Pick<FeedItem, "feedUrl" | "guid">;

/** Whether a feed has episodes or videos to add to the queue by themselves. */
export function canAutoQueue(feed: Feed): boolean {
  return (
    feed.autoQueue !== undefined ||
    feed.mediaType === "podcast" ||
    feed.mediaType === "video" ||
    feed.items.some((item) => queuedMediaKind(item) !== null)
  );
}

/** The one playback queue (#2295): what is in it, and what plays next. */
export class PlaybackQueueService {
  readonly nowPlaying = new NowPlayingPlayers();
  private readonly listeners = new Set<() => void>();
  /** The item each open player holds. */
  private readonly playing = new Map<object, PlaybackQueueEntry>();
  /** The queued item that last played, for coming back after an interruption. */
  private lastQueuedKey: string | null = null;
  private startRequest: string | null = null;

  constructor(private readonly options: PlaybackQueueServiceOptions) {}

  private get queue(): PlaybackQueue | undefined {
    return this.options.getSettings().playbackQueue;
  }

  get records(): PlaybackRecords | undefined {
    return this.options.records;
  }

  canEdit(): boolean {
    return !this.options.isReadOnly();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Redraws whatever shows the queue, also after synced settings arrived. */
  notify(): void {
    for (const listener of [...this.listeners]) listener();
  }

  /** The queue in order, without items whose article is not on this device. */
  items(): QueuedMedia[] {
    const feeds = new Map(
      this.options.getSettings().feeds.map((feed) => [feed.feedId, feed]),
    );
    return queueEntries(this.queue).flatMap((entry) => {
      const feed = feeds.get(entry.feedId);
      const item = feed?.items.find(({ guid }) => guid === entry.guid);
      const kind = item && queuedMediaKind(item);
      return feed && item && kind
        ? [{ key: queueKey(entry), item, feed, kind }]
        : [];
    });
  }

  /**
   * Entries whose feed is not in the feed list, so they can never play. The
   * list is stored with the queue, so this is not a feed that still syncs.
   */
  private unavailable(): PlaybackQueueEntry[] {
    const listed = new Set(
      this.options.getSettings().feeds.map(({ feedId }) => feedId),
    );
    return queueEntries(this.queue).filter(({ feedId }) => !listed.has(feedId));
  }

  /** How many queued items belong to a feed that is gone (#2398). */
  unavailableCount(): number {
    return this.unavailable().length;
  }

  /** Removes only the items whose feed is gone. */
  removeUnavailable(): QueueChange | null {
    const entries = this.unavailable();
    if (!this.canEdit() || entries.length === 0) return null;
    return this.apply(removeFromQueue(this.queue, entries));
  }

  /** How many queued items of a listed feed have no article here yet. */
  missingCount(): number {
    return (
      queueEntries(this.queue).length -
      this.items().length -
      this.unavailableCount()
    );
  }

  private refOf(item: FeedItem): PlaybackQueueEntry | null {
    const feed = this.options
      .getSettings()
      .feeds.find(({ url }) => url === item.feedUrl);
    return feed?.feedId ? { feedId: feed.feedId, guid: item.guid } : null;
  }

  keyOf(item: FeedItem): string | null {
    const ref = this.refOf(item);
    return ref && queueKey(ref);
  }

  isQueued(item: FeedItem): boolean {
    const key = this.keyOf(item);
    return queueEntries(this.queue).some((entry) => queueKey(entry) === key);
  }

  private apply(next: PlaybackQueue | undefined): QueueChange {
    const before = queueEntries(this.queue);
    const known = new Set(before.map(queueKey));
    const added = queueEntries(next).filter(
      (entry) => !known.has(queueKey(entry)),
    );
    this.store(next);
    return {
      undo: () =>
        this.store(restoreQueue(removeFromQueue(this.queue, added), before)),
    };
  }

  private store(next: PlaybackQueue | undefined): void {
    const settings = this.options.getSettings();
    if (next) settings.playbackQueue = next;
    else delete settings.playbackQueue;
    this.notify();
    void this.options.saveSettings().catch((error: unknown) => {
      console.error("[RSS Dashboard] Could not save the queue:", error);
    });
  }

  private refsOf(items: readonly FeedItem[]): PlaybackQueueEntry[] {
    return items.flatMap((item) => this.refOf(item) ?? []);
  }

  /** Adds an item, or moves one that is already in the queue. */
  add(item: FeedItem, position: "next" | "end"): QueueChange | null {
    const refs = this.refsOf([item]);
    if (!this.canEdit() || refs.length === 0 || !queuedMediaKind(item)) {
      return null;
    }
    if (isPlayedToEnd(item)) {
      this.options.setPosition(item, 0, item.playbackProgress?.duration ?? 0);
    }
    return this.apply(addToQueue(this.queue, refs, position));
  }

  /**
   * The podcasts and videos of these feeds, the oldest first, as automatic
   * adding puts them. It leaves out those that a keyword rule hides.
   */
  mediaIn(feeds: readonly Feed[]): FeedItem[] {
    return feeds
      .flatMap((feed) =>
        feed.items.filter(
          (item) => queuedMediaKind(item) && this.passesRules(item, feed),
        ),
      )
      .map((item) => ({ item, date: getEffectiveDateMs(item, true) }))
      .sort((first, second) => first.date - second.date)
      .map(({ item }) => item);
  }

  /**
   * What the latest fetch that brought anything added to each of these feeds,
   * in the order of `mediaIn` (#2340). One fetch gives all it adds one time.
   */
  newestIn(feeds: readonly Feed[]): FeedItem[] {
    return this.mediaIn(
      feeds.map((feed) => {
        const media = feed.items.filter((item) => queuedMediaKind(item));
        const latest = media.reduce(
          (time, { firstSeenMs = 0 }) => Math.max(time, firstSeenMs),
          0,
        );
        return {
          ...feed,
          items: media.filter(({ firstSeenMs = 0 }) => firstSeenMs === latest),
        };
      }),
    );
  }

  /** What "Add all" would add: not in the queue yet, and unless asked for not finished. */
  addable(items: readonly FeedItem[], withFinished = false): FeedItem[] {
    const feedIds = new Map(
      this.options.getSettings().feeds.map(({ url, feedId }) => [url, feedId]),
    );
    const queued = new Set(queueEntries(this.queue).map(queueKey));
    return items.filter((item) => {
      const feedId = feedIds.get(item.feedUrl);
      if (!feedId || !queuedMediaKind(item)) return false;
      const key = queueKey({ feedId, guid: item.guid });
      if (queued.has(key)) return false;
      return (
        withFinished || !(isPlayedToEnd(item) || this.records?.hasFinished(key))
      );
    });
  }

  /** Adds what of these is addable to the end, in this order. */
  addAll(items: readonly FeedItem[], withFinished = false): QueueChange | null {
    const refs = this.refsOf(this.addable(items, withFinished));
    if (!this.canEdit() || refs.length === 0) return null;
    return this.apply(addToQueue(this.queue, refs, "end"));
  }

  private passesRules(item: FeedItem, feed: Feed): boolean {
    const { keywordRules } = this.options.getSettings();
    return KeywordFilterService.evaluateForArticle(item, feed, keywordRules)
      .included;
  }

  /**
   * Adds what a refresh found in feeds that are set to do so (#2309), and
   * returns how many. The caller saves, together with the refresh itself.
   */
  autoAdd(arrived: readonly ArrivedArticle[]): number {
    if (!this.canEdit() || arrived.length === 0) return 0;
    const settings = this.options.getSettings();
    const guidsByUrl = new Map<string, Set<string>>();
    for (const { feedUrl, guid } of arrived) {
      const guids = guidsByUrl.get(feedUrl) ?? new Set();
      guidsByUrl.set(feedUrl, guids.add(guid));
    }
    const items = settings.feeds.flatMap((feed) => {
      const guids = guidsByUrl.get(feed.url);
      return guids ? this.autoQueueItems(feed, guids) : [];
    });
    const { queue, addedCount } = autoAddToQueue(this.queue, items);
    if (addedCount > 0) {
      settings.playbackQueue = queue;
      this.notify();
    }
    return addedCount;
  }

  private autoQueueItems(
    feed: Feed,
    guids: ReadonlySet<string>,
  ): AutoQueueItem[] {
    const { feedId, autoQueue } = feed;
    if (!feedId || !autoQueue) return [];
    return feed.items.flatMap((item) => {
      if (!guids.has(item.guid) || item.read || isPlayedToEnd(item)) return [];
      const publishedAt = getEffectiveDateMs(item, true);
      if (publishedAt <= autoQueue.since || !queuedMediaKind(item)) return [];
      // This also covers rules that mark as read, which run after the refresh.
      if (!this.passesRules(item, feed)) return [];
      const { position } = autoQueue;
      return [{ feedId, guid: item.guid, publishedAt, position }];
    });
  }

  remove(items: readonly FeedItem[]): QueueChange | null {
    if (!this.canEdit()) return null;
    return this.apply(removeFromQueue(this.queue, this.refsOf(items)));
  }

  /** Also removes items whose article is not on this device. */
  clear(): QueueChange | null {
    if (!this.canEdit()) return null;
    return this.apply(removeFromQueue(this.queue, queueEntries(this.queue)));
  }

  reorder(items: readonly FeedItem[]): QueueChange | null {
    if (!this.canEdit()) return null;
    return this.apply(reorderQueue(this.queue, this.refsOf(items)));
  }

  /**
   * Marks an item as finished: it is recorded, and a queued one leaves the
   * queue and counts as read. Returns null when the queue did not change.
   */
  finish(item: FeedItem): QueueChange | null {
    if (!this.canEdit()) return null;
    const kind = queuedMediaKind(item);
    const key = this.keyOf(item);
    const removeRecord =
      kind && key ? this.records?.finished(item, kind, key) : undefined;
    if (!this.isQueued(item)) return null;
    const wasRead = item.read;
    const change = this.apply(removeFromQueue(this.queue, this.refsOf([item])));
    if (!wasRead) this.options.setRead(item, true);
    return {
      undo: () => {
        change.undo();
        removeRecord?.();
        if (!wasRead) this.options.setRead(item, false);
      },
    };
  }

  /** Whether "Mark as not finished" has something to take back. */
  hasFinished(item: FeedItem): boolean {
    const key = this.keyOf(item);
    return key !== null && this.records?.hasFinished(key) === true;
  }

  /** The item counts as unread and unfinished again. It is not queued again. */
  async markNotFinished(item: FeedItem): Promise<void> {
    const kind = queuedMediaKind(item);
    const key = this.keyOf(item);
    if (!this.canEdit() || !kind || !key) return;
    this.options.setRead(item, false);
    await this.records?.notFinished(item, kind, key);
  }

  /**
   * What plays after `current`, first to last. That is the queue's own order,
   * except that a queued item which `current` interrupted comes first.
   */
  upNext(current: FeedItem | null): QueuedMedia[] {
    const currentKey = current && this.keyOf(current);
    const waiting = this.items().filter(({ key }) => key !== currentKey);
    if (current && this.isQueued(current)) return waiting;
    const interrupted = waiting.filter(({ key }) => key === this.lastQueuedKey);
    return [
      ...interrupted,
      ...waiting.filter(({ key }) => key !== this.lastQueuedKey),
    ];
  }

  /** What stands before and after `current` in the queue's own order. */
  neighbors(current: FeedItem): {
    previous: QueuedMedia | null;
    next: QueuedMedia | null;
  } {
    const items = this.items();
    const currentKey = this.keyOf(current);
    const index = items.findIndex(({ key }) => key === currentKey);
    if (index < 0) {
      return { previous: null, next: this.upNext(current)[0] ?? null };
    }
    return {
      previous: items[index - 1] ?? null,
      next: items[index + 1] ?? null,
    };
  }

  /** Asks the player that opens `item` next to start playing at once. */
  requestStart(item: FeedItem): void {
    this.startRequest = this.keyOf(item);
  }

  /** Whether that was asked for `item`; the answer is given once. */
  takeStartRequest(item: FeedItem): boolean {
    const isRequested =
      this.startRequest !== null && this.startRequest === this.keyOf(item);
    this.startRequest = null;
    return isRequested;
  }

  /** Notes which item a player holds; null when it closed. */
  notePlayer(player: object, item: FeedItem | null): void {
    const before = [...this.keysInPlayers()].join();
    // The item it held may have been queued while it played.
    const previous = this.playing.get(player);
    const queued = new Set(queueEntries(this.queue).map(queueKey));
    if (previous && queued.has(queueKey(previous))) {
      this.lastQueuedKey = queueKey(previous);
    }
    const ref = item && this.refOf(item);
    if (ref) this.playing.set(player, ref);
    else this.playing.delete(player);
    if (ref && queued.has(queueKey(ref))) this.lastQueuedKey = queueKey(ref);
    if ([...this.keysInPlayers()].join() !== before) this.notify();
  }

  /** The queue keys of the items that open players hold. */
  keysInPlayers(): ReadonlySet<string> {
    return new Set([...this.playing.values()].map(queueKey));
  }
}
