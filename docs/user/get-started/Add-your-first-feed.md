---
type: tutorial
since: 1.0.0
verified: 9bb49ab4
covers:
  - src/modals/feed-manager/add-feed-modal.ts
  - src/modals/feed-manager/add-feed-options-section.ts
  - src/modals/feed-preview-modal.ts
  - src/services/feed-subscription-service.ts
  - src/services/uri-action-handler.ts
  - src/views/discover-view.ts
  - src/views/kagi-smallweb-view.ts
---

# Add your first feed

In this tutorial you add one feed by its address, then pick a second one from the built-in Discover list. At the end your dashboard has articles to read.

You need RSS Dashboard installed and turned on. If it is not, start with [Install](Install.md).

## Open the dashboard

1. Select **RSS Dashboard**, the compass icon in the ribbon. You can also run **RSS Dashboard: Open dashboard** from the command palette.
2. Find the sidebar on the left of the dashboard. On a phone or tablet, select **Toggle sidebar** at the top to open it as a drawer.

### Open the dashboard on a phone

From Obsidian 1.16, phones show a bottom bar in place of the ribbon while **Native interface** is on. From Obsidian 1.16.2, you can add a dashboard button to that bar:

1. In Obsidian, open **Settings → Interface → Controls → Navigation**.
2. Select **Add a command...** and choose **RSS Dashboard: Open dashboard**.

**RSS Dashboard: Open RSS Discover**, **RSS Dashboard: Refresh feeds** and **RSS Dashboard: Toggle sidebar** have their own icons too, so you can add them in the same way.

You can also open the dashboard from an icon on your home screen. On the phone, go to **Settings → RSS Dashboard → General** and select **Copy link** next to **Open from the home screen**. Then use the link in an app that makes home screen shortcuts, such as Shortcuts on iPhone. The link has this form:

```text
obsidian://rss-dashboard?vault=<encoded-vault-name>
```

## Add a feed by its address

1. In the sidebar toolbar, select **Add feed** (the plus icon). The **Add feed** window opens.
2. Paste an address into **Feed URL**. Any of these work:

   | You have           | Paste                                                                     |
   | ------------------ | ------------------------------------------------------------------------- |
   | A feed address     | `https://example.com/feed.xml`                                            |
   | A website          | `https://example.com`. The plugin looks for the feed that the page offers |
   | A YouTube channel  | The channel's address, such as `https://www.youtube.com/@name`            |
   | A podcast          | Its feed address, or its Apple Podcasts or Pocket Casts page              |
   | A Mastodon account | The address of the account's profile page                                 |

3. Select **Load**, or press `Enter`. **Status** shows `✅ OK`. The plugin fills in **Title**, shows how old the **Latest entry** is, and suggests a **Folder** for that kind of feed.
4. Keep the suggested folder, or type another name. A folder that does not exist yet is created when you save.
5. Select **Save**. A notice says that the feed was added, and its articles appear in the dashboard.

<!-- screenshot: add-feed-window | The Add feed window after Load, with the title filled in, an OK status and a folder suggested | desktop, dark theme -->

> **Screenshot placeholder:** The Add feed window after Load, with the title filled in, an OK status and a folder suggested.

> [!NOTE]
> A new feed shows articles from the last 30 days, and keeps up to 50 of them. If a site publishes rarely, its feed can look empty. See [Troubleshooting and FAQ](../help/Troubleshooting-and-FAQ.md#a-feed-loads-but-shows-no-articles).

## Pick a feed from Discover

RSS Discover is a list of selected feeds that comes with the plugin.

1. In the sidebar toolbar, select **Discover** (the compass icon). You can also run **RSS Dashboard: Open RSS Discover** from the command palette.
2. In the Discover sidebar, select **Categories**, then turn on a category that interests you. **Types** and **Tags** work the same way, and **Search feeds...** finds a feed by name. On a phone, select **Toggle filters** to reach these.
3. On a card, select **Preview** to see the feed's recent articles.
4. Select **Add to...** and choose a folder. The feed is added, and the button changes to **Following**.
5. Select **Home** at the top of the Discover sidebar to return to the dashboard.

<!-- screenshot: discover-add-to | RSS Discover with a category selected and the Add to... folder list open on a feed card | desktop, dark theme -->

> **Screenshot placeholder:** RSS Discover with a category selected and the Add to... folder list open on a feed card.

**Add all...** adds every feed that matches the current filters to one folder. Check the result count before you select it.

You now have two feeds. Go on to [Read and save articles](Read-and-save-articles.md), or read on for two more places to find feeds.

## Browse small independent blogs

_Added in 2.2.0._

1. In the Discover sidebar, select **Kagi**. A list of recent posts from independent blogs opens. Kagi, the company behind the search engine, chooses the blogs.
2. Select **View blog** on a card to read the post on its website.
3. Select **Add to...** and choose a folder to follow the blog.

Some of these blogs have no feed that the plugin can find. It then shows a notice and adds nothing.

## Subscribe from a browser or another app

_Added in 2.4.0._

A link in this form opens Obsidian with the **Add feed** window already filled in:

```text
obsidian://rss-dashboard?action=add-feed&url=<encoded-feed-url>
```

Encode the feed address first, so that `:` becomes `%3A` and `/` becomes `%2F`. For example:

```text
obsidian://rss-dashboard?action=add-feed&url=https%3A%2F%2Fexample.com%2Frss.xml
```

You can put this link in a bookmark, a browser extension or a shortcut app. The title starts as the site's name and the folder as your default RSS folder. Select **Load** if you want the feed's own title, then select **Save**. Nothing is added until you save.

## Related pages

- [Read and save articles](Read-and-save-articles.md)
- [Listen to podcasts](../how-to/Listen-to-podcasts.md)
- [Move from any reader with OPML](../how-to/Move-from-any-reader-with-OPML.md)
- [Give a feed its own rules](../how-to/Give-a-feed-its-own-rules.md)
- [How refresh works](../concepts/How-refresh-works.md)
