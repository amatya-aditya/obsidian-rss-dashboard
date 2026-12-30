import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "obsidian";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import {
  DEFAULT_SETTINGS,
  type FeedItem,
  type RssDashboardSettings,
} from "../../../src/types/types";
import { ARTICLE_ROW_SELECTOR } from "../../../src/utils/article-list-focus";
import { RssDashboardView } from "../../../src/views/dashboard-view";

// Articles that arrive late in a refresh wait behind a button, so the list does
// not move while it is read (#2364). These tests use the real ArticleList and
// stubbed row geometry, because jsdom has no layout.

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
const ROW_HEIGHT = 100;
const CONTAINER_BOTTOM = 400;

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
  getSelectableLoadedArticles(): FeedItem[];
  selectedArticle: FeedItem | null;
  settings: RssDashboardSettings;
}

const internals = (view: RssDashboardView): ViewInternals =>
  view as unknown as ViewInternals;

function makeRect(top: number, bottom: number): DOMRect {
  return {
    top,
    bottom,
    left: 0,
    right: 0,
    width: 0,
    height: bottom - top,
    x: 0,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

/** Lays the rendered rows out at fixed heights, shifted by the list's scroll. */
function installListGeometry(): void {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function (this: Element) {
      if (!(this instanceof HTMLElement)) return makeRect(0, 0);
      if (this.classList.contains("rss-dashboard-articles")) {
        return makeRect(0, CONTAINER_BOTTOM);
      }
      if (!this.matches(ARTICLE_ROW_SELECTOR)) return makeRect(0, 0);
      const container = this.closest<HTMLElement>(".rss-dashboard-articles");
      if (!container) return makeRect(0, 0);
      const rows = Array.from(
        container.querySelectorAll<HTMLElement>(ARTICLE_ROW_SELECTOR),
      );
      const index = rows.indexOf(this);
      if (index < 0) return makeRect(0, 0);
      const top = index * ROW_HEIGHT - container.scrollTop;
      return makeRect(top, top + ROW_HEIGHT);
    },
  );
}

function createView(): RssDashboardView {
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
    tagFilters: [TAG.name],
    logic: "OR",
  };
  const plugin = {
    settings,
    saveSettings: vi.fn(async () => {}),
    queueArticleStateSave: vi.fn(),
    resolveCachedImageUrl: () => null,
    updateArticle: vi.fn(async () => {}),
  };
  const leaf = {
    app: new App(),
  } as unknown as import("obsidian").WorkspaceLeaf;
  const view = new RssDashboardView(leaf, plugin as never);
  (view as unknown as ViewInternals).setupSidebarResize = vi.fn();
  document.body.appendChild(view.containerEl);
  return view;
}

function list(view: RssDashboardView): HTMLElement {
  const element = view.containerEl.querySelector<HTMLElement>(
    ".rss-dashboard-articles",
  );
  if (!element) throw new Error("The list did not render.");
  return element;
}

const button = (view: RssDashboardView): HTMLElement | null =>
  view.containerEl.querySelector(".rss-dashboard-late-articles-button");

const titles = (view: RssDashboardView): string[] =>
  Array.from(
    view.containerEl.querySelectorAll<HTMLElement>(
      ".rss-dashboard-article-title",
    ),
  ).map((title) => title.dataset.articleTitle ?? title.textContent ?? "");

/** Stores articles newer than all others and tells the view about them. */
function arrive(view: RssDashboardView, names: string[], tags = [TAG]): void {
  const feed = (view as unknown as { settings: RssDashboardSettings }).settings
    .feeds[0];
  const late = names.map((name) => ({
    ...makeArticles(1)[0],
    title: name,
    guid: `${FEED_URL}#${name}`,
    pubDate: "2026-02-01T00:00:00.000Z",
    tags,
  }));
  feed.items.push(...late);
  view.offerLateArticles();
}

describe("Dashboard late articles button (#2364)", () => {
  let view: RssDashboardView;

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.useFakeTimers();
    installObsidianDomPolyfills();
    document.body.empty();
    installListGeometry();
    view = createView();
    view.render();
    list(view).scrollTop = 250;
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    document.body.empty();
  });

  it("counts late articles without touching the list", () => {
    const before = list(view);
    const shown = titles(view);

    arrive(view, ["Late 1"]);
    expect(button(view)?.textContent).toBe("1 new article");
    arrive(view, ["Late 2", "Late 3"]);
    expect(button(view)?.textContent).toBe("3 new articles");

    view.refreshUnlessOffering();
    expect(list(view)).toBe(before);
    expect(before.scrollTop).toBe(250);
    expect(titles(view)).toEqual(shown);
  });

  it("shows them at the top of the first page when pressed", async () => {
    (view as unknown as ViewInternals).handlePageChange(2);
    await vi.advanceTimersByTimeAsync(100);
    arrive(view, ["Late 1"]);

    button(view)?.click();
    await vi.advanceTimersByTimeAsync(100);

    expect(titles(view)[0]).toBe("Late 1");
    expect(list(view).scrollTop).toBe(0);
    expect(button(view)).toBeNull();
  });

  it("keeps the reader's place when the oldest articles come first", async () => {
    (
      view as unknown as { settings: RssDashboardSettings }
    ).settings.articleSort = "oldest";
    view.render();
    list(view).scrollTop = 250;
    arrive(view, ["Late 1"]);

    button(view)?.click();
    await vi.advanceTimersByTimeAsync(100);

    expect(list(view).scrollTop).toBe(250);
    expect(button(view)).toBeNull();
  });

  it("does not offer articles that this list would not show", () => {
    const before = list(view);
    arrive(view, ["Hidden"], []);
    expect(button(view)).toBeNull();

    view.refreshUnlessOffering();
    expect(list(view)).not.toBe(before);
  });

  it("drops the offer when the list is drawn again for another reason", () => {
    arrive(view, ["Late 1"]);
    view.render();

    expect(button(view)).toBeNull();
    expect(titles(view)).toContain("Late 1");
  });
});

describe("Actions while late articles wait (#2389)", () => {
  const LATE = Array.from({ length: PAGE_SIZE }, (_, i) => `Late ${i}`);
  let view: RssDashboardView;

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.useFakeTimers();
    installObsidianDomPolyfills();
    document.body.empty();
    installListGeometry();
    view = createView();
    view.render();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    document.body.empty();
  });

  const stored = (): FeedItem[] => internals(view).settings.feeds[0].items;
  const readTitles = (): string[] =>
    stored()
      .filter(({ read }) => read)
      .map(({ title }) => title);
  const items = (from: number, to: number): string[] =>
    Array.from({ length: to - from }, (_, i) => `Item ${from + i}`);
  const offered = (): string | null | undefined => button(view)?.textContent;

  function markPageRead(): void {
    const markButton = Array.from(
      view.containerEl.querySelectorAll<HTMLElement>("button"),
    ).find((element) => element.textContent?.includes("Mark page read"));
    if (!markButton) throw new Error("Mark page read is missing.");
    markButton.click();
  }

  function showOnlyUnread(): void {
    internals(view).settings.dashboardMultiFilters = {
      statusFilters: ["unread"],
      tagFilters: [],
      logic: "OR",
    };
    view.render();
  }

  it("marks the page on screen as read, not the late articles", () => {
    arrive(view, LATE);
    markPageRead();

    expect(readTitles()).toEqual(items(0, 10));
    expect(offered()).toBe("10 new articles");
  });

  it("leaves late articles unread and offered in a list of unread articles", async () => {
    showOnlyUnread();
    arrive(view, LATE);
    markPageRead();

    expect(readTitles()).toEqual(items(0, 10));
    expect(titles(view)).toEqual(items(10, 20));
    expect(offered()).toBe("10 new articles");

    button(view)?.click();
    await vi.advanceTimersByTimeAsync(100);
    expect([...titles(view)].sort()).toEqual(LATE);
  });

  it("skips articles that arrived but are not offered yet", () => {
    stored().push({
      ...makeArticles(1)[0],
      title: "Just in",
      guid: `${FEED_URL}#just-in`,
      pubDate: "2026-02-01T00:00:00.000Z",
    });
    markPageRead();

    expect(readTitles()).toEqual(items(0, 10));
  });

  it("marks only the rows left on the page after one has gone", async () => {
    showOnlyUnread();
    view.actionSelectFirst();
    await view.actionToggleReadStatus();
    await vi.advanceTimersByTimeAsync(1000);
    expect(titles(view)).toEqual(items(1, 10));
    markPageRead();

    expect(readTitles()).toEqual(items(0, 10));
  });

  it("marks all articles of the list as read and then shows the late ones", async () => {
    arrive(view, LATE);
    view.actionMarkAllAsRead();
    await vi.advanceTimersByTimeAsync(100);

    expect(readTitles()).toEqual(items(0, 25));
    expect([...titles(view)].sort()).toEqual(LATE);
  });

  it("marks all as unread without touching late articles", () => {
    stored().forEach((item) => (item.read = true));
    view.render();
    arrive(view, LATE);
    stored().forEach((item) => (item.read = true));
    view.actionMarkAllAsUnread();

    expect(readTitles()).toEqual(LATE);
  });

  it("leaves late articles alone while an article is open in the dashboard", () => {
    arrive(view, LATE);
    (view as unknown as { inlineArticle: FeedItem }).inlineArticle =
      stored()[0];
    (
      view as unknown as { renderInlineArticle: () => void }
    ).renderInlineArticle = vi.fn();
    view.render();
    view.actionMarkAllAsRead();

    expect(readTitles()).toEqual(items(0, 25));
  });

  it("selects the first and next article of the list on screen", () => {
    arrive(view, LATE);
    view.actionSelectFirst();
    expect(internals(view).selectedArticle?.title).toBe("Item 0");
    view.actionNavigateNext();
    expect(internals(view).selectedArticle?.title).toBe("Item 1");
    view.actionNavigatePrevious();
    expect(internals(view).selectedArticle?.title).toBe("Item 0");
  });

  it("continues with the next articles on the next page", async () => {
    arrive(view, LATE);
    internals(view).handlePageChange(2);

    expect(titles(view)).toEqual(items(10, 20));
    expect(offered()).toBe("10 new articles");

    markPageRead();
    expect(readTitles()).toEqual(items(10, 20));
  });

  it("does not make late articles selectable", () => {
    arrive(view, LATE);

    expect(
      internals(view)
        .getSelectableLoadedArticles()
        .map(({ title }) => title),
    ).toEqual(items(0, 25));
  });
});
