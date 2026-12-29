import { setIcon, setTooltip } from "obsidian";
import type { Feed, RssDashboardSettings } from "../types/types";
import { MediaService } from "../services/media-service";
import { MastodonService } from "../services/mastodon-service";
import { formatFeedErrorBadgeLabel, hasFeedError } from "../utils/feed-error";
import {
  createSafeIconImage,
  failedFeedIconUrls,
  extractDomain,
  getFaviconUrl,
} from "../utils/favicon-utils";

export function renderFallbackFeedIcon(
  feedIcon: HTMLElement,
  settings: RssDashboardSettings,
): void {
  feedIcon.empty();
  if (settings.display.hideDefaultRssIcon) {
    feedIcon.addClass("rss-icon-hidden");
    return;
  }

  feedIcon.removeClass("rss-icon-hidden");
  setIcon(feedIcon, "rss");
}

function renderDomainFavicon(
  feedIcon: HTMLElement,
  domain: string,
  settings: RssDashboardSettings,
): void {
  const faviconUrl = getFaviconUrl(domain);
  if (!faviconUrl) {
    renderFallbackFeedIcon(feedIcon, settings);
    return;
  }

  if (failedFeedIconUrls.has(faviconUrl)) {
    renderFallbackFeedIcon(feedIcon, settings);
    return;
  }

  feedIcon.empty();
  feedIcon.removeClass("rss-icon-hidden");
  createSafeIconImage(
    feedIcon,
    faviconUrl,
    domain,
    () => {
      renderFallbackFeedIcon(feedIcon, settings);
    },
    "rss-dashboard-feed-favicon",
  );
}

export function renderFeedIcon(
  feed: Feed,
  feedEl: HTMLElement,
  feedIcon: HTMLElement,
  state: { isProcessing: boolean; isRefreshProcessing: boolean },
  settings: RssDashboardSettings,
): void {
  const { isProcessing, isRefreshProcessing } = state;
  if (isProcessing) {
    // Show loading spinner for processing feeds
    setIcon(feedIcon, "loader-2");
    feedIcon.addClass("processing");
    feedEl.classList.add("processing-feed");
  } else if (isRefreshProcessing) {
    setIcon(feedIcon, "loader-2");
    feedIcon.addClass("processing");
    feedEl.classList.add("processing-feed");
  } else if (
    feed.mediaType === "video" &&
    MediaService.isYouTubeFeed(feed.url)
  ) {
    // Show play icon only for YouTube feeds.
    feedEl.classList.add("video-feed");
    setIcon(feedIcon, "play");
    feedIcon.addClass("video");
  } else if (feed.mediaType === "podcast") {
    // Show mic icon for podcast feeds
    feedEl.classList.add("podcast-feed");
    setIcon(feedIcon, "mic");
    feedIcon.addClass("podcast");
  } else if (MediaService.shouldShowFeedIcon(feed, settings.display)) {
    if (feed.iconUrl && !failedFeedIconUrls.has(feed.iconUrl)) {
      createSafeIconImage(
        feedIcon,
        feed.iconUrl,
        feed.title,
        () => {
          renderFallbackFeedIcon(feedIcon, settings);
        },
        undefined,
        MediaService.squareIconSiteUrl(feed),
      );
    } else {
      renderFallbackFeedIcon(feedIcon, settings);
    }
  } else if (MastodonService.isResolvedFeedUrl(feed.url)) {
    const domain = extractDomain(feed.url);
    if (domain) {
      renderFallbackFeedIcon(feedIcon, settings);
      renderDomainFavicon(feedIcon, domain, settings);
    } else {
      renderFallbackFeedIcon(feedIcon, settings);
    }
  } else if (settings.display.useDomainIconsRss) {
    // Show domain favicon for regular feeds when setting is enabled
    const domain = extractDomain(feed.url);
    if (domain) {
      renderFallbackFeedIcon(feedIcon, settings);
      renderDomainFavicon(feedIcon, domain, settings);
    } else {
      renderFallbackFeedIcon(feedIcon, settings);
    }
  } else if (!settings.display.hideDefaultRssIcon) {
    // Show generic RSS icon when favicon setting is disabled
    setIcon(feedIcon, "rss");
  } else {
    feedIcon.addClass("rss-icon-hidden");
  }
}

function renderFeedErrorBadge(
  feedNameContainer: HTMLElement,
  feed: Feed,
  onOpenFeedError: (feed: Feed) => void,
): void {
  const label = formatFeedErrorBadgeLabel(feed);
  if (!label) return;
  const badge = feedNameContainer.createEl("button", {
    cls: "rss-dashboard-feed-error-badge",
    attr: { type: "button" },
  });
  setIcon(badge, "alert-circle");
  /*
   * Named through a hidden element rather than `aria-label`. Obsidian draws a
   * hover tooltip from `aria-label`, and the row's hover popover already
   * reports the same failure, so the badge showed the message twice.
   */
  const name = badge.createSpan({
    cls: "rss-dashboard-feed-error-badge-name",
    text: label,
  });
  name.id = `rss-feed-error-badge-${Math.random().toString(36).slice(2)}`;
  badge.setAttr("aria-labelledby", name.id);
  badge.addEventListener("click", (event) => {
    // The row itself opens the feed; the badge opens its error dialog.
    event.stopPropagation();
    onOpenFeedError(feed);
  });
}

export function renderFeedBadges(
  feedNameContainer: HTMLElement,
  feed: Feed,
  status: {
    unreadCount: number;
    hasShardWarning: boolean;
    isProcessing: boolean;
    isQueuedForImport: boolean;
    isRefreshProcessing: boolean;
    isQueuedForRefresh: boolean;
  },
  settings: RssDashboardSettings,
  onOpenFeedError: (feed: Feed) => void,
): void {
  const {
    unreadCount,
    hasShardWarning,
    isProcessing,
    isQueuedForImport,
    isRefreshProcessing,
    isQueuedForRefresh,
  } = status;

  if (settings.display.showFeedUnreadBadges && unreadCount > 0) {
    feedNameContainer.createDiv({
      cls: "rss-dashboard-feed-unread-count",
      text: unreadCount.toString(),
    });
  }

  // GH #1140: a feed whose background import failed or timed out is a feed
  // error too, so it gets the same badge (as a refresh failure ahead of it).
  if (!settings.display.hideFeedFetchErrorBadges && hasFeedError(feed)) {
    renderFeedErrorBadge(feedNameContainer, feed, onOpenFeedError);
  }

  if (hasShardWarning) {
    const shardWarning = feedNameContainer.createDiv({
      cls: "rss-dashboard-feed-shard-warning-badge",
    });
    setIcon(shardWarning, "alert-triangle");
  }

  if (isQueuedForImport && !isProcessing) {
    const processingIndicator = feedNameContainer.createDiv({
      cls: "rss-dashboard-feed-processing-indicator",
      text: "⏳",
    });
    setTooltip(processingIndicator, "Articles being fetched in background");
  } else if (
    isQueuedForRefresh &&
    !isRefreshProcessing &&
    !isProcessing &&
    !isQueuedForImport
  ) {
    const processingIndicator = feedNameContainer.createDiv({
      cls: "rss-dashboard-feed-processing-indicator",
      text: "⏳",
    });
    setTooltip(processingIndicator, "Feed queued for refresh");
  }
}
