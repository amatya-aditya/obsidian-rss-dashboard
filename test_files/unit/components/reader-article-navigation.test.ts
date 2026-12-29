import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearArticleNavigation,
  renderArticleNavigation,
} from "../../../src/components/reader-article-navigation";
import type { FeedItem } from "../../../src/types/types";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

installObsidianDomPolyfills();

const item = (title: string) => ({ guid: title, title }) as FeedItem;
const names = (container: HTMLElement) =>
  Array.from(container.querySelectorAll("button"), (b) => b.textContent);

describe("article navigation", () => {
  afterEach(() => document.body.empty());

  it("opens the article on the button", () => {
    const container = document.body.createDiv();
    const open = vi.fn();
    const next = item("B");
    renderArticleNavigation(container, { previous: item("A"), next, open });
    expect(names(container)).toEqual(["Previous articleA", "Next articleB"]);
    container.querySelectorAll("button")[1]?.click();
    expect(open).toHaveBeenCalledWith(next);
  });

  it("leaves out a direction without an article", () => {
    const container = document.body.createDiv();
    const open = vi.fn();
    renderArticleNavigation(container, { previous: null, next: null, open });
    expect(container.childElementCount).toBe(0);
    renderArticleNavigation(container, {
      previous: null,
      next: item("B"),
      open,
    });
    expect(names(container)).toEqual(["Next articleB"]);
  });

  it("replaces its buttons, and hands the focus on when they go", () => {
    const container = document.body.createDiv();
    const fallback = document.body.createEl("button");
    const open = vi.fn();
    renderArticleNavigation(container, {
      previous: null,
      next: item("B"),
      open,
    });
    renderArticleNavigation(container, {
      previous: null,
      next: item("C"),
      open,
    });
    expect(names(container)).toEqual(["Next articleC"]);
    container.querySelector("button")?.focus();
    clearArticleNavigation(container, fallback);
    expect(container.childElementCount).toBe(0);
    expect(document.activeElement).toBe(fallback);
  });
});
