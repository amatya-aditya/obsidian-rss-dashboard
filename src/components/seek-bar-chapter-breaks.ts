/**
 * Chapter breaks in a player's seek bar (#2319).
 *
 * A break is a real hole in the track, cut with a CSS mask, so whatever is
 * behind the player shows through it in every podcast theme. The breaks are
 * only drawn here: `SeekBarMarkerLayer` still owns the buttons that seek.
 */

/** Width of one break. */
const BREAK_WIDTH_PX = 2;
/** Below this distance only the first of two breaks is drawn. */
const MIN_BREAK_DISTANCE_PX = 6;

/**
 * Where to cut a track of `width` pixels, as distances from its left edge.
 *
 * The two ends of the bar count as breaks, so the start of the first chapter
 * and a sliver at either end are left out. `left` is the track's own position
 * in the window: a break lands on whole pixels there, which keeps it sharp.
 */
export function chapterBreakPositions(
  starts: readonly number[],
  duration: number,
  width: number,
  left = 0,
): number[] {
  if (!(duration > 0) || !(width > 0)) return [];
  const positions: number[] = [];
  let previous = 0;
  for (const start of starts) {
    const position = Math.round(left + (start / duration) * width) - left;
    if (position - previous < MIN_BREAK_DISTANCE_PX) continue;
    if (width - position < MIN_BREAK_DISTANCE_PX) break;
    positions.push(position);
    previous = position;
  }
  return positions;
}

/** The mask that cuts the breaks, or "none" for a whole bar. */
export function chapterBreakMask(positions: readonly number[]): string {
  if (positions.length === 0) return "none";
  const half = BREAK_WIDTH_PX / 2;
  const stops = positions.map((position) => {
    const from = `${position - half}px`;
    const to = `${position + half}px`;
    return `#000 ${from}, transparent ${from}, transparent ${to}, #000 ${to}`;
  });
  return `linear-gradient(90deg, ${stops.join(", ")})`;
}

/** Keeps the breaks of one track in place while its width changes. */
export class SeekBarChapterBreaks {
  private readonly track: HTMLElement;
  private starts: readonly number[] = [];
  private duration = 0;
  private resizeObserver: ResizeObserver | null = null;

  constructor(track: HTMLElement) {
    this.track = track;
  }

  setChapters(starts: readonly number[], duration: number): void {
    this.starts = starts;
    this.duration = duration;
    this.draw();
    if (this.resizeObserver) return;
    const ownerWindow = this.track.ownerDocument.defaultView;
    if (!ownerWindow?.ResizeObserver) return;
    this.resizeObserver = new ownerWindow.ResizeObserver(() => this.draw());
    this.resizeObserver.observe(this.track);
  }

  clear(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.track.style.removeProperty("--seek-bar-chapter-mask");
  }

  private draw(): void {
    const { left, width } = this.track.getBoundingClientRect();
    this.track.style.setProperty(
      "--seek-bar-chapter-mask",
      chapterBreakMask(
        chapterBreakPositions(this.starts, this.duration, width, left),
      ),
    );
  }
}
