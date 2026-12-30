import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "obsidian";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import {
  DEFAULT_SETTINGS,
  type FeedItem,
  type RssDashboardSettings,
} from "../../../src/types/types";
import { RssDashboardView } from "../../../src/views/dashboard-view";

// A refresh can finish while an article is open in the dashboard. These tests
// use the real ArticleRenderer, because the bug was in what it drew again.

const fetchMock = vi.hoisted(() => vi.fn());

vi.mock("../../../src/utils/full-article-fetch", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../../../src/utils/full-article-fetch")
  >()),
  fetchFullArticleContentWithOutcome: fetchMock,
}));

vi.mock("../../../src/utils/platform-utils", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../../../src/utils/platform-utils")
  >()),
  robustFetch: vi.fn(),
  shouldUseMobileSidebarLayout: (width: number) => width < 1200,
}));

const sidebarRender = vi.fn();

const FEED_URL = "https://example.com/feed.xml";
const LONG = "Sentence of article body text. ".repeat(12);

function makeItem(index: number): FeedItem {
  return {
    title: `Item ${index}`,
    link: `https://example.com/${index}`,
    description: `<p>RSS body ${index}. ${LONG}</p>`,
    pubDate: new Date(Date.UTC(2026, 0, 1) - index * 1000).toISOString(),
    guid: `${FEED_URL}#${index}`,
    read: false,
    starred: false,
    tags: [],
    feedTitle: "Example",
    feedUrl: FEED_URL,
    coverImage: "",
  };
}

interface TestPlugin {
  settings: RssDashboardSettings;
  isReadOnlyStorage: boolean;
}

interface ViewInternals {
  containerEl: HTMLElement;
  inlineArticle: FeedItem | null;
  sidebar: { render(): void; clearFolderPathCache(): void };
  createArticleRenderer(): void;
  render(): void;
  refresh(): void;
  handleViewportResizeModeTransition(): void;
}

function makeView(): { view: ViewInternals; plugin: TestPlugin } {
  const settings = JSON.parse(
    JSON.stringify(DEFAULT_SETTINGS),
  ) as RssDashboardSettings;
  settings.feeds = [
    {
      title: "Example",
      url: FEED_URL,
      folder: "",
      items: [makeItem(0), makeItem(1)],
      lastUpdated: Date.now(),
    },
  ];
  const plugin = {
    settings,
    isReadOnlyStorage: false,
    saveSettings: vi.fn(async () => {}),
    updateArticle: vi.fn(async () => {}),
  };
  const leaf = { app: new App(), updateHeader: vi.fn() };
  const view = new RssDashboardView(
    leaf as unknown as import("obsidian").WorkspaceLeaf,
    plugin as never,
  ) as unknown as ViewInternals;
  // render() draws into the second child of the view root.
  view.containerEl.empty();
  view.containerEl.createDiv();
  view.containerEl.createDiv();
  document.body.appendChild(view.containerEl);
  // onOpen() makes these two.
  view.createArticleRenderer();
  view.sidebar = { render: sidebarRender, clearFolderPathCache: vi.fn() };
  return { view, plugin };
}

const flush = (): Promise<void> =>
  new Promise((resolve) => window.setTimeout(resolve, 0));

function readerBody(view: ViewInternals): HTMLElement {
  const body = view.containerEl.querySelector<HTMLElement>(
    ".inline-reader-content",
  );
  if (!body) throw new Error("No open article");
  return body;
}

function toggle(view: ViewInternals): HTMLButtonElement {
  const button = Array.from(readerBody(view).querySelectorAll("button")).find(
    (candidate) => /^Show (fetched|RSS) content$/.test(candidate.textContent),
  );
  if (!button) throw new Error("No version toggle");
  return button;
}

describe("Dashboard refresh with an open article", () => {
  beforeEach(() => {
    installObsidianDomPolyfills();
    document.body.empty();
    vi.clearAllMocks();
    fetchMock.mockResolvedValue({
      content: `<p>Fetched body. ${LONG}</p>`,
      failureType: "none",
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.empty();
  });

  async function openFetchedArticle() {
    const { view, plugin } = makeView();
    view.inlineArticle = plugin.settings.feeds[0].items[0];
    view.render();
    await flush();
    toggle(view).click();
    readerBody(view).scrollTop = 480;
    return { view, plugin };
  }

  it("keeps the fetched version and the reading position", async () => {
    const { view } = await openFetchedArticle();
    const body = readerBody(view);

    view.refresh();
    await flush();

    expect(readerBody(view)).toBe(body);
    expect(body.scrollTop).toBe(480);
    expect(toggle(view).textContent).toBe("Show RSS content");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    toggle(view).click();
    expect(toggle(view).textContent).toBe("Show fetched content");
  });

  it("keeps the article when the tablet is rotated", async () => {
    const width = vi.spyOn(window, "innerWidth", "get").mockReturnValue(1400);
    const { view } = await openFetchedArticle();
    view.handleViewportResizeModeTransition();
    const body = readerBody(view);
    sidebarRender.mockClear();

    for (const next of [800, 1400]) {
      width.mockReturnValue(next);
      view.handleViewportResizeModeTransition();
      await flush();

      expect(readerBody(view)).toBe(body);
      expect(body.scrollTop).toBe(480);
      expect(toggle(view).textContent).toBe("Show RSS content");
    }
    expect(sidebarRender).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("lets a page fetch that is still running finish", async () => {
    let finish: (result: unknown) => void = () => {};
    fetchMock.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const { view, plugin } = makeView();
    view.inlineArticle = plugin.settings.feeds[0].items[0];
    view.render();

    view.refresh();
    finish({ content: `<p>Fetched body. ${LONG}</p>`, failureType: "none" });
    await flush();

    expect(toggle(view).textContent).toBe("Show fetched content");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("still updates the sidebar and the article's buttons", async () => {
    const { view, plugin } = await openFetchedArticle();
    const star = view.containerEl.querySelector<HTMLElement>(
      ".inline-reader-header .rss-reader-star-toggle",
    );
    const before = star?.outerHTML;
    sidebarRender.mockClear();

    plugin.settings.feeds[0].items[0].starred = true;
    view.refresh();

    expect(sidebarRender).toHaveBeenCalled();
    expect(star?.isConnected).toBe(true);
    expect(star?.outerHTML).not.toBe(before);
  });

  it("shows and removes a storage notice above the article", async () => {
    const { view, plugin } = await openFetchedArticle();
    const banners = () =>
      view.containerEl.querySelectorAll(".rss-storage-read-only-banner");

    plugin.isReadOnlyStorage = true;
    view.refresh();
    view.refresh();
    expect(banners()).toHaveLength(1);
    expect(
      banners()[0].nextElementSibling?.classList.contains(
        "inline-reader-header",
      ),
    ).toBe(true);

    plugin.isReadOnlyStorage = false;
    view.refresh();
    expect(banners()).toHaveLength(0);
  });

  it("shows the articles that arrived when the reader goes back", async () => {
    const { view, plugin } = await openFetchedArticle();
    plugin.settings.feeds[0].items.push(makeItem(2));
    view.refresh();

    view.inlineArticle = null;
    view.render();

    expect(view.containerEl.textContent).toContain("Item 2");
  });

  it("draws another article that was opened since", async () => {
    const { view, plugin } = await openFetchedArticle();
    view.inlineArticle = plugin.settings.feeds[0].items[1];

    view.refresh();
    await flush();

    expect(readerBody(view).textContent).toContain("RSS body 1.");
  });
});
