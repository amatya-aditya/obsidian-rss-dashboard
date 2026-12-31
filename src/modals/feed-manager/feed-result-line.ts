import { setIcon } from "obsidian";
import type { Feed } from "../../types/types";
import { MediaService } from "../../services/media-service";
import {
  describeNewestItem,
  getPreviewConversionNotice,
  type FeedPreviewLoadResult,
} from "./feed-preview-loader";

const LINK_HINT = "Works with RSS, podcast and YouTube links.";
const EMPTY_FEED_WARNING =
  "Feed validation passed, however no content detected.";

type FeedKind = "rss" | "podcast" | "youtube" | "video";

const KINDS: Record<FeedKind, { name: string; icon: string; item: string }> = {
  rss: { name: "RSS feed", icon: "rss", item: "article" },
  podcast: { name: "Podcast", icon: "headphones", item: "episode" },
  // Obsidian 1.14.4 ships no "youtube" icon (#1015).
  youtube: { name: "YouTube feed", icon: "play", item: "video" },
  video: { name: "Video feed", icon: "play", item: "video" },
};

type LineState = "idle" | "loading" | "ok" | "warning" | "error";

export interface FeedResultLine {
  showHint(): void;
  /** What is known of a feed before Load runs. */
  showFeed(feed: Feed): void;
  showLoading(): void;
  showLoaded(preview: FeedPreviewLoadResult): void;
  showError(message: string): void;
}

function kindOf(feed: Feed): FeedKind {
  if (feed.mediaType === "podcast") return "podcast";
  if (MediaService.isYouTubeFeed(feed.url)) return "youtube";
  return feed.mediaType === "video" ? "video" : "rss";
}

function newestDate(feed: Feed): string | undefined {
  let newest = -Infinity;
  for (const { pubDate } of feed.items ?? []) {
    const time = new Date(pubDate).getTime();
    if (time > newest) newest = time;
  }
  return Number.isFinite(newest) ? new Date(newest).toISOString() : undefined;
}

function describe(name: string, item: string, date?: string): string {
  const newest = describeNewestItem(date, item);
  return newest ? `${name}, ${newest}` : name;
}

/** The line under the URL field: the kind of feed, its age, the Load result. */
export function renderFeedResultLine(parent: HTMLElement): FeedResultLine {
  const line = parent.createDiv({
    cls: "rss-feed-result",
    attr: { role: "status" },
  });
  const icon = line.createSpan({
    cls: "rss-feed-result-icon",
    attr: { "aria-hidden": "true" },
  });
  const text = line.createSpan({ cls: "rss-feed-result-text" });

  const show = (state: LineState, message: string, iconId?: string) => {
    line.dataset.state = state;
    icon.empty();
    icon.hidden = iconId === undefined;
    if (iconId !== undefined) setIcon(icon, iconId);
    text.textContent = message;
  };

  const result: FeedResultLine = {
    showHint: () => show("idle", LINK_HINT),
    showFeed: (feed) => {
      const kind = KINDS[kindOf(feed)];
      show("idle", describe(kind.name, kind.item, newestDate(feed)), kind.icon);
    },
    showLoading: () => show("loading", "Loading...", "loader"),
    showLoaded: (preview) => {
      const notice = getPreviewConversionNotice(preview);
      if (!preview.hasEntries) {
        show("warning", `${EMPTY_FEED_WARNING}${notice}`, "alert-triangle");
        return;
      }
      const kind = KINDS[preview.detectedType];
      const found = describe(
        `${kind.name} found`,
        kind.item,
        preview.latestPubDate,
      );
      show("ok", `${found}${notice}`, "check");
    },
    showError: (message) => show("error", message, "x"),
  };
  result.showHint();
  return result;
}
