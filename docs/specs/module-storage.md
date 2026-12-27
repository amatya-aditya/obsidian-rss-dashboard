---
id: module-storage
type: submodule-design
status: draft
title: Service area — storage and user state
parent: architecture
---

# Service area — storage and user state

## Responsibility

Hydrate the plugin's persisted model from three storage modes and persist it in
Shard v2, merge a synced metadata file against a device-local ancestor, and keep article
user state durable, journaled, and garbage-collected safely.

Entry points: `FeedStorageRepository`, `hydrateFeedStorage` / `persistFeedStorage`
(`feed-storage-runner.ts`), `feed-storage-shard`, `shard-baselines`,
`own-write-record`, `metadata-location`, `storage-json`,
`storage-bundle-parsers`, `UserStateStore`, `UserStateJournal`,
`article-state-journal`, `SavedArticleAssociationService`. `SettingsStore`
belongs to [the shared kernel](./module-shared-kernel.md); this area owns the
shard and user-state machinery it calls.

## Boundary

It calls portability (the OPML backup path) and utils; it must not import any
UI module. Its two mutual edges — storage ↔ user state and storage ↔
portability — are intentional and stay acyclic at file level: no runtime
service cycle exists today.

## Invariants

- **Positive evidence only.** Article state is removed on a validated shard
  read or an explicit feed removal, never on absence alone
  ([ADR 0010](../../docs/adr/0010-hydration-gated-user-state-garbage-collection.md)).
- **The journal is device-local** and lives outside the metadata folder, with
  per-device checkpoints (schema v5). It is the merge input, not a synced
  artifact. The device ID is random and kept in Obsidian's local storage, never
  in a vault file, so two devices cannot sync into one ID
  ([#2126](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2126)).
- **A damaged `user-state.json` is restored, a missing one is not.** `user-state-copies`
  keeps two older copies beside the journal. A missing file may still arrive
  through sync, so replacing it is the user's choice. A save after a restore
  first loads a usable file that has arrived since
  ([#2268](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2268)).
- **Change detection is by content, never by timing** (`own-write-record`),
  and shard baselines are deferred until a save asks for them.
- **Settings sync is a three-way merge** against a device-local ancestor of
  content hashes; only feeds and folders merge per entry
  ([ADR 0036](../../docs/adr/0036-merge-a-synced-data-json-against-an-ancestor.md),
  [ADR 0027](../../docs/adr/0027-merge-imported-settings-one-group-deep.md)).
  An ancestor is seeded only on a device's first load.
- **A deleted feed stays deleted on every device**: a record of deletes and
  restores in `data.json` decides, over any edit of the feed
  ([ADR 0060](../../docs/adr/0060-share-a-record-of-deleted-feeds.md)).
- **A deleted folder stays deleted on every device**: the same record holds it,
  and a feed that another device put in it is kept outside it
  ([ADR 0062](../../docs/adr/0062-put-deleted-folders-in-the-record-of-deletes.md)).
- **The playback queue merges by the time of each change**: `playbackQueue` in
  `data.json` is joined with a device-local copy on load, never taken from one
  side whole. An episode that was added automatically counts as added when it
  was published, so a removal on another device is always the later change
  ([ADR 0063](../../docs/adr/0063-keep-the-playback-queue-in-the-settings-file.md)).
- **Playing time has one file per device**, `playing-time/<device ID>.json` in the
  metadata folder. A device writes only its own, and a reader adds them together
  ([ADR 0064](../../docs/adr/0064-keep-playing-time-in-one-file-per-device.md)).
- **Article-state writes are batched on a fixed window**: a 2 s flush that is
  not restarted by later changes, a 25-change threshold, and 500 ms coalescing
  for playback progress. A write path that bypasses the queue breaks the
  flush contract.
- Storage placement follows the mode: Shard v2 keeps per-feed content shards
  plus a separate `user-state.json`
  ([ADR 0004](../../docs/adr/0004-split-article-state-from-feed-content-in-shard-storage-v2.md)).
- The one-time marker for an exclusion rule's read action is article state.
  Persist it beside `read` so a later manual unread is not re-applied on reload.

The concrete modes and their file layout are in
[the feed data lifecycle](../development/data-flow.md).

## Known gaps

Two retired modes remain readable. `legacy-json` and `vault-shards` load and
display, but the 3.0 cutoff suppresses every write to them
([ADR 0006](../../docs/adr/0006-deprecate-legacy-json-and-shard-storage-v1.md),
[ADR 0024](../../docs/adr/0024-enforce-the-read-only-cutoff-at-the-persistence-choke-point.md)).
`migrateDeprecatedVaultToV2` (`feed-storage-importer.ts`) migrates them to `vault-shards-v2`; there is no way back. A
change to hydration must still handle all three modes.
