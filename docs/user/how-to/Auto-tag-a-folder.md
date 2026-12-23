---
type: how-to
since: 2.4.0
verified: a39ca281
covers:
  - src/components/sidebar-folder-menu.ts
  - src/modals/feed-manager/folder-auto-tag-modal.ts
  - src/modals/feed-manager/tag-application-confirm-modal.ts
  - src/services/tag-applier.ts
  - src/utils/folder-tag-sync.ts
---

# Auto-tag a folder

Add the same tags to every article in a folder, including the feeds in its subfolders.

## Set the folder's tags

1. Create the tags first, if you do not have them. Open **Settings → RSS Dashboard → Tags** and use **Add new tag**.
2. In the sidebar, right-click the folder and select **Auto tag feeds in folder...**.
3. In **Folder auto-tags**, select one or more tags. Clear all of them to remove the rule.
4. In **Existing articles**, choose what happens to the articles you already have:

   | Option                    | Result                                                                                                                                       |
   | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
   | **Don't update**          | Changes no articles now. This is the default.                                                                                                |
   | **Sync folder auto-tags** | Adds the selected tags where they are missing, and removes the tags that you deselected. Other tags stay. Tags you removed by hand stay off. |
   | **Remove all tags**       | Removes every tag from the articles, including tags you added yourself.                                                                      |

5. Turn **Include subfolders** on or off. This option only controls which existing articles step 4 changes. It is on by default.
6. Select **Save**. If you chose to update existing articles, read the message and select **OK**. If you cancel the message, the folder's tags are not saved.

<!-- screenshot: folder-auto-tag-window | The Auto tag feeds in folder window with two tags selected and the Existing articles list | desktop, dark theme -->

> **Screenshot placeholder:** The Auto tag feeds in folder window with two tags selected and the Existing articles list.

## Know what happens on refresh

- Subfolders always inherit the folder's tags on refresh, even when **Include subfolders** is off.
- Each refresh adds the tags to all the articles that a feed keeps, not only to new ones. **Don't update** therefore delays the tags until the feed's next refresh. It does not limit them to new articles.
- When you remove a tag from the rule and choose **Don't update**, articles that already have the tag keep it.
- When you move a feed to another folder, its articles keep the old folder's tags. They get the new folder's tags on the next refresh.
- When you delete a tag, it is also removed from the folder rule, so a refresh does not add it again.

> [!WARNING]
> **Remove all tags** cannot be undone. The next refresh adds the automatic tags again, including the tags that are still selected for this folder. The tags you added yourself do not come back.

> [!WARNING]
> If **Protect tagged articles** is on in **Settings → RSS Dashboard → General**, auto-tagged articles are never removed by auto-delete or by the article limit. A folder rule then makes every article in the folder permanent.

## Example

| Folder                             | Folder auto-tags |
| ---------------------------------- | ---------------- |
| `Technology`                       | `Tech`           |
| `Technology/Web Development`       | `Web`            |
| `Technology/Web Development/React` | `React`          |

A feed in `Technology/Web Development/React` gets `Tech`, `Web` and `React`. It also gets the tags for its feed type and its own custom auto-tags.

## If a tag does not appear

1. Check that the feed is in the folder or in one of its subfolders.
2. Refresh the feed, or use **Sync folder auto-tags**.
3. Check whether you removed the tag from that article before. RSS Dashboard does not add it again until you add it yourself.

## Related pages

- [Tags](../concepts/Tags.md)
- [Give a feed its own rules](Give-a-feed-its-own-rules.md)
- [How retention works](../concepts/How-retention-works.md)
