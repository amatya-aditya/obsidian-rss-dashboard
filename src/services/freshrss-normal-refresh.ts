import type { Feed, RssDashboardSettings } from "../types/types";
import type { FeedRefreshIntent } from "./feed-refresh-runner";
import type { FreshRssSyncOutcome } from "./freshrss-sync-coordinator";
import { canPullFreshRss } from "./freshrss-connection-manager";
import {
  getFreshRssRefreshFeedback,
  needsFreshRssAttention,
} from "./freshrss-refresh-feedback";

export interface FreshRssNormalRefreshDeps {
  getSettings(): RssDashboardSettings;
  isReadOnlyStorage(): boolean;
  getLinkedFeedIds(): Promise<ReadonlySet<string> | null>;
  syncNow(): Promise<FreshRssSyncOutcome>;
  /** Redraws the open dashboards with what the pull stored. */
  refreshViews(): Promise<void>;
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

    const linkedFeedIds = await this.readLinkedFeedIds();
    if (
      intent === "due" ||
      intent === "failed" ||
      intent === "scheduled-direct" ||
      (intent === "scheduled" && !canPullFreshRss(freshRss.status))
    ) {
      return this.withholdLinkedFeeds(selectedFeeds, linkedFeedIds);
    }

    const shouldPull =
      selectedFeeds === undefined ||
      intent === "scheduled" ||
      selectedFeeds.some((feed) => this.isLinked(feed, linkedFeedIds));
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
    if (!this.isLinked(feed, await this.readLinkedFeedIds())) return false;

    if (this.deps.isReadOnlyStorage()) {
      this.deps.showNotice(
        `Can't update "${feed.title}" while storage is read-only. Cached articles are unchanged. Check the storage message in the dashboard.`,
      );
    } else {
      await this.refresh("targeted");
    }
    return true;
  }

  /**
   * Whether the link records name this feed. Unlike the refresh routing, an
   * exclusion marker alone does not count: an imported direct feed can carry
   * one, and it still needs its first fetch.
   */
  public async isKnownLinked(feed: Feed): Promise<boolean> {
    if (!feed.feedId || !this.deps.getSettings().freshRss) return false;
    return (await this.readLinkedFeedIds())?.has(feed.feedId) === true;
  }

  /** The stored feeds that fetch from their own source. */
  public async getDirectFeeds(): Promise<Feed[]> {
    const { feeds, freshRss } = this.deps.getSettings();
    if (!freshRss) return feeds;
    const linkedFeedIds = await this.readLinkedFeedIds();
    return feeds.filter((feed) => !this.isLinked(feed, linkedFeedIds));
  }

  /**
   * For a refresh that does not pull FreshRSS. The exclusion marker normally
   * keeps linked feeds out, but Edit feed can clear it. Restoring it here, as
   * the next pull would, also stops the scheduler from treating the withheld
   * feed as still due. Returns undefined when there was nothing to withhold.
   */
  private withholdLinkedFeeds(
    selectedFeeds: readonly Feed[] | undefined,
    linkedFeedIds: ReadonlySet<string> | null,
  ): Feed[] | undefined {
    const candidates = this.getCurrentCandidates(selectedFeeds);
    const unmarked = candidates.filter(
      (feed) =>
        feed.excludeFromRefresh !== true && this.isLinked(feed, linkedFeedIds),
    );
    if (unmarked.length === 0) return undefined;

    for (const feed of unmarked) feed.excludeFromRefresh = true;
    return candidates.filter((feed) => feed.excludeFromRefresh !== true);
  }

  /** Without readable link records, the exclusion marker decides. */
  private isLinked(
    feed: Feed,
    linkedFeedIds: ReadonlySet<string> | null,
  ): boolean {
    return linkedFeedIds
      ? feed.feedId !== undefined && linkedFeedIds.has(feed.feedId)
      : feed.excludeFromRefresh === true;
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

    // With only linked feeds, no direct refresh follows to redraw the list.
    if (outcome.outcome !== "not-started") await this.deps.refreshViews();

    const message = getFreshRssRefreshFeedback(
      outcome,
      this.deps.getSettings().freshRss?.lastSuccessfulPullAt,
    );
    if (!message) return;
    if (intent === "scheduled" && !needsFreshRssAttention(outcome)) return;

    this.deps.showNotice(message);
    this.deps.announce(message);
  }
}
