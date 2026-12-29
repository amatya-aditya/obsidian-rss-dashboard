import { setIcon } from "obsidian";
import type { FeedItem } from "../../../types/types";
import { groupArticles } from "../utils/article-grouping";
import type { BaseViewContext, ViewDeps } from "./view-types";

/** One collapsible section per feed, filled by the caller's view style. */
export function renderFeedSections(
  container: HTMLElement,
  articles: FeedItem[],
  ctx: BaseViewContext,
  deps: ViewDeps,
  renderItems: (target: HTMLElement, feedArticles: FeedItem[]) => void,
): void {
  // Group articles by feed source
  const groupedArticles = groupArticles(articles, "feed");

  // Get collapsed feed sections from settings if available
  // BaseViewContext.settings already exposes the needed subset of settings.
  const collapsedSections = new Set<string>(
    ctx.settings.collapsedFeedSections ?? [],
  );

  // Render each feed section with collapsible header
  for (const [feedSourceName, feedArticles] of groupedArticles) {
    const isCollapsed = collapsedSections.has(feedSourceName);

    // Create section container
    const section = container.createDiv({
      cls: `rss-dashboard-feed-section ${isCollapsed ? "collapsed" : ""}`,
    });

    // Create section header
    const sectionHeader = section.createDiv({
      cls: "rss-dashboard-feed-section-header",
    });

    const sectionToggle = sectionHeader.createEl("button", {
      cls: "rss-dashboard-feed-section-toggle",
      attr: {
        type: "button",
        "aria-label": `Toggle ${feedSourceName} section`,
        "aria-expanded": String(!isCollapsed),
      },
    });
    setIcon(sectionToggle, isCollapsed ? "chevron-right" : "chevron-down");

    // Feed icon from the first article in the group
    const firstArticle = feedArticles[0];
    if (firstArticle) {
      const iconContainer = sectionHeader.createDiv({
        cls: "rss-dashboard-feed-section-icon",
      });
      deps.renderFeedIcon(
        iconContainer,
        firstArticle.feedUrl,
        firstArticle.mediaType,
      );
    }

    // Create header text
    sectionHeader.createDiv({
      cls: "rss-dashboard-feed-section-title",
      text: feedSourceName,
    });

    const cardsContainer = section.createDiv({
      cls: `rss-dashboard-feed-section-cards rss-dashboard-feed-headed ${isCollapsed ? "collapsed" : ""}`,
    });

    renderItems(cardsContainer, feedArticles);

    const toggleSection = (): void => {
      const isNowCollapsed = cardsContainer.classList.toggle("collapsed");
      section.classList.toggle("collapsed", isNowCollapsed);
      sectionToggle.setAttribute("aria-expanded", String(!isNowCollapsed));
      setIcon(sectionToggle, isNowCollapsed ? "chevron-right" : "chevron-down");
      deps.onToggleFeedSectionCollapse?.(feedSourceName, isNowCollapsed);
    };

    sectionToggle.addEventListener("click", (event) => {
      event.stopPropagation();
      toggleSection();
    });

    sectionHeader.addEventListener("click", (event) => {
      if ((event.target as HTMLElement).closest("button") === sectionToggle)
        return;
      toggleSection();
    });
  }
}
