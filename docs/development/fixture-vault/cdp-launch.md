# Launch Obsidian for CDP

Part of the [Fixture Vault](../fixture-vault.md) guide. This page covers the
profile, launching on the right app version, closing start-up surfaces, and the
window size. To attach and drive, see [cdp-drive.md](./cdp-drive.md).

## What the drive script does

`npm run fixture:drive -- [--profile <dir>] [--vault <dir>]` is the supported
route; [`scripts/fixture-drive.mjs`](../../../scripts/fixture-drive.mjs) is the
source of truth for its steps. In order, it:

1. runs `doctor --launch` on the profile (below),
2. opens the vault with the `vault-open` IPC call (a fresh profile starts at the
   vault picker, whose **Open folder as vault** is a native dialog CDP cannot
   drive),
3. runs `enable-plugin` (Restricted mode, below),
4. runs `prepare-vault` ([Prepare the window](#prepare-the-window)),
5. installs the Notice observer ([cdp-drive.md](./cdp-drive.md#capture-notices)),
6. prints the harness prefix and the `stop` command.

Run those steps by hand only to debug one of them. The profile defaults to a
temp folder named with the process id; if you pass `--profile`, name it after
your worktree and never reuse another session's.

## The profile and the port

`--remote-debugging-port=0` lets Chromium pick a free port and write it to
`<profile>\DevToolsActivePort`. Every harness call that passes `--profile <dir>`
reads that port, so two sessions cannot attach to each other's window. The
harness trusts a profile's own recorded port, so a reused profile is a reused
window. Pin a port with `--port` or `CDP_PORT` only when you need a fixed one.

A disposable profile keeps its **own** `obsidian.json` and `obsidian.log`: after
`vault-open` its registry lists exactly the vault that was opened, and its log
names the app package that loaded. Do not pre-seed either file; read the log to
learn what ran. `--user-data-dir` is Chromium-only, so Obsidian still reads
`%APPDATA%` for anything outside the profile.

## Launch on the newest app Obsidian has downloaded

**The installer's version is not the running version.** Obsidian ships updates
as a downloadable app archive (`%APPDATA%\obsidian\obsidian-<version>.asar`) and
loads it from the _user-data directory_ at the next launch. A disposable
`--user-data-dir` has no such archive, so it boots the installer's build and
every checklist item describes the wrong app. `Obsidian.exe`'s `ProductVersion`
never moves; do not quote it.

Use `doctor --launch` for fixture testing. It copies the newest valid updater
archive already in Obsidian's app-data folder into the profile, launches
Obsidian, and reports the version it loaded:

```powershell
npm run fixture:doctor -- --profile <profile> --vault (Resolve-Path .fixture-vault).Path --launch
```

It must be the first launch of the profile: do not start `Obsidian.exe`
directly first, or the profile may already run the older build. The exception is
a Real Sync pass, which attaches to the maintainer's real profile under the
[Real Sync runbook](../real-sync-runbook.md) and
[ADR 0035](../../adr/0035-test-real-obsidian-sync-in-the-real-vault.md).

- The launch never downloads an archive. With none available it continues on
  the installer's build and records that fallback and the loaded version.
- A version older than the locally expected one is a warning; the plugin's
  `minAppVersion` is a hard floor and fails.
- `doctor` also compares the repo's `main.js` and `styles.css` with the copies in
  the fixture vault. Plain `doctor` is passive: it neither launches nor modifies
  the profile.
- `prime` is for explicit setup: it copies the newest archive this machine
  already has, offline; `--refresh` replaces an older one, and `--fetch`
  downloads one only on request (that path does not verify Obsidian's signature).

Read the running version from the renderer with the `version` command
([cdp-drive.md](./cdp-drive.md#command-cheat-sheet)) and quote that in evidence.

**Restricted mode.** A fresh profile starts with community plugins off, so the
plugin stays disabled after `vault-open` until
`node scripts/obsidian-cdp.mjs --profile <dir> --expect-vault <vault> enable-plugin`
turns them on, clicks a `Trust author` prompt if one shows, and waits for
`rss-dashboard`. It waits 30 s unless `--wait` sets another budget, so leave
`--wait` off. If the plugin has not loaded a few seconds after the click, it runs
the enable sequence itself; if that is rejected, the command fails at once and
names the error. It leaves the Settings window open for `prepare-vault`.

## Prepare the window

Opening the vault leaves three surfaces in front of the dashboard:

```sh
node scripts/obsidian-cdp.mjs --profile <profile> --expect-vault <vault> prepare-vault
```

It closes the **vault picker** (`starter.html`) left by `vault-open`, closes the
**Settings** window that enabling community plugins opens (the surface #1279
fixed for the Linux launch script), and collapses the workspace **side panes**
(the template ships no `.obsidian/workspace.json`, so the default left pane
covers the dashboard). It needs `--profile` and `--expect-vault`, so it can only
touch this session's windows. Pass `--keep-settings` when the checklist tests a
settings feature, and `--keep-left` when an item drives the file explorer.

Stop only your own instance:

```sh
node scripts/obsidian-profile.mjs --profile <dir> --delete stop
```

It matches the `--user-data-dir` exactly, so a profile named `x` never claims
the Obsidian of `x2`, and `--delete` removes the profile directory afterwards
(it refuses a directory without `obsidian.log` or `DevToolsActivePort`). Never
blanket-kill Obsidian, or other sessions lose their sandbox.

## Set the canvas

Window size is part of the test. A drive that inherits the default window can
span two layout bands in one run: #732 captured a "desktop" row at 1023 CSS px,
one pixel inside the stylesheet's `max-width: 1024px` group, and the next row at
1499 px. Neither capture said which.

```powershell
node scripts/obsidian-cdp.mjs --profile <profile> viewport desktop   # 1440x900
node scripts/obsidian-cdp.mjs --profile <profile> viewport report    # what it is now
```

`viewport desktop` resizes the real window and prints
`innerWidth x innerHeight @ devicePixelRatio`, the layout band, and whether the
width sits on a breakpoint. Record that line beside every screenshot and `@ax`
log: a row that does not state its viewport is incomplete. The default canvas is
1440x900 because it sits inside the `1400-1600` band; never pick a width on a
breakpoint edge.

`phone` (390x844), or an explicit `WxH`, is available too. In a `repl` script,
`@viewport desktop` sets an **emulation** override instead of resizing the
window, which reaches a band the display cannot host; an override dies with the
CDP connection, so keep it in the same script as the steps it applies to.
`@viewport window desktop` resizes the real window from inside a script. Only
the vault window is resized; the Settings window keeps its own size.

Resizing goes through the renderer's `window.resizeTo`, because Electron
implements none of the CDP window commands. That sets the viewport rather than
the frame, but can land a pixel short at devicePixelRatio 2, so the command asks
again for what the last attempt did not deliver and reports what it measured. A
window that will not take the size is reported as a failure.
