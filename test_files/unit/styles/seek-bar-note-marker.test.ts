import { readFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

// jsdom paints nothing, so the bare note-marker tick is pinned as a
// stylesheet contract (#2040). The podcast themes style every
// `button:not(.clickable-icon)` with a fill, so a marker rule that is less
// specific than that paints a square around the tick, and loses its accent.
const testDir = path.dirname(fileURLToPath(import.meta.url));
const stylesDir = path.resolve(testDir, "../../../src/styles");

const RESET =
  '.seek-bar-marker-layer button.seek-bar-marker.seek-bar-marker[type="button"]';
const NOTE =
  '.seek-bar-marker-layer button.seek-bar-marker.seek-bar-note-marker[type="button"]';

function selectorsWith(prop: string): string[] {
  const index = readFileSync(path.join(stylesDir, "index.css"), "utf-8");
  const selectors: string[] = [];
  for (const [, file] of index.matchAll(/@import\s+"\.\/([^"]+)"/g)) {
    const css = readFileSync(path.join(stylesDir, file), "utf-8");
    postcss.parse(css).walkRules((rule) => {
      if (!rule.some((n) => n.type === "decl" && n.prop === prop)) return;
      for (const s of rule.selectors)
        selectors.push(s.replace(/\s+/g, " ").trim());
    });
  }
  return selectors;
}

describe("seek bar note marker styles", () => {
  it("strips the button fill from every marker layer, above the theme button rule", () => {
    expect(selectorsWith("box-shadow")).toContain(RESET);
  });

  it("strips the border that the minimal theme gives buttons (#2319)", () => {
    expect(selectorsWith("border")).toContain(RESET);
  });

  it("colours note markers with the accent above the theme button rule", () => {
    expect(selectorsWith("color")).toContain(NOTE);
  });
});
