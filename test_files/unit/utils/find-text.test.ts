import { afterEach, describe, expect, it } from "vitest";
import { findText, indexText } from "../../../src/utils/find-text";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

installObsidianDomPolyfills();

function find(html: string, query: string): string[] {
  const root = document.body.createDiv();
  root.append(
    ...Array.from(
      new DOMParser().parseFromString(html, "text/html").body.childNodes,
    ),
  );
  return findText(indexText(root), query).map((range) => range.toString());
}

describe("findText", () => {
  afterEach(() => document.body.empty());

  it("finds every occurrence without regard to case", () => {
    expect(find("<p>Feed, feed and FEEDS.</p>", "feed")).toEqual([
      "Feed",
      "feed",
      "FEED",
    ]);
  });

  it("finds a phrase that runs through inline formatting", () => {
    expect(find("<p>The <b>open</b> <i>we</i>b.</p>", "open web")).toEqual([
      "open web",
    ]);
  });

  it("does not join the text of separate blocks", () => {
    expect(find("<p>one</p><p>two</p>", "onetwo")).toEqual([]);
    expect(find("<p>one</p><p>two</p>", "one two")).toEqual([]);
  });

  it("treats a line break in the source as a space", () => {
    expect(find("<p>open\n    web</p>", "open web")).toHaveLength(1);
  });

  it("ignores accents on Latin letters but keeps other letters apart", () => {
    expect(find("<p>Café</p>", "cafe")).toEqual(["Café"]);
    expect(find("<p>Мой</p>", "мои")).toEqual([]);
  });

  it("matches curly quotation marks with straight ones", () => {
    expect(find("<p>It’s “new”</p>", `it's "new"`)).toEqual(["It’s “new”"]);
  });

  it("keeps the range right after characters that change length", () => {
    expect(find("<p>İstanbul 😀 feed</p>", "feed")).toEqual(["feed"]);
  });

  it("looks through soft hyphens", () => {
    expect(find("<p>news\u00adpaper</p>", "newspaper")).toHaveLength(1);
  });

  it("skips controls and text that is not on screen", () => {
    expect(
      find(
        `<button>feed</button><p style="display: none">feed</p>
         <span aria-hidden="true">feed</span><script>feed</script>`,
        "feed",
      ),
    ).toEqual([]);
  });

  it("finds nothing for an empty or blank query", () => {
    expect(find("<p>a b</p>", "")).toEqual([]);
    expect(find("<p>a b</p>", "  ")).toEqual([]);
  });
});
