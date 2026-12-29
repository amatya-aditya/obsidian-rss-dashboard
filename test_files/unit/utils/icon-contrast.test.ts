// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as obsidian from "obsidian";
import {
  improveIconContrast,
  isDarkSeeThrough,
  NEEDS_TILE_CLASS,
  resetIconContrastCache,
} from "../../../src/utils/icon-contrast";

/** `count` pixels of one color. */
function pixels(count: number, rgba: number[]): number[] {
  return Array.from({ length: count }, () => rgba).flat();
}

const BLACK = [0, 0, 0, 255];
const WHITE = [255, 255, 255, 255];
const CLEAR = [0, 0, 0, 0];

describe("isDarkSeeThrough", () => {
  const check = (data: number[]) =>
    isDarkSeeThrough(new Uint8ClampedArray(data));

  it("is true for a black shape on a transparent background", () => {
    expect(check([...pixels(3, BLACK), ...pixels(7, CLEAR)])).toBe(true);
  });

  it("is false for a dark icon with its own background", () => {
    expect(check([...pixels(8, BLACK), ...pixels(2, WHITE)])).toBe(false);
  });

  it("is false for a light shape on a transparent background", () => {
    expect(check([...pixels(3, WHITE), ...pixels(7, CLEAR)])).toBe(false);
  });

  it("is false for an empty image", () => {
    expect(check(pixels(4, CLEAR))).toBe(false);
  });
});

describe("improveIconContrast", () => {
  const SRC = "https://example.com/logo.png";
  const SQUARE = "https://example.com/square.png";
  let data: number[];

  function image(width: number, height: number): HTMLImageElement {
    const img = document.body.createEl("img", { attr: { src: SRC } });
    Object.defineProperty(img, "naturalWidth", { value: width });
    Object.defineProperty(img, "naturalHeight", { value: height });
    return img;
  }

  beforeEach(() => {
    resetIconContrastCache();
    data = [...pixels(3, BLACK), ...pixels(7, CLEAR)];
    document.body.className = "theme-dark";
    vi.spyOn(obsidian, "requestUrl").mockResolvedValue({
      arrayBuffer: new ArrayBuffer(1),
    } as never);
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn().mockResolvedValue({ width: 32, height: 32, close: vi.fn() }),
    );
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      drawImage: vi.fn(),
      getImageData: () => ({ data: new Uint8ClampedArray(data) }),
    } as never);
  });

  afterEach(() => {
    document.body.innerHTML = "";
    document.body.className = "";
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("marks a dark see-through icon", async () => {
    const img = image(32, 32);
    await improveIconContrast(img, SRC, SQUARE);
    expect(img.classList.contains(NEEDS_TILE_CLASS)).toBe(true);
    expect(img.getAttribute("src")).toBe(SRC);
  });

  it("swaps a wide wordmark for the square icon on the dark theme", async () => {
    const img = image(250, 40);
    await improveIconContrast(img, SRC, SQUARE);
    expect(img.getAttribute("src")).toBe(SQUARE);
  });

  it("keeps the wordmark on the light theme", async () => {
    document.body.className = "theme-light";
    const img = image(250, 40);
    await improveIconContrast(img, SRC, SQUARE);
    expect(img.getAttribute("src")).toBe(SRC);
  });

  it("changes nothing when the download fails", async () => {
    vi.mocked(obsidian.requestUrl).mockRejectedValue(new Error("offline"));
    const img = image(250, 40);
    await improveIconContrast(img, SRC, SQUARE);
    expect(img.getAttribute("src")).toBe(SRC);
    expect(img.classList.contains(NEEDS_TILE_CLASS)).toBe(false);
  });

  it("downloads each icon once", async () => {
    await improveIconContrast(image(32, 32), SRC);
    await improveIconContrast(image(32, 32), SRC);
    expect(obsidian.requestUrl).toHaveBeenCalledTimes(1);
  });
});
