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
const rowSelector = ".rss-reader-podcast-container .episode-list-row-container";
const listSelector = ".rss-reader-podcast-container .episode-list";

describe("podcast episode row responsive layout", () => {
  it("wraps the action under episode details on narrow panes without forcing overflow", () => {
    const root = postcss.parse(readFileSync(playerStyles, "utf-8"));
    const responsiveDecls = new Map<string, string>();

    root.walkAtRules("media", (media) => {
      if (!/max-width:\s*400px/.test(media.params)) return;
      media.walkRules((rule) => {
        if (
          rule.selector.replace(/\s+/g, " ").trim() !==
          `${rowSelector} .episode-list-row`
        ) {
          return;
        }
        rule.walkDecls((decl) => {
          responsiveDecls.set(decl.prop, decl.value);
        });
      });
      media.walkRules((rule) => {
        const selector = rule.selector.replace(/\s+/g, " ").trim();
        if (
          selector !==
          ".rss-reader-podcast-container .episode-list-row-container .episode-list-audio-action"
        ) {
          return;
        }
        rule.walkDecls((decl) => {
          responsiveDecls.set(`action-${decl.prop}`, decl.value);
        });
      });
    });

    expect(responsiveDecls.get("flex")).toBe("1 1 100%");
    expect(responsiveDecls.get("action-margin-inline-start")).toBe("76px");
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
