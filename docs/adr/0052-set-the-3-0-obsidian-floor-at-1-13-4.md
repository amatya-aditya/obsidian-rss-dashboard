# ADR 0052: Set the 3.0 Obsidian Floor at 1.13.4

See the [ADR index](README.md) to browse all project decisions.

## Status

accepted

## Date

2026-12-14

## Context and problem

[ADR 0023](0023-set-the-3-0-support-floor-at-obsidian-1-11-5.md) chose
Obsidian 1.11.5 for SecretStorage and deferred native Settings search.
Obsidian 1.13.4 was the first public 1.13 release on desktop and mobile.
It supports native Settings search, encrypted SecretStorage, and incremental
binary writes. Moving to 1.13.4 with the [3.0 storage
cutoff](0006-deprecate-legacy-json-and-shard-storage-v1.md) gives users one
compatibility transition. [Obsidian desktop release](https://obsidian.md/changelog/2026-07-30-desktop-v1.13.4/) ·
[Obsidian mobile release](https://obsidian.md/changelog/2026-07-30-mobile-v1.13.4/)

The same manifest drives install eligibility and version-sensitive linting for
development builds. Once 3.0-only code lands, keeping the last stable manifest
on `dev` would give testers a build that declares support for hosts that lack
the APIs it uses.

## Decision

RSS Dashboard 2.9 retains Obsidian 1.8.7. RSS Dashboard 3.0 requires Obsidian
1.13.4 and ships with working native Settings search. Apply the exact 1.13.4
floor to the 3.0 development build, 3.0.0 prereleases, and 3.0.0 itself.
Subsequent 3.x releases require at least 1.13.4.

Once the maintainer confirms the 2.9 freeze tag and branch handoff, 3.0 work may
land on `dev` during the 2.9 soak. Land the new floor before merging code
that requires it or activates the storage cutoff. Fix 2.9 issues on
`release/2.9.0` and forward-port those fixes to `dev`.
[2.9 release tracker](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1931)

During 3.0 development, the manifest on `dev` declares `3.0.0-dev` and
Obsidian 1.13.4. Only `dev` and PRs targeting it may use this development
version. Keep the marker out of `versions.json` and reject it on `master`
and in release publishing. Use a publishable version at the first 3.0
release-branch cut and require its mapping to match the manifest.
Before uploading release assets, require the tag to match the manifest.

## Consequences

Obsidian hosts below 1.13.4 stay on their latest compatible published 2.x
release. Preserve historical `versions.json` entries, including the 2.9
mapping at 1.8.7. Changing the floor controls which releases a host can
install. The storage cutoff and migration behavior remain governed by
ADR 0006. The 3.0 release notes explain both the new requirement and the
compatible 2.x path. [Obsidian version selection](https://docs.obsidian.md/Reference/Versions)

## Considered options

- **Retain the 1.11.5 floor.** This preserves eligibility for hosts between
  1.11.5 and 1.13.4, but requires maintaining older Settings behavior or
  deferring native Settings search.
- **Retain stable metadata on `dev`.** This keeps the existing branch
  convention, but would require separate metadata for lint and installable
  test artifacts. The manifest on a 3.0 development build needs to state the
  floor that applies to the code it contains.
- **Use `3.0.0` on `dev` before release.** This allows the manifest to
  declare the correct floor but reserves a release version before the
  release-readiness check expects it to appear in the compatibility map.

## Confirmation

[Issue #403](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/403)
tracks release eligibility. Run compatibility checks and lint on the pinned
candidate. Verify install and native Settings search on Obsidian 1.13.4 desktop
and physical mobile, and rehearse the older-host fallback with the candidate
metadata. After publication, record the result of a fresh community-directory
install below 1.13.4 separately from the rehearsal. Keep the issue open until
both the candidate checks and the public fallback check pass.
Use [ADR 0014](0014-obsidian-test-stub-fidelity.md) for any test-stub changes
needed to model observed behavior at the floor.
