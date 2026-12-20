import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/styles/settings.css", "utf8");
const rule =
  /\.rss-dashboard-storage-health\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";

describe("storage health report styles", () => {
  it("lines up with the setting rows and uses their description size", () => {
    expect(rule).toContain("padding-inline: var(--size-4-5);");
    expect(rule).toContain("font-size: var(--font-ui-smaller);");
  });
});
