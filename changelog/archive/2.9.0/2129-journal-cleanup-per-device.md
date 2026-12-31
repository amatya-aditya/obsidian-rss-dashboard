---
type: fix
issue: https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2129
---

- Read, starred, saved, and tag changes and playback positions that one device has not saved yet are no longer removed by another device's cleanup when a tool such as Syncthing or Git syncs the whole plugin folder, also when they arrive while that other device is open. Keeping data in the plugin folder is still meant for one device. [GH Issue #2129](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2129)
