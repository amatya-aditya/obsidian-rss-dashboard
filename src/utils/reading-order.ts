import type { Feed, FeedItem } from "../types/types";

export function isSameItem(a: FeedItem, b: FeedItem): boolean {
  return a.guid === b.guid && a.feedUrl === b.feedUrl;
}

/**
 * The article list as it was when the person opened an article from it. Opening
 * an article marks it read, which can take it out of the list, so its neighbors
 * come from this copy (#2350).
 */
export class ReadingOrder {
  private items: readonly FeedItem[] = [];

  constructor(private readonly getFeeds: () => readonly Feed[]) {}

  capture(items: readonly FeedItem[]): void {
    this.items = items;
  }

  /** The nearest article before (-1) or after (1) `item` that still exists. */
  neighbor(item: FeedItem, step: 1 | -1): FeedItem | null {
    const start = this.items.findIndex((other) => isSameItem(other, item));
    if (start === -1) return null;
    const candidates =
      step === 1
        ? this.items.slice(start + 1)
        : this.items.slice(0, start).reverse();
    for (const candidate of candidates) {
      const stored = this.findStored(candidate);
      if (stored) return stored;
    }
    return null;
  }

  private findStored(item: FeedItem): FeedItem | undefined {
    return this.getFeeds()
      .find((feed) => feed.url === item.feedUrl)
      ?.items.find((stored) => stored.guid === item.guid);
  }
}
