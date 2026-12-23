import type { Feed } from "../types/types";
import {
  getDueFeeds,
  getNextGlobalRefreshDueAt,
  getNextRefreshDueAt,
  usesGlobalRefreshInterval,
} from "../utils/refresh-intervals";

const MAX_TIMEOUT_MS = 2_147_483_647;
const ACTIVE_BATCH_RECHECK_MS = 1_000;
const WRITE_BLOCKED_RECHECK_MS = 30_000;

export interface FeedRefreshSchedulerOptions {
  getFeeds: () => Feed[];
  getGlobalIntervalMinutes: () => number;
  getLastGlobalRefreshCompletedAt: () => number;
  getLastFreshRssPullAttemptAt?: () => number;
  hasConnectedFreshRss?: () => boolean;
  isBatchRunning: () => boolean;
  isStorageWriteBlocked?: () => boolean;
  requestGlobalRefresh: (
    globalFeeds: Feed[],
    pollFreshRss: boolean,
  ) => Promise<void>;
  requestDueFeeds: (feeds: Feed[]) => Promise<void>;
}

/** Owns one rearmable timer for automatic global and per-feed refreshes. */
export class FeedRefreshScheduler {
  private timeoutId: number | null = null;
  private started = false;
  // An automatic global or per-feed callback is still running, including its save.
  private refreshPending = false;
  private globalRefreshDeferredUntil: number | null = null;
  // A failed attempt-time save must not make FreshRSS immediately due again.
  private lastAutomaticFreshRssAttemptAt: number | null = null;

  constructor(private readonly options: FeedRefreshSchedulerOptions) {}

  public start(): void {
    this.started = true;
    this.reschedule();
  }

  public stop(): void {
    this.started = false;
    this.clearTimer();
    // Keep ownership across stop/start until the callback settles. The runner
    // times out feed network waits even when the underlying request cannot abort.
  }

  /** Delays the next automatic global attempt after the user cancels one. */
  public deferGlobalRefresh(): void {
    const intervalMinutes = this.options.getGlobalIntervalMinutes();
    if (!Number.isFinite(intervalMinutes) || intervalMinutes <= 0) {
      return;
    }

    this.globalRefreshDeferredUntil = Date.now() + intervalMinutes * 60 * 1000;
    this.reschedule();
  }

  public reschedule(): void {
    this.clearTimer();
    // Manual refreshes still run independently; their saves share this automatic
    // timer, whose next wake is recomputed when the pending callback settles.
    if (!this.started || this.refreshPending) {
      return;
    }

    const now = Date.now();
    const feeds = this.options.getFeeds();
    const globalIntervalMinutes = this.options.getGlobalIntervalMinutes();
    const globalDueAt = this.getEffectiveGlobalRefreshDueAt(
      getNextGlobalRefreshDueAt(
        feeds,
        globalIntervalMinutes,
        this.options.getLastGlobalRefreshCompletedAt(),
      ),
      now,
    );
    const freshRssDueAt = this.getFreshRssDueAt(globalIntervalMinutes, now);
    const dueTimes = [
      globalDueAt,
      freshRssDueAt,
      ...feeds
        .filter((feed) => !usesGlobalRefreshInterval(feed))
        .map((feed) => getNextRefreshDueAt(feed, globalIntervalMinutes)),
    ].filter((dueAt): dueAt is number => dueAt !== null);

    if (dueTimes.length === 0) {
      return;
    }

    const earliestDueAt = Math.min(...dueTimes);
    const delay = Math.min(Math.max(0, earliestDueAt - now), MAX_TIMEOUT_MS);
    this.timeoutId = window.setTimeout(() => {
      this.timeoutId = null;
      void this.handleWakeup();
    }, delay);
  }

  private async handleWakeup(): Promise<void> {
    if (!this.started) {
      return;
    }

    // A refresh returns early while storage is read-only, so the feeds would
    // stay due and rearm this timer with no delay (#2120).
    if (this.options.isStorageWriteBlocked?.()) {
      this.wakeAfter(WRITE_BLOCKED_RECHECK_MS);
      return;
    }

    if (this.options.isBatchRunning()) {
      this.wakeAfter(ACTIVE_BATCH_RECHECK_MS);
      return;
    }

    this.refreshPending = true;
    try {
      const feeds = this.options.getFeeds();
      const globalIntervalMinutes = this.options.getGlobalIntervalMinutes();
      const globalDueAt = this.getEffectiveGlobalRefreshDueAt(
        getNextGlobalRefreshDueAt(
          feeds,
          globalIntervalMinutes,
          this.options.getLastGlobalRefreshCompletedAt(),
        ),
        Date.now(),
      );
      const now = Date.now();
      const freshRssDueAt = this.getFreshRssDueAt(globalIntervalMinutes, now);
      const dueCustomFeeds = getDueFeeds(
        feeds.filter((feed) => !usesGlobalRefreshInterval(feed)),
        globalIntervalMinutes,
        now,
      );
      if (
        (globalDueAt !== null && globalDueAt <= now) ||
        (freshRssDueAt !== null && freshRssDueAt <= now)
      ) {
        const pollFreshRss = freshRssDueAt !== null && freshRssDueAt <= now;
        if (pollFreshRss) {
          this.lastAutomaticFreshRssAttemptAt = now;
        }
        const globalFeeds =
          globalDueAt !== null && globalDueAt <= now
            ? feeds.filter((feed) => usesGlobalRefreshInterval(feed))
            : [];
        const globalFeedSet = new Set(globalFeeds);
        const directFeeds = [
          ...globalFeeds,
          ...dueCustomFeeds.filter((feed) => !globalFeedSet.has(feed)),
        ];
        await this.options.requestGlobalRefresh(directFeeds, pollFreshRss);
        return;
      }

      if (dueCustomFeeds.length > 0) {
        await this.options.requestDueFeeds(dueCustomFeeds);
      }
    } finally {
      this.refreshPending = false;
      this.reschedule();
    }
  }

  private wakeAfter(delayMs: number): void {
    this.timeoutId = window.setTimeout(() => {
      this.timeoutId = null;
      void this.handleWakeup();
    }, delayMs);
  }

  private clearTimer(): void {
    if (this.timeoutId !== null) {
      window.clearTimeout(this.timeoutId);
      this.timeoutId = null;
    }
  }

  private getEffectiveGlobalRefreshDueAt(
    globalDueAt: number | null,
    now: number,
  ): number | null {
    if (globalDueAt === null) {
      return null;
    }

    if (
      this.globalRefreshDeferredUntil !== null &&
      now < this.globalRefreshDeferredUntil
    ) {
      return Math.max(globalDueAt, this.globalRefreshDeferredUntil);
    }

    this.globalRefreshDeferredUntil = null;
    return globalDueAt;
  }

  private getFreshRssDueAt(
    globalIntervalMinutes: number,
    now: number,
  ): number | null {
    if (
      !this.options.hasConnectedFreshRss?.() ||
      !Number.isFinite(globalIntervalMinutes) ||
      globalIntervalMinutes <= 0
    ) {
      return null;
    }
    const lastAttemptAt = this.options.getLastFreshRssPullAttemptAt?.() ?? 0;
    const intervalMs = globalIntervalMinutes * 60 * 1000;
    const persistedDueAt =
      Number.isFinite(lastAttemptAt) && lastAttemptAt > 0
        ? lastAttemptAt + intervalMs
        : now;
    const sessionDueAt =
      this.lastAutomaticFreshRssAttemptAt === null
        ? now
        : this.lastAutomaticFreshRssAttemptAt + intervalMs;
    const dueAt = Math.max(persistedDueAt, sessionDueAt);
    if (
      this.globalRefreshDeferredUntil !== null &&
      now < this.globalRefreshDeferredUntil
    ) {
      return Math.max(dueAt, this.globalRefreshDeferredUntil);
    }
    return dueAt;
  }
}
