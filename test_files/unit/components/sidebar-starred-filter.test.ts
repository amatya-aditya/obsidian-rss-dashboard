import { describe, it, expect } from "vitest";
import { getFilteredArticleScope } from "../../../src/services/article-scope";
import { formatArticlesTitle } from "../../../src/utils/filter-title-format";
import {
  STARRED_FILTER,
  filterTagNames,
} from "../../../src/utils/starred-filter";
import type { Feed, FeedItem } from "../../../src/types/types";

const item = (guid: string, starred: boolean, tags: string[] = []) =>
  ({
    guid,
    starred,
    tags: tags.map((name) => ({ name, color: "#3498db" })),
  }) as unknown as FeedItem;

const items = [
  item("starred", true),
  item("tech", false, ["Tech"]),
  item("both", true, ["Tech"]),
  item("own-tag", false, ["Starred"]),
];

function guids(mode: "and" | "or" | "not", selectedTags: string[]): string[] {
  return getFilteredArticleScope({
    currentFeed: null,
    currentFolder: null,
    selectedTags,
    selectedFolders: [],
    selectedFeeds: [],
    settings: {
      feeds: [{ url: "u", title: "Feed", items } as unknown as Feed],
      sidebarTagFilterMode: mode,
    },
    getAllDescendantFolders: () => [],
  } as unknown as Parameters<typeof getFilteredArticleScope>[0]).map(
    (article) => article.guid,
  );
}

describe("Starred filter", () => {
  it("follows the tag match mode", () => {
    expect(guids("or", [STARRED_FILTER])).toEqual(["starred", "both"]);
    expect(guids("or", [STARRED_FILTER, "Tech"])).toEqual([
      "starred",
      "tech",
      "both",
    ]);
    expect(guids("and", [STARRED_FILTER, "Tech"])).toEqual(["both"]);
    expect(guids("not", [STARRED_FILTER])).toEqual(["tech", "own-tag"]);
  });

  it("stays separate from a user's own tag called Starred", () => {
    expect(guids("or", ["Starred"])).toEqual(["own-tag"]);
    expect(filterTagNames(items[3])).not.toContain(STARRED_FILTER);
  });

  it("is named Starred in the page title", () => {
    expect(
      formatArticlesTitle({
        currentFeedTitle: null,
        currentFolder: null,
        selectedTags: [STARRED_FILTER, "Tech"],
        selectedFolders: [],
        selectedFeeds: [],
        tagFilterMode: "and",
        getTotalFeedsInSelection: () => 0,
      }),
    ).toBe("Tags (AND): Starred, Tech");
  });
});
