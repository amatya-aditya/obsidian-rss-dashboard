import { type Menu, Notice } from "obsidian";
import {
  canAutoQueue,
  type PlaybackQueueService,
} from "../services/playback-queue-service";
import type { Feed } from "../types/types";
import { addAllToQueue } from "../views/queue-playback";

/** Adding more items than this asks first, because the menu shows no number. */
const ASK_ABOVE = 100;

export interface QueueAllHost {
  queue: PlaybackQueueService | undefined;
  confirm: (message: string, onConfirm: () => void) => void;
  openQueue: () => void;
}

/** Adds "Add all to queue" for feeds with podcasts or videos (#2316). */
export function addQueueAllItem(
  menu: Menu,
  feeds: readonly Feed[],
  { queue, confirm, openQueue }: QueueAllHost,
): void {
  if (!queue?.canEdit() || !feeds.some(canAutoQueue)) return;
  menu.addItem((entry) =>
    entry
      .setTitle("Add all to queue")
      .setIcon("list-plus")
      .onClick(() => {
        const items = queue.addable(queue.mediaIn(feeds));
        const add = (): void => addAllToQueue(queue, items, openQueue);
        if (items.length === 0) {
          new Notice(
            "Nothing to add. Every item is finished or already in the queue.",
          );
        } else if (items.length > ASK_ABOVE) {
          confirm(`Add ${items.length} items to the queue?`, add);
        } else {
          add();
        }
      }),
  );
}
