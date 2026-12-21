# Syncing Across Devices

RSS Dashboard supports Obsidian Sync and some other third-party sync solutions, but requires
a specific setup order on new devices to prevent feed data from being overwritten.

## Before You Begin: Folder Naming Requirements

For sync to work reliably across devices, two naming rules must be followed in General
Settings → Storage → Storage Mode **as well as** Metadata storage → Metadata data.json location:

- **No dot prefix on folder names.** Folders beginning with `.` are hidden by the
  operating system and ignored by most sync tools. For example, use `rss-dashboard-data`
  not `.rss-dashboard-data`.
- **Folder names must match exactly across all devices.** Your shard storage location
  and your data folder must use identical names on every device you sync to.

## New Installs Keep Data in the Plugin's Own Folder

A new install stores its feed files and metadata in a `data` folder inside the plugin's own
folder (`.obsidian/plugins/rss-dashboard/data`), so uninstalling the plugin removes them too.
This storage is single-device: it stays on this device and does not sync. Obsidian Sync carries
only a plugin folder's top-level `manifest.json`, `main.js`, `styles.css` and `data.json`,
never a subfolder.

A second device that syncs only that pointer shows an alert that it has no feed data, and
nothing is saved there until you move storage.

To sync, move to a visible vault folder on your existing device, in Settings → RSS Dashboard
→ Storage:

1. Set **Feed storage folder** to a folder without a leading `.`, such as `rss-dashboard-data/feeds`, and apply it.
2. Set **Metadata data.json location** to a folder without a leading `.`, such as `rss-dashboard-data`, and apply it.

If you copy a config folder to make another profile (for example `.obsidian` to
`.obsidian-mobile`), or import a bundle made on a device with a different config folder
name, a path that starts with that config folder and then `plugins/rss-dashboard` is read as
this device's own plugin folder. Any other folder is left as you set it.

Then follow the steps below to set up your other devices.

## How to Set Up a New Device

Let's assume your desktop PC is your **existing device** and your phone or tablet is
your **new device**.

1. If you already have RSS Dashboard installed on your **new device** (phone/tablet), disable it there before beginning these steps: (Obsidian settings → Community Plugins → RSS Dashboard → Toggle 'Off').
2. If you do not yet have the plugin installed on your **new device**, you can install it, or let Obsidian Sync deliver it by turning on plugin sync in step 6, but **do not enable it yet**.

> ⚠️ **Important:** Enabling the plugin before Obsidian Sync finishes its initial pull
> will cause it to write empty defaults to disk. Sync will treat this empty file as the
> authoritative state and propagate it to all your devices, wiping your feeds.

> ⚠️ **Important:** Sync will only work on legacy mode if your data.json file is below 5mb. It is highly recommended to use Shard Storage v2 since it is currently the most robust version for data storage.

3. On your **existing device** (PC): Set up RSS Dashboard with all the feeds, folders, and tags you want to sync.
4. On your **existing device** (PC): Confirm your storage folder names follow the requirements above (Settings → RSS Dashboard → Storage, **as well as** Storage → Metadata storage → Metadata data.json location).
5. On your **existing device** (PC): Open Obsidian Settings → Core Plugins → Sync → Activity Log and wait until it shows today's date and time with the text "Fully synced".

6. On your **new device** (phone/tablet): Open Obsidian Settings → Sync and turn on both of these. A vault created from your remote has them off:
   1. **Installed community plugins**. Accept the plugin-sync consent that appears. Without it the plugin's code and its bootstrap `data.json` never arrive.
   2. **Sync all other types**. Without it, `data.json`, `user-state.json` and the shard files never arrive.
7. On your **new device** (phone/tablet): Check the same Sync Activity Log and wait until it shows today's date and time with the text "Fully synced". Close the sync window.

> ⚠️ **Important:** "Fully synced" does not prove your data files have arrived. Obsidian Sync can report it while files are still in transit (delivery can take a few minutes), and it reports it even when the two settings in step 6 are off. Keep the plugin disabled until your storage folder, with its shard files, and your metadata folder, with `data.json` and `user-state.json`, are visible in the vault's file explorer.

8. On your **new device** (phone/tablet): Enable the RSS Dashboard plugin. Your data should now be synced.

> ⚠️ **Important:** If feeds do not appear after enabling, disable the plugin, wait two minutes, and re-enable it. If the issue persists, see [Troubleshooting](./troubleshooting.md) or open an issue.

9. On your **new device** (phone/tablet): Verify that the storage folder paths match your **existing device**'s (PC) folder structure exactly. These settings sync automatically, but a mismatch here will cause future sync issues.

If you've already hit this issue, disable the plugin on the affected device, wait for
"Fully synced", then re-enable it.

## Why This Happens

Obsidian Sync has no public API to signal when a sync is in progress. On a clean install,
if the plugin loads before your data has arrived from the server, it falls back to empty
defaults and immediately writes them to disk — giving Sync a newer timestamp to treat as
authoritative.

A new device can also load the plugin before the data exists at all. Obsidian Sync does not
sync community plugins or non-note files on a new vault until you turn on **Installed community
plugins** and **Sync all other types**, and its status still reads "Fully synced" without them.

## Ongoing Sync Reliability

To ensure minor changes (feed reorders, tag edits, folder renames) are always detected
by Obsidian Sync, the plugin appends a variable-length sync nonce to every write. This
guarantees the file size changes on each save, which Obsidian Sync uses alongside
modification time to detect changes.

## Related Guides

- **[Troubleshooting](./troubleshooting.md)** — Common sync-related issues and fixes.
- **[Storage & Vault Shards Guide](./storage-vault-shards-guide.md)** — Storage modes and migration.
