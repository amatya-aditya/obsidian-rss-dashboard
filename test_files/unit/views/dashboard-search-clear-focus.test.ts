import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "obsidian";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import {
  DEFAULT_SETTINGS,
  type FeedItem,
  type RssDashboardSettings,
} from "../../../src/types/types";
import { RssDashboardView } from "../../../src/views/dashboard-view";

// Clearing an applied search has to leave the person in the field they are
// typing in. These tests use the real ArticleList, because the bug was the
// field being replaced along with the results (#2094).

vi.mock("../../../src/utils/platform-utils", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../../../src/utils/platform-utils")
  >()),
  robustFetch: vi.fn(),
  shouldUseMobileSidebarLayout: () => false,
}));

vi.mock("../../../src/components/sidebar", () => ({
  Sidebar: class SidebarMock {
    render(): void {}
    clearFolderPathCache(): void {}
    destroy(): void {}
  },
}));

const FEED_URL = "https://example.com/feed.xml";
const PAGE_SIZE = 10;
const TAG = { name: "keep", color: "#ff0000" };

function makeArticles(count: number): FeedItem[] {
  return Array.from({ length: count }, (_, i) => ({
    title: `Item ${i}`,
    link: `https://example.com/${i}`,
    description: "",
    pubDate: new Date(Date.UTC(2026, 0, 1) - i * 1000).toISOString(),
    guid: `${FEED_URL}#${i}`,
    read: false,
    starred: false,
    tags: [TAG],
    feedTitle: "BBC News",
    feedUrl: FEED_URL,
    coverImage: "",
  }));
}

interface ViewInternals {
  setupSidebarResize(): void;
  handlePageChange(page: number): void;
  enterArticleSelectionMode(): void;
}

function createView(tagFilters: string[] = []): {
  view: RssDashboardView;
  internals: ViewInternals;
} {
  const settings = JSON.parse(
    JSON.stringify(DEFAULT_SETTINGS),
  ) as RssDashboardSettings;
  settings.feeds = [
    {
      title: "BBC News",
      url: FEED_URL,
      folder: "News",
      items: makeArticles(25),
      lastUpdated: Date.now(),
    },
  ];
  settings.allArticlesPageSize = PAGE_SIZE;
  settings.dashboardMultiFilters = {
    statusFilters: [],
    tagFilters,
    logic: "OR",
  };
  const plugin = {
    settings,
    saveSettings: vi.fn(async () => {}),
    queueArticleStateSave: vi.fn(),
    resolveCachedImageUrl: () => null,
  };
  const leaf = {
    app: new App(),
  } as unknown as import("obsidian").WorkspaceLeaf;
  const view = new RssDashboardView(leaf, plugin as never);
  const internals = view as unknown as ViewInternals;
  internals.setupSidebarResize = vi.fn();
  document.body.appendChild(view.containerEl);
  return { view, internals };
}

function find(view: RssDashboardView, selector: string): HTMLElement {
  const element = view.containerEl.querySelector<HTMLElement>(selector);
  if (!element) throw new Error(`${selector} did not render.`);
  return element;
}

const searchField = (view: RssDashboardView): HTMLInputElement =>
  find(view, ".rss-dashboard-article-search-input") as HTMLInputElement;

const menuIsOpen = (view: RssDashboardView): boolean =>
  find(view, ".rss-dashboard-dropdown-menu").classList.contains("is-menu-open");

const visibleTitles = (view: RssDashboardView): string[] =>
  Array.from(
    view.containerEl.querySelectorAll<HTMLElement>(
      ".rss-dashboard-article-title",
    ),
  )
    .filter((title) => !title.closest(".rss-dashboard-search-hidden"))
    .map((title) => title.dataset.articleTitle ?? title.textContent ?? "");

const firstPage = Array.from({ length: PAGE_SIZE }, (_, i) => `Item ${i}`);

/** Puts text in the field the way typing does, caret at the end. */
function type(field: HTMLInputElement, text: string): void {
  field.value = text;
  field.setSelectionRange(text.length, text.length);
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

/** Applies `query` with Enter, then reopens the menu with focus in the field. */
async function applySearch(
  view: RssDashboardView,
  query: string,
): Promise<HTMLInputElement> {
  find(view, ".rss-dashboard-hamburger-button").click();
  const field = searchField(view);
  field.focus();
  type(field, query);
  field.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
  );
  await vi.advanceTimersByTimeAsync(0);
  find(view, ".rss-dashboard-hamburger-button").click();
  const reopened = searchField(view);
  reopened.focus();
  return reopened;
}

describe("clearing an applied Dashboard search", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.useFakeTimers();
    installObsidianDomPolyfills();
    document.body.empty();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    document.body.empty();
  });

  const clearings: Array<{
    how: string;
    clear: (view: RssDashboardView, field: HTMLInputElement) => void;
    left: string;
  }> = [
    {
      how: "deleting its text",
      clear: (_view, field) => type(field, ""),
      left: "",
    },
    {
      how: "the Clear search control",
      clear: (view) =>
        find(
          view,
          ".rss-dashboard-article-search-container .rss-input-clear-button",
        ).click(),
      left: "",
    },
    {
      how: "replacing its text with a space",
      clear: (_view, field) => type(field, " "),
      left: " ",
    },
  ];

  it.each(clearings)(
    "keeps the person typing in the same field after $how",
    async ({ clear, left }) => {
      const { view } = createView();
      view.render();
      const field = await applySearch(view, "Item 7");
      expect(visibleTitles(view)).toEqual(["Item 7"]);

      clear(view, field);

      // No timer runs here: focus must never leave, not come back later.
      expect(searchField(view)).toBe(field);
      expect(document.activeElement).toBe(field);
      expect(field.value).toBe(left);
      expect(field.selectionStart).toBe(left.length);
      expect(field.selectionEnd).toBe(left.length);
      expect(menuIsOpen(view)).toBe(true);
      expect(visibleTitles(view)).toEqual(firstPage);
    },
  );

  it("returns to the first page with one set of results and pagination", async () => {
    const { view, internals } = createView();
    view.render();
    internals.handlePageChange(2);
    const field = await applySearch(view, "Item 12");
    expect(visibleTitles(view)).toEqual(["Item 12"]);
    find(view, ".rss-dashboard-articles").scrollTop = 40;

    type(field, "");

    expect(visibleTitles(view)).toEqual(firstPage);
    expect(find(view, ".rss-dashboard-articles").scrollTop).toBe(0);
    for (const selector of [
      ".rss-dashboard-articles-list",
      ".rss-dashboard-pagination-wrapper",
      ".rss-dashboard-filter-subheader",
    ]) {
      expect(
        view.containerEl.querySelectorAll(selector),
        selector,
      ).toHaveLength(1);
    }
  });

  it("applies the next query typed straight after clearing", async () => {
    const { view } = createView();
    view.render();
    const field = await applySearch(view, "Item 7");

    type(field, "");
    type(field, "Item 3");
    field.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    await vi.advanceTimersByTimeAsync(0);

    expect(visibleTitles(view)).toEqual(["Item 3"]);
  });

  it("leaves article selection without taking focus from the field", async () => {
    const { view, internals } = createView([TAG.name]);
    view.render();
    internals.enterArticleSelectionMode();
    await vi.advanceTimersByTimeAsync(50);
    // Applying a search leaves selection, so select again under the search.
    await applySearch(view, "Item");
    internals.enterArticleSelectionMode();
    await vi.advanceTimersByTimeAsync(50);
    find(view, ".rss-dashboard-selection-bar");
    find(view, ".rss-dashboard-hamburger-button").click();
    const field = searchField(view);
    field.focus();

    type(field, "");

    expect(document.activeElement).toBe(field);
    for (const selector of [
      ".rss-dashboard-selection-bar",
      ".rss-dashboard-article-selection-checkbox",
      ".rss-dashboard-selecting-articles",
    ]) {
      expect(view.containerEl.querySelector(selector), selector).toBeNull();
    }
    expect(find(view, ".rss-dashboard-select-articles-button")).toBeTruthy();
  });

  it("offers Select articles again once a search with no matches is cleared", async () => {
    const { view } = createView([TAG.name]);
    view.render();
    const field = await applySearch(view, "no such title");
    expect(
      view.containerEl.querySelector(".rss-dashboard-select-articles-button"),
    ).toBeNull();

    type(field, "");

    expect(
      view.containerEl.querySelectorAll(
        ".rss-dashboard-select-articles-button",
      ),
    ).toHaveLength(1);
  });
});
