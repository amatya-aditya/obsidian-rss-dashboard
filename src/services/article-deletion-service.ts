import type { Feed, FeedItem, RssDashboardSettings } from "../types/types";
import type { ArticleStateChange } from "../utils/article-update";
import { nextPaint } from "../utils/next-paint";
import {
  type ArticleRef,
  deleteArticles,
  dropDeletedArticles,
  restoreArticles,
} from "./deleted-articles";
import { MediaService } from "./media-service";
import { queueEntries, queueKey, restoreQueue } from "./playback-queue";
import type {
  RecentlyDeletedArticle,
  RecentlyDeletedStore,
} from "./recently-deleted-store";

/** How long a deleted article can be put back from the settings. */
const RECENTLY_DELETED_MS = 30 * 24 * 60 * 60 * 1000;

interface ArticleDeletionOptions {
  getSettings: () => RssDashboardSettings;
  saveSettings: () => Promise<void>;
  isReadOnly: () => boolean;
  /** Keeps the record on this device at once, before the slower save. */
  keepCopy: () => void;
  /** Tells FreshRSS about read states; the server never deletes an article. */
  sendReadStates: (changes: ArticleStateChange[]) => void;
  recentlyDeleted: RecentlyDeletedStore;
}

interface RemovedArticle {
  feedId: string;
  index: number;
  item: FeedItem;
}

interface LastDelete {
  removed: RemovedArticle[];
  queue: ReturnType<typeof queueEntries> | null;
}

/** Deletes articles for good, and takes the last delete back (#2407). */
export class ArticleDeletionService {
  private lastDelete: LastDelete | null = null;
  private saving: Promise<void> = Promise.resolve();
  private nextSave: Promise<void> | null = null;

  constructor(private readonly options: ArticleDeletionOptions) {}

  canDelete(): boolean {
    return !this.options.isReadOnly();
  }

  /** The stored articles behind the ones a list shows, with their feeds. */
  private find(
    articles: readonly FeedItem[],
  ): { feed: Feed; item: FeedItem }[] {
    const { feeds } = this.options.getSettings();
    const urls = new Set(feeds.map(({ url }) => url));
    const wanted = new Map<string, Set<string>>();
    // An old article can name an address its feed no longer has.
    const unplaced = new Set<string>();
    for (const { feedUrl, guid } of articles) {
      if (!urls.has(feedUrl)) {
        unplaced.add(guid);
        continue;
      }
      const guids = wanted.get(feedUrl) ?? new Set();
      wanted.set(feedUrl, guids.add(guid));
    }
    return feeds.flatMap((feed) => {
      const guids = wanted.get(feed.url);
      if (!guids && unplaced.size === 0) return [];
      return feed.items
        .filter(({ guid }) => guids?.has(guid) || unplaced.has(guid))
        .map((item) => ({ feed, item }));
    });
  }

  /** Tags that a feed or folder puts on by itself say nothing about an article. */
  private automaticTagsOf(feed: Feed): Set<string> {
    const { availableTags, media } = this.options.getSettings();
    const { tags } = MediaService.getInheritedTagsAndCategory(
      feed,
      availableTags,
      media,
    );
    const names = [...(feed.customTags ?? []), ...tags.map(({ name }) => name)];
    let { folders } = this.options.getSettings();
    for (const part of (feed.folder || "").split("/")) {
      const folder = folders.find(({ name }) => name === part);
      if (!folder) break;
      names.push(...(folder.autoTags ?? []).map(({ name }) => name));
      folders = folder.subfolders;
    }
    return new Set(names.map((name) => name.toLowerCase()));
  }

  /** How many of these are starred, saved, tagged by the user, or queued. */
  countKept(articles: readonly FeedItem[]): number {
    const queued = new Set(
      queueEntries(this.options.getSettings().playbackQueue).map(queueKey),
    );
    const automaticTags = new Map<Feed, Set<string>>();
    return this.find(articles).filter(({ feed, item }) => {
      if (item.starred || item.saved) return true;
      if (queued.has(queueKey({ feedId: feed.feedId ?? "", guid: item.guid })))
        return true;
      if (!item.tags?.length) return false;
      const automatic = automaticTags.get(feed) ?? this.automaticTagsOf(feed);
      automaticTags.set(feed, automatic);
      return item.tags.some(({ name }) => !automatic.has(name.toLowerCase()));
    }).length;
  }

  /** Returns how many articles went. */
  delete(articles: readonly FeedItem[]): number {
    if (!this.canDelete()) return 0;
    const settings = this.options.getSettings();
    const found = this.find(articles);
    if (found.length === 0) return 0;

    const before = new Map(
      found.map(({ feed }) => [feed, feed.items] as const),
    );
    const queueBefore = settings.playbackQueue;
    settings.deletedArticles = deleteArticles(settings.deletedArticles, found);
    dropDeletedArticles(settings);

    const removed: RemovedArticle[] = [];
    for (const [feed, items] of before) {
      const { feedId } = feed;
      if (!feedId) continue;
      const kept = new Set(feed.items);
      items.forEach((item, index) => {
        if (!kept.has(item)) removed.push({ feedId, index, item });
      });
    }
    if (removed.length === 0) return 0;
    this.lastDelete = {
      removed,
      queue:
        settings.playbackQueue === queueBefore
          ? null
          : queueEntries(queueBefore),
    };
    this.sendReadStates(removed, true);
    this.keepForRestore(removed);
    this.save();
    return removed.length;
  }

  canUndo(): boolean {
    return this.lastDelete !== null && this.canDelete();
  }

  /** Puts the last delete back as a whole. Returns the articles. */
  undo(): FeedItem[] {
    const { lastDelete } = this;
    if (!lastDelete || !this.canDelete()) return [];
    this.lastDelete = null;
    const settings = this.options.getSettings();
    const restored = this.putBack(lastDelete.removed);
    if (lastDelete.queue) {
      const feedIds = new Set(settings.feeds.map(({ feedId }) => feedId));
      const queue = restoreQueue(
        settings.playbackQueue,
        lastDelete.queue.filter(({ feedId }) => feedIds.has(feedId)),
      );
      if (queue) settings.playbackQueue = queue;
    }
    this.save();
    return restored.map(({ item }) => item);
  }

  /** The articles deleted on this device in the last 30 days, newest first. */
  listRecentlyDeleted(): Promise<RecentlyDeletedArticle[]> {
    this.forgetOldDeletes();
    return this.options.recentlyDeleted.list();
  }

  forgetOldDeletes(): void {
    this.inStore((store) =>
      store.removeOlderThan(Date.now() - RECENTLY_DELETED_MS),
    );
  }

  hasFeedOf({ feedId }: RecentlyDeletedArticle): boolean {
    return this.options
      .getSettings()
      .feeds.some((feed) => feed.feedId === feedId);
  }

  /** Puts one article back, also after its feed stopped listing it. */
  restore(deleted: RecentlyDeletedArticle): boolean {
    const { feedId, item } = deleted;
    const feed = this.options
      .getSettings()
      .feeds.find((candidate) => candidate.feedId === feedId);
    if (!feed || !this.canDelete()) return false;
    const time = Date.parse(item.pubDate);
    const older = feed.items.findIndex(
      ({ pubDate }) => Date.parse(pubDate) < time,
    );
    const index = older === -1 ? feed.items.length : older;
    this.putBack([{ feedId, index, item: { ...item, feedUrl: feed.url } }]);
    this.save();
    return true;
  }

  /** Returns the articles that were not there already. */
  private putBack(removed: readonly RemovedArticle[]): RemovedArticle[] {
    const settings = this.options.getSettings();
    const feeds = new Map(settings.feeds.map((feed) => [feed.feedId, feed]));
    const restored: RemovedArticle[] = [];
    const refs: ArticleRef[] = [];
    // The lowest index first, so each article gets its old place back.
    for (const article of removed) {
      const feed = feeds.get(article.feedId);
      if (!feed) continue;
      refs.push({ feed, item: article.item });
      if (feed.items.some(({ guid }) => guid === article.item.guid)) continue;
      feed.items = [
        ...feed.items.slice(0, article.index),
        article.item,
        ...feed.items.slice(article.index),
      ];
      restored.push(article);
    }
    settings.deletedArticles = restoreArticles(settings.deletedArticles, refs);
    this.sendReadStates(restored, false);
    this.inStore((store) =>
      store.remove(
        refs.map(({ feed, item: { guid } }) => ({
          feedId: feed.feedId ?? "",
          guid,
        })),
      ),
    );
    return restored;
  }

  private keepForRestore(removed: readonly RemovedArticle[]): void {
    const { feeds } = this.options.getSettings();
    const titles = new Map(feeds.map(({ feedId, title }) => [feedId, title]));
    const deletedAt = Date.now();
    this.inStore((store) =>
      store.add(
        removed.map(({ feedId, item }) => ({
          feedId,
          guid: item.guid,
          feedTitle: titles.get(feedId) ?? item.feedTitle,
          deletedAt,
          item,
        })),
      ),
    );
  }

  /** A delete or restore goes on when this device cannot keep the list. */
  private inStore(
    change: (store: RecentlyDeletedStore) => Promise<void>,
  ): void {
    change(this.options.recentlyDeleted).catch((error: unknown) => {
      console.error(
        "[RSS Dashboard] Could not update the recently deleted articles:",
        error,
      );
    });
  }

  private sendReadStates(
    articles: readonly RemovedArticle[],
    read: boolean,
  ): void {
    const changes = articles
      .filter(({ item }) => !item.read)
      .map(({ item: { feedUrl, guid } }) => ({
        feedUrl,
        guid,
        changes: { read },
      }));
    if (changes.length > 0) this.options.sendReadStates(changes);
  }

  /**
   * Deletes made while a save runs share the one after it. With thousands of
   * articles a save holds the screen, so it waits until the change shows. The
   * copy on this device is made before that.
   */
  private save(): void {
    this.options.keepCopy();
    if (this.nextSave) return;
    this.nextSave = this.saving.then(nextPaint).then(() => {
      this.nextSave = null;
      this.saving = this.options.saveSettings().catch((error: unknown) => {
        console.error("[RSS Dashboard] Could not save a delete:", error);
      });
      return this.saving;
    });
  }
}
