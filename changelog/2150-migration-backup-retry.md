---
type: fix
issue: https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2150
docs: Storage-modes
---

- Migration to Shard storage v2 no longer fails on every retry when an older, different `data.json.rss-dashboard-before-v2` backup is already in the plugin folder. The older backup is kept and the current copy is saved under the next free name, such as `data.json.rss-dashboard-before-v2-2`. [GH Issue #2150](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2150)
