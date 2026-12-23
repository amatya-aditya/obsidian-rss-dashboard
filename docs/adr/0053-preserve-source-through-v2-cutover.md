# ADR 0053: Preserve the source through the Shard storage v2 cutover

> See the [ADR index](README.md) for other project decisions.

## Status

accepted

## Date

2026-12-14

## Context and problem

[ADR 0006](0006-deprecate-legacy-json-and-shard-storage-v1.md) retains a one-way migration for users whose vault becomes read-only at the 3.0 storage cutoff. [ADR 0024](0024-enforce-the-read-only-cutoff-at-the-persistence-choke-point.md) gives that migration a dedicated v2 write path. The former migration rewrites Shard v1 files in place and persists the new metadata before writing the separate article state. If Obsidian closes partway through, restoring the old mode in memory cannot recover what was on disk.

The startup file has two roles. In some vaults it contains the original settings and may contain the original articles. After a migration it can instead point to the new v2 metadata. The importer needs to account for both roles before changing what Obsidian will load on restart.

## Decision

The frozen importer writes and verifies a complete Shard storage v2 dataset in a user-confirmed destination separate from the source. It switches the vault to v2 only after the shards, metadata, and article state are ready. When the startup file contains source data, the importer first keeps an exact, recoverable copy of it. Source data remains available after a successful migration. A restart during the final switch must load either the readable original dataset or the complete v2 dataset.

Migration stops if expected source data is missing or unreadable. The user can retry once it is available, or export the readable data with an explicit indication that the bundle is incomplete. Migration and portable export carry the last saved source state, including saved read marks, playback position, and preferences. Session changes are excluded: read marks do not change during the session, and playback progress from the session is discarded. A portable export from either deprecated mode can be restored into a writable v2 vault.

The recommended visible destination is `RSS Dashboard/Feed storage/`. A vault using hidden storage is offered a separate hidden destination by default and can explicitly choose visible storage. The migration shows the destination before writing and rejects locations that overlap the source or contain another dataset. This policy applies to migrations. [#319](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/319) owns new-install defaults.

For a synced vault, initiate migration on one device. A receiving device that sees the new location before the necessary files arrive waits for the data and keeps writes paused. It must never initialize an empty replacement dataset because files are still syncing.

### Amendment, 2026-12-22

The migration window now shows the destination in **New storage folder** and lets
the user change it ([#2113](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2113)).
A vault whose source folder is hidden is offered `.rss-dashboard-data-v2`, with a
note that many sync tools skip hidden folders and a button for the visible
folder. Any other vault is offered `RSS Dashboard/Feed storage`, or
`RSS Dashboard v2/Feed storage` when the first overlaps the current storage. The
folder cannot overlap the current storage or the Obsidian config folder.

## Consequences

- Migration needs space for a separate v2 dataset while the old data is retained.
- The final switch needs a tested recovery path for interruption. Completing the destination writes alone is insufficient if interruption can leave the startup file unusable.
- A visible folder can become eligible for Obsidian Sync. Actual syncing depends on device settings and folder exclusions. See [Obsidian Sync settings](https://help.obsidian.md/sync/settings).
- A verified migration defect can justify a narrowly reviewed importer fix and a new regression case. The original test cases and samples from a released 2.x build continue to pin the migration contract.

## Related

- [#2113 — Show and confirm the migration destination](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2113)
- [ADR 0024 — Enforce the 3.0 read-only cutoff at the persistence choke point](0024-enforce-the-read-only-cutoff-at-the-persistence-choke-point.md)
- [#1078 — Storage cutoff plan](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1078)
- [#1700 — Storage cutoff implementation](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1700)
