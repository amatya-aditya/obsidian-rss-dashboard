# ADR 0049: Keep Podcast Playback Position Across a Source Switch

## Status

accepted

Superseded only for podcast download path selection and legacy lookup by [ADR 0051](0051-mime-aware-podcast-download-paths.md). Playback source-switch behavior remains in force.

## Date

2026-12-09

## Context and problem

[#1911](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1911) lets a
listener download one podcast episode into the vault. Its follow-up commit
(`7bf481d6`, shipped in PR [#1923](https://github.com/amatya-aditya/obsidian-rss-dashboard/pull/1923))
re-points the player's audio element at the downloaded file whenever a transfer
for the active episode reports progress, keeping the position and play state of
the stream it replaced. The feature reads as finished; the switch itself is
unproven and, in three places, wrong.

The element, not the file system, decides what is playing. Assigning `src` and
calling `load()` takes a real element back to `HAVE_NOTHING`: it forgets
`currentTime`, reports `0:00`, and only honours a seek queued as the default
start position once the new source has metadata. The unit tests cannot see any
of that, because the jsdom polyfill stubs `load()` as a no-op and jsdom keeps
`currentTime` writable — so the test that asserts "42 seconds survives" passes
whether or not it does. `HTMLMediaElement` is a jsdom gap rather than an
Obsidian stub behaviour, so [ADR 0014](0014-obsidian-test-stub-fidelity.md)'s
contract test, probe ledger and canary carry no media facts and cannot catch it.

The other two gaps are about a stored copy going away. The player learns that a
file disappeared only from a notification emitted by
`PodcastDownloadService.flushPendingDeletions()`, and that runs inside
`Plugin.onunload()` — while the player is being torn down. Removing the file in
Obsidian's file explorer, or losing it to a sync, sends nothing, so a live
player keeps pointing at a source that no longer exists and goes silent. And
because the download state treats "the path exists in the vault" as playable, a
corrupt or unreadable stored file is indistinguishable from a good one: the
player hands its resource path to the element, `play()` rejects, and nothing
recovers or explains.

The listener does not choose the source. The approved design in
[#1930](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1930)
adds a passive playback-source indicator that reflects the audio element's
current address. The download status reports whether a copy is available; it
does not identify the active source. The hardening ticket
([#1929](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1929))
rejects a notice beside that status line. What remains to decide is what the
player owes a listener who is mid-episode when the bytes land or vanish.

## User stories

1. As a listener streaming an episode, I want the download that finishes under
   me to be inaudible, so that carrying a copy locally never interrupts what I
   am hearing.
2. As a listener whose stored copy disappears, I want playback to continue from
   the publisher instead of stopping, so that losing a file does not lose my
   place.
3. As a listener, I want the player to keep working when a stored copy is
   unplayable, so that a bad download is an inconvenience rather than a dead
   episode.

## Decision

**A source switch preserves what the listener is doing and does not announce its
transition.** When enabled, the passive playback-source indicator identifies
the current address; it does not announce each change.

The switch is automatic. There is no "play local copy" control, because the
position is preserved either way, and no toast or new live-region announcement.
The playback-source indicator reports the current source without announcing a
transition. The download status line reports copy availability, and the
playlist row stays the single announcing region for the download lifecycle.

**On a switch, the position is captured before the old source is detached and
re-applied when the new source reports metadata.** The player records the
current position and whether it was playing, assigns the new source, waits for
that source's metadata (with a bounded guard so a source that never loads
cannot strand playback), seeks, and resumes play only if it was playing — so a
paused episode switches and stays paused at the same position. The visible
position display holds its pre-switch value until the seek lands, instead of
painting the element's honest `0:00` into the scrubber, time label, sleep band
and chapter label.

**The resume position outlives the element.** The player keeps the last heard
position in memory, updated as playback advances and on every seek, because the
element forgets it exactly when it is needed: a failing source resets the
element to `HAVE_NOTHING` before anyone can ask it where the listener was.

**The stored copy is identified by the path the plugin derives, and losing that
path is what "disappeared" means.** A delete, a rename or a move out of the
expected folder, and a sync that removes the file, all return playback to the
Audio URL at the last heard position. A transfer that fails or is canceled never
touches the element. A stored copy that exists but does not load falls back the
same way, and the download state keeps reading `Downloaded on this device`,
because a file does exist on that device.

**The switch writes no playback-progress record of its own.** The position it
preserves is the position the running progress tracker is already recording; the
switch must not add a write, advance the saved position, or need one.

## Consequences

### Benefits

- A download completing under a listener preserves position and play state
  without a toast or new live-region announcement. When focused, the passive
  indicator exposes the current source.
- Losing the stored copy no longer means losing the episode: playback continues
  from the publisher at the right second, on the same device the file vanished
  from.
- A corrupt stored copy degrades to streaming instead of a silent player, and
  the failure is recorded in the console rather than swallowed by an unhandled
  rejection.
- The behaviour is observable in tests: the jsdom polyfill models what a real
  element does to `currentTime` across `load()`, so the assertions can fail.

### Trade-offs

- The automatic switch does not draw attention to the transition. When enabled,
  the passive indicator lets a listener identify the current source without an
  announcement.
- Returning to the publisher after a removal needs a network and a publisher
  that still serves the file. Offline, a removed copy leaves playback stopped,
  which is the honest outcome rather than a recoverable one.
- Watching the vault for deletes and renames adds a subscription whose lifetime
  must match the service's, and every rename inside the podcast folder costs a
  re-resolution.
- The guard window is a fixed compromise: too short and a slow local file is
  mistaken for a broken one, too long and a broken one delays the fallback.

### Existing users and data

- The source-switch hardening writes no new data or file layout. The playback-
  source visibility setting described in #1930 changes indicator visibility
  only; it does not affect playback or downloads. The derived path, download
  folder and download-state vocabulary stay as #1911 shipped them.
- Playback-progress records keep their shape and their write triggers; the
  switch neither adds nor suppresses a normal progress write.
- The `Stream`/`Local` terms in `CONTEXT.md` name the current source. #1930
  specifies the passive indicator that displays it.

## Considered options

### Option A — An explicit "play local copy" control (rejected)

Offer the switch as a choice. Rejected during the #1911 design session and again
here: the position is preserved either way, so a manual control adds a choice
without improving playback. The passive source indicator reports the current
address but does not make a manual switch necessary.

### Option B — Announce the switch (rejected)

A notice or a live-region message the moment the source changes. Rejected as
noise beside the existing status line. The passive source indicator already
identifies the current address without interrupting the listener.

### Option C — Trust the immediate seek (rejected)

Assign `src`, call `load()`, and set `currentTime` right away, as the shipped
code does. It relies on the browser honouring a queued default start position,
which nothing in the repository can verify, and it stays invisible to the test
suite. Waiting for metadata makes the same promise without depending on that.

### Option D — Read the position from the element at fallback time (rejected)

When the stored copy disappears, take `audio.currentTime` and re-point. Cheapest
possible change, and wrong in the case that matters: a failing source has
already reset the element, so the listener resumes at `0:00` — precisely the
restart this decision exists to prevent.

### Option E — Give an unplayable copy its own state (rejected)

Report "cannot play this copy" in the download status and Save menus. Honest, but
it would make a transient decode failure look like a stored-data problem. The
playback-source indicator reports only which address is active; it does not add
a separate download or error state.

### Option F — Follow a renamed file (rejected)

Treat a rename as the same file at a new path and keep playing locally. Kind to a
listener who reorganises a feed folder mid-episode, but it trusts a path the
plugin no longer derives, and the derived path is the only thing that ties a
file to an episode.

### Option G — Capture, seek on metadata, track the position, watch the vault (chosen)

The decision above: automatic switch without a toast or live announcement,
position captured and re-applied on metadata, last-heard position kept in
memory, the derived path as the identity of the stored copy, and a fallback to
the publisher whenever that copy cannot play. The passive indicator, when
enabled, reflects the current source without announcing the transition.

## Implementation notes

- The switch, its guard and the fallbacks live in the player view; the
  detection of a disappeared copy lives in `PodcastDownloadService`, which
  already owns the derived path and re-emits through its existing
  `subscribe`/`notifyChanged` surface, without naming the episode: the player
  re-resolves its own item and the surfaces that draw a row rebuild it. One
  signal therefore refreshes the
  player, the episode row and the status line at once; the three Save menus
  re-check their snapshot when opened, so they need nothing.
- `test_files/unit/test-dom-polyfills.ts` models the element rather than the
  Obsidian stub: `load()` resets the position, `emptied` fires, and a queued
  seek applies once metadata exists. That models a jsdom gap, so it is recorded
  in that polyfill and in the testing guide, not in ADR 0014's evidence chain.
- `scripts/fixture-server.mjs` gains audio (with byte ranges, so seeking works)
  and a throttle, and the seeded podcast points its episodes at it, so the
  manual matrix can run in the fixture vault: a transfer that stays in flight
  long enough to finish mid-episode, a deletion during playback, and a
  deliberately broken stored copy.
- The manual matrix is a desktop check. Mobile is neither excluded nor verified
  by this ticket.

## Related

- [GitHub Issue #1930 — Show a podcast's playback source](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1930)
- [GitHub Issue #1929 — Play the local copy when a podcast download finishes](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1929)
- [GitHub Issue #1911 — Download a podcast episode into the vault](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1911)
- [GitHub Issue #1758 — Support podcast downloads](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1758)
- [ADR 0014 — The Obsidian test stub models observed Obsidian behavior](0014-obsidian-test-stub-fidelity.md)
- [CONTEXT.md](../../CONTEXT.md) — Audio URL, Downloaded audio, Playback source
