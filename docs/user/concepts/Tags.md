---
type: concept
since: 2.4.0
verified: 9bb49ab4
covers:
  - src/modals/add-tag-modal.ts
  - src/modals/edit-tag-modal.ts
  - src/modals/tag-deletion-confirmation.ts
  - src/services/media-tag-inheritance.ts
  - src/services/tag-applier.ts
  - src/settings/tabs/tags-settings-tab.ts
  - src/utils/folder-tag-sync.ts
  - src/utils/tag-utils.ts
---

# Tags

Tags label articles so that you can find and filter them. This page explains where an article's tags come from, how automatic tags combine, and what happens when you change a tag.

Tags belong to articles. A feed or a folder does not have tags of its own. It has a rule that adds tags to its articles.

## Where tags come from

| Source               | Where you set it                                                                                  | Applies to                                 |
| -------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| Feed-type defaults   | **Settings → RSS Dashboard → Tags → Auto tagging**                                                | Articles of that type                      |
| Folder auto-tags     | Right-click a folder → **Auto tag feeds in folder...** ([steps](../how-to/Auto-tag-a-folder.md))  | All feeds in the folder and its subfolders |
| Per-feed custom tags | **Edit feed → Feed options → Custom auto-tags** ([steps](../how-to/Give-a-feed-its-own-rules.md)) | All articles in the feed                   |
| Your own tags        | **Manage tags** on an article                                                                     | That article                               |
| The `Saved` tag      | **Settings → RSS Dashboard → Article saving → Add saved tag**, on by default                      | Articles that you save to your vault       |

Starring an article does not add a tag, and a tag named `Starred` does not star an article.

## How automatic tags combine

_Added in 2.4.0._

The sources add up. An article gets the tags from all of them, from the most general to the most specific:

1. Feed-type defaults
2. Folder auto-tags, from the top folder down to the feed's own folder
3. Per-feed custom auto-tags
4. Tags that the article already has

One source never removes the tags of another. For example, a YouTube feed in `Entertainment/Gaming` can get `Video` from its type, `Entertainment` from the folder and `Important` from its own custom auto-tags.

Names are compared without case. If two sources add `News` and `news`, the article gets one tag, with the spelling of the more specific source. The color always comes from the tag list in settings.

## When automatic tags are added

RSS Dashboard adds automatic tags when you add a feed and each time the feed refreshes. A refresh checks every article that the feed keeps, not only new ones.

- A new rule therefore reaches existing articles on the next refresh. The folder and feed windows can also update them immediately.
- Automatic tags are added, not taken away. If you remove a rule, articles keep the tag unless you choose to update existing articles.
- Editing a feed-type default changes nothing until the next refresh.

> [!WARNING]
> **Protect tagged articles** in **Settings → RSS Dashboard → General** counts automatic tags too. If it is on and a rule tags every article in a feed, that feed's articles are never deleted automatically.

## Feed-type defaults

Each article gets the defaults of one type only. RSS Dashboard uses the first type that fits the feed:

| Order | Type     | When it applies                                                 | Setting                                             | Selected by default |
| ----- | -------- | --------------------------------------------------------------- | --------------------------------------------------- | ------------------- |
| 1     | Video    | Video articles in a video feed. YouTube has its own setting     | **Tag for video articles**, **Default YouTube tag** | `Video`             |
| 2     | Podcast  | All articles in a podcast feed                                  | **Default podcast tag**                             | `Podcast`           |
| 3     | Mastodon | Mastodon feeds                                                  | **Default Mastodon tag**                            | None                |
| 4     | Smallweb | Feeds directly in the folder set as **Default smallweb folder** | **Default smallweb tag**                            | None                |
| 5     | RSS      | All other feeds                                                 | **Default RSS tag**                                 | None                |

An article that is not a video in a video feed gets no feed-type default. In a podcast feed, every article gets the podcast default, even one without audio.

To change a default, select **Add tag** in its row, select the tags, then select **Apply**. If you select no tags, that type gets no default tag. **Reset tag names** restores the original choices.

> [!NOTE]
> A default works only if a tag with that exact name, including case, is in your tag list. A new installation has the tags `Important`, `Read later`, `Video` and `Podcast`. Installations made before 3.0 keep their saved defaults `podcast`, `RSS` and `smallweb`, which are not in that list. Those types get no tag until you select one. If you create a tag named `RSS`, your RSS articles start to get it on the next refresh.

## When you remove an automatic tag

_Added in 2.9.0._

If you remove a tag from an article with **Manage tags**, RSS Dashboard remembers it. Refreshes and **Sync folder auto-tags** do not add that tag to that article again. If you add the tag yourself, the exception ends.

To remove a tag from many articles:

1. In the dashboard, filter by exactly one tag. The button that removes it shows only then.
2. Select **Menu**, then **Select articles**.
3. Select the articles, then select the button that removes the tag.

**Undo** puts the tag back and restores the earlier behavior.

**Remove all tags** in the folder window is different. It is not remembered, so automatic tags come back on the next refresh.

## When you rename or delete a tag

Manage your tag list in **Settings → RSS Dashboard → Tags → Tags editor**, or in the sidebar.

- **Rename.** _Added in 2.8.0._ The new name replaces the old one on all articles, in folder and feed rules, and in the feed-type defaults. Two tags cannot have the same name, even with different case.
- **Delete.** After you confirm, the tag is removed from your tag list, from every article, from folder and feed rules, from the feed-type defaults and from saved tag filters. If you create a tag with the same name later, the old rules do not come back.

> [!CAUTION]
> The **Delete tag** button in the **Manage tags** list on an article deletes the tag everywhere, not only from that article. To take a tag off one article, clear its checkbox instead.

## Starred articles

The first row of the Tags section in the sidebar is **Starred**. It shows only starred articles, and it combines with your tags through **AND**, **OR** and **NOT**. It is not a tag, so you cannot rename, recolor or delete it.

Each count is the number of articles the row lists in the open folder or feed. When keyword rules hide some, an eye-off icon and their number follow it.

## Related pages

- [Auto-tag a folder](../how-to/Auto-tag-a-folder.md)
- [Give a feed its own rules](../how-to/Give-a-feed-its-own-rules.md)
- [How retention works](How-retention-works.md)
- [Search the sidebar](../how-to/Search-the-sidebar.md)
