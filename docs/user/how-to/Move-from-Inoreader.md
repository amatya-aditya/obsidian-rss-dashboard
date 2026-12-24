---
type: how-to
since: 2.7.0
verified: 9bb49ab4
covers:
  - src/modals/import-opml-modal.ts
  - src/modals/import-starred-modal.ts
  - src/services/opml-import-preview-model.ts
  - src/services/opml-manager.ts
  - src/services/starred-import-mapper.ts
  - src/services/starred-import-merge.ts
  - src/services/starred-import-preview-model.ts
---

# Move from Inoreader

Move your feeds, folders and Read later articles from Inoreader to RSS Dashboard. One download from Inoreader contains both files you need.

The move is a one-time copy. Nothing changes in your Inoreader account, and later changes there do not reach RSS Dashboard.

## What moves

| From Inoreader                    | In RSS Dashboard                                                     |
| --------------------------------- | -------------------------------------------------------------------- |
| RSS feeds and their folders       | Feeds and folders                                                    |
| Read later articles               | Starred articles                                                     |
| Labels on Read later articles     | Tags                                                                 |
| Read marks on Read later articles | Read marks                                                           |
| Newsletter, web and social feeds  | Not moved. Inoreader leaves them out of its feed list                |
| Other articles                    | Not moved. Each feed starts with the articles it currently publishes |

## Export from Inoreader

The account archive is available on every Inoreader plan, according to [Inoreader's export help page](https://www.inoreader.com/help/basic/preferences-customization/can-i-export-my-subscriptions-and-content).

1. In Inoreader on the web, go to **Preferences → Account → Export and backup**.
2. Select **Email me the full account archive**.
3. Open the email from Inoreader and download the `.zip` file. The link works for 7 days.
4. Unzip the file. You need two of the files in it:
   - `subscriptions.xml`: your feeds and folders.
   - `starred.json`: your Read later articles.

> [!NOTE]
> If you want only your feeds, select **Download OPML file** on the same Inoreader page, and skip the starred import below.

## Import your feeds

Do this before the starred import, so that the starred articles can join these feeds.

1. In the RSS Dashboard sidebar, select **Manage feeds**, then **Import OPML/XML**.
2. Select **Import file...** and choose `subscriptions.xml`.
3. Clear the checkbox of any feed you do not want.
4. Keep **Import mode** on **Update**. It adds feeds without removing any.
5. Select the import button, for example **Import 40 feeds**.
6. Wait until the articles have been fetched.

For invalid names, folders and the **Replace** mode, see [Move from any reader with OPML](Move-from-any-reader-with-OPML.md).

## Import your Read later articles

1. In the sidebar, select **Manage feeds**, then **Import starred articles**.
2. Select **Import file...** and choose `starred.json`.
3. Look through **New tags (N)**. Every label in the file becomes a tag while **Import labels as tags** is on. Remove a tag from an article in its row, or turn the option off to import no labels.
4. Select the import button, for example **Import 120 articles**.

An article joins a feed you imported if the feed address is the same in both files. Read later articles from feeds you no longer follow create those feeds in the folder `Starred imports`. You can change that folder under **New-feed folder**.

If an article is still in its feed, the import stars that copy when the link, title and publish time are the same. In other cases you can see the article twice: once from the feed and once, starred, from the import.

For the other options and how to get the full text of an article, see [Import starred articles](Import-starred-articles.md).

## Check the result

- Compare the number of articles in the import notice with the number you selected.
- In the sidebar, look for feeds that could not be fetched.

## Related pages

- [Import starred articles](Import-starred-articles.md)
- [Move from any reader with OPML](Move-from-any-reader-with-OPML.md)
- [Read and save articles](../get-started/Read-and-save-articles.md)
- [Tags](../concepts/Tags.md)
