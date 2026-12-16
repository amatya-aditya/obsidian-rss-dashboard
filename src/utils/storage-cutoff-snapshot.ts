import type { Feed, FeedItem, RssDashboardSettings } from "../types/types";
import { cloneJson } from "../services/storage-json";

/**
 * Builds the data used by a cutoff export or migration: preferences and feed
 * content come from the last saved source snapshot, while read marks and
 * playback progress include changes made during the current session.
 */
export function buildReadOnlySettingsSnapshot(
  lastSaved: RssDashboardSettings,
  current: RssDashboardSettings,
): RssDashboardSettings {
  const snapshot = cloneJson(lastSaved);
  const currentFeeds = current.feeds;

  for (const feed of snapshot.feeds) {
    const liveFeed = findMatchingFeed(feed, currentFeeds);
    if (!liveFeed) continue;

    for (const item of feed.items) {
      const liveItem = findMatchingItem(item, liveFeed.items);
      if (!liveItem) continue;
      item.read = liveItem.read;
      if (liveItem.playbackProgress) {
        item.playbackProgress = cloneJson(liveItem.playbackProgress);
      } else {
        delete item.playbackProgress;
      }
    }
  }

  return snapshot;
}

function findMatchingFeed(
  feed: Feed,
  feeds: readonly Feed[],
): Feed | undefined {
  return (
    feeds.find(
      (candidate) => feed.feedId && candidate.feedId === feed.feedId,
    ) ?? feeds.find((candidate) => candidate.url === feed.url)
  );
}

function findMatchingItem(
  item: FeedItem,
  items: readonly FeedItem[],
): FeedItem | undefined {
  return (
    items.find((candidate) => item.guid && candidate.guid === item.guid) ??
    items.find((candidate) => candidate.link === item.link)
  );
}
