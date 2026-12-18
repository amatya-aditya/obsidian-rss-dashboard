---
type: fix
issue: https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1563
---

- Import FreshRSS linked-feed articles by normalizing decimal item IDs to their canonical Google Reader IDs. [GH Issue #1563](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1563)
- Continue bounded FreshRSS ID pagination during refresh and recover verified local articles when a stale feed binding is replaced. [GH Issue #1563](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1563)
- Initialize an empty Shard v2 article-state snapshot with a fresh vault’s first saved feeds, so reopening after FreshRSS setup does not leave storage writes blocked. [GH Issue #1563](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1563)
