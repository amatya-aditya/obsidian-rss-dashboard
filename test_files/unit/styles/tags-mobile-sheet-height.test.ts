import { App } from "obsidian";
import { readFileSync } from "fs";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../../../src/types/types";
import { createTagsDropdownPortal } from "../../../src/utils/tags-dropdown-portal";
import { buildArticle } from "../components/article-list-harness";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

const css = readFileSync(
  join(__dirname, "../../../src/styles/dropdown-portal.css"),
  "utf-8",
);

describe("Tags sheet height on a phone (#2206)", () => {
  beforeEach(() => {
    installObsidianDomPolyfills();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.empty();
  });

  it("gives the sheet a height that leaves room for both system bars", () => {
    vi.spyOn(window, "matchMedia").mockReturnValue({
      matches: true,
    } as MediaQueryList);
    const anchor = document.body.createEl("button");
    const setProperty = vi.spyOn(CSSStyleDeclaration.prototype, "setProperty");

    const close = createTagsDropdownPortal({
      app: new App(),
      anchor,
      settings: structuredClone(DEFAULT_SETTINGS),
      item: buildArticle(),
      onTagAssignmentChange: vi.fn(),
    });

    // jsdom drops var() in a length, so the value is read where it is set.
    const height = setProperty.mock.calls.find(
      ([name]) => name === "max-height",
    )?.[1];
    expect(height).toContain(`${window.innerHeight - 16}px - `);
    expect(height).toContain("--safe-area-inset-top");
    expect(height).toContain("--safe-area-inset-bottom");
    close();
  });

  it("says the same in the stylesheet", () => {
    const rule = /\n\.rss-dashboard-tags-mobile-sheet \{([^}]*)\}/.exec(css);
    const maxHeight = /max-height:([^;]*);/.exec(rule?.[1] ?? "")?.[1] ?? "";

    expect(maxHeight).toContain("--safe-area-inset-bottom");
    expect(maxHeight).toContain("--safe-area-inset-top");
  });
});
