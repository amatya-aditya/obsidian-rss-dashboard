# CDP recipes

Part of the [Fixture Vault](../fixture-vault.md) guide. Recipes built on the
harness in [cdp-drive.md](./cdp-drive.md). Every command takes
`--profile <profile> --expect-vault <vault>`, the prefix `fixture:drive` prints.

## Capturing the podcast player

A podcast check turns on the player, so a capture of the episode list instead of
it proves nothing. The player sits at the top of the Reader, above a collapsed
**About** tab (notes and metadata, no rows) and a separate
episode-list section, so scrolling one pane to browse episodes is enough to drop
the transport row out of frame.

Drive it in this order: `npm run fixture:serve` ([fixture-server.md](./fixture-server.md)),
filter the dashboard to **The Changelog (fixture)**, click the episode card, then
act through the player and the Reader toolbar. `shot --focus <selector>` puts the
element under test in frame before capturing, opens any collapsed `<details>`
above it, and **fails** when the selector matches nothing:

```sh
node scripts/obsidian-cdp.mjs --profile <profile> --expect-vault <vault> \
  shot player.png --focus .rss-reader-podcast-container
```

In a `repl` script the flag goes on the step: `@shot player.png --focus
.rss-reader-podcast-container`. It opens a collapsed `<details>` that is the
target or contains it and otherwise just frames the match; the selector resolves
with `querySelector`, so the first match wins. A capture of transport, chapter or
download state must show the transport row and the element the check is about; a
notes check frames the **About** tab instead, with no transport row.

Selectors the podcast checks use, from the player down:

| What                                                      | Selector                                                                                                                                                                   |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The player, the title, the audio element (`src` = source) | `.rss-reader-podcast-container`, `.podcast-title-display`, `.rss-reader-podcast-container audio`                                                                           |
| Play/pause, rewind 30, forward 30                         | `.rss-play-pause`, `.rss-rewind`, `.rss-forward`                                                                                                                           |
| Time label, length, scrubber, filled bar                  | `.rss-current-time`, `.rss-duration`, `.podcast-progress-bar`, `.podcast-progress-bar-filled`                                                                              |
| Chapter line, sleep band                                  | `.podcast-chapter-label`, `.podcast-sleep-band`                                                                                                                            |
| Download status line, its Cancel/Undo action              | `.podcast-download-status-text`, `.podcast-download-status .podcast-download-status-action`                                                                                |
| Speed, sleep timer                                        | `.rss-speed-control`, `.rss-sleep-timer-btn`                                                                                                                               |
| Episode tabs, the open panel                              | `.podcast-episode-tab` (`[aria-selected="true"]`), `.podcast-episode-tab-panel:not([hidden])`                                                                              |
| Episode list and one row (section below the player)       | `.podcast-episode-list-section`, `.episode-list`, `.episode-list-row-container` (`.active`, `:nth-child(n)`), `.episode-list-row`, `.episode-list-audio-action`            |
| Filtering the dashboard to the podcast feed               | `.rss-dashboard-sidebar .rss-dashboard-feed.podcast-feed`                                                                                                                  |
| Download via the Reader toolbar                           | `[data-rss-action="save"]` then `.menu-item-title` (first is `Download podcast audio`; the inline reader has its own `save` action, so scope the click to the Reader leaf) |

The episode list renders 20 rows at a time and offers **Load more episodes**, so
an episode outside the first 20 is not in the DOM until the list is widened.

## Capturing the Dashboard article header menu

The ☰ menu, not an article's right-click menu, in light, dark and phone layouts:

```text
@viewport desktop
@dashboard
@eval document.body.classList.remove("theme-dark"); document.body.classList.add("theme-light")
@click .workspace-leaf-content[data-type="rss-dashboard-view"] .rss-dashboard-hamburger-button
@wait 300
@shot menu-light.png
@eval document.body.classList.remove("theme-light"); document.body.classList.add("theme-dark")
@wait 300
@shot menu-dark.png
@key Escape
@eval app.emulateMobile(true)
@wait 1500
@viewport phone
@dashboard
@click .workspace-leaf-content[data-type="rss-dashboard-view"] .rss-dashboard-hamburger-button
@wait 300
@shot menu-phone.png
@eval app.emulateMobile(false)
```

- `Element is not visible`: the Dashboard is in a background tab. Run `@dashboard`.
- The menu closes itself: a render rebuilds the header (a feed refresh reopens it).
  Click and capture straight after `@dashboard`, which waits for renders to stop.
- `app.setTheme()` may not repaint before the capture, so swap the `body` classes.
- `app.emulateMobile(true)` reloads the window, and a wide one gets the tablet
  layout, so narrow it too. It persists: if the script stops early, run its last line.

## Drive the Settings window under the guard

The Settings window has no `app` and is not `index.html`, so the ownership guard
would refuse it. The harness treats it as a **companion target**: a page on the
same port whose title is `Settings - <vault name> - Obsidian <version>`, where
`<vault name>` is the folder name of the `--expect-vault` path (case-insensitive)
and the url is `about:blank`. It first confirms the vault window on that port is
the expected vault, then trusts the Settings window beside it. This works only
when `--profile` pinned the port to your own instance; without `--profile` or
`--expect-vault`, or when the title names another vault, it refuses.

| Command                      | Effect                                                                                                              |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `--settings eval ./probe.js` | Evaluate in the Settings window instead of the vault window (`--settings shot <out.png>` captures it).              |
| `@settings` (repl step)      | Switch the connection to the Settings window, guarded the same way.                                                 |
| `@vault` (repl step)         | Switch back to the vault window, checked against `--expect-vault` and `--profile`, whether or not Settings is open. |
| `open-settings <tab-id>`     | In the vault window, run `app:open-settings` and `app.setting.openTabById(<tab-id>)`, then wait for the window.     |

`open-settings` prints the window it found, so the next `--settings` call attaches
to a ready window; `--wait <ms>` sets how long it waits (default 10000). The
plugin's tab id is `rss-dashboard`:

```sh
node scripts/obsidian-cdp.mjs --profile <profile> --expect-vault <vault> open-settings rss-dashboard
node scripts/obsidian-cdp.mjs --profile <profile> --expect-vault <vault> --settings shot settings.png
```

This captures the real Settings layout under the ownership check, unlike mounting
the tab in an overlay or `@target Settings` without the guard.

## Phone width

A phone is two things: a narrow viewport **and** Obsidian's mobile platform
classes, which carry a different token set (see
[Reading Obsidian's own CSS](../obsidian-core-css.md)). A width-only emulation
misses the second, and a settings surface can look right at 390px while being
invisible on the phone.

**Width only (fast, layout only).** Inside one `repl` script, `@settings` then
`@viewport phone` narrows the Settings window and turns on touch emulation, so
`(hover: none)` and `(pointer: coarse)` match. The emulation lives in that
connection, so the capture must stay in it:

```text
@settings
@viewport phone
@shot phone-settings.png
```

This does not add `is-mobile`/`is-phone`, so tokens still resolve to their
desktop values. The Settings popout is `about:blank` with no viewport meta, where
`mobile: true` in `Emulation.setDeviceMetricsOverride` lays the page out at the
980px default; the harness keeps `mobile: false` for that target and relies on
touch emulation alone.

**Full phone (the real thing).** Drive the **vault** window instead:
`app.emulateMobile(true)` switches the app to its mobile platform and Settings
opens in that same window, so the mobile tokens apply. This is the state the
#1819 invisible-group bug reproduced in. `app.emulateMobile` persists in the
profile, so use a disposable one; `--mobile` switches it back at the end, and a
relaunch is the reliable reset.

## Checking the settings layout

`scripts/check-settings-layout.mjs` (`npm run check:settings-layout`) owns the
checks that used to be a hand-run sweep: no settings pane or control clips its
content, every dropdown row follows the 400px pane rule, every reviewed row
keeps a visible fill from the platform's own tokens, no toggle stretches, and
every clear button stays compact at the end of its input. On Tags it also opens each opacity
disclosure and measures the slider beside its number field and percent suffix.

It audits every page the plugin's settings list shows, at five window widths.
A new page is covered without a change to the script. `REQUIRED_PAGES` names the
pages that must exist, so update it when you rename or remove one.
`EXCLUDED_PAGES` skips a page with a known layout bug and needs its issue number.

The check reads the vault as it is and does not switch features on or off, so a
row that depends on a setting is covered only while it shows. An empty input is
filled to measure its clear button and then restored, without saving anything.

```sh
# desktop and touch; the script opens Settings itself
node scripts/check-settings-layout.mjs --profile <profile> --expect-vault <vault>
node scripts/check-settings-layout.mjs --profile <profile> --expect-vault <vault> --touch

# the phone token set
node scripts/check-settings-layout.mjs --profile <profile> --expect-vault <vault> --mobile

# a tablet, in portrait and landscape: no control may squeeze its row's name
node scripts/check-settings-layout.mjs --profile <profile> --expect-vault <vault> --tablet
```

Run the desktop, touch, mobile and tablet passes before a pull request that changes
settings layout, and report them in its evidence. The check tolerates 2px of
rounding; the regressions it exists for lost 15px and more. The touch and mobile
passes were verified red against the #1819 rule before it was fixed.

## Android WebView

Obsidian Android's WebView exposes a devtools socket named
`webview_devtools_remote_<pid>`, and its single page has the url
`http://localhost/` rather than `app://obsidian.md`. Forward the socket, then tell
the harness which url prefix marks the Obsidian page:

```sh
adb shell cat /proc/net/unix | grep devtools
adb forward tcp:9444 localabstract:webview_devtools_remote_<pid>
node scripts/obsidian-cdp.mjs --port 9444 --url-prefix http://localhost targets
```

The pid changes each time the app restarts, so look the socket up and forward it
again after a restart. `--url-prefix` (or `CDP_URL_PREFIX`) replaces the
`app://obsidian.md` prefix when the harness picks the vault page; it works with
`eval`, `shot`, `repl`, and `--expect-vault`. The AVD, APK and throwaway device
vault are set up in
[Mobile (Android) setup over adb](../../../test_files/stubs/obsidian-console-probes.md#mobile-android-setup-over-adb).

Reach for full computer control (a mouse-and-keyboard driver) instead of this
route for drags, native chrome or dialogs, and pixel-level layout. CDP handles
DOM reads, selector-based clicks, keyboard input, and screenshots, which keeps
those checks repeatable. Every `@click` batch must pin the session with
`--profile` and name its vault with `--expect-vault`; `@target` steps in that
batch also verify vault ownership.
