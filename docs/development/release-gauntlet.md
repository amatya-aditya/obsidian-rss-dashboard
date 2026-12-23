# Release Gauntlet

The same run on every release candidate, in a real Obsidian, with a pass/fail
report (#2138). Each part has one command. Part 1, load times, is ready. The
user tasks and the core Obsidian checks are not scripted yet, and the runs beside
10 other plugins wait for the 3.0 candidate.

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
