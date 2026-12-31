import { beforeEach, describe, expect, it, vi } from "vitest";
import { App, Platform, WorkspaceLeaf } from "obsidian";
import {
  DEFAULT_SETTINGS,
  type RssDashboardSettings,
} from "../../../src/types/types";
import type {
  FeedMetadata,
  CategoryPath,
  DiscoverFilters,
} from "../../../src/types/discover-types";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import { serve } from "../services/feed-parser/helpers/feed-fetch-serve";
import { DiscoverSidebar } from "../../../src/components/discover-sidebar";

const folderSelectorSpy = vi.hoisted(() => ({
  calls: [] as Array<{
    anchorEl: HTMLElement;
    onSelect: (folderName: string) => void;
    listOnly?: boolean;
    defaultFolder?: string;
  }>,
}));

const FEEDS_FIXTURE: FeedMetadata[] = [
  {
    id: "1",
    title: "Alpha Tech Blog",
    url: "https://alpha.example.com/rss.xml",
    imageUrl: "",
    domain: ["Technology"],
    subdomain: ["AI"],
    area: ["ML"],
    topic: ["LLMs"],
    tags: ["ai", "ml"],
    type: "Blog",
    summary: "Posts about LLMs",
  },
  {
    id: "2",
    title: "Beta News",
    url: "https://beta.example.com/rss.xml",
    imageUrl: "",
    domain: ["World"],
    subdomain: ["Politics"],
    area: ["US"],
    topic: ["Elections"],
    tags: ["news"],
    type: "News",
    summary: "Daily news",
  },
  {
    id: "3",
    title: "Gamma Podcast",
    url: "https://gamma.example.com/rss.xml",
    imageUrl: "",
    domain: ["Technology"],
    subdomain: ["Podcasts"],
    area: ["Software"],
    topic: ["Engineering"],
    tags: ["podcast", "dev"],
    type: "Podcast",
    summary: "Interviews",
  },
  {
    id: "4",
    title: "Delta YouTube",
    url: "https://www.youtube.com/feeds/videos.xml?channel_id=delta",
    imageUrl: "",
    domain: ["Education"],
    subdomain: ["Video"],
    area: ["Science"],
    topic: ["Physics"],
    tags: ["video", "science"],
    type: "YouTube",
    summary: "Channel updates",
  },
];

vi.mock("../../../src/discover/discover-feeds.json", () => ({
  default: FEEDS_FIXTURE,
}));

vi.mock("../../../src/components/folder-selector-popup", () => ({
  FolderSelectorPopup: class {
    constructor(
      _plugin: unknown,
      options: {
        anchorEl: HTMLElement;
        onSelect: (folderName: string) => void;
        listOnly?: boolean;
        defaultFolder?: string;
      },
    ) {
      folderSelectorSpy.calls.push(options);
    }
  },
}));

async function flushPromises(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => window.setTimeout(resolve, 0));
}

interface TestPlugin {
  settings: RssDashboardSettings;
  ingestFeedsForBackgroundImport: ReturnType<typeof vi.fn>;
  addFeed: ReturnType<typeof vi.fn>;
  ensureFolderExists: ReturnType<typeof vi.fn>;
  saveSettings: ReturnType<typeof vi.fn>;
  getActiveDashboardView: ReturnType<typeof vi.fn>;
  activateSmallwebView: ReturnType<typeof vi.fn>;
  activateView: ReturnType<typeof vi.fn>;
  isMultiFeedRefreshActive: boolean;
}

interface TestView {
  feeds: FeedMetadata[];
  filters: DiscoverFilters;
  categoryMap: { categories: Record<string, unknown> };
  filteredFeeds: FeedMetadata[];
  pageSize: number;
  currentPage: number;
  saveFilterState: () => void;
  filterFeeds: (resetPage?: boolean) => void;
  loadData: () => void;
  render: () => void;
  containerEl: HTMLElement;
}

async function createView(opts?: {
  savedFilters?: Partial<DiscoverFilters> | null;
  followedUrls?: string[];
}): Promise<{ app: App; plugin: TestPlugin; view: TestView }> {
  const app = new App();
  if (opts?.savedFilters) {
    app.saveLocalStorage("rss-discover-filters", opts.savedFilters);
  }

  const settings: RssDashboardSettings = JSON.parse(
    JSON.stringify(DEFAULT_SETTINGS),
  ) as RssDashboardSettings;
  settings.feeds = (opts?.followedUrls ?? []).map((url) => ({
    title: url,
    url,
    folder: "",
    items: [],
    lastUpdated: 0,
  }));

  const plugin: TestPlugin = {
    settings,
    ingestFeedsForBackgroundImport: vi.fn(
      async (
        feeds: Array<{
          title: string;
          url: string;
          folder: string;
          mediaType?: "article" | "video" | "podcast";
        }>,
      ) => {
        settings.feeds.push(
          ...feeds.map((feed) => ({
            ...feed,
            items: [],
            lastUpdated: Date.now(),
          })),
        );
        return {
          addedCount: feeds.length,
          skippedCount: 0,
          queuedFeeds: settings.feeds,
        };
      },
    ),
    addFeed: vi.fn().mockResolvedValue(true),
    ensureFolderExists: vi.fn(async () => undefined),
    saveSettings: vi.fn(async () => undefined),
    getActiveDashboardView: vi.fn(async () => null),
    activateSmallwebView: vi.fn(async () => undefined),
    activateView: vi.fn(async () => undefined),
    isMultiFeedRefreshActive: false,
  };
  // WorkspaceLeaf is not generic, so cast only once here
  const leaf = new (
    WorkspaceLeaf as unknown as {
      new (app: App): WorkspaceLeaf;
    }
  )(app);

  const mod = await import("../../../src/views/discover-view");
  const view = new mod.DiscoverView(
    leaf,
    plugin as unknown as ConstructorParameters<typeof mod.DiscoverView>[1],
  ) as unknown as TestView;

  return { app, plugin, view };
}

describe("DiscoverView (P1-3)", () => {
  beforeEach(() => {
    installObsidianDomPolyfills();
    document.body.empty();
    folderSelectorSpy.calls = [];
    vi.restoreAllMocks();
    vi.spyOn(console, "debug").mockImplementation(() => {});
  });

  it("loadData() loads feeds, generates category map, and restores saved filters", async () => {
    const saved: Partial<DiscoverFilters> = {
      query: "technology",
      selectedTypes: ["Blog"],
      selectedTags: ["ai"],
      followStatus: "all",
    };
    const { view } = await createView({ savedFilters: saved });

    view.loadData();

    expect(view.feeds).toHaveLength(4);
    expect(view.filters.query).toBe("technology");
    expect(view.filters.selectedTypes).toEqual(["Blog"]);
    expect(view.filters.selectedTags).toEqual(["ai"]);

    const categoryMap = view.categoryMap;
    expect(categoryMap).toBeTruthy();
    expect(Object.keys(categoryMap.categories)).toEqual(
      expect.arrayContaining(["Technology", "World"]),
    );

    const filtered = view.filteredFeeds;
    expect(filtered).toHaveLength(1);
    expect(filtered[0].title).toBe("Alpha Tech Blog");
  }, 10000);

  it("filterFeeds() applies query, type, tag, path, and follow-status filters", async () => {
    const { view } = await createView({
      followedUrls: ["https://gamma.example.com/rss.xml"],
    });

    view.feeds = FEEDS_FIXTURE;
    view.filters = {
      query: "tech",
      selectedTypes: ["Podcast"],
      selectedPaths: [
        {
          domain: "Technology",
          subdomain: "Podcasts",
        } satisfies CategoryPath,
      ],
      selectedTags: ["dev"],
      followStatus: "followed",
    } satisfies DiscoverFilters;

    view.filterFeeds();
    const filtered = view.filteredFeeds;
    expect(filtered.map((f) => f.id)).toEqual(["3"]);
  });

  it("filterFeeds(false) clamps currentPage when results shrink", async () => {
    const { view } = await createView();
    view.feeds = FEEDS_FIXTURE;
    view.pageSize = 1;
    view.currentPage = 3;
    view.filters = {
      query: "alpha",
      selectedTypes: [],
      selectedPaths: [],
      selectedTags: [],
      followStatus: "all",
    } satisfies DiscoverFilters;

    view.filterFeeds(false);

    expect(view.filteredFeeds).toHaveLength(1);
    expect(view.currentPage).toBe(1);
  });

  it("saveFilterState() writes filters to local storage", async () => {
    const { app, view } = await createView();
    const spy = vi.spyOn(app, "saveLocalStorage");

    view.filters = {
      query: "x",
      selectedTypes: ["News"],
      selectedPaths: [],
      selectedTags: ["news"],
      followStatus: "all",
    } satisfies DiscoverFilters;

    view.saveFilterState();
    expect(spy).toHaveBeenCalledWith("rss-discover-filters", view.filters);
  });

  it("renders an Add all... button next to the results count and opens the folder picker in list-only mode", async () => {
    const { view } = await createView();

    view.loadData();
    view.render();

    const headerLeft = view.containerEl.querySelector(
      ".rss-discover-filter-header-left",
    );
    expect(headerLeft).not.toBeNull();
    if (!headerLeft) throw new Error("headerLeft not found");
    const resultsCount = headerLeft.querySelector(
      ".rss-discover-results-count",
    );
    expect(resultsCount).not.toBeNull();
    if (!resultsCount) throw new Error("resultsCount not found");
    const addAllButton = headerLeft.querySelector(".rss-discover-add-all-btn");
    expect(addAllButton).not.toBeNull();
    if (!addAllButton) throw new Error("addAllButton not found");

    expect(resultsCount.textContent).toBe("4 feeds found");
    expect((addAllButton as HTMLElement).textContent).toContain("Add all...");

    if (typeof (addAllButton as HTMLElement).click === "function") {
      (addAllButton as HTMLElement).click();
    } else {
      throw new Error("addAllButton does not have a click method");
    }

    expect(folderSelectorSpy.calls).toHaveLength(1);
    expect(folderSelectorSpy.calls[0].anchorEl).toBe(addAllButton);
    expect(folderSelectorSpy.calls[0].listOnly).toBe(true);
    expect(folderSelectorSpy.calls[0].defaultFolder).toBe("Uncategorized");
  });

  it("previews a feed through the selected proxy only (#2112)", async () => {
    const { view, plugin } = await createView();
    plugin.settings.corsProxyUrl = "https://my-proxy.com/?url=";
    const served = serve({});
    view.loadData();
    view.render();

    view.containerEl
      .querySelector<HTMLElement>(".rss-discover-card-preview-btn")
      ?.click();
    await vi.waitFor(() =>
      expect(served.requested.some((url) => url.includes("my-proxy"))).toBe(
        true,
      ),
    );
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain("not found"),
    );

    const hosts = new Set(served.requested.map((url) => new URL(url).host));
    expect(hosts.size).toBe(2);
    expect(hosts).toContain("my-proxy.com");
  });

  it("renders desktop sidebar via the shared DiscoverSidebar and moves Smallweb into the sidebar header", async () => {
    const sharedSidebarRenderSpy = vi.spyOn(
      DiscoverSidebar.prototype,
      "render",
    );
    const { plugin, view } = await createView();

    view.loadData();
    view.render();

    expect(sharedSidebarRenderSpy).toHaveBeenCalled();

    const sidebar = view.containerEl.querySelector(".rss-discover-sidebar");
    expect(sidebar).not.toBeNull();
    if (!sidebar) throw new Error("sidebar not found");
    const sidebarSmallweb = sidebar.querySelector(
      ".rss-discover-smallweb-button",
    );
    expect(sidebarSmallweb).not.toBeNull();
    if (!sidebarSmallweb) throw new Error("sidebarSmallweb not found");
    expect((sidebarSmallweb as HTMLElement).textContent).toContain("Kagi");

    const filterHeader = view.containerEl.querySelector(
      ".rss-discover-filter-header-right",
    );
    expect(filterHeader).not.toBeNull();
    if (!filterHeader) throw new Error("filterHeader not found");
    expect((filterHeader as HTMLElement).textContent).not.toContain("Smallweb");

    if (typeof (sidebarSmallweb as HTMLElement).click === "function") {
      (sidebarSmallweb as HTMLElement).click();
    } else {
      throw new Error("sidebarSmallweb does not have a click method");
    }
    expect(plugin.activateSmallwebView).toHaveBeenCalledTimes(1);
  });

  it("bulk add uses the full filtered feed set instead of only the current page", async () => {
    const { plugin, view } = await createView();

    view.loadData();
    view.pageSize = 1;
    view.currentPage = 2;
    view.render();

    const addAllButton = view.containerEl.querySelector(
      ".rss-discover-add-all-btn",
    );
    expect(addAllButton).not.toBeNull();
    if (!addAllButton) throw new Error("addAllButton not found");

    if (typeof (addAllButton as HTMLElement).click === "function") {
      (addAllButton as HTMLElement).click();
    } else {
      throw new Error("addAllButton does not have a click method");
    }
    folderSelectorSpy.calls[0].onSelect("Uncategorized");
    await flushPromises();

    expect(plugin.ingestFeedsForBackgroundImport).toHaveBeenCalledTimes(1);
    expect(plugin.ingestFeedsForBackgroundImport).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          title: "Alpha Tech Blog",
          url: "https://alpha.example.com/rss.xml",
          folder: "Uncategorized",
          mediaType: "article",
        }),
        expect.objectContaining({
          title: "Beta News",
          url: "https://beta.example.com/rss.xml",
          folder: "Uncategorized",
          mediaType: "article",
        }),
        expect.objectContaining({
          title: "Gamma Podcast",
          url: "https://gamma.example.com/rss.xml",
          folder: "Uncategorized",
          mediaType: "podcast",
        }),
        expect.objectContaining({
          title: "Delta YouTube",
          url: "https://www.youtube.com/feeds/videos.xml?channel_id=delta",
          folder: "Uncategorized",
          mediaType: "video",
        }),
      ]),
      expect.objectContaining({ mode: "update", globalOperation: true }),
    );
    expect(
      vi.mocked(plugin.ingestFeedsForBackgroundImport).mock
        .calls[0][0] as Array<{
        title: string;
        url: string;
        folder: string;
        mediaType?: "article" | "video" | "podcast";
      }>,
    ).toHaveLength(4);
  });

  it("exposes every feed card title as a level 3 heading named with the feed title", async () => {
    const { view } = await createView();

    view.loadData();
    view.render();

    const cards = Array.from(
      view.containerEl.querySelectorAll<HTMLElement>(".rss-discover-card"),
    );
    expect(cards).toHaveLength(FEEDS_FIXTURE.length);

    // WCAG 1.3.1: each title is a heading at one level (the dashboard cards use 3).
    for (const card of cards) {
      const headings = card.querySelectorAll('[role="heading"]');
      expect(headings).toHaveLength(1);
      expect(headings[0].getAttribute("aria-level")).toBe("3");
      expect(headings[0].textContent).toBe(
        FEEDS_FIXTURE.find((feed) => feed.url === card.dataset.feedUrl)?.title,
      );
    }
  });

  it("keeps the feed card title out of the tab order and unchanged in text after becoming a heading", async () => {
    const { view } = await createView();

    view.loadData();
    view.render();

    const title = view.containerEl.querySelector<HTMLElement>(
      ".rss-discover-card-title",
    );
    expect(title).not.toBeNull();
    expect(title?.hasAttribute("tabindex")).toBe(false);
    expect(title?.children).toHaveLength(0);
    expect(title?.textContent).toBe("Alpha Tech Blog");
  });

  it("single follow routes its fetch through the cancellable global operation", async () => {
    const { plugin, view } = await createView();

    view.loadData();
    view.render();

    const addButton = view.containerEl.querySelector(
      ".rss-discover-card-add-to-btn",
    );
    expect(addButton).not.toBeNull();
    if (!addButton) throw new Error("addButton not found");

    (addButton as HTMLElement).click();
    folderSelectorSpy.calls[0].onSelect("Uncategorized");
    await flushPromises();

    expect(plugin.addFeed).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(String),
      "Uncategorized",
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { showNotice: false, globalOperation: true },
    );
  });

  it("shows an in-progress button while a single add runs and restores it when the add fails", async () => {
    const { plugin, view } = await createView();
    let finishAdd: (added: boolean) => void = () => {};
    plugin.addFeed.mockReturnValue(
      new Promise<boolean>((resolve) => {
        finishAdd = resolve;
      }),
    );

    view.loadData();
    view.render();

    const addButton = view.containerEl.querySelector(
      ".rss-discover-card-add-to-btn",
    );
    expect(addButton).not.toBeNull();
    if (!addButton) throw new Error("addButton not found");

    (addButton as HTMLElement).click();
    folderSelectorSpy.calls[0].onSelect("Uncategorized");
    await flushPromises();

    const busyButton = view.containerEl.querySelector(
      ".rss-discover-card-add-to-btn",
    );
    expect(busyButton).not.toBeNull();
    if (!busyButton) throw new Error("busyButton not found");
    expect((busyButton as HTMLButtonElement).disabled).toBe(true);
    expect((busyButton as HTMLElement).textContent).toContain("Adding...");
    expect(
      busyButton.querySelector(".rss-discover-add-all-spinner"),
    ).not.toBeNull();

    finishAdd(false);
    await flushPromises();

    const resetButton = view.containerEl.querySelector(
      ".rss-discover-card-add-to-btn",
    );
    expect(resetButton).not.toBeNull();
    if (!resetButton) throw new Error("resetButton not found");
    expect((resetButton as HTMLButtonElement).disabled).toBe(false);
    expect((resetButton as HTMLElement).textContent).toContain("Add to...");
  });

  it("refuses a single add with one busy message while another feed operation runs", async () => {
    const { plugin, view } = await createView();
    plugin.isMultiFeedRefreshActive = true;
    const noticeSpy = vi.spyOn(console, "debug").mockImplementation(() => {});

    view.loadData();
    view.render();

    const addButton = view.containerEl.querySelector(
      ".rss-discover-card-add-to-btn",
    );
    expect(addButton).not.toBeNull();
    if (!addButton) throw new Error("addButton not found");

    (addButton as HTMLElement).click();
    folderSelectorSpy.calls[0].onSelect("Uncategorized");
    await flushPromises();

    expect(plugin.addFeed).not.toHaveBeenCalled();
    expect(noticeSpy).toHaveBeenCalledWith(
      "[Stub Notice]",
      "Another feed operation is in progress. Please try again in a moment.",
    );
    expect(
      noticeSpy.mock.calls.filter((call) => call[0] === "[Stub Notice]"),
    ).toHaveLength(1);
  });

  it("refuses a feed that was added while its folder picker was open", async () => {
    const { plugin, view } = await createView();

    view.loadData();
    view.render();

    const addButton = view.containerEl.querySelector(
      ".rss-discover-card-add-to-btn",
    );
    expect(addButton).not.toBeNull();
    if (!addButton) throw new Error("addButton not found");
    (addButton as HTMLElement).click();

    const feed = FEEDS_FIXTURE[0];
    if (!feed) throw new Error("feed fixture not found");
    plugin.settings.feeds.push({
      title: feed.title,
      url: feed.url,
      folder: "Uncategorized",
      items: [],
      lastUpdated: 0,
    });

    const noticeSpy = vi.spyOn(console, "debug").mockImplementation(() => {});
    folderSelectorSpy.calls[0].onSelect("Uncategorized");
    await Promise.resolve();
    await Promise.resolve();

    expect(
      plugin.settings.feeds.filter((item) => item.url === feed.url),
    ).toHaveLength(1);
    expect(plugin.ensureFolderExists).not.toHaveBeenCalled();
    expect(plugin.addFeed).not.toHaveBeenCalled();
    expect(noticeSpy).toHaveBeenCalledWith(
      "[Stub Notice]",
      "This feed URL already exists",
    );
  });

  it("bulk add only adds filtered feeds and skips feeds that are already followed", async () => {
    const { plugin, view } = await createView({
      followedUrls: ["https://beta.example.com/rss.xml"],
    });

    view.loadData();
    view.filters = {
      query: "",
      selectedTypes: [],
      selectedPaths: [
        {
          domain: "Technology",
        } satisfies CategoryPath,
      ],
      selectedTags: [],
      followStatus: "all",
    } satisfies DiscoverFilters;
    view.filterFeeds();
    view.render();

    const addAllButton = view.containerEl.querySelector(
      ".rss-discover-add-all-btn",
    );
    expect(addAllButton).not.toBeNull();
    if (!addAllButton) throw new Error("addAllButton not found");

    if (typeof (addAllButton as HTMLElement).click === "function") {
      (addAllButton as HTMLElement).click();
    } else {
      throw new Error("addAllButton does not have a click method");
    }
    folderSelectorSpy.calls[0].onSelect("Research");
    await flushPromises();

    expect(plugin.ingestFeedsForBackgroundImport).toHaveBeenCalledTimes(1);
    expect(plugin.ingestFeedsForBackgroundImport).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          title: "Alpha Tech Blog",
          url: "https://alpha.example.com/rss.xml",
          folder: "Research",
          mediaType: "article",
        }),
        expect.objectContaining({
          title: "Gamma Podcast",
          url: "https://gamma.example.com/rss.xml",
          folder: "Research",
          mediaType: "podcast",
        }),
      ]),
      expect.objectContaining({ mode: "update", globalOperation: true }),
    );
    expect(
      vi.mocked(plugin.ingestFeedsForBackgroundImport).mock
        .calls[0][0] as Array<{
        title: string;
        url: string;
        folder: string;
        mediaType?: "article" | "video" | "podcast";
      }>,
    ).toHaveLength(2);
  });

  it("bulk add shows enqueue progress and then clears when ingestion resolves", async () => {
    const { plugin, view } = await createView();
    let resolveImport: ((value: unknown) => void) | undefined;
    plugin.ingestFeedsForBackgroundImport.mockReturnValue(
      new Promise((resolve) => {
        resolveImport = resolve;
      }),
    );

    view.loadData();
    view.render();

    const addAllButton = view.containerEl.querySelector(
      ".rss-discover-add-all-btn",
    );
    expect(addAllButton).not.toBeNull();
    if (!addAllButton) throw new Error("addAllButton not found");

    if (typeof (addAllButton as HTMLElement).click === "function") {
      (addAllButton as HTMLElement).click();
    } else {
      throw new Error("addAllButton does not have a click method");
    }
    folderSelectorSpy.calls[0].onSelect("Uncategorized");
    await flushPromises();

    const processingButton = view.containerEl.querySelector(
      ".rss-discover-add-all-btn",
    );
    expect(processingButton).not.toBeNull();
    if (!processingButton) throw new Error("processingButton not found");
    expect((processingButton as HTMLButtonElement).disabled).toBe(true);
    expect((processingButton as HTMLElement).textContent).toContain(
      "Adding 0/4...",
    );

    resolveImport?.({
      addedCount: 3,
      skippedCount: 0,
      queuedFeeds: [],
    });
    await flushPromises();

    const resetButton = view.containerEl.querySelector(
      ".rss-discover-add-all-btn",
    );
    expect(resetButton).not.toBeNull();
    if (!resetButton) throw new Error("resetButton not found");
    expect((resetButton as HTMLButtonElement).disabled).toBe(false);
    expect((resetButton as HTMLElement).textContent).toContain("Add all...");
  });

  it("bulk add summarizes added and skipped counts in a single notice", async () => {
    const { plugin, view } = await createView({
      followedUrls: ["https://beta.example.com/rss.xml"],
    });
    plugin.ingestFeedsForBackgroundImport.mockResolvedValue({
      addedCount: 2,
      skippedCount: 0,
      queuedFeeds: [],
    });

    view.loadData();
    view.render();

    const addAllButton = view.containerEl.querySelector(
      ".rss-discover-add-all-btn",
    );
    expect(addAllButton).not.toBeNull();
    if (!addAllButton) throw new Error("addAllButton not found");

    if (typeof (addAllButton as HTMLElement).click === "function") {
      (addAllButton as HTMLElement).click();
    } else {
      throw new Error("addAllButton does not have a click method");
    }
    folderSelectorSpy.calls[0].onSelect("Uncategorized");
    await flushPromises();

    expect(console.debug).toHaveBeenCalledWith(
      "[Stub Notice]",
      "Added 2 feeds. Articles will be fetched in the background. Skipped 1 already-followed feeds.",
    );
  });

  it("renders pagination with structured pages row, controls row, and wrapped dropdown", async () => {
    const { view } = await createView();
    view.pageSize = 1;
    view.loadData();
    view.render();

    const pagination = view.containerEl.querySelector(
      ".rss-dashboard-pagination",
    );
    expect(pagination).not.toBeNull();

    const pagesRow = pagination?.querySelector(
      ".rss-dashboard-pagination-pages",
    );
    expect(pagesRow).not.toBeNull();

    const prevButton = pagination?.querySelector(
      ".rss-dashboard-pagination-btn.prev",
    );
    const nextButton = pagination?.querySelector(
      ".rss-dashboard-pagination-btn.next",
    );
    expect(prevButton?.parentElement).toBe(pagesRow);
    expect(nextButton?.parentElement).toBe(pagesRow);

    const pageButtons = Array.from(
      pagesRow?.querySelectorAll<HTMLButtonElement>(
        ".rss-dashboard-pagination-btn:not(.prev):not(.next)",
      ) ?? [],
    );
    expect(pageButtons.length).toBeGreaterThan(0);
    for (const btn of pageButtons) {
      expect(btn.parentElement).toBe(pagesRow);
    }

    const controlsRow = pagination?.querySelector(
      ".rss-dashboard-pagination-controls",
    );
    expect(controlsRow).not.toBeNull();

    const pageSizeDropdown = pagination?.querySelector(
      ".rss-dashboard-page-size-dropdown",
    );
    expect(pageSizeDropdown).not.toBeNull();
    expect(
      pageSizeDropdown?.parentElement?.classList.contains(
        "rss-dashboard-page-size-wrapper",
      ),
    ).toBe(true);
    expect(pageSizeDropdown?.parentElement?.parentElement).toBe(controlsRow);

    const resultsRow = pagination?.querySelector(
      ".rss-dashboard-pagination-results",
    );
    expect(resultsRow).not.toBeNull();
    expect(resultsRow?.textContent).toContain("Results: 1 - 1 of 4");
    expect((prevButton as HTMLButtonElement).disabled).toBe(true);
    expect((nextButton as HTMLButtonElement).disabled).toBe(false);

    // Clicking next button advances page
    (nextButton as HTMLButtonElement).click();
    expect(view.currentPage).toBe(2);

    const updatedNext = view.containerEl.querySelector(
      ".rss-dashboard-pagination-btn.next",
    );
    const updatedPrev = view.containerEl.querySelector(
      ".rss-dashboard-pagination-btn.prev",
    );
    expect((updatedPrev as HTMLButtonElement).disabled).toBe(false);
    expect((updatedNext as HTMLButtonElement).disabled).toBe(false);

    // Clicking page button directly
    const page3Btn = Array.from(
      view.containerEl.querySelectorAll<HTMLButtonElement>(
        ".rss-dashboard-pagination-pages .rss-dashboard-pagination-btn:not(.prev):not(.next)",
      ),
    ).find((b) => b.textContent?.trim() === "3");
    expect(page3Btn).not.toBeUndefined();
    page3Btn?.click();
    expect(view.currentPage).toBe(3);

    // Changing page size updates page size and resets current page to 1
    const dropdown = view.containerEl.querySelector<HTMLSelectElement>(
      ".rss-dashboard-page-size-dropdown",
    );
    expect(dropdown).not.toBeNull();
    if (dropdown) {
      dropdown.value = "10";
      dropdown.dispatchEvent(new Event("change"));
    }
    expect(view.pageSize).toBe(10);
    expect(view.currentPage).toBe(1);
  });

  it("does not show added feeds notice when Add all is refused due to active operation", async () => {
    const { plugin, view } = await createView();
    view.loadData();
    view.render();

    plugin.ingestFeedsForBackgroundImport.mockResolvedValueOnce({
      addedCount: 0,
      skippedCount: 0,
      queuedFeeds: [],
      refused: true,
    });

    const addAllButton = view.containerEl.querySelector(
      ".rss-discover-add-all-btn",
    );
    expect(addAllButton).not.toBeNull();
    if (!addAllButton) throw new Error("addAllButton not found");

    if (typeof (addAllButton as HTMLElement).click === "function") {
      (addAllButton as HTMLElement).click();
    } else {
      throw new Error("addAllButton does not have a click method");
    }
    folderSelectorSpy.calls[0].onSelect("Uncategorized");
    await flushPromises();

    expect(plugin.ingestFeedsForBackgroundImport).toHaveBeenCalledTimes(1);
    expect(console.debug).not.toHaveBeenCalledWith(
      "[Stub Notice]",
      expect.stringContaining("Articles will be fetched in the background"),
    );
    expect(
      (view as unknown as { isAddingAllFeeds: boolean }).isAddingAllFeeds,
    ).toBe(false);
  });
  describe("native icon buttons (#1478)", () => {
    // A control is native when the browser, not plugin code, supplies the
    // button role, focus and Enter/Space activation.
    function expectNativeButton(el: Element | null, name: string): void {
      expect(el).not.toBeNull();
      if (!el) return;
      expect(el.tagName).toBe("BUTTON");
      expect(el.getAttribute("type")).toBe("button");
      expect(el.getAttribute("aria-label")).toBe(name);
      expect(el.hasAttribute("role")).toBe(false);
      expect(el.hasAttribute("tabindex")).toBe(false);
    }

    it("renders each selected-filter remove control as a named native button that clears its filter", async () => {
      const { view } = await createView({
        savedFilters: { query: "alpha", selectedTags: ["ai"] },
      });
      view.loadData();
      view.render();

      const search = view.containerEl.querySelector(
        '[aria-label="Remove search filter"]',
      );
      expectNativeButton(search, "Remove search filter");
      const tag = view.containerEl.querySelector(
        '[aria-label="Remove tag filter: ai"]',
      );
      expectNativeButton(tag, "Remove tag filter: ai");

      (tag as HTMLElement).click();
      expect(view.filters.selectedTags).toEqual([]);
      expect(
        view.containerEl.querySelector('[aria-label="Remove tag filter: ai"]'),
      ).toBeNull();
    });

    it("removes the type and category filters from their native remove buttons", async () => {
      const { view } = await createView({
        savedFilters: {
          selectedTypes: ["Blog"],
          selectedPaths: [{ domain: "Technology", subdomain: "AI" }],
        },
      });
      view.loadData();
      view.render();

      const type = view.containerEl.querySelector(
        '[aria-label="Remove type filter: Blog"]',
      );
      expectNativeButton(type, "Remove type filter: Blog");
      const path = view.containerEl.querySelector(
        '[aria-label="Remove category filter: Technology > AI"]',
      );
      expectNativeButton(path, "Remove category filter: Technology > AI");

      (type as HTMLElement).click();
      expect(view.filters.selectedTypes).toEqual([]);
      (
        view.containerEl.querySelector(
          '[aria-label="Remove category filter: Technology > AI"]',
        ) as HTMLElement
      ).click();
      expect(view.filters.selectedPaths).toEqual([]);
    });

    it("toggles the mobile filters menu when the opener is clicked", async () => {
      const { view } = await createView();
      view.loadData();
      view.render();

      const menu = view.containerEl.querySelector(
        ".rss-discover-mobile-filters-menu",
      ) as HTMLElement;
      const opener = menu.querySelector("button") as HTMLElement;

      opener.click();
      expect(menu.classList.contains("active")).toBe(true);
      opener.click();
      expect(menu.classList.contains("active")).toBe(false);
    });

    it("closes the menu when another view comes to the front on Android", async () => {
      const { app, view } = await createView();
      let leafChanged: (leaf: unknown) => void = () => {};
      Object.assign(app, {
        keymap: { popScope: vi.fn() },
        workspace: {
          on: (_name: string, callback: typeof leafChanged) => {
            leafChanged = callback;
            return {};
          },
        },
      });
      Platform.isAndroidApp = true;
      try {
        await (view as unknown as { onOpen(): Promise<void> }).onOpen();
        const menu = view.containerEl.querySelector(
          ".rss-discover-mobile-filters-menu",
        ) as HTMLElement;
        menu.querySelector("button")?.click();

        leafChanged(null);

        expect(menu.classList.contains("active")).toBe(false);
      } finally {
        Platform.isAndroidApp = false;
      }
    });

    it("renders the mobile filters opener as a named native button", async () => {
      const { view } = await createView();
      view.loadData();
      view.render();

      expectNativeButton(
        view.containerEl.querySelector(".rss-discover-mobile-filters-button"),
        "Toggle discover filters menu",
      );
    });
  });
});
