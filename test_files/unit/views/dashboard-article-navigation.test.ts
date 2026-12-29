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

vi.mock("../../../src/utils/platform-utils", () => ({
  robustFetch: vi.fn(),
  ensureUtf8Meta: (html: string) => html,
  isNarrowViewport: () => false,
  shouldUseMobileSidebarLayout: () => false,
  setCssProps: (element: HTMLElement, props: Record<string, string>) => {
    for (const [property, value] of Object.entries(props)) {
      element.style.setProperty(property, value);
    }
  },
}));

vi.mock("../../../src/components/article-list", () => ({
  ArticleList: class ArticleListMock {
    constructor(..._args: unknown[]) {}
    render(): void {}
    destroy(): void {}
    refilter(..._args: unknown[]): void {}
    setSelectedArticle(..._args: unknown[]): void {}
    hasArticle(..._args: unknown[]): boolean {
      return false;
    }
    insertArticleInPlace(..._args: unknown[]): boolean {
      return false;
    }
    removeArticleInPlace(..._args: unknown[]): void {}
    updateArticleInPlace(..._args: unknown[]): void {}
  },
}));

vi.mock("../../../src/components/sidebar", () => ({
  Sidebar: class SidebarMock {
    constructor(..._args: unknown[]) {}
    render(): void {}
    clearFolderPathCache(): void {}
    destroy(): void {}
    showEditFeedModal(..._args: unknown[]): void {}
  },
}));

vi.mock("../../../src/modals/feed-manager-modal", () => ({
  FeedManagerModal: class FeedManagerModalMock {
    constructor(..._args: unknown[]) {}
    open(): void {}
  },
}));

vi.mock("../../../src/modals/mobile-navigation-modal", () => ({
  MobileNavigationModal: class MobileNavigationModalMock {
    constructor(..._args: unknown[]) {}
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
    constructor(..._args: unknown[]) {}
    verifyAllSavedArticles(..._args: unknown[]): void {}
  },
}));

function cloneSettings(): RssDashboardSettings {
  return JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as RssDashboardSettings;
}

function makeFeed(url: string, items: Partial<FeedItem>[] = []): Feed {
  return {
    title: `Feed (${url})`,
    url,
    folder: "",
    items: items.map((item, index) => ({
      title: `Item ${index}`,
      link: `${url}#${index}`,
      description: "<p>Excerpt</p>",
      pubDate: new Date(Date.now() - index * 1000).toISOString(),
      guid: `${url}#${index}`,
      read: false,
      starred: false,
      tags: [],
      feedTitle: `Feed (${url})`,
      feedUrl: url,
      coverImage: "",
      ...item,
    })),
    lastUpdated: Date.now(),
  };
}

interface DashboardViewInternal {
  containerEl: HTMLElement;
  currentFolder: string | null;
  getFilteredArticles(): FeedItem[];
  handleArticleClick(article: FeedItem): Promise<void>;
  getCurrentPage(): number;
  createArticleRenderer(): void;
}

function makeView(settings: RssDashboardSettings): DashboardViewInternal {
  const plugin = {
    settings,
    saveSettings: vi.fn(async () => {}),
    updateArticle: vi.fn(async () => {}),
  };
  const view = new RssDashboardView(
    { app: new App(), updateHeader: vi.fn() } as never,
    plugin as never,
  ) as unknown as DashboardViewInternal;
  // render() draws into the second child of the view root.
  view.containerEl.empty();
  view.containerEl.createDiv();
  view.containerEl.createDiv();
  document.body.appendChild(view.containerEl);
  view.createArticleRenderer();
  return view;
}

describe("Previous and Next article in the inline Reader (#2350)", () => {
  let settings: RssDashboardSettings;

  beforeEach(() => {
    installObsidianDomPolyfills();
    document.body.empty();
    settings = cloneSettings();
    settings.readerViewLocation = "inline";
    settings.display.autoMarkReadOnOpen = true;
    // No link, so nothing is fetched.
    const items = ["A", "B", "C", "D"].map((title) => ({ title, link: "" }));
    settings.feeds = [makeFeed("https://example.com/feed", items)];
  });

  const title = (view: DashboardViewInternal) =>
    view.containerEl.querySelector(".inline-reader-content h1")?.textContent;

  async function press(
    view: DashboardViewInternal,
    direction: "Previous" | "Next",
    expected: string,
  ): Promise<void> {
    Array.from(
      view.containerEl.querySelectorAll<HTMLElement>(
        ".inline-reader-content nav button",
      ),
    )
      .find((button) => button.textContent?.startsWith(direction))
      ?.click();
    await vi.waitFor(() => expect(title(view)).toBe(expected));
  }

  async function openAt(
    view: DashboardViewInternal,
    index: number,
  ): Promise<void> {
    const article = view.getFilteredArticles()[index];
    if (!article) throw new Error("no article");
    await view.handleArticleClick(article);
    await vi.waitFor(() => expect(title(view)).toBe(article.title));
  }

  it("keeps the order of the unread list while its articles become read", async () => {
    const view = makeView(settings);
    view.currentFolder = "unread";
    await openAt(view, 1);
    await press(view, "Next", "C");
    await press(view, "Previous", "B");
    await press(view, "Previous", "A");
  });

  it("moves the list to the page of the article it opens", async () => {
    settings.allArticlesPageSize = 2;
    const view = makeView(settings);
    await openAt(view, 1);
    expect(view.getCurrentPage()).toBe(1);
    await press(view, "Next", "C");
    expect(view.getCurrentPage()).toBe(2);
  });
});
