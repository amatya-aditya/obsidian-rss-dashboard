import { setIcon } from "obsidian";
import type { FeedItem } from "../types/types";
import { moveFocusIfRemoved } from "../utils/focus-utils";

/** Where a Reader can go from the article it shows. */
export interface ArticleNavigation {
  previous: FeedItem | null;
  next: FeedItem | null;
  open: (item: FeedItem) => void;
}

const CLASS = "rss-reader-article-navigation";

function addButton(
  parent: HTMLElement,
  direction: "previous" | "next",
  item: FeedItem | null,
  open: (item: FeedItem) => void,
): void {
  if (!item) return;
  const label = direction === "previous" ? "Previous article" : "Next article";
  const button = parent.createEl("button", {
    cls: `rss-reader-article-navigation-button is-${direction}`,
    attr: { type: "button" },
  });
  const heading = button.createSpan({
    cls: "rss-reader-article-navigation-label",
  });
  const icon = createSpan({ attr: { "aria-hidden": "true" } });
  setIcon(icon, direction === "previous" ? "arrow-left" : "arrow-right");
  const text = createSpan({ text: label });
  heading.append(...(direction === "previous" ? [icon, text] : [text, icon]));
  button.createSpan({
    cls: "rss-reader-article-navigation-title",
    text: item.title,
  });
  button.addEventListener("click", () => open(item));
}

/**
 * Appends the Previous article and Next article buttons (#2350), and replaces
 * the ones `container` already has. A direction without an article gets no
 * button.
 */
export function renderArticleNavigation(
  container: HTMLElement,
  navigation: ArticleNavigation | null,
): void {
  clearArticleNavigation(container);
  if (!navigation?.previous && !navigation?.next) return;
  const nav = container.createEl("nav", {
    cls: CLASS,
    attr: { "aria-label": "Other articles" },
  });
  addButton(nav, "previous", navigation.previous, navigation.open);
  addButton(nav, "next", navigation.next, navigation.open);
}

/** Removes the buttons and moves the focus on when one of them had it. */
export function clearArticleNavigation(
  container: HTMLElement,
  focusFallback?: HTMLElement | null,
): void {
  const nav = container.querySelector<HTMLElement>(`:scope > .${CLASS}`);
  if (!nav) return;
  moveFocusIfRemoved(nav, focusFallback);
  nav.remove();
}
