/**
 * Characterization tests for `RssDashboardView.onOpen`, `render` and
 * `renderDashboardStatusBar`.
 *
 * Each method is over the 150-line function limit. These tests pin what they
 * do today so each can be split into smaller private methods without these
 * tests changing. They are read-only on refactor PRs; see
 * docs/development/architecture.md.
 *
 * `Sidebar`, `ArticleList` and `ArticleRenderer` are replaced by recorders so
 * a test sees the exact constructor arguments and callback names the view
 * wires up. Everything else (DOM, workspace events, the view's own methods)
 * is real.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as ObsidianStubs from "../../stubs/obsidian";
import type { App, WorkspaceLeaf } from "../../stubs/obsidian";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type FeedItem,
  type HighlightWord,
  type RssDashboardSettings,
} from "../../../src/types/types";
import type RssDashboardPlugin from "../../../main";
import { RssDashboardView } from "../../../src/views/dashboard-view";
import { ArticleHeader } from "../../../src/components/article-header";
import {
  loadStatusBarMode,
  saveStatusBarMode,
} from "../../../src/components/dashboard-status-bar";
import { readStatusBar, statusToggle } from "./status-bar-reader";

const LINE = ".rss-dashboard-status-line";

const recorded = vi.hoisted(() => ({
  sidebars: [] as Array<{ args: unknown[]; renders: number; cleared: number }>,
  articleLists: [] as Array<{
    args: unknown[];
    renders: number;
    destroyed: number;
    emptyStateContext: unknown;
    onRender?: () => void;
  }>,
  articleRenderers: [] as Array<Record<string, unknown>>,
  feedManagerOpened: 0,
  articleListOnRender: undefined as undefined | (() => void),
}));

vi.mock("../../../src/utils/platform-utils", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../../../src/utils/platform-utils")
  >()),
  robustFetch: vi.fn(),
  ensureUtf8Meta: (html: string) => html,
  shouldUseMobileSidebarLayout: () => false,
}));

vi.mock("../../../src/components/sidebar", () => ({
  Sidebar: class SidebarMock {
    record: { args: unknown[]; renders: number; cleared: number };
    constructor(...args: unknown[]) {
      this.record = { args, renders: 0, cleared: 0 };
      recorded.sidebars.push(this.record);
    }
    render(): void {
      this.record.renders++;
    }
    clearFolderPathCache(): void {
      this.record.cleared++;
    }
    destroy(): void {}
  },
}));

vi.mock("../../../src/components/article-list", () => ({
  ArticleList: class ArticleListMock {
    record: {
      args: unknown[];
      renders: number;
      destroyed: number;
      emptyStateContext: unknown;
    };
    constructor(...args: unknown[]) {
      this.record = {
        args,
        renders: 0,
        destroyed: 0,
        emptyStateContext: undefined,
      };
      recorded.articleLists.push(this.record);
    }
    render(): void {
      this.record.renders++;
      recorded.articleListOnRender?.();
    }
    destroy(): void {
      this.record.destroyed++;
    }
    setEmptyStateContext(context: unknown): void {
      this.record.emptyStateContext = context;
    }
    // The view asks its list whether an open tag menu holds focus before
    // restoring focus on leaf activation (#1480). This double has no menu.
    tagsMenuHoldsFocus(): boolean {
      return false;
    }
    setSearchQuery(): void {}
    refilter(): void {}
    setSelectedArticle(): void {}
    updateHeaderTitle(): void {}
    updateRefreshButtonText(): void {}
  },
}));

vi.mock("../../../src/components/article-renderer", () => ({
  ArticleRenderer: class ArticleRendererMock {
    constructor(options: Record<string, unknown>) {
      recorded.articleRenderers.push(options);
    }
    cancelPendingDisplay(): void {}
  },
}));

vi.mock("../../../src/modals/feed-manager-modal", () => ({
  FeedManagerModal: class FeedManagerModalMock {
    constructor() {}
    open(): void {
      recorded.feedManagerOpened++;
    }
  },
}));

vi.mock("../../../src/modals/mobile-navigation-modal", () => ({
  MobileNavigationModal: class MobileNavigationModalMock {
    constructor() {}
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
    constructor() {}
    verifyAllSavedArticles(): void {}
  },
}));

interface ViewInternals {
  onOpen(): Promise<void>;
  onClose(): Promise<void>;
  render(): void;
  app: App;
  renderDashboardStatusBar(articles: HTMLElement, matches?: number): void;
  containerEl: HTMLElement;
  settings: RssDashboardSettings;
  sidebarContainer: HTMLElement | null;
  dashboardContainer: HTMLElement | null;
  sidebar: { record: { args: unknown[]; renders: number } } | null;
  articleList: unknown;
  inlineArticle: FeedItem | null;
  selectedTags: string[];
  activeTagFilters: Set<string>;
  activeStatusFilters: Set<string>;
  currentFeed: Feed | null;
  selectedArticle: FeedItem | null;
  isRenderInProgress: boolean;
  keywordFilterTooltip: string;
  keywordFilterStats: {
    bypassActive: boolean;
    filtersActive: boolean;
    articlesRetrieved: number;
    globalExcluded: number;
    feedExcluded: number;
  };
  highlightMatchCounts: Array<{ word: HighlightWord; count: number }>;
  dashboardMultiFilterCounts: {
    shown: number;
    filteredOut: number;
    total: number;
  } | null;
  openViewingFiltersMenu: (opener?: HTMLElement) => void;
  renderInlineArticle: (container: HTMLElement) => void;
  renderToolbar: (container: HTMLElement) => void;
  getFilteredArticles: () => FeedItem[];
  computeHighlightMatchCounts: (articles: FeedItem[]) => void;
  getCurrentPageSize: () => number;
  updateArticleStatus: (...args: unknown[]) => Promise<void>;
  leaf: unknown;
  getSidebarKeyboardController: () => unknown;
  register: (cb: () => unknown) => void;
  registerEvent: (ref: unknown) => void;
  registerDomEvent: (el: unknown, type: string, cb: unknown) => void;
}

interface PluginSpies {
  saveSettings: ReturnType<typeof vi.fn>;
  maybeShowStorageDeprecationPrompt: ReturnType<typeof vi.fn>;
  updatePlaybackProgress: ReturnType<typeof vi.fn>;
  openSettingsToTab: ReturnType<typeof vi.fn>;
}

interface Harness {
  view: ViewInternals;
  app: App;
  settings: RssDashboardSettings;
  plugin: PluginSpies;
}

function makeItem(n: number, extra: Partial<FeedItem> = {}): FeedItem {
  return {
    title: `Item ${n}`,
    link: `https://example.com/${n}`,
    description: "",
    pubDate: new Date(Date.now() - n * 1000).toISOString(),
    guid: `guid-${n}`,
    read: false,
    starred: false,
    tags: [],
    feedTitle: "Feed",
    feedUrl: "https://example.com/feed.xml",
    coverImage: "",
    ...extra,
  } as FeedItem;
}

function createHarness(
  options: {
    items?: FeedItem[];
    userStateUnreadable?: boolean;
    shardFolderHiddenFromSync?: boolean;
  } = {},
): Harness {
  const app = ObsidianStubs.App.createMock() as App;
  const settings = JSON.parse(
    JSON.stringify(DEFAULT_SETTINGS),
  ) as RssDashboardSettings;
  settings.feeds = [
    {
      title: "Feed",
      url: "https://example.com/feed.xml",
      folder: "",
      items: options.items ?? [],
      lastUpdated: Date.now(),
    } as Feed,
  ];
  const plugin: PluginSpies & Record<string, unknown> = {
    app,
    settings,
    manifest: { id: "rss-dashboard", dir: ".obsidian/plugins/rss-dashboard" },
    isUserStateUnreadable: options.userStateUnreadable ?? false,
    isShardFolderHiddenFromSync: options.shardFolderHiddenFromSync ?? false,
    saveSettings: vi.fn().mockResolvedValue(undefined),
    maybeShowStorageDeprecationPrompt: vi.fn(),
    updatePlaybackProgress: vi.fn(),
    openSettingsToTab: vi.fn().mockResolvedValue(undefined),
  };
  const leaf = {
    view: null,
    setViewState: vi.fn(),
    app,
  } as unknown as WorkspaceLeaf;
  const view = new RssDashboardView(
    leaf,
    plugin as unknown as RssDashboardPlugin,
  ) as unknown as ViewInternals;
  document.body.appendChild(view.containerEl);
  return { view, app, settings, plugin };
}

const SIDEBAR_CALLBACK_NAMES = [
  "getTagRowCounts",
  "onActivateDiscover",
  "onAddFeed",
  "onAddFolder",
  "onAddSubfolder",
  "onBatchToggleFolders",
  "onClearTags",
  "onDeleteFeed",
  "onDeleteFolder",
  "onDeleteRead",
  "onEditFeed",
  "onExportOpml",
  "onFeedClick",
  "onFolderClick",
  "onFolderMultiSelect",
  "onImportOpml",
  "onManageFeeds",
  "onRangeSelect",
  "onRefreshFeeds",
  "onRetryFailedFeeds",
  "onRetryImport",
  "onSearchOptionsToggled",
  "onSelectionCleared",
  "onTagFilterModeChange",
  "onTagToggle",
  "onToggleFolderCollapse",
  "onToggleSidebar",
  "onToggleTagsCollapse",
  "onUpdateFeed",
];

const ARTICLE_LIST_CALLBACK_NAMES = [
  "addQueueItems",
  "isArticleSelected",
  "isArticleSelectionMode",
  "isReadOnlyStorage",
  "onArticleClick",
  "onArticleControlActivate",
  "onArticleCustomSave",
  "onArticleSave",
  "onArticleUpdate",
  "onDeleteArticle",
  "onFetchCoverImage",
  "onFetchCoverImageQuiet",
  "onFilterChange",
  "onFocusedRowRemoval",
  "onGroupChange",
  "onMarkAllAsRead",
  "onMarkAllAsUnread",
  "onMarkPageAsRead",
  "onOpenInReaderView",
  "onOpenPerFeedSettings",
  "onOpenSavedArticle",
  "onOpenTagsSettings",
  "onOpenViewFilters",
  "onPageChange",
  "onPageSizeChange",
  "onPersistSettings",
  "onRefreshFeeds",
  "onRenderArticleTitle",
  "onResolveCachedImageUrl",
  "onRestoreCoverImage",
  "onSearch",
  "onSearchMatchCaseChange",
  "onSearchOptionsToggled",
  "onSearchScopeChange",
  "onSearchSubmit",
  "onSelectArticles",
  "onSortChange",
  "onTagsMutated",
  "onToggleArticleSelection",
  "onToggleSidebar",
  "onToggleViewStyle",
  "podcastDownloadService",
  "showSelectArticles",
];

beforeEach(() => {
  installObsidianDomPolyfills();
  document.body.empty();
  recorded.sidebars.length = 0;
  recorded.articleLists.length = 0;
  recorded.articleRenderers.length = 0;
  recorded.feedManagerOpened = 0;
  recorded.articleListOnRender = undefined;
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.empty();
});

describe("Dashboard onOpen characterization", () => {
  it("builds the article renderer from the view's app and settings and wires its callbacks", async () => {
    const { view, app, settings, plugin } = createHarness();
    const renderSpy = vi.spyOn(view, "render");
    const updateStatus = vi
      .spyOn(view, "updateArticleStatus")
      .mockResolvedValue(undefined);

    await view.onOpen();

    expect(recorded.articleRenderers).toHaveLength(1);
    const options = recorded.articleRenderers[0] as {
      app: unknown;
      component: unknown;
      settings: unknown;
      onArticleSave: (item: FeedItem) => void;
      onArticleUpdate: (...args: unknown[]) => void;
      onOpenSavedArticle: (file: unknown) => void;
      onPlaybackProgress: (...args: unknown[]) => void;
    };
    expect(options.app).toBe(app);
    expect(options.component).toBe(view);
    expect(options.settings).toBe(settings);

    const item = makeItem(1);
    renderSpy.mockClear();
    options.onArticleSave(item);
    expect(item.saved).toBe(true);
    expect(renderSpy).toHaveBeenCalledTimes(1);

    options.onArticleUpdate(item, { read: true }, true);
    expect(updateStatus).toHaveBeenCalledWith(item, { read: true }, true);

    options.onPlaybackProgress(item, 12, 100, true);
    expect(plugin.updatePlaybackProgress).toHaveBeenCalledWith(
      item.feedUrl,
      item.guid,
      12,
      100,
      true,
      item,
    );

    const openFile = vi.fn();
    vi.spyOn(app.workspace, "getLeaf").mockReturnValue({
      openFile,
    } as never);
    options.onOpenSavedArticle({ path: "saved.md" });
    expect(openFile).toHaveBeenCalledWith({ path: "saved.md" });
  });

  it("does not prompt automatically when the view opens or becomes foreground", async () => {
    const { view, app, plugin } = createHarness();
    const activeView = vi
      .spyOn(app.workspace, "getActiveViewOfType")
      .mockReturnValue(null as never);

    await view.onOpen();
    expect(plugin.maybeShowStorageDeprecationPrompt).not.toHaveBeenCalled();

    (
      app.workspace as unknown as { triggerLayoutReady(): void }
    ).triggerLayoutReady();
    expect(plugin.maybeShowStorageDeprecationPrompt).not.toHaveBeenCalled();

    activeView.mockReturnValue(view as never);
    app.workspace.trigger("active-leaf-change", view.leaf);
    expect(plugin.maybeShowStorageDeprecationPrompt).not.toHaveBeenCalled();
  });

  it("registers its workspace events, DOM events and cleanup in a fixed order", async () => {
    const { view } = createHarness();
    const order: string[] = [];
    vi.spyOn(view, "registerEvent").mockImplementation(() => {
      order.push("event");
    });
    vi.spyOn(view, "registerDomEvent").mockImplementation(((
      _el: unknown,
      type: string,
    ) => {
      order.push(`dom:${type}`);
    }) as never);
    const originalRegister = view.register.bind(view);
    vi.spyOn(view, "register").mockImplementation((cb: () => unknown) => {
      order.push("register");
      originalRegister(cb);
    });

    await view.onOpen();

    // The status bar age timer, then filters-updated, tags-mutated, layout-change, then the container's click
    // and copy listeners, the math-selection cleanup, active-leaf-change, the
    // refresh announcer, and (from the first render) the sidebar resize drag.
    expect(order).toEqual([
      "register",
      "event",
      "event",
      "event",
      "dom:click",
      "dom:copy",
      "register",
      "event",
      "event",
      "register",
      "dom:mousedown",
      "dom:mousemove",
      "dom:mouseup",
    ]);
  });

  it("creates the layout, sidebar container and content, then renders and flags the view ready", async () => {
    const { view } = createHarness();

    await view.onOpen();

    const container = view.containerEl.children[1] as HTMLElement;
    expect(container.classList.contains("rss-dashboard-container")).toBe(true);
    const layout = container.querySelector(".rss-dashboard-layout");
    expect(layout).not.toBeNull();
    expect(view.dashboardContainer).toBe(layout);
    expect(view.sidebarContainer?.parentElement).toBe(layout);
    expect(
      view.sidebarContainer?.classList.contains(
        "rss-dashboard-sidebar-container",
      ),
    ).toBe(true);
    expect(layout?.querySelector(".rss-dashboard-content")).not.toBeNull();
    expect(view.containerEl.tabIndex).toBe(-1);
    expect(view.containerEl.hasAttribute("data-rss-ready")).toBe(true);
    expect(recorded.articleLists).toHaveLength(1);
  });

  it("constructs the sidebar once with the view's selection state and every callback", async () => {
    const { view, app, settings, plugin } = createHarness();
    view.selectedTags = ["alpha"];

    await view.onOpen();

    expect(recorded.sidebars).toHaveLength(1);
    const [appArg, containerArg, pluginArg, settingsArg, options, callbacks] =
      recorded.sidebars[0].args as [
        unknown,
        unknown,
        unknown,
        unknown,
        Record<string, unknown>,
        Record<string, unknown>,
      ];
    expect(appArg).toBe(app);
    expect(containerArg).toBe(view.sidebarContainer);
    expect(pluginArg).toBe(plugin);
    expect(settingsArg).toBe(settings);
    expect(Object.keys(options).sort()).toEqual([
      "collapsedFolders",
      "currentFeed",
      "currentFolder",
      "selectedFeeds",
      "selectedFolders",
      "selectedTags",
      "tagsCollapsed",
    ]);
    expect(options.selectedTags).toEqual(["alpha"]);
    expect(Object.keys(callbacks).sort()).toEqual(SIDEBAR_CALLBACK_NAMES);

    // Manage feeds opens the feed manager modal.
    (callbacks.onManageFeeds as () => void)();
    expect(recorded.feedManagerOpened).toBe(1);
  });

  it("keeps the existing sidebar when it opens again and re-parents its container", async () => {
    const { view } = createHarness();
    await view.onOpen();
    const sidebar = view.sidebar;
    const sidebarContainer = view.sidebarContainer!;
    const layout = view.dashboardContainer!;
    // Detach the sidebar container, as if the layout had been rebuilt.
    layout.remove();
    const freshLayout = view.containerEl.children[1].createDiv({
      cls: "rss-dashboard-layout",
    });

    await view.onOpen();

    expect(recorded.sidebars).toHaveLength(1);
    expect(view.sidebar).toBe(sidebar);
    expect(view.sidebarContainer).toBe(sidebarContainer);
    expect(sidebarContainer.parentElement).toBe(freshLayout);
    expect(view.dashboardContainer).toBe(freshLayout);
  });

  it("does nothing past the setup when the view has no content container", async () => {
    const { view } = createHarness();
    view.containerEl.empty();

    await view.onOpen();

    expect(recorded.articleRenderers).toHaveLength(1);
    expect(view.sidebar).toBeUndefined();
    expect(recorded.articleLists).toHaveLength(0);
    expect(view.containerEl.hasAttribute("data-rss-ready")).toBe(false);
  });

  it("re-renders when the filters-updated event arrives", async () => {
    const { view, app } = createHarness();
    await view.onOpen();
    const renderSpy = vi.spyOn(view, "render");

    app.workspace.trigger("rss-dashboard:filters-updated", {});

    expect(renderSpy).toHaveBeenCalledTimes(1);
  });

  describe("tags-mutated handler", () => {
    function withTags(h: Harness): void {
      h.settings.availableTags = [{ name: "keep", color: "#fff" }] as never;
    }

    it("drops sidebar and header tags that no longer exist and re-renders", async () => {
      const h = createHarness();
      withTags(h);
      await h.view.onOpen();
      h.view.selectedTags = ["keep", "gone"];
      h.view.activeTagFilters = new Set(["keep", "gone2"]);
      // A real render re-reads the header filters from settings, so stub it.
      const renderSpy = vi.spyOn(h.view, "render").mockImplementation(() => {});
      const sidebarRenders = recorded.sidebars[0].renders;

      h.app.workspace.trigger("rss-dashboard:tags-mutated");

      expect(h.view.selectedTags).toEqual(["keep"]);
      expect([...h.view.activeTagFilters]).toEqual(["keep"]);
      expect(renderSpy).toHaveBeenCalledTimes(1);
      expect(recorded.sidebars[0].renders).toBe(sidebarRenders); // the stubbed render did not reach the sidebar
    });

    it("renders only the sidebar when no selected tag was removed", async () => {
      const h = createHarness();
      withTags(h);
      await h.view.onOpen();
      h.view.selectedTags = ["keep"];
      const renderSpy = vi.spyOn(h.view, "render");
      const sidebarRenders = recorded.sidebars[0].renders;

      h.app.workspace.trigger("rss-dashboard:tags-mutated");

      expect(renderSpy).not.toHaveBeenCalled();
      expect(recorded.sidebars[0].renders).toBe(sidebarRenders + 1);
    });
  });

  it("focuses the container on a click outside any interactive element, but not on a button", async () => {
    const { view } = createHarness();
    await view.onOpen();
    const focus = vi.spyOn(view.containerEl, "focus");
    const blur = vi.fn();
    view.getSidebarKeyboardController = () => ({ blurSidebarFocus: blur });

    const plain = view.containerEl.createDiv();
    plain.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(focus).toHaveBeenCalledTimes(1);
    expect(blur).toHaveBeenCalledTimes(1);

    const inSidebar = view.containerEl.createDiv({
      cls: "rss-dashboard-sidebar",
    });
    inSidebar.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(blur).toHaveBeenCalledTimes(1);
    focus.mockClear();

    const button = view.containerEl.createEl("button");
    button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(focus).not.toHaveBeenCalled();
  });

  it("still focuses the container when a click lands on the sidebar row that holds the Tab stop", async () => {
    // AC-014g: one sidebar row has tabindex="0". It is a row, not a control, so
    // a click on it must keep handing focus to the view like any other row.
    const { view } = createHarness();
    await view.onOpen();
    const focus = vi.spyOn(view.containerEl, "focus");
    view.getSidebarKeyboardController = () => ({ blurSidebarFocus: vi.fn() });

    const sidebar = view.containerEl.createDiv({
      cls: "rss-dashboard-sidebar",
    });
    const row = sidebar.createDiv({
      cls: "rss-dashboard-feed",
      attr: { tabindex: "0" },
    });
    row.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(focus).toHaveBeenCalledTimes(1);
    focus.mockClear();

    const nested = row.createEl("button", { attr: { tabindex: "0" } });
    nested.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(focus).not.toHaveBeenCalled();
  });

  it("focuses the container when its own leaf becomes active", async () => {
    const { view, app } = createHarness();
    await view.onOpen();
    const focus = vi.spyOn(view.containerEl, "focus");

    app.workspace.trigger("active-leaf-change", {});
    expect(focus).not.toHaveBeenCalled();

    app.workspace.trigger("active-leaf-change", view.leaf);
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it("mounts one refresh announcer in the view root", async () => {
    const { view } = createHarness();

    await view.onOpen();

    expect(
      view.containerEl.querySelectorAll(".rss-dashboard-refresh-announcer"),
    ).toHaveLength(1);
  });
});

async function openedView(
  options: Parameters<typeof createHarness>[0] = {},
): Promise<Harness> {
  const h = createHarness(options);
  await h.view.onOpen();
  recorded.articleLists.length = 0;
  return h;
}

describe("Dashboard render characterization", () => {
  it("queues one trailing render when render is called while one is running", async () => {
    const { view } = await openedView();
    let calls = 0;
    recorded.articleListOnRender = () => {
      calls++;
      if (calls === 1) {
        view.render();
        view.render();
      }
    };

    view.render();

    expect(recorded.articleLists).toHaveLength(2);
    expect(view.isRenderInProgress).toBe(false);
  });

  it("destroys the previous article list before building a new one", async () => {
    const { view } = createHarness();
    await view.onOpen();
    const first = recorded.articleLists[0];

    view.render();

    expect(first.destroyed).toBe(1);
    expect(recorded.articleLists).toHaveLength(2);
  });

  it("marks the container sidebar-collapsed from the setting", async () => {
    const { view, settings } = await openedView();

    settings.sidebarCollapsed = true;
    view.render();
    expect(view.containerEl.classList.contains("sidebar-collapsed")).toBe(true);

    settings.sidebarCollapsed = false;
    view.render();
    expect(view.containerEl.classList.contains("sidebar-collapsed")).toBe(
      false,
    );
  });

  it("refreshes the sidebar's options and settings, clears its path cache and renders it", async () => {
    const { view, settings } = await openedView();
    view.selectedTags = ["beta"];
    const record = recorded.sidebars[0];
    const rendersBefore = record.renders;
    const clearedBefore = record.cleared;

    view.render();

    const sidebar = view.sidebar as unknown as {
      options: Record<string, unknown>;
      settings: unknown;
    };
    expect(record.cleared).toBe(clearedBefore + 1);
    expect(record.renders).toBe(rendersBefore + 1);
    expect(sidebar.settings).toBe(settings);
    expect(Object.keys(sidebar.options).sort()).toEqual([
      "collapsedFolders",
      "currentFeed",
      "currentFolder",
      "selectedFeeds",
      "selectedFolders",
      "selectedTags",
      "tagsCollapsed",
    ]);
    expect(sidebar.options.selectedTags).toBe(view.selectedTags);
  });

  it("empties the content area and rebuilds the toolbar and the articles container, with the status bar inside it", async () => {
    const { view } = await openedView();
    const content = view.containerEl.querySelector(
      ".rss-dashboard-content",
    ) as HTMLElement;
    content.createDiv({ cls: "stale" });

    view.render();

    const classes = Array.from(content.children).map((c) => c.className);
    expect(classes[0]).toBe("rss-dashboard-toolbar");
    expect(classes[1]).toBe("rss-dashboard-articles");
    expect(
      content.querySelector(
        ".rss-dashboard-articles .rss-dashboard-status-bar",
      ),
    ).not.toBeNull();
    expect(content.querySelector(".stale")).toBeNull();
  });

  it("builds the article list for the current page with copies of the filter state", async () => {
    const items = Array.from({ length: 5 }, (_, i) => makeItem(i));
    const { view } = await openedView({ items });
    view.getCurrentPageSize = () => 2;
    // render re-reads the multi-filter state from settings.
    view.settings.dashboardMultiFilters = {
      statusFilters: ["unread"],
      tagFilters: ["t"],
      logic: "OR",
    } as never;

    view.render();

    const args = recorded.articleLists[0].args;
    const container = args[0] as HTMLElement;
    expect(container.className).toBe("rss-dashboard-articles");
    expect((args[4] as FeedItem[]).length).toBe(2);
    expect(args[5]).toBe(view.selectedArticle);
    expect(Object.keys(args[6] as object).sort()).toEqual(
      ARTICLE_LIST_CALLBACK_NAMES,
    );
    expect(args[7]).toBe(1); // current page
    expect(args[8]).toBe(3); // total pages
    expect(args[9]).toBe(2); // page size
    expect(args[10]).toBe(5); // total articles
    expect(args[11]).toEqual(new Set(["unread"]));
    expect(args[11]).not.toBe(view.activeStatusFilters);
    expect(args[12]).toEqual(new Set(["t"]));
    expect(args[12]).not.toBe(view.activeTagFilters);
    expect(args[13]).toBe("OR");
    expect(args[14]).toBeUndefined(); // no current feed
    expect(args[15]).toBe(true); // all-articles view
    expect(recorded.articleLists[0].renders).toBe(1);
  });

  it("gives the article list its empty-state context after counting scope, age and view filters", async () => {
    const { view } = await openedView();

    view.render();

    expect(recorded.articleLists[0].emptyStateContext).toMatchObject({
      type: "NoArticlesAtAll",
      unfilteredCount: 0,
    });
  });

  it("clamps an out-of-range page back into range", async () => {
    const items = Array.from({ length: 3 }, (_, i) => makeItem(i));
    const { view } = await openedView({ items });
    view.getCurrentPageSize = () => 2;
    (view as unknown as { allArticlesPage: number }).allArticlesPage = 9;

    view.render();

    expect(
      (view as unknown as { allArticlesPage: number }).allArticlesPage,
    ).toBe(2);
    expect(recorded.articleLists[0].args[7]).toBe(2);
  });

  it("computes highlight counts after filtering and before the status bar draws", async () => {
    const { view } = await openedView();
    const order: string[] = [];
    const filtered = view.getFilteredArticles.bind(view);
    view.getFilteredArticles = () => {
      order.push("filter");
      return filtered();
    };
    view.computeHighlightMatchCounts = () => {
      order.push("counts");
    };
    const drawBar = view.renderDashboardStatusBar.bind(view);
    view.renderDashboardStatusBar = (articlesEl, matches) => {
      order.push("status bar");
      drawBar(articlesEl, matches);
    };

    view.render();

    expect(order).toEqual(["filter", "counts", "status bar"]);
  });

  it("renders only the inline article when one is open", async () => {
    const { view } = await openedView();
    view.inlineArticle = makeItem(1);
    const inline = vi.fn();
    view.renderInlineArticle = inline;
    const toolbar = vi.fn();
    view.renderToolbar = toolbar;

    view.render();

    expect(inline).toHaveBeenCalledTimes(1);
    expect((inline.mock.calls[0][0] as HTMLElement).className).toBe(
      "rss-dashboard-content",
    );
    expect(toolbar).not.toHaveBeenCalled();
    expect(recorded.articleLists).toHaveLength(0);
    expect(view.isRenderInProgress).toBe(false);
  });

  it("returns quietly when the view has no content container", async () => {
    const { view } = await openedView();
    view.containerEl.empty();

    expect(() => view.render()).not.toThrow();
    expect(recorded.articleLists).toHaveLength(0);
    expect(view.isRenderInProgress).toBe(false);
  });

  it("clears the in-progress flag when a step throws, so the next render runs", async () => {
    const { view } = await openedView();
    const original = view.renderToolbar.bind(view);
    view.renderToolbar = () => {
      throw new Error("boom");
    };

    expect(() => view.render()).toThrow("boom");
    expect(view.isRenderInProgress).toBe(false);

    view.renderToolbar = original;
    view.render();
    expect(recorded.articleLists).toHaveLength(1);
  });
});

describe("Dashboard status bar wiring", () => {
  function strip(
    configure: (view: ViewInternals, settings: RssDashboardSettings) => void,
    options: Parameters<typeof createHarness>[0] = {},
  ): { container: HTMLElement; h: Harness } {
    const h = createHarness(options);
    configure(h.view, h.settings);
    saveStatusBarMode(h.view.app, "detailed");
    const container = document.body.createDiv({
      cls: "rss-dashboard-articles",
    });
    h.view.renderDashboardStatusBar(container, undefined);
    return { container, h };
  }

  const keywordStats = {
    bypassActive: false,
    filtersActive: true,
    articlesRetrieved: 9,
    globalExcluded: 3,
    feedExcluded: 1,
  };

  function word(text: string, color = ""): HighlightWord {
    return { text, color, enabled: true } as HighlightWord;
  }

  it("shows the refresh line without live-region semantics", () => {
    const { container } = strip(() => {});

    expect(container.querySelectorAll(LINE)).toHaveLength(1);
    expect(container.querySelector(`${LINE}.is-refresh`)).not.toBeNull();
    expect(container.querySelector("[aria-live]")).toBeNull();
  });

  it("adds no error button while nothing is failing", () => {
    const { container } = strip(() => {});

    expect(container.querySelector(`${LINE}.is-failing button`)).toBeNull();
  });

  it("reports a failed background import as failing, with the button outside the live region", () => {
    const { container } = strip((_view, settings) => {
      settings.feeds[0].importStatus = "failed";
      settings.feeds[0].importError = "boom";
    });

    const row = container.querySelector(`${LINE}.is-failing`);
    expect(row?.textContent).toContain("1 feed failing");

    const button = row?.querySelector<HTMLElement>("button");
    expect(button).not.toBeNull();
    expect(button?.getAttribute("aria-label")).toBe(
      "Show details for 1 failing feed",
    );
    // Keep the interactive error control outside the visible status text.
    expect(button?.closest('[aria-live="polite"]')).toBeNull();
  });

  it("shows the single feed's error inline and names it on the button", () => {
    const { container } = strip((view, settings) => {
      settings.feeds[0].lastFetchError = "HTTP 500";
      view.currentFeed = settings.feeds[0];
    });

    expect(
      container.querySelector(`${LINE}.is-failing`)?.textContent,
    ).toContain("Refresh failed: HTTP 500");
    expect(
      container
        .querySelector(`${LINE}.is-failing button`)
        ?.getAttribute("aria-label"),
    ).toBe("Refresh failed: HTTP 500");
  });

  it("opens a single feed's error dialog with a Copy error from feed scope", () => {
    const { container } = strip((view, settings) => {
      settings.feeds[0].lastFetchError = "HTTP 500";
      view.currentFeed = settings.feeds[0];
    });

    container
      .querySelector<HTMLElement>(`${LINE}.is-failing button`)
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    const dialog = document.querySelector(
      ".rss-dashboard-refresh-details-modal",
    );
    expect(dialog?.textContent).toContain("HTTP 500");
    expect(
      dialog?.querySelectorAll(".rss-dashboard-feed-error-copy"),
    ).toHaveLength(1);
    expect(
      dialog?.querySelector(".rss-dashboard-feed-error-copy")?.textContent,
    ).toBe("Copy error");
  });

  it("lists every failing feed with a per-feed Copy and a Copy all in all scope", () => {
    const { container } = strip((_view, settings) => {
      settings.feeds = [
        {
          title: "First",
          url: "https://first.test/feed.xml",
          folder: "",
          items: [],
          lastUpdated: Date.now(),
          lastFetchError: "HTTP 500",
        } as Feed,
        {
          title: "Second",
          url: "https://second.test/feed.xml",
          folder: "",
          items: [],
          lastUpdated: Date.now(),
          importStatus: "failed",
          importError: "boom",
        } as Feed,
      ];
    });

    expect(
      container
        .querySelector(`${LINE}.is-failing button`)
        ?.getAttribute("aria-label"),
    ).toBe("Show details for 2 failing feeds");

    container
      .querySelector<HTMLElement>(`${LINE}.is-failing button`)
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    const dialog = document.querySelector(
      ".rss-dashboard-refresh-details-modal",
    );
    const buttons = Array.from(
      dialog?.querySelectorAll(".rss-dashboard-feed-error-copy") ?? [],
    ).map((button) => button.textContent);
    expect(buttons).toEqual(["Copy", "Copy", "Copy all"]);
    expect(dialog?.textContent).toContain("First");
    expect(dialog?.textContent).toContain("Second");
  });

  it("leaves out what has nothing to report", () => {
    const { container } = strip((view) => {
      view.keywordFilterStats = {
        ...keywordStats,
        globalExcluded: 0,
        feedExcluded: 0,
      };
      view.highlightMatchCounts = [{ word: word("a"), count: 0 }];
      view.dashboardMultiFilterCounts = { shown: 1, filteredOut: 0, total: 1 };
    });

    expect(Object.keys(readStatusBar(container).lines)).toEqual([
      "articles",
      "refresh",
    ]);
  });

  it("opens the Rules and Highlights settings from their buttons", () => {
    const { container, h } = strip((view, settings) => {
      settings.highlights.defaultColor = "#123456";
      view.keywordFilterStats = keywordStats;
      view.highlightMatchCounts = [
        { word: word("alpha", "#ff0000"), count: 4 },
        { word: word("beta"), count: 1 },
      ];
    });

    expect(readStatusBar(container).rules).toBe(
      "4 hidden by 0 rules - 3 by global rules, 1 by feed rules",
    );
    container
      .querySelector<HTMLElement>('[aria-label="Edit keyword rules"]')
      ?.click();
    expect(h.plugin.openSettingsToTab).toHaveBeenCalledWith("Rules");

    expect(readStatusBar(container).lines.highlights).toBe(
      "5 highlight matches - alpha 4 - beta 1",
    );
    const dots = container.querySelectorAll<HTMLElement>(".rss-highlight-dot");
    expect(dots[0].style.getPropertyValue("--highlight-color")).toBe("#ff0000");
    expect(dots[1].style.getPropertyValue("--highlight-color")).toBe("#123456");
    container
      .querySelector<HTMLElement>('[aria-label="Edit highlights"]')
      ?.click();
    expect(h.plugin.openSettingsToTab).toHaveBeenCalledWith("Highlights");
  });

  it("says keyword rules are bypassed, with the article count, when bypass is on", () => {
    const { container } = strip((view) => {
      view.keywordFilterStats = { ...keywordStats, bypassActive: true };
    });

    expect(readStatusBar(container).rules).toBe(
      "Keyword rules bypassed - showing all 9 articles",
    );
  });

  it("names the active filters beside the filtered count", () => {
    const { container } = strip((view) => {
      view.dashboardMultiFilterCounts = { shown: 5, filteredOut: 2, total: 7 };
      view.activeStatusFilters = new Set(["unread"]);
      view.activeTagFilters = new Set(["Work"]);
    });

    const { lines } = readStatusBar(container);
    expect(lines.articles).toBe("5 of 7 articles");
    expect(lines.filtered).toBe("2 filtered out - Unread, Work");
  });

  describe("viewing filters button popup state", () => {
    it("announces that it opens a popup that is closed", () => {
      const { container } = strip((view) => {
        view.dashboardMultiFilterCounts = {
          shown: 1,
          filteredOut: 1,
          total: 2,
        };
      });
      const button = container.querySelector(
        '[aria-label="Open viewing filters"]',
      ) as HTMLElement;
      expect(button.getAttribute("aria-haspopup")).toBe("dialog");
      expect(button.getAttribute("aria-expanded")).toBe("false");
    });

    it("hands itself to the menu opener on click", () => {
      const { container, h } = strip((view) => {
        view.dashboardMultiFilterCounts = {
          shown: 1,
          filteredOut: 1,
          total: 2,
        };
      });
      const open = vi.fn();
      h.view.openViewingFiltersMenu = open;
      const button = container.querySelector(
        '[aria-label="Open viewing filters"]',
      ) as HTMLElement;

      button.click();

      expect(open).toHaveBeenCalledTimes(1);
      expect(open).toHaveBeenCalledWith(button);
    });

    it("keeps the menu state on the button and returns Esc focus to it", () => {
      const { container, h } = strip((view) => {
        view.dashboardMultiFilterCounts = {
          shown: 1,
          filteredOut: 1,
          total: 2,
        };
      });
      vi.stubGlobal(
        "ResizeObserver",
        class {
          observe() {}
          unobserve() {}
          disconnect() {}
        },
      );
      const header = new ArticleHeader(
        h.view.containerEl.createDiv(),
        h.settings,
        "Title",
        null,
        null,
        new Set(),
        new Set(),
        "OR",
        {} as ConstructorParameters<typeof ArticleHeader>[8],
      );
      header.render();
      const button = container.querySelector(
        '[aria-label="Open viewing filters"]',
      ) as HTMLElement;

      button.click();

      expect(button.getAttribute("aria-expanded")).toBe("true");
      expect(
        document.querySelector(".rss-dashboard-filter-menu-portal"),
      ).not.toBeNull();

      document.body.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );

      expect(button.getAttribute("aria-expanded")).toBe("false");
      expect(document.activeElement).toBe(button);
      header.destroy();
      vi.unstubAllGlobals();
    });
  });

  it("explains the keyword rules on hover of their line", () => {
    const { container } = strip((view) => {
      view.keywordFilterStats = { ...keywordStats };
      view.keywordFilterTooltip = "Excluded: x";
    });

    expect(readStatusBar(container).rulesTooltip).toBe("Excluded: x");
  });

  it("switches between Detailed and Simple and remembers the choice on this device", () => {
    const { container, h } = strip(() => {});
    const bar = () => container.querySelector(".rss-dashboard-status-bar");
    expect(statusToggle(container)?.getAttribute("aria-expanded")).toBe("true");

    statusToggle(container)?.click();

    expect(bar()?.classList.contains("is-simple")).toBe(true);
    expect(statusToggle(container)?.getAttribute("aria-expanded")).toBe(
      "false",
    );
    expect(loadStatusBarMode(h.view.app)).toBe("simple");

    statusToggle(container)?.click();
    expect(bar()?.classList.contains("is-detailed")).toBe(true);
    expect(loadStatusBarMode(h.view.app)).toBe("detailed");
  });

  it("puts both data warnings above the articles, user-state first", async () => {
    const { view } = await openedView({
      userStateUnreadable: true,
      shardFolderHiddenFromSync: true,
    });

    const alerts = view.containerEl.querySelector(".rss-dashboard-data-alerts");
    expect(Array.from(alerts!.children).map((el) => el.className)).toEqual([
      "rss-dashboard-user-state-alert",
      "rss-dashboard-user-state-alert rss-dashboard-hidden-storage-alert",
    ]);
    const articles = view.containerEl.querySelector(".rss-dashboard-articles");
    expect(
      alerts!.compareDocumentPosition(articles!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("keeps the warnings but draws no bar when the status bar is off", async () => {
    const { view, settings } = await openedView({ userStateUnreadable: true });
    settings.display.showFilterStatusBar = false;
    view.render();

    expect(
      view.containerEl.querySelectorAll(".rss-dashboard-user-state-alert"),
    ).toHaveLength(1);
    expect(
      view.containerEl.querySelector(".rss-dashboard-status-bar"),
    ).toBeNull();
  });
});
