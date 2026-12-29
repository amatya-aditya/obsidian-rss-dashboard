import type { FeedMetadata } from "../types/discover-types";
import { isInTopic } from "./discover-topics";

export type DiscoverSort = "title-asc" | "title-desc" | "type";

export const DISCOVER_SORTS: Record<DiscoverSort, string> = {
  "title-asc": "A to Z",
  "title-desc": "Z to A",
  type: "Type",
};

export interface DiscoverQuery {
  topicId: string;
  /** A feed type, or empty for all types. */
  type: string;
  text: string;
  sort: DiscoverSort;
}

const byTitle = (a: FeedMetadata, b: FeedMetadata): number =>
  a.title.localeCompare(b.title);

const COMPARATORS: Record<
  DiscoverSort,
  (a: FeedMetadata, b: FeedMetadata) => number
> = {
  "title-asc": byTitle,
  "title-desc": (a, b) => byTitle(b, a),
  type: (a, b) => a.type.localeCompare(b.type) || byTitle(a, b),
};

function matchesText(feed: FeedMetadata, text: string): boolean {
  return [
    feed.title,
    feed.summary ?? "",
    feed.type,
    ...feed.domain,
    ...feed.subdomain,
    ...feed.area,
    ...feed.topic,
    ...feed.tags,
  ].some((value) => value.toLowerCase().includes(text));
}

export function queryFeeds(
  feeds: readonly FeedMetadata[],
  query: DiscoverQuery,
): FeedMetadata[] {
  const text = query.text.trim().toLowerCase();
  return feeds
    .filter(
      (feed) =>
        isInTopic(feed, query.topicId) &&
        (!query.type || feed.type === query.type) &&
        (!text || matchesText(feed, text)),
    )
    .sort(COMPARATORS[query.sort]);
}

/** The address in a search text such as `example.com/blog`, or null. */
export function readPastedAddress(text: string): string | null {
  const value = text.trim();
  if (/\s/.test(value)) return null;
  const hasScheme = /^https?:\/\//i.test(value);
  if (!hasScheme && !/^[\w-]+(\.[\w-]+)*\.[a-z]{2,}([/?#:].*)?$/i.test(value)) {
    return null;
  }
  try {
    const url = new URL(hasScheme ? value : `https://${value}`);
    // Built from the text, because URL would add a slash to a bare host.
    return url.hostname.includes(".") || url.hostname === "localhost"
      ? hasScheme
        ? value
        : `https://${value}`
      : null;
  } catch {
    return null;
  }
}
