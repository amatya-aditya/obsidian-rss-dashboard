---
name: pr-screenshots
description: "Attach before/after screenshots to a GitHub pull request as a Case | Before | After table, then publish them with gh --attach. Use when a PR needs visual evidence in its description."
---

# Before/after screenshots in a PR body

Turns local before/after captures into one `Case | Before | After` table in a
pull request description. The images are uploaded to GitHub with `gh --attach`,
never committed.

Usually reached from the `pr` skill, which reuses captures already taken by
`test-drive-and-fix`. It also runs standalone to capture and publish.

## Approval first

This skill mutates GitHub. Never create a PR or edit a body without explicit
approval for that exact action. Draft it, name the action ("edit the body of PR
#1234"), show it, and wait. Approval is per action.

## 1. Reuse captures first

After `@test-drive-and-fix` the captures already exist. Look in
`<repo>/.agent/test-evidence/<branch>/` for pairs named
`<NN>-<slug>-before.png` and `<NN>-<slug>-after.png` — the same `NN` and `slug`
on each side. Use the slug as the case label.

**Reuse is the default.** If no pair exists, do not capture here; the `pr` skill
writes `No screenshots: <reason>.` instead. Capturing is a deliberate standalone
run, below.

Before reuse, read the adjacent `manifest.json`, which
`scripts/obsidian-cdp.mjs` writes at capture time, and confirm that each entry's
scenario and before/after state match the case. The formatter (step 4) checks
the "after" images for you: it refuses one that has no entry, whose build was
unverified, or whose shipped source differs from `HEAD`. Retake a refused image.
If you cannot, omit the pair and have the `pr` skill give the reason; do not
present stale images as current evidence.

## 2. Capture (only when you have none)

- **Same viewport and state** for before and after. GitHub vertically centres a
  shorter image in a table cell; unequal heights misalign the tops.
- Name the viewport in the case label: `390×844` (phone), `1440×900` (desktop).
- Save under `.agent/test-evidence/<branch>/` (gitignored, **no whitespace**),
  where each capture gets its `manifest.json` entry. `--attach` uploads them.
- **No image processing.** Don't crop, resize, or pad. Desktop shots are wide
  and the table halves them; phone shots are narrow and render tall, which is
  fine.

Obsidian plugin: capture over CDP with `scripts/obsidian-cdp.mjs` and the
fixture vault (`docs/development/fixture-vault.md`, `fixture-vault/cdp-launch.md`). Phone viewport =
`Emulation.setDeviceMetricsOverride`; desktop = the normal window.

## 3. Shape

The first column is the description and the bare minimum: the screen and state.

```
| Case | Before | After |
|:--|:--|:--|
| Reader format sheet · 390×844 · light | ![Before — …](ref) | ![After — …](ref) |
```

- One row per comparison, one table per body.
- `alt` is generated from the case label; keep the label descriptive.
- Put the table in the before/after section of the pull request's body. When the
  repository has its own template (the `pr` skill picks it), that is usually
  `## Before / After`; otherwise use `## Evidence`. **Use real Markdown headings
  for the evidence sub-sections** (`### Automated`, `### Real render`,
  `## Manual test checklist`). A plain line ending in `:` does not render as a
  heading.

## 4. Format

Run from the repository root; the script and `gh` must share a directory:

```sh
node .agents/skills/pr-screenshots/scripts/format.mjs \
  --case "Reader format sheet · 390×844 · light" \
  --before .agent/test-evidence/<branch>/01-reader-light-before.png \
  --after  .agent/test-evidence/<branch>/01-reader-light-after.png \
  --case "Reader format sheet · 390×844 · dark" \
  --before .agent/test-evidence/<branch>/02-reader-dark-before.png \
  --after  .agent/test-evidence/<branch>/02-reader-dark-after.png
```

Options:

- `--before-label` / `--after-label` — column headers, e.g. the build SHAs.
- `--body-file <file>` — replace the `<!-- pr-screenshots:start/end -->` block
  in place, idempotently. With no marker present the block is appended, so
  insert the marker pair where you want it first.
- `--attach-list` — print the files to pass to `--attach`.
- `--accept-after "<file>=<reason>"` — use an "after" image the formatter would
  refuse, for example an Android capture taken over `adb`. Repeat it per image,
  and pass it with `--attach-list` too. The reason is printed under the table, so
  write it for the reviewer. Never use it for an image that merely needs retaking.

## 5. Publish

```sh
format=.agents/skills/pr-screenshots/scripts/format.mjs
cases=(--case "…" --before … --after …)

gh pr view 1234 --json body --jq .body > body.md &&
  node $format --body-file body.md "${cases[@]}" > body-next.md &&
  node $format --attach-list "${cases[@]}" > attach.txt && {
  args=()
  while IFS= read -r f; do args+=(--attach "$f"); done < attach.txt
  gh pr edit 1234 --body-file body-next.md "${args[@]}"
}
```

Never run `gh pr edit` after either formatter call fails. A refused image leaves
`body-next.md` empty, which would blank the description, and an empty attach list
publishes local image links.

In PowerShell, fetch `body.md` as in step 6, then:

```powershell
$format = '.agents/skills/pr-screenshots/scripts/format.mjs'
$cases = @('--case', '…', '--before', '…', '--after', '…')
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)

$body = node $format --body-file body.md @cases
if ($LASTEXITCODE -ne 0) { throw 'Formatter refused; the PR is unchanged.' }
$files = node $format --attach-list @cases
if ($LASTEXITCODE -ne 0) { throw 'Formatter refused; the PR is unchanged.' }

[IO.File]::WriteAllLines("$PWD/body-next.md", $body)
$edit = @('pr', 'edit', '1234', '--body-file', 'body-next.md')
foreach ($f in $files) { $edit += '--attach', $f }
gh @edit
```

Open a PR the same way: `gh pr create … --body-file body.md --attach …`.

## 6. Windows / UTF-8 trap

Windows PowerShell decodes `gh`'s UTF-8 stdout as ANSI, so `gh … | Set-Content`
**corrupts** non-ASCII (`—` becomes `ΓÇö`, `→` becomes `ΓåÆ`). Fetch and write
the body through Node instead:

```sh
node -e "const{execSync}=require('child_process');require('fs').writeFileSync('body.md',execSync('gh pr view 1234 --json body --jq .body',{encoding:'utf-8'}),'utf-8')"
```

PowerShell's `>` also re-encodes Node's stdout, so do not write files through it. After publishing, assert the body still contains `—` and `→`.

## 7. Re-editing an existing PR

Uploaded images live at `https://github.com/user-attachments/assets/…`. When you
only change the surrounding prose, **reuse those URLs** rather than
re-uploading. Re-running the formatter with the same local files and `--attach`
is idempotent.

## 8. Verify

- The block holds one row per case, and no local reference remains — every
  image points at a `user-attachments` URL.
- The images render and the table reads top to bottom.

## Script

`scripts/format.mjs` is this skill's only script. It needs no npm packages, but it
runs git and imports the repository's `scripts/shot-evidence.mjs`. It renders the
table, checks the "after" images, prints the attach list, and replaces the marked
block. Images only:
`gh --attach` does not rewrite `<video src>`, so recordings are out of scope.
Its arguments are not a public API.
