# ADR 0060: Share a Record of Deleted Feeds

> **What is an ADR?** An Architecture Decision Record explains an important
> product or technical decision, why it was made, and the alternatives considered.
> See the [ADR index](README.md) to browse all project decisions.

## Status

accepted

Decided for [#2259](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2259).
[ADR 0062](0062-put-deleted-folders-in-the-record-of-deletes.md) extends the
record to folders.

## Date

2026-12-24

## Context and problem

Each device merges a synced `data.json` against its own ancestor
([ADR 0036](0036-merge-a-synced-data-json-against-an-ancestor.md)). A feed that
is missing from the delivered file can mean two things: the other device deleted
it, or never received it. The ancestor tells them apart only once another device
has sent a file that lists the feed. Until then the device that added the feed
keeps it and writes it again. Both devices then write over each other for a few
minutes, and the deleted feed comes back.

ADR 0036 also lets any edit beat a delete, so a feed renamed on one device
returns to the device that deleted it.

## Decision

Keep a record of feed deletes and restores in `data.json`, under
`feedRemovals`:

```json
{ "deleted": { "<feedId>": 1798139036650 }, "restored": {} }
```

- **What it means.** A feed is deleted when its `deleted` time is later than its
  `restored` time. The record holds feed ids and times only, no title or address.
- **Merge.** Per feed, the later time of each kind stands. The result is the same
  in any order and needs no ancestor, so all devices reach the same record.
- **A delete beats an edit.** A feed that the record calls deleted leaves the feed
  list in every load and merge, whatever a device changed in it. The next save
  moves its shard to the trash, as for any deleted feed.
- **Recording.** Each save compares its feed list with the last one saved,
  loaded or merged. A feed that is gone was deleted here. A feed that is listed although
  the record calls it deleted was put back here, because loads take deleted feeds
  out. No delete or restore button has to know about the record.
- **Restores.** Adding a feed again gives it a new id, so an old record does not
  match it. A backup or a FreshRSS sync can bring back the old id; that writes a
  `restored` time, which is always later than the delete it answers, even when
  the device's clock is behind.
- **Imports.** A feed that an import or restore leaves out of its new list is not
  a [Feed removal](../../CONTEXT.md), so it gets no entry. ADR 0036 decides for it.
- **This device's copy.** The record is also kept beside the ancestor in
  device-local storage. An older `data.json` that replaces the file while Obsidian
  is closed therefore does not undo a delete.
- **Lifetime.** An entry goes one year after its last change. Dropping one is no
  reason to save, so devices whose clocks differ do not write in turns.
- **Older versions.** A version before 3.0 keeps the record in the file, because
  it keeps settings it does not know, but does not act on it. When a delivered
  file calls a feed deleted and still lists it, the limit of ADR 0036 applies:
  after five such deliveries the feed is restored, and the devices settle.

## Consequences

### Benefits

- A delete holds on every device that runs 3.0, also one that had just added the
  feed or was away for months, and it takes one round.
- Two devices no longer write over each other after a delete.

### Trade-offs

- An edit of a feed that another device deleted is lost: a new name, a new folder,
  or a star set while apart. The feed's articles are in the trash.
- Two devices that delete and restore the same feed while apart follow their
  clocks, so a wrong clock can pick the wrong one.
- Putting back an old `data.json` by hand, for example from Sync's version
  history, does not bring back a feed deleted since. Add the feed again, or import
  the file as a backup.
- Folders have no record. A folder deleted on one device can still come back when
  another device had just added it.

### Existing users and data

- No migration. The key is absent until a feed is deleted. A feed deleted before
  the upgrade follows the rules of ADR 0036.

## Considered options

### Option A — Give way sooner than the limit of ADR 0036

Rejected: a device cannot tell a delete from a feed the other has not received,
so it could remove a feed that nobody deleted.

### Option B — Save after every received feed, so it counts as shared

Rejected: it adds a Sync upload for each change, and a delete made before that
upload would still be missed.

### Option C — A set of deleted ids, cleared on a restore

Rejected: a device that has not seen the restore still holds the id, and its next
file would delete the restored feed.

### Option D — Times of deletes and restores, the later one stands (chosen)

It orders a delete and a later restore, and needs no agreement between devices.

## Historical precedent

- [ADR 0010](0010-hydration-gated-user-state-garbage-collection.md): absence alone
  never authorizes removal. The record is the explicit sign that absence is not.

## Related

- [ADR 0036 — Merge a synced data.json against an ancestor](0036-merge-a-synced-data-json-against-an-ancestor.md)
- [GitHub Issue #2239](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2239)
- [GitHub Issue #2244](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2244)
- [GitHub Issue #2258](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2258)
