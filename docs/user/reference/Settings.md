---
type: reference
since: 1.0.0
verified: a8844609
covers: none - a unit test compares the tables with the settings in the code
---

# Settings

This page lists every setting of RSS Dashboard, page by page, with its description in the app and its value on a new installation.

Open the settings at **Settings → RSS Dashboard**, or run one of the **Open settings** [commands](Commands.md). You can also type the name of a setting in the search field of Obsidian's **Settings** window. _Added in 3.0.0._ In the tables below, an empty **Default** means that the row is a button, a list or information, not a setting.

On a phone, **General** also has rows that help you [open the dashboard](../get-started/Add-your-first-feed.md#open-the-dashboard-on-a-phone). They hold no setting, so the tables leave them out.

<!-- generated: settings -->

## General

### View style and locations

| Setting                     | What it does                                                                                                                                                                                                                | Default           |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| Keyboard shortcuts          | Open the reference of the plugin's keyboard shortcuts.                                                                                                                                                                      |                   |
| View style                  | Choose between list, card, and feed view for articles. Options: List view, Card view, Feed view.                                                                                                                            | Card view         |
| Dashboard view location     | Choose where to open the RSS Dashboard. Options: Main view, Right sidebar, Left sidebar.                                                                                                                                    | Main view         |
| Reader view location        | Choose where to open articles/media when clicked. Options: Main view (split), Main view (tab), Right sidebar, Left sidebar, Inline (inside dashboard). Options on phones and tablets: Main view, Inline (inside dashboard). | Main view (split) |
| Saved article open location | Choose where to open saved article files. Options: Main view (split), Right sidebar, Left sidebar, Inline (inside dashboard).                                                                                               | Main view (split) |
| Use web viewer              | Use web viewer core plugin for articles when available.                                                                                                                                                                     | On                |
| Results shown per page      | Number of articles shown per page across all dashboard views. All shows every article on one page. Mixed appears when the views have different sizes from an earlier version; choosing a size sets them all to it.          | 50                |

### Mobile navigation

| Setting              | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                | Default           |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| Swipe between panels | Phones and tablets only. Swipe right to open the sidebar and left to return to the article, and swipe right in the reader to go back to the dashboard. This turns off Obsidian's own swipe gestures, such as swipe-to-open-sidebar, inside this plugin's views and relies on Obsidian internals, so an Obsidian update could change it. If a sidebar reader location is saved from desktop use, mobile opens articles in main view instead. | Off               |
| Swipe article rows   | Phones and tablets only. In list view, swipe an article right to mark it read or unread, and left to star or unstar it. A swipe that starts on an article does not move between panels or open Obsidian's sidebars. Options: Off, Compact list only, All lists.                                                                                                                                                                             | Compact list only |

### Global feeds

| Setting                    | What it does                                                                                                                                                                                                                                                                                       | Default  |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| Auto-refresh interval      | How often to refresh all feeds automatically, in minutes. Off by default. A feed can override this in its edit dialog. A phone or tablet uses at least 60 minutes, even if this value is lower.                                                                                                    | Off      |
| Startup refresh delay      | Delay before the first refresh after Obsidian opens, in seconds. The default is 5. A value that is not a number of zero or more is ignored.                                                                                                                                                        | 5        |
| Feed refresh timeout       | Maximum time for one feed refresh attempt, in seconds. Use 0 for no deadline. Allowed values are 0 or 5 to 120. A feed can override this timeout.                                                                                                                                                  | 30       |
| Max item limit             | Most articles to keep per feed, counted in items. Used for new feeds and as the fallback for feeds without their own limit. The default is 50, and the unlimited option means no limit. Protected articles do not count against it. A phone or tablet uses at most 50 for the feeds you add there. | 50 items |
| Kagi in Discover           | Show small channels and new blog posts from Kagi. Lists are loaded while Discover is open and kept for a day.                                                                                                                                                                                      | On       |
| Apple Podcasts in Discover | Show the top podcasts from Apple. The list is loaded while Discover is open and kept for a day.                                                                                                                                                                                                    | On       |
| Bear Blog in Discover      | Show trending posts from Bear Blog. The list is loaded while Discover is open and kept for a day.                                                                                                                                                                                                  | On       |

### Data retention

| Setting                                  | What it does                                                                                                                                                                                                                                                                             | Default |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| Default auto delete duration (new feeds) | Days to keep articles before auto-delete, for new feeds. The default is 30, and a feed can override it. Auto-delete removes every article older than this cutoff, read or unread, unless a retention protection below applies. This also limits the timeframe window for shown articles. | 1 month |
| Use first-seen date for undated items    | When an article has no publish date (common with some proxied feeds), use the date it was first seen instead of hiding it from sorting and auto-delete. Off by default. Display and filters follow the setting right away; auto-delete uses it on the next feed refresh.                 | Off     |

### Protected from auto-deletion

| Setting                  | What it does                                                                | Default |
| ------------------------ | --------------------------------------------------------------------------- | ------- |
| Protect starred articles | Keep starred articles when retention limits are applied.                    | On      |
| Protect saved articles   | Keep articles saved to your vault when retention limits are applied.        | On      |
| Protect tagged articles  | Keep articles that have at least one tag when retention limits are applied. | Off     |
| Protect unread articles  | Keep unread articles when retention limits are applied.                     | Off     |

### Proxy

| Setting                | What it does                                                                                                                                                                                                                     | Default |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| Enable CORS proxy      | On by default, set to auto. When a direct fetch fails (for example a block on iOS), the plugin retries through a third-party CORS proxy, so the feed or article URL is sent to that proxy. Turn this off to keep fetches direct. | On      |
| Proxy URL              | Base URL of the CORS proxy. The default, auto, tries each built-in proxy in turn when a direct fetch fails, relaying the URL to those third-party services. Pick one proxy or enter your own to use only that.                   | auto    |
| Test proxy connections | Requests https://example.com/ through each proxy: under 2 s is fast, from 2 s to 5 s is slow, and no answer in 5 s is a timeout. Covers full-article fetches only, not feed refresh.                                             |         |

## Storage

### Storage

| Setting             | What it does                                                                                                                                                                                            | Default                   |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| Feed storage mode   | Shard storage v2 is the supported mode.                                                                                                                                                                 | Shard storage v2          |
| Feed storage folder | Vault folder for per-feed shard files. A change takes effect only after you apply it. Adding a '.' prefix to the path will hide the folder. The '.' must be removed for Obsidian sync to work properly. | .rss-dashboard-data/feeds |

### Metadata storage

| Setting                     | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Default |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------- |
| Metadata data.json location | Optional vault folder for metadata data.json. Leave empty to keep metadata in the plugin folder. A change takes effect only when you click Apply metadata location. Article state (user-state.json) is always stored in this folder, or in .rss-dashboard-data when the field is empty, and Shard storage v2 is the only mode that reads it. After you move to a new folder, you can delete the previous data.json and, in v2, user-state.json, or keep them as a backup. Outside v2, an orphaned user-state.json is kept as a backup. Clearing the field moves the vault data.json to the trash after you confirm. Use a folder without a '.' prefix for Obsidian Sync. | Empty   |

### Default folders

| Setting                 | What it does                                                                                          | Default  |
| ----------------------- | ----------------------------------------------------------------------------------------------------- | -------- |
| Default Mastodon folder | Folder for new Mastodon feeds. Existing feeds keep their folder. An empty value means the vault root. | Mastodon |
| Default YouTube folder  | Folder for new YouTube feeds. Existing feeds keep their folder. An empty value means the vault root.  | Videos   |
| Default podcast folder  | Folder for new podcast feeds. Existing feeds keep their folder. An empty value means the vault root.  | Podcasts |
| Default RSS folder      | Folder for new RSS feeds. Existing feeds keep their folder. An empty value means the vault root.      | RSS      |
| Default smallweb folder | Folder for new smallweb feeds. Existing feeds keep their folder. An empty value means the vault root. | Smallweb |
| Reset folder names      | Restore all folder names to their out-of-the-box defaults.                                            |          |

### Deleted articles

| Setting                   | What it does                                                                                                                | Default |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------- |
| Recently deleted articles | A deleted article is deleted on all your devices. For 30 days, you can restore it here, on the device where you deleted it. |         |

### Status and actions

| Setting                     | What it does                                                                                                           | Default |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------- |
| Storage status              | The current storage mode, folders, number of feeds and last repair.                                                    |         |
| Storage health check        | Compare the storage files with your feeds, and copy a report.                                                          |         |
| Leftover article state file | Shown when an article state file remains in a folder that is no longer used.                                           |         |
| Repair storage              | Write the shard files again from the articles loaded on this device. Use it when the health check finds missing files. |         |
| Import and export           | To back up your data or move it to another device, use the Import/Export page of these settings.                       |         |

## Display

### Dashboard

| Setting                                        | What it does                                                                                                                                                                                                                                                                   | Default                      |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------- |
| Show cover images                              | Display cover-image previews in dashboard card and feed views. Turning this off reduces remote image loading and can improve browsing performance.                                                                                                                             | On                           |
| Show fetch all covers button                   | Show a button in the dashboard header that fetches cover images for every card on the page. It needs cover images to be shown.                                                                                                                                                 | On                           |
| Allow image caching                            | Store card and feed preview images locally to improve browsing performance. Each image is limited to one megabyte and uses additional vault storage. RSS Dashboard does not include this cache in feed or settings sync, but a sync tool that copies plugin files may copy it. | Off                          |
| Image cache limit                              | Maximum storage for cached dashboard preview images, in MiB. Lowering this limit removes least-recently-used cached images immediately.                                                                                                                                        | 100                          |
| No cache size limit                            | Do not limit total image-cache storage. The one-megabyte limit for each image still applies.                                                                                                                                                                                   | Off                          |
| Clear image cache                              | Delete the stored preview images. The row shows how much space they use.                                                                                                                                                                                                       |                              |
| Show summary                                   | Display the content summary in card view and feed view.                                                                                                                                                                                                                        | On                           |
| Cards per row                                  | Set card columns in dashboard card view (0 = auto).                                                                                                                                                                                                                            | 0                            |
| Card spacing                                   | Adjust the spacing between cards in dashboard card view.                                                                                                                                                                                                                       | 15                           |
| Article title size                             | Scale the title text in the dashboard article list (card, list, and feed views).                                                                                                                                                                                               | 100                          |
| List density                                   | Choose the row height in list view. Compact shows each article on one line, or as a short title and details on a phone. Options: Comfortable, Compact.                                                                                                                         | Comfortable                  |
| Card press animation                           | Cards shrink slightly while pressed on touch devices.                                                                                                                                                                                                                          | On                           |
| Show filter status bar                         | Show the status bar under the dashboard title, with article counts, the last refresh, and failing feeds.                                                                                                                                                                       | On                           |
| Show version in status bar                     | Display the plugin version, build identifier, and build timestamp in Obsidian's status bar.                                                                                                                                                                                    | Off                          |
| Pagination position                            | Choose whether dashboard pagination appears above or below the articles. Options: Bottom, Top.                                                                                                                                                                                 | Bottom                       |
| Automatically mark article "read" upon opening | When an article is opened, it will be automatically marked as read.                                                                                                                                                                                                            | Off                          |
| Article date display                           | Choose whether article dates are shown as relative ('2 days ago') or absolute ('May 9, 2026, 11:39 AM'). Options: Relative (e.g. '2 days ago'), Absolute (e.g. 'May 9, 2026, 11:39 AM').                                                                                       | Relative (e.g. '2 days ago') |
| Left-handed layout                             | Mirror the article footer in card and feed view so the read action sits within left-thumb reach on the right. This setting is per device. Turning it on here does not change your other devices.                                                                               | Off                          |
| Startup filters                                | Choose which status and tag filters to apply when opening the dashboard. With and, an article must match every selected filter; with or, matching any one is enough. Applying also resets the default filter to all.                                                           | All                          |

### Reader

| Setting                    | What it does                                                                                                                                                                                    | Default       |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| Show fetched content first | Open articles on the fetched page instead of the RSS content once it loads. An article you have already started reading stays on the RSS content. A feed can override this in its feed options. | Off           |
| Font size                  | Choose the reader body font size preset. Options: 80%, 90%, 100%, 110%, 120%, 130%, 150%, 175%, 200%.                                                                                           | 100%          |
| Line height                | Choose the reader line height preset. Options: 100%, 110%, 120%, 130%, 140%, 150%, 160%, 180%, 200%.                                                                                            | 160%          |
| Font                       | Choose the reader font family. Options: Theme default, Serif, Sans, Mono.                                                                                                                       | Theme default |
| Alignment                  | Choose how reader paragraphs align. Options: Justify, Left.                                                                                                                                     | Justify       |
| Paragraph spacing          | Choose the spacing between reader paragraphs. Options: Theme default, Tight, Normal, Loose.                                                                                                     | Theme default |
| Text width                 | Choose how much of the reader's width the text uses. A phone always uses the full width. Options: 50%, 60%, 75%, 90%, 100%.                                                                     | 100%          |
| Reading colors             | Choose the colors of the article. The rest of Obsidian keeps its theme. Options: Theme default, Light, Sepia, Dark.                                                                             | Theme default |
| Reset reader format        | Restore the reader format defaults.                                                                                                                                                             |               |

### Mobile toolbar

| Setting                            | What it does                                                                                                                                                                                                                                                                                          | Default                    |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| Show toolbar in card view (mobile) | Show per-article action buttons in card view on mobile.                                                                                                                                                                                                                                               | On                         |
| Show toolbar in list view          | Show per-article action buttons in list view. Applies when list density is comfortable.                                                                                                                                                                                                               | On                         |
| List toolbar style                 | Choose how action buttons are laid out in list view, on desktop and mobile. Minimal shows only the read toggle; save, star, and tags stay in the right-click menu and the article header. Applies when list density is comfortable. Options: Left grid (2x2), Bottom row, Minimal (read/unread only). | Minimal (read/unread only) |

## Sidebar

### Sidebar

| Setting                             | What it does                                                                                                              | Default |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------- |
| Hide default RSS icon               | Hide the default RSS icon for regular feeds in the sidebar. This also hides the fallback icon on Mastodon feeds.          | Off     |
| Hide empty feeds/no unread articles | Hide feeds in the sidebar if they have zero articles or zero unread articles.                                             | Off     |
| Show feed fetch error badges        | Show a warning icon in the sidebar for feeds that failed to fetch.                                                        | On      |
| Show Queue in the sidebar           | Show the playback queue below All feeds. When this is off, open the queue from the player or with the Open queue command. | On      |

### Unread badges

| Setting         | What it does                                                                                                                                                                                        | Default     |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| All feeds badge | Show the unread count badge on the All feeds row. Use the switch to turn it on or off, then pick its color or type a hex value. The buttons set the colored background, bold, italic and underline. | On, #8e44ad |
| Folders badge   | Show the unread count badge on folder rows. Use the switch to turn it on or off, then pick its color or type a hex value. The buttons set the colored background, bold, italic and underline.       | On, #d85b9f |
| Feeds badge     | Show the unread count badge on feed rows. Use the switch to turn it on or off, then pick its color or type a hex value. The buttons set the colored background, bold, italic and underline.         | On, #8e44ad |

### Icon visibility

| Setting                       | What it does                                                               | Default |
| ----------------------------- | -------------------------------------------------------------------------- | ------- |
| Toolbar icons                 | Choose which icons appear in the sidebar header toolbar and in what order. |         |
| Hide toolbar entirely         | Hide all icons in the sidebar header.                                      | Off     |
| Toggle sidebar                | Show the Toggle sidebar icon in the sidebar header.                        | Off     |
| Discover                      | Show the Discover icon in the sidebar header.                              | On      |
| Divider                       | Show the Divider icon in the sidebar header.                               | On      |
| Add feed                      | Show the Add feed icon in the sidebar header.                              | On      |
| Manage feeds                  | Show the Manage feeds icon in the sidebar header.                          | On      |
| Search                        | Show the Search icon in the sidebar header.                                | On      |
| Tags                          | Show the Tags icon in the sidebar header.                                  | On      |
| Add folder                    | Show the Add folder icon in the sidebar header.                            | On      |
| Sort                          | Show the Sort icon in the sidebar header.                                  | On      |
| Collapse all                  | Show the Collapse all icon in the sidebar header.                          | On      |
| Settings                      | Show the Settings icon in the sidebar header.                              | On      |
| Reset icon order & visibility | Show all toolbar icons again, in the original order.                       |         |

### Feed icons

| Setting                                  | What it does                                                                                                           | Default |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------- |
| YouTube profile images                   | YouTube RSS feeds do not provide channel profile images. Videos will always use the default video play icon.           |         |
| Use site icons/favicons for RSS feeds    | Replace the standard RSS feed icon with the feed's own logo when it has one, otherwise the site favicon.               | Off     |
| Use album/show artwork for Podcast feeds | Replace the standard podcast mic icon with the album/show artwork when one is available.                               | Off     |
| Use profile images for Mastodon feeds    | Replace the standard Mastodon feed icon with the feed profile image when one is available, otherwise the site favicon. | Off     |

### Sidebar padding

| Setting       | What it does                                                  | Default |
| ------------- | ------------------------------------------------------------- | ------- |
| Left padding  | Adjust left padding for folder and feed rows in the sidebar.  | 2       |
| Right padding | Adjust right padding for folder and feed rows in the sidebar. | 2       |

### Row spacing

| Setting                 | What it does                                                          | Default |
| ----------------------- | --------------------------------------------------------------------- | ------- |
| Sidebar row spacing     | Adjust the height between folder and feed rows in the sidebar.        | 10      |
| Sidebar row indentation | Adjust the indentation of feeds nested inside folders in the sidebar. | 20      |

## Media

### Playback progress

| Setting                       | What it does                                                                            | Default |
| ----------------------------- | --------------------------------------------------------------------------------------- | ------- |
| Remember playback progress    | Save and restore podcast and video playback position across reader and plugin restarts. | On      |
| Clear saved playback progress | Remove all remembered podcast and video resume positions stored by the plugin.          |         |

### Queue

| Setting                                 | What it does                                                                                                                                                                                                                     | Default |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| Start the next item automatically       | When a podcast or video finishes, play the next item in the queue.                                                                                                                                                               | On      |
| Ask about the queue after adding a feed | When you add a podcast or video feed in Discover, ask whether its new items go to your queue.                                                                                                                                    | On      |
| Count playing time                      | Count hours listened and watched for the Statistics page in the queue menu. The numbers are saved in your vault, and the plugin sends them nowhere. If you sync your vault, your sync service copies them to your other devices. | Off     |
| Write a history note                    | Add one line for each finished podcast or video. Each device writes its own note, and a new one each month. Open it with History note in the queue menu.                                                                         | Off     |
| History note folder                     | Where the history notes go.                                                                                                                                                                                                      | Empty   |
| Save a note when something finishes     | Save each finished podcast or video with its template, and add the finish date and length as properties.                                                                                                                         | Off     |

### Video player

| Setting          | What it does                                                                                                                                                                         | Default |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------- |
| Video focus mode | Show only the video for YouTube videos and Twitch VODs: hide the description, related videos, watch link and source line. The stored description is kept for search and saved notes. | Off     |

### Podcast player

| Setting                                   | What it does                                                                                                                                                       | Default |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------- |
| Default play speed                        | Default playback speed for podcast episodes. Options: 1x, 2x, 3x, 0.75x, 1.25x, 1.5x, 1.75x, 2.5x.                                                                 | 1x      |
| Show chapter markers on the seek bar      | Markers appear for episodes whose description lists timestamps in a recognized form. Many shows list none, so most episodes have no markers.                       | On      |
| Show the sleep timer band on the seek bar | While a sleep timer is running, the band previews the audio that will play before it stops. Turning this off leaves the timer itself unchanged.                    | On      |
| Player theme                              | Choose a visual theme for the podcast player. Options: Default, Minimal, Gradient, Spotify, Nord, Dracula, Solarized dark, Catppuccin mocha, Gruvbox, Tokyo night. | Default |
| Apple podcast links                       | Apple podcast links show in a podcast's open menu. Off by default.                                                                                                 | Off     |

### Podcast downloads

| Setting                        | What it does                                                                                                                                                                                                   | Default                      |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| Podcast audio folder           | Changing this folder does not move existing downloads. Only audio files inside this folder appear in the table below.                                                                                          | RSS Dashboard/Saved podcasts |
| Automatically delete downloads | Delete podcast audio automatically once it has been on this device longer than the days below. Only audio this device recorded a download for is aged, and an episode you keep is never deleted automatically. | Off                          |
| Days to keep downloads         | Audio older than this many days moves to the trash when Obsidian closes. Between 1 and 365 days.                                                                                                               | 30                           |

### Downloaded podcasts

| Setting             | What it does                                                                                          | Default |
| ------------------- | ----------------------------------------------------------------------------------------------------- | ------- |
| Downloaded podcasts | The podcast audio on this device, by show. See [Listen to podcasts](../how-to/Listen-to-podcasts.md). |         |

### Third-party services

| Setting                  | What it does                                                                                                                                                                                                                                          | Default |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| YouTube terms of service | This plugin uses the YouTube IFrame API for video playback. By using this feature, you agree to be bound by the YouTube terms of service. Playing a video in the reader also contacts Obsidian's embed host (releases.obsidian.md) with the video ID. |         |

## Article saving

### Saving

| Setting              | What it does                                                                                                                                                                                                                                                                                                                                                                  | Default         |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| Save path            | Default folder to save articles. Leave it blank to save to the vault root.                                                                                                                                                                                                                                                                                                    | RSS articles/   |
| Add saved tag        | Automatically add the saved tag to saved articles.                                                                                                                                                                                                                                                                                                                            | On              |
| Default save version | Choose what `{{content}}` saves. RSS content is the feed item's content, falling back to the feed description, then the summary. Fetched content is the article page; if fetching fails, the RSS content is saved and marked as a fallback. `{{content}}` controls placement in the template; `{{summary}}` keeps its existing output. Options: RSS content, Fetched content. | Fetched content |
| Fetch timeout        | Timeout in seconds for fetching full article content (prevents hanging).                                                                                                                                                                                                                                                                                                      | 10              |

### Default template

| Setting                  | What it does                                                                                                                                                                                                        | Default |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| Template precedence      | Article saves use a feed-assigned template first, then the global default saved template, then the standalone fallback below. The saved tag remains a global option; a saved template can set its own save version. |         |
| Default article template | The built-in template. It is used when neither the feed nor the global default saved template sets one.                                                                                                             |         |
| Template actions         | Use the default template for new saves, save it as a named template, reset it, or clear it.                                                                                                                         |         |
| Template variables       | The placeholders you can use in a template. See [Template variables](Template-variables.md).                                                                                                                        |         |

### Saved templates

| Setting         | What it does          | Default |
| --------------- | --------------------- | ------- |
| Saved templates | Your saved templates. |         |

## Rules

### Keyword rules

| Setting              | What it does                                                                                                                                                                                                                                                                                                                                                                                       | Default |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| Keyword rules        | Create global include/exclude keyword rules. Rules are case-insensitive, and per-feed settings can optionally override these global rules.                                                                                                                                                                                                                                                         |         |
| Rule fields          | Each rule can search four fields: title (the article title), preview (the preview text the feed supplied, shown on cards and in the feed view, even when summaries are hidden), content (the article body, or the feed description when there is none), and URL (the article link). Partial matches the keyword anywhere in a field. Exact matches it only as a whole word.                        |         |
| Bypass keyword rules | The bypass keyword rules option in the dashboard filter menu turns off all keyword rules at once, including per-feed rules, so it also passes every article.                                                                                                                                                                                                                                       |         |
| Opening an article   | Opening an article can fetch a page description, which changes the preview text shown on its card. Keyword rules ignore that fetched description: the preview scope matches only the text the feed supplied. Opening an article therefore never changes whether a rule includes or excludes it. Rules are re-checked every time the article list is drawn, and immediately after a rule is edited. |         |

## Highlights

### Highlighting

| Setting                  | What it does                                                         | Default |
| ------------------------ | -------------------------------------------------------------------- | ------- |
| Enable word highlighting | Highlight specified words in article titles, summaries, and content. | Off     |

### Highlight locations

| Setting                          | What it does                                                      | Default |
| -------------------------------- | ----------------------------------------------------------------- | ------- |
| Choose where to apply highlights | The heading of the settings below.                                |         |
| Highlight in titles              | Apply highlights to article titles in the list/card view.         | On      |
| Highlight in summaries           | Apply highlights to article summaries in card view and feed view. | On      |
| Highlight in content             | Apply highlights to article content in reader view.               | On      |

### Highlight words

| Setting             | What it does                                | Default |
| ------------------- | ------------------------------------------- | ------- |
| Highlight word list | Words and phrases to highlight in articles: |         |

### Add new word

| Setting  | What it does                                | Default |
| -------- | ------------------------------------------- | ------- |
| New word | Add a word or phrase to the highlight list. |         |

## Import/Export

### Automatic backups

| Setting            | What it does                                                                                                                                                          | Default |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| How backups work   | Backups go to a folder in your vault, which stays when you uninstall the plugin. There is one copy of each file, and a new backup replaces it.                        |         |
| Back up feed list  | Saves your feeds and folders to feeds.opml.backup when the plugin starts, and again when it closes if they changed.                                                   | Off     |
| Back up everything | Saves settings, feeds, articles and article state to rss-dashboard-portable-bundle.json, once a day. The file can be large, and a synced folder uploads it each time. | Off     |
| Backup folder      | Vault folder for both files. Files already in the old folder stay there.                                                                                              | Empty   |

### Actions

| Setting                   | What it does                                                                             | Default              |
| ------------------------- | ---------------------------------------------------------------------------------------- | -------------------- |
| Import and export actions | Import or export your data. See [Back up and restore](../how-to/Back-up-and-restore.md). | Portable data bundle |

## Tags

### Auto tagging

| Setting                | What it does                                                                                          | Default |
| ---------------------- | ----------------------------------------------------------------------------------------------------- | ------- |
| Tag for video articles | Default tag for RSS articles with detected video content (YouTube feeds use the dedicated tag below). | Video   |
| Default Mastodon tag   | Default tag for Mastodon feeds.                                                                       | None    |
| Default YouTube tag    | Tag used for auto-tagged YouTube content.                                                             | Video   |
| Default podcast tag    | Default tag for podcast episodes.                                                                     | Podcast |
| Default RSS tag        | Default tag for RSS articles.                                                                         | None    |
| Default smallweb tag   | Default tag for smallweb articles.                                                                    | None    |
| Reset tag names        | Restore all tag names to their out-of-the-box defaults.                                               |         |

### Tag shape

| Setting   | What it does                                                                                    | Default |
| --------- | ----------------------------------------------------------------------------------------------- | ------- |
| Tag shape | Sets the corner shape of every tag chip in the dashboard, reader, tag menus, and podcast views. | Pill    |

### Tag appearance defaults

| Setting                    | What it does                                                    | Default |
| -------------------------- | --------------------------------------------------------------- | ------- |
| Background                 | The background color and opacity of new tags.                   | #8a5cf5 |
| Text                       | The text color and opacity of new tags.                         | #ffffff |
| Preview                    | Preview the new defaults here. Nothing changes until you apply. |         |
| Apply tag defaults         | Choose whether existing tags change too, or only new ones.      |         |
| Reset all tags to defaults | Clear every tag's background and text overrides.                |         |

### Tags editor

| Setting     | What it does                    | Default |
| ----------- | ------------------------------- | ------- |
| Tags editor | Add, edit and delete your tags. |         |

## FreshRSS

| Setting                                           | What it does                                                                                                                                  | Default |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| FreshRSS setup guide                              | How to prepare your server, create the secret and connect.                                                                                    |         |
| FreshRSS endpoint                                 | Enter your API endpoint. Changes apply when you test the connection.                                                                          | Empty   |
| SecretStorage reference                           | Link an Obsidian secret that holds your username and API password. Copy the template, paste it into the Secret field and fill in both values. | Empty   |
| Test connection                                   | Save the endpoint and reference, then test the FreshRSS connection.                                                                           |         |
| FreshRSS pull status                              | The most recent FreshRSS pull attempt and successful pull.                                                                                    |         |
| Sync read and starred articles in both directions | Off: RSS Dashboard only downloads from FreshRSS. On: read and starred articles are also exchanged at each refresh.                            | Off     |

## About

| Setting       | What it does                     | Default |
| ------------- | -------------------------------- | ------- |
| RSS Dashboard | The installed version and build. |         |

### About

| Setting     | What it does                       | Default |
| ----------- | ---------------------------------- | ------- |
| Description | A short description of the plugin. |         |

### Links

| Setting         | What it does                | Default |
| --------------- | --------------------------- | ------- |
| GitHub          | Open the repository.        |         |
| Report issue    | Open a new issue on GitHub. |         |
| Discord         | Open the Discord server.    |         |
| Security policy | Open the security policy.   |         |

### Support development

| Setting         | What it does        | Default |
| --------------- | ------------------- | ------- |
| Buy me a coffee | Support the author. |         |
| Ko-fi           | Support the author. |         |

### Other plugins by the author

| Setting               | What it does                 | Default |
| --------------------- | ---------------------------- | ------- |
| Advanced Multi Column | Open the page of the plugin. |         |
| Media Slider          | Open the page of the plugin. |         |
| Zen Space             | Open the page of the plugin. |         |

<!-- end generated -->

## Related pages

- [Commands](Commands.md)
- [Template variables](Template-variables.md)
- [How rules are applied](../concepts/How-rules-are-applied.md)
- [Storage modes](../concepts/Storage-modes.md)
