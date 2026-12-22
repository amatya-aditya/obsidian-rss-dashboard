---
name: work-on-rss-dashboard-change
description: Plan and implement user-visible features, bug fixes, and GitHub issues for the RSS Dashboard Obsidian plugin, including TDD, risk-based Obsidian audit checks, validation, CHANGELOG updates, and manual testing. Use for requests to add, change, or fix plugin behavior or address a GitHub issue. Do not use for read-only explanations, status checks, general repository questions, or release-only work that does not modify plugin behavior.
---

# Work on an RSS Dashboard Change

The workflow lives in the repository, versioned with the code it governs:

`.agents/skills/work-on-rss-dashboard-change/SKILL.md`

1. Read that whole file from the root of the current checkout, in ranges if the
   output is cut. If it is missing there, run `git fetch origin` and read it with
   `git show origin/dev:.agents/skills/work-on-rss-dashboard-change/SKILL.md`.
   Done when you have read through its last section, the hand-off.
2. Follow it for the request that invoked this skill. Its relative links resolve
   from its own folder.

If neither read finds the file, tell the user that this skill needs an
`obsidian-rss-dashboard` checkout, and stop.
