import { describe, expect, it } from "vitest";
import {
  groupArticles,
  orderArticlesForGrouping,
  orderPagesForGrouping,
} from "../../../../../src/components/article-list/utils/article-grouping";
import { buildArticle } from "../../article-list-harness";

const folders: Record<string, string> = { z: "apps", b: "News", a: "news 10" };
const folderOf = (url: string): string | undefined => folders[url];

// Newest first, as the dashboard hands the list over.
const articles = [
  buildArticle({ guid: "1", feedTitle: "zebra", feedUrl: "z" }),
  buildArticle({ guid: "2", feedTitle: "Feed 10", feedUrl: "a" }),
  buildArticle({ guid: "3", feedTitle: "Feed 2", feedUrl: "b" }),
  buildArticle({ guid: "4", feedTitle: "zebra", feedUrl: "z" }),
];

const guids = (groupBy: Parameters<typeof orderArticlesForGrouping>[1]) =>
  orderArticlesForGrouping(articles, groupBy, folderOf).map((a) => a.guid);

describe("orderArticlesForGrouping", () => {
  it("puts feeds A to Z with numbers in number order and keeps date order inside a feed", () => {
    expect(guids("feed")).toEqual(["3", "2", "1", "4"]);
  });

  it("puts folders A to Z and keeps date order inside a folder", () => {
    expect(guids("folder")).toEqual(["1", "4", "3", "2"]);
    expect(guids("folder_feed")).toEqual(["1", "4", "3", "2"]);
  });

  it("keeps date groups in date order and sorts feeds inside each", () => {
    const dated = [
      buildArticle({
        guid: "n1",
        feedTitle: "B",
        pubDate: "2024-03-02T12:00:00Z",
      }),
      buildArticle({
        guid: "n2",
        feedTitle: "A",
        pubDate: "2024-03-02T11:00:00Z",
      }),
      buildArticle({
        guid: "o1",
        feedTitle: "A",
        pubDate: "2024-01-05T12:00:00Z",
      }),
    ];

    expect(
      orderArticlesForGrouping(dated, "date_feed").map((a) => a.guid),
    ).toEqual(["n2", "n1", "o1"]);
  });

  it("leaves date and ungrouped lists as they are", () => {
    expect(guids("date")).toEqual(["1", "2", "3", "4"]);
    expect(guids("none")).toEqual(["1", "2", "3", "4"]);
  });

  it("keeps each article on its page and orders the groups inside it", () => {
    const paged = orderPagesForGrouping(articles, 2, "folder", folderOf);

    expect(paged.map((a) => a.guid)).toEqual(["1", "2", "4", "3"]);
  });

  it("does not move a number-like feed name ahead of the others", () => {
    const named = [
      buildArticle({ guid: "a", feedTitle: "Alpha" }),
      buildArticle({ guid: "y", feedTitle: "2024" }),
    ];

    expect([...groupArticles(named, "feed").keys()]).toEqual(["Alpha", "2024"]);
  });
});
