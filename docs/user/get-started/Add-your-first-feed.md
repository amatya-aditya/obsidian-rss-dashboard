---
type: tutorial
since: 1.0.0
verified: 9bb49ab4
covers:
  - src/discover/live-sources.ts
  - src/discover/starter-packs.ts
  - src/modals/feed-manager/add-feed-modal.ts
  - src/modals/feed-manager/add-feed-options-section.ts
  - src/modals/queue-question-modal.ts
  - src/services/feed-subscription-service.ts
  - src/services/uri-action-handler.ts
  - src/views/discover-adder.ts
  - src/views/discover-feed-page.ts
  - src/views/discover-front-page.ts
  - src/views/discover-page.ts
  - src/views/discover-small-web.ts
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

3. Select **Load**, or press `Enter`. The line under the address says what the plugin found, such as **RSS feed found**, and how old the newest article is. The plugin also fills in **Title** and suggests a **Folder** for that kind of feed.
4. Keep the suggested folder, or type another name. A folder that does not exist yet is created when you save.
5. Select **Add feed**. A notice says that the feed was added, and its articles appear in the dashboard.

<!-- screenshot: add-feed-window | The Add feed window after Load, with the title filled in, the feed found and a folder suggested | desktop, dark theme -->

> **Screenshot placeholder:** The Add feed window after Load, with the title filled in, the feed found and a folder suggested.

> [!NOTE]
> A new feed shows articles from the last 30 days, and keeps up to 50 of them. If a site publishes rarely, its feed can look empty. See [Troubleshooting and FAQ](../help/Troubleshooting-and-FAQ.md#a-feed-loads-but-shows-no-articles).

## Pick a feed from Discover

Discover helps you find feeds. It comes with a list of 200 selected feeds, and opens in the dashboard, next to your own feeds.

1. In the sidebar toolbar, select **Discover** (the compass icon). You can also run **RSS Dashboard: Open RSS Discover** from the command palette.
2. Under **Topics**, select a topic that interests you, such as **Technology**. **See all 200** shows the whole list. **Search feeds** (the magnifying glass) finds a feed by name, description, topic or tag, and also takes the address of a feed or website.
3. Select a feed to see its latest articles. Nothing is added yet. The back button returns to the list.
4. Select **Add**. The feed goes to the **Uncategorized** folder, and the button changes to **Added**. To choose another folder, select **Move** in the message, or select **Added** and then **Move to folder**.
5. Select **All feeds** in the sidebar to return to your articles.

<!-- screenshot: discover-topic | Discover in the dashboard with a topic selected and one feed added | desktop, dark theme -->

> **Screenshot placeholder:** Discover in the dashboard with a topic selected and one feed added.

**Add all**, in the first row, adds every feed in the list that you do not have yet. It first shows how many feeds that is and lets you choose the folder. **View and type** (the menu icon) switches between a list and cards, and shows only one type of feed, such as **Podcast**. The same menu sorts the list and switches each live list on or off.

The first page of Discover also has these:

- **Starter packs** are small groups of feeds. The button on a pack adds its feeds to a folder with the name of the pack.
- **Top podcasts** shows the most popular shows on Apple Podcasts in your region.
- **Videos** shows YouTube channels: some that come with the plugin, and small channels from a list that Kagi keeps.
- **New on the Small Web** shows recent posts from independent blogs.

The podcasts, small channels and blog posts are live lists. The plugin loads them from Apple, Kagi and Bear Blog while Discover is open. To stop this, go to **Settings → RSS Dashboard → General → Global feeds** and turn off **Kagi in Discover**, **Apple Podcasts in Discover** or **Bear Blog in Discover**. The menu icon at the top of a topic has the same switches. See [Network use](../reference/Network-use.md#live-lists-in-discover).

After you add a podcast or video feed, the plugin asks whether its new items should go to your [queue](../how-to/Queue-podcasts-and-videos.md). Select **Never show again** to stop the question. To turn it back on, go to **Settings → RSS Dashboard → Media → Queue** and turn on **Ask about the queue after adding a feed**.

You now have two feeds. Go on to [Read and save articles](Read-and-save-articles.md), or read on for two more places to find feeds.

## Browse small independent blogs

_Added in 2.2.0._

1. In Discover, select the **Small Web** topic. A list of recent posts from independent blogs opens. The posts come from Kagi Small Web, whose blogs are chosen by the company behind the Kagi search engine, and from Bear Blog, a blogging service. The topic needs **Kagi in Discover** or **Bear Blog in Discover** to be on.
2. Select a post to read it on its website.
3. Select **Add** to follow the blog.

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
