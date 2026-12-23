---
type: how-to
since: 2.2.0
verified: a39ca281
covers:
  - src/modals/import-opml-modal.ts
  - src/modals/opml-overwrite-confirm-modal.ts
  - src/services/opml-import-preview-model.ts
  - src/services/opml-manager.ts
---

# Move from any reader with OPML

Import your feeds and folders from any reader that can export an OPML file.

## What an OPML file moves

OPML is a list of feeds. It holds names, addresses and usually folders. It does not hold articles, stars, tags or read marks.

To bring starred articles too, you need a separate `starred.json` export from a tested service. See [Starred import compatibility](../reference/Starred-import-compatibility.md). For complete steps, use [Move from Inoreader](Move-from-Inoreader.md) or [Move from FreshRSS](Move-from-FreshRSS.md).

## Import the file

1. In your old reader, export your subscriptions as OPML. The file name ends in `.opml` or `.xml`.
2. In RSS Dashboard, open the import window in one of these ways:
   - Select **Manage feeds** in the sidebar, then **Import OPML/XML**.
   - Run the command **Import OPML/XML**.
   - Go to **Settings → RSS Dashboard → Import/Export** and select **Import OPML/XML**.
3. Select **Import file...** and choose the file.
4. Under **Preview**, clear the checkbox of any feed or folder you do not want. Use the pencil button to rename a folder, or to fix a feed name that is marked as invalid.
5. If a name is marked as invalid, rename it or select **Auto-fix invalid names**. The import button stays off until every selected feed is valid.
6. Under **Import mode**, choose [**Update** or **Replace**](#choose-an-import-mode).
7. Select the import button, for example **Import 40 feeds**.

<!-- screenshot: opml-import-preview | The Import OPML/XML window with a folder tree in the preview, one feed marked Already exists, and the Update and Replace modes | desktop, dark theme -->

> **Screenshot placeholder:** The Import OPML/XML window with a folder tree in the preview, one feed marked Already exists, and the Update and Replace modes.

The feeds appear in the sidebar at once. RSS Dashboard then fetches their articles in the background.

> [!NOTE]
> When a feed's articles arrive, the feed takes the name that the feed itself supplies. This replaces the name from the file and any name you typed in the preview: see [issue 2123](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2123). To use your own name, rename the feed after its articles arrive.

If another refresh of several feeds is running, the import does not start. Wait for it to finish, or stop it, and import again.

## Choose an import mode

|                          | **Update** (default)                                                         | **Replace**                                                      |
| ------------------------ | ---------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Feeds you already have   | Stay, with their articles, folder and settings                               | Removed, with their articles                                     |
| Feeds in the file        | Added if you do not have the same address                                    | Added, if selected                                               |
| Feeds in both            | Marked **Already exists** and skipped. The file does not move or rename them | Added again as new feeds, without their old articles or settings |
| Folders you already have | Stay. A folder in the file with the same name and position is reused         | Removed, unless the file has them                                |
| Folders in the file      | Added if they contain a feed you import                                      | Added if they contain a feed you import                          |

Folder names must match exactly to be reused. `News` and `news` become two folders.

> [!WARNING]
> **Replace** cannot be undone. It removes every feed and folder you have now, including articles, stars, tags on articles and read marks. An OPML export keeps only the feeds and folders. To keep everything, first go to **Settings → RSS Dashboard → Import/Export** and select **Export portable data bundle**. See [Back up and restore](Back-up-and-restore.md).

When you import with **Replace**, a window named **Replace all feeds** asks you to confirm. Its **Export OPML** button saves your current feed list and leaves the window open. Select **Replace feeds** to continue.

In versions before 2.8.0, **Replace** was named **Overwrite**.

## How folders are read

- Nested folders in the file become nested folders in RSS Dashboard.
- If a feed in the file has its own `category` value, that value sets the folder instead of the nesting. A `/` in it separates a folder from its subfolder.
- A feed without a folder appears under `<None>` in the preview and is added without a folder. If it is a YouTube or podcast feed, it moves to your default folder for videos or podcasts the next time it refreshes.
- Empty folders are not added.
- A feed address that occurs more than once is imported once, in the last folder listed for it.

## If the file is refused

The file must end in `.opml`, `.xml` or `.backup`, and must contain valid OPML. When the content is damaged, the window shows an error and a link to an online tool that cleans OPML files. The tool is a separate website: your feed list goes to it if you use it.

## Related pages

- [Move from Inoreader](Move-from-Inoreader.md)
- [Move from FreshRSS](Move-from-FreshRSS.md)
- [Add your first feed](../get-started/Add-your-first-feed.md)
- [How refresh works](../concepts/How-refresh-works.md)
