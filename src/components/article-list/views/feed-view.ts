import { setIcon, setTooltip } from "obsidian";
import type { FeedItem } from "../../../types/types";
import { formatArticleDate } from "../../../utils/platform-utils";
import {
  getPubDateMs,
  resolveDisplayDate,
} from "../../../services/feed-parser/feed-retention";
import {
  getArticlePreviewSummaryText,
  resolveArticlePreviewImage,
} from "../../../utils/article-preview-utils";
import { renderSingleRowCardTagChips } from "../utils/tag-layout-utils";
import { resolveCoverImageOffer } from "../utils/cover-image-action";
import {
  attachArticleOpenHandler,
  renderCoverImageControl,
} from "../utils/cover-image-control";
import { reserveFeedImageHeight } from "../utils/feed-image-size";
import { groupArticles } from "../utils/article-grouping";
import { attachArticleMenu } from "../utils/article-row-gestures";
import type { BaseViewContext, ViewDeps } from "./view-types";
import {
  renderPreviewPlaceholder,
  shouldShowPreviewPlaceholder,
} from "./preview-placeholder";

function isSelectedArticle(
  article: FeedItem,
  selectedArticle: FeedItem | null,
): boolean {
  return (
    selectedArticle?.guid === article.guid &&
    selectedArticle?.feedUrl === article.feedUrl
  );
}

function renderFeedImage(
  container: HTMLElement,
  article: FeedItem,
  ctx: BaseViewContext,
  onImageUnavailable: () => void,
): boolean {
  const coverImgSrc = ctx.settings.display.showCoverImage
    ? resolveArticlePreviewImage(article, ["coverImage", "image"])
    : undefined;
  const displayedCoverImgSrc =
    coverImgSrc && ctx.settings.display.allowImageCaching
      ? (ctx.resolveCachedImageUrl?.(coverImgSrc) ?? coverImgSrc)
      : coverImgSrc;
  if (displayedCoverImgSrc) {
    const previewRegion = container.createDiv({
      cls: "rss-dashboard-feed-preview-region",
    });
    const heroBlur = previewRegion.createDiv({
      cls: "rss-dashboard-feed-hero-blur",
      attr: {
        style: `background-image: url('${displayedCoverImgSrc}')`,
      },
    });
    const heroImage = previewRegion.createEl("img", {
      cls: "rss-dashboard-feed-hero-image",
      attr: {
        src: displayedCoverImgSrc,
        alt: article.title,
        loading: "lazy",
      },
    });
    reserveFeedImageHeight(
      previewRegion,
      heroImage,
      coverImgSrc ?? displayedCoverImgSrc,
    );
    heroImage.onerror = () => {
      if (
        displayedCoverImgSrc !== coverImgSrc &&
        coverImgSrc &&
        heroImage.dataset.rssCacheRemoteFallback !== "true"
      ) {
        heroImage.dataset.rssCacheRemoteFallback = "true";
        heroImage.setAttribute("src", coverImgSrc);
        heroBlur.setAttribute(
          "style",
          `background-image: url('${coverImgSrc}')`,
        );
        return;
      }
      if (!previewRegion.parentElement) return;
      previewRegion.remove();
      onImageUnavailable();
    };
  }

  return !!displayedCoverImgSrc;
}

/**
 * The item's tag row (#1314), which also hosts the cover-image control.
 * Skipped outright when it would hold nothing, so an item with neither tags nor
 * the control renders no empty row.
 */
function renderFeedTagRow(
  feedItem: HTMLElement,
  article: FeedItem,
  ctx: BaseViewContext,
  deps: ViewDeps,
): void {
  const hasTags = !!article.tags?.length;
  const coverImageAction = resolveCoverImageOffer(article, {
    hasFetcher: !!deps.fetchCoverImage,
    hasRestorer: !!deps.restoreCoverImage,
    showCoverImage: ctx.settings.display.showCoverImage,
  });
  if (!hasTags && !coverImageAction) {
    return;
  }

  const tagsRegion = feedItem.createDiv({
    cls: "rss-dashboard-feed-tags-region",
  });
  const tagsContainer = tagsRegion.createDiv({
    cls: "rss-dashboard-tag-container",
  });
  renderSingleRowCardTagChips(
    tagsContainer,
    article.tags ?? [],
    ctx.tagAppearanceSettings,
  );

  if (coverImageAction) {
    renderCoverImageControl({
      parent: tagsRegion,
      articleEl: feedItem,
      article,
      deps,
      action: coverImageAction,
      region: "feed-item",
    });
  }
}

function renderArticleCard(
  container: HTMLElement,
  article: FeedItem,
  ctx: BaseViewContext,
  deps: ViewDeps,
): void {
  const feedItem = container.createDiv({
    cls:
      "rss-dashboard-feed-item" +
      (isSelectedArticle(article, ctx.selectedArticle) ? " active" : "") +
      (article.read ? " read" : " unread") +
      (article.starred ? " starred" : " unstarred") +
      (article.saved ? " saved" : "") +
      (article.mediaType === "video" ? " rss-dashboard-youtube-article" : "") +
      (article.mediaType === "podcast" ? " rss-dashboard-podcast-article" : ""),
    attr: {
      id: `article-${article.guid}`,
      "data-article-guid": article.guid,
      "data-feed-url": article.feedUrl,
    },
  });

  const feedContent = feedItem.createDiv({
    cls: "rss-dashboard-feed-content",
  });

  const textRegion = feedContent.createDiv({
    cls: "rss-dashboard-feed-text-region",
  });

  const header = textRegion.createDiv({
    cls: "rss-dashboard-feed-header",
  });

  const titleEl = header.createDiv({
    cls: "rss-dashboard-article-title",
  });

  if (ctx.highlightService && ctx.settings.highlights.highlightInTitles) {
    ctx.highlightService.setHighlightedText(titleEl, article.title);
  } else {
    titleEl.textContent = article.title;
  }
  titleEl.dataset.articleTitle = article.title;
  deps.scheduleMathRendering?.(titleEl);

  if (ctx.showFeedSource) {
    const articleMeta = header.createDiv({
      cls: "rss-dashboard-article-meta",
    });
    const feedContainer = articleMeta.createDiv({
      cls: "rss-dashboard-article-feed-container",
    });
    deps.renderFeedIcon(feedContainer, article.feedUrl, article.mediaType);
    feedContainer.createDiv({
      cls: "rss-dashboard-article-feed",
      text: article.feedTitle,
      attr: { "aria-label": article.feedTitle },
    });
  }

  const feedPreviewText = ctx.settings.display.showSummary
    ? getArticlePreviewSummaryText(article)
    : "";
  if (feedPreviewText) {
    const summaryEl = textRegion.createDiv({
      cls: "rss-dashboard-feed-summary",
    });

    if (ctx.highlightService && ctx.settings.highlights.highlightInSummaries) {
      ctx.highlightService.setHighlightedText(summaryEl, feedPreviewText);
    } else {
      summaryEl.textContent = feedPreviewText;
    }
  }

  const showPlaceholder = (hasDisplayedImage: boolean): void => {
    if (
      shouldShowPreviewPlaceholder(
        ctx.settings.display.showSummary,
        feedPreviewText,
        hasDisplayedImage,
      )
    ) {
      const descriptionId = `${feedItem.id}-description`;
      renderPreviewPlaceholder(
        textRegion,
        "rss-dashboard-feed-summary rss-dashboard-feed-preview-placeholder",
        descriptionId,
      );
    }
  };
  const hasDisplayedImage = renderFeedImage(feedContent, article, ctx, () => {
    showPlaceholder(false);
  });

  // Keep the image before the text while defining its error callback first.
  feedContent.appendChild(textRegion);
  showPlaceholder(hasDisplayedImage);

  renderFeedTagRow(feedItem, article, ctx, deps);

  // A div, not a <footer>: see the card footer (WCAG 2.2 1.3.1).
  const feedFooter = feedItem.createDiv({
    cls: "rss-dashboard-feed-footer",
  });
  const actionToolbar = feedFooter.createDiv({
    cls: "rss-dashboard-action-toolbar rss-dashboard-feed-toolbar",
  });
  deps.createArticleActionButtons(actionToolbar, article, "full");

  const dateEl = feedFooter.createDiv({
    cls: "rss-dashboard-article-date",
  });
  const displayDate = resolveDisplayDate(
    article,
    ctx.settings.useFirstSeenDateFallback,
  );
  const dateInfo = formatArticleDate(
    displayDate,
    ctx.settings.display.articleDateStyle ?? "relative",
    {
      isFirstSeenFallback: getPubDateMs(article.pubDate) <= 0 && !!displayDate,
    },
  );
  dateEl.textContent = dateInfo.text;
  setTooltip(dateEl, dateInfo.title);

  attachArticleOpenHandler(feedItem, () => {
    ctx.callbacks.onArticleClick(article);
  });

  attachArticleMenu(feedItem, article, deps);
}

export function renderFeedView(
  container: HTMLElement,
  articles: FeedItem[],
  ctx: BaseViewContext,
  deps: ViewDeps,
): void {
  const isNestedFeedGrouping =
    ctx.settings.articleGroupBy === "feed" ||
    ctx.settings.articleGroupBy === "date_feed" ||
    ctx.settings.articleGroupBy === "folder_feed";

  if (!isNestedFeedGrouping) {
    for (const article of articles) {
      renderArticleCard(container, article, ctx, deps);
    }
    return;
  }

  // Group articles by feed source
  const groupedArticles = groupArticles(articles, "feed");

  // Get collapsed feed sections from settings if available
  // BaseViewContext.settings already exposes the needed subset of settings.
  const collapsedSections = new Set<string>(
    ctx.settings.collapsedFeedSections ?? [],
  );

  // Render each feed section with collapsible header
  for (const [feedSourceName, feedArticles] of Object.entries(
    groupedArticles,
  )) {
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
      cls: `rss-dashboard-feed-section-cards ${isCollapsed ? "collapsed" : ""}`,
    });

    // Render all articles in this section
    for (const article of feedArticles) {
      renderArticleCard(cardsContainer, article, ctx, deps);
    }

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
