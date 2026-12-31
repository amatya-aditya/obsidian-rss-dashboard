import { readFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const playerStyles = path.resolve(
  testDir,
  "../../../src/styles/podcast-player.css",
);
const root = postcss.parse(readFileSync(playerStyles, "utf-8"));

/** Every declaration set for one selector, merged across rules. */
function declarationsFor(selector: string): Map<string, string> {
  const found = new Map<string, string>();
  root.walkRules((rule) => {
    const selectors = rule.selector
      .split(",")
      .map((entry) => entry.replace(/\s+/g, " ").trim());
    if (!selectors.includes(selector)) return;
    rule.walkDecls((decl) => {
      found.set(decl.prop, decl.value);
    });
  });
  return found;
}

const status = ".rss-reader-podcast-container .podcast-download-status";
const action = `${status}-action`;

describe("podcast player download status line", () => {
  it("stays out of the header until a state has something to say", () => {
    expect(declarationsFor(status).get("display")).toBe("none");
  });

  it("shows a transfer and a queued deletion on one wrapping line", () => {
    for (const state of ["is-transfer", "is-pending"]) {
      const declarations = declarationsFor(`${status}.${state}`);
      expect(declarations.get("display"), state).toBe("inline-flex");
    }
    // Wrapping keeps the action pill beside the text on wide panes and below it
    // on a narrow Reader panel, instead of scrolling sideways.
    expect(declarationsFor(status).get("flex-wrap")).toBe("wrap");
  });

  it("keeps the finished state's purple check untouched", () => {
    const downloaded = declarationsFor(`${status}.is-downloaded`);
    expect(downloaded.get("color")).toBe("var(--interactive-accent)");
    expect(downloaded.get("display")).toBe("inline-flex");
  });

  it("gives Cancel and Undo the playlist row's pill geometry", () => {
    const declarations = declarationsFor(action);
    expect(declarations.get("border-radius")).toBe("10px");
    expect(declarations.get("min-height")).toBe("28px");
    // The icon slot matches the row's 14px action icon.
    const iconDeclarations = declarationsFor(`${action} > svg`);
    expect(iconDeclarations.get("width")).toBe("14px");
    expect(iconDeclarations.get("height")).toBe("14px");
  });

  it("shows a hand cursor over the pill but not while it is disabled", () => {
    expect(declarationsFor(action).get("cursor")).toBe("pointer");
    expect(
      declarationsFor(`${action}[aria-disabled="true"]`).get("cursor"),
    ).toBe("default");
  });

  it("respects the [hidden] attribute the renderer sets", () => {
    expect(
      declarationsFor(
        ".rss-reader-podcast-container .podcast-download-status-icon[hidden]",
      ).get("display"),
    ).toBe("none");
  });

  it("declares no !important", () => {
    let important = 0;
    root.walkDecls((decl) => {
      if (decl.important) important += 1;
    });
    expect(important).toBe(0);
  });
});
