---
type: how-to
since: 2.4.0
verified: 9bb49ab4
covers:
  - src/components/plugin-folder-data-missing-banner.ts
  - src/components/staged-storage-recovery-status.ts
  - src/services/feed-storage-repository.ts
  - src/services/feed-storage-shard.ts
  - src/services/metadata-location.ts
  - src/services/settings-group-merge.ts
  - src/services/settings-store.ts
  - src/services/storage-defaults.ts
  - src/services/user-state-journal.ts
  - src/services/user-state-store.ts
  - src/utils/sync-file-size.ts
---

# Sync across devices

Use the same feeds, articles and read marks on your computer, phone and tablet. These steps are for Obsidian Sync. Other tools that sync your whole vault can work too, if you follow the same order.

> [!WARNING]
> The order matters. **Do not turn on RSS Dashboard on a new device until your data has arrived there.** Turned on too early, it finds no settings and starts with an empty feed list. The first change you make is then saved, and sync can send that empty list to your other devices and replace your real one.

In these steps, your **existing device** is the one that has your feeds. Your **new device** is the one you are adding.

## Before you start

On your existing device:

- **Export a backup.** Go to **Settings → RSS Dashboard → Import/Export** and export a portable data bundle. Keep it outside the vault. See [Back up and restore](Back-up-and-restore.md).
- **Check for a read-only banner.** If you see one, the vault uses an older storage mode. Let sync finish, then migrate on this device only. See [Storage modes](../concepts/Storage-modes.md).

## Step 1: Keep the plugin off on the new device

1. If RSS Dashboard is already installed on your new device, open Obsidian's **Settings → Community plugins** and turn it off.
2. If it is not installed, you can install it now or let Obsidian Sync deliver it in step 3. **Do not turn it on yet.**

## Step 2: Move storage to visible folders on the existing device

A new install keeps its data in the plugin's own folder. That storage works on one device only and does not sync, so both locations must be ordinary folders in your vault.

- **Do not start a folder name with a dot.** Most sync tools skip these folders. Use `rss-dashboard-data`, not `.rss-dashboard-data`.
- **Use the same names on every device.** They must match exactly.

1. Set up the feeds, folders and tags that you want to sync, and check that your articles appear.
2. Open **Settings → RSS Dashboard → Storage**.
3. Set **Feed storage folder** to a visible folder, such as `rss-dashboard-data/feeds`, and select **Apply**.
4. Set **Metadata data.json location** to a visible folder, such as `rss-dashboard-data`, and select **Apply metadata location**.
5. Check both names again. If either starts with a dot, change it.
6. In Obsidian's settings, open the Sync activity log. Wait until it shows today's date and time with "Fully synced".

<!-- screenshot: storage-visible-folders | The Storage settings page with both locations set to visible folders | desktop, dark theme -->

> **Screenshot placeholder:** The Storage settings page with both locations set to visible folders.

## Step 3: Let everything arrive on the new device

1. In Obsidian's settings, open **Sync** and turn on both of these. They are off in a vault you have just connected.
   - **Installed community plugins.** Accept the message about syncing plugins. Without this, the plugin and the small file that tells it where your data is never arrive.
   - **Sync all other types.** Without this, your feed list, read marks and articles never arrive.
2. Open the Sync activity log and wait until it shows today's date and time with "Fully synced".
3. In Obsidian's settings, open **Files and links** and turn on **Detect all file extensions**. Without this, the file explorer hides these files.
4. In the vault's file explorer, check that these files are there:
   - your metadata folder, with `data.json` and `user-state.json`
   - your feed storage folder, with its feed files

> [!WARNING]
> "Fully synced" does not prove that your files have arrived. It can appear while files are still on their way, which can take a few minutes. It also appears when the two settings above are off. Keep the plugin off until you can see the files.

## Step 4: Turn on the plugin

1. On your new device, open **Settings → Community plugins** and turn on RSS Dashboard.
2. Check that your feeds appear.
3. Open **Settings → RSS Dashboard → Storage** and check that both locations match your existing device exactly. They sync by themselves, but a difference here causes problems later.

If the plugin says that it is read-only because files are still arriving, leave Obsidian open. It starts saving again when the rest is there.

## If one feed stops syncing

_Added in 3.0.0._

Obsidian Sync Standard does not sync files over 5 MB. Each feed has its own file in your feed storage folder, and a feed with many or long articles, such as a podcast with a long history, can pass that limit. The feed then stops syncing. Sync still shows "Fully synced", but its activity log says "File too large to sync". A new device may also stay read-only, because it waits for the missing file.

The plugin shows a message when a feed's file grows over 5 MB. The feed also gets a warning triangle in the sidebar. To read the reason, hover over the feed, or open its menu and select **Refresh details**.

You can ignore the warning if your sync service allows larger files. Otherwise, make the file smaller: right-click the feed, select **Edit feed**, open **Feed options** and lower **Max items limit**.

> [!WARNING]
> **Save** removes the oldest articles above the new limit immediately. Protected articles, such as starred and saved ones, stay and do not count toward the limit, so a feed with many of them can stay too large. See [How retention works](../concepts/How-retention-works.md).

## If your marks stop syncing

_Added in 3.0.0._

Your read, starred, saved and tag marks for all feeds are in one file, `user-state.json`. If this file grows over 5 MB, Obsidian Sync Standard skips it, and new marks may not reach your other devices. The plugin shows a message once each time you start Obsidian. Each device keeps the marks it already has.

You can ignore the message if your sync service allows larger files. Otherwise, remove feeds that you no longer need.

## If your feeds do not appear

> [!WARNING]
> Do not add feeds, change settings or import a bundle on the new device. Any of these can save the empty list and send it to your other devices.

1. Turn the plugin off on the new device.
2. Check the two Sync settings and the files in step 3, and wait for "Fully synced".
3. Wait two more minutes, then turn the plugin on again.

If the new device says "This device has no feed data", your existing device still keeps its data in the plugin's own folder. Do step 2 there, and let it sync.

If feeds have also disappeared from your existing device, turn the plugin off on **every** device before you do anything else. If you moved storage to vault folders, your feed files are probably still there. Then:

1. On your existing device only, turn the plugin on.
2. Import the bundle you exported, under **Settings → RSS Dashboard → Import/Export**.
3. Check both storage locations again, as in step 2. The bundle can bring back older ones.
4. When your feeds are back and sync has finished, continue from step 3.

## Why the order matters

Obsidian Sync has no way to tell a plugin that it is still working. If the plugin starts before your data arrives, it cannot tell a new vault from one that is still syncing.

Version 3.0 is more careful than earlier versions. It does not save the empty list just because it started, and it becomes read-only when only some of your files are there. It cannot protect you when nothing has arrived and you make a change, so keep to the order above.

## Use the plugin on several devices

- **Changes on two devices are combined.** _Added in 2.8.0._ If you edit different feeds, folders or settings on two open devices, both edits are kept. If you edit the same one on both, only one edit is kept. Usually it is the edit that arrives by sync, and a notice tells you.
- **Read marks, stars and tags are combined too.** Each device remembers its own changes for 30 days, up to 2,000 of them. If a synced file does not have them, the device adds them again.
- **A feed that you delete is deleted on all devices.** _Added in 3.0.0._ This also applies when another device renamed the feed or starred its articles while it was offline: the feed, its new name and those stars go too. You can add the feed again at any time, or restore it from a backup.
- **Install version 3.0 on all your devices.** An earlier version does not know which feeds and folders were deleted, so it can bring them back. A device that was offline for more than a year can do this too.
- **A folder that you delete is deleted on all devices.** _Added in 3.0.0._ This also applies when another device just added the folder, and a folder that you rename or move leaves no copy at its old place. If another device put a feed in the folder while it was offline, the feed is kept: a feed that was moved goes back to its earlier folder, and a new feed goes to the top level. You can make a folder with the same name again at any time.
- **Let sync finish before you switch.** Changes to feeds, folders and settings that arrive while Obsidian is closed are not combined in this way.
- **Every save counts as a change.** The plugin gives the settings file a slightly different size each time it saves that file, so that Obsidian Sync notices small edits such as a renamed folder.
- **Wait before you clean up.** Files that you move to the trash in a synced folder are removed from your other devices too.

## Related pages

- [Storage modes](../concepts/Storage-modes.md)
- [Back up and restore](Back-up-and-restore.md)
- [Troubleshooting and FAQ](../help/Troubleshooting-and-FAQ.md)
- [Install](../get-started/Install.md)
- [Report a bug](../help/Report-a-bug.md)
