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
// The narrow-container rules name the section as well, which lets them beat
// the row's base rules without `!important`.
const narrowRowScope =
  ".rss-reader-podcast-container .podcast-episode-list-section .episode-list-row-container";

/** Declarations of every rule inside the narrow-container query, by selector. */
function narrowContainerDeclarations(
  root: postcss.Root,
): Map<string, Map<string, string>> {
  const bySelector = new Map<string, Map<string, string>>();
  root.walkAtRules("container", (container) => {
    if (!/max-width:\s*480px/.test(container.params)) return;
    container.walkRules((rule) => {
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
  it("keeps artwork beside episode details and moves audio actions below on narrow panes", () => {
    const root = postcss.parse(readFileSync(playerStyles, "utf-8"));
    const narrow = narrowContainerDeclarations(root);

    const section = new Map<string, string>();
    root.walkRules((rule) => {
      if (
        rule.selector.replace(/\s+/g, " ").trim() !==
        ".rss-reader-podcast-container .podcast-episode-list-section"
      )
        return;
      rule.walkDecls((decl) => {
        section.set(decl.prop, decl.value);
      });
    });
    expect(section.get("container-type")).toBe("inline-size");

    const container = narrow.get(narrowRowScope);
    expect(container?.get("flex-direction")).toBe("column");
    expect(container?.get("flex-wrap")).toBe("nowrap");
    expect(container?.get("flex")).toBe("none");
    expect(container?.get("min-width")).toBe("0");
    expect(container?.get("padding")).toBe("8px");

    const row = narrow.get(`${narrowRowScope} > .episode-list-row`);
    expect(row?.get("grid-template-columns")).toBe("48px minmax(0, 1fr)");
    expect(row?.get("flex")).toBe("0 0 auto");
    expect(row?.get("width")).toBe("100%");

    const cover = narrow.get(
      ".rss-reader-podcast-container .podcast-episode-list-section :is(.episode-list-cover, .episode-list-cover-placeholder)",
    );
    expect(cover?.get("width")).toBe("48px");
    expect(cover?.get("height")).toBe("48px");

    const title = narrow.get(
      ".rss-reader-podcast-container .podcast-episode-list-section .episode-list-row-title",
    );
    expect(title?.get("-webkit-line-clamp")).toBe("3");

    const action = narrow.get(`${narrowRowScope} > .episode-list-audio-action`);
    expect(action?.get("align-self")).toBe("flex-end");
    expect(action?.get("inline-size")).toBe("96px");
    expect(action?.get("min-height")).toBe("44px");
    expect(action?.has("border-top")).toBe(false);

    const touchTarget = narrow.get(
      ".rss-reader-podcast-container .podcast-episode-list-section .episode-list-audio-action",
    );
    expect(touchTarget?.get("height")).toBe("44px");
    expect(touchTarget?.get("min-height")).toBe("44px");

    const actionSurface = narrow.get(
      ".rss-reader-podcast-container .podcast-episode-list-section .episode-list-audio-action::before",
    );
    expect(actionSurface?.get("inset")).toBe("6px 0");
    expect(actionSurface?.get("border-radius")).toBe("6px");

    const transfer = narrow.get(
      `${narrowRowScope} > .episode-list-audio-transfer`,
    );
    expect(transfer?.get("inline-size")).toBe("100%");
    expect(transfer?.get("flex-direction")).toBe("column");
    expect(transfer?.get("align-items")).toBe("stretch");
    const progress = narrow.get(
      ".rss-reader-podcast-container .podcast-episode-list-section .episode-list-audio-transfer .episode-list-audio-progress",
    );
    expect(progress?.get("inline-size")).toBe("100%");
    expect(progress?.get("overflow-wrap")).toBe("break-word");
    const cancelAction = narrow.get(
      ".rss-reader-podcast-container .podcast-episode-list-section .episode-list-audio-transfer .episode-list-audio-action",
    );
    expect(cancelAction?.get("align-self")).toBe("flex-end");
    expect(cancelAction?.get("inline-size")).toBe("96px");
    expect(cancelAction?.get("min-height")).toBe("44px");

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

  it("scopes the narrow row so it outranks the row's own flex basis", () => {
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

    const narrowSelector = `${narrowRowScope} > .episode-list-row`;
    const narrow = narrowContainerDeclarations(root);
    expect(narrow.get(narrowSelector)?.get("flex")).toBe("0 0 auto");
    expect(classLevelSpecificity(narrowSelector)).toBeGreaterThan(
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
