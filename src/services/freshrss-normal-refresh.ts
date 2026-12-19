import type { Feed, RssDashboardSettings } from "../types/types";
import type { FeedRefreshIntent } from "./feed-refresh-runner";
import type { FreshRssSyncOutcome } from "./freshrss-sync-coordinator";
import { getFreshRssRefreshFeedback } from "./freshrss-refresh-feedback";

export interface FreshRssNormalRefreshDeps {
  getSettings(): RssDashboardSettings;
  isReadOnlyStorage(): boolean;
  getLinkedFeedIds(): Promise<ReadonlySet<string> | null>;
  syncNow(): Promise<FreshRssSyncOutcome>;
  showNotice(message: string): void;
  announce(message: string): void;
}

/** Routes linked feeds through FreshRSS before direct-feed refresh begins. */
export class FreshRssNormalRefresh {
  constructor(private readonly deps: FreshRssNormalRefreshDeps) {}

  /**
   * Returns undefined when the existing direct refresh should run unchanged,
   * or the direct-only feed snapshot after a FreshRSS pull was attempted.
   */
  public async prepare(
    selectedFeeds?: readonly Feed[],
    intent?: FeedRefreshIntent,
  ): Promise<Feed[] | undefined> {
    const settings = this.deps.getSettings();
    const freshRss = settings.freshRss;
    if (this.deps.isReadOnlyStorage() || !freshRss) return undefined;
    if (
      intent === "due" ||
      intent === "failed" ||
      intent === "scheduled-direct"
    ) {
      return undefined;
    }
    if (intent === "scheduled" && freshRss.status !== "connected") {
      return undefined;
    }

    const linkedFeedIds = await this.readLinkedFeedIds();

    const shouldPull =
      selectedFeeds === undefined ||
      intent === "scheduled" ||
      selectedFeeds.some(
        (feed) =>
          feed.excludeFromRefresh === true ||
          (feed.feedId ? linkedFeedIds?.has(feed.feedId) === true : false),
      );
    if (!shouldPull) return undefined;

    await this.refresh(intent);

    const currentFeeds = this.getCurrentCandidates(selectedFeeds);
    return currentFeeds.filter(
      (feed) =>
        feed.excludeFromRefresh !== true &&
        !(feed.feedId && linkedFeedIds?.has(feed.feedId)),
    );
  }

  /**
   * Pulls FreshRSS when the feed is linked to it. Returns false for a direct
   * feed, including one the user excluded from refresh. A linked feed is never
   * handed back for a direct fetch, even when the pull fails or storage is
   * read-only.
   */
  public async pullIfLinked(feed: Feed): Promise<boolean> {
    if (!this.deps.getSettings().freshRss) return false;
    const linkedFeedIds = await this.readLinkedFeedIds();
    const isLinked = linkedFeedIds
      ? feed.feedId !== undefined && linkedFeedIds.has(feed.feedId)
      : feed.excludeFromRefresh === true;
    if (!isLinked) return false;

    if (!this.deps.isReadOnlyStorage()) await this.refresh("targeted");
    return true;
  }

  private async readLinkedFeedIds(): Promise<ReadonlySet<string> | null> {
    try {
      return await this.deps.getLinkedFeedIds();
    } catch {
      // The feed's persisted exclusion marker remains the safe routing signal
      // when the sidecar cannot be read.
      return null;
    }
  }

  private getCurrentCandidates(selectedFeeds?: readonly Feed[]): Feed[] {
    const currentFeeds = this.deps.getSettings().feeds;
    if (!selectedFeeds) return currentFeeds;

    return selectedFeeds.flatMap((selected) => {
      const current = selected.feedId
        ? currentFeeds.find((feed) => feed.feedId === selected.feedId)
        : currentFeeds.find((feed) => feed.url === selected.url);
      return current ? [current] : [];
    });
  }

  private async refresh(intent?: FeedRefreshIntent): Promise<void> {
    let outcome: FreshRssSyncOutcome;
    try {
      outcome = await this.deps.syncNow();
    } catch {
      outcome = { outcome: "storage-failed" };
    }

    const message = getFreshRssRefreshFeedback(
      outcome,
      this.deps.getSettings().freshRss?.lastSuccessfulPullAt,
    );
    if (!message) return;
    if (
      intent === "scheduled" &&
      outcome.outcome === "synced" &&
      !outcome.partial
    ) {
      return;
    }

    this.deps.showNotice(message);
    this.deps.announce(message);
  }
}
