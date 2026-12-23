# Pre-Release Checklist

Run this before CONTRIBUTING.md's Release Process
[Step 2 — Cut the Release Branch](../../CONTRIBUTING.md#step-2--cut-the-release-branch).
It catches repo-hygiene drift that `npm run build:validated` does not: stray files,
archived plans missing from the catalog, and documents left in the planning
folder under the retired plan-file convention.

## Automated

```bash
npm run check:pre-release
```

This runs as part of `npm run check:compliance` (and therefore `npm run
build:validated`), so it already gates every PR — not only release cuts. It checks
tracked files only (nothing that only exists in your local working tree), so
it is safe to run in CI and on a normal dev machine mid-feature:

- No `.bak`, `.orig`, `.swp`/`.swo`, `~`-suffixed, `.DS_Store`, or `Thumbs.db`
  file is tracked in the repo.
- No tracked filename contains a space, bracket, backtick, em- or en-dash, or
  a character Windows rejects. These break unquoted shell and glob use, and an
  em-dash is indistinguishable from a hyphen in a terminal while matching
  nothing. Use kebab-case.
- No tracked file is also matched by `.gitignore`. Git honours the index over
  `.gitignore`, so such a file keeps working while a _new_ file beside it
  silently fails to stage — a contradiction that stays invisible until it
  costs someone an afternoon.
- Every plan under `docs/archive/plans/` appears in the catalog in
  `docs/archive/README.md`. Coordination roadmaps (`public-roadmap.md`,
  `release-v<x.y.z>-roadmap.md`) are exempt: `docs/archive/document-inventory.md`
  records them as living documents rather than archived implementation
  records.
- Every tracked document under `docs/planning/` is a draft
  (`draft-YYYYMMDD-<slug>.md`), a coordination roadmap, the folder's own
  `README.md`, or a document declaring `issues:` frontmatter that names the
  issues it serves. A program directory declares them in its `README.md`
  instead, and its documents inherit that claim. No document under the folder
  carries a `status:` field: status belongs to the issue, and a plan lives in
  its issue body. See [docs/planning/README.md](../planning/README.md) and
  [ADR 0028](../adr/0028-plan-lives-in-its-issue-body.md).
- Every curated What's New note under `src/release-notes/notes/` has a
  valid `major.minor.md` or non-zero `major.minor.patch.md` filename, a
  top-level heading, and only HTTPS images with alt text.

`check:compliance` also runs `npm run check:doc-links`, which resolves every
relative Markdown link in the tracked docs and fails on one that points at a
file that does not exist. Historical records under `docs/archive/` are
excluded: they describe the repository as it was, and their links were written
against a layout that has since moved, so rewriting them would falsify the
record.

## Release mode

```bash
npm run check:pre-release -- --release
```

One rule is off by default: that the version in `manifest.json`, when it is a
major/minor release, has a curated note for its release line. It asks whether
the working version is fit to ship, which is only meaningful when something is
shipping. Running it on every build forced `dev` to carry a note for a version
that had not been released, and made it impossible for `dev` to sit at the
last shipped version whenever that version predates the curated-notes feature.

`--release` turns it on. The release workflow passes it on tag push, where the
tagged commit is the version actually shipping, so a release cannot publish
with an empty popup. `check:release-ready` covers the same ground locally
before the bump, against the version you are about to ship.

## At the release cut

```bash
npm run check:release-ready -- 2.7.0
```

Run this at [Step 6 — Ship Stable](../../CONTRIBUTING.md#step-6--ship-stable),
after release prep and immediately before `npm version`. Unlike
`check:pre-release`, it is not part of `check:compliance` and never runs on an
ordinary build — it asks a question that only makes sense at a release cut, so
it takes the target version as an argument rather than reading `manifest.json`
(which is still on the previous version at that point).

It fails when the changelog heading is missing, active fragments remain after
compilation, a legacy `Unreleased` section still has entries,
`docs/releases/<version>.md` is missing, the
release line has no curated What's New note, `versions.json` already lists the
target version, the working tree is dirty. A prerelease bump
skips the public-summary check, since `docs/releases/` only carries stable
versions.

### Docs audit (release gate)

`check:release-ready` also runs the documentation audit against
`origin/master`. It fails when a new or changed Markdown document breaks a rule:
an ADR missing its status, date, or index row, a stray file outside the
documented homes, or a filename outside the convention. Historical findings in
untouched files are recorded, not blocking. The full procedure, rules, and
sign-off are in [docs-audit-checklist.md](docs-audit-checklist.md). Run
`npm run check:docs-audit` to see the report before the version bump.

It also lists each wiki page, and `CONTEXT.md` and `docs/SECURITY.md`, whose
code changed since the page was last checked. A stable release fails until the
list is empty; a beta only prints it. Run `npm run check:docs-current` to see
the list early, and follow
[Keep pages current](wiki-style-guide.md#keep-pages-current).

## Manual

These are either about local/working-tree state (which CI can't see, and
which would false-positive on ordinary WIP if automated into
`check:compliance`) or require judgment the script can't apply:

- [ ] `git status --porcelain` is clean on the branch you're about to cut
      from — no forgotten untracked files, no uncommitted changes.
      (`check:release-ready` also enforces this at the ship step.)
- [ ] No catalog entry in `docs/archive/README.md` points at a moved or
      renamed file. (The reverse direction — an archived plan missing from the
      catalog — is now automated above.)
- [ ] Every user-visible merged PR since the last release has a fragment
      (`gh pr list --state merged`, filtered to merge dates after the previous
      tag) and the release command has compiled/archived all active fragments —
      see [release-notes-workflow.md](release-notes-workflow.md).
- [ ] `npm run build:validated` passes clean on the branch you're about to cut from.
- [ ] Any open `obsidian-update` issue (filed by the weekly stub-drift canary)
      is resolved or explicitly deferred, then the reference is re-certified:
      re-probe on a real Obsidian install (`npm run stub:probes`), bump
      `OBSIDIAN_REFERENCE_VERSION` in `test_files/stubs/obsidian.ts`, update the
      baseline (`npm run check:stub-drift -- --update-baseline`), and record the
      outcome on the issue. The behavioral probe needs a device; the app-free
      `check:stub-drift` does not. This rule stays manual deliberately:
      asserting it in `check:pre-release` would need a network call to the
      GitHub issues API, which the offline compliance gate does not make
      (#1063).
- [ ] The production bundle builds in a copy with no `.git` folder, which is
      how the community directory scanner builds: archive the source, then run
      `npm ci --ignore-scripts && npm run build` there. The command is
      intentionally bundle-only; run `build:validated` in the normal Git
      checkout and require its CI result for the exact candidate SHA.

## Candidate and publication gates

Run these after the version-bump commit has merged to `release/x.x.x` and
before publishing the stable draft:

- [ ] Open the release-to-master promotion PR early, as soon as the merged
      version-bump commit exists. Keep it open and unmerged until the release
      draft has passed the checks below and is ready to publish.
- [ ] Run the community directory's **Review branch** preview on the exact
      candidate commit. Treat the preview as authoritative for current scanner
      behavior; keep it pending if the service is unavailable or the scan has
      not completed.
- [ ] Require the exact candidate commit's CodeQL result check to be completed
      successfully. The result check is separate from the CodeQL analysis jobs:
      analysis jobs can upload results while the final `CodeQL` check fails.
      Then review findings for the candidate. Fix newly
      introduced high or critical findings. Record a maintainer disposition
      for each existing high or critical finding; do not tag while any such
      result remains untriaged. CodeQL is an existing analysis; this checklist
      does not create a duplicate scan or make the check an enforced branch
      rule.
- [ ] Confirm the candidate commit is the expected merged version-bump commit
      on `release/x.x.x`, then build an archive of that exact commit without
      `.git`. The full `npm run build:validated` gate must pass in the normal
      Git checkout via CI on this exact SHA. In the archive, run the
      production-only `npm run build`, the production dependency audit, and
      scanner lint. Also run
      `npm run lint:obsidian-scanner`, which uses the Obsidian scanner-style
      config and the version of `eslint-plugin-obsidianmd` pinned in the lock
      file. This is a local approximation, not a promise that every evolving
      directory-scanner rule and severity is identical.
- [ ] After the tag workflow creates the draft, download `main.js`,
      `manifest.json`, `styles.css`, and `rss-dashboard.spdx.json`. Compare the
      first three files byte-for-byte with the outputs from the clean archive.
      Verify build provenance for each against the exact source commit and tag,
      and verify the SBOM attestation. Keep the draft unpublished until all
      comparisons and verifications pass.
- [ ] Present the exact candidate SHA and all pre-tag gate evidence to the
      maintainer and receive explicit approval to tag that SHA. Do not push
      the tag before approval.
- [ ] After the draft assets pass byte and attestation checks, obtain
      release-owner sign-off before publishing the draft.

Example PowerShell commands (run from the repository root). Set `$version`
to the release version; `$candidate` is pinned to the refreshed remote
release-branch head:

```powershell
$version = '2.9.0'
$releaseRef = "origin/release/$version"
git fetch origin
if ($LASTEXITCODE -ne 0) { throw 'git fetch failed' }
$candidate = (git rev-parse $releaseRef).Trim()
if ($LASTEXITCODE -ne 0) { throw "Cannot resolve $releaseRef" }

# Fail closed unless the final CodeQL result check passed on this exact SHA.
$checkQuery = '.check_runs | [.[] | select(.name == "CodeQL" and .app.slug == "github-advanced-security")] | sort_by(.started_at) | last | if . == null then error("No CodeQL result check for this SHA") else [.head_sha, .status, (.conclusion // "")] | @tsv end'
$check = gh api "repos/amatya-aditya/obsidian-rss-dashboard/commits/$candidate/check-runs" --jq $checkQuery
if ($LASTEXITCODE -ne 0) { throw 'Could not read the exact-SHA CodeQL result check' }
$checkFields = $check -split "`t"
if ($checkFields.Count -ne 3 -or $checkFields[0] -ne $candidate -or $checkFields[1] -ne 'completed' -or $checkFields[2] -ne 'success') {
  throw "CodeQL result check is missing, pending, or unsuccessful: $check"
}

$archive = Join-Path $env:TEMP "rss-release-$candidate.tar"
$clean = Join-Path $env:TEMP "rss-release-$candidate"
if (Test-Path -LiteralPath $clean) { throw "Archive destination already exists: $clean" }
git archive --format=tar --output=$archive $candidate
if ($LASTEXITCODE -ne 0) { throw 'git archive failed' }
New-Item -ItemType Directory -Path $clean | Out-Null
tar -xf $archive -C $clean
if ($LASTEXITCODE -ne 0) { throw 'tar extraction failed' }
Push-Location $clean
try {
  npm ci --ignore-scripts
  if ($LASTEXITCODE -ne 0) { throw 'npm ci failed' }
  npm run build
  if ($LASTEXITCODE -ne 0) { throw 'npm run build failed' }
  npm audit --omit=dev --audit-level=high
  if ($LASTEXITCODE -ne 0) { throw 'Production dependency audit failed' }
  npm run lint:obsidian-scanner
  if ($LASTEXITCODE -ne 0) { throw 'Obsidian scanner-style lint failed' }
} finally { Pop-Location }

# Check the promotion PR's base/head and proposed tree before tagging. Replace
# 1234 with the open promotion PR number. Repeat these checks immediately
# before publishing the draft, after refreshing refs.
git fetch origin
if ($LASTEXITCODE -ne 0) { throw 'git fetch failed before promotion check' }
$promotionQuery = '[.state, .head.ref, .head.sha, .head.repo.full_name, .base.ref, .base.sha, .base.repo.full_name] | @tsv'
$promotion = gh api 'repos/amatya-aditya/obsidian-rss-dashboard/pulls/1234' --jq $promotionQuery
if ($LASTEXITCODE -ne 0) { throw 'Could not read the promotion PR' }
$promotionFields = $promotion -split "`t"
$masterSha = (git rev-parse origin/master).Trim()
if ($LASTEXITCODE -ne 0) { throw 'Could not resolve refreshed origin/master' }
if ($promotionFields.Count -ne 7 -or $promotionFields[0] -ne 'open' -or
    $promotionFields[1] -ne "release/$version" -or $promotionFields[2] -ne $candidate -or
    $promotionFields[3] -ne 'amatya-aditya/obsidian-rss-dashboard' -or
    $promotionFields[4] -ne 'master' -or $promotionFields[5] -ne $masterSha -or
    $promotionFields[6] -ne 'amatya-aditya/obsidian-rss-dashboard') {
  throw 'Promotion PR state, repository, base, or head no longer matches the approved candidate'
}
$mergeTree = git merge-tree --write-tree origin/master $candidate
if ($LASTEXITCODE -ne 0) { throw 'The promotion PR merge tree has conflicts' }
$mergedTree = ($mergeTree -split "`r?`n")[0].Trim()
$candidateTree = (git rev-parse "$candidate^{tree}").Trim()
if ($mergedTree -ne $candidateTree) { throw 'Promotion merge tree differs from the approved release candidate' }
```

After the release workflow has created its draft, compare the build outputs and
verify the attached attestations:

```powershell
$draft = Join-Path $env:TEMP ("rss-release-draft-$version-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $draft | Out-Null
gh release download $version --repo amatya-aditya/obsidian-rss-dashboard --dir $draft
if ($LASTEXITCODE -ne 0) { throw 'Could not download the release draft assets' }
foreach ($name in @('main.js', 'manifest.json', 'styles.css')) {
  $builtHash = (Get-FileHash (Join-Path $clean $name) -Algorithm SHA256).Hash
  $draftHash = (Get-FileHash (Join-Path $draft $name) -Algorithm SHA256).Hash
  if ($builtHash -ne $draftHash) { throw "$name differs from the approved candidate build" }
  gh attestation verify (Join-Path $draft $name) `
    --repo amatya-aditya/obsidian-rss-dashboard `
    --signer-workflow amatya-aditya/obsidian-rss-dashboard/.github/workflows/release.yml `
    --source-ref "refs/tags/$version" --source-digest $candidate
  if ($LASTEXITCODE -ne 0) { throw "Provenance verification failed for $name" }
  gh attestation verify (Join-Path $draft $name) `
    --repo amatya-aditya/obsidian-rss-dashboard `
    --signer-workflow amatya-aditya/obsidian-rss-dashboard/.github/workflows/release.yml `
    --source-ref "refs/tags/$version" --source-digest $candidate `
    --predicate-type https://spdx.dev/Document
  if ($LASTEXITCODE -ne 0) { throw "SBOM attestation verification failed for $name" }
}

# Refresh and re-check that the unmerged promotion PR will promote this same
# tree to the current master. The approved SHA must still be the remote release
# branch head and the draft's tag target.
git fetch origin
if ($LASTEXITCODE -ne 0) { throw 'git fetch failed before publication' }
if ((git rev-parse "origin/release/$version").Trim() -ne $candidate) {
  throw 'Remote release branch moved away from the approved candidate'
}
if ((git rev-parse "refs/tags/$version^{commit}").Trim() -ne $candidate) {
  throw 'Release tag does not point at the approved candidate'
}
$promotionQuery = '[.state, .head.ref, .head.sha, .head.repo.full_name, .base.ref, .base.sha, .base.repo.full_name] | @tsv'
$promotion = gh api 'repos/amatya-aditya/obsidian-rss-dashboard/pulls/1234' --jq $promotionQuery
if ($LASTEXITCODE -ne 0) { throw 'Could not re-read the promotion PR before publication' }
$promotionFields = $promotion -split "`t"
$masterSha = (git rev-parse origin/master).Trim()
if ($promotionFields.Count -ne 7 -or $promotionFields[0] -ne 'open' -or
    $promotionFields[1] -ne "release/$version" -or $promotionFields[2] -ne $candidate -or
    $promotionFields[3] -ne 'amatya-aditya/obsidian-rss-dashboard' -or
    $promotionFields[4] -ne 'master' -or $promotionFields[5] -ne $masterSha -or
    $promotionFields[6] -ne 'amatya-aditya/obsidian-rss-dashboard') {
  throw 'Promotion PR changed; re-review its current base and head before publishing'
}
$mergeTree = git merge-tree --write-tree origin/master $candidate
if ($LASTEXITCODE -ne 0) { throw 'The current promotion PR merge tree has conflicts' }
$mergedTree = ($mergeTree -split "`r?`n")[0].Trim()
$candidateTree = (git rev-parse "$candidate^{tree}").Trim()
if ($mergedTree -ne $candidateTree) { throw 'Current promotion merge tree differs from the approved candidate' }
```

The directory scanner may change its rules and severity layers independently
of this repository's lockfile. The community directory's branch preview is
the authoritative check of the current scanner behavior; the local lint is an
early signal. It can emit warnings without failing the command; retain its
output for review and disposition, and do not treat it as a substitute for the
branch preview. After promotion, check the listing and request a new directory
review as described in the [Obsidian entry guide](https://docs.obsidian.md/community-directory/manage-entry).

## Why the untracked-file check isn't automated

`npm run check:compliance` runs on every `npm run build:validated`, including mid-PR,
where a developer's working tree routinely has legitimate untracked scratch
files. Failing the build gate on that would be noise, not signal. The
tracked-files-only checks above are safe at any time; the working-tree
cleanliness check belongs at the point you're about to cut a release branch,
which is what this document's manual section is for.
