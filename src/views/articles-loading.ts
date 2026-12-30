import { setIcon } from "obsidian";

/** The startup load, as a view sees it (#2093). */
export interface ArticleLoadStatus {
  readonly areArticlesLoading: boolean;
  whenArticlesLoaded: (action: () => void) => void;
}

/**
 * Shows that the articles are loading, and opens the view once they are here.
 * The returned function cancels that, for a view closed in the meantime.
 */
export function openAfterArticleLoad(
  status: ArticleLoadStatus,
  container: HTMLElement,
  open: () => void,
): () => void {
  let isWaiting = true;
  const message = container.createDiv({
    cls: "rss-dashboard-empty-state rss-dashboard-articles-loading",
    attr: { role: "status" },
  });
  setIcon(message.createDiv({ cls: "rss-dashboard-empty-state-icon" }), "rss");
  message.createEl("p", { text: "Loading articles…" });
  status.whenArticlesLoaded(() => {
    if (!isWaiting) return;
    isWaiting = false;
    message.remove();
    open();
  });
  return () => {
    isWaiting = false;
    message.remove();
  };
}
