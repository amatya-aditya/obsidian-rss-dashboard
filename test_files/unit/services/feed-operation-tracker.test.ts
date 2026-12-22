import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from "vitest";
import { App } from "obsidian";
import {
  FEED_REFRESH_RENDER_THROTTLE_MS,
  FeedOperationTracker,
} from "../../../src/services/feed-operation-tracker";
import type { FeedRefreshState } from "../../../src/types/types";

/**
 * A refresh run's status ticks update open sidebars in place, so they never
 * interrupt a scroll; only the run's final flush redraws the sidebar (#1064).
 */
describe("FeedOperationTracker sidebar status redraws", () => {
  let renderSidebar: Mock<() => Promise<void>>;
  let renderSidebarStatus: Mock<() => Promise<void>>;
  let tracker: FeedOperationTracker;

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.useFakeTimers();
    renderSidebar = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
    renderSidebarStatus = vi
      .fn<() => Promise<void>>()
      .mockResolvedValue(undefined);
    tracker = new FeedOperationTracker(App.createMock(), {
      activeRefreshState: new Map<string, FeedRefreshState>(),
      renderStatus: vi.fn().mockResolvedValue(undefined),
      renderSidebar,
      renderSidebarStatus,
      onCancelled: () => {},
    });
  });

  afterEach(() => {
    tracker.dispose();
    vi.useRealTimers();
  });

  it("coalesces status ticks into one in-place update", () => {
    tracker.scheduleSidebarRender();
    tracker.scheduleSidebarRender();
    vi.advanceTimersByTime(FEED_REFRESH_RENDER_THROTTLE_MS);

    expect(renderSidebarStatus).toHaveBeenCalledTimes(1);
    expect(renderSidebar).not.toHaveBeenCalled();
  });

  it("redraws the sidebar fully when the run's last feed settles", () => {
    tracker.scheduleSidebarRender();
    tracker.scheduleSidebarRender(true);
    vi.advanceTimersByTime(FEED_REFRESH_RENDER_THROTTLE_MS);

    expect(renderSidebar).toHaveBeenCalledTimes(1);
    expect(renderSidebarStatus).not.toHaveBeenCalled();
  });
});

/**
 * A soft timeout races the arrival of the feed it guards. It must settle
 * "cancelled" for a signal that is already aborted without arming a timer, and
 * whichever side wins must release both the timer and the abort listener
 * (#1105).
 */
describe("FeedOperationTracker soft timeout", () => {
  const SOFT_TIMEOUT_MS = 5_000;
  let tracker: FeedOperationTracker;

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.useFakeTimers();
    tracker = new FeedOperationTracker(App.createMock(), {
      activeRefreshState: new Map<string, FeedRefreshState>(),
      renderStatus: vi.fn().mockResolvedValue(undefined),
      renderSidebar: vi.fn().mockResolvedValue(undefined),
      renderSidebarStatus: vi.fn().mockResolvedValue(undefined),
      onCancelled: () => {},
    });
  });

  afterEach(() => {
    tracker.dispose();
    vi.useRealTimers();
  });

  it("resolves cancelled without arming a timer when the signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();

    const soft = tracker.createSoftTimeout(SOFT_TIMEOUT_MS, controller.signal);

    expect(vi.getTimerCount()).toBe(0);
    await expect(soft.promise).resolves.toBe("cancelled");
  });

  it("resolves timeout on its own when no signal is supplied", async () => {
    const soft = tracker.createSoftTimeout(SOFT_TIMEOUT_MS);
    expect(vi.getTimerCount()).toBe(1);

    await vi.advanceTimersByTimeAsync(SOFT_TIMEOUT_MS);

    await expect(soft.promise).resolves.toBe("timeout");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("clears its timer and removes its abort listener when the work wins the race", async () => {
    const controller = new AbortController();
    const removeListener = vi.spyOn(controller.signal, "removeEventListener");
    const soft = tracker.createSoftTimeout(SOFT_TIMEOUT_MS, controller.signal);
    expect(vi.getTimerCount()).toBe(1);

    soft.cancel();

    await expect(soft.promise).resolves.toBe("cancelled");
    expect(vi.getTimerCount()).toBe(0);
    expect(removeListener).toHaveBeenCalledWith("abort", expect.any(Function));
  });

  it("clears its timer and removes its abort listener when the timeout fires", async () => {
    const controller = new AbortController();
    const removeListener = vi.spyOn(controller.signal, "removeEventListener");
    const soft = tracker.createSoftTimeout(SOFT_TIMEOUT_MS, controller.signal);

    await vi.advanceTimersByTimeAsync(SOFT_TIMEOUT_MS);

    await expect(soft.promise).resolves.toBe("timeout");
    expect(vi.getTimerCount()).toBe(0);
    expect(removeListener).toHaveBeenCalledWith("abort", expect.any(Function));
  });

  it("clears its timer and removes its abort listener when the signal aborts first", async () => {
    const controller = new AbortController();
    const removeListener = vi.spyOn(controller.signal, "removeEventListener");
    const soft = tracker.createSoftTimeout(SOFT_TIMEOUT_MS, controller.signal);

    controller.abort();

    await expect(soft.promise).resolves.toBe("cancelled");
    expect(vi.getTimerCount()).toBe(0);
    expect(removeListener).toHaveBeenCalledWith("abort", expect.any(Function));
  });
});

describe("FeedOperationTracker commit lock", () => {
  it("keeps the shared lock while disabling cancellation during persistence", async () => {
    const renderStatus = vi
      .fn<() => Promise<void>>()
      .mockResolvedValue(undefined);
    const tracker = new FeedOperationTracker(App.createMock(), {
      activeRefreshState: new Map<string, FeedRefreshState>(),
      renderStatus,
      renderSidebar: vi.fn().mockResolvedValue(undefined),
      renderSidebarStatus: vi.fn().mockResolvedValue(undefined),
      onCancelled: () => {},
    });
    const signal = tracker.begin(1)!;

    expect(signal).not.toBeNull();
    expect(tracker.isCancellable).toBe(true);
    tracker.disableCancellation();
    tracker.cancel();

    expect(tracker.isRunning).toBe(true);
    expect(tracker.isCancellable).toBe(false);
    expect(signal.aborted).toBe(false);
    await tracker.end(signal);
    expect(tracker.isRunning).toBe(false);
    tracker.dispose();
  });
});

/** An import replaces the feeds, so no feed operation may run beside it (#2127). */
describe("FeedOperationTracker pause", () => {
  let tracker: FeedOperationTracker;

  beforeEach(() => {
    vi.restoreAllMocks();
    tracker = new FeedOperationTracker(App.createMock(), {
      activeRefreshState: new Map<string, FeedRefreshState>(),
      renderStatus: vi.fn().mockResolvedValue(undefined),
      renderSidebar: vi.fn().mockResolvedValue(undefined),
      renderSidebarStatus: vi.fn().mockResolvedValue(undefined),
      onCancelled: () => {},
    });
  });

  afterEach(() => tracker.dispose());

  async function isSettled(promise: Promise<void>): Promise<boolean> {
    let settled = false;
    void promise.then(() => {
      settled = true;
    });
    await Promise.resolve();
    await Promise.resolve();
    return settled;
  }

  it("stops every running operation and waits for each to finish", async () => {
    const batch = tracker.startBatch(2, false)!;
    const single = tracker.trackOperation();

    const { idle } = tracker.pause();
    expect(batch.aborted).toBe(true);
    expect(tracker.isCancelled).toBe(true);
    expect(single.signal.aborted).toBe(true);

    await tracker.end(batch);
    expect(await isSettled(idle)).toBe(false);
    single.release();
    expect(await isSettled(idle)).toBe(true);
  });

  it("lets an operation that is committing complete", async () => {
    const signal = tracker.begin(1)!;
    tracker.disableCancellation();

    const { idle } = tracker.pause();
    expect(signal.aborted).toBe(false);
    expect(await isSettled(idle)).toBe(false);
    await tracker.end(signal);
    expect(await isSettled(idle)).toBe(true);
  });

  it("refuses new operations until every pause has resumed", () => {
    const first = tracker.pause();
    const second = tracker.pause();
    first.resume();
    first.resume();

    expect(tracker.begin(1)).toBeNull();
    expect(tracker.startBatch(1, true)).toBeUndefined();
    expect(tracker.trackOperation().signal.aborted).toBe(true);

    second.resume();
    expect(tracker.begin(1)).not.toBeNull();
  });

  it("leaves a newer operation alone when an older one ends late", async () => {
    const older = tracker.startBatch(1, true)!;
    tracker.markIdle();
    const newer = tracker.begin(1)!;

    await tracker.end(older);
    expect(tracker.isRunning).toBe(true);

    const { idle } = tracker.pause();
    expect(newer.aborted).toBe(true);
    await tracker.end(newer);
    expect(await isSettled(idle)).toBe(true);
  });

  it("drops the result of a fetch it stopped", async () => {
    const apply = vi.fn().mockResolvedValue(undefined);
    let respond = (_value: string): void => {};
    const run = tracker.runFetch(
      () =>
        new Promise<string>((resolve) => {
          respond = resolve;
        }),
      apply,
    );

    const { idle, resume } = tracker.pause();
    expect(await run).toBe(false);
    await idle;
    resume();
    respond("late");
    await Promise.resolve();
    expect(apply).not.toHaveBeenCalled();
  });

  it("waits for a fetched result that is already being applied", async () => {
    let finishApply = (): void => {};
    const applying = new Promise<void>((started) => {
      void tracker.runFetch(
        () => Promise.resolve("feed"),
        () => {
          started();
          return new Promise<void>((resolve) => {
            finishApply = resolve;
          });
        },
      );
    });
    await applying;

    const { idle } = tracker.pause();
    expect(await isSettled(idle)).toBe(false);
    finishApply();
    await idle;
  });
});
