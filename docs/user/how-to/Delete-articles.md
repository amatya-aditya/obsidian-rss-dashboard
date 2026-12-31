---
type: how-to
since: 3.0.0
verified: 58e7844d
covers:
  - src/components/sidebar-delete-read-menu.ts
  - src/modals/delete-articles-modal.ts
  - src/modals/recently-deleted-modal.ts
  - src/services/article-deletion-service.ts
  - src/services/deleted-articles.ts
  - src/services/deleted-articles-copy.ts
  - src/services/recently-deleted-store.ts
  - src/views/article-deletion.ts
---

# Delete articles

_Added in 3.0.0._

A deleted article leaves your lists and does not come back when the feed refreshes, even when the feed still lists it. To remove old articles automatically, see [How retention works](../concepts/How-retention-works.md).

## Delete one article

- In the dashboard, right-click the article, or press and hold it on a phone, and select **Delete article**.
- In the Reader, select **Menu**, then **Delete article**.
- On a keyboard, press `D` in the dashboard or the Reader.

The next article is selected. If the deleted article was open, the next one opens.

> [!NOTE]
> `D` deletes an article. `Shift + D` is another key: in the dashboard it deletes the selected feed or folder in the sidebar, and in the Reader it goes back to the dashboard.

## Delete several articles

1. In the dashboard, select **Menu**, then **Select articles**.
2. Select the articles. Hold **Shift** to select all articles between two. The checkbox above the list selects the current page, and then **Select all** offers the other pages. Clear the checkbox to start again.
3. Select **Delete**, or press `D`.

## Delete all read articles in a feed or folder

1. In the sidebar, right-click the feed or folder, or press and hold it on a phone.
2. Select **Delete all read**, and confirm. The window says how many articles go.

A folder includes its subfolders.

## When you are asked first

You are asked to confirm when an article is starred, saved, in the [queue](Queue-podcasts-and-videos.md), or has a tag that you added. Tags that a feed or folder adds by itself do not count.

## Undo a delete

Select **Undo** on the notice. After the notice is gone, run the command **Undo last article delete**. It brings back the whole last delete, with stars, tags and places in the queue. It works until you delete something else or close Obsidian.

## Bring back an article later

1. Go to **Settings → RSS Dashboard → Storage**.
2. Next to **Recently deleted articles**, select **Show**.
3. Find the article, and select **Restore**.

The article comes back with its text, stars and tags, on your other devices too, even when the feed no longer lists it. It does not return to the queue.

A deleted article is deleted on all the devices that you sync, and it stays deleted there. You restore it on the device where you deleted it, because only that device keeps its text. For example, an article that you delete on your phone also leaves your computer, and you restore it on your phone.

An article stays on the list for 30 days. After that it still does not come back when the feed refreshes. The list is not in your vault or your backups, and uninstalling Obsidian removes it.

You cannot restore an article when you no longer have its feed.

## What else happens

- **Other devices.** The article is also deleted on devices that you [sync](Sync-across-devices.md), even when you starred it there meanwhile. A device with an older version of RSS Dashboard shows the article until you update it.
- **Saved notes and downloads** stay in your vault.
- **FreshRSS.** With two-way sync on, the article is marked as read on the server. It is never deleted there.
- **Backups.** When you [restore a backup](Back-up-and-restore.md), the articles in it come back.

## See also

- [How retention works](../concepts/How-retention-works.md)
- [Keyboard shortcuts](../reference/Keyboard-shortcuts.md)
