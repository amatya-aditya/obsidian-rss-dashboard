import type { Feed, FeedItem } from "../types/types";

type ArticleIdentity = Pick<FeedItem, "feedUrl" | "guid">;

/**
 * The articles that were stored when the list was last drawn. A refresh stores
 * new articles while the list stays as it is (#2364), so an action on the list
 * must leave out what is not in here (#2389).
 */
export class DrawnArticles {
  private guidsByFeedUrl: Map<string, Set<string>> | null = null;

  public capture(feeds: readonly Feed[]): void {
    this.guidsByFeedUrl = new Map();
    for (const feed of feeds) {
      const guids = this.guidsOf(this.guidsByFeedUrl, feed.url);
      for (const { feedUrl, guid } of feed.items) {
        guids.add(guid);
        // A single feed's list shows an item under the address it was stored with.
        if (feedUrl && feedUrl !== feed.url) {
          this.guidsOf(this.guidsByFeedUrl, feedUrl).add(guid);
        }
      }
    }
  }

  /** Before the first draw nothing counts as new. */
  public has({ feedUrl, guid }: ArticleIdentity): boolean {
    if (!this.guidsByFeedUrl) return true;
    return this.guidsByFeedUrl.get(feedUrl)?.has(guid) ?? false;
  }

  public hasAllOf(feeds: readonly Feed[]): boolean {
    return feeds.every(({ url, items }) =>
      items.every(({ guid }) => this.has({ feedUrl: url, guid })),
    );
  }

  private guidsOf(
    guidsByFeedUrl: Map<string, Set<string>>,
    feedUrl: string,
  ): Set<string> {
    let guids = guidsByFeedUrl.get(feedUrl);
    if (!guids) {
      guids = new Set();
      guidsByFeedUrl.set(feedUrl, guids);
    }
    return guids;
  }
}
