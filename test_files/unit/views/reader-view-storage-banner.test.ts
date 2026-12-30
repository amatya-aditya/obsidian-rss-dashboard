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
        playbackQueue: { notify: vi.fn() },
        getLoadedDashboardLeaves: () => [],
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

  // Shard storage v2 has nothing to migrate to (#2268).
  it("shows the recovery status, not Migrate, for a v2 vault with a missing file", async () => {
    const app = new App();
    Object.assign(app, {
      plugins: {
        plugins: {
          "rss-dashboard": {
            isReadOnlyStorage: false,
            isStorageWriteBlocked: true,
            stagedArrivalRecoveryIssues: ["user-state.json is missing"],
            saveSettings: vi.fn(),
          },
        },
      },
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

    expect(view.contentEl.textContent).toContain("user-state.json is missing");
    expect(view.contentEl.textContent).not.toContain("Migrate");
  });
});
