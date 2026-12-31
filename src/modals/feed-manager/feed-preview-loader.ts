import { MediaService } from "../../services/media-service";
import { MastodonService } from "../../services/mastodon-service";
import {
  loadFeedForPreview,
  resolvePodcastPlatformUrl,
} from "../../services/feed-parser";
import { detectPodcastPlatform } from "../../utils/podcast-platforms";
import {
  feedProxyFromSettings,
  type FeedFetchProxyOption,
} from "../../utils/proxy-utils";
import type { FeedEncoding } from "../../types/types";

export type FeedPreviewType = "rss" | "podcast" | "youtube";

export interface FeedPreviewLoaderOptions {
  corsProxyEnabled?: boolean;
  corsProxyUrl?: string;
  feedEncoding?: FeedEncoding;
}

export interface FeedPreviewLoadResult {
  detectedType: FeedPreviewType;
  inputUrl: string;
  finalUrl: string;
  isMastodonConversion: boolean;
  title: string;
  latestPubDate?: string;
  hasEntries: boolean;
}

export interface MediaFolderDefaults {
  defaultMastodonFolder?: string;
  defaultYouTubeFolder?: string;
  defaultPodcastFolder?: string;
  defaultRssFolder?: string;
}

function isYouTubePageUrl(url: string): boolean {
  if (!url) return false;
  if (!MediaService.isYouTubeFeed(url)) return false;
  if (url.includes("youtube.com/feeds/videos.xml")) return false;
  return true;
}

function isYouTubeRssFeedUrl(url: string): boolean {
  if (!url) return false;
  return url.includes("youtube.com/feeds/videos.xml");
}

/** How old a feed's newest item is, or "" when it has no usable date. */
export function describeNewestItem(
  latestPubDate: string | undefined,
  item: string,
  now = Date.now(),
): string {
  if (!latestPubDate) return "";
  const time = new Date(latestPubDate).getTime();
  if (!Number.isFinite(time)) return "";
  const daysAgo = Math.floor((now - time) / (1000 * 60 * 60 * 24));
  if (daysAgo <= 0) return `newest ${item} today`;
  return `newest ${item} ${daysAgo} ${daysAgo === 1 ? "day" : "days"} ago`;
}

export function getPreviewConversionNotice(
  preview: Pick<FeedPreviewLoadResult, "isMastodonConversion">,
): string {
  if (preview.isMastodonConversion) {
    return " (Mastodon > RSS auto-discovery)";
  }

  return "";
}

export function shouldAutoAssignFolder(
  currentFolder: string,
  media?: MediaFolderDefaults,
): boolean {
  const normalizedFolder = currentFolder.trim();
  if (!normalizedFolder || normalizedFolder === "Uncategorized") {
    return true;
  }

  const autoAssignedFolders = new Set([
    media?.defaultMastodonFolder || "Mastodon",
    media?.defaultYouTubeFolder || "Videos",
    media?.defaultPodcastFolder || "Podcast",
    media?.defaultRssFolder || "RSS",
    "Mastodon",
    "Videos",
    "Podcast",
    "RSS",
  ]);

  return autoAssignedFolders.has(normalizedFolder);
}

export function getDefaultFolderForResolvedFeed(
  preview: Pick<
    FeedPreviewLoadResult,
    "detectedType" | "inputUrl" | "finalUrl" | "isMastodonConversion"
  >,
  media?: MediaFolderDefaults,
): string {
  if (
    preview.isMastodonConversion ||
    MastodonService.isResolvedFeedUrl(preview.inputUrl)
  ) {
    return media?.defaultMastodonFolder || "Mastodon";
  }

  if (preview.detectedType === "youtube") {
    return media?.defaultYouTubeFolder || "Videos";
  }

  if (preview.detectedType === "podcast") {
    return media?.defaultPodcastFolder || "Podcasts";
  }

  return media?.defaultRssFolder || "RSS";
}

/**
 * Loads the preview with the fallback the proxy settings allow: RSS2JSON for
 * the built-in list, only the selected proxy when there is one, else none.
 */
function loadPreviewData(
  feedUrl: string,
  feedEncoding: FeedEncoding | undefined,
  feedProxy: FeedFetchProxyOption,
): ReturnType<typeof loadFeedForPreview> {
  if (feedProxy === true) {
    return feedEncoding
      ? loadFeedForPreview(feedUrl, feedEncoding)
      : loadFeedForPreview(feedUrl);
  }
  return loadFeedForPreview(
    feedUrl,
    feedEncoding,
    feedProxy === false
      ? { allowRss2JsonFallback: false }
      : { selectedProxyUrl: feedProxy.url },
  );
}

export async function resolveAndLoadPreview(
  inputUrl: string,
  options?: FeedPreviewLoaderOptions,
): Promise<FeedPreviewLoadResult> {
  const feedProxy = feedProxyFromSettings(options ?? {});
  let url = inputUrl;
  let finalUrl = inputUrl;
  let detectedType: FeedPreviewType = "rss";
  let isMastodonConversion = false;

  if (MediaService.isXUrl(url) || MediaService.isNitterUrl(url)) {
    throw new Error(
      "X/Twitter and Nitter RSS feeds are no longer supported. " +
        "On 24 August 2026, X Corp sent cease and desist letters demanding " +
        "permanent takedown of Nitter instances and its repository " +
        "(https://github.com/zedeus/nitter). " +
        "Please use a third-party RSS bridge (e.g. RSSHub) if you need X/Twitter content.",
    );
  }

  if (isYouTubePageUrl(url)) {
    detectedType = "youtube";
    const rssUrl = await MediaService.getYouTubeRssFeed(url);
    if (!rssUrl) {
      throw new Error(
        "Could not resolve YouTube channel. Please check the URL.",
      );
    }
    url = rssUrl;
    finalUrl = rssUrl;
  } else if (MediaService.isMastodonUrl(url)) {
    const mastodonFeedUrl = await MediaService.getMastodonRssFeed(url);
    if (!mastodonFeedUrl) {
      throw new Error(
        "Could not resolve Mastodon profile feed. Please check the profile URL.",
      );
    }

    url = mastodonFeedUrl;
    finalUrl = mastodonFeedUrl;
    isMastodonConversion = true;
  }

  if (
    detectedType !== "youtube" &&
    MediaService.isYouTubeFeed(url) &&
    isYouTubeRssFeedUrl(url)
  ) {
    detectedType = "youtube";
  } else {
    const platform = detectPodcastPlatform(url);
    if (platform) {
      detectedType = "podcast";
      const resolvedUrl = await resolvePodcastPlatformUrl(
        url,
        options?.corsProxyUrl,
        {
          allowProxyFallback:
            options?.corsProxyEnabled === true && feedProxy !== false,
        },
      );
      if (!resolvedUrl) {
        throw new Error("Could not resolve podcast feed URL");
      }
      url = resolvedUrl;
      finalUrl = resolvedUrl;
    }
  }

  const feedEncoding =
    options?.feedEncoding === "windows-1251" ? options.feedEncoding : undefined;
  const feedData = await loadPreviewData(finalUrl, feedEncoding, feedProxy);

  return {
    detectedType,
    inputUrl,
    // Discovery may land on a different address than the one typed, such as a
    // page that advertises its feed. Report that address so the modal rewrites
    // the URL field to the feed Save would add.
    finalUrl: feedData.feedUrl || finalUrl,
    isMastodonConversion,
    title: feedData.title,
    latestPubDate: feedData.latestPubDate,
    hasEntries: feedData.hasEntries,
  };
}
