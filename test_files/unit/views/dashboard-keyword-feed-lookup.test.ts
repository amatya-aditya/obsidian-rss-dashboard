import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { App } from "obsidian";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type FeedItem,
  type RssDashboardSettings,
  type KeywordFilterRule,
} from "../../../src/types/types";
import type { FilterContext } from "../../../src/utils/filter-detection";
import { RssDashboardView } from "../../../src/views/dashboard-view";
import { hiddenByRules, readStatusBar } from "./status-bar-reader";

// Keep filtering and scope selection real; record only the article-list boundary.
let articleListArgs: unknown[] = [];
let emptyStateContext: FilterContext | null = null;

vi.mock("../../../src/utils/platform-utils", () => ({
  robustFetch: vi.fn(),
  ensureUtf8Meta: (html: string) => html,
  shouldUseMobileSidebarLayout: () => false,
}));

vi.mock("../../../src/components/article-list", () => ({
  ArticleList: class ArticleListMock {
    constructor(...args: unknown[]) {
      articleListArgs = args;
    }
    render = vi.fn();
    destroy = vi.fn();
    refilter = vi.fn();
    setSelectedArticle = vi.fn();
    updateRefreshButtonText = vi.fn();
    setEmptyStateContext = vi.fn((context: FilterContext) => {
      emptyStateContext = context;
    });
    setSearchQuery = vi.fn();
  },
}));

vi.mock("../../../src/components/sidebar", () => ({
  Sidebar: class SidebarMock {
    constructor(..._args: unknown[]) {}
    render(): void {}
    clearFolderPathCache(): void {}
    destroy(): void {}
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
    verifyAllSavedArticles(): void {}
  },
}));

function rule(keyword: string): KeywordFilterRule {
  return {
    id: keyword,
    type: "exclude",
    keyword,
    matchMode: "partial",
    applyToTitle: true,
    applyToSummary: false,
    applyToContent: false,
    enabled: true,
    createdAt: 0,
  };
}

function item(
  guid: string,
  title = guid,
  extra: Partial<FeedItem> = {},
): FeedItem {
  return {
    guid,
    title,
    link: `https://example.com/${guid}`,
    description: "",
    pubDate: "2026-10-01T00:00:00.000Z",
    read: false,
    starred: false,
    tags: [],
    feedTitle: "",
    feedUrl: "",
    coverImage: "",
    ...extra,
  };
}

function feed(title: string, items: FeedItem[], keyword = "local"): Feed {
  return {
    title,
    url: `https://example.com/${title}`,
    folder: "",
    items,
    lastUpdated: 0,
    keywordRules: {
      overrideGlobalRules: false,
      includeLogic: "AND",
      rules: [rule(keyword)],
    },
  };
}

interface ViewInternals {
  currentFeed: Feed | null;
  setupSidebarResize(): void;
  applyKeywordFiltersWithStats(
    articles: FeedItem[],
    feedsByUrl?: ReadonlyMap<string, Feed>,
  ): FeedItem[];
  findFeedForArticle(
    article: FeedItem,
    feedsByUrl?: ReadonlyMap<string, Feed>,
  ): Feed | undefined;
  getFilteredArticles(): FeedItem[];
  keywordFilterStats: {
    articlesRetrieved: number;
    globalExcluded: number;
    feedExcluded: number;
    finalVisible: number;
    filtersActive: boolean;
    bypassActive: boolean;
  };
  keywordFilterTooltip: string;
}

function harness(feeds: Feed[]) {
  const settings = JSON.parse(
    JSON.stringify(DEFAULT_SETTINGS),
  ) as RssDashboardSettings;
  settings.feeds = feeds;
  settings.articleFilter = { type: "none", value: null };
  settings.keywordRules = {
    includeLogic: "AND",
    bypassAll: false,
    rules: [rule("global")],
  };
  settings.dashboardMultiFilters = {
    statusFilters: [],
    tagFilters: [],
    logic: "OR",
  };
  const leaf = {
    app: new App(),
  } as unknown as import("obsidian").WorkspaceLeaf;
  const view = new RssDashboardView(leaf, {
    settings,
    saveSettings: vi.fn(async () => {}),
  } as never);
  const internals = view as unknown as ViewInternals;
  internals.setupSidebarResize = vi.fn();
  return { view, internals, settings };
}

function result(view: RssDashboardView) {
  const bar = readStatusBar(view.containerEl);
  return {
    guids: (articleListArgs[4] as FeedItem[]).map((article) => article.guid),
    total: articleListArgs[10] as number,
    keywordText: bar.rules,
    viewingText: bar.counts,
    tooltip: bar.rulesTooltip,
    emptyState: emptyStateContext,
  };
}

/** Leave the counts out for bypassed rules. */
const hides = (count?: number) => (count === undefined ? "" : `: ${count}`);
const globalTooltip = (count?: number) =>
  `Global rules\nExclude "global"${hides(count)}`;
const feedTooltip = (alpha?: number, beta?: number) =>
  `Rules of Alpha\nExclude "local"${hides(alpha)}\n\nRules of Beta\nExclude "keep"${hides(beta)}`;
// The second feed with the same URL has a rule that never applies.
const shadowedRule = "\n\nRules of feeds not in view: 1";

beforeEach(() => {
  installObsidianDomPolyfills();
  articleListArgs = [];
  emptyStateContext = null;
});

afterEach(() => {
  document.body.empty();
  vi.restoreAllMocks();
});

describe("Dashboard keyword feed lookup", () => {
  it.each([
    {
      name: "global rules",
      global: true,
      perFeed: false,
      bypass: false,
      guids: ["keep", "local", "duplicate", "beta-local"],
      globalExcluded: 3,
      feedExcluded: 0,
      tooltip: globalTooltip(3),
      rules: 1,
    },
    {
      name: "feed rules",
      global: false,
      perFeed: true,
      bypass: false,
      guids: ["keep", "global", "duplicate", "beta-global", "beta-local"],
      globalExcluded: 0,
      feedExcluded: 2,
      tooltip: `${feedTooltip(2, 0)}${shadowedRule}`,
      rules: 3,
    },
    {
      name: "both rules and a feed override",
      global: true,
      perFeed: true,
      bypass: false,
      guids: ["keep", "duplicate", "beta-global", "beta-local"],
      globalExcluded: 2,
      feedExcluded: 1,
      tooltip: `${globalTooltip(2)}\n\n${feedTooltip(1, 0)}${shadowedRule}`,
      rules: 4,
    },
    {
      name: "bypassed rules",
      global: true,
      perFeed: true,
      bypass: true,
      guids: [
        "keep",
        "global",
        "local",
        "both",
        "duplicate",
        "beta-global",
        "beta-local",
      ],
      globalExcluded: 0,
      feedExcluded: 0,
      tooltip: `Bypass keyword rules is enabled.\n\n${globalTooltip()}\n\n${feedTooltip()}${shadowedRule}`,
      rules: 4,
    },
  ])(
    "preserves order, counts and tooltips with $name and duplicate URLs",
    (testCase) => {
      const alpha = feed("Alpha", [
        item("keep"),
        item("global"),
        item("local"),
        item("both", "global local"),
      ]);
      const duplicate = {
        ...feed("Duplicate", [item("duplicate", "keep")], "keep"),
        url: alpha.url,
      };
      const beta = feed(
        "Beta",
        [item("beta-global", "global"), item("beta-local", "local")],
        "keep",
      );
      beta.keywordRules = {
        ...beta.keywordRules!,
        overrideGlobalRules: true,
        includeLogic: "OR",
      };
      const h = harness([alpha, duplicate, beta]);
      if (!testCase.global) h.settings.keywordRules.rules = [];
      if (!testCase.perFeed)
        h.settings.feeds.forEach((entry) => {
          delete entry.keywordRules;
        });
      h.settings.keywordRules.bypassAll = testCase.bypass;

      h.view.render();

      expect(result(h.view)).toMatchObject({
        guids: testCase.guids,
        total: testCase.guids.length,
        keywordText: testCase.bypass
          ? "Keyword rules bypassed - showing all 7 articles"
          : hiddenByRules(
              testCase.globalExcluded,
              testCase.feedExcluded,
              testCase.rules,
            ),
        viewingText: `Showing ${testCase.guids.length} | Filtered out 0 | Total ${testCase.guids.length}`,
        tooltip: testCase.tooltip,
        emptyState: { unfilteredCount: testCase.guids.length },
      });
      expect(h.internals.keywordFilterStats).toEqual({
        articlesRetrieved: 7,
        globalExcluded: testCase.globalExcluded,
        feedExcluded: testCase.feedExcluded,
        finalVisible: testCase.guids.length,
        filtersActive: true,
        bypassActive: testCase.bypass,
      });
    },
  );

  it("keeps the filtered pool's counts and rules when the two render pools differ", () => {
    const hidden = feed("Hidden", [item("hidden", "keep", { starred: false })]);
    const visible = feed("Visible", [
      item("star", "keep", { starred: true }),
      item("excluded", "local", { starred: true }),
    ]);
    const h = harness([hidden, visible]);
    h.view.currentFolder = "starred";

    h.view.render();

    expect(result(h.view)).toMatchObject({
      guids: ["star"],
      total: 1,
      keywordText: hiddenByRules(0, 1, 3),
      emptyState: { unfilteredCount: 1 },
      tooltip: `${globalTooltip(0)}\n\nRules of Visible\nExclude "local": 1\n\nRules of feeds not in view: 1`,
    });
  });

  it.each([undefined, ""])(
    "preserves current-feed and first GUID fallback for feedUrl %s",
    (feedUrl) => {
      // Scope builders normally fill missing URLs. Exercise the shared keyword
      // boundary directly to pin its legacy fallback for raw articles as well.
      const article = item("shared", "global", { feedUrl });
      const first = feed("First", [article], "global");
      const second = feed("Second", [article], "unmatched");
      second.keywordRules!.overrideGlobalRules = true;
      const h = harness([first, second]);
      h.internals.currentFeed = second;
      expect(h.internals.applyKeywordFiltersWithStats([article])).toEqual([
        article,
      ]);
      expect(h.internals.keywordFilterTooltip).toContain("Rules of Second");

      h.internals.currentFeed = null;
      h.settings.keywordRules.rules = [];
      expect(h.internals.applyKeywordFiltersWithStats([article])).toEqual([]);
      expect(h.internals.keywordFilterStats.feedExcluded).toBe(1);
      expect(h.internals.keywordFilterTooltip).toBe(
        'Rules of First\nExclude "global": 1\n\nRules of feeds not in view: 1',
      );
    },
  );

  it("does not fall back to current feed or GUID for a present unmatched URL", () => {
    const article = item("unknown", "global", {
      feedUrl: "https://missing.example/feed",
    });
    const current = feed("Current", [article], "unmatched");
    current.keywordRules!.overrideGlobalRules = true;
    const h = harness([current]);
    h.internals.currentFeed = current;

    h.view.render();

    expect(result(h.view)).toMatchObject({
      guids: [],
      total: 0,
      keywordText: hiddenByRules(1, 0, 2),
      tooltip: `${globalTooltip(1)}\n\nRules of feeds not in view: 1`,
    });
  });

  it("uses feed replacements and duplicate reordering on the next render and outside render", () => {
    const first = feed("First", [item("hidden"), item("visible")], "hidden");
    const duplicate = { ...feed("Duplicate", [], "visible"), url: first.url };
    const h = harness([first, duplicate]);
    h.view.render();
    expect(result(h.view).guids).toEqual(["visible"]);

    h.settings.feeds = [duplicate, first];
    h.view.render();
    expect(result(h.view).guids).toEqual(["hidden"]);
    expect(result(h.view).tooltip).toContain("Rules of Duplicate");

    h.settings.feeds = [
      {
        ...first,
        keywordRules: { ...first.keywordRules!, rules: [rule("unmatched")] },
      },
    ];
    expect(
      h.internals.getFilteredArticles().map((article) => article.guid),
    ).toEqual(["hidden", "visible"]);
    h.view.render();
    expect(result(h.view).guids).toEqual(["hidden", "visible"]);
    // The rules hide nothing now, so the status bar has no line for them.
    expect(result(h.view).tooltip).toBeNull();
    expect(h.internals.keywordFilterTooltip).toContain('Exclude "unmatched"');
  });

  it("ignores inactive rules and a later duplicate's active rules", () => {
    const first = feed("First", [item("visible", "local")]);
    first.keywordRules!.rules = [
      { ...rule("local"), enabled: false },
      rule("   "),
      { ...rule("local"), applyToTitle: false },
    ];
    const duplicate = { ...feed("Duplicate", [], "local"), url: first.url };
    const h = harness([first, duplicate]);
    h.settings.keywordRules.rules = [];

    h.view.render();

    expect(result(h.view)).toMatchObject({
      guids: ["visible"],
      total: 1,
      tooltip: null,
    });
    expect(h.internals.keywordFilterStats.filtersActive).toBe(false);
    expect(h.internals.keywordFilterStats.feedExcluded).toBe(0);
  });

  it("counts keyword exclusions before viewing filters and pagination", () => {
    const h = harness([
      feed("News", [
        item("read", "keep", { read: true }),
        item("unread", "keep"),
        item("excluded", "local"),
      ]),
    ]);
    h.settings.dashboardMultiFilters = {
      statusFilters: ["unread"],
      tagFilters: [],
      logic: "AND",
    };

    h.view.render();

    expect(result(h.view)).toMatchObject({
      guids: ["unread"],
      total: 1,
      keywordText: hiddenByRules(0, 1, 2),
      viewingText: "Showing 1 | Filtered out 1 | Total 2",
    });
    expect(h.internals.keywordFilterStats.finalVisible).toBe(2);
  });

  it("counts an article that two rules hide once in total and once per rule", () => {
    const news = feed("News", [
      item("both", "global ads"),
      item("one", "ads"),
      item("keep"),
    ]);
    delete news.keywordRules;
    const h = harness([news]);
    h.settings.keywordRules.rules = [
      { ...rule("global"), id: "a" },
      { ...rule("ads"), id: "b" },
      { ...rule("unused"), id: "c" },
      { ...rule("off"), id: "d", enabled: false },
    ];

    h.view.render();

    const { keywordText, tooltip } = result(h.view);
    expect(keywordText).toBe(hiddenByRules(2, 0, 3));
    expect(tooltip).toContain('Exclude "global": 1');
    expect(tooltip).toContain('Exclude "ads": 2');
    expect(tooltip).toContain('Exclude "unused": 0');
  });

  it("counts an include rule for the articles that do not match it", () => {
    const news = feed("News", [item("energy"), item("football")]);
    delete news.keywordRules;
    const h = harness([news]);
    h.settings.keywordRules.includeLogic = "OR";
    h.settings.keywordRules.rules = [
      { ...rule("energy"), id: "a", type: "include" },
      { ...rule("climate"), id: "b", type: "include" },
    ];

    h.view.render();

    expect(result(h.view).guids).toEqual(["energy"]);
    expect(result(h.view).tooltip).toBe(
      'Global rules (include logic: OR)\nInclude "energy": 1\nInclude "climate": 1',
    );
  });

  it("shows no keyword rules line for an empty filtered pool", () => {
    const h = harness([feed("News", [item("unstarred")])]);
    h.view.currentFolder = "starred";

    h.view.render();

    expect(result(h.view)).toMatchObject({
      guids: [],
      total: 0,
      keywordText: "",
      tooltip: null,
    });
  });

  it("shares one URL index across unequal render pools and every lookup pass", () => {
    const feeds = Array.from({ length: 20 }, (_, i) =>
      feed(
        `Feed ${i}`,
        Array.from({ length: 5 }, (_, j) =>
          item(`${i}-${j}`, "keep", { starred: j === 0 }),
        ),
      ),
    );
    const h = harness(feeds);
    h.view.currentFolder = "starred";
    const linearLookup = vi.spyOn(feeds, "find");
    const filtering = vi.spyOn(h.internals, "applyKeywordFiltersWithStats");
    const lookups = vi.spyOn(h.internals, "findFeedForArticle");

    h.view.render();

    expect(result(h.view).total).toBe(20);
    expect(filtering.mock.calls.map(([articles]) => articles.length)).toEqual([
      100, 20,
    ]);
    expect(linearLookup).not.toHaveBeenCalled();
    const index = filtering.mock.calls[0][1];
    expect(index).toBeInstanceOf(Map);
    expect(index?.size).toBe(20);
    expect(filtering.mock.calls[1][1]).toBe(index);
    // Active-rule discovery stops after the first article in each pool;
    // tooltip collection and evaluation each visit every article.
    expect(lookups).toHaveBeenCalledTimes(2 * (100 + 20) + 2);
    expect(
      lookups.mock.calls.every(([, usedIndex]) => usedIndex === index),
    ).toBe(true);

    h.view.render();
    expect(filtering.mock.calls[2][1]).not.toBe(index);
    expect(filtering.mock.calls[3][1]).toBe(filtering.mock.calls[2][1]);
  });
});
