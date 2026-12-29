import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkspaceLeaf } from "obsidian";
import {
  DiscoverRedirectView,
  OLD_DISCOVER_VIEW_TYPES,
} from "../../../src/views/discover-redirect-view";

vi.mock("../../../src/views/dashboard-view", () => ({
  RSS_DASHBOARD_VIEW_TYPE: "rss-dashboard-view",
}));

function setup(viewType: string, hasDashboard: boolean) {
  const leaf = {
    view: null as unknown,
    detach: vi.fn(),
    setViewState: vi.fn(() => Promise.resolve()),
  };
  const openDiscover = vi.fn(() => Promise.resolve());
  const view = new DiscoverRedirectView(
    leaf as unknown as WorkspaceLeaf,
    viewType,
    openDiscover,
  );
  view.app = {
    workspace: { getLeavesOfType: () => (hasDashboard ? [{}] : []) },
  } as unknown as typeof view.app;
  leaf.view = view;
  return { leaf, view, openDiscover };
}

describe("tabs saved by an older version (#2322)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it.each(OLD_DISCOVER_VIEW_TYPES)(
    "turns a %s tab into the dashboard on Discover",
    async (viewType) => {
      const { leaf, view, openDiscover } = setup(viewType, false);
      expect(view.getViewType()).toBe(viewType);
      await view.onOpen();
      expect(leaf.setViewState).not.toHaveBeenCalled();
      await vi.runAllTimersAsync();
      expect(leaf.setViewState).toHaveBeenCalledWith({
        type: "rss-dashboard-view",
        active: true,
      });
      expect(openDiscover).toHaveBeenCalledTimes(1);
    },
  );

  it("closes the old tab when the dashboard is already open", async () => {
    const { leaf, view, openDiscover } = setup("rss-discover-view", true);
    await view.onOpen();
    await vi.runAllTimersAsync();
    expect(leaf.detach).toHaveBeenCalledTimes(1);
    expect(leaf.setViewState).not.toHaveBeenCalled();
    expect(openDiscover).toHaveBeenCalledTimes(1);
  });

  it("does nothing when the tab was closed in the meantime", async () => {
    const { leaf, view, openDiscover } = setup("rss-discover-view", false);
    await view.onOpen();
    leaf.view = null;
    await vi.runAllTimersAsync();
    expect(openDiscover).not.toHaveBeenCalled();
  });
});
