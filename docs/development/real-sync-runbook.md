# Real Sync Runbook

This runbook is for a [Real Sync pass](../../CONTEXT.md): an approved,
attended test of the plugin against real Obsidian Sync, in the maintainer's real
vault, with a second local vault ([Device B](../../CONTEXT.md)) on the same
Sync remote. It exists because no mock can show Sync's real merge, timing,
conflict files, or event delivery. The reasoning and the accepted risk are in
[ADR 0035](../adr/0035-test-real-obsidian-sync-in-the-real-vault.md).

Everything else about the fixture vault, including the disposable profile every
other CDP session uses, is in [Fixture Vault for Manual Testing](./fixture-vault.md).
A Real Sync pass is the one documented exception to the disposable-profile rule
there.

Nothing here is automated. The maintainer is present for every pass, and
no pass runs in CI or on a schedule.

## Who does what

| Maintainer                                                                | The agent (over CDP)                                                        |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Launches and closes the real-profile Obsidian instance                    | Never launches or closes it                                                 |
| Signs in to Sync, on Device B, once                                       | Never opens sign-in or account UI, never enters credentials                 |
| Approves each run, naming scenarios, files and whether Sync is paused     | Does nothing until the approval is given in chat                            |
| Turns on "Create conflict file" in Device B when a scenario needs it      | Never changes that setting or any other                                     |
| Decides when to restore, and confirms Sync is paused on both devices      | Runs the restore only after that confirmation                               |
| Keeps the real vault path out of every committed file, comment and commit | Reads the path from an environment variable and never prints it into a file |

## Allowed and forbidden CDP actions

The agent attaches to the maintainer's real, signed-in profile. That is a sensitive
session, so its actions are bounded.

**Allowed**

- Read the Sync activity log.
- Read vault and plugin state: files, `adapter.stat` size and mtime, plugin
  settings in memory, the plugin's storage folders.
- Install a temporary, in-memory event logger on the vault and workspace, and
  remove it afterwards. It writes nothing to disk and does not survive a reload.
- Run plugin commands, such as reload and refresh.
- **Pause or resume Sync** in the Sync pane, and nothing else in that pane.

**Forbidden, with no exceptions**

- Changing any other Obsidian, Sync, or account setting. That includes the
  "Create conflict file" switch, the Sync folder and plugin toggles, and the
  selective-sync options.
- Opening sign-in or account UI, or entering any credential.
- Installing anything: plugins, themes, snippets, or tooling.
- Launching or closing the real-profile Obsidian instance.
- Deleting a backup.

If a step would need a forbidden action, stop and ask the maintainer to do it by hand.

### Exceptions approved for the first pass

The first Real Sync pass (2026-10-21) used these, each approved in chat for that
pass. They are not standing permissions, and a later pass needs its own approval
for any of them:

- Writing files into Device B's vault with Node `fs` from inside Obsidian, and
  copying Device A's files over Device B to restore it, only while Sync was
  paused on Device B and only for a scenario named in the approval.
- Turning on "Create conflict file" in Device B's Sync settings, on the
  maintainer's instruction in chat.
- Moving a hidden window back on screen (`setBounds`) and evaluating in the
  Settings page of a vault through a raw DevTools call, to reach the Pause and
  Resume button.
- Starting a run with the backup waived, as described under "Backup and restore".

## Setup that applies to every run

### The vault path comes from an environment variable

Every call to `scripts/obsidian-cdp.mjs` carries `--expect-vault`, so a call
refuses to run against any window except the vault it names. The real vault
path is supplied through an environment variable and is never typed into a
committed file, a commit message, an issue, a PR, or a ledger entry. Refer to
it in all written output as "the real vault" and to the other as "Device B".

```powershell
# Set in the current shell only. Do not put these in a script, profile, or doc.
$env:RSS_DASHBOARD_VAULT = "<real vault path>"
$env:RSS_DASHBOARD_DEVICE_B = "<device B vault path>"
$env:RSS_DASHBOARD_BACKUP_DEST = "<backup folder outside both vaults>"

node scripts/obsidian-cdp.mjs --expect-vault $env:RSS_DASHBOARD_VAULT targets
```

`obsidian-cdp.mjs` reads `--expect-vault` from `CDP_EXPECT_VAULT`
too, so set that to one of the two paths when a whole session targets a single
window. Before committing anything from a pass, search the diff for the vault
folder name and for `C:\Users` or `/Users` style paths.

### The maintainer launches the instance

The maintainer starts Obsidian on the real profile, with a debug port, and closes
it when the pass ends. The agent can only attach to a running instance. Leave
the port open only while the maintainer has the instance open and the pass is under way.

```powershell
# The maintainer runs this; the agent does not. No --user-data-dir: this is the real profile.
# Use any port no other session holds. 9333 is often taken by a fixture-vault session.
# The executable is under "$env:LOCALAPPDATA\Obsidian" or "C:\Program Files\Obsidian".
& "C:\Program Files\Obsidian\Obsidian.exe" --remote-debugging-port=9335
```

Because this is the real profile, the disposable-profile commands in the
fixture-vault guide (`--profile`, `prepare-vault`) do not apply to it. Use
`--port`, `--target`, and `--expect-vault` instead.

### Reading "Fully synced" on both sides

Sync gives no completion event, so "Fully synced" is read from the Sync activity
log text, on each device, over CDP. Open the Sync pane's activity log in each
window and read the newest entry:

1. The entry shows today's date and time.
2. The entry says "Fully synced".
3. Both devices show it, and neither has a newer file-transfer line than the
   other. If either side is still transferring, wait and read again.

Do not treat a quiet log as done. Treat the pass step as not yet started until
both sides show the text.

"Fully synced" means nothing more is queued to upload or download. It does not
mean a change has reached the other device: in the first pass both sides showed
it while a delivery was still pending, and deliveries arrived between about 1 s
and about 171 s after the write (see "Real Sync pass" in the
[probe ledger](../../test_files/stubs/obsidian-console-probes.md)). A change's
files land within about 0.6 s of each other in no fixed order, and the plugin
reloads once, 1.7 to 2.3 s after the last one. Treat it as
necessary, never sufficient. A step that waits for a delivery waits for the
expected file bytes: read the file on the receiving side, from disk (Device B is
on the same PC) or over CDP, and compare its size and SHA-256 with the sending
side's file, or with the backup manifest for a restore. Read again until they
match; the log text alone ends no wait.

## Backup and restore

Write these steps down and rehearse them before the first run. Take a verified backup before the first run, before Device B setup, and before
every run that writes. A backup copies the plugin folder, the metadata folder and
the shard folder to a dated folder outside the vault and the vault of Device B,
which Sync never touches. It writes a manifest of path, size and SHA-256 per
file, then re-hashes the copy against the manifest. The script
[`vault-storage-backup.mjs`](../../scripts/vault-storage-backup.mjs) does this
and never deletes a backup.

```powershell
npm run vault:backup -- backup --vault $env:RSS_DASHBOARD_VAULT --dest $env:RSS_DASHBOARD_BACKUP_DEST
```

A backup counts only when the script reports success. A failed or partial
backup is not a backup, so do not start a run on it.

A waiver does not change this rule. The maintainer can waive the backup for a
named pass in chat, and the pass's ledger entry records the waiver as a
deviation. The first Real Sync pass ran both runs under such a waiver, so
neither run had a verified backup or a recorded restore drill.

### Restore

Restore is manual and attended by the maintainer. It replaces files that Sync has already
carried to Device B, so Sync must be paused on both devices first.

1. Pause Sync in the real vault, then in Device B. The agent may do this over
   CDP when the maintainer approves. Confirm in each window that Sync shows as paused.
2. Run the restore, naming the dated backup folder:

   ```powershell
   npm run vault:backup -- restore --vault $env:RSS_DASHBOARD_VAULT --backup <dated backup folder> --sync-paused
   ```

3. Wait for the script to report that every restored file matches its manifest
   entry. It reports failure if any file differs, and it refuses to run without
   `--sync-paused`.
4. Resume Sync in the real vault. Wait for "Fully synced" on the real vault
   before resuming it in Device B, so the restored files win rather than being
   merged against stale ones. Device B is still paused, so its log says nothing
   yet. The text only shows Sync is idle on the real vault.
5. After resuming Device B, read its restored files and compare them with the
   manifest, as above. Do not treat Device B as restored on "Fully synced"
   alone.
6. Reload the plugin and check that the feeds are back.

Do a restore drill on a throwaway folder before the first pass, and record it.
The first pass does not start until the drill is recorded.

## Device B setup

Device B is a second local copy of the real vault on the same PC, connected to
the same Sync remote. It lets the agent read both sides over CDP. The maintainer does the
setup, because it needs a sign-in.

1. **Back up first.** Take a verified backup of the real vault as above, before
   anything else.
2. **Create the copy.** The maintainer makes a second local vault folder on the same
   PC and opens it in Obsidian. It becomes the second local copy of the real
   vault by pulling it through Sync, not by copying files.
3. **Connect Sync.** The maintainer signs in and connects this vault to the same Sync
   remote. The agent does not open sign-in UI or enter credentials.
4. **Keep the plugin disabled.** The maintainer leaves RSS Dashboard disabled in Device B.
   Enabled before the first pull finishes, it finds no settings and starts with
   an empty feed list. Starting no longer saves that list by itself, but the
   first change made in Device B does. Sync then treats it as authoritative,
   which can wipe the feeds on every device. This is the new-device order in [Syncing](../user/how-to/Sync-across-devices.md).
5. **Wait for the first pull.** Read "Fully synced" on both devices, as above,
   then confirm the pull by reading Device B's `data.json`, `user-state.json` and
   shards and comparing their size and SHA-256 with the real vault's. "Fully
   synced" alone does not show the files arrived.
6. **Enable the plugin.** Only now does the maintainer enable RSS Dashboard in Device B.
7. **Compare storage settings.** Check that the metadata and shard folder paths
   match between the two vaults.

A vault created from the remote does not receive the plugin's files by default.
In Device B's Sync settings, before step 5 can finish:

- turn on **Sync all other types**, or `data.json`, `user-state.json` and the
  shards never arrive, and the activity log still says "Fully synced";
- turn on **Installed community plugins**, then accept the plugin-sync consent.
  Without it the plugin's code and its bootstrap `data.json` never arrive;
- leave **Active community plugin list** off, so Device B cannot push its own
  list to the real vault;
- give Device B its own **Device name**, so activity-log lines and any conflict
  file name tell the two apart.

Community plugins stay in Restricted mode in a new vault. Exiting it is the
maintainer's step, taken only after "Fully synced".

### Targeting both windows over CDP

**A1 is confirmed** (Obsidian 1.14.4, Windows 11, 2026-10-21, first Real Sync
pass). With the real vault and Device B open in one instance, the debug port's page
list (`/json/list`) shows a page per vault, plus a separate Settings page for each vault
that has Settings open. `--expect-vault` tells the vault pages apart, so one
port is enough and no second instance is needed.

Two traps when the vault windows hide behind each other or the Settings window
is off-screen:

- `obsidian-cdp.mjs open-settings` and `--settings` pin to the first Settings
  window and refuse the other vault's. Reach a specific vault's Settings page
  with a raw CDP `Runtime.evaluate` on the page whose title names that vault.
- A hidden window is parked off-screen. Calling
  `require("electron").remote.getCurrentWindow()` in that page restores it, and
  `setBounds` puts it back on screen, so the Pause and Resume button can be
  clicked.

**A2 is unconfirmed:** whether a second local vault on the same remote uses a
remote-vault slot. Check the Sync plan page when setting Device B up.

## Per-run approval

No run starts without approval from the maintainer, given in chat for that run. Approval
for one run does not carry to the next.

The approval names:

- the **scenarios** to run, for example late shard, `user-state` late, or an
  empty newer `data.json`;
- the **files touched**, by vault-relative path, on the real vault and on
  Device B;
- whether **Sync is paused** for the run, and on which devices.

### Dry run before any write

Before the first write of a run, the agent does a dry run. It prints the vaults
by their role names (real vault, Device B), the folders, and the files the run
would create, change, or delete, and then stops. It writes nothing. The maintainer reads
the list against the approval, and the run proceeds only if they match.

### Pass checklist

1. The maintainer has launched the instance. Both vault windows appear in `targets`.
2. A verified backup exists, taken for this run, and the restore drill is
   recorded.
3. `--expect-vault` and the environment variables are set.
4. Both sides read "Fully synced", and the plugin's storage files on both sides
   match by size and SHA-256. The text only shows Sync is idle.
5. The maintainer has approved the run: scenarios, files, Sync paused or not.
6. The dry run was printed and matches.
7. Run the scenarios. Install the in-memory event logger first, and remove it
   after.
8. Read the Sync activity log and the event logger on both sides. Record the
   Obsidian version, the OS, the date, and what each side saw.
9. Verify the plugin's data on both sides against what the scenario should
   produce. Then the maintainer decides whether to restore; after a scenario
   that writes real data, restore and verify again against the manifest.
10. Search the diff and the notes for the real vault path before committing
    anything.
11. The maintainer closes the instance.

Record results in the probe ledger, with the Obsidian version and the date. A
result that contradicts a stub or preset is fed back as a change to it. A bug a
pass reveals gets its own `bug` issue.

### Scenario: a plugin folder's `data/` subfolder (#2028)

[ADR 0056](../adr/0056-keep-plugin-folder-storage-single-device.md) rests on the
reading that Obsidian Sync carries only a plugin folder's top-level
`manifest.json`, `main.js`, `styles.css` and `data.json`. Run this once to confirm it
against real Sync, with the usual approval and dry run:

1. On the real vault, create `<config folder>/plugins/rss-dashboard/data/probe-2028.json`
   with a few bytes of text, and a second file `probe-2028.txt` in the plugin folder's
   top level.
2. Let both sides read "Fully synced", with the event logger installed on Device B.
3. On Device B, check whether each file exists, and what the event logger saw.
4. Delete both probe files on the real vault, let Sync finish, and confirm they are
   gone on Device B.

Expected: the `data/` file never reaches Device B. The top-level file is the control: if
it doesn't arrive either, the run proves nothing. Record the Obsidian version, the OS,
the date and what each side saw as the next "Real Sync pass" entry in the probe ledger.
If the `data/` file does arrive, reopen ADR 0056.

## The never-list

These hold on every run, whatever the approval says:

- No credentials, and no sign-in or account UI.
- No CI, scheduled, or otherwise scripted use of this tier. A pass is attended.
- No change to account settings, or to any setting outside pause and resume.
- No deleting a backup.
- No committing a real vault path, in a file, a commit message, a PR, or an
  issue.
- No run without a verified backup taken for it.

## Related

- [ADR 0035 — Test real Obsidian Sync in the real vault](../adr/0035-test-real-obsidian-sync-in-the-real-vault.md)
- [Fixture Vault for Manual Testing](./fixture-vault.md)
- [Syncing](../user/how-to/Sync-across-devices.md)
- [Obsidian Test Stub Probes](../../test_files/stubs/obsidian-console-probes.md)
