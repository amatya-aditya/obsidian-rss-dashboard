---
type: concept
since: 1.0.0
verified: 9bb49ab4
covers:
  - src/services/article-filters.ts
  - src/services/feed-parser/feed-retention.ts
  - src/services/feed-subscription-service.ts
  - src/settings/tabs/general-settings-sections.ts
  - src/utils/settings-normalization.ts
---

# How retention works

Retention removes old articles so that your vault does not grow without limit. This page explains the two limits, what is protected from them, and when articles are removed.

> [!WARNING]
> A new feed deletes articles older than 30 days and keeps at most 50 unprotected articles. Unread articles are not protected unless you turn that on. There is no undo.

Retention removes articles from RSS Dashboard only. It never deletes a note you saved to your vault. To remove articles yourself, see [Delete articles](../how-to/Delete-articles.md).

## The two limits

Each feed has both limits. They run in this order:

1. **Auto-delete** removes unprotected articles that are older than the feed's number of days. The default is 30 days.
2. **Max items** counts the unprotected articles that are left and keeps the newest ones. The default is 50.

Protected articles pass both steps and do not count toward the maximum. A feed can therefore hold more articles than its maximum.

**Example.** A feed has 30 days and a maximum of 50. It holds 80 unprotected articles and 5 starred ones. 20 of the unprotected articles are older than 30 days.

| Step                      | Unprotected | Starred |
| ------------------------- | ----------- | ------- |
| Before                    | 80          | 5       |
| After auto-delete         | 60          | 5       |
| After max items           | 50          | 5       |
| **Left in the feed (55)** | 50          | 5       |

A day is exactly 24 hours. Choose **Disabled** to turn off auto-delete, or **Unlimited** to turn off the maximum.

If a refresh finds only articles older than the limit, the feed is empty and the dashboard says that they were "outside this feed's 30 days auto-delete window".

## What is protected

_Added in 2.7.0._

The settings are in **Settings → RSS Dashboard → General**, under **Protected from auto-deletion**. They apply to all feeds and to both limits.

| Setting                      | Protects                             | Default |
| ---------------------------- | ------------------------------------ | ------- |
| **Protect starred articles** | Starred articles                     | On      |
| **Protect saved articles**   | Articles saved to your vault         | On      |
| **Protect tagged articles**  | Articles with at least one tag       | Off     |
| **Protect unread articles**  | Articles you have not marked as read | Off     |

One protection is enough to keep an article. Tags that are added automatically count too. If a feed or folder has auto-tags, **Protect tagged articles** can keep all of its articles.

_Added in 3.0.0:_ an episode or video in the [queue](../how-to/Queue-podcasts-and-videos.md) is always protected, until it leaves the queue.

## Which date counts

Auto-delete and max items use the publish date that the feed gives, not the date you received the article. If you add a feed that was last updated two months ago, its articles are already too old for a 30-day limit.

### Articles without a date

_Added in 2.7.0._

Some feeds give no publish date. What happens depends on **Use first-seen date for undated items** in **Settings → RSS Dashboard → General**. It is off by default.

- **Off:** an undated article counts as older than any limit. With auto-delete on, it is removed at the next refresh unless it is protected. A feed without dates can look empty.
- **On:** the date when your vault first recorded the article is used.

> [!WARNING]
> If a feed without dates looks empty, turn on **Use first-seen date for undated items** and refresh the feed, or set the feed's auto-delete to **Disabled**.

With the setting on, an undated article is still removed when its time is over. If the feed still lists it, a later refresh adds it again as a new article.

## Global defaults and feed settings

Each feed keeps its own copy of both limits. A new feed takes the global values when you add it. After that, the two global settings behave differently:

| Global setting in **General**                | What a change does                                                                                                              |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| **Default auto delete duration (new feeds)** | Applies to feeds you add later. Existing feeds keep their own number of days.                                                   |
| **Max item limit**                           | Applies to feeds you add later. You are also asked whether to apply it to **all** feeds, which replaces every feed's own limit. |

> [!WARNING]
> If you shorten **Default auto delete duration (new feeds)**, a window asks "Apply retention change?". **Apply now** runs retention on all feeds, but with the days that each feed already has. It does not give the new number to existing feeds.

To change an existing feed, right-click it, select **Edit feed**, select the **Options** tab, and change **Auto-delete** or **Max items**.

## When retention runs

Retention does not run on a timer. Articles are removed at these moments:

- **At each successful refresh of a feed**, for that feed. If a refresh fails, nothing is removed. See [How refresh works](How-refresh-works.md).
- **When you save a feed's options.** A maximum lower than the number of stored articles takes effect at once. A new auto-delete duration refreshes the feed at once.
- **When you select Apply now** after you turn off a protection or shorten the default duration. **Apply on next refresh** waits instead.
- **When you select Apply to all feeds or Apply & refresh all** after you change **Max item limit**.
- **When you run the command Apply feed limits to all feeds.**

So a feed that you never refresh keeps its old articles. Articles past the auto-delete limit do not come back at the next refresh, with two exceptions:

- Undated articles can come back, as described above.
- If **Protect unread articles** is on, an old article that you have read is removed. If the feed still lists it, a later refresh adds it again as unread.

If you raise a limit, removed articles return only if the feed still lists them. They can be unread again.

In a vault with read-only storage, retention does not run. See [Storage modes](Storage-modes.md).

## On phones and tablets

A phone or tablet uses at most 50 as the limit of the feeds you add there, even if **Max item limit** is higher. **Unlimited** stays unlimited. The setting itself does not change, so your other devices keep using their full limit. The limits of existing feeds do not change either.

## Podcast downloads

_Added in 2.9.0._

Downloaded podcast audio has its own rule. It is separate from the two limits above: removing an episode from the feed does not delete its audio file.

The rule is off by default. Turn on **Settings → RSS Dashboard → Media → Automatically delete downloads**, then set **Days to keep downloads**, from 1 to 365. The default is 30.

- The age counts from the moment this device finished the download. A file that came through sync, or that you copied in, is never deleted automatically on this device.
- **Keep** in the **Downloaded podcasts** list protects a file from this rule, on this device only. **Delete** still removes it.
- When you rename or move a downloaded file, or a folder of them, in Obsidian, its download age, **Keep** mark and queued deletion go with it. If you move a file that this device did not download out of the podcast folder, its queued deletion is canceled. Automatic deletion only removes files in the current podcast folder. A rename made while the plugin is off, or one that arrives through sync, is not followed.
- The rule runs when Obsidian opens and when you change one of the two settings.
- A file that is due is moved to the trash when Obsidian closes. Until then you can select **Undo** in the list.
- The list shows how long each file has left. It shows `tomorrow` when 24 to 48 hours are left, `today` in the last 24 hours, and `expired` when the time is over.

Notes that embed a deleted file keep the link, but the audio no longer plays.

## Related pages

- [How refresh works](How-refresh-works.md)
- [Give a feed its own rules](../how-to/Give-a-feed-its-own-rules.md)
- [Storage modes](Storage-modes.md)
- [Listen to podcasts](../how-to/Listen-to-podcasts.md)
- [Tags](Tags.md)
