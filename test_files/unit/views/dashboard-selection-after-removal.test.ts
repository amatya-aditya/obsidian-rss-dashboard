import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App, type WorkspaceLeaf } from "obsidian";
import {
  deleteWithUndo,
  undoLastDelete,
} from "../../../src/views/article-deletion";
import { ArticleDeletionService } from "../../../src/services/article-deletion-service";
import { RssDashboardView } from "../../../src/views/dashboard-view";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type FeedItem,
} from "../../../src/types/types";

/**
 * When an action drops the selected card from the filtered list, the selection
 * moves to its rendered neighbour without opening the Reader, and mark-read-next
 * opens that neighbour once (#1468). Newest-first order renders a3, a2, a1.
 */
type ViewSeams = {
  currentFolder: string | null;
  selectedArticle: FeedItem | null;
  openSelectedArticle: (article: FeedItem) => Promise<void>;
  articleList: { getRenderedNeighbour: () => unknown };
};

const openViews: RssDashboardView[] = [];

beforeEach(() => {
  // jsdom lacks CSS.escape; fixture identifiers contain only letters/digits.
  vi.stubGlobal("CSS", { escape: (value: string) => value });
  // Skip the collapse animation so a removal is synchronous.
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query: string) =>
      ({
        matches: query === "(prefers-reduced-motion: reduce)",
      }) as MediaQueryList,
  );
});

afterEach(async () => {
  for (const view of openViews.splice(0)) await view.onClose();
  document.body.empty();
  vi.restoreAllMocks();
  // The CSS stub stays for the file: selection scrolls on a later frame, which
  // can land after a test ends. The isolated environment discards it.
});

type FixtureOptions = {
  viewStyle?: "list" | "card" | "feed";
  groupBy?: "none" | "feed";
  folder?: string | null;
  articleCount?: number;
  read?: boolean;
  starred?: boolean;
  /** Tags every article and filters the dashboard to this tag. */
  tagFilter?: string;
  /** Overrides the active dashboard tag filters to cover multi-tag entry rules. */
  tagFilters?: string[];
  /** Gives the plugin the service that deletes articles (#2407). */
  canDelete?: boolean;
  /** Adds a second feed of two articles and collapses the named section. */
  collapsedSection?: "Feed" | "Feed Two";
};

async function fixture(options: FixtureOptions = {}) {
  const settings = structuredClone(DEFAULT_SETTINGS);
  settings.viewStyle = options.viewStyle ?? "list";
  settings.articleGroupBy = options.groupBy ?? "none";
  settings.articleFilter = { type: "none", value: null };
  settings.dashboardMultiFilters = {
    statusFilters: [],
    tagFilters:
      options.tagFilters ?? (options.tagFilter ? [options.tagFilter] : []),
    logic: "OR",
  };
  settings.allArticlesPageSize = 0;
  settings.unreadArticlesPageSize = 0;
  settings.readArticlesPageSize = 0;
  settings.starredArticlesPageSize = 0;
  settings.display.mobileListToolbarStyle = "left-grid";
  settings.keywordRules.rules = [];
  settings.folders = [];

  const url = "https://example.com/feed";
  const items: FeedItem[] = Array.from(
    { length: options.articleCount ?? 3 },
    (_, index) => ({
      guid: `a${index + 1}`,
      title: `Article ${index + 1}`,
      link: `${url}/${index + 1}`,
      description: "",
      pubDate: `2026-10-${String(index + 1).padStart(2, "0")}T12:00:00Z`,
      read: options.read ?? false,
      starred: options.starred ?? false,
      tags: options.tagFilter
        ? [{ name: options.tagFilter, color: "#123456" }]
        : [],
      feedUrl: url,
      feedTitle: "Feed",
      coverImage: "",
    }),
  );
  settings.feeds = [
    {
      feedId: "feed-1",
      title: "Feed",
      url,
      folder: "",
      items,
      lastUpdated: 0,
    } as Feed,
  ];
  if (options.collapsedSection) {
    const otherUrl = "https://example.com/other";
    const otherItems: FeedItem[] = ["b1", "b2"].map((guid, index) => ({
      guid,
      title: `Other ${guid}`,
      link: `${otherUrl}/${guid}`,
      description: "",
      pubDate: `2026-09-${String(index + 1).padStart(2, "0")}T12:00:00Z`,
      read: false,
      starred: false,
      tags: [],
      feedUrl: otherUrl,
      feedTitle: "Feed Two",
      coverImage: "",
    }));
    settings.feeds.push({
      title: "Feed Two",
      url: otherUrl,
      folder: "",
      items: otherItems,
      lastUpdated: 0,
    } as Feed);
    settings.collapsedFeedSections = [options.collapsedSection];
  }

  const plugin = {
    settings,
    saveSettings: vi.fn(async () => {}),
    updateArticle: vi.fn(async () => {}),
    queueArticleStateSave: vi.fn(),
    flushPendingWrites: vi.fn(async () => {}),
    resolveCachedImageUrl: () => undefined,
    app: new App(),
    refreshDashboardViews: vi.fn(async () => view.refresh()),
    getDeletionViews: () => [view],
    articleDeletion: options.canDelete
      ? new ArticleDeletionService({
          getSettings: () => settings,
          saveSettings: async () => {},
          isReadOnly: () => false,
          keepCopy: () => {},
          sendReadStates: () => {},
          recentlyDeleted: {
            add: async () => {},
            remove: async () => {},
            removeOlderThan: async () => {},
            list: async () => [],
          },
        })
      : undefined,
  };
  const view: RssDashboardView = new RssDashboardView(
    { app: new App() } as unknown as WorkspaceLeaf,
    plugin as never,
  );
  const seams = view as unknown as ViewSeams;
  seams.currentFolder =
    options.folder === undefined ? "unread" : options.folder;
  openViews.push(view);
  document.body.append(view.containerEl);
  await view.onOpen();

  // Replacing the open path keeps the tests off the Reader leaf.
  const opened: string[] = [];
  vi.spyOn(seams, "openSelectedArticle").mockImplementation((article) => {
    opened.push(article.guid);
    return Promise.resolve();
  });

  const row = (guid: string) =>
    Array.from(view.containerEl.querySelectorAll<HTMLElement>("[id]")).find(
      (element) => element.id === `article-${guid}`,
    ) ?? null;
  const control = (guid: string, selector: string) => {
    const el = row(guid)?.querySelector<HTMLElement>(selector);
    if (!el) throw new Error(`No ${selector} for ${guid}`);
    return el;
  };
  const select = (guid: string) => {
    const item = settings.feeds
      .flatMap((feed) => feed.items)
      .find((candidate) => candidate.guid === guid);
    if (!item) throw new Error(`No item ${guid}`);
    view.setSelectedArticleFromExternal(item);
  };
  const selectedGuid = () => seams.selectedArticle?.guid ?? null;
  const highlighted = () =>
    Array.from(
      view.containerEl.querySelectorAll<HTMLElement>(
        ".rss-dashboard-article-item.active, .rss-dashboard-article-card.active, .rss-dashboard-feed-item.active",
      ),
    ).map((element) => element.id);

  return {
    view,
    seams,
    plugin,
    items,
    url,
    opened,
    row,
    control,
    select,
    selectedGuid,
    highlighted,
  };
}

describe.each(["list", "card", "feed"] as const)(
  "selection follows a removed card in %s view",
  (viewStyle) => {
    it("selects the next rendered card without opening the Reader", async () => {
      const f = await fixture({ viewStyle });
      f.select("a2");

      await f.view.actionToggleReadStatus();

      expect(f.row("a2")).toBeNull();
      expect(f.selectedGuid()).toBe("a1");
      expect(f.highlighted()).toEqual(["article-a1"]);
      expect(f.opened).toEqual([]);
    });

    it("selects the previous card when the last rendered card is removed", async () => {
      const f = await fixture({ viewStyle });
      f.select("a1");

      await f.view.actionToggleReadStatus();

      expect(f.selectedGuid()).toBe("a2");
      expect(f.highlighted()).toEqual(["article-a2"]);
    });

    it("clears the selection when the only matching card is removed", async () => {
      const f = await fixture({ viewStyle, articleCount: 1 });
      f.select("a1");

      await f.view.actionToggleReadStatus();
      expect(f.selectedGuid()).toBeNull();
      expect(f.highlighted()).toEqual([]);

      // A following toggle has nothing to act on.
      f.plugin.updateArticle.mockClear();
      await f.view.actionToggleReadStatus();
      expect(f.plugin.updateArticle).not.toHaveBeenCalled();
    });
  },
);

describe("selected article tag removal eligibility", () => {
  it("hides Select articles without exactly one active tag and matching results", async () => {
    const noTag = await fixture();
    noTag.view.containerEl
      .querySelector<HTMLElement>(".rss-dashboard-hamburger-button")
      ?.click();
    expect(
      noTag.view.containerEl.querySelector(
        ".rss-dashboard-select-articles-button",
      ),
    ).toBeNull();

    const noResults = await fixture({ tagFilter: "RSS", read: true });
    noResults.view.containerEl
      .querySelector<HTMLElement>(".rss-dashboard-hamburger-button")
      ?.click();
    expect(
      noResults.view.containerEl.querySelector(
        ".rss-dashboard-select-articles-button",
      ),
    ).toBeNull();

    const multipleTags = await fixture({
      tagFilter: "RSS",
      tagFilters: ["RSS", "Research"],
    });
    multipleTags.view.containerEl
      .querySelector<HTMLElement>(".rss-dashboard-hamburger-button")
      ?.click();
    expect(
      multipleTags.view.containerEl.querySelector(
        ".rss-dashboard-select-articles-button",
      ),
    ).toBeNull();
  });
});

describe("selection after removal, other filters and paths", () => {
  it("applies under the read filter when a card is marked unread", async () => {
    const f = await fixture({ folder: "read", read: true });
    f.select("a2");

    await f.view.actionToggleReadStatus();

    expect(f.row("a2")).toBeNull();
    expect(f.selectedGuid()).toBe("a1");
  });

  it("applies under the starred filter when a card is unstarred", async () => {
    const f = await fixture({ folder: "starred", starred: true });
    f.select("a2");

    await f.view.actionToggleStarStatus();

    expect(f.row("a2")).toBeNull();
    expect(f.selectedGuid()).toBe("a1");
  });

  it("skips rows the local search hides when choosing the neighbour", async () => {
    const f = await fixture();
    f.row("a1")?.classList.add("rss-dashboard-search-hidden");
    f.select("a2");

    await f.view.actionToggleReadStatus();

    expect(f.selectedGuid()).toBe("a3");
  });

  it("still finds a neighbour when the search hid the selected card itself", async () => {
    const f = await fixture();
    f.select("a2");
    f.row("a2")?.classList.add("rss-dashboard-search-hidden");

    await f.view.actionToggleReadStatus();

    expect(f.selectedGuid()).toBe("a1");
  });

  it("uses the rendered order in a grouped feed view", async () => {
    const f = await fixture({ viewStyle: "feed", groupBy: "feed" });
    f.select("a2");

    await f.view.actionToggleReadStatus();

    expect(f.selectedGuid()).toBe("a1");
  });

  it("applies under a tag filter when a tag edit drops the card", async () => {
    const f = await fixture({ tagFilter: "Review" });
    f.select("a2");

    f.view.applyExternalArticleUpdate("a2", f.url, { tags: [] });

    expect(f.row("a2")).toBeNull();
    expect(f.selectedGuid()).toBe("a1");
    expect(f.opened).toEqual([]);
  });

  it.each(["Feed", "Feed Two"] as const)(
    "skips cards in the collapsed %s section",
    async (collapsedSection) => {
      const f = await fixture({
        viewStyle: "feed",
        groupBy: "feed",
        collapsedSection,
      });
      const visible = Array.from(
        f.view.containerEl.querySelectorAll<HTMLElement>(
          ".rss-dashboard-feed-item",
        ),
      ).filter(
        (row) => !row.closest(".rss-dashboard-feed-section-cards.collapsed"),
      );
      const guidOf = (row: HTMLElement | undefined) =>
        row?.id.replace(/^article-/, "") ?? "";
      expect(visible.length).toBeGreaterThan(1);
      f.select(guidOf(visible[visible.length - 1]));

      await f.view.actionToggleReadStatus();

      // The collapsed section's cards are not on screen, so they never win.
      expect(f.selectedGuid()).toBe(guidOf(visible[visible.length - 2]));
    },
  );

  it("follows an update that arrives from the Reader", async () => {
    const f = await fixture();
    f.select("a2");

    f.view.applyExternalArticleUpdate("a2", f.url, { read: true });

    expect(f.selectedGuid()).toBe("a1");
    expect(f.opened).toEqual([]);
  });

  it("leaves mark all as read to its bulk re-render", async () => {
    const f = await fixture();
    f.select("a2");
    const walk = vi.spyOn(f.seams.articleList, "getRenderedNeighbour");

    f.view.actionMarkAllAsRead();

    expect(walk).not.toHaveBeenCalled();
  });
});

describe.each(["list", "card", "feed"] as const)(
  "selected article tag removal in %s view",
  (viewStyle) => {
    it("removes the filtered tag from selected articles and restores it with Undo", async () => {
      const f = await fixture({ viewStyle, tagFilter: "RSS", articleCount: 3 });
      f.view.containerEl
        .querySelector<HTMLElement>(".rss-dashboard-hamburger-button")
        ?.click();
      const entry = f.view.containerEl.querySelector<HTMLButtonElement>(
        ".rss-dashboard-select-articles-button",
      );
      expect(entry?.textContent).toBe("Select articles");
      entry?.click();

      const bar = f.view.containerEl.querySelector<HTMLElement>(
        ".rss-dashboard-selection-bar",
      );
      expect(bar).not.toBeNull();
      expect(
        f.view.containerEl.querySelectorAll(
          ".rss-dashboard-article-selection-checkbox",
        ),
      ).toHaveLength(3);

      const firstCheckbox = f.control(
        "a1",
        ".rss-dashboard-article-selection-checkbox",
      ) as HTMLInputElement;
      firstCheckbox.click();
      expect(
        bar?.querySelector(".rss-dashboard-selection-count")?.textContent,
      ).toBe("1 selected");
      const remove = bar?.querySelector<HTMLButtonElement>(
        ".rss-dashboard-selection-remove",
      );
      expect(remove?.disabled).toBe(false);
      expect(remove?.getAttribute("aria-label")).toBe(
        "Remove tag RSS from 1 article",
      );
      remove?.click();
      await Promise.resolve();
      await Promise.resolve();

      expect(f.row("a1")).toBeNull();
      expect(f.items[0]?.tags).toEqual([]);
      expect(f.items[0]?.autoTagExceptions).toEqual(["RSS"]);
      expect(f.items[1]?.tags).toEqual([{ name: "RSS", color: "#123456" }]);
      expect(
        document.querySelector<HTMLButtonElement>(
          ".rss-dashboard-tag-removal-undo",
        ),
      ).not.toBeNull();

      document
        .querySelector<HTMLButtonElement>(".rss-dashboard-tag-removal-undo")
        ?.click();
      await Promise.resolve();
      await Promise.resolve();
      expect(f.items[0]?.tags).toEqual([{ name: "RSS", color: "#123456" }]);
      expect(f.items[0]?.autoTagExceptions).toEqual([]);
      expect(f.items[0]?.read).toBe(false);
      expect(f.row("a1")).not.toBeNull();
    });

    it("selects all loaded results, clears them, and shift-selects the visible range", async () => {
      const f = await fixture({ viewStyle, tagFilter: "RSS", articleCount: 3 });
      f.view.containerEl
        .querySelector<HTMLElement>(".rss-dashboard-hamburger-button")
        ?.click();
      f.view.containerEl
        .querySelector<HTMLButtonElement>(
          ".rss-dashboard-select-articles-button",
        )
        ?.click();
      const bar = f.view.containerEl.querySelector<HTMLElement>(
        ".rss-dashboard-selection-bar",
      );
      bar
        ?.querySelector<HTMLInputElement>(".rss-dashboard-selection-page")
        ?.click();
      expect(
        bar?.querySelector(".rss-dashboard-selection-count")?.textContent,
      ).toBe("3 selected");
      expect(
        Array.from(
          f.view.containerEl.querySelectorAll<HTMLInputElement>(
            ".rss-dashboard-article-selection-checkbox",
          ),
        ).every((checkbox) => checkbox.checked),
      ).toBe(true);

      bar
        ?.querySelector<HTMLInputElement>(".rss-dashboard-selection-page")
        ?.click();
      expect(
        bar?.querySelector(".rss-dashboard-selection-count")?.textContent,
      ).toBe("0 selected");
      const first = f.control(
        "a3",
        ".rss-dashboard-article-selection-checkbox",
      ) as HTMLInputElement;
      const last = f.control(
        "a1",
        ".rss-dashboard-article-selection-checkbox",
      ) as HTMLInputElement;
      first.click();
      last.dispatchEvent(
        new MouseEvent("click", { bubbles: true, shiftKey: true }),
      );
      expect(
        bar?.querySelector(".rss-dashboard-selection-count")?.textContent,
      ).toBe("3 selected");

      bar?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
      expect(
        f.view.containerEl.querySelector(".rss-dashboard-selection-bar"),
      ).toBeNull();
      expect(
        f.view.containerEl.querySelector(
          ".rss-dashboard-article-selection-checkbox",
        ),
      ).toBeNull();
    });
  },
);

describe("article selection mode after layout changes", () => {
  it.each([
    ["view style", "handleToggleViewStyle", "card"],
    ["grouping", "handleGroupChange", "feed"],
  ] as const)(
    "exits when the Dashboard %s changes",
    async (_label, method, value) => {
      const f = await fixture({ tagFilter: "RSS" });
      f.view.containerEl
        .querySelector<HTMLElement>(".rss-dashboard-hamburger-button")
        ?.click();
      f.view.containerEl
        .querySelector<HTMLButtonElement>(
          ".rss-dashboard-select-articles-button",
        )
        ?.click();

      expect(
        f.view.containerEl.querySelector(".rss-dashboard-selection-bar"),
      ).not.toBeNull();

      const layoutChange = (
        f.seams as unknown as Record<string, (next: string) => void>
      )[method];
      layoutChange.call(f.view, value);
      await Promise.resolve();

      expect(
        f.view.containerEl.querySelector(".rss-dashboard-selection-bar"),
      ).toBeNull();
      expect(
        f.view.containerEl.querySelector(
          ".rss-dashboard-article-selection-checkbox",
        ),
      ).toBeNull();
    },
  );
});

describe("mark read and next", () => {
  it("opens the advanced neighbour once when the filter removed the card", async () => {
    const f = await fixture();
    f.select("a3");

    await f.view.actionMarkReadAndNext();

    expect(f.opened).toEqual(["a2"]);
  });

  it("walks the list once across several presses with no skips", async () => {
    const f = await fixture();
    f.select("a3");

    await f.view.actionMarkReadAndNext();
    await f.view.actionMarkReadAndNext();
    await f.view.actionMarkReadAndNext();

    expect(f.opened).toEqual(["a2", "a1"]);
  });

  it("advances and opens one article when the read card stays in the list", async () => {
    const f = await fixture({ folder: null, read: true });
    f.select("a3");

    await f.view.actionMarkReadAndNext();

    expect(f.opened).toEqual(["a2"]);
  });
});

describe("article action activation", () => {
  const click = (el: HTMLElement, detail: number) =>
    el.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, detail }),
    );

  const actions = [
    ".rss-dashboard-read-toggle",
    ".rss-dashboard-save-toggle",
    ".rss-dashboard-star-toggle",
    ".rss-dashboard-tags-toggle",
  ];

  it.each(["list", "card", "feed"] as const)(
    "preserves selection, focus, and scroll when an action is clicked in %s view",
    async (viewStyle) => {
      const f = await fixture({ viewStyle, folder: null });
      f.select("a1");
      const list = f.view.containerEl.querySelector<HTMLElement>(
        ".rss-dashboard-articles-list",
      );
      if (!list) throw new Error("No article list");
      list.scrollTop = 120;
      const scrollIntoView = vi.spyOn(Element.prototype, "scrollIntoView");
      scrollIntoView.mockClear();

      for (const selector of actions) {
        const control = f.control("a2", selector);
        control.focus();
        click(control, 1);

        expect(f.selectedGuid()).toBe("a1");
        if (selector === ".rss-dashboard-tags-toggle") {
          // Opening the tag menu transfers focus into its own controls.
          expect(document.activeElement).not.toBe(f.view.containerEl);
        } else {
          expect(document.activeElement).toBe(control);
        }
        expect(list.scrollTop).toBe(120);
        expect(scrollIntoView).not.toHaveBeenCalled();
      }

      expect(f.opened).toEqual([]);
    },
  );

  it.each(["list", "card", "feed"] as const)(
    "preserves selection, focus, and scroll for Enter and Space in %s view",
    async (viewStyle) => {
      const f = await fixture({ viewStyle, folder: null });
      f.select("a1");
      const list = f.view.containerEl.querySelector<HTMLElement>(
        ".rss-dashboard-articles-list",
      );
      if (!list) throw new Error("No article list");
      list.scrollTop = 120;
      const scrollIntoView = vi.spyOn(Element.prototype, "scrollIntoView");
      scrollIntoView.mockClear();

      for (const selector of actions) {
        const control = f.control("a2", selector);
        for (const key of ["Enter", " "]) {
          control.focus();
          control.dispatchEvent(
            new KeyboardEvent("keydown", {
              key,
              bubbles: true,
              cancelable: true,
            }),
          );

          expect(f.selectedGuid()).toBe("a1");
          expect(document.activeElement).toBe(control);
          expect(list.scrollTop).toBe(120);
          expect(scrollIntoView).not.toHaveBeenCalled();
        }
      }

      expect(f.opened).toEqual([]);
    },
  );

  it("still ends with a usable selection and focus when the click removes the card", async () => {
    const f = await fixture();
    const read = f.control("a2", ".rss-dashboard-read-toggle");
    f.select("a2");
    read.focus();

    click(read, 1);

    expect(f.row("a2")).toBeNull();
    expect(f.selectedGuid()).toBe("a1");
    expect(document.activeElement).toBe(f.view.containerEl);
  });
});

describe("deleting articles (#2407)", () => {
  /** The rest of the view follows after a frame, which a busy computer delays. */
  const LATER = { timeout: 4000 };

  const listed = (f: Awaited<ReturnType<typeof fixture>>) =>
    f.plugin.settings.feeds[0]?.items.map(({ guid }) => guid);
  const button = (root: ParentNode, text: string) =>
    Array.from(root.querySelectorAll("button")).find(
      (element) => element.textContent === text,
    );

  it("moves to the next article, and to the one before at the end", async () => {
    const f = await fixture({ canDelete: true });
    f.select("a2");

    f.view.actionDeleteArticle();
    expect(f.row("a2")).toBeNull();
    expect(f.selectedGuid()).toBe("a1");
    expect(f.highlighted()).toEqual(["article-a1"]);

    f.view.actionDeleteArticle();
    expect(f.selectedGuid()).toBe("a3");

    f.view.actionDeleteArticle();
    expect(f.selectedGuid()).toBeNull();
    expect(listed(f)).toEqual([]);
    expect(f.opened).toEqual([]);
  });

  it("leaves the selection alone when another article is deleted", async () => {
    const f = await fixture({ canDelete: true });
    f.select("a3");
    const [first] = f.items;
    if (first) f.view.deleteArticle(first);
    expect(f.selectedGuid()).toBe("a3");
    expect(listed(f)).toEqual(["a2", "a3"]);
  });

  it("asks before it deletes a starred article", async () => {
    const f = await fixture({ canDelete: true, starred: true });
    f.select("a2");

    f.view.actionDeleteArticle();
    expect(listed(f)).toHaveLength(3);
    const modal =
      document.body.querySelector<HTMLElement>(".modal") ?? document;
    button(modal, "Delete")?.click();

    expect(listed(f)).toEqual(["a1", "a3"]);
  });

  it("deletes selected articles with no tag filter, and D does the same", async () => {
    const f = await fixture({ canDelete: true, articleCount: 4 });
    f.view.containerEl
      .querySelector<HTMLElement>(".rss-dashboard-hamburger-button")
      ?.click();
    f.view.containerEl
      .querySelector<HTMLElement>(".rss-dashboard-select-articles-button")
      ?.click();
    const bar = () =>
      f.view.containerEl.querySelector<HTMLElement>(
        ".rss-dashboard-selection-bar",
      );
    expect(bar()?.getAttribute("aria-label")).toBe("Select articles");
    expect(bar()?.querySelector(".rss-dashboard-selection-remove")).toBeNull();
    const deleteButton = () =>
      bar()?.querySelector<HTMLButtonElement>(
        ".rss-dashboard-selection-delete",
      );
    expect(deleteButton()?.disabled).toBe(true);
    f.view.actionDeleteArticle();
    expect(listed(f)).toHaveLength(4);

    for (const guid of ["a1", "a3"]) {
      f.control(guid, ".rss-dashboard-article-selection-checkbox").click();
    }
    expect(deleteButton()?.getAttribute("aria-label")).toBe(
      "Delete 2 articles",
    );
    f.view.actionDeleteArticle();

    expect(listed(f)).toEqual(["a2", "a4"]);
    expect(f.row("a1")).toBeNull();
    await vi.waitFor(() => expect(bar()).toBeNull(), LATER);
  });

  it("leaves select mode after one selected article is deleted", async () => {
    const f = await fixture({ canDelete: true, articleCount: 4 });
    f.view.containerEl
      .querySelector<HTMLElement>(".rss-dashboard-hamburger-button")
      ?.click();
    f.view.containerEl
      .querySelector<HTMLElement>(".rss-dashboard-select-articles-button")
      ?.click();
    f.control("a1", ".rss-dashboard-article-selection-checkbox").click();
    f.view.actionDeleteArticle();

    expect(f.row("a1")).toBeNull();
    await vi.waitFor(
      () =>
        expect(
          f.view.containerEl.querySelector(
            ".rss-dashboard-selection-bar, .rss-dashboard-article-selection-checkbox",
          ),
        ).toBeNull(),
      LATER,
    );
  });

  it("selects the page, then offers all pages", async () => {
    const f = await fixture({ canDelete: true, articleCount: 5 });
    f.plugin.settings.unreadArticlesPageSize = 2;
    f.view.refresh();
    f.view.containerEl
      .querySelector<HTMLElement>(".rss-dashboard-hamburger-button")
      ?.click();
    f.view.containerEl
      .querySelector<HTMLElement>(".rss-dashboard-select-articles-button")
      ?.click();
    const click = (text: string) => button(f.view.containerEl, text)?.click();
    const label = () =>
      f.view.containerEl
        .querySelector(".rss-dashboard-selection-delete")
        ?.getAttribute("aria-label");
    const titleBarHidden = () =>
      f.view.containerEl.querySelector(
        ".rss-dashboard-selecting-articles .rss-dashboard-articles-header",
      ) !== null;
    expect(titleBarHidden()).toBe(true);

    const page = () =>
      f.view.containerEl.querySelector<HTMLInputElement>(
        ".rss-dashboard-selection-page",
      ) as HTMLInputElement;
    const link = () => button(f.view.containerEl, "Select all 5");

    f.control("a5", ".rss-dashboard-article-selection-checkbox").click();
    expect([page().checked, page().indeterminate]).toEqual([false, true]);
    expect(link()).toBeFalsy();
    page().click();
    expect(label()).toBe("Delete 0 articles");

    page().click();
    expect([page().checked, page().indeterminate]).toEqual([true, false]);
    expect(label()).toBe("Delete 2 articles");
    click("Select all 5");
    expect(label()).toBe("Delete 5 articles");
    expect(link()).toBeFalsy();
    page().click();
    expect(label()).toBe("Delete 0 articles");
    page().click();
    f.view.actionDeleteArticle();
    expect(listed(f)).toEqual(["a1", "a2", "a3"]);
    await vi.waitFor(() => expect(titleBarHidden()).toBe(false), LATER);
  });

  it("moves the next page's first article up without a full redraw", async () => {
    const f = await fixture({ canDelete: true, articleCount: 4 });
    f.plugin.settings.unreadArticlesPageSize = 2;
    f.view.refresh();
    const render = vi.spyOn(f.view, "render");
    f.select("a4");
    expect(f.row("a2")).toBeNull();

    f.view.actionDeleteArticle();
    expect(f.row("a4")).toBeNull();
    await vi.waitFor(() => expect(f.row("a2")).not.toBeNull(), LATER);
    expect(render).not.toHaveBeenCalled();
  });

  it("scrolls to the first of several articles that Undo puts back", async () => {
    const f = await fixture({ canDelete: true, articleCount: 4 });
    const scrolledTo: string[] = [];
    vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(
      function (this: HTMLElement) {
        scrolledTo.push(this.id);
      },
    );
    deleteWithUndo(f.plugin as never, f.items.slice(0, 2));
    await vi.waitFor(() => expect(f.row("a1")).toBeNull());

    undoLastDelete(f.plugin as never);
    await vi.waitFor(() => expect(scrolledTo).toEqual(["article-a2"]), LATER);
    expect(f.row("a1")).not.toBeNull();
  });
});
