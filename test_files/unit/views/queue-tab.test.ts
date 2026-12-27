import { beforeEach, describe, expect, it, vi } from "vitest";
import { Platform, type App, type Menu } from "obsidian";
import * as ObsidianStubs from "../../stubs/obsidian";
import {
  addQueuePlaceItems,
  openQueueTab,
  RSS_QUEUE_VIEW_TYPE,
} from "../../../src/views/queue-tab";

function setup(isOpen = false) {
  const rootSplit = {};
  const root = { current: rootSplit };
  const leaf = {
    setViewState: vi.fn(() => Promise.resolve()),
    getRoot: () => root.current,
  };
  const workspace = {
    rootSplit,
    getLeavesOfType: () => (isOpen ? [leaf] : []),
    getLeaf: vi.fn(() => leaf),
    revealLeaf: vi.fn(() => Promise.resolve()),
    moveLeafToPopout: vi.fn(),
  };
  return { app: { workspace } as unknown as App, workspace, leaf, root };
}

describe("queue in its own tab (#2318)", () => {
  it.each(["tab", "window"] as const)("opens in a new %s", async (place) => {
    const { app, workspace, leaf } = setup();
    await openQueueTab(app, place);
    expect(workspace.getLeaf).toHaveBeenCalledWith(place);
    expect(leaf.setViewState).toHaveBeenCalledWith({
      type: RSS_QUEUE_VIEW_TYPE,
      active: true,
    });
  });

  it("moves an open tab to a window instead of opening a second one", async () => {
    const { app, workspace, leaf, root } = setup(true);
    await openQueueTab(app, "tab");
    expect(workspace.moveLeafToPopout).not.toHaveBeenCalled();

    await openQueueTab(app, "window");
    expect(workspace.moveLeafToPopout).toHaveBeenCalledWith(leaf);

    root.current = {};
    await openQueueTab(app, "window");
    expect(workspace.moveLeafToPopout).toHaveBeenCalledTimes(1);
    expect(workspace.getLeaf).not.toHaveBeenCalled();
    expect(workspace.revealLeaf).toHaveBeenCalledTimes(3);
  });

  describe("menu", () => {
    const original = Platform.isDesktopApp;
    beforeEach(() => {
      Platform.isDesktopApp = original;
    });

    it.each([
      [true, ["Open queue in new tab", "Open queue in new window"]],
      [false, ["Open queue in new tab"]],
    ])("offers a window on desktop only (%s)", (isDesktop, titles) => {
      Platform.isDesktopApp = isDesktop;
      addQueuePlaceItems(new ObsidianStubs.Menu() as unknown as Menu, () => {});
      expect(ObsidianStubs.Menu.lastItems.map(({ title }) => title)).toEqual(
        titles,
      );
      Platform.isDesktopApp = original;
    });
  });
});
