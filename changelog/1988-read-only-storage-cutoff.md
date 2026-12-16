---
type: feature
issue: https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1988
---

- Legacy JSON and Shard storage v1 now show persistent read-only guidance in the Dashboard, Reader, and Storage settings, with Migrate and Export actions. Read marks stay unchanged during the session; playback works but session progress is discarded. Migration and portable export carry the last saved source state. Mutating actions remain visible and silently do nothing while the storage mode is read-only.
