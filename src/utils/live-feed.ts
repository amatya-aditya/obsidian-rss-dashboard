import type { Feed } from "../types/types";

/**
 * The feed in `feeds` that `feed` stands for. Synced files that load replace
 * every feed object, so one taken earlier, such as by an open window, has to be
 * looked up by its id before it is changed (#2227). Undefined when the feed is
 * gone.
 */
export function findLiveFeed(
  feeds: readonly Feed[],
  feed: Feed,
): Feed | undefined {
  if (feeds.includes(feed)) return feed;
  if (!feed.feedId) return undefined;
  return feeds.find((entry) => entry.feedId === feed.feedId);
}
