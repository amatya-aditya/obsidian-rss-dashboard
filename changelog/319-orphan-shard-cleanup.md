---
type: feature
issue: https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/319
---

- **Settings → Storage** can now move possible orphan shard files to the trash. After one confirmation showing the file count, size and paths, it moves only possible orphans (never other unrecognized files), skips files modified in the last 7 days, and always uses a trash folder even if Obsidian is set to delete permanently. It re-checks each file before moving it, is blocked while the feed list is empty, and reports any file it could not move. A separate row offers the old `.rss-dashboard-data` folder as a possible recovery copy when no storage setting uses it. [GH Issue #319](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/319)
