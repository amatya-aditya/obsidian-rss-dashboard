import { readFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

// jsdom lays nothing out, so the Podcast audio folder row's box is pinned as a
// stylesheet contract, the way the other settings-row regressions are.
//
// Why (#1937): at a 1440px window the settings pane saturates at 688px and the
// row's text field kept its ~166px content width for a 28-character path
// ("RSS Dashboard/Saved podcasts", 198px of text). A text input scrolls its tail
// away instead of ellipsizing, so nothing on screen showed the loss and the
// settings-layout sweep only reported it as "input loses 34px".
const testDir = path.dirname(fileURLToPath(import.meta.url));
const settingsCss = path.resolve(testDir, "../../../src/styles/settings.css");

/** The label/help-above-control row used by the folder path fields. */
const FULL_WIDTH_ROW = normalize(".rss-dashboard-settings-full-width");

/** The label/help-plus-control row shared by every reviewed settings tab. */
const CONTROL = normalize(
  ".rss-dashboard-settings-reviewed .setting-item-control",
);

/** The bare text field this row places beside its button. */
const FIELD = normalize(
  `.rss-dashboard-settings-reviewed .rss-dashboard-settings-full-width .setting-item-control > input[type="text"]`,
);

/** The button that shares the control with it. */
const BUTTON = normalize(`${CONTROL} > :is(select, button)`);

/** What the fixture value needs, in CSS px, at the app's default type size. */
const VALUE_WIDTH = 198;

/**
 * Obsidian 1.15.1 desktop renders a 15px root font: the row's `15rem` basis
 * resolves to 225px in `getComputedStyle(field).flex`. The fixture path's 198px
 * of text was measured at that same type size, so `rem` converts at 15px here
 * rather than at the browser's 16px default. Re-measure both numbers together
 * if the app's base font size changes.
 */
const ROOT_FONT_PX = 15;

interface Declaration {
  prop: string;
  value: string;
  important: boolean;
}

interface StyleRule {
  selector: string;
  declarations: Declaration[];
  /** At-rule params wrapping the rule, outermost first. */
  atRules: string[];
}

function normalize(selector: string): string {
  return selector
    .replace(/\s+/g, " ")
    .replace(/\(\s+/g, "(")
    .replace(/\s+\)/g, ")")
    .replace(/\s*,\s*/g, ", ")
    .trim();
}

let cachedRules: StyleRule[] | undefined;

function parsedRules(): StyleRule[] {
  cachedRules ??= parseSettings();
  return cachedRules;
}

function parseSettings(): StyleRule[] {
  const root = postcss.parse(readFileSync(settingsCss, "utf-8"));
  const rules: StyleRule[] = [];
  root.walkRules((rule) => {
    const atRules: string[] = [];
    let ancestor:
      { type: string; params?: string; parent?: unknown } | undefined =
      rule.parent;
    while (ancestor && ancestor.type !== "root") {
      if (ancestor.type === "atrule" && ancestor.params) {
        atRules.unshift(ancestor.params);
      }
      ancestor = ancestor.parent as typeof ancestor;
    }
    const declarations: Declaration[] = [];
    rule.each((node) => {
      if (node.type !== "decl") return;
      declarations.push({
        prop: node.prop,
        value: node.value.replace(/\s+/g, " ").trim(),
        important: node.important === true,
      });
    });
    for (const selector of rule.selectors ?? []) {
      rules.push({ selector: normalize(selector), declarations, atRules });
    }
  });
  return rules;
}

function rulesFor(selector: string): StyleRule[] {
  return parsedRules().filter((rule) => rule.selector === selector);
}

function describeRule(rule: StyleRule): string {
  const context = rule.atRules.map((params) => `@${params} `).join("");
  const body = rule.declarations
    .map(
      (decl) =>
        `${decl.prop}: ${decl.value}${decl.important ? " !important" : ""}`,
    )
    .join("; ");
  return `settings.css: ${context}${rule.selector} { ${body} }`;
}

/**
 * The declarations that apply to the selector in any at-rule context, last one
 * wins in source order. Media and container queries are treated as applying,
 * which is the safe direction: every pane width the settings-layout sweep visits
 * has to satisfy these declarations, so a conditional override placed after the
 * rule cannot slip past.
 */
function resolvedDeclarations(selector: string): Declaration[] {
  const resolved = new Map<string, Declaration>();
  for (const rule of rulesFor(selector)) {
    for (const decl of rule.declarations) resolved.set(decl.prop, decl);
  }
  return [...resolved.values()];
}

function declaration(selector: string, prop: string): Declaration | undefined {
  return resolvedDeclarations(selector).find((decl) => decl.prop === prop);
}

/** `flex` shorthand or its longhands, as grow/shrink/basis. */
function flexOf(declarations: Declaration[]): {
  grow: number;
  shrink: number;
  basis: string;
} {
  const shorthand = declarations.find((decl) => decl.prop === "flex");
  if (shorthand) {
    const [grow, shrink, ...rest] = shorthand.value.split(" ");
    return {
      grow: Number(grow),
      shrink: shrink === undefined ? 1 : Number(shrink),
      basis: rest.join(" "),
    };
  }
  return {
    grow: Number(
      declarations.find((decl) => decl.prop === "flex-grow")?.value ?? 0,
    ),
    shrink: Number(
      declarations.find((decl) => decl.prop === "flex-shrink")?.value ?? 1,
    ),
    basis:
      declarations.find((decl) => decl.prop === "flex-basis")?.value ?? "auto",
  };
}

/** A length in CSS px at the app's 15px root font size, when it is one. */
function toPx(value: string): number | undefined {
  const match = /^(-?\d*\.?\d+)(px|rem)$/.exec(value.trim());
  if (!match) return undefined;
  const number = Number(match[1]);
  return match[2] === "rem" ? number * ROOT_FONT_PX : number;
}

describe("Podcast audio folder field", () => {
  it("keeps a basis wide enough for the path while the button shares its line", () => {
    const declarations = resolvedDeclarations(FIELD);
    const rule: StyleRule = { selector: FIELD, declarations, atRules: [] };

    expect(
      declarations.length,
      `${FIELD} has no rule of its own; the row keeps the field's ~166px ` +
        `content width instead of the ${VALUE_WIDTH}px the value needs`,
    ).toBeGreaterThan(0);

    const { grow, basis } = flexOf(declarations);
    const basisPx = toPx(basis);

    expect(
      basisPx,
      `the field's flex-basis must be a measurable length: ${describeRule(rule)}`,
    ).toBeDefined();
    expect(
      grow,
      `the field must grow into the control: ${describeRule(rule)}`,
    ).toBeGreaterThan(0);
    expect(
      basisPx,
      `the field's basis must hold the ${VALUE_WIDTH}px fixture path while it ` +
        "shares the line with the button",
    ).toBeGreaterThanOrEqual(VALUE_WIDTH);
  });

  it("keeps that basis in every at-rule context, not just the unconditional cascade", () => {
    const withFlex = rulesFor(FIELD)
      .filter((rule) => rule.declarations.some((decl) => decl.prop === "flex"))
      .map((rule) => ({ rule, flex: flexOf(rule.declarations) }));

    expect(withFlex.length).toBeGreaterThan(0);
    for (const { rule, flex } of withFlex) {
      expect(flex.grow, describeRule(rule)).toBeGreaterThan(0);
      expect(toPx(flex.basis), describeRule(rule)).toBeGreaterThanOrEqual(
        VALUE_WIDTH,
      );
    }
  });

  it("lets the field shrink when the button drops below it", () => {
    expect(
      declaration(FIELD, "min-width")?.value,
      `${FIELD} must allow shrinking inside a wrapped control, or the field ` +
        "keeps its own width and overflows the row",
    ).toBe("0");
  });

  it("caps the field at the control width, not at a narrower pixel width", () => {
    const caps = resolvedDeclarations(FIELD).filter(
      (decl) => decl.prop === "max-width" || decl.prop === "width",
    );

    for (const cap of caps) {
      const px = toPx(cap.value);
      expect(
        px === undefined || px >= VALUE_WIDTH,
        `settings.css: ${FIELD} { ${cap.prop}: ${cap.value} } caps the field ` +
          "below the value it must show",
      ).toBe(true);
    }
  });

  it("wraps the button under the field instead of squeezing the field", () => {
    expect(declaration(CONTROL, "flex-wrap")?.value).toBe("wrap");
    expect(
      declaration(BUTTON, "flex")?.value,
      "the button keeps its label width so the field, not the button, takes " +
        "the row's spare width",
    ).toBe("0 0 auto");
  });

  it("keeps the field in a label-above-control row", () => {
    const stacks = rulesFor(
      normalize(
        ".rss-dashboard-settings-reviewed :is(.rss-dashboard-settings-slider, .rss-dashboard-settings-full-width).setting-item",
      ),
    ).some((rule) =>
      rule.declarations.some(
        (decl) => decl.prop === "flex-direction" && decl.value === "column",
      ),
    );

    expect(stacks, `${FULL_WIDTH_ROW} rows stack their control below`).toBe(
      true,
    );
  });

  it("adds no !important to the row's layout", () => {
    const important = [FIELD, CONTROL, BUTTON].flatMap((selector) =>
      rulesFor(selector).flatMap((rule) =>
        rule.declarations
          .filter((decl) => decl.important)
          .map(
            (decl) =>
              `${rule.selector} { ${decl.prop}: ${decl.value} !important }`,
          ),
      ),
    );

    expect(important).toEqual([]);
  });
});
