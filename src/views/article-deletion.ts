import { type App, Notice } from "obsidian";
import { DeleteArticlesModal } from "../modals/delete-articles-modal";
import { RecentlyDeletedModal } from "../modals/recently-deleted-modal";
import type { ArticleDeletionService } from "../services/article-deletion-service";
import type { Feed, FeedItem } from "../types/types";
import { nextPaint } from "../utils/next-paint";
import { showQueueUndo } from "./queue-playback";

export interface ArticleDeletionHost {
  app: App;
  articleDeletion: ArticleDeletionService;
  refreshDashboardViews: () => Promise<void>;
  getDeletionViews: () => ArticleDeletionView[];
}

/** A view that shows articles, and changes only the rows that it has to. */
export interface ArticleDeletionView {
  /** Takes the rows away at once. */
  hideDeletedArticles: (articles: readonly FeedItem[]) => void;
  /** Brings the rest of the view up to date, which can take longer. */
  finishDelete: (articles: readonly FeedItem[]) => void;
  /** Scrolls to articles that Undo put back outside the visible part. */
  revealRestoredArticles: (articles: readonly FeedItem[]) => void;
}

function countArticles(count: number, kind = "article"): string {
  return `${count} ${kind}${count === 1 ? "" : "s"}`;
}

/** Takes back the last delete, from its notice or the command palette. */
export function undoLastDelete(host: ArticleDeletionHost): void {
  const restored = host.articleDeletion.undo();
  if (restored.length === 0) {
    new Notice("There is no delete to undo.");
    return;
  }
  new Notice(`Restored ${countArticles(restored.length)}`);
  void host.refreshDashboardViews().then(() => {
    for (const view of host.getDeletionViews())
      view.revealRestoredArticles(restored);
  });
}

/**
 * Deletes articles and offers Undo. It asks first when any of them is starred,
 * saved, tagged or queued. `onDeleted` runs before the views are drawn again.
 */
export function deleteWithUndo(
  host: ArticleDeletionHost,
  articles: readonly FeedItem[],
  onDeleted: () => void = () => {},
  title?: string,
): void {
  const { app, articleDeletion } = host;
  if (articles.length === 0 || !articleDeletion.canDelete()) return;
  const run = (): void => {
    const count = articleDeletion.delete(articles);
    if (count === 0) return;
    onDeleted();
    showQueueUndo(`Deleted ${countArticles(count)}`, {
      undo: () => undoLastDelete(host),
    });
    for (const view of host.getDeletionViews())
      view.hideDeletedArticles(articles);
    void nextPaint().then(() => {
      for (const view of host.getDeletionViews()) view.finishDelete(articles);
    });
  };
  const keptCount = articleDeletion.countKept(articles);
  if (title === undefined && keptCount === 0) {
    run();
    return;
  }
  const count = articles.length;
  new DeleteArticlesModal(
    app,
    {
      title:
        title ??
        (count === 1
          ? "Delete this article?"
          : `Delete ${countArticles(count)}?`),
      count,
      keptCount,
    },
    run,
  ).open();
}

/** Opens the list that brings deleted articles back one by one. */
export function openRecentlyDeleted(host: ArticleDeletionHost): void {
  const { app, articleDeletion } = host;
  new RecentlyDeletedModal(app, {
    list: () => articleDeletion.listRecentlyDeleted(),
    hasFeed: (article) => articleDeletion.hasFeedOf(article),
    restore: (article) => {
      if (!articleDeletion.restore(article)) return false;
      void host.refreshDashboardViews();
      return true;
    },
  }).open();
}

/** Deletes every read article of these feeds. It always asks first. */
export function deleteAllRead(
  host: ArticleDeletionHost,
  feeds: readonly Feed[],
  name: string,
  onDeleted: () => void,
): void {
  const read = feeds.flatMap((feed) =>
    feed.items
      .filter((item) => item.read)
      .map((item) => ({ ...item, feedUrl: feed.url })),
  );
  if (read.length === 0) {
    new Notice(`No read articles in ${name}`);
    return;
  }
  deleteWithUndo(
    host,
    read,
    onDeleted,
    `Delete ${countArticles(read.length, "read article")} in ${name}?`,
  );
}
