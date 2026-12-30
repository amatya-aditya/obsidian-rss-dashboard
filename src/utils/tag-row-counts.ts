import type { FeedItem } from "../types/types";
import { filterTagNames } from "./starred-filter";

export interface TagRowCount {
  /** Articles the row lists. */
  shown: number;
  /** Articles the row would also list if no keyword rule hid them. */
  hidden: number;
}

/** Counts the articles behind each sidebar tag row, the Starred row included. */
export function countTagRows(
  items: readonly FeedItem[],
  passesFilters: (item: FeedItem) => boolean,
  includedByRules: (item: FeedItem) => boolean,
): Map<string, TagRowCount> {
  const counts = new Map<string, TagRowCount>();
  for (const item of items) {
    const names = new Set(filterTagNames(item));
    if (names.size === 0 || !passesFilters(item)) continue;
    const key = includedByRules(item) ? "shown" : "hidden";
    for (const name of names) {
      const count = counts.get(name) ?? { shown: 0, hidden: 0 };
      count[key]++;
      counts.set(name, count);
    }
  }
  return counts;
}
