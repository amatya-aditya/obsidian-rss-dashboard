import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  Sidebar,
  type SidebarCallbacks,
  type SidebarOptions,
} from "../../../src/components/sidebar";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type FeedItem,
  type Folder,
  type RssDashboardSettings,
  type Tag,
} from "../../../src/types/types";
import type RssDashboardPlugin from "../../../main";
import type {
  ArticleRegexSearchEntry,
  SearchWorker,
  SearchWorkerFactory,
  SearchWorkerMessageEvent,
} from "../../../src/utils/article-regex-search-worker";
import { App } from "../../stubs/obsidian";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

installObsidianDomPolyfills();

const SEARCH_DEBOUNCE_MS = 150;
const tag = (name: string): Tag => ({ name, color: "#6699cc" });
const article = (
  name: string,
  tags: string[] = [],
  read = false,
): FeedItem => ({
  title: name,
  link: `https://example.com/articles/${encodeURIComponent(name)}`,
  description: name,
  content: name,
  pubDate: "2026-01-01",
  guid: name,
  feedTitle: "",
  feedUrl: "",
  coverImage: "",
  tags: tags.map(tag),
  read,
});
const feed = (title: string, folder: string, items: FeedItem[]): Feed => ({
  title,
  url: `https://example.com/feeds/${encodeURIComponent(title)}`,
  folder,
  items,
  lastUpdated: 0,
});
const folder = (name: string, subfolders: Folder[] = []): Folder => ({
  name,
  subfolders,
});
const searchWorkerFactory: SearchWorkerFactory = () => {
  const worker: SearchWorker = {
    onmessage: null,
    onerror: null,
    postMessage(message: unknown) {
      const payload = message as {
        entries: ArticleRegexSearchEntry[];
        pattern: string;
        flags: string;
      };
      if (payload.pattern === "timeout") return;
      try {
        const expression = new RegExp(payload.pattern, payload.flags);
        const matchedIndexes = payload.entries.flatMap((entry, index) =>
          expression.test(entry.title) ? [index] : [],
        );
        worker.onmessage?.({
          data: { matchedIndexes },
        } as SearchWorkerMessageEvent);
      } catch (error) {
        worker.onmessage?.({
          data: {
            error: error instanceof Error ? error.message : String(error),
          },
        } as SearchWorkerMessageEvent);
      }
    },
    terminate: vi.fn(),
  };
  return worker;
};

describe("Sidebar search", () => {
  let container: HTMLElement;
  let sidebar: Sidebar;
  let settings: RssDashboardSettings;
  let searchOptionsToggled: ReturnType<typeof vi.fn>;
  let saveSettings: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    // Fake timers drive the search debounce and the focus frames.
    vi.useFakeTimers();
    container = createDiv();
    document.body.appendChild(container);
    settings = {
      ...DEFAULT_SETTINGS,
      display: { ...DEFAULT_SETTINGS.display, useDomainIconsRss: false },
      media: { ...DEFAULT_SETTINGS.media },
      feeds: [
        feed("Saved feed", "", [article("First", ["Saved"])]),
        feed("Archive feed", "Saved archive", [article("Second")]),
        feed("Tagged feed", "News/Tech", [article("Third", ["Saved/later"])]),
        feed("Tech feed", "News/Tech", [article("Fourth")]),
        feed("Daily tech news", "Reading", [article("Fifth")]),
        feed("Unrelated feed", "", [article("Sixth")]),
      ],
      folders: [
        folder("Saved archive"),
        folder("News", [folder("Tech")]),
        folder("Reading"),
        folder("Empty archive"),
      ],
      collapsedFolders: ["News", "News/Tech", "Reading"],
      availableTags: ["Saved", "Saved/later", "Unsaved", "Orphan"].map(tag),
    };
    const options: SidebarOptions = {
      currentFolder: null,
      currentFeed: null,
      selectedTags: [],
      tagsCollapsed: true,
      collapsedFolders: [...settings.collapsedFolders],
      selectedFolders: [],
    };
    searchOptionsToggled = vi.fn();
    saveSettings = vi.fn().mockResolvedValue(undefined);
    const callbacks = {
      onFolderClick: vi.fn(),
      onFeedClick: vi.fn(),
      onTagToggle: vi.fn(),
      onClearTags: vi.fn(),
      onTagFilterModeChange: vi.fn(),
      onToggleTagsCollapse: vi.fn(),
      onToggleFolderCollapse: vi.fn(),
      onToggleSidebar: vi.fn(),
      onSearchOptionsToggled: searchOptionsToggled,
    } as unknown as SidebarCallbacks;
    const plugin = {
      settings,
      saveSettings,
    };
    sidebar = new Sidebar(
      App.createMock() as unknown as import("obsidian").App,
      container,
      plugin as unknown as RssDashboardPlugin,
      settings,
      options,
      callbacks,
      searchWorkerFactory,
    );
    sidebar.render();
  });

  afterEach(() => {
    sidebar.destroy();
    document.body.empty();
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const button = (label: string): HTMLElement => {
    const element = container.querySelector<HTMLElement>(
      `[aria-label="${label}"]`,
    );
    if (!element) throw new Error(`${label} button did not render`);
    return element;
  };
  const input = (): HTMLInputElement => {
    const element = container.querySelector<HTMLInputElement>(
      ".rss-dashboard-search-input",
    );
    if (!element) throw new Error("Search input did not render");
    return element;
  };
  const openSearch = (): void => {
    button("Search").click();
    vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
    vi.advanceTimersToNextFrame();
  };
  const typeQuery = (query: string): void => {
    const searchInput = input();
    searchInput.value = query;
    searchInput.dispatchEvent(new Event("input"));
    vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
  };
  const typeRegexQuery = async (query: string): Promise<void> => {
    typeQuery(query);
    await Promise.resolve();
  };
  const clearSearch = (): void => {
    const clear = container.querySelector<HTMLElement>(
      ".rss-dashboard-search-container > button.search-input-clear-button",
    );
    if (!clear) throw new Error("Search clear button did not render");
    clear.click();
  };
  const visibleFeeds = (): string[] =>
    Array.from(
      container.querySelectorAll<HTMLElement>(
        ".rss-dashboard-feed:not(.rss-dashboard-search-hidden)",
      ),
      (element) => element.dataset.feedTitle ?? "",
    ).sort();
  const allFeedTitles = (): string[] =>
    settings.feeds.map((item) => item.title).sort();

  const visibleTags = (): string[] =>
    Array.from(
      container.querySelectorAll<HTMLElement>(
        ".rss-dashboard-sidebar-tag-row[data-tag-name]:not(.rss-dashboard-search-hidden)",
      ),
      (element) =>
        element.querySelector(".rss-dashboard-sidebar-tag-label")
          ?.textContent ?? "",
    ).sort();
  const visibleFolders = (): string[] =>
    Array.from(
      container.querySelectorAll<HTMLElement>(
        ".rss-dashboard-feed-folder-header:not(.rss-dashboard-search-hidden)",
      ),
      (element) => element.dataset.folderPath ?? "",
    ).sort();
  const tagsSection = (): HTMLElement | null =>
    container.querySelector(".rss-dashboard-sidebar-tags-section");
  const emptyState = (): HTMLElement | null =>
    container.querySelector(".rss-dashboard-search-empty-state");
  const searchStatus = (): HTMLElement | null =>
    container.querySelector(".rss-dashboard-search-status");
  const folderHeader = (path: string): HTMLElement | null =>
    container.querySelector(
      `.rss-dashboard-feed-folder-header[data-folder-path="${path}"]`,
    );

  it("combines feed, folder, and tag matches for a plain query", () => {
    openSearch();
    typeQuery("Saved");

    expect(visibleTags()).toEqual(["Saved", "Saved/later"]);
    expect(visibleFolders()).toEqual(["News", "News/Tech", "Saved archive"]);
    expect(visibleFeeds()).toEqual([
      "Archive feed",
      "Saved feed",
      "Tagged feed",
    ]);
    expect(searchStatus()?.textContent).toMatch(/2\s+tags?/i);
    expect(searchStatus()?.textContent).toMatch(/1\s+folder/i);
    expect(searchStatus()?.textContent).toMatch(/3\s+feeds?/i);
    expect(emptyState()).toBeNull();
  });

  it("counts a feed reached by both its title and its tag only once", () => {
    settings.feeds = [feed("Saved feed", "", [article("First", ["Saved"])])];
    settings.folders = [];
    settings.availableTags = [tag("Saved")];
    sidebar.render();
    openSearch();
    typeQuery("Saved feed");

    expect(visibleFeeds()).toEqual(["Saved feed"]);
    expect(searchStatus()?.textContent).toMatch(/0\s+folders?/i);
    expect(searchStatus()?.textContent).toMatch(/1\s+feed\b/i);
  });

  it.each(["tag:#Sav", "tag:#sAv", "tag:Sav"])(
    "%s matches the same literal tag prefix and associated feeds",
    (query) => {
      openSearch();
      typeQuery(query);

      expect(visibleTags()).toEqual(["Saved", "Saved/later"]);
      expect(visibleFeeds()).toEqual(["Saved feed", "Tagged feed"]);
      expect(emptyState()).toBeNull();
    },
  );

  it("uses a literal tag prefix for a plain query too", () => {
    settings.feeds = [feed("Tagged feed", "", [article("Tagged", ["Saved"])])];
    settings.folders = [];
    settings.availableTags = ["Saved", "Saved/later", "Unsaved"].map(tag);
    sidebar.render();
    openSearch();
    typeQuery("Sav");

    expect(visibleTags()).toEqual(["Saved", "Saved/later"]);
    expect(visibleFeeds()).toEqual(["Tagged feed"]);
  });

  it("matches every Sidebar value independently for an unqualified regex", async () => {
    settings.feeds = [
      feed("Science", "Science", [article("Article title", ["Science"])]),
      feed("Other feed", "", [article("Unrelated title", ["Science"])]),
      feed("No match", "", [article("Another title")]),
    ];
    settings.folders = [folder("Science")];
    settings.availableTags = [tag("Science"), tag("Science weekly")];
    sidebar.render();
    openSearch();

    await typeRegexQuery("/^Science$/");

    expect(visibleTags()).toEqual(["Science"]);
    expect(visibleFolders()).toEqual(["Science"]);
    expect(new Set(visibleFeeds())).toEqual(new Set(["Other feed", "Science"]));
  });

  it("matches regex tags by full name and honors the case-insensitive flag", async () => {
    settings.feeds = [
      feed("Exact tag feed", "", [article("First", ["Science"])]),
      feed("Nested tag feed", "", [article("Second", ["Science/AI"])]),
    ];
    settings.folders = [];
    settings.availableTags = [tag("Science"), tag("Science/AI")];
    sidebar.render();
    openSearch();

    await typeRegexQuery("tag:/^science$/");
    expect(visibleTags()).toEqual([]);
    expect(visibleFeeds()).toEqual([]);

    await typeRegexQuery("tag:/^science$/i");

    expect(visibleTags()).toEqual(["Science"]);
    expect(visibleFeeds()).toEqual(["Exact tag feed"]);
  });

  it("shows invalid regex feedback without replacing the last complete results", async () => {
    openSearch();
    await typeRegexQuery("tag:/^Saved$/");
    const previousFeeds = visibleFeeds();
    const previousStatus = searchStatus()?.textContent;

    await typeRegexQuery("tag:/^Saved$/g");

    expect(visibleFeeds()).toEqual(previousFeeds);
    expect(searchStatus()?.textContent).toBe(previousStatus);
    expect(input().getAttribute("aria-invalid")).toBe("true");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "Unsupported regular expression flags",
    );
  });

  it("reports empty, malformed, and over-limit regex patterns accessibly", async () => {
    openSearch();
    await typeRegexQuery("tag:/^Saved$/");
    const previousFeeds = visibleFeeds();

    for (const query of ["//", "/[/", `/${"a".repeat(257)}/`]) {
      await typeRegexQuery(query);

      expect(visibleFeeds(), `results after ${query}`).toEqual(previousFeeds);
      expect(input().getAttribute("aria-invalid")).toBe("true");
      expect(container.querySelector('[role="alert"]')?.textContent).not.toBe(
        "",
      );
    }
  });

  it("shows a timeout beside search while keeping the last complete results", async () => {
    openSearch();
    await typeRegexQuery("tag:/^Saved$/");
    const previousFeeds = visibleFeeds();
    const previousStatus = searchStatus()?.textContent;

    typeQuery("tag:/timeout/");
    vi.advanceTimersByTime(250);
    await Promise.resolve();

    expect(visibleFeeds()).toEqual(previousFeeds);
    expect(searchStatus()?.textContent).toBe(previousStatus);
    expect(input().getAttribute("aria-invalid")).toBe("true");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "search timed out",
    );
  });

  it("cancels a pending regex when the user enters a newer query", async () => {
    openSearch();
    await typeRegexQuery("tag:/^Saved$/");
    typeQuery("tag:/timeout/");

    await typeRegexQuery("tag:/^Unsaved$/");

    expect(visibleTags()).toEqual(["Unsaved"]);
    expect(visibleFeeds()).toEqual([]);
    expect(input().hasAttribute("aria-invalid")).toBe(false);
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("");
  });

  it.each(["ave", "tag:#ave"])(
    "%s is a true miss for an existing Saved tag",
    (query) => {
      settings.feeds = [feed("Tagged feed", "Reading", [article("Tagged")])];
      settings.folders = [folder("Reading")];
      settings.availableTags = [tag("Saved")];
      sidebar.render();
      openSearch();
      typeQuery(query);

      expect(visibleTags()).toEqual([]);
      expect(visibleFeeds()).toEqual([]);
      expect(emptyState()?.textContent).toContain("No matches found.");
      expect(searchStatus()?.textContent).toContain("No matches found.");
    },
  );

  it.each(["Sa", "", "   ", "feed:", "tag:#", "tag:"])(
    "leaves the default sidebar and announces nothing for %s",
    (query) => {
      openSearch();
      typeQuery(query);

      expect(visibleFeeds()).toEqual(allFeedTitles());
      expect(visibleFolders()).toEqual([
        "Empty archive",
        "News",
        "News/Tech",
        "Reading",
        "Saved archive",
      ]);
      expect(tagsSection()).toBeNull();
      expect(emptyState()).toBeNull();
      expect(searchStatus()?.textContent).toBe("");
      expect(folderHeader("News")?.classList.contains("collapsed")).toBe(true);
    },
  );

  it.each(["tag:#S", "feed:U", "folder:N"])(
    "applies the one-character qualified search %s",
    (query) => {
      openSearch();
      typeQuery(query);

      expect(emptyState()).toBeNull();
      expect(searchStatus()?.textContent).not.toBe("");

      if (query === "tag:#S") {
        expect(visibleTags()).toEqual(["Saved", "Saved/later"]);
        expect(visibleFeeds()).toEqual(["Saved feed", "Tagged feed"]);
      } else if (query === "feed:U") {
        expect(visibleFeeds()).toEqual(["Unrelated feed"]);
      } else {
        expect(visibleFolders()).toEqual(["News", "News/Tech", "Reading"]);
        expect(visibleFeeds()).toEqual([
          "Daily tech news",
          "Tagged feed",
          "Tech feed",
        ]);
      }
    },
  );

  it.each(["feed:Tech", "feeds:Tech"])(
    "%s shows a feed found through its folder path and its ancestors",
    (query) => {
      openSearch();
      typeQuery(query);

      expect(visibleFeeds()).toEqual([
        "Daily tech news",
        "Tagged feed",
        "Tech feed",
      ]);
      expect(visibleFolders()).toEqual(["News", "News/Tech", "Reading"]);
      expect(folderHeader("News")?.classList.contains("collapsed")).toBe(false);
      expect(folderHeader("News/Tech")?.classList.contains("collapsed")).toBe(
        false,
      );
    },
  );

  it("shows an empty matching folder without reporting a miss", () => {
    openSearch();
    typeQuery("folder:Empty");

    expect(visibleFolders()).toEqual(["Empty archive"]);
    expect(visibleFeeds()).toEqual([]);
    expect(emptyState()).toBeNull();
    expect(searchStatus()?.textContent).toMatch(/1\s+folder/i);
  });

  it("reveals eligible feeds under a collapsed matching folder", () => {
    openSearch();
    typeQuery("folder:News");

    expect(visibleFolders()).toEqual(["News", "News/Tech"]);
    expect(visibleFeeds()).toEqual(["Tagged feed", "Tech feed"]);
    expect(folderHeader("News")?.classList.contains("collapsed")).toBe(false);
    expect(folderHeader("News/Tech")?.classList.contains("collapsed")).toBe(
      false,
    );
    expect(settings.collapsedFolders).toEqual(["News", "News/Tech", "Reading"]);
  });

  it("requires every word in a plain query", () => {
    openSearch();
    typeQuery("daily news");
    expect(visibleFeeds()).toEqual(["Daily tech news"]);

    typeQuery("daily cooking");
    expect(visibleFeeds()).toEqual([]);
    expect(emptyState()).not.toBeNull();
  });

  it.each(["title:Tech", "#Saved"])(
    "treats the unknown prefix or bare hash in %s as plain text",
    (query) => {
      openSearch();
      typeQuery(query);

      expect(visibleFeeds()).toEqual([]);
      expect(visibleTags()).toEqual([]);
      expect(emptyState()?.textContent).toContain("No matches found.");
    },
  );

  it("shows a matching tag row that has no articles", () => {
    settings.availableTags = ["Orphan"].map(tag);
    settings.feeds = [];
    settings.folders = [];
    sidebar.render();
    openSearch();
    typeQuery("Orph");

    expect(visibleTags()).toEqual(["Orphan"]);
    expect(visibleFeeds()).toEqual([]);
    expect(emptyState()).toBeNull();
    expect(searchStatus()?.textContent).toMatch(/1\s+tag/i);
  });

  it("shows a feed with a matching article tag that has no catalog row", () => {
    settings.availableTags = [];
    settings.feeds = [feed("Ghost feed", "", [article("Ghost", ["Ghost"])])];
    settings.folders = [];
    sidebar.render();
    openSearch();
    typeQuery("Ghost");

    expect(visibleTags()).toEqual([]);
    expect(visibleFeeds()).toEqual(["Ghost feed"]);
    expect(emptyState()).toBeNull();
    expect(searchStatus()?.textContent).toMatch(/1\s+feed\b/i);
  });

  it("does not match article titles or bodies", () => {
    settings.feeds = [feed("Tech feed", "Reading", [article("Saved story")])];
    settings.folders = [folder("Reading")];
    settings.availableTags = [];
    sidebar.render();
    openSearch();
    typeQuery("Saved");

    expect(visibleFeeds()).toEqual([]);
    expect(emptyState()?.textContent).toContain("No matches found.");
  });

  it("reports matching feeds hidden by the unread preference separately", () => {
    settings.display.hideEmptyFeeds = true;
    settings.feeds = [
      feed("Visible news", "", [article("Unread article")]),
      feed("Hidden news", "", [article("Read article", [], true)]),
    ];
    settings.folders = [];
    settings.availableTags = [];
    sidebar.render();
    openSearch();
    typeQuery("news");

    expect(visibleFeeds()).toEqual(["Visible news"]);
    expect(searchStatus()?.textContent).toMatch(/1\s+feed\s+shown/i);
    expect(searchStatus()?.textContent).toMatch(
      /1\s+matching\s+feed\s+is\s+hidden/i,
    );
    expect(emptyState()).toBeNull();
  });

  it("explains when every matching feed is hidden by the unread preference", () => {
    settings.display.hideEmptyFeeds = true;
    settings.feeds = [
      feed("Hidden news", "", [article("Read article", [], true)]),
      feed("Hidden stories", "", [article("Another read article", [], true)]),
    ];
    settings.folders = [];
    settings.availableTags = [];
    sidebar.render();
    openSearch();
    typeQuery("Hidden");

    expect(visibleFeeds()).toEqual([]);
    const message = emptyState()?.textContent ?? "";
    expect(message).toContain("0 shown");
    expect(message).toMatch(/2 matching feeds are hidden/i);
    expect(message).not.toContain("No matches found.");
    expect(searchStatus()?.textContent).toMatch(/2 matching feeds are hidden/i);
    expect(searchStatus()?.textContent).not.toContain("No matches found.");
  });

  it("shows and announces the true-miss message", () => {
    openSearch();
    typeQuery("nothing-matches-this");

    expect(visibleFeeds()).toEqual([]);
    expect(emptyState()?.textContent).toContain("No matches found.");
    expect(searchStatus()?.textContent).toContain("No matches found.");
  });

  it("announces the settled result once without stealing focus", async () => {
    openSearch();
    const status = searchStatus();
    if (!status) throw new Error("Status region did not render");
    const announcements: string[] = [];
    const observer = new MutationObserver(() => {
      announcements.push(status.textContent ?? "");
    });
    observer.observe(status, {
      childList: true,
      characterData: true,
      subtree: true,
    });

    const searchInput = input();
    for (const query of ["S", "Sa", "Sav"]) {
      searchInput.value = query;
      searchInput.dispatchEvent(new Event("input"));
      vi.advanceTimersByTime(50);
    }
    vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
    await Promise.resolve();
    observer.disconnect();

    expect(announcements).toHaveLength(1);
    expect(announcements[0]).toMatch(/2\s+tags?/i);
    expect(document.activeElement).toBe(searchInput);
  });

  it("restores collapsed folders and Tags when a query drops below the minimum", () => {
    openSearch();
    typeQuery("tag:Sav");
    expect(tagsSection()).not.toBeNull();
    expect(folderHeader("News")?.classList.contains("collapsed")).toBe(false);

    typeQuery("Sa");

    expect(tagsSection()).toBeNull();
    expect(visibleFeeds()).toEqual(allFeedTitles());
    expect(folderHeader("News")?.classList.contains("collapsed")).toBe(true);
    expect(folderHeader("News/Tech")?.classList.contains("collapsed")).toBe(
      true,
    );
    expect(emptyState()).toBeNull();
    expect(searchStatus()?.textContent).toBe("");
  });

  it("restores Sidebar state when an unqualified regex drops below its minimum", async () => {
    openSearch();
    await typeRegexQuery("/Saved/");
    expect(visibleFeeds()).not.toEqual(allFeedTitles());
    expect(tagsSection()).not.toBeNull();
    expect(folderHeader("News")?.classList.contains("collapsed")).toBe(false);

    await typeRegexQuery("/Sa/");

    expect(visibleFeeds()).toEqual(allFeedTitles());
    expect(tagsSection()).toBeNull();
    expect(folderHeader("News")?.classList.contains("collapsed")).toBe(true);
    expect(folderHeader("News/Tech")?.classList.contains("collapsed")).toBe(
      true,
    );
    expect(emptyState()).toBeNull();
    expect(searchStatus()?.textContent).toBe("");
    expect(input().hasAttribute("aria-invalid")).toBe(false);
  });

  it("hides an initially open Tags section during a query without tag matches", () => {
    button("Tags").click();
    openSearch();
    typeQuery("feed:Tech");
    expect(tagsSection()).toBeNull();

    clearSearch();
    expect(tagsSection()).not.toBeNull();
    expect(visibleTags()).toEqual(
      settings.availableTags.map((item) => item.name).sort(),
    );
  });

  it("restores an initially collapsed Tags section after clearing a plain tag match", () => {
    openSearch();
    typeQuery("Saved");
    expect(tagsSection()).not.toBeNull();

    clearSearch();

    expect(tagsSection()).toBeNull();
    expect(input().value).toBe("");
    expect(visibleFeeds()).toEqual(allFeedTitles());
  });

  it("restores Sidebar state when clearing a regex tag match", async () => {
    openSearch();
    await typeRegexQuery("tag:/^Saved$/");
    expect(visibleTags()).toEqual(["Saved"]);
    expect(visibleFeeds()).toEqual(["Saved feed"]);

    clearSearch();

    expect(input().value).toBe("");
    expect(input().hasAttribute("aria-invalid")).toBe(false);
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("");
    expect(tagsSection()).toBeNull();
    expect(visibleFeeds()).toEqual(allFeedTitles());
    expect(searchStatus()?.textContent).toBe("");
  });

  it("restores fold state when search closes and reapplies retained text when it reopens", () => {
    openSearch();
    typeQuery("tag:Sav");
    expect(folderHeader("News")?.classList.contains("collapsed")).toBe(false);

    button("Search").click();
    expect(tagsSection()).toBeNull();
    expect(folderHeader("News")?.classList.contains("collapsed")).toBe(true);
    expect(visibleFeeds()).toEqual(allFeedTitles());

    openSearch();
    expect(input().value).toBe("tag:Sav");
    expect(visibleTags()).toEqual(["Saved", "Saved/later"]);
    expect(visibleFeeds()).toEqual(["Saved feed", "Tagged feed"]);
  });

  it("restores and reapplies a regex query when search closes and reopens", async () => {
    openSearch();
    await typeRegexQuery("tag:/^Saved$/");
    expect(visibleTags()).toEqual(["Saved"]);
    expect(visibleFeeds()).toEqual(["Saved feed"]);

    button("Search").click();

    expect(container.querySelector(".rss-dashboard-search-input")).toBeNull();
    expect(tagsSection()).toBeNull();
    expect(visibleFeeds()).toEqual(allFeedTitles());
    expect(folderHeader("News")?.classList.contains("collapsed")).toBe(true);

    openSearch();
    await Promise.resolve();

    expect(input().value).toBe("tag:/^Saved$/");
    expect(visibleTags()).toEqual(["Saved"]);
    expect(visibleFeeds()).toEqual(["Saved feed"]);
    expect(input().hasAttribute("aria-invalid")).toBe(false);
  });

  it("keeps focus and the caret in the search input as results update", () => {
    openSearch();
    const searchInput = input();
    searchInput.focus();
    searchInput.value = "Sav";
    searchInput.setSelectionRange(3, 3);
    searchInput.dispatchEvent(new Event("input"));
    vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);

    expect(input()).toBe(searchInput);
    expect(document.activeElement).toBe(searchInput);
    expect(searchInput.selectionStart).toBe(3);
    expect(searchStatus()?.textContent).not.toBe("");
  });

  it("leaves focus on a row that survives the filter", () => {
    openSearch();
    const row = container.querySelector<HTMLElement>(
      '.rss-dashboard-feed[data-feed-title="Tech feed"]',
    );
    if (!row) throw new Error("Tech feed row did not render");
    row.focus();
    typeQuery("Tech");

    expect(document.activeElement).toBe(row);
  });

  it("returns focus to the input when clearing re-collapses the focused row", () => {
    openSearch();
    typeQuery("folder:News");
    const row = container.querySelector<HTMLElement>(
      '.rss-dashboard-feed[data-feed-title="Tech feed"]',
    );
    if (!row) throw new Error("Tech feed row did not render");
    row.focus();

    clearSearch();

    expect(visibleFeeds()).toEqual(allFeedTitles());
    expect(document.activeElement).toBe(input());
  });

  it("returns focus to the input when filtering hides the focused row", () => {
    const row = container.querySelector<HTMLElement>(
      '.rss-dashboard-feed[data-feed-title="Tech feed"]',
    );
    if (!row) throw new Error("Tech feed row did not render");
    openSearch();
    row.focus();
    typeQuery("zzzz");

    expect(document.activeElement).toBe(input());
  });

  it("returns focus to the input when filtering removes the focused tag row", () => {
    button("Tags").click();
    openSearch();
    const tagRow = container.querySelector<HTMLElement>(
      '.rss-dashboard-sidebar-tag-row[data-tag-name="Saved"]',
    );
    if (!tagRow) throw new Error("Saved tag row did not render");
    tagRow.focus();
    typeQuery("feed:Tech");

    expect(tagsSection()).toBeNull();
    expect(document.activeElement).toBe(input());
  });

  it.each(["tag", "feed", "folder"])(
    "applies a one-character %s: scope",
    (scope) => {
      settings.feeds = [
        feed("AI weekly", "AI", [article("Models", ["AI"])]),
        feed("Other feed", "", [article("Nothing")]),
      ];
      settings.folders = [folder("AI")];
      settings.availableTags = [tag("AI")];
      settings.collapsedFolders = ["AI"];
      sidebar.clearFolderPathCache();
      sidebar.render();
      openSearch();

      if (scope === "tag") {
        typeQuery("tag:#AI");
        expect(visibleTags()).toEqual(["AI"]);
        expect(visibleFeeds()).toEqual(["AI weekly"]);
      } else if (scope === "feed") {
        typeQuery("feed:A");
        expect(visibleTags()).toEqual([]);
        expect(visibleFeeds()).toEqual(["AI weekly"]);
      } else {
        typeQuery("folder:AI");
        expect(visibleFeeds()).toEqual(["AI weekly"]);
        expect(visibleFolders()).toEqual(["AI"]);
        expect(folderHeader("AI")?.classList.contains("collapsed")).toBe(false);
      }
      expect(emptyState()).toBeNull();
      expect(searchStatus()?.textContent).not.toBe("");
    },
  );

  it("keeps an initially open Tags section open when filtering stops", () => {
    button("Tags").click();
    openSearch();
    typeQuery("feed:Tech");
    expect(tagsSection()).toBeNull();

    typeQuery("Sa");

    expect(tagsSection()).not.toBeNull();
    expect(visibleTags()).toEqual(
      settings.availableTags.map((item) => item.name).sort(),
    );
    expect(button("Tags").getAttribute("aria-pressed")).toBe("true");
  });

  it("restores an initially open Tags section when search closes", () => {
    button("Tags").click();
    openSearch();
    typeQuery("feed:Tech");
    expect(tagsSection()).toBeNull();

    button("Search").click();

    expect(tagsSection()).not.toBeNull();
    expect(button("Tags").getAttribute("aria-pressed")).toBe("true");
  });

  describe("Search settings (#2090)", () => {
    const HINT =
      "Search by name or /regular expression/; try feed:news, folder:tech, url:.co.uk, or tag:/^science$/i.";
    const toggle = (): HTMLElement => button("Search settings");
    const options = (): string[] =>
      Array.from(
        container.querySelectorAll<HTMLElement>(
          ".rss-dashboard-sidebar-search-options > div",
        ),
        (line) => line.textContent ?? "",
      );
    const draft = (query: string): void => {
      input().value = query;
      input().dispatchEvent(new Event("input"));
    };
    const openWithOptions = (): void => {
      settings.display.showSearchOptions = true;
      openSearch();
    };
    const describedByIds = (): string[] =>
      (input().getAttribute("aria-describedby") ?? "").split(" ");

    it("offers a closed Search settings toggle and no Explain search", () => {
      openSearch();
      typeQuery("Saved");

      expect(toggle().getAttribute("aria-expanded")).toBe("false");
      expect(options()).toEqual([]);
      expect(container.textContent).not.toContain("Explain search");
      expect(container.textContent).not.toContain(HINT);
      expect(describedByIds()).toHaveLength(1);
      expect(
        document
          .getElementById(describedByIds()[0] ?? "")
          ?.getAttribute("role"),
      ).toBe("alert");
    });

    it("opens in place, saves the choice, and tells the dashboard", () => {
      openSearch();
      typeQuery("Saved");
      const field = input();
      toggle().focus();
      toggle().click();

      expect(toggle().getAttribute("aria-expanded")).toBe("true");
      expect(document.activeElement).toBe(toggle());
      expect(input()).toBe(field);
      expect(field.value).toBe("Saved");
      expect(settings.display.showSearchOptions).toBe(true);
      expect(saveSettings).toHaveBeenCalledOnce();
      expect(searchOptionsToggled).toHaveBeenCalledOnce();
      // The counts of the search already applied show straight away.
      expect(options()[1]).toMatch(/^\d+ feeds?, 1 folder, 2 tags$/);

      toggle().click();
      expect(options()).toEqual([]);
      expect(settings.display.showSearchOptions).toBe(false);
    });

    it("describes the field with the hint until there is a query", () => {
      openWithOptions();
      expect(options()).toEqual([HINT]);
      expect(describedByIds()).toHaveLength(2);
      expect(
        document.getElementById(describedByIds()[0] ?? "")?.textContent,
      ).toBe(HINT);

      typeQuery("Saved");
      expect(options()).not.toContain(HINT);
      clearSearch();
      expect(options()).toEqual([HINT]);
    });

    it("updates the breakdown before filtering and the counts after it", () => {
      openWithOptions();
      const before = visibleFeeds();
      draft("feed:daily reading");

      expect(options()[0]).toBe("Searches feeds only.");
      expect(options()).toHaveLength(2);
      expect(visibleFeeds()).toEqual(before);

      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      expect(visibleFeeds()).toEqual(["Daily tech news"]);
      expect(options()[2]).toBe("1 feed, 0 folders, 0 tags");
    });

    it("counts a regex's matches as the list shows them", async () => {
      openWithOptions();
      await typeRegexQuery("tag:/^saved$/i");

      expect(visibleTags()).toEqual(["Saved"]);
      expect(options()).toEqual([
        "Searches tags only.",
        "Regex: pattern ^saved$, flags i (ignores case).",
        `${visibleFeeds().length} feed, 0 folders, 1 tag`,
      ]);
    });

    it("says how much more to type instead of counting", () => {
      openWithOptions();
      typeQuery("Saved");
      draft("Sa");
      expect(options()[1]).toBe("Type at least 3 characters to search");
      draft("feed:");
      expect(options()).toEqual([
        "Searches feeds only.",
        "Type at least 1 character to search",
      ]);
    });

    it("counts feeds the unread setting hides separately", () => {
      for (const item of settings.feeds[0]?.items ?? []) item.read = true;
      settings.display.hideEmptyFeeds = true;
      sidebar.render();
      openWithOptions();
      typeQuery("feed:saved");

      expect(options()[2]).toBe(
        "1 feed, 0 folders, 0 tags; 1 more feed hidden",
      );
    });

    it("reports a true miss as zero counts", () => {
      openWithOptions();
      typeQuery("zzz");
      expect(options()[1]).toBe("0 feeds, 0 folders, 0 tags");
    });

    it.each(["tag:/[/", "tag:/a/g"])(
      "leaves the error of %s to the error line",
      async (query) => {
        openWithOptions();
        await typeRegexQuery("tag:/^Saved$/");
        await typeRegexQuery(query);

        expect(options()).toEqual(["Searches tags only."]);
        expect(container.querySelector('[role="alert"]')?.textContent).not.toBe(
          "",
        );
      },
    );

    it("drops the pattern and counts when a regex times out, until the next edit", async () => {
      openWithOptions();
      await typeRegexQuery("tag:/^Saved$/");
      typeQuery("tag:/timeout/");
      vi.advanceTimersByTime(250);
      await Promise.resolve();
      expect(options()).toEqual(["Searches tags only."]);

      draft("tag:/timeouts/");
      expect(options()).toEqual([
        "Searches tags only.",
        "Regex: pattern timeouts, no flags (case-sensitive).",
      ]);
    });

    const errorText = (): string =>
      container.querySelector('[role="alert"]')?.textContent ?? "";

    it("clears an old error as soon as the pattern is valid again", async () => {
      openWithOptions();
      await typeRegexQuery("tag:/[/");
      expect(errorText()).not.toBe("");

      // Still broken: the error stays put instead of flickering per keystroke.
      draft("tag:/[a/");
      expect(errorText()).not.toBe("");

      draft("tag:/[a]/");
      expect(errorText()).toBe("");
      expect(input().hasAttribute("aria-invalid")).toBe(false);
      expect(options()).toEqual([
        "Searches tags only.",
        "Regex: pattern [a], no flags (case-sensitive).",
      ]);
    });

    it("shows the pattern again when a re-render clears a timeout error", async () => {
      openWithOptions();
      typeQuery("tag:/timeout/");
      vi.advanceTimersByTime(250);
      await Promise.resolve();
      expect(options()).toEqual(["Searches tags only."]);

      sidebar.render();

      expect(errorText()).toBe("");
      expect(options()).toEqual([
        "Searches tags only.",
        "Regex: pattern timeout, no flags (case-sensitive).",
      ]);
    });

    it("opens onto the scope alone while an error shows", async () => {
      openSearch();
      typeQuery("tag:/timeout/");
      vi.advanceTimersByTime(250);
      await Promise.resolve();
      const error = errorText();
      expect(error).toContain("timed out");

      toggle().click();

      expect(options()).toEqual(["Searches tags only."]);
      expect(errorText()).toBe(error);
    });

    it("restores the options and counts when search closes and reopens", () => {
      openWithOptions();
      typeQuery("Saved");
      const shown = options();
      expect(shown).toHaveLength(2);

      button("Search").click();
      expect(options()).toEqual([]);
      openSearch();

      expect(input().value).toBe("Saved");
      expect(options()).toEqual(shown);
    });

    it("follows a change made by the Dashboard toggle without saving again", () => {
      openSearch();
      typeQuery("Saved");
      input().focus();
      settings.display.showSearchOptions = true;
      sidebar.syncSearchOptions();

      expect(toggle().getAttribute("aria-expanded")).toBe("true");
      expect(options()).toHaveLength(2);
      expect(document.activeElement).toBe(input());
      expect(input().value).toBe("Saved");
      expect(saveSettings).not.toHaveBeenCalled();
      expect(searchOptionsToggled).not.toHaveBeenCalled();
    });

    it("keeps the options and counts across a re-render", () => {
      openWithOptions();
      typeQuery("Saved");
      const shown = options();
      sidebar.render();
      expect(options()).toEqual(shown);
    });
  });
});
