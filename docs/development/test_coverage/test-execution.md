# Executing a test checklist

Shared reference for `/test-drive` and `/test-drive-and-fix`: how to drive each
item, capture evidence that stands on its own, and report it. Read
`test-scenarios.md` first for how the list is built.

## Pick the lightest route

For each item choose the cheapest route that exercises the real thing:

- **Script/CLI**: commands, a REPL snippet, reading a written file.
- **Browser pane**: web UIs and dev servers.
- **CDP**: a native Electron app already running with a debug port (Obsidian):
  read the DOM and screenshot through the repo's CDP helper
  (`scripts/obsidian-cdp.mjs`; see `docs/development/fixture-vault.md` and its `fixture-vault/cdp-*.md` pages). Use its
  `@click [left|middle|right] <selector>` step when a real mouse event is
  needed; it clicks the visible center in CSS viewport pixels. Every batch with
  `@click` must pass both `--profile` and `--expect-vault`, and clicks after
  `@target` recheck that the target belongs to the expected vault. Probe
  the common ports 9222, 9333, 9334; launch the app with
  `--remote-debugging-port=<port>` and a disposable `--user-data-dir`.
  Several sessions can share the machine, so guard against attaching to
  another session's window (**Guard the session you attach to** in
  `docs/development/fixture-vault/cdp-drive.md`): give this run its own port and
  profile (the one `npm run fixture:drive` creates, or one named after your
  worktree), and pass
  `--profile <dir>` and `--expect-vault <path>` on every harness call so it
  refuses, with a non-zero exit, unless the attached window is your vault. A
  refusal means another session owns that window: never attach to it, close
  it, or kill it. Stop only your own instance with
  `node scripts/obsidian-profile.mjs --profile <dir> stop`, which matches its
  `--user-data-dir` exactly, never Obsidian as a whole.
- **Computer use**: drags, native chrome, OS dialogs, or pixel-level layout.
  Needs a computer-control capability (Codex `computer`, Claude computer use);
  request `request_access` for every app up front.
- **A second synced device**: not out of reach wholesale. Arrival orders are
  simulated: `SyncSimulator` scenarios in the unit tests, and the
  `npm run fixture:sync` presets (`late-shard`, `user-state-late`, `data-first`,
  `reverse`, `empty-newer-wins`, `dot-folder-skip`) against a live fixture vault
  (`docs/development/fixture-vault/simulating-sync.md`). Real Obsidian
  Sync is driven only in an attended **Real Sync pass** under
  `docs/development/real-sync-runbook.md`, never from `/test-drive` or in CI.
  The first pass's observations are in the probe ledger
  (`test_files/stubs/obsidian-console-probes.md`, "Real Sync pass"). Keep as
  hand-off what no pass recorded: Sync's merge of notes and conflict-file
  naming, a conflict on the plugin's bootstrap `data.json`, Sync's timing
  guarantees (delivery delay varied widely), a second device on another machine
  or the mobile app, and a Sync conflict UI.
- **Out of reach**: a real phone, hardware. Mark it now so it lands in the
  hand-off list instead of silently vanishing.

Pick the lightest route that can observe the behaviour and escalate only when
it cannot: script/CLI, then CDP for a running native app, then full computer
control only when the behaviour needs real input, native chrome, or pixel-level
layout. A CDP screenshot beats a clicked-through run when the only question is
what the UI shows.

For Obsidian, start with guarded CDP. Use computer use only when a specific CDP
limitation blocks the check, or the scenario requires real mouse or keyboard
input, drag behavior, native chrome, or an OS dialog. A request for screenshots
or a visual inspection alone does not qualify. Before escalating, state which
observable CDP could not establish, then follow the computer-use tool's access
and interaction rules.

To toggle Obsidian mobile emulation from the DevTools console, run
`this.app.emulateMobile(!this.app.isMobile);`.

## Set up a sandbox

Every item runs in a **sandbox**: a disposable vault, profile, or dataset where
destructive actions cost nothing. Check memory for a known test environment;
when none is known, ask once, then save the answer to memory. Seed it with
enough data to hit each item's zero/one/many case, rebuild the project, and
load the build into it (for Obsidian: copy the build into the test vault's
plugin folder, reload the plugin, and launch with a debug port and a disposable
`--user-data-dir` so the CDP route works). Real user data is touched only with
the user's explicit go-ahead in chat and after a backup.

### Obsidian fixture preflight

Before UI implementation or the first Obsidian checklist item, identify the
approved disposable vault and its isolated profile. Verify the profile can
start and the target belongs to that vault.

**Launch through the fixture preflight.** `doctor --launch` refreshes the
disposable profile from the newest updater-managed archive already downloaded
by Obsidian, starts the app, and reports the version loaded. If no updater
archive exists, it proceeds with the profile archive or installer build and
records the fallback/version discrepancy. Older-than-target builds warn and
continue; the plugin's `minAppVersion` remains a hard floor:

```sh
npm run fixture:doctor -- --profile <dir> --vault <vault> --launch
```

A fresh profile opens at the vault picker. Open the approved disposable fixture
over the profile-pinned CDP connection and stop unless IPC returns `true`:

```sh
printf '%s\n' 'const opened = window.electron.ipcRenderer.sendSync("vault-open", "<absolute fixture path>", false); if (opened !== true) throw new Error(`vault-open failed: ${String(opened)}`); opened;' | node scripts/obsidian-cdp.mjs --profile <dir> eval -
```

After that succeeds, include `--expect-vault <absolute fixture path>` on every
CDP command:

```sh
node scripts/obsidian-cdp.mjs --profile <dir> --expect-vault <vault> enable-plugin
node scripts/obsidian-cdp.mjs --profile <dir> --expect-vault <vault> eval "Boolean(app.plugins.plugins['rss-dashboard'])"
```

A fresh profile starts in **Restricted mode** with community plugins off;
`enable-plugin` turns them on, clicks the trust prompt if it appears, and waits
for `rss-dashboard`. The guarded expression must then return `true` for the
enabled plugin. After building
and loading the branch under test, use the doctor's bundle comparison with
`--vault <vault>` to confirm that the installed files match the build, then
repeat the guarded expression after reload. If the disposable target is missing
or has the wrong vault, report rendered evidence as pending with the failing
step and continue with source checks.

`doctor` must not fail before the checklist starts. It names the archive the
profile will load, the `Loaded ... app` line in the profile's `obsidian.log`, the
installer's build, and the plugin's `minAppVersion` floor. Quote the build it
reports in the evidence — never `Obsidian.exe`'s `ProductVersion`, which is the
installer's.

**Set the canvas.** Window size is test input, not an accident: a drive that
inherits the default can span two layout bands. Set it before the first
layout-dependent row and record the line it prints:

```sh
node scripts/obsidian-cdp.mjs --profile <dir> viewport desktop
```

That prints `innerWidth x innerHeight @ devicePixelRatio` and the band. A row
captured without it — or captured at a width on a breakpoint edge — is
incomplete, and review cannot tell which layout it actually exercised.

**Clean the window once the vault is open.** Run `prepare-vault` (see **Prepare
the window** in `docs/development/fixture-vault/cdp-launch.md`) to close the vault picker
and the Settings window enabling plugins opens, and to collapse the side panes,
so only the vault shows. Pass `--keep-settings` only when the item under test is
a settings feature, and `--keep-left` only when it drives the file explorer.

**Promote reusable data.** When an item needs new sandbox data (a fixture, a
seed record, an edge case), decide once: if it is durable and cheap, **promote**
it into the repo's fixture generator and template (and its scenario docs) so the
next tester reuses it; if it is one-off, heavy, or network-bound, build it in a
disposable copy and leave nothing behind. Hand-edits that live only in the
disposable working copy are invisible to the next run.

**Never dirty the change under test.** Building is fine; the working tree stays
clear of edits to the change. Build into the sandbox and leave the checkout as
you found it, so a read-only run (`/test-drive`) genuinely changes nothing.

## Run each item

Work top to bottom. Each item ends in exactly one terminal status:

| Status     | Meaning                                              |
| ---------- | ---------------------------------------------------- |
| ✅ Pass    | Observed the expected result; evidence captured      |
| 🔧 Fixed   | Failed, fixed, re-run, now passes                    |
| 🔴 Open    | Failed; fix blocked or out of scope, with the reason |
| ❓ Parked  | Needs a user decision                                |
| ⏭ Hand-off | Out of reach for you; the user must check it         |

A read-only run has no 🔧: a failure is 🔴 or ❓. A run with write authority
(`/test-drive-and-fix`) may use all five. A read-only run may also sit an item
out as not applicable to the change (⏭); say why.

**Account for every item.** A local route that can still run is in progress, not
a hand-off: drive it, or correct the setup, rerun once, and record the specific
blocker you observed. Apart from the not-applicable case above, use ⏭ only for
what **Pick the lightest route** lists as out of reach or hand-off.

### Before a feed-refresh hand-off

When a scenario includes manually refreshing one selected feed, and a transient
DNS or network error is the only reason to hand it off, try that feed's normal
refresh once in the disposable vault. Record the selected feed and its existing
unread articles first. After refresh settles, reload and inspect the feed's
persisted state in the active storage mode; confirm the feed remains present and
the previously unread articles are still unread. Capture the result as fresh
evidence. If the attempt fails again, report that observed result. This check
does not apply to authentication failures, repeated refresh loops, or cases
where manual refresh is outside the scenario.

**Evidence** is what you observed, not what you expected: a screenshot for
visual items, the exact text or output for the rest. Take a fresh screenshot
after every state-changing action and read it before judging, because UI
settles asynchronously. Post a one-line status per item as you finish it.

**Before/after pairs.** For every item with a visible UI effect, capture a
**before** screenshot on the base build (the branch's merge-base with its
target, for example `origin/dev`) and an **after** screenshot on the branch
build, at the same viewport, theme, and UI state, so the pair compares like
with like. Shoot all the befores first, then load the branch build and shoot
the afters. Save them outside the vault and outside tracked files, as
`<repo>/.agent/test-evidence/<branch>/<NN>-<slug>-before.png` and
`...-after.png` (`.agent/` is gitignored). When a before cannot exist (a brand
new control with no prior state), take the after alone and say why.

**Failure captures.** When a failure is reproduced, capture its broken state
before any code changes. Give the capture a unique failure-state filename beside
the before and after captures and verify the file exists. Never overwrite it
with a fixed-state screenshot.

**Evidence manifest.** A `shot` or `@shot` saved under
`.agent/test-evidence/<branch>/` records itself in the `manifest.json` beside it,
under `captures.<file name>`: the commit, a fingerprint of the shipped source,
whether the vault's build matches the repo's, Obsidian version, profile name,
viewport and theme. Run `scripts/obsidian-cdp.mjs` from the checkout you built.
If the command says it did not replace an image, fix the manifest it names first.
Add only a `scenario` to each entry, failure captures included; retaking a capture
keeps it. Never include a personal vault path or user feed/article data.

A capture marked `unverified`, or with no entry, is not current-build evidence: do
not report it as such. A **before** capture is expected to be unverified when the
base build came from another checkout. The `pr-screenshots` formatter refuses an
**after** image that is unverified or older than the shipped source at `HEAD`. The
tool cannot tell that you edited the source without rebuilding, or copied a build
without reloading Obsidian, so rebuild and reload before you capture.

**Persisted-state changes.** When an item refreshes, migrates, or backfills a
record that predates the branch build, verify the baseline is durable before
switching builds. Under the base build, wait for the save or refresh to finish,
record the feed and article IDs, reload, and confirm the same records remain in
the active storage mode with their pre-change values. Then load the branch build
without resetting the vault, perform the action, reload, and confirm those same
IDs now have the expected values. If a record disappears or its identity
changes, correct the seed setup and restart the item; a newly re-added record
does not prove the stored-record transition.

Frame the change, not the page. Scroll, expand (for example a textarea's
`rows`), or crop until the exact lines or elements that changed are in view.
Before reporting a pair, open both images and confirm they visibly differ where
the change is. A pair that looks identical is not evidence: reframe and reshoot.
When the change lives in a file (a saved note, written config), also save the
before and after text next to the screenshots and report their diff.

## Report

Done when every item has a terminal status and the sandbox is left in a known
state. Then report:

1. The sandbox that was tested, first line of the report: the full absolute
   path of the vault (or profile/dataset) and the build identifier loaded into
   it (for example the status-bar build stamp). Say whether it is still on disk
   and what state it was left in. Always include this, even when the path was
   already mentioned earlier in the run.
2. The checklist with final statuses and one line of evidence each.
3. Before/after screenshots: for each visual item, the absolute paths of the
   before and after PNGs side by side, with one line saying what changed. Send
   the pairs to the user (`SendUserFile`, or attach them) so they can validate
   at a glance without opening the vault.
4. ⏭ Hand-off items the user must check themselves, as checkboxes.

A run with write authority also appends its findings in the repo's bug report
format, its issue drafts, its parked decisions, and the commits it made; see the skill you are
running for those.
