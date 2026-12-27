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

// These flows re-render the dashboard instead of updating the list in place.
// The list must keep the article the reader was looking at at the top (#2141).
// They use the real ArticleList and stubbed row geometry, because jsdom has no
// layout.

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
}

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

function find(view: RssDashboardView, selector: string): HTMLElement {
  const element = view.containerEl.querySelector<HTMLElement>(selector);
  if (!element) throw new Error(`${selector} did not render.`);
  return element;
}

const listContainer = (view: RssDashboardView): HTMLElement =>
  find(view, ".rss-dashboard-articles");

const visibleTitles = (view: RssDashboardView): string[] =>
  Array.from(
    view.containerEl.querySelectorAll<HTMLElement>(
      ".rss-dashboard-article-title",
    ),
  )
    .filter((title) => !title.closest(".rss-dashboard-search-hidden"))
    .map((title) => title.dataset.articleTitle ?? title.textContent ?? "");

function chooseSelectArticles(view: RssDashboardView): void {
  find(view, ".rss-dashboard-hamburger-button").click();
  find(view, ".rss-dashboard-select-articles-button").click();
}

function checkboxes(view: RssDashboardView): HTMLInputElement[] {
  return Array.from(
    view.containerEl.querySelectorAll<HTMLInputElement>(
      ".rss-dashboard-article-selection-checkbox",
    ),
  );
}

async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(100);
}

/** Enters selection mode, removes the tag from two rows above the viewport. */
async function removeTagFromFirstTwoRows(
  view: RssDashboardView,
): Promise<void> {
  chooseSelectArticles(view);
  await settle();
  checkboxes(view)[0]?.click();
  checkboxes(view)[1]?.click();
  find(view, ".rss-dashboard-selection-remove").click();
  await settle();
}

describe("Dashboard article list scroll", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.useFakeTimers();
    installObsidianDomPolyfills();
    document.body.empty();
    installListGeometry();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    document.body.empty();
  });

  it("keeps the list where it was when Select articles is chosen", async () => {
    const view = createView();
    view.render();
    listContainer(view).scrollTop = 250;

    chooseSelectArticles(view);
    await settle();

    expect(find(view, ".rss-dashboard-selection-bar")).toBeTruthy();
    expect(listContainer(view).scrollTop).toBe(250);
  });

  it("keeps everything above the list in one block, so the scrollbar starts below it", async () => {
    // Two pinned elements with an edge between them bring back the line of
    // scrolled articles over the title on iPhone (#1736, #2293). The block sits
    // outside the scrolling list, which starts the scrollbar below it (#2310).
    const view = createView();
    view.render();

    chooseSelectArticles(view);
    await settle();

    const list = listContainer(view);
    const pinned = find(view, ".rss-dashboard-articles-top");
    expect(list.previousElementSibling).toBe(pinned);
    expect(pinned.previousElementSibling).toBeNull();
    expect(pinned.querySelector(".rss-dashboard-articles-header")).toBeTruthy();
    expect(pinned.contains(find(view, ".rss-dashboard-selection-bar"))).toBe(
      true,
    );
  });

  it("moves focus to the selection bar instead of the first row", async () => {
    const view = createView();
    view.render();
    listContainer(view).scrollTop = 250;

    chooseSelectArticles(view);
    await settle();

    expect(document.activeElement).toBe(
      find(view, ".rss-dashboard-selection-bar"),
    );
  });

  it("keeps the list where it was when Cancel ends selection", async () => {
    const view = createView();
    view.render();
    listContainer(view).scrollTop = 250;

    chooseSelectArticles(view);
    await settle();
    expect(find(view, ".rss-dashboard-selection-bar")).toBeTruthy();
    find(view, ".rss-dashboard-selection-cancel").click();
    await settle();

    expect(
      view.containerEl.querySelector(".rss-dashboard-selection-bar"),
    ).toBeNull();
    expect(listContainer(view).scrollTop).toBe(250);
  });

  it("keeps the reader on the same article when removing a tag drops articles above", async () => {
    const view = createView();
    view.render();
    listContainer(view).scrollTop = 250;

    await removeTagFromFirstTwoRows(view);

    // Item 2 was at the top of the viewport (offset -50); two rows above it
    // left the list, so the same article stays 50px above the container top.
    expect(find(view, ".rss-dashboard-undo-bar")).toBeTruthy();
    expect(visibleTitles(view)[0]).toBe("Item 2");
    expect(listContainer(view).scrollTop).toBe(50);
  });

  it("keeps the reader on the same article when Undo restores the articles", async () => {
    const view = createView();
    view.render();
    listContainer(view).scrollTop = 250;
    await removeTagFromFirstTwoRows(view);
    expect(listContainer(view).scrollTop).toBe(50);

    find(view, ".rss-dashboard-tag-removal-undo").click();
    await settle();

    expect(visibleTitles(view)[0]).toBe("Item 0");
    expect(listContainer(view).scrollTop).toBe(250);
  });

  it("keeps the list where it was after an article was opened earlier", async () => {
    const view = createView();
    view.render();
    Object.assign(view, { selectedArticle: makeArticles(1)[0] });
    listContainer(view).scrollTop = 250;

    chooseSelectArticles(view);
    await settle();
    expect(listContainer(view).scrollTop).toBe(250);
    find(view, ".rss-dashboard-selection-cancel").click();
    await settle();
    expect(listContainer(view).scrollTop).toBe(250);

    await removeTagFromFirstTwoRows(view);
    expect(listContainer(view).scrollTop).toBe(50);
    find(view, ".rss-dashboard-tag-removal-undo").click();
    await settle();
    expect(listContainer(view).scrollTop).toBe(250);
  });

  it("drops a pending scroll snapshot when the view closes", async () => {
    const view = createView();
    view.render();
    listContainer(view).scrollTop = 250;

    // Entering selection schedules the restore for the next frame; the view
    // closes before that frame runs.
    chooseSelectArticles(view);
    const pending = view as unknown as { pendingArticleScroll: unknown };
    expect(pending.pendingArticleScroll).not.toBeNull();

    await view.onClose();

    expect(pending.pendingArticleScroll).toBeNull();
  });

  it("starts at the top after a plain render while the restore frame was withheld", async () => {
    const view = createView();
    view.render();
    listContainer(view).scrollTop = 250;

    // A hidden document withholds the restore frame: a scroll-preserving
    // render leaves its snapshot pending, and a plain render (a filter or
    // state change) lands before any frame runs.
    chooseSelectArticles(view);
    view.render();
    view.refresh();
    await settle();

    expect(listContainer(view).scrollTop).toBe(0);
  });

  it("keeps the reader's place across repeated refreshes before a frame runs", async () => {
    const view = createView();
    view.render();
    listContainer(view).scrollTop = 250;

    // The reader's place must survive when several renders happen before the
    // document delivers a frame, rather than falling back to the top.
    view.refresh();
    view.refresh();
    view.refresh();
    await settle();

    expect(listContainer(view).scrollTop).toBe(250);
  });

  it("keeps the list where it was on a refresh", async () => {
    const view = createView();
    view.render();
    listContainer(view).scrollTop = 250;

    view.refresh();
    await settle();

    expect(listContainer(view).scrollTop).toBe(250);
  });

  it("still shows the top of the new page after a page change", async () => {
    const view = createView();
    view.render();
    listContainer(view).scrollTop = 250;

    (view as unknown as ViewInternals).handlePageChange(2);
    await settle();

    expect(listContainer(view).scrollTop).toBe(0);
    expect(visibleTitles(view)[0]).toBe("Item 10");
  });
});
