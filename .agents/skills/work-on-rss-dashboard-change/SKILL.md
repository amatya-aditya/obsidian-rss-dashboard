---
name: work-on-rss-dashboard-change
description: Plan and implement user-visible features, bug fixes, and GitHub issues for the RSS Dashboard Obsidian plugin, including TDD, risk-based Obsidian audit checks, validation, CHANGELOG updates, and manual testing. Use for requests to add, change, or fix plugin behavior or address a GitHub issue. Do not use for read-only explanations, status checks, general repository questions, or release-only work that does not modify plugin behavior.
---

# Work on an RSS Dashboard Change

Follow this workflow from request intake through verified handoff. Keep the
workflow proportional to risk while preserving the repository's audit gates.

## 1. Establish the Change Contract

- Accept a feature or bug description and an optional canonical GitHub issue URL.
- Treat a sufficient user-supplied description as the change source of truth.
  Preserve an accompanying issue URL without retrieving it.
- Retrieve the issue only when the description is missing or materially
  ambiguous, linked discussion or attachments are needed, or the user requests
  verification. Use an available GitHub connector, CLI, or public browser tool.
  If an attempted retrieval fails, use the supplied text and disclose the
  failure.
- Before implementing a tracked issue, check for existing claims and pull
  requests using [Claim an Issue Before You Start](../../../CONTRIBUTING.md#claim-an-issue-before-you-start).
  Record the claim status at intake. If a claim comment is needed, flag it while
  the user can still act on it and post it only with their authorization.
- Before concluding that issue work is missing, complete, or ready to close,
  audit both remote and local state: inspect open PRs linked to the issue and
  run `git worktree list`. For each relevant local worktree, inspect
  `git status --short --branch` and its commits relative to refreshed
  `origin/dev`. Report its branch, dirty state, commit range, and whether the
  work is local only, in an open PR, or merged. Recommend closing only after
  the change is merged and its acceptance criteria are met. Do not reset,
  rebase, or otherwise alter another worktree during the audit.
- Read `AGENTS.md` and every file it requires. Read
  `.agents/project-context.md` before scoping the implementation.
- Run `git status --short` and preserve unrelated changes.
- On Windows, set the command's working directory to the repository and use
  repository-relative paths for Git and file commands. Avoid embedding an
  absolute repository path in `git -C` or composing paths inside a command.
  When an absolute PowerShell path is unavoidable, pass one quoted,
  consistently backslash-separated path to a named parameter such as
  `-LiteralPath`.
- Treat warnings about inaccessible Git user configuration (for example a
  global ignore file) as an environment limitation: report them, but do not
  change user or global Git configuration to silence them.
- The plan for accepted work lives in its issue body. Read
  `docs/planning/README.md` before adding anything to `docs/planning/`, and keep
  the issue body current as the implementation changes.
- Do not begin implementation from a dated draft. For accepted work, require a
  canonical GitHub issue and delete the draft once its content has moved into
  the issue body. The issue may remain unassigned, but milestone work must name
  its milestone and whether it is Required or Stretch.
- Before changing implementation code or tests, create the issue branch from
  the current `dev` branch, named as `docs/agents/branch-naming.md` sets out:
  `<type>/<issue-number>-<short-slug>`, with the slug distilled from the issue
  title. Confirm the new branch starts at the current `dev` tip; if unrelated
  working-tree changes prevent a safe branch switch, preserve them and ask the
  user how to proceed.
- Inspect the relevant production code, tests, types, documentation, and nearby
  patterns before asking questions that the repository can answer.
- State observable acceptance criteria. Classify the work as a feature or fix,
  identify affected surfaces, and assign low, medium, or high risk.

Ask the user only when a missing product decision would materially change the
result. Do not invent issue details, acceptance criteria, or hidden audit
findings.

## 2. Run Architecture Preflight

For a meaningful production change, read
`docs/development/architecture.md`, run `npm run check:architecture`, and
record the likely files, owning module, new responsibility, touched outliers,
coupling change, and whether `main.ts` changes are composition/delegation or
implementation. A tiny local fix may record that no architecture signal
applies.

Resolve unclear ownership before writing code. Do not expand
`scripts/architecture-baseline.json` or `scripts/eslint-suppressions.json` to make a
change pass without identifying the architecture exception and its
debt-reduction follow-up.

## 3. Select Obsidian Review Gates

Read [references/obsidian-change-gates.md](references/obsidian-change-gates.md)
and apply only the rows matching the affected surfaces. Use its risk rules to
select automated and manual validation.

Inspect the live Obsidian community listing only for release, compliance,
security, platform, storage, or audit-remediation work. For ordinary changes,
use the local policies and scorecard to avoid unnecessary network work.

For UI changes that need rendered Obsidian evidence, run the
[fixture preflight](../../../docs/development/test_coverage/test-execution.md#obsidian-fixture-preflight)
before editing the UI. Report an unavailable fixture while source work can
still proceed.

## 4. Plan and Implement with TDD

- Map each acceptance criterion to an automated test or an explicit manual check.
- Put new tests under the matching `test_files/unit/` area and follow the
  testing guide's jsdom, Obsidian stub, cleanup, and observable-behavior rules.
- Follow Red -> Green -> Refactor. Confirm the regression test fails for the
  expected reason before implementing the smallest compliant change.
- Follow `eslint.config.mjs`; do not add suppressions or weaken rules.
- Keep unrelated refactors and formatting out of the patch.

If the current collaboration mode is Plan Mode, stop after a decision-complete
`<proposed_plan>`. Otherwise, continue through implementation unless a material
decision requires user input.

## 5. Record the User-Visible Change

**`CHANGELOG.md` is generated from `changelog/` fragments — never edit it on a
feature or fix branch.** The CI gate `scripts/check-changelog-pr.mjs` fails a
pull request that changes `CHANGELOG.md`, unless a `release/*` branch targets
`master` (the release cut compiles the fragments into it).

- After the behavior is complete, write one concise bullet in
  `changelog/<issue>-<slug>.md` under a frontmatter `type:` of `feature`,
  `fix`, or `developer`, with `issue:` and `docs:` lines. `docs:` names the
  wiki pages the change updates (`docs: Settings, Tags`) or says
  `none - <reason>`. Read "Keep pages current" in
  `docs/development/wiki-style-guide.md`.
- Put the exact `[GH Issue #N](exact-url)` link in the fragment when a canonical
  GitHub issue URL is supplied. Preserve the exact URL so GitHub can create the
  repository cross-reference.
- Update an existing matching fragment rather than creating a duplicate.
- When no issue URL exists, write the same user-facing bullet without a link.
- Do not add a changelog entry for internal-only refactors, tests, or tooling;
  a pull request with no release note carries the `changelog: none` label.
- Do not update `docs/releases/` for an individual issue. At release cut, use
  the versioned changelog entries to consolidate related changes into an
  audience-focused `docs/releases/<version>.md` summary.
- Run `npm run check:changelog-pr` before pushing: it reproduces the CI gate
  locally against `origin/dev`.

## 6. Validate Efficiently

Use a staged validation ladder:

1. During implementation, run ESLint against changed TypeScript files with
   `npm exec -- eslint <changed-files> --max-warnings=0` and run focused tests
   with `npm run test:unit -- <matching-test-file>`, or let Vitest select every
   test that imports the changed files with
   `npm exec -- vitest related --run <changed-files>`.
2. Run `npm run check:changelog-pr` before pushing: it mirrors the CI
   changelog gate, which `build:validated` does not cover. Then run
   `npm run check:platform` early when `main.ts` or `src/**/*.ts` changes.
   Run `npm run check:architecture -- --base HEAD` for meaningful production
   TypeScript changes and resolve any enforced regression before continuing.
   For CSS changes, run `npm run check:css-scope` and
   `npm run check:important` early.
3. For high-risk or broad changes, including storage migrations,
   synchronization, shared state or types, parser infrastructure, lifecycle
   orchestration, or multiple subsystems, open a draft pull request early and
   wait for its full unit suite before calling the change validated.
4. Rely on GitHub Actions to run `npm run build:validated` and the full unit
   suite for the pull request. Run `npm run build:validated` locally when CI is
   unavailable or to diagnose a CI failure; do not repeat the complete gate in
   the pre-push hook. `npm run build` creates only the production bundle for
   scanner and fixture use.
5. Run `git status --short` and confirm no unexpected generated files appear.

The git hooks keep local feedback targeted: pre-commit lints staged files and
runs their related tests, while pre-push skips full checks. GitHub Actions
runs the complete build and unit suite on the pull request.

If a check cannot run or fails, report the exact command and reason. Where
possible, distinguish a reproducible pre-existing failure from a regression.
Never claim compliance for an unrun or failing check, and do not modify
unrelated files merely to make a broad check green.

For documentation-only changes, run only relevant document or skill validation
and explain why application checks were not applicable.

## 7. Hand Off

Lead with the completed outcome. Include:

- The implemented behavior and acceptance criteria satisfied.
- Tests and validation commands with results.
- The architecture diff for meaningful production changes: `main.ts` LOC
  delta, threshold crossings, new `main.ts` importers, service dependency
  direction, and runtime cycles.
- The changelog entry and issue link, when present.
- The updated issue body, when implementation changed the accepted contract.
- Risk-selected manual test steps with expected outcomes.
- Any remaining limitation, unverified external state, or failing check.
