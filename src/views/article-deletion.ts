import { type App, Notice } from "obsidian";
import { DeleteArticlesModal } from "../modals/delete-articles-modal";
import type { ArticleDeletionService } from "../services/article-deletion-service";
import type { Feed, FeedItem } from "../types/types";
import { showQueueUndo } from "./queue-playback";

export interface ArticleDeletionHost {
  app: App;
  articleDeletion: ArticleDeletionService;
  refreshDashboardViews: () => Promise<void>;
}

function countArticles(count: number, kind = "article"): string {
  return `${count} ${kind}${count === 1 ? "" : "s"}`;
}

/** Takes back the last delete, from its notice or the command palette. */
export function undoLastDelete(host: ArticleDeletionHost): void {
  const count = host.articleDeletion.undo();
  if (count === 0) {
    new Notice("There is no delete to undo.");
    return;
  }
  new Notice(`Restored ${countArticles(count)}`);
  void host.refreshDashboardViews();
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
    void host.refreshDashboardViews();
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
