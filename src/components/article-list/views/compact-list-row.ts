import { setIcon, setTooltip } from "obsidian";
import type { FeedItem } from "../../../types/types";
import { getArticlePreviewSummaryText } from "../../../utils/article-preview-utils";
import type { formatArticleDate } from "../../../utils/platform-utils";
import { DEFAULT_TAG_APPEARANCE_SETTINGS } from "../../../utils/tag-colors";
import { renderTagChips } from "../utils/tag-layout-utils";
import type { ListViewContext } from "./list-view-renderer";
import type { ViewDeps } from "./view-types";

/** Marks a one-line row; the in-place tag sync also looks for it. */
export const COMPACT_ROW_CLASS = "rss-dashboard-compact-row";
const COMPACT_MAIN_CLASS = "rss-dashboard-compact-main";
const COMPACT_PREVIEW_CLASS = "rss-dashboard-compact-preview";

/** The tag chips' place on a compact row: between the title and the preview. */
export function createCompactTagContainer(
  articleEl: HTMLElement,
): HTMLElement | null {
  const mainEl = articleEl.querySelector<HTMLElement>(`.${COMPACT_MAIN_CLASS}`);
  if (!mainEl) return null;
  const tagsEl = mainEl.createDiv("rss-dashboard-tag-container");
  const previewEl = mainEl.querySelector(`.${COMPACT_PREVIEW_CLASS}`);
  if (previewEl) mainEl.insertBefore(tagsEl, previewEl);
  return tagsEl;
}

/**
 * Fills a row with everything both compact layouts need. The stylesheet picks
 * one line for a wide pane, or a two-line title with a details line for a
 * narrow one, so a resize never rebuilds the list.
 */
export function renderCompactRow(
  row: {
    articleEl: HTMLElement;
    contentEl: HTMLElement;
    dateInfo: ReturnType<typeof formatArticleDate>;
  },
  article: FeedItem,
  ctx: ListViewContext,
  deps: ViewDeps,
): void {
  const { articleEl, contentEl, dateInfo } = row;
  articleEl.addClass(COMPACT_ROW_CLASS);

  const starEl = contentEl.createDiv(
    "rss-dashboard-action-toolbar rss-dashboard-compact-star",
  );
  deps.createArticleActionButtons(starEl, article, "star");

  // The narrow layout has no buttons, so it shows the state as a plain icon.
  const starredMark = contentEl.createSpan({
    cls: "rss-dashboard-compact-starred-mark",
    attr: { role: "img", "aria-label": "Starred" },
  });
  setIcon(starredMark, "star");

  if (ctx.showFeedSource) {
    const metaEl = contentEl.createDiv(
      "rss-dashboard-article-meta rss-dashboard-compact-source",
    );
    deps.renderFeedIcon(metaEl, article.feedUrl, article.mediaType);
    const sourceEl = metaEl.createSpan({
      cls: "rss-dashboard-article-source",
      text: article.feedTitle,
    });
    setTooltip(sourceEl, article.feedTitle);
  }

  const mainEl = contentEl.createDiv(COMPACT_MAIN_CLASS);
  const titleEl = mainEl.createDiv(
    "rss-dashboard-article-title rss-dashboard-compact-title",
  );
  if (ctx.highlightService && ctx.settings.highlights.highlightInTitles) {
    ctx.highlightService.setHighlightedText(titleEl, article.title);
  } else {
    titleEl.textContent = article.title;
  }
  titleEl.dataset.articleTitle = article.title;
  deps.scheduleMathRendering?.(titleEl);

  const preview = getArticlePreviewSummaryText(article);
  if (preview) {
    mainEl.createDiv({ cls: COMPACT_PREVIEW_CLASS, text: preview });
  }
  if (article.tags?.length) {
    const tagsEl = createCompactTagContainer(articleEl);
    if (tagsEl) {
      renderTagChips(
        tagsEl,
        article.tags,
        ctx.tagAppearanceSettings ?? DEFAULT_TAG_APPEARANCE_SETTINGS,
      );
    }
  }

  const dateEl = contentEl.createSpan({
    cls: "rss-dashboard-article-date rss-dashboard-compact-time",
    text: dateInfo.text,
  });
  setTooltip(dateEl, dateInfo.title);

  const actionsEl = contentEl.createDiv(
    "rss-dashboard-action-toolbar rss-dashboard-compact-actions",
  );
  deps.createArticleActionButtons(actionsEl, article, "without-star");
}
