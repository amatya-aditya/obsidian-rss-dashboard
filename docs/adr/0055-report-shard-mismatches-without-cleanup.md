# ADR 0055: Report shard mismatches on demand, without cleanup

> See the [ADR index](README.md) for other project decisions.

## Status

accepted

## Date

2026-12-20

## Context and problem

The shard folder can hold files for feeds that are no longer in the feed list, left by removals before 2.7.0, by removals that synced in while Obsidian was closed, by another device's changes, or by interrupted cleanup. Nothing enumerated the folder, so users could not see them. The first sketch added a Dashboard warning, severity levels and a rollout prompt. [Issue #318](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/318)

## Decision

We will report the mismatches in **Settings → Storage** only, for Shard storage v2, and the check will only read the folder listing. It runs when the tab opens, after Repair or a folder change, and on request. A mismatch is reported only if a second listing about two seconds later still shows it. Unmatched files are split by name into possible orphan shards (generated-style feed IDs) and other unrecognized files. Cleanup and any Dashboard prompt belong to [issue #319](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/319), which must re-run the check immediately before moving anything and must never offer the other files.

## Consequences

### Benefits

- The check cannot lose data, and it adds nothing to startup.
- A missing shard already triggers staged recovery, so a Dashboard warning would mostly have flagged orphans, which do not affect loading.

### Trade-offs

- Users only see orphans if they open the Storage tab.
- The report cannot tell whether remote sync has finished, and it says so.
- Classification is by name: a personal file named like a feed ID is listed as a possible orphan.

## Considered options

- **Dashboard advisory or background checks** would surface findings sooner, but would warn about files that cannot yet be cleaned up.
- **Opening each file to classify it** would be more precise at the cost of reading every shard.

## Related

- [ADR 0057](0057-move-orphan-shards-to-the-trash.md) adds the cleanup this decision left to #319; it refines this ADR and does not supersede it.
- [User guide](../user/storage-vault-shards-guide.md)
