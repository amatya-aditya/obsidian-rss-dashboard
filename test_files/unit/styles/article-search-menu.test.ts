import { readFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

// jsdom has no layout, so the search-menu defects that only show up in rendered
// geometry are pinned here, at the declarations that create it: the menu has to
// scroll inside the viewport (#1931), the search options are collapsed until
// the field is focused (#1977), and nothing may collapse them again as a side
// effect of a blur, which is what moved a control between press and release
// (#1931).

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
const HELP = `${CONTROLS} .rss-dashboard-article-search-help`;
const SCOPE_ROW = `${CONTROLS} .rss-dashboard-article-search-scope-row`;
const REVEALED_HELP = `${CONTROLS}.has-search-options .rss-dashboard-article-search-help`;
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

  it("collapses the help line and the scope row until the search area is revealed", () => {
    expect(declarationsFor(HELP).get("display")).toBe("none");
    expect(declarationsFor(SCOPE_ROW).get("display")).toBe("none");
  });

  it("lays the collapsed rows out only under the reveal class", () => {
    expect(declarationsFor(REVEALED_HELP).get("display")).not.toBe("none");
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
});
