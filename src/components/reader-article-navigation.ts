import { setIcon } from "obsidian";
import type { FeedItem } from "../types/types";
import { resolveArticlePreviewImage } from "../utils/article-preview-utils";
import { moveFocusIfRemoved } from "../utils/focus-utils";

/** Where a Reader can go from the article it shows. */
export interface ArticleNavigation {
  previous: FeedItem | null;
  next: FeedItem | null;
  /** Shows the next article's picture, like the article list does. */
  showImages: boolean;
  open: (item: FeedItem) => void;
}

const CLASS = "rss-reader-article-navigation";

function addButton(
  parent: HTMLElement,
  direction: "previous" | "next",
  onOpen: () => void,
): HTMLButtonElement {
  const button = parent.createEl("button", {
    cls: `rss-reader-article-navigation-button is-${direction}`,
    attr: { type: "button" },
  });
  button.addEventListener("click", onOpen);
  return button;
}

function addIcon(button: HTMLElement, icon: string): void {
  setIcon(
    button.createSpan({
      cls: "rss-reader-article-navigation-icon",
      attr: { "aria-hidden": "true" },
    }),
    icon,
  );
}

/** The next article as a card: picture, feed and title. */
function addNextCard(parent: HTMLElement, navigation: ArticleNavigation): void {
  const item = navigation.next;
  if (!item) return;
  const button = addButton(parent, "next", () => navigation.open(item));
  const src = navigation.showImages
    ? resolveArticlePreviewImage(item, ["coverImage", "image"])
    : undefined;
  if (src) {
    const image = button.createEl("img", {
      cls: "rss-reader-article-navigation-image",
      attr: { src, alt: "", loading: "lazy" },
    });
    image.addEventListener("error", () => image.remove());
  }
  const text = button.createSpan({ cls: "rss-reader-article-navigation-text" });
  text.createSpan({
    cls: "rss-reader-article-navigation-label",
    text: item.feedTitle ? `Up next · ${item.feedTitle}` : "Up next",
  });
  text.createSpan({
    cls: "rss-reader-article-navigation-title",
    text: item.title,
  });
  addIcon(button, "chevron-right");
}

function addPreviousLine(
  parent: HTMLElement,
  navigation: ArticleNavigation,
): void {
  const item = navigation.previous;
  if (!item) return;
  const button = addButton(parent, "previous", () => navigation.open(item));
  addIcon(button, "chevron-left");
  button.createSpan({
    cls: "rss-reader-article-navigation-label",
    text: `Previous: ${item.title}`,
  });
}

/**
 * Appends the "Up next" card and the "Previous" line (#2350), and replaces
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
  addNextCard(nav, navigation);
  addPreviousLine(nav, navigation);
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
