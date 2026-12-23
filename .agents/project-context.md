# RSS Dashboard Project Context

Use this file to orient implementation planning. `AGENTS.md` and its required
references remain authoritative for repository policy.

## Product

RSS Dashboard is an Obsidian community plugin for subscribing to, parsing,
reading, organizing, and saving RSS, Atom, JSON Feed, podcast, YouTube, and
related content. It runs on desktop and mobile, supports popout windows, stores
user state locally or in vault-backed storage modes, and is subject to Obsidian
community-plugin review and audit requirements.

Public listing and review status:
<https://community.obsidian.md/plugins/rss-dashboard>

## Repository Map

- `main.ts`: composition root for plugin lifecycle, module wiring, registration,
  startup/shutdown orchestration, and thin compatibility delegation.
- `src/services/`: feed parsing, storage, saving, synchronization, and integrations.
- `src/views/`, `src/components/`, `src/modals/`, `src/settings/`, `src/discover/`: user-facing behavior.
- `src/commands/` and `src/hotkeys/`: command palette commands and keyboard shortcuts.
- `src/release-notes/`: curated What's New notes embedded in the bundle.
- `src/i18n/`: translated interface text.
- `src/types/` and `src/utils/`: shared contracts and utilities.
- `src/styles/`: source CSS compiled into the release stylesheet.
- `test_files/unit/`: tests organized to mirror the production source areas.
- `docs/development/`: compliance patterns, data flow, testing, and release workflow.
- `docs/user/`: user guides, the source of the wiki; update the matching page with
  every user-visible change and follow `docs/development/wiki-style-guide.md`.
- `docs/planning/`: supporting documents that serve more than one issue, the
  public roadmap, and dated drafts awaiting an issue. The plan itself lives in
  its issue body.
- `docs/archive/`: indexed historical plans and investigations.
- `docs/adr/`: durable architectural decisions that remain discoverable by status.
- `docs/releases/`: consolidated, public-facing summaries produced at release cut.

## Sources of Truth

Read the files required by `AGENTS.md` before changing code or tests. Consult
these additional documents only when their area is affected:

- `CONTRIBUTING.md` and `docs/development/compliance-patterns.md`: audit-sensitive implementation rules.
- `docs/development/plugin-scorecard.md`: local audit history and current public-status snapshot.
- `docs/development/data-flow.md`: feed refresh, merge, retention, and persistence behavior.
- `docs/development/architecture.md`: module ownership, composition-root policy,
  dependency direction, architecture preflight, and executable ratchets.
- `docs/user/concepts/Storage-modes.md`: storage modes and sync-facing behavior.
- `docs/SECURITY.md`: external-domain, clipboard, and vault-access disclosures.
- `docs/development/obsidian-settings-reference.md`: settings UI patterns.

When prose conflicts with an executable repository gate, do not weaken or
suppress the gate. Follow `eslint.config.mjs`, `npm run check:compliance`, and
the scripts they invoke, then reconcile stale documentation within the task if
it is in scope.

## Change Workflow

Use `$work-on-rss-dashboard-change` for user-visible features, bug fixes, and
GitHub issues. The skill defines intake, risk classification, TDD, conditional
Obsidian review gates, staged validation, changelog linking, plan closure, and
manual testing. The plan for accepted work lives in its issue body: read
`docs/planning/README.md` before adding anything to `docs/planning/`, and keep
the issue body current as implementation decisions change. New ideas use dated
draft names; accepted implementation work receives a canonical GitHub issue
before coding begins.

Keep fast feedback targeted during implementation. `npm run build` creates
the production bundle. GitHub Actions runs `npm run build:validated` (the full
compliance, lint, type-check, and production-bundle gate) and the complete unit
suite on every pull request, drafts included; do not repeat them locally.

When discovering connected tools, filter by tool name first and inspect full
descriptions or schemas only for shortlisted candidates. Avoid broad discovery
queries whose generic description matches return unrelated tool definitions.

Manual validation (Obsidian desktop over CDP, the Android emulator, FreshRSS
gates): read `docs/development/fixture-vault.md` and its `fixture-vault/cdp-*.md` pages, and
`docs/development/freshrss-android-validation-runbook.md` first, and drive the
app with `scripts/obsidian-cdp.mjs` rather than a new helper.

For user-visible work, record the granular issue-linked entry in a
`changelog/<issue>-<slug>.md` fragment when the behavior is complete;
`CHANGELOG.md` is generated from those fragments and must not be edited on a
feature or fix branch. Consolidate the entries for a wider audience in
`docs/releases/<version>.md` only when cutting the release.
After implementation and required validation succeed, reconcile the issue body
with what shipped; there is no plan file to close.
