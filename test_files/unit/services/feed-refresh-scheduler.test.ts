import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Feed } from "../../../src/types/types";
import { FeedRefreshScheduler } from "../../../src/services/feed-refresh-scheduler";

function createFeed(overrides: Partial<Feed> = {}): Feed {
  return {
    title: "Example feed",
    url: "https://example.com/feed.xml",
    folder: "RSS",
    items: [],
    lastUpdated: 0,
    ...overrides,
  };
}

describe("FeedRefreshScheduler", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
  });

  it("waits while storage is read-only and resumes when it is writable (#2120)", async () => {
    let readOnly = true;
    let completedAt = 0;
    const requestGlobalRefresh = vi.fn().mockImplementation(async () => {
      completedAt = Date.now();
    });
    const scheduler = new FeedRefreshScheduler({
      getFeeds: () => [createFeed()],
      getGlobalIntervalMinutes: () => 30,
      getLastGlobalRefreshCompletedAt: () => completedAt,
      isBatchRunning: () => false,
      isStorageWriteBlocked: () => readOnly,
      requestGlobalRefresh,
      requestDueFeeds: vi.fn().mockResolvedValue(undefined),
    });
    const timers = vi.spyOn(window, "setTimeout");

    scheduler.start();
    await vi.advanceTimersByTimeAsync(500);

    expect(requestGlobalRefresh).not.toHaveBeenCalled();
    expect(timers.mock.calls.length).toBeLessThanOrEqual(2);

    readOnly = false;
    await vi.advanceTimersByTimeAsync(30_000);

    expect(requestGlobalRefresh).toHaveBeenCalledTimes(1);
    scheduler.stop();
    timers.mockRestore();
  });

  it("arms one timer for the nearest due feed and requests a due snapshot", async () => {
    const near = createFeed({
      scanInterval: 1,
      lastRefreshAttemptCompletedAt: 1_000,
    });
    const later = createFeed({
      url: "https://example.com/later.xml",
      scanInterval: 5,
      lastRefreshAttemptCompletedAt: 1_000,
    });
    const requestDueFeeds = vi.fn().mockImplementation(async () => {
      near.lastRefreshAttemptCompletedAt = Date.now();
    });
    const scheduler = new FeedRefreshScheduler({
      getFeeds: () => [near, later],
      getGlobalIntervalMinutes: () => 30,
      getLastGlobalRefreshCompletedAt: () => 0,
      isBatchRunning: () => false,
      requestGlobalRefresh: vi.fn().mockResolvedValue(undefined),
      requestDueFeeds,
    });

    scheduler.start();
    expect(vi.getTimerCount()).toBe(1);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(requestDueFeeds).toHaveBeenCalledWith([near]);
    expect(vi.getTimerCount()).toBe(1);
  });

  it("refreshes inherited global feeds through one global batch", async () => {
    const first = createFeed({
      url: "https://example.com/first.xml",
      scanInterval: 0,
      lastRefreshAttemptCompletedAt: 0,
    });
    const second = createFeed({
      url: "https://example.com/second.xml",
      scanInterval: 0,
      lastRefreshAttemptCompletedAt: 30_000,
    });
    const requestDueFeeds = vi.fn().mockResolvedValue(undefined);
    const requestGlobalRefresh = vi.fn().mockResolvedValue(undefined);
    const scheduler = new FeedRefreshScheduler({
      getFeeds: () => [first, second],
      getGlobalIntervalMinutes: () => 1,
      getLastGlobalRefreshCompletedAt: () => 0,
      isBatchRunning: () => false,
      requestDueFeeds,
      requestGlobalRefresh,
    });

    scheduler.start();
    await vi.advanceTimersByTimeAsync(0);

    expect(requestGlobalRefresh).toHaveBeenCalledTimes(1);
    expect(requestDueFeeds).not.toHaveBeenCalled();
  });

  it("waits for the next global interval after a cancelled automatic refresh", async () => {
    const inherited = createFeed({ scanInterval: 0 });
    const requestGlobalRefresh = vi.fn().mockResolvedValue(undefined);
    const scheduler = new FeedRefreshScheduler({
      getFeeds: () => [inherited],
      getGlobalIntervalMinutes: () => 1,
      getLastGlobalRefreshCompletedAt: () => 0,
      isBatchRunning: () => false,
      requestGlobalRefresh,
      requestDueFeeds: vi.fn().mockResolvedValue(undefined),
    });

    scheduler.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(requestGlobalRefresh).toHaveBeenCalledTimes(1);

    scheduler.deferGlobalRefresh();
    await vi.advanceTimersByTimeAsync(59_999);
    expect(requestGlobalRefresh).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(requestGlobalRefresh).toHaveBeenCalledTimes(2);
  });

  it("schedules a custom feed when the global interval is off", async () => {
    const custom = createFeed({
      scanInterval: 2,
      lastRefreshAttemptCompletedAt: 0,
    });
    const requestDueFeeds = vi.fn().mockImplementation(async () => {
      custom.lastRefreshAttemptCompletedAt = Date.now();
    });
    const scheduler = new FeedRefreshScheduler({
      getFeeds: () => [custom],
      getGlobalIntervalMinutes: () => 0,
      getLastGlobalRefreshCompletedAt: () => 0,
      isBatchRunning: () => false,
      requestGlobalRefresh: vi.fn().mockResolvedValue(undefined),
      requestDueFeeds,
    });

    scheduler.start();
    await vi.advanceTimersByTimeAsync(0);

    expect(requestDueFeeds).toHaveBeenCalledWith([custom]);
  });

  it("does not overlap an active batch and stops cleanly", async () => {
    const feed = createFeed({
      scanInterval: 1,
      lastRefreshAttemptCompletedAt: 0,
    });
    const requestDueFeeds = vi.fn().mockResolvedValue(undefined);
    const scheduler = new FeedRefreshScheduler({
      getFeeds: () => [feed],
      getGlobalIntervalMinutes: () => 30,
      getLastGlobalRefreshCompletedAt: () => 0,
      isBatchRunning: () => true,
      requestGlobalRefresh: vi.fn().mockResolvedValue(undefined),
      requestDueFeeds,
    });

    scheduler.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(requestDueFeeds).not.toHaveBeenCalled();

    scheduler.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("polls FreshRSS on the positive global cadence without direct feeds", async () => {
    const requestGlobalRefresh = vi.fn().mockResolvedValue(undefined);
    const scheduler = new FeedRefreshScheduler({
      getFeeds: () => [],
      getGlobalIntervalMinutes: () => 5,
      getLastGlobalRefreshCompletedAt: () => 0,
      getLastFreshRssPullAttemptAt: () => 0,
      hasConnectedFreshRss: () => true,
      isBatchRunning: () => false,
      requestGlobalRefresh,
      requestDueFeeds: vi.fn().mockResolvedValue(undefined),
    });

    scheduler.start();
    await vi.advanceTimersByTimeAsync(0);

    expect(requestGlobalRefresh).toHaveBeenCalledWith([], true);
  });

  it("backs off when a FreshRSS attempt timestamp could not be persisted", async () => {
    let scheduler: FeedRefreshScheduler | undefined;
    const requestGlobalRefresh = vi.fn(async () => {
      // Model a handled pull failure that leaves the persisted attempt time at 0.
      if (requestGlobalRefresh.mock.calls.length > 1) scheduler?.stop();
    });
    scheduler = new FeedRefreshScheduler({
      getFeeds: () => [],
      getGlobalIntervalMinutes: () => 1,
      getLastGlobalRefreshCompletedAt: () => 0,
      getLastFreshRssPullAttemptAt: () => 0,
      hasConnectedFreshRss: () => true,
      isBatchRunning: () => false,
      requestGlobalRefresh,
      requestDueFeeds: vi.fn().mockResolvedValue(undefined),
    });

    scheduler.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(requestGlobalRefresh).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(59_999);
    expect(requestGlobalRefresh).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(requestGlobalRefresh).toHaveBeenCalledTimes(2);
  });

  it("keeps FreshRSS manual-only when the global interval is zero", async () => {
    const requestGlobalRefresh = vi.fn().mockResolvedValue(undefined);
    const scheduler = new FeedRefreshScheduler({
      getFeeds: () => [],
      getGlobalIntervalMinutes: () => 0,
      getLastGlobalRefreshCompletedAt: () => 0,
      getLastFreshRssPullAttemptAt: () => 0,
      hasConnectedFreshRss: () => true,
      isBatchRunning: () => false,
      requestGlobalRefresh,
      requestDueFeeds: vi.fn().mockResolvedValue(undefined),
    });

    scheduler.start();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(requestGlobalRefresh).not.toHaveBeenCalled();
  });

  it("keeps direct global refresh and FreshRSS polling on independent due times", async () => {
    const inherited = createFeed({ scanInterval: 0 });
    let lastGlobalCompletedAt = 0;
    const requestGlobalRefresh = vi.fn(
      async (_feeds: Feed[], _pollFreshRss: boolean) => {
        lastGlobalCompletedAt = Date.now();
      },
    );
    const scheduler = new FeedRefreshScheduler({
      getFeeds: () => [inherited],
      getGlobalIntervalMinutes: () => 1,
      getLastGlobalRefreshCompletedAt: () => lastGlobalCompletedAt,
      getLastFreshRssPullAttemptAt: () => 500,
      hasConnectedFreshRss: () => true,
      isBatchRunning: () => false,
      requestGlobalRefresh,
      requestDueFeeds: vi.fn().mockResolvedValue(undefined),
    });

    scheduler.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(requestGlobalRefresh).toHaveBeenNthCalledWith(1, [inherited], false);

    await vi.advanceTimersByTimeAsync(59_500);
    expect(requestGlobalRefresh).toHaveBeenNthCalledWith(2, [], true);
  });

  it("refreshes due custom feeds alongside a FreshRSS-only poll", async () => {
    const custom = createFeed({ scanInterval: 1 });
    const requestGlobalRefresh = vi.fn(
      async (feeds: Feed[], _pollFreshRss: boolean) => {
        for (const feed of feeds) {
          feed.lastRefreshAttemptCompletedAt = Date.now();
        }
      },
    );
    const requestDueFeeds = vi.fn().mockResolvedValue(undefined);
    const scheduler = new FeedRefreshScheduler({
      getFeeds: () => [custom],
      getGlobalIntervalMinutes: () => 5,
      getLastGlobalRefreshCompletedAt: () => 0,
      getLastFreshRssPullAttemptAt: () => 0,
      hasConnectedFreshRss: () => true,
      isBatchRunning: () => false,
      requestGlobalRefresh,
      requestDueFeeds,
    });

    scheduler.start();
    await vi.advanceTimersByTimeAsync(0);

    expect(requestGlobalRefresh).toHaveBeenCalledWith([custom], true);
    expect(requestDueFeeds).not.toHaveBeenCalled();
  });
});
