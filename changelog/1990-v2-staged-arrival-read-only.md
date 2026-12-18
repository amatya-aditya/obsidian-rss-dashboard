---
type: feature
issue: https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1990
---

- Devices receiving Shard storage v2 through sync stay read-only until metadata, article state, and every referenced feed shard arrive and validate. The Dashboard and Settings explain missing or damaged files, allow manual revalidation, and resume automatically when files arrive; a newly synced feed remains listed until its shard arrives and validates. Automatic backups and Repair remain paused during recovery.
- Retrying a blocked Shard v1 migration now restores articles from readable source shards after they arrive.
