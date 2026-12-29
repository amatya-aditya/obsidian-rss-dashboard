---
type: reference
since: 1.0.0
verified: 9bb49ab4
covers:
  - src/discover/live-sources.ts
  - src/services/apple-podcasts-service.ts
  - src/services/feed-parser/feed-fetch-direct.ts
  - src/services/feed-parser/feed-fetch-proxies.ts
  - src/services/feed-parser/feed-fetch.ts
  - src/services/feed-parser/podcast-platform-resolver.ts
  - src/services/freshrss-request-url-client.ts
  - src/services/image-cache-service.ts
  - src/services/mastodon-service.ts
  - src/services/page-cover-image-service.ts
  - src/services/youtube-rss-resolver.ts
  - src/utils/favicon-utils.ts
  - src/utils/icon-contrast.ts
  - src/utils/fetch-target-guard.ts
  - src/utils/full-article-fetch.ts
  - src/utils/proxy-health.ts
  - src/utils/proxy-utils.ts
  - src/utils/request-headers.ts
  - src/views/discover-avatar.ts
  - src/views/discover-feed-page.ts
  - src/views/discover-small-web.ts
  - src/views/video-player.ts
---

# Network use

This page lists every service that RSS Dashboard can contact, what makes it do so, what it sends, and how to stop it.

- **No telemetry.** The plugin has no analytics, usage tracking or crash reporting.
- **No account needed.** The only sign-in details that the plugin ever sends are your FreshRSS ones, to your own server, if you set that up.
- **Your notes are never sent.** Nothing from your vault is uploaded.

Any server that you contact sees your IP address, as it does when you open a website. This page does not repeat that in every row.

## How requests identify themselves

The plugin does not pretend to be a web browser and does not add its own name. Requests carry the identification that Obsidian sends. Full-article requests also say that they prefer English.

## Used by default

These work without changing any setting.

### Feeds and articles

| Contacts                                               | When                                                                                                                                 | What is sent                                        | How to stop it                                                                                               |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| **Feed websites**                                      | You add, preview, edit, import or refresh a feed                                                                                     | A request for the feed address                      | Delete the feed. Timed refresh is off unless you set **Auto-refresh interval**.                              |
| **The same websites, other addresses**                 | A feed address does not work, or is a web page. The plugin looks for the feed on that site, and tries both `http` and `https`.       | Requests for the page and for common feed addresses | Use the exact feed address                                                                                   |
| **Article websites**                                   | You open an article in the Reader, save one with the full text, or fetch a cover                                                     | A request for the article's web address             | No setting stops this when you open an article. For saving, set **Default save version** to **RSS content**. |
| **Images and media in articles**, from their own hosts | A cover, article image, podcast cover, podcast episode or video is shown or played. Opening an episode already loads its first part. | A request for the file                              | Turn off **Show cover images** for covers in the article list. No setting stops images in the Reader.        |

Some articles are not fetched when you open them:

- Videos and podcast episodes.
- Some newsletters that already include the full text. Select **Show fetched content** to fetch the page.
- Pages that failed in the last 24 hours. Select **Try again** to fetch the page.
- Links that lead to a file, such as a PDF.
- Imported starred articles. Select **Fetch now** to fetch the page.

### Backup routes for blocked websites

**Enable CORS proxy** is on by default. When a feed cannot be loaded directly, or a website refuses a request for an article, the plugin asks these services in turn to fetch it. **Each service that it asks sees the address of the feed or article.** The plugin always tries the website directly first.

| Service        | Host                      | Used for                                              |
| -------------- | ------------------------- | ----------------------------------------------------- |
| AllOrigins     | `api.allorigins.win`      | Feeds and articles                                    |
| CodeTabs       | `api.codetabs.com`        | Feeds and articles                                    |
| Isomorphic-Git | `cors.isomorphic-git.org` | Feeds and articles                                    |
| ThingProxy     | `thingproxy.freeboard.io` | Feeds and articles                                    |
| RSS2JSON       | `api.rss2json.com`        | Feeds, and articles if you choose it in **Proxy URL** |
| Your own       | The address you enter     | Feeds, articles and Pocket Casts links                |

To stop all of these, turn off **Settings → RSS Dashboard → General → Proxy → Enable CORS proxy**, then restart Obsidian.

> [!IMPORTANT]
> The table shows what happens while **Proxy URL** is `auto`. If you choose one service or enter your own, the plugin asks only that one, for feeds and for articles. If **Proxy URL** is empty, it asks none. With `auto` on Android, feed refreshes try only AllOrigins. If a feed address is private, for example because it contains a personal key, turn the proxy off.

**Test all proxies** and **Test selected proxy** ask each service for `https://example.com/`. They run only when you select them, and never send your feeds. _Added in 2.8.0._

### Icons and pictures

| Contacts                                     | When                                                                              | What is sent                       | How to stop it                                                                                          |
| -------------------------------------------- | --------------------------------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------- |
| **Google**, `www.google.com`, for site icons | You have a Mastodon feed with no profile picture to show                          | The Mastodon server's name         | No setting. Turning on **Use profile images for Mastodon feeds** avoids it when the feed has a picture. |
| **YouTube**, `img.youtube.com`               | A YouTube item is shown with its thumbnail                                        | The video's ID                     | Turn off **Show cover images** for the article list                                                     |
| **GitHub**, `raw.githubusercontent.com`      | The What's New window opens after an update, or from **About**. _Added in 2.7.0._ | A request for the window's picture | No setting                                                                                              |

Feed logos and site icons are requested a second time in each session, from the same address, so the plugin can see whether one is too dark for the dark theme.

### Live lists in Discover

_Added in 3.0.0._ While Discover is open, the plugin loads these public lists. It keeps each one on your device for a day. The requests contain nothing about you or your feeds, except the region in the first row. To stop one, turn off **Kagi in Discover**, **Apple Podcasts in Discover** or **Bear Blog in Discover** in **Settings → RSS Dashboard → General → Global feeds**, or in the menu at the top of a topic in Discover.

| Contacts                                                         | When              | What is sent                                                                                                                          |
| ---------------------------------------------------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| **Apple**, `rss.marketingtools.apple.com` and `itunes.apple.com` | You open Discover | The region of your system language, such as `us`, to get the podcast chart of that region. Then the IDs of the podcasts in the chart. |
| **GitHub**, `raw.githubusercontent.com`                          | You open Discover | A request for Kagi's list of small YouTube channels                                                                                   |
| **Kagi Small Web**, `kagi.com`                                   | You open Discover | A request for the list of recent posts                                                                                                |
| **Bear Blog**, `bearblog.dev`                                    | You open Discover | A request for the list of popular posts                                                                                               |

## Used only when you use the feature

| Contacts                                          | When                                                                                                        | What is sent                                               | How to stop it                                                             |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------- |
| **YouTube**, `www.youtube.com`                    | You add a channel by its name or handle, or refresh a YouTube feed                                          | The channel's name or ID                                   | Do not add YouTube feeds                                                   |
| **YouTube player**, `www.youtube-nocookie.com`    | You open a video item. A video inside an article loads only when you play it.                               | The video's ID, and your saved position if there is one    | Do not open the video                                                      |
| **Obsidian's video page**, `releases.obsidian.md` | The same as the YouTube player. On most devices, the player loads through this page, which Obsidian runs.   | The same as the YouTube player                             | Do not open the video                                                      |
| **Twitch**, `player.twitch.tv`                    | You open a Twitch video or live channel. _Added in 2.8.0._                                                  | The video's ID or the channel's name                       | Do not open the video                                                      |
| **iTunes**, `itunes.apple.com`                    | You add a podcast with an Apple Podcasts or Pocket Casts link, or select Apple Podcasts in the podcast menu | The podcast's name or ID                                   | Use the podcast's feed address. **Apple podcast links** is off by default. |
| **Pocket Casts**, through the backup routes above | You add a podcast with a Pocket Casts link that iTunes cannot match                                         | The link                                                   | Turn off **Enable CORS proxy**                                             |
| **Mastodon servers**                              | You add a Mastodon profile                                                                                  | A request for the profile page                             | Do not add Mastodon profiles                                               |
| **Blogs in the Small Web topic**                  | You add a blog                                                                                              | Requests for the blog's page and for common feed addresses | Do not add blogs from this topic                                           |
| **Feed websites in Discover**                     | You select a feed to see its latest articles, or add it                                                     | A request for the feed address                             | Do not select the feed                                                     |
| **Podcast hosts**, for downloads                  | You download an episode. _Added in 2.9.0._                                                                  | A request for the audio file                               | Do not download episodes                                                   |
| **Your browser**                                  | You select a link, such as **Watch on YouTube**, or a link on the About page                                | Whatever your browser sends                                | Do not select the link                                                     |

If you have installed the separate Webpage HTML Export plugin, **Use web viewer** (on by default) can hand an article's address to it. What happens then is up to that plugin.

## Off until you turn it on

| Contacts                                                                          | Setting                                                      | What is sent                                                                                                                                                         |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Google**, `www.google.com`, for site icons                                      | **Use site icons/favicons for RSS feeds**, in **Sidebar**    | The website name of each RSS feed that has no logo of its own, or, on the dark theme, a wide banner for a logo. Other logos are requested from the feed's publisher. |
| **Google** and a few other image hosts such as `i.scdn.co`, for icons in Discover | **Use site icons/favicons for RSS feeds**, in **Sidebar**    | The names of the sites shown. For the built-in feeds, they come from a fixed list in the plugin, so this sends nothing about your own feeds.                         |
| **Podcast hosts**, for artwork                                                    | **Use album/show artwork for Podcast feeds**, in **Sidebar** | A request for the picture                                                                                                                                            |
| **Mastodon servers**, for profile pictures                                        | **Use profile images for Mastodon feeds**, in **Sidebar**    | A request for the picture                                                                                                                                            |
| **Image hosts**, for saved covers                                                 | **Allow image caching**, in **Display**. _Added in 2.6.0._   | One request for each cover, which is then kept on your device                                                                                                        |
| **Your FreshRSS server**                                                          | The FreshRSS connection. _Added in 3.0.0._                   | Your username and API password to sign in, then requests for your feeds and articles. Only `https` addresses are accepted.                                           |

FreshRSS is contacted when you select **Test connection**, when you refresh the dashboard or a feed that comes from FreshRSS, and at each automatic refresh if you set **Auto-refresh interval**. The plugin only reads from the server, unless you turn on **Sync read and starred articles in both directions**. It then also sends your read marks and stars at each refresh. See [Connect to FreshRSS](../how-to/Connect-to-FreshRSS.md).

## Contact as few services as possible

1. In **General**, turn off **Enable CORS proxy**, then restart Obsidian. Feeds that block direct requests stop updating.
2. In **Sidebar**, leave the three feed icon settings above turned off.
3. In **Display**, turn off **Show cover images**.
4. Leave **Auto-refresh interval** off, and refresh when you choose.
5. In **General**, turn off **Kagi in Discover**, **Apple Podcasts in Discover** and **Bear Blog in Discover**.

## Related pages

- [How refresh works](../concepts/How-refresh-works.md)
- [Connect to FreshRSS](../how-to/Connect-to-FreshRSS.md)
- [Storage modes](../concepts/Storage-modes.md)
- [Troubleshooting and FAQ](../help/Troubleshooting-and-FAQ.md)
