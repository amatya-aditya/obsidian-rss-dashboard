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

/** The declarations of every rule with exactly this selector. */
function declarationsOf(file: string, wanted: string): Map<string, string> {
  const declarations = new Map<string, string>();
  postcss.parse(readFileSync(file, "utf-8")).walkRules((rule) => {
    if (rule.selector.replace(/\s+/g, " ").trim() !== wanted) return;
    if (rule.parent?.type !== "root") return;
    rule.each((node) => {
      if (node.type === "decl") declarations.set(node.prop, node.value);
    });
  });
  return declarations;
}

describe("podcast episode row responsive layout", () => {
  it("gives the title the width that the queue button leaves", () => {
    const row = declarationsOf(
      playerStyles,
      ".rss-reader-podcast-container .episode-list-row-container .episode-list-row",
    );
    expect(row.get("flex")).toBe("1 1 0");
    expect(row.get("min-width")).toBe("0");
    expect(row.get("white-space")).toBe("normal");
  });

  it("puts a running download on its own line below the episode", () => {
    const container = declarationsOf(
      playerStyles,
      ".rss-reader-podcast-container .episode-list-row-container",
    );
    expect(container.get("flex-wrap")).toBe("wrap");
    const transfer = declarationsOf(
      playerStyles,
      ".rss-reader-podcast-container .episode-list-audio-transfer",
    );
    expect(transfer.get("flex")).toBe("0 0 100%");
  });

  it("draws no box around an episode in any podcast theme", () => {
    const boxed: string[] = [];
    for (const file of [playerStyles, podcastThemeStyles]) {
      postcss.parse(readFileSync(file, "utf-8")).walkRules((rule) => {
        if (!/\.episode-list-row-container[^\s]*$/.test(rule.selector)) return;
        rule.walkDecls(/^(border|border-color|box-shadow)$/, () => {
          boxed.push(rule.selector);
        });
      });
    }
    expect(boxed).toEqual([]);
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

  it("styles the player download confirmation purple", () => {
    const root = postcss.parse(readFileSync(playerStyles, "utf-8"));
    const declarations = new Map<string, string>();
    root.walkRules((rule) => {
      const selector = rule.selector.replace(/\s+/g, " ").trim();
      if (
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
