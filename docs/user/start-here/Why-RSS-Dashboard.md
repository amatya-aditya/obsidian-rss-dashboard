---
type: concept
since: 1.0.0
verified: a39ca281
covers: none - explains the purpose of the plugin, and each feature has its own page
---

# Why RSS Dashboard

RSS Dashboard keeps your reading in the same place as your notes. This page compares it with typical hosted readers, and says plainly what the plugin sends over the network.

## Compared with typical hosted readers

A hosted reader is a web service that collects your feeds on its own servers. Services differ, so the last column says what is often true, not what is always true.

| What matters            | RSS Dashboard                                                                                                       | Typical hosted readers                                           |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Open source             | Yes, under the [MIT license](../../../LICENSE)                                                                      | Often closed source                                              |
| Free                    | Yes. There is no paid tier. [Donations](../../../README.md#support-development) are optional                        | Often free up to a limit, then a subscription                    |
| No account              | Yes. You [install the plugin](../get-started/Install.md) and add feeds                                              | Often need an account                                            |
| Data in your vault      | Yes. Feeds, articles and tags are files inside your vault folder. See [Storage modes](../concepts/Storage-modes.md) | Often kept on the provider's servers                             |
| No ads                  | Yes. The plugin adds [no ads](../../../README.md#what-is-rss-dashboard)                                             | Often show ads on free plans                                     |
| No tracking             | Yes. There is [no telemetry or analytics](../../SECURITY.md#network-security)                                       | Often record some usage data                                     |
| Offline after a refresh | Yes, for text the feeds supplied. See [what works offline](#what-works-offline)                                     | Often need a connection, or limit offline reading to an app      |
| Built into Obsidian     | Yes. You read, tag and [save articles as notes](../get-started/Read-and-save-articles.md) in one window             | Often a separate site or app, with an export or integration step |

## What "no tracking" means

The plugin does not collect usage data or report what you do. It still uses the network, and some requests reach third parties:

- **Feed requests** go to the server of each feed you follow. Article pages, images, audio and video come from their publishers or hosts. Like any website, those servers can see your IP address.
- **The CORS proxy fallback** is on by default. When a feed cannot be loaded directly, or a site refuses a request for an article, the plugin retries through third-party proxies, which then see that address. To stop this, turn off **Settings → RSS Dashboard → General → Proxy → Enable CORS proxy**, then restart Obsidian.
- **Favicon lookups** send a feed's domain name to Google's favicon service. Site icons for ordinary RSS feeds are off by default. Mastodon feeds without a profile image can also use this service.

[Network use](../reference/Network-use.md) lists every service, what triggers it and how to turn it off.

The "no ads" row is about the plugin. A publisher can still put sponsored text in its own feed.

## What works offline

After a refresh, these work without a connection:

- Browse, filter, sort and search the articles already in the dashboard.
- Read the text that the feed supplied. The Reader calls it **RSS content**.
- Mark articles as read, star them and tag them.
- Save an article to a note. If the article page cannot be fetched, the note holds the RSS content.
- Play podcast episodes that you downloaded to this device. _Added in 2.9.0._

These need a connection:

- Refreshing or adding feeds.
- **Fetched content**, which the Reader takes from the article's own page each time.
- Images. Only preview images in card and feed view can be stored on the device, and only after you turn on **Settings → RSS Dashboard → Display → Allow image caching**.
- YouTube and Twitch videos, and podcast episodes that you did not download.

## What a hosted reader can do that this cannot

- **Refresh while Obsidian is closed.** RSS Dashboard refreshes feeds only while Obsidian is open. A server that you run yourself can fill the gap: see [Connect to FreshRSS](../how-to/Connect-to-FreshRSS.md).
- **Sync by itself.** Your data moves between devices only if you [set up sync](../how-to/Sync-across-devices.md) for your vault.

## Related pages

- [Install](../get-started/Install.md)
- [Network use](../reference/Network-use.md)
- [Storage modes](../concepts/Storage-modes.md)
- [Security and privacy policy](../../SECURITY.md)
