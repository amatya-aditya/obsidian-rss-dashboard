# ADR 0059: Journal Article-State Changes on the Device

> **What is an ADR?** An Architecture Decision Record explains an important
> product or technical decision, why it was made, and the alternatives considered.
> See the [ADR index](README.md) to browse all project decisions.

## Status

accepted

Decided in [#1380](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1380).
Implemented in
[#1386](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1386) and
[#1387](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1387),
both closed on 2026-10-20.

## Date

2026-12-22. Records a decision implemented on 2026-10-20.

## Context and problem

Under Shard storage v2, all article state (read, starred, tags, saved and
playback progress) lives in one shared file, `user-state.json`
([ADR 0004](0004-split-article-state-from-feed-content-in-shard-storage-v2.md)).
Each change used to wait for a full save. With the unread filter on, a card
stayed visible for two or three seconds after the user marked it read.

Saving later, in one batch, removes that delay but opens a gap. If Obsidian
closes before the save, or a synced file replaces the state in memory, the last
changes are lost. The project needed fast feedback without that loss, and
without another file for devices to conflict over.

## User stories

1. As a reader, I want a card to leave the unread list as soon as I mark it read,
   so that the list does not seem stuck.
2. As a reader, I want my last change to survive a sudden close, so that I do not
   read the same articles again.
3. As a reader with several devices, I want a synced update to keep the change I
   just made here, so that one device does not undo the other.

## Decision

**Record each change on this device first, and update the shared file later.** An
article-state change is appended to a journal as soon as it is made. A later save
folds the pending records into `user-state.json` and stores how far this device
got, called its checkpoint. Loading reads the shared file and replays the records
that its checkpoint does not cover yet.

**`user-state.json` stays the only shared article-state file.** The journal is
for recovery on one device. It is not a way to merge devices, and conflicts
between devices are handled as before. The shared file keeps one checkpoint per
device, so one device's progress never hides another device's pending changes.
Each device creates a random ID once and keeps it in Obsidian's local storage, not
in a vault file, so that sync cannot give two devices the same ID
([#2126](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2126)).
The highest change number it has used is kept there too, so that an empty journal
and an older shared file cannot make it use a number twice
([#2158](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2158)).

**The journal stays out of everything that leaves the device.** It lives in the
plugin folder, outside the metadata and shard folders. Exports, automatic
backups, migration and repair do not include it.

**A saved record stays for a while after the shared file holds it.** A sync tool
can replace the shared file with another device's copy that never had the change.
That copy has a lower checkpoint for this device, so replay applies the change
again. This device therefore keeps its own saved records for 30 days, at most
2,000 of them, and drops one when a newer record writes all the same fields
([#2191](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2191)). The journal still does not merge
devices: when two devices change the same field of an article, the last replay
wins.

**A load that replays this device's changes writes them back.** After sync
replaced the shared file with another device's copy, only this device has its
replayed changes. The load therefore queues a save, so that the other devices get
them without another change here
([#2229](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2229)).
The new file has checkpoints for both devices, so the exchange stops there.

The shared file can also lack all state of a feed that this device keeps, because
the device that deleted the feed removed it there. The load then uses the state
this session last loaded or saved, and queues the same save. A star or read mark
that another device removed keeps its entry in the file, so a missing entry never
stands for such a change. The last known state is kept in memory only, so a file
that arrives while Obsidian is closed still clears it
([#2258](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2258)).

A kept record must not undo a later change. When the shared file holds a record
but has another value for the field, the value was changed later: by another
device, by code that saves without a journal record, or because the feed was
deleted. Cleanup then takes the field out of the record. Versions before 2.8.0
write no checkpoint for each device. For their files, this device uses the
highest number that it has already seen saved, which it keeps in local storage.

**A record is dropped only when the shared file is seen to hold it.** The save
that folds a record in does not remove it. The plugin first reads the checkpoint
back from the file, because a sync tool can replace the file with an older copy.
A tool that syncs the whole plugin folder can also deliver another device's
records, so each record is checked against the checkpoint of the device that
wrote it ([#2129](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2129)).
A line that this version cannot read stays in the journal, because a newer version
may have written it.

**The device also keeps two older copies of the shared file.** A device crash can
empty a file that was written shortly before, and the journal alone does not hold
marks older than 30 days. A save therefore copies the shared file next to the
journal, at most once an hour, over the older of the two copies. One crash can
then damage only one of them. Until the second copy exists, one crash can damage
the shared file and its only copy. A damaged shared file is replaced by the newest
usable copy, and the journal adds the later changes. If sync delivers a usable
file before the next save, that file is loaded first, so the older marks never
overwrite newer ones. A missing file is replaced only when the user chooses to,
because it may still be arriving through sync. The exception is a crash that left
only a damaged temporary file of this device, which counts as a damaged file
([#2268](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2268)).

**The journal obeys the read-only rule.** A read-only vault, or one whose
settings failed to load, writes no journal records
([ADR 0024](0024-enforce-the-read-only-cutoff-at-the-persistence-choke-point.md)).
The deprecated storage modes never use a journal.

## Consequences

### Benefits

- The interface can respond at once, because the change is already on its way to
  disk in a small append.
- A change survives a sudden close and a synced reload.
- A state change does not touch feed shards, so it adds no sync conflicts there.

### Trade-offs

- Article state now lives in two places for a short time. Code that reads
  `user-state.json` directly can miss pending changes and must go through the
  store that owns both.
- The shared file carries an extra checkpoint entry for each device.
- The journal does not resolve edits to the same article on two devices.
- Without a sync in between, an older change on one device can win over a newer
  change to the same field on another device. The shared file does not store when
  a field changed, so replay cannot compare them. That needs a new file format.
- A change saved without a journal record, such as deleting a tag, is not
  protected when another device's file replaces the shared file.
- An older `user-state.json` that a user puts back by hand gets this device's
  later changes from the last 30 days again. The plugin cannot tell it from a
  synced copy.
- An older plugin version keeps a line that it cannot read, but its next save
  moves this device's checkpoint above that line. A newer version then counts the
  line as saved and skips it.
- Copying only the vault's data folder to another device leaves pending changes
  behind until the next save.

### Existing users and data

- No migration step. A missing journal counts as empty, and older versions of
  `user-state.json` still load.
- A last line cut short by a crash is ignored, and earlier records still apply.
- Replaying the same journal twice gives the same result.
- If a record cannot be written, the plugin shows a notice instead of losing the
  change silently.

## Considered options

### Save the whole state on every change

The simplest and always durable. Rejected because it caused the delay and grew
slower with the size of the library.

### Save in batches with no journal

Fast, with no new file. Rejected as the final state because a sudden close or a
synced reload could drop the last changes.

### Sync the journal between devices

Could merge changes from several devices. Rejected because it needs a new
protocol between devices and adds another shared file that can conflict.

### Use a database such as SQLite

Provides a journal for free. Rejected because the project tried SQLite before and
removed it for stability across platforms.

### A journal on the device in front of the shared file (chosen)

Adds one small file and replay logic, and keeps the shared format and sync
behavior as they were.

## Implementation notes

- The file is `device-local/user-state-journal.jsonl` in the plugin folder, with
  one self-contained JSON record per line. `src/services/user-state-journal.ts`
  owns it, and callers write through the user-state store.
- JSON drops empty values, so a record lists the fields that a change cleared.
- The journal is rewritten through a temporary file and a rename.
- Playback progress changes several times a second, so those records are grouped
  over a short window.

## Related

- [ADR 0004 — Split article state from feed content](0004-split-article-state-from-feed-content-in-shard-storage-v2.md)
- [ADR 0010 — Hydration-gated user-state garbage collection](0010-hydration-gated-user-state-garbage-collection.md)
- [ADR 0024 — Enforce the read-only cutoff](0024-enforce-the-read-only-cutoff-at-the-persistence-choke-point.md)
- [Issue #1380 — write-back article state with a local journal](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1380)
- [Issue #1386 — device-local journal](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1386)
- [Data flow](../development/data-flow.md)
