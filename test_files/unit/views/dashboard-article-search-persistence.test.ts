import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "obsidian";
import {
  ArticleHeaderMenu,
  type ArticleHeaderMenuCallbacks,
} from "../../../src/components/article-header-menu";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type FeedItem,
  type RssDashboardSettings,
} from "../../../src/types/types";
import { RssDashboardView } from "../../../src/views/dashboard-view";
import type { ArticleList } from "../../../src/components/article-list";
import type {
  ArticleRegexSearchEntry,
  ArticleRegexSearchResult,
  ArticleRegexSearchWorkerRunner,
} from "../../../src/utils/article-regex-search-worker";

// The view rebuilds its ArticleList on every render, so the search a user typed
// must be handed to the new list or it disappears on the next page (#1465).
type ListCallbacks = ConstructorParameters<typeof ArticleList>[6];
let latestCallbacks: ListCallbacks | null = null;
let latestList: {
  setSearchQuery: ReturnType<typeof vi.fn>;
  setSearchScope: ReturnType<typeof vi.fn>;
  setSearchDraft: ReturnType<typeof vi.fn>;
  showClearedSearch: ReturnType<typeof vi.fn>;
} | null = null;
let latestListArguments: unknown[] = [];
let latestEmptyStateContext: unknown = null;
let renderMenuInList = false;

vi.mock("../../../src/utils/platform-utils", () => ({
  robustFetch: vi.fn(),
  ensureUtf8Meta: (html: string) => html,
  shouldUseMobileSidebarLayout: () => false,
}));

vi.mock("../../../src/components/article-list", () => ({
  ArticleList: class ArticleListMock {
    private searchQuery = "";
    private searchScope: "page" | "all" = "page";
    private searchFeedback: string | null = null;
    private headerMenu: ArticleHeaderMenu | null = null;

    constructor(...args: any[]) {
      latestListArguments = args;
      latestCallbacks = args[6] as ListCallbacks;
      latestList = this as unknown as typeof latestList;
    }
    render = vi.fn(() => {
      if (!renderMenuInList) return;
      this.headerMenu = new ArticleHeaderMenu(
        latestListArguments[1] as RssDashboardSettings,
        this.searchQuery,
        latestListArguments[6] as ArticleHeaderMenuCallbacks,
        this.searchScope,
        this.searchFeedback,
      );
      this.headerMenu.render(latestListArguments[0] as HTMLElement);
    });
    destroy = vi.fn(() => this.headerMenu?.destroy());
    refilter = vi.fn();
    setSelectedArticle = vi.fn();
    setSearchQuery = vi.fn((query: string) => {
      this.searchQuery = query;
      this.headerMenu?.setSearchQuery(query);
    });
    setSearchFeedback = vi.fn((message: string | null) => {
      // The view hands the feedback to a freshly built list before rendering
      // it, so the mock keeps it and gives it to the menu it builds on render.
      this.searchFeedback = message;
      this.headerMenu?.setSearchFeedback(message);
    });
    setSearchScope = vi.fn((scope: "page" | "all") => {
      this.searchScope = scope;
      this.headerMenu?.setSearchScope(scope);
    });
    setSearchDraft = vi.fn((query: string, scope: "page" | "all") => {
      this.searchQuery = query;
      this.searchScope = scope;
      this.headerMenu?.setSearchDraft(query, scope);
    });
    // The real list forwards this to the menu, which retries the focus while a
    // rebuilt menu appears (#1977).
    focusMenuSearchControl = vi.fn(
      (control: "search" | "scope") =>
        this.headerMenu?.focusSearchControl(control) ?? Promise.resolve(false),
    );
    // Clearing a search updates this list in place rather than building another
    // one, so the search field keeps its focus (#2094).
    showClearedSearch = vi.fn();
    hasArticle = vi.fn(() => false);
    insertArticleInPlace = vi.fn(() => false);
    removeArticleInPlace = vi.fn();
    updateArticleInPlace = vi.fn();
    updateRefreshButtonText = vi.fn();
    setEmptyStateContext = vi.fn((context: unknown) => {
      latestEmptyStateContext = context;
    });
  },
}));

vi.mock("../../../src/components/sidebar", () => ({
  Sidebar: class SidebarMock {
    constructor(..._args: any[]) {}
    render(): void {}
    clearFolderPathCache(): void {}
    destroy(): void {}
    showEditFeedModal(..._args: any[]): void {}
  },
}));

vi.mock("../../../src/modals/feed-manager-modal", () => ({
  FeedManagerModal: class FeedManagerModalMock {
    constructor(..._args: any[]) {}
    open(): void {}
  },
}));

vi.mock("../../../src/modals/mobile-navigation-modal", () => ({
  MobileNavigationModal: class MobileNavigationModalMock {
    constructor(..._args: any[]) {}
    open(): void {}
    close(): void {}
  },
}));

vi.mock("../../../src/views/reader-view", () => ({
  ReaderView: class ReaderViewMock {},
  RSS_READER_VIEW_TYPE: "rss-reader-view",
}));

vi.mock("../../../src/services/article-saver", () => ({
  ArticleSaver: class ArticleSaverMock {
    constructor(..._args: any[]) {}
    verifyAllSavedArticles(..._args: any[]): void {}
  },
}));

function cloneSettings(): RssDashboardSettings {
  return JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as RssDashboardSettings;
}

function makeArticles(count: number, feedUrl: string): FeedItem[] {
  return Array.from({ length: count }, (_, i) => ({
    title: `Item ${i}`,
    link: `https://example.com/${i}`,
    description: "",
    pubDate: new Date(Date.now() - i * 1000).toISOString(),
    guid: `${feedUrl}#${i}`,
    read: false,
    starred: false,
    tags: [],
    feedTitle: "BBC News",
    feedUrl,
    coverImage: "",
  }));
}

interface ViewInternals {
  render(): void;
  articleRegexSearchWorker: ArticleRegexSearchWorkerRunner | null;
  renderArticleResults(
    contentContainer: HTMLElement,
    allFilteredArticles: FeedItem[],
    scopedArticles: FeedItem[],
    articlesIgnoringAge: FeedItem[],
  ): void;
  handlePageChange(page: number): void;
  handleFeedClick(feed: Feed): void;
  handleFolderClick(folder: string | null): void;
  handleFolderMultiSelect(folders: string[]): void;
  handleSidebarRangeSelect(clickedKey: string, visibleKeys: string[]): void;
  setupSidebarResize(): void;
}

function createView() {
  const settings = cloneSettings();
  const feedUrl = "https://example.com/feed.xml";
  const feed: Feed = {
    title: "BBC News",
    url: feedUrl,
    folder: "News",
    items: makeArticles(25, feedUrl),
    lastUpdated: Date.now(),
  };
  settings.feeds = [feed];
  settings.allArticlesPageSize = 10;

  const plugin = {
    settings,
    saveSettings: vi.fn(async () => {}),
    queueArticleStateSave: vi.fn(),
    openTagsSettings: vi.fn(async () => {}),
  };
  const app = new App();
  const leaf = { app } as unknown as import("obsidian").WorkspaceLeaf;
  const view = new RssDashboardView(leaf, plugin as never);
  const internals = view as unknown as ViewInternals;
  internals.setupSidebarResize = vi.fn();
  // A view in the app is attached to its window's document, so focus assertions
  // here mean what they mean in Obsidian: jsdom only focuses a connected node.
  document.body.appendChild(view.containerEl);

  return { view, internals, feed, settings };
}

function typeSearch(query: string): void {
  latestCallbacks?.onSearch(query);
}

function submitSearch(): void {
  latestCallbacks?.onSearchSubmit?.();
}

function lastRestoredQuery(): string | undefined {
  const calls = latestList?.setSearchQuery.mock.calls ?? [];
  return calls[calls.length - 1]?.[0] as string | undefined;
}

function lastRestoredScope(): string | undefined {
  const calls = latestList?.setSearchScope.mock.calls ?? [];
  return calls[calls.length - 1]?.[0] as string | undefined;
}

function latestListArticles(): FeedItem[] {
  return latestListArguments[4] as FeedItem[];
}

function openMenu(view: RssDashboardView): void {
  view.containerEl
    .querySelector<HTMLElement>(".rss-dashboard-hamburger-button")
    ?.click();
}

function typeInMenuSearch(view: RssDashboardView, query: string): void {
  const input = view.containerEl.querySelector<HTMLInputElement>(
    ".rss-dashboard-article-search-input",
  );
  if (!input) throw new Error("Article search input did not render");
  input.value = query;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

/** Presses Enter in the menu's search field, the only way to submit (#1927). */
function submitFromMenu(view: RssDashboardView): void {
  menuSearchInput(view).dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
  );
}

function menuIsOpen(view: RssDashboardView): boolean {
  return Boolean(
    view.containerEl.querySelector(".rss-dashboard-dropdown-menu.is-menu-open"),
  );
}

function menuSearchInput(view: RssDashboardView): HTMLInputElement {
  const input = view.containerEl.querySelector<HTMLInputElement>(
    ".rss-dashboard-article-search-input",
  );
  if (!input) throw new Error("Article search input did not render");
  return input;
}

function menuHamburger(view: RssDashboardView): HTMLElement {
  const button = view.containerEl.querySelector<HTMLElement>(
    ".rss-dashboard-hamburger-button",
  );
  if (!button) throw new Error("Menu button did not render");
  return button;
}

function menuFeedback(view: RssDashboardView): string {
  return (
    view.containerEl.querySelector(".rss-dashboard-article-search-feedback")
      ?.textContent ?? ""
  );
}

describe("Dashboard article search across re-renders (#1465)", () => {
  beforeEach(() => {
    installObsidianDomPolyfills();
    document.body.empty();
    latestCallbacks = null;
    latestList = null;
    latestListArguments = [];
    latestEmptyStateContext = null;
    renderMenuInList = false;
  });

  afterEach(() => {
    document.body.empty();
  });

  it("hands the typed search to the list the next page builds", () => {
    const { view, internals } = createView();
    view.render();
    typeSearch("Samsung");
    submitSearch();

    internals.handlePageChange(2);

    expect(lastRestoredQuery()).toBe("Samsung");
  });

  it("hands the typed search to the list a filter re-render builds", () => {
    const { view, internals } = createView();
    view.render();
    typeSearch("AI chip");
    submitSearch();

    internals.render();

    expect(lastRestoredQuery()).toBe("AI chip");
  });

  it("starts a fresh search when another feed is opened", () => {
    const { view, internals, feed } = createView();
    view.render();
    typeSearch("Samsung");
    submitSearch();

    internals.handleFeedClick(feed);

    expect(lastRestoredQuery()).toBe("");
  });

  it("keeps the search when the feed already open is clicked again", () => {
    const { view, internals, feed } = createView();
    view.render();
    typeSearch("Samsung");
    submitSearch();
    internals.handleFeedClick(feed);
    typeSearch("Samsung");
    submitSearch();

    internals.handleFeedClick(feed);

    expect(lastRestoredQuery()).toBe("Samsung");
  });

  it("starts a fresh search when a feed is added to a multi-feed scope", () => {
    const { view, internals, feed, settings } = createView();
    const other: Feed = {
      title: "Second",
      url: "https://example.com/second.xml",
      folder: "News",
      items: [],
      lastUpdated: Date.now(),
    };
    settings.feeds = [feed, other];
    const multiSelect = internals as unknown as {
      handleFeedMultiSelectClick(feed: Feed): void;
    };
    view.render();
    typeSearch("Samsung");
    submitSearch();

    multiSelect.handleFeedMultiSelectClick(other);

    expect(lastRestoredQuery()).toBe("");
  });

  it("keeps the search when the folder already open is clicked again", () => {
    const { view, internals } = createView();
    view.render();
    typeSearch("Samsung");
    submitSearch();
    internals.handleFolderClick("News");
    typeSearch("Samsung");
    submitSearch();

    internals.handleFolderClick("News");

    expect(lastRestoredQuery()).toBe("Samsung");
  });

  it("starts a fresh search when another folder is opened", () => {
    const { view, internals } = createView();
    view.render();
    typeSearch("Samsung");
    submitSearch();

    internals.handleFolderClick("News");

    expect(lastRestoredQuery()).toBe("");
  });

  it("resets search when returning from a feed to All Feeds", () => {
    const { view, internals, feed } = createView();
    view.render();
    internals.handleFeedClick(feed);
    typeSearch("Samsung");
    latestCallbacks?.onSearchScopeChange?.("all");

    internals.handleFolderClick(null);

    expect(lastRestoredQuery()).toBe("");
    expect(lastRestoredScope()).toBe("page");
  });

  it("resets search when entering a multi-folder selection", () => {
    const { view, internals } = createView();
    view.render();
    typeSearch("Samsung");
    submitSearch();
    latestCallbacks?.onSearchScopeChange?.("all");

    internals.handleFolderMultiSelect(["News", "Tech"]);

    expect(lastRestoredQuery()).toBe("");
    expect(lastRestoredScope()).toBe("page");
  });

  it("resets search when a range selection changes the navigation context", () => {
    const { view, internals, feed } = createView();
    view.render();
    typeSearch("Samsung");
    latestCallbacks?.onSearchScopeChange?.("all");

    internals.handleSidebarRangeSelect(`feed:${feed.url}`, [
      `feed:${feed.url}`,
    ]);

    expect(lastRestoredQuery()).toBe("");
    expect(lastRestoredScope()).toBe("page");
  });

  it("restores nothing on the first render", () => {
    const { view } = createView();

    view.render();

    expect(lastRestoredQuery()).toBe("");
  });

  it("does not rerender when search scope changes before a query is entered", () => {
    const { view } = createView();
    const render = vi.spyOn(view, "render");
    view.render();
    render.mockClear();

    latestCallbacks?.onSearchScopeChange?.("all");

    expect(render).not.toHaveBeenCalled();
    expect(latestListArguments[7]).toBe(1);
  });

  it("waits for submission and accepts a one-character query", () => {
    const { view } = createView();
    const render = vi.spyOn(view, "render");
    view.render();
    render.mockClear();

    typeSearch("x");
    typeSearch("xy");
    expect(render).not.toHaveBeenCalled();
    submitSearch();

    expect(render).toHaveBeenCalledTimes(1);
    expect(lastRestoredQuery()).toBe("xy");
  });

  it("clears applied results immediately when the draft becomes empty", () => {
    const { view } = createView();
    view.render();
    typeSearch("OpenAI");
    submitSearch();
    expect(lastRestoredQuery()).toBe("OpenAI");

    typeSearch("");

    expect(latestList?.showClearedSearch).toHaveBeenCalledTimes(1);
    expect(
      view.containerEl.querySelector('[data-status-key="search"]'),
    ).toBeNull();
  });

  it("keeps the menu open while a search is typed but not yet submitted", () => {
    renderMenuInList = true;
    const { view } = createView();
    view.render();
    openMenu(view);

    typeInMenuSearch(view, "workout");

    expect(menuIsOpen(view)).toBe(true);
  });

  // Pressing a control that dismisses the menu must not leave focus on `body`:
  // the menu's own button is where Escape already returns it (#1977).
  it("closes the menu and returns focus to its button when the search is accepted", () => {
    renderMenuInList = true;
    const { view } = createView();
    view.render();
    openMenu(view);

    typeInMenuSearch(view, "Item 1");
    submitFromMenu(view);

    expect(menuIsOpen(view)).toBe(false);
    expect(document.activeElement).toBe(menuHamburger(view));
    expect(lastRestoredQuery()).toBe("Item 1");
  });

  it("closes the menu when Enter submits an accepted search", () => {
    renderMenuInList = true;
    const { view } = createView();
    view.render();
    openMenu(view);

    const input = menuSearchInput(view);
    input.focus();
    input.value = "Item 2";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );

    expect(menuIsOpen(view)).toBe(false);
  });

  // Nothing to apply: the gesture still dismisses the menu and leaves focus on
  // its button, so a second Enter is not a dead press (#1977, DEC-007).
  it("closes the menu when Enter re-submits the query already applied", () => {
    renderMenuInList = true;
    const { view } = createView();
    view.render();
    openMenu(view);
    typeInMenuSearch(view, "Item 1");
    submitFromMenu(view);
    openMenu(view);

    submitFromMenu(view);

    expect(menuIsOpen(view)).toBe(false);
    expect(document.activeElement).toBe(menuHamburger(view));
  });

  it("closes the menu when Enter submits an empty draft", () => {
    renderMenuInList = true;
    const { view } = createView();
    view.render();
    openMenu(view);

    const input = menuSearchInput(view);
    input.focus();
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );

    expect(menuIsOpen(view)).toBe(false);
  });

  // With no Search button, Enter on an emptied field is how a person applies
  // the empty search, and it must leave no search applied (#1927).
  it("leaves no search applied when Enter submits an emptied field", () => {
    renderMenuInList = true;
    const { view } = createView();
    view.render();
    openMenu(view);
    typeInMenuSearch(view, "Item 1");
    submitFromMenu(view);
    expect(lastRestoredQuery()).toBe("Item 1");
    openMenu(view);

    typeInMenuSearch(view, "");
    submitFromMenu(view);

    expect(menuIsOpen(view)).toBe(false);
    expect(latestList?.showClearedSearch).toHaveBeenCalledTimes(1);
    expect(
      view.containerEl.querySelector('[data-status-key="search"]'),
    ).toBeNull();
  });

  // The invalid-pattern message exists only inside the menu, so closing the
  // menu on it would hide the explanation of what went wrong (#1977).
  it("keeps the menu open with the error when the submitted pattern is rejected", () => {
    renderMenuInList = true;
    const { view } = createView();
    view.render();
    openMenu(view);

    typeInMenuSearch(view, "//");
    submitFromMenu(view);

    expect(menuIsOpen(view)).toBe(true);
    expect(menuFeedback(view)).toContain("Enter a pattern between the slashes");
  });

  it("keeps the menu open when the regex engine rejects the pattern", async () => {
    renderMenuInList = true;
    const { view } = createView();
    view.render();
    (view as unknown as ViewInternals).articleRegexSearchWorker = {
      cancel: vi.fn(),
      search: vi.fn(async () => ({
        kind: "invalid",
        message: "Unterminated character class",
      })),
    } as unknown as ArticleRegexSearchWorkerRunner;
    openMenu(view);

    typeInMenuSearch(view, "/lantern[/i");
    submitFromMenu(view);
    await Promise.resolve();

    expect(menuIsOpen(view)).toBe(true);
    expect(menuFeedback(view)).toContain(
      "Invalid JavaScript regular expression",
    );
  });

  // jsdom applies no stylesheet, so it cannot reproduce the browser's refusal to
  // focus a control in a menu that is still appearing; the retry itself is pinned
  // by the component's "focusSearchControl while the rebuilt menu refuses focus"
  // tests. This pins the route: the view asks the menu for the control instead of
  // focusing it directly, so a rejected submit leaves the open Search options
  // laid out and the caret in the field (#1977, #1927).
  it("keeps the retry controls laid out after a rejected pattern", () => {
    renderMenuInList = true;
    const { view, settings } = createView();
    settings.display.showSearchOptions = true;
    view.render();
    openMenu(view);
    menuSearchInput(view).focus();
    typeInMenuSearch(view, "//");
    submitFromMenu(view);

    expect(menuIsOpen(view)).toBe(true);
    const searchArea = view.containerEl.querySelector<HTMLElement>(
      ".rss-dashboard-article-search-area",
    );
    expect(searchArea?.classList.contains("has-search-options")).toBe(true);
    expect(searchArea?.contains(document.activeElement)).toBe(true);
  });

  // A refresh runs on a timer and on the app coming back to the foreground, so
  // it re-renders with no gesture at all; the menu it rebuilds must stay open
  // and keep the draft, without pulling focus (and a phone keyboard) back into
  // the field (#1977).
  it("keeps an open menu and its draft when a refresh re-renders the view", () => {
    renderMenuInList = true;
    const { view } = createView();
    view.render();
    openMenu(view);
    typeInMenuSearch(view, "Item 2");

    view.refresh();

    expect(menuIsOpen(view)).toBe(true);
    expect(menuSearchInput(view).value).toBe("Item 2");
    expect(document.activeElement).not.toBe(menuSearchInput(view));
  });

  it("keeps submitted results and summary while a new non-empty query is edited", () => {
    const { view, feed } = createView();
    feed.items[22].title = "OpenAI releases a new model";
    view.render();
    latestCallbacks?.onSearchScopeChange?.("all");
    typeSearch("OpenAI");
    submitSearch();

    typeSearch("Nothing");

    expect(latestListArticles().map((article) => article.title)).toEqual([
      "OpenAI releases a new model",
    ]);
    expect(
      view.containerEl
        .querySelector('[data-status-key="search"]')
        ?.getAttribute("aria-label"),
    ).toContain("Search “OpenAI” in All articles: 1 match");

    submitSearch();

    expect(latestListArticles()).toEqual([]);
    expect(
      view.containerEl
        .querySelector('[data-status-key="search"]')
        ?.getAttribute("aria-label"),
    ).toContain("Search “Nothing” in All articles: no matches");
  });

  it("searches all filtered articles before pagination when All articles is selected", () => {
    const { view, feed } = createView();
    feed.items[22].title = "OpenAI releases a new model";
    view.render();

    latestCallbacks?.onSearchScopeChange?.("all");
    typeSearch("OpenAI");
    submitSearch();

    expect(latestListArticles().map((article) => article.title)).toEqual([
      "OpenAI releases a new model",
    ]);
    expect(latestListArguments[7]).toBe(1);
    expect(latestListArguments[8]).toBe(1);
    expect(latestListArguments[10]).toBe(1);
    expect(
      view.containerEl
        .querySelector('[data-status-key="search"]')
        ?.getAttribute("aria-label"),
    ).toContain("All articles: 1 match");
  });

  it("keeps page three and its pagination when submitting a This page search", () => {
    renderMenuInList = true;
    const { view, feed, internals } = createView();
    feed.items[22].title = "Copper index atlas";
    view.render();
    internals.handlePageChange(3);
    openMenu(view);
    typeInMenuSearch(view, "Copper index atlas");
    submitFromMenu(view);

    expect(latestListArguments[7]).toBe(3);
    expect(latestListArguments[8]).toBe(3);
    expect(latestListArguments[10]).toBe(25);
    expect(
      view.containerEl
        .querySelector('[data-status-key="search"]')
        ?.getAttribute("aria-label"),
    ).toBe("Search “Copper index atlas” in This page: 1 match");
  });

  it("applies the submitted query and scope when a regex worker finishes", async () => {
    const { view } = createView();
    view.render();

    let candidates: ArticleRegexSearchEntry[] = [];
    let resolveSearch: ((result: ArticleRegexSearchResult) => void) | undefined;
    const runner = {
      cancel: vi.fn(),
      search: vi.fn((entries: ArticleRegexSearchEntry[]) => {
        candidates = entries;
        return new Promise<ArticleRegexSearchResult>((resolve) => {
          resolveSearch = resolve;
        });
      }),
    };
    (view as unknown as ViewInternals).articleRegexSearchWorker =
      runner as unknown as ArticleRegexSearchWorkerRunner;

    latestCallbacks?.onSearchScopeChange?.("all");
    typeSearch("/^Item 1$/");
    submitSearch();

    typeSearch("/^Item 2$/");
    latestCallbacks?.onSearchScopeChange?.("page");
    resolveSearch?.({
      kind: "matches",
      keys: candidates
        .filter((entry) => entry.title === "Item 1")
        .map((entry) => entry.key),
    });

    await Promise.resolve();
    expect(
      view.containerEl
        .querySelector('[data-status-key="search"]')
        ?.getAttribute("aria-label"),
    ).toContain("Search “/^Item 1$/” in All articles: 1 match");
    expect(lastRestoredQuery()).toBe("/^Item 1$/");
    expect(lastRestoredScope()).toBe("all");
    expect(latestListArticles().map((article) => article.title)).toEqual([
      "Item 1",
    ]);
  });

  it("cancels pending regex work when the applied query is resubmitted", async () => {
    const { view } = createView();
    view.render();

    const pendingResults: Array<(result: ArticleRegexSearchResult) => void> =
      [];
    const runner = {
      cancel: vi.fn(),
      search: vi.fn(
        (_entries: ArticleRegexSearchEntry[]) =>
          new Promise<ArticleRegexSearchResult>((resolve) => {
            pendingResults.push(resolve);
          }),
      ),
    };
    (view as unknown as ViewInternals).articleRegexSearchWorker =
      runner as unknown as ArticleRegexSearchWorkerRunner;

    latestCallbacks?.onSearchScopeChange?.("all");
    typeSearch("Item");
    submitSearch();
    expect(latestListArguments[10]).toBe(25);

    typeSearch("/^Item 1$/");
    submitSearch();
    expect(runner.search).toHaveBeenCalledOnce();

    typeSearch("Item");
    submitSearch();
    expect(runner.cancel).toHaveBeenCalled();

    pendingResults[0]?.({
      kind: "matches",
      keys: [
        "https://example.com/feed.xml\u0000https://example.com/feed.xml#1",
      ],
    });
    await Promise.resolve();

    expect(lastRestoredQuery()).toBe("Item");
    expect(lastRestoredScope()).toBe("all");
    expect(latestListArguments[10]).toBe(25);
  });

  it("reports zero matches within the current view and sets the search empty state", () => {
    const { view } = createView();
    view.render();
    latestCallbacks?.onSearchScopeChange?.("all");
    typeSearch("Nothing");
    submitSearch();

    expect(latestListArticles()).toEqual([]);
    expect(
      view.containerEl
        .querySelector('[data-status-key="search"]')
        ?.getAttribute("aria-label"),
    ).toContain("no matches");
    expect(latestEmptyStateContext).toMatchObject({ searchQuery: "Nothing" });
  });

  it("keeps the global search empty state context while filtered articles refresh", () => {
    const { view, feed } = createView();
    view.render();
    latestCallbacks?.onSearchScopeChange?.("all");
    typeSearch("Nothing");
    submitSearch();

    // A view-filter update can briefly rerender the retained article collection
    // before the search-filtered collection is ready. Keep the search context
    // available so an empty ArticleList still explains that no search matched.
    const contentContainer = view.containerEl.createDiv();
    const retainedArticles = [feed.items[0]];
    (view as unknown as ViewInternals).renderArticleResults(
      contentContainer,
      retainedArticles,
      retainedArticles,
      retainedArticles,
    );

    expect(latestEmptyStateContext).toMatchObject({ searchQuery: "Nothing" });
  });

  it("returns to page-level search and page one when the scope changes", () => {
    const { view, internals, feed } = createView();
    feed.items[22].title = "OpenAI releases a new model";
    view.render();
    internals.handlePageChange(2);
    latestCallbacks?.onSearchScopeChange?.("all");
    typeSearch("OpenAI");
    submitSearch();
    latestCallbacks?.onSearchScopeChange?.("page");

    expect(latestListArticles().map((article) => article.title)).toEqual([
      "OpenAI releases a new model",
    ]);
    expect(
      view.containerEl
        .querySelector('[data-status-key="search"]')
        ?.getAttribute("aria-label"),
    ).toContain("All articles: 1 match");
    submitSearch();

    expect(latestListArticles().map((article) => article.title)).toEqual(
      Array.from({ length: 10 }, (_, index) => `Item ${index}`),
    );
    expect(latestListArguments[7]).toBe(1);
    expect(latestListArguments[8]).toBe(3);
    expect(latestListArguments[10]).toBe(25);
  });
  it("announces the search result state in one region that survives every render", () => {
    const { view } = createView();
    view.render();

    const region = view.containerEl.querySelector<HTMLElement>(
      ".rss-dashboard-article-search-announcer",
    );
    if (!region) throw new Error("Search announcer did not render");
    expect(region.getAttribute("role")).toBe("status");
    expect(region.getAttribute("aria-live")).toBe("polite");
    expect(region.getAttribute("aria-label")).toBe("Article search results");
    expect(region.textContent).toBe("");

    typeSearch("Item 0");
    submitSearch();

    expect(region.textContent).toBe("Search “Item 0” in This page: 1 match");
    expect(
      view.containerEl.querySelector(".rss-dashboard-article-search-announcer"),
    ).toBe(region);

    typeSearch("Nothing");
    submitSearch();

    expect(region.textContent).toBe(
      "Search “Nothing” in This page: no matches",
    );
    expect(
      view.containerEl.querySelector(".rss-dashboard-article-search-announcer"),
    ).toBe(region);

    typeSearch("");
    submitSearch();

    expect(region.textContent).toBe("");
  });

  it("announces the result count once per new search", async () => {
    const { view } = createView();
    view.render();
    const announcer = view.containerEl.querySelector<HTMLElement>(
      ".rss-dashboard-article-search-announcer",
    );
    if (!announcer) throw new Error("Search announcer did not render");

    // A screen reader follows this region the way a MutationObserver does: one
    // announcement per change of the result state.
    const announcements: string[] = [];
    const observer = new MutationObserver(() => {
      announcements.push(announcer.textContent ?? "");
    });
    observer.observe(announcer, {
      childList: true,
      subtree: true,
      characterData: true,
    });

    typeSearch("Item 0");
    submitSearch();
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    typeSearch("");
    submitSearch();
    await new Promise((resolve) => window.setTimeout(resolve, 0));

    observer.disconnect();

    expect(announcements).toContain("Search “Item 0” in This page: 1 match");
    expect(announcements).toContain("");
  });
});

// The view builds the real worker from the window, so replacing it at the
// browser boundary keeps the syntax check, the 250 ms deadline, and the message
// mapping under test instead of stubbing the search runner (#1931). A worker
// that never answers stands in for a round trip slower than the deadline, which
// a loaded machine measured at 289-321 ms.
describe("Dashboard article search regex feedback (#1931)", () => {
  const originalCreateObjectURL = window.URL.createObjectURL;
  const originalRevokeObjectURL = window.URL.revokeObjectURL;

  class ControlledWorker {
    static instances: ControlledWorker[] = [];
    onmessage: ((event: MessageEvent) => void) | null = null;
    onerror: ((event: ErrorEvent) => void) | null = null;
    postMessage = vi.fn();
    terminate = vi.fn();
    constructor() {
      ControlledWorker.instances.push(this);
    }
  }

  const searchInput = (view: RssDashboardView): HTMLInputElement => {
    const input = view.containerEl.querySelector<HTMLInputElement>(
      ".rss-dashboard-article-search-input",
    );
    if (!input) throw new Error("The article search input did not render.");
    return input;
  };

  const searchFeedback = (view: RssDashboardView): string =>
    view.containerEl.querySelector(".rss-dashboard-article-search-feedback")
      ?.textContent ?? "";

  /** Types a query into the search menu and submits it with Enter. */
  const typeAndSubmit = (view: RssDashboardView, query: string): void => {
    const input = searchInput(view);
    input.focus();
    input.value = query;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
  };

  const listTitles = (): string[] =>
    latestListArticles().map((article) => article.title);

  beforeEach(() => {
    vi.useFakeTimers();
    ControlledWorker.instances = [];
    window.URL.createObjectURL = vi.fn(() => "blob:rss-dashboard-worker");
    window.URL.revokeObjectURL = vi.fn();
    (window as unknown as { Worker: unknown }).Worker = ControlledWorker;
    renderMenuInList = true;
  });

  afterEach(() => {
    delete (window as unknown as { Worker?: unknown }).Worker;
    window.URL.createObjectURL = originalCreateObjectURL;
    window.URL.revokeObjectURL = originalRevokeObjectURL;
    vi.clearAllTimers();
    vi.useRealTimers();
    renderMenuInList = false;
  });

  it("reports a malformed pattern's syntax error however long its worker would take to start", async () => {
    const { view } = createView();
    view.render();
    view.containerEl
      .querySelector<HTMLElement>(".rss-dashboard-hamburger-button")
      ?.click();
    latestCallbacks?.onSearchScopeChange?.("all");
    typeAndSubmit(view, "Item");
    await vi.advanceTimersByTimeAsync(1);
    const previousTitles = listTitles();
    expect(previousTitles).toHaveLength(10);

    // Each attempt is followed by the whole deadline, so a search that still
    // went through a worker would report the timeout instead.
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      typeAndSubmit(view, "/lantern[/i");
      await vi.advanceTimersByTimeAsync(250);

      expect(searchFeedback(view), `attempt ${attempt}`).toContain(
        "Invalid JavaScript regular expression",
      );
      expect(searchFeedback(view), `attempt ${attempt}`).toContain(
        "Unterminated character class",
      );
      expect(searchFeedback(view), `attempt ${attempt}`).not.toContain(
        "timed out",
      );
      expect(searchInput(view).getAttribute("aria-invalid")).toBe("true");
      expect(listTitles(), `attempt ${attempt}`).toEqual(previousTitles);
    }
  });

  it("still reports the deadline for a valid search its worker does not answer in time", async () => {
    const { view } = createView();
    view.render();
    view.containerEl
      .querySelector<HTMLElement>(".rss-dashboard-hamburger-button")
      ?.click();
    latestCallbacks?.onSearchScopeChange?.("all");
    typeAndSubmit(view, "Item");
    await vi.advanceTimersByTimeAsync(1);
    const previousTitles = listTitles();
    expect(previousTitles).toHaveLength(10);
    // The accepted search above closed the menu, so reopen it: this test is
    // about what a deadline does to a menu that is open when it lands.
    view.containerEl
      .querySelector<HTMLElement>(".rss-dashboard-hamburger-button")
      ?.click();

    typeAndSubmit(view, "/lantern/i");
    await vi.advanceTimersByTimeAsync(249);
    expect(searchFeedback(view)).not.toContain("timed out");

    await vi.advanceTimersByTimeAsync(1);

    expect(searchFeedback(view)).toContain(
      "Regular expression search timed out after 250 ms.",
    );
    expect(searchInput(view).getAttribute("aria-invalid")).toBe("true");
    expect(listTitles()).toEqual(previousTitles);
    // A deadline is a rejection, so the menu stays open where the message is
    // (#1977); closing on it would hide the only explanation of the failure.
    expect(menuIsOpen(view)).toBe(true);
  });

  it("applies a valid regex when its worker answers before the deadline", async () => {
    const { view } = createView();
    view.render();
    view.containerEl
      .querySelector<HTMLElement>(".rss-dashboard-hamburger-button")
      ?.click();
    latestCallbacks?.onSearchScopeChange?.("all");

    typeAndSubmit(view, "/^Item 1$/");
    const worker = ControlledWorker.instances.at(-1);
    expect(worker).toBeDefined();
    await vi.advanceTimersByTimeAsync(200);
    worker?.onmessage?.({ data: { matchedIndexes: [1] } } as MessageEvent);
    await vi.advanceTimersByTimeAsync(0);

    expect(listTitles()).toEqual(["Item 1"]);
    expect(searchInput(view).hasAttribute("aria-invalid")).toBe(false);
    expect(searchFeedback(view)).toBe("");
    expect(worker?.terminate).toHaveBeenCalledOnce();
  });

  it("keeps the page-three regex result and pagination after an invalid submission", async () => {
    const { view, internals } = createView();
    view.render();
    internals.handlePageChange(3);
    openMenu(view);

    typeAndSubmit(view, "/^Item 22$/");
    const worker = ControlledWorker.instances.at(-1);
    expect(worker).toBeDefined();
    worker?.onmessage?.({ data: { matchedIndexes: [22] } } as MessageEvent);
    await vi.advanceTimersByTimeAsync(0);

    const resultText = "Search “/^Item 22$/” in This page: 1 match";
    const resultSummary = () =>
      view.containerEl
        .querySelector('[data-status-key="search"]')
        ?.getAttribute("aria-label");
    expect(resultSummary()).toBe(resultText);
    expect(latestListArguments[7]).toBe(3);
    expect(latestListArguments[10]).toBe(25);

    typeAndSubmit(view, "/Item[/");
    await vi.advanceTimersByTimeAsync(0);

    expect(searchFeedback(view)).toContain(
      "Invalid JavaScript regular expression",
    );
    expect(resultSummary()).toBe(resultText);
    expect(latestListArguments[7]).toBe(3);
  });
});

// Match case is part of the Search draft: it reaches the results only when the
// search is submitted, and it returns to off with the rest of the draft (#1927).
describe("Dashboard article search Match case (#1927)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    installObsidianDomPolyfills();
    document.body.empty();
    latestCallbacks = null;
    latestList = null;
    latestListArguments = [];
    renderMenuInList = false;
  });

  afterEach(() => {
    document.body.empty();
  });

  function setMatchCase(matchCase: boolean): void {
    latestCallbacks?.onSearchMatchCaseChange?.(matchCase);
  }

  function lastDraftMatchCase(): unknown {
    const calls = latestList?.setSearchDraft.mock.calls ?? [];
    return calls[calls.length - 1]?.[2];
  }

  it("matches case only after a search submitted with Match case on", () => {
    const { view, feed } = createView();
    feed.items[22].title = "OpenAI releases a new model";
    view.render();
    latestCallbacks?.onSearchScopeChange?.("all");
    typeSearch("openai");
    submitSearch();
    expect(latestListArticles().map((article) => article.title)).toEqual([
      "OpenAI releases a new model",
    ]);

    setMatchCase(true);
    expect(latestListArticles().map((article) => article.title)).toEqual([
      "OpenAI releases a new model",
    ]);

    submitSearch();
    expect(latestListArticles()).toEqual([]);
  });

  it("does not re-render when only Match case changes", () => {
    const { view } = createView();
    view.render();
    typeSearch("Item 1");
    submitSearch();
    const render = vi.spyOn(view, "render");

    setMatchCase(true);

    expect(render).not.toHaveBeenCalled();
  });

  it("hands the draft Match case to the list a re-render builds", () => {
    const { view } = createView();
    view.render();
    setMatchCase(true);

    view.render();

    expect(lastDraftMatchCase()).toBe(true);
  });

  it("returns Match case to off when another feed is opened", () => {
    const { view, internals, feed } = createView();
    view.render();
    setMatchCase(true);
    typeSearch("Item");
    submitSearch();

    internals.handleFeedClick(feed);

    expect(lastDraftMatchCase()).toBe(false);
  });

  // A regex keeps its own flags whatever Match case says: the worker gets them
  // unchanged, and they alone decide case.
  it("hands a regex's flags to the worker unchanged while Match case is on", async () => {
    const { view } = createView();
    view.render();
    const flagsSeen: string[] = [];
    const runner = {
      cancel: vi.fn(),
      search: vi.fn(
        (
          entries: ArticleRegexSearchEntry[],
          pattern: string,
          flags: string,
        ) => {
          flagsSeen.push(flags);
          const expression = new RegExp(pattern, flags);
          return Promise.resolve<ArticleRegexSearchResult>({
            kind: "matches",
            keys: entries
              .filter((entry) => expression.test(entry.title))
              .map((entry) => entry.key),
          });
        },
      ),
    };
    (view as unknown as ViewInternals).articleRegexSearchWorker =
      runner as unknown as ArticleRegexSearchWorkerRunner;
    latestCallbacks?.onSearchScopeChange?.("all");
    setMatchCase(true);

    typeSearch("/^item 1$/i");
    submitSearch();
    await Promise.resolve();
    expect(latestListArticles().map((article) => article.title)).toEqual([
      "Item 1",
    ]);

    setMatchCase(false);
    typeSearch("/^item 1$/");
    submitSearch();
    await Promise.resolve();
    expect(latestListArticles()).toEqual([]);
    expect(flagsSeen).toEqual(["i", ""]);
  });
});
