import { Notice } from "obsidian";
import type { Feed, RssDashboardSettings } from "../types/types";
import type { FeedParser } from "./feed-parser";
import type { BackgroundImportService } from "./background-import-service";
import type { FeedRefreshScheduler } from "./feed-refresh-scheduler";
import {
  FEED_REQUEST_TIMEOUT_MS,
  FEED_SOFT_TIMEOUT_MS,
  feedRefreshTimeoutMessage,
  MAX_CONCURRENT_FETCHES,
} from "./feed-timeout";
import {
  DEFAULT_FEED_REFRESH_TIMEOUT_SECONDS,
  normalizeFeedRefreshTimeoutSeconds,
} from "../utils/refresh-timeout";
import { globalFetchSemaphore } from "./feed-parser/fetch-semaphore";
import type { PreviewImageCache } from "./preview-image-cache";
import {
  FEED_REFRESH_RENDER_THROTTLE_MS,
  type FeedOperationTracker,
  IMPORT_RUNNING_NOTICE,
} from "./feed-operation-tracker";
import {
  queuedPhrase,
  RefreshRunTally,
  refreshFailedMessage,
  refreshFinishedMessage,
  refreshStartedMessage,
  refreshStoppedMessage,
  shouldAnnounceFinish,
  type FeedRefreshOutcome,
} from "./refresh-announcements";
import type { ArrivedArticle } from "./playback-queue-service";
import {
  EarlyArticleReveal,
  type EarlyRevealViewLike,
} from "./early-article-reveal";
import { isFeedImportFailed } from "../utils/feed-import-status";

/** The dashboard view methods the runner redraws through. main.ts supplies the view. */
export interface RefreshDashboardViewLike extends EarlyRevealViewLike {
  refreshSidebarOnly?: () => void;
  refreshFilterStatusBarOnly?: () => void;
  refreshGlobalRefreshProgressOnly?: () => void;
}

/**
 * `"scheduled"` is the interval scheduler's global refresh (and the startup
 * one). It refreshes exactly as `"global"` does but announces quietly.
 */
export type FeedRefreshIntent =
  "global" | "scheduled" | "scheduled-direct" | "targeted" | "due" | "failed";

interface FeedFetchOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  getCurrentFeed?: () => Promise<Feed | undefined>;
}

/** Whether the run refreshes every feed, as a manual or scheduled global refresh. */
function isGlobalIntent(intent: FeedRefreshIntent): boolean {
  return (
    intent === "global" ||
    intent === "scheduled" ||
    intent === "scheduled-direct"
  );
}

/** A quiet run speaks only when it found articles or errors. */
function isQuietIntent(intent: FeedRefreshIntent): boolean {
  return (
    intent === "due" || intent === "scheduled" || intent === "scheduled-direct"
  );
}

export interface FeedRefreshRunnerOptions {
  feedOperationTracker: FeedOperationTracker;
  previewImageCache: PreviewImageCache;
  /** Returns the live settings object; the runner never holds its own copy. */
  getSettings: () => RssDashboardSettings;
  /** Stops all refresh effects before fetch, cache warming, or live merges. */
  isReadOnlyStorage?: () => boolean;
  /** Read on every call: the parser is rebuilt after a settings reload. */
  getFeedParser: () => FeedParser;
  getBackgroundImportService: () => BackgroundImportService | undefined;
  getAutoRefreshScheduler: () => FeedRefreshScheduler | null;
  saveSettings: () => Promise<void>;
  /** Resolves once no settings load is replacing the stored feeds. */
  settleSettingsLoad?: () => Promise<void>;
  clearFeedShardHealth: (feed: Feed) => void;
  getActiveDashboardView: () => Promise<RefreshDashboardViewLike | null>;
  /** Adds new episodes to the playback queue; returns how many (#2309). */
  autoQueue: (arrived: readonly ArrivedArticle[]) => number;
  /** Says one refresh event to every open dashboard's live region. */
  announce: (message: string) => void;
  /**
   * The plugin's refreshFeeds facade. Retry-failed and folder refreshes go
   * through it, so a caller that replaces plugin.refreshFeeds still sees them.
   */
  refreshFeeds: (
    selectedFeeds?: Feed[],
    intent?: FeedRefreshIntent,
  ) => Promise<void>;
}

/**
 * Refreshes feeds: picks the eligible ones, fetches one directly or a batch
 * under bounded concurrency with soft and hard timeouts, merges each result
 * into settings, then saves, reschedules, redraws and reports.
 */
export class FeedRefreshRunner {
  private readonly feedOperationTracker: FeedOperationTracker;
  private readonly previewImageCache: PreviewImageCache;
  /**
   * A monotonic count of refresh attempts started. Views read it read-only to
   * tell a fresh attempt from the one a dismissal acknowledged (#1353); it is
   * in memory per plugin session and is never persisted.
   */
  private refreshAttemptGenerationValue = 0;

  constructor(private readonly options: FeedRefreshRunnerOptions) {
    this.feedOperationTracker = options.feedOperationTracker;
    this.previewImageCache = options.previewImageCache;
  }

  /** Bumped at the entry of every refresh attempt, before any early return. */
  public get refreshAttemptGeneration(): number {
    return this.refreshAttemptGenerationValue;
  }

  private beginRefreshAttempt(): void {
    this.refreshAttemptGenerationValue += 1;
  }

  private get settings(): RssDashboardSettings {
    return this.options.getSettings();
  }

  private get feedParser(): FeedParser {
    return this.options.getFeedParser();
  }

  private get backgroundImportService(): BackgroundImportService | undefined {
    return this.options.getBackgroundImportService();
  }

  private get autoRefreshScheduler(): FeedRefreshScheduler | null {
    return this.options.getAutoRefreshScheduler();
  }

  public async refreshFeeds(
    selectedFeeds?: Feed[],
    intent: FeedRefreshIntent = selectedFeeds ? "targeted" : "global",
  ) {
    if (this.options.isReadOnlyStorage?.()) return;
    if (this.isHeldByImport(isQuietIntent(intent))) return;
    this.beginRefreshAttempt();
    const globalTimeoutMs = this.getGlobalRefreshTimeoutMs();
    try {
      const candidateFeeds = selectedFeeds || this.settings.feeds;
      if (candidateFeeds.length === 0) {
        return;
      }

      const feedsToRefresh = this.getRefreshableFeeds(candidateFeeds);
      if (feedsToRefresh.length === 0) {
        new Notice(
          selectedFeeds
            ? "All selected feeds are excluded from refresh."
            : "All feeds are excluded from refresh.",
        );
        return;
      }

      if (!this.feedParser) {
        console.warn(
          "[RSS dashboard] Feed parser not initialized; skipping refresh.",
        );
        return;
      }

      let feedNoticeText = "";
      if (feedsToRefresh.length === 1) {
        const singleFeed = feedsToRefresh[0];
        if (!singleFeed) {
          return;
        }
        feedNoticeText = singleFeed.title;
      } else {
        feedNoticeText = `${feedsToRefresh.length} feeds`;
      }

      new Notice(`Refreshing ${feedNoticeText}...`);
      if (feedsToRefresh.length === 1 && !isGlobalIntent(intent)) {
        const singleFeed = feedsToRefresh[0];
        if (!singleFeed) {
          return;
        }
        await this.refreshSingleFeed(
          singleFeed,
          feedNoticeText,
          false,
          intent === "due",
          this.getFeedRefreshTimeoutMs(singleFeed, globalTimeoutMs),
        );
        return;
      }

      const timeoutByUrl = new Map(
        feedsToRefresh.map((feed) => [
          feed.url,
          this.getFeedRefreshTimeoutMs(feed, globalTimeoutMs),
        ]),
      );
      await this.refreshFeedBatch(
        this.failedFeedsLast(feedsToRefresh),
        feedNoticeText,
        intent,
        timeoutByUrl,
      );
    } catch (error) {
      console.error(`[RSS dashboard] Error refreshing feeds:`, error);
      new Notice(
        `Error refreshing  ${error instanceof Error ? error.message : "Unknown error"}`,
      );
      this.options.announce(refreshFailedMessage(error));
    }
  }

  public async refreshFailedFeeds(): Promise<void> {
    if (this.options.isReadOnlyStorage?.()) return;
    const failedFeeds = this.settings.feeds.filter(
      (feed) =>
        Boolean(feed.lastFetchError) && !this.isFeedExcludedFromRefresh(feed),
    );

    if (failedFeeds.length === 0) {
      // A feed whose background import failed has no fetch error, so it is
      // not a retry candidate here. Say so without claiming there are no
      // failed feeds at all, and point at the operation that fits (#1309).
      const importFailures = this.settings.feeds.filter((feed) =>
        isFeedImportFailed(feed),
      ).length;
      new Notice(
        importFailures > 0
          ? `No failed refreshes to retry. ${importFailures} feed import${importFailures === 1 ? "" : "s"} failed; choose Retry import from the feed's menu.`
          : "No failed refreshes to retry.",
      );
      return;
    }

    await this.options.refreshFeeds(failedFeeds, "failed");
  }

  public async refreshSelectedFeed(feed: Feed) {
    if (this.options.isReadOnlyStorage?.()) return;
    if (this.isHeldByImport(false)) return;
    this.beginRefreshAttempt();
    try {
      if (!this.feedParser) {
        console.warn(
          "[RSS dashboard] Feed parser not initialized; skipping refresh.",
        );
        return;
      }

      new Notice(`Refreshing ${feed.title}...`);
      await this.refreshSingleFeed(
        feed,
        feed.title,
        false,
        false,
        this.getFeedRefreshTimeoutMs(feed, this.getGlobalRefreshTimeoutMs()),
      );
    } catch (error) {
      console.error(`[RSS dashboard] Error refreshing feeds:`, error);
      new Notice(
        `Error refreshing  ${error instanceof Error ? error.message : "Unknown error"}`,
      );
      this.options.announce(refreshFailedMessage(error));
    }
  }

  public async refreshFeedsInFolder(folderPath: string) {
    if (this.options.isReadOnlyStorage?.()) return;
    const feedsInFolder = this.settings.feeds.filter((feed) => {
      if (!feed.folder) return false;
      return (
        feed.folder === folderPath || feed.folder.startsWith(folderPath + "/")
      );
    });

    if (feedsInFolder.length > 0) {
      await this.options.refreshFeeds(feedsInFolder);
    } else {
      new Notice("No feeds found in the selected folder");
    }
  }

  /**
   * Whether an import holds off refreshes: its feeds may still be undone, and a
   * refresh result would replace whichever feed has the same URL (#2127).
   */
  private isHeldByImport(quiet: boolean): boolean {
    if (!this.feedOperationTracker.isPaused) return false;
    if (!quiet) new Notice(IMPORT_RUNNING_NOTICE);
    return true;
  }

  private isFeedExcludedFromRefresh(feed: Feed): boolean {
    return feed.excludeFromRefresh === true;
  }

  private getRefreshableFeeds(feeds: Feed[]): Feed[] {
    return feeds.filter(
      (feed) =>
        !this.isFeedExcludedFromRefresh(feed) &&
        !this.backgroundImportService?.isFeedPendingImport(feed.url),
    );
  }

  /** Feeds that failed last time go last, so they hold up no working feed. */
  private failedFeedsLast(feeds: Feed[]): Feed[] {
    return [
      ...feeds.filter((feed) => !feed.lastFetchError),
      ...feeds.filter((feed) => feed.lastFetchError),
    ];
  }

  private mergeRefreshedFeed(updatedFeed: Feed): void {
    const index = this.settings.feeds.findIndex(
      (f) => f.url === updatedFeed.url,
    );
    if (index >= 0) {
      const storedFeed = this.settings.feeds[index];
      if (!storedFeed) {
        return;
      }
      this.settings.feeds[index] = {
        ...updatedFeed,
        feedId: updatedFeed.feedId ?? storedFeed.feedId,
        excludeFromRefresh:
          updatedFeed.excludeFromRefresh ?? storedFeed.excludeFromRefresh,
      };
    }
  }

  /**
   * The guids a feed holds before its fetched articles are added. The parser
   * rewrites the stored feed's items in place, so this has to be read before
   * it does, not when the result comes back.
   */
  private snapshotGuids(feed: Feed): Set<string> {
    return new Set(feed.items.map((item) => item.guid));
  }

  /**
   * Fetches one feed and stores the result. A synced file can replace the
   * stored feeds during the fetch, so the result is built on the feed that is
   * stored when the answer arrives. Built on `feed`, it would put back the
   * marks, name and folder from before the delivery (#2363).
   */
  private async fetchAndStoreFeed(
    feed: Feed,
    options: { signal?: AbortSignal; timeoutMs: number },
  ): Promise<FeedRefreshOutcome | null> {
    let guidsBeforeFetch = this.snapshotGuids(feed);
    const updatedFeed = await this.refreshFeedWithTimeout(feed, {
      ...options,
      getCurrentFeed: async () => {
        await this.options.settleSettingsLoad?.();
        const current = this.settings.feeds.find(({ url }) => url === feed.url);
        if (current) guidsBeforeFetch = this.snapshotGuids(current);
        return current;
      },
    });
    if (options.signal?.aborted) return null;
    return this.finalizeRefreshAttempt(
      feed,
      updatedFeed,
      undefined,
      guidsBeforeFetch,
    );
  }

  private finalizeRefreshAttempt(
    feed: Feed,
    updatedFeed?: Feed,
    error?: unknown,
    guidsBeforeFetch?: Set<string>,
  ): FeedRefreshOutcome {
    const completedAt = Date.now();
    if (updatedFeed) {
      const arrived = guidsBeforeFetch
        ? updatedFeed.items
            .filter((item) => !guidsBeforeFetch.has(item.guid))
            .map(({ guid }) => ({ feedUrl: updatedFeed.url, guid }))
        : [];
      this.mergeRefreshedFeed({
        ...updatedFeed,
        lastRefreshAttemptCompletedAt: completedAt,
        lastFetchError: updatedFeed.lastFetchError,
      });
      if (!updatedFeed.lastFetchError) {
        this.options.clearFeedShardHealth(feed);
      }
      this.previewImageCache.warmFeed(updatedFeed);
      const timedOut =
        updatedFeed.lastFetchError?.startsWith("Timed out") ?? false;
      return {
        newArticles: arrived.length,
        arrived,
        failed: Boolean(updatedFeed.lastFetchError),
        timedOut,
      };
    }

    const failedOutcome: FeedRefreshOutcome = { newArticles: 0, failed: true };
    const index = this.settings.feeds.findIndex(
      (storedFeed) => storedFeed === feed || storedFeed.url === feed.url,
    );
    if (index < 0) {
      return failedOutcome;
    }

    const storedFeed = this.settings.feeds[index];
    if (!storedFeed) {
      return failedOutcome;
    }

    this.settings.feeds[index] = {
      ...storedFeed,
      lastRefreshAttemptCompletedAt: completedAt,
      lastFetchError: error instanceof Error ? error.message : String(error),
    };
    return failedOutcome;
  }

  private async refreshSingleFeed(
    feed: Feed,
    feedNoticeText: string,
    isExplicitGlobalRefresh: boolean,
    quiet = false,
    timeoutMs = FEED_REQUEST_TIMEOUT_MS,
  ): Promise<void> {
    const operation = this.feedOperationTracker.trackOperation();
    const cancelSignal = operation.signal;
    const tally = new RefreshRunTally();
    try {
      if (!quiet) {
        this.options.announce(refreshStartedMessage(feedNoticeText));
      }
      this.feedOperationTracker.setFeedStatus(feed.url, {
        status: "processing",
        startedAt: Date.now(),
      });
      try {
        await this.feedOperationTracker.renderStatus();
        if (cancelSignal.aborted) return;
        const outcome = await this.fetchAndStoreFeed(feed, {
          signal: cancelSignal,
          timeoutMs,
        });
        if (!outcome) return;
        tally.recordFeed(outcome);
        tally.queued = this.options.autoQueue(tally.arrived);
      } catch (error) {
        await this.options.settleSettingsLoad?.();
        if (cancelSignal.aborted) return;
        this.finalizeRefreshAttempt(feed, undefined, error);
        if (isExplicitGlobalRefresh) {
          this.settings.lastGlobalRefreshCompletedAt = Date.now();
        }
        await this.options.saveSettings();
        if (cancelSignal.aborted) return;
        this.autoRefreshScheduler?.reschedule();
        throw error;
      } finally {
        this.feedOperationTracker.clearFeedStatus(feed.url);
        await this.feedOperationTracker.renderStatus();
      }
      if (cancelSignal.aborted) return;
      if (isExplicitGlobalRefresh) {
        this.settings.lastGlobalRefreshCompletedAt = Date.now();
      }
      await this.options.saveSettings();
      if (cancelSignal.aborted) return;
      this.autoRefreshScheduler?.reschedule();
      const view = await this.options.getActiveDashboardView();
      if (cancelSignal.aborted) return;
      if (view) {
        view.refresh();
        new Notice(
          `Feeds refreshed: ${feedNoticeText}${this.queuedSuffix(tally)}`,
        );
      }
      if (shouldAnnounceFinish(tally, quiet)) {
        this.options.announce(refreshFinishedMessage(tally));
      }
    } finally {
      operation.release();
    }
  }

  private async refreshFeedBatch(
    feedsToRefresh: Feed[],
    feedNoticeText: string,
    intent: FeedRefreshIntent,
    timeoutByUrl: ReadonlyMap<string, number>,
  ): Promise<void> {
    if (this.feedOperationTracker.isDisposed) return;
    if (this.feedOperationTracker.isRunning) {
      new Notice("A multi-feed refresh is already in progress.");
      return;
    }

    const cancelSignal = this.feedOperationTracker.startBatch(
      feedsToRefresh.length,
      isGlobalIntent(intent),
    );
    if (!cancelSignal) return;

    const tally = new RefreshRunTally();
    const quiet = isQuietIntent(intent);
    if (!quiet) {
      this.options.announce(refreshStartedMessage(feedNoticeText));
    }

    for (const feed of feedsToRefresh) {
      this.feedOperationTracker.setFeedStatus(feed.url, {
        status: "pending",
        startedAt: Date.now(),
      });
    }

    let nextFeedIndex = 0;
    let lastRenderAt = 0;

    const refreshView = async (force = false): Promise<void> => {
      const now = Date.now();
      if (!force && now - lastRenderAt < FEED_REFRESH_RENDER_THROTTLE_MS) {
        return;
      }

      const view = await this.options.getActiveDashboardView();
      if (view) {
        if (force) {
          if (typeof view.refreshSidebarOnly === "function") {
            view.refreshSidebarOnly();
            if (typeof view.refreshFilterStatusBarOnly === "function") {
              view.refreshFilterStatusBarOnly();
            }
          } else {
            view.refresh();
          }
        } else if (
          typeof view.refreshGlobalRefreshProgressOnly === "function"
        ) {
          view.refreshGlobalRefreshProgressOnly();
        }
      }
      lastRenderAt = now;
    };

    const backgroundPromises: Promise<void>[] = [];
    const reveal = new EarlyArticleReveal(
      tally.arrived,
      () => this.options.getActiveDashboardView(),
      cancelSignal,
    );

    const worker = async (): Promise<void> => {
      while (true) {
        await globalFetchSemaphore.acquire();

        if (this.feedOperationTracker.isCancelled) {
          globalFetchSemaphore.release();
          return;
        }

        const currentFeed = feedsToRefresh[nextFeedIndex];
        nextFeedIndex += 1;
        if (!currentFeed) {
          globalFetchSemaphore.release();
          return;
        }

        const refreshPromise = this.processRefreshBatchFeed(
          currentFeed,
          tally,
          refreshView,
          cancelSignal,
          timeoutByUrl.get(currentFeed.url) ?? FEED_REQUEST_TIMEOUT_MS,
        ).finally(() => {
          globalFetchSemaphore.release();
        });

        const softTimeout = this.feedOperationTracker.createSoftTimeout(
          FEED_SOFT_TIMEOUT_MS,
          cancelSignal,
        );
        const winner = await Promise.race([
          refreshPromise.then(() => "fetch" as const),
          softTimeout.promise,
        ]);
        softTimeout.cancel();

        if (winner === "timeout") backgroundPromises.push(refreshPromise);
        if (winner === "cancelled") return;
      }
    };

    const workerCount = Math.min(MAX_CONCURRENT_FETCHES, feedsToRefresh.length);

    try {
      reveal.start();
      const workers = Array.from({ length: workerCount }, () => worker());
      await refreshView(true);
      await Promise.all(workers);
      await Promise.all(backgroundPromises);
      reveal.stop();

      if (this.feedOperationTracker.isDisposed) return;
      tally.queued = this.options.autoQueue(tally.arrived);
      if (isGlobalIntent(intent) && !this.feedOperationTracker.isCancelled) {
        this.settings.lastGlobalRefreshCompletedAt = Date.now();
      }
      await this.options.saveSettings();
      if (this.feedOperationTracker.isDisposed) return;
      this.autoRefreshScheduler?.reschedule();
      this.feedOperationTracker.markIdle();
      const view = await this.options.getActiveDashboardView();
      if (view) reveal.finish(view);

      if (!this.feedOperationTracker.isCancelled) {
        const failureSuffix = this.buildRefreshFailureSummary(
          tally,
          isGlobalIntent(intent),
        );
        new Notice(
          `Feeds refreshed: ${feedNoticeText}${this.queuedSuffix(tally)}${failureSuffix}`,
        );
        if (shouldAnnounceFinish(tally, quiet)) {
          this.options.announce(refreshFinishedMessage(tally));
        }
      } else {
        this.options.announce(refreshStoppedMessage());
      }
    } finally {
      reveal.stop();
      await this.feedOperationTracker.end(cancelSignal);
    }
  }

  private queuedSuffix({ queued }: RefreshRunTally): string {
    return queued > 0 ? `, ${queuedPhrase(queued)}` : "";
  }

  private buildRefreshFailureSummary(
    summary: { failed: number; timedOut: number },
    includeRetryHint: boolean,
  ): string {
    const parts: string[] = [];
    if (summary.timedOut > 0) {
      parts.push(`${summary.timedOut} timed out`);
    }
    if (summary.failed > 0) {
      parts.push(`${summary.failed} failed`);
    }

    if (parts.length === 0) {
      return "";
    }

    const suffix = ` (${parts.join(", ")})`;
    return includeRetryHint
      ? `${suffix} Shift+click Refresh all feeds to retry failed feeds.`
      : suffix;
  }

  private async processRefreshBatchFeed(
    currentFeed: Feed,
    tally: RefreshRunTally,
    refreshView: () => Promise<void>,
    signal?: AbortSignal,
    timeoutMs = FEED_REQUEST_TIMEOUT_MS,
  ): Promise<void> {
    this.feedOperationTracker.setFeedStatus(currentFeed.url, {
      status: "processing",
      startedAt: Date.now(),
    });
    this.feedOperationTracker.scheduleSidebarRender();

    try {
      const outcome = await this.fetchAndStoreFeed(currentFeed, {
        signal,
        timeoutMs,
      });
      this.feedOperationTracker.recordSettled();
      if (outcome) tally.recordFeed(outcome);
    } catch (error) {
      await this.options.settleSettingsLoad?.();
      this.feedOperationTracker.recordSettled();
      // A feed cut off by Stop or by unloading did not fail (#2201).
      if (!this.feedOperationTracker.isCancelled) {
        this.finalizeRefreshAttempt(currentFeed, undefined, error);
        tally.recordThrown(error);
        console.error(
          `[RSS dashboard] Error refreshing feed ${currentFeed.title}:`,
          error,
        );
      }
    } finally {
      this.feedOperationTracker.clearFeedStatus(currentFeed.url);
      this.feedOperationTracker.scheduleSidebarRender(
        this.feedOperationTracker.activeFeedCount === 0,
      );
      if (!this.feedOperationTracker.isDisposed) await refreshView();
    }
  }

  private async refreshFeedWithTimeout(
    feed: Feed,
    options?: FeedFetchOptions,
  ): Promise<Feed> {
    const timeoutMs = options?.timeoutMs ?? FEED_REQUEST_TIMEOUT_MS;
    const timeout = this.feedOperationTracker.createSoftTimeout(
      timeoutMs,
      options?.signal,
    );
    try {
      const winner = await Promise.race([
        this.refreshFeedDirect(feed, options).then((value) => ({
          kind: "feed" as const,
          value,
        })),
        timeout.promise,
      ]);
      if (winner === "timeout")
        throw new Error(feedRefreshTimeoutMessage(timeoutMs));
      if (winner === "cancelled") throw new Error("Refresh stopped");
      return winner.value;
    } finally {
      timeout.cancel();
    }
  }

  private async refreshFeedDirect(
    feed: Feed,
    options?: FeedFetchOptions,
  ): Promise<Feed> {
    if (typeof this.feedParser.refreshFeed === "function") {
      const parserOptions =
        options?.timeoutMs === undefined ||
        options.timeoutMs === FEED_REQUEST_TIMEOUT_MS
          ? {
              signal: options?.signal,
              getCurrentFeed: options?.getCurrentFeed,
            }
          : options;
      return await this.feedParser.refreshFeed(feed, parserOptions);
    }

    const updatedFeeds = await this.feedParser.refreshAllFeeds([feed]);
    return updatedFeeds[0] ?? feed;
  }

  private getGlobalRefreshTimeoutMs(): number {
    const configured = normalizeFeedRefreshTimeoutSeconds(
      this.settings.feedRefreshTimeoutSeconds ??
        DEFAULT_FEED_REFRESH_TIMEOUT_SECONDS,
    );
    return (configured ?? DEFAULT_FEED_REFRESH_TIMEOUT_SECONDS) * 1000;
  }

  private getFeedRefreshTimeoutMs(feed: Feed, globalTimeoutMs: number): number {
    if (feed.refreshTimeoutSeconds === undefined) return globalTimeoutMs;
    const configured = normalizeFeedRefreshTimeoutSeconds(
      feed.refreshTimeoutSeconds,
    );
    return configured === undefined ? globalTimeoutMs : configured * 1000;
  }
}
