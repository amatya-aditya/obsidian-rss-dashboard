import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Platform } from "obsidian";
import {
  getLastClosedMainReaderArticle,
  ReaderView,
} from "../../../src/views/reader-view";
import { DEFAULT_SETTINGS } from "../../../src/types/types";
import type { RssDashboardSettings } from "../../../src/types/types";
import { setCssProps } from "../../../src/utils/platform-utils";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import { swipeOn } from "../test-swipe-helpers";

const flush = () => new Promise((resolve) => window.setTimeout(resolve, 0));

describe("ReaderView swipe back to the dashboard", () => {
  const dashboardLeaf = { view: { containerEl: createDiv() } };
  const otherDashboardLeaf = { view: { containerEl: createDiv() } };
  const leftSplit = {};
  const rightSplit = {};
  let root: object | null;
  let settings: RssDashboardSettings;
  let workspace: {
    getLeavesOfType: ReturnType<typeof vi.fn>;
    setActiveLeaf: ReturnType<typeof vi.fn>;
    revealLeaf: ReturnType<typeof vi.fn>;
    leftSplit: object;
    rightSplit: object;
  };
  let leaf: { app: unknown; detach: ReturnType<typeof vi.fn> };
  let view: ReaderView;
  let readerLeafRoot: HTMLElement;

  async function openView(enabled = true): Promise<void> {
    settings = structuredClone(DEFAULT_SETTINGS);
    settings.display.swipeBetweenPanels = enabled;
    view = new ReaderView(
      leaf as never,
      settings,
      { saveArticle: vi.fn() } as never,
      vi.fn(),
      vi.fn(),
    );
    // The stub ItemView has no contentEl; the real one provides it.
    const contentEl = createDiv();
    (view as unknown as { contentEl: HTMLElement }).contentEl = contentEl;
    readerLeafRoot = createDiv({ cls: "workspace-leaf" });
    view.containerEl.appendChild(contentEl);
    readerLeafRoot.appendChild(view.containerEl);
    document.body.appendChild(readerLeafRoot);
    await view.onOpen();
  }

  beforeEach(async () => {
    installObsidianDomPolyfills();
    Platform.isMobile = true;
    vi.stubGlobal("innerWidth", 600);
    root = {};
    workspace = {
      getLeavesOfType: vi.fn((type: string) =>
        type === "rss-dashboard-view"
          ? [otherDashboardLeaf, dashboardLeaf]
          : [],
      ),
      setActiveLeaf: vi.fn(),
      revealLeaf: vi.fn(async () => {}),
      leftSplit,
      rightSplit,
    };
    leaf = {
      app: { workspace, vault: {} },
      detach: vi.fn(),
      // Read lazily so a test can move the leaf into a sidebar.
      getRoot: () => root,
    } as never;
    await openView();
  });

  afterEach(() => {
    Platform.isMobile = false;
    document.body.empty();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("stays open after a swipe back or Back while a podcast plays", async () => {
    vi.spyOn(view, "isPodcastPlaying").mockReturnValue(true);
    view.setReturnLeaf(dashboardLeaf as never);

    swipeOn(view.containerEl, 120);
    await flush();
    readerLeafRoot.dispatchEvent(new Event("animationend", { bubbles: true }));
    expect(workspace.revealLeaf).toHaveBeenCalledWith(dashboardLeaf);
    expect(readerLeafRoot.className).toBe("workspace-leaf");

    await view["navigateBackToDashboard"]();
    expect(workspace.revealLeaf).toHaveBeenCalledTimes(2);
    expect(leaf.detach).not.toHaveBeenCalled();

    // Without a dashboard to go to, Back closes the tab as it always did.
    workspace.getLeavesOfType.mockReturnValue([]);
    await view["navigateBackToDashboard"]();
    expect(leaf.detach).toHaveBeenCalledOnce();
  });

  it("returns to the dashboard and closes the reader after the animation", async () => {
    view.setReturnLeaf(dashboardLeaf as never);
    const item = {
      title: "Article",
      link: "",
      description: "",
      pubDate: "2026-11-16T00:00:00.000Z",
      guid: "swipe-closed-article",
      feedTitle: "Feed",
      feedUrl: "https://example.com/feed.xml",
      coverImage: "",
      content: "Article body",
    };
    await view.displayItem(item);
    leaf.detach = vi.fn(() => {
      void view.onClose();
    });

    swipeOn(view.containerEl, 120);
    expect(readerLeafRoot.classList.contains("rss-reader-return-overlay")).toBe(
      true,
    );
    await flush();

    expect(workspace.revealLeaf).toHaveBeenCalledWith(dashboardLeaf);
    expect(workspace.setActiveLeaf).toHaveBeenCalledWith(dashboardLeaf, {
      focus: true,
    });
    expect(leaf.detach).not.toHaveBeenCalled();
    expect(readerLeafRoot.classList.contains("rss-reader-returning")).toBe(
      true,
    );

    readerLeafRoot.dispatchEvent(new Event("animationend", { bubbles: true }));

    expect(readerLeafRoot.classList.contains("rss-reader-return-overlay")).toBe(
      false,
    );
    expect(readerLeafRoot.classList.contains("rss-reader-returning")).toBe(
      false,
    );
    expect(leaf.detach).toHaveBeenCalledTimes(1);
    await flush();
    expect(getLastClosedMainReaderArticle(leaf.app as never)).toBe(item);
  });

  it("remembers a closed main-reader article for dashboard swipe-left", async () => {
    const item = {
      title: "Article",
      link: "",
      description: "",
      pubDate: "2026-11-16T00:00:00.000Z",
      guid: "article-guid",
      feedTitle: "Feed",
      feedUrl: "https://example.com/feed.xml",
      coverImage: "",
      content: "Article body",
    };

    await view.displayItem(item);
    await view.onClose();

    expect(getLastClosedMainReaderArticle(leaf.app as never)).toBe(item);
  });

  it("does not remember a sidebar Reader article when it closes", async () => {
    root = leftSplit;
    const item = {
      title: "Sidebar article",
      link: "",
      description: "",
      pubDate: "2026-11-16T00:00:00.000Z",
      guid: "sidebar-article-guid",
      feedTitle: "Feed",
      feedUrl: "https://example.com/feed.xml",
      coverImage: "",
      content: "Article body",
    };

    await view.displayItem(item);
    await view.onClose();

    expect(getLastClosedMainReaderArticle(leaf.app as never)).toBeNull();
  });

  it("shows the outgoing reader while it animates after the host hides its leaf", async () => {
    view.setReturnLeaf(dashboardLeaf as never);
    workspace.revealLeaf = vi.fn(async () => {
      setCssProps(readerLeafRoot, { display: "none" });
    });

    swipeOn(view.containerEl, 120);
    await flush();

    expect(readerLeafRoot.classList.contains("rss-reader-returning")).toBe(
      true,
    );
    expect(readerLeafRoot.style.getPropertyValue("display")).toBe("");
    expect(leaf.detach).not.toHaveBeenCalled();

    readerLeafRoot.dispatchEvent(new Event("animationend", { bubbles: true }));

    expect(readerLeafRoot.classList.contains("rss-reader-returning")).toBe(
      false,
    );
    expect(readerLeafRoot.style.getPropertyValue("display")).toBe("none");
  });

  it("falls back to the first dashboard when the return leaf is gone", async () => {
    swipeOn(view.containerEl, 120);
    await flush();

    expect(workspace.setActiveLeaf).toHaveBeenCalledWith(otherDashboardLeaf, {
      focus: true,
    });
  });

  it("cleans up the swipe-return overlay if the reader closes mid-transition", async () => {
    swipeOn(view.containerEl, 120);
    await flush();

    expect(readerLeafRoot.classList.contains("rss-reader-returning")).toBe(
      true,
    );

    await view.onClose();

    expect(readerLeafRoot.classList.contains("rss-reader-return-overlay")).toBe(
      false,
    );
    expect(readerLeafRoot.classList.contains("rss-reader-returning")).toBe(
      false,
    );
  });

  it("does not restore the overlay when the reader closes before the dashboard is revealed", async () => {
    let finishReveal = () => {};
    const pendingReveal = new Promise<void>((resolve) => {
      finishReveal = resolve;
    });
    workspace.revealLeaf = vi.fn(() => pendingReveal);

    swipeOn(view.containerEl, 120);
    await view.onClose();
    finishReveal();
    await flush();

    expect(readerLeafRoot.classList.contains("rss-reader-return-overlay")).toBe(
      false,
    );
    expect(readerLeafRoot.classList.contains("rss-reader-returning")).toBe(
      false,
    );
  });

  it("marks the reader so Obsidian skips its own swipe handling", () => {
    expect(view.containerEl.dataset.ignoreSwipe).toBe("true");
  });

  it("does nothing on a swipe left", async () => {
    swipeOn(view.containerEl, -120);
    await flush();

    expect(workspace.setActiveLeaf).not.toHaveBeenCalled();
  });

  it.each([
    ["left", leftSplit],
    ["right", rightSplit],
  ])("does nothing in the %s sidebar", async (_n, split) => {
    root = split;

    swipeOn(view.containerEl, 120);
    await flush();

    expect(workspace.setActiveLeaf).not.toHaveBeenCalled();
  });

  it("ignores a swipe that starts on a horizontally scrolling code block", async () => {
    const pre = view.containerEl.createEl("pre");
    setCssProps(pre, { "overflow-x": "auto" });
    Object.defineProperty(pre, "scrollWidth", { value: 900 });
    Object.defineProperty(pre, "clientWidth", { value: 300 });

    swipeOn(pre.createSpan(), 120);
    await flush();

    expect(workspace.setActiveLeaf).not.toHaveBeenCalled();
  });

  it("adds no listeners when the setting is off", async () => {
    document.body.empty();
    await openView(false);

    swipeOn(view.containerEl, 120);
    await flush();

    expect(workspace.setActiveLeaf).not.toHaveBeenCalled();
    expect(view.containerEl.dataset.ignoreSwipe).toBeUndefined();
  });
});
