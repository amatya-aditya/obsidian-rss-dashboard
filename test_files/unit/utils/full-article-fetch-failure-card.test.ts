import { afterEach, describe, expect, it, vi } from "vitest";
import { renderArticleNavigation } from "../../../src/components/reader-article-navigation";
import type { FeedItem } from "../../../src/types/types";
import {
  FETCH_FAILURE_FEED_TEXT_TITLE,
  FETCH_FAILURE_NO_TEXT_TITLE,
  FETCH_FAILURE_TIMEOUT_TEXT,
  renderFetchFailureBanner,
} from "../../../src/utils/full-article-fetch-failure";

function makeItem(content: string): FeedItem {
  return {
    title: "Article",
    link: "https://example.com/article",
    content,
    fullContentFetchFailure: { reason: "timeout", at: Date.now() },
  } as FeedItem;
}

describe("the card for a page that did not load (#2360)", () => {
  afterEach(() => activeDocument.body.empty());

  it("says that the text is the feed's, and why", () => {
    const container = activeDocument.body.createDiv();
    renderFetchFailureBanner(container, makeItem("Text"), vi.fn());
    expect(container.textContent).toContain(FETCH_FAILURE_FEED_TEXT_TITLE);
    expect(container.textContent).toContain(FETCH_FAILURE_TIMEOUT_TEXT);
  });

  it("does not claim that there is text when the feed has none", () => {
    const container = activeDocument.body.createDiv();
    renderFetchFailureBanner(container, makeItem(""), vi.fn());
    expect(container.textContent).toContain(FETCH_FAILURE_NO_TEXT_TITLE);
    expect(container.textContent).not.toContain(FETCH_FAILURE_FEED_TEXT_TITLE);
  });

  it("comes before the Up next card when the fetch fails later", () => {
    const container = activeDocument.body.createDiv();
    // The Reader draws the article in a wrapper for its content version.
    const version = container.createDiv();
    renderArticleNavigation(version, {
      previous: null,
      next: makeItem("Next"),
      showImages: false,
      open: vi.fn(),
    });
    renderFetchFailureBanner(container, makeItem("Text"), vi.fn());
    expect(version.lastElementChild?.tagName).toBe("NAV");
    expect(version.childElementCount).toBe(2);
  });
});
