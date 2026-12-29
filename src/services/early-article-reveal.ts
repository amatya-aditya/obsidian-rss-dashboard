import type { ArrivedArticle } from "./playback-queue-service";

/** How long a refresh of several feeds runs before the list shows what arrived. */
export const EARLY_REVEAL_DELAY_MS = 3000;
/** How often later articles are looked for after that. */
export const LATE_ARTICLES_CHECK_MS = 1000;

/** The dashboard view methods the reveal draws through. */
export interface EarlyRevealViewLike {
  refresh(): void;
  /** Offers articles that arrived after the list was drawn, without moving it. */
  offerLateArticles?: (articles: readonly ArrivedArticle[]) => void;
  /** Ends the run: redraws, unless the list still offers late articles. */
  refreshUnlessOffering?: () => void;
}

/**
 * Shows the articles of a running refresh before its slowest feed is done
 * (#2364). The list is redrawn once, 3 seconds after the start or when the
 * first article arrives after that. Everything later is offered behind a
 * button, so the list does not move under the reader.
 */
export class EarlyArticleReveal {
  private timeoutId: number | null = null;
  private shownCount = 0;
  private hasRevealed = false;
  private isStopped = false;

  constructor(
    /** The run's own list, which grows while feeds come in. */
    private readonly arrived: readonly ArrivedArticle[],
    private readonly getView: () => Promise<EarlyRevealViewLike | null>,
    private readonly signal: AbortSignal,
  ) {}

  public start(): void {
    if (this.signal.aborted) return;
    // At once, so no timer outlives a stopped run or an unloaded plugin.
    this.signal.addEventListener("abort", this.stop, { once: true });
    this.schedule(EARLY_REVEAL_DELAY_MS);
  }

  public readonly stop = (): void => {
    this.isStopped = true;
    this.signal.removeEventListener("abort", this.stop);
    if (this.timeoutId !== null) window.clearTimeout(this.timeoutId);
    this.timeoutId = null;
  };

  /** The last redraw of the run. */
  public finish(view: EarlyRevealViewLike): void {
    this.stop();
    if (!this.hasRevealed || !view.refreshUnlessOffering) {
      view.refresh();
      return;
    }
    this.offerNew(view);
    view.refreshUnlessOffering();
  }

  private schedule(delayMs: number): void {
    this.timeoutId = window.setTimeout(() => {
      this.timeoutId = null;
      void this.check();
    }, delayMs);
  }

  private async check(): Promise<void> {
    if (this.arrived.length > this.shownCount) {
      const view = await this.getView();
      if (this.isStopped) return;
      if (view) this.show(view);
    }
    if (this.isStopped) return;
    this.schedule(LATE_ARTICLES_CHECK_MS);
  }

  private show(view: EarlyRevealViewLike): void {
    if (this.hasRevealed) {
      this.offerNew(view);
      return;
    }
    this.hasRevealed = true;
    this.shownCount = this.arrived.length;
    view.refresh();
  }

  private offerNew(view: EarlyRevealViewLike): void {
    const late = this.arrived.slice(this.shownCount);
    this.shownCount = this.arrived.length;
    if (late.length > 0) view.offerLateArticles?.(late);
  }
}
