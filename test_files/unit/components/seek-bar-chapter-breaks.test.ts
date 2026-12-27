import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SeekBarChapterBreaks,
  chapterBreakMask,
  chapterBreakPositions,
} from "../../../src/components/seek-bar-chapter-breaks";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

describe("chapter breaks in the seek bar", () => {
  it("cuts the bar at each chapter except a first one at 0:00", () => {
    expect(chapterBreakPositions([0, 25, 50], 100, 200)).toEqual([50, 100]);
  });

  it("draws only the first of several breaks less than 6px apart", () => {
    expect(chapterBreakPositions([10, 12, 13, 14], 100, 200)).toEqual([20, 26]);
  });

  it("leaves no sliver at either end of the bar", () => {
    expect(chapterBreakPositions([2, 50, 98], 100, 200)).toEqual([100]);
  });

  it("lands on whole window pixels when the bar does not", () => {
    const [position] = chapterBreakPositions([33], 100, 200, 10.4);
    expect(position + 10.4).toBeCloseTo(76);
  });

  it("draws nothing while the length or the width is unknown", () => {
    expect(chapterBreakPositions([10], 0, 200)).toEqual([]);
    expect(chapterBreakPositions([10], Number.NaN, 200)).toEqual([]);
    expect(chapterBreakPositions([10], 100, 0)).toEqual([]);
    expect(chapterBreakMask([])).toBe("none");
  });

  it("makes each break 2px wide", () => {
    expect(chapterBreakMask([50])).toBe(
      "linear-gradient(90deg, #000 49px, transparent 49px, transparent 51px, #000 51px)",
    );
  });
});

describe("SeekBarChapterBreaks", () => {
  let resize: () => void;
  const disconnect = vi.fn();

  beforeEach(() => {
    installObsidianDomPolyfills();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          resize = callback;
        }
        observe(): void {}
        disconnect = disconnect;
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    document.body.empty();
  });

  it("moves the breaks when the bar changes width, and removes them on clear", () => {
    const track = document.body.createDiv();
    let width = 200;
    vi.spyOn(track, "getBoundingClientRect").mockImplementation(
      () => ({ left: 0, width }) as DOMRect,
    );
    const mask = () => track.style.getPropertyValue("--seek-bar-chapter-mask");
    const breaks = new SeekBarChapterBreaks(track);

    breaks.setChapters([0, 50], 100);
    expect(mask()).toBe(chapterBreakMask([100]));

    width = 400;
    resize();
    expect(mask()).toBe(chapterBreakMask([200]));

    breaks.clear();
    expect(mask()).toBe("");
    expect(disconnect).toHaveBeenCalledOnce();
  });
});
