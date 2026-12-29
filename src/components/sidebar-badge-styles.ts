import type { DisplaySettings } from "../types/types";

/** Marks the sidebar with each count's style; sidebar.css draws it. */
export function applyUnreadBadgeStyles(
  container: HTMLElement,
  display: DisplaySettings,
): void {
  const styles = {
    "all-feeds": display.allFeedsUnreadBadgeStyle,
    folder: display.folderUnreadBadgeStyle,
    feed: display.feedUnreadBadgeStyle,
  };
  for (const [kind, style] of Object.entries(styles)) {
    const prefix = `rss-dashboard-badge-${kind}`;
    container.classList.toggle(`${prefix}-plain`, style?.background === false);
    container.classList.toggle(`${prefix}-bold`, style?.bold === true);
    container.classList.toggle(`${prefix}-italic`, style?.italic === true);
    container.classList.toggle(
      `${prefix}-underline`,
      style?.underline === true,
    );
  }
}
