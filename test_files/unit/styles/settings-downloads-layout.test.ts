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
  // The narrow-pane rules live in a container query, so they only take effect
  // when the settings pane itself is narrow; a wide window keeps the desktop
  // row. They are collected separately because `declarationsFor` reads the
  // desktop rule of the same name.
  const narrowDeclarations = (selector: string): Record<string, string> => {
    const css = readFileSync(
      path.join(stylesDir, "settings-downloads.css"),
      "utf-8",
    );
    const found: Record<string, string> = {};
    postcss.parse(css).walkAtRules("container", (atRule) => {
      if (
        !/rss-dashboard-settings\s*\(max-width:\s*480px\)/.test(atRule.params)
      )
        return;
      atRule.walkRules((rule) => {
        if (rule.selector.replace(/\s+/g, " ").trim() !== selector) return;
        rule.walkDecls((declaration) => {
          found[declaration.prop] = declaration.value;
        });
      });
    });
    return found;
  };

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

  // The phone-width layout (#1974) gives the title its own wrapping row, keeps
  // size and retention together, and moves both actions below them. jsdom cannot
  // measure the rendered result, so the grid tracks and placements are pinned.
  it("arranges the narrow episode row into title, metadata, and action lines", () => {
    const row = narrowDeclarations(
      ".rss-dashboard-downloads-list .rss-dashboard-downloads-row--episode",
    );
    expect(row["grid-template-columns"].trim()).toBe(
      "20px max-content max-content minmax(0, 1fr)",
    );
    expect(row["grid-template-rows"]).toBe("auto auto auto");

    const name = narrowDeclarations(
      ".rss-dashboard-downloads-list .rss-dashboard-downloads-row--episode .rss-dashboard-downloads-name",
    );
    expect(name["grid-column"]).toBe("2 / -1");
    expect(name["grid-row"]).toBe("1 / span 2");
    expect(name["display"]).toBe("grid");
    expect(name["grid-template-columns"]).toBe("subgrid");
    expect(name["grid-template-rows"]).toBe("subgrid");

    const title = narrowDeclarations(
      ".rss-dashboard-downloads-list .rss-dashboard-downloads-row--episode .rss-dashboard-downloads-name-text",
    );
    expect(title["grid-row"]).toBe("1");
    expect(title["white-space"]).toBe("normal");

    const countdown = narrowDeclarations(
      ".rss-dashboard-downloads-list .rss-dashboard-downloads-row--episode .rss-dashboard-downloads-countdown",
    );
    expect(countdown["grid-row"]).toBe("2");
    expect(countdown["grid-column"]).toBe("2");

    const size = narrowDeclarations(
      ".rss-dashboard-downloads-list .rss-dashboard-downloads-row--episode .rss-dashboard-downloads-size",
    );
    expect(size["grid-row"]).toBe("2");
    expect(size["grid-column"]).toBe("2");

    const actions = narrowDeclarations(
      ".rss-dashboard-downloads-list .rss-dashboard-downloads-row--episode .rss-dashboard-downloads-actions",
    );
    expect(actions["grid-row"]).toBe("3");
    expect(actions["grid-column"]).toBe("2 / -1");
    expect(actions["justify-self"]).toBe("end");
    expect(actions["width"]).toBe("8rem");

    const actionButtons = narrowDeclarations(
      ".rss-dashboard-downloads-list .rss-dashboard-downloads-row--episode .rss-dashboard-downloads-actions button",
    );
    expect(actionButtons["min-height"]).toBe("36px");
  });

  it("keeps the narrow podcast group header on a contrasting theme surface", () => {
    const group = narrowDeclarations(
      ".rss-dashboard-downloads-list .rss-dashboard-downloads-row--group:not(:hover)",
    );

    expect(group["background"]).toBe("var(--background-secondary-alt)");
  });

  it("keeps the narrow row's rules above the desktop row without `!important`", () => {
    // Every narrow selector also names the list, so it outranks the four-track
    // row rule and the wide-window row keeps measuring exactly as it does now.
    const classes = (selector: string) =>
      (selector.match(/\.[A-Za-z0-9_-]+/g) ?? []).length;
    expect(
      classes(
        ".rss-dashboard-downloads-list .rss-dashboard-downloads-row--episode",
      ),
    ).toBeGreaterThan(classes(".rss-dashboard-downloads-row--episode"));
    expect(
      classes(
        ".rss-dashboard-downloads-list .rss-dashboard-downloads-row--episode .rss-dashboard-downloads-name",
      ),
    ).toBeGreaterThan(
      classes(
        ".rss-dashboard-downloads-row--episode .rss-dashboard-downloads-name",
      ),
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
