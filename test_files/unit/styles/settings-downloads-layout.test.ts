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

  // The drive on #1915 found the row re-laying-out whenever a label changed
  // length: `Delete`/`Undo` and `Keep`/`Kept` are different widths, and an
  // `auto` action track resized the size and title columns beside it. jsdom
  // cannot measure that, so the shape that prevents it is pinned here.
  it("gives the row's action column a fixed track instead of a content-sized one", () => {
    const row = declarationsFor(".rss-dashboard-downloads-row--episode");

    // checkbox, flexible name, content-sized bytes, fixed action track. The
    // last track is a length, never `auto`, so no label can resize it.
    expect(row["grid-template-columns"].trim()).toMatch(
      /^20px minmax\(0, 1fr\) auto \d+(\.\d+)?rem$/,
    );
  });

  it("shares the fixed action track so a label change cannot move its neighbours", () => {
    const actions = declarationsFor(".rss-dashboard-downloads-actions");
    const buttons = declarationsFor(".rss-dashboard-downloads-actions button");

    // Filling the track is what keeps each button at half of it; a
    // content-sized cell would give way again.
    expect(actions["justify-self"]).toBe("stretch");
    expect(buttons["flex"]).toBe("1 1 0");
    expect(buttons["text-align"]).toBe("center");
    expect(buttons["min-width"]).toBe("0");
    expect(buttons["white-space"]).toBe("nowrap");
  });

  it("keeps the remarks flush inside the note instead of styling them as paragraphs", () => {
    expect(declarationsFor(".rss-dashboard-downloads-callout")["margin"]).toBe(
      "0",
    );
    expect(declarationsFor(".rss-dashboard-downloads-summary")["margin"]).toBe(
      "0",
    );
  });

  // The tally is the list's own line, between the note and the rows, so it
  // carries the gap on its underside rather than inside the note (#1961).
  it("gives the list's tally its own line under the note", () => {
    const status = declarationsFor(".rss-dashboard-downloads-status");

    expect(status["margin"]).toMatch(/^0 0 var\(--size-/);
  });

  // The note's statements read as a list of remarks, so the marker comes from
  // the list itself rather than from a glyph typed into the text (#1961).
  it("marks the note's remarks as a list, indented by a token", () => {
    const remarks = declarationsFor(".rss-dashboard-downloads-remarks");

    expect(remarks["list-style"]).toContain("disc");
    expect(remarks["padding-left"]).toMatch(/^var\(--size-/);
    expect(remarks["margin"]).toBe("0");
    // The Keep definition is a list item now, so it carries no outer margin of
    // its own; the list's gap spaces it.
    expect(
      declarationsFor(".rss-dashboard-downloads-keep-help")["margin"],
    ).toBe("0");
  });
});
