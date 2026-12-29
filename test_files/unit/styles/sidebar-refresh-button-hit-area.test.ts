import { readFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const stylesheet = postcss.parse(
  readFileSync(
    path.resolve(testDir, "../../../src/styles/sidebar.css"),
    "utf-8",
  ),
);
const BUTTON =
  ".rss-dashboard-all-feeds-button button.rss-dashboard-all-feeds-icon";

function touchDeclarations(selector: string): Map<string, string> {
  const declarations = new Map<string, string>();
  stylesheet.walkAtRules("media", (media) => {
    if (!media.params.includes("(pointer: coarse)")) return;
    media.walkRules((rule) => {
      const selectors = rule.selectors.map((name) =>
        name.replace(/\s+/g, " ").trim(),
      );
      if (!selectors.includes(selector)) return;
      rule.walkDecls(({ prop, value }) => {
        declarations.set(prop, value);
      });
    });
  });
  return declarations;
}

const px = (value: string | undefined): number => parseInt(value ?? "", 10);

describe("Refresh button beside All feeds on touch screens (#2365)", () => {
  it("has a 20px icon in a target of at least 44x44 that ends at the label", () => {
    const button = touchDeclarations(BUTTON);
    const [vertical, horizontal] = (
      touchDeclarations(`${BUTTON}::after`).get("inset") ?? ""
    )
      .split(" ")
      .map((value) => -px(value));

    expect(touchDeclarations(`${BUTTON} svg`).get("width")).toBe("20px");
    expect(px(button.get("height")) + 2 * (vertical ?? 0)).toBe(44);
    // The phone drawer shows only 8px of the part left of the icon.
    expect(8 + px(button.get("width")) + (horizontal ?? 0)).toBe(44);
    // The label starts 2px into its container, after the button's margin.
    expect(horizontal).toBe(px(button.get("margin-right")) + 2);
  });

  it("keeps the Queue label in line with the All feeds label", () => {
    const button = touchDeclarations(BUTTON);
    const queueIcon = touchDeclarations(
      ".rss-dashboard-all-feeds-button .rss-dashboard-queue-button-icon",
    );

    expect(16 + px(queueIcon.get("margin-right"))).toBe(
      px(button.get("margin-left")) +
        px(button.get("width")) +
        px(button.get("margin-right")),
    );
  });
});
