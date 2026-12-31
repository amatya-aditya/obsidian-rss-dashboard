import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App, Platform, type WorkspaceLeaf } from "obsidian";
import type RssDashboardPlugin from "../../../main";
import { RssDashboardView } from "../../../src/views/dashboard-view";
import type { MobileNavigationModal } from "../../../src/modals/mobile-navigation-modal";
import { DEFAULT_SETTINGS } from "../../../src/types/types";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

describe("Dashboard refresh with the navigation drawer open (#2220)", () => {
  let view: RssDashboardView;
  let plugin: RssDashboardPlugin;

  beforeEach(() => {
    installObsidianDomPolyfills();
    vi.stubGlobal("innerWidth", 390);
    Platform.isMobile = true;
    const settings = structuredClone(DEFAULT_SETTINGS);
    settings.feeds = [
      {
        title: "Loose",
        url: "https://example.com/loose",
        folder: "",
        items: [],
        lastUpdated: 0,
      },
    ];
    settings.folders = [{ name: "News", subfolders: [] }];
    plugin = {
      settings,
      saveSettings: vi.fn().mockResolvedValue(undefined),
    } as unknown as RssDashboardPlugin;
    const leaf = { app: new App() } as unknown as WorkspaceLeaf;
    view = new RssDashboardView(leaf, plugin);
    // The drawer is real; the article UI behind it is not under test.
    vi.spyOn(view, "render").mockImplementation(() => {});
  });

  afterEach(() => {
    drawer()?.close();
    Platform.isMobile = false;
    document.body.empty();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function drawer(): MobileNavigationModal | null {
    return (
      view as unknown as { mobileSidebarModal: MobileNavigationModal | null }
    ).mobileSidebarModal;
  }

  function row(selector: string): Element | null {
    return drawer()!.contentEl.querySelector(selector);
  }

  it("drops deleted feeds and folders from the open drawer", () => {
    view.openMobileSidebar();
    expect(row('[data-feed-url="https://example.com/loose"]')).not.toBeNull();
    expect(row('[data-folder-path="News"]')).not.toBeNull();

    // What "Delete feeds + folders" does in the feed manager.
    plugin.settings.feeds = [];
    plugin.settings.folders = [];
    view.refresh();

    expect(row('[data-feed-url="https://example.com/loose"]')).toBeNull();
    expect(row('[data-folder-path="News"]')).toBeNull();
  });
});
