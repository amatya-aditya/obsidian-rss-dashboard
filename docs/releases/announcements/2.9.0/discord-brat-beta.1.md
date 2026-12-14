# RSS Dashboard 2.9.0 beta.1 — RSS Dashboard Discord

Hey @everyone, Happy Monday!! **RSS Dashboard 2.9.0-beta.1** is ready for testing through BRAT. It adds podcast
downloads and offline listening, better title search across pages, and regular expressions in Dashboard and Sidebar search.

**What's new**

- **Download podcast episodes directly into your vault**. Use Save content → Download podcast audio in the Reader or Download on an episode row.

  ![Podcast reader with the Save content menu open on Download podcast audio](../../../../assets/2.9/2.9_podcast_downloads.jpg)

- **Keep listening as the source changes**. When a download finishes during playback, the player can move to the local copy while preserving position and play or pause state.
- **Clear old downloads on your terms**. Turn on Automatically delete downloads to set how long the device keeps episodes it downloaded. Keep exempts an episode from automatic cleanup.

  ![Settings → Media → Podcast downloads showing automatic deletion and the downloaded podcasts list](../../../../assets/2.9/2.9_podcast_downloads_settings.jpg)

- **Find titles across pages**. In the Dashboard Menu, choose This page or All articles, then submit with Search or Enter. Search accepts plain text or slash-delimited expressions such as `/climate|energy/i`. Sidebar search finds feeds, folders, and tags and accepts queries such as `tag:/^science$/i`. Explain search reports the query, scope, and match count.
- **More control over your feeds and notes**. Set a feed refresh timeout globally or per feed, remove multiple tags from selected articles, and opt in to including article references and credits when saving fetched content. Saving a separate copy from the Dashboard preserves the original note.

The checklist lives in the testing issue. Reply there with what you tested and your build details;
if something fails, open a separate issue and link it back to the checklist.

- [2.9.0 beta testing checklist](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1981)
- [Beta release and install steps](https://github.com/amatya-aditya/obsidian-rss-dashboard/releases/tag/2.9.0-beta.1)
- [Release tracker](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1931)

Thanks for testing and happy reading!
