import { readFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const testDir = path.dirname(fileURLToPath(import.meta.url));

function parseStyles(file: string): postcss.Root {
  return postcss.parse(
    readFileSync(path.resolve(testDir, "../../../src/styles", file), "utf-8"),
  );
}

const stylesheet = parseStyles("card-view.css");

/** Transitions set on `selector` outside media queries, in load order. */
function transitionsOf(selector: string, files: string[]): string[] {
  const values: string[] = [];
  for (const file of files) {
    parseStyles(file).walkRules((rule) => {
      if (rule.parent?.type !== "root") return;
      if (!rule.selectors.includes(selector)) return;
      rule.walkDecls(/^transition/, (declaration) => {
        values.push(`${declaration.prop}: ${declaration.value}`);
      });
    });
  }
  return values;
}

describe("card hover cost (#2391)", () => {
  it("gives no part of a card a permanent layer", () => {
    const layered: string[] = [];
    stylesheet.walkDecls("will-change", (declaration) => {
      layered.push((declaration.parent as postcss.Rule).selector);
    });

    expect(layered).toEqual([]);
  });

  it("highlights a hovered card at once instead of repainting it per frame", () => {
    let highlighted = false;
    stylesheet.walkRules((rule) => {
      if (rule.parent?.type !== "root") return;
      if (rule.selectors.includes(".rss-dashboard-article-card:hover")) {
        rule.walkDecls("border-color", (declaration) => {
          highlighted = declaration.value === "var(--interactive-accent)";
        });
      }
    });

    // Only the change to read fades.
    expect(
      transitionsOf(".rss-dashboard-article-card", [
        "articles.css",
        "card-view.css",
      ]),
    ).toEqual(["transition: opacity 0.2s ease-out"]);
    expect(highlighted).toBe(true);
  });
});

describe("compact row hover (#2395)", () => {
  it("does not fade the highlight, so it keeps up with the pointer", () => {
    expect(
      transitionsOf(".rss-dashboard-compact-list .rss-dashboard-compact-row", [
        "compact-list.css",
      ]),
    ).toEqual(["transition-property: opacity, transform"]);
  });
});
