---
name: pr-screenshots
description: "Attach before/after screenshots to a GitHub pull request as a Case | Before | After table, then publish them with gh --attach. Use when a PR needs visual evidence in its description."
---

# Before/after screenshots in a PR body

The instructions live in the repository, beside the formatter they describe:

`.agents/skills/pr-screenshots/SKILL.md`

1. Read that whole file from the root of the checkout whose PR you are editing,
   in ranges if the output is cut. Use that checkout's copy, so the instructions
   match its `scripts/format.mjs`. Done when you have read through its last
   section, Script.
2. Follow it for the request that invoked this skill.

Get the user's approval for each GitHub edit before making it.

If the file is missing, tell the user that this skill needs an
`obsidian-rss-dashboard` checkout based on `dev`, and stop.
