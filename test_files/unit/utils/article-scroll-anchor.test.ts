import { afterEach, describe, expect, it } from "vitest";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import {
  captureArticleScrollAnchor,
  restoreArticleScrollAnchor,
} from "../../../src/utils/article-scroll-anchor";

installObsidianDomPolyfills();

afterEach(() => {
  document.body.empty();
});

interface RowSpec {
  guid: string;
  feedUrl?: string;
  top: number;
  bottom: number;
  hidden?: boolean;
  collapsed?: boolean;
}

const CONTAINER_TOP = 100;
const CONTAINER_BOTTOM = 500;

function makeRect(top: number, bottom: number): DOMRect {
  return {
    top,
    bottom,
    left: 0,
    right: 0,
    width: 0,
    height: bottom - top,
    x: 0,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

/**
 * Builds the dashboard's scroll container with rows at fixed vertical positions,
 * so geometry does not depend on jsdom layout.
 */
function buildList(rows: RowSpec[]): HTMLElement {
  const container = document.body.createDiv({ cls: "rss-dashboard-articles" });
  container.getBoundingClientRect = () =>
    makeRect(CONTAINER_TOP, CONTAINER_BOTTOM);
  for (const spec of rows) {
    const parent = spec.collapsed
      ? container.createDiv({
          cls: "rss-dashboard-feed-section-cards collapsed",
        })
      : container;
    const row = parent.createDiv({ cls: "rss-dashboard-article-item" });
    row.id = `article-${spec.guid}`;
    row.dataset.feedUrl = spec.feedUrl ?? "https://feed.example/rss";
    row.getBoundingClientRect = () => makeRect(spec.top, spec.bottom);
    if (spec.hidden) row.classList.add("rss-dashboard-search-hidden");
  }
  return container;
}

const FEED = "https://feed.example/rss";
const key = (guid: string, feedUrl = FEED) => `${feedUrl}\u0000${guid}`;

describe("captureArticleScrollAnchor", () => {
  it("anchors the top-most visible row by its offset from the container top", () => {
    const container = buildList([
      { guid: "above", top: 40, bottom: 90 },
      { guid: "anchor", top: 80, bottom: 140 },
      { guid: "below", top: 150, bottom: 220 },
    ]);

    expect(captureArticleScrollAnchor(container)).toEqual({
      rowKey: key("anchor"),
      offset: -20,
      rowOrder: [key("above"), key("anchor"), key("below")],
    });
  });

  it("returns null when no row is inside the viewport", () => {
    const container = buildList([
      { guid: "above-1", top: 0, bottom: 40 },
      { guid: "above-2", top: 50, bottom: 90 },
    ]);

    expect(captureArticleScrollAnchor(container)).toBeNull();
  });

  it("ignores hidden and collapsed rows when choosing the anchor and its order", () => {
    const container = buildList([
      { guid: "search-hidden", top: 110, bottom: 150, hidden: true },
      { guid: "collapsed", top: 120, bottom: 160, collapsed: true },
      { guid: "visible", top: 170, bottom: 230 },
    ]);

    expect(captureArticleScrollAnchor(container)).toEqual({
      rowKey: key("visible"),
      offset: 70,
      rowOrder: [key("visible")],
    });
  });

  it("returns null for an empty list", () => {
    expect(captureArticleScrollAnchor(buildList([]))).toBeNull();
  });
});

describe("restoreArticleScrollAnchor", () => {
  it("puts the anchored row back at the same offset after a rebuild", () => {
    const rebuild = buildList([
      { guid: "a", top: 60, bottom: 120 },
      { guid: "b", top: 150, bottom: 210 },
      { guid: "c", top: 230, bottom: 290 },
    ]);

    restoreArticleScrollAnchor(
      rebuild,
      {
        rowKey: key("b"),
        offset: -10,
        rowOrder: [key("a"), key("b"), key("c")],
      },
      0,
    );

    // b sits 50px below the container top now; to move it to -10 the list
    // scrolls down 60px.
    expect(rebuild.scrollTop).toBe(60);
  });

  it("uses the nearest surviving row below when the anchored row was removed", () => {
    const rebuild = buildList([
      { guid: "a", top: 40, bottom: 100 },
      { guid: "c", top: 110, bottom: 170 },
    ]);

    restoreArticleScrollAnchor(
      rebuild,
      {
        rowKey: key("b"),
        offset: -10,
        rowOrder: [key("a"), key("b"), key("c")],
      },
      0,
    );

    // c is 10px below the container top, so scrolling 20px puts it at -10.
    expect(rebuild.scrollTop).toBe(20);
  });

  it("uses the nearest surviving row above when nothing below survived", () => {
    const rebuild = buildList([{ guid: "a", top: 120, bottom: 180 }]);

    restoreArticleScrollAnchor(
      rebuild,
      {
        rowKey: key("b"),
        offset: -10,
        rowOrder: [key("a"), key("b"), key("c")],
      },
      0,
    );

    expect(rebuild.scrollTop).toBe(30);
  });

  it("keeps rows with the same guid in different feeds apart", () => {
    const rebuild = buildList([
      {
        guid: "shared",
        feedUrl: "https://other.example/rss",
        top: 200,
        bottom: 260,
      },
      { guid: "kept", top: 150, bottom: 210 },
    ]);

    restoreArticleScrollAnchor(
      rebuild,
      {
        rowKey: key("shared", "https://feed.example/rss"),
        offset: 0,
        rowOrder: [
          key("shared", "https://feed.example/rss"),
          key("kept"),
          key("shared", "https://other.example/rss"),
        ],
      },
      0,
    );

    // The anchored article is gone; the next old row (`kept`) is the survivor,
    // not the same-guid article from the other feed.
    expect(rebuild.scrollTop).toBe(50);
  });

  it("falls back to the pixel position when no old row survived", () => {
    const rebuild = buildList([
      { guid: "new-1", top: 50, bottom: 110 },
      { guid: "new-2", top: 130, bottom: 190 },
    ]);

    restoreArticleScrollAnchor(
      rebuild,
      { rowKey: key("gone"), offset: 0, rowOrder: [key("gone")] },
      320,
    );

    expect(rebuild.scrollTop).toBe(320);
  });

  it("falls back to the pixel position without an anchor", () => {
    const rebuild = buildList([{ guid: "new", top: 50, bottom: 110 }]);

    restoreArticleScrollAnchor(rebuild, null, 320);

    expect(rebuild.scrollTop).toBe(320);
  });

  it("never scrolls above the top of the list", () => {
    const rebuild = buildList([{ guid: "b", top: 50, bottom: 110 }]);

    restoreArticleScrollAnchor(
      rebuild,
      {
        rowKey: key("b"),
        offset: 0,
        rowOrder: [key("b")],
      },
      0,
    );

    // b is 50px above where the anchor wants it, which would be -50.
    expect(rebuild.scrollTop).toBe(0);
  });
});
