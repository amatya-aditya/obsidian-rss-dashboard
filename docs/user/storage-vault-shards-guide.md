# Feed Storage Guide

This guide describes the feed storage behavior in RSS Dashboard 2.9 and 3.0.

## What feed storage contains

Legacy JSON stores feeds and their article history in one plugin data file. Shard storage stores one JSON file per feed. Shard storage v1 keeps article state in each feed shard; Shard storage v2 keeps article content in shards and article state in `user-state.json`.

Metadata storage is a separate setting. In v2, metadata and `user-state.json` share the configured metadata location. Keep both the metadata file and every referenced feed shard when moving or syncing a v2 vault.

## Version behavior

| Version           | Obsidian floor | Legacy JSON and Shard v1                | Shard v2                                                     |
| ----------------- | -------------- | --------------------------------------- | ------------------------------------------------------------ |
| RSS Dashboard 2.9 | 1.8.7          | Writable; all three modes are available | Writable                                                     |
| RSS Dashboard 3.0 | 1.13.4         | Read-only for existing vaults           | Supported writable mode; the feed storage selector offers v2 |

In 2.9, you can change between the available modes, migrate between formats, repair shards, and revert to Legacy JSON.

In 3.0, a vault already using Legacy JSON or Shard v1 opens for browsing but does not save changes. Feed refresh, article actions, settings edits, storage repair, automatic backups, downloads, deletions, and podcast retention are paused. Saved podcast audio remains playable. Pending podcast deletions stay queued until a writable launch.

To keep working in 3.0, use **Migrate** in Storage settings to move once to Shard v2. Migration writes and validates the complete v2 destination before switching the startup record. It retains the original source data, including the prior startup data file when that file is replaced. The source remains available after migration. Migration cannot switch a deprecated vault back to a writable mode.

**Export** remains an explicit action in a read-only vault. Export and migration carry only the last-saved source state, including saved read marks, playback position, and preferences. They do not include session changes.

## Sync arrival and recovery

For a synced v2 vault, migrate on one device after its source data is complete. A receiving device may see the startup metadata before the v2 files finish arriving. While any required file is missing or corrupt, the receiver:

- stays read-only and explains which files need recovery in Dashboard and Settings;
- continues to allow browsing;
- does not refresh feeds, change article state, edit settings, repair storage, or create automatic backup snapshots;
- never replaces a missing shard with an empty file.

Restore the files from a trusted device or other trusted source. The receiver revalidates automatically when files arrive. If it missed the arrival event, use **Retry validation** in the recovery status. Writes resume after metadata, `user-state.json`, and every referenced feed shard validate. Live Sync timing and merge behavior depend on the sync service and are not implied by this staged-file recovery guidance.

## Storage actions

### Migrate to Shard storage v2

Use Migrate from a deprecated mode in 3.0. The importer writes to a separate destination, verifies the required shards and article state, then switches the startup record. If required source files are missing or unreadable, migration stops and identifies the affected data. Restore the source files and retry.

### Repair Shard v2 storage

Repair is available for writable Shard v2 vaults. It rebuilds shard files from articles already loaded on this device. It cannot recover articles that were never loaded. Before writing, the repair preview identifies readable shards that would contain fewer articles after repair; it cannot compare article counts for missing or unreadable shards. If the preview shows a reduction, cancel and let sync finish or restore the missing data before proceeding. Restore a missing or corrupt shard from a trusted copy before repair. Repair is unavailable while the v2 receiver is in staged recovery or while a deprecated vault is read-only.

### Check storage health

In Shard storage v2, **Settings → Storage → Storage health check** compares the files in the feed storage folder with your feed list. It runs when the tab opens, after Repair or a folder change, and when you select **Check now**. It only lists the folder: it never opens, changes or deletes a shard file. To move orphans to the trash, see [Clean up orphan shards](#clean-up-orphan-shards).

- **Matched:** a feed and its shard file.
- **Missing shards:** a feed with no file. Use Repair to rewrite it from articles loaded on this device.
- **Possible orphan shards:** a file named like a feed ID that no feed in the list uses, for example one left by a removal before 2.7.0. These don't affect loading. Don't delete them while another device is still syncing.
- **Other unrecognized files:** any other JSON file, such as a sync conflict copy or a file of your own.

The check can't tell whether remote sync has finished. It shows **Check unavailable** during staged recovery, after settings fail to load, or when the folder can't be listed. **Copy report** puts the result on the clipboard, including feed names and file paths.

### Clean up orphan shards

When the health check lists **Possible orphan shards**, **Clean up possible orphan shards** moves them to the trash. It asks once for the whole set and shows the file count, total size, destination, how many files were skipped and the list of paths.

- Only possible orphan shards are offered. **Other unrecognized files** are never moved.
- Files modified in the last 7 days are skipped, because their feed may still be syncing in.
- Cleanup is blocked while the feed list is empty. If orphans outnumber matched shards, the confirmation asks whether your feed list looks complete.
- It is unavailable while the check is unavailable, or while a refresh, import, migration or repair is running.
- The check runs again before anything moves, and each file is re-checked just before it moves. A file that has since become matched, or has changed, stays.
- If this folder syncs, the files will also be removed from your other devices.
- If a file can't be moved, the rest still move. The report lists the failures; select **Clean up** again to retry.

**Restore a file.** Files go to the system trash where Obsidian can use it, otherwise to the vault's `.trash` folder, even if Obsidian's **Deleted files** setting is permanent deletion. Move the file back to the feed storage folder from there (on Android, from `.trash` in your file manager), then select **Check now**.

**Old default folder.** If neither the feed storage nor the metadata location uses `.rss-dashboard-data`, a separate **Old default storage folder** row appears when it still holds files. It may be a recovery copy kept after migration. Its button moves only `data.json`, `user-state.json` and shard files with generated names; anything else stays. The `feeds` folder and `.rss-dashboard-data` itself are removed only if they end up empty.

### Export a portable bundle

Export is explicit. In a read-only deprecated vault, it exports the last-saved source state. If source files are unreadable, the bundle identifies the export as incomplete. Older bundles remain importable into a writable v2 vault; the receiving vault keeps its v2 storage destinations.

## Metadata storage

Metadata storage location is independent from the feed storage selector. Shard v2 stores its metadata and `user-state.json` at the configured metadata location. For multi-device use, choose locations that your sync service actually includes; hidden dot-folders are commonly excluded.

Use Storage settings to apply a metadata location change. Keep the current metadata and feed shard folders together in your backup plan. Changing metadata location does not move feed shard files.

## Troubleshooting

- If a v2 receiver says data is incomplete, restore the named files from a trusted source and wait for revalidation. Use Retry validation if the status remains after the files are restored.
- Do not run Repair while staged recovery is active; it cannot recreate the missing source data.
- If a v2 shard is corrupt, restore that shard from a trusted copy before retrying.
- If migration stops on unreadable source data, restore the source and retry, or explicitly export the readable data as an incomplete bundle.
- For persistent problems, record the RSS Dashboard version, the storage mode, the displayed missing or corrupt paths, and the recovery steps you tried.
