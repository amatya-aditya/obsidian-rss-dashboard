# ADR 0063: Keep the Playback Queue in the Settings File

> **What is an ADR?** An Architecture Decision Record explains an important
> product or technical decision, why it was made, and the alternatives considered.
> See the [ADR index](README.md) to browse all project decisions.

## Status

accepted

Decided for [#2295](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2295).

## Date

2026-12-26

## Context and problem

The queue for podcasts and videos must be the same on every device. Two devices
can add, remove and reorder items while apart. Sync replaces `data.json` whole,
so the last file to arrive would drop the other device's changes.

## Decision

The queue is one record, `playbackQueue`, in `data.json`. It holds the items in
order, the time each was added, the time each was removed, and the time of the
last reorder.

- **Names.** An item is named by its feed's id and its guid. Times are kept under
  a hash of both, so a removed item leaves no title or address.
- **Merge.** Additions and removals from both sides count, and the later time
  decides for each item. The later reorder stands. An item that only the other
  side has goes after the item it followed there. Both devices reach the same
  result, whichever file arrives first.
- **Clocks.** A change is always stamped later than the one it replaces, also
  when this device's clock is behind.
- **Lifetime.** A removal is kept for 90 days, because every finished item
  leaves one.
- **Device-local copy.** Each device keeps the queue it last saved in Obsidian's
  local storage and joins it on load. Without it, a file that arrived while
  Obsidian was closed would drop this device's changes.
- **Retention.** A queued article is protected from cleanup.

## Consequences

### Benefits

- Changes made on two devices while apart are combined.
- The queue is part of backups and settings exports without another file.
- Undo restores the exact order, and holds on the other devices too.

### Trade-offs

- When both devices reorder, one of the two orders is lost.
- A device that was away for more than 90 days can bring a removed item back.
- A wrong clock can let the wrong reorder win.
- `data.json` changes when an item is added, removed or finished.

### Existing users and data

- No migration. The record does not exist until the first item is added.
- An older version does not merge the record, so it can overwrite newer changes.
  The local copy of a device that runs 3.0 puts them back.

## Considered options

### Option A — A file of its own

Rejected: Obsidian Sync carries only the plugin's known files from the plugin
folder, and a file in the vault adds a place to configure, move and back up.

### Option B — A place number on each article's state

Rejected: a reorder would write many articles, and two devices would mix their
numbers into an order that nobody chose.

### Option C — Let the last file win

Rejected: it silently drops items that the other device added.

## Related decisions

- [ADR 0036](0036-merge-a-synced-data-json-against-an-ancestor.md)
- [ADR 0060](0060-share-a-record-of-deleted-feeds.md)
