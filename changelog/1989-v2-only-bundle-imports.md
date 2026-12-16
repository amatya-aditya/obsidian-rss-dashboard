---
type: feature
issue: https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1989
---

- Retire Legacy JSON and Shard v1 writers and downgrade controls. Shard v2 is the only writable bundle destination; read-only vaults must migrate before importing, while compatible older bundles retain the receiving v2 storage locations.
