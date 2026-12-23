# Release Notes Workflow

This workflow records completed user-visible changes in per-PR fragments and
compiles them into the consolidated changelog at release cut.

## Goal

Add a fragment under `changelog/` for each completed user-visible issue. Keep
`CHANGELOG.md` as the generated release record, and curate the wider-audience
summary under `docs/releases/` when cutting Beta/Stable releases.

## Label Taxonomy

These are the labels to choose from; apply whichever fit, rather than inventing
new ones. [Issue Labels and Milestones](./labels.md) says what each one covers.

### Type

- bug
- enhancement
- refactor
- maintenance
- documentation

### Area

- area: dashboard
- area: sidebar
- area: reader
- area: refresh
- area: settings
- area: import-export
- area: storage
- area: build

There is no `area: documentation`; use the `documentation` type.

## Day-to-Day Contributor Workflow

1. Open PRs against dev.
2. Do not add a changelog fragment while behavior is incomplete or speculative.
3. When a user-visible change is complete, add
   `changelog/<issue>-<slug>.md` with YAML frontmatter fields `type`, `issue`
   and `docs`, followed by one Markdown release-note bullet. Supported types
   are `feature`, `fix`, and `developer`; `issue` is the canonical issue URL.
   `docs` names the wiki pages the change updates, as file names without `.md`
   (`docs: Settings, Listen-to-podcasts`), or says `none - <reason>`. Fragments
   from before this field need it only when a PR edits them.
4. Keep one active fragment per issue. Update an existing fragment when a PR
   supersedes its wording; do not create a duplicate.
5. For PRs without a release note, apply the `changelog: none` label. CI checks
   that every PR changes a valid fragment or has that label.
6. Apply labels for type and area.
7. Do not edit `docs/releases/` for an individual issue or feature.

## Release Branch Workflow

1. Cut release/x.y.z from dev.
2. Bump version on release branch only.
3. Tag and publish Beta from release branch.
4. Apply stabilization fixes on release branch.

## Compiling Changelog and Public Release Notes

1. Run `npm run changelog:compile -- <version> --dry-run` and review the output.
2. Run `npm run changelog:compile -- <version>` to generate the version section
   and archive consumed fragments under `changelog/archive/<version>/`.
3. Identify merged PRs between the previous tag and HEAD of the release branch
   (`gh pr list --state merged`, filtered to merge dates after the previous
   tag).
4. Cross-check each PR's user-visible behavior against active fragments. Add a
   missing fragment before compilation, or apply `changelog: none` when no
   release note is appropriate; do not hand-edit generated changelog entries.
5. Run the compiler again after adding any missing fragments, then review its
   generated section.
6. Deduplicate and polish wording while preserving canonical GitHub issue URLs.
7. Create or update `docs/releases/<version>.md` as the public-facing summary.
   Consolidate related changelog bullets, lead with user impact, and omit
   implementation detail that does not help the wider audience.
8. Add or update the release line's curated What's New note at
   `src/release-notes/notes/<major.minor>.md`. For a meaningful bug fix, an
   optional exact patch note may be added at
   `src/release-notes/notes/<major.minor>.<patch>.md`. Follow the
   [curated note template](whats-new-note-template.md). These notes are separate
   from `docs/releases/<version>.md`: shorter, written for the in-plugin popup,
   and embedded into the bundle at build time. A major/minor release with no
   line note fails `npm run check:pre-release`; every note needs a valid
   filename, top-level heading, and HTTPS images with alt text.
9. Preserve granular issue URLs in `CHANGELOG.md`. Include issue links in the
   public release summary only when they add useful context.
10. Exclude internal-only refactors unless they have direct user impact.

## Useful Commands

List commits since previous tag:

```bash
git log --oneline 2.3.0-beta.1..HEAD
```

View changed files since previous tag:

```bash
git diff --name-only 2.3.0-beta.1..HEAD
```

## Practical Rules

- Write user-facing wording in the fragment when the behavior is complete.
- Keep each PR focused so one PR maps to one release-note topic.
- Prefer short, specific bullets over long paragraphs.
- Update an existing matching bullet instead of adding a duplicate.
- Preserve the exact canonical issue URL so GitHub can create a cross-reference.
- Treat fragments as release inputs, `CHANGELOG.md` as the generated granular
  record, and `docs/releases/` as the curated public narrative.
- Final grouping, consolidation, and public wording polish happens at release
  cut time.
- Treat `docs/planning/` as supporting material rather than plans: a plan lives
  in its issue body, and `docs/archive/README.md` is the catalog of plans
  written under the retired convention.

## LLM Prompt Pack for Commit and PR Drafts

Use this when implementation is complete and you want an LLM to draft commit and PR text from evidence.

### Prompt 1: Draft Commit and PR

```text
Role:
You are a release-conscious maintainer drafting git metadata for an Obsidian plugin repo.

Context rules:
- Base branch is dev.
- Do not invent behavior, files, tests, or risk claims.
- Prefer user impact first, internal refactor second.
- If uncertain, explicitly mark uncertainty.
- Keep commit subject under 72 characters.
- Use imperative mood in commit subject.
- Include the fragment path or state that the PR carries the `changelog: none` label.

Repository conventions:
- PR must include: summary, testing evidence, risk/rollback, and a fragment or `changelog: none` label.
- Completed user-visible changes are recorded in `changelog/` fragments.
- Release-cut curation deduplicates the changelog and produces the consolidated
  public summary under docs/releases/.
- Labels expected: type, area.

Inputs:
- Branch name: <branch>
- Base branch: dev
- Changed files (name-status): <paste>
- Diff stat: <paste>
- Key diff hunks: <paste>
- Tests run + results: <paste>
- Known risks or edge cases: <paste or none>
- Related issues/PRs: <paste or none>

Output format:
1. Commit message
- Subject:
- Body:
	- <bullet>
	- <bullet>

2. PR title
- <title>

3. PR body
- Summary
- What changed
- User impact
- Testing
- Risk and rollback
- Changelog Fragment
- Labels to apply (type, area)

Quality checks before final output:
- List every claim and map it to a file or test input.
- Remove any claim not supported by provided inputs.
- If no direct user impact, explicitly state: No direct user impact.
```

### Prompt 2: Critique and Tighten

```text
You are auditing the drafted commit and PR text.

Inputs:
- Original draft text: <paste draft>
- Changed files (name-status): <paste>
- Diff hunks: <paste>
- Test evidence: <paste>

Tasks:
1. Identify unsupported or speculative claims.
2. Flag missing risk notes for changed high-impact areas.
3. Flag vague wording and rewrite it concretely.
4. Return corrected final versions:
	 - Commit message
	 - PR title
	 - PR body
5. Keep release-notes candidate to 1-3 concise bullets.
```

### Fast Evidence Collection

Run these before using the prompt pack:

```bash
git status --short
git diff --name-status origin/dev...HEAD
git diff --stat origin/dev...HEAD
git diff origin/dev...HEAD
```

Also include build/test command output used to validate the changes.
