# GitHub pull request descriptions

Moved from `AGENTS.md`; read this before writing or editing a PR body.

Use `.github/PULL_REQUEST_TEMPLATE.md` as the source for PR body structure.
Fill its related-issues section with each relevant issue once; use `Fixes #NNN`
when the PR should close an issue on merge, or `Refs #NNN` when it should link
without closing it. Include exactly one issue-closing reference for each issue
being closed.

GitHub may insert the default-branch (`master`) template even when a PR targets
`dev`. Use the `dev` copy of the template for a `dev` PR. The `master` copy
catches up at the next release merge; do not commit the template change directly
to `master` or a release branch.

Run the applicable manual-test-checklist before writing the PR body when the
change has manual testing steps. Put its steps and results under **Testing**,
and tick the manual-test item only when the test was completed. If it was not,
state why and list the remaining steps; never present unchecked steps as passed.
Say why when no manual test applies.

When creating or editing a pull request from PowerShell, preserve Markdown
literally: use a UTF-8 `--body-file` rather than a double-quoted `--body`
argument. Before handoff, read the stored body with `gh pr view --json body`
and confirm it follows the template, includes the manual-test status and
results, and contains the intended headings, list items, inline code, and
issue-closing reference exactly once.
