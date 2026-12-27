import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import postcss, { type Rule } from "postcss";

// jsdom has no layout, so the overlap is asserted as a stylesheet contract: the
// collapsed bar must be at least as tall as the space its toggle takes, or the
// toggle hangs over the hamburger button below it (#2293).
const testDir = path.dirname(fileURLToPath(import.meta.url));
const stylesDir = path.resolve(testDir, "../../../src/styles");

function readPixels(file: string, selector: string, prop: string): number {
  let value: string | undefined;
  postcss
    .parse(readFileSync(path.join(stylesDir, file), "utf-8"))
    .walkRules((rule: Rule) => {
      if (rule.selector.replace(/\s+/g, " ") !== selector) return;
      rule.walkDecls(prop, (decl) => {
        value = decl.value;
      });
    });
  expect(value, `${selector} sets ${prop}`).toMatch(/^\d+px$/);
  return parseInt(value ?? "", 10);
}

const BAR = ".rss-dashboard-filter-subheader";
const TOGGLE = `${BAR}-toggle`;
const COMPACT = ".rss-dashboard-content-compact";

describe("collapsed status bar", () => {
  it("contains its toggle, so the toggle stays off the hamburger button", () => {
    const toggleHeight = readPixels(
      "controls-filter-bar.css",
      TOGGLE,
      "height",
    );
    const toggleTop = readPixels("controls-filter-bar.css", TOGGLE, "top");
    const barHeight = readPixels(
      "controls-filter-bar.css",
      `${BAR}.is-collapsed`,
      "min-height",
    );
    expect(barHeight).toBeGreaterThan(toggleTop + toggleHeight);

    const compactTop = readPixels(
      "compact-list.css",
      `${COMPACT} ${TOGGLE}`,
      "top",
    );
    const compactHeight = readPixels(
      "compact-list.css",
      `${COMPACT} ${BAR}.is-collapsed`,
      "min-height",
    );
    expect(compactHeight).toBeGreaterThan(compactTop + toggleHeight);
  });
});
