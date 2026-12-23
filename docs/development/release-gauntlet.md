# Release Gauntlet

The same run on every release candidate, in a real Obsidian, with a pass/fail
report (#2138). Each part has one command. The runs beside 10 other plugins wait
for the 3.0 candidate.

Each run makes its own vaults and profiles in a temporary folder and deletes them
afterwards. It stops only the Obsidian that it started. Feeds and articles come
from this computer, never from a public website: the vault's feeds point at
`/gauntlet/` addresses, which `npm run fixture:serve` answers.

## Before a run

- `npm ci`, then `npm run build`.
- Close other Obsidian windows, builds and tests. The report says when another
  Obsidian was open, and leaves out starts that overlapped lint, test or build
  processes.
- Get a build of the previous stable release: put `main.js`, `manifest.json` and
  `styles.css` from its GitHub release in a folder of their own.

On Linux, pass the Obsidian executable with `--exe`.

## Part 1: load times

```bash
npm run gauntlet -- load --previous <folder with the previous release>
```

It starts Obsidian cold in each setup and takes the median of five starts:

| Setup           | RSS Dashboard      | Dashboard tab |
| --------------- | ------------------ | ------------- |
| A               | Off                | Closed        |
| B-closed        | On                 | Closed        |
| B-open          | On                 | Open          |
| previous-closed | On, stable release | Closed        |
| previous-open   | On, stable release | Open          |

- The vault has 205 feeds with 40 articles each, the size used in #2093.
- The setups take turns, so a computer that slows down does so for all of them.
  The first start of each setup is not counted.
- **Workspace ready** is the time from the start of the vault window's page until
  Obsidian reports that the workspace is ready. **Dashboard shown** is the time
  until the dashboard's first render.
- B minus A is what RSS Dashboard adds to a start.
- A slow start does not fail the run. A start fails when it does not finish, or
  when the plugin or the dashboard tab is not in the state the setup needs.

Without `--previous`, only the first three setups run. Other options: `--build`
(default: this checkout), `--runs`, `--feeds`, `--articles`, `--port`, and `--out`.

The report goes to `.agent/gauntlet/<date>-load/`, which Git ignores: `report.md`
and `result.json` with every start. Compare times only within one report.

For the time that one change adds to `onload`, use the
[plugin load benchmark](./plugin-load-benchmark.md).

## Part 2: user tasks

```bash
npm run gauntlet -- tasks --previous <folder with the previous release>
```

It does what a user does, with real clicks and keys, and finds each control by
its visible name. After each task it reads the saved files. It then restarts
Obsidian and checks every task that passed again.

- Add a feed by its address, and refresh all feeds.
- Change the options of one feed, and add and remove a keyword rule.
- Add a highlight and see it in the Reader.
- Create, apply and delete a tag.
- Mark articles as read, star them, and undo.
- Save an article as a note, and with a custom template.
- Save a backup, change something, and restore it.
- Import `feeds.opml` and `starred.json`.
- Upgrade a vault from the previous stable release.

A renamed button fails its task. Change the name in `scripts/gauntlet-tasks.mjs`
together with the button.

The run does not cover phones. Check the OPML file picker on Android by hand.

## Part 3: core Obsidian checks

```bash
npm run gauntlet -- core
```

It uses Obsidian itself while the dashboard is open and a refresh of all feeds
waits for slow answers: notes, the file explorer, search, the quick switcher,
typing in a note and in a Canvas card, and a popout window. The shortcut letters
of the dashboard must arrive as text. It then turns RSS Dashboard off and checks
that nothing of it is left, and that it wrote no error to the console.

## Reports of parts 2 and 3

The report goes to `.agent/gauntlet/<date>-<part>/`, with a screenshot of each
open window for every failure. A failed check does not stop the run. Each part
takes about two minutes, and other Obsidian windows can stay open.

Do not type or click in the test window during a run.
