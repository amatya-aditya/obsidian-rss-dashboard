import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App, type WorkspaceLeaf } from "obsidian";
import type RssDashboardPlugin from "../../../main";
import type { MobileNavigationModal } from "../../../src/modals/mobile-navigation-modal";
import {
  DEFAULT_SETTINGS,
  type RssDashboardSettings,
} from "../../../src/types/types";
import { RssDashboardView } from "../../../src/views/dashboard-view";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

// The sidebar and the Dashboard's article search share one Search settings
// state, so a press on either toggle shows on both at once (#2090). The view,
// sidebar and article list here are the real ones.
describe("Search settings shared by the sidebar and Dashboard", () => {
  let view: RssDashboardView;
  let settings: RssDashboardSettings;
  let internals: {
    render(): Promise<void>;
    setupSidebarResize(): void;
    mobileSidebarModal: MobileNavigationModal | null;
  };

  beforeEach(async () => {
    installObsidianDomPolyfills();
    vi.stubGlobal("innerWidth", 1400);
    settings = structuredClone(DEFAULT_SETTINGS);
    settings.feeds = [
      {
        title: "First",
        url: "https://example.com/first",
        folder: "",
        items: [],
        lastUpdated: 0,
      },
    ];
    const plugin = {
      settings,
      saveSettings: vi.fn().mockResolvedValue(undefined),
      queueArticleStateSave: vi.fn(),
    } as unknown as RssDashboardPlugin;
    const leaf = { app: new App() } as unknown as WorkspaceLeaf;
    view = new RssDashboardView(leaf, plugin);
    internals = view as unknown as typeof internals;
    internals.setupSidebarResize = vi.fn();
    document.body.appendChild(view.containerEl);
    await view.onOpen();
    await internals.render();
  });

  afterEach(async () => {
    internals.mobileSidebarModal?.close();
    // Closing the view clears its sidebar's search timer, which would otherwise
    // fire after jsdom is gone (#2248).
    await view.onClose();
    document.body.empty();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function find<T extends HTMLElement>(root: HTMLElement, selector: string): T {
    const element = root.querySelector<T>(selector);
    if (!element) throw new Error(`${selector} did not render`);
    return element;
  }
  const dashboardToggle = (): HTMLElement =>
    find(view.containerEl, ".rss-dashboard-article-search-settings");
  const sidebarToggle = (root: HTMLElement): HTMLElement =>
    find(root, ".rss-dashboard-sidebar-search-settings");
  const expanded = (toggle: HTMLElement): string | null =>
    toggle.getAttribute("aria-expanded");
  const openSidebarSearch = (root: HTMLElement): void =>
    find(root, '[aria-label="Search"]').click();

  it("shows a press on either toggle on both, keeping both queries", () => {
    openSidebarSearch(view.containerEl);
    const sidebarInput = find<HTMLInputElement>(
      view.containerEl,
      ".rss-dashboard-search-input",
    );
    const articleInput = find<HTMLInputElement>(
      view.containerEl,
      ".rss-dashboard-article-search-input",
    );
    sidebarInput.value = "feed:first";
    sidebarInput.dispatchEvent(new Event("input"));
    articleInput.value = "Samsung";
    articleInput.dispatchEvent(new Event("input"));

    sidebarToggle(view.containerEl).click();
    expect(settings.display.showSearchOptions).toBe(true);
    expect(expanded(sidebarToggle(view.containerEl))).toBe("true");
    expect(expanded(dashboardToggle())).toBe("true");

    dashboardToggle().click();
    expect(settings.display.showSearchOptions).toBe(false);
    expect(expanded(sidebarToggle(view.containerEl))).toBe("false");
    expect(expanded(dashboardToggle())).toBe("false");

    expect(sidebarInput.isConnected).toBe(true);
    expect(sidebarInput.value).toBe("feed:first");
    expect(articleInput.isConnected).toBe(true);
    expect(articleInput.value).toBe("Samsung");
  });

  it("follows the toggle in the phone's navigation drawer", () => {
    vi.stubGlobal("innerWidth", 1000);
    view.openMobileSidebar();
    const drawer = internals.mobileSidebarModal?.contentEl;
    if (!drawer) throw new Error("The drawer did not open");
    openSidebarSearch(drawer);

    sidebarToggle(drawer).click();

    expect(expanded(sidebarToggle(drawer))).toBe("true");
    expect(expanded(dashboardToggle())).toBe("true");
  });
});
