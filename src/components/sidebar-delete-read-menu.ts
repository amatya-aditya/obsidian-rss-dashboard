import type { Menu } from "obsidian";
import type { Feed } from "../types/types";

/** Asks about and deletes the read articles of these feeds. */
export type DeleteReadCallback = (feeds: readonly Feed[], name: string) => void;

/** Adds "Delete all read" to a feed's or folder's menu (#2407). */
export function addDeleteReadItem(
  menu: Menu,
  feeds: readonly Feed[],
  name: string,
  onDeleteRead: DeleteReadCallback | undefined,
): void {
  if (!onDeleteRead) return;
  menu.addItem((item) =>
    item
      .setTitle("Delete all read")
      .setIcon("eraser")
      .onClick(() => onDeleteRead(feeds, name)),
  );
}
