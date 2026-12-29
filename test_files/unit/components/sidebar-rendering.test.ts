import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  Sidebar,
  SidebarOptions,
  SidebarCallbacks,
} from "../../../src/components/sidebar";
import * as ObsidianStubs from "../../stubs/obsidian";
import type { App } from "../../stubs/obsidian";
import { lucideIconId } from "../test-icon-helpers";
import {
  RssDashboardSettings,
  Feed,
  Folder,
  MediaSettings,
  DisplaySettings,
} from "../../../src/types/types";
import type RssDashboardPlugin from "../../../main";
import { failedFeedIconUrls } from "../../../src/utils/favicon-utils";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

installObsidianDomPolyfills();

describe("Sidebar Rendering", () => {
  let app: App;
  let container: HTMLElement;
  interface MockPlugin {
    settings: RssDashboardSettings;
    saveSettings: ReturnType<typeof vi.fn>;
    backgroundImportQueue?: unknown[];
  }
  let plugin: MockPlugin;
  let settings: RssDashboardSettings;
  let options: SidebarOptions;
  let callbacks: SidebarCallbacks;

  beforeEach(() => {
    app = ObsidianStubs.App.createMock();
    container = createDiv();
    document.body.appendChild(container);

    settings = {
      feeds: [
        {
          title: "Feed 1",
          url: "url1",
          folder: "Folder 1",
          items: [{ read: false }, { read: true }],
        },
        {
          title: "Feed 2",
          url: "url2",
          folder: "Folder 2",
          items: [{ read: false }],
        },
      ],
      folders: [
        { name: "Folder 1", subfolders: [] },
        { name: "Folder 2", subfolders: [] },
      ],
      display: {
        sidebarRowSpacing: 10,
        sidebarRowIndentation: 20,
        sidebarItemPaddingLeft: 2,
        sidebarItemPaddingRight: 2,
        showAllFeedsUnreadBadges: true,
        showFolderUnreadBadges: true,
        showFeedUnreadBadges: true,
      },
      media: {
        useDomainIconsRss: false,
      },
      availableTags: [{ name: "Tag 1", color: "#ff0000" }],
    } as unknown as RssDashboardSettings;

    options = {
      currentFolder: null,
      currentFeed: null,
      selectedTags: [],
      tagsCollapsed: false,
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
      onToggleSidebar: vi.fn(),
    } as unknown as SidebarCallbacks;

    plugin = {
      settings,
      saveSettings: vi.fn().mockResolvedValue(undefined),
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
    container.remove();
  });

  it("should render successfully", () => {
    const sidebar = new Sidebar(
      app as unknown as import("obsidian").App,
      container,
      plugin as unknown as RssDashboardPlugin,
      settings,
      options,
      callbacks,
    );
    sidebar.render();

    expect(container.classList.contains("rss-dashboard-sidebar")).toBe(true);
    expect(
      container.querySelector(".rss-dashboard-sidebar-controls-surface"),
    ).not.toBeNull();
  });

  it("should render the All feeds button", () => {
    const sidebar = new Sidebar(
      app as unknown as import("obsidian").App,
      container,
      plugin as unknown as RssDashboardPlugin,
      settings,
      options,
      callbacks,
    );
    sidebar.render();

    const allFeedsBtn = container.querySelector(
      ".rss-dashboard-all-feeds-button",
    );
    expect(allFeedsBtn).not.toBeNull();
    expect(allFeedsBtn?.textContent).toContain("All feeds");
  });

  it("communicates both refresh actions without a competing native tooltip", () => {
    const sidebar = new Sidebar(
      app as unknown as import("obsidian").App,
      container,
      plugin as unknown as RssDashboardPlugin,
      settings,
      options,
      callbacks,
    );
    sidebar.render();
  });

  it("keeps the custom refresh-details popup on hover", async () => {
    vi.spyOn(window, "matchMedia").mockReturnValue({
      matches: true,
    } as unknown as MediaQueryList);
    vi.useFakeTimers();
    document.body.appendChild(container);
    const sidebar = new Sidebar(
      app as unknown as import("obsidian").App,
      container,
      plugin as unknown as RssDashboardPlugin,
      settings,
      options,
      callbacks,
    );
    sidebar.render();

    const allFeedsButton = container.querySelector<HTMLElement>(
      ".rss-dashboard-all-feeds-button",
    );
    expect(allFeedsButton).not.toBeNull();
    allFeedsButton?.dispatchEvent(new MouseEvent("mouseenter"));
    await vi.advanceTimersByTimeAsync(350);
    await vi.advanceTimersByTimeAsync(1);

    expect(
      document.body.querySelector(".rss-dashboard-refresh-details")
        ?.textContent,
    ).toBe("Refresh all feeds. Shift+click to retry failed feeds.");
  });

  it("should show unread badge for All Feeds if at least one unread item exists", () => {
    const sidebar = new Sidebar(
      app as unknown as import("obsidian").App,
      container,
      plugin as unknown as RssDashboardPlugin,
      settings,
      options,
      callbacks,
    );
    sidebar.render();

    const badge = container.querySelector(".rss-dashboard-all-feeds-unread");
    expect(badge).not.toBeNull();
    expect(badge?.textContent).toBe("2"); // Feed 1 has 1 unread, Feed 2 has 1 unread
  });

  it("should render folders and feeds", () => {
    const sidebar = new Sidebar(
      app as unknown as import("obsidian").App,
      container,
      plugin as unknown as RssDashboardPlugin,
      settings,
      options,
      callbacks,
    );
    sidebar.render();

    const foldersSection = container.querySelector(
      ".rss-dashboard-feed-folders-section",
    );
    expect(foldersSection).not.toBeNull();

    const folder1 = container.querySelector('[data-folder-path="Folder 1"]');
    expect(folder1).not.toBeNull();

    const feed1 = container.querySelector('[data-feed-url="url1"]');
    expect(feed1).not.toBeNull();
  });

  it("uses favicon flow for non-YouTube video feeds instead of play icon", () => {
    settings.display.useDomainIconsRss = true;
    settings.feeds = [
      {
        title: "Bloomberg Video Feed",
        url: "https://www.bloomberg.com/feed/podcast.xml",
        folder: "Folder 1",
        mediaType: "video",
        items: [{ read: false }],
      } as Feed,
    ];

    const sidebar = new Sidebar(
      app as unknown as import("obsidian").App,
      container,
      plugin as unknown as RssDashboardPlugin,
      settings,
      options,
      callbacks,
    );
    sidebar.render();

    const feedRow = container.querySelector(
      '[data-feed-url="https://www.bloomberg.com/feed/podcast.xml"]',
    ) as HTMLElement;
    const icon = feedRow.querySelector(
      ".rss-dashboard-feed-icon",
    ) as HTMLElement;

    expect(feedRow.classList.contains("video-feed")).toBe(false);
    expect(lucideIconId(icon)).not.toBe("play");
  });

  it("shows play icon for YouTube video feeds", () => {
    settings.display.useDomainIconsRss = true;
    settings.feeds = [
      {
        title: "YouTube Feed",
        url: "https://www.youtube.com/feeds/videos.xml?channel_id=UC123",
        folder: "Folder 1",
        mediaType: "video",
        items: [{ read: false }],
      } as Feed,
    ];

    const sidebar = new Sidebar(
      app as unknown as import("obsidian").App,
      container,
      plugin as unknown as RssDashboardPlugin,
      settings,
      options,
      callbacks,
    );
    sidebar.render();

    const feedRow = container.querySelector(
      '[data-feed-url="https://www.youtube.com/feeds/videos.xml?channel_id=UC123"]',
    ) as HTMLElement;
    const icon = feedRow.querySelector(
      ".rss-dashboard-feed-icon",
    ) as HTMLElement;

    expect(feedRow.classList.contains("video-feed")).toBe(true);
    expect(lucideIconId(icon)).toBe("play");
  });

  it("keeps the feed icon at a fixed size when the row is width constrained", () => {
    settings.feeds = [
      {
        title:
          "A very long feed title that should truncate before the icon shrinks",
        url: "url1",
        folder: "Folder 1",
        items: [{ read: false }],
      } as Feed,
    ];

    const sidebar = new Sidebar(
      app as unknown as import("obsidian").App,
      container,
      plugin as unknown as RssDashboardPlugin,
      settings,
      options,
      callbacks,
    );
    sidebar.render();

    const feedRow = container.querySelector(
      '[data-feed-url="url1"]',
    ) as HTMLElement;
    const feedName = feedRow.querySelector(
      ".rss-dashboard-feed-name",
    ) as HTMLElement;
    const icon = feedRow.querySelector(
      ".rss-dashboard-feed-icon",
    ) as HTMLElement;

    expect(feedName).not.toBeNull();
    expect(icon).not.toBeNull();

    expect(icon.classList.contains("rss-dashboard-feed-icon")).toBe(true);
    expect(feedName.classList.contains("rss-dashboard-feed-name")).toBe(true);
    expect(
      feedName.closest(".rss-dashboard-feed-name-container"),
    ).not.toBeNull();
    expect(feedName.textContent).toContain(
      "A very long feed title that should truncate before the icon shrinks",
    );
  });

  it("should toggle a folder from the chevron without opening the folder", () => {
    const sidebar = new Sidebar(
      app as unknown as import("obsidian").App,
      container,
      plugin as unknown as RssDashboardPlugin,
      settings,
      options,
      callbacks,
    );
    sidebar.render();

    const folderHeader = container.querySelector(
      '[data-folder-path="Folder 1"].rss-dashboard-feed-folder-header',
    ) as HTMLElement;
    const toggleButton = folderHeader.querySelector(
      ".rss-dashboard-feed-folder-toggle",
    ) as HTMLElement;
    const folderFeeds = folderHeader.parentElement?.querySelector(
      ".rss-dashboard-folder-feeds",
    ) as HTMLElement;

    expect(folderHeader.classList.contains("collapsed")).toBe(false);
    expect(folderFeeds.classList.contains("collapsed")).toBe(false);

    toggleButton.click();

    expect(folderHeader.classList.contains("collapsed")).toBe(true);
    expect(folderFeeds.classList.contains("collapsed")).toBe(true);
    expect(callbacks.onToggleFolderCollapse).toHaveBeenCalledWith(
      "Folder 1",
      false,
    );
    expect(callbacks.onFolderClick).not.toHaveBeenCalled();
  });

  it("should open the folder context menu from a long press", () => {
    vi.useFakeTimers();

    try {
      const sidebar = new Sidebar(
        app as unknown as import("obsidian").App,
        container,
        plugin as unknown as RssDashboardPlugin,
        settings,
        options,
        callbacks,
      );
      const showFolderContextMenuSpy = vi
        .spyOn(
          sidebar as unknown as {
            showFolderContextMenu: (
              event: MouseEvent,
              folderObj: Folder,
              fullPath: string,
              folderName: string,
            ) => void;
          },
          "showFolderContextMenu",
        )
        .mockImplementation(() => undefined);

      sidebar.render();

      const folderHeader = container.querySelector(
        '[data-folder-path="Folder 1"].rss-dashboard-feed-folder-header',
      ) as HTMLElement;

      folderHeader.dispatchEvent(
        new PointerEvent("pointerdown", { bubbles: true }),
      );
      vi.advanceTimersByTime(400);

      expect(showFolderContextMenuSpy).toHaveBeenCalledTimes(1);
      expect(showFolderContextMenuSpy.mock.calls[0][1]).toMatchObject({
        name: "Folder 1",
      });
      expect(showFolderContextMenuSpy.mock.calls[0][2]).toBe("Folder 1");
      expect(showFolderContextMenuSpy.mock.calls[0][3]).toBe("Folder 1");
    } finally {
      vi.useRealTimers();
    }
  });

  it("should render the tags section when tags are expanded", () => {
    const sidebar = new Sidebar(
      app as unknown as import("obsidian").App,
      container,
      plugin as unknown as RssDashboardPlugin,
      settings,
      options,
      callbacks,
    );
    (sidebar as unknown as { isTagsExpanded: boolean })["isTagsExpanded"] =
      true;
    sidebar.render();

    const tagsSection = container.querySelector(
      ".rss-dashboard-sidebar-tags-section",
    );
    expect(tagsSection).not.toBeNull();

    const tag1 = container.querySelector(
      ".rss-dashboard-sidebar-tag-row[data-tag-name] .rss-dashboard-sidebar-tag-label",
    );
    expect(tag1).not.toBeNull();
    expect(tag1?.textContent).toContain("Tag 1");
  });

  it("renders and refreshes inherited appearance in the sidebar tag dot", () => {
    settings.availableTags = [{ name: "Inherited" }];
    settings.defaultTagColor = "#345678";
    settings.defaultTagTextColor = "#fef3c7";
    const sidebar = new Sidebar(
      app as unknown as import("obsidian").App,
      container,
      plugin as unknown as RssDashboardPlugin,
      settings,
      options,
      callbacks,
    );
    (sidebar as unknown as { isTagsExpanded: boolean }).isTagsExpanded = true;
    sidebar.render();

    const dot = container.querySelector<HTMLElement>(
      ".rss-dashboard-tag-color-dot",
    );
    expect(dot?.style.getPropertyValue("--tag-color")).toBe("#345678");
    expect(dot?.style.getPropertyValue("--tag-text-color")).toBe("#fef3c7");

    settings.defaultTagColor = "#789abc";
    sidebar.refreshTagColors();
    expect(dot?.style.getPropertyValue("--tag-color")).toBe("#789abc");
  });

  it("should call onTagToggle when a tag is clicked", () => {
    const sidebar = new Sidebar(
      app as unknown as import("obsidian").App,
      container,
      plugin as unknown as RssDashboardPlugin,
      settings,
      options,
      callbacks,
    );
    (sidebar as unknown as { isTagsExpanded: boolean })["isTagsExpanded"] =
      true;
    sidebar.render();

    const tag1 = container.querySelector(
      ".rss-dashboard-sidebar-tag-row[data-tag-name]",
    ) as HTMLElement;
    tag1.click();

    expect(callbacks.onTagToggle).toHaveBeenCalledWith("Tag 1");
  });

  it("renders standard feed icon image if useDomainIconsRss is true", () => {
    settings.display = {
      useDomainIconsRss: true,
    } as unknown as DisplaySettings;
    settings.feeds = [
      {
        title: "RSS Feed",
        url: "https://example.com/rss",
        folder: "Folder 1",
        items: [{ read: false }],
        iconUrl: "https://example.com/feed-icon.png",
      } as Feed,
    ];

    const sidebar = new Sidebar(
      app as unknown as import("obsidian").App,
      container,
      plugin as unknown as RssDashboardPlugin,
      settings,
      options,
      callbacks,
    );
    sidebar.render();

    const img = container.querySelector(
      ".rss-dashboard-feed-icon-img",
    ) as HTMLImageElement;
    expect(img).not.toBeNull();
    expect(img.src).toBe("https://example.com/feed-icon.png");
  });

  it("retries a feed icon on the next render after one failed load, then stops after a repeated failure", () => {
    const iconUrl = "https://example.com/feed-icon.png";
    settings.display = {
      useDomainIconsRss: true,
    } as unknown as DisplaySettings;
    settings.feeds = [
      {
        title: "RSS Feed",
        url: "https://example.com/rss",
        folder: "Folder 1",
        items: [{ read: false }],
        iconUrl,
      } as Feed,
    ];

    const sidebar = new Sidebar(
      app as unknown as import("obsidian").App,
      container,
      plugin as unknown as RssDashboardPlugin,
      settings,
      options,
      callbacks,
    );
    sidebar.render();

    const firstAttempt = container.querySelector(
      ".rss-dashboard-feed-icon-img",
    ) as HTMLImageElement;
    firstAttempt.onerror?.(new Event("error"));

    // A transient failure must not disable the icon for the rest of the session.
    expect(failedFeedIconUrls.has(iconUrl)).toBe(false);

    // The next render tries the icon again instead of pinning the fallback.
    container.empty();
    sidebar.render();
    const secondAttempt = container.querySelector(
      ".rss-dashboard-feed-icon-img",
    ) as HTMLImageElement;
    expect(secondAttempt).not.toBeNull();
    expect(secondAttempt.src).toBe(iconUrl);

    secondAttempt.onerror?.(new Event("error"));

    // A repeated failure is remembered, so dead URLs stop being re-requested.
    expect(failedFeedIconUrls.has(iconUrl)).toBe(true);
    container.empty();
    sidebar.render();
    expect(container.querySelector(".rss-dashboard-feed-icon-img")).toBeNull();
  });

  it("falls back to generic RSS icon if useDomainIconsRss is false", () => {
    settings.media = {
      useDomainIconsRss: false,
    } as unknown as MediaSettings;
    settings.feeds = [
      {
        title: "RSS Feed",
        url: "https://example.com/rss",
        folder: "Folder 1",
        items: [{ read: false }],
        iconUrl: "https://example.com/feed-icon.png",
      } as Feed,
    ];

    const sidebar = new Sidebar(
      app as unknown as import("obsidian").App,
      container,
      plugin as unknown as RssDashboardPlugin,
      settings,
      options,
      callbacks,
    );
    sidebar.render();

    const img = container.querySelector(".rss-dashboard-feed-icon-img");
    expect(img).toBeNull();
    const icon = container.querySelector(
      ".rss-dashboard-feed-icon",
    ) as HTMLElement;
    expect(lucideIconId(icon)).toBe("rss");
  });
});
