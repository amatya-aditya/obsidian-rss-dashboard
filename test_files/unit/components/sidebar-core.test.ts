import {
  vi,
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  type Mock,
} from "vitest";
import {
  Sidebar,
  SidebarOptions,
  SidebarCallbacks,
} from "../../../src/components/sidebar";
import { STARRED_FILTER } from "../../../src/utils/starred-filter";
import { renderFallbackFeedIcon } from "../../../src/components/sidebar-feed-row";
import * as ObsidianStubs from "../../stubs/obsidian";
import type { App } from "../../stubs/obsidian";
import { lucideIconId } from "../test-icon-helpers";
import {
  DEFAULT_SETTINGS,
  RssDashboardSettings,
  Folder,
  type Feed,
  type FeedRefreshState,
  type FeedMetadata,
} from "../../../src/types/types";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import type RssDashboardPlugin from "../../../main";

installObsidianDomPolyfills();

interface TestApp extends App {
  workspace: App["workspace"];
}

/** Typed interface for the plugin surface under test */
interface TestPlugin extends Partial<RssDashboardPlugin> {
  settings: RssDashboardSettings;
  saveSettings: Mock<() => Promise<void>>;
  refreshOpenTagColorViews: Mock<() => Promise<void>>;
  activeRefreshState?: Map<string, FeedRefreshState>;
  backgroundImportQueue?: FeedMetadata[];
  refreshFeeds: Mock<() => Promise<void>>;
  refreshFailedFeeds: Mock<() => Promise<void>>;
  getFeedShardHealth?: (feed: Feed) => "missing" | "corrupt" | "rebuilt" | null;
  isShardFolderHiddenFromSync?: boolean;
  cancelPendingStartupRefresh: Mock<() => void>;
  cancelGlobalRefresh: Mock<() => void>;
  isMultiFeedRefreshActive?: boolean;
  isGlobalRefreshCancellable?: boolean;
  globalRefreshProgress?: { completed: number; total: number };
}

/** Typed interface for Sidebar private member access */
type TestSidebar = {
  app: App;
  container: HTMLElement;
  settings: RssDashboardSettings;
  options: SidebarOptions;
  cachedFolderPaths: string[] | null;
  getCachedFolderPaths: () => string[];
  renderHeader: (el: HTMLElement) => void;
  resizeObserver: ResizeObserver | null;
  destroy: () => void;
  render: () => void;
  isTagsExpanded: boolean;
  isAddTagExpanded: boolean;
  renderFeed: (feed: Feed, container: HTMLElement) => void;
  refreshGlobalRefreshProgressOnly: () => void;
  clearFolderPathCache: () => void;
  focusSidebar: () => void;
  hasKeyboardFocus: () => boolean;
  moveFocusToNextItem: () => void;
  moveFocusToPreviousItem: () => void;
  jumpToNextFolder: () => void;
  jumpToPreviousFolder: () => void;
  deleteFocusedItem: () => void;
  openFocusedItem: () => void;
  toggleFocusedFolderCollapse: () => void;
  renameFocusedItem: () => void;
  blurSidebarFocus: () => void;
  focusedSidebarTarget: { type: string; path?: string; url?: string } | null;
};

describe("Sidebar Core", () => {
  let app: App;
  let container: HTMLElement;
  let plugin: TestPlugin;
  let settings: RssDashboardSettings;
  let options: SidebarOptions;
  let callbacks: SidebarCallbacks;

  beforeEach(() => {
    app = ObsidianStubs.App.createMock() as TestApp;
    container = createDiv();

    settings = {
      feeds: [],
      folders: [],
      display: {
        sidebarRowSpacing: 10,
        sidebarRowIndentation: 20,
        sidebarItemPaddingLeft: 2,
        sidebarItemPaddingRight: 2,
      },
      media: {
        ...(JSON.parse(
          JSON.stringify(DEFAULT_SETTINGS.media),
        ) as RssDashboardSettings["media"]),
        useDomainIconsRss: false,
      },
      dashboardMultiFilters: {
        statusFilters: [],
        tagFilters: [],
        logic: "AND",
      },
    } as unknown as RssDashboardSettings;

    options = {
      currentFolder: null,
      currentFeed: null,
      selectedTags: [],
      tagsCollapsed: true,
      collapsedFolders: [],
      selectedFolders: [],
    };

    callbacks = {
      onFolderClick: vi.fn(),
      onFeedClick: vi.fn(),
      onTagToggle: vi.fn(),
      onClearTags: vi.fn(),
      onTagFilterModeChange: vi.fn(),
      onToggleTagsCollapse: vi.fn(),
      onToggleFolderCollapse: vi.fn(),
      onAddFolder: vi.fn(),
      onAddSubfolder: vi.fn(),
      onAddFeed: vi.fn(),
      onEditFeed: vi.fn(),
      onDeleteFeed: vi.fn(),
      onDeleteFolder: vi.fn(),
      onRefreshFeeds: vi.fn(),
      onRetryFailedFeeds: vi.fn(),
      onRetryImport: vi.fn(),
      onUpdateFeed: vi.fn(),
      onImportOpml: vi.fn(),
      onExportOpml: vi.fn(),
      onToggleSidebar: vi.fn(),
    };

    plugin = {
      settings,
      saveSettings: vi.fn().mockResolvedValue(undefined),
      refreshOpenTagColorViews: vi.fn().mockResolvedValue(undefined),
      refreshFeeds: vi.fn().mockResolvedValue(undefined),
      refreshFailedFeeds: vi.fn().mockResolvedValue(undefined),
      getFeedShardHealth: vi.fn().mockReturnValue(null),
      cancelPendingStartupRefresh: vi.fn(),
      cancelGlobalRefresh: vi.fn(),
      isGlobalRefreshCancellable: false,
      globalRefreshProgress: { completed: 0, total: 0 },
    };
    callbacks.onRetryFailedFeeds = plugin.refreshFailedFeeds;
  });

  it("should initialize with correct properties", () => {
    const sidebar = new Sidebar(
      app,
      container,
      plugin as unknown as RssDashboardPlugin,
      settings,
      options,
      callbacks,
    );
    expect(sidebar).toBeDefined();
    const ts = sidebar as unknown as TestSidebar;
    // Accessing private members via typed boundary
    expect(ts.app).toBe(app);
    expect(ts.container).toBe(container);
    expect(ts.settings).toBe(settings);
    expect(ts.options).toBe(options);
  });

  describe("tag row context menu", () => {
    let sidebar: Sidebar;

    beforeEach(() => {
      app.workspace.trigger = vi.fn();
      settings.availableTags = [{ name: "Research", color: "#3498db" }];
      const item = {
        title: "Tagged article",
        tags: [{ name: "Research", color: "#3498db" }],
      };
      settings.feeds = [{ items: [item] } as unknown as Feed];
      options.selectedTags = ["Research"];
      sidebar = new Sidebar(
        app,
        container,
        plugin as unknown as RssDashboardPlugin,
        settings,
        options,
        callbacks,
      );
      (sidebar as unknown as TestSidebar).isTagsExpanded = true;
      sidebar.render();
    });

    afterEach(() => {
      sidebar.destroy();
    });

    it("puts a Starred row first, with a count and no tag menu", () => {
      settings.availableTags = [];
      settings.feeds = [
        { items: [{ starred: true }, { starred: false }] } as unknown as Feed,
      ];
      sidebar.render();
      ObsidianStubs.Menu.lastItems = [];

      const row = container.querySelector<HTMLElement>(
        ".rss-dashboard-sidebar-tag-row",
      );
      if (!row) throw new Error("Expected the Starred row");
      expect(row.textContent).toBe("Starred1");

      row.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
      );
      expect(ObsidianStubs.Menu.lastItems).toEqual([]);

      row.querySelector<HTMLInputElement>("input")?.click();
      expect(callbacks.onTagToggle).toHaveBeenCalledWith(STARRED_FILTER);
    });

    it("opens Edit and Delete from a right-click without toggling the tag filter", () => {
      const row = container.querySelector<HTMLElement>(
        ".rss-dashboard-sidebar-tag-row[data-tag-name]",
      );
      if (!row) throw new Error("Expected the Research tag row");
      const event = new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
      });

      row.dispatchEvent(event);

      expect(event.defaultPrevented).toBe(true);
      expect(callbacks.onTagToggle).not.toHaveBeenCalled();
      expect(
        ObsidianStubs.Menu.lastItems.map((menuItem) => menuItem.title),
      ).toEqual(["Edit tag", "Delete tag"]);
      expect(
        ObsidianStubs.Menu.lastItems.find(
          (menuItem) => menuItem.title === "Delete tag",
        )?.isWarning,
      ).toBe(true);
      expect(
        ObsidianStubs.Menu.lastItems.find(
          (menuItem) => menuItem.title === "Edit tag",
        )?.isWarning,
      ).toBe(false);
    });

    it("opens the edit modal from the tag menu and saves the selected tag", async () => {
      settings.folders = [
        {
          name: "Tech",
          subfolders: [],
          autoTags: [{ name: "Research", color: "#3498db" }],
        } as Folder,
      ];
      settings.media.defaultVideoTags = ["Research"];
      const row = container.querySelector<HTMLElement>(
        ".rss-dashboard-sidebar-tag-row[data-tag-name]",
      );
      if (!row) throw new Error("Expected the Research tag row");
      row.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
      );
      ObsidianStubs.Menu.lastItems[0]?.trigger();

      const modal = document.body.querySelector<HTMLElement>(
        ".rss-dashboard-edit-tag-modal",
      );
      const nameInput = modal?.querySelector<HTMLInputElement>(
        ".rss-dashboard-tag-modal-name-input",
      );
      const saveButton = modal?.querySelector<HTMLButtonElement>(
        ".rss-dashboard-primary-button",
      );
      if (!nameInput || !saveButton) {
        throw new Error("Expected the edit tag modal controls");
      }
      nameInput.value = "Reading";
      saveButton.click();

      await vi.waitFor(() => {
        expect(settings.availableTags[0]?.name).toBe("Reading");
      });
      expect(settings.folders[0]?.autoTags?.[0]?.name).toBe("Reading");
      expect(settings.media.defaultVideoTags).toEqual(["Reading"]);
      expect(plugin.saveSettings).toHaveBeenCalledOnce();
      expect(plugin.refreshOpenTagColorViews).toHaveBeenCalledOnce();
      expect(callbacks.onTagToggle).not.toHaveBeenCalled();
    });

    it("keeps the selected tag unchanged when Edit tag is cancelled", () => {
      const row = container.querySelector<HTMLElement>(
        ".rss-dashboard-sidebar-tag-row[data-tag-name]",
      );
      if (!row) throw new Error("Expected the Research tag row");
      row.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
      );
      ObsidianStubs.Menu.lastItems[0]?.trigger();

      document
        .querySelector<HTMLButtonElement>(
          ".rss-dashboard-edit-tag-modal button",
        )
        ?.click();

      expect(settings.availableTags).toEqual([
        { name: "Research", color: "#3498db" },
      ]);
      expect(plugin.saveSettings).not.toHaveBeenCalled();
      expect(plugin.refreshOpenTagColorViews).not.toHaveBeenCalled();
    });

    it("keeps inline tag creation and its trimmed name, chosen color, and Enter behavior", () => {
      (sidebar as unknown as TestSidebar).isAddTagExpanded = true;
      sidebar.render();
      const input = container.querySelector<HTMLInputElement>(
        ".rss-dashboard-sidebar-add-tag-input",
      );
      const color = container.querySelector<HTMLInputElement>(
        ".rss-dashboard-tag-color-picker",
      );
      if (!input || !color) throw new Error("Expected the inline add controls");

      input.value = "  New topic  ";
      color.value = "#123456";
      color.dispatchEvent(new Event("change", { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));

      expect(settings.availableTags).toContainEqual({
        name: "New topic",
        color: "#123456",
      });
      expect(plugin.saveSettings).toHaveBeenCalledOnce();
    });

    it("creates an inheriting tag when neither color picker is changed", () => {
      (sidebar as unknown as TestSidebar).isAddTagExpanded = true;
      sidebar.render();
      const input = container.querySelector<HTMLInputElement>(
        ".rss-dashboard-sidebar-add-tag-input",
      );
      if (!input) throw new Error("Expected the inline add input");

      input.value = "  New topic  ";
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));

      expect(settings.availableTags).toContainEqual({ name: "New topic" });
    });

    it("keeps normalized translucent defaults inherited when quick-adding unchanged", () => {
      settings.defaultTagColor = "rgba(138, 92, 245, 0.25)";
      settings.defaultTagTextColor = "rgba(255, 255, 255, 0.7)";
      (sidebar as unknown as TestSidebar).isAddTagExpanded = true;
      sidebar.render();
      const input = container.querySelector<HTMLInputElement>(
        ".rss-dashboard-sidebar-add-tag-input",
      );
      if (!input) throw new Error("Expected the inline add input");

      input.value = "New topic";
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));

      expect(settings.availableTags).toContainEqual({ name: "New topic" });
    });

    it("offers palette controls beside both inline tag color pickers", () => {
      (sidebar as unknown as TestSidebar).isAddTagExpanded = true;
      sidebar.render();

      const controls = container.querySelectorAll(
        ".rss-dashboard-tag-color-palette-control",
      );
      expect(controls).toHaveLength(2);
      expect(
        Array.from(controls).map((control) =>
          control
            .querySelector(
              ".rss-dashboard-tag-color-palette-control-color-trigger",
            )
            ?.getAttribute("aria-label"),
        ),
      ).toEqual([
        "Color for Background: Purple #8A5CF5",
        "Color for Text: Custom #FFFFFF",
      ]);
    });

    it("keeps empty and duplicate names rejected and Cancel closes the inline form", () => {
      (sidebar as unknown as TestSidebar).isAddTagExpanded = true;
      sidebar.render();
      const input = container.querySelector<HTMLInputElement>(
        ".rss-dashboard-sidebar-add-tag-input",
      );
      if (!input) throw new Error("Expected the inline add input");

      input.value = "   ";
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
      expect(settings.availableTags).toHaveLength(1);
      expect(
        container.querySelector(".rss-dashboard-sidebar-add-tag-row"),
      ).toBeNull();

      (sidebar as unknown as TestSidebar).isAddTagExpanded = true;
      sidebar.render();
      const duplicateInput = container.querySelector<HTMLInputElement>(
        ".rss-dashboard-sidebar-add-tag-input",
      );
      if (!duplicateInput) throw new Error("Expected the inline add input");
      duplicateInput.value = "research";
      container
        .querySelector<HTMLButtonElement>(".rss-dashboard-sidebar-add-tag-btn")
        ?.click();
      expect(settings.availableTags).toHaveLength(1);

      container
        .querySelector<HTMLElement>(".rss-dashboard-sidebar-add-tag-cancel-btn")
        ?.click();
      expect(settings.availableTags).toHaveLength(1);
      expect(
        container.querySelector(".rss-dashboard-sidebar-add-tag-row"),
      ).toBeNull();
      expect(plugin.saveSettings).not.toHaveBeenCalled();
    });

    it("preserves a tag when deletion is cancelled and removes it with its active filter and folder rule when confirmed", async () => {
      const row = container.querySelector<HTMLElement>(
        ".rss-dashboard-sidebar-tag-row[data-tag-name]",
      );
      if (!row) throw new Error("Expected the Research tag row");
      // The tag is also a folder auto-tag, so the sibling caller must strip it
      // from the folder rule too, not only from articles (#919).
      settings.folders = [
        {
          name: "News",
          path: "News",
          autoTags: [{ name: "Research", color: "#3498db" }],
          subfolders: [],
        } as unknown as Folder,
      ];
      settings.feeds[0].customTags = ["Research"];
      settings.media.defaultVideoTags = ["Research", "Unrelated"];
      settings.dashboardMultiFilters.tagFilters = ["Research", "Unrelated"];

      row.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
      );
      ObsidianStubs.Menu.lastItems[1]?.trigger();
      const findTagDeleteDialog = (): HTMLElement | undefined =>
        Array.from(
          document.querySelectorAll<HTMLElement>(".modal-container"),
        ).find((dialog) => dialog.textContent?.includes("Delete tag?"));
      const cancel = Array.from(
        findTagDeleteDialog()?.querySelectorAll<HTMLButtonElement>("button") ??
          [],
      ).find((button) => button.textContent?.trim() === "Cancel");
      expect(findTagDeleteDialog()?.textContent).toContain(
        "folder and feed auto-tag rules",
      );
      cancel?.click();

      expect(settings.availableTags).toHaveLength(1);
      expect(settings.feeds[0]?.items[0]?.tags).toHaveLength(1);
      expect(settings.folders[0]?.autoTags).toHaveLength(1);
      expect(settings.feeds[0]?.customTags).toEqual(["Research"]);
      expect(settings.media.defaultVideoTags).toEqual([
        "Research",
        "Unrelated",
      ]);
      expect(settings.dashboardMultiFilters.tagFilters).toEqual([
        "Research",
        "Unrelated",
      ]);
      expect(callbacks.onTagToggle).not.toHaveBeenCalled();

      row.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
      );
      ObsidianStubs.Menu.lastItems[1]?.trigger();
      const deleteButton = Array.from(
        findTagDeleteDialog()?.querySelectorAll<HTMLButtonElement>("button") ??
          [],
      ).find((button) => button.textContent?.trim() === "Delete");
      deleteButton?.click();
      await vi.waitFor(() => expect(settings.availableTags).toEqual([]));

      expect(settings.availableTags).toEqual([]);
      expect(settings.feeds[0]?.items[0]?.tags).toEqual([]);
      expect(settings.folders[0]?.autoTags).toEqual([]);
      expect(settings.feeds[0]?.customTags).toEqual([]);
      expect(settings.media.defaultVideoTags).toEqual(["Unrelated"]);
      expect(settings.dashboardMultiFilters.tagFilters).toEqual(["Unrelated"]);
      expect(callbacks.onTagToggle).toHaveBeenCalledWith("Research");
      expect(plugin.saveSettings).toHaveBeenCalledOnce();
      await vi.waitFor(() => {
        expect(plugin.refreshOpenTagColorViews).toHaveBeenCalledOnce();
      });
    });

    it("opens the tag menu on touch long-press and suppresses the follow-up click", () => {
      vi.useFakeTimers();
      document.body.appendChild(container);
      const row = container.querySelector<HTMLElement>(
        ".rss-dashboard-sidebar-tag-row[data-tag-name]",
      );
      if (!row) throw new Error("Expected the Research tag row");
      const event = new PointerEvent("pointerdown", {
        bubbles: true,
        pointerType: "touch",
        clientX: 12,
        clientY: 34,
      });

      row.dispatchEvent(event);
      vi.advanceTimersByTime(400);
      row.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true }),
      );

      expect(
        ObsidianStubs.Menu.lastItems.map((menuItem) => menuItem.title),
      ).toEqual(["Edit tag", "Delete tag"]);
      expect(callbacks.onTagToggle).not.toHaveBeenCalled();
      vi.useRealTimers();
    });
  });

  describe("feed row context menu", () => {
    const sidebars: Sidebar[] = [];

    afterEach(() => {
      sidebars.splice(0).forEach((sidebar) => sidebar.destroy());
    });

    function createFeed(overrides: Partial<Feed> = {}): Feed {
      return {
        title: "Feed A",
        url: "https://example.com/a.xml",
        folder: "",
        items: [],
        lastUpdated: 0,
        mediaType: "article",
        ...overrides,
      };
    }

    function renderSidebar(feeds: Feed[]): void {
      settings.feeds = feeds;
      const sidebar = new Sidebar(
        app,
        container,
        plugin as unknown as RssDashboardPlugin,
        settings,
        options,
        callbacks,
      );
      sidebars.push(sidebar);
      sidebar.render();
    }

    /** Right-clicks the only rendered feed row and returns the menu titles. */
    function openFeedMenuTitles(feed: Feed): string[] {
      renderSidebar([feed]);

      const feedEl = container.querySelector(".rss-dashboard-feed");
      if (!feedEl) throw new Error("Expected the feed row");
      feedEl.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
      );

      return ObsidianStubs.Menu.lastItems.map((menuItem) => menuItem.title);
    }

    it("lists Update feed and Edit feed above Refresh details", () => {
      expect(openFeedMenuTitles(createFeed()).slice(0, 3)).toEqual([
        "Update feed",
        "Edit feed",
        "Refresh details",
      ]);
    });

    it("marks Delete feed as a warning so its title and icon turn red", () => {
      renderSidebar([createFeed()]);

      container
        .querySelector(".rss-dashboard-feed")
        ?.dispatchEvent(
          new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
        );

      const items = ObsidianStubs.Menu.lastItems;
      expect(
        items.find((menuItem) => menuItem.title === "Delete feed")?.isWarning,
      ).toBe(true);
      expect(
        items.find((menuItem) => menuItem.title === "Edit feed")?.isWarning,
      ).toBe(false);
    });

    it("offers Retry import for a feed whose background import failed", () => {
      const titles = openFeedMenuTitles(
        createFeed({
          importStatus: "failed",
          importError: "Request failed, status 500",
        }),
      );
      expect(titles).toContain("Retry import");
    });

    it("hides Retry import for feeds whose import did not fail", () => {
      expect(openFeedMenuTitles(createFeed())).not.toContain("Retry import");
      expect(
        openFeedMenuTitles(createFeed({ lastFetchError: "network down" })),
      ).not.toContain("Retry import");
    });

    it("runs a re-import from the feed context menu", () => {
      const feed = createFeed({
        importStatus: "timed_out",
        importError: "Timed out",
      });
      renderSidebar([feed]);

      container
        .querySelector(".rss-dashboard-feed")
        ?.dispatchEvent(
          new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
        );
      ObsidianStubs.Menu.lastItems
        .find((menuItem) => menuItem.title === "Retry import")
        ?.trigger();

      expect(callbacks.onRetryImport).toHaveBeenCalledWith(feed);
    });

    it("keeps Refresh details directly after Edit feed when the feed has a fetch error", () => {
      const titles = openFeedMenuTitles(
        createFeed({ lastFetchError: "network down" }),
      );
      expect(titles.indexOf("Refresh details")).toBe(
        titles.indexOf("Edit feed") + 1,
      );
    });

    it("keeps Refresh details first when the feed is part of a selection", () => {
      const feed = createFeed();
      options.selectedFeeds = [feed.url, "https://example.com/b.xml"];

      expect(openFeedMenuTitles(feed).slice(0, 2)).toEqual([
        "Refresh details",
        "Mark selection as read",
      ]);
    });

    it("keeps Refresh details first in the all-feeds menu", () => {
      renderSidebar([createFeed()]);

      container
        .querySelector(".rss-dashboard-all-feeds-button")
        ?.dispatchEvent(
          new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
        );

      expect(
        ObsidianStubs.Menu.lastItems.map((menuItem) => menuItem.title)[0],
      ).toBe("Refresh details");
    });
  });

  describe("renderFallbackFeedIcon", () => {
    let iconEl: HTMLElement;

    beforeEach(() => {
      iconEl = createDiv();
    });

    it("should add rss icon by default", () => {
      renderFallbackFeedIcon(iconEl, settings);
      expect(lucideIconId(iconEl)).toBe("rss");
      expect(iconEl.classList.contains("rss-icon-hidden")).toBe(false);
    });

    it("should hide icon if setting enabled", () => {
      settings.display.hideDefaultRssIcon = true;
      renderFallbackFeedIcon(iconEl, settings);
      expect(iconEl.classList.contains("rss-icon-hidden")).toBe(true);
    });
  });

  describe("Folder path caching", () => {
    let sidebar: Sidebar;

    beforeEach(() => {
      sidebar = new Sidebar(
        app,
        container,
        plugin as unknown as RssDashboardPlugin,
        settings,
        options,
        callbacks,
      );
      settings.folders = [
        { name: "folder1", subfolders: [] },
        { name: "folder2", subfolders: [] },
      ] as Folder[];
    });

    it("should cache folder paths after first call", () => {
      const ts = sidebar as unknown as TestSidebar;
      expect(ts.cachedFolderPaths).toBeNull();
      const paths = ts.getCachedFolderPaths();
      expect(paths).toContain("folder1");
      expect(ts.cachedFolderPaths).not.toBeNull();
    });

    it("should clear cache when clearFolderPathCache is called", () => {
      const ts = sidebar as unknown as TestSidebar;
      ts.getCachedFolderPaths();
      sidebar.clearFolderPathCache();
      expect(ts.cachedFolderPaths).toBeNull();
    });
  });

  describe("renderHeader basics", () => {
    it("should render sidebar header container", () => {
      const sidebar = new Sidebar(
        app,
        container,
        plugin as unknown as RssDashboardPlugin,
        settings,
        options,
        callbacks,
      );
      const headerSurface = createDiv();
      const ts = sidebar as unknown as TestSidebar;
      ts.renderHeader(headerSurface);

      const header = headerSurface.querySelector(
        ".rss-dashboard-sidebar-header",
      );
      expect(header).toBeDefined();
    });

    it("does not render a duplicate close button when the mobile modal provides one", () => {
      const sidebar = new Sidebar(
        app,
        container,
        plugin as unknown as RssDashboardPlugin,
        settings,
        options,
        callbacks,
      );
      const headerSurface = createDiv();
      const ts = sidebar as unknown as TestSidebar;

      ts.renderHeader(headerSurface);

      expect(
        headerSurface.querySelector(".rss-dashboard-header-close-button"),
      ).toBeNull();
    });
  });

  describe("lifecycle", () => {
    it("should disconnect resizeObserver on destroy", () => {
      const sidebar = new Sidebar(
        app,
        container,
        plugin as unknown as RssDashboardPlugin,
        settings,
        options,
        callbacks,
      );
      const mockObserver = { disconnect: vi.fn() };
      const ts = sidebar as unknown as TestSidebar;
      ts.resizeObserver = mockObserver as unknown as ResizeObserver;

      sidebar.destroy();
      expect(mockObserver.disconnect).toHaveBeenCalled();
      expect(ts.resizeObserver).toBeNull();
    });
  });

  describe("sidebar keyboard navigation", () => {
    beforeEach(() => {
      document.body.appendChild(container);
      settings.folders = [
        { name: "Folder 1", subfolders: [] },
        { name: "Folder 2", subfolders: [] },
      ] as Folder[];
      settings.feeds = [
        {
          title: "Feed 1",
          url: "https://example.com/feed-1.xml",
          folder: "Folder 1",
          items: [{ read: false }],
        } as Feed,
        {
          title: "Feed 2",
          url: "https://example.com/feed-2.xml",
          folder: "Folder 2",
          items: [{ read: false }],
        } as Feed,
      ];
    });

    it("focuses the current feed by default and scrolls it into view", () => {
      const currentFeed = settings.feeds[1];
      if (!currentFeed) throw new Error("Expected second feed fixture");
      options.currentFeed = currentFeed;
      const scrollIntoViewSpy = vi.spyOn(Element.prototype, "scrollIntoView");
      const sidebar = new Sidebar(
        app,
        container,
        plugin as unknown as RssDashboardPlugin,
        settings,
        options,
        callbacks,
      );

      sidebar.render();
      const ts = sidebar as unknown as TestSidebar;
      ts.focusSidebar();

      expect(ts.hasKeyboardFocus()).toBe(true);
      expect(ts.focusedSidebarTarget).toEqual({
        type: "feed",
        url: "https://example.com/feed-2.xml",
      });
      expect(scrollIntoViewSpy).toHaveBeenCalledWith({
        block: "nearest",
        behavior: "auto",
      });
    });

    it("moves up and down visible rows and opens the focused feed", () => {
      const sidebar = new Sidebar(
        app,
        container,
        plugin as unknown as RssDashboardPlugin,
        settings,
        options,
        callbacks,
      );

      sidebar.render();
      const ts = sidebar as unknown as TestSidebar;
      ts.focusSidebar();
      ts.moveFocusToNextItem();
      ts.moveFocusToNextItem();
      ts.openFocusedItem();

      expect(ts.focusedSidebarTarget).toEqual({
        type: "feed",
        url: "https://example.com/feed-1.xml",
      });
      expect(callbacks.onFeedClick).toHaveBeenCalledWith(settings.feeds[0]);

      ts.moveFocusToPreviousItem();
      expect(ts.focusedSidebarTarget).toEqual({
        type: "folder",
        path: "Folder 1",
      });
    });

    it("jumps between folders from both folder and feed rows", () => {
      const sidebar = new Sidebar(
        app,
        container,
        plugin as unknown as RssDashboardPlugin,
        settings,
        options,
        callbacks,
      );

      sidebar.render();
      const ts = sidebar as unknown as TestSidebar;
      ts.focusSidebar();
      ts.jumpToNextFolder();

      expect(ts.focusedSidebarTarget).toEqual({
        type: "folder",
        path: "Folder 1",
      });

      ts.moveFocusToNextItem();
      expect(ts.focusedSidebarTarget).toEqual({
        type: "feed",
        url: "https://example.com/feed-1.xml",
      });

      ts.jumpToNextFolder();
      expect(ts.focusedSidebarTarget).toEqual({
        type: "folder",
        path: "Folder 2",
      });

      ts.jumpToPreviousFolder();
      expect(ts.focusedSidebarTarget).toEqual({
        type: "folder",
        path: "Folder 1",
      });
    });
    describe("delete confirmation", () => {
      afterEach(() => {
        document.body.empty();
      });

      const openConfirms = () =>
        document.body.querySelectorAll(".rss-sidebar-confirm-modal");

      it("shows at most one delete confirmation when the delete hotkey repeats", () => {
        const sidebar = new Sidebar(
          app,
          container,
          plugin as unknown as RssDashboardPlugin,
          settings,
          options,
          callbacks,
        );

        sidebar.render();
        const ts = sidebar as unknown as TestSidebar;
        ts.focusSidebar();
        ts.moveFocusToNextItem();
        ts.moveFocusToNextItem();
        ts.deleteFocusedItem();
        // Focus moves while the first confirmation is still open.
        ts.moveFocusToNextItem();
        ts.deleteFocusedItem();

        expect(openConfirms()).toHaveLength(1);
        expect(openConfirms()[0]?.textContent).toContain("Feed 1");
      });

      it("allows a new delete confirmation once the previous one is dismissed", () => {
        const sidebar = new Sidebar(
          app,
          container,
          plugin as unknown as RssDashboardPlugin,
          settings,
          options,
          callbacks,
        );

        sidebar.render();
        const ts = sidebar as unknown as TestSidebar;
        ts.focusSidebar();
        ts.moveFocusToNextItem();
        ts.moveFocusToNextItem();
        ts.deleteFocusedItem();
        openConfirms()[0]
          ?.querySelector<HTMLButtonElement>(".rss-folder-name-modal-cancel")
          ?.click();
        expect(openConfirms()).toHaveLength(0);

        ts.deleteFocusedItem();
        openConfirms()[0]
          ?.querySelector<HTMLButtonElement>(".rss-folder-name-modal-ok")
          ?.click();

        expect(callbacks.onDeleteFeed).toHaveBeenCalledTimes(1);
        expect(callbacks.onDeleteFeed).toHaveBeenCalledWith(settings.feeds[0]);
      });
    });

    describe("keyboard actions after the sidebar loses keyboard focus", () => {
      afterEach(() => {
        document.body.empty();
      });

      // Focus a row (All feeds -> Folder 1 -> Feed 1), then hand the
      // keyboard back to the dashboard the way a click outside does.
      const renderBlurredAfter = (moves: number) => {
        const sidebar = new Sidebar(
          app,
          container,
          plugin as unknown as RssDashboardPlugin,
          settings,
          options,
          callbacks,
        );
        sidebar.render();
        const ts = sidebar as unknown as TestSidebar;
        ts.focusSidebar();
        for (let i = 0; i < moves; i++) ts.moveFocusToNextItem();
        ts.blurSidebarFocus();
        return ts;
      };

      const openModals = () =>
        document.body.querySelectorAll(
          ".rss-sidebar-confirm-modal, .rss-folder-name-modal",
        );

      it("does not open a delete confirmation for the remembered row", () => {
        renderBlurredAfter(2).deleteFocusedItem();

        expect(openModals()).toHaveLength(0);
      });

      it("does not open or rename the remembered row", () => {
        const ts = renderBlurredAfter(1);
        expect(ts.focusedSidebarTarget).toEqual({
          type: "folder",
          path: "Folder 1",
        });

        ts.openFocusedItem();
        ts.renameFocusedItem();

        expect(callbacks.onFolderClick).not.toHaveBeenCalled();
        expect(callbacks.onFeedClick).not.toHaveBeenCalled();
        expect(openModals()).toHaveLength(0);
      });

      it("does not toggle the remembered folder", () => {
        const ts = renderBlurredAfter(1);

        ts.toggleFocusedFolderCollapse();

        expect(callbacks.onToggleFolderCollapse).not.toHaveBeenCalled();
      });

      it("keeps the remembered row so focusing again resumes there", () => {
        const ts = renderBlurredAfter(2);
        expect(ts.focusedSidebarTarget).toEqual({
          type: "feed",
          url: "https://example.com/feed-1.xml",
        });

        ts.focusSidebar();
        ts.deleteFocusedItem();

        expect(openModals()).toHaveLength(1);
        expect(openModals()[0]?.textContent).toContain("Feed 1");
      });

      it("renames and toggles the focused folder while the sidebar has focus", () => {
        const sidebar = new Sidebar(
          app,
          container,
          plugin as unknown as RssDashboardPlugin,
          settings,
          options,
          callbacks,
        );
        sidebar.render();
        const ts = sidebar as unknown as TestSidebar;
        ts.focusSidebar();
        ts.moveFocusToNextItem();

        ts.toggleFocusedFolderCollapse();
        expect(callbacks.onToggleFolderCollapse).toHaveBeenCalledWith(
          "Folder 1",
        );

        ts.renameFocusedItem();
        expect(
          document.body.querySelectorAll(".rss-folder-name-modal"),
        ).toHaveLength(1);
      });
    });

    it("skips feeds inside collapsed folders when moving focus", () => {
      settings.collapsedFolders = ["Folder 1"];
      const sidebar = new Sidebar(
        app,
        container,
        plugin as unknown as RssDashboardPlugin,
        settings,
        options,
        callbacks,
      );

      sidebar.render();
      const ts = sidebar as unknown as TestSidebar;
      ts.focusSidebar();
      ts.moveFocusToNextItem();
      expect(ts.focusedSidebarTarget).toEqual({
        type: "folder",
        path: "Folder 1",
      });

      ts.moveFocusToNextItem();
      expect(ts.focusedSidebarTarget).toEqual({
        type: "folder",
        path: "Folder 2",
      });

      ts.moveFocusToPreviousItem();
      expect(ts.focusedSidebarTarget).toEqual({
        type: "folder",
        path: "Folder 1",
      });
    });
  });

  describe("refresh progress rendering", () => {
    function createFeed(overrides: Partial<Feed> = {}): Feed {
      return {
        title: "Feed A",
        url: "https://example.com/a.xml",
        folder: "",
        items: [],
        lastUpdated: 0,
        mediaType: "article",
        ...overrides,
      };
    }

    it("shows rebuilt shard guidance in the feed refresh details without a native tooltip", () => {
      const rebuiltFeed = createFeed({
        title: "Rebuilt shard",
        feedId: "feed-rebuilt",
      });
      settings.feeds = [rebuiltFeed];
      plugin.getFeedShardHealth = vi.fn().mockReturnValue("rebuilt");

      const sidebar = new Sidebar(
        app,
        container,
        plugin as unknown as RssDashboardPlugin,
        settings,
        options,
        callbacks,
      );
      sidebar.render();

      const warnings = Array.from(
        container.querySelectorAll(".rss-dashboard-feed-shard-warning-badge"),
      );
      expect(warnings).toHaveLength(1);
      expect(warnings[0]?.hasAttribute("title")).toBe(false);
      expect(document.body.textContent).toContain(
        "Feed shard file was missing or corrupted and was rebuilt. Restore the shard from the last known backup if one exists, or refresh the feed to fetch newest articles.",
      );
    });

    it("tells the user a missing shard's articles are still loaded, and keeps the plain wording for an empty feed", () => {
      const keptFeed = createFeed({
        title: "Kept articles",
        feedId: "feed-kept",
        items: [
          {
            title: "Kept",
            link: "https://example.com/kept",
            description: "",
            pubDate: "2026-01-01T00:00:00Z",
            guid: "kept",
            read: false,
            starred: false,
            tags: [],
            feedTitle: "Kept articles",
            feedUrl: "https://example.com/feed.xml",
            coverImage: "",
          },
        ],
      });
      const emptyFeed = createFeed({
        title: "Empty feed",
        feedId: "feed-empty",
      });
      settings.feeds = [keptFeed, emptyFeed];
      plugin.getFeedShardHealth = vi.fn().mockReturnValue("missing");

      const sidebar = new Sidebar(
        app,
        container,
        plugin as unknown as RssDashboardPlugin,
        settings,
        options,
        callbacks,
      );
      sidebar.render();

      // The tooltip text is drawn into the body.
      const text = document.body.textContent ?? "";
      // The next test asserts on the whole body, so leave it empty.
      document.body.empty();
      expect(text).toContain(
        "Feed shard file is missing. Your articles are still loaded. Run Settings > Storage > Repair/rebuild storage to recreate it.",
      );
      expect(text).toContain(
        "Feed shard file is missing. Please run Settings > Storage > Repair/rebuild storage and refetch the feed.",
      );
    });

    it("marks a feed whose file is too large for Obsidian Sync Standard and says why in the refresh details", () => {
      const largeFeed = createFeed({ title: "Large", feedId: "feed-large" });
      const smallFeed = createFeed({
        title: "Small",
        feedId: "feed-small",
        url: "https://example.com/small.xml",
      });
      settings.feeds = [largeFeed, smallFeed];
      plugin.getLargeShardBytes = vi.fn((feed: Feed) =>
        feed.feedId === "feed-large" ? 5.2 * 1024 * 1024 : null,
      );

      const sidebar = new Sidebar(
        app,
        container,
        plugin as unknown as RssDashboardPlugin,
        settings,
        options,
        callbacks,
      );
      sidebar.render();

      const text = document.body.textContent ?? "";
      // Later tests assert on the whole body, so leave it empty.
      const badges = container.querySelectorAll(
        ".rss-dashboard-feed-shard-warning-badge",
      );
      document.body.empty();
      expect(badges).toHaveLength(1);
      expect(text).toContain(
        "This feed's file is 5.2 MB. Obsidian Sync Standard does not sync files over 5 MB",
      );
    });

    it("leaves per-feed missing-shard warnings to the dashboard's single alert when the storage folder is hidden from sync", () => {
      settings.feeds = [
        createFeed({ title: "Missing one", feedId: "feed-1" }),
        createFeed({ title: "Missing two", feedId: "feed-2" }),
      ];
      plugin.getFeedShardHealth = vi.fn().mockReturnValue("missing");
      plugin.isShardFolderHiddenFromSync = true;

      const sidebar = new Sidebar(
        app,
        container,
        plugin as unknown as RssDashboardPlugin,
        settings,
        options,
        callbacks,
      );
      sidebar.render();

      expect(
        container.querySelectorAll(".rss-dashboard-feed-shard-warning-badge"),
      ).toHaveLength(0);
      expect(document.body.textContent).not.toContain("Repair/rebuild storage");
    });

    it("shows the all-feeds spinner and per-feed queued/processing indicators from plugin refresh state", () => {
      const processingFeed = createFeed({
        title: "Processing Feed",
        url: "https://example.com/processing.xml",
      });
      const queuedFeed = createFeed({
        title: "Queued Feed",
        url: "https://example.com/queued.xml",
      });

      settings.feeds = [processingFeed, queuedFeed];
      plugin.activeRefreshState = new Map([
        [processingFeed.url, { status: "processing", startedAt: Date.now() }],
        [queuedFeed.url, { status: "pending", startedAt: Date.now() }],
      ]);

      const sidebar = new Sidebar(
        app,
        container,
        plugin as unknown as RssDashboardPlugin,
        settings,
        options,
        callbacks,
      );
      sidebar.render();

      const allFeedsIcon = container.querySelector(
        ".rss-dashboard-all-feeds-icon",
      );
      expect(allFeedsIcon?.classList.contains("refreshing")).toBe(true);

      const feedEls = Array.from(
        container.querySelectorAll(".rss-dashboard-feed"),
      );
      const processingEl = feedEls.find(
        (el) => el.getAttribute("data-feed-url") === processingFeed.url,
      );
      const queuedEl = feedEls.find(
        (el) => el.getAttribute("data-feed-url") === queuedFeed.url,
      );

      expect(
        lucideIconId(processingEl?.querySelector(".rss-dashboard-feed-icon")),
      ).toBe("loader-2");
      expect(processingEl?.classList.contains("processing-feed")).toBe(true);
      expect(
        queuedEl?.querySelector(".rss-dashboard-feed-processing-indicator")
          ?.textContent,
      ).toContain("⏳");
    });

    it("uses plain click for global refresh and Shift+click for failed-feed retry", () => {
      settings.feeds = [
        createFeed({ lastFetchError: "network down" }),
        createFeed({
          title: "Feed B",
          url: "https://example.com/b.xml",
        }),
      ];
      const sidebar = new Sidebar(
        app,
        container,
        plugin as unknown as RssDashboardPlugin,
        settings,
        options,
        callbacks,
      );

      sidebar.render();
      const icon = container.querySelector(
        ".rss-dashboard-all-feeds-icon",
      ) as HTMLElement;
      // aria-label is the short hover tooltip; aria-labelledby still wins as
      // the accessible name, so screen readers get the full description.
      expect(icon.getAttribute("aria-label")).toBe("Refresh all feeds");
      const labelId = icon.getAttribute("aria-labelledby") ?? "";
      expect(container.querySelector(`#${labelId}`)?.textContent).toBe(
        "Refresh all feeds. Shift+click to retry failed feeds.",
      );

      icon.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      icon.dispatchEvent(
        new MouseEvent("click", { bubbles: true, shiftKey: true }),
      );

      expect(plugin.refreshFeeds).toHaveBeenCalledTimes(1);
      expect(plugin.refreshFailedFeeds).toHaveBeenCalledTimes(1);
    });

    it("exposes failed-feed retry from the all-feeds context menu", () => {
      const sidebar = new Sidebar(
        app,
        container,
        plugin as unknown as RssDashboardPlugin,
        settings,
        options,
        callbacks,
      );
      sidebar.render();

      const allFeedsButton = container.querySelector(
        ".rss-dashboard-all-feeds-button",
      ) as HTMLElement;
      allFeedsButton.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true }),
      );

      const retryItem = ObsidianStubs.Menu.lastItems.find(
        (item) => item.title === "Retry failed feeds",
      );
      expect(retryItem).toBeDefined();
      retryItem?.trigger();
      expect(plugin.refreshFailedFeeds).toHaveBeenCalledTimes(1);
    });

    describe("refresh details from the all-feeds context menu", () => {
      function openRefreshDetails(): void {
        const sidebar = new Sidebar(
          app,
          container,
          plugin as unknown as RssDashboardPlugin,
          settings,
          options,
          callbacks,
        );
        sidebar.render();
        container
          .querySelector(".rss-dashboard-all-feeds-button")
          ?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }));
        ObsidianStubs.Menu.lastItems
          .find((item) => item.title === "Refresh details")
          ?.trigger();
      }

      afterEach(() => {
        ObsidianStubs.Platform.isMobile = false;
        // Close through the host's own button first, so AccessibleModal
        // releases its focus-trap listener and MutationObserver.
        activeDocument
          .querySelectorAll<HTMLElement>(
            ".modal-container .modal-header-button",
          )
          .forEach((button) => button.click());
        activeDocument
          .querySelectorAll(".modal-container")
          .forEach((el) => el.remove());
      });

      it("opens the merged dialog on mobile, keeping the scoped layout classes", async () => {
        ObsidianStubs.Platform.isMobile = true;
        settings.feeds = [createFeed({ title: "Example feed" })];

        openRefreshDetails();

        const modal = document.querySelector<HTMLElement>(
          ".rss-dashboard-refresh-details-modal",
        );
        expect(modal?.textContent).toContain("Refresh details");
        expect(
          modal?.querySelectorAll(".rss-dashboard-refresh-details-line").length,
        ).toBeGreaterThan(0);
        // Obsidian positions and animates phone modals itself. The plugin's
        // `rss-dashboard-modal` class re-centers with a transform on top of
        // that, which pushed this modal mostly off an iPhone screen.
        expect(modal?.classList.contains("rss-dashboard-modal")).toBe(false);
      });

      it("opens the merged dialog on desktop instead of a five-second popover", () => {
        settings.feeds = [createFeed({ title: "Example feed" })];

        openRefreshDetails();

        expect(
          document.querySelector(".rss-dashboard-refresh-details-modal"),
        ).not.toBeNull();
        expect(
          document.querySelector(".rss-dashboard-refresh-details"),
        ).toBeNull();
      });

      it("lists a failing feed with its own copy action", () => {
        settings.feeds = [
          createFeed({
            title: "Broken feed",
            lastFetchError: "HTTP 500",
          }),
        ];

        openRefreshDetails();

        const modal = document.querySelector<HTMLElement>(
          ".rss-dashboard-refresh-details-modal",
        );
        expect(modal?.textContent).toContain("Broken feed");
        expect(modal?.textContent).toContain("HTTP 500");
        expect(
          modal?.querySelector(".rss-dashboard-feed-error-copy")?.textContent,
        ).toBe("Copy error");
      });
    });

    it("prefers import processing visuals over refresh visuals when both exist", () => {
      const feed = createFeed({
        title: "Imported Feed",
        url: "https://example.com/importing.xml",
      });

      settings.feeds = [feed];
      plugin.activeRefreshState = new Map([
        [feed.url, { status: "pending", startedAt: Date.now() }],
      ]);
      plugin.backgroundImportQueue = [
        {
          ...feed,
          importStatus: "processing",
        },
      ];

      const sidebar = new Sidebar(
        app,
        container,
        plugin as unknown as RssDashboardPlugin,
        settings,
        options,
        callbacks,
      );
      sidebar.render();

      const feedEl = container.querySelector(".rss-dashboard-feed");
      expect(
        lucideIconId(feedEl?.querySelector(".rss-dashboard-feed-icon")),
      ).toBe("loader-2");
      expect(
        feedEl?.querySelector(".rss-dashboard-feed-processing-indicator"),
      ).toBeNull();
    });

    it("shows a stop icon when global refresh is cancellable", () => {
      settings.feeds = [
        createFeed({ url: "https://example.com/a.xml" }),
        createFeed({ url: "https://example.com/b.xml" }),
      ];
      plugin.isGlobalRefreshCancellable = true;
      plugin.globalRefreshProgress = { completed: 1, total: 2 };

      const sidebar = new Sidebar(
        app,
        container,
        plugin as unknown as RssDashboardPlugin,
        settings,
        options,
        callbacks,
      );
      sidebar.render();

      const icon = container.querySelector(
        ".rss-dashboard-all-feeds-icon",
      ) as HTMLElement;
      expect(icon.tagName).toBe("BUTTON");
      expect(icon.getAttribute("type")).toBe("button");
      expect(icon.getAttribute("aria-label")).toBe("Stop refresh");
      expect(icon.getAttribute("aria-labelledby")).toBeTruthy();
      expect(icon.classList.contains("stop")).toBe(true);
      expect(icon.classList.contains("refreshing")).toBe(false);
    });

    it("routes icon click to cancelGlobalRefresh when cancellable", () => {
      settings.feeds = [createFeed({ url: "https://example.com/a.xml" })];
      plugin.isGlobalRefreshCancellable = true;

      const sidebar = new Sidebar(
        app,
        container,
        plugin as unknown as RssDashboardPlugin,
        settings,
        options,
        callbacks,
      );
      sidebar.render();

      const icon = container.querySelector(
        ".rss-dashboard-all-feeds-icon",
      ) as HTMLElement;
      icon.dispatchEvent(new MouseEvent("click", { bubbles: true }));

      expect(plugin.cancelGlobalRefresh).toHaveBeenCalledTimes(1);
      expect(plugin.refreshFeeds).not.toHaveBeenCalled();
    });

    it("uses a refresh tooltip when the all-feeds row is idle", () => {
      settings.feeds = [createFeed({ url: "https://example.com/a.xml" })];

      const sidebar = new Sidebar(
        app,
        container,
        plugin as unknown as RssDashboardPlugin,
        settings,
        options,
        callbacks,
      );
      sidebar.render();

      expect(
        container
          .querySelector(".rss-dashboard-all-feeds-icon")
          ?.getAttribute("aria-label"),
      ).toBe("Refresh all feeds");
    });

    it("shows progress text when global refresh is cancellable", () => {
      settings.feeds = [
        createFeed({ url: "https://example.com/a.xml" }),
        createFeed({ url: "https://example.com/b.xml" }),
        createFeed({ url: "https://example.com/c.xml" }),
      ];
      plugin.isGlobalRefreshCancellable = true;
      plugin.globalRefreshProgress = { completed: 2, total: 3 };

      const sidebar = new Sidebar(
        app,
        container,
        plugin as unknown as RssDashboardPlugin,
        settings,
        options,
        callbacks,
      );
      sidebar.render();

      const progressEl = container.querySelector(
        ".rss-dashboard-all-feeds-progress",
      );
      expect(progressEl).not.toBeNull();
      expect(progressEl?.textContent).toContain("2/3");
    });

    it("updates global refresh progress without rebuilding feed rows", () => {
      const feed = createFeed({ url: "https://example.com/a.xml" });
      settings.feeds = [feed];
      plugin.isGlobalRefreshCancellable = true;
      plugin.globalRefreshProgress = { completed: 0, total: 1 };

      const sidebar = new Sidebar(
        app,
        container,
        plugin as unknown as RssDashboardPlugin,
        settings,
        options,
        callbacks,
      );
      sidebar.render();
      const originalFeedRow = container.querySelector(
        `[data-feed-url="${feed.url}"]`,
      );

      plugin.globalRefreshProgress = { completed: 1, total: 1 };
      (sidebar as unknown as TestSidebar).refreshGlobalRefreshProgressOnly();

      expect(
        container.querySelector(".rss-dashboard-all-feeds-progress")
          ?.textContent,
      ).toBe("1/1");
      expect(container.querySelector(`[data-feed-url="${feed.url}"]`)).toBe(
        originalFeedRow,
      );
    });

    it("restores sidebar scroll before a subsequent status redraw", () => {
      const feed = createFeed({ url: "https://example.com/a.xml" });
      settings.feeds = [feed];
      vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 0);
      const empty = container.empty.bind(container);
      vi.spyOn(container, "empty").mockImplementation(() => {
        empty();
        container.scrollTop = 0;
        return container;
      });

      const sidebar = new Sidebar(
        app,
        container,
        plugin as unknown as RssDashboardPlugin,
        settings,
        options,
        callbacks,
      );
      sidebar.render();
      container.scrollTop = 180;

      sidebar.render();

      expect(container.scrollTop).toBe(180);
    });

    it("does not show stop icon when refresh is active but not cancellable", () => {
      settings.feeds = [createFeed({ url: "https://example.com/a.xml" })];
      plugin.isMultiFeedRefreshActive = true;
      plugin.isGlobalRefreshCancellable = false;

      const sidebar = new Sidebar(
        app,
        container,
        plugin as unknown as RssDashboardPlugin,
        settings,
        options,
        callbacks,
      );
      sidebar.render();

      const icon = container.querySelector(
        ".rss-dashboard-all-feeds-icon",
      ) as HTMLElement;
      expect(icon.classList.contains("refreshing")).toBe(true);
      expect(icon.classList.contains("stop")).toBe(false);
    });
  });
  // ── RED: multi-folder ctrl+click selection ────────────────────────────────
  // Tests written BEFORE implementation (TDD red phase). These will fail until
  // SidebarOptions.selectedFolders and SidebarCallbacks.onFolderMultiSelect
  // are implemented in sidebar.ts.
  describe("multi-folder ctrl+click selection", () => {
    function makeSidebarWithFolders(
      folderNames: string[],
      selectedFolders: string[] = [],
    ): Sidebar {
      // Attach to DOM so click events propagate correctly.
      document.body.appendChild(container);
      settings.folders = folderNames.map(
        (name) => ({ name, subfolders: [] }) as Folder,
      );
      settings.feeds = [];
      options.selectedFolders = selectedFolders;
      callbacks.onFolderMultiSelect = vi.fn();
      return new Sidebar(
        app,
        container,
        plugin as unknown as RssDashboardPlugin,
        settings,
        options,
        callbacks,
      );
    }

    afterEach(() => {
      // Clean up DOM between tests.
      if (container.parentElement) {
        container.parentElement.removeChild(container);
      }
      container = createDiv();
    });

    it("ctrl+click on a folder calls onFolderMultiSelect with that folder added to the selection", () => {
      const sidebar = makeSidebarWithFolders(["News", "Tech"]);
      sidebar.render();

      const folderHeader = container.querySelector(
        "[data-folder-path='News']",
      ) as HTMLElement;
      expect(folderHeader).not.toBeNull();

      // Dispatch a ctrl+click
      folderHeader.dispatchEvent(
        new MouseEvent("click", { bubbles: true, ctrlKey: true, button: 0 }),
      );

      expect(callbacks.onFolderMultiSelect).toHaveBeenCalledWith(["News"]);
      expect(callbacks.onFolderClick).not.toHaveBeenCalled();
    });

    it("ctrl+click a second folder appends it to the existing selection", () => {
      // Start with 'News' already selected
      const sidebar = makeSidebarWithFolders(["News", "Tech"], ["News"]);
      sidebar.render();

      const techHeader = container.querySelector(
        "[data-folder-path='Tech']",
      ) as HTMLElement;
      expect(techHeader).not.toBeNull();

      techHeader.dispatchEvent(
        new MouseEvent("click", { bubbles: true, ctrlKey: true, button: 0 }),
      );

      expect(callbacks.onFolderMultiSelect).toHaveBeenCalledWith([
        "News",
        "Tech",
      ]);
    });

    it("ctrl+click an already-selected folder removes it from the selection", () => {
      // Start with both folders selected
      const sidebar = makeSidebarWithFolders(
        ["News", "Tech"],
        ["News", "Tech"],
      );
      sidebar.render();

      const newsHeader = container.querySelector(
        "[data-folder-path='News']",
      ) as HTMLElement;
      newsHeader.dispatchEvent(
        new MouseEvent("click", { bubbles: true, ctrlKey: true, button: 0 }),
      );

      // After removing 'News', only 'Tech' should remain
      expect(callbacks.onFolderMultiSelect).toHaveBeenCalledWith(["Tech"]);
    });

    it("plain click on a folder calls onFolderClick (not onFolderMultiSelect)", () => {
      const sidebar = makeSidebarWithFolders(["News", "Tech"], ["News"]);
      sidebar.render();

      const techHeader = container.querySelector(
        "[data-folder-path='Tech']",
      ) as HTMLElement;
      techHeader.dispatchEvent(
        new MouseEvent("click", { bubbles: true, ctrlKey: false, button: 0 }),
      );

      expect(callbacks.onFolderMultiSelect).not.toHaveBeenCalled();
      expect(callbacks.onFolderClick).toHaveBeenCalledWith("Tech");
    });

    it("renders the multi-selected CSS class on folders in selectedFolders", () => {
      const sidebar = makeSidebarWithFolders(
        ["News", "Tech", "Science"],
        ["News", "Science"],
      );
      sidebar.render();

      const newsHeader = container.querySelector(
        "[data-folder-path='News']",
      ) as HTMLElement;
      const techHeader = container.querySelector(
        "[data-folder-path='Tech']",
      ) as HTMLElement;
      const scienceHeader = container.querySelector(
        "[data-folder-path='Science']",
      ) as HTMLElement;

      expect(newsHeader.classList.contains("multi-selected")).toBe(true);
      expect(scienceHeader.classList.contains("multi-selected")).toBe(true);
      expect(techHeader.classList.contains("multi-selected")).toBe(false);
    });

    it("does not add multi-selected class when selectedFolders is empty", () => {
      const sidebar = makeSidebarWithFolders(["News", "Tech"], []);
      sidebar.render();

      const allHeaders = Array.from(
        container.querySelectorAll(".rss-dashboard-feed-folder-header"),
      );
      expect(
        allHeaders.every((h) => !h.classList.contains("multi-selected")),
      ).toBe(true);
    });

    it("meta+click (macOS) also triggers multi-select", () => {
      const sidebar = makeSidebarWithFolders(["News"]);
      sidebar.render();

      const folderHeader = container.querySelector(
        "[data-folder-path='News']",
      ) as HTMLElement;
      folderHeader.dispatchEvent(
        new MouseEvent("click", { bubbles: true, metaKey: true, button: 0 }),
      );

      expect(callbacks.onFolderMultiSelect).toHaveBeenCalledWith(["News"]);
      expect(callbacks.onFolderClick).not.toHaveBeenCalled();
    });
  });
});
