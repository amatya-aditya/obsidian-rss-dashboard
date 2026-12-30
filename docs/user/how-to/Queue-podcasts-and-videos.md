---
type: how-to
since: 3.0.0
verified: 18b95e34
covers:
  - src/components/sidebar-queue-row.ts
  - src/services/create-playback-records.ts
  - src/services/finished-media-notes.ts
  - src/services/playback-queue.ts
  - src/services/playback-queue-copy.ts
  - src/services/playback-queue-service.ts
  - src/services/playback-records.ts
  - src/services/playing-time.ts
  - src/services/playing-time-service.ts
  - src/utils/media-length.ts
  - src/utils/play-clock.ts
  - src/services/queue-export.ts
  - src/utils/queue-list.ts
  - src/views/playing-time-view.ts
  - src/views/queue-export.ts
  - src/views/queue-playback.ts
  - src/views/queue-row-drag.ts
  - src/views/queue-selection.ts
  - src/views/queue-tab.ts
  - src/views/queue-tab-view.ts
  - src/views/queue-view.ts
---

# Queue podcasts and videos

_Added in 3.0.0._

Line up podcast episodes and videos from any of your feeds, and play them one after the other. There is one queue, and it holds both.

## Add something to the queue

1. Right-click an episode or a video in the article list. On a phone or tablet, press and hold it.
2. Select **Play next** to put it at the top, or **Add to queue** to put it at the end.

The same two buttons are in the player, under **Up next**. The lists below a player, **More episodes** and **From the same channel**, have a queue button for each item, and the same menu. Articles without audio or video cannot be queued, and neither can live Twitch channels.

## Add everything from a feed or folder

1. Right-click a feed or folder in the sidebar. On a phone or tablet, press and hold it.
2. Select **Add all to queue**. If there are more than 100 items, confirm the number. To add only what the latest fetch brought, select **Add new items to queue** instead.

The podcasts and videos go to the end of the queue, the oldest first. Items that your [keyword rules](Filter-articles-by-keyword.md) hide stay out.

In the podcast player, select **Add all** beside **More episodes** to add every episode of that feed, in the order the list shows. Finished episodes stay out. When only those are left, the button offers to add them too.

Both skip items that you finished or that are already in the queue. The message says how many were added, and **Undo** takes them out again.

## Add new episodes automatically

1. Right-click a podcast or video feed in the sidebar and select **Edit feed**.
2. Open **Feed options**.
3. Set **Auto-add to queue** to **Add to the end** or **Play next**, then select **Save**.

After each refresh, the feed's new episodes go into the queue, and the refresh message says how many. When several arrive together, the oldest plays first. Nothing starts to play by itself.

These episodes are not added:

- Episodes published before you turned the option on.
- Episodes you already read or played, and those your [keyword rules](Filter-articles-by-keyword.md) hide or mark as read.
- Episodes you finished or removed from the queue before.
- Episodes that arrive while the queue holds 100 items or more. You can still add them yourself.

## Open the queue

Use any of these:

- Select **Queue** below **All feeds** in the sidebar.
- Select **Open queue** in the player, beside **Up next**. In the podcast player, **Up next** has the colors of your podcast theme.
- Select **Show queue** in the message that appears when you add something.
- Run **RSS Dashboard: Open queue** from the command palette.

The row in the sidebar shows how many items wait and how long they take, such as **Queue (2)** and `30m15s`. The time leaves out what you already played, and items of unknown length. To change the row, right-click it, or press and hold it on a phone or tablet:

- **Items in queue** and **Total queue time** turn the two numbers on or off.
- **Hide from sidebar** hides the row. To show it again, turn on **Settings → RSS Dashboard → Sidebar → Show Queue in the sidebar**.

## Open the queue in its own tab or window

1. Right-click **Queue** in the sidebar, or press and hold it on a phone or tablet.
2. Select **Open queue in new tab** or **Open queue in new window**. Phones and tablets have the tab only.

Both are also in the **Queue options** menu of the queue. There is one such tab, so a second choice moves it. An item you select there plays in the Reader that already has a player, and otherwise where your articles open.

## Play through the queue

While something waits in the queue, the player shows **Now playing** above **Up next**, with the time that is left. The queue page shows **Now playing** at the top while a player is open, with a button to play or pause. For a Twitch video there is no button, because Twitch does not let the plugin control its player.

Select the item in **Now playing** to go to its player. When you start another item, the one that was playing pauses.

While a podcast plays, **Back to dashboard** and the swipe back leave the Reader tab open, so you can look through the dashboard and the queue while you listen. An article that you open meanwhile gets a tab of its own. To close the Reader tab when you go back, pause the podcast first. This does not work when **Reader view location** is **Inline**, where the podcast stops when you leave it.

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

## Download podcasts from the queue

- To download one podcast, right-click it, or long-press it on a phone or tablet, and select **Download podcast audio**. The button with three dots on the item opens the same menu.
- To download every podcast in the queue, select **Queue options → Download all podcasts**. They download one at a time, so keep Obsidian open until the notice says how many are done. **Queue options → Stop downloading** ends it.

Videos are left out, because YouTube and Twitch do not allow downloads. See [Listen to podcasts](Listen-to-podcasts.md) for where the audio goes.

## Find and remove items

- Type in the search box to find a title or a feed.
- Select **Filter** to show only podcasts, videos, started or downloaded items, one tag, or one feed. Playback still follows the whole queue.
- Select the remove button on an item. On a phone or tablet, swipe the item left.
- To remove several items together, choose **Select items** at the top, select the items, then choose **Remove**. To select a range, click its first item, then hold `Shift` and click its last one. **Select all** takes the items that the search and the filter show.
- To empty the queue, select **Queue options → Clear queue**.
- When you remove a feed, its items leave the queue too.

The line under the title can also count items that the list does not show:

- **Unavailable** items belong to a feed that you no longer have. Select **Remove** beside the count to remove only those.
- Items that are **not on this device yet** are still on their way from another device. They appear when their feed has synced.

Each change you make to the queue shows a notice with **Undo**, which puts everything back in its old place.

## See how much you listened and watched

Statistics are off until you turn them on. Select **Queue options → Statistics → Turn on statistics**, or turn on **Settings → RSS Dashboard → Media → Count playing time**.

The page shows hours listened and watched, items finished, the time you saved with a faster podcast speed, and your top feeds, for the week, month, year or all time.

The plugin counts real playing time, for everything you play in it, queued or not. Pauses and skipped parts add nothing, and an hour of audio at `2×` counts as 30 minutes. Twitch is left out, because it does not report what it plays.

The numbers are saved in your vault, and the plugin sends them nowhere. If you sync your vault, your sync service copies them to your other devices. The numbers name feeds by an internal id, not the items you played.

To stop counting, turn off **Count playing time**. What was counted before stays, and counting goes on from there when you turn it on again. To delete the numbers and start again from zero, select **Reset statistics** on the page. This clears the totals of all your devices, and you cannot undo it.

## Keep a history in your notes

Both of these are off until you turn them on in **Settings → RSS Dashboard → Media**, under **Queue**. **Queue options → Queue settings** opens that page.

- **Write a history note** adds one line for each finished item, with the date, title, feed, type and length. The title links to your saved note, or to the web page. A new note starts each month, and each device writes its own, so that sync never mixes them. **History note folder** sets the place. It is `RSS Dashboard/Playback history` by default.
- **Save a note when something finishes** saves the item as the save button does, with the same template. It adds the properties `finished` (a date) and `length_minutes`, so you can list finished items in Obsidian Bases.

An item is finished when it plays to the end, or when you select **Mark as finished**. A skipped or removed item is not. **Undo** on the notice takes the history line and the `finished` property away again. A saved note stays.

To open this month's note, select **Queue options → History note**.

### Mark an item as not finished

After the notice is gone, right-click the finished item in the article list, or press and hold it, and select **Mark as not finished**. The item becomes unread, and leaves the finished items in Statistics. The hours you played stay. Its line stays in the history note and ends with "Not finished". The item does not go back to the queue. You can do this on the device where the item finished.

## Export the queue

- **Queue options → Export as a note** makes a note with titles, links and lengths, and opens it.
- **Queue options → Export podcasts as M3U** saves a playlist file with the queued podcast audio, for other players. Videos are left out.

## What happens on your other devices

The queue is stored with the plugin's settings, so it follows them when you [sync across devices](Sync-across-devices.md) and is part of a [backup](Back-up-and-restore.md).

- Items that you add or remove on two devices are combined.
- If you change the order on both, the later change counts.
- A device that was offline for more than 90 days can bring back an item that you removed.

Statistics are kept in a `playing-time` folder beside `user-state.json`, one file for each device, and the plugin adds them together. They follow the same rules as your read and starred marks, so they do not sync while those are kept in the plugin's own folder. They are not part of a bundle or an automatic backup. What a device counted before it receives a reset is cleared too.

Queued items stay in their feed until they leave the queue, also when [retention](../concepts/How-retention-works.md) would remove them.

## See also

- [Listen to podcasts](Listen-to-podcasts.md)
- [Settings](../reference/Settings.md)
- [Commands](../reference/Commands.md)
