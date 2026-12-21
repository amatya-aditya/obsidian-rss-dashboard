# Fixture Vault

The fixture vault is the one shared starting point for manual testing. Every
maintainer opens the same seeded feeds, articles, tags, and settings, so a bug
found in it can be reproduced by anyone from a clean reset.

**Manual testing happens only in the fixture vault, never in a personal
vault.** A personal vault holds real reading history and notes that a bug or a
storage migration can damage, and its state can't be shared or reset.

## Layout

| Path                                 | What it is                                                                                                         |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| `test_files/fixture-vault/`          | The pristine template, tracked in git. Testing never changes it.                                                   |
| `.fixture-vault/`                    | The working copy you open in Obsidian. Gitignored and disposable.                                                  |
| `scripts/setup-fixture-vault.mjs`    | Creates or resets a working copy and installs the current build (`npm run fixture:vault`).                         |
| `scripts/generate-fixture-vault.mjs` | Regenerates the template's seeded plugin data (`npm run fixture:vault:generate`).                                  |
| `test_files/fixture-pages/`          | Committed HTML pages and images the fixture server serves to seeded articles.                                      |
| `scripts/fixture-server.mjs`         | Serves `test_files/fixture-pages/` over HTTP (`npm run fixture:serve`).                                            |
| `scripts/obsidian-cdp.mjs`           | Drives the running app over the DevTools Protocol (see [Driving the vault over CDP](#driving-the-vault-over-cdp)). |

Inside the template:

| Path                                        | Contents                                                             |
| ------------------------------------------- | -------------------------------------------------------------------- |
| `.obsidian/community-plugins.json`          | Enables `rss-dashboard`. The build is copied in by the setup script. |
| `.obsidian/plugins/rss-dashboard/data.json` | The plugin's bootstrap pointer to the vault metadata folder.         |
| `rss-dashboard-data/data.json`              | Plugin settings, feed list, folders, and tags.                       |
| `rss-dashboard-data/feeds/<feedId>.json`    | One Shard storage v2 article shard per feed.                         |
| `rss-dashboard-data/user-state.json`        | Read, starred, saved, tag, and playback state, keyed `feedId:guid`.  |
| `import-fixtures/`                          | One file for each import dialog.                                     |
| `saved-articles/`                           | The note behind the seeded saved article.                            |
| `welcome.md`, `notes/`                      | Ordinary notes, so the vault looks like a real one.                  |

The data uses **Shard storage v2**, the current default, with the storage and
metadata folders visible (`rss-dashboard-data/`, not a dot-folder) so you can
inspect the files in a file manager or editor. The settings file stores only
values that differ from the plugin's defaults; the plugin fills in the rest and
writes a complete file on its first save.

## Set up, reset, and open

Build the plugin first, so there is a `main.js`, `manifest.json`, and
`styles.css` in the repository root:

```sh
npm run build        # or leave `npm run dev` running
npm run fixture:vault
```

The script prints the folder to open. In Obsidian, choose **Open another
vault** → **Open folder as vault** and pick that folder (by default
`.fixture-vault/` in the repository root). On first open, Obsidian asks
whether to trust the vault's plugins: choose **Trust author and enable
plugins**.

Run `npm run fixture:vault` again at any time to reset the working copy to the
template. Close the vault in Obsidian first: Obsidian keeps files open, and it
would write its workspace back into the new copy.

Options, passed after `--`:

| Command                                          | Effect                                                                   |
| ------------------------------------------------ | ------------------------------------------------------------------------ |
| `npm run fixture:vault -- <folder>`              | Create or reset the vault in another folder.                             |
| `npm run fixture:vault -- --plugin-only`         | Copy a new build into the existing vault without resetting its data.     |
| `npm run fixture:vault -- --storage legacy-json` | Seed the same content in deprecated Legacy JSON storage.                 |
| `npm run fixture:vault -- --storage shard-v1`    | Seed the same content in deprecated Shard storage v1.                    |
| `npm run fixture:vault -- --show-whats-new`      | Leave the last shown version unset, so What's New opens on first launch. |
| `npm run fixture:vault -- --help`                | Print the usage.                                                         |

The script replaces a folder only when it is empty or carries the
`.rss-dashboard-fixture-vault.json` marker it writes, and it refuses folders
that contain the repository or overlap the template. By default it records the
installed release as the last shown version, so What's New does not open over
the dashboard after every reset.

### Load a new build

1. Rebuild: `npm run build`, or let `npm run dev` rebuild on save.
2. Run `npm run fixture:vault -- --plugin-only` to copy it in, or a plain
   `npm run fixture:vault` to also reset the data.
3. In Obsidian, run **Reload app without saving** from the command palette, or
   `app.commands.executeCommandById('app:reload')` in the developer console.

Turning the plugin off and on again under **Settings** → **Community plugins**
is not an alternative: it re-runs `onload` on the instance already in memory, so
the previous `main.js` stays loaded. `--plugin-only` prints the same turn-it-off-and-on advice; ignore it. To load a build, run **Reload app without saving**, or stop your own instance and relaunch it through `doctor --launch` and `vault-open`. The plugin version does not change between
local builds, so confirm the code — for example, that a method the change added
or removed is present or gone on `app.plugins.plugins['rss-dashboard']` — not
the version.

### Migration testing

`--storage legacy-json` puts every feed, article, and article state into the
plugin's own `data.json`. `--storage shard-v1` keeps settings in the plugin's
`data.json` and article state inside each shard under
`rss-dashboard-data/feeds/`. Both hold the same content as the default, so
after running the storage migration the dashboard should look exactly as it
does in a Shard storage v2 vault.

## Fixture pages and the fixture server

One seeded article, **GitHub Blog: "Article with no feed description"**, ships
an empty description, content, and summary, and its link points at a page served
from this repository instead of `example.com`. The Reader fetches that page when
you open the article and stores the page's description, which is the case where
a card preview falls back to the reader-fetched description (#959, #975).

The tracking-counter scenarios (#1169) point at images served the same way.
Their counters must genuinely load for the defect to be reproducible: a 404
takes the card's error path and hides it. Run the server to check that the
defect still reproduces on a build without the fix. With the fix, no counter is
requested, so the expected view is the same either way.

The **double-encoded-description page** (`double-encoded-description.html`)
backs the #1505 scenario: its `<meta name="description">` and `og:description`
repeat the body's opening, and its `twitter:description` is encoded twice
(`We&amp;#39;re`). The seeded article **Article with a double-encoded page
description** links to it. Open it in the Reader and choose **Show fetched
content**: the **Description** box reads `We're moving the fixture harbor feed…`,
and a build without the fix shows `We&#39;re`.

The **duplicate-lead-photo-credit page** (`credit-caption-page.html`) backs the
#1305 scenario: a caption-only `<figure>` whose credit is repeated as a
paragraph above the body, a differing credit paragraph, a body paragraph, and a
matching paragraph after the body. The seeded article sets a hero from the same
server (`credit-caption-hero.png`), so the caption's figure is lead media.

Fetched content is wrapped in a single root element (Readability's
`#readability-page-1`), which the readers hoist before the body-child cleanup
scans run (#1304). That hoist is what makes the lead-media scan act on this
page: with the hero set, the caption's `<figure>` goes as lead media and the
matching `Photo credit: Jane Doe` paragraph goes with it, while
`Photo credit: John Roe` and the repeat after the body stay. Before #1304 the
figure was never treated as lead media, so the page rendered the same on both
sides of #1305; the pairing is also pinned at the caller level by
`test_files/unit/views/reader-view-html-cleanup.characterization.test.ts` and
`test_files/unit/components/article-renderer-html-cleanup.characterization.test.ts`.

The **feed-advertising page** (`feed-advertising-page.html`) is not a feed but
announces one, and names WordPress so the Save path reaches the same feed
through the plugin's WordPress fallback. No seeded article links it: it is the
page address to type into **Add feed** (or **Edit feed**) when checking that
**Load** resolves a page to the feed **Save** would add (#1201). With **Enable
CORS proxy** off, load
`http://127.0.0.1:8787/feed-advertising-page.html`: **Title** and **Latest
entry** fill from the synthesized feed, and the URL field rewrites to
`http://127.0.0.1:8787/user-agent-feed.xml`.

Serve the files in a second terminal before opening the article, and when
checking that a counter really loads:

```sh
npm run fixture:serve
```

The server is dependency-free. It serves the `.html` pages and the `.gif` and
`.png` images directly inside `test_files/fixture-pages/`, plus one synthesized
feed at `/user-agent-feed.xml`, on `127.0.0.1:8787` — the address the seeded
link, the counter images, and the seeded feed all use. Every request it answers
prints the identity headers that request carried, so you can confirm what the
fetch actually sent. It also appends every line it prints to
`fixture-server.log` at the repository root (gitignored), announced at startup,
so a finished session keeps its requests after the process is gone; `--log
<path>` writes elsewhere and `--no-log` keeps the terminal only. Read that file
when a check needs the requests themselves — the terminal is not a record. If
that port is already taken, free it, or change
`FIXTURE_SERVER_PORT` in `scripts/generate-fixture-vault.mjs`, regenerate the
template, and reset the vault. With the server stopped the article still opens;
the preview stays blank because the fetch fails, as it would for any unreachable
page, and the seeded User-Agent feed shows a fetch error.

### Podcast audio and the fixture server

The seeded podcast **The Changelog (fixture)** points every episode at
`http://127.0.0.1:8787/podcast-audio.wav`. The server synthesizes ten minutes of
a soft tone rather than committing an audio file, answers `Range` requests so a
media element can seek in it, and trickles it at about 128 KiB/s. A whole
download therefore takes around a minute, which is what makes the podcast
playback scenario testable: start the download of the episode that is playing
and the transfer lands mid-episode (#1929).

The episode durations in the seed match the tone (ten minutes each), so the
scrubber and the saved progress refer to the audio you actually hear. Episode 5
also carries chapter timestamps in its notes, so the chapter line exists to watch
while a switch happens. With the server stopped the episodes cannot play: the
player logs the failed source in the developer console, and — because nothing is
left to fall back to — says `Could not play this episode's audio.` under the
transport controls and announces it once (#1949). A source that is merely slow,
or a switch that works, still says nothing ([ADR 0049](../adr/0049-keep-podcast-playback-position-across-a-source-switch.md)).

#### Large podcast download fixtures

The server can generate large audio on demand, so no large WAV needs to be
stored in the fixture vault or repository. Start `npm run fixture:serve`, then
temporarily set the selected podcast episode's `audioUrl` in the disposable
vault's `rss-dashboard-data/feeds/fx-podcast.json` to one of these URLs:

- `http://127.0.0.1:8787/podcast-audio.wav?sizeMiB=110` for a 110 MiB WAV with
  a declared content length.
- Add `&unknownLength=1` to omit `Content-Length` and exercise byte-based
  progress.

Restart or refresh the disposable vault after editing the seed. Restore the
original `audioUrl` when finished. The large response is synthesized in 256 KiB
chunks with a valid WAV header; range requests are supported for playback.

### Checking the outbound User-Agent

The seeded **User-Agent echo (fixture)** feed points at the server's feed
address. Refresh it with the server running and read the terminal:

```text
GET /user-agent-feed.xml -> 200 (fixture feed)
  user-agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) obsidian/1.14.4 Chrome/150.0.7871.250 Electron/43.7.7 Safari/537.36
  sec-ch-ua: (not sent)
  sec-ch-ua-mobile: (not sent)
  sec-ch-ua-platform: (not sent)
```

Recorded on the installer's 1.14.4 build. Do not read the version in that string
as the app that is running: on 2026-12-09 a profile primed to 1.15.1 (confirmed by
`fixture:doctor` and the renderer) still sent `obsidian/1.14.4` here, so the user
agent can lag the archive that loaded. Trust the doctor and the renderer's version
read, and re-record this block when either of those moves.

A header the request omitted reads `(not sent)` rather than sitting blank,
because telling those apart is the point: most tooling shows an absent header and
an empty one the same way. A user agent that claims `Chrome/…` while all three
`sec-ch-ua` headers read `(not sent)` is exactly the mismatch anti-bot filters
answer with 403 (#1109, #1162).

## Driving the vault over CDP

### Quick start

```sh
npm run build
npm run fixture:vault
npm run fixture:drive -- --profile <dir>   # launch, open the vault, enable the plugin, clear the window
```

It prints the harness prefix: `node scripts/obsidian-cdp.mjs --profile <dir> --expect-vault <vault> <command>`. Use `open-settings rss-dashboard` for the plugin's Settings window, then a repl script. The step on its own line runs when the next `@` line starts, and a multi-line body returns its last expression:

```text
@settings
@eval
const tab = Array.from(document.querySelectorAll('.vertical-tab-nav-item, [role=tab]')).find(e => /^\s*Storage\s*$/.test(e.textContent)); tab.click(); await new Promise(r => setTimeout(r, 3000)); 'storage tab'
@eval
Array.from(document.querySelectorAll('button')).find(e => e.textContent === 'Check now').click(); 'clicked'
@wait 2500
@vault
@eval
document.querySelector('.modal') ? document.querySelector('.modal').innerText : 'no modal'
@shot out.png
```

A modal opened from the Settings window renders in the vault window, so switch with `@vault` to read it. A checklist that names Android is not finished until it has run on the emulator: see [Android WebView](#android-webview).

The developer console needs a human at the keyboard. For agent or headless
verification, drive the same running app over the Chrome DevTools Protocol with
`scripts/obsidian-cdp.mjs`, a dependency-free Node helper (Node 24 or 26; see
[Development Setup](../../CONTRIBUTING.md#development-setup)).

For fixture testing, `doctor --launch` below must be the first app launch for
the disposable profile. It adds the debug port and prepares the profile with
the newest valid updater archive before starting Obsidian. Do not launch
`Obsidian.exe` directly first, or the profile may already be running the older
installer build. The documented exception is a Real Sync pass, which attaches
to the maintainer's real, signed-in profile under the limits in the
[Real Sync runbook](./real-sync-runbook.md) and
[ADR 0035](../adr/0035-test-real-obsidian-sync-in-the-real-vault.md).

Set a worktree-specific temporary profile path before running the commands
below:

```powershell
$worktree = Split-Path -Leaf (git rev-parse --show-toplevel)
$profile = Join-Path $env:TEMP "rss-dashboard-$worktree-obsidian-profile"
```

`--remote-debugging-port=0` lets Chromium choose a free port and write it into
`$profile\DevToolsActivePort`; every harness call that passes `--profile <dir>`
reads that port, so two sessions cannot attach to each other's window. Use a
profile named after the worktree rather than a shared or ad-hoc name: the
harness trusts a `--profile`'s own recorded port, and a reused profile is a
reused window.

The launch writes the randomly selected debug port to
`$profile\DevToolsActivePort`; every harness call that passes `--profile <dir>`
reads that port. Pin a port with `--port` or `CDP_PORT` only when you need a
fixed one.

### Launch on the newest app Obsidian has downloaded

**The installer's version is not the running version.** `Obsidian.exe` on this
machine reports `ProductVersion` 1.14.4 forever, while the app it launches runs
1.15.0: Obsidian ships updates as a downloadable app archive
(`%APPDATA%\obsidian\obsidian-<version>.asar`) and loads it from the _user-data
directory_ at the next launch. A disposable `--user-data-dir` has no such
archive, so it boots `resources\obsidian.asar` — the installer's build — and
every checklist item then describes the wrong app.

Use `doctor --launch` for fixture testing. It copies the newest valid updater
archive already present in Obsidian's app-data folder into the disposable
profile, launches Obsidian, and reports the version it loaded:

```powershell
npm run fixture:doctor -- --profile $profile --vault (Resolve-Path .fixture-vault).Path --launch
```

The launch path never downloads an app archive. If Obsidian has not downloaded
one yet, it continues with the profile's existing archive or the installer's
build and records that fallback and the loaded version in its report. A version
older than the locally expected version is reported as a warning so the checks
can proceed; the report names both versions. The plugin's `minAppVersion` is
still a hard floor and fails when the loaded app is below it.

`prime` remains available for explicit setup. It copies the newest archive this
machine already has, offline; `--refresh` replaces an older one the profile
holds, and `--fetch` downloads one only when explicitly requested (that path
does not verify Obsidian's signature). Plain `doctor` is passive and does not
launch or modify the profile.

`doctor` also compares the repo's `main.js`/`styles.css` with the copies in the
fixture vault, and reads the plugin's `minAppVersion` floor. The `--launch` form
leaves Obsidian running; omit it for a passive report.

A fresh `--user-data-dir` opens Obsidian's **vault picker**
(`app://obsidian.md/starter.html`), which has no vault loaded and whose **Open
folder as vault** is a native dialog you cannot drive over CDP. The picker does
expose Electron, so open a vault directly with the same IPC its buttons call:

```js
window.electron.ipcRenderer.sendSync("vault-list"); // the known vault paths
window.electron.ipcRenderer.sendSync(
  "vault-open",
  "<absolute vault path>",
  false,
); // true on success, else an error string
```

Run the doctor launch first, then send that IPC through the profile-pinned CDP
helper without `--expect-vault` (no vault is open yet). Check that it prints
`true`; stop if it prints an error or a different value. For example, in
PowerShell:

```powershell
@'
const opened = window.electron.ipcRenderer.sendSync("vault-open", "<absolute fixture path>", false);
if (opened !== true) throw new Error(`vault-open failed: ${String(opened)}`);
opened;
'@ | node scripts/obsidian-cdp.mjs --profile $profile eval -
```

After that succeeds, pass `--expect-vault <absolute fixture path>` to every
subsequent CDP command. This checks that the session is attached to the intended
fixture before it can enable plugins or drive the UI.

**Restricted mode.** A fresh profile starts with community plugins off, so the
plugin stays disabled after `vault-open` until
`node scripts/obsidian-cdp.mjs --profile <dir> --expect-vault <vault> enable-plugin`
turns them on, clicks a `Trust author` prompt if one is showing, and waits for
`rss-dashboard` (30 s unless `--wait` sets another budget; leave it off). If the
plugin has not loaded a few seconds after the click, it runs the enable sequence
itself; if that sequence is rejected, the command fails at once and names the
error. It leaves the
Settings window open for `prepare-vault` below.

`--user-data-dir` is Chromium-only, so Obsidian still reads `%APPDATA%` for
things outside the profile. A disposable profile nonetheless keeps its **own**
`obsidian.json` and `obsidian.log`: after a `vault-open` call the profile's
registry lists exactly the vault that was opened, and its log names the app
package that loaded. So do not pre-seed either file — open the vault with the
IPC call above, and read that profile's log when you need to know what ran.

### Prepare the window

Opening the vault leaves three surfaces behind that cover or sit in front of the
dashboard, so close them once before you drive a checklist:

```sh
node scripts/obsidian-cdp.mjs --profile "$env:TEMP\rss-dashboard-cdp-profile" --expect-vault "$PWD\.fixture-vault" prepare-vault
```

It closes the **vault picker** (`starter.html`) that stays open after the IPC
`vault-open` call, closes the **Settings** window that enabling community
plugins opens (the same surface #1279 fixed for the Linux launch script), and
collapses the workspace **side panes** — the fixture template ships no
`.obsidian/workspace.json`, so Obsidian's default left pane (Files, Search,
Bookmarks) otherwise covers the dashboard.

It needs `--profile` and `--expect-vault`, so it can only touch this session's
windows. Pass `--keep-settings` when the checklist tests a settings feature, and
`--keep-left` when an item drives the file explorer.

Stop only your own instance:

```sh
node scripts/obsidian-profile.mjs --profile <dir> --delete stop
```

It matches the `--user-data-dir` exactly, so a profile named `x` never claims the
Obsidian of `x2`, and `--delete` removes the profile directory afterwards (it
refuses a directory without `obsidian.log` or `DevToolsActivePort`). Never
blanket-kill Obsidian, or other sessions lose their sandbox.

### Capture Notices

A Notice disappears within seconds, so a drive cannot read one after the fact.
`notices` installs a `MutationObserver` in the vault window on its first call
and buffers every Notice raised after that (the newest 200, with timestamps):

```sh
node scripts/obsidian-cdp.mjs --profile <dir> --expect-vault <vault> notices
```

Each call prints the buffered Notices as `time  text` lines (`--json` prints an
array) and clears the buffer. The observer must exist before the action that
raises the Notice, so `npm run fixture:drive` installs it at launch; the first
call on any other session prints a note that earlier Notices were missed. A
window reload drops the buffer and the observer: call `notices` again after one.
It watches the main vault window only, not popout windows, and it records a
Notice as it appears, so a later `setMessage` change to its text is not seen.

### Renderer behaviour to know

Facts about Obsidian 1.15.1 that only a live window shows. Check them before
building a probe on the opposite assumption:

- On a fresh profile `app.plugins.enabledPlugins` already lists `rss-dashboard`
  (from the vault's `community-plugins.json`) while the trust prompt is still
  showing and nothing is loaded. It cannot tell you a load is in flight; only
  `app.plugins.plugins["rss-dashboard"]` says the plugin loaded.
- The full manual sequence (`setEnable(true)`, `loadManifests()`,
  `enablePluginAndSave`) calls `app.plugins.loadPlugin` twice for the plugin.
  That is Obsidian's own behaviour, not a double load: the ribbon shows one
  "RSS Dashboard" icon afterwards.
- A new Notice can add `.notice-container` and `.notice` in one mutation
  batch, so an observer sees the same element as a container child and as
  itself. Record elements once.

### Set the canvas

Window size is part of the test, not an accident of launch. A drive that inherits
the default window can span two layout bands in one run: #732 captured a
"desktop" row at 1023 CSS px — one pixel inside the stylesheet's `max-width:
1024px` group — and the next row at 1499 px. Neither capture said which.

```powershell
node scripts/obsidian-cdp.mjs --profile $profile viewport desktop   # 1440x900
node scripts/obsidian-cdp.mjs --profile $profile viewport report    # what it is now
```

`viewport desktop` resizes the real window and prints
`innerWidth x innerHeight @ devicePixelRatio`, the layout band, and whether the
width sits on a breakpoint. Record that line beside every screenshot and `@ax`
log: a row that does not state its viewport is incomplete. The default canvas is
1440x900 because it sits inside the `1400-1600` band; pick a width deliberately,
never one that lands on a breakpoint edge.

`phone` (390x844), or an explicit `WxH`, is available too. In a `repl` script,
`@viewport desktop` sets an **emulation** override instead of resizing the window,
which is how to reach a band the display cannot physically host: an override
dies with the CDP connection, so keep it in the same script as the steps it
applies to. `@viewport window desktop` resizes the real window from inside a
script. Only the vault window is resized; the Settings window keeps its own size.

Resizing goes through the renderer's `window.resizeTo`, because Electron
implements none of the CDP window commands (`Browser.getWindowForTarget`,
`setWindowBounds`). That sets the viewport rather than the frame, but can return
a pixel short at devicePixelRatio 2, so the command asks again for whatever the
last attempt did not deliver and then reports what it measured. A window that
will not take the size is reported as a failure, never assumed.

### Guard the session you attach to

By default the harness attaches to the first Obsidian target it finds, which on
a shared machine may belong to another session. Add an ownership expectation so
it refuses, with a non-zero exit, unless the attached window is the vault you
meant:

| Option                  | Effect                                                                                                      |
| ----------------------- | ----------------------------------------------------------------------------------------------------------- |
| `--expect-vault <path>` | Refuse unless `app.vault.adapter.getBasePath()` matches `<path>` (case-insensitive, separators normalised). |
| `--profile <dir>`       | Pin the port recorded in `<dir>\DevToolsActivePort`, and refuse any target that is not the expected vault.  |
| `--wait <ms>`           | Poll `/json/list` for up to `<ms>` until a ready vault target appears; without it, the harness fails fast.  |

A **ready** target is a real vault window (`app://obsidian.md/index.html` with a
readable `app.vault.adapter.getBasePath()`), not the picker. With `--profile`,
the profile's own recorded port is trusted: if its target is not the expected
vault, the harness fails loudly instead of falling back to another port. The
matching environment variables are `CDP_EXPECT_VAULT`, `CDP_PROFILE`, and
`CDP_WAIT`. Callers that pass none of these keep the previous behavior.

If the harness refuses because another session's vault is open, the diagnostic
prints the expected and actual vault paths, the port it probed, and the title of
the selected window. Obsidian's page title includes the vault name and running
version. Check that the actual path is the fixture vault you intended to use.
If the reported port came from `--profile`, confirm that profile belongs to
this worktree and was launched for this session.
A stale profile can point to
an older or unrelated Obsidian process. Follow the disposable profile setup
above to launch a fresh one, then retry with that profile and the expected
vault. Run `targets` as described below to inspect all available windows and
compare their ports and titles with the refusal.

```sh
node scripts/obsidian-cdp.mjs --profile "$env:TEMP\rss-dashboard-cdp-profile" --expect-vault "$PWD\.fixture-vault" eval ./probe.js
```

After copying in a new build (`npm run fixture:vault -- --plugin-only`), reload
the app before you attach, as in [Load a new build](#load-a-new-build).

```sh
node scripts/obsidian-cdp.mjs targets                # list windows
node scripts/obsidian-cdp.mjs eval ./probe.js        # one expression, from a file
echo "document.title" | node scripts/obsidian-cdp.mjs eval -   # or stdin
node scripts/obsidian-cdp.mjs shot dashboard.png     # one screenshot
node scripts/obsidian-cdp.mjs repl ./steps.txt       # many steps, one connection
node scripts/obsidian-cdp.mjs --profile <dir> --expect-vault <vault> version   # running build
node scripts/obsidian-cdp.mjs --profile <dir> viewport desktop                # set the canvas
node scripts/obsidian-cdp.mjs --profile <dir> --expect-vault <vault> prepare-vault  # clean the window
```

The committed Obsidian console probes under `test_files/stubs/probes/` drive
this harness. `npm run stub:probes` re-runs the whole library (the version
guard first) so its output can be diffed against the records; see
[Re-running these probes (drift check)](../../test_files/stubs/obsidian-console-probes.md#re-running-these-probes-drift-check)
in that ledger for the setup, the diff rule, and the triggers.

A real Obsidian **mobile** app is driven the same way over an Android emulator:
forward the renderer's webview devtools socket with `adb forward` and pass
`--host`/`--port`. The full route — AVD, APK, `adb forward`, the throwaway
device vault, and the keep-awake step — lives with the probe library in
[Mobile (Android) setup over
adb](../../test_files/stubs/obsidian-console-probes.md#mobile-android-setup-over-adb).

`eval`'s expression runs in the app's renderer, where `app` is the Obsidian
API. It is evaluated in REPL mode, so a bare top-level `await` works and a
later step can redeclare a `const` or `let` from an earlier one — the harness
waits for the returned promise.

A command that opens a view, such as `app.commands.executeCommandById("rss-dashboard:open-dashboard")`, can leave `eval` waiting until it times out after 30 s (seen on Obsidian 1.15.1, with or without `await`). Start it from a timer and return at once, then read the result in a second `eval`:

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
`@target <text>` (switch to another window, such as the settings window, and
keep going), or the keyboard and accessibility-tree steps described
[below](#mouse-keyboard-and-accessibility-tree-steps). For example, open the dashboard, wait for it to finish rendering,
read the first card previews, and screenshot:

```text
@eval
app.commands.executeCommandById("rss-dashboard:open-dashboard")

@eval
const ready = () =>
  document.querySelector(
    '.workspace-leaf-content[data-type="rss-dashboard-view"][data-rss-ready]',
  );
for (let i = 0; i < 50 && !ready(); i += 1) {
  await new Promise((resolve) => window.setTimeout(resolve, 100));
}
Boolean(ready())

@eval
Array.from(document.querySelectorAll(".rss-dashboard-card-preview-region"))
  .map((element) => element.textContent.trim())
  .slice(0, 3)

@shot dashboard.png
```

### Mouse, keyboard, and accessibility-tree steps

These steps check real pointer and keyboard input and what a screen-reader user
meets, which DOM reads and synthetic events can miss:

| Step                         | Effect                                                                                                                                                                                                                                         |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@click [button] <selector>` | Sends a real mouse click to the visible center of the first matching element. Buttons are `left` (default), `middle`, and `right` (`right` opens context menus); positions use CSS viewport pixels. Requires `--profile` and `--expect-vault`. |
| `@key <key> [count]`         | Presses a real key through the browser's input pipeline, `count` times. Examples: `Tab`, `Shift+Tab`, `Enter`, `Escape`, `Space`, `ArrowDown`, `Shift+F10`, `t`, `Shift+s`.                                                                    |
| `@ax <selector>`             | Prints the accessibility node of the first matching element: role, name, `ignored`, and properties such as `level`, `checked` or `expanded`.                                                                                                   |
| `@axquery <role> <selector>` | Prints the exposed nodes with that role inside the first matching element, with a count. Ignored nodes are left out.                                                                                                                           |

Use `@key` rather than `element.dispatchEvent(new KeyboardEvent(...))` for
focus behavior. A synthetic event does not move focus on Tab, does not activate
a button on Enter, and does not fire `contextmenu` on Shift+F10. `@key` does
all three, so it is how to check a focus trap, focus return, or a keyboard path
to a context menu. Enter and Space carry the typed character, which native
buttons need in order to activate.

Use `@ax` and `@axquery` to confirm roles and names. The DOM can mislead in
both directions: a `div` with `role="heading"` is a heading, and a `<footer>`
outside sectioning content becomes a `contentinfo` landmark.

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

- Scope selectors with `.workspace-leaf-content[data-type="..."]`. The tab
  header carries the same `data-type`, so a bare `[data-type="..."]` can match
  it first.
- Set the canvas before you test layout-dependent keys (`viewport desktop`). A
  narrow or off-band window switches the dashboard to its compact layout, which
  hides the sidebar and moves header controls into the ☰ menu, so `Shift+s` and
  `focus()` on those controls do nothing.
- `@axquery` on a large subtree with no match (the Reader body, Discover's
  cards) can outlast the call timeout. Point the selector at a smaller element.
- Dashboard hotkeys answer only while the dashboard leaf is active. Activate it
  first with `app.workspace.setActiveLeaf(leaf, { focus: true })`.

To act on another window, `@target` reconnects by title. This switches to the
settings window and captures it:

```text
@target Settings
@wait 300
@shot settings.png
```

Opening **Settings** in application mode creates a second page target titled
`Settings - <vault> - Obsidian <version>` (url `about:blank`, no `app`). It makes
`--target <vault>` ambiguous and points `activeDocument` at the wrong window, so
close it before you target the vault — `window.close()` works on it even though
it has no `app`:

```text
@target Settings
@eval window.close()
```

### Capturing the podcast player

A podcast check turns on the player, so a capture of the episode list instead of
it proves nothing. The player sits at the top of the Reader, above a collapsed
**Episode details** disclosure (notes and metadata, no rows) and a separate
episode-list section, so scrolling one pane to browse episodes is enough to drop
the transport row out of frame.

Drive it in this order: `npm run fixture:serve`, filter the dashboard to **The
Changelog (fixture)**, click the episode card, then act through the player and
the Reader toolbar. `shot --focus <selector>` puts the element under test in
frame before capturing, opens any collapsed `<details>` above it, and **fails**
when the selector matches nothing:

```sh
node scripts/obsidian-cdp.mjs --profile "$env:TEMP\rss-dashboard-cdp-profile" \
  --expect-vault "$PWD\.fixture-vault" \
  shot player.png --focus .rss-reader-podcast-container
```

In a `repl` script the same flag goes on the step: `@shot player.png --focus
.rss-reader-podcast-container`. It opens a collapsed `<details>` that is the
target or contains it — the disclosure itself, or anything inside it — and
otherwise just frames the match; the selector resolves with `querySelector`, so
the first match wins. A capture of transport, chapter or download state must show
the transport row and the element the check is about; a notes check frames
**Episode details** instead, with no transport row, which is why the rule is per
capture and not one shape for every podcast shot.

Selectors the podcast checks use, from the player down:

| What                                                                  | Selector                                                                                                                                                                                                      |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The player, the title, the audio element (its `src` is the source)    | `.rss-reader-podcast-container`, `.podcast-title-display`, `.rss-reader-podcast-container audio`                                                                                                              |
| Play/pause, rewind 30, forward 30                                     | `.rss-play-pause`, `.rss-rewind`, `.rss-forward`                                                                                                                                                              |
| Time label, length, scrubber, filled bar                              | `.rss-current-time`, `.rss-duration`, `.podcast-progress-bar`, `.podcast-progress-bar-filled`                                                                                                                 |
| Chapter line, sleep band                                              | `.podcast-chapter-label`, `.podcast-sleep-band`                                                                                                                                                               |
| Download status line, its Cancel/Undo action                          | `.podcast-download-status-text`, `.podcast-download-status .podcast-download-status-action`                                                                                                                   |
| Speed, sleep timer                                                    | `.rss-speed-control`, `.rss-sleep-timer-btn`                                                                                                                                                                  |
| Episode details disclosure (notes and metadata, collapsed by default) | `details.podcast-episode-details`, `details.podcast-episode-details > summary`                                                                                                                                |
| Episode list and one episode's row (sibling section below the player) | `.podcast-episode-list-section`, `.episode-list`, `.episode-list-row-container` (`.active`, `:nth-child(n)`), `.episode-list-row`, `.episode-list-audio-action`                                               |
| Filtering the dashboard to the podcast feed                           | `.rss-dashboard-sidebar .rss-dashboard-feed.podcast-feed`                                                                                                                                                     |
| Download via the Reader toolbar                                       | `[data-rss-action="save"]` then `.menu-item-title` (the first is `Download podcast audio`; the dashboard's inline reader has its own `save` action, so scope the click to the Reader leaf when both are open) |

The episode list renders 20 rows at a time and offers **Load more episodes**, so
an episode outside the first 20 is not in the DOM until the list is widened.

### Drive the Settings window under the guard

The Settings window has no `app` and is not `index.html`, so the ownership guard
would refuse it. Instead the harness treats it as a **companion target**: a page
on the same port whose title is `Settings - <vault name> - Obsidian <version>`,
where `<vault name>` is the folder name of the `--expect-vault` path (compared
case-insensitively) and the url is `about:blank`. The harness first confirms the
vault window on that port is the expected vault, then trusts the Settings window
beside it. This works only when `--profile` pinned the port to your own
instance; without `--profile` or `--expect-vault`, or when the title names
another vault, it refuses with a non-zero exit.

| Command                      | Effect                                                                                                              |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `--settings eval ./probe.js` | Evaluate in the Settings window instead of the vault window (`--settings shot <out.png>` captures it).              |
| `@settings` (repl step)      | Switch the connection to the Settings window, guarded the same way.                                                 |
| `@vault` (repl step)         | Switch back to the vault window, checked against `--expect-vault` and `--profile`, whether or not Settings is open. |
| `open-settings <tab-id>`     | In the vault window, run `app:open-settings` and `app.setting.openTabById(<tab-id>)`, then wait for the window.     |

`open-settings` prints the Settings window it found, so the next `--settings`
call attaches to a ready window. `--wait <ms>` sets how long it waits (default
10000). The plugin's tab id is `rss-dashboard`:

```sh
node scripts/obsidian-cdp.mjs --profile "$env:TEMP\rss-dashboard-cdp-profile" --expect-vault "$PWD\.fixture-vault" open-settings rss-dashboard
node scripts/obsidian-cdp.mjs --profile "$env:TEMP\rss-dashboard-cdp-profile" --expect-vault "$PWD\.fixture-vault" --settings shot settings.png
```

Unlike the older workarounds (mounting the tab in an overlay in the vault
window, or `@target Settings` without the guard), this captures the real
Settings layout under the ownership check.

#### Phone width

A phone is two things: a narrow viewport **and** Obsidian's mobile platform
classes, which carry a different token set (see
[Reading Obsidian's own CSS](./obsidian-core-css.md)). A width-only emulation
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
desktop values. The Settings popout is also `about:blank` with no viewport meta,
where `mobile: true` in `Emulation.setDeviceMetricsOverride` lays the page out at
the 980px default viewport; the harness keeps `mobile: false` for that target and
relies on touch emulation alone.

**Full phone (the real thing).** Drive the **vault** window instead:
`app.emulateMobile(true)` switches the app to its mobile platform, and Settings
then opens in that same window, so the mobile tokens apply. This is the state the
#1819 invisible-group bug reproduced in:

```sh
node scripts/check-settings-layout.mjs --profile "$env:TEMP\<profile>" \
  --expect-vault "$PWD\.fixture-vault" --mobile
```

`app.emulateMobile` persists in the profile, so run it against a disposable one.
`--mobile` switches it back at the end, and a relaunch is the reliable reset.

#### Checking the settings layout

`scripts/check-settings-layout.mjs` owns the checks that used to be a hand-run
sweep: no settings pane or control clips its content, every dropdown row follows
the 400px pane rule, and every reviewed row keeps a visible fill from the
platform's own tokens. It covers the eight reviewed tabs at five window widths,
then checks that visible clear buttons in Storage stay compact and aligned to the
input end on desktop and touch-emulated desktop widths.

For a build with tag opacity controls, add `--tag-opacity` to the desktop
sweep and to a mobile sweep with `--widths 390,1024,1366`. The check opens each
opacity disclosure in Tags, measures the space left beside the numeric field
and percent suffix, and restores its open state. Missing controls fail the
check, so use a build from the opacity feature branch until it lands in dev.

```sh
# desktop and touch, against the Settings window
node scripts/obsidian-cdp.mjs --profile "$env:TEMP\<profile>" \
  --expect-vault "$PWD\.fixture-vault" open-settings rss-dashboard
node scripts/check-settings-layout.mjs --profile "$env:TEMP\<profile>" \
  --expect-vault "$PWD\.fixture-vault"
node scripts/check-settings-layout.mjs --profile "$env:TEMP\<profile>" \
  --expect-vault "$PWD\.fixture-vault" --touch

# the phone token set
node scripts/check-settings-layout.mjs --profile "$env:TEMP\<profile>" \
  --expect-vault "$PWD\.fixture-vault" --mobile
```

Run the desktop, touch and mobile passes before a pull request that changes
settings layout, and report them in its evidence. The check tolerates 2px of
rounding; the regressions it exists for lost 15px and more. Both the touch and
mobile passes were verified red against the #1819 rule before it was fixed.

### Android WebView

Obsidian Android's WebView exposes a devtools socket named
`webview_devtools_remote_<pid>`, and its single page has the url
`http://localhost/` rather than `app://obsidian.md`. Forward the socket, then
tell the harness which url prefix marks the Obsidian page:

```sh
adb shell cat /proc/net/unix | grep devtools
adb forward tcp:9444 localabstract:webview_devtools_remote_<pid>
node scripts/obsidian-cdp.mjs --port 9444 --url-prefix http://localhost targets
```

The pid changes each time the app restarts, so look the socket up and forward
it again after a restart. `--url-prefix` (or `CDP_URL_PREFIX`) replaces the
`app://obsidian.md` prefix when the harness picks the vault page; it works with
`eval`, `shot`, `repl`, and `--expect-vault`.

Reach for full computer control (a mouse-and-keyboard driver) instead of this
route for drags, native chrome or dialogs, and pixel-level layout. CDP handles
DOM reads, selector-based clicks, keyboard input, and screenshots, which keeps
those checks repeatable. Every `@click` batch must pin the session with
`--profile` and name its vault with `--expect-vault`; `@target` steps in that
batch also verify vault ownership.

## Simulating Sync

`scripts/simulate-sync.mjs` replays an [Arrival order](../../CONTEXT.md) of
Shard storage v2 files into a running fixture vault from outside Obsidian, so
you can see what the dashboard and the files on disk do without a second
device. It writes the files the way a Sync delivery would reach the plugin:
behind the vault adapter. It does not model Sync's merge or its conflict
files, so there is no conflict-copy preset.

```sh
npm run fixture:sync -- <preset> --dry-run   # name the vault and files, write nothing
npm run fixture:sync -- <preset>             # write them
```

The script writes into `.fixture-vault/` unless you pass `--vault <folder>`.
Attach over CDP first (see [Driving the vault over CDP](#driving-the-vault-over-cdp))
and read the result with `--expect-vault`. Reset the vault with
`npm run fixture:vault` between presets, with the vault closed.

| Preset             | Writes, in order                                                                  |
| ------------------ | --------------------------------------------------------------------------------- |
| `late-shard`       | `data.json` (adds a feed), `user-state.json`, then the new feed's shard, late.    |
| `user-state-late`  | `data.json`, the new feed's shard, then `user-state.json`, late.                  |
| `data-first`       | `data.json`, the shard, `user-state.json`.                                        |
| `reverse`          | `user-state.json`, the shard, `data.json`.                                        |
| `empty-newer-wins` | A newer `data.json` with no feeds or folders, as a clean device would write.      |
| `dot-folder-skip`  | The `data-first` files under `.sync-sim/`, a dot-folder the plugin should ignore. |

The orders are samples of an unconstrained real order, not predictions of it:
the first Real Sync pass saw the files of one change land within about 0.6 s of
each other in no fixed order, `data-first` being one possible order. The
plugin reloaded once, 1.7 to 2.3 s after the last file, and the delay from
write to delivery ranged from about 1 s to about 171 s for the same kind of
change. The presets do not model that delay; the unit-test `SyncSimulator`
delivers a whole wave in one watcher tick with `deliverWave`.

"Late" files wait `--late <ms>` (default 4000) before they are written, which
is longer than the plugin's 1500 ms reload debounce, so the earlier files have
already been reloaded. `--gap <ms>` (default 300) separates the other writes.
Every write changes the file's mtime and size, because the plugin reacts to a
change Obsidian reports.

Two guards keep it off real data:

- **Marker.** The script refuses, with a non-zero exit, any folder that lacks
  the `.rss-dashboard-fixture-vault.json` marker `npm run fixture:vault` writes,
  and any fixture vault that is not in Shard storage v2. It can never write into
  your real vault.
- **Dry run.** `--dry-run` prints the vault and every file it would write, in
  order, and writes nothing. Run it first.

Only the supported setup is simulated: Shard storage v2 with visible storage and
metadata folders, which is what the default fixture vault uses. Legacy JSON,
Shard storage v1 and the fresh-install dot-folder layout are out of scope.

## Headless Obsidian in a Linux container

A Linux cloud container has no desktop, but Obsidian runs there headless under
`xvfb`, and the CDP harness drives it the same way as on a desktop. The one
script covers install, launch, and teardown:

```sh
npm run build
scripts/launch-obsidian-cloud.sh start   # prints the --port, --profile, --expect-vault flags
node scripts/obsidian-cdp.mjs --port 9333 --profile <profile> --expect-vault <vault> shot out.png
scripts/launch-obsidian-cloud.sh stop    # stops only the instance this script started
```

`start` downloads the Obsidian AppImage (`OBS_VER`, default pinned in the
script) and extracts it to `/opt/obsidian` when it is missing, since the
container has no FUSE. It then creates a fresh fixture vault and profile under
`$TMPDIR/rss-dashboard-obsidian`, launches with `--no-sandbox` (the container
runs as root), turns on community plugins, and enables `rss-dashboard`, closing
the Settings window that opens and collapsing the side panes. To skip
the download in later sessions, run the same install block from the cloud
environment's setup script. The environment's network policy must allow
`github.com` release downloads.

Set `OBS_DIR`, `OBS_WORK_DIR`, or `CDP_PORT` to change the install folder, the
working folder, or the debug port. The guard rules under
[Guard the session you attach to](#guard-the-session-you-attach-to) still apply:
pass `--profile` and `--expect-vault` on every harness call.

## Testing a refactor

A refactor's scoped checklist compares the build before and after, so every
result must come from a known build and a clean vault.

- **Before a reset, check whether Obsidian has the vault open.** An open vault
  keeps the old build in memory, so results taken after the reset belong to
  the old code. If you reset under a running app, run
  `app.commands.executeCommandById('app:reload')` in the developer console,
  then confirm the new code is loaded (for example, that a method the change
  added or removed is present or gone on
  `app.plugins.plugins['rss-dashboard']`) before testing.
- **Drive import dialogs from the console.** Pass a `File` built from text to
  the plugin's import method, which opens the real confirmation modal without
  the native file picker:

  ```js
  const plugin = app.plugins.plugins["rss-dashboard"];
  const text = await app.vault.adapter.read(
    "import-fixtures/rss-dashboard-feed-bundle.json",
  );
  await plugin.importFeedBundleFromFile(
    new File([text], "rss-dashboard-feed-bundle.json"),
  );
  ```

  The other entry points are `importPortableDataBundleFromFile`,
  `importSettingsBundleFromFile`, and `importUserSettingsJsonFromFile`.

- **Use top-level `await` in the console.** An async IIFE prints only
  `Promise {<pending>}`.
- **Check the files on disk, not only the UI.** Open the file the refactor
  writes (for a storage change, `rss-dashboard-data/user-state.json` or a feed
  shard) in the folder you opened, and confirm it holds what the UI shows.
- **Run the ticket's extra checks.** The baseline checklist covers ordinary
  use; the ticket's **Scoped checklist** adds the edge cases the moved code
  handles. For [#467](https://github.com/amatya-aditya/obsidian-rss-dashboard/pull/467)
  those were a corrupt `user-state.json`, the orphaned file left after
  reverting to Legacy JSON, and removed versus unrecognized feed state.

## Seeded scenarios

12 feeds, 168 articles: 48 read, 9 starred, 9 tagged, 1 saved, 2 with playback
progress. The automated test in
`test_files/unit/main/fixture-vault-loading.test.ts` checks these counts.

| Scenario                                       | Where to find it                                                                                                                                                                                                                                                                                        |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RSS feed                                       | **GitHub Blog (fixture)**, folder `News/Tech`                                                                                                                                                                                                                                                           |
| Atom feed                                      | **RSS Dashboard releases (fixture)**, folder `News/Tech/Releases`                                                                                                                                                                                                                                       |
| JSON Feed                                      | **JSON Feed (fixture)**, folder `News`                                                                                                                                                                                                                                                                  |
| YouTube feed                                   | **Google for Developers (fixture)**, folder `Videos`                                                                                                                                                                                                                                                    |
| Podcast feed                                   | **The Changelog (fixture)**, folder `Podcasts`                                                                                                                                                                                                                                                          |
| Mastodon feed                                  | **Mastodon (fixture)**, folder `Mastodon`; posts have no title                                                                                                                                                                                                                                          |
| Small web feed                                 | **Kagi Small Web (fixture)**, folder `Smallweb` (the default small web folder)                                                                                                                                                                                                                          |
| Feed in the root                               | **RSS 2.0 sample (fixture, one article)**                                                                                                                                                                                                                                                               |
| Nested folders                                 | `News` → `Tech` → `Releases`; `News` is pinned and `News/Tech` has an auto-tag                                                                                                                                                                                                                          |
| Empty folder                                   | `Empty`                                                                                                                                                                                                                                                                                                 |
| Feed with no articles                          | **Hacker News (fixture, no articles)**                                                                                                                                                                                                                                                                  |
| Feed with one article                          | **RSS 2.0 sample (fixture, one article)**                                                                                                                                                                                                                                                               |
| Feed with many articles                        | **BBC Technology (fixture, 120 articles)**, folder `Bulk`: every third read, every 25th starred, every 40th tagged, every fourth with an image                                                                                                                                                          |
| Feed with a fetch error                        | **Unreachable feed (fixture)**: shows the error badge; its URL never resolves                                                                                                                                                                                                                           |
| Feed that reports the fetch's identity headers | **User-Agent echo (fixture)**: refresh it with `npm run fixture:serve` running and read the terminal (see [Checking the outbound User-Agent](#checking-the-outbound-user-agent)); shows a fetch error when the server is stopped                                                                        |
| Unread article with an image                   | GitHub Blog: "Unread article with a preview image"                                                                                                                                                                                                                                                      |
| Article with no feed description               | GitHub Blog: "Article with no feed description"; the preview stays blank until you open it with `npm run fixture:serve` running, then shows the fetched page's description                                                                                                                              |
| Duplicate lead photo credit                    | GitHub Blog: "Article with a duplicate lead photo credit" (#1305): a caption-only figure whose credit repeats as a paragraph above the body, with a hero set; the figure and its repeated paragraph go together, while a differing credit and one after the body stay                                   |
| Read article without an image                  | GitHub Blog: "Read article without a preview image"                                                                                                                                                                                                                                                     |
| Starred, several tags                          | GitHub Blog: "Starred article with two tags" (Important, Research)                                                                                                                                                                                                                                      |
| Saved article                                  | GitHub Blog: "Fixture guide to offline reading", saved to `saved-articles/`                                                                                                                                                                                                                             |
| Long article                                   | GitHub Blog: "A very long article for reader layout checks": headings, figure, list, quote, code, table                                                                                                                                                                                                 |
| Table for Markdown checks                      | GitHub Blog: "Article with a table for Markdown checks" (#1193): a colspan header, an alignment, and nested list/paragraph content in cells; a saved note should hold a pipe table rather than flattened cell text                                                                                      |
| Resized CDN image                              | GitHub Blog: "CDN image resizing": an inline Cloudinary demo image with `w_300,c_scale` in its URL; the lightbox should load the original (`.../image/upload/sample.jpg`)                                                                                                                               |
| Counter as the only image                      | GitHub Blog: "1x1 counter as the only image" (#1169): the card shows its description with no cover, and the shard stores `coverImage: ""` and `image: ""`; run `npm run fixture:serve` so the counter genuinely loads (a 404 would hide the defect on a build without the fix)                          |
| Counter before a photo                         | GitHub Blog: "1x1 counter before a real photo" (#1169): the counter comes first, so both the cover and the card image are the later photo                                                                                                                                                               |
| Photo with a declared size                     | GitHub Blog: "Photo with a declared size" (#1169): a photo with `width="640" height="360"` is still used as the image, so the size rule does not over-reject                                                                                                                                            |
| URL-pattern pixel as the only image            | GitHub Blog: "URL-pattern pixel as the only image" (#1169): nothing is stored or shown, in any build                                                                                                                                                                                                    |
| Stored tracking pixel as the preview image     | GitHub Blog: "Stored tracking pixel as the preview image" (#1182): a tracking pixel stored in `coverImage` while the body has no usable image; the hero and the saved note show none. Run `npm run fixture:serve` so the pixel genuinely loads (a 404 would hide the defect on a build without the fix) |
| Non-http feed link                             | GitHub Blog: "Article with a non-http link" (#1297): the feed `link` is `javascript:alert(1)`; the restricted, video-source, fetch-failure, starred-import and video-id-not-found links must be left out, never rendered as an anchor `href`                                                            |
| Paywalled article                              | GitHub Blog: "Paywalled article showing only an excerpt"                                                                                                                                                                                                                                                |
| Undated articles                               | GitHub Blog: two undated articles, one with a first-seen date and one without                                                                                                                                                                                                                           |
| Imported starred article                       | JSON Feed: "Starred article imported from starred.json" (cached preview banner)                                                                                                                                                                                                                         |
| Video with playback progress                   | Google for Developers: "Placeholder video two, half watched"                                                                                                                                                                                                                                            |
| YouTube embed in an article                    | GitHub Blog: "Article with an inline YouTube video" (#1173): the Reader and the dashboard inline reader show a click-to-play placeholder; playing loads the video and the **Watch on YouTube** link stays beneath it                                                                                    |
| Podcast with playback progress                 | The Changelog: "Fixture episode 4", about 40% played; every seeded episode streams from the fixture server (see [Podcast audio and the fixture server](#podcast-audio-and-the-fixture-server))                                                                                                          |
| Tags                                           | Important, Read later, Video, Podcast, Research, Reference, RSS (all used, in different colors) and Unused (defined, never applied)                                                                                                                                                                     |
| Page image over the feed cover                 | GitHub Blog: "Article whose page declares a hero image" (#812): the page's `og:image` is the fetched version's hero, while the card and the RSS version keep the feed cover. Open it with `npm run fixture:serve` running.                                                                              |
| Page image with no feed image                  | GitHub Blog: "Article with no feed image but a page image" (#812): the card stays imageless; opening the article makes the page's `og:image` the fetched version's hero, above the body image. Serve it with `npm run fixture:serve`.                                                                   |
| Card cover fetched from the page               | GitHub Blog: "Article whose card cover was fetched from the page" (#1354): the card shows the page's `og:image` and the fetched version uses it, while the RSS version's hero stays the feed's own image and a note saved from RSS content uses that image. Serve it with `npm run fixture:serve`.      |

The "Stored tracking pixel as the preview image" row seeds the URL-pattern
variant only. Its size-only twin (The Conversation's `count.gif`) carries no
declared size in a stored `coverImage`, so no offline check can reject it;
seeding it would present a known limitation as expected behaviour (#1182).

Every feed URL is a real public feed, so a manual refresh works and adds that
feed's current articles next to the seeded ones. Everything above displays
offline from the seeded data, except the counter and pixel images, the podcast
audio, and the five article pages that link to it, which come from the local
fixture server (`npm run fixture:serve`). Preview images come from Lorem Picsum
and the resized CDN image from Cloudinary's public demo account; both need a
network connection. So do the YouTube videos: those video IDs are placeholders
that do not play. The podcast audio plays only while the fixture server is
running.

Retention is off for every seeded feed (**Auto delete** and **Max items** are
0), because the seeded articles are older than the default 30-day window. To
test retention, set either limit on a feed, such as the 120-article feed, and
refresh it.

Article text is generated placeholder text. Links point at `example.com`,
which is reserved for documentation, except the five scenarios above whose
article links point at the fixture server, and the podcast episodes, whose
audio comes from it. Nothing in the vault is personal data or a credential.

## Import fixtures

| File                                     | Import dialog               | What it tests                                                                                                                                                                         |
| ---------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `feeds.opml`                             | Import OPML/XML             | Nested folders, a feed outside any folder, and one feed the vault already follows.                                                                                                    |
| `starred.json`                           | Import starred articles     | A Google Reader compatible export: one article from a followed feed, one from a new feed, `Read later` and new labels, and one entry the importer rejects for having no article link. |
| `rss-dashboard-feed-bundle.json`         | Import feed bundle          | Two feeds in nested folders with articles and state. Replaces the vault's feeds.                                                                                                      |
| `rss-dashboard-settings-bundle.json`     | Import settings bundle      | List view, oldest first, grouped by feed. Keeps the storage location.                                                                                                                 |
| `rss-dashboard-portable-bundle.json`     | Import portable data bundle | One feed with four articles plus the settings above. Replaces everything.                                                                                                             |
| `rss-dashboard-user-preferences.json`    | Import user preferences     | Preferences only: an Overwriting import that keeps feeds, folders, and tags.                                                                                                          |
| `preferences-folders-and-tags-only.json` | Import user preferences     | Folders and tags with no `feeds` key: a Replacing import that keeps the vault's feeds.                                                                                                |

`test_files/unit/services/fixture-vault-import-fixtures.test.ts` parses each
file with the plugin's own parsers and validators.

## Changing the fixture

Edit `scripts/generate-fixture-vault.mjs` for feeds, articles, settings, and
the JSON import fixtures, then run `npm run fixture:vault:generate`. Edit the
notes, `feeds.opml`, `starred.json`, and the `.obsidian` files by hand. Add a
page or image to `test_files/fixture-pages/` — for a seed article to link to, or
for a dialog to be pointed at, as the feed-advertising page is — and name it in
`scripts/generate-fixture-vault.mjs` when a test or the seed data needs it. The
fixture server serves each `.html`, `.gif`, and `.png` file there by its
filename.
`test_files/unit/setup-fixture-vault.test.ts` fails if the committed files no
longer match the generator. Update the counts and the table above when the
scenarios change.
