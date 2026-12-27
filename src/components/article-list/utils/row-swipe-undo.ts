import { Notice } from "obsidian";
import type { FeedItem } from "../../../types/types";

const UNDO_NOTICE_MS = 5000;

function describeUpdate(updates: Pick<FeedItem, "read" | "starred">): string {
  if (updates.read !== undefined) {
    return updates.read ? "Marked as read" : "Marked as unread";
  }
  return updates.starred ? "Starred" : "Star removed";
}

/** Offers a way back after a swiped row left the list (#2292). */
export function showRowSwipeUndo(
  updates: Partial<Pick<FeedItem, "read" | "starred">>,
  undo: (previous: Partial<FeedItem>) => void,
): void {
  const previous: Partial<FeedItem> =
    updates.read !== undefined
      ? { read: !updates.read }
      : { starred: !updates.starred };
  new Notice(
    createFragment((fragment) => {
      fragment.createSpan({ text: describeUpdate(updates) });
      // Obsidian closes a notice on any click, so the button only acts.
      fragment
        .createEl("button", {
          cls: "rss-dashboard-row-swipe-undo",
          text: "Undo",
          attr: { type: "button" },
        })
        .addEventListener("click", () => undo(previous));
    }),
    UNDO_NOTICE_MS,
  );
}
