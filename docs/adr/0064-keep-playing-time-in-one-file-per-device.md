# ADR 0064: Keep Playing Time in One File per Device

> **What is an ADR?** An Architecture Decision Record explains an important
> product or technical decision, why it was made, and the alternatives considered.
> See the [ADR index](README.md) to browse all project decisions.

## Status

accepted

Decided for [#2296](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2296).

## Date

2026-12-26

## Context and problem

The plugin counts hours listened and watched. All devices must show the same
totals and count nothing twice. Counts change while something plays, much more
often than settings do, and Sync replaces a file whole.

## Decision

Each device writes its own totals to `playing-time/<device ID>.json` in the
metadata folder, beside `user-state.json`. No device writes another's file while
it counts. A reader adds all files together.

- **Content.** Seconds listened, watched and saved by speed, and the number of
  finished items, by day and feed id. No titles or addresses. Days older than 62
  days are joined into their month, so a file stays small.
- **Writes.** On a pause, at an end, and every five minutes while playing. A copy
  in Obsidian's local storage is saved every few seconds and covers a crash.
- **Reset.** The device that resets writes the time of the reset in its own file.
  A record that began before the latest reset is void, and its device starts a
  new one when it sees the reset.
- **Moved folder.** When the metadata folder changes, the device copies the files
  that the new folder lacks. The old ones stay.
- **History notes** follow the same rule: one note for each device and month.

## Consequences

### Benefits

- Sync has nothing to merge, and two devices cannot count the same time twice.
- `data.json` and `user-state.json` are not written more often than before.

### Trade-offs

- What a device counts between a reset elsewhere and receiving it is lost.
- Two computers that share a device ID, after a disk was cloned, overwrite each
  other's file. The article journal has the same limit.
- The totals are not part of bundles or automatic backups.

### Existing users and data

- No migration. Counting starts with the version that has it.

## Considered options

### Option A — A record in `data.json`, like the queue

Rejected: it would write and sync all settings every few minutes while something
plays, and needs a merge that the separate files do not.

### Option B — One shared file

Rejected: the last device to write would drop the other's time.

### Option C — Count from the saved positions and lengths

Rejected: a position says nothing about speed, skipped parts or repeats.

## Related decisions

- [ADR 0059](0059-journal-article-state-changes-on-the-device.md)
- [ADR 0063](0063-keep-the-playback-queue-in-the-settings-file.md)
