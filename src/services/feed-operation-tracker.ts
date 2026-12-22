import { Notice, type App } from "obsidian";
import type { FeedRefreshState } from "../types/types";

/** Shown when an import refuses a feed operation the user asked for. */
export const IMPORT_RUNNING_NOTICE =
  "Feeds can't update while an import is running.";

/** Refresh status redraws during a refresh batch run at most this often. */
export const FEED_REFRESH_RENDER_THROTTLE_MS = 250;

export interface CancellableTimeout {
  promise: Promise<"timeout" | "cancelled">;
  cancel: () => void;
}

export interface TrackedOperation {
  signal: AbortSignal;
  release: () => void;
}

export interface FeedOperationTrackerOptions {
  /**
   * The plugin's `activeRefreshState`. The tracker changes this same map in
   * place and never replaces it, so views reading the plugin field see it.
   */
  activeRefreshState: Map<string, FeedRefreshState>;
  /** Redraws the sidebar and filter status bar of open dashboards. */
  renderStatus: () => Promise<void>;
  /** Redraws only the sidebar of open dashboards. */
  renderSidebar: () => Promise<void>;
  /**
   * Applies per-feed status changes to open sidebars in place, without the
   * rebuild that would interrupt a scroll through them.
   */
  renderSidebarStatus: () => Promise<void>;
  /** Called when the user stops an operation, before its signal aborts. */
  onCancelled: () => void;
}

/**
 * Tracks global feed-operation progress and status, independently cancellable
 * refresh work, and the coalesced sidebar redraws that report it.
 */
export class FeedOperationTracker {
  private isMultiFeedRefreshRunning = false;
  private isGlobalRefreshCancelled = false;
  private globalRefreshAbortController: AbortController | null = null;
  private activeOperationAbortController: AbortController | null = null;
  private readonly activeOperationControllers = new Set<AbortController>();
  private globalRefreshTotal = 0;
  private globalRefreshCompleted = 0;
  private refreshStatusRenderTimeoutId: number | null = null;
  private isCommitting = false;
  private pauseCount = 0;
  private idleWaiters: (() => void)[] = [];
  private disposed = false;

  constructor(
    private readonly app: App,
    private readonly options: FeedOperationTrackerOptions,
  ) {}

  public get isRunning(): boolean {
    return this.isMultiFeedRefreshRunning;
  }

  public get isCancellable(): boolean {
    return (
      this.isMultiFeedRefreshRunning &&
      this.globalRefreshAbortController !== null &&
      !this.disposed
    );
  }

  public get isCancelled(): boolean {
    return this.isGlobalRefreshCancelled;
  }

  public get isDisposed(): boolean {
    return this.disposed;
  }

  /** Whether an import holds off the operations this tracker knows about. */
  public get isPaused(): boolean {
    return this.pauseCount > 0;
  }

  public get progress(): { completed: number; total: number } {
    return {
      completed: this.globalRefreshCompleted,
      total: this.globalRefreshTotal,
    };
  }

  public begin(total: number): AbortSignal | null {
    if (this.disposed) return null;
    if (this.isPaused) {
      new Notice(IMPORT_RUNNING_NOTICE);
      return null;
    }
    if (this.isMultiFeedRefreshRunning) {
      new Notice("A feed operation is already in progress.");
      return null;
    }

    this.isMultiFeedRefreshRunning = true;
    this.globalRefreshAbortController = new AbortController();
    this.activeOperationAbortController = this.globalRefreshAbortController;
    this.activeOperationControllers.add(this.globalRefreshAbortController);
    this.isGlobalRefreshCancelled = false;
    this.globalRefreshTotal = total;
    this.globalRefreshCompleted = 0;
    void this.renderStatus();
    return this.globalRefreshAbortController.signal;
  }

  /**
   * Ends the operation whose `begin` or `startBatch` signal is `owner`. One
   * that outlived its lock, such as a refresh running through a factory reset,
   * leaves the operation that holds the lock now alone.
   */
  public async end(owner: AbortSignal): Promise<void> {
    for (const controller of this.activeOperationControllers) {
      if (controller.signal === owner) {
        this.activeOperationControllers.delete(controller);
      }
    }
    if (this.activeOperationAbortController?.signal === owner) {
      this.releaseLock();
    }
    this.resolveIdleWaiters();
    if (!this.disposed) await this.options.renderStatus();
  }

  private releaseLock(): void {
    this.options.activeRefreshState.clear();
    this.isMultiFeedRefreshRunning = false;
    this.globalRefreshAbortController = null;
    this.activeOperationAbortController = null;
    this.isGlobalRefreshCancelled = this.disposed;
    this.isCommitting = false;
    this.globalRefreshTotal = 0;
    this.globalRefreshCompleted = 0;
  }

  /**
   * Stops the running feed operations and refuses new ones until `resume`
   * runs. `idle` resolves once the stopped ones have finished, including their
   * own save; one that is already committing its result is left to complete.
   */
  public pause(): { idle: Promise<void>; resume: () => void } {
    this.pauseCount += 1;
    if (!this.isCommitting) {
      if (this.isCancellable) this.cancel();
      else if (this.isMultiFeedRefreshRunning) {
        this.isGlobalRefreshCancelled = true;
      }
    }
    for (const controller of this.activeOperationControllers) {
      if (
        this.isCommitting &&
        controller === this.activeOperationAbortController
      ) {
        continue;
      }
      controller.abort();
    }
    const idle = new Promise<void>((resolve) => {
      this.idleWaiters.push(resolve);
    });
    this.resolveIdleWaiters();
    let resumed = false;
    return {
      idle,
      resume: () => {
        if (resumed) return;
        resumed = true;
        this.pauseCount -= 1;
      },
    };
  }

  private resolveIdleWaiters(): void {
    if (this.activeOperationControllers.size > 0) return;
    for (const resolve of this.idleWaiters.splice(0)) resolve();
  }

  public cancel(): void {
    if (this.disposed || !this.isCancellable) return;
    this.isGlobalRefreshCancelled = true;
    this.options.onCancelled();
    this.globalRefreshAbortController?.abort();
    new Notice("Refresh stopped.");
  }

  /** Keeps the shared operation lock but prevents cancellation during commit. */
  public disableCancellation(): void {
    if (this.disposed || !this.globalRefreshAbortController) return;
    this.globalRefreshAbortController = null;
    this.isCommitting = true;
    void this.renderStatus();
  }

  public updateProgress(completed: number, total: number): void {
    if (this.disposed) return;
    this.globalRefreshCompleted = completed;
    this.globalRefreshTotal = total;
    void this.renderStatus();
  }

  /**
   * Takes the lock for a refresh batch and clears the feed statuses, without
   * the busy check, notice or redraw that `begin` has. Only a cancellable
   * batch resets the progress. Returns nothing while an import holds feeds.
   */
  public startBatch(
    total: number,
    isCancellableIntent: boolean,
  ): AbortSignal | undefined {
    if (this.disposed || this.isPaused) return undefined;
    this.isMultiFeedRefreshRunning = true;
    this.options.activeRefreshState.clear();
    const controller = new AbortController();
    this.activeOperationAbortController = controller;
    this.activeOperationControllers.add(controller);
    this.globalRefreshAbortController = isCancellableIntent ? controller : null;
    this.isGlobalRefreshCancelled = false;
    if (isCancellableIntent) {
      this.globalRefreshTotal = total;
      this.globalRefreshCompleted = 0;
    }
    return controller.signal;
  }

  /**
   * Fetches with `fetch`, then applies the result with `apply`, as one tracked
   * operation. Returns false, without applying, when unload or an import
   * stopped it first: the result would land on feeds it was not fetched for.
   */
  public async runFetch<T>(
    fetch: (signal: AbortSignal) => Promise<T>,
    apply: (result: T) => Promise<void>,
  ): Promise<boolean> {
    const { signal, release } = this.trackOperation();
    let onAbort = (): void => {};
    try {
      if (signal.aborted) return false;
      const stopped = new Promise<null>((resolve) => {
        onAbort = () => resolve(null);
        signal.addEventListener("abort", onAbort, { once: true });
      });
      // Obsidian's requests cannot be aborted, so a stopped one is abandoned.
      const outcome = await Promise.race([
        fetch(signal).then((result) => ({ result })),
        stopped,
      ]);
      if (outcome === null || signal.aborted) return false;
      await apply(outcome.result);
      return true;
    } finally {
      signal.removeEventListener("abort", onAbort);
      release();
    }
  }

  /**
   * Tracks independent work, without taking the global-operation lock, so
   * unload or an import can abort it. While either is under way the signal is
   * already aborted.
   */
  public trackOperation(): TrackedOperation {
    const controller = new AbortController();
    if (this.disposed || this.isPaused) {
      controller.abort();
    } else {
      this.activeOperationControllers.add(controller);
    }

    let released = false;
    return {
      signal: controller.signal,
      release: () => {
        if (released) return;
        released = true;
        this.activeOperationControllers.delete(controller);
        this.resolveIdleWaiters();
      },
    };
  }

  /** Clears the feed statuses and releases the lock, and nothing else. */
  public markIdle(): void {
    this.options.activeRefreshState.clear();
    this.isMultiFeedRefreshRunning = false;
  }

  public recordSettled(): void {
    this.globalRefreshCompleted += 1;
  }

  public setFeedStatus(feedUrl: string, state: FeedRefreshState): void {
    if (this.disposed) return;
    this.options.activeRefreshState.set(feedUrl, state);
  }

  public clearFeedStatus(feedUrl: string): void {
    this.options.activeRefreshState.delete(feedUrl);
  }

  public get activeFeedCount(): number {
    return this.options.activeRefreshState.size;
  }

  public renderStatus(): Promise<void> {
    return this.disposed ? Promise.resolve() : this.options.renderStatus();
  }

  /**
   * Coalesces in-place sidebar status updates. A flush, sent when the last
   * feed settles, redraws the sidebar fully so structural changes appear.
   */
  public scheduleSidebarRender(flush = false): void {
    if (this.disposed) return;
    if (flush) {
      if (this.refreshStatusRenderTimeoutId !== null) {
        window.clearTimeout(this.refreshStatusRenderTimeoutId);
        this.refreshStatusRenderTimeoutId = null;
      }
      void this.options.renderSidebar();
      return;
    }

    if (this.refreshStatusRenderTimeoutId !== null) return;

    this.refreshStatusRenderTimeoutId = window.setTimeout(() => {
      this.refreshStatusRenderTimeoutId = null;
      void this.options.renderSidebarStatus();
    }, FEED_REFRESH_RENDER_THROTTLE_MS);
  }

  public createSoftTimeout(
    delayMs: number,
    signal?: AbortSignal,
  ): CancellableTimeout {
    let timeoutId: number | null = null;
    let abortHandler: (() => void) | null = null;
    let finish: (result: "timeout" | "cancelled") => void = () => {};
    const promise = new Promise<"timeout" | "cancelled">((resolve) => {
      finish = (result) => {
        if (timeoutId !== null) window.clearTimeout(timeoutId);
        timeoutId = null;
        if (abortHandler && signal) {
          signal.removeEventListener("abort", abortHandler);
          abortHandler = null;
        }
        resolve(result);
      };
      if (signal?.aborted) {
        finish("cancelled");
        return;
      }
      if (delayMs > 0) {
        timeoutId = window.setTimeout(() => finish("timeout"), delayMs);
      }
      if (signal) {
        abortHandler = () => finish("cancelled");
        signal.addEventListener("abort", abortHandler, { once: true });
      }
    });
    return {
      promise,
      cancel: () => finish("cancelled"),
    };
  }

  public dispose(): void {
    this.disposed = true;
    this.isGlobalRefreshCancelled = true;
    for (const controller of this.activeOperationControllers)
      controller.abort();
    this.activeOperationControllers.clear();
    this.resolveIdleWaiters();
    if (this.refreshStatusRenderTimeoutId !== null) {
      window.clearTimeout(this.refreshStatusRenderTimeoutId);
      this.refreshStatusRenderTimeoutId = null;
    }
  }
}
