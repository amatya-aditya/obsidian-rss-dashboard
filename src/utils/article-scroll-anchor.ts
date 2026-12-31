/**
 * Keeps the reader's place in the dashboard's article list when a render
 * replaces the list container (#1855, #2141). A rebuild discards `scrollTop`,
 * so the view remembers the row at the top of the viewport and puts it back:
 * the same row at the same offset when it survived, the nearest surviving row
 * in the old order when it was removed, and the plain pixel position when no
 * old row is left.
 */
import {
  ARTICLE_ROW_REMOVING_CLASS,
  ARTICLE_ROW_SELECTOR,
} from "./article-list-focus";

export interface ArticleScrollAnchor {
  /** Feed-url-and-guid key of the top-most row visible at capture. */
  rowKey: string;
  /** The anchor row's top edge below the container's top edge, in pixels. */
  offset: number;
  /** Keys of the renderable rows in on-screen order at capture. */
  rowOrder: string[];
}

interface RenderableRow {
  row: HTMLElement;
  key: string;
}

function articleRowKey(row: HTMLElement): string | null {
  if (!row.id.startsWith("article-")) return null;
  const guid = row.id.slice("article-".length);
  if (!guid) return null;
  return `${row.dataset.feedUrl ?? ""}\u0000${guid}`;
}

/** Rows the reader could see: the list's own hidden and collapsing rows skipped. */
function getRenderableRows(container: HTMLElement): RenderableRow[] {
  const entries: RenderableRow[] = [];
  const rows = container.querySelectorAll<HTMLElement>(ARTICLE_ROW_SELECTOR);
  for (const row of Array.from(rows)) {
    if (row.classList.contains("rss-dashboard-search-hidden")) continue;
    if (row.classList.contains(ARTICLE_ROW_REMOVING_CLASS)) continue;
    if (row.closest(".rss-dashboard-feed-section-cards.collapsed")) continue;
    const key = articleRowKey(row);
    if (key === null) continue;
    entries.push({ row, key });
  }
  return entries;
}

export function captureArticleScrollAnchor(
  container: HTMLElement,
): ArticleScrollAnchor | null {
  const entries = getRenderableRows(container);
  if (entries.length === 0) return null;
  const containerRect = container.getBoundingClientRect();
  const rowOrder = entries.map((entry) => entry.key);
  for (const { row, key } of entries) {
    const rect = row.getBoundingClientRect();
    if (rect.height <= 0) continue;
    if (rect.bottom <= containerRect.top || rect.top >= containerRect.bottom) {
      continue;
    }
    return { rowKey: key, offset: rect.top - containerRect.top, rowOrder };
  }
  return null;
}

export function restoreArticleScrollAnchor(
  container: HTMLElement,
  anchor: ArticleScrollAnchor | null,
  fallbackScrollTop: number,
): void {
  if (anchor) {
    const target = resolveAnchorRow(container, anchor);
    if (target) {
      const targetOffset =
        target.getBoundingClientRect().top -
        container.getBoundingClientRect().top;
      container.scrollTop = Math.max(
        0,
        container.scrollTop + targetOffset - anchor.offset,
      );
      return;
    }
  }
  container.scrollTop = Math.max(0, fallbackScrollTop);
}

/**
 * The anchored row if it survived, else the nearest surviving row: downward
 * from the anchor first, then upward.
 */
function resolveAnchorRow(
  container: HTMLElement,
  anchor: ArticleScrollAnchor,
): HTMLElement | null {
  const byKey = new Map(
    getRenderableRows(container).map((entry) => [entry.key, entry.row]),
  );
  const anchorIndex = anchor.rowOrder.indexOf(anchor.rowKey);
  const searchOrder =
    anchorIndex >= 0
      ? [
          ...anchor.rowOrder.slice(anchorIndex),
          ...anchor.rowOrder.slice(0, anchorIndex).reverse(),
        ]
      : [anchor.rowKey, ...anchor.rowOrder];
  for (const key of searchOrder) {
    const row = byKey.get(key);
    if (row) return row;
  }
  return null;
}
