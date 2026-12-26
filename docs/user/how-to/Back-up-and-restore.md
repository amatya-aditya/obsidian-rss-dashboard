---
type: how-to
since: 2.2.0
verified: 9bb49ab4
covers:
  - src/services/auto-backup-coordinator.ts
  - src/services/backup-service.ts
  - src/services/full-backup-scheduler.ts
  - src/services/import-export-service.ts
  - src/services/settings-import-applier.ts
  - src/services/storage-bundle-parsers.ts
  - src/services/storage-defaults.ts
  - src/settings/import-export-search-definitions.ts
  - src/settings/tabs/import-export-settings-sections.ts
  - src/utils/auto-backup-settings.ts
---

# Back up and restore

Keep a copy of your feeds, articles and settings, and put it back when something goes wrong. Export a portable data bundle now and then. The automatic backups help too, but they are in the same vault, so they do not protect you when the vault is lost.

## Export a backup

1. Go to **Settings → RSS Dashboard → Import/Export**.
2. Keep **File type** on **Portable data bundle**, and select **Export portable data bundle**.
3. Keep the file outside your vault, so that losing the vault does not lose the backup.

On an iPhone or iPad, the share menu opens so that you can choose where the file goes. If the device has no share menu for files, as on Android, the file is saved in your vault, in the folder that Obsidian uses for attachments, and a message shows its path. Move it out of the vault with a file manager app. The copy button beside the export button puts the same content on the clipboard.

You can export from a [read-only vault](../concepts/Storage-modes.md#read-only-vaults) too. The bundle then holds what was last saved. While files are still arriving through sync, the export buttons on this page of the settings are off.

## Choose what to export

_Changed in 3.0.0._ Choose the kind of file in **File type**. The import, export and copy buttons below it then act on that file.

| **File type**                         | File                                  | What it holds                                                                             |
| ------------------------------------- | ------------------------------------- | ----------------------------------------------------------------------------------------- |
| **Portable data bundle**              | `rss-dashboard-portable-bundle.json`  | Everything in the next two rows                                                           |
| **Feed bundle**                       | `rss-dashboard-feed-bundle.json`      | Feeds, folders, tags, articles, and article marks such as read, starred and saved         |
| **App preferences** (settings bundle) | `rss-dashboard-settings-bundle.json`  | Your preferences, including storage locations. No feeds, folders, tags or articles        |
| **User preferences file**             | `rss-dashboard-user-preferences.json` | The same preferences, in an older format                                                  |
| **Feed list (OPML)**                  | `feeds.opml`                          | Feed names, feed addresses and folders. No articles, tags, marks or feed options          |
| **Legacy data.json**                  | `data.json`                           | Everything in one file, in an older format. For a backup, use the portable bundle instead |

The three bundles are also under **Settings → RSS Dashboard → Storage → Storage actions**.

### What no export holds

For a full backup, also copy these:

- **Notes you saved.** They are ordinary notes in your vault, in `RSS articles` unless you chose another folder.
- **Downloaded podcast audio**, in `RSS Dashboard/Saved podcasts` unless you chose another folder.
- **Your FreshRSS username and API password.** Bundles, the preferences file and `data.json` hold only the server address and the name of the secret. On a new device, [create the secret again](Connect-to-FreshRSS.md).

A copy of your whole vault, with its hidden folders, includes the notes, the audio and the plugin's own files. If you copy only the plugin's files, you need [both storage locations](../concepts/Storage-modes.md#where-the-files-are).

## Know what automatic backups do

_Changed in 3.0.0._ The plugin can keep two backup files in a folder of your vault. Both are off until you turn them on under **Settings → RSS Dashboard → Import/Export → Automatic backups**.

| Setting                | File                                 | What it holds                                         | When it is written                                                      |
| ---------------------- | ------------------------------------ | ----------------------------------------------------- | ----------------------------------------------------------------------- |
| **Back up feed list**  | `feeds.opml.backup`                  | The same as an OPML export                            | When the plugin starts, and again when it closes, if your feeds changed |
| **Back up everything** | `rss-dashboard-portable-bundle.json` | The same as a portable data bundle, with all articles | Once a day, shortly after the plugin starts or after your first change  |

The files are in `rss-dashboard-backups`, unless you enter another **Backup folder**. The folder is in your vault and not in the plugin's folder, so it stays when you uninstall the plugin. File explorer in Obsidian may not list the files, but a file manager does.

The full backup can be large, because it holds every article. If you sync the folder, each new backup is uploaded again. Devices that share the folder share the one daily backup. Obsidian Sync carries these files only when it is set to sync other file types, and only up to the file size limit of your plan. A larger backup stays on the device that made it, and each device then makes its own.

No backup is written:

- while the vault is read-only, because it uses an older storage mode or because files are still arriving through sync
- while the plugin has no feeds, so that an empty dashboard never replaces your backup
- for the full backup, while the articles of a feed or the article marks could not be read

A backup that fails does not replace the last one. If the device stops while a backup is being replaced, the next backup finishes the work. Until then, a complete copy is in the same folder, in a hidden file whose name starts with a dot and ends in `.ready`.

> [!WARNING]
> There is only one copy of each file. If you lose feeds or articles, copy the backup files to another folder before you do anything else, because the next backup replaces them.

### If you used automatic backups before 3.0

- **Back up feeds** is now **Back up feed list**, and stays on if it was on. Its file moves to the backup folder.
- **Back up data.json** is now **Back up everything**, and is on only if you had turned it on.
- **Back up user preferences** is gone. The full backup holds your preferences.
- The old backup files stay where they are. Delete them when you no longer need them.

## Restore from an export

1. Go to **Settings → RSS Dashboard → Import/Export**. Import is off in a read-only vault.
2. In **File type**, choose the kind of file you have. Then select the import button, for example **Import portable data bundle**, and choose the file.
3. For a bundle, a preferences file or a legacy `data.json`, a window compares your current data with the file. If you may need your current data, select **Export backup first**.
4. Select **Replace** or **Overwrite**. **Cancel** changes nothing.
5. After a portable bundle, a settings bundle or a preferences file, open **Settings → RSS Dashboard → Storage** and check both storage locations. These files can bring the locations of the vault they came from.

If you sync your vault, read [Sync across devices](Sync-across-devices.md) before you restore. Restore on one device only.

### Know what an import replaces

| Import                                                    | Feeds, folders, tags and articles                                                       | Preferences                                                         |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| **Import portable data bundle**                           | Replaced                                                                                | Replaced by those in the file                                       |
| **Import feed bundle**                                    | Replaced                                                                                | Kept                                                                |
| **Import settings bundle**                                | Kept                                                                                    | Replaced by those in the file. Others stay as they are              |
| **Import user preferences**                               | Kept, unless an older file also holds feeds, folders or tags. Those are then replaced   | Replaced by those in the file. Others stay as they are              |
| **Import OPML/XML** with **Update** (default)             | New feeds are added. Nothing is removed                                                 | Kept                                                                |
| **Import OPML/XML** with **Replace**                      | All feeds and folders are replaced, and their articles are removed. Your tag list stays | Kept                                                                |
| [**Import starred articles**](Import-starred-articles.md) | Articles, feeds and tags are added. Nothing is removed                                  | Kept                                                                |
| **Import legacy data.json**                               | Replaced                                                                                | Replaced by those in the file. Your storage mode and locations stay |

No import turns on [two-way sync with FreshRSS](Connect-to-FreshRSS.md#sync-read-and-starred-articles). If it is already on in this vault, it stays on.

_Changed in 3.0.0._ If a refresh is running when you confirm the import of a portable data bundle, a feed bundle, a preferences file or a legacy `data.json`, the refresh stops first. Refresh again after the import.

> [!WARNING]
> An import that replaces your feeds does not combine them with the ones you have, and you cannot undo it.

## Restore from an automatic backup

First copy the backup files to another folder, as described above.

- **Everything:** select **Import portable data bundle** and choose `rss-dashboard-portable-bundle.json`. It replaces your feeds, articles and preferences, as described in [Restore from an export](#restore-from-an-export).
- **Only lost feeds:** in **File type**, choose **Feed list (OPML)**. Select **Import OPML/XML**, choose `feeds.opml.backup`, and keep **Update**. The missing feeds come back in their folders, without their old articles, tags and options.

## Related pages

- [Storage modes](../concepts/Storage-modes.md)
- [Sync across devices](Sync-across-devices.md)
- [Move from any reader with OPML](Move-from-any-reader-with-OPML.md)
- [Troubleshooting and FAQ](../help/Troubleshooting-and-FAQ.md)
