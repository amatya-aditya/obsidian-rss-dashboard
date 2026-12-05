# ADR 0046: Use Per-PR Changelog Fragments

- **Status:** Accepted
- **Date:** 2026-12-04
- **Issue:** [#901](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/901)

## Context and problem

Every pull request edited the shared `CHANGELOG.md` Unreleased section. This
caused avoidable merge conflicts and left release-time reconciliation to a
manual search for missing, duplicate, or unlinked entries.

## Decision

Each user-visible PR supplies a Markdown fragment under `changelog/`, named
`<issue>-<slug>.md`. YAML frontmatter records one supported type (`feature`,
`fix`, or `developer`) and the canonical issue URL; the body contains the
release-note entry. CI requires a valid changed fragment or the explicit
`changelog: none` PR label. Only one active fragment may refer to an issue.

At release cut, a repository command validates and compiles active fragments
into the existing `CHANGELOG.md` section format, preserving issue links and
archiving the consumed sources under `changelog/archive/<version>/`. The
generated changelog remains the consolidated granular record. Public release
summaries and What's New notes remain curated by hand.

Stabilization fragments belong to their `release/x.x.x` branch and are
forward-ported with the finalized release result, without duplicating an
active fragment on `dev`.

## Consequences

- Concurrent PRs edit separate files, reducing shared-file conflicts.
- CI can validate issue attribution and prevent silent omission.
- Contributors maintain one additional file per user-visible issue.
- Release compilation is repeatable, while editorial deduplication and public
  summaries remain human-reviewed.

## Considered options

- Continue editing `CHANGELOG.md` directly: rejected because it preserves the
  conflict and reconciliation problem.
- Use commit-message parsing or release automation: rejected because the
  project does not require conventional commit prefixes or release-please.
- Delete consumed fragments: rejected in favor of keeping attributable
  release inputs archived by version.

## Related

- [Issue #901](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/901)
- [Release notes workflow](../development/release-notes-workflow.md)
