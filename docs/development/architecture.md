---
id: architecture
type: architecture-design
status: draft
title: Architecture guardrails, module map, and enforced invariants
parent: goals
references: [decisions]
tags: [architecture]
---

# Architecture Guardrails

`main.ts` is the plugin composition root. Its long-term role is Obsidian
lifecycle integration, module construction and wiring, registration, startup
and shutdown orchestration, and thin compatibility delegation. Feature logic,
persistence implementations, migrations, UI construction, and substantial
state machines belong behind focused module interfaces under `src/`.

These guardrails stop new drift after the monolithic files were broken up
([#436](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/436)).
They are not extraction mandates. The function-length and complexity backlog
is cleared
([#1094](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1094)),
so those two rules now hold with no recorded exceptions.

## Module map

This document owns the rules every module obeys. Each module spec owns its own
responsibility and boundary, and is linked here rather than summarised twice.

- **Composition root:** `main.ts` ([spec](../specs/module-composition-root.md)).
- **Service areas:** [feed ingestion and refresh](../specs/module-feed-ingestion.md),
  [storage and user state](../specs/module-storage.md),
  [article enrichment](../specs/module-enrichment.md),
  [saving to notes](../specs/module-saving.md),
  [portability](../specs/module-portability.md),
  [integrations](../specs/module-integrations.md),
  [sidebar and filtering](../specs/module-sidebar-filtering.md), and the
  [shared kernel](../specs/module-shared-kernel.md).
- **Presentation packages:** [views](../specs/module-views.md),
  [components](../specs/module-components.md), [modals](../specs/module-modals.md),
  [settings UI](../specs/module-settings-ui.md), [discover](../specs/module-discover.md),
  [hotkeys and commands](../specs/module-hotkeys-commands.md), and
  [styles](../specs/module-styles.md).
- **Shared floor:** [utils](../specs/module-utils.md) and [types](../specs/module-types.md).
- **Cross-cutting records:** the [feed data lifecycle](./data-flow.md),
  the [domain vocabulary](../../CONTEXT.md), the [UI design spec](./design-spec.md),
  and the [decision index](../adr/README.md).

## Architecture Preflight

Before a meaningful implementation change, identify:

- the module that owns the behavior and the files likely to change;
- whether the change introduces a new responsibility or crosses an existing seam;
- whether a touched function is suppressed in
  `scripts/eslint-suppressions.json`;
- whether the change adds coupling, a runtime cycle, or an import of `main.ts`;
- whether any `main.ts` change is composition/delegation or implementation.

Tiny, local changes need only a sentence when none of these signals apply.
When ownership is unclear, prefer a small interface that gives callers useful
behavior without exposing the plugin class or a cluster of pass-through modules.

## Enforced Checks

Every check below fails the build. Test files and `test_files/stubs/` are
never measured.

| Check                        | Where                           | Fails when                                                                                 |
| ---------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------ |
| `main.ts` importer ratchet   | `npm run check:architecture`    | A new production module imports `main.ts`, or an allowance is no longer needed             |
| Service dependency direction | `npm run check:architecture`    | A service imports a view, component, modal, settings module, or `main.ts`                  |
| Utils dependency direction   | `npm run check:architecture`    | A util newly imports a service, UI, settings or `main.ts`, or an allowance is not needed   |
| Runtime-cycle ratchet        | `npm run check:architecture`    | A new runtime import cycle appears, or an allowance is no longer needed                    |
| Function length              | ESLint `max-lines-per-function` | A function in `main.ts` or `src/` exceeds 150 lines, not counting blank lines and comments |
| Complexity                   | ESLint `complexity`             | A function in `main.ts` or `src/` exceeds cyclomatic complexity 20                         |
| Characterization tests       | CI, `refactor/*` PRs only       | A `*.characterization.test.ts` file is modified, deleted, or renamed                       |

`check:architecture` runs in `check:compliance`, so it is part of
`npm run build:validated` and CI. `check:architecture` also prints
two non-failing observations: production files over 1,000 lines and functions
with more than 5 parameters.

### Removed: file line ratchets

File-size ratchets have been removed, and `scripts/architecture-baseline.json` lists none. They blocked routine bug fixes based on arbitrary line-count ceilings. ESLint’s max-lines-per-function and complexity rules still constrain oversized functions, while the importer, dependency-direction, and runtime-cycle ratchets continue to protect main.ts’s role as the composition root.

The script can still read a `fileMaxLines` entry, and its PASS line still names the check.

### ESLint suppressions

`scripts/eslint-suppressions.json` is the ledger of functions allowed to break
the length or complexity limit, as a count per file and rule. It is `{}`: the
burn-down
([#1094](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1094))
cleared every entry, so `main.ts` and `src/` have no exceptions. `npm run lint`
still passes the file with `--suppressions-location`, and so do the pre-commit
hook and the commit-message check. Keep the file and the flag: with the file
missing, ESLint exits 2 ("The suppressions file does not exist"). Any new
violation fails lint, and a new entry is an exception (see below).

The file stays out of the repo root on purpose. The Obsidian community
directory scanner lints the default branch (`master`) without loading
`eslint.config.mjs`, so it never runs these two rules. A root
`eslint-suppressions.json`, which ESLint loads automatically, would look
entirely unused to it, and the scanner rejects the release and delists the
plugin.

Never add suppressions by hand or with `--suppress-all` or `--suppress-rule`
to make a change pass. Split the function instead. Recording one is an
exception (see below). `npm run lint:prune` stays available for the day an
approved exception is later removed.

### Characterization tests

A characterization test pins current behavior, bugs included, before a
refactor. Name it `*.characterization.test.ts` and keep it in the matching
`test_files/unit/` folder. Mark a pinned bug with
`// BUG: pinned, see #<issue>`.

On a pull request from a `refactor/*` branch, CI runs
`scripts/check-characterization-tests.mjs` against the PR base. Adding a
characterization test, copying one, or renaming a test to the suffix is
allowed; modifying, deleting, or renaming one away fails. If pinned behavior
must change, do it in a separate, non-refactor PR first.

## Refactor Commits

A refactor PR ([#436](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/436))
has two commits, and each one must build: the pre-commit hook lints the staged
files and runs their related tests. Run the gates after each commit.

1. **Move only.** Add the new module as an unused, verbatim copy of the code
   it takes over. Callers and the originals stay untouched.
2. **Wiring.** Switch the callers to the new module, delete the originals,
   remove any `main.ts` importer or cycle allowance that is no longer needed,
   and prune suppressions.

Reviewers read the pair with `git diff --color-moved`, so the move commit
shows up as moved lines and the wiring commit carries every real edit.

### Over-limit functions

Suppressions are a count per file and rule, so a suppressed function stays
suppressed only in its original file. Moved verbatim into a new file, it is a
new violation and the pre-commit hook rejects it. The move commit splits an
over-limit function along its existing blocks, each one moved verbatim into a
function under the limits. Keep the edits to the ones the split forces: in
[#467](https://github.com/amatya-aditya/obsidian-rss-dashboard/pull/467), the
per-item loop body became a function, so its `continue` became `return`. The
ticket names each over-limit function and its planned split up front.

### Shared helpers and owner state

- **Helpers both sides use** move to a leaf module that imports neither side.
  That avoids an import cycle and keeps a module-level singleton single. In
  #467, `cloneJson` and `withSyncNonce`, with its sync-nonce counter, moved to
  `src/services/storage-json.ts`.
- **State the owner keeps** stays with the owner. When one half of a workflow
  must stay behind (hydrate and persist together), pass the new module
  read-only access, such as a `ReadonlyMap`, rather than moving or copying the
  state. Confirm the owner never reassigns the field, or the new module keeps
  reading the old object.

### Allowances and suppressions

Both go in the wiring commit. If the refactor removes a `main.ts` import or a
runtime cycle, delete its entry from `scripts/architecture-baseline.json`;
`npm run check:architecture` fails while a stale allowance remains. The
suppression ledger is empty, so
there is nothing to prune; if an approved exception ever lands there, run
`npm run lint:prune` and confirm it touched only the target file's entries.

## Exceptions

Expanding an importer, cycle, or utils upward-import allowance, or adding an ESLint suppression, is an architecture exception. It needs a stated
justification in the PR description, approved by a maintainer: the
responsibility being added, why the existing seams cannot own it, and the
follow-up issue that restores the guardrail.

A baseline correction, where the baseline is regenerated because it was
measured against a different base, is recorded in the commit message rather
than treated as an exception.

## Change Report

For a change report relative to a Git ref, run:

```bash
npm run check:architecture -- --base HEAD
```

Use the branch merge-base instead of `HEAD` when reviewing a committed branch.
Report the line deltas of the changed production files, parameter-count crossings, new
`main.ts` importers, dependency-direction results, and runtime-cycle results
at handoff, for example:

```text
changed production files: 1
  src/components/sidebar.ts: -74
new threshold crossings: 0
new main.ts importers: none
new runtime cycles: none
```

For documentation-only or tiny local changes, state why the report is not
applicable.

## Dependency Direction

The current source graph supports this enforced rule:

```text
views / components / modals / settings -> services -> utils / types
```

Services may collaborate with other services and depend on utilities and types.
They may not import views, components, modals, settings, or `main.ts`.
Utilities may not import any of those or a service, except for the existing
imports listed under `allowedUtilsUpwardImports` in
`scripts/architecture-baseline.json`.
Production modules outside `main.ts` should move toward narrow interfaces
instead of importing `RssDashboardPlugin`; the existing importer list is
ratcheted so it can shrink but not grow.

This is deliberately not a universal layer model. Some UI modules collaborate
across their directory labels, and `domain-icon-helpers.ts` currently spans
utility, parser, and settings concerns. Add a dependency rule only after the
source graph demonstrates a stable seam.

## Interpreting Size and Complexity

The limits are prompts for architectural review, chosen near the
repository's upper tail: at the 2026-09-12 baseline they flagged about 1.4%
of functions by size and 1.2% by complexity. A limit being hit should lead to
these questions:

1. Does the module still have one coherent responsibility?
2. Is its interface smaller and easier to use than its implementation?
3. Is mutable state forming a hidden workflow or state machine?
4. Can behavior be tested directly through the module interface instead of
   through `RssDashboardPlugin` or private implementation details?
5. Would splitting improve locality, or merely create pass-through files?

File size alone cannot answer those questions. A cohesive type catalog may be
large without being a god object, while several small modules in a runtime
cycle still represent architectural debt.

## Known gaps and limits

Confirmed limits of the current shape. They are recorded here because each one
spans several modules; a module-local gap lives in that module's spec.

- **Tests run against a hand-written Obsidian stub.** Real-Obsidian behavior is
  verified by attended manual passes, not by CI
  ([ADR 0014](../adr/0014-obsidian-test-stub-fidelity.md),
  [ADR 0035](../adr/0035-test-real-obsidian-sync-in-the-real-vault.md)).
  Coverage thresholds are 55% lines, 45% branches, 50% functions.
- **The `main.ts` couplings are ratcheted, not gone.** 16 modules may import the
  plugin class: 1 at runtime (the settings tab), 15 as types. Two runtime
  cycles are allowed — `dashboard-view ↔ reader-view` and
  `main ↔ settings-tab`. The lists may shrink, never grow.
- **Two storage modes are read-only.** The plugin still loads `legacy-json` and
  `vault-shards`, but writes only `vault-shards-v2`
  ([ADR 0006](../adr/0006-deprecate-legacy-json-and-shard-storage-v1.md),
  [ADR 0024](../adr/0024-enforce-the-read-only-cutoff-at-the-persistence-choke-point.md)).
  Migration to v2 is one-way. A change to loading or to the read-only gate has to
  hold in all three modes.
- **Integrations are deliberately partial.** YouTube Data API metadata
  ([ADR 0040](../adr/0040-defer-youtube-data-api-pending-compliance.md)) and Reddit
  feed authentication are not built. FreshRSS has a client that pulls
  subscriptions and articles
  ([ADR 0054](../adr/0054-pull-freshrss-content-one-way-in-3-0.md)) and, only
  when the user turns it on, exchanges read and starred state
  ([ADR 0061](../adr/0061-sync-read-and-starred-with-freshrss-on-request.md));
  starred import stays separate.

## Architectural Lessons

Keep permanent prevention rules in this document and incident history under
`docs/archive/investigations/`. When an incident reveals a reusable lesson,
record its history as **Trigger -> Failure -> Prevention -> Validation**, then
promote only the stable prevention and validation rules here.
