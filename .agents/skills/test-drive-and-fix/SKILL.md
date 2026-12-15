---
name: test-drive-and-fix
description: Drive the real app to verify the current work and report results without changing code or committing.
disable-model-invocation: true
---

# Test Drive and Report

You take over the machine and **run** the checklist yourself: drive the real
app, gather evidence, and report what happened. This is a report-only run: do
not change source or test code, fix failures, commit, push, or create follow-up
tasks. The user is likely away; record decisions for the final report and
continue independent checks. (For a list the user clicks through by hand, they
invoke `/manual-test-checklist`.)

For Obsidian, prefer the repository's guarded headless CDP route. Use the
Computer Use skill only when a specific CDP limitation blocks the check or the
scenario requires verifying real mouse/keyboard clicks, drag behavior, native
chrome, or an OS dialog. Do not load or use Computer Use just to inspect DOM,
application state, or screenshots that CDP can provide. Before escalating,
state which observable CDP could not establish; then read and follow the
Computer Use skill's access and interaction rules.

To toggle Obsidian mobile emulation from the Chrome DevTools Console, run
`this.app.emulateMobile(!this.app.isMobile);`.

## 1. Build the checklist

Read `docs/development/test_coverage/test-scenarios.md` in full and build the
scenario list from it. For each item add the **route** you will drive it
through, from the lightest-route ladder in the execution reference. Print the
numbered checklist with routes before starting, so the user can see the plan if
they are watching. Done when every item has action → expected result → route.

## 2. Run it

Read `docs/development/test_coverage/test-execution.md` in full for the routes,
sandbox setup, evidence rules, statuses, and report format, and follow it. You
are running in report-only mode; a failed item is 🔴 or ❓, never 🔧 Fixed.

For an Obsidian scenario, begin with guarded CDP and verify the attached
window's vault path with `--expect-vault`. Escalate to Computer Use only under
the conditions above; a request for screenshots or a visual inspection alone
does not require real clicks.

When capturing evidence, write `manifest.json` beside the captures in
`.agent/test-evidence/<branch>/`. Record the tested commit SHA and build
identity, Obsidian version, disposable vault profile (never a personal vault
path), viewport, theme, scenario/state for each capture, and each capture
filename. Do not include personal vault paths or user feed/article data. Update
the manifest whenever evidence is recaptured or the tested build changes. Treat
captures without a matching manifest as unverified and do not report them as
current-build evidence.

When a failure is reproduced, capture its broken state before changing code.
Give that capture a unique failure-state filename beside the base and fixed
captures, add it to the manifest, and verify the file exists. Never overwrite a
failure-state capture with a fixed-state screenshot.

## 3. Record failures and park decisions

A **decision** is anything where the expected result is genuinely ambiguous or
the proposed resolution changes product behavior, UX copy, scope, or data: the
user's call, not yours. Do not attempt a fix or choose on the user's behalf.
For each one:

1. Mark it ❓ with the options and your recommendation.
2. Continue with the next item. When later items depend on the answer, test
   them under your recommended answer and say so.

For a failure, confirm it is not caused by the sandbox (stale build, missing
seed data, or an unloaded plugin); correct test setup and rerun once. Record
the observed behavior and evidence, then continue without changing code or
creating a follow-up task.

## 4. Report

Done when every item has a terminal status, required evidence is saved and
findable, and the sandbox is left in a known state. Follow the report format
in the execution reference, and append:

Before closing, account for every checklist item. A local route that remains
runnable is still in progress: drive it or record the specific observed blocker
and rerun the setup once. Use ⏭ only for checks that require unavailable
hardware or a second device. Do not report an unfinished local route as a
hand-off.

1. Each failure in the repo's bug report format (in `AGENTS.md`/`CLAUDE.md`
   when defined), one per 🔴.
2. ❓ Parked decisions: question, options, recommendation.
3. Validation performed and its results. State clearly that no code changes
   or commits were made by this report-only run.
