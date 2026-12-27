import type { FeedItem } from "../types/types";
import { isStarted, remainingSeconds } from "./media-length";

/** What the queue list needs to know of an item to filter and sort it. */
export interface QueueListItem {
  item: FeedItem;
  feed: { feedId?: string; title: string };
  kind: "podcast" | "video" | "twitch";
}

/** What is left to play of these, and how many have no known length. */
export function queueLength(items: readonly Pick<QueueListItem, "item">[]): {
  seconds: number;
  unknown: number;
} {
  const lengths = items.map(({ item }) => remainingSeconds(item));
  return {
    seconds: lengths.reduce<number>((sum, one) => sum + (one ?? 0), 0),
    unknown: lengths.filter((length) => length === null).length,
  };
}

export interface QueueFilters {
  text: string;
  kind: "all" | "podcast" | "video";
  progress: "all" | "started" | "unstarted";
  downloaded: boolean;
  /** Empty for any. */
  feedId: string;
  tag: string;
}

export const NO_QUEUE_FILTERS: Readonly<QueueFilters> = {
  text: "",
  kind: "all",
  progress: "all",
  downloaded: false,
  feedId: "",
  tag: "",
};

/** Whether the filter menu, apart from the search text, narrows the list. */
export function hasMenuFilters(filters: QueueFilters): boolean {
  return (
    filters.kind !== "all" ||
    filters.progress !== "all" ||
    filters.downloaded ||
    filters.feedId !== "" ||
    filters.tag !== ""
  );
}

export function isQueueFiltered(filters: QueueFilters): boolean {
  return filters.text.trim() !== "" || hasMenuFilters(filters);
}

export function filterQueue<Entry extends QueueListItem>(
  entries: readonly Entry[],
  filters: QueueFilters,
  isDownloaded: (item: FeedItem) => boolean,
): Entry[] {
  const text = filters.text.trim().toLowerCase();
  const checks: ((entry: Entry) => boolean)[] = [];
  if (text) {
    checks.push(({ item, feed }) =>
      `${item.title}\n${feed.title}`.toLowerCase().includes(text),
    );
  }
  if (filters.kind !== "all") {
    checks.push(
      ({ kind }) => (kind === "podcast") === (filters.kind === "podcast"),
    );
  }
  if (filters.progress !== "all") {
    checks.push(
      ({ item }) => isStarted(item) === (filters.progress === "started"),
    );
  }
  if (filters.downloaded) checks.push(({ item }) => isDownloaded(item));
  if (filters.feedId) {
    checks.push(({ feed }) => feed.feedId === filters.feedId);
  }
  if (filters.tag) {
    checks.push(
      ({ item }) =>
        item.tags?.some(({ name }) => name === filters.tag) ?? false,
    );
  }
  return entries.filter((entry) => checks.every((check) => check(entry)));
}

type Compare = (left: QueueListItem, right: QueueListItem) => number;

/** Items without the value go last, whichever way the list is sorted. */
function byNumber(
  valueOf: (entry: QueueListItem) => number | null,
  direction: 1 | -1,
): Compare {
  return (left, right) => {
    const [a, b] = [valueOf(left), valueOf(right)];
    if (a === null || b === null)
      return Number(a === null) - Number(b === null);
    return (a - b) * direction;
  };
}

function publishedAt({ item }: QueueListItem): number | null {
  const time = Date.parse(item.pubDate);
  return Number.isNaN(time) ? null : time;
}

const timeLeft = ({ item }: QueueListItem): number | null =>
  remainingSeconds(item);

export const QUEUE_SORTS: readonly { label: string; compare: Compare }[] = [
  { label: "Newest first", compare: byNumber(publishedAt, -1) },
  { label: "Oldest first", compare: byNumber(publishedAt, 1) },
  { label: "Shortest first", compare: byNumber(timeLeft, 1) },
  { label: "Longest first", compare: byNumber(timeLeft, -1) },
  {
    label: "Feed",
    compare: (left, right) => left.feed.title.localeCompare(right.feed.title),
  },
  {
    label: "Title",
    compare: (left, right) => left.item.title.localeCompare(right.item.title),
  },
];
