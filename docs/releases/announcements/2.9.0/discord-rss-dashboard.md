# RSS Dashboard 2.9.0 — RSS Dashboard Discord

Post the two messages one after the other. Each fits Discord's limit of 2,000 characters.

## Message 1

Hey all! **RSS Dashboard 2.9.0** is now available. It brings podcast downloads and broader search to the dashboard, along with fixes for synced vaults and Android.

### 🎧 Take podcast episodes offline

Use **Save content → Download podcast audio** in the Reader or **Download** on an episode row. If you're already listening, the player can switch to the file where you left off. Manage downloads and automatic cleanup in **Settings → Media → Podcast downloads**. Audio may not sync to every device due to Sync's file size limitations.

### 🔎 Find articles across pages

Open the Dashboard **Menu**, set the search scope to **All articles**, and find titles across every page of your current filtered view. Sidebar search can find feeds, folders, and tags. Both search fields accept regular expressions, and **Explain search** shows the query, scope, and number of matches.

### Also in this release

- When you use two devices, syncing one no longer overwrites the read, star and tag changes you made on the other.
- Fixed two Android bugs that left a black screen: one when playing YouTube videos, one when exporting feeds.
- Set feed refresh timeouts globally or per feed.
- Select many articles and remove a tag from all of them at once, instead of one by one.
- Save a copy with a custom template from the Dashboard and keep the original note.
- Keep your place in the article list through a refresh.

Available through Obsidian Community Plugins and GitHub. Requires Obsidian **1.8.7 or later**.

- [Release notes](https://github.com/amatya-aditya/obsidian-rss-dashboard/releases/tag/2.9.0)
- [Report an issue](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues)

Thanks to everyone who tested the betas. Tell us how offline listening and search are working for you. Happy reading and listening!

## Message 2

**Known issues in 2.9.0**

Fixes are planned for 2.9.1 by January 12, and its beta comes soon. Several of these are in 2.8.1 too. Please export a data bundle before you update.

**Can lose or replace data**

- **Apply metadata location** replaces a `data.json` that is already in the folder, without asking. Importing a backup can do the same. Copy that file first.
- Importing a backup during a refresh can bring the old articles and marks back. Wait for the refresh to finish, or import again.
- A crash right after a save can lose older read, star and tag marks. Keep a recent data bundle.
- With Obsidian Sync Standard and more than about 40,000 marked articles, other devices can lose their marks. Keep a copy of `user-state.json`.

**Synced vaults**

- Refreshing, adding, editing or deleting feeds while another device is still syncing can undo changes or marks. Let each device finish syncing first.
- Close and reopen the **Edit feed** window before saving if changes synced in while it was open.
- A mark can reach the other device late, sometimes with a "Failed to save" message. Mark another article to send it.

**Phones**

- Twitch is black on iPhone and iPad. Tap **Watch on Twitch**.
- The OPML import dialog is cut off in portrait. Turn the phone to landscape.

Details and ticket links: <https://github.com/amatya-aditya/obsidian-rss-dashboard/releases/tag/2.9.0>
