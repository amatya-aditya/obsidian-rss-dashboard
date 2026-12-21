# ADR 0057: Move orphan shards to the trash, never delete

> See the [ADR index](README.md) for other project decisions.

## Status

accepted

## Date

2026-12-20

## Context and problem

[ADR 0055](0055-report-shard-mismatches-without-cleanup.md) reports possible orphan shards but changes nothing. They take space and sync traffic. A file that looks orphaned may belong to a feed whose removal or addition is still syncing in, and the shard folder may sync to other devices. [Issue #319](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/319)

## Decision

We will add a **Clean up** action to the storage health report. It offers only possible orphan shards, never other unrecognized files, and moves them to a trash folder after one confirmation for the whole set. It skips files whose modification time is under 7 days, or unreadable, and says how many it skipped. It always trashes, using the system trash and otherwise the vault `.trash`, even when Obsidian's **Deleted files** preference is permanent deletion. It re-runs the health check before moving anything and re-checks each file (still an orphan, unchanged, still old enough) just before moving it. It is blocked while the feed list is empty and disabled while the check is unavailable or a refresh, import, migration or repair runs. A failed file does not stop the rest.

The old `.rss-dashboard-data` folder gets its own row, only when neither storage setting uses it, moving only `data.json`, `user-state.json` and generated-name shards, and removing its folders only when empty. It follows the same 7-day rule.

## Consequences

### Benefits

- Every move is recoverable, and a stale report cannot move a file that has since been matched or changed.

### Trade-offs

- Synced folders propagate the move to other devices; the confirmation says so.
- Recently synced orphans stay for a week; users can run cleanup again later.
- Existing `trashVaultFile` follows the user's deletion preference, so cleanup trashes by adapter instead.

## Considered options

- **A timestamped quarantine folder** needs its own restore and delete screens, keeps using space, and might sync.
- **Choosing files one by one**: names are IDs that mean little to users.
- **Searching the whole vault** could flag personal files or deliberate backups.

## Related

- [ADR 0055](0055-report-shard-mismatches-without-cleanup.md)
- [User guide](../user/storage-vault-shards-guide.md)
