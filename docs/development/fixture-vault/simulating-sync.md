# Simulating Sync

Part of the [Fixture Vault](../fixture-vault.md) guide.

`scripts/simulate-sync.mjs` replays an [Arrival order](../../../CONTEXT.md) of
Shard storage v2 files into a running fixture vault from outside Obsidian, so you
can see what the dashboard and the files on disk do without a second device. It
writes the files the way a Sync delivery would reach the plugin: behind the vault
adapter. It does not model Sync's merge or its conflict files, so there is no
conflict-copy preset.

```sh
npm run fixture:sync -- <preset> --dry-run   # name the vault and files, write nothing
npm run fixture:sync -- <preset>             # write them
```

The script writes into `.fixture-vault/` unless you pass `--vault <folder>`.
Attach over CDP first ([cdp-launch.md](./cdp-launch.md)) and read the result with
`--expect-vault`. Reset the vault with `npm run fixture:vault` between presets,
with the vault closed.

| Preset             | Writes, in order                                                                  |
| ------------------ | --------------------------------------------------------------------------------- |
| `late-shard`       | `data.json` (adds a feed), `user-state.json`, then the new feed's shard, late.    |
| `user-state-late`  | `data.json`, the new feed's shard, then `user-state.json`, late.                  |
| `data-first`       | `data.json`, the shard, `user-state.json`.                                        |
| `reverse`          | `user-state.json`, the shard, `data.json`.                                        |
| `empty-newer-wins` | A newer `data.json` with no feeds or folders, as a clean device would write.      |
| `dot-folder-skip`  | The `data-first` files under `.sync-sim/`, a dot-folder the plugin should ignore. |

The orders are samples of an unconstrained real order, not predictions of it. The
timings a real Sync delivers (spread between files, reload delay, write-to-delivery
delay) are recorded in the
[Real Sync runbook](../real-sync-runbook.md) and
[ADR 0035](../../adr/0035-test-real-obsidian-sync-in-the-real-vault.md). The
presets do not model that delay; the unit-test `SyncSimulator` delivers a whole
wave in one watcher tick with `deliverWave`.

"Late" files wait `--late <ms>` (default 4000) before they are written, which is
longer than the plugin's 1500 ms reload debounce, so the earlier files have
already been reloaded. `--gap <ms>` (default 300) separates the other writes.
Every write changes the file's mtime and size, because the plugin reacts to a
change Obsidian reports.

Two guards keep it off real data:

- **Marker.** The script refuses, with a non-zero exit, any folder that lacks the
  `.rss-dashboard-fixture-vault.json` marker `npm run fixture:vault` writes, and
  any fixture vault that is not in Shard storage v2. It can never write into your
  real vault.
- **Dry run.** `--dry-run` prints the vault and every file it would write, in
  order, and writes nothing. Run it first.

Only the supported setup is simulated: Shard storage v2 with visible storage and
metadata folders, which is what the default fixture vault uses. Legacy JSON,
Shard storage v1 and the fresh-install dot-folder layout are out of scope.

## A second device with plugin-folder storage

New installs keep their data in the plugin's own `data/` folder, which Obsidian
1.15.1's Sync filter never carries: only the plugin folder's top-level
`manifest.json`, `main.js`, `styles.css` and `data.json` arrive
([ADR 0056](../../adr/0056-keep-plugin-folder-storage-single-device.md)).
`scripts/simulate-plugin-folder-sync.mjs` builds that second device from outside
Obsidian:

```sh
npm run fixture:vault -- --storage plugin-folder                  # the first device
npm run fixture:sync-plugin-folder -- <second-vault> --dry-run    # list the files, write nothing
npm run fixture:sync-plugin-folder -- <second-vault>              # copy them
```

`<second-vault>` is a new or empty folder. The
script copies exactly the four files into its plugin folder, overwriting them on a
rerun, and nothing from `data/`. It also adds `.obsidian/app.json` and
`community-plugins.json` when the second vault lacks them, so the plugin runs
there; the dry run marks those as vault setup, not synced. The first device is
`.fixture-vault/` unless you pass `--vault <folder>`. The list of four files is
one constant, `PLUGIN_FOLDER_SYNC_FILES`, so a later Obsidian change is a
one-line edit.

Guards: the first vault must carry the fixture marker and plugin-folder storage,
the second vault may not overlap it or hold other files in its plugin folder, and
any non-empty folder needs `--force`, which is also how you rerun it on a second
vault you have already opened.

The script ends by printing the `npm run fixture:drive` command that opens the
second vault in its own profile and the `--expect-vault` prefix to read it with
([cdp-launch.md](./cdp-launch.md)).

**Expected on the second device.** The dashboard shows the banner "This device
has no feed data. This vault keeps its data in the plugin folder, which is not
synced between devices…" (`src/components/plugin-folder-data-missing-banner.ts`)
and no feeds or articles. Nothing is saved there, because the settings load is
held as failed while the pointer names a `data/` folder that holds no
`data.json`. On the first launch of a fresh profile, the dashboard once showed "Storage
recovery in progress" (`user-state.json` is missing) instead, with default
settings in memory; **Reload app without saving** then showed the banner above.
The cause was not established
([#2055](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2055)),
so read the result after a reload. The fix for a
user is the one ADR 0056 gives: move to a visible vault
folder on the first device.
