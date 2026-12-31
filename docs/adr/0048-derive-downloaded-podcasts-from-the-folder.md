# ADR 0048: Derive the Downloaded Podcasts Table from the Folder

## Status

accepted

Superseded only for non-audio endpoint paths by [ADR 0051](0051-mime-aware-podcast-download-paths.md). Other inventory decisions remain in force.

## Date

2026-12-09

## Context and problem

[#1911](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1911) (PR [#1923](https://github.com/amatya-aditya/obsidian-rss-dashboard/pull/1923)) let a listener download one podcast episode into a vault folder and delete it again. Issue [#1912](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1912) asks for the companion surface: a table in Media settings where a listener reviews and deletes the audio files that are actually on this device. Its acceptance criteria rule out a Relink button, a Rescan button, and scanning the rest of the vault, and require the listing to be local to this device.

The plugin has no record of what it downloaded. Download state is derived per known episode: the service computes the path an episode _would_ occupy and asks the vault whether that file exists. Nothing enumerates the folder, and nothing links a file back to an episode.

Three properties of the on-disk scheme make a folder listing harder than it looks:

- A download path is `<configured folder>/<feed title>/<title>[ - YYYY-MM-DD]-<hash>.<extension>`. The title is sanitized and truncated to 120 characters, and no guid or feed URL is stored in the file or beside it.
- The `<hash>` is a deterministic suffix of `guid || link`, so the same episode always resolves to the same path — but it identifies an episode only if you already hold the episode.
- The feed directory name is the feed title _at download time_, so a renamed feed leaves the old name behind on disk.

A listing therefore has to answer two questions the folder cannot answer on its own: what to call a row, and what a row _is_. The options were to invent a persisted record of downloads, or to treat the folder as the single source of truth and accept that some rows are known only by their filename.

## User stories

1. As a listener, I want to see which podcast episodes already occupy space in my vault, so that I can decide what to delete without opening each show.
2. As a listener, I want a row's Delete to be reversible until I close Obsidian, so that a misclick never costs a re-download of a large file.
3. As a listener, I want the table to show the folder I actually configured, so that I am never shown files the plugin no longer manages or files from another folder.

## Decision

The Downloaded podcasts list is derived from the podcast audio folder on every render. There is no persisted download manifest, no relink action, and no rescan button.

**Enumeration.** Scan the configured [[Podcast audio folder]] through the vault index — `vault.getFiles()`, the same view of the folder every other podcast surface uses — rather than through the file adapter. This keeps the table, the episode controls, and the player telling one story about what a downloaded episode is. Keep files whose extension is in one shared audio-extension list — the extensions the downloader can write (`mp3`, `m4a`, `aac`, `ogg`, `opus`, `flac`, `wav`, and its `.audio` fallback) plus common podcast containers (`m4b`, `oga`, `weba`). Anything else is ignored; no MIME probing, because a vault file's type is not reliably available.

**Grouping.** Group by the first path segment below the configured folder, labelled exactly as the directory is named on disk — the [[Feed directory]], not the feed's current title. Audio sitting directly in the configured folder is grouped last, under a group named for the folder's own name, rather than dropped.

**Row identity.** Match each file's path against the deterministic path of every podcast episode the vault knows about, built once per render. A matched row shows the episode's canonical title and keeps its episode identity; an unmatched row shows its filename with a download's ` - YYYY-MM-DD-<hash>` suffix stripped, and otherwise keeps the name it has. A bare `-<hash>` tail is deliberately not stripped: it is indistinguishable from the last word of a name the listener chose (`interview-transcript`), and a wrong title is worse than an untidy one — it can even make two rows' accessible names identical. A file the plugin never wrote is listed and deleted like any other: the table describes the folder, not the plugin's history.

**Order and content.** Feed directories are alphabetical; episodes are newest first by their publication day — the date in the filename, or the matched episode's own date — and undated rows follow by name. A row leads with the short day (`Nov 29 — Title`) when that day is known and shows the bare title when it is not; no placeholder date is invented. Each group row carries its name, episode count and total size.

**Shape.** The listing is a grouped row list, built the way the starred-import preview is: one flat grid row per file, a bold group row with the feed directory and its count, a hairline separator between rows, and that group's own collapse control. Five rows show per feed and one control reveals the rest, so a folder of many shows does not push the rest of the Media tab off screen. This trades the formal table semantics an earlier draft used — a caption, column headers, `scope`d header cells — for the density and one-control-per-row feel of the list users already meet in the import preview. Structure is carried instead by a labelled region per show, a native checkbox with an accessible name per row, and labelled buttons: nothing is announced as a table that is not one.

**Deletion.** Every row offers Delete, which moves the file into the same pending-deletion set the episode controls use, keyed by path, and offers Undo while the set holds it. The set is device-local storage as well as memory. Obsidian can tear a vault window down before an async trash finishes — measured in the fixture vault: the queued file survived the window closing and nothing reached the trash — so the queue is read back on the next load and finished then, and a file the trash refuses stays queued for one more attempt. Closing is still when the trash behaviour configured in Obsidian moves the files; the next launch is the backstop. The list can only delete; it never renames, moves, or rewrites a file, so a note that embeds the audio keeps its link. A checkbox on every row and on every group feeds a footer action that queues everything selected at once — the earlier no-bulk-delete decision is withdrawn, because clearing out a folder of podcast audio one row at a time is exactly the chore this surface exists to remove. That action asks first, in a confirmation that names how many files and how much space it will queue; cancelling leaves both the queue and the selection untouched, so a mis-tick costs nothing. A single row's Delete keeps its immediately-undoable behaviour, because one file is small enough to undo from the row it came from. Selection is transient: never stored, dropped for any file that disappears, and every queued file keeps its own Undo. There is no delete-the-whole-show control, only a group checkbox that ticks the files inside it. A row offers nothing else — no open, no reveal — and a row whose file leaves the folder before the session ends simply disappears, because the rows are the files that exist rather than a record of deletions.

**What the list says about itself.** The list sits under its own **Downloaded podcasts** heading, and the first thing under that heading is a persistent note that holds three remarks, as a bulleted list: the audio is stored in this vault and may not sync to other devices; what a row's **Keep** exempts from, and that **Delete** still removes the file ([ADR 0050](0050-age-podcast-downloads-from-device-local-facts.md) owns that mark); and why — Obsidian Sync limits how large a single file can be. Beneath the note and above the rows, one status line names what is actually there — `Available on this device · 3 episodes · 32 MB`, or the message for an empty or missing folder — because a tally of the list's contents is a fact about the list rather than a rule about it, and four remarks would read as four rules. That line is a status region, so a finished download or a queued deletion announces the new count instead of changing silently. A persistent line is not a hover: a reader who never points at the list still learns where the bytes are. The note names the mechanism and links Obsidian's Sync plans page rather than quoting a plan name or a byte limit, because those are Obsidian's to state and they change (the Standard tier only arrived in 2024); a number in the settings would silently age. The playlist's visible status shortens to "Downloaded", and the local-only caveat moves into that control's accessible name and its hover/focus tooltip, so the short word never stands alone for a reader who needs the qualification.

**Download record.** A device-local record holds the moment this device finished writing each file, under a path key. It is metadata for a retention rule (#1915), not an inventory: it never produces, names, or hides a row, and a file without a record is still listed and still deletable. Recording it here, when the manager is built, keeps that later ticket a reader of the field instead of a storage migration. It lives in vault-local storage rather than `data.json`, because a download time is a fact about the device (as ADR 0021 reasoned for a per-device layout): a map inside the synced settings file merges as one whole group, so one settings conflict on another device would erase ages and make those files permanently ineligible, and a settings export would carry paths that mean nothing in the vault it is imported into.

**Refresh.** The list renders when the tab opens, re-lists when the podcast audio folder field is committed — blur, Enter, or a folder chosen in the picker, never once per keystroke — and re-renders on the download service's change notifications. The list itself registers no vault watcher; the service it listens to does watch the audio folder while any surface is subscribed (it needs that to hand playback back when a stored copy disappears, #1939), so a file that vanishes outside Obsidian also reaches the list through the notification it already receives.

## Consequences

### Benefits

- The table cannot disagree with the disk. A file Synced in, dropped in by the user, or left behind by a folder change is either listed or genuinely absent.
- No new stored data, no migration, and no reconciliation between a manifest and the folder.
- Deleting from the table and deleting from the episode controls are one operation on one pending set, so both surfaces always describe the same state.
- The decision records the deliberate absence of Relink and Rescan, so a later reader does not add them as an obvious improvement. A folder change needs no relink: see the amendment below.

### Amendment (#2430): downloads in an earlier folder

A file this device recorded as downloaded stays listed, and stays the episode's local copy, when it is outside the configured folder. It is matched by its feed folder and filename. A copy in the current folder wins. Automatic deletion still looks only inside the configured folder, because a deletion cannot be undone once it runs, and such a row offers no **Keep**. A device with no record of a file, such as one that received it by sync, does not list it.

### Trade-offs

- Unmatched rows carry a lossy label: a long title is truncated, replaced characters appear as `-`, and two episodes whose names sanitize identically differ only by their hash suffix.
- Building the expected-path index costs one pass over the vault's podcast episodes per render. It is bounded by stored items and runs only while the tab is open.
- A file is only known to be an episode of a feed that is still in the vault. Removing a feed leaves its audio listed, correctly but anonymously.
- A queued delete outlives the session: if Obsidian closed before the trash ran, the file is moved on the next launch, so between the two it is still on disk and still listed. A file the trash keeps refusing is retried once per launch, with a notice each time.
- A dot-prefixed podcast folder stays invisible, because the vault index does not see into dot folders. This is #1911's existing limitation rather than a new one — such a file already reads as not downloaded and cannot be played — and repairing it belongs in its own change.
- A bulk delete can queue a whole show at once, one click away from clearing dozens of files; each keeps its own Undo until the session ends, but the mistake is larger than a single row's.
- The list has no table semantics, so a screen reader cannot walk it column by column; labelled regions and control names carry the structure instead.
- Nothing is freed when Delete is pressed: the trash runs when Obsidian closes, or at the next launch when the close beat it.
- A download recorded on one device is unknown on another. Audio that arrives by sync is listed everywhere but cannot be aged by a retention rule on the device that never downloaded it, which is the conservative side of #1915's "never auto-delete without a recorded time".
- The record is not swept: a path whose file is deleted outside the plugin keeps its entry until a later change prunes it. It costs a few bytes and decides nothing.

### Existing users and data

- No settings key, stored file, or note format changes. `settings.media.podcastAudioFolder` and its default stay as #1911 left them.
- Users with audio already downloaded by the plugin see it listed on first open. Users with audio in the folder that the plugin did not write see that as well, and can delete it.
- The trash behaviour is whatever Obsidian is configured to do; the plugin does not gain a separate trash location.

## Considered options

### Persisted download manifest

The plugin would write a JSON record of each download: path, feed, guid, title, size, date. Rows would then be exact, the table could show a stale entry after a manual file deletion, and a truncated title would not matter.

Rejected because it makes the table describe the plugin's memory rather than the folder, which contradicts the issue's own framing, and because it introduces stored data whose only purpose is to be reconciled: an entry for a file the user deleted outside Obsidian, a file with no entry after a Sync, a folder change that orphans both. #1911 also settled against persisting download state (episode status is observed on this device, never stored as a tag), and a manifest would reopen that. The device-local download record in the decision above is not this option: it cannot create or hide a row, and its absence is invisible in the table.

### List only known episodes

The table could recompute expected paths for known episodes and show those files alone. Titles would always be canonical and the code would be small.

Rejected because the issue requires the table to reflect audio files inside the folder, and this option silently hides exactly the files a listener most wants to find: those left behind by a renamed feed, a deleted feed, or a changed folder.

### Raw filenames as titles

Simplest of all: list the folder with no episode matching.

Rejected because filenames end in `-<hash>` and often in a date, so every row would look like an internal artifact rather than an episode, and no row could offer anything that depends on episode identity.

### Read the folder through the file adapter

`adapter.list` would see dot-prefixed folders and files the vault index has not indexed, so the table could show audio the player refuses to open and the episode controls call undownloaded.

Rejected to keep one definition of a downloaded episode across every surface. It would also have meant repairing #1911's existence check in the same change.

### Folder scan with expected-path matching (chosen)

Treats the folder as authoritative, recovers titles where the vault has the episode, and degrades to a readable filename where it does not.

## Related

- [GitHub Issue #1912 — Manage downloaded podcasts in Media Settings](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1912)
- [GitHub Issue #1911 — Download a podcast episode into the vault](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1911)
- [GitHub Issue #1758 — Support podcast downloads](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1758)
- [Domain vocabulary](../../CONTEXT.md) — [[Podcast audio folder]], [[Feed directory]], [[Downloaded podcasts list]], [[Download time]]
- [ADR index](README.md)
