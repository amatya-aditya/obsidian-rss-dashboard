## 2.9.0 - December 31, 2026

For a user-facing overview, see the [RSS Dashboard 2.9.0 release notes](docs/releases/2.9.0.md).

### Features

- Article search can stay on **This page** or search **All articles** in the current filtered view before pagination. Submit a **This page** query from any page to search that page. Submit searches with **Search** or Enter. The search controls stay open while a query is present, and clearing it restores the current view immediately. [GH Issue #1785](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1785)

- Feed refreshes now use a configurable global timeout of 30 seconds by default, with a per-feed override in Edit Feed. Use 0 for no deadline, or 5 to 120 seconds. [GH Issue #1822](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1822), [GH Issue #1823](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1823)

- Saved templates can opt into **Include article references and credits** for fetched saves, adding article-associated source credits, journal references, citations, notes and appendices after the main text. Recommendations and generic site sections are excluded, and the default body-only save stays unchanged. [GH Issue #1839](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1839)

- The Dashboard can remove one active tag from selected articles in a batch. Choose **Select articles** when exactly one tag filter is active, then remove the tag from the selected results. The removal remains in effect across auto-tag refreshes and backfills, including folder rules; **Undo** restores the prior assignment and auto-tag behavior without changing other article state. Selection clears when the layout or grouping changes, and Shift-click ranges skip collapsed rows.

- Exclusion rules can now mark matching items as read once, with separate global and per-feed settings. When enabling the option with unread matches, choose whether to apply it to current and future items or future items only; a later manual unread stays unread. [GH Issue #1884](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1884)

- The OPML preview can now be completed with a keyboard and announces its file, selection, import and no-new-feeds status to screen readers without reading every progress update. [GH Issue #1896](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1896)

- The **Manage feeds** control now explains that it opens feed management with OPML/XML import and export, while keeping its short accessible name; the Feed Manager's **Import OPML/XML** button and the command-palette and Settings routes remain available. [GH Issue #1897](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1897)

- Dashboard article search now accepts slash-delimited JavaScript regular expressions in **This page** and **All articles** scopes. Regex matches article titles, including podcast episodes and YouTube videos; plain search behavior stays case-insensitive and literal. Patterns support `i`, `m`, `s`, and `u`, run in a worker with a 250 ms deadline, and report invalid or timed-out searches without replacing the last complete results. [GH Issue #1907](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1907)

- Sidebar search now accepts slash-delimited JavaScript regex for feed names and paths, folders, and tag names. Regex can follow `feed:`, `folder:`, `path:`, or `tag:`; plain search keeps its existing behavior, including literal `*` and tag-prefix matching. Invalid or slow expressions report an accessible error without replacing the last complete results. [GH Issue #1908](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1908)

- **Explain search** beside Dashboard and Sidebar search shows the exact query, its interpretation and scope, and the number of matching articles or local Sidebar values.

- Podcast episodes can be downloaded individually from the Reader or episode list into a configurable vault folder for offline listening on this device. Episode rows keep icon-labeled Download, red Delete, and Undo actions inside the row; downloads show a truthful percentage when the server reports a total size and an indeterminate state otherwise. The player shows `Downloaded on this device` with a purple check icon for locally available audio. The compact playlist buttons share the same size and even padding, and the default podcast theme keeps its rounded episode cards, tinted selected row, and thin purple border. Cancel appears beside download progress and stops the transfer where supported. On other hosts the current request can finish in the background, but its audio is discarded and can be retried. Episode details and the sleep timer follow the selected podcast theme, and a second click on the sleep timer button closes its menu. Existing downloads stay where they are when the folder changes; queued deletions can be undone before Obsidian closes. The player's status line now follows the local audio lifecycle live — the transfer percentage with Cancel, then a queued deletion with Undo — and the podcast download lives in the Save menu of dashboard article cards and both Reader toolbars — reading `Download podcast audio` until the episode is stored locally and `Delete podcast download` after — so a card keeps four controls and each Reader toolbar six, alongside the playlist row's labeled Download, Delete, and Undo actions. The Reader Save menu and episode list share download, cancel, delete, and undo state. Saved podcast episodes can open the linked note or save a separate copy with a custom template. [GH Issue #1911](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1911)

- Media settings gains a **Podcast downloads** section for the audio folder and a **Downloaded podcasts** list showing the podcast audio actually present there: grouped by show, five episodes visible per show with one control to reveal the rest, each row leading with its publication day and offering a red **Delete** and a neutral **Undo**. A checkbox on every row and on every show feeds one **Delete selected** action, which first confirms how many episodes and how much space it will queue — cancelling leaves the queue untouched — so clearing a shelf of old episodes is a couple of clicks instead of dozens. The list is read from the folder every time it is shown, so files added by sync or by hand appear and files left behind by an earlier folder appear too; changing the folder does not move existing downloads, and there is no relink or rescan. It states that the audio is stored in this vault and may not sync, explains that Obsidian Sync limits how large a single file can be and links its plans page, and each completed download records when this device finished it, so a later retention option can age files by that time. A deletion queued before Obsidian closed is finished on the next launch, and a file the trash refuses is retried instead of forgotten. The podcast downloads remarks now share one shaded note above the list, the section ends with the same gap as the rest of the tab, and the PodNotes pointer is gone from Third-party services. The playlist's status reads **Downloaded**, with the local-only caveat still on hover, on focus, and for assistive technology. [GH Issue #1912](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1912)

- Media settings can now clear out old podcast downloads on their own. **Automatically delete downloads** sits in Podcast downloads beneath the audio folder, off by default, and turning it on reveals **Days to keep downloads** — a 1 to 365 day window, 30 by default — so there is no "0 days" and off is the only way to switch the rule off. An episode is only ever aged by the time **this device** finished downloading it, so audio that arrived by sync or was copied in by hand is never deleted automatically; the rule also runs at launch, which finishes anything that grew old while Obsidian was closed. Each Downloaded podcasts row that the rule can age shows its remaining time beside the title — `3 days left`, `today` in the last day, `expired` once past due — and a **Keep** action beside Delete exempts an episode from automatic deletion only: it stays listed, counted and deletable by hand, and clicking **Kept** clears the mark again. A kept mark is stored on this device beside the download time, never in the synced settings, so a settings conflict cannot resurrect a Keep that was never chosen here. Automatic deletions use the same pending-delete set as manual ones: one notice, a neutral **Undo** on every affected row until Obsidian closes, the trash behaviour configured in Obsidian, and no change to any article note or podcast embed. [GH Issue #1915](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1915)

- Reader view location keeps "Main view (split)" as the default and adds an optional "Main view (tab)" location for opening articles in a full-width main-area tab. The context-menu action is labeled "Open article." [GH Issue #1954](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1954)

- Sidebar search now finds feeds, folders, and tags from one query, including feeds whose articles carry a matching tag. Type `Saved` to combine all three, or narrow it with `feed:News`, `folder:Tech`, `tag:#Saved`, or `tag:Saved`; qualified searches start at one character, plain ones at three. Matching Tags rows and collapsed folders open while you filter and return to their previous state when you clear, close, or shorten the query. One status message announces the counts and any matching feeds hidden by **Hide empty feeds/no unread articles**, and focus stays in the field as results change. A new hint below the field explains the syntax, and the [Search the sidebar guide](docs/user/sidebar-search.md) covers desktop and mobile. [GH Issue #732](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/732)

- Full-article fetches on the **auto** CORS proxy setting now remember, for the session, which built-in proxies have been working. After a proxy hangs, fails to resolve, or returns a server error, the next article tries the other proxies first, and a proxy that fails three times in a row is skipped for 5 minutes (longer if it keeps failing) before it gets one more try. A site's own refusal, such as a 403 or a bot challenge, never counts against a proxy, and if every proxy is skipped they are all tried anyway. Nothing extra is sent to any proxy, nothing is saved, and a single proxy you configure yourself is used as before. [GH Issue #955](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/955)

### Fixes

- The Reader toolbar's save control is named **Save content** rather than **Save article**, because one control serves both: it saves an article, or offers a podcast episode's download and delete actions. A displayed article's tooltip still names the version its save will write, and a displayed episode's still reads **Podcast save options**. [GH Issue #1758](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1758)

- Cover-image fetching now finds page-declared `og:image` or `twitter:image` metadata beyond 256 KB when it appears before `</head>`. Pages without a closing head keep the 256 KB limit, and the metadata-only fetch still skips body parsing and Readability. [GH Issue #1834](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1834)

- Atom articles now use the largest image declared by Media RSS `media:content`, including when a refresh updates a previously stored article. [GH Issue #1836](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1836)

- Article previews now use the enclosure as their final image fallback when its media type is missing and its URL path ends in a supported image extension. An explicit non-image media type still takes precedence. [GH Issue #1840](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1840)

- A background refresh, a feed edit, a newly cached cover image or a Discover update no longer resets the article list to the top: with no article selected the list stays where you left it, and a selected article keeps its own position. [GH Issue #1855](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1855)

- The article card's keyboard focus outline remains visible within the card, clears when focus leaves, and works in popout windows. [GH Issue #1920](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1920)

- Clear buttons in Storage settings remain compact and pinned to the right side of their inputs when the desktop Settings window narrows below the two-column layout breakpoint. [GH Issue #1925](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1925)

- Dashboard article-search examples are shown only while the search field is focused.

- A podcast download that finishes while the episode plays now hands playback over to the stored audio without losing the place: the listener keeps playing from the same second, the paused stay paused, and the time label, scrubber and chapter line never flash back to the start while the local copy opens. A stored copy that disappears — deleted, renamed or moved out of the podcast folder, or dropped by a sync — sends playback back to the publisher from the position it had reached instead of stopping, and a stored copy that will not open does the same rather than leaving a silent player. A download that fails or is canceled leaves the stream alone, and the switch itself announces nothing and writes no playback-progress record. The fixture vault's podcast now streams real audio from the fixture server, so the switch can be checked mid-episode. [GH Issue #1929](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1929)

- Dashboard search is steadier to use: the article menu no longer jumps between pressing and releasing a control, **Explain search** describes the search whose results you are looking at, and the result count and "no matches" are announced by a screen reader. The menu now fits a phone-height window and scrolls inside itself instead of running under the status bar, a malformed expression is always reported as a syntax error rather than a timeout, podcast episode rows keep 48px artwork beside titles that can wrap to three lines, with metadata beneath and audio actions on their own bottom row in narrow panes, and downloaded-podcast rows show wrapped titles, metadata, and actions on separate lines. Desktop episode rows retain their existing layout. [GH Issue #1931](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1931)

- The **Podcast audio folder** field in Settings → Media is wide enough to show its whole default path: the field takes the row's control width, and **Choose folder** moves under it when the two no longer share a line. [GH Issue #1937](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1937)

- "Save a copy with a custom template…" on a dashboard card, list row or feed row now creates a second note, the way it already did in the Reader. It used to save over the note the episode was already saved to, replacing its whole body and losing anything you had added by hand; the dialog now offers **Save copy**, previews the new note's path, and leaves the saved episode pointing at its original note. [GH Issue #1948](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1948)

- The podcast player now says when an episode's audio will not play, instead of leaving a player that looks idle: `Could not play this episode's audio.` appears under the transport controls and is announced once to screen readers, and it clears as soon as a source plays or you move to another episode. This covers a publisher stream that fails or has no network, a stored copy that will not open with no publisher left to fall back to, and a play that the browser refuses. [GH Issue #1949](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1949)

- The podcast player now labels a downloaded episode as “Downloaded on this device.” [GH Issue #1951](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1951)

- Media settings now says what the Downloaded podcasts list's **Keep** action does: the note above the list carries it as its second remark — "**Keep** exempts an episode from automatic deletion; **Delete** still removes it." The note now reads as three rules, and the "Available on this device" tally is the list's own status line beneath it — so a finished download or a deletion announces the new count instead of sitting there as a fourth remark. The definition is there whether or not automatic deletion is on, because a kept episode stays kept after the rule is switched off. [GH Issue #1961](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1961)

- A refused podcast source-switch resume now leaves the player ready to retry playback. [GH Issue #1963](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1963)

- Slow podcast sources no longer log an error while they are still opening; actual playback failures continue to report errors. [GH Issue #1964](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1964)

- Podcast downloads from URLs with non-audio endpoint suffixes now use the enclosure's audio type, so they appear in Media settings and retention. Existing downloads remain playable and discoverable without listing unrelated files. [GH Issue #1971](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1971)

- The dashboard's **Menu** button behaves on a phone: the regex examples and **Search in:** row appear when you reach the search field instead of filling the menu from the start, so the menu is short again and no control moves out from under your finger; **Search** and Enter close the menu once the query is accepted, while an invalid pattern or a timed-out one keeps it open so its message stays visible; a feed refresh in the background no longer closes a menu you left open, and never puts the keyboard back up on its own (a refresh that lands while you are typing still rebuilds the menu, so the field loses focus); and the duplicate **Keyboard shortcuts** row is gone, with Settings → General → **Keyboard shortcuts** and the Show keyboard shortcuts command still opening the reference. [GH Issue #1977](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1977)

- YouTube videos play in the Reader and in articles on Android instead of staying black.

- Read, starred, saved, and tag state and playback positions no longer disappear when Android saves the state file as an empty file, or when two saves run at the same time. The plugin now checks each new copy before it replaces the old one. [GH Issue #2091](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2091)

- Keyword rules no longer freeze Obsidian while the plugin loads. The plugin now checks stored articles at startup only when a rule has **When this rule hides an item, mark it as read** turned on. [GH Issue #2105](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2105)

- The countdown on a podcast download now says `tomorrow` when 24 to 48 hours are left, and `today` only in the final 24 hours. [GH Issue #2114](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2114)

- Saved-note templates now escape values placed inside double-quoted YAML properties, so an article title, summary, author, or other value containing a double quote no longer breaks the note's properties. The same values in the note body stay unchanged, and the web viewer's templates get the same fix. [GH Issue #2117](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2117)

- **Save as new template** now keeps **Include article references and credits** and applies it to that save. [GH Issue #2119](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2119)

- Deleting a tag now asks first and removes its article assignments, auto-tag rules, media defaults, and saved tag-filter references, so refreshes cannot restore it. [GH Issue #2122](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2122)

- Read, starred, saved, and tag changes and playback positions are no longer lost when two computers sync a vault that is in the same folder path on both. Each device now has its own ID for changes that are not saved yet. Changes that were already lost this way cannot be recovered. [GH Issue #2126](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2126)

- Read, starred, saved, and tag changes and playback positions that one device has not saved yet are no longer removed by another device's cleanup when a tool such as Syncthing or Git syncs the whole plugin folder, also when they arrive while that other device is open. Keeping data in the plugin folder is still meant for one device. [GH Issue #2129](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2129)

- Podcast downloads no longer fail on Windows and macOS when the podcast audio folder, or the podcast's own subfolder, already exists with different upper or lower case. The episode is saved in the existing folder and appears in the Downloaded podcasts list. [GH Issue #2139](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2139)

- Choosing **Select articles**, cancelling selection, removing a tag from selected articles or using **Undo** no longer jumps the article list back to the top: the list keeps the article you were reading in place, or the nearest surviving article when one above it was removed. [GH Issue #2141](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2141)

- Buttons in dialogs no longer overlap when a label is long or the window is narrow, and on phones the choices in confirmation prompts such as **Mark hidden items as read?** stack vertically, so tapping **Cancel** always cancels. [GH Issue #2142](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2142)

- Android users can select `.opml` files in the OPML importer. Unsupported extensions remain rejected after selection. [GH Issue #2143](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2143)

- The **Feed refresh timeout** setting now saves when you leave the field or press Enter, so deleting `60` no longer saves `6`. An empty or invalid value restores the last saved one. [GH Issue #2144](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2144)

- Twitch live channels and VODs play in the Reader again on Obsidian desktop 1.16, where the player was an empty black box. If the Twitch player cannot load there, the Reader now says so. [GH Issue #2151](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2151)

- Shard storage v2 keeps more unsaved article changes in two rare cases. When a sync tool briefly puts an older `user-state.json` back, your last change made in the meantime is kept. Cleanup also leaves unsaved changes in place that a newer plugin version recorded and this version cannot read. [GH Issue #2158](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2158)

- Starred articles that you import while a feed is still being fetched for the first time are no longer deleted. [GH Issue #2182](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2182)

- With Shard storage v2 on two devices, a device no longer loses its earlier read, star and tag changes when the other device's newer `user-state.json` syncs in. Each device now keeps its own changes for 30 days, up to 2,000, and applies them again if the synced file does not have them. [GH Issue #2191](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2191)

- The tag menu no longer covers the buttons of the **Delete tag?** dialog. [GH Issue #2195](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2195)

- Exporting OPML or a data bundle on Android no longer replaces Obsidian with a black screen. The file is now saved in your vault, in the folder that Obsidian uses for attachments, and a message shows where it is. [GH Issue #2205](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2205)

- On small phones, every row of the dashboard menu can now be scrolled above Obsidian's bottom bar. [GH Issue #2207](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2207)

- On mobile, an open sidebar now updates right away after you delete all feeds (with or without folders) from the feed manager, or import starred articles. Before, it showed the old list until you closed and reopened it. [GH Issue #2220](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2220)

- In the Dashboard menu, tapping outside the search field now hides its extra search options again.

### Developer

- The build comment on a pull request is now serialised per pull request, and its lookup reads every page of comments and only rewrites a comment the workflow itself created. Two `Test` runs finishing close together update that one comment instead of posting a second copy of it, so a push no longer sends the same notification twice. [GH Issue #1863](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1863)

- The CDP harness's `shot` command and `@shot` repl step take `--focus <selector>`, which scrolls the element under test into frame, opens a collapsed `<details>` above it, and fails when the selector matches nothing — so a capture cannot silently show the wrong part of the page. The fixture server writes every line it prints to `fixture-server.log` at the repository root (announced at startup, `--log <path>` to move it, `--no-log` to keep it in the terminal only), so a finished session keeps its requests as evidence. A new `npm run check:branch-fresh` fetches `origin/dev` and fails, naming the missing commits, when a branch's base has moved; `AGENTS.md` and the review skill point at it before review or hand-off, because findings drawn from a stale base describe a file that is not the one under review. The code-review skill now asks, for each new or changed behaviour test, for the revert/assertion pair that proves the test can fail. `docs/development/fixture-vault.md` documents the podcast player's selectors, the collapsed-`<details>` trap and the focus rule, and `npm run check:fast` gives a per-iteration gate (format, lint, production types, test types) for changes that need no bundle. The pre-push hook now refuses a non-fast-forward push to `dev`, `master` or a `release/*` branch unless `ALLOW_PROTECTED_PUSH=1` is set, and `AGENTS.md` records the two habits that keep a shared checkout safe: scratch scripts with `set -euo pipefail` and absolute paths, and reviews of a detached snapshot rather than the live tree. [GH Issue #1942](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1942)

- The development lockfile records **eslint 10.17.0** and **eslint-scope 9.1.3**, and eslint is pinned exactly, so a future eslint release cannot break `npm ci` for every pull request and push to `dev`. Plugin behaviour is unchanged. [GH Issue #1966](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1966)

## 2.8.1 - December 4, 2026

For a user-facing overview, see the [RSS Dashboard 2.8.1 release notes](docs/releases/2.8.1.md).

### Fixes

- Product and platform names now keep their capital letters everywhere the plugin shows them: the Dashboard, Discover and Kagi Smallweb tabs, the ribbon tooltip, the **Open RSS Discover** command, and the settings rows that name the plugin read `RSS Dashboard`, `RSS Discover` and `Kagi Smallweb` where some of them used a lower-case spelling, and `Mastodon` stays capitalised. Short labels follow sentence case too (`Fastest`, `View blog`, and `the reader` in the settings help text), the About tab's attribution reads as one sentence again while still crediting Marcd35's development and support since version 2.2.0, and the video and podcast errors and notices say `Video ID`, `Audio URL` and `Video URL` instead of `id` and `url`.
- Saving a per-feed article limit now keeps articles protected by your General settings, including unread articles when **Protect unread articles** is enabled; the limit applies to unprotected articles, so a feed can retain more than the number you set. [GH Issue #1771](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1771)

### Developer

- The duplicate-issue notice on a pull request now runs on `pull_request` instead of the by-default-blocked `pull_request_target`, so it stops failing before its job starts; a pull request from a fork is skipped with a logged reason instead of failing, and its "already posted" check reads every page of comments so a long pull request no longer gets a second copy. [GH Issue #1866](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1866)

## 2.8.0 - December 3, 2026

For a user-facing overview, see the [RSS Dashboard 2.8.0 release notes](docs/releases/2.8.0.md).

### Features

- Tag background and text colors now support opacity through collapsed, labeled sliders and numeric entry in global defaults, tag editing and creation, and sidebar quick-add. Import Starred can set the background opacity of all new tags in the preview at once. The opacity row fills its available width on desktop, phones, and tablets, with the slider taking the space beside the value field. Translucent colors are saved as `rgba()` values, palette previews show transparency over a checkerboard, and Import Starred’s Reset clears both background and text overrides to restore inherited defaults. [GH Issue #1641](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1641)
- Saved article templates can use `{{audioUrl}}` for the publisher-provided audio URL in note content, frontmatter, filename patterns, and web-viewer templates. It expands to an empty value when unavailable and does not download audio. [GH Issue #1757](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1757)
- You can now choose whether the reader opens an article on its RSS content or on the fetched page. **Settings → Display → Reader → Show fetched content first** turns it on for every feed, and each feed's options have an **Article content shown first** dropdown (**Use global setting**, **RSS content** or **Fetched content**) that overrides it. With fetched content first, the reader switches to the fetched version once it loads, unless you have already started reading (scrolled past a line, used the keyboard, selected text or clicked); then it keeps the RSS content and offers **Show fetched content**. The setting applies to the dedicated reader and the inline article view. [GH Issue #1748](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1748)
- On mobile, **Reader view location** now offers **Main view** and **Inline**. A saved sidebar reader location uses **Main view** on mobile and remains saved for desktop. [GH Issue #1777](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1777)
- A Bluesky post opened in the Reader's **Fetched content** now shows the post's text and every picture at full size (up to 20), and a post with a video shows its text, the video's poster image and a **Watch on Bluesky** link. Previously Bluesky's post page gave the Reader nothing to show, so a Bluesky feed offered no fetched content and no pictures. The card's **fetch cover from the article page** action now uses the post's own first picture instead of the author's avatar or a picture from a reply, and a text-only post gets none. This reads only the post page the fetch already returns, with no extra request. [GH Issue #1738](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1738)
- On a phone or tablet, a new **Swipe between panels** setting (**Settings → General → Mobile navigation**, off by default and hidden on desktop) treats RSS Dashboard as three panels: the sidebar, the dashboard, and the reader. Swipe right on the dashboard to open the sidebar, and swipe left inside the sidebar to close it. Swipe left on the dashboard to return to an article from the current session, or swipe right in the Reader to go back to the dashboard. A swipe that starts on a horizontally scrolling table or code block, a text field, a slider such as the podcast seekbar, the sidebar icon row, or the image lightbox is left alone, and so is vertical scrolling. While the setting is on, it turns off Obsidian's own swipe gestures, such as swipe-to-open-sidebar, inside RSS Dashboard views, which it can only do by relying on Obsidian internals, so an Obsidian update could change it. It does not apply when the reader opens in the left or right sidebar. [GH Issue #1728](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1728), [#1729](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1729), [#1730](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1730), [#1731](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1731)
- Use **Settings → Display → Card press animation** to decide whether article cards shrink slightly while pressed on a touch device. The setting is on by default, and the animation stays off whenever your system asks to reduce motion. The tap background highlight is independent of the animation. [GH Issue #1703](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1703), [GH Issue #1727](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1727)
- Discover no longer recommends Reddit feeds ahead of Reddit's announced RSS retirement; existing subscriptions are unchanged. [GH Issue #1705](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1705)
- A new button at the left of the dashboard's header buttons, before the filter button, fetches cover images for every card on the page. It uses the same download icon as a card's cover control, runs three page requests at a time, and skips cards that already hold a fetched cover. Press it again to cancel a run: requests already started finish and keep their covers. A single notice reports how many covers were fetched. The button appears in the Card and Feed views, and a new **Show fetch all covers button** setting under Display (on by default, and available while **Show cover images** is on) turns it off. [GH Issue #1702](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1702)
- Twitch VODs now play in the Reader and the dashboard's inline reader. A video item whose link is `twitch.tv/videos/<id>` (for example from a `twitchrss.appspot.com/vod/<channel>` feed) opens Twitch's own player in place of the empty video view, with a **Watch on Twitch** link beneath it that works even if the player does not load. Nothing is requested from Twitch until you open the video. Other VODs from the same channel are listed under the player using their cover images. Resume position is not remembered for Twitch videos, and saved notes are unchanged. [GH Issue #1369](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1369)
- The Tags settings now let you choose global background and text defaults. Changes are a draft shown in a Preview card until you press **Apply**, which asks whether the new defaults change every tag that uses them or only tags created from now on (existing tags keep their current colors). The Tag shape previews are drawn in the applied defaults, Reset all tags to defaults shows a before and after, and the Add new tag row previews the tag as you build it. Edit tag controls can independently inherit either default. [GH Issue #1631](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1631)
- New tags inherit global background and text defaults until a color is changed. This applies to the Tags settings, Add tag modal, tag-menu and sidebar quick-add rows, and new labels from starred imports. [GH Issue #1632](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1632)
- Filled tag chips in cards, lists, and both Readers now use the resolved background and text colors. Open views refresh those colors when tag overrides or global defaults change. [GH Issue #1633](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1633)
- Tag filter menus, multi-select swatches, startup filters, and sidebar indicators now use inherited tag backgrounds. Open filter and multi-select menus and sidebar indicators refresh when defaults or tag overrides change. [GH Issue #1634](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1634)
- Edit-feed inherited tags, starred-import chips, podcast-player chips, and episode-list tags now display resolved backgrounds and text, including updates to inherited colors while a podcast is open. [GH Issue #1635](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1635)
- Add and Edit tag modals and the global tag-default fields now include independent Palette and Color dropdowns with System, Vintage, Pastel, and High Contrast presets (High Contrast is the extreme of each hue; there is no Indigo, so Purple stays distinct; System Purple is Obsidian purple, `#8a5cf5`); selecting a palette leaves the field unchanged until a named color is chosen. Each color picker in the Tags settings and the Edit tag dialog has a **Randomize** dice button that picks a random color. The color can be anything, so it may be hard to read against the paired color. [GH Issue #1636](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1636)
- Tags without a stored background or text override now inherit `#8a5cf5` and `#ffffff` by default. Starred imports and automatically added Saved tags keep inheriting instead of saving resolved colors, and article-state journals and portable data bundles preserve explicit orphan overrides. [GH Issue #1630](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1630)
- **Settings → Display** gains **Article title size**, a slider from 50% to 200% (default 100%) that scales the title text in the dashboard article list, with a reset button. It applies to Card, List, and Feed views, including the smaller sizes used at tablet and phone widths, and leaves summaries, the Reader, and dialogs unchanged. Titles keep their line limits and cards and rows grow with the text. [GH Issue #1640](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1640)
- Saved article filenames can now use up to 245 characters, including any collision suffix, while preserving the 255-byte filename limit. [GH Issue #1545](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1545)
- The Tags tab now lets you rename a tag where you manage it: each row shows the tag as a chip and gains a pencil that opens the same **Edit tag** dialog as the tag menus and the sidebar. Renaming updates every article, folder auto-tag rule, per-feed custom tag, and Auto tagging default that uses it, so the tag keeps applying after the next refresh; a saved tag filter for the old name is cleared rather than left matching nothing, and recoloring also recolors folder rules. [GH Issue #1526](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1526)
- Both readers now show where an article came from: a **Source** line under the article, with the article's full web address as a link that opens in your browser, truncated to fit a narrow pane and showing the whole address on hover. It appears for the RSS and Fetched content versions and below video and podcast players, and is left out when the item's link is missing or is not an http(s) address. The line is part of the Reader only, so saved notes and copied content are unchanged. [GH Issue #1507](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1507)
- A GitHub issue opened in the Reader's **Fetched content** now reads as plain text instead of GitHub's app layout: one line saying Open or Closed, who opened it and when, and its label names, followed by the issue body and a **Comments** section, with no avatars, role badges, reaction text or empty list items. It reads the issue data the fetched page already carries, so nothing extra is requested, and only `github.com/{owner}/{repo}/issues/{n}` links are affected: pull requests, discussions, releases, commits, gists and every other site keep their current output, as does an issue page whose data is missing or unreadable. Each comment shows as `@author - date` followed by its text, in order, bot comments included; hidden and minimized comments and timeline events are skipped. Only the comments GitHub sends with the page appear, and when some are missing a closing line reads "Showing N of M comments (K hidden by GitHub). Open on GitHub for the rest" and links to the issue. [GH Issue #1499](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1499) [GH Issue #1498](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1498) [GH Issue #1394](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1394)
- While the dashboard has focus, pressing `` ` `` returns the article list to the start of the current view and selects its first article without opening it — the first one an active search leaves visible — moving back to page 1 when the view is on a later page. The folder or feed, status and tag filters, search, and page size stay as they are, and the key does nothing when the view has no articles. The shortcut help and the keyboard shortcuts guide both name the key. [GH Issue #1465](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1465)
- The shortcut reference now groups keys by where they work. **Dashboard view** lists every key that works in the dashboard, including the article actions and `r` (refresh feeds), **Article manipulation** lists only the keys that work in both the dashboard and the Reader, and **General navigation** holds just `?` and `Esc`. The dialog, the note saved to the vault, and the keyboard shortcuts guide agree row for row. [GH Issue #1469](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1469)
- The dashboard's footer controls and the cover control now name the key that runs the same action: **Mark as read (m)**, **Add to starred items (f)**, **Manage tags (t)**, the save tooltip with **(s)**, and cover fetch or restore with **(Shift + c)**. Each tooltip keeps the sentence it had and adds the shortcut in brackets, in card, list and feed views, and the hint stays after a read, star or saved change updates the tooltip in place. The hint is derived from the keymap, so changing a binding's key changes the tooltip with no second edit. The Reader toolbar and the dashboard's inline reader keep their current labels. [GH Issue #1467](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1467)
- When marking read, starring, or tagging removes the selected card from the filtered list, the selection now moves to the next card in the order shown (the previous one if it was last, none if nothing remains) without opening the Reader, and focus returns to the dashboard instead of another card's read button, so your shortcuts keep working. `,` opens that neighbour once rather than skipping a card, and clicking a card's read, star, tags, save, or cover control selects that card and, after a mouse click, hands focus back to the dashboard. [GH Issue #1468](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1468)
- While the dashboard has focus and an article is selected, `Shift+C` now runs that article's cover-image action: it fetches the page's cover image when the cover is the feed's own or absent, and restores the feed's cover on the next press, so repeated presses alternate. It is offered exactly when the visible control and the right-click menu offer the action, shows the same busy state, and rebuilds the article in place. It is listed as **Shift + C** under **Dashboard view** in the shortcuts dialog and the guide. [GH Issue #1466](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1466)
- Saving a YouTube video item now leads the note with a playable video embed and a **Watch on YouTube** link, built only from the item's validated video ID, instead of only its thumbnail and description. The saved video plays in Reading view. An item with a missing or invalid video ID keeps today's thumbnail and description, and a video already present in the feed's content is not saved twice. [GH Issue #1237](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1237)
- A read, star, tag, saved-note, or playback-progress change is now written to a device-local journal the moment you make it, so it survives an abrupt Obsidian close or a synced settings reload that arrives before the next save. A coalesced checkpoint folds those changes into the shared article-state file, writes that file through a temporary file plus rename, and trims the journal only after a later load or checkpoint reads that checkpoint back from the file, so a sync client replacing the file with an older copy that has no newer checkpoint does not erase your reads. A reload keeps your in-flight local changes by replaying them over the synced file before the dashboard renders, and a read-only or failed-load session writes no journal and no checkpoint. [GH Issue #1387](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1387)
- Marking an article read from the dashboard now removes it from the Unread view at once, instead of after the save finishes: the row, the sidebar's unread count, and the filter counts update in the same click, and Card, Feed, and List views behave the same. Marking an article unread in the Read view removes it just as promptly, and rapid clicks across several cards each respond immediately. When the removed row held keyboard focus, focus moves to the next or previous article's read control, or to the article list when no article remains. Pagination clamps and the empty state still appear correctly after a row leaves. Article state is written just after the interaction, in one coalesced save. [GH Issue #1385](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1385)
- Podcast episodes whose description lists timestamped chapters now show a clickable marker on the player's seek bar for each chapter. Hover or focus a marker to preview its start time, title, and length as plain text; click it, or press Enter or Space, to jump there without changing play or pause. The markers sit on the track, dim once the playhead has passed them, and the one-line label under the bar names the chapter being played. Chapter timestamps are parsed from the same notes text the details panel shows, so **Settings → Media → Podcast player → Show chapter markers on the seek bar** (on by default) and the **Toggle podcast chapter markers** command turn them off and on for every open player. Many shows list no timestamps, so most episodes show no markers. [GH Issue #1374](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1374)
- While a sleep timer is running, the podcast seek bar now previews how much of the episode will play before it stops: a second fill starts at the playhead and runs to the projected stop, in the sleep timer's colour at reduced opacity, tucked behind the played fill so the two read as one bar. The projection accounts for playback speed, stays put while paused, and moves at once when you seek or change speed. A timer that outlasts the episode runs to the end of the bar, **End of episode** runs from the playhead to the end, and no band appears when the timer is off or the episode length is unknown. **Settings → Media → Podcast player → Show the sleep timer band on the seek bar** (on by default) turns the preview off without changing the timer. [GH Issue #1371](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1371) [GH Issue #1447](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1447)
- The sidebar's folder chevron is now easier to hit: its click and tap area is 32×32, and 40px tall on touch, while the folder rows keep their compact ~27px desktop height and the folder name does not move. The folder right-click and long-press menu gains a collapse/expand action that reads the folder's current state, and now leads with **Refresh all feeds** and **Refresh details**. **Delete folder**, **Delete feed**, **Delete selection**, and **Delete tag** use the theme's warning colour for both their text and icon on Obsidian 1.10.0 and newer.
- YouTube focus mode is now **Video focus mode** and covers Twitch VODs as well as YouTube videos. Toggle it under **Settings → Media → Video player → Video focus mode**, with the **Toggle video focus mode** command, or with `Shift+F` while the dashboard or Reader has focus. Each control saves the setting and updates open videos. Focus mode hides the watch link, source line, description, and related videos. Turning it off restores them without reloading the player. Existing hotkey assignments still work. [GH Issue #967](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/967), [GH Issue #1538](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1538)
- Twitch VODs and live channels now play in the Reader and the dashboard's inline reader. A video item whose link is `twitch.tv/videos/<id>` (for example from a `twitchrss.appspot.com/vod/<channel>` feed) opens Twitch's own player in place of the empty video view, with a **Watch on Twitch** link beneath it that works even if the player does not load. The live entry that feed lists first links to the channel, `twitch.tv/<channel>`, and is now treated as a video: it opens Twitch's live player the same way, starts muted (unmute it in the player), and shows Twitch's own offline screen when the channel is offline. Nothing is requested from Twitch until you open the video. Other videos from the same channel are listed under the player, with a **LIVE** label in place of a cover image for a live entry. Resume position is not remembered for Twitch videos, and saved notes are unchanged. [GH Issue #1369](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1369) [GH Issue #1539](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1539)
- The dashboard's failing-feed alert icon now matches the muted colour of the `Last checked...` status text beside it, and no longer waits for the feed to recover before it can be quietened: right-click it, press the context-menu key while it has focus, or hold a 500 ms touch long-press to hide it until the next refresh attempt. Left click, Enter, and Space still open the **Feed error** dialog, and the status text, its announcements, and the failing count are untouched. The icon returns on the next refresh attempt and when the dashboard is reopened, and nothing is written to your settings. [GH Issue #1353](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1353)
- **Settings → RSS Dashboard → General → Proxy** gains **Test all proxies** and **Test selected proxy**, which fetch one fixed neutral page (`https://example.com/`) through each proxy in parallel and show each result inline under the dropdown, colour-coded and always labelled in words: **fast** (under 2 s), **slow** (up to 5 s), **timed out**, or **failed** with the reason (`HTTP 502`, `no content`, `DNS`). The fastest proxy is marked, and when every proxy times out the block says so instead of leaving a wall of red. **Test selected proxy** is unavailable on **auto**, on an empty choice, and for a custom URL that is not saved yet, each with a tooltip saying why. Both buttons are disabled while a check runs, and no request is sent until you press one: opening the tab, changing the dropdown, and reloading send nothing. Results cover the full-article fetch only (not feed refresh), never send a configured feed URL, an article URL, or browsing history, and last for the session — the next run replaces them and a reload clears them. Nothing is written to your settings. [GH Issue #1298](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1298)
- A card whose item has no image can now get one from its article page: right-click the article (or use the ghost control at the right end of the card's tag row, after the tags and their **+n** chip) and choose **Fetch and replace cover image**, or **Replace cover image from the fetch** when it already has one. The page is requested once, only its declared image is read (`og:image`, then `twitter:image`), and the image is stored on the item so the card, the feed-view hero, the Reader hero, and a saved note's `{{image}}` all use it. Nothing else about the article changes: no page content is saved, and the item is not marked read. While it fetches, the article shows a busy state; a failure explains why in one notice, and a success needs none. Offered in the tag row of Card and Feed views while **Show cover images** is on, and on an article with no tags the row holds the control alone. On a fetched article, the page's own image is the Reader hero and the cover when the feed supplies no picture, so the card, the feed-view hero and a saved note agree; the RSS content version keeps the feed's image, and avatar images and tracking pixels are skipped. [GH Issue #1314](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1314)
- A cover image fetched from an article page can now be undone. When the cover you see came from the page, the article's cover control — the same ghost control in a card's or feed item's tag row, or the right-click menu — offers **Restore cover image from feed**, or **Remove fetched cover image** when the feed itself supplies none. Restore puts back the image the feed provides, read from data the article already stores, so it is instant, offline, and sends no request, and the fetched image is what every cover surface shows, including the feed-view hero, which previously kept the feed's own image. The fetch also records where the image came from: a refresh that finds the feed's own image takes it back, and the control returns to the fetch labels. An article whose cover came from the feed offers **Fetch and replace cover image**, or **Replace cover image from the fetch** when it already has one. [GH Issue #1330](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1330)
- A feed import that fails or times out in the background is no longer silent. One message per import batch names how many feeds failed or timed out and the reason, shown as a notice and announced in each open dashboard's status region, so a user who is not looking at the sidebar still learns the import failed. Successful imports keep their existing completion notice, and the "Feeds refreshed" tally still counts refresh failures only. [GH Issue #1308](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1308)
- On the Discover page, the whole row of a sidebar filter is now the target, not just its small checkbox: click a row's text, its count, or the space beside it to toggle that filter. A parent category row expands or collapses its children when clicked, and its checkbox still selects it, so one click always means one thing. Rows highlight on hover and when their checkbox has focus, and keyboard use is unchanged: Tab still reaches each checkbox and Space still toggles it. The mobile Discover filters sheet inherits the same behavior. [GH Issue #1285](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1285)
- Saved notes can now record which version a save wrote. A new `{{contentSource}}` variable fills a `contentSource:` row in the default article template, printing `RSS content` or `Fetched content` — the version the note actually holds, which is not always the version you asked for. A save set to **Fetched content** that falls back to the feed item's own text (a failed fetch, or a page that returns nothing usable) records `RSS content`, and an article saved from the web viewer records `Fetched content`. The settings reference lists the variable in its **Content** group, `{{source}}` still means the feed title, and the **Clear** button's minimal template is unchanged. The row ships in the built-in default template, so a fresh install gets it. A default template you have already saved keeps its own text: add a `contentSource: "{{contentSource}}"` row to it, or press **Reset** under **Settings → Article Saving**, to record the version in your notes. [GH Issue #1248](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1248)
- Saved notes now keep a feed's HTML tables as GitHub-Flavored Markdown pipe tables instead of flattening the cells into loose paragraphs. This covers every Markdown save path: fetched content, the fetch-failure fallback, RSS content, the Web Viewer save, and the Reader save. Inline formatting inside a cell (links, emphasis, code) is kept. Where GitHub-Flavored Markdown cannot express the table, the outcome is fixed: a `colspan` cell's text goes in its first column and the row is padded (the table widens to its widest row), `rowspan` is ignored, a header cell's `align` sets that column's `:---`, `:---:`, or `---:` alignment, a list or paragraph inside a cell becomes one line joined with `<br>`, and a literal `|` is escaped. [GH Issue #1193](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1193)
- A YouTube video embedded in an article's feed content now plays inline in the Reader and the dashboard's inline reader. The empty space becomes a click-to-play placeholder with a play control, the article title, and a **Watch on YouTube** button; clicking play loads the video in place, with the **Watch on YouTube** button staying beneath it as a fallback. Nothing is requested from YouTube or Obsidian's embed host until you click play. The fetched article view and saved notes are unchanged. [GH Issue #1173](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1173)
- **Save full content** is now **Default save version**, a dropdown under **Settings → Article Saving** with two choices: **RSS content** (the feed item's content, falling back to the feed description, then the summary) and **Fetched content** (the article page, falling back to marked RSS content when the fetch fails). Your current choice carries over: on becomes Fetched content and off becomes RSS content, including from an exported settings file made before this change. New installs start on Fetched content, as before. Saves write the same content as before. [GH Issue #1183](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1183)
- A saved template can now set its own **Save version**, so one feed saves a different version from the rest: the saved-template editor has a **Save version** dropdown with **Use Default save version (<your current setting>)**, **RSS content**, and **Fetched content**. The first option keeps every existing and new template on the **Default save version** setting, so nothing changes until you choose otherwise. A feed-assigned template's choice also appears in the save tooltip and the post-save notice, and the Reader waits for the fetched page only when the resolved version is Fetched content. The web viewer's save dialog is unchanged, because it saves a page rather than a feed item. [GH Issue #1185](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1185)
- Both readers show RSS content immediately while content from the article page loads. Switch between cached RSS content and fetched content explicitly, keeping a separate reading position for each. Successful short fetched bodies are available through the toggle without being announced as failures. Page metadata still persists once to its own article if fetching finishes after navigation or close. Fetching and failure states are announced, and the direct request, sequential proxies, and article fallback share one Fetch timeout budget. [GH Issue #954](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/954)
- The Reader no longer re-fetches an article page that already failed. When the full-article fetch fails on a network error or timeout, the failure and its reason are saved with the article, later opens skip the fetch and show the feed content with a banner naming the reason, and **Try again** fetches the page on demand. A successful fetch clears the failure, and after 24 hours the article fetches on open again. While a failure is remembered, its banner replaces the paywall banner on an article earlier marked as paywalled; a page that answers as paywalled still shows the paywall banner. A page that answers with a bot challenge (a 403 "Just a moment..." page) is a blocked fetch, not a paywall: the Reader keeps the RSS content and offers **Try again** and **Open in browser**. [GH Issue #1110](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1110)
- Card and feed views show a muted, accessible "No description" placeholder when summaries are on and neither text nor a displayed image is present. [GH Issue #964](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/964)
- Reader images now load lazily and fade in, with a placeholder that reserves their space while they load. Images are capped at 60% of the window height (up to 600px) without distortion; click an image to view it full size. The fade honors the reduce-motion setting, and failed images stay visible. [GH Issue #946](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/946)
- Add an optional status bar label with the same version, build identifier, and timestamp shown in About. [GH Issue #803](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/803)
- Sidebar toolbar and article-header icon actions use native buttons with built-in keyboard activation. [GH Issue #502](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/502)
- Saved article templates can now be edited independently, selected as the global default, assigned per feed, and given custom folders and filename patterns. The Reader custom-save dialog previews the resulting name and allows a one-save override. Article saves use collision-safe filenames while preserving identified note paths. [GH Issue #762](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/762) [GH Issue #763](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/763)
- Added **Focus mode** under **Settings → Media → YouTube player** (off by default). When on, the YouTube player in the Reader and the dashboard inline reader shows only the video: the title, channel, date, tag chips, description and the "From the same channel" list are all hidden, and the Reader header keeps only its back button. With Focus mode off, YouTube videos now show their tag chips under the title, channel and date. Changing it updates an open video without restarting playback; stored descriptions, search and saved notes are unchanged. YouTube's own end-of-video suggestions cannot be turned off and still appear. The gray box under every YouTube video with the **Watch on YouTube** button and the terms of service link is removed; the YouTube terms link stays in **Settings → Media**. [GH Issue #785](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/785)
- Added `{{firstSeenISO}}` for the article's first-seen local date in `YYYY-MM-DD` format, using the same date fallback as `{{firstSeen}}`. [GH Issue #761](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/761)
- Reader images now show useful descriptions and filenames in themed tooltips; lightbox images are keyboard-operable and announce image descriptions accessibly. [GH Issue #747](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/747)
- Sidebar search now says when nothing matched instead of leaving the sidebar blank. A search with no matching feeds or folders shows **0 results** and **No matches found.**, as Obsidian's own search does, and the message clears when the query changes or the search is cleared or closed. [GH Issue #678](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/678)
- The Reader's description callout now shows the article page's own description once the article has been fetched, labelled "Description", and keeps it on the article. A feed description that ends with a "The post … appeared first on …" footer no longer shows the footer. [GH Issue #795](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/795)
- Feed authors are cleaned when a feed refreshes: every author element is kept, and each one is cut at its first comma or pipe, so "Jane Doe, Professor of Law, Example University" and "Jane Doe | Politics" show as "Jane Doe". Articles also store their author names as a list. [GH Issue #798](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/798)
- Saved notes can use `{{description}}` (the article page's own description, or the feed's blurb when the page has none) and `{{excerpt}}` (a short preview, only when there is no description). `{{author}}` now shows the cleaned author names when the article has them. [GH Issue #807](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/807)
- The template variable help in Article Saving settings is now grouped under headings (article dates, first-seen dates, save date and time, article and feed details, content, links and media), with clearer descriptions and the previously missing `{{isoDateTime}}`. [GH Issue #764](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/764)
- The template variable help in Article Saving settings now explains that `{{author}}` joins several author names with a comma and a space, and which date variables share the article timestamp (`{{date}}`, `{{dateShort}}`, `{{date:YYYY/MM/DD}}`, `{{isoDate}}`, `{{isoDateTime}}`) and which are independent (first-seen and save-moment values). [GH Issue #1051](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1051)
- Article Saving's default template now has **Use as default**, **Reset** and **Clear** buttons and a line showing which template default saves use. The check on **Use as default** turns green and the button stays inert while the template above is already the default. [GH Issue #1037](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1037)
- Saved notes can use `{{language}}`, the article's language (for example `en-GB`). It comes from the article page, or from the feed's own language when the page declares none, and the whole line is left out of the note when neither is known. [GH Issue #809](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/809)
- The version status bar label is now announced as a status named "RSS Dashboard version <version>" and opens the dashboard when clicked. The command palette gains commands to open each settings tab, focus article search, clear filters, filter by all, unread, read, or starred, switch list, card, or feed view, collapse or expand all folders, and, while the Reader is open, move between articles, close the Reader, toggle star or read, open tags, and open the original article. None sets a default hotkey. [GH Issue #827](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/827)
- Refreshing feeds now tells screen readers what is happening. Each dashboard has one hidden status region that announces when a refresh starts, then once when it finishes with the number of new articles and any feeds that failed or timed out, and when a refresh is stopped or fails. A background refresh of due feeds stays quiet unless it found new articles or errors. The dashboard also marks itself ready (`data-rss-ready`) once its first render has finished, so test tools can wait for it. [GH Issue #842](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/842)
- The Reader toolbar (save, read, star, tags, reader settings, open in browser) and the inline reader toolbar now use native buttons, so every action can be reached and activated from the keyboard. The toolbar is a single Tab stop: Left and Right Arrow, Home, and End move between its buttons, and Tab moves on. Tags and reader settings report whether their menu is open. [GH Issue #837](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/837)
- The Reader's back button (in the Reader tab and the inline reader) is now a native button named "Back to dashboard", so it can be reached with Tab and activated with Enter or Space. [GH Issue #898](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/898)
- The dashboard Save buttons (article card, list row, right-click menu, and inline article header) now offer **Save with default settings** and **Save to custom folder...**, the same choices as the Reader, so a folder, saved template, and filename pattern can be chosen per save from the article list. The keyboard save shortcut still saves with default settings. The save dialog now stays open when a save fails. [GH Issue #836](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/836)
- The command palette gains **Mark all articles in view as read** and **Mark all articles in view as unread**, which act on the current filtered view like the header-menu buttons (no confirmation, no default hotkey). The Notice for both the commands and the buttons now names the view, for example `Marked 14 items as read in All Unread articles`. [GH Issue #856](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/856)
- The plugin now honors the operating system's reduce-motion setting. With it on, fade-ins, slide-ins, hover and expand transitions, and decorative loops (gradients, skeleton pulses) end at once, the article list adds and removes rows without collapsing or expanding them, and the mobile sidebar search scrolls into view without animating. Loading spinners keep turning, slowly, so a busy indicator is still visible. [GH Issue #867](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/867)
- Card View and Feed View previews now show the feed's own description when the article also ships a full body, instead of the first lines of the body. A description that is too short, repeats the title, or restates the start of the body is skipped, and previews are otherwise unchanged. A preview never changes after you open an article. Feeds that ship both a body and a real description will show different preview text after upgrading. [GH Issue #829](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/829)
- A keyword filter rule's **Preview** scope (called **Summary** before) now matches the preview text shown on article cards and in the feed view, instead of the raw `summary` field, and its hint says so. Existing rules may hide a different set of articles: on feeds that ship both a body and a real description, the scope now reads the feed's description rather than the first lines of the body. It matches the preview as displayed, so text past the preview's 420-character limit no longer matches, HTML markup (such as link addresses) is not searched, and the opening of the body is searched when an article has no summary or description. Whether you have opened an article never changes what a rule matches. [GH Issue #888](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/888)
- Destructive settings actions now ask for confirmation before they run: resetting the default article template, deleting a saved template, deleting a tag, and clearing saved playback progress. Cancelling leaves everything unchanged. Deleting a tag now also removes it from folder auto-tag rules so it does not reappear on the next refresh, and deleting a saved template clears the feeds that were assigned to it. The Tags tab's **Add tag** now trims the name and rejects empty or duplicate names. The unused stored settings `customProxyUrls`, `autoTagVideos`, `openInSplitView`, and `useDomainIconsYouTube` are removed; existing data that still contains them loads unchanged. [GH Issue #919](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/919)
- Clearing **Metadata data.json location** now asks for confirmation before the vault `data.json` is moved to the trash; cancelling leaves the location and the file as they were. The OPML import mode **Overwrite** is now **Replace**, matching what it does (it replaces all feeds and folders), and the keyword rule field **Summary** is now **Preview**. The **Starred imports** description and the starred-import modal now call the tags produced by **Import labels as tags** **Label-derived tags**, each **Default folder** field on the Storage tab says an empty value means the vault root, and **Settings > Rules** notes that bypassing keyword rules also passes every article. [GH Issue #919](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/919)
- Tag chips now share one shape, set in **Settings > Tags > Tag shape**: Rectangle, Squircle, or Pill, or a custom CSS `border-radius` value. The choice applies at once in every open view and popout window, is kept in settings bundles, and **Reset to Pill** restores the default. Pill is the new default, so chips that were less rounded before now match the rest: Reader and feed preview tags (4px), the article tag menu labels (3px). Feed categories, tag color dots, and the Kagi Small Web domain and age labels keep their current shapes. [GH Issue #663](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/663)
- The keyboard shortcut reference is now discoverable: a **Show keyboard shortcuts** command in the command palette (no default hotkey), a **Keyboard shortcuts** item at the bottom of the dashboard ☰ menu (labeled with `?`), and a **Keyboard shortcuts** row with a **View** button at the top of **Settings → General**. [GH Issue #501](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/501)
- **Settings → Display** gains a **Left-handed layout** toggle beneath **Article date display**. When on, the article footer in card and feed view is mirrored so the read action sits at the right edge, within left-thumb reach. The setting is kept per device, so turning it on for a phone does not flip the layout on your desktop. [GH Issue #989](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/989)
- The Import/Export section headed **Settings bundle** is now **App preferences**, so a settings heading no longer repeats the word "settings". The section's description, buttons, and exported `rss-dashboard-settings-bundle.json` file name are unchanged. [GH Issue #1021](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1021)
- **Settings → Media → Podcast player** gains an **Apple podcast links** toggle (off by default). When on, a podcast's open menu offers an _Open in Apple Podcasts_ entry. [GH Issue #919](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/919)
- Click any `{{…}}` in the template variable reference to copy it, and use the new `{{date:YYYY/MM/DD}}` examples for custom date formats. [GH Issue #1060](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1060)
- The **Folder** field in the Add Feed, Edit Feed, and Import Starred dialogs now shows a folder icon at the start of the input, on desktop and mobile. Typed text and the clear button stay clear of the icon. Edit Feed now builds its Folder field the same way Add Feed does, so the two dialogs match, and its clear button refreshes the folder suggestions without firing a change event. [GH Issue #1378](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1378)

### Fixes

- Manually refreshing during the startup delay leaves scheduled refreshes active and lets pending feed imports resume. [GH Issue #450](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/450)
- The storage mode confirmation now names the correct shard storage version when switching to or from Legacy JSON. [GH Issue #560](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/560)
- In **Add Feed** and **Edit Feed**, custom values for auto-delete, maximum items, and refresh interval show their number fields and start with the current value. Negative numbers are set to zero so a negative refresh interval cannot accidentally select **Off**. [GH Issue #1264](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1264), [GH Issue #1265](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1265), [GH Issue #1278](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1278)
- Updated Discover feed links to use working HTTPS addresses where verified, removed dead entries, and corrected the link to Stuff You Missed in History Class. [GH Issue #1302](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1302)
- RSS Dashboard settings adapt to the width of the settings pane on desktop and touch devices. Reviewed rows put the label above the control at 400px or less and keep them side by side in wider panes. **Feed storage folder** and **Metadata data.json location** get full-width rows at every size. Dropdowns and buttons fit their text in wider panes, and settings include compact switches and color controls, slider resets, and visible chips for automatic tags. The Article saving **Template variables** reference starts expanded, and settings keep Obsidian's own row backgrounds on phones. [GH Issue #1813](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1813), [GH Issue #1819](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1819)
- Currency amounts remain text in Main and Inline Reader and in saved articles, while valid inline math still renders. [GH Issue #1818](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1818)
- Inline Reader now has the **Manage tags** action, so you can add or remove an article's tags while reading it inline. [GH Issue #1809](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1809)
- Inline Reader now has the **Reader settings** action, and formatting changes there apply the same preferences as Main Reader. [GH Issue #1808](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1808)
- Read, star, and tag changes now keep the Inline Reader on the same article position, including when a filter removes the article. [GH Issue #1809](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1809)
- The cover-image action icon now renders in Card and Feed views on Android tablets. [GH Issue #1802](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1802)
- Inline Reader now applies the Reader alignment and line-height preferences to extracted article text and description fallback, updating an open article immediately when either preference changes. [GH Issue #1804](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1804)
- Inline Reader now uses the same article body text size as Main Reader, including the Reader font-size preference. [GH Issue #1792](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1792)
- On Android, swiping right from Main Reader now plays a visible rightward transition even when Obsidian hides the outgoing tab during the animation. [GH Issue #1780](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1780), [GH Issue #1793](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1793)
- Swiping right from Main Reader now closes its tab after returning to the dashboard; swipe-left reopens the most recently closed Main Reader article in a new tab during the session. [GH Issue #1803](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1803)
- A feed icon that fails to load once is no longer hidden until Obsidian restarts: the next render, folder toggle or list redraw tries it again. An icon that fails twice in a row is still remembered and skipped for the rest of the session, and every failure immediately shows the existing fallback icon. This applies to sidebar feed rows, article-list rows and the reader header. [GH Issue #1796](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1796)
- Closing the Inline reader by swiping right over the article or pressing its back button now slides it away to reveal the dashboard. [GH Issue #1781](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1781)
- The image lightbox now shows a full-size image even when it loads immediately, and keeps the available preview sharp if the full-size image cannot load. [GH Issue #1773](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1773)
- Opening an article whose link is a PDF, an archive, an image or another file, or a page too large to read, in the reader no longer freezes or crashes the plugin while it fetches the live version. Such a link is no longer parsed: the reader keeps the RSS content, says the linked file isn't an article, and offers **Open in browser**, and it does not try again on the next open. The cover-image and article-saving fetches skip such links too. [GH Issue #1766](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1766)
- A feed that appears twice in your settings is no longer written twice when RSS Dashboard merges a synced `data.json`; the merge now keeps the first copy and drops the repeat, which otherwise showed as a second sidebar row that never refreshed. [GH Issue #1763](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1763)
- Two feeds that share one internal feed ID no longer both stay in your sidebar. When settings load, RSS Dashboard keeps the copy refreshed most recently and drops the other, so the leftover row that never refreshed or opened is gone; your articles and read state are untouched. [GH Issue #1764](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1764)
- Unstarring an article on a touch device no longer leaves a filled star showing on the star button in the reader (and on article cards) until you leave the page; the button now shows the unstarred state straight away. Desktop hover and keyboard-focus previews are unchanged. [GH Issue #1759](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1759)
- Tapping a card's cover image on a touch device to read its summary no longer makes the cover area change to a different background colour; the summary now appears on the card's own background. Desktop hover is unchanged.
- The filter status bar no longer appears underneath an article opened in the inline reader when a feed refresh or read-state change updates the counts; it returns when you go back to the list. [GH Issue #1734](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1734)
- With the filter status bar open on a phone, a thin line of the scrolled card's cover image no longer shows between the status bar and the dashboard header.
- Tapping a card's cover image or summary on a touch device no longer draws a second border around the card; keyboard focus still shows a ring. [GH Issue #1723](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1723)
- The image lightbox's buttons are no longer hidden under the iPhone status bar. On a touch device they now sit in a bar at the bottom of the screen, clear of the home indicator, with the close button in the corner and the caption above the bar; desktop keeps the top toolbar. [GH Issue #1722](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1722)
- The **Tag name** card under **Settings → Tags → Add new tag** now stacks into four rows on a phone, with the label, name field, live preview and **Add tag** button each on their own row, instead of crowding them onto one line. [GH Issue #1707](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1707)
- The filter status bar drops its "Viewing filters:" and "No filters applied -" label at mobile widths, leaving the Showing, Filtered out and Total counts. [GH Issue #1704](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1704)
- A saved-note template that places `{{image}}` in the note body, such as `![]({{image}})`, now also leaves the article's own copy of that image out of `{{content}}`, as Web Clipper does. Previously the note showed the picture twice whenever the article body repeated it at another size or behind an image resizer. A template without `{{image}}` in its body is unchanged.
- Turning off **Use site icons/favicons for RSS feeds** or **Use album/show artwork for Podcast feeds** and confirming the clear dialog now clears the cached icons of only the feeds that setting covers, instead of every feed's icon, including podcast, YouTube and Mastodon feeds. [GH Issue #1629](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1629)
- A feed item title with an unclosed formatting tag followed by a long run of text, such as `<i ` and dozens of `!`, no longer freezes the dashboard while the title is cleaned up.
- A saved table cell containing code with a backslash before a pipe, such as `` `a\|b` ``, no longer splits into an extra column.
- The buttons in the "Storage mode is being retired" upgrade prompt now wrap their labels inside the buttons instead of spilling outside them.
- The folder selector now sits directly above its button when there is no room below it, instead of opening downward over the button and off the bottom of the screen. [GH Issue #1687](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1687)
- The Discover header now scrolls away with the page instead of staying pinned over the feed cards, and the folder selector now closes as soon as you tap **Add new folder**, so the create-folder dialog opens on its own instead of overlapping a dimmed list. Cancelling the dialog, with Cancel or Escape, leaves nothing open; tap **Add to…** again to restart. [GH Issue #1684](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1684)
- The buttons in the "Apply max item limit to all feeds?" and "Apply retention change?" confirmation modals are now centered instead of right-aligned. [GH Issue #1673](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1673)
- The static version label in Obsidian's status bar no longer uses a live-status role; its accessible label and click behavior are unchanged. [GH Issue #1657](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1657)
- Reader fetch status messages remain available to assistive technology without appearing beside the content toggle. [GH Issue #1655](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1655)
- Podcast episode counts and refresh-status popup content are now populated after their status regions are inserted, so the first update can be announced. [GH Issue #1653](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1653)
- The tag-shape custom-radius input's empty validation status remains available to assistive technology so its first error can be announced. [GH Issue #1651](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1651)
- The dashboard keeps refresh details visible without treating the recreated summary as a second live region; transient refresh announcements use the stable view announcer. [GH Issue #1649](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1649)
- Older Obsidian settings sliders keep showing their formatted value without announcing it separately from the native range control. [GH Issue #1647](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1647)
- The Custom Save filename preview stays current while typing and is described by its input instead of announcing itself on each keystroke. [GH Issue #1644](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1644)
- Reader content-fetch status is now announced after its live region is inserted, so screen readers can hear that fetched content is loading. [GH Issue #1642](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1642)
- A saved-note template that places `{{image}}` in the note body, such as `![]({{image}})` above `{{content}}`, no longer writes the image twice. Previously every save also led the content with its own `![Hero image](...)` line, which often held a different size of the same picture, so the note showed it two times. When the body names `{{image}}` and the article has an image for it to fill, the saved note adds no hero of its own and the image appears once, where the template put it, as in Web Clipper; this covers RSS content, Fetched content, the Reader save and the fetch-failure fallback. A template that never names `{{image}}`, uses it only in a leading frontmatter property such as `cover: {{image}}`, or is saved for an article with no image of its own (so `{{image}}` is empty) still leads the note with the hero. The variable's help text under **Settings → Article Saving** now says so.
- Feed previews now pick an article's image in the order its feed offers them: the first image in the article body (`content:encoded`), then an image `media:content`, then an image enclosure. Previously the preview skipped the body and `media:content` images and fell back to the enclosure, or showed none. A `media:content` that is audio or video, or has no address, is skipped in favour of the next source. [GH Issue #1609](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1609)
- A successful Retry in the feed preview now removes the earlier error message and Retry button, and a failed Retry shows a single error instead of stacking another. [GH Issue #1610](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1610)
- Read, Save, Star, and Tags actions no longer change the selected article or scroll the dashboard when activated in List, Card, or Feed view. [GH Issue #1613](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1613)
- Dashboard and Reader article actions now share dim idle icons, semantic-color hover and keyboard-focus previews, and brighter selected-action hover states; inactive Stars preview as filled yellow stars. Dashboard Card, Feed, and List controls share the same responsive surfaces and tablet/mobile border, while Reader toolbar actions stay borderless. [GH Issue #1603](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1603)
- The Edit tag dialog now gives the name field usable width on mobile, keeps Cancel and Save the same size and shape, and can scroll when the keyboard reduces the visible area. [GH Issue #1599](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1599)
- Open folder selectors now close and remove their keyboard handlers when RSS Dashboard is disabled. [GH Issue #1588](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1588)
- Reader format portals no longer register an outside-click listener if they close before deferred setup runs. [GH Issue #1578](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1578)
- Podcast destination menus now fall back to the enclosure when an item's audio URL contains only whitespace. [GH Issue #1567](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1567)
- Saved article filenames now stay within the 255-byte UTF-8 filename limit, preserve whole emoji when shortened, and remove trailing dots and spaces plus the extra characters disallowed by Obsidian Web Clipper. [GH Issue #1544](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1544)
- Article titles no longer show literal HTML tags when a feed sends its title as escaped markup, such as The Atlantic's `<em>Wicker</em> Asks Whether Love and Marriage Are Incompatible`. The tags are removed when the feed is parsed, so the title reads as plain text in the dashboard, Reader, search, saved-note filenames and templates; feed titles are cleaned the same way, and descriptions and article content keep their HTML. [GH Issue #1534](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1534)
- On phones and tablets, a card's Preview now stays hidden until you ask for it: a cover image you fetch arrives as the image instead of already covered by the Preview text, tapping the image shows the Preview without opening the article, and tapping it again returns to the image. Tapping elsewhere on the card still opens the article. On devices with hover, hovering or keyboard focus still reveals the Preview and clicking the image still opens the article. [GH Issue #1530](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1530)
- On phones and tablets, the cover fetch/restore control on a card or feed item is now easy to tap and never opens the article by mistake. It shows whenever your device has no hover (not only for a coarse pointer), its tap target is about 40×40 while the tag row keeps its height, and a tap that starts on the control stays with the control instead of opening the article. Desktop hover, sizing, mouse and keyboard activation are unchanged. [GH Issue #1529](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1529)
- After a load reads this device's checkpoint back from the shared article-state file, the device-local journal now drops the records that checkpoint already covers, as it was meant to, instead of keeping them until the next save. Read, starred, tag, saved and playback state is unchanged; the journal merely stops holding records it no longer needs, so a later load has less to replay. [GH Issue #1520](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1520)
- Starting Obsidian with many feeds is faster: the plugin no longer reads every feed's stored articles a second time, and re-checks them, while it loads. On a vault of 205 feeds the file reads at startup halved and the plugin's load time fell by about half (3.2 s to 1.5-1.8 s, measured with developer tools attached). The automatic backup is still taken once per start, and a load that finds nothing to repair no longer saves. [GH Issue #1519](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1519)
- Starting Obsidian with many feeds is faster again: the plugin no longer copies every article when it prepares settings to save, and it works out the change-check form of each feed's stored articles only when a save or a synced change needs it, instead of on every start. On a vault of 205 feeds the plugin's median load time fell from about 3.3 s to 1.6 s (measured with developer tools attached; run-to-run spread was wide). [GH Issue #1521](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1521)
- Starting Obsidian with many feeds is faster again: a settings upgrade the plugin applies while it loads is now written once, instead of being found and re-applied on every start. Before, a vault whose stored settings needed an upgrade made each start save and read every feed's stored articles a second time.
- A feed added on another device now shows its articles without a restart when you save just as its synced settings file and shard arrive (Shard storage v2): the save cancels only the settings file's pending reload, because it has loaded that file, so the shard's reload still runs and fills the feed. A pending `user-state.json` change keeps its reload as before. [GH Issue #1501](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1501)
- The Reader's **Description** box no longer shows a raw `&#39;` (or another HTML entity) when a page's `twitter:description` is encoded twice: the page's meta, `og:description` and `twitter:description` text now has any leftover entity decoded before it is checked and shown. The feed's own description is left as it is. [GH Issue #1505](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1505)
- Choosing a tab in the plugin's settings now leaves keyboard focus on that tab's button, instead of dropping it, so Enter or Space on a tab no longer sends focus back to the top of the page. [GH Issue #1484](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1484)
- The plugin's settings tab strip (General, Storage, Display, and the rest) is now exposed to screen readers as a tab list, and the current tab is announced as selected. [GH Issue #1481](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1481)
- The tag menu opened with `t` now keeps keyboard focus: focus moves to the first tag's checkbox (or the menu itself when there are no tags), Tab and Shift+Tab cycle inside the menu, Space toggles the focused tag, and Escape closes it and returns focus to the card's or the Reader's tag button. The dashboard and the Reader no longer pull focus back to their own view while the menu is in use, so it stays operable. Enter or Space on the card's tag button still opens the same menu, and Escape still returns focus to that button. [GH Issue #1480](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1480)
- On a phone, the navigation drawer and the Discover filters drawer no longer show Obsidian's X button, which sat over the iOS status bar and crowded the header. Tap the dimmed area beside a drawer to close it; the navigation drawer also closes when you open a feed, and Discover keeps its **Home** button. [GH Issue #679](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/679)
- The article search box now keeps its query and its filtered rows when the dashboard redraws — moving to another page, changing a filter, refreshing, or switching between list, card and feed view — instead of quietly clearing itself. Opening a different feed or folder still starts a fresh search. [GH Issue #1465](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1465)
- The podcast player's **Episode details** and **Show notes** box now inherits the same theme-aware surface, border and hover colours as the Reader's description callout in the default player theme, instead of the button-style greys it used for its header. Light, dark and community themes colour the box like the rest of the Reader; the other player themes keep their own palettes.
- Adding or renaming a feed or folder on one device while another device saves no longer drops one of the changes. A settings save now merges the synced feed list per feed and the folder list per folder, keeping an unrelated edit made here and an addition made elsewhere, with the articles already loaded kept on screen (Shard storage v2). Two devices changing the same feed keeps this device's version, and a refresh's own timestamps no longer count as an edit. [GH Issue #1439](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1439)
- When a synced `data.json` removes a feed (Shard storage v2), the next save now deletes the feed's shard file instead of leaving it on disk for good, but only if the file is still exactly what this device last wrote or read. A shard another device changed, or one that is missing or unreadable, is kept. A shard left from before a restart is also kept, for the storage health check. [GH Issue #1444](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1444)
- A feed's articles no longer vanish from the dashboard when its shard file is renamed or deleted outside Obsidian while the feed is loaded (Shard storage v2). The feed keeps the articles on screen, its sidebar warning reads "Your articles are still loaded", and nothing is written until you run **Settings → Storage → Repair/rebuild storage**, which recreates the shard from them. Put the file back under its original name and the next reload loads it normally. [GH Issue #1441](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1441)
- Marking an article read or starred right after another device's change to your article state syncs in no longer erases that change. A save now compares `user-state.json` with the copy this device last wrote or loaded, even when no file event has arrived yet, and refreshes your read, starred, and tag state from the synced file first, so both devices' changes survive. A settings change you made just before the save is kept, and a save with nothing new to pick up does no extra work. [GH Issue #1418](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1418)
- Saving a setting right after another device's change to your settings syncs in no longer overwrites that change. A save now compares `data.json` with the copy this device last wrote or loaded, and keeps each synced settings group you have not changed here, whether the metadata is stored in the plugin folder or in a vault folder. If you changed the same group on both devices, this device's value is kept. The dashboard picks up the synced groups without a full reload, and an unreadable settings file never blocks the save. This covers Shard storage v2; a feed list that changed on the other device is picked up, but its articles load when its shard arrives. [GH Issue #1418](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1418) [GH Issue #1431](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1431)
- A feed or setting you changed on one device is no longer lost when another device's `data.json` arrives afterwards. Obsidian Sync replaces that file whole, so the plugin used to adopt the other device's copy and drop an edit this device had already saved. It now compares the arriving file with the last `data.json` state this device knew to be shared, kept on this device only and never synced, and keeps each feed, folder and settings group you changed here while taking what the other device changed. If both devices changed the same feed or setting, the arriving value wins, and one short notice says a change made here was replaced. A feed you edited here survives another device deleting it. This covers Shard storage v2 and a `data.json` that arrives while Obsidian is running; one that arrives while it is closed is not recovered. [GH Issue #1452](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1452)
- The podcast player's seek bar now uses the selected podcast theme's own fill and track, in all ten themes, instead of the browser's green and grey bar. The native progress element was painting over the themed fill; it is now transparent, and click- and drag-to-seek behave as before. A chapter marker the playhead has passed now dims its tick body while keeping a dark outline, so the passed state stays readable over the themed fill. [GH Issue #1409](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1409)
- A synced `data.json` or `user-state.json` that arrives right after a save of your own is no longer ignored. The watcher now recognizes the plugin's own writes by their content instead of a 3-second window, so another device's change always reloads, and your next save no longer overwrites it. [GH Issue #1413](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1413)
- When Obsidian Sync delivers another device's copy of the plugin's own `data.json`, the plugin now reloads the settings after a short delay and redraws open dashboards, instead of keeping its older in-memory copy and writing that back on the next save. A file the plugin wrote itself, or an identical copy with only a fresh sync marker, causes no reload. If the synced copy points at a metadata folder that cannot be read yet, the settings already in memory are kept, the existing warning is shown, and saving stays blocked until that folder's `data.json` arrives or a later load succeeds, so no restart is needed. [GH Issue #1400](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1400)
- In Shard storage v2, feed shards that change or arrive on disk after startup (such as via Obsidian Sync) now reload through the watcher's debounced path. The watcher compares shard file text against a baseline of local reads and writes so self-originated updates do not trigger unnecessary reloads. [GH Issue #1412](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1412)
- Loading or reloading the plugin no longer rewrites `user-state.json` when no article state changed. Each save used to stamp a fresh sync marker, so the file's bytes changed on every start and Obsidian Sync saw a changed file. A save that changes nothing now leaves the file untouched; a real change still writes it. [GH Issue #1411](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1411)
- The podcast episode list's **Load 20 more episodes** and **Current episode** buttons now grow to fit their labels instead of pushing the text out of a 32x32 icon-sized box, while keeping a 32px minimum tap target. [GH Issue #1404](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1404)
- Marking an article read or unread is faster with **Enable highlights** on and many feeds. The highlight chip counts no longer rescan every article on each toggle: an article's match result is remembered until its title, content, or summary changes, so only the chips' numbers update. Counts are unchanged. [GH Issue #1396](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1396)
- Tapping a tag in the mobile navigation drawer now filters the dashboard to it, and tapping it again removes the filter. Before, the drawer showed the tag as checked while the dashboard stayed unfiltered, because the drawer and the dashboard changed the same selection and undid each other. [GH Issue #1397](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1397)
- Rich Substack feeds now offer the **Show fetched content** toggle even though their feed body is complete and the automatic fetch is skipped. The Reader starts on the RSS version and fetches the page's version the first time you pick **Show fetched content**; a failed request keeps the RSS version and leaves the control ready to try again. Feeds that do not prefer their own body still fetch when the article opens, as before. [GH Issue #1370](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1370)
- A reader image that the Substack recovery path had to repair is clickable again. When a picture's chosen source fails — some stored feeds carry a corrupted `<source srcset>` whose candidates 404 — recovery replaces the `<img>` with a fixed copy, and a copy does not inherit event listeners, so the image kept its lightbox styling but had lost its click and keyboard handlers: clicking it followed the feed's image link and opened the JPEG in the browser instead of the full-size lightbox. The replacement is now decorated again, so a recovered image opens the lightbox like any other. [GH Issue #1368](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1368)
- A fetched article now keeps its body images when a page ships them in a `<picture>` whose `<img>` has no `src`, as Medium's server-rendered pages do. The fetch fills the missing `src` from the highest-resolution candidate in the first usable `source[srcset]` (or the image's own `srcset`) before Readability runs, so the Reader and a saved note show the figures instead of a control label and a caption — all 10 on the reporting article, versus none before. An image that already has an http(s) `src`, and an empty, `data:` or non-http(s) candidate, is left untouched, and minified `640w,https://…` candidate lists parse correctly. [GH Issue #1361](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1361)
- The fetched version of an article no longer shows the publisher's image-expand label — "Press enter or click to view image in full size" or its localized equivalent — as body copy above figures. A focusable wrapper around a picture is unwrapped, its text-only label is dropped, and the picture and `figcaption` stay inside the figure in their original order. A wrapper with no image and a link around an image are left alone. The Reader, the dashboard's inline reader, and a note saved from the fetched content show the same body. [GH Issue #1362](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1362)
- The Reader's RSS content version now always shows the image the feed supplied. Fetching a cover image from a card still changes the card, the feed-view hero and a saved note's `{{image}}`, but it no longer replaces that version's hero with the page's picture: the RSS version takes the feed's own image, recomputed from data the article already stores, and a note saved from RSS content gets the same image. The fetched version and a note saved from it keep the page's own image, and when the feed supplies no image the first image in the feed body still fills the slot. The automatic card fill on an article whose feed has no picture is now recorded as page-derived too, so opening the article cannot change the RSS version either. [GH Issue #1354](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1354)
- A page that answers with a bot challenge is no longer reported as paywalled. A site that refuses a non-browser client with a Cloudflare-style challenge - a 403 carrying a "Just a moment..." page - is now a **blocked** fetch: the Reader keeps the RSS content and offers **Try again** and **Open in browser**, and a card's cover-image action says the site refused the request. Paywall wording stays reserved for pages that really gate their content, so a genuine 401 or 403 still shows the restriction notice, and an article fetched before this change keeps what it stored. [GH Issue #1347](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1347)
- A readable article is no longer mis-flagged as restricted or paywalled just because its markup uses a paywall word in a CSS class, an element id, or another attribute. Only wording a reader can actually see now counts, so a page such as a Rolling Stone article carrying `pmc-paywall` markup fetches and reads normally, while a page whose visible text really says it is paywalled — and a browser-challenge page that names its marker inside a script — are still blocked. [GH Issue #1345](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1345)
- The fetched version of an article now shows the page's own image (`og:image`, else `twitter:image`) as its hero, instead of the feed's picture. Before, the fetched hero read the same cover the card shows, so when a feed supplied any image the page's real hero never appeared — and a cover that changed after the fetched version was already open did not update it. The page's image is stored on the article as `pageImage` the first time its page is fetched, so it also becomes the hero of a note saved from the fetched version, and a refresh keeps it. The RSS version, the card, and a note saved from RSS content are unchanged, and a page image that is the feed's icon or a tracking pixel is skipped. [GH Issue #812](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/812)
- The fetched version's hero now comes from more of the page. A page that declares its image only in a JSON-LD block now supplies it, after `og:image` and `twitter:image`. A restricted or paywalled page's head still declares its image, and that image is now stored on the article as well, so the fetched version and a note saved from it use the page's own picture once it is fetched. An image served by an avatar host — the byline profile picture the #812 report found on the GitHub Blog — is refused, and the fetched hero falls back to the feed's cover. No extra request and no new setting. [GH Issue #1342](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1342)
- An article link a feed publishes relative to its own site now opens on that site instead of the host the feed came from. A publisher that serves its feed from a separate host (HBR's `feeds.harvardbusiness.org`, FeedBurner, FeedPress, a CDN) published root-relative article paths such as `/2026/10/...`, and each one was pointed at the feed's host and answered 404. When a feed is served from another host, its declared home page (Atom's feed-level alternate link, RSS 2.0's `<channel><link>`) is now the base, with a plain-http home page upgraded to https. A feed served from the same host as its site keeps the feed URL as the base, as do absolute and `//`-prefixed links and a feed that declares no usable home page. An article already stored with a feed-host link is corrected on its next refresh rather than duplicated, and article content, images, item identity, and deduplication are unchanged. [GH Issue #1337](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1337)
- A feed that writes every element with a namespace prefix — as Harvard Business Review's Atom feed now does (`<ns6:feed>`, `<ns6:entry>`) — imports normally instead of failing with **"Not a valid RSS/Atom feed"**. Feed detection accepts a prefixed root, and the Atom, RSS 2.0 and RSS 1.0 parsers match items, bylines and channel fields by their real element name, so a prefixed feed shows its title, entries, authors, image and item count like any other. [GH Issue #1338](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1338)
- Images that a feed marks up for lazy loading now show. A feed image that keeps its address in `data-lazy`, `data-src`, `data-lazy-src` or `data-original` instead of `src` was blank in the Reader and could not become the card's cover; the Reader and cover extraction now read it, and a flag value such as `true` is ignored. A fetched article from a feed with no picture of its own now takes the page's own `og:image` or `twitter:image` as its cover and Reader hero, instead of the first image in the page body, which could be an advertisement. A picture the feed supplies still wins, and a page image that is the feed's icon or a tracking pixel is skipped. The new cover shows on the article's card the next time the dashboard re-renders. [GH Issue #1331](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1331)
- The reader no longer builds a link from a feed-supplied address that is not http or https. The restricted-article and video-source banner links, **Open in browser** (after a failed fetch and on a starred-import preview), and **Watch on YouTube** (when a video id is not found, in the Reader and the inline reader) are left out when an article's link uses another scheme such as `javascript:`, `data:`, or `mailto:`; valid http and https links are unchanged. [GH Issue #1297](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1297)
- The Reader's YouTube player saves your playback position again. Since videos started playing through Obsidian's embed host, **Remember playback progress** only resumed a position saved earlier and never saved a new one. The plugin now reads the exact position from the player itself, so pausing, seeking inside the player, closing the Reader, or switching to another video saves where you are, and the video resumes there next time. Nothing is estimated: a position is saved only once the player reports it. Podcast progress is unchanged. With the Reader in a split view or a sidebar, reopening a video from the dashboard now resumes where you left it, not where you first opened it during that session. Opening a video again while the Reader is set to a sidebar also reuses the Reader tab already open there instead of adding another one: each extra tab kept its own copy of the video playing and saving, which made the sidebar sluggish and let an older copy overwrite your position with an earlier one. [GH Issue #1236](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1236)
- A note saved from a fetched article now holds the same body the readers show: the fetched page's cleanup — navigation chrome, the top headline, a repeated feed description, lead media ahead of the body, and a lead credit caption with its repeated paragraph — runs once before the note's Markdown is built, whichever action starts the save (the Reader's save, the dashboard card, or the inline reader). Previously the save path converted the raw page, so it kept the lead media and repeated intro the reader strips. A note saved from RSS content, one saved when the fetch failed, and the recorded `contentSource` are unchanged. [GH Issue #1323](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1323)
- A failing feed's error is now reachable without a mouse hover and copyable in one click. The sidebar's red error badge is a native button: click, tap, `Enter`, or `Space` opens a **Feed error** dialog showing the feed's full stored failure — both the refresh failure and an import failure when it has both — with a **Copy error** button that puts the feed's title, URL, and messages on the clipboard and confirms inline. A screen reader hears the failure while moving through the sidebar rows, and the dialog text is selectable. The dashboard's status bar now counts a feed whose background import failed or timed out, so the count matches the feeds the sidebar already badges, and its error button opens a dialog listing every failing feed with its own **Copy** plus a **Copy all**. The edit feed dialog shows a feed's stored refresh and import failures, labelled and read-only. Stored error messages are no longer capped at 120 characters; only the places that show them inline cap them. [GH Issue #1307](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1307)
- The feed error's menu item and dialog text now say **Refresh failed** where they said **Feed error** or **Last attempt failed**, so one failure reads the same on the badge, in the dialog, and in the status bar. [GH Issue #1307](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1307)
- The desktop **Refresh details** context-menu item now opens the same dialog as mobile instead of a popover that dismissed itself after five seconds. Hovering a feed row still shows the lightweight popover. [GH Issue #1307](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1307)
- The dashboard's inline reader now cleans a fetched article exactly like the dedicated Reader, because both use the same shared helpers. Four differences are fixed: a breadcrumb list whose links are empty or very long is kept rather than stripped; a page heading deep in the markup, or one that reads like a sign-in prompt, no longer becomes the article title; content whose length comes only from markup no longer counts as a real body; and a failed Substack image whose address sits only in the responsive-image markup is now recovered instead of left broken. [GH Issue #1238](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1238)
- A photo credit that appears both as a caption under the lead image and as a paragraph above the body is now removed from both places when the article has a hero image. The caption's figure is taken with the other lead media, and its matching paragraph is removed with it instead of being left orphaned at the top of the fetched article. Both the Reader and the dashboard's inline reader behave the same. [GH Issue #1305](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1305)
- A fetched article is now cleaned the same way whatever shape its page has. Every fetched page arrives wrapped in a single container, which used to hide the article's own blocks from the cleanup scans: a feed description that the article repeated as its lead line stayed in the body even while the description callout showed it, and lead media ahead of the article text — a caption-only figure, or an image above the first substantial paragraph — was never stripped even when the article had a hero image. Both now behave exactly as they already did for a page that was not wrapped, in the Reader and the dashboard's inline reader alike. [GH Issue #1304](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1304)
- A feed's right-click menu in the sidebar now lists **Update feed** and **Edit feed** above **Refresh details**, so the feed's own actions come first.
- The podcast player's **Episode details** now builds its **Link** row only from an http or https address. A feed-supplied link with any other scheme, such as `javascript:`, `data:`, or `mailto:`, no longer becomes a clickable **Open episode** anchor; the row is left out, and the show notes and the other detail rows are unchanged. [GH Issue #1253](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1253)
- The Reader and the dashboard's inline reader now leave room at the bottom for Obsidian's floating mobile menu, so the last line of an article — a trailing **Comments** link, for example — scrolls clear of the bar instead of sitting behind it. Desktop reading above the narrow-window breakpoint is unchanged. [GH Issue #1293](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1293)
- Arrow-key navigation in card view now moves by the row as you see it. A card whose top sits a few pixels below the row's first card is grouped with the row whenever it is within the row tolerance of any card already in that row, instead of being compared with the first card alone. Before, such a card started a row of its own, so Up and Down could jump to an unexpected article. [GH Issue #1262](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1262)
- The Reader and the dashboard's inline reader now fetch the article page for every host. A hidden list of "preferred" hosts used to skip the fetch for Aeon, Kagi, and Substack links, so an Aeon article — whose feed ships only a teaser — could never show the full essay and offered no way to load it. Those links now show RSS content first and offer **Show fetched content** like any other article, and with the Web Viewer setting on they open there too unless the feed content carries Substack markup. A setting to list sites that should not be fetched is proposed in [#1288](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1288). [GH Issue #1287](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1287)
- Hovering the first episode in the podcast player's episode list no longer cuts off its top border and corners. The row used to lift by 2px, and the list clips whatever a row paints outside itself, so the first row lost its top edge. A hovered row now stays in place and gains a stronger outline, and the currently playing row keeps its own border and background, so the two stay distinct. [GH Issue #1270](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1270)
- **Startup filters** now applies as a whole or not at all. When the settings cannot be written — a full disk, a read-only vault folder — the previous startup filters are restored, a notice names the failure, and the menu closes. Before, the menu stayed open with the new filters live only in memory, so an unrelated settings save could write them later, and the failure went unreported. A failure to refresh the dashboard after a successful save is now reported the same way. [GH Issue #1261](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1261)
- Reopening the **Startup filters** menu no longer leaves the previous menu's listeners behind. Each scroll, resize, and outside-click listener was kept for the life of the app, so the count grew with every open. [GH Issue #1259](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1259)
- Choosing a tag in the **Startup filters** menu now ticks **Tagged** too, and unticking **Tagged** clears the tag ticks and closes the tag submenu, so the menu always agrees with what **Apply** saves. Before, ticking a tag stored tag filters with no Tagged status, and unticking Tagged left the open submenu showing tags that no longer applied. Unticking the last tag keeps **Tagged** on, widening the filter to every tagged article. [GH Issue #1260](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1260)
- A speed chosen in the podcast player is now remembered. Picking a speed in the player's control writes it to **Settings → Media → Default play speed**, so episodes play at that speed again after an app reload or after closing the player and opening another one. Opening an episode without touching the control leaves the saved setting alone, and a value outside the control's choices is never saved. [GH Issue #1269](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1269)
- The podcast player no longer fails on audio whose length is unknown, such as a live stream. Before, an infinite duration threw an error on every playback update and showed the duration as `Infinity:NaN`. Now the duration reads `-0:00`, the progress bar stays at its start, clicking or dragging the seek bar does nothing until a length is known, and saved progress records a duration of 0. [GH Issue #1272](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1272)
- Clearing the **Default article template** now saves the note with only the article content. The **Clear** button's minimal `{{content}}` template is treated as the whole note, so a save no longer gains the plugin's frontmatter block above the body; an edited template keeps the frontmatter unless it is exactly `{{content}}`. [GH Issue #1246](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1246)
- An article that the page serves as paywalled or restricted now keeps that state with the article, instead of only for the fetch that found it. The Reader and the dashboard's inline reader show the paywall banner at once on every later open, rather than only once the next fetch settles; a later successful fetch clears it. [GH Issue #1249](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1249)
- A YouTube video now plays in the Reader's video view on desktop and iOS. That view loaded the video directly from YouTube, which refuses to play it from Obsidian's own address, so it showed **This video is unavailable**; it now plays through the same Obsidian embed host the inline article video already uses, with a **Watch on YouTube** link beneath the player. A saved playback position still resumes the video through the host's start parameter. [GH Issue #1178](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1178)
- Importing a settings bundle that carries only some keys of a settings group no longer drops the rest of that group. A bundle whose **Article Saving** group holds only the save path, for example, keeps your Fetch timeout, templates, and Default save version. The same applies to the Media, Reader format, Highlights, and article filter groups: a group the bundle leaves out is kept whole, and a list the bundle carries replaces your list. A bundle exported by the plugin imports as before. [GH Issue #1214](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1214)
- Importing a preferences file that carries only some keys of a settings group no longer drops the rest of that group, for both Replace and Overwrite. It follows the same rules as a settings bundle. [GH Issue #1191](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1191)
- A feed's table now looks like a table in the Reader and the dashboard's inline reader: cells get borders and padding and the header row is shaded and bold, matching a saved note's Reading view. Obsidian's own table styles never reached that article body, so a table's columns used to read as loose runs of text. A cell's own `align` attribute is still honoured. [GH Issue #1193](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1193)
- With **Settings → Sidebar → Hide toolbar entirely** on, the up and down arrows and the drag handle on the icon rows are now disabled along with the toggles, so the icon order can no longer be changed while the toolbar is hidden. Turning the setting off enables them again. [GH Issue #1113](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1113)
- A save now uses your current **Article Saving** settings instead of the values that were live when the dashboard opened. After a settings reload (a synced settings file, an import, or a factory reset), the next save previously kept the earlier save version, folder, template, and frontmatter while the save tooltip promised the new ones; the next save now follows the settings on screen. [GH Issue #1197](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1197)
- **Load** in the Add feed and Edit feed dialogs now finds the same feed **Save** does when you enter a page address: the preview runs the same feed discovery as saving, fills in the title and latest entry, and rewrites the URL field to the address the page advertises. When the address is a page with no feed it can find, the message says so instead of reporting that the request failed. [GH Issue #1201](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1201)
- A saved note keeps a link's image when the link carries both an image and a caption, instead of dropping the image and keeping only the caption: the image stays clickable and the caption sits beside it on the Markdown save paths (fetched content, the fetch-failure RSS fallback, RSS-content saves, and the Reader's save). [GH Issue #1200](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1200)
- Saving an article with **Fetched content** — from the dashboard, from the Reader, or as the RSS fallback after a failed fetch — now strips ad containers and resolves a relative image address against the article's own URL, instead of carrying ad text and an unusable image link. [GH Issue #1195](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1195)
- A saved note keeps the link when an article wraps an image in a link with no text, instead of saving a plain image: the image stays clickable on the Markdown save paths (fetched content, the fetch-failure RSS fallback, and the Reader's save). A Substack image link is saved with its full image address as the target. [GH Issue #1194](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1194)
- Adding a feed by a page address no longer fails when the first feed link on the page is not a feed. Discovery now tries up to five candidates in order (link tags, then anchors) until one is a valid feed, and skips `mailto:` and other non-http(s) links, fragment links, `<area>` tags, and the page's own address. [GH Issue #1099](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1099)
- Saving an article with **Default save version** set to **RSS content** now writes the feed content as Markdown instead of the feed's raw HTML, so the note is editable as Markdown, as it already was when a failed fetch fell back to the feed content. A fallback hero image is still added as `![Hero image](…)` when the feed content carries no picture of its own, and the Web Viewer's save writes Markdown too. [GH Issue #1190](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1190)
- Save controls now say which version a save writes instead of "full content" and "summary": the Save tooltip on an article card, in the Reader toolbar, and in the dashboard's inline reader names the resolved version (`Save RSS content to notes`, `Save fetched content to notes`), and the post-save notice names the version written, including when a fetched save fell back to RSS content. The keyboard-shortcut help row is now **Save to notes**, because a static row cannot know the resolved version. [GH Issue #1184](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1184)
- Saving an article whose feed embeds a YouTube video now keeps the video in the note: the note gets the video embed on its own line, followed by a plain "Watch on YouTube" link, instead of silently dropping it. Applies to saves that write the RSS content (Default save version set to RSS content, or a fetch that falls back to it) and to a fetched page that serves the video itself. [GH Issue #1168](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1168)
- A feed's article file containing an empty (`null`) or malformed entry no longer stops the plugin from loading: the dashboard used to come up with no feeds and refuse to save. The bad entry is now skipped, the feed's other articles and their read and starred state load as usual, and the file is rewritten without it. [GH Issue #1171](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1171)
- The Reader and the dashboard inline reader no longer use an invisible 1x1 tracking counter as an article's hero image when the feed body has no other picture; a real photo later in the body still becomes the hero. This fixes feeds such as The Conversation, whose article content ends with a `count.gif` pixel. [GH Issue #1170](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1170)
- A tracking pixel stored as an article's cover image no longer becomes the hero in the Reader, the dashboard inline reader, or a saved note. This covers a feed's own `og:image` and the image fields above the body, alongside pixels stored before the fix above. [GH Issue #1182](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1182)
- Articles from sites with an anti-bot filter (for example 1000-Word Philosophy) no longer show "Fetched content is restricted" while they load normally in a browser. The full-article fetch now sends Obsidian's own User-Agent instead of an incomplete Chrome one that those filters reject with a 403. [GH Issue #1109](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1109)
- Feeds on sites with an anti-bot filter (for example Stratechery and 1000-Word Philosophy) no longer fail to preview or fetch. Feed fetching, feed preview, feed discovery, the WordPress and proxy fallbacks, and the Mastodon, Apple Podcasts and YouTube lookups now send Obsidian's own User-Agent instead of an incomplete Chrome one those filters reject with a 403, the same change the full-article fetch made above. [GH Issue #1162](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1162)
- The WordPress/PHP feed fallback no longer requests a blog's `rss.xml` address twice, so a refresh that reaches the fallback sends one fewer request. [GH Issue #1115](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1115)
- A feed whose first (background) import fails or times out now shows a warning badge on its sidebar row, with the reason in its tooltip, instead of appearing as an ordinary feed with no articles. The badge clears once the feed imports or refreshes successfully. [GH Issue #1140](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1140)
- Cancelling a feed refresh now reports that it timed out instead of the error of whichever request was in flight. [GH Issue #1116](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1116)
- Feed discovery now resolves a feed address the way a browser does, so protocol-relative, relative, and HTML-encoded `<link rel="alternate">` and anchor addresses point at the right feed, and an address that does not resolve to http(s) is ignored instead of fetched. [GH Issue #1098](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1098)
- Reader star, read, and tag updates no longer put keyword-excluded articles back into the dashboard or leave them displayed with conflicting filter counts. Global and per-feed rules retain their existing override and bypass behavior. [GH Issue #1083](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1083)
- Every plugin dialog (Add feed, Manage feeds, folder and tag dialogs, Import OPML and starred import, confirmations, Keyboard shortcuts, What's new, and the phone navigation and filter sheets) is now announced as a modal dialog with a name taken from its heading, so assistive technology no longer sees an unlabeled region (WCAG 4.1.2). Tab and Shift+Tab now stay inside an open dialog instead of leaking into the dashboard behind it (WCAG 2.4.11), and closing a dialog returns focus to the control that opened it when that control is still on screen. Layout, Esc and Enter are unchanged. [GH Issue #826](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/826)
- Discover feed card titles are now exposed to screen readers and other assistive tools as level 3 headings, matching the dashboard article cards, so you can move between cards by heading (WCAG 2.2 success criterion 1.3.1). Appearance and click behavior are unchanged. [GH Issue #826](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/826)
- Kagi Smallweb card titles are now exposed to screen readers and other assistive tools as level 3 headings, matching the dashboard article cards, so you can move between cards by heading (WCAG 2.2 success criterion 1.3.1). Appearance and click behavior are unchanged. [GH Issue #1145](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1145)
- The dashboard Filter menu's openers (the Filters button, the Open viewing filters icon and the Adjust view filters button in the empty state) now tell screen readers and other assistive tools that they open a popup and whether it is open, and Esc returns focus to the opener you used instead of always to the Filters button (WCAG 2.2 success criteria 4.1.2 and 2.4.3). Appearance and click behavior are unchanged. [GH Issue #1150](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1150)
- Closing the Reader or switching away from a podcast now cancels its sleep timer, preventing countdown updates from continuing after the player is closed. [GH Issue #1087](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1087)
- Sidebar feed, folder, and **All feeds** rows are now announced by screen readers as links with a name (the title plus its unread count), the open feed or folder is marked as current, and folders say whether they are expanded or collapsed. Before, the rows had no role and the open one was marked only by color. Keyboard use is unchanged: `Shift+S`, the arrow keys, and `Shift+F10` work as before. ([WCAG 2.2 4.1.2](https://www.w3.org/TR/WCAG22/#name-role-value), [GH Issue #826](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/826))
- Screen readers and landmark navigation now find their way around the dashboard: the article list is one **main** area and the sidebar is a **Feeds** navigation, the Reader's article body is a named region, and the "contentinfo" landmark that every card, feed item and list item footer announced (50 on a page) is gone. The sidebar's feed, folder, and **All feeds** rows are now a single Tab stop: Tab enters the list on the open row, `Shift+S`, the arrow keys, `Enter`, `Shift+X`, and `Shift+F10` work on it, and Tab leaves it. Nothing changes on screen or when you click. ([WCAG 2.2 1.3.1, 2.4.1, 2.4.3](https://www.w3.org/TR/WCAG22/), [GH Issue #1151](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1151), [GH Issue #826](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/826))
- On phone-width screens, only Add Feed, Edit Feed, Manage Feeds and Folder Auto Tag keep the centered card layout. Other dashboard dialogs, such as Keyboard shortcuts, Import OPML and Update feed tags, use the shared bottom sheet again. [GH Issue #753](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/753)
- Text boxes now clear the way Obsidian's own do: a gray circle-x inside the box, at its end, shown only while the box has text. **Proxy URL** in **Settings → General** no longer shows a separate x that dropped below the box on phones, and the search boxes (dashboard sidebar, article search, Discover, Kagi Small Web, folder picker), the save and folder dialogs, and the text fields in Settings, the feed dialogs, the tag dialogs, keyword rules, and OPML import renames all use the same button. Clearing keeps the cursor in the box. Number fields, color pickers, and multi-line fields are unchanged. [GH Issue #1084](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1084)
- The **Divider** icon in **Settings → RSS Dashboard → Sidebar** shows a separator icon instead of a blank slot. The plugin had named an icon Obsidian does not ship; it now uses one Obsidian renders. [GH Issue #1047](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1047)
- On mobile and tablet, the sidebar drawer now updates refresh progress and per-feed refresh state live while a refresh runs, instead of showing the Stop button but only updating after the drawer is closed and reopened. [GH Issue #1064](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1064)
- The sidebar and the mobile sidebar drawer no longer jump or stutter when scrolled during a refresh. Per-feed refresh status, unread counts and progress now update in place instead of rebuilding the whole sidebar, so a scroll in progress is not interrupted. [GH Issue #1064](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1064)
- Saving an article from the dashboard's inline reader now applies the saved style and tooltip to its save button straight away, instead of waiting for the dashboard to re-render. [GH Issue #1009](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1009)
- The keyboard shortcut reference keeps its right-aligned keys flush with the row edge when a description wraps at narrow widths, no longer shows a second close button beside its own on phones, and stacks its header into two rows on mobile. [GH Issue #1013](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1013)
- The Add Feed and Edit Feed dialogs' YouTube format badge now shows the video ("play") icon used for video feeds instead of leaving the badge's icon slot blank. [GH Issue #1015](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1015)
- The **Edit feed** modal no longer keeps Obsidian's built-in close button in the phone and tablet layout. [GH Issue #431](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/431)
- The dashboard's inline reader now opens an already-saved article when its save button is clicked again, instead of re-running the save and overwriting the saved note. [GH Issue #1005](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1005)
- Dashboard, sidebar, tag menu, settings, and modal interactions now work when their element or event belongs to a popout window. Cross-window element and event checks use Obsidian's `instanceOf` helper instead of native `instanceof`, which is always false for a node another window created. [GH Issue #933](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/933)
- Release builds are now byte-for-byte reproducible, so a clean local build matches the published `main.js` and the community directory scanner's build check passes. The build label in About and the status bar shows the commit and time for local development builds and the version for release builds. [GH Issue #933](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/933)
- Overlapping article loads in the Reader and inline reader now keep the restricted-access banner and restriction reason on the article whose fetch was restricted. [GH Issue #982](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/982)
- Adding an unreachable feed from Discover no longer hangs and blocks every other add. The add gives up after about five seconds with a message, the **Add to...** button shows a spinner while it works, and a second add during another feed operation now says so instead of doing nothing. [GH Issue #949](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/949)
- On phones, the Reader options sheet (font, size, line height) now opens as a centred bottom sheet instead of being pinned to the top of the screen. [GH Issue #978](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/978)
- Article cards now show the description the reader fetched from the article page when the feed itself supplied none, instead of a blank preview. A description in the feed still takes priority. [GH Issue #959](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/959)
- Keyword filter rules using the **Preview** scope now match the same articles before and after you open one: the scope reads the feed's own summary, description, or content and no longer the description the Reader fetched from the article page. Article cards still fall back to that fetched description when the feed supplied none. Settings > Rules now explains this. [GH Issue #888](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/888)
- The dashboard's inline reader now follows your current settings after an import replaces them, instead of using the values from when the dashboard opened. [GH Issue #960](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/960)
- Saving settings while an automatic feed refresh is still running no longer starts duplicate requests. The next refresh follows the current feed list and intervals after the pending attempt finishes. [GH Issue #962](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/962)
- Clearing **Settings → Article saving → Save path**, or entering only whitespace, now keeps the saved folder and reopened field empty for the vault root. Non-empty paths are trimmed and normalized. [GH Issue #1085](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1085)
- Moving several folders at once keeps a selected subfolder inside its selected parent, whatever order they were selected in. [GH Issue #655](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/655)
- Reader updates keep articles within the dashboard’s selected feed or folder scope, including descendant folders, so visible rows and filter counts stay consistent. [GH Issue #1133](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1133)
- Restoring a Feed bundle or Portable data bundle now preserves article state across old cleanup deadlines, including read, starred, tags, saved-note associations, and playback progress. [GH Issue #963](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/963)
- Fetching a full article no longer fails slowly when the page only mentions a paywall in its script data, as Ars Technica pages do. Before, such a page was treated as blocked and sent through the proxy list, which took about 20 seconds and returned nothing; it now loads straight away. Pages that really show paywall or sign-in wording still count as restricted. [GH Issue #950](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/950)
- Enabling **Add "Saved" tag** now registers the tag in the Tags list so it can be edited, deleted, and filtered like any other tag. Previously the chip appeared on saved articles but the tag never appeared under Settings > Tags or in the sidebar tag filter. [GH Issue #943](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/943)
- Full-article fetches no longer request a literal `auto` proxy address when **CORS proxy URL** is on its default. The fetch now tries the built-in proxies in turn, as feed refresh does, and the same applies to Pocket Casts resolving. The add-feed preview also stops falling back to RSS2JSON when **Enable CORS proxy** is off. [GH Issue #927](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/927)
- Choosing **None** for a default tag in **Settings → RSS Dashboard → Tags → Auto tagging** now means no default tag. New RSS, smallweb, video, YouTube, podcast and Mastodon articles no longer get the old default tag (such as `RSS`, `smallweb` or `Video`) after you clear the setting. [GH Issue #930](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/930)
- **Open in reader view** no longer marks an article read when **Auto-mark read** is off. It now follows the same setting as opening an article by clicking it. [GH Issue #931](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/931)
- Saving from the web viewer now fills every template placeholder. A custom note template's `{{description}}`, `{{excerpt}}` and `{{language}}`, and a custom frontmatter template's `{{dateShort}}`, `{{firstSeen}}`, `{{firstSeenISO}}`, `{{date:FORMAT}}`, `{{summary}}`, `{{description}}`, `{{excerpt}}` and `{{language}}`, used to be written into the note as literal text. [GH Issue #932](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/932)
- Removed the **External browser** choice from **Reader view location**. It could not be kept: a saved "External browser" reset to Main view on reload. A stored External browser value now loads as Main view. [GH Issue #929](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/929)
- The **Fetch timeout** setting now takes effect: full-article fetches (the Reader, saving an article, and the starred-import fetch) give up after the configured number of seconds, direct request and proxy fallback alike, and show the normal fetch-failed state instead of waiting indefinitely. A missing or zero value uses 10 seconds. Feed refresh is not affected. [GH Issue #928](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/928)
- Keyboard focus now stays on the button you activated in the dashboard's inline reader toolbar. Starring, marking read or saving an article used to drop focus to the page and reset the toolbar's Tab stop to the first button; focus and the Tab stop now stay put. [GH Issue #899](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/899)
- Fixed Pocket Casts links (`pca.st` short links and full `pocketcasts.com` pages) failing to resolve by using the iTunes API to find the feed instead of scraping the web page, bypassing proxy 403 Forbidden errors. This works with the CORS Proxy turned off; the proxy is only needed for the page-scrape fallback. [GH Issue #549](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/549)
- The article tag menu can now be used from the keyboard. Opening it moves focus to the first tag (or the menu when there are no tags), Space toggles a tag, and Escape closes it and returns focus to the tag button. The tag button reports whether the menu is open. [GH Issue #892](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/892)
- When saving a change made in the Reader (star, read, or tags) fails, the change is now undone in every open view and a Notice says it wasn't saved, instead of leaving a state that was never stored. [GH Issue #797](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/797)
- Dashboard search now finds articles when the query has uppercase letters or surrounding spaces. Typing "Samsung" or "AI chip" used to hide every article even when titles contained the text. [GH Issue #902](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/902)
- The highlight word counts in the dashboard subheader now count an article only when its Card View or Feed View preview shows the word. Words in a field the preview doesn't show, past the preview's length limit, or inside HTML markup are no longer counted, and the summary count is 0 while summaries are hidden. [GH Issue #887](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/887)
- Reduce repeated feed lookups when dashboard keyword rules are active, while keeping article order, filter counts, and rule tooltips unchanged. [GH Issue #970](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/970)
- The dashboard Filter menu now closes when you press Escape, without applying any staged changes, and returns focus to the Filter button. Clicking the Filter button a second time already closed it.
- The article header's Age, Sort, and Grouping selectors and its view-style selector can now be operated from the keyboard, like the ones in the hamburger menu. Enter, Space, or Down Arrow opens the list; Up and Down Arrow, Home, and End move through it; Enter chooses; Escape closes without changing anything; Tab moves on. Screen readers announce each selector's name and current choice and whether it is open. Both header components now share one implementation. [GH Issue #850](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/850)
- The Display setting "List toolbar style" no longer says it is mobile-only. It applies to list view on desktop too, and its description now says that the Minimal style shows only the read toggle, with save, star, and tags available from the right-click menu and the article header. [GH Issue #844](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/844)
- Dashboard keyboard shortcuts now work in a dashboard docked in a sidebar. Previously Space, the arrow keys, `j` and `l` did nothing there, or moved the selection of a dashboard in the main area instead. Shortcuts now act on the dashboard that has focus, wherever it is docked. [GH Issue #879](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/879)
- Saving an article from the Reader shortcut or default-save menu now keeps the saved note associated with that article after navigation, and only updates the Saved button when the same article is displayed. [GH Issue #851](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/851)
- The shortcut help and the keyboard shortcuts guide no longer say that Esc clears the selection, which it never did. Esc is listed as closing a dialog, and its behavior is unchanged. [GH Issue #880](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/880)
- Dashboard letter shortcuts now work with Caps Lock on. Previously `j`, `l`, `k`, `m`, `s` and the other letter keys did nothing in the dashboard while the Reader accepted them, and the sidebar **Shift+J** and **Shift+L** shortcuts stopped working too. Letters now match whatever the Caps Lock state, and Shift alone selects the Shift shortcuts. [GH Issue #881](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/881)
- The `j`, `k`, and `l` shortcuts now mean the same in the dashboard and the Reader. `j` opens the previous article and `l` opens the next one (in the dashboard `j` used to go forward and `l` did nothing), and `k` closes the Reader instead of moving the selection, doing nothing when no Reader is open. Space and Shift+Space still move the selection without opening, and the shortcut help and guide now say so. [GH Issue #864](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/864) [GH Issue #865](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/865) [GH Issue #866](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/866)
- Dashboard and Reader saves now use the fetched article when **Default save version** is **Fetched content**, use RSS item content when it is **RSS content**, and mark RSS fallback content after an unsuccessful fetch. [GH Issue #759](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/759)
- Sidebar keyboard shortcuts (**Shift+O**, **Shift+Enter**, **Shift+X**, and **Shift+D**) now act only while the sidebar has keyboard focus. Previously, after you moved on to articles or pressed **Shift+O**, **Shift+D** still offered to delete the feed or folder you had last highlighted in the sidebar. **Shift+S** still returns to that row. [GH Issue #867](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/867)
- The `,` shortcut (mark article read and open next) now only ever marks the article read, in the dashboard and the Reader. Pressing it on an article that was already read used to mark it unread before moving on. [GH Issue #867](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/867)
- Holding down a dashboard or Reader shortcut no longer repeats its action. A held star, read, save, tags, mark-read-and-next, refresh, view-style, filter, or focus key now acts once per press, so holding `f` no longer toggles the star on and off. Navigation and scroll keys (`j`, `k`, Space, the arrow keys, Page Up and Down, Home, End, zoom, and the Reader's `j` and `l`) still repeat while held. [GH Issue #867](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/867)
- Dashboard shortcuts such as `j`, `k`, and Space now keep working after you Tab onto a card title, feed name, or summary. Only real controls (inputs, buttons, links, and menus) pause the shortcuts. [GH Issue #867](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/867)
- Scheduled and startup refreshes no longer interrupt screen reader users: they announce nothing unless they found new articles or feed errors, and then only once when they finish. A refresh you start yourself is still announced when it starts and finishes. The "Feeds refreshed" notice now counts failed feeds the same way the announcement does, including feeds that answered with an error, so both report the same number. [GH Issue #855](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/855)
- Fixed replacing Feed and Portable bundle imports losing exported article state after startup with a missing content shard. Imported read, starred, saved, tags, saved-note paths, and playback progress now survive persistence and reload. [GH Issue #853](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/853)
- In list and feed view, Up and Down Arrow now move the article selection and scroll it into view, like `k` and `j`; before, the dashboard swallowed them and nothing moved. Left and Right Arrow are no longer cancelled in those views. Card view and sidebar arrow keys are unchanged. [GH Issue #867](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/867)
- The keyboard shortcut help and guide no longer call the arrow keys "Card view navigation". Up and Down Arrow move the article selection in list, feed, and card view; Left and Right Arrow move it in card view only (and jump between folders while the sidebar has focus). [GH Issue #867](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/867)
- Deleting a tag in Settings now removes it from every article, like deleting it in the sidebar; before, it removed only the tag from the list and left it on articles. An article open in the inline Reader now updates its tag chip in place when the tag is deleted, renamed, recolored, or assigned from anywhere, without reloading the article or losing your place. Assignments left behind by earlier Settings deletions are not cleaned up. [GH Issue #821](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/821)
- The tag Edit and Delete buttons in the tags menu and the podcast player's sleep timer button can now be activated with Enter or Space, not only with the mouse. [GH Issue #848](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/848)
- Saved-note metadata is now validated without scanning note files. Startup, feed refresh, dashboard rendering, and Reader display no longer check for missing notes; explicitly opening a missing saved note clears its Saved state, while lookup or opening errors preserve it. [GH Issue #820](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/820)
- Renaming a saved note or moving it with its folder now updates the article's saved path, keeps the Saved state and tags, refreshes open Readers, and persists the change even when no dashboard is open. [GH Issue #819](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/819)
- Deleting a saved note now clears its Saved state, path, and tag across open dashboard and Reader views and persists the change, even when no dashboard is open. [GH Issue #818](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/818)
- Deleting a saved note while its Reader save completion is pending no longer lets that older completion restore the article's Saved state. [GH Issue #852](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/852)
- Default article frontmatter keys now start at the beginning of each line, and the template hints no longer say indentation is required. [GH Issue #823](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/823)
- Saved notes written with a saved template no longer get the plugin’s frontmatter added on top, so a template such as `BETA: {{title}}` now produces exactly that. A template that begins with `---` keeps its own frontmatter, and saves with no saved template are unchanged. The Reader’s custom save window also drops the **Use template pattern** button and the **Template pattern** line; the filename preview still shows the name that will be used.
- The Reader's custom save dialog now hides **Save as new template** until the template differs from the one you started with, instead of always showing it.
- Choosing "Current template" in the Reader's custom save dialog now puts the default template back in the editor and removes the feed's assigned template when you save, instead of keeping the last saved template as the feed's default. [GH Issue #814](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/814)
- Fixed **Toggle version in status bar** so it turns the version readout off as well as on. [GH Issue #803](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/803)
- The Reader no longer shows a "Feed description" callout that only repeats the start of the article, including a truncated description ending in an ellipsis; the article keeps its opening. [GH Issue #786](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/786)
- Fixed overlapping article loads saving another article’s description, language, authors, or canonical URL in the Reader and dashboard article view. [GH Issue #799](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/799)
- Restored **Edit tag** and **Delete tag** from sidebar tag rows on desktop right-click and touch long-press; deleting a selected tag also clears it from the active filter. [GH Issue #660](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/660)
- Clarified that the prefilled article template is ready to use in Article Saving settings and the custom Save article window. [GH Issue #760](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/760)
- Prevented single-folder drops that leave the open folder's path unchanged from resetting sidebar state, including its tag filter and inline article. [GH Issue #665](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/665)
- Fixed Reader save templates losing their custom folder. Selecting a template now restores its folder, older templates without one use the global Save folder, and each save can still override the selected folder. [GH Issue #758](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/758)
- Stopped logging each failed remote image load and successful Substack image recovery; Chromium still reports resource failures. [GH Issue #437](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/437)
- Fixed Reader shortcuts swallowing letters and navigation keys while typing in tag inputs and other editable controls. [GH Issue #840](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/840)
- Prevented Reader shortcuts from firing while typing in custom-save modal fields, and made its template label and textarea full-width rows. [GH Issue #756](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/756)
- Fixed the Reader's **Save to custom folder** modal layout on desktop and mobile. The folder field uses the full row, the template label and textarea no longer overlap, action buttons wrap and stay centered, button text stays within each button, Save has a visible border, and each action has an icon. [GH Issue #755](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/755)
- Improved dashboard filter, hamburger, and sidebar hover menu readability over transparent theme surfaces with a blurred menu surface. [GH Issue #746](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/746)
- Fixed Add Feed and Edit Feed dialogs shifting off center when a theme animates modal transforms. Centering now uses an independent CSS translate so the theme animation can continue. [GH Issue #745](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/745)
- Fixed the Manage Feeds modal shifting off center with themes that animate modal transforms. It now uses the same independent centering while preserving the animation. [GH Issue #745](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/745)
- Fixed RSS 2.0 and RSS 1.0 feeds taking channel metadata from nested items when a channel field is missing. Item authors no longer leak into other items, while a declared channel author remains a fallback. [GH Issue #623](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/623)
- Fixed article cover extraction stopping at a `data:` image placeholder. It now skips unusable image URLs, uses a later displayable image, and resolves relative names such as `http-banner.jpg` correctly. [GH Issue #637](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/637)
- Suppressed sidebar refresh status popups on touch-only devices while keeping them available when a mouse or other hover-capable pointer is present. [GH Issue #741](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/741)
- Fixed dashboard article star buttons appearing circular; their backgrounds now have the same rounded rectangle corners as neighboring action icons.
- Fixed saved-note frontmatter keeping a literal `{{summary}}` when the note template has no frontmatter. It now uses the article summary. [GH Issue #674](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/674)
- Fixed footnote and other in-page links in article content so they stay within the article instead of pointing to the feed URL. [GH Issue #626](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/626)
- Associated the visible **Card spacing** label with the dashboard slider so assistive technology announces its name, value, and range. [GH Issue #714](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/714)
- Fixed a touch long-press on a sidebar feed or folder from also opening that row when the finger lifts. [GH Issue #602](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/602)
- Fixed podcast episodes with relative enclosure URLs failing to play by resolving enclosure URLs against the feed URL. [GH Issue #624](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/624)
- Fixed Stop during a Discover single-feed add leaving the global feed operation active until the fetch timed out. Pressing Stop now ends the add, so the sidebar clears promptly and another feed operation can start. [GH Issue #482](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/482)
- Gave the dashboard menu's refresh button the accessible name **Refresh feeds**, including in popout windows. [GH Issue #713](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/713)
- Fixed saved feeds with missing folders staying orphaned after startup. Their folders are now repaired on the first load, as they already were after a settings reload. [GH Issue #452](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/452)
- Fixed Reader article titles inheriting low-contrast H1 colors from themes. [GH Issue #707](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/707)
- Made the dashboard article header menu and its custom selectors keyboard-operable, prevented dashboard shortcuts from intercepting Enter on controls, and made Escape close the open picker before the hamburger menu. [GH Issue #696](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/696)
- Fixed feed refreshes clearing Ctrl/Cmd-selected feed highlights and multi-feed sidebar actions while the article list still showed the selected feeds. [GH Issue #653](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/653)
- Fixed dashboard article stars shrinking to 40px wide in narrow touch layouts. They now keep a rounded 44px by 44px hit target. [GH Issue #689](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/689)
- Corrected sentence case for sidebar toolbar labels and related UI text. [GH Issue #656](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/656)
- Fixed the first-launch **Add your first feed here** hint staying on screen when the sidebar redrew during its first five seconds. It now disappears five seconds after it first appears. [GH Issue #628](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/628)
- Fixed the sidebar's **Sort** button doing nothing from the keyboard. Enter or Space now opens the sort menu below the button, the same as clicking it. [GH Issue #627](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/627)
- Fixed saved article notes corrupting titles, authors, feed names, and other template values that contain `$` sequences. [GH Issue #672](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/672)
- Fixed the Manage Feeds import and export button labels becoming unreadable in Obsidian's light theme. [GH Issue #694](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/694)
- Fixed the dashboard mobile **Filters** button so clicking it again closes the open filter menu. Clicking outside or **Apply** still closes it. [GH Issue #704](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/704)
- Made each Card view article's opener, title, feed source, description, and toolbar actions reachable in keyboard order; Enter on the opener opens that article. [GH Issue #720](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/720)
- Standardized article star controls on the filled yellow starred state and made the outline darken on hover across dashboard and Reader views. The dashboard's circular background remains dashboard-specific. [GH Issue #684](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/684)
- Fixed the user preferences import notice claiming feeds were imported when the file only contained folders or tags. The notice now names the collections the file included. [GH Issue #464](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/464)
- Fixed vertical misalignment among Reader toolbar icons and removed the dashboard-style circle from the Tags action. [GH Issue #680](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/680)
- Fixed the navigation drawer keeping every closed copy of itself, with its full feed list and the previous article list, in memory. On desktop windows narrower than 1200px each folder change leaked about 2,000 elements, which slowed Obsidian down over a long session and could end in an out-of-memory crash. [GH Issue #664](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/664)
- Fixed editing a feed to another subscribed feed's URL creating a duplicate subscription. The URL change is now refused without changing either feed. Existing duplicates can still be edited when their URL stays the same. [GH Issue #554](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/554)
- Fixed the reader removing story text or other media along with a duplicate lead image when both were wrapped in a link or figure. [GH Issue #629](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/629)
- Fixed **Use site icons/favicons for RSS feeds** turning itself back on after a settings reload. Loading unchanged settings no longer saves them on every startup. [GH Issue #564](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/564)
- Fixed importing user preferences with non-list folders or tags discarding your current lists and preventing an OPML auto-backup. [GH Issue #537](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/537)
- Fixed Ctrl+click (Cmd+click on macOS) on a feed replacing a folder opened with a plain click instead of adding to it. The article list now shows the folder's articles plus the feed's, the same as when the folder was Ctrl+clicked first. [GH Issue #489](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/489)
- Fixed Shift+click range selection and Ctrl/Cmd+click folder selection in the navigation drawer failing to update the dashboard. [GH Issue #493](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/493)
- Fixed Ctrl+click (Cmd+click on macOS) on a feed in the navigation drawer acting as a plain click. It now adds the feed to the selection and keeps the drawer open, the same as Ctrl/Cmd+click on a folder. [GH Issue #546](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/546)
- Fixed Ctrl+click (Cmd+click on macOS) on a feed highlighting it while the article list still showed only the feed opened with a plain click. The list now shows both feeds. [GH Issue #547](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/547)
- Fixed articles saved from an open reader after settings reloads, imports, or factory reset using the old save folder and template. The reader now uses current settings and the current article saver. [GH Issue #448](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/448)
- Fixed new podcast feeds being assigned to a separate **Podcast** folder instead of the default **Podcasts** folder. Existing folder preferences are preserved. [GH Issue #461](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/461)
- Fixed the dashboard filter menu so selecting **Tagged** with a specific tag in **Or** mode shows only articles carrying that tag. [GH Issue #463](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/463)
- Fixed Shortcut help showing two close buttons on Obsidian 1.13 and restored native close-button positioning in the mobile Navigation and Discover filters modals. [GH Issue #500](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/500)
- Fixed refreshes and background imports continuing to save stale settings after the plugin unloads. Unload now aborts active feed work, clears its timers, and prevents image-cache workers from starting more work or writing pending results. Feeds from an OPML import interrupted by the unload now fetch their articles on the next load instead of staying empty. [GH Issue #444](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/444)
- Fixed JSON Feed subscriptions failing to refresh because valid JSON Feed responses were rejected by XML-only validation. JSON Feed version documents now pass validation, and feed requests advertise `application/feed+json`. [GH Issue #462](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/462)
- Fixed a settings load failure allowing a later setting or feed change to overwrite `data.json` with defaults. Failed loads now use isolated fallback settings, keep services aligned with them, block saves until a later load succeeds, and show the unavailable-metadata warning only once per failure incident. [GH Issue #447](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/447)
- Fixed the **← Discover** button in Kagi Small Web being skipped during keyboard navigation. It now uses a native button that supports Tab focus and Enter/Space activation. [GH Issue #503](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/503)
- Fixed moving the metadata `data.json` out of a hidden vault folder, such as `.rss-meta`, never offering to delete the previous copy and leaving it on disk. **Delete previous metadata copy?** now appears for a previous copy in a hidden folder too, and **Delete previous copy** moves it to the trash. With Shard storage v2, it also removes the previous `user-state.json` after article state has moved to the new metadata folder. Outside v2, an orphaned state file remains as a backup. The plugin folder's own `data.json`, which points to the new location after a move, is never offered for deletion. [GH Issue #410](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/410)
- Fixed podcast playback progress being replaced by an older saved resume point when Obsidian starts. Existing episode progress is preserved, and the obsolete `rss-podcast-progress` local-storage entry is cleared after it is checked. [GH Issue #468](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/468)
- Fixed YouTube handle URLs such as `https://www.youtube.com/@Fireship` in **Add feed** being reported as Mastodon profiles. The preview status read "Mastodon > RSS auto-discovery" and the feed defaulted to the Mastodon folder. It is now detected as YouTube and defaults to the YouTube folder, while real Mastodon profiles are unchanged. [GH Issue #548](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/548)
- Fixed Portable data bundle, Feed bundle, and Settings bundle imports, shard migrations, and shard repairs writing metadata to Obsidian's plugin folder instead of the configured vault `data.json` location. These operations now persist where the plugin will read metadata after restart. [GH Issue #474](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/474)
- Fixed the article list header saying **1 feeds** when exactly one feed is selected. It now says **1 feed**, alone and combined with tags. [GH Issue #582](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/582)
- Fixed the article list header showing an unthemed browser tooltip instead of Obsidian's when a filter is active. The first render set the tooltip with a `title` attribute, so the browser drew it. After a filter change both tooltips appeared at once, with the browser's one stale. It now uses Obsidian's tooltip only. [GH Issue #587](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/587)
- Fixed an OPML import or Discover **Add all** started while another feed operation, such as **Refresh all feeds**, was running saving the feeds but never fetching their articles, while still reporting success. The import is now refused before anything is saved, and only the "A feed operation is already in progress" notice is shown. [GH Issue #451](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/451)
- Fixed moving a multi-selection of folders or feeds, by dragging it or with **Move selection to folder**, leaving the article list on the moved selection. The sidebar cleared its selection, but the article list kept its old heading and articles, and after the next redraw it showed the old folder names with no feeds and no articles. The dashboard now clears its selection too, from the sidebar and from the navigation drawer, and shows **All articles**; a sidebar tag filter that was on stays on. [GH Issue #615](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/615) [GH Issue #659](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/659)
- Fixed moving several folders at once saying "Skipped moving folder into itself or its subfolder." for any folder it couldn't move. A folder refused for another reason now shows that reason, such as "A folder named "Tech" already exists at the destination level.", once for each distinct reason. A subfolder moved together with its parent no longer shows a skip notice. [GH Issue #610](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/610)
- Fixed the dashboard staying on a folder's old path after the folder was moved by dropping it on another folder's feed list or with **Move selection to folder**. The article list kept the old name and, after the next redraw, showed no articles. It now follows the folder to its new location, as dragging a folder onto a folder name already did. [GH Issue #611](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/611)
- Fixed the **Edit tag**, **Add new tag**, **Save article**, **Save with template**, and **Replace all feeds** dialogs not closing with Escape and letting clicks reach the app behind them, so repeated clicks could open several copies. They now close with Escape without saving and block the app behind them. [GH Issue #355](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/355)
- Fixed sidebar `tag:` searches to show matching tag-name prefixes and the feeds carrying them, accept an optional `#`, and temporarily reveal collapsed tags and ancestor folders. Search results keep keyboard focus and announce matches or no results, counting matching feeds even when sidebar settings hide them. [GH Issue #708](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/708)
- With **Hide toolbar entirely** on in **Settings → RSS Dashboard → Sidebar**, the icon visibility toggles are now disabled instead of only the rows looking disabled, so they can no longer change the saved visibility. [GH Issue #1028](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1028)
- Corrected settings text, help text, and docs that no longer matched the plugin. Auto-delete copy no longer implies that only read articles expire, and now says it removes read and unread articles alike unless a retention protection covers them. The proxy settings say the CORS proxy is on and set to auto by default and that feed URLs are relayed to third-party services, and the Storage, Import/Export, Display, Sidebar, Tags, Highlights, Rules, Article saving, and per-feed settings now state defaults, units, and what each control applies to. **Shard data** is now **Portable data bundle**, **Auto backups** is **Automatic backups**, **Repair/rebuild storage** says it skips feeds with no loaded articles, **Show toolbar in list view** no longer says it is mobile-only, and the Highlights **Case** button shows its on or off state in text. SECURITY.md now lists every outside service the plugin contacts, the About tab links to it, and the README no longer calls the plugin completely local. [GH Issue #919](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/919)
- A malformed feed whose channel omits its own title, description, or link no longer shows the first article's values as the feed's own. The fallback reader now keeps channel metadata out of article markup, matching the normal parser, so such a feed reads **Unknown feed** with an empty link and description. [GH Issue #1122](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1122)
- Every filter checkbox in Discover (types, categories, and tags) is now announced by screen readers with its visible label, such as "AI" or "Podcast", instead of as an unnamed checkbox. Nothing changes on screen or when you click. [GH Issue #826](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/826)
- Clearing the Kagi Small Web search no longer brings back the text you just typed when you clear it within the search's short delay: the pending search is cancelled, so the list stays unfiltered and the box stays empty. [GH Issue #358](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/358)
- An article whose only image is a tracking counter (a 1x1 pixel such as `count.gif`) no longer shows a gray cover block with its description laid over it. A card or feed row now shows the description alone. An image is also treated as a tracking pixel when its tag declares a width or height of 0 or 1, whichever the address, and such an image is no longer stored as a feed's cover image. [GH Issue #1169](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1169)
- A feed whose background import failed now offers **Retry import** in its sidebar right-click menu, so its warning badge is actionable instead of leaving the feed stuck with no way to re-fetch it. A re-import is not a refresh: it runs through the same background import path as the first fetch, clears the feed's failure once it succeeds, and records the failure again if it does not. **Retry failed feeds** still retries only fetch failures, including its exclusion rule, and when the only failures are imports it now says `No failed refreshes to retry.` and points at **Retry import**, instead of claiming there are no failed feeds. [GH Issue #1309](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1309)
- Typing a full existing folder name in a Folder field, such as in Add Feed, Edit Feed, or Import Starred, now lists just that folder and any folder whose path contains it, instead of every folder. An empty field still lists every folder, and the **Add** row still appears only when the name is not an existing folder. [GH Issue #1375](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1375)
- The folder list under a Folder field, in Add Feed, Edit Feed, Import Starred, Custom Save, and the storage and article-saving settings, is now Obsidian's own suggestion list, as in **Settings → Files and links**. On a phone it opens below the field and flips above it when there is not enough room, so it is no longer cut off by the keyboard, and its rows are left-aligned instead of right-aligned. Choosing a folder, the arrow keys, Enter, Escape, and tapping an empty field to list every folder work as before, and the **Add** row for a new folder name is kept. [GH Issue #1377](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1377)

### Developer

- The fixture vault seeds the #1169 tracking-counter cases, so a reset reproduces them: an article whose only image is a 1x1 counter, one with a counter before a real photo, one whose photo declares its size, and one whose only image is a URL-pattern pixel. The fixture server now also serves the counter and pixel images from `test_files/fixture-pages/`, so they genuinely load instead of taking a card's error path. [GH Issue #1175](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1175)
- The lint rule against a `title` attribute now also catches one inside a conditional or logical `attr` value, without flagging an unrelated nested object, and has a test of its own. [GH Issue #587](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/587), [GH Issue #591](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/591)
- A plan now lives in its GitHub issue body, so the ticket you arrive at carries the question, the decisions, the slices, and the acceptance criteria instead of pointing at a file that can drift from it. `docs/plans/` is now `docs/planning/` and holds only documents that serve several issues, each declaring the issues it serves in `issues:` frontmatter; a draft is deleted once its issue exists, status lives on the issue rather than in frontmatter, and `docs/archive/plans/` keeps the plans written under the previous convention without taking new entries. `check:pre-release` now fails a `status:` field under that folder and requires every supporting document to name its issues. [GH Issue #1156](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1156)
- Unit tests now pass in subset runs and through `vitest related` on Windows, where launching vitest by script path could give the `main` aliases a differently-cased base directory and load `main.ts` and its imports twice; the pre-commit hook's related selection resolves again. [GH Issue #1319](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1319)

## 2.7.1 - October 3, 2026

For a user-facing overview, see the [RSS Dashboard 2.7.1 release notes](docs/releases/2.7.1.md).

### Fixes

- Fixed the dedicated and inline Reader star controls being skipped by keyboard navigation. Both now work as toggle buttons with Enter and Space, announce their starred state to assistive technology, and show a visible focus indicator. [GH Issue #688](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/688)
- Fixed the Manage Feeds import and export button labels becoming unreadable in Obsidian's light theme. [GH Issue #694](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/694)

### Development and compliance

- `npm run build` now completes in a source copy that has no `.git` folder, as in the community directory scanner's clean build. `check:commit-message`, `check:pre-release`, and `check:doc-links` print a notice and skip when there is no git checkout, and stay enforced in the Git hooks and CI.

### Known issues

- With the metadata `data.json` in a vault folder, a Portable data bundle, Feed bundle, or Settings bundle import can be lost if Obsidian closes before anything else is saved. Applying a vault folder under **Settings → Storage → Metadata data.json location** now shows a notice about this: after importing, change a setting or mark an article as read before closing Obsidian. The default location in the plugin folder isn't affected. [GH Issue #474](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/474)
- A failed settings load can let a later change overwrite your saved settings with defaults. Fixed for the next release. [GH Issue #447](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/447)
- Podcast playback progress can be replaced by an older resume point when Obsidian starts. Fixed for the next release. [GH Issue #468](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/468)

## 2.7.0 - October 2, 2026

For a user-facing overview, see the [RSS Dashboard 2.7.0 release notes](docs/releases/2.7.0.md).

### Features

#### Starred article import

- Added **Import starred articles**, which reads a Google Reader-compatible `starred.json` export (confirmed with Inoreader and FreshRSS) from the command palette, the Feed Manager, or **Settings → Import/Export**. The preview groups articles by source feed with per-article and per-feed selection, and imported articles keep their starred state and the export's read state. Articles for feeds you already follow go straight into those feeds; feeds you don't follow are marked with a trailing `*` in the preview and created in one shared **New-feed folder** (default **Starred imports**). See the [Import Starred Articles Guide](docs/user/starred-import-guide.md), the [compatibility notes](docs/user/starred-import-compatibility.md), and [ADR 0003](docs/adr/0003-generalize-starred-import-to-google-reader-compatible-naming.md). [GH Issue #234](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/234) [GH Issue #330](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/330) [GH Issue #337](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/337)
- The import's **Options** panel has two toggles. **New-feed metadata refresh** (off by default) runs one background fetch for each newly created feed's title, icon, and current items; while it is off, a new feed uses the export's own title and site URL until its next normal refresh. **Import labels as tags** (on by default) turns exported `label/…` categories into tags, reusing a matching palette tag's color (case-insensitive) or adding the label to the palette; state categories such as `starred`, `read`, and `reading-list` never become tags. [GH Issue #234](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/234)
- Before importing, a **New tags (N)** section lists every tag the import will add to the palette and updates live as you change the selection or the options. Each preview row carries a tag chip that opens the standard tag editor, so you can add, remove, or create tags for an article before it is imported; renaming or recoloring a tag there updates every preview row that carries it. The New tags section shows each tag as a colored chip you can click to edit, with buttons beside its heading to give every new tag one color, random colors, or the default color. [GH Issue #234](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/234)
- Export entries the importer cannot use, such as those missing a source feed or any article link, are listed in an **Unable to import (N)** section with a specific reason instead of being silently dropped. [GH Issue #234](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/234)
- Re-running an import against the same or an updated export no longer creates duplicates. Articles already imported are matched by guid and link and updated in place, with new labels merged into their tags and `starred` re-confirmed. Read, saved, and other local changes are left untouched. [GH Issue #234](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/234)
- Imported articles start with the export's summary only. Opening one in the reader shows a banner naming the import date, with a **Fetch now** action beside **Open in Browser**; full content is fetched only when you ask, and a failed fetch is remembered so the banner can say so next time. [GH Issue #234](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/234)
- The import modal shows step-by-step instructions for getting `starred.json` from an Inoreader account archive, with a direct link to Inoreader's export settings. [GH Issue #234](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/234)

#### Storage and data

- Legacy JSON and Shard storage v1 are formally deprecated. The storage prompt names 3.0 as the release that makes those modes read-only and lists what stops working: feed refresh, and recording read state, stars, tags, and saved articles. The permanent **Never show again** dismissal is replaced by **Skip this version**, which defers the prompt to the next minor release and is withdrawn after three deferrals; **Remind me later** still defers it to the next load. Anyone who previously chose **Never show again** sees the prompt once more. The prompt now appears when the RSS Dashboard view opens rather than at Obsidian startup. See [ADR 0006](docs/adr/0006-deprecate-legacy-json-and-shard-storage-v1.md).
- The status line in **Settings → Storage** now shows where the `data.json` metadata is actually written, alongside the shard folder, so it is clear where your data lives after switching storage modes. It also reports a `user-state.json` left behind by an earlier Shard storage v2 setup and names its path. That file is deliberately not deleted, because after a revert it is the only standalone copy of read, starred, tagged, and saved state; remove it by hand once you no longer need it. [GH Issue #284](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/284)
- Shard storage v2 now clears stored read, starred, and tag state for articles that have been missing from their feed for 90 days, and only after that feed's shard has loaded and validated in the current session, so state for missing, corrupt, or not-yet-synced shards is kept. `user-state.json` is upgraded to version 3, and older state keyed by bare guid ages out safely. [GH Issue #315](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/315)
- The sidebar now warns about feeds whose shard file is missing or corrupted, with hover guidance to repair or rebuild storage and refetch the feed. When no shard has arrived at all and the storage folder is hidden (such as the default `.rss-dashboard-data/feeds`, which Obsidian Sync and most sync tools skip), the dashboard shows one alert explaining this instead, telling you not to repair on that device and to move the storage and metadata folders to visible ones on the device where your articles appear. The alert clears as soon as a refresh brings articles to that device. [GH Issue #379](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/379)
- With Shard storage v2, when the storage folder is visible but the metadata folder is hidden, **Settings → Storage** warns under **Metadata data.json location** that read, starred, and tag state (`user-state.json`) stays in the hidden folder and won't sync. The same notice appears after you apply a storage folder change or migrate to Shard storage v2. [GH Issue #376](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/376)
- Changing the storage folder on a device where some feeds have not loaded their articles now asks for confirmation first, explaining that the setting reaches every synced device and should be changed where your articles appear. See [ADR 0012](docs/adr/0012-guard-storage-folder-changes-instead-of-detecting-twin-folders.md).
- **Repair/rebuild storage** now previews what it will do before changing anything: how many shard files it will rewrite, which feeds it will skip, and any shard on disk that would be replaced with fewer articles than it currently holds. You can cancel from the preview.
- Added **Feed bundle** (feeds, folders, tags, articles, and article state) and **Settings bundle** (app preferences only) as separate JSON export and import scopes, alongside the existing Portable data bundle and OPML export, on both the Storage and Import/Export settings tabs. [GH Issue #254](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/254)
- The exported user preferences file is renamed from `usersettings.json` to `rss-dashboard-user-preferences.json`, with its buttons renamed **Import user preferences** and **Export user preferences**; auto-backup still recognizes an existing `usersettings.json`. The Portable, Feed, and Settings bundle sections gained copy-to-clipboard buttons, and each bundle section names its default export filename. [GH Issue #254](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/254)
- Imports that replace your feeds or overwrite your preferences now ask first. After the file is read and validated, and before anything is written, **Replace your feeds?** compares the feeds, articles, starred articles, folders, and tags you have now with what the file brings, and **Overwrite your preferences?** says how many preferences will change and lists the retention and auto-backup ones by name. Either dialog names any change to the storage location, notes feeds that haven't loaded their articles on this device, and offers **Export backup first**, which exports a full Portable data bundle and keeps the dialog open. **Cancel** is focused and changes nothing. This covers the Portable data bundle, Feed bundle, Settings bundle, and user preferences imports. [GH Issue #377](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/377) [GH Issue #390](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/390)
- New installations keep their feed articles and read, starred, and tag state inside the plugin folder (`.obsidian/plugins/rss-dashboard/data/`), so uninstalling the plugin removes them, and **Settings → Storage** shows that folder under **Metadata data.json location**. Existing installations and any storage folder you chose yourself are left where they are, with nothing moved. [GH Issue #319](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/319)

#### Data retention and dates

- Added protection toggles for starred, saved, tagged, and unread articles under **Data Retention** in General settings. Protections apply to automatic expiration and max-item trimming. When you reduce protections or shorten retention, you can prune now, defer pruning to the next refresh, or cancel. Existing users keep starred and saved protection on. [GH Issue #213](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/213)
- Added **Use first-seen date for undated items** in General settings, off by default. When on, articles with no publish date sort, group, and survive auto-delete by a stable date recorded when the plugin first saw them, and that date is displayed as `First seen: <date>` in the reader and with a trailing `*` on dashboard date badges. When off, undated articles sort to the bottom, show "Unknown date", and are removed once auto-delete runs. [GH Issue #283](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/283)

#### Reader and media

- Tap or click an image in the reader to open it in a full-resolution lightbox with progressive loading, 1:1 zoom, panning, and swipe-to-dismiss on mobile. The lightbox loads the original image rather than a cached or downscaled thumbnail. [GH Issue #202](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/202)
- The podcast player's playlist browser is replaced by a bounded episode list with **Load more**, a way back to the current episode, and compact sorting. On mobile, the speed, volume, and sleep-timer controls sit in one centered row, and the sleep control shows its countdown inline. [GH Issue #207](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/207)
- Added a **What's New** popup that shows a short, hand-written summary of the release once after an update (a fresh install never shows it), with screenshots that open in the reader's full-screen viewer. **Settings → About → What's new in vX.Y.Z?** reopens it. [GH Issue #288](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/288) [GH Issue #314](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/314) [GH Issue #402](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/402)
- **Settings → About** now shows the exact build under the version, such as `Version 2.7.0 · build 96cd0b7 · 2026-09-24 18:03 UTC`, with a copy button for bug reports. The short commit identifies the source the build came from, and `+dirty` marks a build made from uncommitted changes, so builds can be compared across devices. [GH Issue #373](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/373)

#### Dashboard, sidebar, and feed management

- Added **Date > Feed** and **Folder > Feed** grouping options. **Date** and **Folder** now show a flat list of cards within each group, while the **> Feed** variants nest collapsible per-feed sections under each group. [GH Issue #195](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/195)
- Added **Move selection to folder** to the sidebar's multi-selection context menu, so selected feeds and folders can be moved to a folder or the root without dragging.
- The sidebar's 'Manage Feeds' buttons are split into a primary row (Add new feed, Import OPML/XML, Export OPML, Import starred articles) and a separate destructive row, which adds **Delete feeds + folders** to clear the whole sidebar behind the same confirmation as **Delete all feeds**. The buttons now stack and size to their content, and the Feed Manager closes when a starred import started from it completes. [GH Issue #234](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/234)
- **Import OPML** is renamed **Import OPML/XML** everywhere it appears, because the importer already accepts `.xml` files such as the `subscriptions.xml` in an Inoreader archive. [GH Issue #244](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/244)
- The Edit feed modal has a red **Delete** button, with actions stacking vertically on mobile, and the **Save** button in the Add feed and Edit feed modals now uses the same purple as the **Load** button.
- Added **AI Weekly** (`https://aiweekly.co/feed`), a free curated AI newsletter, to the Discover catalog under Technology → Artificial Intelligence. [GH Issue #206](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/206)
- New tags now start with the color `#8a5cf5` wherever they are created: the sidebar, **Settings → Tags**, the tag picker's inline add row, and labels brought in by a starred import. Existing tags keep their colors.

#### Saving articles

- Added the `{{saveDate}}` (`YYYY-MM-DD`), `{{saveTime12}}` (`hh:mm A`), and `{{saveTime24}}` (`HH:mm`) template variables, which insert the local date and time of the save.
- Added a `{{firstSeen}}` template variable for the body and frontmatter templates. It inserts the date the article was first seen in the dashboard, falling back to the publish date and then the save date, and works whether or not **Use first-seen date for undated items** is on.

### Fixes

- Fixed the dedicated and inline Reader star controls being skipped by keyboard navigation. Both now work as toggle buttons with Enter and Space, announce their starred state to assistive technology, and show a visible focus indicator. [GH Issue #688](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/688)

#### Storage and data

- Fixed Shard storage v2 silently losing read, starred, tagged, saved, and playback state. `user-state.json` was rebuilt from memory on every save, so a feed that failed to load, had not synced to this device yet, or had items pruned by retention lost that state, and sync spread the loss to other devices. State is now merged with what is on disk and keyed by feed and guid, so feeds sharing a guid no longer overwrite each other, and marking an article unread now survives sync. A `user-state.json` that cannot be read is never overwritten; a notice and a red alert on the dashboard status strip stay until it is readable again. [GH Issue #278](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/278)
- Fixed Shard storage v2 erasing another device's read, starred, tagged, saved, and playback state. Each save removed state for every feed missing from the saving device's own feed list, so a device whose feed list had not synced yet deleted state for feeds added elsewhere. A feed's state is now removed at once only when you delete or unsubscribe from that feed on this device; state for a feed this device doesn't list is kept, and cleared only after 90 days without the feed appearing. Importing a Portable data bundle, a Feed bundle, a legacy `data.json`, or a preferences file that includes feeds likewise keeps state for feeds it leaves out, so it returns if a later import brings those feeds back. Update every device that shares a vault: an older version on any of them still removes that state. [GH Issue #374](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/374)
- Fixed deleting a feed or folder leaving its shard file on disk when the storage folder is hidden, such as the default `.rss-dashboard-data/feeds`, and changing the storage folder leaving old shards behind. Deleting a folder now also removes feeds in its nested subfolders. Shards orphaned by earlier deletions are not cleaned up. [GH Issue #316](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/316)
- Fixed deleted or corrupted feed shards making a feed permanently unfetchable. Each settings save now checks that shard files exist and contain the expected feed, and rebuilds them when this device has articles to rebuild them from. A save or repair never writes an empty shard for a feed whose shard has not loaded, never creates an empty `user-state.json`, and never overwrites a valid shard that another device changed through sync, so a device that starts before sync finishes can no longer replace your feeds on other devices with empty copies.
- Fixed changing the storage folder leaving the old folder behind, empty, and reverting to Legacy JSON leaving empty parent folders behind. An emptied folder, and any parent folder left empty, is now removed; a visible folder goes to your trash according to your deletion setting. A folder that still holds anything else, such as `user-state.json` or your own files, is kept.
- Fixed **Refresh details** opening on mobile as a thin, unreadable strip beside the sidebar. On mobile it now opens as a modal that stays open until dismissed, and on desktop the popup moves below the row when there is no room beside it.
- Fixed reverting from shard storage to Legacy JSON appearing to succeed and then loading an empty dashboard on the next launch, which also stopped the storage deprecation prompt from appearing after a revert.
- Fixed plugin settings being reset to defaults and saved over your configuration when metadata is stored in a vault folder and its `data.json` cannot be read. Nothing is written back in that case, and a notice reports the problem.
- Fixed configured backups not creating a portable data bundle when the data backup toggle was on, including in Shard storage v2. Backups now write one recovery snapshot after the first settings save in a session, and a final snapshot on unload only if later changes made it stale. [GH Issue #320](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/320)
- Fixed the recovery snapshot being skipped, with a `Backup after save failed` console error, when loading settings at startup saved an upgraded or cleaned-up configuration. That startup save is now backed up.
- The image cache folder is no longer created while **Allow image caching** is off, and it now lives inside the plugin's actual install folder. Turning the setting off removes the cache folder. A stray `plugins/rss-dashboard/image-cache` folder from an earlier build is not migrated and can be deleted by hand.
- Fixed automatic retention keeping unread articles older than a feed's auto-delete cutoff indefinitely when the source feed still lists them. They are now deleted by default; turn on the unread protection under **Data Retention** to keep them. [GH Issue #213](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/213)
- Fixed cancelling a background import leaving its unfetched feeds permanently excluded from global refresh. [GH Issue #249](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/249)
- Fixed settings that sync in from another device being ignored by parts of the plugin until Obsidian restarted. After the reload, auto-backups could write the pre-sync feed list to `feeds.opml.backup`, new folders were added to the old folder list and lost, and feeds that arrived with a folder this device lacked did not get that folder created.
- Fixed **Import user preferences** in **Settings → Import/Export** showing **Import successful** after an invalid file had already been rejected. It now shows only the error. [GH Issue #377](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/377)
- Fixed moving the metadata `data.json` out of a hidden vault folder, such as `.rss-meta`, never offering to delete the previous copy and leaving it on disk. **Delete previous metadata copy?** now appears for a previous copy in a hidden folder too, and **Delete previous copy** moves it to the trash. The plugin folder's own `data.json`, which points to the new location after a move, is never offered for deletion. [GH Issue #410](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/410)
- Fixed **Import user preferences** deleting every feed when the file lists folders or tags but no feeds. A file without a feed list now keeps your current feeds, as it already kept your folders and tags. [GH Issue #386](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/386)

#### Refresh

- Fixed automatic refresh for feeds on the global interval running as staggered per-feed batches that caused repeated notifications, list flashes, lag, and dashboard scroll resets. Eligible feeds now refresh in one batch, and stopping an automatic batch cancels its work promptly and defers the retry to the next interval. [GH Issue #208](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/208)
- Fixed global refresh leaving a finished feed's sidebar hourglass visible until every other feed finished. Feed rows now update within 250 ms of each fetch settling. [GH Issue #324](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/324)
- Fixed the global-refresh **Stop** button not appearing on mobile and tablet.

#### Feed parsing and dates

- Fixed articles with no publish date showing "Invalid Date" in the reader header, dashboard date badges, video player, and podcast episode list. They now show the first-seen date when **Use first-seen date for undated items** is on, and "Unknown date" otherwise; the podcast episode list omits the date row instead.
- Fixed the RSS2JSON proxy fallback inventing a publish date of "now" for undated items, which pinned them to the top of the list and kept them from ever aging out. [GH Issue #281](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/281)
- Fixed the RSS2JSON proxy fallback producing malformed XML when a feed's title or description contained `&` or `<`, which also let a crafted value inject extra elements into the rebuilt feed. All values are now escaped. [GH Issue #279](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/279)
- Fixed the RSS2JSON proxy fallback giving every link-less item the same empty guid, so those items overwrote each other's read, starred, and tag state. [GH Issue #285](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/285)
- Fixed the RSS2JSON proxy fallback declaring English as the language of feeds that declare none. [GH Issue #276](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/276)
- Fixed publish dates using old US timezone abbreviations such as `CST`, `PST`, or `EST` sometimes parsing as invalid.
- **Open in browser** and **Copy article URL** are now hidden from the article context menu for articles with no link, instead of opening a blank tab or copying an empty string.
- Removed the Nitter integration and automatic X/Twitter-to-Nitter feed conversion, following the [shutdown of Nitter](https://github.com/zedeus/nitter) on August 24, 2026. Adding an `x.com`, `twitter.com`, or `nitter.*` URL now explains this and suggests a third-party RSS bridge such as RSSHub.

#### Reader

- The reader no longer shows a **Feed description** box reading "No feed description available." when an article's feed supplies no usable description; the article body now follows the header directly. [GH Issue #247](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/247)
- Fixed code blocks in the reader running off the right edge as one clipped line with no background. Code blocks now render as a shaded monospace box that wraps within the reader width, and inline code is shaded. Reddit code blocks still read as run-on text because Reddit's RSS strips their line breaks. [GH Issue #363](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/363) [GH Issue #365](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/365)
- Fixed full articles from sites that block direct requests with HTTP 401 or 403 never being retried through the configured CORS proxy. Obsidian reports those responses as errors, so the reader gave up and showed the feed excerpt without trying the proxy. It now retries through the proxy first. [GH Issue #408](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/408)
- Fixed an article not appearing in an ungrouped dashboard list when a change from the reader, such as starring it while the dashboard is filtered to Starred, made it match the current filters. The update stopped with an error, leaving the list and the status bar count stale until the next refresh. [GH Issue #409](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/409)
- Fixed preview images no longer being cached after a cached image file was deleted outside the plugin, for example by you or a sync tool, until Obsidian was restarted. Lowering the image cache limit could also fail without saving, and **Clear image cache** said the deleted image could not be removed and kept counting it in the cache size. A cached image file that is already gone now counts as removed. [GH Issue #372](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/372)

#### Starring, tags, and saving

- Fixed an article's read toggle needing two clicks to mark it unread after **Mark page read** marked it read; the first click now marks it unread.
- Starring an article no longer adds a "Favorite" tag, and unstarring no longer removes one; starring and tagging are now independent. New installs no longer include "Favorite" in the default tag palette, and existing "Favorite" tags are left untouched. See [ADR 0011](docs/adr/0011-decouple-starred-state-from-tags.md). [GH Issue #331](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/331)
- Fixed renaming or recoloring a tag not reaching a card whose tags you had already changed in the same session. The card kept the old tag, the tag picker showed none of its tags as checked, and the next tag you checked saved the old tag back alongside the new one.
- Fixed saved-note frontmatter breaking when an article's title, author, feed title, or link contained a `"`, which also let a crafted title inject frontmatter keys. [GH Issue #286](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/286)
- Saved notes no longer get broken frontmatter when an article's title or author contains control or line-separator characters. [GH Issue #356](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/356)
- Fixed turning off **Import labels as tags** in the starred import preview leaving label chips visible on each row, and discarding tags you had added by hand. [GH Issue #234](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/234)
- Fixed the OPML and starred import modals keeping a stale error or preview on screen after you pick a different file. [GH Issue #234](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/234)
- The Import OPML preview now labels a feed without a folder as `<None>` instead of `Uncategorized`, which implied a folder of that name would be created. [GH Issue #234](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/234)
- The **How to get starred.json from Inoreader** instructions in the Import starred articles modal now hide once a file loads into the preview, leaving the **Import file…** row in place so you can still switch files; they reappear if a replacement file fails to load. [PR #353](https://github.com/amatya-aditya/obsidian-rss-dashboard/pull/353)
- Choosing a new file with **Import file…** in the Import starred articles or Import OPML/XML modal now resets the preview's expanded/collapsed groups instead of carrying over the previous file's state. [PR #353](https://github.com/amatya-aditya/obsidian-rss-dashboard/pull/353)
- Fixed saving an article, exporting the keyboard shortcuts, and saving from the web viewer failing with "Failed to create folder" or "Could not create folder" when the save folder differs from an existing folder only in case, such as `rss articles` and `RSS Articles`, on Windows and macOS. They now save into the existing folder. [GH Issue #411](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/411)

#### Discover, sidebar, and folders

- Fixed the Discover **Add to...** and **Add all feeds** folder picker dead-ending with "No folders found" in a vault with no folders. The picker now always offers **Root (no folder)** and **Add new folder**, and creating a folder there assigns the feed to it in one step. The picker is disabled while the new-folder dialog is open and no longer closes when that dialog's OK or Cancel is clicked. [GH Issue #243](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/243)
- Fixed feeds added to **Root (no folder)**, including YouTube and podcast feeds and feeds added with **Add all feeds**, landing in "Videos", "Podcast", or "Uncategorized" instead. [GH Issue #243](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/243)
- Fixed the **Add new folder...** entry in the Add feed and Edit feed folder picker doing nothing; it now reads `Add "<name>"` and creates the folder you typed. [GH Issue #234](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/234)
- Fixed Feed view grouping so **Grouping: Disabled** shows a flat list and **Grouping: Feed** shows one collapsible header per feed. [GH Issue #195](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/195)
- Fixed Discover pagination stacking vertically; it now matches the Dashboard's horizontal layout.
- Fixed dragging several selected sidebar feeds moving only one; all selected feeds now move together and keep their order.
- Fixed right-clicking a feed selected through its parent folder opening the single-feed menu, where **Delete feed** removed only that feed.
- Fixed the **Delete selection** confirmation counting only individually selected feeds. It now tallies everything the delete removes in plain language, such as "Delete 7 folders (and 2 subfolders) containing 47 feeds, plus 11 other feeds?", counting each feed and nested folder once.
- Fixed the dashboard header still listing deleted folders and feeds, such as `Folders: News, Tech (Feeds: 12)`, after deleting a sidebar selection. Deleted folders and feeds now leave the selection immediately.
- Fixed shift-click range selection over feeds whose folder no longer exists turning into a selection of that missing folder.
- Fixed collapsing or expanding the sidebar, and **Collapse/Expand all folders**, rebuilding the whole dashboard instead of only the sidebar.
- Fixed deleting a feed or folder from the sidebar on mobile leaving it listed until Obsidian restarted; it now disappears immediately. [GH Issue #378](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/378)
- Fixed sidebar keyboard shortcuts (such as `Shift+D` to delete) still running while a dialog was open, which could stack a second delete confirmation under the first so a quick **OK** deleted a feed you were no longer looking at. Dashboard shortcuts now pause while any dialog is open, and only one sidebar delete confirmation shows at a time.
- Fixed sidebar keyboard navigation (`Shift+J`/`Shift+L`) stepping onto hidden feeds inside collapsed folders.
- Fixed a sidebar **Refresh details** popup staying on screen after you clicked its row and moved to another row, which left two popups showing. Only one popup shows at a time now, including the one opened from the context menu, and moving to another row replaces it. A row focused from the keyboard still keeps its popup open. [PR #394](https://github.com/amatya-aditya/obsidian-rss-dashboard/pull/394)
- Fixed the sidebar **Refresh details** popup, on hover and from the context menu, being hidden behind the sidebar drawer when the dashboard is narrow enough to open the sidebar as a drawer, such as in a narrow popout window.
- Fixed the sidebar after moving the dashboard to a popout window: hovering a feed showed its **Refresh details** popup in the main window instead of the popout, and widening a narrow popout left the sidebar drawer floating open over the inline sidebar. Both now follow the window that shows the dashboard.
- Fixed Discover's mobile **Add to...** picker opening away from its button. It now keeps its calculated vertical position while using the mobile-width layout.
- Fixed Discover's **Add to...** picker silently attempting to add a feed that had already been added while the picker was open, and overlapping add requests creating duplicate subscriptions. Duplicate URLs are now refused and reported.
- Fixed clearing a **Default folders** setting, such as **Default YouTube folder**, saving the folder as `/`. New feeds of that type were filed under a folder named `/` that doesn't exist, so they showed at the top level while **Move to folder** didn't mark them as in the root, and the setting showed `/` instead of the default. A cleared field now files new feeds in the root again. [GH Issue #372](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/372)

#### Obsidian compatibility and settings

- The minimum supported Obsidian version is now 1.8.7, and release compatibility mappings are corrected so unsupported Obsidian versions are not offered an unverified build. [GH Issue #228](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/228)
- Settings controls now adapt to the running Obsidian version: destructive settings, modal, and feed-management confirmations use version-aware controls with unchanged actions, and sliders on older supported versions show their formatted value while dragging, using the keyboard, or editing a paired input. [GH Issue #229](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/229) [GH Issue #230](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/230) [GH Issue #231](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/231)
- Fixed the **Storage mode** description in Settings → Storage showing `[object DocumentFragment]`, notably in popped-out windows. [GH Issue #248](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/248)
- Fixed buttons and badges across the dashboard, reader, podcast player, sidebar, and import modals showing two tooltips on hover, Obsidian's and the browser's. Every tooltip in the plugin now uses Obsidian's own themed tooltip.
- Fixed dashboard keyboard shortcuts doing nothing after **Move to new window**. Shortcuts now follow the dashboard into a popped-out window and back, keys typed into a text field in the popped-out window stay in that field, and a dialog open in the popped-out window pauses them there.
- Fixed **What's New** appearing on the second launch after a fresh install, as if the new user had just upgraded. A fresh install now records its version on first launch, so the popup shows only after a real update. [GH Issue #402](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/402)
- Fixed the **Add feed** and **Auto tag feeds in folder** modals keeping Obsidian's built-in close button in the phone and tablet layout. Obsidian 1.13 renamed that button, so the plugin no longer found it to remove it. [GH Issue #372](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/372)

### Development and compliance

- Sped up contributor checks: pre-commit lints staged files and runs related tests, while GitHub Actions runs the full build and unit suite instead of the pre-push hook. [GH Issue #371](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/371) [GH Issue #749](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/749)
- Article HTML sanitization now applies the same URL check used for links to every URL-bearing attribute.
- ESLint now rejects `title` attributes used as tooltips, since Obsidian draws its own tooltip from `aria-label`; use `setTooltip()` from `obsidian` instead.
- Hardened the release workflow by separating read-only build validation from privileged publishing and provenance, pinning workflow Actions to reviewed commits, and attesting `manifest.json` alongside the bundle. The test workflow now runs on pushes to `master` and `dev`.
- Aligned tooling with the Obsidian sample-plugin baseline: TypeScript targets ES2021, Node maintenance scripts are linted under a scoped policy, and repeat version bumps keep existing `versions.json` mappings. [GH Issue #240](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/240)
- Adopted the sample plugin's `noImplicitReturns` compiler check, and restored the recommended `no-empty` lint rule so empty `catch` blocks are no longer allowed; the two in the sidebar's drag-and-drop handling now return an explicit empty result.
- CI now verifies the Obsidian support floor and that the current release's `versions.json` mapping matches `manifest.json`.
- Limited the legacy settings-renderer deprecation allowance to the code that needs it while Obsidian 1.8.7 through 1.12.x are supported. [GH Issue #232](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/232)
- Resolved post-2.6.0 community plugin scorecard findings: replaced `document.createElement` with Obsidian DOM helpers, replaced the unknown `mjx-container` CSS type selector with class and attribute selectors, and removed an unnecessary type assertion in `settings-loader.ts`.
- Added `docs/development/test-feeds/`, a reference list of real-world feeds used for manual QA; it surfaced the undated-item and timezone date bugs fixed above.
- HTML entities in feed text, feed previews, and podcast title lookups are now decoded in one pass by a shared decoder. Text that was escaped twice keeps one level of escaping, and feed previews show named entities such as `&eacute;` as letters.
- Rich article rendering now keeps a fixed set of HTML tags; other tags are unwrapped and their text is kept.
- Feed, image, and podcast host checks now compare the URL's hostname instead of searching the whole URL.
- Long feed text and Cloudinary image URLs are now matched with simpler patterns that run in linear time.
- Patched development dependencies for new npm audit advisories (`brace-expansion`, `undici`, `fast-uri`) and removed the unused `moment` development dependency. The plugin still uses Obsidian's built-in `moment`.

### Known issues

- With the metadata `data.json` in a vault folder, a Portable data bundle, Feed bundle, or Settings bundle import can be lost if Obsidian closes before anything else is saved. Applying a vault folder under **Settings → Storage → Metadata data.json location** now shows a notice about this: after importing, change a setting or mark an article as read before closing Obsidian. The default location in the plugin folder isn't affected. [GH Issue #474](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/474)
- A failed settings load can let a later change overwrite your saved settings with defaults. Fixed for the next release. [GH Issue #447](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/447)
- Podcast playback progress can be replaced by an older resume point when Obsidian starts. Fixed for the next release. [GH Issue #468](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/468)

## 2.6.0 - August 24, 2026

### Features

- Added a paged podcast playlist that renders a five-episode window around the active episode, with order-relative browsing controls, a return-to-current action for large feeds, and placeholder-first artwork loading that avoids empty or broken-image boxes. This should alleviate performance issues for feeds with many episodes. [GH Issue #183](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/183)
- Added opt-in local caching for Dashboard Card and Feed preview images, with a 1 MiB per-image limit, a synchronized 1–1024 MiB slider/input or unlimited aggregate cap, cache management controls, remote-image fallback, cache warming after feed additions and OPML/background imports, protection against refreshes overwriting Discover feeds that are still hydrating, and automatic cache cleanup when all feeds are deleted. [GH Issue #177](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/177)
- Added a Stop button on the All feeds sidebar row during global refreshes, allowing users to cancel an in-progress refresh, including when only one eligible feed remains. Cancelled feeds do not advance their refresh timestamps, and in-progress fetches are aborted via an AbortSignal. Failed-feed retries and folder/selected/tag/due refreshes remain non-cancellable. [GH Issue #173](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/173)
- Added Shift+click and an All feeds context-menu action to retry failed, non-excluded feeds without advancing the global refresh timestamp. [GH Issue #168](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/168)
- Added static refresh-status timestamps and accessible refresh details for all feeds, folders, and feeds. [GH Issue #167](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/167)
- New installations now default global feed auto-refresh to Off.
- Added automatic and per-feed Windows-1251 decoding for RSS/Atom feeds, including preview and refresh support. New dropdown available in the add/edit feed window > Feed options > Feed Encoding [GH Issue #155](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/155)
- Added a saved-template selector when saving articles to a custom folder, including immediate selection of newly created templates and viewable templates via Article Savings tab. [GH Issue #158](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/158)
- Added a new **Settings > Display > Dashboard** option to choose whether pagination controls appear at the top or bottom of the page, with bottom as the default. [GH Issue #161](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/161)
- Added formula-aware selection in Reader views: rendered LaTeX is visibly highlighted and copies as its retained source while preserving surrounding article text.

### Fixes

- Fixed the dedicated and inline Reader star controls being skipped by keyboard navigation. Both now work as toggle buttons with Enter and Space, announce their starred state to assistive technology, and show a visible focus indicator. [GH Issue #688](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/688)
- Fixed dashboard header Mark all read/unread controls so they update and persist the stored articles in the current filtered view. [GH Issue #185](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/185)
- Removed duplicate close controls from mobile Dashboard and Discover sidebars, retaining Obsidian's standard modal header close button.
- Standardized sidebar and mobile navigation scrolling on native Obsidian scrollbars, removing the retired scrollbar-visibility preference and custom scrollbar styling in order to improve Community Plugin compliance score.
- Fixed OPML imports and Discover Add actions so their feed fetching uses the global sidebar spinner and Stop action, cancels active and queued work, preserves completed results, and ignores late results after cancellation. [GH Issue #179](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/179)
- Fixed dashboard Card and Feed preview settings so cover images and summaries can be controlled independently, cover-only cards retain their image on hover, and disabling cover images avoids dashboard preview-image loading. [GH Issue #175](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/175)
- Fixed sidebar icon visibility settings displaying `[object DocumentFragment]` instead of each icon's name.
- Fixed the All feeds refresh-details popup showing alongside Obsidian's delayed native tooltip. [GH Issue #168](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/168)
- Fixed refresh-detail tooltip and ghost-popup regressions, and prevented global-refresh vault saves from reloading empty article shards. [GH Issue #167](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/167)
- Fixed per-feed auto-refresh intervals so Use global, Off, and custom schedules control runtime refresh timing. Failed attempts now wait their configured interval without changing the last successful update time. [GH Issue #166](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/166)
- Fixed low-resolution fallback hero images being stretched across the Reader by preserving their intrinsic width, centering them, and only scaling them down when needed to fit the available space.
- Fixed article saves failing on Windows when long titles produced filenames that exceeded safe path lengths by truncating generated filenames to 245 characters while preserving the full title in the note content. [GH Issue #157](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/157)
- Fix: Math formulas from Math StackExchange feeds now render in Reader content and dashboard title cards through the Markdown renderer lifecycle path, with a small in-memory cache for reopen performance. Full implementation notes are archived in [math rendering investigation](docs/archive/investigations/2026/math-rendering.md). [GH Issue #162](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/162)
- Fixed WordPress LaTeX image formulas being promoted and stretched as article covers. Their embedded TeX now renders as native, theme-aware math in Reader views and is saved with Obsidian-compatible math delimiters, with the original image retained as a render-failure fallback while later article photos remain eligible as covers and heroes.
- Fix: Allow `vault-shards-v2` as a valid storage mode when importing portable data bundles to resolve the "invalid Storagemode value" error.
- Fix: Dashboard and sidebar views now correctly sync their settings reference from the plugin on every refresh, ensuring feed lists and sidebar folders rebuild correctly after cross-device sync delivers new data.
- Fix: Hitting "enter" after inputing a url in the add feed modal now correctly loads the feed instead of advancing to 'Title' input box.

### Development and compliance

- Established a documented idea-to-release plan lifecycle: pre-issue work uses dated draft names, accepted implementation work receives a permanent GitHub issue-number filename, milestones distinguish Required and Stretch release scope, active plans remain in `docs/plans/`, validated implementations move to the indexed `docs/archive/plans/unreleased/` area, and release cuts group them under `v<version>` with metadata, links, and catalog entries updated during handoff.
- Added a repository-local workflow for GitHub issues and feature requests that accepts a supplied issue summary before fetching its URL, preserves exact issue links in changelog entries, applies risk-based Obsidian audit and validation gates, and consolidates public release notes under `docs/releases/` when a release is prepared.
- Strengthened the Obsidian audit baseline by upgrading `eslint-plugin-obsidianmd` from 0.1.9 to 0.4.1, enabling its recommended production checks, migrating remaining DOM construction to popout-safe owning-window helpers, and adding shared jsdom coverage for those runtime APIs.
- Enforced a zero-`!important` CSS policy with a repository check and regression tests, and aligned contributor instructions, pull-request guidance, compliance documentation, design guidance, and the plugin scorecard with the stricter policy.

## 2.5.0 - July 11, 2026

### Features

- Added a storage migration pop up on plugin update to encourage users to upgrade to the latest storage mode.

### Fixes

- Fixed the dedicated and inline Reader star controls being skipped by keyboard navigation. Both now work as toggle buttons with Enter and Space, announce their starred state to assistive technology, and show a visible focus indicator. [GH Issue #688](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/688)
- Fix: shard local storage address not correctly appearing in edit feed window
- Fix: Scrolling not working on mobile Discover sidebar
- Fix: clicking the tag icon on cards a second time will now close the window instead of re-opening it

### Audit remediations

- Fixed: Unexpected browser feature 'multicolumn' is only partially supported by Obsidian 1.4.5
- Fixed: Unexpected browser feature 'css-scrollbar' is only partially supported by Obsidian 1.4.5
- Fixed: This assertion is unnecessary since it does not change the type of the expression.
- Fixed: This assertion is unnecessary since the receiver accepts the original type of the expression.
- Fixed: Use 'activeDocument' instead of 'document' for popout window compatibility.
- Fixed: Removed all 'as any' type declarations
- Fixed: Removed extraneous !important declarations
- Added: ESLint CI blockers for future commits on the above fixes

## 2.4.1 - July 2, 2026

### Features

Added collapsible headers when viewing feeds in "feed" grouping ([GH Issue #149](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/149))

### Plugin Compliance

- Upon submission of 2.4.0, the plugin was flagged with 455 issues found by automated scans. The [2.4.0 audit remediation plan](docs/archive/investigations/2026/2.4.0-audit/2.4.0-audit-remediation-plan.md) was proposed and implemented. The !important warnings all have comments explaining their usage.
- Upon submission of 2.4.0, the plugin was flagged with 455 issues found by automated scans. The [2.4.0 audit remediation plan](docs/archive/investigations/2026/2.4.0-audit/2.4.0-audit-remediation-plan.md) was proposed and implemented. The !important warnings all have comments explaining their usage.
- Additional CI/commit blockers were added to the repo which will disallow future commits that violate eslint rules in order to remain compliant

## 2.4.0 - July 1, 2026

#### Multi-select sidebar folders

- Added ability to control+click and shift+click select multiple folders in the sidebar. This allows you to filter and view only the articles contained within those folders.

### Fixes

- Fixed the dedicated and inline Reader star controls being skipped by keyboard navigation. Both now work as toggle buttons with Enter and Space, announce their starred state to assistive technology, and show a visible focus indicator. [GH Issue #688](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/688)
- Fixed 'custom' input textbox not being hidden when changing between different timeframes in add/edit feed modal ([GH Issue #147](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/147))
- Fixed feeds not being refreshed after deleting all feeds via feed manager modal
- Fixed a bug where a single slow or unresponsive feed fetch could block the rest of the feeds from refreshing or completing an OPML import

## 2.4.0-beta.3 - June 17, 2026

### Features

#### Auto-tag via Folder

- You may now apply multiple auto-tags to articles based upon the sidebar folder they are stored in. This feature is available in the sidebar via right click -> Auto-tag feeds in folder.. You may also target subfolders and may choose to apply tags to all current articles or only future articles.
- 'Sync folder auto-tags' option adds newly selected folder tags where missing, and remove tag names you deselected from this folder's rule. Other tags (manual tags, per-feed tags, parent folder tags not removed here) are left unchanged.
- Remove all tags — strip every tag from existing articles in the selected scope, including manual tags and tags from other rules.-
- This adds to the already existing "auto-tag by feed source" feature introduced in 2.4.0-beta.2. A full guide on all the tagging options are available: [docs/user/tags-primer.md](docs/user/tags-primer.md)

#### Shard Storage version 2 (v2)

- Added Shard Storage mode v2 to improve sync reliability across devices. This mode introduces a new user-state.json file alongside data.json, which stores per-article state — read/unread, favorited, saved, tags, and play progress. Feed shard files now contain only article content and the GUID used to link back to user-state.json. data.json now stores only plugin settings.
- This separation resolves race conditions that previously caused some sync tools (e.g. Remotely Save, WebDAV-based sync) to overwrite read/star/tag changes when a feed refresh on another device landed at the same time.
- v2 is opt-in: existing users on legacy or v1 storage can migrate via the new "Vault location (v2 — split user state)" option in the Storage settings tab. A confirmation prompt explains the change before migration runs.
- updated [docs/user/storage-vault-shards-guide.md](docs/user/storage-vault-shards-guide.md) to include v2 documentation and comparison of all 3 existing storage modes.

#### Sidebar feed fetch status

- Added a new red (!) icon adjacent to the unread badge which indicates a feed that failed to fetch. Hovering over the icon or right clicking the feed and selecting "View fetch error" will show the reason for the fetch failure. Long-press on mobile/tablet will also open the same right-click context menu.
- Added a new toggle setting in Sidebar tab to enable/disable the feed fetch status icon.

#### Autoproxies

- Added a new Auto setting to the Proxy dropdown in General Settings which cycles through the list of all proxies instead of only being allowed to choose one. This setting is enabled on by default.

#### Auto-refresh

- Added: configurable startup refresh delay (in seconds, default 5). This can be adjusted to reduce processing load upon startup.

### Fixes

- Fixed the dedicated and inline Reader star controls being skipped by keyboard navigation. Both now work as toggle buttons with Enter and Space, announce their starred state to assistive technology, and show a visible focus indicator. [GH Issue #688](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/688)
- Fixed some feeds not properly rendering card previews (e.g. [World History Encyclopedia](https://www.worldhistory.org/rss/))
- Fixed laggy feeds (NPR)
- Fixed preview image not appearing in cards for feeds that don't have an image url provided.
- Fixed cards showing a blank gray card instead of just summary text, due to interpreting pixel tracker as the image.
- Fixed date inside card toolbar misalignment
- Fixed some feeds like TED Talks not properly showing summary text inside cards.
- Fixed mobile sidebar tags issue where tapping checked rows were unable to be unchecked.
- Fixed inline viewer not rendering reader toolbar
- Fixed some sidebar icons not properly rendering
- Fixed 'All Feeds' spinner not spinning on mobile/tablet when refreshing all feeds
- Fixed some broken favicons causing unnecessary internal code loops while trying to resolve

## 2.4.0-beta.2 - June 9, 2026

### New Features

#### Auto Tagging

- Added three ways to auto-tag articles: by feed source, by individual feed, and by folder. Tags can be combined, with folders cascading to descendant feeds.
- **Feed source**: Added to `Settings > Tags > Auto Tagging` - you can now enable multi-tag auto-tagging based on the feed source (for example, apply "RSS" to all RSS feeds, or "YouTube" to all YouTube feeds, or apply your own custom tags).
- **Individual feed**: Added a new "Custom auto-tags" dropdown in the Add/Edit feed window under the existing "Feed options" dropdown:
  - If feed-source auto-tags are enabled for that feed (via Settings), the individual feed tags are applied on top of the feed-source tags.
  - For example, if you have enabled feed-source auto-tags and applied "RSS" to all RSS feeds, and you also apply the individual feed tag "News" to that feed, all articles from that feed will be tagged with both "RSS" and "News".
  - If no feed-source auto-tags are configured, only the individual feed tags apply.

- Within the Edit feed window, the "Feed options" dropdown now shows a section for inherited feed-source auto-tags where applicable.
- **Folder auto-tags**: Right-click any folder in the sidebar and choose **Auto tag feeds in folder...** to assign tags that cascade to all feeds in that folder and its descendants. Tags are stored on the configured folder only; child folders inherit parent tags dynamically. Use **Existing articles** to sync folder auto-tags to stored articles (adds new rule tags and removes deselected rule tags while leaving other tags intact) or remove all tags in scope. See [docs/user/tags-primer.md](docs/user/tags-primer.md) for precedence and examples.

#### Podcast Player

- Added: Setting > Media > Podcast player setting where users can apply a default play speed that automatically applies when the player loads an episode.
- Added: "Autoplay" button in the playlist bar. Enabling it will autoplay episodes when the previous one finishes. Disabling it will only play the current episode and will prevent episodes from automatically playing.

### Fixes

- Fixed the dedicated and inline Reader star controls being skipped by keyboard navigation. Both now work as toggle buttons with Enter and Space, announce their starred state to assistive technology, and show a visible focus indicator. [GH Issue #688](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/688)
- Fixed RSS feed profile favicon size overflow on Android devices where favicons in the sidebar were rendering at massive sizes instead of the intended 16x16px. Added explicit `max-width`, `max-height`, and touch-device CSS constraints for profile image icons (used by Mastodon feeds) to prevent uncontrolled scaling on mobile WebView browsers.
- Fixed a bug within 2.4.0-beta.1 which was writing unnecessary amounts of data to the JSON files causing performance degradation

### Changes

- Added two new settings tabs, 'Storage' and 'Sidebar'. These are refactors of already existing features contained elsewhere in the settings, but moved into their own dedicated tabs to improve the user experience.

## [2.4.0-beta.1] - June 5, 2026

### New Features

- Added Settings > General > Saved article open location option to control where saved articles open. [GH FR #131](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/131)
- Added ',' keybind to mark article read and advance to next article. [GH FR #183](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/138)
- Added Obsidian URI support for one-click feed subscription via `obsidian://rss-dashboard?action=add-feed&url=<encoded-feed-url>`, including parameter validation and unsupported-action notices. [GH FR #126](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/126)
- Added {{image}} to Article Saving template which includes URL to cover image if it exists [GH FR #128](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/128)

### Fixes

- Fixed the dedicated and inline Reader star controls being skipped by keyboard navigation. Both now work as toggle buttons with Enter and Space, announce their starred state to assistive technology, and show a visible focus indicator. [GH Issue #688](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/688)

#### Saving articles to vault not saving article content

- [GH Issue #127](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/127) - appeared to be the same issue on the surface but turned out to be several:
- Certain feeds with malformed xml would corrupt the saved article. Added a new cleaner helper to sanitize the feed xml. [beehiiv.com example](https://rss.beehiiv.com/feeds/40ZQ7CSldT.xml)
- Certain feeds (i.e. Substack) would not save articles or images properly when saving article to vault due to Substack's content:encoded xml schema and our parsing helper not handling it properly.
- Fixed format discrepency between saving article via dashboard card and saving article via reader toolbar (different pathways interally but now both resolve the same way for the user's saved note)

#### Cross-platform sync reliability

- Added a new bootstrap pointer which saves metadata config locally so the app knows where to look upon restart.
- Changed default storage type for fresh plugin installs from Legacy JSON to Shard Storage - still retaining Legacy JSON as an option to ease transition for existing users.
- Resolves [GH Issue #142](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/142) and [GH Issue #140](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/140)
- Added a variable-length sync nonce (\_syncNonce + \_syncPad) to every saveData call, ensuring the file size changes on each write so Obsidian Sync reliably detects and uploads settings changes. When small changes were made that left data.json filesize unaffected, sync became unreliable. This hash appends a random string to the end of data.json between 1-2kb so data.json will always be different on each save.
- Added comprehensive step-by-step instructions for ensuring successful cross-platform sync of RSS Dashboard settings and data to [README.md ## Syncing Across Devices](README.md)

### Community Plugin Audit

- Remediation work on latest Community Plugin Audit (https://community.obsidian.md/plugins/rss-dashboard) - now standing at 72% compliance (up from 46% last version).
- **Dynamic `<script>` element creation**
  - Flagged as a red/critical risk due to 2.3.0's media progress saving feature (specifically Youtube iFrame embeds)
  - Rewrote how the progress is stored that adheres to Obsidian's best practices and Youtube SDK API
  - Added CI/CD ESLint rule to prevent dynamic `<script>` element creation in the future

- Completely eliminated all Node.js/Electron `fs` and `path` usages from the production plugin code
- Completely eliminated all superflous !important declarations; added comments to remaining declarations that pass audit and deemed necessary

## [2.3.0] - May 26, 2026

- Official Release. No additional changes added since 2.3.0-beta.3. See [docs/releases/2.3.0.md](docs/releases/2.3.0.md) for complete release notes.

## [2.3.0-beta.3] - May 19, 2026

### Features

#### New: Keyboard Shortcuts

- Implemented a new comprehensive keyboard shortcuts system to enhance navigation and productivity.
- To quickly access the keyboard shortcuts help file, press `?` (Shift + /) within the app. This will display a list of available shortcuts and their functions.

#### Playback Progress

- Added a new **Settings > Media > Remember Playback Progress** toggle to automatically save and restore podcast and video playback position across reader and plugin restarts.
- Additional information can be found within the ## Media Playback Progress Tracking section of [docs/SECURITY.md](docs/SECURITY.md) guide and assures users that all data is stored locally and no telemetry is collected .

#### Twitter/X/Nitter default folder

- Added Settings > Media > Twitter/X/Nitter default folder to specify a default folder for Twitter/X/Nitter feeds. This folder is auto-detected and suggested after user adds a Twitter/X/Nitter feed.

### Fixes

- Fixed the dedicated and inline Reader star controls being skipped by keyboard navigation. Both now work as toggle buttons with Enter and Space, announce their starred state to assistive technology, and show a visible focus indicator. [GH Issue #688](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/688)
- Fixed Reader view article bodies disappearing for rich feed HTML on affected feeds such as Ars Technica and Substack.
- Fixed URLs ending in x mistakenly interpreting as x/nitter feeds [GH Issue #121 submitted by Wiloti](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/121)

## [2.3.0-beta.2] - May 15, 2026

### Features

- Added configurable metadata `data.json` location with dedicated migration controls and backup/import-export support. See: [docs/user/storage-vault-shards-guide.md](docs/user/storage-vault-shards-guide.md).
- Fixed Bloomberg-style video feed items being misclassified as restricted articles by improving media type detection (including image-first `media:content` handling and conservative video-route fallback), and added regression coverage for parser, media classification, reader surfaces, and save flow to prevent false paywall notices/banners.
- Added paywall/restricted-content detection so the Reader shows a banner when only excerpted content is available.
- Added automatic `Video` tagging for detected non-YouTube video items, plus a new **Settings > Media > Auto-tag videos** toggle (enabled by default). Existing users are migrated/backfilled safely.
- Added long-press support on folders in sidebar for mobile devices that performs the same right-click functionality as desktop. Resolves [GH Issue #113](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/113)
- Added new status section in edit feed modal to show location of feed ID, feed storage type (shard or legacy), and a copy button to quickly copy the local location.
- Added "URL" as a Rule target alongside title, summary, and content which allows filters based upon URL address (i.e. 'shorts' for YouTube Shorts) [GH PR #116 submitted by Caleb68864](https://github.com/amatya-aditya/obsidian-rss-dashboard/pull/116)
- Added new Display setting to change from Relative timestamps (Today, 1 day ago, 1 week ago etc) to Absolute timestamps (e.g. May 15, 2026) [GH Issue #115 submitted by Thehone1](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/115)

### Fixes

- Fixed the dedicated and inline Reader star controls being skipped by keyboard navigation. Both now work as toggle buttons with Enter and Space, announce their starred state to assistive technology, and show a visible focus indicator. [GH Issue #688](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/688)
- Fixed bug where reverting from 'shard' storage back to 'legacy' caused all articles to become marked as past auto-deletion date.
- Fixed YouTube feed articles duplicating in shard storage when the same video was stored under different GUID forms (`yt:video:VIDEO_ID`, `watch?v=VIDEO_ID`, `/shorts/VIDEO_ID`). All three forms now normalize to a single canonical key so duplicates are prevented on refresh and existing duplicate pairs are auto-cleaned on load.

### Development

- **Compliance Audit: 45% → 100% Complete** ✅
  - Completed all items on the Obsidian Community Plugin audit scorecard.
  - Resolved all 37 "Disabling '@typescript-eslint/no-explicit-any'" occurrences by adding descriptive audit guardrail comments throughout the codebase.
  - Eliminated all unsafe `innerHTML` assignments in production rendering paths (replaced with `sanitizeAndAppendHtml`).
  - Migrated all global DOM API references to Obsidian's scoped `activeWindow` and `activeDocument` contexts (100+ occurrences) for popout window compatibility.
  - Replaced third-party `builtin-modules` dependency with native `module.builtinModules`.
  - Removed all deprecated Clipboard API fallbacks.
  - Final validation: ESLint clean (0 errors, 0 warnings), 130/130 test files passing (1180 tests).
  - See: [docs/development/plugin-scorecard.md](docs/development/plugin-scorecard.md)

- Relaxed eslint.config.mjs to now include testing files.
- Completed full burn-down of test-file ESLint backlog (2686 errors → 0 errors across 130 test files).
- Resolved all type-safety debt in test suite with boundary-cast pattern and strict interface definitions.
- Aligned `Notice` stub behavior with modern Obsidian API to resolve 21 unit test regressions.
- Added a new `Compliance Declarations (Audit Guardrails)` policy section to `CONTRIBUTING.md` with required pre-PR compliance checks.
- Added a new `Compliance Declarations (Audit Guardrails)` policy section to `CONTRIBUTING.md` with required pre-PR compliance checks.
- Added `docs/development/compliance-patterns.md` as the canonical implementation reference for audit-sensitive patterns (safe HTML rendering, boundary typing, popout-safe APIs, and DOM helper conventions).
- Added root `.instructions.md` and linked policy references in README/development docs/scorecard so AI-assisted and human contributions follow the same compliance guardrails.
- See: [docs/archive/investigations/2026/test-lint-backlog-tracker.md](docs/archive/investigations/2026/test-lint-backlog-tracker.md) for detailed test-file lint debt burn-down progress (54 passes, 2686 → 0 errors).

## [2.3.0-beta.1] - May 11, 2026

- New **Vault Shards storage mode**: Store article history in separate per-feed files instead of one large data.json file, with easy migration between modes.
- Enhanced storage controls: Manage storage mode, repair shards, and import/export data directly from General settings.
- Added a user-facing setup and FAQ guide for Vault Shards storage: [docs/user/storage-vault-shards-guide.md](docs/user/storage-vault-shards-guide.md).

## [2.2.0] - May 9, 2026

### Fixes (Patch)

- Dashboard article-state handling is now consistent across reader navigation, filter messaging, and per-feed retention updates: selected cards stay anchored below the sticky header after split/sidebar reader opens or layout changes; empty states now explain when articles are hidden by view filters, unread/read special views, age thresholds, or retention windows instead of falling back to a generic “No articles found”; and per-feed auto-delete duration changes now refresh and re-apply retention deterministically when toggled off/on or tightened, preventing old items from lingering or reappearing incorrectly.

### Features

- **"Add All" Button added to Discover page**
  - Added a new "Add All" button to the Discover page header. This button adds all feeds from the current page to the user's feed list.

- **Sort feeds by unread count**
  - Added a new option to the 'Sort' icon which organizes feeds by unread count.
  - Two options: High to Low / Low to High

- Added new "inline" reader view option to the general settings which opens the article in the same tab as the dashboard. (GH[#100](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/100))
- Added a new "external browser" reader view location option in General settings so article and media opens can bypass the in-app reader and launch in the system browser. (GH[#89](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/89))
- **Flexible Date Formatting for Templates** (GH[#102](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/102)):
  - Added support for custom date formats in article templates using Moment.js.
  - New variables: `{{dateShort}}` (renders as `YYYY-MM-DD`) and parameterized `{{date:FORMAT}}` (e.g., `{{date:YYYY/MM/DD HH:mm}}`).
  - Improved settings UI for Article Saving with a readable, row-by-row guide of all available template variables.
  - Full backward compatibility for `{{date}}`, `{{isoDate}}`, and `{{isoDateTime}}`.

### Fixes

- Fixed the dedicated and inline Reader star controls being skipped by keyboard navigation. Both now work as toggle buttons with Enter and Space, announce their starred state to assistive technology, and show a visible focus indicator. [GH Issue #688](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/688)
- Fixed badge color settings not syncing between color picker and hex input controls. Color picker now updates hex input immediately, and hex input now updates color picker after validation.
- Fixed a bug where the Obsidian tab title was not properly updating when switching between feeds.
- Per-feed Add/Edit Feed options now support a separate Auto-refresh "Off" override in addition to "Use global setting", and the explicit Off state is preserved when adding or importing feeds.
- Multi-feed refreshes now run through a bounded worker pool of 4 with a 15s per-feed timeout, keep runtime-only refresh state per URL, merge refreshed feeds back into settings during the run, and finish with one save plus a final dashboard refresh. Single-feed refresh stays on the lightweight direct path. (Old behavior: all feeds were being refreshed individually with no indication of progress or completion)
- Fixed Reader View Location So It Controls Article Opening into sidebars (GH[#100](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/100))
- Fixed Discover and Smallweb views incorrectly opening in the sidebar when Dashboard view location was set to a sidebar option; they now always open as a new tab in the main content area.
- Adding a feed as "Favorite" now also applies the "Favorite" tag and is removed when un-favorited.
- Fixed reader tag pills so tag colors now render correctly in Reader view instead of showing plain text with no colored background.
- Fixed tag color edits so Reader view now refreshes its open tag DOM immediately after popover/settings color changes, matching the existing dashboard tag refresh behavior without needing to reopen the article.
- Fixed podcast feeds that only expose channel-level artwork so shared feed artwork now appears correctly in podcast episodes and the player instead of being dropped during parsing/refresh.
- Fixed the Manage Feeds workflow so the modal now closes after the user initiates an OPML import instead of remaining open behind the import flow.
- Saved articles now persist across vault reloads (PR#106)
- Saved articles no longer truncate title names

### Improvements

- Optimized the feed refresh process to reduce unnecessary network requests.
- Added a per-feed "Exclude from refresh" option in Add/Edit Feed so selected feeds can be skipped by auto-refresh and bulk refresh actions while still allowing direct manual refresh.

## [2.2.0-beta.10] - April 2, 2026

### New Features

- **Sidebar Toolbar Divider**:
  - Decoupled the vertical divider from the discover icon - now a standalone, configurable element.
  - Added "Divider" to the icon visibility settings in Display tab.
  - The divider can now be enabled/disabled and reordered among other icons via drag-and-drop.
  - Default position is between Discover and Add Feed icons.

- **Smart Auto-Refresh on Vault Open**:
  - Feeds now automatically refresh when opening the vault if the configured refresh interval has elapsed since the last refresh.
  - **Before:** The refresh timer reset to zero each time Obsidian closed. Users had to manually refresh or wait for the interval to pass after reopening the vault.
  - **After:** The plugin now tracks the last refresh timestamp in settings. On vault open, it checks if enough time has passed and refreshes immediately if needed.
  - Manual refreshes (sidebar icon, right-click menu, header button) also update the timestamp.
  - Respects all existing refresh interval settings (5 min to 24 hours).

- **Auto Refresh: Off Option added**
  - Added a new "Off" option to the refresh interval dropdown in General > Global Feeds > Refresh Interval. Resolves GH Issue #92

- **Mark Page Read button added**
  - Appears at the bottom of the article list
  - Marks only the articles from the current page as read, but leaves remaining articles in the feed untouched.

### Fixes

- Fixed the dedicated and inline Reader star controls being skipped by keyboard navigation. Both now work as toggle buttons with Enter and Space, announce their starred state to assistive technology, and show a visible focus indicator. [GH Issue #688](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/688)
- Android bug causing list and card views to regress after every open
- New feeds now reliably preserve the current global max item default when added, instead of inheriting a lower retained-item limit if parser output omits the per-feed override.
- Chevron clicks in sidebar now only toggle collapse - GH[#91](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/91)
- Auto-deleted items no longer reappearing as unread upon refresh (PR#87 submitted by emiraga)
- Fixed fresh-install startup auto-refresh from showing a “Refreshing 0 feeds” toast or failing before the feed parser initializes.

### Development

- **Testing Baseline for 2.2.0**:
  - Established the first durable repo-wide automated test baseline for the plugin.
  - The pre-testing reference point was `2.1.9`, which effectively shipped without a meaningful unit test suite beyond minimal Vitest scaffolding.
  - The repo now has **110 passing test files** and **820 passing tests**.
  - Global coverage baseline is now **51.72% statements**, **41.04% branches**, **46.12% functions**, and **52.73% lines**.
  - Added broad unit and integration-style coverage across core services, views, components, settings flows, modals, and plugin lifecycle behavior.
  - Added and expanded shared test infrastructure including Obsidian API stubs, JSDOM polyfills, and purpose-built harnesses for complex UI/service surfaces.
  - Coverage thresholds are now actively enforced in `vitest.config.mjs` at **lines 40 / branches 33 / functions 34** to prevent regression.
  - Added contributor-facing testing documentation and archived the phase-by-phase handoff artifacts used during the coverage push.

---

## [2.2.0-beta.9] - March 27, 2026

### New Features

- **Sidebar Horizontal Scrolling**:
  - Added support for horizontal scrolling in the sidebar header toolbar via the mouse scrollwheel.
  - Added click-and-drag horizontal scrolling for desktop and mobile touch devices.
  - Added "grabbing" cursor feedback and touch-drag optimization to prevent accidental icon clicks while scrolling.

- **XML support**: Import OPML window now allows XML filenames in addition to OPML filenames.
- **Feed View**:
  - Added a new "Feed" view mode for a social-media-style, single-column layout.
  - Features hero images, clamped text summaries, and integrated action toolbars.
  - Added a 3-button view toggle (List, Card, Feed) to the hamburger menu using the accessible `clickable-icon` pattern.
  - Added "Feed" view as a preference in General settings.
  - Improved Feed View image quality by prioritizing high-resolution images and implementing a "hero blur" background layout to handle varying aspect ratios gracefully.
  - Refactored the hamburger menu view toggle from individual buttons into a single consolidated dropdown menu with dynamic icons and enhanced theme compatibility for both dark and light modes.

- **Auto-backup**: Added auto-backup for data.json, OPML, and userdata on plugin unload. By default, OPML and userdata are backed up to the plugin's data directory. These can be changed in the import/export settings.

### Fixes

- Fixed the dedicated and inline Reader star controls being skipped by keyboard navigation. Both now work as toggle buttons with Enter and Space, announce their starred state to assistive technology, and show a visible focus indicator. [GH Issue #688](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/688)
- **Pagination**: Fixed a bug where the Dashboard would bypass pagination limits and display all articles when toggling view filters or switching to the "Unread" sidebar view.
- **Scroll Restoration**: Fixed a bug where the Dashboard would reset to the top when opening the Reader panel or resizing the window; implemented a focus-locking mechanism to keep the selected article in view.
- **Auto-delete bug**: Fixed a bug where imported feeds were not respecting the global default auto-delete duration.

### Development

- **Refactor article-list.ts**: Refactored article-list.ts monolith - extracted the filter menu and hamburger menu into separate components.

## [2.2.0-beta.8] - March 24, 2026

- **IMPORTANT**: Earlier limited releases intended for users experiencing specific issues were tagged as 2.3.0-alpha.1, 2.3.0-alpha.2, and 2.3.0-alpha.3. These were incorrectly versioned. They have been retroactively designated as 2.2.0-beta.5, 2.2.0-beta.6, and 2.2.0-beta.7 in our internal documentation. The original GitHub release tags have been left intact to avoid breaking any shared links. Development continues from 2.2.0-beta.8 forward.

### New Features

- **Customizable sidebar ordering (drag-and-drop)**:
  - Drag feeds to reorder within a folder (or move + insert between feeds).
  - Drag folders to reorder, and drag onto another folder to nest/un-nest (supports hierarchical organization).
  - Any manual reorder automatically switches the sidebar sort mode to a new **Custom** row to preserve your ordering.

- **Customizable sidebar toolbar icons**:
  - New setting: `Settings > Display > Icon visibility`.
  - Drag-and-drop or up/down buttons (mobile friendly).
  - Hide/show individual icons.
  - Hide/show entire toolbar.
  - New sidebar toolbar "settings" button (opens RSS-Dashboard settings).

- **Sidebar Tag Filtering**:
  - Revamped **Tags** section in the sidebar for easy management and improved filtering logic: **AND** (match all), **OR** (match any), and **NOT** (match none).
  - Inline **Add Tag** row with color picker integrated directly into the sidebar.

- **Podcast Player Sleep Timer**: Added a sleep timer to the podcast player to automatically stop playback after a specified duration (5, 10, 15, 30, 45, 60, 90, or 120 minutes) (GitHub issue #75).
- **Podcast "Open in Browser" improvements**:
  - Fixed the toolbar button, which was previously non-functioning.
  - The button now attempts to resolve the podcast’s website URL from feed metadata, falling back to the podcast’s RSS feed URL if no website URL is found.
  - The dropdown now includes URLs found in the "Episode details" section of the podcast page, plus a link to the direct audio file.

- **Pocket Casts Support**: Added support for importing podcasts directly from Pocket Casts URLs (e.g., `https://pocketcasts.com/podcast/...`).
- **Robust Podcast Resolution**:
  - Implemented a multi-proxy fallback system (AllOrigins, CodeTabs) to handle network timeouts and CORS restrictions when resolving podcast feeds.
  - Added a "Semantic Discovery" fallback using the **iTunes Search API** to resolve feeds when Pocket Casts hides the RSS link from their web player source.
  - Added flexible metadata scraping to handle varied HTML attribute ordering in modern web layouts.

- **Proactive Proxy Validation**: The Add Feed and Edit Feed modals now check whether the CORS proxy is enabled before attempting to resolve Pocket Casts URLs, providing a clear warning and guidance if it’s disabled.
- **OPML Import Menu Overhaul**: The OPML import menu has been completely overhauled to improve reliability and user experience.
- **View Filter Setting Improvements**:
  - All applied view filters now persist across navigation (state is saved and restored on reopen/restart).
  - All applied view filters now explicitly state which ones are currently applied in the dashboard header.
  - Updated `Settings > Display > Startup filters` to mirror the dashboard filter UI, allowing multiple viewing filters to be applied at startup.

### Fixed

- **Reader tags menu**: Reader toolbar now uses the same tag management portal UI as dashboard cards (edit/delete/add tags, mobile sheet support).
- **Reader save button**: The save button icon in the reader now appropriately turns purple when saved and changes its tooltip to "Click to open saved article". Clicking it in this state will directly open the saved markdown file in your vault, mirroring the dashboard functionality. Also updated the "custom folder location" option to suggest folders based on your vault structure, with proper text validation that adheres to Obsidian’s folder naming conventions.
- **Reader Nitter rendering**: Improved X/Twitter (Nitter) feed items in Reader view with a compact author/handle/date title, a single formatted tweet body (no "Feed description" callout), and a compact stats icon row when present. Article titles no longer show the entire tweet and instead show the author, handle, and date.
- **Obsidian Properties UI compatibility**: Fixed a critical issue where enabling the plugin could cause vault-wide Properties "type mismatch" error indicators due to unscoped global CSS overrides.
- **Settings migration (Filters → Rules)**: The global `filters` setting has been renamed to `rules` to avoid confusion with viewing filters. The new implementation is backwards compatible with existing beta users’ settings via a one-time migration.
- **Article dedupe bug** Fixed duplicate articles for feeds (e.g. BBC) where item GUIDs can change between refreshes via numeric URL fragments (`#0`, `#1`, ...); existing stored duplicates are auto-deduped on load.
- **Pagination**: Fixed pagination controls not updating when switching between views. Added new 'All' option to page size dropdowns. Adjusting the pagination at the bottom of the page now sychronizes with the pagination controls in settings (General > Results shown per page).

### Development

- **Developer Documentation**: Added a new "Advanced Podcast Platform Resolution" section to the developer docs describing proxy rotation and semantic search patterns.
- **CSS Guardrail**: Added `npm run check:css-scope` (runs during `npm run build`) to prevent unscoped CSS rules from targeting Obsidian core selectors (e.g., `.clickable-icon`, `.suggestion-container`, `.hidden`).
- **Settings Architecture Refactor**:
  - Refactored the monolithic settings tab into a modular architecture for maintainability and performance.
  - Split settings rendering into 9 dedicated tab renderer modules.
  - Centralized shared settings modal classes.
  - Isolated pure tab-name helpers to enable zero-dependency unit testing.
  - Used TDD-driven logic for color normalization, icon reordering, and preset detection.
  - Added many new unit tests covering settings-related logic.
  - Reduced the main settings tab orchestrator to ~119 lines.

- **Feed manager refactor**:
  - Reorganized the feed manager modal code to be more modular and maintainable (kept backwards compatibility for now; planned for deprecation in the next major release).
  - UI: standardized “supported formats” badges using Lucide icons.
  - Folder handling: improved folder-path collection and removed duplicate folder traversal across folder pickers and the sidebar.
  - Fix: corrected nested folder deletion behavior.
  - Tests: expanded unit coverage across feed manager behavior, sidebar “Add Feed” opening, folder-path utilities, preview loading, and nested folder removal.

- **ReaderView Refactor**: Extracted the reader format settings portal into a helper, added ReaderView cleanup on close, and added unit coverage.

## [2.3.0-alpha.3 / 2.2.0-beta.7] - March 18, 2026

### New Features

- **Sidebar Feed Filtering** (github issue #74): Added a new setting "Hide empty feeds/no unread articles" to automatically hide feeds with zero articles or only read articles from the sidebar.
- **Standardized Icon Rendering**:
  - Refactored all interactive icons to use the Obsidian-recommended `clickable-icon` pattern.
  - Replaced standard HTML `<button>` elements with accessible `div` structures for better cross-platform (Android) compatibility.
  - Added full keyboard support (Enter/Space) to all interactive icons.
  - Centralized icon sizing via the `--icon-size` CSS variable.

- **Reader Settings Refactor**:
  - Touch sliders not ideal for mobile devices due to base Obsidian touch behavior, replaced with dropdowns to ensure consistent behavior across platforms.
    - Replaced "Words per row" slider with a percentage-based "Paragraph width" dropdown (25%, 50%, 75%, 100%).
    - Replaced "Font size" slider with a discrete dropdown (80% to 200%).
    - Replaced "Line height" slider with a discrete dropdown (100% to 200%).
  - Added 2px horizontal padding for 100% paragraph width to improve readability.

### Fixed

- **YouTube Feed Discovery** (github issue #77): Fixed an issue where adding certain YouTube channels would return the wrong RSS feed by prioritizing metadata tags (`rel="canonical"` and `itemprop="channelId"`) over generic page content.
- **Android/iOS Rendering**: Fixed multiple instances where icons failed to render or appeared broken on mobile devices.
- **iOS Feed Content**:
  - Fixed an issue where Substack and Psychology Today articles appeared empty on iPhone by implementing robust XML namespace extraction using `getElementsByTagNameNS` instead of `querySelector`.
  - Fixed full article content fetching (via Readability) failing on iOS for sites with strict WAFs (like Psychology Today) by introducing a tiered fetch mechanism with a configurable CORS Proxy fallback. You can now enable and configure a CORS proxy in the settings (see reference `docs/bugs/ios-full-article-fetch-failure.md`).
- **Reader Rendering** (discord issue): Improved article display logic to ensure content is always rendered as the primary body, even if it matches the feed description.
- **ESLint/Build Integrity**:
  - Cleaned up multiple ESLint & TypeScript compilation errors in `ReaderView`.
  - Implemented strictly-typed Obsidian app and plugin interfaces for safer API access.
  - Standardized `HighlightService` and `robustFetch` usage to match modern patterns.
- **Feed and Folder Validation** (github issue #67):
  - Added strict validation for forbidden characters (`[ ] # ^ | / \ : * " < > ?`) and leading dots in feed titles and folder names.
  - Integrated validation into Add Feed, Edit Feed, and Folder Rename modals to prevent data corruption and filesystem issues.
  - Improved `sanitizeName` logic to provide better defaults during automated imports (e.g., OPML).

### Development

- **Testing**: Added unit tests for namespaced XML extraction and reader logic in `test_files/unit/ios-namespace-fix.test.ts`.
- **Build Logging**: Added explicit confirmation messages to `esbuild.config.mjs` to verify successful JS and CSS bundling.
- **Removed**
  - **YouTube Short Detection**: removed feature introduced in 2.3.0-alpha.1 due to inconsistent tagging. Added a comprehensive [bug report](docs/archive/investigations/2026/youtube-shorts-tagging-failure.md) for future reference.
  - **YouTube Short Detection**: removed feature introduced in 2.3.0-alpha.1 due to inconsistent tagging. Added a comprehensive [bug report](docs/archive/investigations/2026/youtube-shorts-tagging-failure.md) for future reference.

---

## [2.3.0-alpha.2 / 2.2.0-beta.6] - March 16, 2026

### New Features

- **Podcast Player Improvements**:
  - **UI** - Refreshed in-app podcast player layout and controls.
  - **Episode Details**: Added a collapsible "Episode details" section under the seek bar showing episode metadata and sanitized show notes (from parsed feed content).
  - **Podcast Tags**: Show episode tags in the player and in playlist rows (with overflow handling).
- **Export Settings**: Added copy-to-clipboard actions for Settings exports (data.json, usersettings.json, OPML)
- **Global Feed Settings**: Added a global feed settings in General tab to set default values for new feeds

### Fixed

- Fixed some feeds losing older history (often collapsing to ~25 items) after refresh; refresh now preserves previously cached items outside the server “latest N” window and applies per-feed retention deterministically.
- Per-feed options now always show when adding a new feed (collapsed by default, follows default global feed settings)
- Podcast player now keeps play/pause button state in sync during autoplay
- Sorting/shuffling the podcast playlist no longer interrupts playback
- Switching episodes via the playlist no longer auto-plays unexpectedly
- Article title in reader now hidden on mobile view
- Reader settings sheet now notch-safe on iPhone, with improved touch layout, slider sizing, and a bottom “Done” CTA
- Card/List view: Article titles no longer reserve an empty second line for short titles; titles now clamp to 2 lines with truncation.

---

## [2.3.0-alpha.1 / 2.2.0-beta.5] - March 13, 2026

### New Features

- Added automatic YouTube Shorts detection and tagging from feed XML
- Added a media setting to enable or disable YouTube Shorts detection
- **Tag Management**: Recreated and enhanced tag editing functionality across Sidebar, Article List, and Reader View, allowing direct modification of tag names and colors.
- **X/Twitter to Nitter**: Added automatic redirection of X/Twitter feeds to Nitter RSS feeds.
- New reader settings menu for adjusting font and paragraph settings

### Improvements

- **Tagging UX**: Expanded clickable area for tags in dropdowns; clicking the label text now toggles the tag checkbox.
- **Feed Validation**:
  - Allow adding valid feeds that currently have no items.
  - Display a warning for valid but empty feeds in Add and Edit feed modals.
  - Prevent Add Feed modal from closing if background validation fails.

### Development

- Added CONTIRUBTING.MD to root directory for contribution guidelines

### Improved

- Standardized YouTube embed generation through a shared media-service helper
- Routed embedded playback through Privacy Enhanced Mode using `youtube-nocookie.com`
- Added a visible `Watch on YouTube` handoff from the in-app player
- Documented YouTube embed behavior and legal links in the README

### Fixed

- Fixed YouTube embed Error 153 by setting iframe `referrerpolicy="strict-origin-when-cross-origin"`
- Removed unsupported YouTube quality override URL rewriting from the player
- Enforced a minimum 200x200 YouTube player surface to better match RMF requirements
- Added regression tests for YouTube embed URL generation and feed video-id normalization
- Fixed Substack inline reader images not loading by stripping broken `srcset` / `<picture><source>` entries and falling back to a hero cover image when inline images fail
- Removed Substack image expand/view controls that rendered as blank bordered buttons in the reader

---

## [2.2.0-beta.4] - March 8, 2026

### Changed

- Reverted persistence from SQLite back to JSON for release stability
- Added scoped sidebar search while keeping folder feeds visible in search results

---

## [2.2.0-beta.3] - March 7, 2026

### Fixed

- Inlined the WASM binary into the bundle for BRAT compatibility
- Preserved sidebar search state across reloads
- Improved Kagi feed description rendering in the reader and sidebar

---

## [2.2.0-beta.2] - March 6, 2026

### Changed

- Migrated plugin data persistence from JSON files to SQLite
- Marked `2.2.x` beta tags as prereleases in CI

---

## [2.2.0-beta.1] - March 5, 2026

> Large feature release built on top of 2.1.9, focused on content filtering, word highlighting, Discover workflow improvements, mobile/tablet UX, and feed management quality-of-life updates.

---

### New Features

#### Keyword & Phrase Filtering

- Global and per-feed filter rule sets, configurable via the Add & Edit Feed modals
- Include/exclude rules with exact or partial matching
- Selectable rule targets: title, summary, or content
- Rule logic: AND or OR per rule set
- Per-feed "Override global rules" support
- Dashboard-level "Bypass Keyword Rules" toggle
- Clear-search button and filter status area with optional match statistics

#### Word Highlighting

- Highlight custom words or phrases in article titles, summaries, and reader content
- Per-word custom colors; new entries start with a default highlight color
- Per-word whole-word matching (exact or partial)
- Case sensitivity option per highlight word
- Location control: titles in list/card view, summaries in card view, content in reader view
- Quick "Show Highlights" toggle in the Filters menu

#### Dashboard & Navigation Controls

- Cards-per-row selector in the hamburger menu and Display settings
- Custom card spacing slider in the hamburger menu and Display settings
- Mark All Unread button added alongside Mark All Read in the hamburger menu
- Article search on the dashboard page
- Resizable left and right sidebars

#### Sidebar Customization

- Configurable row spacing and indentation via settings
- Adjustable left and right sidebar padding
- Option to show or hide the sidebar scrollbar
- Customizable unread badges for All Feeds, Folder rows, and Feed rows with per-badge visibility toggles and custom colors

#### Discover & Feed Management

- Kagi Smallweb integration (50 most recently updated independent feeds, refreshed every 5 hours)
- Feed filtering in Discover: All / Followed / Unfollowed
- Folder picker popup for Discover and Smallweb follow actions
- Follow-status indicators and streamlined follow actions throughout Discover
- Apple Podcasts URL support
- Smarter auto-folder assignment for podcasts, RSS feeds, and YouTube/video feeds
- Modern OPML import modal with validation, preview, and update/overwrite modes
- Option to delete a folder or delete all feeds from the OPML import flow

#### Settings

- New **Highlights** settings tab
- New **Rules** settings tab
- Updated **Display** settings tab with new sidebar row controls and list/card toolbar options

---

### Improvements

- Consolidated RSS, Podcast, and YouTube add-feed workflows into a more streamlined unified flow
- Redesigned Add/Edit Feed modal with clearer actions, better icon and button alignment, and improved mobile usability
- Simplified Discover controls removed redundant menus, tightened button and filter layout, improved category tree hierarchy and sorting
- Sidebar button and navigation layout reworked for cleaner behavior across desktop, tablet, and mobile
- Improved list and card readability: stabilized row heights, prevented title squishing, normalized feed label truncation
- Dashboard spacing changes no longer force disruptive re-renders
- Light-mode color toggles remain readable after theme changes
- Unified action toolbar in Reader view with configurable mobile toolbar mode options
- Improved responsive drawer and modal spacing for more consistent behavior with Obsidian on mobile
- Cleaner settings layouts for badge and status controls with better mobile/tablet organization

---

### Bug Fixes

- Fixed feed filter edits not refreshing dashboard content immediately
- Fixed intermittent filter menu closures caused by stale outside-click listeners
- Fixed unread/read state updates so articles are correctly removed and reinserted when filters are active
- Fixed scroll-jump issues position is now preserved when filtering articles or changing follow state in Discover
- Fixed multiple mobile/tablet sidebar issues including missing hamburger/toolbar icons and incorrect header inset behavior on iOS and Android
- Fixed an iOS rendering issue where the article scroll layer could cover the filter status bar
- Fixed OPML workflows: resolved iOS export failures and duplication, and ensured imported feeds refresh correctly in the sidebar
- Fixed mobile tag management issues including keyboard overlap, missing delete actions, and incorrect settings redirects
- Fixed Discover category indentation, badge alignment, and sorting consistency
- Fixed resizable sidebar handle lifecycle and render timing regressions
- Fixed sidebar and Discover edge cases: broken resize-handle behavior, stale folder cache after import, and filter visibility mismatches
- Fixed mobile/tablet issues across manage-feeds modal access, hamburger visibility, and close-button alignment
- Fixed multiple build, lint, and type issues affecting release stability

---

## [2.1.9] - 2026-02-01

- Upstream base release from the original author.
