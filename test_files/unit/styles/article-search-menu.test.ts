import { readFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

// jsdom has no layout, so the two search-menu defects that only show up in
// rendered geometry are pinned here, at the declarations that create it: the
// menu has to scroll inside the viewport (#1931), and the search area must not
// take a control out of the layout when the field gains or loses focus (#1931).

const testDir = path.dirname(fileURLToPath(import.meta.url));
const stylesheet = readFileSync(
  path.resolve(testDir, "../../../src/styles/controls-dropdown.css"),
  "utf-8",
);
const root = postcss.parse(stylesheet);

function declarationsFor(selector: string): Map<string, string> {
  const declarations = new Map<string, string>();
  root.walkRules((rule) => {
    if (!rule.selectors.includes(selector)) return;
    rule.walkDecls((declaration) => {
      declarations.set(declaration.prop, declaration.value);
    });
  });
  return declarations;
}

function selectors(): string[] {
  const all: string[] = [];
  root.walkRules((rule) => {
    all.push(...rule.selectors);
  });
  return all;
}

describe("article search menu layout", () => {
  it("caps the dropdown at the visible viewport and scrolls it inside itself", () => {
    const menu = declarationsFor(".rss-dashboard-dropdown-menu");

    expect(menu.get("overflow-y")).toBe("auto");
    expect(menu.get("overscroll-behavior")).toBe("contain");
    expect(menu.get("max-height")).toContain(
      "--rss-dashboard-dropdown-max-height",
    );
  });

  it("keeps the search scope row in the layout instead of revealing it on focus", () => {
    const scopeRow = declarationsFor(
      ".rss-dashboard-dropdown-controls .rss-dashboard-article-search-scope-row",
    );

    expect(scopeRow.get("display")).toBe("flex");
  });

  it("has no rule that hides a search control by search state", () => {
    const stateSelectors = selectors().filter(
      (selector) =>
        selector.includes(".rss-dashboard-article-search-area.") ||
        selector.includes("[hidden]"),
    );

    expect(stateSelectors).toEqual([]);
  });
});
