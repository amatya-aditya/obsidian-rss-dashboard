---
type: how-to
since: 3.0.0
verified: 18b95e34
covers:
  - src/services/playback-queue.ts
  - src/services/playback-queue-copy.ts
  - src/services/playback-queue-service.ts
  - src/utils/media-length.ts
  - src/utils/queue-list.ts
  - src/views/queue-playback.ts
  - src/views/queue-row-drag.ts
  - src/views/queue-view.ts
---

# Queue podcasts and videos

_Added in 3.0.0._

Line up podcast episodes and videos from any of your feeds, and play them one after the other. There is one queue, and it holds both.

## Add something to the queue

1. Right-click an episode or a video in the article list. On a phone or tablet, press and hold it.
2. Select **Play next** to put it at the top, or **Add to queue** to put it at the end.

The same two buttons are in the player, under **Up next**. The lists below a player, **More episodes** and **From the same channel**, have a queue button for each item, and the same menu. Articles without audio or video cannot be queued, and neither can live Twitch channels.

## Open the queue

Use any of these:

- Select **Queue** below **All feeds** in the sidebar.
- Select **Open queue** in the player, beside **Up next**.
- Select **Show queue** in the message that appears when you add something.
- Run **RSS Dashboard: Open queue** from the command palette.

To hide the row in the sidebar, turn off **Settings → RSS Dashboard → Sidebar → Show Queue in the sidebar**.

## Play through the queue

Select an item to play it. When it ends, the plugin marks it as read, takes it out of the queue and starts the next one. Playback stops at the end of the queue.

- To choose each item yourself, turn off **Settings → RSS Dashboard → Media → Start the next item automatically**.
- To finish an item early, select **Mark as finished** in the player.
- To go to the item before or after this one in the queue, use the two arrow buttons at the bottom of **Up next**. Nothing leaves the queue, and an item you skipped plays later.
- While the queue has something to play, it decides what comes next, not **Autoplay next episode**.
- On a phone, the system can block a video from starting by itself. Tap **Play** to continue.
- Twitch does not report when a recording ends. Select **Mark as finished** when you are done, then start the next item yourself.

## Change the order

- Drag an item by its handle. With a keyboard, focus the handle and press the up or down arrow key.
- Select **Sort** to reorder the whole queue once, for example by date or length. New items still go to the top or the end.
- Select **Lock the order** to hide the handles, so that you cannot move an item by accident.

## Find and remove items

- Type in the search box to find a title or a feed.
- Select **Filter** to show only podcasts, videos, started or downloaded items, one tag, or one feed. Playback still follows the whole queue.
- Select the remove button on an item. On a phone or tablet, swipe the item left.
- To empty the queue, select **Queue options → Clear queue**.

Each change shows a notice with **Undo**, which puts everything back in its old place.

## What happens on your other devices

The queue is stored with the plugin's settings, so it follows them when you [sync across devices](Sync-across-devices.md) and is part of a [backup](Back-up-and-restore.md).

- Items that you add or remove on two devices are combined.
- If you change the order on both, the later change counts.
- A device that was offline for more than 90 days can bring back an item that you removed.

Queued items stay in their feed until they leave the queue, also when [retention](../concepts/How-retention-works.md) would remove them.

## See also

- [Listen to podcasts](Listen-to-podcasts.md)
- [Settings](../reference/Settings.md)
- [Commands](../reference/Commands.md)
