import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderFeedView } from "../../../../../src/components/article-list/views/feed-view";
import { baseViewContext, baseViewDeps, makeArticle } from "./test-helpers";

const PENDING = "rss-dashboard-feed-image-pending";

describe("feed-view image height (#2390)", () => {
  let scroller: HTMLElement;
  let list: HTMLElement;

  beforeEach(() => {
    scroller = createDiv({ cls: "rss-dashboard-articles" });
    document.body.appendChild(scroller);
    list = scroller.createDiv({ cls: "rss-dashboard-articles-list" });
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  function renderImage(coverImage: string): {
    region: HTMLElement;
    image: HTMLImageElement;
  } {
    list.empty();
    renderFeedView(
      list,
      [makeArticle({ coverImage })],
      baseViewContext(),
      baseViewDeps(),
    );
    const region = list.querySelector<HTMLElement>(
      ".rss-dashboard-feed-preview-region",
    );
    const image = list.querySelector<HTMLImageElement>(
      ".rss-dashboard-feed-hero-image",
    );
    if (!region || !image) throw new Error("The image area is missing");
    return { region, image };
  }

  function finishLoading(
    image: HTMLImageElement,
    width: number,
    height: number,
  ): void {
    Object.defineProperty(image, "naturalWidth", { value: width });
    Object.defineProperty(image, "naturalHeight", { value: height });
    image.dispatchEvent(new Event("load"));
  }

  it("reserves a height until the image has loaded, then fits the image", () => {
    const { region, image } = renderImage("https://example.com/fits.jpg");
    expect(region.classList.contains(PENDING)).toBe(true);

    finishLoading(image, 1000, 500);

    expect(region.classList.contains(PENDING)).toBe(false);
  });

  it("reserves the size it already knows when the list is drawn again", () => {
    const url = "https://example.com/again.jpg";
    const first = renderImage(url);
    expect(
      first.region.style.getPropertyValue("--rss-dashboard-feed-image-ratio"),
    ).toBe("");
    finishLoading(first.image, 800, 1400);

    const { region } = renderImage(url);

    expect(
      region.style.getPropertyValue("--rss-dashboard-feed-image-ratio"),
    ).toBe("800 / 1400");
    expect(
      region.style.getPropertyValue("--rss-dashboard-feed-image-height"),
    ).toBe("1400px");
  });

  it("keeps the reserved height when the image starts above the visible list", () => {
    const { region, image } = renderImage("https://example.com/above.jpg");
    // The list itself scrolls away with its items; only its parent stays put.
    vi.spyOn(scroller, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 160, 300, 600),
    );
    vi.spyOn(list, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, -900, 300, 5000),
    );
    vi.spyOn(region, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, -200, 300, 170),
    );

    finishLoading(image, 1000, 1000);

    expect(region.classList.contains(PENDING)).toBe(true);
  });
});
