# ADR 0006: Deprecate Legacy JSON and Shard storage v1

> **What is an ADR?** An Architecture Decision Record explains an important
> product or technical decision, why it was made, and the alternatives considered.
> See the [ADR index](README.md) to browse all project decisions.

## Status

accepted

## Date

2026-09-15

## Context and problem

Three feed storage modes coexist: Legacy JSON, Shard storage v1, and Shard storage v2. [ADR 0004](0004-split-article-state-from-feed-content-in-shard-storage-v2.md) introduced v2 as an opt-in mode and named this proliferation as something to resolve deliberately rather than by letting v1 linger indefinitely.

Keeping every mode commits the project to maintaining three storage code paths, their tests, and their interaction with every future storage change. At the same time, any retirement has to protect users whose vaults are still on an older mode: the plugin must keep running so they can migrate, their data must stay intact, and users who had already dismissed the optional v2 upgrade prompt must not meet the change as unexplained breakage.

We needed to decide whether to retire the older modes, how a vault still on one of them should behave afterwards, and how and when users should be warned.

## Decision

Legacy JSON and Shard storage v1 are deprecated together. Shard storage v2 is the single supported feed storage mode.

Both deprecated modes become read-only when 3.0 ships. A vault still on either mode continues to open and display its articles, but stops writing: no feed refresh, no starring, tagging, saving to vault, or retention. Portable bundle export stays available, so a deprecated vault is never a trap. Read marks do not change during a read-only session. Existing saved notes and podcast audio remain available; playback works, but progress from the session is discarded. Migration and export carry the last saved source state, including saved read marks and playback position. Persistent guidance in Dashboard, Reader, and Storage Settings explains the restriction and offers Migrate and Export; choosing Migrate opens the migration dialog.

At 3.0 the v1 and legacy write paths, storage repair, revert-to-legacy, and their entries in the storage-mode selector are removed. What remains is a frozen one-way importer that reads a legacy or v1 vault and writes v2. It is tested once and then does not change, so migration stays possible indefinitely while live code converges on a single mode. _(Corrected 2026-10-14: storage repair is removed only for the deprecated modes. Repair of Shard storage v2 survives, because the repair tool is not mode-specific machinery and the cutoff gives no reason to remove it. See [ADR 0024](0024-enforce-the-read-only-cutoff-at-the-persistence-choke-point.md).)_

_(Clarified 2026-12-14: [ADR 0053](0053-preserve-source-through-v2-cutover.md) permits a narrowly reviewed importer fix for a verified migration defect. The fix adds a regression case and preserves the original tests and 2.x samples. Routine refactors remain outside this exception.)_

Before 3.0, the optional v2 upgrade prompt is staged from 2.7.0 using a version-aware deferral. That pre-cutoff prompt does not carry into 3.0: deprecated vaults instead show persistent guidance in Dashboard, Reader, and Storage Settings, and the user opens migration by choosing Migrate. Old deferral fields do not determine whether the read-only guidance is shown.

Warning copy names 3.0 as the trigger and no date — "when 3.0 ships, this will stop working."

## Consequences

### Benefits

Live storage code converges on v2, which is what makes a future storage generation tractable: the next one is added alongside one supported mode rather than three.

### Trade-offs

Because 3.0 is cut when its contents are ready, the cutoff has no date. The staged pre-3.0 prompt is therefore keyed to dismissal count rather than to a known final pre-3.0 release, since which release that is cannot be known in advance.

### Existing users and data

- **Before 3.0:** vaults on Legacy JSON or Shard storage v1 keep working normally. From 2.7.0, users see the staged migration prompt described above.
- **At 3.0:** a deprecated vault opens read-only. Its stored data is not modified or deleted; the plugin simply stops writing to it. Read marks remain unchanged, playback progress is temporary, and migration/export carry the last saved source state.
- **Migration path:** migration is one-way, from Legacy JSON or Shard storage v1 to Shard storage v2. The frozen importer keeps it available after the cutoff, and portable bundle export remains available throughout.
- **Compatibility intentionally removed at 3.0:** writing in the deprecated modes, storage repair, revert-to-legacy, and selecting a deprecated mode. _(Corrected 2026-10-14: repair of Shard storage v2 survives; only repair of the deprecated modes is removed. See [ADR 0024](0024-enforce-the-read-only-cutoff-at-the-persistence-choke-point.md).)_
- The old permanent-dismissal flag and staged prompt do not gate the persistent 3.0 banner or its actions.
- The experimental `replicated-v3` work on `feat/sync-v3` is unaffected. It remains opt-in and is not a migration target; deprecated vaults migrate to v2, not to v3.

This decision does not supersede [ADR 0004](0004-split-article-state-from-feed-content-in-shard-storage-v2.md); it resolves the mode proliferation that ADR named as needing deliberate resolution rather than indefinite lingering.

## Considered options

### Leave all three modes in place

Rejected. It commits the project to maintaining three storage code paths, their tests, and their interaction with every future storage change, indefinitely. The confusion it creates compounds with each added mode.

### Refuse to load a deprecated vault

Rejected. The plugin must run in order to migrate, so a hard load failure strands the user. It also reads as breakage rather than as a deliberate change.

### Read-only enforcement

Chosen. The data stays visible and intact, the stop is unmistakable, and nothing more is written into a mode being retired.

### Delete the v1 and legacy read paths entirely at 3.0

Rejected. Any vault that missed the migration window would have no way back. The frozen importer preserves the exit without preserving the maintenance burden.

### Announce a fixed cutoff date, or tie the cutoff to the next release

Rejected. A fixed date cannot be honored, because 3.0 ships when its contents are ready rather than on a schedule. "Next release" is worse: it becomes false as soon as 3.0 slips, and repeating it across several 2.x releases trains users to read the notice as noise. Naming 3.0 as the trigger is vague on timing but never becomes untrue.

### Decouple the cutoff from the rest of 3.0 so it ships on its own schedule

Rejected. A major release is only cut when its contents justify it; the deprecation rides with the FreshRSS work and the 3.0 `minAppVersion` floor raise, so that users absorb one disruption instead of three. _(Corrected 2026-10-14: FreshRSS does not require the floor raise — SecretStorage is reachable behind a `requireApiVersion` guard at 1.8.7. The raise is still cut together with the deprecation; see [ADR 0023](0023-set-the-3-0-support-floor-at-obsidian-1-11-5.md).)_

## Implementation notes

The existing `storageMigrationDismissedPermanently` boolean is replaced by a version-aware `storageMigrationDismissedUntil` setting.

## Related

- [ADR 0023 — Set the 3.0 support floor at Obsidian 1.11.5](0023-set-the-3-0-support-floor-at-obsidian-1-11-5.md) — the floor raise cut with this deprecation
- [ADR 0024 — Enforce the 3.0 read-only cutoff at the persistence choke point](0024-enforce-the-read-only-cutoff-at-the-persistence-choke-point.md) — how the cutoff is enforced, and the frozen importer's exemption
- [ADR 0004 — Split article state from feed content in Shard storage v2](0004-split-article-state-from-feed-content-in-shard-storage-v2.md)
- [Vault Shards storage guide](../user/storage-vault-shards-guide.md) — user documentation for the storage modes
- [Glossary: Storage](../../CONTEXT.md#storage) — defines _Deprecated storage mode_
