import type { Feed, FeedItem, RssDashboardSettings } from "../types/types";
import type { ArticleStateChange } from "../utils/article-update";
import {
  type ArticleRef,
  deleteArticles,
  dropDeletedArticles,
  restoreArticles,
} from "./deleted-articles";
import { MediaService } from "./media-service";
import { queueEntries, queueKey, restoreQueue } from "./playback-queue";

interface ArticleDeletionOptions {
  getSettings: () => RssDashboardSettings;
  saveSettings: () => Promise<void>;
  isReadOnly: () => boolean;
  /** Keeps the record on this device at once, before the slower save. */
  keepCopy: () => void;
  /** Tells FreshRSS about read states; the server never deletes an article. */
  sendReadStates: (changes: ArticleStateChange[]) => void;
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
    this.save();
    return removed.length;
  }

  canUndo(): boolean {
    return this.lastDelete !== null && this.canDelete();
  }

  /** Puts the last delete back as a whole. Returns the number of articles. */
  undo(): number {
    const { lastDelete } = this;
    if (!lastDelete || !this.canDelete()) return 0;
    this.lastDelete = null;
    const settings = this.options.getSettings();
    const feeds = new Map(settings.feeds.map((feed) => [feed.feedId, feed]));

    const restored: RemovedArticle[] = [];
    const refs: ArticleRef[] = [];
    // The lowest index first, so each article gets its old place back.
    for (const article of lastDelete.removed) {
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
    if (lastDelete.queue) {
      const queue = restoreQueue(
        settings.playbackQueue,
        lastDelete.queue.filter(({ feedId }) => feeds.has(feedId)),
      );
      if (queue) settings.playbackQueue = queue;
    }
    this.sendReadStates(restored, false);
    this.save();
    return restored.length;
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

  /** Deletes made while a save runs share the one after it. */
  private save(): void {
    this.options.keepCopy();
    if (this.nextSave) return;
    this.nextSave = this.saving.then(() => {
      this.nextSave = null;
      this.saving = this.options.saveSettings().catch((error: unknown) => {
        console.error("[RSS Dashboard] Could not save a delete:", error);
      });
      return this.saving;
    });
  }
}
