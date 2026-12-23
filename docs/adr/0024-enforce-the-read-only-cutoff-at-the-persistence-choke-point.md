# ADR 0024: Enforce the 3.0 read-only cutoff at the persistence choke point

> **What is an ADR?** An Architecture Decision Record explains an important
> product or technical decision, why it was made, and the alternatives considered.
> See the [ADR index](README.md) to browse all project decisions.

## Status

accepted

Decided in
[#1078](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1078), which
also carries the slice plan for carrying it out.

## Date

2026-10-14

## Context and problem

[ADR 0006](0006-deprecate-legacy-json-and-shard-storage-v1.md) decided that
Legacy JSON and Shard storage v1 become read-only at 3.0, that migration to v2
stays available through a frozen one-way importer, and that the deprecated write
paths are removed. It did
not say how the read-only state is enforced, or how the importer coexists with
it.

Two properties of the current code make that an open decision rather than an
implementation detail. Nearly every write funnels through a single path —
`SettingsStore.saveSettings` to `FeedStorageRepository.persistSettings` — so
enforcement can live in one place. But `SettingsStore.loadSettings` can also
persist without any user command (after normalization, migration, saved-path
cleanup, or folder repair), and `AutoBackupCoordinator` writes a final snapshot
on unload. A cutoff that only blocks user commands would leak writes on load and
shutdown.

There is also a chicken-and-egg problem. The frozen importer migrates _from_ a
deprecated mode and therefore must write at the exact moment the vault is
read-only.

## Decision

**A deprecated vault freezes entirely.** While feed storage is on Legacy JSON or
Shard storage v1, no generic persistence occurs at all — feed content, article
state, and unrelated preferences alike. Preference changes made while read-only
are not persisted and are lost on quit.

**Generic persistence is frozen by the runtime predicate on the storage mode**
at the persistence choke point. The same predicate also guards operations that
can mutate live state, warm caches, or write outside ordinary settings
persistence; each check belongs at the narrow shared operation boundary that
covers its callers. UI controls remain available and return silently before
mutation, with two exceptions. A legacy `data.json` or user preferences import
that finds storage blocked after the user confirmed it says that nothing was
saved, as does a legacy import that finds it blocked once the file is read
([#2127](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2127)).
A bundle import that finds storage blocked after the user confirmed says that
the import was canceled and nothing was changed.
This is not a build-time flag or a version comparison: users below
the 3.0 floor never receive the release, so the plugin never straddles the floor
and needs no `requireApiVersion` activation. The predicate remains after the
deprecated write paths are removed so the contract stays provable at the seam.

**Read-only is its own state**, distinct from `settingsLoadFailed`, which means
"the load failed, so writes are suppressed". It carries its own signal and its own
UI.

**The invariant covers the load and unload paths**, not only user commands: the
load-time saves, the metadata write, folder-path repair, and the unload snapshot
are all suppressed.

**The frozen importer is an explicit exemption.** It takes captured state in and
writes through a narrow v2-only adapter, and it does not call the gated
persistence path. This is what keeps migration possible while the vault is
read-only.

**Export is unaffected and carries the last saved source state.** Migration and
portable export include saved read marks and the last saved playback position;
session read marks do not change and session playback progress is discarded.
The settings snapshot captured after load is the source for both operations.

### Amendment, 2026-12-22

Settings rows no longer stay available. On the native settings pages, a row that
would write is disabled while storage is read-only, and its description ends with
"Unavailable while vault storage is read-only." A page drawn before storage
became blocked refuses the write when the user tries it. Actions that write
nothing, such as export, stay available. Controls outside Settings still return
before mutation, as decided above. The freeze itself is unchanged.

## Consequences

### Benefits

- Generic persistence has one invariant at its choke point; focused guards at
  shared operation owners cover side effects that occur before persistence.
- The load and unload write paths are covered by construction, which a
  per-command gate would have missed.
- Migration survives the cutoff without keeping the deprecated write paths alive.

### Trade-offs

- A user who changes a preference while read-only loses it on quit. The
  persistent guidance states that session changes are not saved.
- The predicate outlives the write paths it was introduced to gate. A future
  reader will wonder why a mode with no write path still has a write guard; this
  record is the answer.
- The importer needs a route that bypasses the invariant, which is a deliberate
  exception to an otherwise absolute rule and must be enforced by the importer's
  import allowlist rather than by convention.

### Existing users and data

Users below the 3.0 floor never receive 3.0 and keep writable deprecated modes
with the staged 2.x prompt. No compatibility path is needed or provided for them
inside 3.0. See
[ADR 0052](0052-set-the-3-0-obsidian-floor-at-1-13-4.md), which replaced
[ADR 0023](0023-set-the-3-0-support-floor-at-obsidian-1-11-5.md) and sets the
floor at Obsidian 1.13.4.

## Considered options

### Block writes at each command or view entry point

Rejected. Duplicating checks across commands and views spreads the invariant
widely and cannot see load-time or unload writes. Shared operation owners still
guard actions that mutate before the persistence gate or write directly to other
storage.

### Allow a separate safe persistence contract for preferences

Rejected. The Legacy path serializes the whole live settings object, so any
surviving write is a legacy-format write. A split contract would oblige every
caller to be classified as data or preference, and would create a second v2 write
route beside the importer — reintroducing the multi-path complexity the cutoff
exists to delete.

### Make read-only structural only, with no runtime predicate

Rejected. Once the write paths are deleted, "read-only" would be an inference from
missing code rather than a property under test. Keeping the predicate costs
nothing and keeps the contract assertable.

### Exempt the importer only by convention

Rejected. An undocumented bypass of an absolute invariant is exactly the kind of
thing a later refactor removes. The exemption is recorded here and enforced by the
importer's import allowlist.

## Related

- [ADR 0006 — Deprecate Legacy JSON and Shard storage v1](0006-deprecate-legacy-json-and-shard-storage-v1.md)
- [ADR 0052 — Set the 3.0 Obsidian floor at 1.13.4](0052-set-the-3-0-obsidian-floor-at-1-13-4.md)
- [ADR 0023 — Set the 3.0 support floor at Obsidian 1.11.5](0023-set-the-3-0-support-floor-at-obsidian-1-11-5.md) (superseded by ADR 0052)
- [Plan: Slice the ADR 0006 read-only cutoff into an implementable spec](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1078) — the plan of record
- [Glossary: Storage](../../CONTEXT.md#storage)
- [ADR 0053 — Preserve the source through the Shard storage v2 cutover](0053-preserve-source-through-v2-cutover.md)
