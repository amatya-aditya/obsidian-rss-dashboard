import { describe, expect, it } from "vitest";
import {
  articleTitleMatchesSearch,
  isArticleSearchActive,
} from "../../../src/utils/article-search";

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

  it("matches an asterisk as any sequence of title characters", () => {
    expect(
      articleTitleMatchesSearch("OpenAI releases a model", "Open*model"),
    ).toBe(true);
    expect(
      articleTitleMatchesSearch("OpenAI releases a model", "Open*Claude"),
    ).toBe(false);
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

  it("activates after three non-space query characters", () => {
    expect(isArticleSearchActive("ab")).toBe(false);
    expect(isArticleSearchActive("a b")).toBe(false);
    expect(isArticleSearchActive("a bc")).toBe(true);
    expect(isArticleSearchActive("   ")).toBe(false);
  });
});
