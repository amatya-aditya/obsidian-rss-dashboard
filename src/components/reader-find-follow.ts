/** What a reader does to move through the article without the find bar. */
const MOVE_EVENTS = ["wheel", "touchmove", "pointerdown", "keydown"] as const;

/**
 * Shows the current match again when the article's layout changes after a
 * search: the on-screen keyboard takes part of the screen, or an image above
 * the match loads. Stops as soon as the reader scrolls, until the next search.
 */
export class ReaderFindFollow {
  private readonly observer: ResizeObserver | null;
  private isFollowing = false;

  constructor(
    private readonly content: HTMLElement,
    showMatch: () => void,
  ) {
    const Observer = content.ownerDocument.defaultView?.ResizeObserver;
    this.observer = Observer
      ? new Observer(() => {
          if (this.isFollowing) showMatch();
        })
      : null;
    for (const type of MOVE_EVENTS) {
      content.addEventListener(type, this.stop, { passive: true });
    }
  }

  start(): void {
    this.isFollowing = true;
  }

  /** Watches the scroll area and the blocks that are in it now. */
  watch(): void {
    this.observer?.disconnect();
    this.observer?.observe(this.content);
    for (const block of Array.from(this.content.children)) {
      this.observer?.observe(block);
    }
  }

  destroy(): void {
    this.stop();
    this.observer?.disconnect();
    for (const type of MOVE_EVENTS) {
      this.content.removeEventListener(type, this.stop);
    }
  }

  private readonly stop = (): void => {
    this.isFollowing = false;
  };
}
