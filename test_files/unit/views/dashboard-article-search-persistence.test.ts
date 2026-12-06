import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "obsidian";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type FeedItem,
  type RssDashboardSettings,
} from "../../../src/types/types";
import { RssDashboardView } from "../../../src/views/dashboard-view";
import type { ArticleList } from "../../../src/components/article-list";

// The view rebuilds its ArticleList on every render, so the search a user typed
// must be handed to the new list or it disappears on the next page (#1465).
type ListCallbacks = ConstructorParameters<typeof ArticleList>[6];
let latestCallbacks: ListCallbacks | null = null;
let latestList: {
  setSearchQuery: ReturnType<typeof vi.fn>;
  setSearchScope: ReturnType<typeof vi.fn>;
  setSearchDraft: ReturnType<typeof vi.fn>;
} | null = null;
let latestListArguments: unknown[] = [];
let latestEmptyStateContext: unknown = null;

vi.mock("../../../src/utils/platform-utils", () => ({
  robustFetch: vi.fn(),
  ensureUtf8Meta: (html: string) => html,
  shouldUseMobileSidebarLayout: () => false,
}));

vi.mock("../../../src/components/article-list", () => ({
  ArticleList: class ArticleListMock {
    constructor(...args: any[]) {
      latestListArguments = args;
      latestCallbacks = args[6] as ListCallbacks;
      latestList = this as unknown as typeof latestList;
    }
    render = vi.fn();
    destroy = vi.fn();
    refilter = vi.fn();
    setSelectedArticle = vi.fn();
    setSearchQuery = vi.fn();
    setSearchScope = vi.fn();
    setSearchDraft = vi.fn();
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

describe("Dashboard article search across re-renders (#1465)", () => {
  beforeEach(() => {
    installObsidianDomPolyfills();
    document.body.empty();
    latestCallbacks = null;
    latestList = null;
    latestListArguments = [];
    latestEmptyStateContext = null;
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

    expect(lastRestoredQuery()).toBe("");
    expect(
      view.containerEl.querySelector(".rss-dashboard-article-search-stats-row"),
    ).toBeNull();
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
      view.containerEl.querySelector(".rss-dashboard-article-search-stats-row")
        ?.textContent,
    ).toContain("Search “OpenAI” in All articles: 1 match");

    submitSearch();

    expect(latestListArticles()).toEqual([]);
    expect(
      view.containerEl.querySelector(".rss-dashboard-article-search-stats-row")
        ?.textContent,
    ).toContain("Search “Nothing” in All articles: 0 matches");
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
      view.containerEl.querySelector(".rss-dashboard-article-search-stats-row")
        ?.textContent,
    ).toContain("All articles: 1 match");
  });

  it("reports zero matches within the current view and sets the search empty state", () => {
    const { view } = createView();
    view.render();
    latestCallbacks?.onSearchScopeChange?.("all");
    typeSearch("Nothing");
    submitSearch();

    expect(latestListArticles()).toEqual([]);
    expect(
      view.containerEl.querySelector(".rss-dashboard-article-search-stats-row")
        ?.textContent,
    ).toContain("0 matches");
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
      view.containerEl.querySelector(".rss-dashboard-article-search-stats-row")
        ?.textContent,
    ).toContain("All articles: 1 match");
    submitSearch();

    expect(latestListArticles().map((article) => article.title)).toEqual(
      Array.from({ length: 10 }, (_, index) => `Item ${index}`),
    );
    expect(latestListArguments[7]).toBe(1);
    expect(latestListArguments[8]).toBe(3);
    expect(latestListArguments[10]).toBe(25);
  });
});
