---
type: feature
issue: https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1990
---

- Devices receiving Shard storage v2 through sync stay read-only until metadata, article state, and every referenced feed shard arrive and validate. The Dashboard and Settings explain missing or damaged files, allow manual revalidation, and resume automatically when files arrive; a newly synced feed remains listed until its shard arrives and validates. Automatic backups and Repair remain paused during recovery.
- Retrying a blocked Shard v1 migration now restores articles from readable source shards after they arrive.
- Before repairing Shard v2 storage, the preview now clearly warns when a readable shard has more articles than this device loaded, explains that repair would discard those unloaded articles, and advises waiting for sync or restoring the missing data. The action is labeled **Repair anyway** when it would reduce a shard.
