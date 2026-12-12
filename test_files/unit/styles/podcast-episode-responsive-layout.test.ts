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
const podcastThemeStyles = path.resolve(
  testDir,
  "../../../src/styles/podcast-themes.css",
);
const listSelector = ".rss-reader-podcast-container .episode-list";
// The phone-width rules name the section as well, which is what lets them beat
// the row's own three-class base rules without `!important`.
const phoneRowScope =
  ".rss-reader-podcast-container .podcast-episode-list-section .episode-list-row-container";

/** Declarations of every rule inside the phone-width media block, by selector. */
function phoneWidthDeclarations(
  root: postcss.Root,
): Map<string, Map<string, string>> {
  const bySelector = new Map<string, Map<string, string>>();
  root.walkAtRules("media", (media) => {
    if (!/max-width:\s*480px/.test(media.params)) return;
    media.walkRules((rule) => {
      const selector = rule.selector.replace(/\s+/g, " ").trim();
      const declarations =
        bySelector.get(selector) ?? new Map<string, string>();
      rule.walkDecls((decl) => {
        declarations.set(decl.prop, decl.value);
      });
      bySelector.set(selector, declarations);
    });
  });
  return bySelector;
}

/** Class-level specificity, the part that decides between these selectors. */
function classLevelSpecificity(selector: string): number {
  return (selector.match(/\.[A-Za-z0-9_-]+|\[[^\]]+\]/g) ?? []).length;
}

describe("podcast episode row responsive layout", () => {
  it("wraps the action under episode details on narrow panes without forcing overflow", () => {
    const root = postcss.parse(readFileSync(playerStyles, "utf-8"));
    const phone = phoneWidthDeclarations(root);

    const container = phone.get(phoneRowScope);
    expect(container?.get("flex-direction")).toBe("column");
    // `wrap` on a height-capped column box turned the action into a second
    // column outside the card.
    expect(container?.get("flex-wrap")).toBe("nowrap");
    // The list caps its own height, so a shrinking card painted its own action
    // outside its border.
    expect(container?.get("flex")).toBe("none");
    expect(container?.get("min-width")).toBe("0");

    const row = phone.get(`${phoneRowScope} > .episode-list-row`);
    // One track below the cover: the title gets the container's whole width
    // instead of the sliver the audio action left it.
    expect(row?.get("grid-template-columns")).toBe("minmax(0, 1fr)");
    expect(row?.get("flex")).toBe("0 0 auto");
    expect(row?.get("width")).toBe("100%");

    const action = phone.get(
      `${phoneRowScope} > :is(.episode-list-audio-action, .episode-list-audio-transfer)`,
    );
    expect(action?.get("align-self")).toBe("flex-end");
    expect(action?.get("margin-inline-start")).toBe("0");
    expect(action?.get("max-inline-size")).toBe("100%");

    let listHasForcedWidth = false;
    root.walkRules((rule) => {
      if (rule.selector.replace(/\s+/g, " ").trim() !== listSelector) return;
      listHasForcedWidth =
        rule.nodes?.some(
          (decl) => decl.type === "decl" && decl.prop === "min-width",
        ) ?? false;
    });
    expect(listHasForcedWidth).toBe(false);
  });

  // The 400px override this replaces carried the same three classes as the base
  // row rule and sat above it in the file, so the base `flex: 1 1 0` still won:
  // at 390px the row kept only the width the audio action left and its title
  // track collapsed to 13px (#1758). Order decides between equal selectors, so
  // the phone rules have to be strictly more specific.
  it("scopes the phone row so it outranks the row's own flex basis", () => {
    const root = postcss.parse(readFileSync(playerStyles, "utf-8"));
    const baseSelector =
      ".rss-reader-podcast-container .episode-list-row-container .episode-list-row";
    const base = new Map<string, string>();
    root.walkRules((rule) => {
      if (rule.selector.replace(/\s+/g, " ").trim() !== baseSelector) return;
      rule.walkDecls((decl) => {
        base.set(decl.prop, decl.value);
      });
    });
    expect(base.get("flex")).toBe("1 1 0");

    const phoneSelector = `${phoneRowScope} > .episode-list-row`;
    const phone = phoneWidthDeclarations(root);
    expect(phone.get(phoneSelector)?.get("flex")).toBe("0 0 auto");
    expect(classLevelSpecificity(phoneSelector)).toBeGreaterThan(
      classLevelSpecificity(baseSelector),
    );
  });

  it("gives the selected row a full accent outline and secondary surface", () => {
    const root = postcss.parse(readFileSync(playerStyles, "utf-8"));
    const declarations = new Map<string, string>();
    root.walkRules((rule) => {
      if (
        rule.selector.replace(/\s+/g, " ").trim() !==
        ".rss-reader-podcast-container .podcast-episode-list-section[data-podcast-theme] .episode-list-row-container.active"
      ) {
        return;
      }
      rule.walkDecls((decl) => {
        declarations.set(decl.prop, decl.value);
      });
    });

    expect(declarations.get("border")).toBe(
      "1px solid var(--interactive-accent)",
    );
    expect(declarations.get("background")).toBe("var(--background-secondary)");
    expect(declarations.get("box-shadow")).toContain(
      "var(--interactive-accent)",
    );
  });

  it("keeps the original tinted selected surface and thin border in the Obsidian podcast theme", () => {
    const root = postcss.parse(readFileSync(podcastThemeStyles, "utf-8"));
    const selected =
      '.rss-reader-podcast-container .podcast-episode-list-section[data-podcast-theme="obsidian"] .episode-list-row-container.active';
    const declarations = new Map<string, string>();
    root.walkRules((rule) => {
      if (rule.selector.replace(/\s+/g, " ").trim() !== selected) return;
      rule.walkDecls((decl) => {
        declarations.set(decl.prop, decl.value);
      });
    });

    expect(declarations.get("background")).toBe(
      "rgba(var(--interactive-accent-rgb, 72, 120, 240), 0.1)",
    );
    expect(declarations.get("border-color")).toBe("var(--interactive-accent)");
    expect(declarations.get("box-shadow")).toBe("none");
  });

  it("keeps Minimal playlist rows as rounded gray cards with a full selected outline", () => {
    const root = postcss.parse(readFileSync(podcastThemeStyles, "utf-8"));
    const rowSelector =
      '.rss-reader-podcast-container .podcast-episode-list-section[data-podcast-theme="minimal"] .episode-list-row-container';
    const activeRowSelector = `${rowSelector}.active`;
    const declarationsBySelector = new Map<string, Map<string, string>>();

    root.walkRules((rule) => {
      const selector = rule.selector.replace(/\s+/g, " ").trim();
      if (selector !== rowSelector && selector !== activeRowSelector) return;

      const declarations = declarationsBySelector.get(selector) ?? new Map();
      rule.walkDecls((decl) => {
        declarations.set(decl.prop, decl.value);
      });
      declarationsBySelector.set(selector, declarations);
    });

    const rowDeclarations = declarationsBySelector.get(rowSelector);
    expect(rowDeclarations?.get("background")).toBe(
      "var(--background-primary)",
    );
    expect(rowDeclarations?.get("border")).toBe(
      "1px solid var(--background-modifier-border)",
    );
    expect(rowDeclarations?.get("border-radius")).toBe("14px");

    const activeRowDeclarations = declarationsBySelector.get(activeRowSelector);
    expect(activeRowDeclarations?.get("background")).toBe(
      "var(--background-secondary)",
    );
    expect(activeRowDeclarations?.get("border")).toBe(
      "1px solid var(--interactive-accent)",
    );
    expect(activeRowDeclarations?.get("box-shadow")).toContain(
      "var(--interactive-accent)",
    );
  });

  it("keeps Download and Delete on the same rounded gray action surface", () => {
    const root = postcss.parse(readFileSync(playerStyles, "utf-8"));
    const actionSelector =
      ".rss-reader-podcast-container .episode-list-audio-action";
    const deleteSelector = `${actionSelector}.is-delete`;
    const declarationsBySelector = new Map<string, Map<string, string>>();

    root.walkRules((rule) => {
      const selector = rule.selector.replace(/\s+/g, " ").trim();
      if (selector !== actionSelector && selector !== deleteSelector) return;
      if (rule.parent?.type !== "root") return;

      const declarations = declarationsBySelector.get(selector) ?? new Map();
      rule.walkDecls((decl) => {
        declarations.set(decl.prop, decl.value);
      });
      declarationsBySelector.set(selector, declarations);
    });

    const actionDeclarations = declarationsBySelector.get(actionSelector);
    expect(actionDeclarations?.get("background")).toBe(
      "var(--interactive-normal)",
    );
    expect(actionDeclarations?.get("border-radius")).toBe("10px");
    expect(actionDeclarations?.get("inline-size")).toBe(
      "max(84px, 5em + 32px)",
    );
    expect(actionDeclarations?.get("padding")).toBe("6px");
    expect(actionDeclarations?.get("min-height")).toBe("33px");

    const deleteDeclarations = declarationsBySelector.get(deleteSelector);
    expect(deleteDeclarations?.has("background")).toBe(false);
    expect(deleteDeclarations?.has("border-radius")).toBe(false);
    expect(deleteDeclarations?.get("color")).toBe("var(--text-error)");
  });

  it("gives each podcast theme its own Episode details disclosure colors", () => {
    const fills = new Map<string, string>();
    const themes = postcss.parse(readFileSync(podcastThemeStyles, "utf-8"));
    themes.walkRules((rule) => {
      const selector = rule.selector.replace(/\s+/g, " ").trim();
      const match = selector.match(
        /data-podcast-theme="([^"]+)".*\.podcast-episode-details.* > summary(:hover)?$/,
      );
      if (!match) return;
      rule.walkDecls("background", (decl) => {
        fills.set(match[1] + (match[2] ?? ""), decl.value);
      });
    });

    expect(fills.get("obsidian")).toBe("var(--background-primary)");
    expect(fills.get("obsidian:hover")).toBe(
      "var(--background-modifier-hover)",
    );
    expect(fills.get("minimal")).toBe("transparent");
    expect(fills.get("spotify")).toBe("#282828");
    expect(fills.size).toBe(20);
  });

  it("styles Delete as a red action and the player download confirmation purple", () => {
    const root = postcss.parse(readFileSync(playerStyles, "utf-8"));
    const declarations = new Map<string, string>();
    root.walkRules((rule) => {
      const selector = rule.selector.replace(/\s+/g, " ").trim();
      if (
        selector !==
          ".rss-reader-podcast-container .episode-list-audio-action.is-delete" &&
        selector !==
          ".rss-reader-podcast-container .podcast-download-status.is-downloaded"
      ) {
        return;
      }
      rule.walkDecls((decl) => {
        declarations.set(`${selector}|${decl.prop}`, decl.value);
      });
    });

    expect(
      declarations.get(
        ".rss-reader-podcast-container .episode-list-audio-action.is-delete|color",
      ),
    ).toBe("var(--text-error)");
    expect(
      declarations.get(
        ".rss-reader-podcast-container .podcast-download-status.is-downloaded|color",
      ),
    ).toBe("var(--interactive-accent)");
    const iconDeclarations = new Map<string, string>();
    root.walkRules((rule) => {
      if (
        rule.selector.replace(/\s+/g, " ").trim() !==
        ".rss-reader-podcast-container .podcast-download-status-icon"
      ) {
        return;
      }
      rule.walkDecls((decl) => {
        iconDeclarations.set(decl.prop, decl.value);
      });
    });
    expect(iconDeclarations.get("border-radius")).toBe("50%");
    expect(iconDeclarations.get("background")).toBe(
      "var(--interactive-accent)",
    );
  });
});
