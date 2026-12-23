# Contributing to RSS Dashboard

Thank you for your interest in contributing! This guide walks you through how to set up your development environment, make changes, and submit your work. Whether you're fixing a bug, adding a feature, or improving documentation, we appreciate your help.

---

## Before You Start

### Code of Conduct

We are committed to providing a welcoming and inspiring community for all. Please treat everyone with respect and create a harassment-free environment for participation.

### Ways to Contribute

- **Report bugs** — Found something broken? [Open an issue](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues) with details and steps to reproduce.
- **Suggest features** — Have an idea? [Start a discussion](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues) or chat on [Discord](https://discord.gg/9bu7V9BBbs).
- **Fix bugs** — Pick an open issue labeled `bug` or `good first issue`, and [claim it first](#claim-an-issue-before-you-start). [Issue Labels and Milestones](docs/development/labels.md) explains what each label means.
- **Add features** — Check the [public roadmap](docs/planning/public-roadmap.md) and coordinate before starting large work.
- **Improve docs** — Clarify guides, add examples, fix typos. Documentation PRs are always welcome.
- **Write tests** — Help increase test coverage and prevent regressions.

### Claim an Issue Before You Start

Two people working on the same issue wastes both of their time, and GitHub doesn't warn you when it happens. Before you write code:

1. **Look for an existing claim or PR.** Read the issue's comments and check the **Development** section in its sidebar. You can also search open pull requests for the issue number. If someone has claimed it or opened a PR, review that PR or offer to help instead of starting a second one.
2. **Comment to claim it.** Say you're taking it, for example "I'll take this". Do this before you open a PR, not after.
3. **Wait for the marker.** A maintainer adds the `status: in-progress` label and replies. Repository assignment isn't used, because GitHub only lets collaborators be assigned. The label and your comment are the claim.
4. **Open your PR promptly and link it.** Put a closing keyword such as `Fixes #123` in the description so the PR shows in the issue's Development section and closes the issue on merge: GitHub closes it natively when the PR merges into `master` (the default branch), and the `close-linked-issues` workflow closes it when the PR merges into `dev`.

A claim lapses, and a maintainer may release the issue, when there's no PR within 7 days of the claim or no response within 7 days of a review. If two PRs do target one issue, the earlier claim goes first, and the later PR stays open as a fallback while the maintainers decide. A workflow comments on a new PR when another open PR already closes the same issue, except on a PR opened from a fork: a fork's token is read-only, so no comment is posted there.

---

## Development Setup

### Prerequisites

- **Node.js 24.15.0 or newer within the 24.x line, or Node.js 26.x** — Required for development and CI. The plugin runs inside Obsidian's bundled Electron runtime; this Node requirement applies to repository tooling, while plugin runtime compatibility follows the minimum Obsidian version in `manifest.json`.
  - If you use `nvm` (Mac/Linux): `nvm use` (reads `.nvmrc`)
  - If you use `nvm-windows` (Windows): `nvm use 24`
  - Check your version: `node --version` (should be v24.x.x or v26.x.x)
- **Python 3.8 or later** — Required by the pre-commit formatter `git-format-staged`. On Windows, Python is not usually installed by default; make sure `python` is available on `PATH` before committing. Check with `python --version`.

### Clone & Install

```bash
git clone https://github.com/amatya-aditya/obsidian-rss-dashboard.git
cd obsidian-rss-dashboard
nvm use
npm ci
```

Use `npm ci` (clean install) instead of `npm install` to ensure locked dependency versions match CI.

### Git Hooks

`npm ci` points Git at the hooks in `.githooks/` (rerun `npm run hooks:install` if they stop running). They keep commits fast and protect the shared branches:

| Hook         | Runs                                                                                                                                                                                                                                                                                | Typical time                                    |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| `pre-commit` | Prettier on staged file contents (`git-format-staged` preserves unstaged edits), `check:compliance:local` (the repository-wide format check and the npm audit run in CI), then ESLint on the staged files only and the unit tests related to them (`scripts/run-staged-checks.mjs`) | seconds for prose, under a minute for most code |
| `pre-push`   | Refuses a push that would delete `dev`, `master` or a `release/*` branch or remove commits from it; runs no tests                                                                                                                                                                   | under a second                                  |

The pre-commit hook never runs the full unit suite. It tells you that CI has to when you stage a change that can affect every test: `vitest.config.mjs`, `package.json` or `package-lock.json`, a `tsconfig.json`, the Obsidian stub in `test_files/stubs/`, the shared test setup, or a non-TypeScript file under `test_files/` such as a fixture.

Staged-file linting uses ESLint's cache in `node_modules/.cache/eslint/`. Type-aware rules can report a new problem in a file you didn't touch when you change a type it depends on; GitHub Actions runs the uncached full lint and build on pull requests and pushes to `dev`, `master` or a `release/**` branch.

Staged checks report elapsed time and the Vitest file count. If a step fails, open the full log at the path printed by the hook. Set `PRECOMMIT_VERBOSE=1` to stream everything. Set `SKIP_GIT_HOOKS=1` to bypass the hooks. The pre-commit hook omits npm audit because the audit requires network access. `check:compliance`, `build:validated`, and CI run the strict audit. The pre-push hook runs no validation; set `ALLOW_PROTECTED_PUSH=1` only for a deliberate rewrite of a shared branch. GitHub Actions runs full validation on pull requests and pushes to `dev`, `master` or a `release/**` branch.

To compare test selection costs, time the commands from the same checkout using
the paths passed to related mode. Compare elapsed time and the reported test
file counts before changing hook selection. On Windows PowerShell:

```powershell
$relatedPaths = @('src/utils/tag-colors.ts') # Use the paths under investigation.
Measure-Command { npm exec -- vitest related --run --passWithNoTests --config vitest.config.mjs --reporter=dot @relatedPaths | Out-Host }
Measure-Command { npm run test:unit -- --reporter=dot | Out-Host }
```

### Local Development

```bash
npm run dev
```

This runs the development build in watch mode. Open Obsidian, enable the plugin, and changes will hot-reload.

---

## Repository Structure

The codebase is organized for clarity and scalability:

- **`src/`** — All plugin source code (TypeScript)
  - `services/` — Core business logic (feed fetching, storage, article processing)
  - `views/` — Obsidian views (dashboard, reader, discover)
  - `components/` — UI parts that the views share
  - `modals/` — Dialog windows (feed manager, settings, etc.)
  - `settings/` — Plugin settings and configuration tabs
  - `commands/` — Command palette commands
  - `hotkeys/` — Keyboard shortcuts and the keymap behind them
  - `discover/` — Feed catalog data for the Discover view
  - `release-notes/` — Curated What's New notes
  - `i18n/` — Translated interface text
  - `styles/` — Source CSS for the release stylesheet
  - `types/` — Shared type definitions
  - `utils/` — Shared utilities and helpers
- **`test_files/unit/`** — Unit and integration tests (matching `src/` structure)
- **`docs/user/`** — User guides, the source of the wiki
- **`docs/adr/`** — Architecture decision records
- **`docs/development/`** — Developer documentation and architecture

For detailed architecture and design decisions, see [Development Docs](docs/development/README.md).

---

## Development Workflow

### 1. Branch from `dev`

Always create a new branch off `dev`:

```bash
git checkout dev
git pull origin dev
git checkout -b feat/231-your-feature-name
```

**Branch naming convention:** `<type>/<issue-number>-<short-slug>` — see [docs/agents/branch-naming.md](docs/agents/branch-naming.md) for full detail and worktree naming.

- `feat/231-short-slug` — new functionality
- `fix/231-short-slug` — bug fixes
- `docs/231-short-slug` — documentation only
- `chore/231-short-slug` — maintenance, dependencies, config

Do not prefix with `dev/`. The slash is just a naming convention, not a folder. Example: `feat/231-youtube-shorts-autotag`.

### 2. Make Focused Commits

Keep commits small and focused on one concern:

```bash
git add src/path/to/file.ts
git commit -m "feat: brief, clear description of what changed"
```

Write commit messages that explain the _why_, not just the _what_. Your future self will thank you.

### 3. Stay Current

While you're working, if `dev` moves forward, rebase your branch to stay current:

```bash
git fetch origin
git rebase origin/dev
```

This keeps your feature history linear and readable. (This guidance applies to your personal branch, not shared branches like `dev`.)

### 4. Test Before Opening a PR

Run the tests your change affects:

```bash
npx vitest related --run src/path/to/changed-file.ts
```

The complete gate runs in CI, on draft pull requests too, so you don't need to
repeat it locally. A new commit cancels the run for the previous one. To
diagnose a failure, or when CI is unavailable, run the same gate yourself:

```bash
npm run build:validated
npm run test:unit
```

`npm run build:validated` runs the compliance checks, full lint, TypeScript
checks, and the production bundle by calling `npm run build` at the end.
GitHub Actions runs this validated build and the full unit suite for each pull
request; pushes to `dev`, `master` and `release/**` also run the workflow. The plain
`npm run build` creates only the production bundle for Obsidian's scanner and
fixture use.

---

## Testing

We use **Test-Driven Development (TDD)** and value meaningful assertions over chasing coverage percentages.

### Running Tests

```bash
npm run test:unit                          # Run all tests once
npx vitest                                  # Watch mode (recommended while developing)
npm run test:unit -- --coverage            # Generate coverage report
```

### Writing Tests

- **Test organization:** Place tests in `test_files/unit/` mirroring the `src/` structure. For example:
  - Source: `src/services/feed-fetcher.ts`
  - Tests: `test_files/unit/services/feed-fetcher.test.ts`
- **Coverage focus:** Prioritize critical user flows, bug fixes, and pure business logic. Coverage is a floor, not a goal.
- **Deterministic tests:** Avoid real network/time; use stubs and fixtures.

### Coverage Gate (Ratcheting)

CI enforces global coverage thresholds (configured in `vitest.config.mjs`). We use a ratchet so the minimum acceptable coverage rises over time and cannot silently drift downward.

- Only raise thresholds when the measured global metric is comfortably above the current threshold.
- Avoid raising thresholds in the same PR that significantly expands the measured surface area (e.g., broadening `coverage.include`).

For deeper guidance and current priorities, see [Testing Guide](docs/development/test_coverage/testing-guide.md).

---

## Code Quality & Compliance

Before opening a PR, address all lint and type errors:

```bash
npm run lint                   # Check for style violations
npx tsc -noEmit               # Type check without emitting files
npm run check:platform        # Platform compatibility check
npm run check:important       # CSS !important declarations check
npm run check:icons           # Every icon id in src is carried by the test stub
npm run check:node-modules    # No nested node_modules/node_modules (a second jsdom)
npm run check:test-types      # Type check the tests against the Obsidian stub
npm run check:doc-links       # Relative links in Markdown resolve
npm run check:docs-coverage   # Every wiki page lists the source files it covers
npm run docs:reference        # Rewrite the wiki tables of settings, commands and variables
npm run format:check          # Prettier formatting of the whole repository
```

### Formatting

Prettier is required for every tracked, hand-maintained file type supported by the repository configuration. Run `npm run format` before opening a pull request. The pre-commit hook formats staged files, and `npm run format:check` verifies the full repository (it is part of `check:compliance`, so `npm run build:validated` and CI run it). Generated build outputs are excluded by `.prettierignore`; archived documentation remains in scope.

Formatting uses two-space indentation and LF line endings. `.gitattributes` makes Git check files out with LF on Windows, so `npm run format:check` agrees with CI.

The formatting-only commit listed in `.git-blame-ignore-revs` is hidden from GitHub blame. To hide it locally too, run `git config blame.ignoreRevsFile .git-blame-ignore-revs`.

If your branch was cut before the formatting commit, rebase onto `dev` and resolve conflicts by keeping your change in the new formatting, then run `npm run format` and commit the result. Conflicts are limited to lines you edited; ask in your PR if one is unclear.

### Compliance Declarations

Every PR must follow these non-negotiable rules:

1. **No unsafe HTML rendering** — Use `sanitizeAndAppendHtml(...)` for feed/article content; never direct `innerHTML`.
2. **No undocumented lint disables** — If you need `eslint-disable`, include an inline reason explaining why.
3. **Avoid `any` sprawl** — Use boundary typing (a single `as unknown as TypedInterface` cast at the adapter boundary) instead of spreading `as any` through code.
4. **Platform-safe APIs** — Use `activeDocument`, `window.setTimeout(...)`/`window.clearTimeout(...)`, and the other `window.*` timer APIs instead of `activeWindow.*` or bare timers, as enforced by `npm run check:platform`. Avoid `globalThis` in production UI paths.
5. **Obsidian DOM helper conventions** — Prefer `createDiv()`, `createEl(...)`, `createSpan()`, and `createFragment()` over manual DOM construction in production code. Keep test-only polyfill exceptions scoped to test files and documented.
6. **Obsidian-safe imports and APIs** — Follow existing import restrictions and approved API surfaces (for example, import guidance around `moment`).
7. **No `!important` in CSS** — Resolve conflicts by checking cascade order and ownership first, then build a narrowly scoped selector from an existing plugin root, component, and state or element selector. `npm run check:important` rejects every declaration; an `audit-ok` comment does not create an exception.
8. **AI-generated patches** — Must satisfy the same rules as hand-written code. Fix violations before opening a PR.

### Required Before PR

- Run `npm run lint` and address violations in changed files.
- Run `npm run test:unit` (or targeted tests with rationale) and confirm passing status.
- When code parses or generates from a real repository file (`CHANGELOG.md`, `package.json`, config files, etc.), verify against the actual checked-in file — not just hand-written test fixtures. Line-ending style, encoding, and other real-world formatting quirks won't show up in a synthetic test string. A changelog parser here once passed its full test suite and still shipped broken, because every test fixture used plain `\n` while the repo's `CHANGELOG.md` was CRLF-terminated at the time — the parser silently matched nothing against the real file. Git now checks text files out with LF (see [Formatting](#formatting)).
- If a change is visible to users, update the matching page in `docs/user/`, and follow the [wiki style guide](docs/development/wiki-style-guide.md).
- If you add or change lint suppressions, verify each has a specific inline explanation.
- Check `docs/development/plugin-scorecard.md` for current high-priority compliance backlog items relevant to your changes.

For implementation examples and approved patterns, see [Compliance Patterns](docs/development/compliance-patterns.md).

---

## Architecture Decision Records (ADRs)

Deliberate, hard-to-reverse, non-obvious decisions are recorded in `docs/adr/` as short, sequentially numbered files (`0001-slug.md`, `0002-slug.md`, ...). Write one when a decision meets all three:

- **Hard to reverse** — the cost of changing your mind later is meaningful.
- **Surprising without context** — a future reader would look at the code and wonder why it's built this way.
- **The result of a real trade-off** — genuine alternatives existed and one was picked for specific reasons.

Skip an ADR for anything obvious, easily reversed, or where there was no real alternative. See [ADR 0006](docs/adr/0006-deprecate-legacy-json-and-shard-storage-v1.md) (a deprecation policy with real trade-offs) or [ADR 0009](docs/adr/0009-curated-whats-new-release-notes.md) (a build-vs-runtime choice with rejected alternatives) for what a good one looks like.

`CONTEXT.md` at the repo root is the companion glossary — sharpen or add a term there when a PR introduces or clarifies project-specific vocabulary; general programming concepts don't belong in it.

---

## Pull Requests

### Opening a PR

1. Push your branch: `git push -u origin feat/231-your-feature`
2. Open a PR targeting `dev` on GitHub.
3. Fill in the PR template with:
   - Clear description of what changed and why
   - How to test the change (steps or test commands)
   - Any related issues (e.g., "Fixes #123")
4. Ensure CI checks pass (tests, lint, type checking).

### Manual Testing a PR Build

The `Test` workflow attaches the built plugin to the `validate` job of every pull request, so a reviewer or manual tester can install exactly what CI built without building locally. The artifact is named `rss-dashboard-pr<number>-<sha>`, holds `main.js`, `styles.css`, and `manifest.json`, is kept for 30 days, and is published for pull requests only — pushes to `dev` and `master` skip it.

The `PR build comment` workflow then posts a comment on the pull request linking that run, updated in place on each run. It runs after `Test` in the base repository, so a pull request from a fork — which cannot comment on itself — still gets the link.

Download it from the run's **Artifacts** section, or with the CLI:

```bash
gh run download <run-id> -n rss-dashboard-pr<number>-<sha>
```

Then put `main.js` and `styles.css` in the repository root and load them into the [fixture vault](docs/development/fixture-vault.md#load-a-new-build):

```bash
npm run fixture:vault -- --plugin-only
```

The status bar shows the build stamp (`Version … · build <sha> · <time>`), so a tester can confirm the running build matches the artifact.

### Review Process

- At least one maintainer review is required before merge.
- Address feedback in new commits; don't force-push (it helps reviewers see what changed).
- Keep conversations constructive and collaborative.

### Merge & Cleanup

- Maintainers will merge when approved.
- Delete your branch after merge: `git branch -d feat/231-your-feature`

---

## Branching Strategy

We use a stable `master` branch with active development on `dev`. This section documents the complete branching model for contributors and maintainers.

### Branch Types

**`master`**

- The repository's **default branch**. The Obsidian community directory reads its `manifest.json` and source (lint, build verification), and regular users receive an update when its manifest moves, so it must always build in a clean environment with no `.git` folder
- Always production-ready and stable
- **No direct commits** — changes arrive only via merged release branches
- Every commit on master corresponds to a tagged release
- Protected branch; PRs require review and all checks passing

**`dev`**

- The living integration branch — all contributor work lands here
- Must always be **at or ahead of master**
- After every stable release, `master` is merged back into `dev` (see Step 7)
- **Do not rebase shared `dev`** — use merge if syncing with master
- Should be stable enough to cut a release branch from at any time

**Feature / Fix Branches** (`feat/...`, `fix/...`, `docs/...`, `chore/...`)

- Always branch off `dev`, never off master
- PR back into `dev` when work is complete and self-tested
- Delete after merge to keep the repo clean

**Release Branches** (`release/x.x.x`)

- Cut from `dev` when features for a release are complete
- Only stabilization work (bug fixes from beta testing) happens here — no new features
- Betas are tagged from the release branch and never touch `dev` or `master`
- A stable release is tagged from the release branch, published, and then merged into `master` (see Steps 6 and 7)

### Contributing Workflow

1. **Sync dev:**

   ```bash
   git checkout dev && git pull origin dev
   ```

2. **Create branch:**

   ```bash
   git checkout -b feat/231-your-feature
   ```

3. **Stay current (while working):**

   ```bash
   git fetch origin && git rebase origin/dev
   ```

4. **Open PR** targeting `dev` when complete and tested.

5. **Delete branch** after merge.

---

## Release Process

This section documents how releases are cut, tested, and published.

### Step 1 — Feature Complete

All planned features and fixes for the release have merged into `dev`.

### Step 2 — Cut Release Branch

```bash
git checkout dev && git checkout -b release/2.3.0
```

### Step 3 — Bump Version

Run `npm run check:release-ready -- 2.3.0-beta.1` first. For a Beta it skips changelog finalization and plan archiving (fragments stay active until the stable cut) and adds the two `npm audit --audit-level=high` runs the release workflow performs after the tag.

Before tagging, bump the version with `npm version` to keep `package.json`, `package-lock.json`, `manifest.json`, and `versions.json` in sync:

Run Beta bumps on the release branch only. Obsidian's community directory reads `manifest.json` and the source from the default branch (`master`), and a pre-release version there removes the plugin from the directory (#529). `master` stays on the last shipped stable version, `dev` stays on it or on the 3.0 development marker below, and CI enforces this with `node scripts/check-release-compatibility.mjs --branch <branch>`.

**3.0 development manifest exception**

During 3.0 development, `dev` and PRs targeting it carry `3.0.0-dev` at Obsidian 1.13.4. The marker is excluded from `versions.json`, `master`, and release publishing: the compatibility check rejects it on `master` and on release branches, `version-bump` never records it in `versions.json`, and `check:pre-release --release` refuses to publish it.

The development baseline unblocks 3.0-only implementation. The compatibility issue stays open through release validation and closes after a public community-directory install on an older host confirms the compatible 2.x fallback. [Decision and checkpoints in #403](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/403#issuecomment-7710705327) · [ADR 0052](docs/adr/0052-set-the-3-0-obsidian-floor-at-1-13-4.md)

**For first Beta:**

```bash
npm version 2.3.0-beta.1 --no-git-tag-version
git add package.json package-lock.json manifest.json versions.json
git commit -m "2.3.0-beta.1"
```

**For Stable release:**

```bash
npm version 2.3.0 --no-git-tag-version
git add package.json package-lock.json manifest.json versions.json
git commit -m "2.3.0"
```

### Step 4 — Tag and Announce Beta

```bash
git tag 2.3.0-beta.1
git push --set-upstream origin release/2.3.0 --tags
```

Use `--set-upstream` on the first push of a new release branch so your local branch tracks `origin/release/...` and tools like VS Code stop showing `Publish Branch`.

Pushing the Beta tag triggers this repo's GitHub Actions release workflow, which builds the plugin and creates a GitHub pre-release with the standard Obsidian assets attached (`main.js`, `manifest.json`, `styles.css`). The workflow also attaches an SBOM (`rss-dashboard.spdx.json`) and emits GitHub artifact attestations (build provenance and the SBOM) for `main.js`, `styles.css`, and `manifest.json`, so release assets are verifiable. See **Build & Distribution** in [docs/SECURITY.md](docs/SECURITY.md) for the verification commands.

If the workflow is unavailable for any reason, create the GitHub release manually from the same tag and upload those files yourself. Manual uploads do not create attestations — for compliance, re-run the release workflow from the tag afterward so attestations are generated in GitHub Actions.

Announce to testers via BRAT and collect feedback.

### Step 5 — Stabilize (if needed)

Fix beta issues on the release branch only:

```bash
npm version 2.3.0-beta.2 --no-git-tag-version
git add package.json package-lock.json manifest.json versions.json
git commit -m "2.3.0-beta.2"
git tag 2.3.0-beta.2 && git push origin release/2.3.0 --tags
```

If `release/x.x.x` already exists and you need to cut another Beta:

1. Open a PR to bring the release-bound work from `dev` into `release/x.x.x` first, and merge it **without squashing** so the release branch keeps the same commit history that was tested on `dev` (use **Create a merge commit**, never **Squash and merge**, for release-branch integration PRs).
2. Only open a full `dev` → `release/x.x.x` PR when every new commit on `dev` is intended for that release. If `dev` already contains work meant for a later release, open a narrower PR or cherry-pick only the fixes/features that belong in the current one.
3. After the release branch contains the exact changes you want to ship, bump to the next Beta version on the release branch, tag it, and push it.

#### Freezing the release branch

When `dev` needs to take work meant for a later release (for example, a refactor program) while a release is still in Beta, freeze the release branch:

1. Announce the freeze point: the Beta tag after which nothing more comes from `dev` into `release/x.x.x`.
2. From then on, fix beta issues in PRs that target `release/x.x.x`, and merge them with **Create a merge commit**.
3. Cherry-pick each merged fix to `dev` right away (`git cherry-pick -x <sha>` on a branch off `origin/dev`, then open a PR to `dev`), instead of waiting for the release to merge back. Code on `dev` keeps moving, and a fix that waits for the merge-back can conflict with it.
4. After the stable release, hotfixes follow the normal path: cut `release/x.x.y` from `master`.

### Step 6 — Ship Stable

Before running the commands below, compile the active changelog fragments with `npm run changelog:compile -- <version>`, review the generated version section in `CHANGELOG.md`, and work through the [pre-release checklist](docs/development/pre-release-checklist.md). The compiler removes the old `Unreleased` section and archives consumed fragments. Add the release line's curated What's New note under `src/release-notes/notes/`. Neither is part of the version-bump commit below.

Then confirm that release prep is actually complete:

```bash
npm run check:release-ready -- 2.3.0
```

This verifies the pieces that must exist _before_ the bump: the changelog heading exists, no active fragments remain, `docs/releases/2.3.0.md` exists, the release line has a curated What's New note, `versions.json` does not already list the target version (which would make the bump a partial no-op), and the working tree is clean. Pass the version you are about to ship — the repo is still on the previous version at this point, so the check cannot infer it.

When confident, bump from the release branch:

```bash
# 1. Bump on a branch off the release branch, then open a PR into release/2.3.0
#    and merge it with "Create a merge commit".
npm version 2.3.0 --no-git-tag-version
git add package.json package-lock.json manifest.json versions.json
git commit -m "2.3.0"

# 2. Merge the bump PR with "Create a merge commit". Open the promotion PR
#    from release/2.3.0 to master now, but leave it unmerged through publication.
```

Before tagging, check the promotion PR and candidate gates in the
[pre-release checklist](docs/development/pre-release-checklist.md#candidate-and-publication-gates).
Prove the release builds the way the directory scanner builds it, in a copy
with no `.git` folder:

```bash
git archive --format=tar --output=/tmp/release-candidate.tar <version-bump-sha>
mkdir /tmp/clean-build
tar -xf /tmp/release-candidate.tar -C /tmp/clean-build
cd /tmp/clean-build && npm ci --ignore-scripts && npm run build
```

Use the exact version-bump commit merged to `release/x.x.x` as `HEAD` for this
archive. `npm run build` is bundle-only so the directory scanner can run it in
a source archive without `.git`; it does not run repository validation. The
full `npm run build:validated` and the unit suite must pass in CI on this exact
SHA through the release-branch push workflow. Also run the production audit
and locked scanner-style source lint described in the
[pre-release checklist](docs/development/pre-release-checklist.md#candidate-and-publication-gates).

Open the release-to-master promotion PR as soon as the version-bump commit is
merged, and leave it open and unmerged while the candidate gates run. Review
the CodeQL results for that candidate before tagging: fix newly introduced
high or critical findings, and record an explicit maintainer disposition for
each existing one. Do not tag while a high or critical result is untriaged.

After every pre-tag gate passes, present the exact candidate SHA and its
evidence to the maintainer and obtain explicit approval to tag that candidate.
Do not push the tag before that approval. After the draft assets have passed
the byte and attestation checks, obtain release-owner sign-off before
publishing the draft.

When the candidate gates pass, tag the merged version-bump commit and push
only that exact SHA. Confirm the remote release branch has not moved since
the checks:

```bash
git fetch origin
test "$(git rev-parse origin/release/2.3.0)" = "<approved-version-bump-sha>"
git tag 2.3.0 <approved-version-bump-sha>
git push origin refs/tags/2.3.0
```

The workflow creates a **draft** release with standard assets and attestations.
Edit its notes from `docs/releases/2.3.0.md` (use full URLs instead of relative
links), then verify its assets and provenance before publishing it. Stable
releases should use this workflow path so GitHub creates attestations.

### Step 7 — Merge Into `master`, Then Back Into `dev`

Publishing the release is not enough. The community directory reads `manifest.json` and scans the source on the **default branch** (`master`), not the release tag, and installs the release tagged with the version in `master`'s manifest. 2.7.1's tag built cleanly, yet the scorecard kept reporting the same build failure until the release branch was merged into `master`.

1. Before publishing the draft, verify that its `main.js`, `styles.css`, and `manifest.json` bytes match the clean build from the exact version-bump commit, and verify their GitHub attestations against that commit and tag. The commands are in the [pre-release checklist](docs/development/pre-release-checklist.md#candidate-and-publication-gates). Do not publish if the bytes or provenance do not match.
2. Obtain release-owner sign-off after the draft's asset and attestation checks pass, then publish the verified draft so `master`'s manifest never names a version that has no release.
3. Merge the already-open PR from `release/x.x.x` into `master` with **Create a merge commit**. This offers the update to regular users and lets the scanner see the release's source.
4. Check the community page: the new version is current, the scorecard no longer lists a build-verification failure, and the install button works. A build failure that survives the release tag usually means the default branch still carries the old scripts.
5. Merge `master` back into `dev` through a PR so `dev` carries the release history and version:
   - If `dev` has not moved on, a plain merge is enough.
   - If `dev` has diverged (for example after a refactor), a real merge conflicts in unrelated code. Use `git merge -s ours origin/master` to record the history without changing `dev`'s tree, then add one commit that brings over only the version files (`manifest.json`, `package.json`, `package-lock.json`, `versions.json`), the generated changelog section and archived release fragments, and `docs/releases/x.x.x.md`. Fix relative doc links for `dev`'s layout and run `npm run check:doc-links`.
6. Only then announce the release publicly and delete the release branch.

Dependabot's security PRs now open against the default branch (`master`). Do not merge them there; retarget them to `dev` or close them.

### Tag Retention

- Keep all published `x.x.x-beta.n` tags for traceability and bisecting regressions.
- Do not move, retarget, or reuse published tags, and do not recreate a deleted tag name at a different commit.
- If a tag was created by mistake and must be removed, document the removal in the changelog or release notes.
- Having many tags in a mature project is normal and preferred over rewriting history.

### Versioning (SemVer)

We follow [Semantic Versioning](https://semver.org):

| Part      | When to bump                                      |
| --------- | ------------------------------------------------- |
| **MAJOR** | Incompatible API changes or breaking user setups  |
| **MINOR** | New functionality in a backward-compatible manner |
| **PATCH** | Backward-compatible bug fixes                     |

Pre-release labels: `x.x.x-beta.n` (testing) and `x.x.x` (stable). No Alphas or RCs.

---

## Naming Conventions & Validation

Folder and feed titles must adhere to these rules for Obsidian compatibility:

**Forbidden characters:** `[ ] # ^ | / \ : * " < > ?`  
**No leading dots** (e.g., `.rss-data` is invalid; use `rss-data`)  
**No empty names**

### Implementation

- **User input:** Validate with `isValidFolderName(name)` or `isValidFeedTitle(title)` from `src/utils/validation.ts`. Provide feedback via `Notice`.
- **Automated imports:** Use `sanitizeName(name)` to replace forbidden characters and strip leading dots.
- **Tests:** Update `test_files/unit/utils/validation.test.ts` when changing validation logic.

---

## Key Rules

- **Never commit directly to `master` or `dev`** — always via PR
- **One concern per branch** — don't mix features with unrelated fixes
- **Keep branches short-lived** — long-running branches cause merge conflicts
- **Rebase your personal feat/fix branch** — keeps history linear and readable
- **Merge a published stable release into `master`, then `master` back into `dev`** — the directory reads the default branch, so the release isn't live until `master` has it; use `git merge -s ours` plus a version-and-changelog commit if `dev` has diverged (see Step 7)
- **Beta fixes go on the release branch** — not back on dev until the release merges, unless the release branch is frozen (see **Freezing the release branch**), in which case cherry-pick each fix to dev right away
- **Only Beta and Stable releases** — no Alphas or RCs

---

## Quick Reference

```bash
# Start new work
git checkout dev && git pull origin dev
git checkout -b feat/231-my-feature

# While working, stay current
git fetch origin && git rebase origin/dev

# Optional local full gate; GitHub Actions runs this on pull requests
npm run build:validated && npm run test:unit

# Cut a release branch
git checkout dev && git checkout -b release/2.3.0

# Bump and tag Beta
npm version 2.3.0-beta.1 --no-git-tag-version
git add package.json package-lock.json manifest.json versions.json
git commit -m "2.3.0-beta.1"
git tag 2.3.0-beta.1 && git push --set-upstream origin release/2.3.0 --tags

# Ship a release
npm run check:release-ready -- 2.3.0
npm version 2.3.0 --no-git-tag-version
git add package.json package-lock.json manifest.json versions.json
git commit -m "2.3.0"
# PR the bump into release/2.3.0 (merge commit), then tag the merged head
git fetch origin && git tag 2.3.0 origin/release/2.3.0
git push origin refs/tags/2.3.0
# Publish the draft release, PR release/2.3.0 into master (merge commit),
# check the community page, then merge master back into dev (see Step 7)
```

---

## Need Help?

- 💬 **[Discord Community](https://discord.gg/9bu7V9BBbs)** — Ask questions and connect with other contributors.
- 📖 **[Development Docs](docs/development/README.md)** — Architecture, design patterns, and internal guides.
- 🐛 **[GitHub Issues](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues)** — Report issues or browse ongoing work.
- 📋 **[Public Roadmap](docs/planning/public-roadmap.md)** — See what's being planned.

---

**Thank you for contributing!** We're excited to work with you and grateful for your help making RSS Dashboard better.
