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
    renderArticleNavigation(container, {
      previous: item("A"),
      next,
      showImages: true,
      open,
    });
    expect(names(container)).toEqual(["Up nextB", "Previous: A"]);
    container.querySelector("button")?.click();
    expect(open).toHaveBeenCalledWith(next);
  });

  it("leaves out a direction without an article", () => {
    const container = document.body.createDiv();
    const open = vi.fn();
    renderArticleNavigation(container, {
      previous: null,
      next: null,
      showImages: true,
      open,
    });
    expect(container.childElementCount).toBe(0);
    renderArticleNavigation(container, {
      previous: null,
      next: item("B"),
      showImages: true,
      open,
    });
    expect(names(container)).toEqual(["Up nextB"]);
  });

  it("replaces its buttons, and hands the focus on when they go", () => {
    const container = document.body.createDiv();
    const fallback = document.body.createEl("button");
    const open = vi.fn();
    renderArticleNavigation(container, {
      previous: null,
      next: item("B"),
      showImages: true,
      open,
    });
    renderArticleNavigation(container, {
      previous: null,
      next: item("C"),
      showImages: true,
      open,
    });
    expect(names(container)).toEqual(["Up nextC"]);
    container.querySelector("button")?.focus();
    clearArticleNavigation(container, fallback);
    expect(container.childElementCount).toBe(0);
    expect(document.activeElement).toBe(fallback);
  });

  it("shows the feed and the picture of the next article", () => {
    const container = document.body.createDiv();
    const next = {
      ...item("B"),
      feedTitle: "Feed",
      coverImage: "https://example.com/b.jpg",
    };
    const navigation = { previous: null, next, open: vi.fn() };
    renderArticleNavigation(container, { ...navigation, showImages: true });
    expect(names(container)).toEqual(["Up next · FeedB"]);
    const image = container.querySelector("img");
    expect(image?.getAttribute("src")).toBe("https://example.com/b.jpg");
    image?.dispatchEvent(new Event("error"));
    expect(container.querySelector("img")).toBeNull();

    renderArticleNavigation(container, { ...navigation, showImages: false });
    expect(container.querySelector("img")).toBeNull();
  });
});
