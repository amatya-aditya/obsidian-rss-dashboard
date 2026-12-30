import { readFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const stylesheet = postcss.parse(
  readFileSync(
    path.resolve(testDir, "../../../src/styles/card-view.css"),
    "utf-8",
  ),
);

describe("card hover cost (#2391)", () => {
  it("gives no part of a card a permanent layer", () => {
    const layered: string[] = [];
    stylesheet.walkDecls("will-change", (declaration) => {
      layered.push((declaration.parent as postcss.Rule).selector);
    });

    expect(layered).toEqual([]);
  });

  it("highlights a hovered card at once instead of repainting it per frame", () => {
    const animated: string[] = [];
    let highlighted = false;
    stylesheet.walkRules((rule) => {
      if (rule.parent?.type !== "root") return;
      if (rule.selectors.includes(".rss-dashboard-article-card")) {
        rule.walkDecls(/^transition/, (declaration) => {
          animated.push(declaration.value);
        });
      }
      if (rule.selectors.includes(".rss-dashboard-article-card:hover")) {
        rule.walkDecls("border-color", (declaration) => {
          highlighted = declaration.value === "var(--interactive-accent)";
        });
      }
    });

    expect(animated).toEqual([]);
    expect(highlighted).toBe(true);
  });
});
