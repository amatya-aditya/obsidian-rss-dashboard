import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import postcss from "postcss";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const stylesheet = postcss.parse(
  readFileSync(
    path.resolve(testDir, "../../../src/styles/modals.css"),
    "utf-8",
  ),
);
const importOpmlStylesheet = postcss.parse(
  readFileSync(
    path.resolve(testDir, "../../../src/styles/import-opml-modal.css"),
    "utf-8",
  ),
);

function declarationsFor(selector: string): Map<string, string> {
  const declarations = new Map<string, string>();
  stylesheet.walkRules((rule) => {
    if (!rule.selectors.includes(selector)) return;
    rule.walkDecls((decl) => {
      declarations.set(decl.prop, decl.value);
      expect(decl.important).toBeFalsy();
    });
  });
  return declarations;
}

function topLevelDeclarationsFor(selector: string): Map<string, string> {
  const declarations = new Map<string, string>();
  stylesheet.each((node) => {
    if (node.type !== "rule" || !node.selectors.includes(selector)) return;
    node.walkDecls((decl) => {
      declarations.set(decl.prop, decl.value);
      expect(decl.important).toBeFalsy();
    });
  });
  return declarations;
}

function mediaDeclarationsFor(
  root: postcss.Root,
  query: string,
  selector: string,
): Map<string, string> {
  const declarations = new Map<string, string>();
  root.walkAtRules("media", (atRule) => {
    if (atRule.params.replace(/\s+/g, " ").trim() !== query) return;
    atRule.walkRules((rule) => {
      if (!rule.selectors.includes(selector)) return;
      rule.walkDecls((decl) => {
        declarations.set(decl.prop, decl.value);
        expect(decl.important).toBeFalsy();
      });
    });
  });
  return declarations;
}

describe("Confirmation modal button alignment", () => {
  it.each(["rss-max-items-apply-buttons", "rss-retention-change-buttons"])(
    "centers the %s row",
    (buttonsClass) => {
      const declarations = declarationsFor(
        `.rss-dashboard-modal .${buttonsClass}`,
      );

      expect(declarations.get("justify-content")).toBe("center");
    },
  );
});

describe("Shared modal button row", () => {
  it("wraps the row when the buttons do not fit side by side", () => {
    const declarations = topLevelDeclarationsFor(
      ".rss-dashboard-modal-buttons",
    );

    expect(declarations.get("flex-wrap")).toBe("wrap");
  });

  it("lets every button shrink and wrap its label instead of overlapping", () => {
    const declarations = topLevelDeclarationsFor(
      ".rss-dashboard-modal-buttons button",
    );

    expect(declarations.get("min-width")).toBe("0");
    expect(declarations.get("max-width")).toBe("100%");
    expect(declarations.get("height")).toBe("auto");
    expect(declarations.get("white-space")).toBe("normal");
    expect(declarations.get("overflow-wrap")).toBe("anywhere");
  });
});

describe("Confirm prompt buttons on phones", () => {
  it("stacks the confirm prompt buttons into a column on small screens", () => {
    const row = mediaDeclarationsFor(
      importOpmlStylesheet,
      "(max-width: 768px)",
      ".rss-dashboard-confirm-modal .rss-dashboard-modal-buttons",
    );

    expect(row.get("flex-direction")).toBe("column");
  });

  it("gives each stacked confirm button the full row width", () => {
    const buttons = mediaDeclarationsFor(
      importOpmlStylesheet,
      "(max-width: 768px)",
      ".rss-dashboard-confirm-modal .rss-dashboard-modal-buttons button",
    );

    expect(buttons.get("width")).toBe("100%");
  });
});

describe("Storage upgrade modal buttons", () => {
  it("wraps the button row", () => {
    const declarations = declarationsFor(
      ".rss-dashboard-storage-migration-modal .rss-dashboard-modal-buttons",
    );

    expect(declarations.get("flex-wrap")).toBe("wrap");
  });

  it("lets button labels wrap inside the button", () => {
    const declarations = declarationsFor(
      ".rss-dashboard-storage-migration-modal .rss-dashboard-modal-buttons button",
    );

    expect(declarations.get("white-space")).toBe("normal");
    expect(declarations.get("height")).toBe("auto");
    expect(declarations.get("max-width")).toBe("100%");
  });
});
