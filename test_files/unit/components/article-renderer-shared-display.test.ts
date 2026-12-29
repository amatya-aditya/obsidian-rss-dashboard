// The inline Reader shows an article through the module it shares with the tab
// Reader (#2348). These cases pin what it lacked before.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Component } from "obsidian";
import { ArticleRenderer } from "../../../src/components/article-renderer";
import { ReaderLightbox } from "../../../src/components/reader-lightbox";
import {
  DEFAULT_SETTINGS,
  FeedItem,
  RssDashboardSettings,
} from "../../../src/types/types";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

const fetchFullArticleContentWithOutcomeMock = vi.hoisted(() => vi.fn());

vi.mock("../../../src/utils/full-article-fetch", async () => {
  const actual = await vi.importActual<
    typeof import("../../../src/utils/full-article-fetch")
  >("../../../src/utils/full-article-fetch");

  return {
    ...actual,
    fetchFullArticleContentWithOutcome: fetchFullArticleContentWithOutcomeMock,
  };
});

installObsidianDomPolyfills();

function makeItem(overrides: Partial<FeedItem> = {}): FeedItem {
  return {
    title: "A needle in the title",
    // No link, so nothing is fetched when the article opens.
    link: "",
    description: "",
    content: '<p>Text.</p><img src="https://example.com/a.png" alt="Chart">',
    pubDate: "2026-01-01T00:00:00Z",
    guid: "shared-display",
    read: false,
    starred: true,
    tags: [],
    feedTitle: "Test Feed",
    feedUrl: "https://example.com/rss.xml",
    coverImage: "",
    mediaType: "article",
    saved: false,
    ...overrides,
  };
}

describe("ArticleRenderer shared article display", () => {
  let settings: RssDashboardSettings;
  let container: HTMLElement;
  const onArticleUpdate = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    document.body.empty();
    settings = structuredClone(DEFAULT_SETTINGS);
    container = document.body.createDiv();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.empty();
  });

  async function render(item: FeedItem): Promise<void> {
    await new ArticleRenderer({
      app: {
        workspace: { getLeavesOfType: vi.fn().mockReturnValue([]) },
        vault: { getAbstractFileByPath: vi.fn() },
      } as never,
      component: new Component(),
      settings,
      onArticleSave: vi.fn(),
      onArticleUpdate,
    }).render(container, item);
  }

  it("opens the image viewer when an image is clicked", async () => {
    const open = vi
      .spyOn(ReaderLightbox.prototype, "open")
      .mockImplementation(() => undefined);
    await render(makeItem());

    const image = container.querySelector<HTMLElement>("img[role='button']");
    expect(image).not.toBeNull();
    image?.click();

    expect(open).toHaveBeenCalledTimes(1);
  });

  it("marks highlighted words in the title", async () => {
    settings.highlights = {
      ...settings.highlights,
      enabled: true,
      highlightInTitles: true,
      words: [
        {
          id: "w1",
          text: "needle",
          color: "#ff0000",
          enabled: true,
          wholeWord: true,
          caseSensitive: false,
          createdAt: 0,
        },
      ],
    } as RssDashboardSettings["highlights"];
    await render(makeItem());

    const title = container.querySelector("h1");
    expect(title?.textContent).toBe("A needle in the title");
    expect(title?.querySelector("mark")?.textContent).toBe("needle");
  });

  it("offers Fetch now on an imported preview and shows the fetched article", async () => {
    fetchFullArticleContentWithOutcomeMock.mockResolvedValue({
      content: "<p>The whole article from its page.</p>",
      failureType: "none",
    });
    const item = makeItem({
      link: "https://example.com/article",
      // Rich feed markup: other imported previews are fetched on opening.
      content:
        '<p>Preview.</p><img src="https://substackcdn.com/image/fetch/a.png">',
      starredImportContentState: "unfetched",
    });
    await render(item);
    expect(fetchFullArticleContentWithOutcomeMock).not.toHaveBeenCalled();

    container
      .querySelector<HTMLElement>(".rss-reader-starred-import-fetch-now")
      ?.click();

    await vi.waitFor(() =>
      expect(container.textContent).toContain(
        "The whole article from its page.",
      ),
    );
    expect(
      container.querySelector(".rss-reader-starred-import-banner"),
    ).toBeNull();
    expect(onArticleUpdate).toHaveBeenCalledWith(
      item,
      expect.objectContaining({ starredImportContentState: undefined }),
      false,
    );
  });
});
