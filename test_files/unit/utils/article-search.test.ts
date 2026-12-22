import { describe, expect, it } from "vitest";
import {
  articleTitleMatchesSearch,
  isArticleSearchActive,
  parseArticleSearchQuery,
} from "../../../src/utils/article-search";

describe("parseArticleSearchQuery", () => {
  it("recognizes slash-delimited JavaScript patterns and preserves flags", () => {
    expect(parseArticleSearchQuery("  /^OpenAI/i  ")).toEqual({
      kind: "regex",
      pattern: "^OpenAI",
      flags: "i",
    });
  });

  it("keeps escaped slashes and pattern whitespace intact", () => {
    expect(parseArticleSearchQuery(" /https?:\\/\\/example\\.com/i ")).toEqual({
      kind: "regex",
      pattern: "https?:\\/\\/example\\.com",
      flags: "i",
    });
    expect(parseArticleSearchQuery("/ two words /m")).toEqual({
      kind: "regex",
      pattern: " two words ",
      flags: "m",
    });
  });

  it("keeps incomplete slash text and URLs as plain searches", () => {
    expect(parseArticleSearchQuery("/report")).toEqual({
      kind: "plain",
      query: "/report",
    });
    expect(parseArticleSearchQuery("https://example.com/feed")).toEqual({
      kind: "plain",
      query: "https://example.com/feed",
    });
  });

  it("rejects an empty regex but allows an explicit empty-string matcher", () => {
    expect(parseArticleSearchQuery("//")).toMatchObject({
      kind: "invalid",
      reason: "empty-pattern",
    });
    expect(parseArticleSearchQuery("/^$/")).toEqual({
      kind: "regex",
      pattern: "^$",
      flags: "",
    });
  });

  it("accepts the supported flags and rejects stateful or unknown flags", () => {
    expect(parseArticleSearchQuery("/title/im su")).toMatchObject({
      kind: "invalid",
      reason: "unsupported-flags",
    });
    for (const flag of ["g", "y", "x"]) {
      expect(parseArticleSearchQuery(`/title/${flag}`)).toMatchObject({
        kind: "invalid",
        reason: "unsupported-flags",
      });
    }
    for (const flags of ["i", "m", "s", "u", "imsu"]) {
      expect(parseArticleSearchQuery(`/title/${flags}`)).toMatchObject({
        kind: "regex",
        pattern: "title",
        flags,
      });
    }
  });

  it("limits only the pattern to 256 UTF-16 code units", () => {
    const atLimit = `/${"😀".repeat(128)}/i`;
    const overLimit = `/${"😀".repeat(129)}/i`;
    expect(parseArticleSearchQuery(atLimit)).toMatchObject({ kind: "regex" });
    expect(parseArticleSearchQuery(overLimit)).toMatchObject({
      kind: "invalid",
      reason: "pattern-too-long",
    });
  });
});

// The article search's one matching rule: the list hides rows with it and
// select-first picks the first visible article with it (#1465).
describe("articleTitleMatchesSearch", () => {
  it("matches a title without regard to case or surrounding whitespace", () => {
    expect(articleTitleMatchesSearch("Samsung unveils a chip", "samsung")).toBe(
      true,
    );
    expect(
      articleTitleMatchesSearch("Samsung unveils a chip", "  SAMSUNG  "),
    ).toBe(true);
  });

  it("does not match a title that lacks the query", () => {
    expect(articleTitleMatchesSearch("Something else", "samsung")).toBe(false);
  });

  it("treats an asterisk as literal title text", () => {
    expect(
      articleTitleMatchesSearch("OpenAI releases a model", "Open*model"),
    ).toBe(false);
    expect(articleTitleMatchesSearch("Open*model", "Open*model")).toBe(true);
  });

  it("matches every title for an empty query", () => {
    expect(articleTitleMatchesSearch("Anything at all", "")).toBe(true);
    expect(articleTitleMatchesSearch("Anything at all", "   ")).toBe(true);
  });

  it("treats a missing title as an empty one", () => {
    expect(articleTitleMatchesSearch(undefined as unknown as string, "")).toBe(
      true,
    );
    expect(
      articleTitleMatchesSearch(undefined as unknown as string, "samsung"),
    ).toBe(false);
  });

  it("activates for any non-whitespace query", () => {
    expect(isArticleSearchActive("a")).toBe(true);
    expect(isArticleSearchActive("ab")).toBe(true);
    expect(isArticleSearchActive("a b")).toBe(true);
    expect(isArticleSearchActive("   ")).toBe(false);
  });
});

describe("articleTitleMatchesSearch with Match case (#1927)", () => {
  it("ignores case for plain text while Match case is off", () => {
    expect(
      articleTitleMatchesSearch("Samsung unveils a chip", "SAMSUNG", false),
    ).toBe(true);
  });

  it("matches plain text case-sensitively while Match case is on", () => {
    expect(
      articleTitleMatchesSearch("Samsung unveils a chip", "Samsung", true),
    ).toBe(true);
    expect(
      articleTitleMatchesSearch("Samsung unveils a chip", "samsung", true),
    ).toBe(false);
  });

  it("trims the query before a case-sensitive match", () => {
    expect(
      articleTitleMatchesSearch("Samsung unveils a chip", "  unveils a ", true),
    ).toBe(true);
  });

  it("leaves regex expressions to the regex matcher whatever Match case says", () => {
    expect(articleTitleMatchesSearch("Samsung", "/samsung/i", true)).toBe(
      false,
    );
  });
});
