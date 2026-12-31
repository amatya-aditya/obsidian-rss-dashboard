---
type: concept
since: 1.0.0
verified: 9bb49ab4
covers:
  - src/services/feed-parser/feed-fetch-proxies.ts
  - src/services/feed-refresh-runner.ts
  - src/services/feed-refresh-scheduler.ts
  - src/services/feed-timeout.ts
  - src/services/freshrss-normal-refresh.ts
  - src/utils/proxy-health.ts
  - src/utils/proxy-utils.ts
  - src/utils/refresh-intervals.ts
  - src/utils/refresh-timeout.ts
---

# How refresh works

A refresh asks each feed for its current articles, adds the new ones, and then applies your retention limits. This page explains when a refresh starts, which feeds it includes, and what happens when a feed fails.

> [!IMPORTANT]
> Automatic refresh is off in a new installation. Until you turn it on, feeds update only when you refresh them yourself.

## Automatic refresh

Two settings control automatic refresh:

- **Settings → RSS Dashboard → General → Auto-refresh interval** is the global interval. The default is **Off**. You can choose 5 minutes to 24 hours, or **Custom...** for another number of minutes.
- **Interval** in a feed's own options overrides the global one. To open it, right-click the feed, select **Edit feed**, and select the **Options** tab.

| Feed's **Interval**              | When the feed refreshes automatically                                                      |
| -------------------------------- | ------------------------------------------------------------------------------------------ |
| **Use global setting** (default) | With all other feeds that use the global interval, in one batch. Never if that one is off. |
| **Off**                          | Never. It still refreshes when you refresh all feeds.                                      |
| A time, or **Custom...**         | On its own schedule, even if the global interval is **Off**.                               |

The global interval counts from the end of the last refresh of all feeds. If you refresh all feeds yourself, the count starts again. If you refresh one feed or one folder, it does not. A feed with its own interval counts from its own last attempt, including a failed one.

### Exclude a feed

_Added in 2.2.0._

**Exclude from refresh** in the feed's **Options** tab is stronger than **Off**. The feed is skipped in every automatic refresh and whenever you refresh all feeds, a folder, a tag or the failed feeds. You can still refresh it alone: open the feed and press `r`.

## When you open Obsidian

RSS Dashboard remembers when it last refreshed. After Obsidian opens, it waits for the **Startup refresh delay**, then refreshes what is overdue. The default delay is 5 seconds, and `0` means no delay.

The delay does not cause a refresh. If automatic refresh is off, or nothing is overdue yet, opening Obsidian refreshes nothing.

**Example.** The interval is 1 hour. You close Obsidian at 9:00, right after a refresh.

- You open it at 9:20. The next refresh is at 10:00.
- You open it at 14:00. The refresh starts after the startup delay. There is one refresh, not five.

## While Obsidian is closed

Nothing refreshes while Obsidian is closed. On a phone, Obsidian may also be paused in the background.

When you come back, the plugin gets only what each feed lists at that moment. If a feed lists its latest 20 articles and published 30 while you were away, you do not get the first 10. Articles that were already stored stay, even if the feed no longer lists them, until a retention limit removes them.

## Refresh feeds yourself

| What you do                                                                                                        | What refreshes                                                                                               |
| ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| Select the refresh icon in the **All feeds** row, or run the **Refresh feeds** command                             | All feeds that are not excluded                                                                              |
| Press `r` in the dashboard, or select its refresh button                                                           | What you are viewing: one feed, a folder with its subfolders, the feeds with the selected tags, or all feeds |
| Right-click a folder and select **Refresh feeds in folder**                                                        | The folder and its subfolders                                                                                |
| Open a feed and press `r`, or right-click it and select **Update feed**                                            | That feed, even if it is excluded                                                                            |
| `Shift`-select the refresh icon in the **All feeds** row, or right-click the row and select **Retry failed feeds** | Feeds whose last refresh failed and that are not excluded                                                    |

A refresh adds new articles and updates the ones it already has. It keeps your read, starred, tagged and saved marks.

While all feeds refresh, the **All feeds** row shows the progress, and its icon becomes **Stop refresh**. If you stop, feeds that already finished keep their new articles. The next automatic refresh of all feeds waits one full interval.

A slow feed does not hold back the others. When you refresh several feeds, the list shows what has arrived after 3 seconds. Later articles wait behind a button at the top of the list, such as **12 new articles**, so the list does not move while you read. Select the button to show them. Until you do, actions on the list, such as **Mark page read** and **Mark all as read**, leave them unread. Feeds that failed last time load after the others.

Only one refresh of several feeds runs at a time. If you start a second one, you see "A multi-feed refresh is already in progress." An automatic refresh waits for the current one to finish.

## When a feed fails

A failed refresh does not remove articles. The feed keeps what it has, and its sidebar row shows a warning icon if **Show feed fetch error badges** is on. To read the message, right-click the feed and select **View fetch error** or **Refresh details**. The warning goes away after the next successful refresh.

**Update feed** in the right-click menu is different. It shows a message if it fails, but it does not add or remove the warning icon, and it has no time limit. To clear a warning, open the feed and press `r`, or select **Retry failed feeds**.

A failed feed is not tried again right away. It waits for the next automatic refresh or for you.

### Time limit

_Added in 2.9.0._

**Feed refresh timeout** limits how long one feed can take, including the proxy attempts below. The default is 30 seconds. You can enter 5 to 120, or `0` for no limit. A feed can have its own **Timeout** in its **Options** tab. Other feeds continue while one is slow.

### Proxy retry

When a feed cannot be fetched directly, RSS Dashboard sends its address to public proxy services, one after the other, until one returns the feed. If you choose one service in **Proxy URL**, only that one is asked. Proxy retry is on by default. To keep refreshes direct, turn off **Settings → RSS Dashboard → General → Enable CORS proxy**.

> [!NOTE]
> On Android, only the first service in the built-in list is tried, unless you choose another one in **Proxy URL**.

[Network use](../reference/Network-use.md) lists the services and what they receive.

## On phones and tablets

- A global interval of less than 60 minutes counts as 60. The setting itself does not change, so your desktop keeps its own interval. **Off** stays off.
- A feed's own interval is not raised.

## When storage is read-only

A vault that still uses Legacy JSON or Shard storage v1 is read-only in version 3.0. You can read stored articles, but automatic refresh and the refresh buttons do nothing, and no message says so. **Update feed** can still show new articles, but they are not saved and are gone when you restart Obsidian. The banner in the dashboard offers **Migrate**. See [Storage modes](Storage-modes.md).

Refreshes also pause for a short time while files from another device are still arriving.

## Feeds from FreshRSS

Feeds linked to FreshRSS get their articles from your FreshRSS server, not from the publisher. They follow the global interval only. See [Connect to FreshRSS](../how-to/Connect-to-FreshRSS.md).

## Related pages

- [How retention works](How-retention-works.md)
- [Give a feed its own rules](../how-to/Give-a-feed-its-own-rules.md)
- [Network use](../reference/Network-use.md)
- [Troubleshooting and FAQ](../help/Troubleshooting-and-FAQ.md)
