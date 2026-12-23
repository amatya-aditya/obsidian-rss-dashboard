---
type: fix
issue: https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2120
---

- Automatic refresh no longer restarts its timer continuously while feed storage is read-only. It checks again every 30 seconds and refreshes once storage is writable. [GH Issue #2120](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2120)
