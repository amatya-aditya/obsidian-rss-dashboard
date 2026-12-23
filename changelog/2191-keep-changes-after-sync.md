---
type: fix
issue: https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2191
docs: none - the wiki does not describe the article-state journal
---

- With Shard storage v2 on two devices, a device no longer loses its earlier read, star and tag changes when the other device's newer `user-state.json` syncs in. Each device now keeps its own changes for 30 days, up to 2,000, and applies them again if the synced file does not have them. [GH Issue #2191](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2191)
