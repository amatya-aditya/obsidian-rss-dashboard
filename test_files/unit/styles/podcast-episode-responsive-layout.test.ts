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
  it("keeps the row wide enough for episode text and its action at phone widths", () => {
    const root = postcss.parse(readFileSync(playerStyles, "utf-8"));
    let rowMinWidth: number | undefined;
    let listMinWidth: number | undefined;
    let infoWidth: number | undefined;
    let actionWidth: number | undefined;

    root.walkAtRules("media", (media) => {
      if (!/max-width:\s*400px/.test(media.params)) return;
      media.walkRules(rowSelector, (rule) => {
        rule.walkDecls("min-width", (decl) => {
          const value = Number.parseFloat(decl.value);
          if (Number.isFinite(value)) rowMinWidth = value;
        });
      });
      media.walkRules(listSelector, (rule) => {
        rule.walkDecls("min-width", (decl) => {
          const value = Number.parseFloat(decl.value);
          if (Number.isFinite(value)) listMinWidth = value;
        });
      });
      media.walkRules(
        ".rss-reader-podcast-container .episode-list-row-info",
        (rule) => {
          rule.walkDecls("width", (decl) => {
            const value = Number.parseFloat(decl.value);
            if (Number.isFinite(value)) infoWidth = value;
          });
        },
      );
      media.walkRules((rule) => {
        const selector = rule.selector.replace(/\s+/g, " ").trim();
        if (
          selector !==
          ".rss-reader-podcast-container .episode-list-row-container .episode-list-audio-action"
        ) {
          return;
        }
        rule.walkDecls("width", (decl) => {
          const value = Number.parseFloat(decl.value);
          if (Number.isFinite(value)) actionWidth = value;
        });
      });
    });

    // 60px cover + 16px content gap + 84px info + 8px action gap + 72px
    // button + 24px horizontal padding + 2px border fit within 270px.
    expect(rowMinWidth).toBeGreaterThanOrEqual(270);
    expect(listMinWidth).toBeGreaterThanOrEqual(270);
    expect(infoWidth).toBe(84);
    expect(actionWidth).toBe(72);
  });
});
