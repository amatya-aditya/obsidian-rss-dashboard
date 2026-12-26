# ADR 0062: Put Deleted Folders in the Record of Deletes

> **What is an ADR?** An Architecture Decision Record explains an important
> product or technical decision, why it was made, and the alternatives considered.
> See the [ADR index](README.md) to browse all project decisions.

## Status

accepted

Decided for [#2290](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2290).

## Date

2026-12-26

## Context and problem

[ADR 0060](0060-share-a-record-of-deleted-feeds.md) keeps a deleted feed deleted
on every device. Folders had no such record, so a folder deleted on one device
could come back in two ways:

- A device that had just added the folder read the delete as "never received" and
  wrote the folder again. A rename left the old name behind in the same way.
- A settings load makes the missing folder of a feed again. When another device
  had put a feed in the folder while apart, that brought the folder back.

## Decision

Deleted folders go in the same `feedRemovals` record as feeds, with the same
merge, lifetime, device-local copy and limit for older versions.

- **Key.** A folder has no id, so its key is `folder:` and a hash of its path. The
  record still holds no names.
- **Rename and move.** Both change the path, so both count as a delete of the old
  path and of each subfolder path in it.
- **Same name again.** A folder that was made after the delete is another folder,
  and stays. The time of a delete is always later than the time the deleted
  folder was made, also when the clock of the device that made it is ahead.
- **Subfolders** go with their folder, also one that another device added.
- **Feeds that another device put in the folder** are kept, because nobody deleted
  them. A feed that was moved in goes back to the folder where the other side has
  it, which is also the new name after a rename. Any other feed moves to the top
  level.
- **The folder repair** does not make a folder again that the record calls deleted.
- **Imports.** A folder that an import or restore leaves out gets no entry.

## Consequences

### Benefits

- A delete, rename or move of a folder holds on every device that runs 3.0.
- Feeds and folders follow one set of rules, with one merge.

### Trade-offs

- A feed that another device added to a folder renamed meanwhile goes to the top
  level, not to the new name. The record does not know about the rename.
- Two devices that each make a folder with the same name are told apart by their
  clocks, so a wrong clock can pick the wrong result.
- The name `feedRemovals` no longer says all that the record holds. Renaming it
  would need a migration for no gain to users.

### Existing users and data

- No migration. A folder deleted before the upgrade follows the rules of
  [ADR 0036](0036-merge-a-synced-data-json-against-an-ancestor.md).

## Considered options

### Option A — Bring the folder back when it holds a feed

Rejected: a deleted folder that returns is the problem to solve.

### Option B — Delete the feeds that another device put in the folder

Rejected: it removes feeds and articles that nobody chose to delete.

### Option C — Give each folder an id

Rejected: every feed names its folder by path, so ids need a migration of all
settings, and older versions would not keep them.

## Related decisions

- [ADR 0036](0036-merge-a-synced-data-json-against-an-ancestor.md)
- [ADR 0060](0060-share-a-record-of-deleted-feeds.md)
