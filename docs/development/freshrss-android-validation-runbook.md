# FreshRSS Android and Desktop Validation Runbook

> [!IMPORTANT]
> **Partly rewritten, not yet run.** The 2026-10-31 run tested a two-way sync
> build with a preview dialog. 3.0 ships a one-way client instead
> ([ADR 0054](../adr/0054-pull-freshrss-content-one-way-in-3-0.md)). Sections 4
> and 5 were rewritten on 2026-12-22 from the one-way source code and have not
> been exercised on a device. The other sections still describe the original run.
> [#1563](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1563)
> holds the current checklist for the 3.0 candidate and wins over this page.

This runbook records how the FreshRSS V1 release gates in #1563 were exercised
on the Android emulator and on desktop Obsidian over CDP, so a later pass can
repeat them. It is the working procedure from the 2026-10-31 run against build
`69140aec`, including the dead ends. Fixture-vault background is in
[Fixture Vault for Manual Testing](./fixture-vault.md).

Nothing here is automated. The maintainer approves the run, and the agent never
types, reads back or prints a FreshRSS password.

## Ground rules

- Use only a disposable vault carrying a throwaway marker file. Never the main
  or populated fixture vault.
- Use existing SecretStorage references. Never enter credentials. If a vault
  has no reference, stop and ask the maintainer to paste it once.
- Before every scenario, snapshot local and server state. The one-way client
  never sends changes, so `pendingFacetMutations` in `freshrss-state.json` must
  stay empty. If it holds anything, stop and report.
- Do not edit plugin source.
- Keep the exact build under test. Record the commit, plugin version, Obsidian
  version, FreshRSS image digest and the bundle hashes.

## What was learned the hard way

| Symptom                                                                    | Cause and fix                                                                                                                                                                                                                                  |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fastboot devices` is empty, `adb reboot bootloader` returns to Android    | The stock emulator has no bootloader mode. Unlocking is not needed: the AOSP `default` (non-Play) image is `userdebug`, so `adb root` works.                                                                                                   |
| After a cold boot `/storage/emulated/0` is empty                           | The device user is `RUNNING_LOCKED`. Unlock the lock screen with the approved PIN, then the vault reappears. Check with `dumpsys user`.                                                                                                        |
| Plugin reports "did not complete the required connection checks"           | Target SDK 36 ignores user-added CAs, and the route must reach FreshRSS. Install the Caddy root CA as a system CA (below) and use the Docker Caddy route, not a Windows-hosted Caddy.                                                          |
| Request returns 502 from Caddy                                             | A Windows-hosted Caddy cannot resolve `host.docker.internal`. Start the existing Caddy container instead.                                                                                                                                      |
| Writing the CA under `/system` or the Conscrypt APEX directory did nothing | Android 14+ reads `/apex/com.android.conscrypt/cacerts`. Bind-mount a tmpfs copy over it in the init namespace and in every zygote's namespace, then restart the app.                                                                          |
| `adb reverse` mappings vanish                                              | `adb root` restarts adbd and clears them. Re-add the reverse after rooting.                                                                                                                                                                    |
| Desktop `app is not defined` over CDP                                      | Obsidian exposes more than one `page` target (a settings window shows `about:blank`). Pick the target whose URL starts with `app://`.                                                                                                          |
| New desktop vault shows no secret references                               | SecretStorage is keyed per vault id (`<vaultId>-secrets-*` in Local Storage), not per profile. Register the new vault in the copied profile's `obsidian.json` under the original vault's id to reuse its references. No credential is entered. |
| First open of a new vault asks to trust the author                         | Accept it for a vault you created yourself. Obsidian reloads the page afterwards; reconnect CDP.                                                                                                                                               |
| Config looks empty (149-byte `data.json`)                                  | `data.json` is a pointer. The real settings are in `data/data.json`, and FreshRSS state is in `data/freshrss-state.json`.                                                                                                                      |
| PowerShell tool blocks a command containing `/E` or `*` paths              | The path guard misreads them. Use `Copy-Item`, and write shell scripts with the Write tool instead of inline here-strings.                                                                                                                     |

## Environment

- Emulator AVD on the AOSP `default` Android 36 image. Obsidian Android 1.14.4
  as of this run.
- Docker containers: FreshRSS (host port 8080) and a Caddy container that
  terminates HTTPS on `localhost:8443` with `tls internal`, proxying to
  `host.docker.internal:8080`. The Caddy data directory holds the root CA the
  emulator must trust.
- Desktop Obsidian 1.14.5 launched with its own `--user-data-dir` and
  `--remote-debugging-port=9333`. Stop it later by matching that exact profile
  path in the process command line, never by a wildcard.

## Procedure

### 1. Verify the build

1. Run the worktree check from `AGENTS.md`.
2. `adb pull` `main.js`, `styles.css` and `manifest.json` from the vault's
   `.obsidian/plugins/rss-dashboard/` and compare SHA-256 against the recorded
   values. Stop on any mismatch.
3. Reuse those exact bytes for desktop vaults. No build is needed.
4. Read the source of the build under test with `git show <sha>:<path>`. The
   FreshRSS code may not be on the worktree's branch (this run's worktree was
   on `dev`, the build lived on `feat/1558-freshrss-dev-port`). `main.ts` is at
   the repository root, not under `src/`.

### 2. Snapshot the server (read-only, no credentials)

Read counts from the FreshRSS SQLite files inside the container with
`PRAGMA query_only=1`:

```php
<?php
foreach (["marc", "test"] as $u) {
  $db = new PDO("sqlite:/var/www/FreshRSS/data/users/$u/db.sqlite");
  $db->exec("PRAGMA query_only=1");
  $q = function ($s) use ($db) { return $db->query($s)->fetchColumn(); };
  echo "$u feeds=" . $q("select count(*) from feed")
     . " entries=" . $q("select count(*) from entry")
     . " unread=" . $q("select count(*) from entry where is_read=0")
     . " fav=" . $q("select count(*) from entry where is_favorite=1")
     . " labels=" . $q("select count(*) from tag")
     . " taglinks=" . $q("select count(*) from entrytag") . "\n";
}
```

Run it with `docker exec -i <freshrss-container> php`. The server's own OPML is
`php cli/export-opml-for-user.php --user <name>` in the container.

An article's server id is the hex tail of its `remoteArticleId`
(`tag:google.com,2005:reader/item/<hex>`) converted to decimal.

### 3. Android connection

1. Boot the AVD. Unlock the lock screen with the approved PIN.
2. Start the Caddy container (`docker start <caddy-container>`).
3. As root, add `adb reverse tcp:8443 tcp:8443`.
4. Install the CA without touching the system image. Convert the Caddy root
   `.crt` to PEM and name it `<subject_hash_old>.0` (`openssl x509 -subject_hash_old`).
   Push it and this script to `/data/local/tmp` and run it as root:

   ```sh
   set -e
   CA=/data/local/tmp/<hash>.0
   mkdir -p -m 700 /data/local/tmp/tmp-ca-copy
   cp /apex/com.android.conscrypt/cacerts/* /data/local/tmp/tmp-ca-copy/
   mount -t tmpfs tmpfs /system/etc/security/cacerts
   mv /data/local/tmp/tmp-ca-copy/* /system/etc/security/cacerts/
   cp $CA /system/etc/security/cacerts/<hash>.0
   chown root:root /system/etc/security/cacerts/*
   chmod 644 /system/etc/security/cacerts/*
   chcon u:object_r:system_file:s0 /system/etc/security/cacerts/*
   mount --bind /system/etc/security/cacerts /apex/com.android.conscrypt/cacerts
   for P in $(pidof zygote) $(pidof zygote64); do
     nsenter --mount=/proc/$P/ns/mnt -- /bin/mount --bind \
       /system/etc/security/cacerts /apex/com.android.conscrypt/cacerts
   done
   ```

   The mounts do not survive a reboot, which is also the cleanup.

5. `am force-stop md.obsidian` and relaunch so the app forks from the patched
   zygote.
6. Find the WebView socket and forward it:
   `adb shell cat /proc/net/unix | grep devtools`, then
   `adb forward tcp:9444 localabstract:webview_devtools_remote_<pid>`. The pid
   changes on every app restart, so re-forward after each relaunch.

### 4. Driving the plugin over CDP

A small Node script is enough (the supported Node 24 and 26 lines have a built-in `WebSocket`). It lists
`/json`, picks the page whose URL is `app://...` (desktop) or `http://localhost/`
(Android), and runs `Runtime.evaluate` with `awaitPromise` and `returnByValue`.
The plugin instance is `app.plugins.plugins["rss-dashboard"]`. Useful methods:

- `testFreshRssConnection()` tests the saved endpoint and reference, and returns
  the new status.
- `syncFreshRssNow()` runs one pull and returns its outcome. It shows no notice.
- `refreshFeeds()` is the normal dashboard refresh: it pulls FreshRSS, then
  refreshes the direct feeds, and shows the FreshRSS notice.
- `saveFreshRssConfiguration(endpoint, reference)` saves both values. The
  reference is the name of a secret, never the secret itself.
- `settings.freshRss` holds the endpoint, the reference name, the status, and the
  last pull times.
- `queueArticleStateSave([{ feedUrl, guid, changes: { read: true } }])` saves a
  local read mark. Update the item in memory first, as the dashboard does.

No command opens the FreshRSS settings page, and there is no preview dialog. Open
**Settings → RSS Dashboard → FreshRSS** by hand.

State lives in `freshrss-state.json` in the metadata folder (`<plugin>/data` on a
fresh install): `scope`, `feedBindings`, `articleBindings`, `checkpoints`,
`continuations`, `headMarkers`, and an always-empty `pendingFacetMutations`.
Snapshot it and the feed shards, and hash the data directory with `sha256sum`
before and after any scenario that must not change local files.

### 5. Scenarios

Each scenario: snapshot, act, snapshot, compare, record. In every scenario the
server counts from section 2 must be the same before and after, unless you
changed the server yourself.

- **Connection and status.** Open the FreshRSS settings page. Select **Test
  connection** and confirm "Connected. Use dashboard refresh to pull articles."
  Run a dashboard refresh, then check that **FreshRSS pull status** shows the new
  attempt and success times.
- **First pull and continuation.** Use a subscription with more than 250
  articles. One refresh imports up to 250 of them (5 pages of 50), and the notice
  says that the pull was partial and to refresh again. Refresh until it reports a
  complete pull. Expect no duplicate articles. The feed's own maximum
  items limit still trims what is kept, so raise it first.
- **Account-mismatch refusal.** In memory only, point
  `settings.freshRss.credentialReference` at the other account's reference and
  keep the status `connected`. Call `syncFreshRssNow()` and expect
  `scope-mismatch`, with feeds and bindings unchanged. `refreshFeeds()` shows
  "The FreshRSS account changed. Test the FreshRSS connection again before
  pulling." The pull saves its attempt time first, so the swapped reference
  reaches the disk. Restore it with `saveFreshRssConfiguration()` and run **Test
  connection** afterwards. Changing the reference through the settings page only
  reaches the earlier `test-required` gate.
- **Same-run stale-binding recovery.** Remove one linked feed from
  `settings.feeds`, call `saveSettings()`, then `syncFreshRssNow()`. Expect the
  feed recreated and bound to the same `remoteSubscriptionId`, with its articles
  bound again, all in one run. It keeps its old id only if its shard is still on
  disk and readable; otherwise it gets a new one. Expect no article bindings left
  under an id that no feed uses. Reload and verify.
- **#1693 shard fault.** Back up the metadata and feed folders first. Wrap
  `app.vault.adapter.write` for one feed's shard path so it writes an empty
  string and reports success. Call `refreshFeeds()` and expect a "FreshRSS pull
  failed. Check vault storage" notice, with bindings, checkpoints, and the last
  successful pull unchanged. A path-persistent fault also empties the rollback
  write. Delete the instance property to remove the fault, retry, and verify that
  bindings advance, the shard is rewritten, and the result survives an app
  restart. Choose a feed with new articles on the server, so the pull must write
  its shard.
- **Server outage.** Stop the FreshRSS container and refresh. Expect a failure
  notice that names the last successful pull, cached articles that still open, and
  direct feeds that still refresh. Start the container, refresh again, and expect
  the pull to recover without a connection test.
- **Local state stays local.** Mark a linked article read, star it, tag it, and
  save it. Pull again and restart. Expect all four to remain, and the article's
  `is_read`, favourite, and labels in SQLite to be unchanged.
- **Server state does not arrive.** Mark another bound article read and favourite
  in FreshRSS, then pull. Expect no change in RSS Dashboard.
- **Linked and direct feeds.** Refresh with both kinds present. Expect the linked
  feed to be fetched only through FreshRSS and the direct feed from its own site.
- **#1714 empty vault.** Create one empty vault with a throwaway marker and the
  verified bundle. Set the endpoint and an existing reference and run the first
  **Test connection**. Expect it to connect on the first attempt, with no
  migration. Reload, and confirm the status and scope. Delete the vault
  afterwards.

### 6. Desktop profile and vault

1. Copy an existing disposable CDP profile, skipping the cache folders, so the
   original stays untouched.
2. Rewrite the copy's `obsidian.json` to list only the new vault, registered
   under the original vault's id (see the table above).
3. Create the vault folder with `.obsidian/community-plugins.json` set to
   `["rss-dashboard"]`, the verified bundle, and the throwaway marker file.
4. Launch Obsidian with `--user-data-dir` and `--remote-debugging-port=9333`.
   Accept the trust prompt for your own vault.
5. Do not open a vault whose `freshrss-state.json` holds pending mutations from
   an older two-way build.

### 7. Cleanup and evidence

- Stop desktop Obsidian by exact profile path. Delete only the vault and profile
  copy you created.
- Remove every `adb reverse` and `forward`, stop the Caddy container, restart
  the emulator without `-writable-system`, unlock it, and confirm the CA is
  absent from `/apex/com.android.conscrypt/cacerts`.
- Confirm the screen timeout, the vault marker and the vault files.
- Confirm the server counts equal the baseline and `PRAGMA integrity_check` is
  `ok`.
- Post the results on #1563 and read the comment back. Keep local paths,
  usernames of the host machine and every credential out of the text.
