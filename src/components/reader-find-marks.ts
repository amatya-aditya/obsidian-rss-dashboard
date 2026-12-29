// The names `src/styles/reader-find-bar.css` colors.
const ALL_MATCHES = "rss-reader-find";
const CURRENT_MATCH = "rss-reader-find-current";
const BOX = "rss-reader-find-box";

type HighlightWindow = Window & {
  CSS?: { highlights?: HighlightRegistry };
  Highlight?: new () => Highlight;
};

/** Whether `node` is a box drawn here, not a part of the article. */
export function isFindBox(node: Node): boolean {
  return (
    node.nodeType === node.ELEMENT_NODE &&
    (node as HTMLElement).classList.contains(BOX)
  );
}

/**
 * Colors the matches of one find bar without changing the article's elements.
 * The highlights belong to the window, so two open Readers share them and each
 * adds and removes only its own ranges. Where the browser has no CSS Custom
 * Highlight API (iOS before 17.2), a box marks the current match instead.
 */
export class ReaderFindMarks {
  private ranges: Range[] = [];
  private current: Range | null = null;
  private boxes: HTMLElement[] = [];

  constructor(private readonly content: HTMLElement) {}

  showAll(ranges: Range[]): void {
    this.clear();
    this.ranges = ranges;
    const highlight = this.highlight(ALL_MATCHES);
    for (const range of ranges) highlight?.add(range);
  }

  showCurrent(range: Range): void {
    const highlight = this.highlight(CURRENT_MATCH);
    if (highlight) {
      if (this.current) highlight.delete(this.current);
      // Shown above the color that every match has.
      highlight.priority = 1;
      highlight.add(range);
    } else {
      this.drawBoxes(range);
    }
    this.current = range;
  }

  clear(): void {
    const all = this.highlight(ALL_MATCHES);
    for (const range of this.ranges) all?.delete(range);
    if (this.current) this.highlight(CURRENT_MATCH)?.delete(this.current);
    this.ranges = [];
    this.current = null;
    this.removeBoxes();
  }

  private highlight(name: string): Highlight | null {
    const win = this.content.ownerDocument
      .defaultView as HighlightWindow | null;
    const registry = win?.CSS?.highlights;
    if (!registry || !win?.Highlight) return null;
    let highlight = registry.get(name);
    if (!highlight) {
      highlight = new win.Highlight();
      registry.set(name, highlight);
    }
    return highlight;
  }

  private drawBoxes(range: Range): void {
    this.removeBoxes();
    this.content.addClass("has-find-boxes");
    const origin = this.content.getBoundingClientRect();
    this.boxes = Array.from(range.getClientRects(), (rect) => {
      const box = this.content.createDiv({
        cls: BOX,
        attr: { "aria-hidden": "true" },
      });
      box.setCssProps({
        "--rss-find-left": `${rect.left - origin.left - this.content.clientLeft + this.content.scrollLeft}px`,
        "--rss-find-top": `${rect.top - origin.top - this.content.clientTop + this.content.scrollTop}px`,
        "--rss-find-width": `${rect.width}px`,
        "--rss-find-height": `${rect.height}px`,
      });
      return box;
    });
  }

  private removeBoxes(): void {
    const boxes = this.boxes;
    this.boxes = [];
    for (const box of boxes) box.remove();
    this.content.removeClass("has-find-boxes");
  }
}
