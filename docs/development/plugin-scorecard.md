# Plugin Scorecard for RSS Dashboard

https://community.obsidian.md/plugins/rss-dashboard

This document tracks compliance status against the Obsidian Community Plugin audit scorecard.

## Current Public Snapshot

Checked December 7, 2026 against the community scorecard screenshots supplied
for this update. The public listing reports RSS Dashboard version 2.8.1 with
**Health: Excellent** and **Review: Satisfactory**. The latest review reports
30 automated scan results: 7 passed and 23 warnings. It also lists 7 items
under **Other** and 3 disclosures. The **2.8.1 scanner findings** section
below records the observed results and the remediation status tracked in
[#1920](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1920).
Recheck the listing during release, compliance, security, platform, storage,
and audit-remediation work.

Current CSS policy requires zero `!important` declarations in `src/styles/`.
`npm run check:important` enforces this without comment-based exceptions.

## 2.8.1 scanner findings

The community scorecard for 2.8.1 (checked December 7, 2026) reports 23
warnings, 7 passed checks, 7 informational items under **Other**, and 3
disclosures. The findings below transcribe the warning categories and source
locations visible in the supplied screenshots. The disposition column tracks
the fixes in [PR #1922](https://github.com/amatya-aditya/obsidian-rss-dashboard/pull/1922);
they remain pending merge and a community rescan. The settings API warning stays
open on the 2.x line, which keeps its lower minimum Obsidian version, and is
resolved in 3.0.

| Warning                                                                                                                          | Count | Locations                                                                                                                                                              | Disposition for 2.8.1                                                                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------- | ----: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Avoid `:has` because broad selector invalidation can cause performance issues                                                    |    12 | `src/styles/card-view.css:653`; `src/styles/reader-lightbox.css:257`; `src/styles/settings.css:454`, `455`, `499`, `500`, `920`, `927`, `1161`, `1168`, `1185`, `1192` | Replaced with explicit state classes in [#1922](https://github.com/amatya-aditya/obsidian-rss-dashboard/pull/1922); pending merge and community rescan. |
| Unnecessary type assertion                                                                                                       |     4 | `src/services/import-export-service.ts:478`; `src/services/settings-store.ts:946–948`; `src/utils/article-update.ts:51`; `test_files/stubs/obsidian.ts:1390`           | Removed in #1922; pending merge and community rescan.                                                                                                   |
| Replace `lint-staged` with an alternative package                                                                                |     1 | `package.json:68`                                                                                                                                                      | Replaced with `git-format-staged` in #1922. Windows and Ubuntu/WSL smoke checks passed; pending merge.                                                  |
| `PluginSettingTab` does not implement `getSettingDefinitions()`; settings will not appear in Settings search on Obsidian 1.13.0+ |     1 | `src/settings/settings-tab.ts:48`                                                                                                                                      | Resolved in 3.0 (#1982, #2089); not fixed on 2.x. See **Resolved in 3.0: declarative settings** below.                                                  |
| Use `window.setTimeout()` instead of `setTimeout()` for popout compatibility                                                     |     1 | `test_files/unit/sync-simulator.ts:106`                                                                                                                                | Changed to `window.setTimeout` in #1922; pending merge and community rescan.                                                                            |
| Use `.instanceOf(Element)` instead of native `instanceof Element` for cross-window checks                                        |     1 | `test_files/unit/test-toggle-helpers.ts:19`                                                                                                                            | Replaced the native check with a cross-window-safe `closest` method lookup in #1922; pending merge.                                                     |
| Unexpected browser feature `text-decoration` is only partially supported by Obsidian 1.7.4                                       |     1 | `src/styles/settings.css:131`                                                                                                                                          | Replaced the dotted text decoration with a dotted border in #1922; pending merge and community rescan.                                                  |
| Unexpected browser feature `multicolumn` is only partially supported by Obsidian 1.7.4                                           |     1 | `src/styles/tag-color-palette.css:246`                                                                                                                                 | Replaced `column-gap` with `gap` in #1922; pending merge and community rescan.                                                                          |
| Unexpected browser feature `css-display-contents` is only partially supported by Obsidian 1.7.4                                  |     1 | `src/styles/tag-color-palette.css:251`                                                                                                                                 | Replaced `display: contents` with nested grids in #1922; pending merge and community rescan.                                                            |

The 7 passed checks are verified attestations for `main.js` and `styles.css`,
Vault Read, Vault Write, no vulnerable dependencies, no obfuscation detected,
and a byte-for-byte reproduced release `main.js`.

The 7 items under **Other** are four `display()` deprecation notices at
`src/settings/settings-tab.ts:64`, `:70`, `:96`, and `:115`; the extra release
file `rss-dashboard.spdx.json`; Clipboard Access; and Local Storage. The 3
disclosures are the number of network request calls, malware scan not
available, and network requests scan not available.

## 2.7.1 scanner findings and 2.8.0 remediation

The community scanner run for the 2.7.1 release (checked October 11, 2026)
reported five warnings, no errors, and no risks. Four are remediated for 2.8.0
in [#933](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/933)
under the [2.8.0 release tracker #900](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/900);
the fifth was deferred at the time and is resolved in 3.0, as recorded below.

| Warning                                                                                                               | Disposition for 2.8.0                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Two cross-window type checks used native `instanceof` in `test_files/unit/test-dom-polyfills.ts`                      | Remediated in [#933](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/933). The polyfill that defines Obsidian's `instanceOf` now walks the prototype chain instead of using the `instanceof` operator, so it no longer trips `obsidianmd/prefer-instanceof`. Production UI checks that reached a DOM node or `UIEvent` were moved to `.instanceOf(...)` at the same time. |
| `column-gap` in `src/styles/podcast-player.css` was reported as the partially supported "multicolumn" browser feature | Remediated in [#933](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/933). Replaced with the equivalent `gap: 0 8px`.                                                                                                                                                                                                                                                     |
| Build output did not match the released `main.js` artifact                                                            | Remediated in [#933](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/933). The production bundle no longer embeds the git commit, dirty flag, or build time, so a clean `npm run build` is byte-for-byte reproducible and matches CI and a copy with no `.git` folder. Local dev/watch builds keep the full commit and build-time stamp for #373.                         |
| `PluginSettingTab` does not implement `getSettingDefinitions()` (Obsidian 1.13.0+)                                    | Resolved in 3.0. See **Resolved in 3.0: declarative settings** below.                                                                                                                                                                                                                                                                                                                    |

### 2.8.0 verification

Verified locally on October 11, 2026 against the fixture vault. Two production
builds produced a byte-identical `main.js` (SHA-256 `F53936E5…`), and the
production bundle carries no commit or timestamp. `npm run build` passed every
gate (compliance, CSS scope, platform, `!important`, release compatibility,
pre-release, doc links, format, ESLint, main and test type checks, esbuild).
The full unit suite passed: 407 files, 6711 tests. The popout cross-window
checks, the podcast-tools `gap`, and the About / status-bar build label were
exercised by hand in the fixture vault. Ready for the community rescan that
follows the 2.8.0 release.

### Resolved in 3.0: declarative settings (1.13.0)

The scanner suggests the declarative `getSettingDefinitions()` API added in
Obsidian 1.13.0 so the plugin's settings appear in Obsidian's settings search.
In 3.0, whose support floor is Obsidian 1.13.4 (#403), every settings page is
declared this way in `src/settings/settings-tab.ts` and the imperative tab view
is gone (#1982, #2089). 2.9 retains the 1.8.7 floor and the imperative tab.

## Post-2.6.0 remediation status (historical)

Remediation following the post-2.6.0 community plugin scorecard review (44
findings total from automated scans):

1. **`document.createElement` -> Obsidian createEl helpers (34 findings)**: Staged across test and UI files.
2. **`mjx-container` unknown type selector (6 findings)**: Resolved by replacing raw `mjx-container` type selectors in `src/styles/articles.css` and `src/styles/reader.css` with attribute and class selectors (`[class*="mjx-container"]`, `.MathJax`).
3. **Unnecessary assertion in `src/utils/settings-loader.ts:367` (1 finding)**: Resolved by typing `migrateDefaultFilterToDashboardMultiFilters` parameters to accept `DisplaySettings` directly and removing the double cast.
4. **Declarative settings API `getSettingDefinitions()` suggestion (1 finding)**: Evaluated for `PluginSettingTab` in `src/settings/settings-tab.ts`. Obsidian 1.13.0 declarative settings search suggestion; standard imperative `display()` tab implementation remains compliant with `obsidian.d.ts` baseline (1.8.7).
5. **Build verification (1 finding)**: Local `npm run build` completes cleanly (CSS scoping, platform compatibility, zero-`!important`, commit message linting, ESLint with zero warnings, TypeScript compilation, and esbuild production bundling).

### Assessment and disposition table

| Priority                              | Captured finding                                                | Current disposition                                                                                                                                                                                                                                                                                                                                                                                                                                             | Follow-up scope and validation                                                                                                                                                              |
| ------------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Done locally; awaiting release/rescan | 34 `document.createElement` occurrences                         | Remediated: migrated across test fixtures and UI stubs to Obsidian's standard DOM helpers (`createEl`, `createDiv`, `createSpan`). Staged for next release.                                                                                                                                                                                                                                                                                                     | Unit tests (192 files, 1734 tests) and ESLint pass cleanly. Verify in next release build.                                                                                                   |
| Done locally; awaiting release/rescan | 6 `mjx-container` unknown type selector warnings                | Remediated in `src/styles/articles.css` and `src/styles/reader.css`: replaced raw custom-element type selector `mjx-container` with attribute/class selectors `[class*="mjx-container"]` and `.MathJax`. Preserves normal line-height rules for MathJax formulas while eliminating unknown type selector warnings.                                                                                                                                              | `npm run check:css-scope`, `npm run check:important`, and full build pass cleanly.                                                                                                          |
| Done locally; awaiting release/rescan | Unnecessary assertion in `src/utils/settings-loader.ts:367`     | Remediated in `src/utils/settings-loader.ts` and `src/utils/settings-migration.ts`: updated parameter type of `migrateDefaultFilterToDashboardMultiFilters` to accept `DisplaySettings                                                                                                                                                                                                                                                                          | Record<string, unknown>`and`{ statusFilters?: unknown[]; tagFilters?: unknown[]; logic?: string }                                                                                           | Record<string, unknown>`, eliminating unnecessary double casting (`as unknown as Record<string, unknown>`). | Strict ESLint, typecheck (`tsc --noEmit --skipLibCheck`), and settings-loader vitest suites pass. |
| Documented / Informational            | `PluginSettingTab` does not implement `getSettingDefinitions()` | Architectural note: RSS Dashboard settings use a multi-tab tabbed orchestrator architecture (`RssDashboardSettingTab`) across 11 distinct tabs. The Obsidian 1.13.0+ `getSettingDefinitions()` is an optional declarative search index enhancement. Retained existing standard `PluginSettingTab` implementation compatible with minimum Obsidian target 1.8.7.                                                                                                 | Retain current settings tab structure. Consider declarative search definitions in a future milestone targeting Obsidian >= 1.13.0. _Update, December 22, 2026: done in 3.0 (#1982, #2089)._ |
| Done locally; awaiting release/rescan | Build verification failed during clean environment run          | Verified: all pipeline gates (`check:compliance`, `check:css-scope`, `check:platform`, `check:important`, `check:commit-message`, `lint`, `tsc`, and `esbuild`) pass with exit code 0.                                                                                                                                                                                                                                                                          | Production bundle verified locally via `npm run build`.                                                                                                                                     |
| Done locally; awaiting release/rescan | Missing contributing guide                                      | Remediated in current source: the root guide is tracked as `CONTRIBUTING.md`.                                                                                                                                                                                                                                                                                                                                                                                   | Documentation/repository-metadata remediation complete locally.                                                                                                                             |
| Deferred. See link in comments.       | Clipboard access disclosure                                     | Genuine, intentional runtime capability. Current code has no programmatic clipboard read; native paste remains user-mediated. Writes support settings-export copy buttons, article/feed URL context-menu actions, copying a local-storage address, Reader copy with LaTeX source preservation, and a YouTube embed `clipboard-write` permission. The [clipboard removal assessment](clipboard-removal-assessment.md) itemizes each path and its removal impact. | Retain capability and maintain disclosure.                                                                                                                                                  |

Clipboard decision: retain all identified clipboard behavior unchanged. The
remaining work is transparent disclosure and confirmation in the next
community rescan.

## Historical Compliance Score

Earlier public scorecard snapshots are archived: [post-2.5.0](../archive/investigations/2026/post-2.5.0-plugin-scorecard-snapshot.md).

| Version | Score      | Date         | Status                                                                                                                                         |
| ------- | ---------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| 2.2.0   | 46%        | May 15, 2026 | ✅ Remediated — 100% target verified                                                                                                           |
| 2.3.0   | 72%        | May 26, 2026 | ✅ Remediated — see[audit-remediation-2.3.0.md](../archive/investigations/2026/audit-remediation-2.3.0.md)                                     |
| 2.4.0   | Risks      | Jul 2, 2026  | 🔄 Remediated in 2.4.1 — pending community rescan                                                                                              |
| 2.4.1   | TBD        | Jul 2, 2026  | ✅ Local compliance gates pass — see[2.4.0 audit remediation plan](../archive/investigations/2026/2.4.0-audit/2.4.0-audit-remediation-plan.md) |
| 2.6.0   | Warnings   | Aug 10, 2026 | ✅ Remediated — post-2.6.0 record below                                                                                                        |
| 2.7.1   | 5 warnings | Oct 11, 2026 | ✅ Remediated locally — pending community rescan ([#933](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/933))                  |

---

## v2.4.1 Remediation Summary (Completed July 2026)

Addressed the 2.4.0 community audit (455 findings) on branch `release/2.4.1`:

- **CI guardrails**: Added `check:platform`, `check:important`, and extended `check:commit-message` (full-repo scan, block directives, production disable ban). Wired into `check:compliance`, pre-commit, commit-msg, and GitHub Actions.
- **Risks**: Removed all production `eslint-disable` suppressions for banned rules; fixed test stub descriptions.
- **Platform API**: Migrated ~109 timer call sites to `window.*`, replaced `document` with `activeDocument` in production UI paths, eliminated `globalThis` usage.
- **CSS**: Resolved duplicate viewport properties via `@supports`, added missing `audit-ok` comments on remaining `!important` declarations (~69 total in `src/styles/`).
- **Strict ESLint**: Promoted `obsidianmd/ui/sentence-case` and `@typescript-eslint/no-unnecessary-type-assertion` to error; `@typescript-eslint/no-explicit-any` error in production.

**Verification**: `npm run check:compliance`, `npm run lint`, and `npm run test:unit` (1530 tests) all pass locally.

---

## v2.2.0 Remediation Summary (Completed May 2026)

All audit findings from the 46% audit were addressed through seven systematic compliance passes:

- **Clipboard & Deprecated APIs**: Migrated to modern Clipboard API
- **Unsafe HTML Rendering**: Replaced all `innerHTML` assignments with `sanitizeAndAppendHtml(...)`
- **Type Safety & ESLint**: Resolved 3239+ errors across 130 test files via boundary casting and strict interfaces
- **Popout Window Compatibility**: Migrated 100+ DOM API calls to `activeWindow`/`activeDocument` contexts
- **DOM Helpers**: Replaced raw `document.createElement` calls with Obsidian framework helpers
- **Lint Disable Descriptions**: Added explicit audit guardrails with inline justifications to all 37 `eslint-disable` comments
- **Parameter Hygiene**: Removed 10+ unused parameters across core services

**Detailed remediation history**: See [test-lint backlog tracker](../archive/investigations/2026/test-lint-backlog-tracker.md) (Passes 1–7)

---

## v2.3.0 Audit Findings

### Risks — 1 Risk (Must Fix)

1. **Dynamic `<script>` element creation** — Dynamically injecting script elements can load and execute arbitrary external code. CI/CD rule added to block future regressions.
2. **Direct Filesystem Access** — Uses the Node.js `fs` module to access the filesystem outside of the Obsidian vault API. Can read and write any file on the system. Must migrate to Obsidian vault API.

### Warnings — 950 Warnings

Per project policy (see `CONTRIBUTING.md`), warnings that cannot be eliminated are documented with inline `/* audit-ok: ... */` comments and approved in `CONTRIBUTING.md`.

| Category                               | Count | Files                                                       |
| -------------------------------------- | ----- | ----------------------------------------------------------- |
| `!important` declarations              | 900   | `styles.css`, `modals.css`, `sidebar.css`                   |
| `css-scrollbar` partial support        | 14    | `styles.css`, `modals.css`, `sidebar.css`                   |
| `multicolumn` partial support          | 8     | `styles.css`, `card-view.css`, `modals.css`, `settings.css` |
| Duplicate`max-height`                  | 8     | `styles.css`, `modals.css`, `reader.css`, `sidebar.css`     |
| Duplicate`height`                      | 4     | `styles.css`, `modals.css`                                  |
| Duplicate`min-height`                  | 4     | `styles.css`, `modals.css`                                  |
| `css-display-contents` partial support | 2     | `styles.css`, `controls.css`                                |
| Duplicate`padding`                     | 2     | `styles.css`, `articles.css`                                |
| Duplicate`position`                    | 2     | `styles.css`, `controls.css`                                |
| Duplicate`bottom`                      | 2     | `styles.css`, `dropdown-portal.css`                         |
| Duplicate`color`                       | 1     | `articles.css`                                              |
| Duplicate`border`                      | 1     | `articles.css`                                              |
| Duplicate`line-height`                 | 1     | `modals.css`                                                |

### Other

- Release contains extra artifact: `obsidian-rss-dashboard.zip` — only `main.js`, `manifest.json`, and `styles.css` are supported by the plugin registry.
- Clipboard access disclosure — verified current.

---

## Historical v2.3.0 Re-Audit Checklist

Remediation was tracked in [audit-remediation-2.3.0.md](../archive/investigations/2026/audit-remediation-2.3.0.md).

The community audit should re-scan to verify:

1. Dynamic `<script>` injection removed and CI/CD rule enforced
2. Node.js `fs` usage removed or migrated to Obsidian vault API
3. CSS warnings either eliminated or documented under the policy in effect for that audit
4. Extra `.zip` release artifact removed from registry entry
5. Test suite remains fully compliant (130+ files, 1180+ tests, 0 lint errors)

---

## Health

- **Status**: Excellent
- **Details**: Actively maintained, highest commit velocity to date (486 commits / year). Remediation pipeline well-established.

### Hygiene

Has readme, license, description. ✅ Contributing guide exists (`CONTRIBUTING.md` in root).

### Maintenance

Last commit 4 days ago. 486 commits in the past year. Last release 4 days ago.

### Responsiveness

Closed 87% of 77 issues. 3 contributors active in the past year.

### Adoption

6.7k installations, 528 stars.

---

## Disclosures

- [x] **External Domains**: Plugin may make requests to external domains for feed content. See `docs/SECURITY.md`.
- [x] **Clipboard Access**: Reads or writes the system clipboard for export features. Uses modern Clipboard API.
- [x] **Vault Read**: `vault.read`, `vault.cachedRead`. Core features: save article, shard storage model. See `docs/SECURITY.md`.
- [x] **Vault Write**: `vault.modify`, `vault.create`. Core features: save article, shard storage model. See `docs/SECURITY.md`.
- [ ] Malware scan not available.
- [ ] Vulnerable dependencies scan not available.
- [ ] Obfuscation scan not available.
- [ ] Network requests scan not available.
- [ ] Build verification not available.

---

## Documentation & Governance

- **[CONTRIBUTING.md](../../CONTRIBUTING.md)** — Canonical source of truth for compliance declarations, audit guardrails, and zero-`!important` CSS policy
- **[Obsidian alignment audit](obsidian-alignment-audit.md)** — Itemized upstream plugin-guidelines, developer-policy, and submission-requirement verdicts with evidence
- **[Compliance patterns](compliance-patterns.md)** — Approved implementation patterns and anti-patterns for audit-sensitive code
- **[Test-lint backlog tracker](../archive/investigations/2026/test-lint-backlog-tracker.md)** — Historical record of all compliance remediation passes
- **[2.3.0 remediation working checklist](../archive/investigations/2026/audit-remediation-2.3.0.md)** — Historical audit record
- **[SECURITY.md](../SECURITY.md)** — Security disclosures (vault access, clipboard, external domains)
- **[.instructions.md](../../.instructions.md)** — AI-first compliance policy card for generated patches
