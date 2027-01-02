<!--
verified: 9bb49ab4
covers:
  - src/services/article-saver.ts
  - src/services/feed-parser/feed-fetch-proxies.ts
  - src/services/feed-parser/feed-fetch.ts
  - src/services/freshrss-request-url-client.ts
  - src/services/media-service.ts
  - src/services/podcast-download-service.ts
  - src/services/user-state-store.ts
  - src/utils/export-utils.ts
  - src/utils/fetch-target-guard.ts
  - src/utils/full-article-fetch.ts
  - src/utils/proxy-health.ts
  - src/utils/proxy-utils.ts
  - src/utils/request-headers.ts
  - src/utils/safe-html.ts
  - src/utils/youtube-embed.ts
  - src/utils/youtube-player-channel.ts
  - src/views/podcast-player.ts
  - src/views/video-player.ts
-->

# Security & Privacy Policy

## Overview

RSS Dashboard is an Obsidian plugin that requires access to certain sensitive Obsidian APIs and user system resources to provide core features. This document explains the security model, why these permissions are necessary, and how we protect user data.

**Current Status**: All features have been audited and permissions are justified by core functionality.

---

## Vault Access

### Vault Read (`vault.read`, `vault.cachedRead`)

**Purpose**: Reading individual vault files from the user's Obsidian vault.

**Used By**:

- **Save Article Feature**: Reads user's vault structure to determine save locations, validate folder permissions, and check for existing article files
- **Shard Storage Model**: Reads modular JSON configuration files that store per-feed metadata and settings

**Data Protection**:

- ✅ **Count playing time** (off by default) saves the hours you listened and watched, and the number of items you finished, per feed and day, in the `playing-time` folder of your vault. The plugin sends these numbers nowhere. A service that syncs your vault copies them like your other files
- ✅ Vault read access is **read-only** — no modifications occur without explicit user action
- ✅ Only accesses files necessary for plugin operation (article destinations, configuration files)
- ✅ No data is transmitted outside the local vault

---

### Vault Write (`vault.modify`, `vault.create`)

**Purpose**: Creating and modifying files in the user's Obsidian vault.

**Used By**:

- **Save Article Feature**: Persists full articles to the vault in user-configured locations. Users can:
  - Choose where saved articles are stored (folder, filename patterns)
  - Control article metadata (date formatting, tags, properties)
  - Decide which articles to save: nothing is saved until you select a save action. There is no switch that turns the feature off
- **Shard Storage Model**: Saves modular JSON configuration files for each feed. This system:
  - Stores feed subscriptions, filter settings, and display preferences
  - Organizes data into individual per-feed files for better version control and conflict resolution
  - Only writes to plugin-managed folders, which include the storage folder and metadata location shown in **Settings → RSS Dashboard → Storage** (not user content)
  - Replaces the previous monolithic `data.json` approach with a more granular storage model

**Data Protection**:

- ✅ Writes are limited to:
  - User-approved article save locations. Timestamps you add to a podcast or video also go into its saved note
  - Plugin configuration directories (`.obsidian/plugins/rss-dashboard/`), including the image cache
  - The **Feed storage folder** and the **Metadata data.json location** in **Settings → RSS Dashboard → Storage**. New installs keep both in a `data` folder inside the plugin folder. Installs from before 2.7.0 keep the folders they had, by default `.rss-dashboard-data` in the vault
  - The new storage folder that **Migrate** creates when it copies a vault to Shard storage v2. The migration window shows it and lets you change it. The suggestion is `RSS Dashboard/Feed storage`, `RSS Dashboard v2/Feed storage` or `.rss-dashboard-data-v2`
  - Your attachment folder, only when you select an export on a device that cannot share or download files, such as Android
  - The podcast audio folder, only when you download an episode (by default `RSS Dashboard/Saved podcasts`)
  - A `keyboard-shortcuts.md` note, only when you select **Save keyboard shortcuts to a vault note** in the shortcut help
- ✅ Users retain full control over saved article content and metadata
- ✅ The plugin does not upload these files
- ✅ Changes are tracked by Obsidian's file system and version control (git/sync integrations)

---

## Clipboard Access

**Purpose**: Copying text to the system clipboard. The plugin never reads the clipboard. When you paste into a field, Obsidian inserts the text.

**Used By**:

- Copying your feed list (OPML), settings or data bundles from the export controls
- Copying an article or feed URL from an article's menu
- Copying template variables, feed error details, a feed's storage address, or the storage health report
- Copying selected Reader content with rendered formulas represented as their retained LaTeX source

**Data Protection**:

- ✅ Clipboard access is **user-initiated** — the plugin only writes to the clipboard when users select a copy control or copy selected Reader content
- ✅ No automatic or background clipboard monitoring
- ✅ Reader Copy preserves selected article content and substitutes rendered formulas with their retained source; it does not monitor or modify the clipboard in the background
- ✅ Users can clear clipboard contents after use via system controls
- ⚠️ Note: Clipboard contents may contain sensitive information. A copied bundle or feed list includes your feed addresses, and some feed addresses contain a private key

---

## External Domain Requests

**Why External Requests Are Needed**:
RSS feeds are hosted on external servers — the plugin must fetch feed content to provide the core RSS reading functionality. Feed servers are chosen by you, so their number depends on your subscriptions. Besides those, the plugin contacts a small, fixed set of third-party services, listed under **Other network requests** below.

### Feed Sources Include:

- Major news outlets (BBC, Reuters, NPR, etc.)
- Technology blogs and publications
- Newsletter platforms (Substack, Medium, etc.)
- YouTube feeds
- Academic publishing sites
- Personal blogs and niche RSS publishers

### Data Sent to External Domains:

- Feed subscription URLs (required to fetch content). If a direct fetch fails and the CORS proxy is on, the feed URL is also sent to the proxy services listed below
- Minimal HTTP metadata (standard HTTP headers, including the User-Agent Obsidian sends)
- **No user credentials** are sent to feed servers or third-party services. The only sign-in details the plugin sends are your FreshRSS ones, to your own server, if you set that up (see **FreshRSS connection** below)
- A feed address can itself contain a private key. The CORS proxy services see that address, so turn the proxy off if you use such feeds
- **No vault content** is sent to external servers

### Request Logging:

- ✅ All feed requests go through standard HTTP/HTTPS protocols
- ✅ RSS Dashboard respects the RSS feed protocol specifications
- ✅ Feed requests can be monitored in browser network tabs when using Developer Tools

### User Control:

- Users choose which feeds to subscribe to
- Users can block/unsubscribe from any feed at any time
- **Feed refresh timeout** in **General** settings limits one feed refresh attempt (default 30 seconds, 0 for no limit). A feed's own options can override it. The **Fetch timeout** in **Article saving** settings (default 10 seconds) limits full-article fetches only, including each proxy attempt
- The CORS proxy fallback can be turned off in **Settings → RSS Dashboard → General → Proxy**. Restart Obsidian afterwards, so that every view uses the change
- Google icon requests for RSS feeds are sent only when **Use site icons/favicons for RSS feeds** is on in **Settings → RSS Dashboard → Sidebar**. It is off by default. Other views also ask Google for icons; see **Google favicons** below
- Feeds can be tested before adding to verify content is appropriate

### Other network requests

Beyond the feeds you subscribe to, RSS Dashboard makes these requests. None of them sends vault content. Only the FreshRSS connection sends credentials, and only to your own server. [Network use](user/reference/Network-use.md) lists the same services, with what triggers each one and how to stop it.

- **CORS proxy fallback (on by default, set to `auto`).** When a direct fetch fails, the plugin retries through third-party proxies, so the feed or article URL is sent to each proxy it tries.
  - _Feeds:_ the plugin tries AllOrigins, CodeTabs, isomorphic-git, ThingProxy and RSS2JSON in turn. On Android, feed refreshes try only AllOrigins. That is with **Proxy URL** set to `auto`. If you pick a single proxy or enter your own, feed refreshes, feed icon lookups, feed previews and Pocket Casts links use only that one (`feedProxyFromSettings` in `src/utils/proxy-utils.ts`, `src/services/feed-parser/feed-fetch-proxies.ts`)
  - _Articles:_ the plugin uses the proxy you select. With `auto`, it uses AllOrigins, CodeTabs, isomorphic-git and ThingProxy, tries the ones that have been working first, and skips one for a few minutes after it fails three times in a row. That record is kept in memory for the session only and sends no extra requests (`src/utils/proxy-utils.ts`, `src/utils/proxy-health.ts`, [ADR 0038](adr/0038-rank-cors-proxies-from-passive-session-health.md))
  - _To stop it:_ turn off **Enable CORS proxy** in **Settings → RSS Dashboard → General → Proxy**, then restart Obsidian. With **Proxy URL** empty, no proxy is used either
- **On-demand proxy check (Settings → RSS Dashboard → General → Proxy).** **Test all proxies** and **Test selected proxy** send one request per proxy to the fixed neutral page `https://example.com/`, and nothing at all until you press a button. The target is never a configured feed URL, an article URL, or browsing history, so repeated presses send the same synthetic request rather than a reading target. Results are held in memory for the session only (`src/utils/proxy-check.ts`, `src/settings/proxy-check-controls.ts`)
- **RSS2JSON preview fallback.** When a feed preview cannot be fetched directly, the Add feed dialog sends the feed URL to `api.rss2json.com`. It does this only while **Enable CORS proxy** is on and **Proxy URL** is `auto`; with a single proxy selected, it asks that proxy instead (`src/services/feed-parser/feed-preview.ts`)
- **Google favicons.** Site icons are requested from `www.google.com/s2/favicons` with a site's domain name (`src/utils/favicon-utils.ts`). This happens in these cases:
  - Mastodon feeds with no profile picture to show, by default
  - RSS feeds with no logo of their own, only when **Use site icons/favicons for RSS feeds** is on (**Settings → RSS Dashboard → Sidebar**, off by default)
  - RSS feeds whose own logo is a wide banner, on the dark theme, when that same setting is on
  - The sites shown in Discover, only when that same setting is on. For the built-in feeds, the pictures come from a fixed list in the plugin, mostly from Google and a few from other image hosts such as `i.scdn.co`, so this sends nothing about your own feeds. When the setting is off, Discover shows the first letter of each name (`src/views/discover-avatar.ts`)
- **Feed icons.** A feed's logo or site icon is downloaded a second time in each session, from the same address, to read its colors (`src/utils/icon-contrast.ts`)
- **iTunes Search and Lookup.** Podcast links are resolved through `itunes.apple.com`, sending the podcast name or ID (`src/services/feed-parser/podcast-platform-resolver.ts`, `src/services/apple-podcasts-service.ts`). A Pocket Casts link that iTunes cannot match is sent to the CORS proxies when the proxy is on
- **Live lists in Discover.** While Discover is open, it loads the podcast chart from `rss.marketingtools.apple.com` and `itunes.apple.com` (sending the region of the system language), Kagi's channel list from `raw.githubusercontent.com`, and recent blog posts from `kagi.com` and `bearblog.dev`. Each list is kept on the device for a day. To stop one source, turn off **Kagi in Discover**, **Apple Podcasts in Discover** or **Bear Blog in Discover** in **Settings → RSS Dashboard → General → Global feeds**, or in the menu at the top of a topic in Discover (`src/discover/live-sources.ts`, `src/discover/live-list.ts`, `src/discover/source-switches.ts`). When you add a Kagi blog, the plugin looks for its feed with HEAD and GET requests to that blog (`src/views/discover-adder.ts`)
- **Mastodon profiles.** Adding a Mastodon profile fetches the profile page from its server to find the feed (`src/services/mastodon-service.ts`)
- **YouTube.** Video thumbnails come from `img.youtube.com`. Adding a channel by handle or custom name fetches the channel page from `www.youtube.com` to read the channel ID, with no `User-Agent` override (see [ADR 0025](adr/0025-identify-outbound-requests-as-obsidian.md)). Playback uses the `www.youtube-nocookie.com` player. On most devices that player loads inside a page that Obsidian hosts at `releases.obsidian.md`, because YouTube refuses to play when embedded directly in the app. Both get the video ID and, if you have a saved position, that position as the start time (`src/services/media-service.ts`, `src/services/youtube-rss-resolver.ts`, `src/utils/youtube-player-source.ts`)
- **Twitch.** A Twitch VOD item (a `twitch.tv/videos/<id>` link) or live channel item (a `twitch.tv/<channel>` link) plays `player.twitch.tv` in an iframe, or in a `<webview>` on Obsidian desktop 1.16 and later, where Twitch's framing policy blocks an iframe. On iOS no player loads, and the Reader shows a link to Twitch instead. The webview keeps its cookies in its own `persist:rss-dashboard-twitch` partition, and Obsidian sandboxes it. Links in the player can open a new window, which Obsidian allows only for web addresses and after a click or key press. The player URL is built only from the numeric VOD ID or the validated channel login (letters, digits and underscores, up to 25), with `localhost` and `obsidian.md` as the embedding `parent`. A live channel starts muted. Nothing is requested from Twitch until you open the video, and playback progress is not tracked (`src/utils/twitch-embed.ts`, `src/utils/twitch-player-element.ts`, `src/views/video-player.ts`)
- **Publisher-hosted images and audio.** Article images, podcast audio and artwork are loaded from the publisher's servers. If you turn on **Allow image caching** (off by default), preview images are cached under the plugin folder (`src/services/preview-image-cache.ts`). Podcast episodes are downloaded only when you select a download action
- **FreshRSS.** If you connect a FreshRSS server, the plugin signs in to it and downloads your subscriptions and articles. See **FreshRSS connection** below
- **What's New images.** The What's New popup loads its images from `raw.githubusercontent.com` (see **Release Images** below)

### FreshRSS connection

The FreshRSS connection is off until you set it up in **Settings → RSS Dashboard → FreshRSS**. It connects to one server, at the address you enter. Only `https` addresses are accepted.

**What is stored, and where:**

- Your API password stays in Obsidian's SecretStorage, with your username, in an entry that you create and manage. The plugin reads the entry and never writes to it
- The plugin's settings hold only the server address, the name of that entry, the connection status and the times of the last pulls. Settings bundles and synced settings can carry the entry's name, but never its value ([ADR 0039](adr/0039-use-user-managed-secretstorage-references.md))
- `freshrss-state.json`, in your metadata folder, holds the server address, your FreshRSS username, and the links between local and FreshRSS feeds and articles. It holds no password. After you switch accounts, the earlier account's file stays beside it under a name that starts with `freshrss-state.quarantine-`. If the metadata folder syncs, so do these files
- The session token that the server returns is kept in memory only

**What is sent, and when:**

- Your username and API password go to your server to sign in. After that, requests for your account details, subscriptions and articles carry the session token
- This happens when you select **Test connection**, when you refresh the dashboard or a feed that comes from FreshRSS, and at each automatic refresh if you set **Auto-refresh interval**
- The connection is one-way unless you turn on **Sync read and starred articles in both directions**. Read marks and stars that you change are then sent at each refresh. Tags and saved articles are never sent ([ADR 0061](adr/0061-sync-read-and-starred-with-freshrss-on-request.md))
- FreshRSS requests never go through the CORS proxies

To stop it, delete the entry from Obsidian's SecretStorage. Without it, the plugin sends nothing to the server. See [Connect to FreshRSS](user/how-to/Connect-to-FreshRSS.md).

---

## Network Security

**HTTPS Support**: ✅ All feed requests support HTTPS encryption

- Feeds are fetched over secure connections when available
- Feed URLs are validated before making requests

**Feed Validation**:

- Feeds are parsed according to RSS/Atom specifications
- Invalid or malformed feeds are handled gracefully: the feed shows an error message instead of loading

**Release Images**: ✅ HTTPS only

- The What's New popup loads its note's images from GitHub (`raw.githubusercontent.com`) over HTTPS when the popup opens
- The note text itself is bundled with the plugin and needs no network access
- An image that fails to load is hidden; the note text is unaffected

**No Telemetry**: ✅

- RSS Dashboard does **not** collect usage data
- No analytics or tracking of user activity
- No plugin behavior is reported to external services

---

## YouTube Embeds and Terms

RSS Dashboard resolves YouTube feed items to a canonical `videoId`, renders the embedded player through Privacy Enhanced Mode (`https://www.youtube-nocookie.com/embed/...`), and provides a standard **Watch on YouTube** link that opens the original video in your browser or native YouTube app. On most devices, the player is loaded through Obsidian's own video page at `releases.obsidian.md`, which receives the same video ID and start position.

The plugin does not add YouTube download features, background audio-only playback, or ad-blocking behavior around the embedded player.

YouTube embeds and API usage are subject to:

- [YouTube API Services Terms of Service](https://developers.google.com/youtube/terms/api-services-terms-of-service)
- [YouTube Terms of Service](https://www.youtube.com/t/terms)

---

## Media Playback Progress Tracking

### What This Feature Does (Plain English)

When you watch a YouTube video or listen to a podcast in the RSS Dashboard, the plugin remembers where you stopped. When you come back and play the same video or episode again, it automatically resumes from where you left off instead of starting from the beginning.

This is exactly like how YouTube remembers your watch position on YouTube.com — it's a convenience feature so you don't lose your place.

### How It Works (In Plain Terms)

1. **When you play a video or podcast**, the plugin periodically records your current playback position (timestamp) and the total duration
2. **When you pause or stop**, the plugin saves this position in its own data files in your vault
3. **When you reopen the same item**, the plugin checks if saved progress exists and jumps to that position
4. **When you reopen a YouTube video**, the saved position is sent to the YouTube player as the start time in its address, so the video can begin there. For podcasts, the position is not sent on its own. When you resume, the podcast host may see which part of the audio file is requested

### What Data Is Saved

Only this minimal information per video/podcast:

- **Position**: How many seconds in (e.g., "5:30 into a 60-minute podcast")
- **Duration**: Total length of the media
- **Last Updated**: When this progress was last saved

**What is NOT saved:**

- Video/episode titles
- Subscription information
- Listening habits or patterns
- Any personally identifiable information

### Storage Location

Progress is stored in the same place on desktop and mobile:

- **Shard storage v2**: in `user-state.json`, in your metadata folder. Recent changes are first written to a small journal in the plugin folder on that device (`device-local/user-state-journal.jsonl`), which protects them if Obsidian closes unexpectedly or a sync tool brings back an older file. The journal keeps saved changes for up to 30 days
- **Legacy JSON and Shard storage v1**: these are read-only from version 3.0. Positions that were already saved still work, but new ones are discarded when the session ends

Older versions kept podcast progress in the app's local storage. The plugin moves it into its own files at startup.

### Privacy & Compliance

✅ **One transmission only** — for YouTube videos, the saved position goes to the player as a start time. The plugin sends progress data nowhere else

✅ **Not user tracking** — the plugin doesn't track your behavior, viewing habits, or usage patterns

✅ **User-controlled** — you can clear progress manually (**Settings → RSS Dashboard → Media → Clear saved playback progress**) or turn off **Remember playback progress**

✅ **Limited third-party access** — YouTube, and the Obsidian page that hosts its player, receive the start position of a video you reopen. Like any player, YouTube also sees what you watch in it

✅ **Synced like other vault data** — if you use Obsidian Sync/iCloud/other sync services, progress syncs with the same encryption/security as your other vault data

### For Obsidian Compliance

This feature does **not** constitute "user behavior tracking" or "analytics" as defined by Obsidian's policies because:

- No usage statistics or aggregated behavior data is collected
- Data is not analyzed for patterns or insights
- The only value that leaves the device is a video's start position, which the YouTube player needs to resume
- It is not collected or reported to the plugin's developers
- It is purely functional state necessary for the media player's operation

---

## Media Progress Tracking (Technical Details)

### Architecture

**Video Player (YouTube)**

- Listens to the player's own position reports through the YouTube IFrame message channel (`src/utils/youtube-player-channel.ts`). Nothing is saved until the player reports a position
- Reports the current position every 5 seconds during playback, and skips a position that moved less than 1 second
- On pause/ended/destroy, or when another video loads, reports with the `flush=true` flag

**Podcast Player (HTML5 Audio)**

- Tracks `play` and `pause` events on `<audio>` element
- Reports the current playback position every 1 second during playback, except in the first and last 3 seconds of an episode
- Legacy `localStorage` migration: on startup, `rss-podcast-progress` entries are moved to the stored articles

### Data Structure

```typescript
interface PlaybackProgress {
  position: number;          // Current time in seconds
  duration: number;          // Total duration in seconds
  lastUpdated: number;       // Unix timestamp of last update
}

// Attached to each FeedItem
feedItem.playbackProgress?: PlaybackProgress;
```

### Storage Flow

1. **Update triggered** → `VideoPlayer.saveProgress()` / `PodcastPlayer.saveProgress()`
2. **Calls callback** → `onPlaybackProgress(item, position, duration, flush)`
3. **Plugin receives** → `updatePlaybackProgress()` in main plugin class
4. **Updates item** → Sets `item.playbackProgress = { position, duration, lastUpdated }`
5. **Journals the change** → `settingsStore.recordPlaybackProgressChange()` groups changes for 500 ms, then appends them to the device-local journal
6. **Queues the save** → `queueArticleStateSave()` groups article-state changes and writes `user-state.json`. If `flush=true`, pending writes start at once

### Migration (Startup)

On plugin load, `migrateMediaProgressOnStartup()` checks for legacy `localStorage` entries:

- Runs only when **Remember playback progress** is on and the vault can be written to
- Reads the `rss-podcast-progress` key through Obsidian's `loadLocalStorage()`
- Matches entries by item GUID
- Copies to `playbackProgress` on matching items that have none
- Persists via `saveSettings()`
- Clears legacy storage

### Debouncing Strategy

- **During playback**: Positions are reported every 5 seconds (video) or every second (audio). The journal groups them by article for 500 ms, and the article-state save groups them for 2 seconds
- **On pause/ended**: Immediate flush with `flush=true` to save the last position
- **On destroy**: Final flush to persist remaining progress before cleanup

This prevents thrashing the vault adapter during long playback sessions while ensuring data is reasonably fresh.

### Testing Coverage

- `test_files/unit/views/video-player.test.ts` — resume position, saved positions reported by the player
- `test_files/unit/views/podcast-player.test.ts` — play/pause tracking, flush on pause
- Integration with settings persistence verified across test suite

---

## Build & Distribution

**Build Verification**: ✅ GitHub artifact attestations

- Every release built by the release workflow attests `main.js`, `styles.css`, and `manifest.json` with signed build provenance, which ties each file to the commit and workflow run that built it
- Each release also has a signed software bill of materials (SPDX) listing the third-party packages bundled into `main.js`, attested against the same files. It is stored in the attestation, not attached to the release; add `--format json` to the second command below to read it
- To verify a downloaded release file with the [GitHub CLI](https://cli.github.com/):

  ```bash
  gh attestation verify main.js --repo amatya-aditya/obsidian-rss-dashboard
  gh attestation verify main.js --repo amatya-aditya/obsidian-rss-dashboard --predicate-type https://spdx.dev/Document/v2.3
  ```

  The first command checks build provenance, the second the SBOM attestation. Releases published before the SBOM was added carry provenance only.

**Obfuscation**: Status: Not used

- Source code is available in this public repository
- Compiled plugin code is not obfuscated — developers can inspect the build

**Dependency Security**: ✅

- Dependencies are regularly updated; Dependabot opens weekly version-update pull requests
- Pull requests and releases fail on high or critical `npm audit` findings, except for current, time-limited entries in [`scripts/npm-audit-exceptions.json`](../scripts/npm-audit-exceptions.json); production dependencies remain under the strict audit (`.github/workflows/test.yml` and `.github/workflows/release.yml`)
- See `package.json` for complete dependency list

---

## Malware & Vulnerability Scans

**Current Status**: Scans not yet available from Obsidian security infrastructure

**Code Safety**:

- ✅ All code is open-source and publicly available
- ✅ Code reviews are conducted before merging changes
- ✅ TypeScript provides type safety and compile-time error detection
- ✅ ESLint runs the `eslint-plugin-obsidianmd` rules (Obsidian plugin guidelines) with TypeScript-aware checks; it is a code-quality check, not a security scanner

**Responsible Disclosure**: See **Report a vulnerability** below.

---

## Report a vulnerability

Please report a security problem in private, not in a public issue.

1. Open the [private vulnerability report form](https://github.com/amatya-aditya/obsidian-rss-dashboard/security/advisories/new). You need a GitHub account.
2. Describe the problem, the steps to reproduce it, and the RSS Dashboard and Obsidian versions you use.
3. Remove passwords, private feed addresses and personal notes from anything you attach.

Only you and the maintainers can see the report. If you cannot use the form, ask a maintainer for a private contact on [Discord](https://discord.gg/9bu7V9BBbs), without details of the problem.

---

## Data Retention

**Plugin Data**:

- All plugin data (feeds, settings, shard storage files) is stored locally in your vault
- Data is **only** synchronized if you use Obsidian Sync or another vault sync service
- RSS Dashboard does not upload your data to a backup service
- Automatic backups are off by default. When you turn them on in **Settings → RSS Dashboard → Import/Export → Automatic backups**, the plugin writes a feed list (`feeds.opml.backup`) and a full copy of your data (`rss-dashboard-portable-bundle.json`) to a folder in your vault, `rss-dashboard-backups` unless you choose another. A sync service that carries your vault can carry them too. The FreshRSS username and password are not in them
- Uninstalling the plugin deletes the plugin folder, with any data stored there. The backup folder stays

**Articles**:

- Articles fetched from RSS feeds are stored on disk, in your feed storage folder. They stay there after Obsidian restarts
- Your retention limits remove older articles, by default 50 articles for each feed and 30 days. See [How retention works](user/concepts/How-retention-works.md)
- Saved articles remain in your vault according to your save settings

---

## Permissions Summary Table

| Permission       | Feature                               | Risk Level | User Control             |
| ---------------- | ------------------------------------- | ---------- | ------------------------ |
| Vault Read       | Save article, shard storage           | Low        | Configured in settings   |
| Vault Write      | Save article, shard storage, progress | Medium     | Configured in settings   |
| Clipboard Access | Copy exports, links and reports       | Low        | User-initiated only      |
| Network Requests | Fetch RSS feeds, FreshRSS sign-in     | Medium     | Feed choice, settings    |
| External Domains | RSS feed sources, listed services     | Medium     | Feed selection, settings |
| Media Progress   | Video/podcast playback positions      | Low        | Can be turned off        |

---

## Recommendations for Users

### Best Practices:

1. **Review your feed subscriptions regularly** — unsubscribe from feeds you no longer read
2. **Choose what you save** — the plugin saves an article to your vault only when you select a save action
3. **Enable vault sync carefully** — consider the privacy implications of syncing articles to cloud services
4. **Monitor clipboard contents** — remember that clipboard data may persist outside Obsidian
5. **Keep Obsidian updated** — security updates from Obsidian core are important for your security

### Privacy Considerations:

- RSS feeds are fetched from external servers — feed publishers can see your IP address
- If you use Obsidian Sync or iCloud, your articles/feeds may be transmitted to cloud services
- Saved articles containing sensitive information should be encrypted or kept offline

---

## Future Improvements

- [x] GitHub artifact attestation for release verification
- [x] Automated dependency vulnerability scanning in CI/CD (`npm audit` gates)
- [x] Attested software bill of materials (SBOM) for releases
- [ ] Malware scanning integration
- [ ] Detailed request logging option (opt-in)
- [ ] Feed-level security warnings for untrusted sources

---

## Questions or Concerns?

If you have questions about this security policy or concerns about data privacy, please:

1. Open an issue on GitHub: https://github.com/amatya-aditya/obsidian-rss-dashboard/issues
2. Review the source code: https://github.com/amatya-aditya/obsidian-rss-dashboard
3. To report a security problem, follow **Report a vulnerability** above instead of opening an issue
4. View our latest scorecard compliance on our Community page: https://community.obsidian.md/plugins/rss-dashboard

---

**Last Updated**: December 24, 2026  
**Document Version**: 1.0  
**Plugin**: RSS Dashboard for Obsidian
