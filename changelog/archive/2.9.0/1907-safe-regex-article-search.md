---
type: feature
issue: https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1907
---

- Dashboard article search now accepts slash-delimited JavaScript regular expressions in **This page** and **All articles** scopes. Regex matches article titles, including podcast episodes and YouTube videos; plain search behavior stays case-insensitive and literal. Patterns support `i`, `m`, `s`, and `u`, run in a worker with a 250 ms deadline, and report invalid or timed-out searches without replacing the last complete results. [GH Issue #1907](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1907)
