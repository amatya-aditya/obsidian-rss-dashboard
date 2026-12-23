---
type: fix
issue: https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2158
docs: none - the wiki does not describe the article-state journal
---

- Shard storage v2 no longer loses unsaved article changes in two rare cases: when a sync tool briefly puts an older `user-state.json` back, and when an older plugin version cleans up changes that a newer version recorded. [GH Issue #2158](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2158)
