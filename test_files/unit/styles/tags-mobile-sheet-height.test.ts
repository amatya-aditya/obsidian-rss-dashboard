import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

const css = readFileSync(
  join(__dirname, "../../../src/styles/dropdown-portal.css"),
  "utf-8",
);

describe("Tags sheet height on a phone (#2206)", () => {
  it("leaves room for both system bars, so Done stays on screen", () => {
    const rule = /\n\.rss-dashboard-tags-mobile-sheet \{([^}]*)\}/.exec(css);
    const maxHeight = /max-height:([^;]*);/.exec(rule?.[1] ?? "")?.[1] ?? "";

    expect(maxHeight).toContain("--safe-area-inset-bottom");
    expect(maxHeight).toContain("--safe-area-inset-top");
  });
});
