import { readFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

// jsdom does not run the plugin stylesheet, so the two layout promises of the
// downloads area are pinned here: the remarks above the list share one surface,
// and the block ends with the same section gap the rest of the tab uses.
const testDir = path.dirname(fileURLToPath(import.meta.url));
const stylesDir = path.resolve(testDir, "../../../src/styles");

function declarationsFor(selector: string): Record<string, string> {
  const css = readFileSync(
    path.join(stylesDir, "settings-downloads.css"),
    "utf-8",
  );
  const found: Record<string, string> = {};
  postcss.parse(css).walkRules((rule) => {
    if (rule.selector.replace(/\s+/g, " ").trim() !== selector) return;
    rule.walkDecls((declaration) => {
      found[declaration.prop] = declaration.value;
    });
  });
  return found;
}

describe("downloads area layout", () => {
  it("puts the remarks above the list on one secondary surface", () => {
    const note = declarationsFor(".rss-dashboard-downloads-note");

    expect(note["background"]).toBe("var(--background-secondary)");
    expect(note["border-radius"]).toBe("var(--radius-m)");
    expect(note["padding"]).toMatch(/^var\(--size-/);
  });

  it("ends the downloads block with a token-sized section gap", () => {
    const section = declarationsFor(".rss-dashboard-downloads-section");

    expect(section["margin-bottom"]).toMatch(/^var\(--size-/);
  });

  it("keeps the remarks flush inside the note instead of styling them as paragraphs", () => {
    expect(declarationsFor(".rss-dashboard-downloads-callout")["margin"]).toBe(
      "0",
    );
    expect(declarationsFor(".rss-dashboard-downloads-summary")["margin"]).toBe(
      "0",
    );
  });
});
