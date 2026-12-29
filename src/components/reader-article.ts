import type { App, Component } from "obsidian";
import type { FeedItem, RssDashboardSettings } from "../types/types";
import { HighlightService } from "../services/highlight-service";
import { resolveFullResolutionImageSource } from "../utils/full-size-image-resolver";
import {
  hasActiveFetchFailure,
  renderFetchFailureBanner,
} from "../utils/full-article-fetch-failure";
import { scheduleProcessMathElements } from "../utils/math-rendering";
import {
  isStarredImportCachedPreview,
  renderRestrictedBanner,
  renderVideoSourceBanner,
  shouldRenderVideoSourceBanner,
} from "../utils/reader-article-fetch";
import {
  prepareArticleHtml,
  type PrepareArticleHtmlOptions,
} from "../utils/reader-article-html-prepare";
import {
  descriptionToStripFromBody,
  formatReaderDateText,
  resolveFeedHeroUrl,
  resolveFetchedHeroUrl,
  selectArticleSections,
} from "../utils/reader-article-render";
import {
  decorateReaderImage,
  makeReaderImageInteractive,
} from "../utils/reader-images";
import { renderSourceFooter } from "../utils/reader-source-footer";
import { renderReaderTagChips } from "../utils/reader-tag-chips";
import { sanitizeAndAppendHtml } from "../utils/safe-html";
import { enhanceYouTubeEmbeds } from "../utils/youtube-inline-embed";
import {
  renderArticleNavigation,
  type ArticleNavigation,
} from "./reader-article-navigation";
import type { ReaderContentVersion } from "./reader-content-versions";
import { ReaderLightbox } from "./reader-lightbox";
import { renderStarredImportBanner } from "./reader-starred-import";

/** What the Reader that shows the article supplies. */
export interface ReaderArticleHost {
  app: App;
  component: Component;
  settings: RssDashboardSettings;
}

export interface ReaderArticleOptions extends ReaderArticleHost {
  displayTitle: string;
  /** The font of the headline, where the Reader sets it on the element. */
  titleFontFamily?: string;
  fullContent?: string;
  /** `fullContent` came from the article's page, not from the feed. */
  isFullArticle: boolean;
  version: ReaderContentVersion;
  onRetryFetch: () => void;
  /** Runs "Fetch now" on an imported preview; leave out to show no banner. */
  onFetchImported?: () => void;
  navigation: ArticleNavigation | null;
}

/**
 * Shows an article: headline, details, tags, hero image, description, body,
 * source link and banners. The tab Reader and the inline Reader both use it
 * (#2348), so an article looks and behaves the same in either.
 */
export function renderReaderArticle(
  container: HTMLElement,
  item: FeedItem,
  options: ReaderArticleOptions,
): void {
  const { settings, displayTitle, fullContent, version } = options;
  renderArticleHeader(container, item, options);

  const heroSlot = container.createDiv({ cls: "rss-reader-hero-slot" });
  const {
    descriptionHtml,
    descriptionLabel,
    mainHtml,
    hasMeaningfulDescription,
    hasDistinctMainContent,
    contentToRender,
  } = selectArticleSections(item, fullContent);
  const shared = {
    baseUrl: item.link,
    title: displayTitle,
    heroSlot,
    fallbackHeroUrl:
      version === "full"
        ? resolveFetchedHeroUrl(item, settings.feeds)
        : resolveFeedHeroUrl(item, settings.feeds),
  };

  if (hasDistinctMainContent && hasMeaningfulDescription) {
    const descriptionCallout = container.createEl("details", {
      cls: "rss-reader-description-callout",
    });
    descriptionCallout.open = true;
    descriptionCallout.createEl("summary", { text: descriptionLabel });
    const descriptionBody = descriptionCallout.createDiv({
      cls: "rss-reader-description rss-reader-description-body",
    });
    populateReaderArticleHtml(
      descriptionBody,
      descriptionHtml,
      shared,
      options,
      container,
    );
  }

  if (contentToRender) {
    populateReaderArticleHtml(
      container.createDiv({ cls: "rss-reader-article-content" }),
      contentToRender,
      {
        ...shared,
        stripTopHeadline: options.isFullArticle && contentToRender === mainHtml,
        feedDescriptionHtml: descriptionToStripFromBody(
          hasDistinctMainContent,
          descriptionHtml,
        ),
      },
      options,
      container,
    );
  }

  renderSourceFooter(container, item);
  renderArticleBanners(container, item, options);
  renderArticleNavigation(container, options.navigation);
}

function renderArticleHeader(
  container: HTMLElement,
  item: FeedItem,
  options: ReaderArticleOptions,
): void {
  const { settings, displayTitle } = options;
  const header = container.createDiv({ cls: "rss-reader-article-header" });

  const titleEl = header.createEl("h1", { cls: "rss-reader-item-title" });
  if (options.titleFontFamily !== undefined) {
    titleEl.style.fontFamily = options.titleFontFamily;
  }
  if (settings.highlights?.enabled && settings.highlights.highlightInTitles) {
    new HighlightService(settings.highlights).setHighlightedText(
      titleEl,
      displayTitle,
    );
  } else {
    titleEl.setText(displayTitle);
  }
  void scheduleProcessMathElements(titleEl, {
    app: options.app,
    component: options.component,
  });

  const meta = header.createDiv({ cls: "rss-reader-meta" });
  meta.createDiv({ cls: "rss-reader-feed-title", text: item.feedTitle });
  meta.createDiv({
    cls: "rss-reader-pub-date",
    text: formatReaderDateText(item, settings.useFirstSeenDateFallback),
  });
  renderReaderTagChips(header, item.tags, settings);
}

function renderArticleBanners(
  container: HTMLElement,
  item: FeedItem,
  options: ReaderArticleOptions,
): void {
  if (item.restrictedReason) {
    renderRestrictedBanner(container, item);
  } else if (shouldRenderVideoSourceBanner(item)) {
    renderVideoSourceBanner(container, item);
  } else if (options.onFetchImported && isStarredImportCachedPreview(item)) {
    renderStarredImportBanner(container, item, options.onFetchImported);
  }
  // Independent of the banners above: the fetch is skipped while a failure
  // is remembered, so Try again must stay reachable (#1110).
  if (hasActiveFetchFailure(item)) {
    renderFetchFailureBanner(container, item, options.onRetryFetch);
  }
}

/**
 * Cleans article HTML and appends it to `container`, with highlights, inline
 * YouTube players, the image viewer and math.
 */
export function populateReaderArticleHtml(
  container: HTMLElement,
  rawHtml: string,
  prepare: Omit<PrepareArticleHtmlOptions, "onHeroImage">,
  { app, component, settings }: ReaderArticleHost,
  labelHost: HTMLElement = container,
): void {
  if (!rawHtml) return;

  const imageOptions = {
    title: prepare.title,
    labelHost,
    openImage: (img: HTMLImageElement) =>
      new ReaderLightbox({
        app,
        source: resolveFullResolutionImageSource(img),
        doc: img.ownerDocument,
      }).open(),
  };
  const html = prepareArticleHtml(rawHtml, {
    ...prepare,
    onHeroImage: (img) => makeReaderImageInteractive(img, imageOptions),
  });

  sanitizeAndAppendHtml(container, html, { mode: "rich" });
  if (settings.highlights?.enabled && settings.highlights.highlightInContent) {
    new HighlightService(settings.highlights).highlightElement(container);
  }

  // Only the RSS version and the feed description get the inline player. The
  // fetched full-article body keeps the sanitizer's plain watch link; the
  // fetched version is faithful to its source and #1176 upgrades it there.
  if (!prepare.stripTopHeadline) {
    enhanceYouTubeEmbeds(container, { title: prepare.title });
  }

  container
    .querySelectorAll("img")
    .forEach((img) => decorateReaderImage(img, imageOptions));

  void scheduleProcessMathElements(container, { app, component });
}
