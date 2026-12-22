import { readFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

// jsdom has no layout, so the search-menu defects that only show up in rendered
// geometry are pinned here, at the declarations that create it: the menu has to
// scroll inside the viewport (#1931), the search options are collapsed until
// the Search settings toggle opens them (#1977, #1927), and nothing may collapse
// or hide them as a side effect of a focus change, which is what moved a
// control between press and release (#1931).

const testDir = path.dirname(fileURLToPath(import.meta.url));
const stylesheet = readFileSync(
  path.resolve(testDir, "../../../src/styles/controls-dropdown.css"),
  "utf-8",
);
const root = postcss.parse(stylesheet);

/** Selectors are compared with their whitespace normalised: prettier wraps them. */
function normalise(selector: string): string {
  return selector.replace(/\s+/g, " ").trim();
}

function declarationsFor(selector: string): Map<string, string> {
  const declarations = new Map<string, string>();
  const wanted = normalise(selector);
  root.walkRules((rule) => {
    if (!rule.selectors.map(normalise).includes(wanted)) return;
    rule.walkDecls((declaration) => {
      declarations.set(declaration.prop, declaration.value);
    });
  });
  return declarations;
}

function selectors(): string[] {
  const all: string[] = [];
  root.walkRules((rule) => {
    all.push(...rule.selectors.map(normalise));
  });
  return all;
}

const CONTROLS =
  ".rss-dashboard-dropdown-controls .rss-dashboard-article-search-area";
const BREAKDOWN = `${CONTROLS} .rss-dashboard-article-search-breakdown`;
const SCOPE_ROW = `${CONTROLS} .rss-dashboard-article-search-scope-row`;
const REVEALED_BREAKDOWN = `${CONTROLS}.has-search-options .rss-dashboard-article-search-breakdown`;
const REVEALED_SCOPE_ROW = `${CONTROLS}.has-search-options .rss-dashboard-article-search-scope-row`;

describe("article search menu layout", () => {
  it("caps the dropdown at the visible viewport and scrolls it inside itself", () => {
    const menu = declarationsFor(".rss-dashboard-dropdown-menu");

    expect(menu.get("overflow-y")).toBe("auto");
    expect(menu.get("overscroll-behavior")).toBe("contain");
    expect(menu.get("max-height")).toContain(
      "--rss-dashboard-dropdown-max-height",
    );
  });

  it("collapses the query breakdown and the scope row until the search area is revealed", () => {
    expect(declarationsFor(BREAKDOWN).get("display")).toBe("none");
    expect(declarationsFor(SCOPE_ROW).get("display")).toBe("none");
  });

  it("lays the collapsed rows out only under the reveal class", () => {
    expect(declarationsFor(REVEALED_BREAKDOWN).get("display")).not.toBe("none");
    expect(declarationsFor(REVEALED_SCOPE_ROW).get("display")).toBe("flex");
  });

  it("never keys a search-area rule on focus, blur, or query state", () => {
    const stateSelectors = selectors().filter(
      (selector) =>
        selector.includes(".rss-dashboard-article-search-area") &&
        (selector.includes(":focus-within") ||
          selector.includes(":focus") ||
          selector.includes(".has-search-query") ||
          selector.includes("[hidden]")),
    );

    expect(stateSelectors).toEqual([]);
  });

  // Search settings is a disclosure toggle, drawn pressed while the Search
  // options are open, as Match case is while it is on (#1927).
  it("draws Search settings pressed while it is expanded", () => {
    const expanded = Object.fromEntries(
      declarationsFor(
        '.rss-dashboard-dropdown-controls .rss-dashboard-article-search-settings[aria-expanded="true"]',
      ),
    );

    expect(expanded).toEqual({
      color: "var(--text-accent)",
      "background-color": "var(--background-modifier-hover)",
    });
  });

  // The Match case icon is 24px, under a phone's tap size, and sits beside the
  // clear control. Its press area grows to the field's height without changing
  // what is drawn or reaching sideways into Clear search (#1927).
  it("gives Match case a press area as tall as the field, not wider", () => {
    const toggle =
      ".rss-dashboard-dropdown-controls .rss-dashboard-article-search-container > .rss-dashboard-article-search-match-case";
    const pressArea = Object.fromEntries(declarationsFor(`${toggle}::after`));

    expect(pressArea).toMatchObject({
      content: '""',
      position: "absolute",
      "inset-inline": "0",
    });
    expect(pressArea["inset-block"]).toMatch(/^-\d+px$/);
  });
});
