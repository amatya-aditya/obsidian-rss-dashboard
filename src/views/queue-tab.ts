import { type App, type Menu, Platform } from "obsidian";

export const RSS_QUEUE_VIEW_TYPE = "rss-queue-view";

export type QueuePlace = "tab" | "window";

/** Phones and tablets have no windows, so they get the tab only. */
export function addQueuePlaceItems(
  menu: Menu,
  open: (place: QueuePlace) => void,
): void {
  menu.addItem((entry) =>
    entry
      .setTitle("Open queue in new tab")
      .setIcon("file-plus")
      .onClick(() => open("tab")),
  );
  if (!Platform.isDesktopApp) return;
  menu.addItem((entry) =>
    entry
      .setTitle("Open queue in new window")
      .setIcon("picture-in-picture-2")
      .onClick(() => open("window")),
  );
}

/**
 * Obsidian draws "More options" on every page. Without an entry of the plugin
 * a click on it does nothing (#2318).
 */
export function addSettingsItem(
  menu: Menu,
  title: string,
  open: () => void,
): void {
  menu.addItem((entry) =>
    entry.setTitle(title).setIcon("settings").onClick(open),
  );
}

/** Shows the queue's own tab. There is one, which a second call moves. */
export async function openQueueTab(app: App, place: QueuePlace): Promise<void> {
  const { workspace } = app;
  const [open] = workspace.getLeavesOfType(RSS_QUEUE_VIEW_TYPE);
  if (open) {
    if (place === "window" && open.getRoot() === workspace.rootSplit) {
      workspace.moveLeafToPopout(open);
    }
    await workspace.revealLeaf(open);
    return;
  }
  const leaf =
    place === "window" ? workspace.getLeaf("window") : workspace.getLeaf("tab");
  await leaf.setViewState({ type: RSS_QUEUE_VIEW_TYPE, active: true });
  await workspace.revealLeaf(leaf);
}
