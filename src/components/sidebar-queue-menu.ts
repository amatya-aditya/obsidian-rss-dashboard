import { type Menu, Notice } from "obsidian";
import {
  canAutoQueue,
  type PlaybackQueueService,
} from "../services/playback-queue-service";
import type { Feed, FeedItem } from "../types/types";
import { addAllToQueue } from "../views/queue-playback";

/** Adding more items than this asks first, because the menu shows no number. */
const ASK_ABOVE = 100;

export interface QueueAllHost {
  queue: PlaybackQueueService | undefined;
  confirm: (message: string, onConfirm: () => void) => void;
  openQueue: () => void;
}

/** Adds "Add all to queue" (#2316) and "Add new items to queue" (#2340). */
export function addQueueAllItem(
  menu: Menu,
  feeds: readonly Feed[],
  { queue, confirm, openQueue }: QueueAllHost,
): void {
  if (!queue?.canEdit() || !feeds.some(canAutoQueue)) return;
  const addEntry = (
    title: string,
    icon: string,
    find: () => FeedItem[],
    nothing: string,
  ): void => {
    menu.addItem((entry) =>
      entry
        .setTitle(title)
        .setIcon(icon)
        .onClick(() => {
          const items = queue.addable(find());
          const add = (): void => addAllToQueue(queue, items, openQueue);
          if (items.length === 0) new Notice(nothing);
          else if (items.length > ASK_ABOVE) {
            confirm(`Add ${items.length} items to the queue?`, add);
          } else add();
        }),
    );
  };
  addEntry(
    "Add all to queue",
    "list-plus",
    () => queue.mediaIn(feeds),
    "Nothing to add. Every item is finished or already in the queue.",
  );
  addEntry(
    "Add new items to queue",
    "list-end",
    () => queue.newestIn(feeds),
    "Nothing to add. The newest items are finished or already in the queue.",
  );
}
