import { afterEach, describe, expect, it } from "vitest";
import { buildArticle, createArticleListHarness } from "./article-list-harness";

type Harness = ReturnType<typeof createArticleListHarness>;

function typeSearch(h: Harness, value: string): void {
  const input = h.container.querySelector<HTMLInputElement>(
    ".rss-dashboard-article-search-input",
  );
  if (!input) throw new Error("search input not rendered");
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function submitSearch(h: Harness): void {
  const input = h.container.querySelector<HTMLInputElement>(
    ".rss-dashboard-article-search-input",
  );
  if (!input) throw new Error("search input not rendered");
  input.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
  );
}

function isHidden(h: Harness, guid: string): boolean {
  return (
    h.getArticleEl(guid)?.classList.contains("rss-dashboard-search-hidden") ??
    false
  );
}

describe("ArticleList search query casing (#902)", () => {
  let h: Harness;

  afterEach(() => h.cleanup());

  function setup(viewStyle: "list" | "card" | "feed" = "card"): void {
    let draftQuery = "";
    h = createArticleListHarness({
      settings: { viewStyle, articleGroupBy: "none", articleSort: "newest" },
      callbacks: {
        onSearch: (query) => {
          draftQuery = query;
          if (!query.trim()) h.list.setSearchQuery("");
        },
        onSearchSubmit: () => h.list.setSearchQuery(draftQuery),
      },
      articles: [
        buildArticle({ guid: "1", title: "Samsung unveils new AI chip" }),
        buildArticle({ guid: "2", title: "Something else entirely" }),
      ],
    });
    h.list.render();
  }

  it.each(["list", "card", "feed"] as const)(
    "keeps matching %s items visible for a query with uppercase letters",
    (viewStyle) => {
      setup(viewStyle);
      typeSearch(h, "Samsung");
      expect(isHidden(h, "2")).toBe(false);
      submitSearch(h);
      expect(isHidden(h, "1")).toBe(false);
      expect(isHidden(h, "2")).toBe(true);
    },
  );

  it("applies worker-selected regex results when Enter is pressed", () => {
    setup();
    h.list.setSearchMatchTitles(new Set(["Samsung unveils new AI chip"]));
    typeSearch(h, "/^Samsung/");
    h.container
      .querySelector<HTMLInputElement>(".rss-dashboard-article-search-input")
      ?.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          bubbles: true,
          cancelable: true,
        }),
      );

    expect(h.getVisibleArticleIds()).toEqual(["1"]);
  });

  it("matches a multi-word mixed-case query and ignores surrounding whitespace", () => {
    setup();
    typeSearch(h, "  AI Chip ");
    expect(isHidden(h, "2")).toBe(false);
    submitSearch(h);
    expect(isHidden(h, "1")).toBe(false);
    expect(isHidden(h, "2")).toBe(true);
  });

  // The dashboard hands the list the Match case of the applied search (#1927).
  it("hides items whose case differs once the applied search matches case", () => {
    setup();
    h.list.setAppliedSearchMatchCase(true);
    h.list.setSearchQuery("samsung");
    expect(h.getVisibleArticleIds()).toEqual([]);

    h.list.setSearchQuery("Samsung");
    expect(h.getVisibleArticleIds()).toEqual(["1"]);
  });

  it("waits for Search and accepts a two-character query", () => {
    setup();
    typeSearch(h, "Sa");
    expect(h.getVisibleArticleIds()).toEqual(["1", "2"]);

    submitSearch(h);
    expect(h.getVisibleArticleIds()).toEqual(["1"]);
  });

  it("treats an asterisk as literal text after submitting a query", () => {
    setup("list");
    typeSearch(h, "Samsung*chip");
    submitSearch(h);
    expect(h.getVisibleArticleIds()).toEqual([]);
  });

  it.each(["list", "card", "feed"] as const)(
    "renders worker-selected regex titles in %s view",
    (viewStyle) => {
      setup(viewStyle);
      h.list.setSearchQuery("/^Samsung/");
      h.list.setSearchMatchTitles(new Set(["Samsung unveils new AI chip"]));

      expect(h.getVisibleArticleIds()).toEqual(["1"]);
      expect(
        h.container.querySelector<HTMLInputElement>(
          ".rss-dashboard-article-search-input",
        )?.value,
      ).toBe("/^Samsung/");
    },
  );

  it("announces search feedback and marks the search input invalid", () => {
    setup();
    h.list.setSearchFeedback("Unsupported regular expression flag: g.");

    const input = h.container.querySelector<HTMLInputElement>(
      ".rss-dashboard-article-search-input",
    );
    const describedBy = input?.getAttribute("aria-describedby")?.split(" ");
    expect(input?.getAttribute("aria-label")).toContain(
      "Search article titles",
    );
    expect(
      describedBy?.map(
        (id) => h.container.querySelector(`#${id}`)?.textContent,
      ),
    ).toContain("Unsupported regular expression flag: g.");
    expect(input?.getAttribute("aria-invalid")).toBe("true");
    expect(h.container.querySelector('[role="status"]')?.textContent).toContain(
      "Unsupported regular expression flag: g.",
    );
  });

  it("keeps the match visible after the list is recreated by refilter", () => {
    setup();
    typeSearch(h, "Samsung");
    submitSearch(h);
    h.list.refilter(new Set(), new Set(), "OR", h.articles, 1, 1, 10, 2);
    expect(isHidden(h, "1")).toBe(false);
    expect(isHidden(h, "2")).toBe(true);
  });

  it("shows every item again when the query is cleared", () => {
    setup();
    typeSearch(h, "Samsung");
    submitSearch(h);
    typeSearch(h, "");
    expect(isHidden(h, "2")).toBe(false);
  });
});
