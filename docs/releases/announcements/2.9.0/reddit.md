# RSS Dashboard 2.9.0 — Reddit

**Suggested title** — RSS Dashboard 2.9.0 adds offline podcasts and article search across pages in Obsidian

Hi Reddit! **RSS Dashboard 2.9.0** is out. RSS Dashboard is a free, open-source reader for feeds and podcasts inside Obsidian.

### 🎧 Download an episode before you go offline

Before 2.9, RSS Dashboard streamed podcast episodes from their publishers. Now you can download an episode to a folder in your vault and take it with you. In the Reader, select **Save content → Download podcast audio**, or use **Download** on an episode row. If it finishes while you're listening, playback can switch to the saved file and keep your place.

Under **Settings → Media → Podcast downloads**, you can delete individual episodes or a selection, with **Undo** for pending deletions. You can also turn on automatic cleanup for older downloads made on the device and use **Keep** for episodes you want to save. Audio is stored in your vault and may not sync to every device.

### 🔎 Find the article on page 5

Open the Dashboard search and choose **All articles** to find titles across every page of your current filtered view. Sidebar search can find feeds, folders, and tags from one field. Both accept regular expressions, such as `/climate|energy/i` in article search. **Explain search** shows how it interpreted your query and how many results it found.

### More in 2.9

- Choose a feed refresh timeout globally or override it per feed.
- Preview OPML imports with a keyboard and get clearer import status from screen readers.
- Remove a tag from selected articles in one step or mark items matched by an exclusion rule as read.
- Include article references and credits in fetched saves when enabled in the template.
- Keep your place in the article list through a refresh and save a separate copy of a note from the Dashboard.
- Android fixes: YouTube videos and feed exports no longer end in a black screen.
- Sync two devices without one overwriting the read, star and tag changes you made on the other.

### Known issues

Fixes for these are planned for 2.9.1 by January 12, and its beta comes soon. Several of them are in 2.8.1 too. Export a data bundle before you update.

- **Metadata folder:** choosing a folder that already has a `data.json` replaces that file without asking, and importing a backup can do the same. Copy the file first.
- **Backup import:** wait until a running refresh has finished. Otherwise the old articles and marks can come back.
- **Crash right after a save:** older read, star and tag marks can be lost. Keep a recent data bundle.
- **Very large collections with Obsidian Sync Standard:** above about 40,000 marked articles, other devices can lose their marks. Keep a copy of `user-state.json`.
- **Synced vaults:** refreshing or changing feeds while another device is still syncing can undo changes or marks. Let each device finish syncing first.
- **iPhone and iPad:** Twitch videos show a black player. Tap **Watch on Twitch**.
- **Phones in portrait:** the OPML import dialog is cut off. Turn the phone to landscape.

The release notes list every known issue with its ticket.

Find RSS Dashboard in Obsidian Community Plugins. It requires Obsidian **1.8.7 or later**.

- [Full release notes](https://github.com/amatya-aditya/obsidian-rss-dashboard/blob/master/docs/releases/2.9.0.md)
- [GitHub release](https://github.com/amatya-aditya/obsidian-rss-dashboard/releases/tag/2.9.0)
- [Project on GitHub](https://github.com/amatya-aditya/obsidian-rss-dashboard)

RSS Dashboard is free, open source, and ad-free. Feedback and bug reports are welcome. Happy reading and listening!
