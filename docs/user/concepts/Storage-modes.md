---
type: concept
since: 2.3.0
verified: 9bb49ab4
covers:
  - src/services/feed-storage-repository.ts
  - src/services/feed-storage-shard.ts
  - src/services/metadata-location.ts
  - src/services/settings-store.ts
  - src/services/storage-cleanup.ts
  - src/services/storage-defaults.ts
  - src/services/storage-health-check.ts
  - src/services/user-state-copies.ts
  - src/services/user-state-journal.ts
  - src/services/user-state-store.ts
  - src/settings/tabs/storage-settings-sections.ts
---

# Storage modes

RSS Dashboard keeps your feeds, articles and settings in files on your device. This page explains how those files are laid out, what happens to a vault that uses an older layout, and how to recover or clean up storage files.

All the controls below are in **Settings → RSS Dashboard → Storage**.

## The three modes

| Mode                 | How it stores your data                                                                                                                           | In version 3.0 |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| **Shard storage v2** | One file (a "shard") per feed for its articles. Read, starred, saved and tag marks are in one separate file, `user-state.json`. _Added in 2.4.0._ | Works fully    |
| **Shard storage v1** | One file per feed, which holds both the articles and their marks. _Added in 2.3.0._                                                               | Read-only      |
| **Legacy JSON**      | Everything in one large `data.json` file.                                                                                                         | Read-only      |

Version 3.0 writes only Shard storage v2, so **Feed storage mode** is there for information and you cannot change it. If your vault already uses v2, you have nothing to do.

## Where the files are

A v2 vault has two locations, and you need both. A backup of only one is not complete.

| Location                        | What it holds                                                                                                                                                                                                       |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Feed storage folder**         | One shard file per feed                                                                                                                                                                                             |
| **Metadata data.json location** | `data.json`, with your feed list, folders, tags and settings, `user-state.json`, and the `playing-time` folder with your [statistics](../how-to/Queue-podcasts-and-videos.md#see-how-much-you-listened-and-watched) |

Metadata storage is a separate setting from feed storage. Changing one does not move the other.

If you keep metadata in a vault folder, a small `data.json` also stays in the plugin's own folder. It tells the plugin where to find the real one, so do not delete it.

### New installs use the plugin's folder

_Added in 2.7.0._

A new install keeps its files in a `data` folder inside the plugin's own folder: `.obsidian/plugins/rss-dashboard/data`. Two things follow from this:

- **It works on one device only.** Obsidian Sync does not carry that subfolder.
- **Uninstalling the plugin deletes it.** Export a bundle first if you want to keep your data.

To use your feeds on more than one device, move both locations to visible folders in your vault. [Sync across devices](../how-to/Sync-across-devices.md) has the steps, in the order that keeps your data safe.

If you copy your Obsidian config folder to make another profile, or import a bundle from a device with a different config folder name, a location inside `plugins/rss-dashboard` is read as this device's own plugin folder. Any other location stays as you set it.

### Change the feed storage folder

Enter a folder in **Feed storage folder** and select **Apply**. The plugin writes the shards to the new folder and removes the ones it moved from the old folder.

Do this on the device where your articles appear. The plugin can move only articles it has loaded.

> [!WARNING]
> If you see **Change the storage folder here?**, some feeds are not loaded on this device. Cancel, and let sync finish or restore the missing files first. **Change folder anyway** continues without those articles. Their old files stay in the old folder.

### Change the metadata location

Enter a folder in **Metadata data.json location** and select **Apply metadata location**. The plugin writes `data.json` and `user-state.json` to the new folder. If a previous copy is left in another folder, it asks whether to delete it.

If the new folder already has a `data.json`, for example from an earlier install, the plugin asks before it replaces that file, and shows how many feeds each list has. Select **Cancel** to keep both as they are.

If you clear this setting, the plugin asks to move the vault copy of `data.json` to the trash. Your settings then go back to the plugin's folder.

> [!WARNING]
> While this setting is empty, `user-state.json` is kept in `.rss-dashboard-data`. Most sync tools skip that hidden folder, so your read, starred, saved and tag marks do not sync.

## Read-only vaults

_Added in 3.0.0._

A vault that uses Legacy JSON or Shard storage v1 opens as read-only in version 3.0. A banner says so, with two buttons: **Migrate** and **Export**.

You can browse and read articles, and play podcast audio you already downloaded. Nothing you do is saved. While the vault is read-only:

- feeds do not refresh
- you cannot mark articles as read, star them, tag them or save them
- changes to settings are not kept
- automatic backups, podcast downloads and automatic deletions are paused

Some buttons appear to do nothing. This is expected, and it protects your old files.

<!-- screenshot: storage-read-only-banner | The read-only banner on the dashboard, with the Migrate and Export buttons | desktop, dark theme -->

> **Screenshot placeholder:** The read-only banner on the dashboard, with the Migrate and Export buttons.

## One-time migration

_Added in 3.0.0._

**Migrate** copies your data into Shard storage v2. You do it once per vault, and you cannot switch back to an older mode afterwards.

If you sync your vault, wait until all its files have arrived on one device, and migrate on that device only.

1. Select **Migrate** in the banner.
2. In the **Storage is read-only** window, check **New storage folder**. You can type another folder in your vault.
3. Select **Migrate**.
4. Wait for it to finish. The plugin writes the new files, checks them, and only then starts using them.

Your original files are kept. The plugin also keeps an exact copy of the plugin folder's `data.json`, next to it, as `data.json.rss-dashboard-before-v2`. If an earlier copy with different contents already has that name, it is left as it is and the new copy gets a number, such as `data.json.rss-dashboard-before-v2-2`. Migration carries over what was last saved, including read marks, playback positions and settings. It does not include anything you did while the vault was read-only.

### Where the new files go

**New storage folder** starts with a suggestion:

- If your old storage folder is visible, it suggests `RSS Dashboard/Feed storage`, or `RSS Dashboard v2/Feed storage` if your vault already uses the first one.
- If your old storage folder is hidden, it suggests `.rss-dashboard-data-v2`. A button below it offers the visible folder instead.

The folder cannot overlap your current storage or Obsidian's own config folder. The shards go into a `feeds` subfolder. After you migrate, a message names the new folder, and the Storage page shows both locations.

> [!IMPORTANT]
> Most sync tools skip folders whose names start with a dot. If you sync your vault, choose the visible folder before you select **Migrate**. If you already migrated to `.rss-dashboard-data-v2`, change **both** locations to visible folders.

### If migration stops

Migration changes nothing when it cannot read all of your old data. It names the feeds that have a problem.

- **A file is missing or damaged.** Restore it from a backup or another device, then select **Retry**.
- **You cannot restore it.** Select **Export readable data** to save what can still be read. The file is named `rss-dashboard-portable-bundle-incomplete.json`, so you can tell it apart from a full export.
- **The destination "already contains data that is not owned by this migration".** Something else is in the new folder. Move those files elsewhere, then select **Retry**.

## Recovery when files are missing

_Added in 3.0.0._

On a synced device, your settings can arrive before your articles do. If any v2 file is missing or damaged, the plugin becomes read-only on that device and shows **Storage recovery in progress** with a list of what is missing or damaged. The list names feeds, not file paths. It does this so that an incomplete copy never replaces a complete one.

1. Leave Obsidian open and let sync finish. The plugin checks again when files arrive, and starts saving again when they are all there.
2. If the message stays after the files have arrived, select **Retry validation**.
3. If a file never arrives, restore it from a device or backup that you trust. Feed files belong in your **Feed storage folder** and `user-state.json` in your **Metadata data.json location**. Feed file names are codes, not feed titles. If you cannot tell which file you need, copy all the feed files.
4. If only `user-state.json` is the problem and you cannot get it back, use one of the buttons under **Storage recovery in progress**:
   - **Restore older copy** brings back your read, starred, saved and tag marks from a copy that the plugin keeps on this device. The button appears only if there is one.
   - **Start with empty marks** continues without the file. Only the changes that this device recorded in about the last 30 days are kept. Syncing can clear the marks on your other devices too.

A damaged `user-state.json` does not make the plugin read-only if this device has an older copy. The plugin then restores it without asking and shows a message. A crash of your phone or computer can damage the file.

> [!WARNING]
> Do not delete the damaged files or create empty ones in place of missing ones. **Repair/rebuild storage** cannot bring back articles that this device never loaded.

You may see other alerts instead:

| Alert                                        | What to do                                                                                                                                                              |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Your settings were not found in their folder | Wait for sync to finish, then turn the plugin off and on again. Nothing is saved until then.                                                                            |
| Your settings could not be read              | Check the file in your metadata location, or restore it from a backup.                                                                                                  |
| "This device has no feed data"               | Your other device keeps its data in the plugin's folder, which does not sync. Move its storage as described in [Sync across devices](../how-to/Sync-across-devices.md). |

## Check storage health

_Added in 3.0.0._

**Storage health check** compares the files in your feed storage folder with your feed list. It runs when you open the Storage page, after a repair or folder change, and when you select **Check now**. It only looks at file names, and never opens, changes or deletes a file.

| Result                       | Meaning                                                                                                                   |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| **Matched**                  | A feed and its file.                                                                                                      |
| **Missing shards**           | A feed with no file. If its articles still appear on this device, repair can write the file again. Otherwise, restore it. |
| **Possible orphan shards**   | A file that looks like a shard but belongs to no feed in your list. It does no harm.                                      |
| **Other unrecognized files** | Any other JSON file, such as a sync conflict copy or a file of your own.                                                  |

The check cannot tell whether sync has finished, so a file listed as missing or as an orphan may only be late. **Copy report** copies the result, including your feed names and file paths. Read it before you share it.

If you see **Check unavailable**, the reason is next to it. The check does not run during recovery, or when your settings or folder cannot be read.

## Repair storage

**Repair/rebuild storage** writes the shard files again from the articles loaded on this device. Use it when a file is missing but you can still see the feed's articles.

A preview opens first. It lists feeds whose files would end up with fewer articles, and the button then reads **Repair anyway**.

> [!WARNING]
> If the preview says that files will lose articles, cancel. Let sync finish or restore the files first. The preview cannot compare files that are missing or damaged, so restore a damaged file from a good copy before you repair.

Repair is not available in a read-only vault or during recovery.

## Clean up leftover files

_Added in 3.0.0._

### Orphan shards

When the health check finds possible orphan shards, a **Clean up possible orphan shards** row appears.

1. Make sure sync has finished on all your devices.
2. Select **Clean up…**.
3. Check the list of files, the total size and where they will go.
4. Select **Move to trash**.

The plugin takes several precautions:

- It skips files changed in the last 7 days, because their feed may still be on its way.
- It never moves **Other unrecognized files**.
- It checks each file again just before it moves it.
- It does not run while your feed list is empty, during a refresh, import, migration or repair, or in a read-only vault.
- It warns you when there are more orphans than matched files. If so, check that your feed list is complete before you go on.

> [!WARNING]
> If the folder syncs, the files are also removed from your other devices.

If some files cannot be moved, the rest still are. The report lists the ones that failed, and you can select **Clean up…** again to retry.

### The old default folder

An **Old default storage folder** row appears when `.rss-dashboard-data` still has files in it and neither of your locations uses it. The files may be the originals kept after a migration, so keep them until you are sure that the new storage works.

**Clean up…** moves only `data.json`, `user-state.json` and shard files, and skips any that changed in the last 7 days. Anything else stays, and the folder is removed only if it ends up empty.

### Put a file back

Files go to your system trash, or to the `.trash` folder in your vault if the system trash is not available. This is true even if Obsidian is set to delete files permanently.

1. Find the file in the trash. On Android, look in the vault's `.trash` folder with a file manager.
2. Move it back to your feed storage folder. Files from the old default folder go back to where they were.
3. Select **Check now**.

## Bundles

A bundle is one file that you can use as a backup or to move to another vault. Export and import are under **Settings → RSS Dashboard → Import/Export**. [Back up and restore](../how-to/Back-up-and-restore.md) has the steps, the other kinds of export, and the automatic backups.

| Bundle                   | What it holds                                                     | What importing it does                                     |
| ------------------------ | ----------------------------------------------------------------- | ---------------------------------------------------------- |
| **Portable data bundle** | Feeds, folders, tags, articles, their marks, and your settings    | Replaces all of these                                      |
| **Feed bundle**          | Feeds, folders, tags, articles and their marks. _Added in 2.7.0._ | Replaces these, and keeps your settings                    |
| **Settings bundle**      | Your preferences only. _Added in 2.7.0._                          | Replaces the preferences it contains, and keeps your feeds |

> [!WARNING]
> Importing a portable or feed bundle replaces your current feeds. It does not add to them. The confirmation lets you export a backup first.

Export works in a read-only vault, and saves what was last stored. Import does not. A bundle from an older storage mode can be imported into a v2 vault, which stays in v2 and keeps its own locations.

A portable or settings bundle from another v2 vault also brings that vault's storage locations with it. If the metadata location in the file already has another `data.json`, the confirmation says so and shows how many feeds it lists, because the import replaces it. After you import one, check **Feed storage folder** and **Metadata data.json location**.

To add feeds without replacing the ones you have, use [an OPML file](../how-to/Move-from-any-reader-with-OPML.md) instead.

## Get help

If a problem does not go away, [report it](../help/Report-a-bug.md) with your RSS Dashboard version, the storage mode, the files named in the message, and what you have tried.

## Related pages

- [Back up and restore](../how-to/Back-up-and-restore.md)
- [Sync across devices](../how-to/Sync-across-devices.md)
- [How retention works](How-retention-works.md)
- [Troubleshooting and FAQ](../help/Troubleshooting-and-FAQ.md)
- [Report a bug](../help/Report-a-bug.md)
