import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App, Platform, type WorkspaceLeaf } from "obsidian";
import type RssDashboardPlugin from "../../../main";
import { RssDashboardView } from "../../../src/views/dashboard-view";
import { ReaderView } from "../../../src/views/reader-view";
import type { MobileNavigationModal } from "../../../src/modals/mobile-navigation-modal";
import {
  DEFAULT_SETTINGS,
  type FeedItem,
  type RssDashboardSettings,
} from "../../../src/types/types";
import { setCssProps } from "../../../src/utils/platform-utils";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import { swipeOn } from "../test-swipe-helpers";

function article(guid: string): FeedItem {
  return {
    title: guid,
    link: `https://example.com/${guid}`,
    description: "",
    pubDate: new Date().toISOString(),
    guid,
    read: false,
    starred: false,
    tags: [],
    feedTitle: "Feed",
    feedUrl: "https://example.com/feed.xml",
    coverImage: "",
  };
}

interface Internals {
  mobileSidebarModal: MobileNavigationModal | null;
  inlineArticle: FeedItem | null;
  swipeNavigator: { sync(): void } | null;
  renderInlineArticle(container: HTMLElement): void;
  closeInlineArticle(): void;
  openSelectedArticle(article: FeedItem): Promise<void>;
  settings: RssDashboardSettings;
}

describe("Dashboard swipe navigation", () => {
  let view: RssDashboardView;
  let internals: Internals;
  let settings: RssDashboardSettings;
  let app: App;

  beforeEach(async () => {
    installObsidianDomPolyfills();
    Platform.isMobile = true;
    vi.stubGlobal("innerWidth", 600);
    settings = structuredClone(DEFAULT_SETTINGS);
    settings.display.swipeBetweenPanels = true;
    const plugin = {
      settings,
      saveSettings: vi.fn().mockResolvedValue(undefined),
    } as unknown as RssDashboardPlugin;
    app = new App();
    view = new RssDashboardView({ app } as unknown as WorkspaceLeaf, plugin);
    vi.spyOn(view, "render").mockResolvedValue(undefined);
    internals = view as unknown as Internals;
    document.body.appendChild(view.containerEl);
    await view.onOpen();
  });

  afterEach(() => {
    internals.mobileSidebarModal?.close();
    Platform.isMobile = false;
    document.body.empty();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe("sidebar", () => {
    it("opens the mobile sidebar once on a swipe right, however often it repeats", () => {
      const open = vi.spyOn(view, "openMobileSidebar");

      swipeOn(view.containerEl, 120);
      const modal = internals.mobileSidebarModal;
      swipeOn(view.containerEl, 120);

      expect(open).toHaveBeenCalledTimes(2);
      expect(modal).not.toBeNull();
      expect(internals.mobileSidebarModal).toBe(modal);
    });

    it("tells Obsidian to skip its own swipe handling inside the view", () => {
      expect(view.containerEl.dataset.ignoreSwipe).toBe("true");
    });

    it("tells Obsidian to skip its own swipe handling inside the sidebar", () => {
      view.openMobileSidebar();

      expect(
        internals.mobileSidebarModal!.containerEl.dataset.ignoreSwipe,
      ).toBe("true");
    });

    it("does nothing on a swipe left with no article, and the view stays marked", () => {
      swipeOn(view.containerEl, -120);

      expect(internals.mobileSidebarModal).toBeNull();
      expect(view.containerEl.dataset.ignoreSwipe).toBe("true");
    });

    it("leaves taps and vertical scrolls alone", () => {
      swipeOn(view.containerEl, 5, 200);

      expect(internals.mobileSidebarModal).toBeNull();
    });

    it("ignores a swipe that starts on a text field", () => {
      const input = view.containerEl.createEl("input");

      swipeOn(input, 120);

      expect(internals.mobileSidebarModal).toBeNull();
    });

    it("closes the open sidebar on a swipe left inside it", () => {
      view.openMobileSidebar();
      const modal = internals.mobileSidebarModal!;
      expect(modal).not.toBeNull();
      const close = vi.spyOn(modal, "close");

      swipeOn(modal.contentEl, -120);

      expect(close).toHaveBeenCalledTimes(1);
      expect(internals.mobileSidebarModal).toBeNull();
    });

    it("keeps the sidebar open on a swipe right inside it", () => {
      view.openMobileSidebar();
      const modal = internals.mobileSidebarModal!;

      swipeOn(modal.contentEl, 120);

      expect(internals.mobileSidebarModal).toBe(modal);
    });
  });

  describe("when swiping is not enabled", () => {
    it("adds no listeners and leaves native swipes alone with the setting off", async () => {
      document.body.empty();
      settings.display.swipeBetweenPanels = false;
      const fresh = new RssDashboardView(
        { app } as unknown as WorkspaceLeaf,
        { settings, saveSettings: vi.fn() } as unknown as RssDashboardPlugin,
      );
      vi.spyOn(fresh, "render").mockResolvedValue(undefined);
      document.body.appendChild(fresh.containerEl);
      const add = vi.spyOn(fresh.containerEl, "addEventListener");
      await fresh.onOpen();

      swipeOn(fresh.containerEl, 120);

      expect(
        add.mock.calls.filter(([type]) => type.startsWith("touch")),
      ).toHaveLength(0);
      expect((fresh as unknown as Internals).mobileSidebarModal).toBeNull();
      expect(fresh.containerEl.dataset.ignoreSwipe).toBeUndefined();
    });

    it("adds no listeners on desktop even with the setting on", async () => {
      Platform.isMobile = false;
      document.body.empty();
      const fresh = new RssDashboardView(
        { app } as unknown as WorkspaceLeaf,
        { settings, saveSettings: vi.fn() } as unknown as RssDashboardPlugin,
      );
      vi.spyOn(fresh, "render").mockResolvedValue(undefined);
      document.body.appendChild(fresh.containerEl);
      await fresh.onOpen();

      swipeOn(fresh.containerEl, 120);

      expect((fresh as unknown as Internals).mobileSidebarModal).toBeNull();
      expect(fresh.containerEl.dataset.ignoreSwipe).toBeUndefined();
    });

    it("stops handling swipes once the setting is turned off", () => {
      settings.display.swipeBetweenPanels = false;
      internals.swipeNavigator?.sync();

      swipeOn(view.containerEl, 120);

      expect(internals.mobileSidebarModal).toBeNull();
    });

    it("stops handling swipes on a wide viewport", () => {
      vi.stubGlobal("innerWidth", 1600);
      internals.swipeNavigator?.sync();

      swipeOn(view.containerEl, 120);

      expect(internals.mobileSidebarModal).toBeNull();
    });
  });

  describe("swipe left re-opens the last article", () => {
    let readerLeaves: unknown[];
    let reveal: ReturnType<typeof vi.spyOn>;
    let activate: ReturnType<typeof vi.spyOn>;
    let tab: {
      app: App;
      detach: ReturnType<typeof vi.fn>;
      setViewState: ReturnType<typeof vi.fn>;
      view: object;
    };

    beforeEach(() => {
      readerLeaves = [];
      tab = {
        app,
        detach: vi.fn(),
        setViewState: vi.fn(async () => {}),
        view: {},
      };
      vi.spyOn(app.workspace, "getLeaf").mockReturnValue(tab as never);
      vi.spyOn(app.workspace, "getLeftLeaf").mockReturnValue(tab as never);
      vi.spyOn(app.workspace, "getRightLeaf").mockReturnValue(tab as never);
      vi.spyOn(app.workspace, "getLeavesOfType").mockImplementation(
        () => readerLeaves as never,
      );
      reveal = vi.spyOn(app.workspace, "revealLeaf");
      activate = vi.spyOn(app.workspace, "setActiveLeaf");
    });

    async function openWith(location: string): Promise<void> {
      settings.readerViewLocation = location as never;
      await internals.openSelectedArticle(article("a"));
      reveal.mockClear();
      activate.mockClear();
    }

    const flush = () => new Promise((r) => window.setTimeout(r, 0));

    it("does nothing when no article was opened this session", async () => {
      swipeOn(view.containerEl, -120);
      await flush();

      expect(activate).not.toHaveBeenCalled();
      expect(internals.inlineArticle).toBeNull();
    });

    it("focuses the reader tab after a main-view open", async () => {
      await openWith("main");
      readerLeaves = [tab];

      swipeOn(view.containerEl, -120);
      await flush();

      expect(reveal).toHaveBeenCalledWith(tab);
      expect(activate).toHaveBeenCalledWith(tab, { focus: true });
    });

    it("focuses the reader tab after a main-tab open on mobile", async () => {
      await openWith("main-tab");
      readerLeaves = [tab];

      swipeOn(view.containerEl, -120);
      await flush();

      expect(reveal).toHaveBeenCalledWith(tab);
      expect(activate).toHaveBeenCalledWith(tab, { focus: true });
    });

    it("does nothing after the reader tab was closed", async () => {
      await openWith("main");
      readerLeaves = [];

      swipeOn(view.containerEl, -120);
      await flush();

      expect(activate).not.toHaveBeenCalled();
    });

    it("opens the last closed Main Reader article in a new tab", async () => {
      const closedArticle = {
        ...article("closed"),
        link: "",
        content: "Article body",
      };
      const dashboardLeaf = view.leaf;
      vi.mocked(app.workspace.getLeavesOfType).mockImplementation(
        (type) =>
          (type === "rss-dashboard-view"
            ? [dashboardLeaf]
            : readerLeaves) as never,
      );
      settings.readerViewLocation = "inline";
      settings.feeds = [
        {
          url: closedArticle.feedUrl,
          items: [closedArticle],
        },
      ] as never;
      const closingLeaf = {
        app,
        getRoot: () => null,
        detach: vi.fn(),
      };
      const closingReader = new ReaderView(
        closingLeaf as never,
        settings,
        { saveArticle: vi.fn() } as never,
        vi.fn(),
        vi.fn(),
      );
      const contentEl = createDiv();
      (closingReader as unknown as { contentEl: HTMLElement }).contentEl =
        contentEl;
      document.body.appendChild(closingReader.containerEl);
      const reopenedReader = new ReaderView(
        tab as never,
        settings,
        { saveArticle: vi.fn() } as never,
        vi.fn(),
        vi.fn(),
      );
      const reopenedContentEl = createDiv();
      (reopenedReader as unknown as { contentEl: HTMLElement }).contentEl =
        reopenedContentEl;
      reopenedReader.containerEl.appendChild(reopenedContentEl);
      document.body.appendChild(reopenedReader.containerEl);
      await reopenedReader.onOpen();
      tab.view = reopenedReader;
      await closingReader.onOpen();
      await closingReader.displayItem({ ...closedArticle, link: "" });
      await closingReader.onClose();

      swipeOn(view.containerEl, -120);
      await flush();

      expect(app.workspace.getLeaf).toHaveBeenCalledWith("tab");
      expect(tab.setViewState).toHaveBeenCalledWith({
        type: "rss-reader-view",
        active: true,
      });
      expect(reveal).toHaveBeenCalledWith(tab);
      expect(activate).toHaveBeenCalledWith(tab, { focus: true });
      expect(
        reopenedReader.containerEl.querySelector(".rss-reader-title")
          ?.textContent,
      ).toContain("closed");
      expect(internals.inlineArticle).toBeNull();

      swipeOn(reopenedReader.containerEl, 120);
      await flush();

      expect(reveal).toHaveBeenCalledWith(dashboardLeaf);
      await reopenedReader.onClose();
    });

    it("quietly ignores a closed article that is no longer available", async () => {
      const closedArticle = { ...article("removed"), content: "Article body" };
      const closingLeaf = {
        app,
        getRoot: () => null,
        detach: vi.fn(),
      };
      const closingReader = new ReaderView(
        closingLeaf as never,
        settings,
        { saveArticle: vi.fn() } as never,
        vi.fn(),
        vi.fn(),
      );
      const contentEl = createDiv();
      (closingReader as unknown as { contentEl: HTMLElement }).contentEl =
        contentEl;
      document.body.appendChild(closingReader.containerEl);
      await closingReader.onOpen();
      await closingReader.displayItem({ ...closedArticle, link: "" });
      await closingReader.onClose();

      swipeOn(view.containerEl, -120);
      await flush();

      expect(app.workspace.getLeaf).not.toHaveBeenCalled();
      expect(activate).not.toHaveBeenCalled();
    });

    it("shows the article again after an inline open and swipe right closed it", async () => {
      await openWith("inline");
      expect(internals.inlineArticle?.guid).toBe("a");
      internals.inlineArticle = null;

      swipeOn(view.containerEl, -120);
      await flush();

      expect((view as unknown as Internals).inlineArticle?.guid).toBe("a");
      expect(activate).not.toHaveBeenCalled();
    });

    it.each(["left-sidebar", "right-sidebar"])(
      "re-opens the Main reader after an open with saved %s on mobile",
      async (location) => {
        await openWith(location);
        readerLeaves = [tab];

        swipeOn(view.containerEl, -120);
        await flush();

        expect(reveal).toHaveBeenCalledWith(tab);
        expect(activate).toHaveBeenCalledWith(tab, { focus: true });
        expect(internals.inlineArticle).toBeNull();
      },
    );
  });

  describe("inline reader", () => {
    it("closes the article when a right swipe starts over the Inline reader", () => {
      const render = vi.mocked(view.render);
      internals.inlineArticle = article("a");
      const layout = view.containerEl.createDiv({
        cls: "rss-dashboard-layout",
      });
      const pane = layout.createDiv({
        cls: "rss-dashboard-content rss-inline-reader-pane",
      });
      pane.createDiv({ cls: "inline-reader-header" });
      pane.createDiv({ cls: "inline-reader-content" });
      render.mockClear();

      swipeOn(pane.querySelector(".inline-reader-content")!, 120);

      expect(internals.inlineArticle).toBeNull();
      expect(render).toHaveBeenCalledTimes(1);
      expect(internals.mobileSidebarModal).toBeNull();
      const overlay = layout.querySelector<HTMLElement>(
        ".rss-inline-reader-return-overlay",
      );
      expect(overlay).not.toBeNull();
      overlay?.dispatchEvent(new Event("animationend", { bubbles: true }));
    });

    it("keeps the Inline article open and opens the sidebar for a swipe outside it", () => {
      const openSidebar = vi.spyOn(view, "openMobileSidebar");
      internals.inlineArticle = article("a");
      const layout = view.containerEl.createDiv({
        cls: "rss-dashboard-layout",
      });
      layout.createDiv({ cls: "rss-dashboard-content rss-inline-reader-pane" });
      const dashboardSidebar = view.containerEl.createDiv({
        cls: "rss-dashboard-sidebar",
      });

      swipeOn(dashboardSidebar, 120);

      expect(internals.inlineArticle?.guid).toBe("a");
      expect(openSidebar).toHaveBeenCalledOnce();
    });

    it("uses the animated return when the Inline back button is pressed", () => {
      const render = vi.mocked(view.render);
      internals.inlineArticle = article("a");
      const layout = view.containerEl.createDiv({
        cls: "rss-dashboard-layout",
      });
      const pane = layout.createDiv({ cls: "rss-dashboard-content" });
      internals.renderInlineArticle(pane);
      render.mockClear();

      pane
        .querySelector<HTMLButtonElement>('[data-rss-action="back"]')
        ?.click();

      expect(internals.inlineArticle).toBeNull();
      expect(render).toHaveBeenCalledOnce();
      const overlay = layout.querySelector<HTMLElement>(
        ".rss-inline-reader-return-overlay",
      );
      expect(overlay).not.toBeNull();
      overlay?.dispatchEvent(new Event("animationend", { bubbles: true }));
    });

    it("keeps the article when the swipe starts in a horizontally scrolling table", () => {
      internals.inlineArticle = article("a");
      const pane = view.containerEl.createDiv({
        cls: "rss-inline-reader-pane",
      });
      const table = pane.createDiv();
      setCssProps(table, { "overflow-x": "auto" });
      Object.defineProperty(table, "scrollWidth", { value: 900 });
      Object.defineProperty(table, "clientWidth", { value: 300 });

      swipeOn(table.createSpan(), 120);

      expect((view as unknown as Internals).inlineArticle?.guid).toBe("a");
    });
  });
});
