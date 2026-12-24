import { afterEach, describe, expect, it, vi } from "vitest";
import { App, type WorkspaceLeaf } from "obsidian";
import RssDashboardPlugin from "../../../main";
import { DEFAULT_SETTINGS } from "../../../src/types/types";
import { ReaderView } from "../../../src/views/reader-view";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

installObsidianDomPolyfills();

// Migrating leaves open views in place, so each has to drop its banner (#2231).
describe("an open Reader's read-only storage banner", () => {
  afterEach(() => {
    document.body.empty();
    vi.restoreAllMocks();
  });

  it("goes away when the views refresh after migration", async () => {
    const storage = { isReadOnlyStorage: true, saveSettings: vi.fn() };
    const app = new App();
    Object.assign(app, {
      plugins: { plugins: { "rss-dashboard": storage } },
    });
    const view = new ReaderView(
      { app } as unknown as WorkspaceLeaf,
      { ...DEFAULT_SETTINGS, useWebViewer: false },
      { saveArticle: vi.fn() } as never,
      vi.fn(),
      vi.fn(),
    );
    (view as unknown as { contentEl: HTMLElement }).contentEl = createDiv();
    await view.onOpen();
    const banner = (): Element | null =>
      view.contentEl.querySelector(".rss-storage-read-only-banner");
    const refresh = (): Promise<void> =>
      RssDashboardPlugin.prototype.refreshDashboardViews.call({
        app: {
          workspace: {
            getLeavesOfType: (type: string) =>
              type === view.getViewType() ? [{ view }] : [],
          },
        },
      });

    await refresh();
    expect(
      view.contentEl.querySelectorAll("[role=region] button"),
    ).toHaveLength(2);
    expect(banner()?.nextElementSibling?.classList).toContain(
      "rss-reader-content",
    );

    storage.isReadOnlyStorage = false;
    await refresh();
    expect(banner()).toBeNull();
  });
});
