import type {
  ArticleGroupByOption,
  Feed,
  FeedItem,
} from "../../../types/types";
import { resolveDisplayDate } from "../../../services/feed-parser/feed-retention";

export function getArticleDateGroupKey(
  item: Pick<FeedItem, "pubDate" | "firstSeenMs">,
  useFirstSeenDateFallback?: boolean,
): string {
  const target = resolveDisplayDate(item, useFirstSeenDateFallback);
  if (!target) return "Unknown date";

  const now = new Date();
  if (now.toDateString() === target.toDateString()) return "Today";

  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (yesterday.toDateString() === target.toDateString()) return "Yesterday";

  return target.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function getFeedGroupName(article: FeedItem): string {
  return article.feedTitle || "Uncategorized";
}

function getGroupName(
  article: FeedItem,
  groupBy: ArticleGroupByOption,
  getFeedFolderFn?: (feedUrl: string) => string | undefined,
  useFirstSeenDateFallback?: boolean,
): string {
  switch (groupBy) {
    case "feed":
      return getFeedGroupName(article);
    case "date":
    case "date_feed":
      return getArticleDateGroupKey(article, useFirstSeenDateFallback);
    case "folder":
    case "folder_feed":
      return getFeedFolderFn?.(article.feedUrl) || "Uncategorized";
    default:
      return "All articles";
  }
}

/** A to Z, ignoring case and reading numbers as numbers ("Feed 2" first). */
const groupNameCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

/** Whether the grouping has a feed level inside its date or folder groups. */
export function hasNestedFeedGroups(groupBy: ArticleGroupByOption): boolean {
  return groupBy === "date_feed" || groupBy === "folder_feed";
}

/**
 * Orders the groups of each page without moving an article to another page, so
 * a page holds the same articles whatever the grouping.
 */
export function orderPagesForGrouping(
  articles: FeedItem[],
  pageSize: number,
  groupBy: ArticleGroupByOption,
  getFeedFolderFn?: (feedUrl: string) => string | undefined,
  useFirstSeenDateFallback?: boolean,
): FeedItem[] {
  if (groupBy === "none" || groupBy === "date") return articles;

  const size = pageSize > 0 ? pageSize : articles.length;
  const ordered: FeedItem[] = [];
  for (let start = 0; start < articles.length; start += size) {
    ordered.push(
      ...orderArticlesForGrouping(
        articles.slice(start, start + size),
        groupBy,
        getFeedFolderFn,
        useFirstSeenDateFallback,
      ),
    );
  }
  return ordered;
}

/**
 * Orders an already date-sorted page the way its groups are shown. Feed and
 * folder names go A to Z; date groups and the articles inside a group keep
 * their date order.
 */
export function orderArticlesForGrouping(
  articles: FeedItem[],
  groupBy: ArticleGroupByOption,
  getFeedFolderFn?: (feedUrl: string) => string | undefined,
  useFirstSeenDateFallback?: boolean,
): FeedItem[] {
  if (groupBy === "none" || groupBy === "date") return articles;

  const dateRank = new Map<string, number>();
  const keyed = articles.map((article) => {
    const group = getGroupName(
      article,
      groupBy,
      getFeedFolderFn,
      useFirstSeenDateFallback,
    );
    if (!dateRank.has(group)) dateRank.set(group, dateRank.size);
    return { article, group, feed: getFeedGroupName(article) };
  });

  keyed.sort((a, b) => {
    const byGroup =
      groupBy === "date_feed"
        ? (dateRank.get(a.group) ?? 0) - (dateRank.get(b.group) ?? 0)
        : groupNameCollator.compare(a.group, b.group);
    if (byGroup !== 0 || groupBy === "folder") return byGroup;
    return groupNameCollator.compare(a.feed, b.feed);
  });

  return keyed.map((entry) => entry.article);
}

/**
 * Groups in order of first appearance. A Map, because an object would move a
 * number-like name such as "2024" to the front.
 */
export function groupArticles(
  articles: FeedItem[],
  groupBy: ArticleGroupByOption,
  getFeedFolderFn?: (feedUrl: string) => string | undefined,
  useFirstSeenDateFallback?: boolean,
): Map<string, FeedItem[]> {
  if (groupBy === "none") return new Map([["All articles", articles]]);

  const groups = new Map<string, FeedItem[]>();
  for (const article of articles) {
    const key = getGroupName(
      article,
      groupBy,
      getFeedFolderFn,
      useFirstSeenDateFallback,
    );
    const group = groups.get(key);
    if (group) group.push(article);
    else groups.set(key, [article]);
  }
  return groups;
}

export function getFeedFolder(
  feedUrl: string,
  settingsFeeds: Feed[],
): string | undefined {
  const feed = settingsFeeds.find((f) => f.url === feedUrl);
  return feed?.folder;
}
