---
type: fix
issue: https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2158
docs: none - the wiki does not describe the article-state journal
---

- Shard storage v2 keeps more unsaved article changes in two rare cases. When a sync tool briefly puts an older `user-state.json` back, your last change made in the meantime is kept. Cleanup also leaves unsaved changes in place that a newer plugin version recorded and this version cannot read. [GH Issue #2158](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2158)
