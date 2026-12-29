import { setIcon, setTooltip } from "obsidian";
import type { FeedItem, Tag } from "../../../types/types";
import { getArticlePreviewSummaryText } from "../../../utils/article-preview-utils";
import type { formatArticleDate } from "../../../utils/platform-utils";
import {
  applyTagAppearance,
  DEFAULT_TAG_APPEARANCE_SETTINGS,
  type TagAppearanceSettings,
} from "../../../utils/tag-colors";
import { renderTagChips } from "../utils/tag-layout-utils";
import type { ListViewContext } from "./list-view-renderer";
import type { ViewDeps } from "./view-types";

/** Marks a one-line row; the in-place tag sync also looks for it. */
export const COMPACT_ROW_CLASS = "rss-dashboard-compact-row";
const COMPACT_MAIN_CLASS = "rss-dashboard-compact-main";
const COMPACT_PREVIEW_CLASS = "rss-dashboard-compact-preview";

const TAG_MARKS_CLASS = "rss-dashboard-compact-tag-marks";
/** More tags than this show as a number, to leave room for the feed name. */
const MAX_TAG_MARKS = 4;

/**
 * How much room the tag names need, as an upper limit in characters. A chip's
 * padding and gap take about as much room as TAG_CHIP_EXTRA characters.
 */
const TAG_WIDTHS = [
  { width: "small", maxChars: 14 },
  { width: "medium", maxChars: 22 },
  { width: "large", maxChars: 30 },
] as const;
const TAG_CHIP_EXTRA = 4;

function getTagWidth(tags: Tag[]): string {
  const chars = tags.reduce(
    (sum, tag) => sum + tag.name.length + TAG_CHIP_EXTRA,
    0,
  );
  return (
    TAG_WIDTHS.find(({ maxChars }) => chars <= maxChars)?.width ?? "x-large"
  );
}

/** The state icons of the narrow layout. The row's state class shows each one. */
const STATE_MARKS = [
  { state: "starred", icon: "star", label: "Starred" },
  { state: "read", icon: "check-circle", label: "Read" },
  { state: "saved", icon: "save", label: "Saved" },
] as const;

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
 * Redraws the tag icons, one per tag in the tag's color. They show in the narrow
 * layout, and on a one-line row that has no room for the tag names: the
 * stylesheet compares the row's tag width with the width of the list.
 * Does nothing on a row that is not compact.
 */
export function renderCompactTagMarks(
  articleEl: HTMLElement,
  tags: Tag[],
  settings: TagAppearanceSettings,
): void {
  const tagMarksEl = articleEl.querySelector<HTMLElement>(
    `.${TAG_MARKS_CLASS}`,
  );
  if (!tagMarksEl) return;
  articleEl.dataset.tagWidth = getTagWidth(tags);
  tagMarksEl.empty();
  tagMarksEl.setAttribute(
    "aria-label",
    `Tags: ${tags.map((tag) => tag.name).join(", ")}`,
  );
  for (const tag of tags.slice(0, MAX_TAG_MARKS)) {
    const markEl = tagMarksEl.createSpan("rss-dashboard-compact-tag-mark");
    setIcon(markEl, "tag");
    applyTagAppearance(markEl, tag, settings);
  }
  if (tags.length > MAX_TAG_MARKS) {
    tagMarksEl.createSpan({ text: `+${tags.length - MAX_TAG_MARKS}` });
  }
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

  // The narrow layout has no buttons, so it shows the states as plain icons. A
  // one-line row uses only the tag icons, when the tag names do not fit.
  const marksEl = contentEl.createSpan("rss-dashboard-compact-marks");
  for (const { state, icon, label } of STATE_MARKS) {
    const markEl = marksEl.createSpan({
      cls: `rss-dashboard-compact-mark is-${state}`,
      attr: { role: "img", "aria-label": label },
    });
    setIcon(markEl, icon);
  }
  marksEl.createSpan({ cls: TAG_MARKS_CLASS, attr: { role: "img" } });
  const tagSettings =
    ctx.tagAppearanceSettings ?? DEFAULT_TAG_APPEARANCE_SETTINGS;
  renderCompactTagMarks(articleEl, article.tags ?? [], tagSettings);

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
      renderTagChips(tagsEl, article.tags, tagSettings);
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
