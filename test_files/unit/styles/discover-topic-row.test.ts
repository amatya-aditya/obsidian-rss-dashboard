import { readFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const stylesheet = readFileSync(
  path.resolve(testDir, "../../../src/styles/discover.css"),
  "utf-8",
);

describe("Discover topic row stylesheet (#2322)", () => {
  it("wraps the topics only for a mouse, and never over the whole page", () => {
    const wrapping: { media: string; maxHeight: string | undefined }[] = [];
    postcss.parse(stylesheet).walkRules((rule) => {
      if (!rule.selector.includes("rss-dashboard-discover-topics")) return;
      const values = new Map<string, string>();
      rule.walkDecls(({ prop, value }) => void values.set(prop, value));
      if (values.get("flex-wrap") !== "wrap") return;
      const { parent } = rule;
      wrapping.push({
        media:
          parent?.type === "atrule" ? (parent as postcss.AtRule).params : "",
        maxHeight: values.get("max-height"),
      });
    });

    expect(wrapping).toEqual([
      { media: "(hover: hover) and (pointer: fine)", maxHeight: "40%" },
    ]);
  });
});
