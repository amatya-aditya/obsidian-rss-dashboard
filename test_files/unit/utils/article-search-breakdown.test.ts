import { describe, expect, it } from "vitest";
import { describeArticleSearchDraft } from "../../../src/utils/article-search-breakdown";

// The Query breakdown describes the draft in the search field, before it is
// submitted, so each case below is a draft a person could be typing (#1927).
describe("describeArticleSearchDraft", () => {
  it("offers the regex examples for an empty field", () => {
    expect(
      describeArticleSearchDraft({
        query: "  ",
        matchCase: false,
      }),
    ).toEqual(["JavaScript regex examples: /^OpenAI/i and /podcast|video/."]);
  });

  it("says that Match case is on before a search is typed", () => {
    expect(describeArticleSearchDraft({ query: "", matchCase: true })).toEqual([
      "JavaScript regex examples: /^OpenAI/i and /podcast|video/.",
      "Match case is enabled: plain text must match upper and lower case.",
    ]);
  });

  it("describes plain text that ignores case", () => {
    expect(
      describeArticleSearchDraft({
        query: " Samsung chip ",
        matchCase: false,
      }),
    ).toEqual(["Plain text: titles containing “Samsung chip”, ignoring case."]);
  });

  it("describes plain text that matches case", () => {
    expect(
      describeArticleSearchDraft({
        query: "Samsung",
        matchCase: true,
      }),
    ).toEqual(["Plain text: titles containing “Samsung”, matching case."]);
  });

  it("describes a regex whose i flag ignores case", () => {
    expect(
      describeArticleSearchDraft({
        query: "/^OpenAI/im",
        matchCase: false,
      }),
    ).toEqual(["Regex: pattern ^OpenAI, flags im (ignores case)."]);
  });

  it("describes a regex without flags as case-sensitive", () => {
    expect(
      describeArticleSearchDraft({
        query: "/podcast|video/",
        matchCase: false,
      }),
    ).toEqual(["Regex: pattern podcast|video, no flags (case-sensitive)."]);
  });

  it("describes a regex with flags but no i as case-sensitive", () => {
    expect(
      describeArticleSearchDraft({
        query: "/^a.b$/s",
        matchCase: false,
      })[0],
    ).toBe("Regex: pattern ^a.b$, flags s (case-sensitive).");
  });

  it("says Match case does not apply to a regex and keeps its flags", () => {
    expect(
      describeArticleSearchDraft({
        query: "/samsung/i",
        matchCase: true,
      }),
    ).toEqual([
      "Regex: pattern samsung, flags i (ignores case).",
      "Match case doesn't apply to regex; its flags decide case.",
    ]);
  });

  it("reports a rejected flag with the parser's message", () => {
    expect(
      describeArticleSearchDraft({
        query: "/news/g",
        matchCase: false,
      })[0],
    ).toBe("Unsupported regular expression flags: g. Use i, m, s, or u.");
  });

  it("reports a pattern the engine cannot compile", () => {
    expect(
      describeArticleSearchDraft({
        query: "/(/",
        matchCase: false,
      })[0],
    ).toMatch(/^Invalid JavaScript regular expression: /);
  });
});
