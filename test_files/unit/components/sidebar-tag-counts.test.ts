import { describe, it, expect } from "vitest";
import { renderTagRowCount } from "../../../src/components/sidebar-tag-count";
import { STARRED_FILTER } from "../../../src/utils/starred-filter";
import { countTagRows } from "../../../src/utils/tag-row-counts";
import type { FeedItem } from "../../../src/types/types";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

installObsidianDomPolyfills();

const item = (title: string, starred: boolean, read = false) =>
  ({
    title,
    starred,
    read,
    tags: [{ name: "Tech", color: "#3498db" }],
  }) as unknown as FeedItem;

describe("tag row counts", () => {
  it("separates what rules hide from what the other filters leave out", () => {
    const counts = countTagRows(
      [
        item("kept", true),
        item("spam", true),
        item("spam read", true, true),
        item("plain", false),
      ],
      (article) => !article.read,
      (article) => !article.title.startsWith("spam"),
    );

    expect(counts.get(STARRED_FILTER)).toEqual({ shown: 1, hidden: 1 });
    expect(counts.get("Tech")).toEqual({ shown: 2, hidden: 1 });
  });

  it("shows the hidden number and says it, only when rules hide something", () => {
    const row = activeDocument.createElement("div");

    renderTagRowCount(row, { shown: 14, hidden: 3 });
    renderTagRowCount(row, { shown: 5, hidden: 0 });

    const [hidden, plain] = Array.from(row.children);
    expect(hidden.textContent).toBe("143");
    expect(hidden.getAttribute("aria-label")).toBe(
      "14 results, 3 hidden by rules",
    );
    expect(plain.textContent).toBe("5");
    expect(plain.hasAttribute("aria-label")).toBe(false);
  });
});
