import { describe, expect, it } from "vitest";
import {
  describeSidebarSearchDraft,
  formatSidebarSearchCounts,
} from "../../../src/components/sidebar-search-breakdown";

/** The breakdown's lines in the order the sidebar shows them. */
function describedLines(query: string): (string | null)[] {
  const { scopeLine, expressionLine } = describeSidebarSearchDraft(query);
  return [scopeLine, expressionLine].filter((line) => line !== null);
}

describe("Sidebar Query breakdown (#2090)", () => {
  it.each(["", "   "])(
    "has nothing to describe for a blank field %j",
    (query) => {
      expect(describeSidebarSearchDraft(query)).toEqual({
        scopeLine: null,
        expressionLine: null,
        minimumLength: null,
        invalid: false,
      });
    },
  );

  it("describes how plain text matches each kind of row", () => {
    expect(describeSidebarSearchDraft("Daily news")).toEqual({
      scopeLine: null,
      expressionLine:
        "Plain text, ignoring case: feeds and folders containing every word, tags starting with “Daily news”.",
      minimumLength: null,
      invalid: false,
    });
  });

  it.each([
    [
      "feeds:daily news",
      "Searches feeds only.",
      "Plain text, ignoring case: feeds whose title or folder path contains every word of “daily news”.",
    ],
    [
      "path:tech",
      "Searches folders only.",
      "Plain text, ignoring case: folders whose name or path contains every word of “tech”.",
    ],
    [
      "tag:#Sav",
      "Searches tags only.",
      "Plain text, ignoring case: tags starting with “Sav”.",
    ],
  ])("names the qualifier's scope for %s", (query, scope, plain) => {
    expect(describedLines(query)).toEqual([scope, plain]);
  });

  it("reads a qualified regex's pattern and flags", () => {
    expect(describedLines("tag:/^sci/i")).toEqual([
      "Searches tags only.",
      "Regex: pattern ^sci, flags i (ignores case).",
    ]);
  });

  it("treats an unknown prefix as plain text", () => {
    expect(describedLines("title:news")).toEqual([
      "Plain text, ignoring case: feeds and folders containing every word, tags starting with “title:news”.",
    ]);
  });

  it.each([
    ["ab", 3],
    ["/ab/", 3],
    ["feed:", 1],
    ["tag:#", 1],
    ["abc", null],
    ["feed:a", null],
  ])("reports the length %s still needs", (query, minimumLength) => {
    expect(describeSidebarSearchDraft(query).minimumLength).toBe(minimumLength);
  });

  it("shows only the scope for a bare qualifier", () => {
    expect(describedLines("feed:")).toEqual(["Searches feeds only."]);
  });

  it.each([
    ["/[/", null],
    ["tag:/[/", "Searches tags only."],
    ["tag:/a/g", "Searches tags only."],
  ])("leaves the error of %s to the error line", (query, scopeLine) => {
    expect(describeSidebarSearchDraft(query)).toEqual({
      scopeLine,
      expressionLine: null,
      minimumLength: null,
      invalid: true,
    });
  });

  it.each([
    [
      { feeds: 3, folders: 1, tags: 2, hiddenFeeds: 0 },
      "3 feeds, 1 folder, 2 tags",
    ],
    [
      { feeds: 1, folders: 0, tags: 1, hiddenFeeds: 2 },
      "1 feed, 0 folders, 1 tag; 2 more feeds hidden",
    ],
    [
      { feeds: 0, folders: 0, tags: 0, hiddenFeeds: 1 },
      "0 feeds, 0 folders, 0 tags; 1 more feed hidden",
    ],
  ])("formats counts %j", (counts, text) => {
    expect(formatSidebarSearchCounts(counts)).toBe(text);
  });
});
