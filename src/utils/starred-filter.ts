import type { FeedItem } from "../types/types";

/**
 * Entry for the sidebar's Starred row in the selected tags. The NUL character
 * keeps it apart from a user's own tag called "Starred".
 */
export const STARRED_FILTER = "\u0000starred";

/** The names the sidebar tag selection matches an article against. */
export function filterTagNames(
  item: Pick<FeedItem, "tags" | "starred">,
): string[] {
  const names = (item.tags ?? []).map((tag) => tag.name);
  if (item.starred) names.push(STARRED_FILTER);
  return names;
}

export function filterTagLabel(name: string): string {
  return name === STARRED_FILTER ? "Starred" : name;
}
