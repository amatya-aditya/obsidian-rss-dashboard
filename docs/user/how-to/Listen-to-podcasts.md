---
type: how-to
since: 2.0.0
verified: 9bb49ab4
covers:
  - src/components/podcast-episode-list.ts
  - src/components/podcast-episode-tabs.ts
  - src/components/seek-bar-chapter-breaks.ts
  - src/services/podcast-deletion-queue.ts
  - src/services/podcast-download-paths.ts
  - src/services/podcast-download-retention.ts
  - src/services/podcast-download-service.ts
  - src/settings/tabs/downloaded-podcasts-section.ts
  - src/utils/lock-screen.ts
  - src/utils/podcast-chapters.ts
  - src/utils/timestamp-links.ts
  - src/views/podcast-download-menu.ts
  - src/views/podcast-episode-details.ts
  - src/views/podcast-notes.ts
  - src/views/podcast-player.ts
---

# Listen to podcasts

Play podcast episodes in the Reader, jump between chapters, keep timestamps in a note, and download episodes to hear them offline. To follow a podcast first, [add its feed](../get-started/Add-your-first-feed.md).

## Play an episode

1. Select an episode. It opens in the podcast player, with the show's other episodes in a list below.
2. Select **Play/Pause**. **Rewind 30 seconds** and **Forward 30 seconds** are beside it, and you can drag the seek bar.
3. To change the speed, choose a value from `0.75×` to `3×`. The player remembers it for the next episode. You can also set it in **Settings → RSS Dashboard → Media → Default play speed**.

**Sleep timer** stops playback after 5 to 120 minutes, or at **End of episode**. Closing the Reader or opening something else in it cancels the timer.

To continue with the next episode by itself, open the ☰ menu beside **More episodes** and turn on **Autoplay next episode**. It follows the order you chose there, **Newest first** or **Oldest first**. **Hide played** in the same menu leaves out the episodes you finished. To mix shows, or podcasts and videos, [use the queue](Queue-podcasts-and-videos.md).

The plugin remembers where you stopped. To turn this off, use **Settings → RSS Dashboard → Media → Remember playback progress**. To change the look of the player, use **Player theme** on the same page.

<!-- screenshot: podcast-player-markers | The podcast player with chapter markers and note markers on the seek bar and the Timestamps tab open below it | desktop, dark theme -->

> **Screenshot placeholder:** The podcast player with chapter markers and note markers on the seek bar and the Timestamps tab open below it.

If an episode does not play, see [Troubleshooting and FAQ](../help/Troubleshooting-and-FAQ.md#an-episode-does-not-play).

While an episode plays, the lock screen of a phone and the media controls of a computer show its title, its podcast and its cover, if the device supports it.

## Jump between chapters

_Added in 2.8.0._

If the episode description lists chapter times, small breaks in the seek bar show where the chapters start. Hover over a break to see the chapter's start time, title and length, or reach it with `Tab`. Select it to jump there. Playing stays playing, and paused stays paused. Select the bar anywhere else to go to that exact spot.

When many chapters start close together, some breaks are left out. The name of the current chapter always shows below the bar.

The **Chapters** tab below the bar lists every chapter with its start time, title and length. Select one to jump there. The current chapter is highlighted. Times in the show notes, in the **About** tab, also move the playhead when you select them.

Many shows list no times, so most episodes have no markers and no **Chapters** tab. To hide the markers on the bar, turn off **Settings → RSS Dashboard → Media → Show chapter markers on the seek bar**, or run **RSS Dashboard: Toggle podcast chapter markers**.

## Add a timestamp to an episode note

_Added in 3.0.0._

1. Open the **Timestamps** tab below the seek bar and select **Add timestamp**, its last row, or press `Shift+M` while the player has focus.
2. The episode's note opens with a new link under **Timestamps**, and the cursor is ready for your comment. If the episode has no saved note yet, the plugin saves one first.
3. Switch back to the Reader to return to the player.

Select a timestamp link in the note to jump to that moment. Your timestamps also appear as small arrows above the seek bar, with your comment as the preview. The **Timestamps** tab lists each time with your text. Select a line to jump to that moment. To edit the text, select **Open note**. To hide the arrows, turn off **Arrows on the bar**. Both appear only when the note has timestamps.

To capture while you type in the note, give **RSS Dashboard: Add podcast timestamp** a hotkey in Obsidian's **Hotkeys** settings. It has none by default.

## Download an episode

_Added in 2.9.0._

1. Open the episode, then select **Save content → Download podcast audio** in the Reader toolbar. You can also right-click the episode under **More episodes**, or press and hold it on a phone or tablet, and select **Download podcast audio**.
2. Wait until the player shows **Downloaded on this device**. To stop, select **Cancel** on the row, or **Save content → Cancel download**. Only one episode downloads at a time.

From then on, the player uses the downloaded file. If the file disappears, the player can go back to the publisher's stream when you are online.

The file goes into `RSS Dashboard/Saved podcasts`, in a folder with the show's name. To use another place, change **Settings → RSS Dashboard → Media → Podcast audio folder**. Files you already downloaded stay in the old folder. Episodes this device downloaded are still listed under **Downloaded podcasts** and still play, but automatic deletion leaves them alone. Other files in an old folder, such as audio that another device downloaded, are not listed.

You cannot download or delete episodes while the vault is [read-only](../concepts/Storage-modes.md#read-only-vaults).

## Remove downloads

_Added in 2.9.0._

Select **Delete** on an episode's row in the player, or under **Settings → RSS Dashboard → Media → Downloaded podcasts**. In the settings list you can also select several episodes, or a whole show, and then **Delete selected**.

The file moves to the trash when Obsidian closes, or the next time it opens if there was no time. Until then, **Undo** keeps it. Obsidian's own **Deleted files** setting decides which trash is used, or whether the file is deleted permanently.

### Remove old downloads automatically

1. Turn on **Settings → RSS Dashboard → Media → Automatically delete downloads**. It is off by default.
2. Set **Days to keep downloads**, from 1 to 365. The default is 30.
3. In **Downloaded podcasts**, select **Keep** on each episode that must stay. You can still delete it yourself.

> [!WARNING]
> Downloads that are already older than the limit are marked for deletion as soon as you turn this on. Check the list, and select **Undo** and then **Keep** for the ones you want.

While the setting is on, each row shows how long the file has left, for example `3 days left`. It shows `tomorrow` when 24 to 48 hours are left, `today` in the last 24 hours, and `expired` when the time is over.

The time counts from the moment this device finished the download. A file that came through sync, or that you copied in, shows no time and is never deleted automatically. [How retention works](../concepts/How-retention-works.md) explains when the rule runs.

## Play a downloaded episode from a note

_Added in 2.9.0._

The plugin never writes audio into a note. Add it yourself:

1. Download the episode, and find the file in Obsidian's file explorer.
2. Open the note and drag the file into it. Obsidian adds its own player, which works in the note.

This player does not share its position with the podcast player, and has no chapters or note markers. If you delete the download, the note keeps the link but has nothing to play. Deleting the note leaves the audio file.

## Know what does not sync

| What                                                   | On your other devices                                                                                                         |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| Downloaded audio                                       | May be missing. Sync services can skip audio or large files. See [Obsidian's Sync plans](https://obsidian.md/help/sync/plans) |
| **Keep** marks, download times and pending deletions   | Never sync. Set **Keep** on each device                                                                                       |
| Playback position, play speed and the deletion setting | Sync with your other data, if you [set up sync](Sync-across-devices.md)                                                       |
| Notes with timestamps                                  | Sync like any note                                                                                                            |

> [!WARNING]
> If the audio folder syncs, a file that one device deletes is also removed from the others, even if you selected **Keep** there.

## Related pages

- [Read and save articles](../get-started/Read-and-save-articles.md)
- [Add your first feed](../get-started/Add-your-first-feed.md)
- [How retention works](../concepts/How-retention-works.md)
- [Keyboard shortcuts](../reference/Keyboard-shortcuts.md)
- [Troubleshooting and FAQ](../help/Troubleshooting-and-FAQ.md)
