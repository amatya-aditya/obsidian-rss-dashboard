# Sync V3 implementation inventory and deferral

Date: 2026-12-07

Issue: [#274 — Sync V3 (replicated-v3)](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/274)

## Disposition

Sync V3 is deferred indefinitely. It remains an experimental, opt-in implementation on `feat/sync-v3`; it has not shipped or merged into current `dev`. The branch is preserved as a reference, not treated as a merge-ready candidate.

The reason is operational evidence from 2.8: no sync complaints have been reported, and a new user confirmed that sync worked reliably on 2.8.1. That lowers the urgency of a large, higher-risk storage-mode change. It is a useful signal from reported use, not proof that every V2 failure mode described in #274 has disappeared.

Reconsider this work if a reproducible cross-device data-loss or sync-reliability failure appears, or if renewed user demand justifies the additional storage mode. Start any continuation from current `dev` and revalidate the integration and multi-device behavior.

## What exists on the branch

The branch tip reviewed for this record is [`08d9442b`](https://github.com/amatya-aditya/obsidian-rss-dashboard/commit/08d9442bd63cc397b5aa2901dfc134fe666fce08), dated 2026-09-16. It contains the Sync V3 implementation, onboarding and storage settings, documentation, and unit tests. The core implementation lives in `src/services/sync-v3-storage.ts`.

- Each device writes its own replica files under `rss-dashboard-data/sync-v3/`; devices merge received replicas instead of replacing one shared state snapshot.
- Hybrid logical clocks order operations by wall time, counter, then device ID.
- Article state is keyed by feed and article identity, stores explicit `false` values, and preserves deletions as tombstones.
- Feed refresh content is isolated in the local-only `.rss-dashboard-cache-v3` runtime cache.
- Primary-device creation, joining devices, epoch/seed handling, and experimental onboarding confirmation are implemented.
- Storage health reporting detects invalid or conflicting files; recovery exports a backup first and then re-adopts or re-derives local state without rewriting another device's replica.
- The branch includes Sync V3 service and UI tests plus a manual multi-device walkthrough.

The issue history records a full automated validation run on 2026-09-16: 210 test files and 2,042 tests, ESLint, TypeScript, platform checks, and production build passed on the then-current rebased branch. That evidence is historical. The branch is now substantially behind `dev`, and the issue's last readiness note still called for a full independent code review and real multi-device manual verification. Neither should be inferred as passed for current `dev`.

## Relationship to the 2.8 reliability work

The 2.8 line includes targeted V2 sync reliability improvements, including per-entry merging of arriving feed/config changes against a device-local ancestor ([#1452](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1452)). That reduces a demonstrated lost-feed-edit case. Sync V3 was designed to cover a broader set of possible issues, including concurrent article-state updates, cross-feed GUID collisions, explicit unread state, deletion persistence, and refresh write isolation.

The current decision is therefore to defer the extra mode based on the lack of complaints and the successful 2.8.1 report, while retaining #274 and the branch as the path to revisit if evidence or demand changes.
