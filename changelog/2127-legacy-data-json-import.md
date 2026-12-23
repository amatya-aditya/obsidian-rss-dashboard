---
type: fix
issue: https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2127
---

- **Import legacy data.json** now asks before it replaces your feeds, keeps your vault's own storage mode and folders, and rejects a file that has no feed list. If this import or **Import user preferences** can't save, it says so instead of reporting success and puts your previous data back, or tells you to check your feeds if it couldn't. Both now stop running feed updates first, so they can't undo the import. [GH Issue #2127](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2127)
