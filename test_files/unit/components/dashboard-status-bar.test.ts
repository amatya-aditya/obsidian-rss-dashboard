import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Platform } from "obsidian";
import {
  renderStatusBar,
  type StatusBarMode,
} from "../../../src/components/dashboard-status-bar";
import type { StatusBarItem } from "../../../src/utils/status-bar-items";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

const ITEMS: StatusBarItem[] = [
  { id: "articles", icon: "list", short: "3", text: "3 articles" },
  {
    id: "filtered",
    icon: "filter",
    short: "2",
    text: "2 filtered out",
    action: { label: "Change", name: "Open viewing filters" },
  },
  {
    id: "failing",
    icon: "alert-circle",
    short: "1",
    text: "1 feed failing",
    action: { label: "Show", name: "Show details for 1 failing feed" },
  },
];

function draw(mode: StatusBarMode, items = ITEMS) {
  const contentEl = document.body.createDiv();
  contentEl.createDiv({ cls: "rss-dashboard-articles-top" });
  const articlesEl = contentEl.createDiv({ cls: "rss-dashboard-articles" });
  articlesEl.createDiv({ cls: "rss-dashboard-articles-list" });
  const options = {
    mode,
    onModeChange: vi.fn(),
    onAction: vi.fn(),
    onFailingButton: vi.fn(),
  };
  const redraw = () => renderStatusBar(articlesEl, items, options);
  redraw();
  const button = (key: string) =>
    contentEl.querySelector<HTMLButtonElement>(`[data-status-key="${key}"]`);
  return { contentEl, articlesEl, options, button, redraw };
}

describe("dashboard status bar", () => {
  beforeEach(() => installObsidianDomPolyfills());

  afterEach(() => {
    Platform.isMobile = false;
    document.body.empty();
  });

  it("pins Simple with the title and lets Detailed scroll with the articles", () => {
    const simple = draw("simple").contentEl;
    expect(
      simple.querySelector(
        ".rss-dashboard-articles-top > .rss-dashboard-status-bar",
      ),
    ).not.toBeNull();

    const detailed = draw("detailed").articlesEl;
    expect(detailed.children[0]?.className).toContain("is-detailed");
  });

  it("opens an icon's own thing on desktop, or Detailed when it has none", () => {
    const { button, options } = draw("simple");

    button("filtered")?.click();
    expect(options.onAction).toHaveBeenCalledWith(
      "filtered",
      button("filtered"),
    );
    expect(options.onModeChange).not.toHaveBeenCalled();

    button("articles")?.click();
    expect(options.onModeChange).toHaveBeenCalledWith("detailed");
  });

  it("adds an item's hover text to its icon in Simple", () => {
    const { button } = draw("simple", [
      {
        id: "rules",
        icon: "eye-off",
        short: "4",
        text: "4 hidden by 2 rules",
        tooltip: "Rule A: hides 4",
      },
    ]);
    expect(button("rules")?.getAttribute("aria-label")).toBe(
      "4 hidden by 2 rules\n\nRule A: hides 4",
    );
  });

  it("is one button on a phone that opens Detailed and names every fact", () => {
    Platform.isMobile = true;
    const { contentEl, options } = draw("simple");

    const buttons = contentEl.querySelectorAll("button");
    expect(buttons).toHaveLength(1);
    expect(buttons[0].getAttribute("aria-label")).toBe(
      "Show status details. 3 articles, 2 filtered out, 1 feed failing",
    );
    contentEl
      .querySelector<HTMLElement>(".rss-dashboard-status-item.is-failing")
      ?.click();
    expect(options.onModeChange).toHaveBeenCalledWith("detailed");
    expect(options.onAction).not.toHaveBeenCalled();
  });

  it("drops a dismissed failing icon from Simple but keeps its line in Detailed", () => {
    const dismissed = ITEMS.map((item) =>
      item.id === "failing" ? { ...item, action: undefined } : item,
    );

    expect(draw("simple", dismissed).button("failing")).toBeNull();
    expect(
      draw("detailed", dismissed).articlesEl.querySelector(
        ".rss-dashboard-status-line.is-failing",
      )?.textContent,
    ).toBe("1 feed failing");
  });

  it("replaces the old bar on a redraw and keeps keyboard focus", () => {
    const { contentEl, button, redraw } = draw("simple");
    button("filtered")?.focus();

    redraw();

    expect(
      contentEl.querySelectorAll(".rss-dashboard-status-bar"),
    ).toHaveLength(1);
    expect(document.activeElement).toBe(button("filtered"));
  });

  it.each<StatusBarMode>(["simple", "detailed"])(
    "puts the arrow before everything else in %s",
    (mode) => {
      const { contentEl } = draw(mode);

      expect(
        contentEl.querySelector("button")?.getAttribute("data-status-key"),
      ).toBe("toggle");
    },
  );

  it("puts a line's link after its text, behind a divider screen readers skip", () => {
    const { contentEl } = draw("detailed");

    const body = contentEl.querySelector(
      ".rss-dashboard-status-line.is-failing .rss-dashboard-status-body",
    );
    expect(body?.textContent).toBe("1 feed failing|Show");
    expect(
      body
        ?.querySelector(".rss-dashboard-status-divider")
        ?.getAttribute("aria-hidden"),
    ).toBe("true");
  });
});
