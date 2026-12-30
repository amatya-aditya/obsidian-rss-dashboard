import type { Command } from "obsidian";

export interface RunningArticleLoad {
  /** Resolves once the settings are in memory, with the articles still loading. */
  settingsRead: Promise<void>;
  /** Resolves once the load has ended, also when it failed. */
  ended: Promise<void>;
  hasEnded: () => boolean;
}

/**
 * The startup load of the articles, which runs behind Obsidian's own start
 * (#2093). Anything that needs a complete feed list waits here, so nothing
 * draws, refreshes or changes articles that are still being read. Only the
 * first load goes through it; a later reload keeps the articles in memory.
 */
export class ArticleLoad {
  private loading = false;
  private abandoned = false;
  private waiting: (() => void)[] = [];

  public get isLoading(): boolean {
    return this.loading;
  }

  /** The plugin was turned off, or Obsidian closed, before the load ended. */
  public get isAbandoned(): boolean {
    return this.abandoned;
  }

  /** `load` calls its argument as soon as the settings can be used. */
  public start(
    load: (onSettingsRead: () => void) => Promise<void>,
  ): RunningArticleLoad {
    this.loading = true;
    let hasEnded = false;
    let hasReadSettings = false;
    let onSettingsRead: () => void = () => {};
    const read = new Promise<void>((resolve) => {
      onSettingsRead = () => {
        hasReadSettings = true;
        resolve();
      };
    });
    const run = load(onSettingsRead).finally(() => {
      hasEnded = true;
    });
    return {
      // A load that fails before it has settings fails the start, as a load
      // that Obsidian waits for would.
      settingsRead: Promise.race([read, run]),
      ended: run.catch((error: unknown) => {
        if (!hasReadSettings) return;
        console.error("[RSS Dashboard] Loading articles failed:", error);
      }),
      hasEnded: () => hasEnded,
    };
  }

  /** Runs what waited, in the order it came. */
  public finish(): void {
    if (this.abandoned) return;
    this.loading = false;
    const waiting = this.waiting;
    this.waiting = [];
    for (const action of waiting) {
      try {
        action();
      } catch (error) {
        console.error("[RSS Dashboard] Action after the load failed:", error);
      }
    }
  }

  /** Drops what waits: an unloaded plugin must not act on its own any more. */
  public abandon(): void {
    if (!this.loading) return;
    this.abandoned = true;
    this.waiting = [];
  }

  /** Runs `action` now, or once the articles are loaded. */
  public whenLoaded(action: () => void): void {
    if (this.loading) this.waiting.push(action);
    else action();
  }

  /** Resolves once the articles are loaded; never after an unload. */
  public untilLoaded(): Promise<void> {
    return new Promise((resolve) => this.whenLoaded(resolve));
  }

  /**
   * A command that waits for the articles. One that first checks whether it
   * applies is unavailable until then, because the check needs them too.
   */
  public guardCommand(command: Command): Command {
    const { callback, checkCallback, editorCheckCallback } = command;
    const guarded: Command = { ...command };
    if (callback) {
      guarded.callback = () => this.whenLoaded(() => void callback());
    }
    if (checkCallback) {
      guarded.checkCallback = (checking) =>
        this.loading ? false : checkCallback(checking);
    }
    if (editorCheckCallback) {
      guarded.editorCheckCallback = (checking, editor, context) =>
        this.loading ? false : editorCheckCallback(checking, editor, context);
    }
    return guarded;
  }
}
