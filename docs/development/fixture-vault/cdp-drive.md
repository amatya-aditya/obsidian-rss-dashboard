# Drive the vault over CDP

Part of the [Fixture Vault](../fixture-vault.md) guide. Launch first
([cdp-launch.md](./cdp-launch.md)); for the podcast player, Settings window,
phone width, and Android, see [cdp-recipes.md](./cdp-recipes.md).

## Guard the session you attach to

By default the harness attaches to the first Obsidian target it finds, which on a
shared machine may belong to another session. Add an ownership expectation so it
refuses, with a non-zero exit, unless the attached window is the vault you meant:

| Option                  | Effect                                                                                                                                                 |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `--expect-vault <path>` | Refuse unless `app.vault.adapter.getBasePath()` matches `<path>` (case-insensitive, separators normalised).                                            |
| `--profile <dir>`       | Pin the profile's own recorded port ([cdp-launch.md](./cdp-launch.md#the-profile-and-the-port)), and refuse any target that is not the expected vault. |
| `--wait <ms>`           | Poll `/json/list` for up to `<ms>` until a ready vault target appears; without it, the harness fails fast.                                             |

A **ready** target is a real vault window (`app://obsidian.md/index.html` with a
readable `app.vault.adapter.getBasePath()`), not the picker. With `--profile`,
the profile's own recorded port is trusted: if its target is not the expected
vault, the harness fails loudly instead of falling back to another port. The
environment variables are `CDP_EXPECT_VAULT`, `CDP_PROFILE`, and `CDP_WAIT`.

If the harness refuses, the diagnostic prints the expected and actual vault
paths, the port it probed, and the selected window's title (which carries the
vault name and running version). Check that the actual path is the fixture vault
you meant, and that a `--profile` port belongs to this worktree: a stale profile
can point to an older or unrelated process. Relaunch
([cdp-launch.md](./cdp-launch.md)) and retry, or run `targets` to compare every
window's port and title with the refusal.

## Command cheat-sheet

Every line takes the guard flags `--profile <profile> --expect-vault <vault>`:

```sh
node scripts/obsidian-cdp.mjs targets                # list windows
node scripts/obsidian-cdp.mjs eval ./probe.js        # one expression, from a file
echo "document.title" | node scripts/obsidian-cdp.mjs eval -   # or stdin
node scripts/obsidian-cdp.mjs shot dashboard.png     # one screenshot (recorded in manifest.json under .agent/test-evidence/)
node scripts/obsidian-cdp.mjs repl ./steps.txt       # many steps, one connection
node scripts/obsidian-cdp.mjs version                # the running Obsidian version
node scripts/obsidian-cdp.mjs plugin-build           # is rss-dashboard loaded, and its onload text
node scripts/obsidian-cdp.mjs viewport desktop       # set the canvas
node scripts/obsidian-cdp.mjs prepare-vault          # clean the window
node scripts/obsidian-cdp.mjs notices                # Notices raised since the last call
```

`plugin-build` is read-only: it prints whether `rss-dashboard` is loaded and the
text of its running `onload`, so the loaded code can be matched to the vault's
`main.js` after a reload. Run `--help` for the full command list.

The committed Obsidian console probes under `test_files/stubs/probes/` drive this
harness. `npm run stub:probes` re-runs the library (the version guard first) so
its output can be diffed against the records; see
[Re-running these probes](../../../test_files/stubs/obsidian-console-probes.md#re-running-these-probes-drift-check)
for the setup, the diff rule, and the triggers. A real Obsidian **mobile** app is
driven the same way over an Android emulator
([Mobile (Android) setup over adb](../../../test_files/stubs/obsidian-console-probes.md#mobile-android-setup-over-adb)).

## `eval` and `repl`

`eval`'s expression runs in the app's renderer, where `app` is the Obsidian API.
It is evaluated in REPL mode, so a bare top-level `await` works and a later step
can redeclare a `const` or `let` from an earlier one; a promise is waited
for only if you `await` it, and otherwise prints `{}`.

A command that opens a view, such as
`app.commands.executeCommandById("rss-dashboard:open-dashboard")`, can leave
`eval` waiting until it times out after 30 s (seen on the Obsidian build `version` reports, with or
without `await`). Start it from a timer and return at once, then read the result
in a second `eval`:

```js
setTimeout(
  () => app.commands.executeCommandById("rss-dashboard:open-dashboard"),
  50,
);
1;
```

A `repl` script (alias `batch`) runs every step over one connection, so nothing
drifts between them. Each step starts with `@`: `@eval` (an inline expression,
or a multi-line body up to the next `@` line), `@shot <path>`, `@wait <ms>`,
`@target <text>` (switch to another window and keep going), or the input steps
[below](#mouse-keyboard-and-accessibility-tree-steps). Open the dashboard, wait
for it to render, read the first card previews, and screenshot:

```text
@dashboard
@eval
Array.from(document.querySelectorAll(".rss-dashboard-card-preview-region"))
  .map((element) => element.textContent.trim())
  .slice(0, 3)

@shot dashboard.png
```

`@dashboard` brings the Dashboard to the front, opening it if needed, then waits
until its DOM has not changed for 500 ms. `data-rss-ready` alone is not enough:
it marks the first render, and later renders leave it set. After 10 s the step
fails and names the cause (plugin not loaded, leaf still hidden, first render
unfinished, or still re-rendering). It needs `--profile` and `--expect-vault`.

## Mouse, keyboard, and accessibility-tree steps

These steps check real pointer and keyboard input and what a screen-reader user
meets, which DOM reads and synthetic events can miss:

| Step                         | Effect                                                                                                                                                                                      |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@click [button] <selector>` | Real mouse click at the visible center of the first match. Buttons: `left` (default), `middle`, `right` (opens context menus); CSS viewport pixels. Needs `--profile` and `--expect-vault`. |
| `@key <key> [count]`         | Presses a real key through the browser's input pipeline, `count` times: `Tab`, `Shift+Tab`, `Enter`, `Escape`, `Space`, `ArrowDown`, `Shift+F10`, `t`, `Shift+s`.                           |
| `@ax <selector>`             | Prints the accessibility node of the first match: role, name, `ignored`, and properties such as `level`, `checked` or `expanded`.                                                           |
| `@axquery <role> <selector>` | Prints the exposed nodes with that role inside the first match, with a count. Ignored nodes are left out.                                                                                   |

Use `@key` rather than `element.dispatchEvent(new KeyboardEvent(...))` for focus
behavior: a synthetic event does not move focus on Tab, activate a button on
Enter, or fire `contextmenu` on Shift+F10. Use `@ax` and `@axquery` to confirm
roles and names; the DOM can mislead in both directions (a `div` with
`role="heading"` is a heading, and a `<footer>` outside sectioning content
becomes a `contentinfo` landmark).

```text
@axquery heading .workspace-leaf-content[data-type="rss-dashboard-view"] .rss-dashboard-article-card
@ax .workspace-leaf-content[data-type="rss-dashboard-view"] .rss-dashboard-feed

@eval document.querySelector('.workspace-leaf-content[data-type="rss-dashboard-view"] button[aria-label="Add folder"]').focus()
@key Enter
@wait 800
@key Tab 4
@eval document.querySelector(".modal-container").contains(document.activeElement)
@key Escape
```

Gotchas:

- Scope selectors with `.workspace-leaf-content[data-type="..."]`. The tab header
  carries the same `data-type`, so a bare `[data-type="..."]` can match it first.
- Set the canvas before layout-dependent keys (`viewport desktop`). A narrow or
  off-band window switches to the compact layout, which hides the sidebar and
  moves header controls into the ☰ menu, so `Shift+s` and `focus()` do nothing.
- `@axquery` on a large subtree with no match (the Reader body, Discover's cards)
  can outlast the call timeout. Point the selector at a smaller element.
- Dashboard hotkeys answer only while the dashboard leaf is active. Activate it
  with `app.workspace.setActiveLeaf(leaf, { focus: true })`.

To act on another window, `@target <title>` reconnects by title (the Settings
window has its own guarded route in [cdp-recipes.md](./cdp-recipes.md#drive-the-settings-window-under-the-guard)).
Opening **Settings** creates a second page target titled
`Settings - <vault> - Obsidian <version>` (url `about:blank`, no `app`). It makes
`--target <vault>` ambiguous and points `activeDocument` at the wrong window, so
close it before you target the vault; `window.close()` works on it:

```text
@target Settings
@eval window.close()
```

## Capture Notices

A Notice disappears within seconds, so a drive cannot read one after the fact.
`notices` installs a `MutationObserver` in the vault window on its first call and
buffers every Notice raised after that (the newest 200, with timestamps). Each
call prints the buffer as `time  text` lines (`--json` prints an array) and
clears it. The observer must exist before the action that raises the Notice, so
`npm run fixture:drive` installs it at launch; the first call on any other
session prints a note that earlier Notices were missed. A window reload drops the
buffer and the observer, so call `notices` again after one. It watches the main
vault window only, not popouts, and records a Notice as it appears, so a later
`setMessage` change to its text is not seen.

## Renderer behaviour to know

Facts about the running build (confirm it with `version`) that only a live window shows. Check them before
building a probe on the opposite assumption:

- On a fresh profile `app.plugins.enabledPlugins` already lists `rss-dashboard`
  (from `community-plugins.json`) while the trust prompt is still showing and
  nothing is loaded. Only `app.plugins.plugins["rss-dashboard"]` says the plugin
  loaded.
- The full manual enable sequence (`setEnable(true)`, `loadManifests()`,
  `enablePluginAndSave`) calls `app.plugins.loadPlugin` twice. That is Obsidian's
  own behaviour, not a double load: the ribbon shows one "RSS Dashboard" icon.
- A new Notice can add `.notice-container` and `.notice` in one mutation batch,
  so an observer sees the same element as a container child and as itself.
  Record elements once.
