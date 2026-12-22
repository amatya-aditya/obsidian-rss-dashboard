# Fixture Vault

The fixture vault is the one shared starting point for manual testing. Every
maintainer opens the same seeded feeds, articles, tags, and settings, so a bug
found in it can be reproduced by anyone from a clean reset.

**Manual testing happens only in the fixture vault, never in a personal
vault.** A personal vault holds real reading history and notes that a bug or a
storage migration can damage, and its state can't be shared or reset.

## Where to look

This page covers setup and the CDP quick start. Everything else is one file in
[`fixture-vault/`](./fixture-vault/), each under 200 lines.

| I need to…                                                            | Read                                                                                                |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Launch Obsidian on a profile, set the window size, close the picker   | [cdp-launch.md](./fixture-vault/cdp-launch.md)                                                      |
| Attach safely, run `eval`/`repl`/`shot`, send keys, read Notices      | [cdp-drive.md](./fixture-vault/cdp-drive.md)                                                        |
| Capture the player or header menu; drive Settings, a phone or Android | [cdp-recipes.md](./fixture-vault/cdp-recipes.md)                                                    |
| Replay a Sync arrival order into the vault                            | [simulating-sync.md](./fixture-vault/simulating-sync.md)                                            |
| Test a second device that gets only the plugin-folder sync files      | [simulating-sync.md](./fixture-vault/simulating-sync.md#a-second-device-with-plugin-folder-storage) |
| Run Obsidian headless in a Linux container                            | [headless-linux.md](./fixture-vault/headless-linux.md)                                              |
| Check a refactor before and after                                     | [testing-a-refactor.md](./fixture-vault/testing-a-refactor.md)                                      |
| Serve fixture pages, podcast audio, or check the User-Agent           | [fixture-server.md](./fixture-vault/fixture-server.md)                                              |
| Find a seeded scenario, an import fixture, or change the seed         | [seeded-scenarios.md](./fixture-vault/seeded-scenarios.md)                                          |

## Layout

| Path                                 | What it is                                                                                                     |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| `test_files/fixture-vault/`          | The pristine template, tracked in git. Testing never changes it.                                               |
| `.fixture-vault/`                    | The working copy you open in Obsidian. Gitignored and disposable.                                              |
| `scripts/setup-fixture-vault.mjs`    | Creates or resets a working copy and installs the current build (`npm run fixture:vault`).                     |
| `scripts/generate-fixture-vault.mjs` | Regenerates the template's seeded plugin data (`npm run fixture:vault:generate`).                              |
| `test_files/fixture-pages/`          | Committed HTML pages and images the fixture server serves to seeded articles.                                  |
| `scripts/fixture-server.mjs`         | Serves `test_files/fixture-pages/` over HTTP (`npm run fixture:serve`).                                        |
| `scripts/obsidian-cdp.mjs`           | Drives the running app over the DevTools Protocol ([Driving the vault over CDP](#driving-the-vault-over-cdp)). |

The template holds `.obsidian/community-plugins.json` (enables `rss-dashboard`;
the setup script copies the build in), `rss-dashboard-data/` (settings, feed
list, one article shard per feed, and `user-state.json` keyed `feedId:guid`),
`import-fixtures/` (one file per import dialog), `saved-articles/`, and ordinary
notes so the vault looks real. The data uses **Shard storage v2**, the current
default, with visible storage folders so you can inspect the files. The settings
file stores only values that differ from the defaults; the plugin writes a
complete file on its first save.

## Set up, reset, and open

Build the plugin first (`main.js`, `manifest.json`, `styles.css` in the
repository root), then create the vault:

```sh
npm run build        # or leave `npm run dev` running
npm run fixture:vault
```

The script prints the folder to open (by default `.fixture-vault/`). In
Obsidian choose **Open another vault** → **Open folder as vault**, and on first
open choose **Trust author and enable plugins**. An agent skips this and uses
`npm run fixture:drive` ([below](#driving-the-vault-over-cdp)).

Run `npm run fixture:vault` again to reset the working copy to the template.
Close the vault in Obsidian first: Obsidian keeps files open and would write its
workspace back into the new copy. Options go after `--`:

| Option                    | Effect                                                                               |
| ------------------------- | ------------------------------------------------------------------------------------ |
| `<folder>`                | Create or reset the vault in another folder.                                         |
| `--plugin-only`           | Copy a new build into the existing vault without resetting its data.                 |
| `--storage legacy-json`   | Seed the same content in deprecated Legacy JSON storage.                             |
| `--storage shard-v1`      | Seed the same content in deprecated Shard storage v1.                                |
| `--storage plugin-folder` | Seed the same content in the plugin's own `data/` folder, as a new install keeps it. |
| `--show-whats-new`        | Leave the last shown version unset, so What's New opens on first launch.             |
| `--help`                  | Print the usage.                                                                     |

The script replaces a folder only when it is empty or carries the
`.rss-dashboard-fixture-vault.json` marker it writes, and it refuses folders
that contain the repository or overlap the template. By default it records the
installed release as the last shown version, so What's New stays closed.

### Load a new build

1. Rebuild: `npm run build`, or let `npm run dev` rebuild on save.
2. Run `npm run fixture:vault -- --plugin-only` to copy it in, or a plain
   `npm run fixture:vault` to also reset the data.
3. In Obsidian, run **Reload app without saving** from the command palette, or
   `app.commands.executeCommandById('app:reload')` in the developer console.

Turning the plugin off and on again under **Community plugins** is not an
alternative: it re-runs `onload` on the instance already in memory, so the
previous `main.js` stays loaded. The plugin version does not change between local
builds, so confirm the code, not the version: over CDP, run `plugin-build`
([cdp-drive.md](./fixture-vault/cdp-drive.md#command-cheat-sheet)) and match its
`onload` text to `main.js`.

### Run an older Obsidian build

To check behavior on a specific Obsidian version, such as the 3.0 floor
(1.13.4, ADR 0052), run that version's own executable. A standalone
`obsidian-<version>.asar` is not enough: the installed `Obsidian.exe` keeps
loading its bundled app, so the older build must come from its official installer.

1. Install 7-Zip (on PATH, or in `C:\Program Files\7-Zip`).
2. Optionally set `OBSIDIAN_BUILDS_DIR` to where installers and extracted builds
   should live; the default is `%LOCALAPPDATA%\obsidian-builds`. Nothing is
   written inside the repository.
3. `node scripts/obsidian-build.mjs 1.13.4` (no argument means the
   `manifest.json` `minAppVersion`). It downloads the installer if it is not
   cached, checks it against the SHA-256 the release publishes, extracts it, and
   prints the path of the extracted `Obsidian.exe`.
4. Launch against a disposable profile and fixture copy, with `APPDATA` pointed
   at a temporary folder so the real Obsidian data stays untouched:

```powershell
$env:APPDATA = "<temp dir>"
node scripts/obsidian-profile.mjs --profile <dir> --installer <printed path> --vault <fixture copy> --expect-version 1.13.4 doctor --launch
```

The log line `Loaded 1.13.4` and `ok: Running 1.13.4` confirm the build. Stop
only your instance with `node scripts/obsidian-profile.mjs --profile <dir> stop`.

### Migration testing

`--storage legacy-json` puts every feed, article, and article state into the
plugin's own `data.json`. `--storage shard-v1` keeps settings there and article
state inside each shard under `rss-dashboard-data/feeds/`. Both hold the same
content as the default, so after the storage migration the dashboard should look
exactly as it does in a Shard storage v2 vault.

## Driving the vault over CDP

The developer console needs a human at the keyboard. An agent or script drives
the same running app over the Chrome DevTools Protocol with
`scripts/obsidian-cdp.mjs`, a dependency-free Node helper (Node 24 or 26; see
[Development Setup](../../CONTRIBUTING.md#development-setup)).

### Quick start

```sh
npm run build
npm run fixture:vault
npm run fixture:drive    # launch, open the vault, enable the plugin, clear the window
```

`fixture:drive` runs the whole launch for you (what it does is in
[cdp-launch.md](./fixture-vault/cdp-launch.md#what-the-drive-script-does)). It
picks a throwaway profile named with its process id, so two sessions never share
a window, then prints the harness prefix to reuse verbatim:

```text
node scripts/obsidian-cdp.mjs --profile <profile> --expect-vault <vault> <command>
```

Pass `--profile <dir>` only to reuse one, and then name it after your worktree.
Use `open-settings rss-dashboard` for the plugin's Settings window, then a
`repl` script. A step runs when the next `@` line starts, and a multi-line body
returns its last expression:

```text
@settings
@eval
const row = Array.from(document.querySelectorAll('.setting-item-name')).find(e => e.textContent === 'Storage'); row.closest('.setting-item').click(); await new Promise(r => setTimeout(r, 3000)); 'storage page'
@eval
Array.from(document.querySelectorAll('button')).find(e => e.textContent === 'Check now').click(); 'clicked'
@wait 2500
@vault
@eval
document.querySelector('.modal') ? document.querySelector('.modal').innerText : 'no modal'
@shot out.png
```

A modal opened from the Settings window renders in the vault window, so switch
with `@vault` to read it. A checklist that names Android is not finished until it
has run on the emulator ([cdp-recipes.md](./fixture-vault/cdp-recipes.md#android-webview)).
Stop your own instance with the `stop` line `fixture:drive` prints, never a
blanket kill.
