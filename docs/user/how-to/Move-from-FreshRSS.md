---
type: how-to
since: 2.7.0
verified: a39ca281
covers:
  - src/modals/import-opml-modal.ts
  - src/modals/import-starred-modal.ts
  - src/services/opml-import-preview-model.ts
  - src/services/opml-manager.ts
  - src/services/starred-import-mapper.ts
  - src/services/starred-import-merge.ts
  - src/services/starred-import-preview-model.ts
---

# Move from FreshRSS

Move your feeds, categories, favourites and labels from FreshRSS to RSS Dashboard with files that you export once.

## Move or connect

| Your goal                                                   | Use                                           |
| ----------------------------------------------------------- | --------------------------------------------- |
| Stop using FreshRSS, or copy your favourites and labels     | This page                                     |
| Keep FreshRSS running and read its new articles in Obsidian | [Connect to FreshRSS](Connect-to-FreshRSS.md) |

The connection does not copy favourites or labels. After a move, RSS Dashboard fetches each feed from its own website and does not need your server.

You can do both. Import your feeds from this page first, then connect: the matching feeds keep the folders you imported. The connection places other feeds in one default folder.

## What moves

| From FreshRSS                      | In RSS Dashboard                                                     |
| ---------------------------------- | -------------------------------------------------------------------- |
| RSS and Atom feeds, and categories | Feeds and folders                                                    |
| Favourites                         | Starred articles                                                     |
| Labels on exported articles        | Tags                                                                 |
| Read marks on exported articles    | Read marks                                                           |
| Article tags set by the website    | Not moved                                                            |
| Feeds built by scraping a web page | Listed in the import, but they cannot be fetched                     |
| Other articles                     | Not moved. Each feed starts with the articles it currently publishes |

## Export from FreshRSS

1. In FreshRSS, select **Subscription management**, then **Import / export**.
2. Under **Export**, select **Export list of feeds (OPML)** and **Export your favourites**.
3. Decide about **Export your labelled articles**:
   - Turn it on to bring articles that have a label but are not favourites. RSS Dashboard stars them all.
   - Turn it off to bring favourites only. Their labels still come along.
4. Leave the list of feeds below unselected.
5. Select **Export**.
6. Unzip the download. It contains:
   - `feeds_<date>.opml.xml`: your feeds and categories.
   - `starred_<date>.json`: your favourites, and your labelled articles if you chose them.

If your server cannot create `.zip` files, export the feeds and the favourites one at a time.

> [!CAUTION]
> The OPML file can contain cookies and other access details that you set for a feed in FreshRSS. Do not share it.

## Import your feeds

1. In the RSS Dashboard sidebar, select **Manage feeds**, then **Import OPML/XML**.
2. Select **Import file...** and choose the `.opml.xml` file.
3. Clear the checkbox of any feed you do not want.
4. Keep **Import mode** on **Update**. It adds feeds without removing any.
5. Select the import button, for example **Import 40 feeds**.
6. Wait until the articles have been fetched.

Each FreshRSS category becomes a folder. Feeds in the `Uncategorized` category appear under `<None>` in the preview and are added without a folder.

## Import your favourites and labels

1. In the sidebar, select **Manage feeds**, then **Import starred articles**.
2. Select **Import file...** and choose the `starred_<date>.json` file.
3. Leave **Import labels as tags** on, and check **New tags (N)**. A label uses your existing tag if the names match.
4. Leave **New-feed metadata refresh** off.
5. Select the import button, for example **Import 120 articles**.

<!-- screenshot: freshrss-starred-tags | The Import starred articles window for a FreshRSS file, with label tags on the article rows and the New tags section | desktop, dark theme -->

> **Screenshot placeholder:** The Import starred articles window for a FreshRSS file, with label tags on the article rows and the New tags section.

> [!WARNING]
> Starred articles usually do not join the feeds you imported from OPML. RSS Dashboard identifies the source of a FreshRSS article by its website address, not its feed address. It therefore creates a second feed for each website in the folder `Starred imports`. See [issue 2115](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2115).

### Keep the second feeds as an archive

A second feed can fetch the same articles as the first when it refreshes, and can add a second copy of an imported article ([issue 2116](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2116)). To prevent that, for each feed in `Starred imports`:

1. Open the feed's menu in the sidebar and select **Edit feed**.
2. In the feed options, turn on **Exclude from refresh**.
3. Save the feed.

Do not delete these feeds while you want the articles in them.

For the other options and how to get the full text of an article, see [Import starred articles](Import-starred-articles.md).

## Related pages

- [Connect to FreshRSS](Connect-to-FreshRSS.md)
- [Import starred articles](Import-starred-articles.md)
- [Starred import compatibility](../reference/Starred-import-compatibility.md)
- [Tags](../concepts/Tags.md)
