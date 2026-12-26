---
id: vocabulary
type: architecture-design
status: active
title: Domain vocabulary — the plugin's user-facing terms
parent: goals
tags: [domain, vocabulary]
verified: 9bb49ab4
covers:
  - src/services/article-filters.ts
  - src/services/feed-storage-repository.ts
  - src/services/feed-storage-shard.ts
  - src/services/freshrss-normal-refresh.ts
  - src/services/highlight-service.ts
  - src/services/keyword-auto-read-service.ts
  - src/services/keyword-filter-service.ts
  - src/services/metadata-location.ts
  - src/services/podcast-deletion-queue.ts
  - src/services/podcast-download-inventory.ts
  - src/services/podcast-download-paths.ts
  - src/services/podcast-download-retention.ts
  - src/services/podcast-download-service.ts
  - src/services/settings-store.ts
  - src/services/sidebar-search-service.ts
  - src/services/storage-cleanup.ts
  - src/services/storage-defaults.ts
  - src/services/storage-health-check.ts
  - src/services/tag-applier.ts
  - src/services/user-state-journal.ts
  - src/services/user-state-store.ts
  - src/settings/tab-names.ts
  - src/utils/save-version.ts
  - src/views/podcast-notes.ts
  - src/views/podcast-player.ts
---

# RSS Dashboard

The vocabulary used for user-facing RSS Dashboard behavior, including its podcast player.

## Accessibility

**Plugin accessibility scope**:
The RSS Dashboard views, controls, and content whose interaction and presentation the plugin owns across desktop, mobile, and popout use. Obsidian's host interface and third-party article content are outside that direct scope, though their integration and known barriers still matter to users.
_Avoid_: Obsidian accessibility (unqualified), all content

## Article footer

**Article footer**:
The row at the bottom of an article in card view and feed view that holds the article's action buttons (read, save, star, tags) and its date. In the standard layout the buttons come first at the left, with Mark read leftmost, and the date sits at the right. List view has its own footer arrangements and is not covered by this term.
_Avoid_: Card footer (when feed view is also meant), toolbar (the buttons alone)

**Article action button**:
One of the per-article controls for reading, saving, starring, or managing tags, available in Dashboard card, feed, and list presentations and in Reader views. Its action and selected-state meaning stay consistent across presentations, while its size and placement follow the containing view.
_Avoid_: Article footer (the row), favorite button (use star button)

**Mirrored footer**:
The [[Article footer]] with its order reversed: Mark read at the far right, the other buttons extending leftward from it, and the date at the left. Offered as the "Left-handed layout" setting, kept per device. Mark read stays the first footer Tab stop, so keyboard focus starts at the primary action and moves leftward through the other buttons.
_Avoid_: Left-handed mode, RTL layout, flipped footer

## Podcast player

**Active episode**:
The episode currently loaded in the podcast player's audio element. It anchors the visible episode-list range whenever the player selects or advances to an episode.
_Avoid_: Current article, selected row

**Audio URL**:
The publisher-provided URL for an article's audio media. In templates, `{{audioUrl}}` expands to this URL when available and is empty when unavailable; it identifies the source address, not a downloaded local copy.
_Avoid_: Downloaded audio, local audio file

**Downloaded audio**:
The episode's audio bytes stored in the [[Podcast audio folder]] of this vault, played through the host's resource URL for that file. New files use a recognized audio suffix from the URL or the enclosure's MIME type; playback also checks the exact path used by older downloads. The audio is gone when its current or legacy path is deleted, moved out of the folder, renamed, or removed by sync. See [ADR 0051](docs/adr/0051-mime-aware-podcast-download-paths.md).
_Avoid_: Local audio file, cached audio, offline copy

**Podcast audio folder**:
The vault folder, set in Media settings, that downloaded episodes are written into and the only folder the [[Downloaded podcasts list]] looks in. Changing it affects future downloads only; audio already downloaded stays where it is.
_Avoid_: Download folder, podcast folder (unqualified), Saved podcasts (the last segment of the default path)

**Playback source**:
Which of the two audio addresses the podcast player's audio element currently holds: its [[Audio URL]] (`Stream`) or its [[Downloaded audio]] (`Local`). It is read from the element, not inferred from whether a file exists.
_Avoid_: Download status, offline mode

**Feed directory**:
A folder inside the [[Podcast audio folder]] named after the feed's title at the moment an episode was downloaded. It is the [[Downloaded podcasts list]]'s grouping axis and may no longer match the feed's current title.
_Avoid_: Podcast folder, show folder, feed name

**Downloaded podcasts list**:
The Media settings list of the audio files found on this device beneath the [[Podcast audio folder]], grouped by [[Feed directory]], under its own _Downloaded podcasts_ heading. It includes a legacy non-audio-suffix path when a known episode derives that exact old path or the device has a download-time record for the existing file. Five rows show per show with one control to reveal the rest; each row shows the day and title, its [[Retention countdown]] when the rule can age it, a Keep action that becomes Kept, and a Delete that becomes Undo, and a checkbox on the row and on the show feeds one bulk delete. It shows the files on disk: no relink, no rescan, and it can only be deleted from, never edited. See [ADR 0051](docs/adr/0051-mime-aware-podcast-download-paths.md).
_Avoid_: Download manager, offline library, downloaded table, playlist

**Download time**:
When this device finished writing a file's audio into the [[Podcast audio folder]], recorded per file for the [[Podcast download retention]] rule. It is not a record of what the [[Downloaded podcasts list]] shows: a file without one is still listed, and only a file with one may ever be aged automatically.
_Avoid_: Download date, cached at, file date, modified time

**Podcast download retention**:
The opt-in rule, set in Podcast downloads, that queues a downloaded episode for the trash once this device has held it for the configured number of days — 1 to 365, default 30, with the rule off by default and off the only way to disable it. It reads only the [[Download time]] and respects a [[Kept download]], so audio this device did not download is never aged. It queues through the same pending-delete set manual deletion uses, so a file it expires can still be undone until Obsidian closes.
_Avoid_: Auto-delete (unqualified), cleanup policy, podcast expiry setting, TTL

**Retention countdown**:
The muted suffix a [[Downloaded podcasts list]] row shows beside its title while [[Podcast download retention]] is on: `3 days left` counted in whole days, `tomorrow` when 24 to 48 hours are left, `today` inside the final 24 hours, and `expired` once past due. A row with no [[Download time]] and a [[Kept download]] show none.
_Avoid_: Expiry date, time remaining, age

**Kept download**:
A downloaded episode the listener marked Keep in the [[Downloaded podcasts list]], recorded on this device beside its [[Download time]]. It exempts the file from [[Podcast download retention]] only: the episode stays listed and counted, and Delete or Delete selected still removes it.
_Avoid_: Favourite, protected, locked, pinned, excluded

**Episode list**:
A bounded, ordered set of episode rows from one feed. It is read-only and does not imply a saved or customizable playlist.
_Avoid_: Playlist, queue

**Chapter list**:
The ordered, titled start times of the [[Active episode]], read from the timestamps in the episode's notes text. A list needs at least three ascending timestamps inside the episode's duration; anything shorter is treated as no chapters.
_Avoid_: Timestamps (the raw text), table of contents

**Chapter marker**:
A read-only tick on the player's seek bar at one chapter's start, built from the [[Chapter list]]. Activating it seeks to that start and leaves play or pause as it was; its preview shows the start time, title, and chapter length as plain text. Distinct from a [[Note marker]].
_Avoid_: Bookmark, tick (unqualified), chapter button

**Note marker**:
A tick on the seek bar that comes from a timestamp in the user's own saved note rather than from the publisher. Defined by the media-notes ticket (#1357); this term reserves the name so it is never confused with a [[Chapter marker]].
_Avoid_: Chapter marker (the publisher-supplied kind), bookmark

**Sleep timer**:
A player setting that stops playback either after a set time (timed) or at the end of the [[Active episode]]. A timed sleep timer counts wall-clock time, keeps running while playback is paused, and is unaffected by playback speed.
_Avoid_: Auto-stop, countdown

**Sleep timer band**:
The part of the seek bar from the playhead to the point where an active [[Sleep timer]] is projected to stop playback, drawn in the sleep timer's colour beside the played fill. It is a projection, clamped to the [[Active episode]], and is recalculated on play, seek and speed change.
_Avoid_: Sleep timer overlay, expiry marker, timer bar

**Episode order**:
The current sequence of episodes after the player's selected sort or shuffle behavior has been applied. It determines an episode's before and after neighbors.
_Avoid_: Publication order, feed order

**Episode-list browsing**:
Loading or viewing a bounded range of episodes without changing the active episode or audio playback.
_Avoid_: Skipping, episode navigation

**Incremental loading**:
Adding the next bounded batch of episode rows to the rendered list. It preserves responsive performance for feeds with thousands of locally stored episodes.
_Avoid_: Full-list rendering, unbounded scrolling

## Video subscriptions

**YouTube channel feed**:
An RSS Dashboard subscription to one public YouTube channel's uploads; each item represents a video published by that channel.
_Avoid_: YouTube playlist feed

## Feed refresh

**Feed refresh timeout**:
The deadline for refreshing one feed, measured from the start of its refresh attempt and covering its initial fetch and fallback requests. A feed inherits the global timeout unless it has a per-feed override; zero means no Dashboard-imposed deadline, and this setting applies to later refreshes rather than the initial import fetch.
_Avoid_: Auto-refresh interval, refresh frequency

**FreshRSS-linked feed**:
An RSS Dashboard feed that receives articles through its matching subscription in FreshRSS. Its placement, retention, and article state belong to RSS Dashboard, except that read and starred state is shared with FreshRSS while two-way sync is on.
_Avoid_: Synced feed, FreshRSS account

## Sidebar feed management

**Per-feed refresh status**:
The transient status of one feed within a refresh batch: queued, actively fetching, or settled. A settled feed has completed fetch, parse, and in-memory merge successfully, or has recorded its fetch failure, and must no longer display an in-progress indicator even while other feeds continue. The batch persists settings once after all feeds settle.
_Avoid_: Global refresh status, fetch progress

**Global refresh batch**:
One user-initiated refresh of the eligible feed set. It remains active until every selected feed has settled; its progress control is independent of each [[Per-feed refresh status]].
_Avoid_: Feed refresh, all feeds spinner

**Global feed operation**:
A cancellable operation over many feeds whose progress and Stop control appear on the sidebar's All feeds row: a refresh of all feeds (started by the user or by the schedule), or adding feeds from Discover or an OPML import and fetching their articles. It shares one lock with every other refresh of several feeds: a new one the user starts is refused with a notice, and a scheduled refresh waits until the lock is free. See [ADR 0015](docs/adr/0015-main-ts-decomposition.md).
_Avoid_: Global operation (unqualified), bulk job, background task

**Sidebar selection**:
The active group of feeds and folders selected in the sidebar via click, modifier-click, or range-selection.
_Avoid_: Active feeds, multi-selection target, highlighted list

**Batch move**:
Relocating multiple selected feeds or folders together into a target destination folder or root in a single operation.
_Avoid_: Bulk drag, mass reorder, multi-drop

**Feed error**:
A stored, user-readable message recording why a feed last failed, shown on its sidebar row and in the feed's details dialog. Two kinds: a [[Refresh failure]] and an [[Import failure]]. One feed holds at most one of each.
_Avoid_: Fetch error (unqualified), refresh error (when either kind is meant)

**Refresh failure**:
The [[Feed error]] from the most recent failed fetch, stored on `lastFetchError`, cleared on the next successful fetch.
_Avoid_: Fetch error (when only the refresh kind is meant)

**Import failure**:
The [[Feed error]] from the feed's most recent failed background import, stored on `importError` alongside `importStatus` `failed` or `timed_out`; cleared by a successful import or refresh.
_Avoid_: Fetch error, import error (when the concept is meant)

**Failing feed**:
A feed currently holding a [[Refresh failure]] and/or an [[Import failure]]. Counted once however many kinds it holds. Storage-health warnings are not feed errors.
_Avoid_: Failed feed (when only a fetch failure is meant)

**Feed error dialog**:
The dialog presenting one feed's refresh details and its [[Feed error]]s, with a copy action. Opened from the sidebar error badge, or from the feed's `Refresh details` and `View fetch error` menu items; titled `Feed error` from the badge and `View fetch error`, and `Refresh details` from the `Refresh details` item.
_Avoid_: Fetch error dialog, refresh details modal (when the merged dialog is meant)

## Sidebar search

**Sidebar search**:
A search over the sidebar's feeds, folders, and individual tags. It does not search article titles or article body text. The hamburger menu has a separate [[Dashboard article search]].
_Avoid_: Global search, full-text search

**Sidebar search qualifier**:
An optional `feed:`, `folder:`, or `tag:` prefix that narrows sidebar search to that category. For Dashboard tags, `tag:Saved` and `tag:#Saved` refer to the same tag; matching tags also reveal feeds carrying them. A [[Regex search expression]] can be used as the qualifier's value.
_Avoid_: Required search prefix, tag operator (when describing the general Dashboard qualifier)

**Regex search expression**:
A slash-delimited, JavaScript-flavored pattern used by [[Dashboard article search]] or [[Sidebar search]], optionally followed by supported flags such as `i` for case-insensitive matching. In sidebar search, a [[Sidebar search qualifier]] can restrict the values it matches.
_Avoid_: Regex mode (there is no separate mode toggle), regular-expression dialect (when naming this feature)

## Dashboard article search

**Dashboard article search**:
A plain or [[Regex search expression]] over article titles in the current dashboard scope, either the current page or all eligible articles in the current view. It applies only when submitted with Enter, as in Obsidian's core Search; submitting or clearing an empty query removes the search.
_Avoid_: Sidebar search, global search

**Search draft**:
The query, scope, and [[Match case]] setting currently being edited for [[Dashboard article search]]. Changing a nonempty draft does not change visible results until it is submitted.
_Avoid_: Applied article search, search results

**Applied article search**:
The submitted title query, scope, and [[Match case]] setting currently filtering the dashboard's article results. It remains in effect while a new nonempty [[Search draft]] is edited, and is replaced on submission or cleared when the query becomes empty or the navigation context changes.
_Avoid_: Search draft, live query

**Match case**:
A [[Dashboard article search]] option that makes plain-text matching case-sensitive; off by default, plain text ignores case. It does not apply to a [[Regex search expression]], whose own flags alone decide case sensitivity. It is part of the [[Search draft]], so changing it takes effect only on submission, and it returns to off when the navigation context changes.
_Avoid_: Case-sensitive mode, regex case flag

**Search options**:
The rows a search field's Search settings toggle shows or hides. For [[Dashboard article search]] they are the [[Query breakdown]] and the scope selector. For [[Sidebar search]] they are the operator hint while the field is empty, then the [[Query breakdown]] and the match counts. The open state is one saved preference shared by both, closed by default; while closed the scope keeps its last value.
_Avoid_: Search settings menu, Search explanation, explain search terms

**Query breakdown**:
An inline description of the query in a search field: whether it is plain text or a [[Regex search expression]], and its pattern and flags. For [[Dashboard article search]] it describes the [[Search draft]] and [[Match case]], and leaves out the scope, which the scope selector below it shows. For [[Sidebar search]] it names any qualifier, and match counts follow it; the Dashboard has none there, because its stats row counts the matches. It is shown while [[Search options]] are open and never changes results.
_Avoid_: Search explanation, search help

## Reader view

**Reader view**:
RSS Dashboard's article-reading experience, including dedicated views and the inline presentation inside the dashboard. Use a location-qualified term when the specific presentation matters. Opening an article in the web browser leaves the plugin and is not a Reader view.
_Avoid_: Dashboard preview, inline article preview, dedicated Reader view (when referring to the general experience)

**RSS content**:
The article content supplied by the subscribed feed, including RSS, Atom, and JSON Feed. It may already contain the complete article. The Reader uses this label to distinguish the feed-provided version from [[Fetched content]], not to imply a summary or incomplete version. Distinct from [[Feed content]], the existing storage term. See [ADR 0022](docs/adr/0022-rss-first-reader-content-selection.md).
_Avoid_: Partial content, summary (when naming the reading version), Feed content (the storage term)

**Fetched content**:
The article content extracted from the linked page, offered as another reading version alongside [[RSS content]]. The source label does not promise a complete, longer, or better article; extraction may produce less useful content than the feed provides. See [ADR 0022](docs/adr/0022-rss-first-reader-content-selection.md).
_Avoid_: Full content, full article (when naming the reading version), complete version

**Fetched content first**:
The opt-in choice to open an article on its [[Fetched content]] once the page loads. The **Show fetched content first** setting (off by default) applies it to every feed, and a feed's **Article content shown first** option overrides it. The [[RSS content]] shows while the page loads. A reader who has already started reading stays on the RSS content and gets the **Show fetched content** button instead. See [ADR 0022](docs/adr/0022-rss-first-reader-content-selection.md).
_Avoid_: Fetched by default, automatic full article

**Reader view location**:
The setting that chooses where clicked articles and media open: [[Reader view (main split)]], [[Reader view (main tab)]], [[Reader view (right sidebar)]], [[Reader view (left sidebar)]], or [[Reader view (inline)]]. On mobile it offers only the main view and inline. The separate [[Saved article open location]] setting offers the same locations except the main tab.
_Avoid_: Reader view (unqualified when a location matters), article location

**Reader view (main split)**:
A dedicated Reader view opened in a split in Obsidian's main view area. This is the default "Main view (split)" option in Reader view location settings.
_Avoid_: Main Reader (when the setting label matters)

**Reader view (main tab)**:
A dedicated Reader view opened as a tab in Obsidian's main view area. This corresponds to the "Main view (tab)" option in Reader view location settings.

**Last closed Main Reader article**:
The most recently closed article from a [[Reader view (main split)]], remembered for the current plugin session so a dashboard swipe-left can reopen it in a new Reader tab. Closing another Main Reader replaces it; the close route does not matter.
_Avoid_: Last Reader (ambiguous about location and whether the view or article is remembered)

**Reader view (right sidebar)**:
The Reader view presentation opened in Obsidian's right sidebar.
_Avoid_: Right Reader, sidebar preview

**Reader view (left sidebar)**:
The Reader view presentation opened in Obsidian's left sidebar.
_Avoid_: Left Reader, sidebar preview

**Reader view (inline)**:
The article-reading presentation rendered inside the dashboard view instead of a separate Obsidian view. It is also available as a Saved article open location.
_Avoid_: Inline article preview, inline reader (when a precise term is needed)

**Reader reading position**:
The current location within the article body shown by a [[Reader view]], distinct from the dashboard article-list position. Preserving it keeps the reader on the same part of the article while read, star, or tag state changes are applied.
_Avoid_: Scroll position (when referring to the article rather than the dashboard list)

**Saved article open location**:
The setting that chooses where a saved article opens: [[Reader view (main split)]], [[Reader view (right sidebar)]], [[Reader view (left sidebar)]], or [[Reader view (inline)]].
_Avoid_: Reader view location (when referring to this separate setting)

**Reader lightbox**:
The modal overlay presented over the reader view to display an article or hero image in its full resolution with pan and zoom capabilities.
_Avoid_: Modal dialog, photo popup, preview card, photo gallery

**Full-resolution image source**:
The unconstrained original media URL extracted by resolving direct image links, selecting the highest-resolution candidate in a srcset, or stripping CDN resize transformations.
_Avoid_: Thumbnail, cached preview, compressed version

**Remote image load failure**:
A third-party image resource that the host application cannot load. By itself, this does not mean the plugin failed; the host may report the resource failure independently.
_Avoid_: Plugin image error

**Video placeholder**:
The click-to-play block the Reader shows in place of a recognized YouTube embed before the reader plays it: a play control, the video's title, and a [[Video embed|Watch on YouTube]] button-styled link. Nothing is requested from YouTube or Obsidian's embed host until the reader chooses to play. Also the reusable unit the fetched version can place when a page names a video.
_Avoid_: Video thumbnail, preview card, embedded player

**Video embed**:
A recognized YouTube video played inline in article content, built only from the validated 11-character video ID through Obsidian's embed host; the feed's own iframe markup is never copied. Shown in the Reader's [[RSS content]] and in [[Reader view (inline)]]. The "Watch on YouTube" link sits beneath the player as the always-working fallback. Unchanged in [[Fetched content]]. A [[Saved note]] does not hold this unit: the save writes a native Markdown video embed that Obsidian renders itself, with the watch link beside it. A video item saves that same native embed, led by the item's own validated video ID rather than by feed markup.
_Avoid_: iframe passthrough, inline iframe

**Full-view video player**:
The Reader's dedicated player for a YouTube feed item (the Reader's video view), shown instead of article content. It plays through the same https embed host as a [[Video embed]] and keeps a "Watch on YouTube" link beneath it. It resumes from a saved position through the host's `start` parameter, and saves new progress from the exact position the nested player reports. Until the player reports, it saves nothing. See [ADR 0030](docs/adr/0030-read-video-progress-from-the-nested-player-frame.md). Distinct from a [[Video embed]], which appears inside article content.
_Avoid_: YouTube player (unqualified), embedded player

## Full-article fetch

**Site-specific extractor**:
Code that builds the [[Fetched content]] of one site's pages from data the fetched page already carries, where Readability finds no usable article. It reads only the page the fetch returned: no extra request, no added header. When the data is absent it returns nothing and the Readability output is used unchanged. Its result is trusted, so the Reader's 200-character substantial-body gate does not apply to it. Current extractors: GitHub issue pages and Bluesky post pages. See [ADR 0037](docs/adr/0037-read-site-specific-content-only-from-the-fetched-page.md).
_Avoid_: Scraper, site parser, special case

**Blocked fetch**:
A [[Fetched content]] fetch the site refused with a bot challenge (a WAF or bot check) instead of serving the page, so the Reader keeps [[RSS content]] and offers Try again. Reported as a fetch failure with its own message, never as a paywall. See [ADR 0034](docs/adr/0034-treat-a-bot-challenge-as-a-blocked-fetch.md).
_Avoid_: Restricted fetch, paywalled, 403 error, bot check

**Restricted fetch**:
A [[Fetched content]] fetch the site answered as a content or auth gate, so the Reader keeps [[RSS content]] and shows the restriction banner. Distinct from a [[Blocked fetch]], where the site's own bot check refused the request rather than a gate on its content.
_Avoid_: Paywalled fetch, blocked fetch (a different refusal)

## Article state

**Starred state**:
A per-article boolean, independent of tags, toggled solely by the star action. The filled star is its only visual indicator. Never derived from, or used to derive, any tag. See [ADR 0011](docs/adr/0011-decouple-starred-state-from-tags.md).
_Avoid_: Favorite, bookmarked, pinned

**Article tag**:
A user-assigned classification on an article, normally added or removed through a tag action; the [[Saved tag]] is an exception cleared with Saved state. A tag named "Favorite" or "Starred" carries no reserved meaning and behaves like any other ordinary tag. See [ADR 0011](docs/adr/0011-decouple-starred-state-from-tags.md).
_Avoid_: Label (reserved for imported Inoreader labels; see [[Label-derived tag]])

## Saving articles

**Default save**:
Saving an article to a note with the resolved folder and template and no per-save overrides. [[Default save version]] decides which version the note holds.
_Avoid_: Quick save, simple save

**Default save version**:
The setting that decides which version a save writes: [[RSS content]] (the feed item's content, falling back to the feed description, then the summary) or [[Fetched content]] (the article page, falling back to RSS content when the fetch fails). A save surface names the version its save will write; the version is switched in this setting or in a saved template's [[Save version]] field, never per save. See [ADR 0022](docs/adr/0022-rss-first-reader-content-selection.md).
_Avoid_: Save full content (the retired toggle), full content

**Custom save**:
A one-time save where the user chooses the folder, template, and filename pattern in the save dialog. It may also change the feed's template assignment. Offered on every Save button beside [[Default save]]; the keyboard save action is always a Default save.
_Avoid_: Advanced save, save as

**Save a copy**:
A Custom save of an already-saved article that writes a new note beside the associated one instead of rewriting it: the article keeps its association with the original note, and the copy records no saved state, no association change and no feed-template assignment. Its confirm button reads "Save copy", and only an article that is already saved is offered it. A first save is a [[Custom save]], never a copy. The save surface carries that intent — the dialog never infers it from the article, and the saver never decides it — because a plain save of a saved article deliberately updates the associated note ([ADR 0018](docs/adr/0018-generate-safe-article-filenames-from-template-patterns.md)). See [#1948](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1948).
_Avoid_: Save as, duplicate, copy save

**Save version**:
Which version of an article a save writes, and so what the saved note holds. The [[Default save version]] setting decides it, optionally overridden by the [[Saved template]] applied to the article. A note records the version it holds through the `{{contentSource}}` row, which names the version written rather than the version requested: a Fetched content save that fell back to the feed item's own text records [[RSS content]]. The row is written only when the template that saved the note holds `{{contentSource}}`, so a [[Default article template]] saved before the row existed records it once the user adds the variable or resets the template. See [ADR 0029](docs/adr/0029-record-the-version-a-save-wrote-in-the-note.md).
_Avoid_: Full content (the retired toggle), summary mode

**Saved template**:
A named reusable article-note body with per-template save options such as a folder and filename pattern.

**Global default template**:
The saved template selected for article saves that have no feed-specific template assignment.

**Default article template**:
The editable fallback note template used for article saves that have no feed-assigned or global default saved template.
_Avoid_: global template (when referring to this fallback rather than a saved template).

**Feed-assigned template**:
A saved template selected for future article saves from one configured feed. It takes precedence over the global default for that feed.

**Filename pattern**:
An optional saved-template expression that produces the filename stem for an article note, using supported article metadata placeholders but not the article body.

**Filename stem**:
The sanitized filename portion before the automatically added `.md` extension.

**Filename pattern override**:
A one-save replacement for the selected saved template's filename pattern. It changes the name used for that saved note without changing the saved template.

**Saved note**:
A vault note associated with a feed article through the article's save action.
_Avoid_: Saved article (when referring to the note rather than the feed article), article backup

**Long-form date**:
The human-readable date with a month name used by saved-note templates for the article date, first-seen timestamp, or save date. It follows the runtime's default locale independently of Obsidian's configured interface language.
_Avoid_: Date format (which also includes numeric, ISO, and custom-format values)

**Saved-note association**:
The recorded relationship between a feed article and its current saved note. An observed rename or move preserves that relationship; opening a saved note does not establish a different association by matching its filename.
_Avoid_: Filename match, recovered article

**Saved state**:
The article state recording its association with a saved note. A missing association, observed note deletion, or confirmed absence during an explicit saved-note open clears it; unobserved changes can leave it stale.
_Avoid_: Backed up, protected forever

**Saved tag**:
The case-insensitive Saved article-tag assignment used as a convenience indicator for saved articles. It is cleared with Saved state, including manually assigned variants, because assignment provenance is not distinguished.
_Avoid_: Saved state (the tag is a separate indicator), starred tag

**Tag definition**:
A named tag in the available-tag collection, with a color and which can be assigned to articles. Deleting a tag definition from a tag-management control also removes its [[Tag assignment|assignments]] from every article, and its name from folder and feed auto-tags, feed-type defaults and saved tag filters. See [ADR 0020](docs/adr/0020-keep-tag-changes-consistent-across-reader-views.md).
_Avoid_: Tag palette entry (when discussing the tag itself rather than its color)

**Tag assignment**:
The association between a [[Tag definition]] and one article. Removing an assignment from an article leaves the definition and assignments on other articles intact; deleting the definition removes every assignment.
_Avoid_: Tag definition, tag palette entry

## Data retention and article lifecycle

**Auto-delete cutoff**:
The current time minus the configured retention duration. An unprotected article whose [[Effective date]] is at or before it is deleted from local storage. An article with no effective date counts as older than any cutoff, so it is deleted too.
_Avoid_: Expiration date, purge limit

**Retention protection**:
The user-selected set of article states (such as starred, saved to vault, or tagged) that shield an article from automatic deletion and feed capacity trimming.
_Avoid_: Pinned articles, whitelisted items, lock state

**First-seen timestamp**:
The moment this vault's local storage first recorded a given article. Scoped to local observation, not publication: an article deleted by auto-delete and later re-fetched under the same identity gets a new first-seen timestamp, since no prior local record survives to carry forward. Distinct from `pubDate`, which (when present) reflects the publisher's own claimed publish time.
_Avoid_: First-fetched date, discovery date, seen-at

**Effective date**:
The single date an article sorts and retains by: its `pubDate` when the source provides one, falling back to its first-seen timestamp when it does not (gated by the "use first-seen date for undated items" setting). The resolved value that sorting and auto-delete logic actually consume, as opposed to either of its two possible sources. An article with neither has no effective date: it sorts last and falls past any [[Auto-delete cutoff]].
_Avoid_: Sort date, resolved date, display date

## Import preview

**Existing feed**:
A feed from an import file whose URL is already configured. In Update mode it
is informationally unavailable and is not selectable for import.
_Avoid_: Error feed, invalid feed, rejected feed

## Starred article import

**New feed candidate**:
A starred-import preview row group for an article whose source feed isn't yet a subscription. Grouped separately from articles belonging to already-subscribed feeds, with its own editable target folder; the feed subscription is always created regardless of any import option.
_Avoid_: New feed group, unknown feed

**Unimportable entry**:
A starred.json entry the importer could not turn into a candidate at all — missing a source feed identifier, or missing both a canonical and an alternate article link. Listed with its title (or raw id) and a specific reason instead of being silently dropped.
_Avoid_: Invalid entry, rejected article, skipped item

**New-feed metadata refresh**:
The optional, toggle-gated background fetch that populates a new feed candidate's real title, site URL, icon, and current items immediately after import. Independent of the feed subscription's creation, which always happens regardless of this toggle.
_Avoid_: Feed refresh, live fetch, feed sync

**Unfetched article**:
A starred-imported article whose content is still exactly what the export provided — no full-content fetch has ever succeeded for it. Distinguished from an article whose fetch was attempted and failed.
_Avoid_: Cached article, preview article, stub article

**Manual full-content fetch**:
The reader-triggered, on-demand fetch ("Fetch now") that retrieves an unfetched or failed article's full content. Never runs automatically for these articles — only the reader's separate automatic fetch-on-open, used for articles added through ordinary feed subscription, is automatic.
_Avoid_: Auto-fetch, background fetch, lazy load

**Label-derived tag**:
A tag on a starred-imported article that came from mapping one of the export's Inoreader labels. Gated entirely by the "Import labels as tags" toggle — turning it off removes only these tags.
_Avoid_: Imported tag, bulk tag

**Manually-assigned tag**:
A tag added or removed on a candidate article by hand, via its per-article tag chip in the import preview. Independent of [[Label-derived tag|Label-derived tags]] and of the "Import labels as tags" toggle — it always carries through to the imported item regardless of that toggle's state.
_Avoid_: Ad hoc tag, user tag, manual tag override

## Article metadata pipeline

**Preview**:
The text shown under an article's title on cards and in the feed view, and the text a keyword rule's **Preview** field matches. Both are the guarded [[Feed description]] blurb when the article also ships a body, otherwise the first usable text among the stored [[Summary]], the description, then the content, cut at 420 characters. The stored summary is already cut at about 220 characters, so a preview that comes from it is shorter. The two texts can differ: with no usable blurb, the shown text prefers the page description that a full-article fetch stored, while the matched text never uses it, so opening an article cannot change whether a rule matches. Shown only when the **Show summary** display setting is on, but a keyword rule matches it either way. That setting keeps its older label, and the rule field keeps the stored name `applyToSummary`; **Summary** stays reserved for the legacy `{{summary}}` value.
_Avoid_: Summary (the frozen legacy `{{summary}}` value), excerpt (the derived metadata fallback)

**Summary**:
The legacy `{{summary}}` template variable and its `extractSummary(...)`-derived value: the first ~220 characters of the feed's own `content`/`description` HTML, stripped to text. Frozen byte-identical forever — it never cascades to [[Description tier|description]] or [[Excerpt tier|excerpt]] even once those exist, and the name is not reserved for a future real-summarization feature. Distinct from [[Description tier|description]] (publisher-authored) and [[Excerpt tier|excerpt]] (the new derived fallback) — despite the shared etymology, `summary` names only this one frozen value.
_Avoid_: Using "summary" for a publisher description or the new excerpt fallback; description, excerpt

**Description**:
A publisher-authored description of the article, resolved via the [[Description tier]] precedence chain (`meta[name=description]` -> `og:description` -> `twitter:description` -> guarded feed description) exposed as `{{description}}` and `ResolvedArticleMetadata.description`, and persisted as `FeedItem.publisherDescription`. Never a truncation of the article body — that is what [[Excerpt tier|excerpt]] is for. A candidate that turns out to be truncated body text is caught by the [[Degenerate description value]] guard and rejected from this tier.
_Avoid_: Summary, excerpt, using "description" for any RSS-supplied value that hasn't passed the guard, `FeedItem.description` (that field holds the [[Feed description]])

**Excerpt**:
A derived, non-publisher-authored preview of the article, resolved via the [[Excerpt tier]] fallback chain and exposed as `{{excerpt}}`. Reached only once every [[Description tier]] candidate is exhausted or rejected. Distinct from [[Summary]] (the frozen legacy value) even though both are derived rather than publisher-authored — they resolve independently and can differ.
_Avoid_: Summary (a different, frozen value), description (publisher-authored, a different tier)

**Feed description**:
The raw item blurb the feed entry itself supplies (RSS `<description>`, Atom `<summary>`, JSON Feed `summary`; the body is `content`, a separate field), before any resolver precedence or guard is applied. Stored on `FeedItem.description`, which every refresh rewrites; the resolved [[Description tier|description]] is stored separately, as `publisherDescription` (the audit in #666 decided to keep the `description` name). One input to both the [[Description tier]] (as its lowest-precedence, guarded candidate) and the [[Excerpt tier]] (as a fallback), never itself the resolved output. Historically the only source for the Reader's "Feed description" label, which should not be shown for a value that actually came from a page-level [[Description tier]] signal.
_Avoid_: Description (the resolved, publisher-authored output — a feed description is only ever a candidate for it), RSS description

**Page metadata**:
Signals read from the fetched article page's `<head>` and body (meta tags, `<html lang>`, Readability's own fields) during a full-article fetch, as opposed to signals the RSS/Atom feed itself carries.
_Avoid_: Article metadata (doesn't distinguish source), HTML metadata

**Feed metadata**:
Signals carried by the RSS/Atom feed entry or channel itself — the feed-supplied `<description>`, feed-level `<language>`/`xml:lang` — independent of any page fetch.
_Avoid_: RSS metadata, feed signals

**Raw article metadata**:
Every [[Page metadata]] signal as found on the fetched page, one slot per signal, before any precedence is applied. Produced by `extractPageMetadata` from the `Document` that `Readability.parse()` is about to mutate, so extraction always runs first.
_Avoid_: Extracted metadata, page signals

**Resolved article metadata**:
One value per metadata field (description, language) after precedence is applied across [[Raw article metadata]] and [[Feed metadata]]. Produced by `resolveArticleMetadata`, held only for the current render or save — not a `FeedItem` shape itself. Individual fields may be copied onto `FeedItem` by the ticket that defines that field; the object as a whole is never persisted wholesale.
_Avoid_: Final metadata, merged metadata

**Cover image**:
The image a card or a feed-view hero shows for an article, stored on the feed item in the `coverImage` field. It normally comes from the feed's own markup (media tags, an enclosure, or the first image in the blurb); after a [[Cover image fetch]] or the automatic card fill it may instead be a page image. The Reader's "hero" names a layout region, not a separate image: the [[RSS content]] version shows the [[Feed hero]], and the [[Fetched content]] version shows the [[Page image]]. See [ADR 0031](docs/adr/0031-store-a-manually-fetched-page-cover-image-in-coverimage.md) and [ADR 0032](docs/adr/0032-record-fetched-cover-image-provenance-and-restore-it.md).
_Avoid_: Preview image (the documentation's older name), hero image (the Reader layout region), card image, thumbnail

**Feed cover image**:
The image the feed's own markup supplies for an item, resolved with the parser's precedence: the blurb scan first, then `itunes.image`, then `image`, then an image `enclosure`. It is what a [[Cover image]] holds unless a page image replaced it — by a [[Cover image fetch]] or the automatic card fill — and what a [[Cover image restore]] puts back, from the fields the item already stores, with no request. Set while the item carries no `coverImageFromPage` marker.
_Avoid_: Feed image, original image, RSS image

**URL-inferred enclosure image**:
An enclosure used as an article-preview image because its media type is absent or empty and its URL identifies a supported image format. It is a preview fallback, not a stored [[Feed cover image]].
_Avoid_: Untyped feed cover image

**Feed hero**:
The hero of the [[RSS content]] version: the item's [[Feed cover image]]. While the [[Cover image]] came from the feed it is that value; once a page image replaced the cover ([[Cover image provenance]]), it is recomputed from the item's stored fields the way a [[Cover image restore]] does, never read from `coverImage`. A [[Page image]] or [[Page cover image]] is never a candidate, so fetching a page image cannot displace the feed's picture in the feed's own version. When the feed supplies no image, the first non-formula image in the feed body still fills the slot. See [ADR 0033](docs/adr/0033-use-the-pages-own-image-as-the-fetched-heros-source.md).
_Avoid_: RSS cover, cover image (the displayed field it may diverge from), feed-view hero

**Cover image provenance**:
The optional `coverImageFromPage` marker on a feed item, set while its [[Cover image]] is a page image rather than the feed's own: the [[Page cover image]] a [[Cover image fetch]] stored, or the [[Page image]] the automatic card fill copied when the feed supplied no picture. An absent marker means the cover is the feed's own, so items stored before it existed need no migration. Every writer that supplies a [[Feed cover image]] — the refresh, the YouTube-thumbnail step, the feed's shared-logo blanking, the settings dedupe, and the [[Cover image restore]] — clears it.
_Avoid_: Cover source, image origin, fetched flag

**Page cover image**:
The image an article page declares for itself through `og:image`, falling back to `twitter:image`, resolved against the article URL. Read by a [[Cover image fetch]]; never at refresh or render time, and never by scanning the page body, where the first image is usually a byline avatar or a site logo. The automatic card fill reuses the full fetch's [[Page image]] instead of reading this signal again. A formula image, a tracking pixel, a `data:` URL, and any non-`http(s)` value are refused. See [ADR 0031](docs/adr/0031-store-a-manually-fetched-page-cover-image-in-coverimage.md).
_Avoid_: og image, social image, page hero, article thumbnail

**Page image**:
The page's own declared image (`og:image`, else `twitter:image`, else a JSON-LD `image`), read during the Reader's full-article fetch and kept on the item as `pageImage`. A restricted or blocked page's `<head>` declares one too, so that response yields it as well; a formula image, a tracking pixel, the feed's own icon, and a known avatar host (such as `avatars.githubusercontent.com`) are refused. It is the hero of the [[Fetched content]] version, ranked above the [[Feed hero]], and the hero of a note saved from the fetched version. Distinct from a [[Page cover image|page cover image]], which the manual [[Cover image fetch]] writes into `coverImage` for every cover surface. The automatic card fill may copy it into `coverImage` with the [[Cover image provenance]] marker when the feed supplied no picture, but the [[RSS content]] version never reads it or that copy: the [[Feed hero]] stays the feed's own. First-write-wins, like the other [[Persisted article metadata]], and never rewritten by a refresh. See [ADR 0033](docs/adr/0033-use-the-pages-own-image-as-the-fetched-heros-source.md).
_Avoid_: Page cover image (the manual fetch's value, stored in `coverImage`), cover image (the feed's), hero image (the displayed slot, not the source)

**Cover image fetch**:
The manual dashboard action that reads an article page's [[Page cover image]] and stores it as the item's [[Cover image]], offered in an article's context menu, as a control in a card's tag row, and from the dashboard's `Shift+C` shortcut on the selected article, in Card and Feed views while cover-image display is on. A button in the dashboard header runs it for every card on the current page that has no fetched cover yet, three at a time; the **Show fetch all covers button** setting hides that button. One request per article, sharing a request already in flight for the same link; it stores no page content and changes no other article field. It changes the card, the feed-view hero and `{{image}}`, not the Reader's [[Feed hero]]: the [[RSS content]] version keeps the feed's own picture. Distinct from the Reader's fetch that produces [[Fetched content]]. See [ADR 0031](docs/adr/0031-store-a-manually-fetched-page-cover-image-in-coverimage.md).
_Avoid_: Fetch card image, image fetch, full fetch, article fetch (the Reader's fetch)

**Cover image restore**:
The dashboard action that puts the article's [[Feed cover image]] back after a [[Cover image fetch]] replaced it, recomputed from the fields the item already stores. Local and offline: it makes no request, warms no cache, and touches no other field. When the feed supplies no image it clears the [[Cover image]] instead, which the control labels **Remove fetched cover image**. It drops the [[Cover image provenance]] marker, so the control returns to the fetch labels. Reachable from the same control and context menu as the fetch, and from the dashboard's `Shift+C` shortcut on the selected article, and never from List view, which shows no cover. See [ADR 0032](docs/adr/0032-record-fetched-cover-image-provenance-and-restore-it.md).
_Avoid_: Unfetch cover, reset image, revert cover image, remove cover image (the feed still wins on the next refresh)

**Persisted article metadata**:
The subset of [[Resolved article metadata]] fields written onto `FeedItem` once a full-article fetch resolves them: `publisherDescription` (stored beside `FeedItem.description`, which keeps the [[Feed description]]), `language`, `authors` (`string[]`; overrides the feed-derived value only when the feed side resolved to a single author entry, while `FeedItem.author` stays a string holding the same names joined with `", "`), `canonicalUrl`, `metadataFetchedAt`, `languageSource`, and `pageImage` (the [[Page image]]). First-write-wins — once `metadataFetchedAt` is set on an item, a later feed refresh never overwrites these fields, since [[Feed metadata]] is the pre-fetch fallback, not a rival source. `pageImage` is the exception: it is first-write-wins on its own presence rather than the `metadataFetchedAt` gate, so an item stored before the field existed still gains its page image on the next open, and a refresh keeps it either way. Distinct from `excerpt`, `siteName`, `modifiedAt`, and `descriptionSource`, which stay unpersisted (transient [[Resolved article metadata]] only).
_Avoid_: Enriched metadata (doesn't distinguish transient from persisted), saved metadata

**Metadata provenance**:
A `*Source` field on `FeedItem` recording which tier of [[Resolved article metadata]] a persisted value came from. Only `languageSource` earns persistence — the page/feed coverage gap (96% vs 57%) makes it load-bearing. `descriptionSource` stays internal-only: meta vs og agree 88% of the time, and the distinction that actually matters (description vs excerpt) is already implied by which `FeedItem` field the value landed in, not by a separate provenance string.
_Avoid_: Source tracking, metadata source

**Description tier**:
The resolver's precedence chain for the `description` field of [[Resolved article metadata]] — `meta[name=description]` → `og:description` → `twitter:description` → guarded feed-supplied description — with every candidate filtered through the [[Degenerate description value]] guard before acceptance. Distinct from the [[Excerpt tier]], which the resolver only reaches once every [[Description tier]] candidate has been rejected.
_Avoid_: Description hierarchy, description precedence

**Excerpt tier**:
The resolver's fallback chain for the `excerpt` field, reached only once the [[Description tier]] is exhausted: Readability's own `excerpt` (when it did not come from a page meta tag already tried), then the feed-supplied description, then truncated article text. Fills `excerpt`, never `description`, on [[Resolved article metadata]].
_Avoid_: Fallback tier, summary tier

**Degenerate description value**:
A [[Description tier]] candidate the resolver rejects outright: under ~40 normalized characters, normalized-equal to the title, punctuation/ellipsis-only, or a [[Duplicate intro]] of the article body. Rejection advances to the next candidate in the [[Description tier]]; only a [[Duplicate intro]] rejection is eligible to seed the [[Excerpt tier]] afterward; the other rejection reasons are discarded outright.
_Avoid_: Bad description, invalid description, junk value

**Duplicate intro**:
A description that restates the article's own opening text — exactly, or as a normalized prefix in either direction — rather than carrying independent publisher-authored prose. Detected identically wherever it's checked: the Reader's duplicate-suppression display and the resolver's [[Degenerate description value]] guard share one test.
_Avoid_: Restated intro, redundant description, duplicate lead

## Storage

**Automatic backup**:
One of two files the plugin can keep in a vault folder outside its own, so that
they survive uninstalling it: the feed list, as OPML, and the full backup, which
is a [[Portable data bundle]]. Both are opt-in, and each is one copy that the
next backup replaces. A writable session writes the feed list once its settings
and storage have loaded completely, so the file holds the state as loaded, and
again on unload when a later change made it stale. The full backup is written
at most once a calendar day, judged by the file's own date so that devices that
sync the folder share it, and only while every feed's articles and the article
state are loaded. A vault without feeds writes neither, so a reinstall never
replaces the files a user needs to restore. A failure keeps the last file and
retries on a later save. Read-only vaults, and v2 receivers whose required files have not arrived and validated, skip both
silently. Restoring is always explicit, through import.
_Avoid_: Continuous persistence, write-through backup

**Feed storage**:
Where and how feed content (articles and episodes) is persisted, independent of where plugin metadata is persisted. Its mode is one of Legacy JSON or Shard storage (v1 or v2).
_Avoid_: Storage (unqualified), article storage

**Metadata storage**:
Where the plugin's `data.json` (settings, feed definitions, folder organization, cleanup rules) is persisted: either the plugin's own directory or a user-chosen vault folder. Configured independently of feed storage. Shard storage v2 uses the plugin folder by default, and a vault folder is the supported setup for sync.
_Avoid_: Storage (unqualified), config storage

**Plugin-folder storage**:
Feed shards, `user-state.json` and the full `data.json` kept in a `data/` folder inside the plugin's own folder, the default for new installs so uninstalling removes them. It is single-device storage: Obsidian Sync carries only a plugin folder's top-level `manifest.json`, `main.js`, `styles.css` and `data.json`, never a subfolder. A user who syncs moves to a visible vault folder. A plugin-folder path names this device's plugin folder, so an import that brings one from a device with another config folder name is translated to the receiver's own.
_Avoid_: Plugin-default storage (that is the metadata mode), hidden storage

**Own write**:
A change to a watched file (`data.json` or `user-state.json` in [[Metadata storage]], or a feed shard in [[Shard storage]] v2) whose comparable content matches what this device last wrote or loaded there. Comparable content ignores key order, `_syncNonce` and `_syncPad`. The plugin skips reloading an own write and reloads every other change. It is recognized by content, never by timing. The one shortcut is a shard Obsidian reports while it indexes the vault: when its modified time and size are still what they were just before the load read it, the content is known and is not read again (#2076). One record, keyed by normalized path, holds them all; the plugin's own `saveData`/`loadData` baseline stays separate.
_Avoid_: Suppression window, echo

**Ancestor**:
The `data.json` state this device last knew to be shared with the others: what the last [[Sync delivery]] it loaded held, never what it last saved. Beside it, the device keeps hashes of the values it wrote itself, so its own earlier change coming back is not read as another device's edit (#2237). A delivery is merged against it per entry, so an edit made here survives a delivery that never saw it. It is device-local and never synced. Without one, the delivery wins whole (#1452).
_Avoid_: Common base, last synced copy

**Sync delivery**:
A file that Sync writes to disk from outside Obsidian, so the plugin sees it as a change behind the vault adapter. A delivery of [[Shard storage]] v2 can be `data.json`, `user-state.json`, feed shards, or any mix of them.
_Avoid_: Sync event, synced write

**Arrival order**:
The sequence in which the v2 files of a [[Sync delivery]] land on disk, for example a shard after `data.json`, or `user-state.json` last. Sync gives no completion signal, so the plugin cannot assume any order.
_Avoid_: Sync order, write order

**Local wins on shard delete**:
When another device's delete of a feed shard reaches this device and the feed is still in its feed list, the plugin keeps the feed and its articles, and the next save rewrites the shard from memory. A shard's absence never removes a feed or its articles; only the feed list in `data.json` does, as a [[Feed removal]] (ADR 0010: "absence alone never authorizes removal"). The plugin deliberately has no `delete` listener: a reload would empty the feed, and a prompt rewrite could bring back the shard of a feed whose removal has not yet reached `data.json` (#1440).
_Avoid_: Shard delete sync, shard tombstone

**Real Sync pass**:
An approved, attended run of [[Sync delivery]] scenarios against real Obsidian Sync, in the maintainer's real vault with [[Device B]] on the same remote, after a verified backup. It observes what no mock can show: Sync's real merge, timing, conflict files, and event delivery. The agent attaches over CDP to the real profile within bounded actions. See [ADR 0035](docs/adr/0035-test-real-obsidian-sync-in-the-real-vault.md) and the [Real Sync runbook](docs/development/real-sync-runbook.md).
_Avoid_: Sync test, live sync run

**Device B**:
The second local vault on the same PC, connected to the same Sync remote as the real vault, so a [[Real Sync pass]] can read both sides over CDP. The maintainer signs it in, and the plugin stays disabled there until the Sync activity log shows "Fully synced". That text means Sync is idle on that side, not that every file has been delivered, so a [[Real Sync pass]] confirms a delivery by reading the expected file on disk.
_Avoid_: Test vault, fixture vault

**Bootstrap pointer**:
The plugin's own `data.json` when Metadata storage is a vault folder. It holds only the metadata mode and folder, so the plugin can find the full `data.json` at startup.
_Avoid_: Pointer file, stub data.json

**Shard storage**:
A feed storage mode that persists one file per feed in a vault folder instead of one monolithic `data.json`, improving sync behavior over Legacy JSON. Comes in two versions: v1 keeps each article's state inside its feed's shard file; v2 moves article state into a separate file, leaving only feed content in the shard. v2 is the supported version; v1 is a [[deprecated storage mode]].
_Avoid_: Vault Shards, vault storage

**Deprecated storage mode**:
A feed storage mode the plugin still reads but will stop writing to when 3.0 ships: Legacy JSON and Shard storage v1. Its arrival at 3.0 is the [[Storage cutoff]], after which a vault on one of these is a [[Read-only vault]]: it opens and displays its articles, but refreshes nothing and records nothing — not stars, tags, saves, retention auto-deletes, or any other setting. Export remains available, and migrating to Shard storage v2 remains possible through the [[Frozen importer]]. See [ADR 0006](docs/adr/0006-deprecate-legacy-json-and-shard-storage-v1.md).
_Avoid_: Unsupported mode, legacy mode, read-only mode

**Storage cutoff**:
The release that turns the [[deprecated storage mode]]s read-only: 3.0. It is keyed to the release rather than a date, because a major release ships when its contents are ready. Users below the [[declared floor]] never receive it and keep writable deprecated modes. See [ADR 0006](docs/adr/0006-deprecate-legacy-json-and-shard-storage-v1.md).
_Avoid_: Cutoff date, sunset, deprecation release

**Read-only vault**:
A vault whose feed storage is a [[deprecated storage mode]] on a release carrying the [[storage cutoff]]. It can browse stored articles, explicitly export a [[portable data bundle]], and migrate to Shard storage v2. Export and migration carry only the last-saved source state, including saved read marks, playback position, and preferences; session changes are excluded. See [ADR 0024](docs/adr/0024-enforce-the-read-only-cutoff-at-the-persistence-choke-point.md) and [ADR 0053](docs/adr/0053-preserve-source-through-v2-cutover.md).
_Avoid_: Read-only mode (that names a [[deprecated storage mode]], not a vault), frozen vault, locked vault

**Orphan shard**:
A shard file on disk for a feed that the device's feed list no longer contains. When this device last wrote or read that exact file, the next save after the removing feed list arrives deletes it (**removal-arrival cleanup**). Any other orphan shard, for example one changed by another device or left over from before a restart, is kept and is listed by the [[storage health check]] as a possible orphan shard. Distinct from a missing shard, which is a feed in the list whose file is gone.
_Avoid_: stray shard, leftover shard

**Storage health check**:
The read-only comparison of the shard folder's filenames with the configured feeds, shown in Settings → Storage for Shard storage v2. It reports matched feeds, missing shards, possible orphan shards and other unrecognized files, and changes nothing. See [ADR 0055](docs/adr/0055-report-shard-mismatches-without-cleanup.md).
_Avoid_: Storage repair (that rewrites shards), cleanup

**Orphan cleanup**:
The confirmed action in Settings → Storage that moves possible orphan shards (never other unrecognized files) to the trash, skipping files modified in the last 7 days. It re-runs the [[storage health check]] first and re-checks each file before moving it. See [ADR 0057](docs/adr/0057-move-orphan-shards-to-the-trash.md).
_Avoid_: delete, purge

**Feed content**:
The article or episode data (title, body, media, publish date) written into a feed's shard file under Shard storage v2. Distinct from that feed's article state, which v2 stores separately.
_Avoid_: Shard content, feed data

**Hydration**:
Reading each feed's [[Feed content]] from its shard file into memory when settings load, then overlaying [[Article state]]. A feed is **hydrated** once a valid read of its shard succeeds; a missing or unreadable shard leaves it unhydrated, and absence never authorizes removal. Hydration is complete when every feed in the list has been read. See [ADR 0010](docs/adr/0010-hydration-gated-user-state-garbage-collection.md).
_Avoid_: Loading articles, shard load, warm-up

**Article state**:
The per-article interaction data — read, starred, tags, saved-to-vault, playback progress — that Shard storage v2 stores in a separate `user-state.json` rather than inside the feed's shard file. The same states referenced by [[retention protection]].
_Avoid_: User state (as a standalone term outside v2), read state

**Article state journal**:
The append-only file on this device that records each [[Article state]] change as it happens, before `user-state.json` is rewritten. It lives in the plugin folder at `device-local/user-state-journal.jsonl`, and exports, backups and migration leave it out. Loading replays its pending changes over `user-state.json`, so a change survives an abrupt close or a synced reload. Changes already in `user-state.json` stay for 30 days, up to 2,000, and are applied again when a [[Sync delivery]] lacks them (#2191). Shard storage v2 only. See [ADR 0059](docs/adr/0059-journal-article-state-changes-on-the-device.md).
_Avoid_: Event log, sync log, WAL

**Feed removal**:
A user's deliberate deletion or unsubscription of a feed on this device, singly, by folder, or all at once. Only a feed removal ends a feed's [[Article state]] immediately. Replacing the feed list through an import or restore is not a feed removal. See [ADR 0010](docs/adr/0010-hydration-gated-user-state-garbage-collection.md).
_Avoid_: Deleted feed (as a state), unsubscribed feed

**Feed removal record**:
The times, by feed id, at which any device made a [[Feed removal]] or put a removed feed back. It travels in `data.json` as `feedRemovals`, and the later time wins, so a removal holds on every device whatever that device knew or changed. It holds no title or address, and an entry goes after a year. Deleted folders are in it too, by a hash of their path. See [ADR 0060](docs/adr/0060-share-a-record-of-deleted-feeds.md) and [ADR 0062](docs/adr/0062-put-deleted-folders-in-the-record-of-deletes.md).
_Avoid_: Tombstone, delete log

**Unrecognized feed state**:
[[Article state]] whose feed is not in this device's feed list and was not the subject of a [[Feed removal]] here. It is kept, because the feed may exist on another device or return through a restore, and expires only after the 90-day horizon without the feed reappearing.
_Avoid_: Orphaned state (reserved for a leftover `user-state.json` file), stale state

**Portable data bundle**:
A combined export equivalent to a [[Feed bundle]] plus a [[Settings bundle]] together, used to move a full Shard storage setup between devices. The Storage tab and the Import/Export tab both import and export the same file. Only the Import/Export tab can also copy it to the clipboard. See [ADR 0005](docs/adr/0005-split-portable-data-bundle-into-feed-and-settings-bundles.md) for the split, now implemented.
_Avoid_: Shard data, shard export

**Feed bundle**:
An export containing feeds, folders, tags, articles, and article state, with no app settings. One of the two independently exportable/importable pieces that together make up the [[Portable data bundle]]. Introduced by ADR 0005 to let a user move or share their subscriptions and reading history without their app preferences.
_Avoid_: Feed data bundle, subscriptions export

**Settings bundle**:
An export containing app preferences, including storage settings (display, retention, auto-backup, etc.), with no feeds, folders, tags, or articles. The re-scoped counterpart to the [[Feed bundle]] that together make up the [[Portable data bundle]]; carries the same preferences as the user preferences file. The Import/Export tab uses three names: the section is **App preferences**, its buttons say **settings bundle** (`rss-dashboard-settings-bundle.json`), and the separate **User preferences file** section exports the preferences alone as `rss-dashboard-user-preferences.json`, called `usersettings.json` in older versions. Introduced by ADR 0005.
_Avoid_: usersettings bundle, preferences export

**Replacing import**:
An import that discards the current feeds, folders, tags, articles, and article state and puts the file's in their place: a [[Portable data bundle]], a [[Feed bundle]], a legacy `data.json` file, or a user preferences file that carries feeds, folders, or tags. A legacy `data.json` import always keeps the vault's own storage mode and locations. An OPML import in **Replace** mode is also a Replacing import: it replaces every feed and folder with the file's, though it brings no articles or article state. What the user had before and did not export is gone once it completes. Its preferences still merge rather than replace: each preference the file carries is applied and every [[Omitted key]] keeps its current value, exactly as for an [[Overwriting import]].
_Avoid_: Restore, overwrite (reserved for [[Overwriting import]])

**Overwriting import**:
An import that sets each app preference present in the file to the file's value and leaves every [[Omitted key]] unchanged: a [[Settings bundle]], or a user preferences file with no feeds, folders, or tags. Never touches feeds, articles, or article state.
_Avoid_: Replace, settings restore

**Merging import**:
An import that adds to the current feeds or articles without removing any: an OPML import in **Update** mode and starred-article imports.
_Avoid_: Append, sync

**Omitted key**:
A preference key an import file does not carry. It keeps its current value, so only the keys the file carries change; a settings group the file omits keeps its current value whole.
_Avoid_: Missing setting, skipped setting, defaulted setting

**Import confirmation**:
The last-chance prompt shown after an import file has been read and validated, and before anything is written, for every [[Replacing import]] and [[Overwriting import]]. It compares what the user has now with what the file brings, names any change to the storage location, and lets the user cancel or export a [[Portable data bundle]] first. Cancelling leaves every setting, shard file, and article state exactly as it was.
_Avoid_: Import preview (reserved for the feed-selection preview of OPML imports), warning

**Storage migration**:
Moving feed content from its current feed storage mode into shard files for the first time, or upgrading from Shard storage v1 to v2. Distinct from storage repair and storage revert.
_Avoid_: Migrate, storage change

**Frozen importer**:
The one-way migration from Legacy JSON or Shard storage v1 to Shard storage v2 that preserves the original data. Its behavior is pinned by released 2.x samples, with changes limited to fixes for verified migration defects. See [ADR 0053](docs/adr/0053-preserve-source-through-v2-cutover.md).
_Avoid_: Converter, upgrader, migration tool

**Storage repair**:
Force-regenerating the shard files of every feed whose articles are loaded in memory, skipping feeds with none, without changing feed storage mode, used to recover from an out-of-sync or incomplete shard folder. Before writing, its preview identifies readable shards that contain more articles than this device has loaded; cancel and let sync finish or restore missing data before confirming a repair that would reduce the shard. Applies to Shard storage v2 only: repair writes, so a [[read-only vault]] is never repaired. Distinct from storage migration and storage revert.
_Avoid_: Rebuild, resync

**Storage revert**:
Switching feed storage back to Legacy JSON, writing all feed content back into `data.json` and optionally deleting the shard folder. Removed at the [[storage cutoff]], so a [[read-only vault]] cannot be returned to a writable deprecated mode. Distinct from storage migration and storage repair.
_Avoid_: Rollback, downgrade

**Metadata cleanup**:
The user's choice, offered right after a metadata storage move succeeds, to delete or keep the `data.json` copy left behind at the previous location. Clearing the Metadata location is a move back to the plugin folder: it first asks the user to confirm moving the vault `data.json` to the trash, and Metadata cleanup is offered afterward only for any other copy left behind, such as `user-state.json` under Shard storage v2.
_Avoid_: Backup cleanup, orphan file

## CORS proxy

**Proxy check**:
The on-demand diagnostic in **Settings → RSS Dashboard → General → Proxy** that asks each proxy to fetch one fixed neutral page (`https://example.com/`) and reports that proxy's response time. It answers "which proxy is slow, and does this one still work at all?" for the full-article fetch; with `auto`, feed refresh keeps its own hardcoded proxy list, so a green board says nothing about it. A result is **fast** under 2 s, **slow** up to the shared 5 s deadline, **timed out** past it, or **failed** with the reason, and the fastest is marked. Results last for the session only — the next run replaces them and a reload drops them — and nothing is scored, reordered, or persisted. No request is sent until a button is pressed.
_Avoid_: Ping (the check times a complete response body, not time to first byte), proxy benchmark

**Proxy health**:
What the full-article fetch has learned, in memory for the session, about how each `auto` proxy is doing, taken only from the fetches the user already makes. Proxies that have been working are tried first. A proxy that fails at the network level three times in a row is **benched**: skipped for 5 minutes, doubling up to an hour, then given one trial request. A site's own refusal (403, bot challenge, paywall) never counts against a proxy, and when every proxy is benched they are all tried anyway. It is separate from the **Proxy check**, which is the on-demand diagnostic; neither sends requests the fetch would not have made, and neither is persisted. See ADR 0038.
_Avoid_: Proxy score, proxy ping

## Version support

**Declared floor**:
The oldest Obsidian app version supported by a given RSS Dashboard build. A release is eligible for installation only when the user's app meets its declared floor. See [ADR 0052](docs/adr/0052-set-the-3-0-obsidian-floor-at-1-13-4.md).
_Avoid_: Minimum version, minver, supported version

**Feature floor**:
The Obsidian version that first provides an API a feature needs. Distinct from the [[declared floor]]: a feature floor above it is reachable by checking the version at runtime, which the linter accepts, but that choice obliges the plugin to define and maintain what users below that version get instead.
_Avoid_: Required version, API version

**Guarded feature**:
A feature whose API sits at a [[feature floor]] above the [[declared floor]], offered only after a runtime version check. It obligates the plugin to define the below-floor behavior for as long as that floor is declared. Distinct from a feature gated by the [[declared floor]] alone, where users below it receive no release carrying the feature at all.
_Avoid_: Backwards-compatible feature, versioned feature

## Update notifications

**What's New popup**:
The modal shown after an update when a curated [[Release summary]] is due: a major/minor release shows its [[Release line]] note once, while a meaningful patch may show an exact-version note. An unnoted patch does not interrupt or advance the marker; a user who skips a release line still receives that line's note when updating directly to a patch. It is dropped for the session — without recording anything — when the storage-upgrade warning applies, so the two startup modals never stack. Reachable again afterward from the About tab's "What's new" button, which reopens the most specific available note rather than linking out.
_Avoid_: Update notification, changelog viewer, whats-new dialog

**Release line**:
The `major.minor` part of a version, for example `2.7` for `2.7.0` and `2.7.1`. Release-line [[Release summary]] content is keyed by this value; an optional exact-version patch note can override it for a meaningful bug-fix release.
_Avoid_: Version series, minor version

**Release summary**:
The curated, hand-authored markdown note for a [[Release line]] or optional exact-version patch, embedded into the plugin at build time as text so the [[What's New popup]] can render it offline; images stay remote. Distinct from `CHANGELOG.md`, which remains the full history and the target of "Read full changelog", and from `docs/releases/<version>.md`, the consolidated public summary written at release-cut time.
_Avoid_: Changelog excerpt, release notes, what's-new text

**Last shown version**:
The persisted setting recording the running version whose [[Release summary]] was last shown or whose new release line was evaluated. Compared against the running version to decide whether the popup opens; an unnoted patch leaves it unchanged, while a shown exact patch or a newer release line records it. Distinct from `manifest.json`'s version, which always reflects the installed code regardless of what the user has seen.
_Avoid_: lastSeenVersion, seen version
