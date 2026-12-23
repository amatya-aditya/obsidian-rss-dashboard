# ADR 0050: Age Downloaded Podcasts from Device-Local Facts

## Status

accepted

## Date

2026-12-10

## Context and problem

[#1915](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1915) asks the plugin to clean up podcast audio nobody has listened to lately. A listener opts in, chooses how many days an episode is kept, can exempt an episode with **Keep**, and can see how long each file has left. Automatic cleanup has to be undoable until Obsidian closes, like the manual deletion it sits beside.

Two foundations had already shipped. [ADR 0048](0048-derive-downloaded-podcasts-from-the-folder.md) records, per file, when _this device_ finished writing it, in vault-local storage rather than in `data.json`. PR [#1923](https://github.com/amatya-aditya/obsidian-rss-dashboard/pull/1923) added path-keyed pending deletions: a queue in vault-local storage that Obsidian finishes when the window closes (or on the next launch when the close beat it), with one neutral Undo per file and one retry when the trash refuses a path.

The open questions were where each piece of state lives, what a row may say, and what "expired" means precisely enough that a listener can predict it.

The storage split is the sharp one. `settings.media` is a single sync-merge group: one settings conflict on another device replaces the whole group. Anything a retention rule depends on therefore has to survive that conflict, or be stored outside the group entirely:

- A synced `downloadedAt` map could be erased by a conflict, and an erased age makes a file permanently ineligible — the rule would quietly stop working, which is worse than not offering it.
- A synced Keep mark could be _resurrected_ on a device that never chose it, silently protecting a file from cleanup that the listener expected.

## User stories

1. As a listener, I want old episodes to leave my vault on their own, so that a podcast habit does not fill my disk.
2. As a listener, I want to keep the episodes I am still going to hear, so that automatic cleanup never costs me a re-download.
3. As a listener, I want to see how long each file has left, so that the rule is something I can predict rather than something that surprises me.
4. As a listener, I want to undo an automatic deletion before I close Obsidian, so that a wrong number of days is not a mistake I have to pay for.

## Decision

**Intent syncs; facts do not.** The toggle and the number of days are `settings.media` keys (`podcastDownloadAutoDelete`, `podcastDownloadRetentionDays`), because they are the listener's policy for the vault and should follow it. The age the rule reads is the ADR 0048 download time, and **Keep** is a second device-local record, `rss-podcast-kept-downloads`, beside the download times: both are facts about one machine's disk, and neither may be created or destroyed by a settings merge.

**What is eligible.** A file is a candidate only when all of these hold: it is audio inside the configured podcast folder, this device recorded a successful download for it, that record has reached the configured age, it carries no Keep mark, and its path is not already queued. Exactly the limit counts as expired. A path the vault index does not know, a record a trash already forgot, and a file with no record are skipped silently — no notice, no tombstone, no row change. An absent record means "ineligible", never "expired long ago", so audio that arrived by sync or was dropped in by hand is never aged by a device that never downloaded it.

**Off is off.** With the toggle off the sweep does not run at all, so nothing in the list changes and nothing is queued. There is no "0 days": zero would mean "delete everything", which is not something a checkbox should be able to say, so the stored window is clamped to 1–365 days and a stored `0` is repaired to 1.

**The sweep runs at launch and on commit.** It takes the slot `onLayoutReady` already gives the carried-over deletion queue, immediately after `flushPendingDeletions()` — the trash forgets a file's download time, so flushing first is what keeps a just-removed file out of the candidate set. It runs again when the toggle or the days field is committed, so turning retention on expires what is already old without a restart.

**It queues; it does not delete.** Automatic deletion goes through `queueDeletePaths`, the same pending set manual deletion uses: one persisted write, one count notice, the same trash behavior when Obsidian closes, and the same neutral Undo on the row until then. Because a queued file only moves at close, an episode playing right now keeps playing. Only the audio path is queued, so an article note and any `![[episode.mp3]]` embed are untouched — the note keeps pointing at a file that is still there.

**The row shows the countdown; no new column carries it.** An eligible row's name cell gains a muted suffix beside the ellipsizing title — `3 days left`, `today` inside the final 24 hours, `tomorrow` from 24 to 48 hours, `expired` once past due — so the title truncates and the countdown never does, and the 324px settings pane keeps its layout. Whole days are counted down, so the suffix understates rather than overstates the time left and never reads "1 days left". A record-less row and a kept row show nothing.

**Keep is a text action, not an icon.** `Keep` sits beside Delete in the row's action cell and flips to a muted `Kept`, whose accessible name (`Stop keeping <episode>`) carries the episode title the way Delete's and Undo's do. Flipping back is deliberate: a mark made by mistake must not exempt a file from cleanup forever with no way to clear it from the list. Keep exempts an episode from automatic deletion only — it stays listed, counted by its show's checkbox, and deletable through both the row and **Delete selected**. It is offered on every row, including while the rule is off, because the mark is a stored fact that outlives the toggle and hiding it would strand a Keep nobody could see or clear.

**The control lives in Podcast downloads, beneath the folder.** `Automatically delete downloads` is a checkbox toggle, off by default, whose description names the rule; `Days to keep downloads` appears beneath it while the toggle is on — a numeric field, default 30, clamped to 1–365, where a blank or unparsable entry restores the stored value. Hiding the field while off is the progressive disclosure that keeps the pane short. The days field is a plain numeric `Setting` rather than the article retention dropdown, because that dropdown's preset-or-custom helper is private to `add-feed-options-section.ts` and extracting it is a refactor with its own ticket.

### Amendment, 2026-12-22

The countdown wording gains one step. A file reads `today` in its final 24 hours,
`tomorrow` from 24 to 48 hours, and a number of days, such as `3 days left`,
from 48 hours. `expired` is unchanged. The plugin does not do this yet: it shows
`today` for anything under 48 hours. [#2114](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2114) tracks the fix.

## Consequences

### Benefits

- Age and Keep survive any settings conflict, and no device inherits a Keep it never chose.
- The rule cannot invent an age, so a fistful of hand-copied audio is never deleted on the strength of a filename.
- Automatic and manual deletion are one operation on one pending set, so the row, the queue, the notice and the Undo cannot disagree about a file.
- Turning the setting on shows its effect immediately — the files it is about to expire gain a countdown and a queue entry — instead of silently waiting for the next launch.

### Trade-offs

- The rule only works where the download happened. A listener with one vault on two machines sees the old audio on the second machine listed but never expired there, because that machine has no record for it. That is the conservative side of the requirement, and the list still allows a manual delete.
- Keep marks are not swept: a mark for a path that no longer exists stays stored until a later change prunes it. It costs a few bytes, decides nothing, and is invisible in the list.
- A countdown is recomputed on render, so a file that reaches its deadline while Obsidian stays open reads `expired` without being queued until the next launch or the next commit of the setting. The sweep has two triggers, not a timer.
- The automatic sweep shares the manual path's single count notice, so a launch that expires a dozen files announces one line rather than a per-file explanation. Undo is per row, not per sweep.
- Because a queued file only moves when Obsidian closes, a listener who quits with a multi-gigabyte queue waits for the trash on the next launch instead of during the session. That is ADR 0048's existing finalization, reused rather than reinvented.

### Existing users and data

- No migration. A vault that has never used podcast downloads gets the toggle off and 30 days stored; nothing runs.
- Audio already downloaded before this change has a download time only when it was downloaded after PR [#1938](https://github.com/amatya-aditya/obsidian-rss-dashboard/pull/1938) shipped. Everything else stays ineligible until it is downloaded again.
- No note format changes: an article note and its embed are never written by this feature.

## Considered options

### Store age and Keep in `data.json`

The simplest extension of the existing settings group: one place for the whole feature.

Rejected because `media` merges as one group. A conflict on another device either erases every age (making those files permanently ineligible, so the feature silently stops) or resurrects a Keep the listener never set. The values the rule reads are facts about one machine's disk, which is the same reasoning [ADR 0021](0021-store-the-left-handed-layout-per-device.md) used for the left-handed layout.

### Keep as a protection flag on the feed item

Reuse the retention-protection idea from [ADR 0002](0002-configurable-retention-protections-and-unread-expiration.md) and store Keep as article state.

Rejected: article state is synced per article and has nothing to do with which audio files this machine holds. Keep is about a file on one disk, and it must not travel.

### Age by file modification time

No record needed: the vault knows when each file was written.

Rejected because a file that arrived by sync, was copied in by hand, or was restored from a backup has a modification time that says nothing about when the episode was published or listened to, and holding retention on it would delete audio the listener never downloaded through the plugin.

### Delete immediately at launch instead of queueing

Run the trash during startup, so the bytes are gone as soon as the rule says so.

Rejected because it drops the neutral Undo the manual path guarantees, and because the queue is what makes the feature safe to turn on: until Obsidian closes, every automatic deletion can still be reversed from the row it came from.

### A retention timer that re-checks during the session

A `window.setInterval` that sweeps every hour, so a file expires exactly when its countdown reaches zero.

Rejected for now: it needs a timer to be owned, cleared and validated across popouts and mobile lifecycle for a benefit a launch (or a commit of the setting) already delivers, since a queued file only leaves at close anyway. Recorded here so a later reader adds it deliberately rather than as an obvious improvement.

## Related

- [GitHub Issue #2114 — Podcast deletion countdown shows "today" for up to 48 hours](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2114)
- [GitHub Issue #1915 — Automatically delete old podcast downloads](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1915)
- [GitHub Issue #1912 — Manage downloaded podcasts in Media Settings](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1912)
- [GitHub Issue #1758 — Support podcast downloads](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1758)
- [ADR 0048](0048-derive-downloaded-podcasts-from-the-folder.md) — the folder-derived list and the device-local download time this rule reads
- [Domain vocabulary](../../CONTEXT.md) — [[Podcast download retention]], [[Kept download]], [[Download time]]
- [ADR index](README.md)
