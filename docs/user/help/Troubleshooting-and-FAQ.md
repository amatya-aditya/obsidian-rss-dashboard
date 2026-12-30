---
type: how-to
since: 1.0.0
verified: 9bb49ab4
covers:
  - src/components/plugin-folder-data-missing-banner.ts
  - src/components/storage-read-only-banner.ts
  - src/services/feed-parser/feed-discovery.ts
  - src/services/feed-parser/feed-errors.ts
  - src/services/feed-parser/feed-fetch.ts
  - src/services/feed-parser/feed-validation.ts
  - src/services/uri-action-handler.ts
  - src/services/youtube-rss-resolver.ts
  - src/utils/full-article-fetch-failure.ts
  - src/utils/full-article-fetch.ts
  - src/utils/proxy-utils.ts
  - src/utils/reader-article-fetch.ts
  - src/views/podcast-player.ts
  - src/views/video-player.ts
---

# Troubleshooting and FAQ

Find your problem below and try the steps in order. If nothing helps, [report a bug](Report-a-bug.md).

## Feeds

### A feed cannot be added

1. Check that the address starts with `http://` or `https://`, and has no spaces.
2. Open the address in a browser. It must be public. RSS Dashboard has no place for a user name and password, so feeds behind a login do not work.
3. Paste the website's address instead, then select **Load**. The plugin looks for a feed on that page.
4. Read the message in **Status**, or the notice that appears when you save:

| Message                                                                                         | What to do                                                                                                                                                                                                         |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `the address is a page with no feed we could find and the CORS proxy is disabled or has no URL` | The page offers no feed. Look for an RSS link on the site                                                                                                                                                          |
| `the direct request failed and the CORS proxy is disabled or has no URL`                        | The site refused or did not answer. Try later, or turn on **Settings → RSS Dashboard → General → Proxy → Enable CORS proxy**. The proxy then sees the feed address: see [Network use](../reference/Network-use.md) |
| `Could not resolve YouTube channel. Please check the URL.`                                      | See [Which YouTube addresses work?](#which-youtube-addresses-work)                                                                                                                                                 |
| `Feed validation passed, however no content detected.`                                          | The feed works but is empty. You can still save it                                                                                                                                                                 |
| `This feed URL already exists`                                                                  | You follow this feed already. Use [sidebar search](../how-to/Search-the-sidebar.md) to find it                                                                                                                     |
| `Another feed operation is in progress. Please try again in a moment.`                          | You see this in **Discover**. Wait until the refresh or import finishes                                                                                                                                            |

### A feed loads but shows no articles

The usual cause is the age limit. A new feed keeps articles from the last 30 days, so a site that publishes rarely can look empty. In that case the dashboard says **Feed refreshed successfully** and how many articles were outside the feed's auto-delete window.

1. Open the feed's menu in the sidebar: right-click the feed, or press and hold it on a touch screen.
2. Select **Edit feed**, then open **Feed options**.
3. Set **Auto delete articles duration** to a longer time or to **Disabled**, and select **Save**.
4. Open the menu again and select **Update feed**.

If the dashboard says **Articles outside your filter**, a filter hides them. Select **Adjust view filters**.

### A feed does not update

1. Look for a warning icon beside the feed in the sidebar. Select it to read the error and to see when the feed was last refreshed.
2. Open the feed's menu and select **Update feed**.
3. Open the feed's address in a browser. If the newest article there is old too, the site has not published anything new.
4. If the error says `status 429`, the site limits how often you can ask. Wait, and choose a longer refresh interval.
5. If the error says `Timed out`, raise **Settings → RSS Dashboard → General → Feed refresh timeout**. The default is 30 seconds.
6. To retry only the feeds that failed, open the menu of the **All feeds** row and select **Retry failed feeds**.

### Do feeds refresh when Obsidian is closed?

No. Feeds refresh only while Obsidian is open, and automatic refresh is off until you turn it on. See [How refresh works](../concepts/How-refresh-works.md). If you run your own FreshRSS server, it can collect articles in the meantime: see [Connect to FreshRSS](../how-to/Connect-to-FreshRSS.md).

### Old articles disappeared

This is retention at work, not a fault. By default a new feed keeps up to 50 articles from the last 30 days. Starred and saved articles are kept, whatever their age. [How retention works](../concepts/How-retention-works.md) explains how to keep more.

### The text of a feed shows wrong characters

_Added in 2.6.0._

Some older feeds, often in Cyrillic, use an encoding that the plugin cannot always detect. Select **Edit feed** in the feed's menu, open **Feed options**, set **Feed encoding** to **Windows-1251**, and save. Then select **Update feed**.

### Can I follow X (Twitter) accounts?

No. X/Twitter and Nitter addresses stopped working in version 2.7.0, because the Nitter service shut down. The **Add feed** window says so if you paste one. A third-party RSS bridge can still give you a feed address.

### A subscribe link shows an error

An `obsidian://rss-dashboard` link shows a notice when something is wrong with it:

- `Missing URI action. Use action=add-feed with a URL parameter.` The `url` part of the link is empty. A link with no `url` part and no action opens the dashboard.
- `Feed URL is malformed. Ensure the url parameter is URL-encoded.` Encode the feed address, for example with `%3A` for `:`.
- `URL must start with http:// or https://`. The link has an incomplete feed address.

[Add your first feed](../get-started/Add-your-first-feed.md#subscribe-from-a-browser-or-another-app) shows the right form.

## Reading

### An article shows only a short summary

Many feeds supply only the first lines. In the Reader, wait a moment and select **Show fetched content** to see the text from the article's own page. To always open that version, turn on **Settings → RSS Dashboard → Display → Show fetched content first**.

If the site needs a subscription or a login, the plugin cannot get the full text. Select **More actions → Open in browser** in the Reader toolbar instead.

### The fetched content does not load

A card at the end of the article says **This is only the feed's text** and gives the reason:

- **The site refused the request.** Some sites block everything that is not a browser. Select **Open in browser**.
- **The page took too long to load.** Select **Try again**. For slow sites, raise **Settings → RSS Dashboard → Article saving → Fetch timeout**. The default is 10 seconds.
- **The linked file isn't an article.** The link leads to a file, such as a PDF. Select **Open in browser**. The plugin does not try this link again.

After any other failure, the plugin does not fetch that article again by itself for 24 hours. You can select **Try again** at any time.

### The video disappears in the fetched version

An article can show a video in **RSS content** and lose it when you select **Show fetched content**. The feed supplied the video. The article's own page often builds its player with a script after the page loads, so the copy that the plugin fetches has no video in it. The plugin never guesses, because the wrong video is worse than none.

Select **Show RSS content** to get the video back, or **More actions → Open in browser** to watch it on the site.

### Opening an article does not mark it as read

This is the default. Turn on **Settings → RSS Dashboard → Display → Automatically mark article "read" upon opening**.

## YouTube

### Why do I see only 15 videos from a channel?

YouTube limits this, not the plugin. A YouTube feed lists only the channel's 15 newest videos, and RSS Dashboard reads those feeds instead of using YouTube's Data API. Older videos never reach the plugin. Videos that you already received stay until [retention](../concepts/How-retention-works.md) removes them.

### Some or all YouTube feeds fail

1. Wait, then refresh. YouTube's feed service sometimes returns errors, such as `status 404` for channels that exist, for hours and then recovers.
2. To refresh only the feeds that failed, open the menu of the **All feeds** row and select **Retry failed feeds**.
3. Open the feed's address in a browser. If it fails there too, the problem is at YouTube.
4. If one channel fails for days, add it again from its channel page.

### Which YouTube addresses work?

- A channel: `https://www.youtube.com/@name`, `/channel/…`, `/c/…` or `/user/…`.
- A feed address: `https://www.youtube.com/feeds/videos.xml?channel_id=…`.

The address of a single video or of a playlist page does not work. If you have an old-style channel name and it fails, open the channel in a browser and copy its `@name` or `/channel/…` address.

### A YouTube video does not play

1. Check your connection.
2. If you block sites or scripts, allow `youtube-nocookie.com`.
3. If YouTube asks you to sign in, or says that the video is unavailable, its owner or YouTube restricts it. Age limits and country limits are common reasons.
4. Select **Watch on YouTube** to open it on the site.

## Podcasts

### An episode does not play

The player shows **Could not play this episode's audio.** when the audio fails.

1. Check your connection, and try another episode of the same show.
2. Open the episode's web page. Some shows need a subscription.
3. If you downloaded the episode, the file may be damaged or gone. Delete the download and get it again.

### Playback stops and starts

[Download the episode](../how-to/Listen-to-podcasts.md#download-an-episode) and play the copy. For a video, choose a lower quality in the player's own menu, or select **Watch on YouTube**.

### Downloaded audio is not in the note

_Added in 2.9.0._

The plugin never writes audio into a note. Add it yourself, as described in [Listen to podcasts](../how-to/Listen-to-podcasts.md#play-a-downloaded-episode-from-a-note):

1. Download the episode, and find the file in `RSS Dashboard/Saved podcasts`, inside a folder with the show's name. If you changed the location, look at **Settings → RSS Dashboard → Media → Podcast audio folder**.
2. Open the note, then drag the file into it from Obsidian's file explorer.

The audio stays on the device that downloaded it and may not sync, so the player in the note can find no file on another device.

## Sync and storage

### Feeds are missing on a second device

1. Stop. Do not add feeds or import anything on the second device yet.
2. Read the alert at the top of the dashboard. If it says **Settings were not found**, sync has probably not finished. The plugin saves nothing in the meantime.
3. Wait until your sync service has delivered the storage folders. "Fully synced" in Obsidian Sync does not prove that. Check that the folders and files are there.
4. Turn RSS Dashboard off and on again in **Settings → Community plugins**.
5. If the feeds are still missing, check the storage location on your first device. A new installation keeps its data inside the plugin's own folder, which **does not sync**. [Sync across devices](../how-to/Sync-across-devices.md) shows how to move it.

### Changes on one device do not reach the other

1. Open **Settings → RSS Dashboard → Storage** on both devices. **Feed storage folder** and **Metadata data.json location** must be the same on both.
2. Use folder names that do not start with a dot. Most sync services skip hidden folders. For example, use `rss-dashboard-data`, not `.rss-dashboard-data`.
3. In Obsidian Sync, check that the settings listed in [Sync across devices](../how-to/Sync-across-devices.md) are on.
4. If only one feed is affected, its file may be too large. Obsidian Sync Standard does not sync files over 5 MB. See [If one feed stops syncing](../how-to/Sync-across-devices.md#if-one-feed-stops-syncing).

### The dashboard says that storage is read-only

_Added in 3.0.0._

Version 3.0 does not write to the two older storage modes. Select **Migrate** in the message to move to the current mode, or **Export** to save a copy of your data first. If sync is still delivering files, storage is also read-only until they arrive. See [Storage modes](../concepts/Storage-modes.md).

## Speed

### Obsidian is slow to start or respond

Obsidian does not wait for your articles when it starts. They load in the background, and an open dashboard shows "Loading articles…" until they are there. With many feeds, the first seconds can still be busy:

1. Close the dashboard before you close Obsidian. The plugin then does not have to draw it right after the start.
2. For busy feeds, lower **Auto delete articles duration** and **Max items limit** in **Feed options**.
3. Delete feeds that you do not read.

## Privacy

### What does the plugin send, and to whom?

There is no tracking, and no account. The plugin contacts the feeds you follow and a few other services. When a direct request fails, third-party proxies can see the address, because the CORS proxy fallback is on by default. [Network use](../reference/Network-use.md) has the full list and says what you can turn off.

## Related pages

- [Report a bug](Report-a-bug.md)
- [Back up and restore](../how-to/Back-up-and-restore.md)
- [Sync across devices](../how-to/Sync-across-devices.md)
- [How refresh works](../concepts/How-refresh-works.md)
- [How retention works](../concepts/How-retention-works.md)
