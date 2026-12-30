---
id: feed-lifecycle
type: architecture-design
status: draft
title: Feed data lifecycle — fetch, merge, retention, persistence
parent: architecture
references: [decisions]
tags: [storage, retention]
---

# Feed Data Lifecycle: Fetch, Merge, Retention, and Persistence

Traces the full journey of a feed item — from the first remote fetch through local merge, retention pruning, disk persistence, and dashboard display. Covers what is actually stored, when items are permanently deleted vs. visually filtered, and how retention setting changes affect stored data.

---

## 1. The Full Lifecycle at a Glance

```
Remote RSS/Atom feed (XML)
        │
        ▼
  ┌─────────────┐
  │    FETCH    │  HTTP request to the feed URL
  └──────┬──────┘
         │  raw XML text
         ▼
  ┌─────────────┐
  │    PARSE    │  Extract title, guid, pubDate, content, media type…
  └──────┬──────┘
         │  new FeedItem[]
         ▼
  ┌──────────────────────────────────────────────────┐
  │                    MERGE                         │
  │                                                  │
  │  new items  ──────────────────────────► merged   │
  │                                          list    │
  │  existing items not in new fetch                 │
  │  (carry-forward) ──────────────────────►         │
  └──────────────────────┬───────────────────────────┘
                         │  combined FeedItem[]
                         ▼
  ┌──────────────────────────────────────────────────┐
  │            RETENTION PASS 1 (inline)             │
  │                                                  │
  │  Carry-forward candidates are pre-filtered:      │
  │  drop unprotected items older than cutoff        │
  │  before they enter the merged list               │
  └──────────────────────┬───────────────────────────┘
                         │
                         ▼
  ┌──────────────────────────────────────────────────┐
  │            RETENTION PASS 2 (applyFeedLimits)    │
  │                                                  │
  │  Time-based:  drop unprotected items older than  │
  │               cutoff, read or unread             │
  │  Count-based: drop oldest non-protected items    │
  │               beyond the max-items limit         │
  │                                                  │
  │  Protected (starred / saved by default) → kept   │
  └──────────────────────┬───────────────────────────┘
                         │  trimmed FeedItem[]
                         ▼
  ┌─────────────┐
  │   PERSIST   │  save into the active storage mode
  └──────┬──────┘
         │
         ▼
  ┌─────────────┐
  │   DISPLAY   │  Dashboard reads from in-memory settings;
  │             │  view filters (unread / starred / folder…)
  │             │  are applied on top — no additional items
  │             │  are deleted at display time
  └─────────────┘
```

Key point: **retention happens before the write to disk**, not at display time. Items removed by retention are gone from the stored history after the next save.

---

## 2. Storage

The plugin does not store its state in one file. Which file holds feed
history depends on the storage mode (`storageMode`), and where the metadata
file lives depends on `metadataStorageMode`:

| Mode              | Feed history                                                                        | User state                                                                                               |
| :---------------- | :---------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------- |
| `vault-shards-v2` | one shard file per feed under `storageFolder` (default `.rss-dashboard-data/feeds`) | separate `user-state.json` under `metadataStorageFolder` (default `.rss-dashboard-data/user-state.json`) |
| `vault-shards`    | one shard file per feed, user state embedded in each shard                          | embedded in the shard                                                                                    |
| `legacy-json`     | `FeedItem[]` inside the metadata file                                               | inside the metadata file                                                                                 |

`vault-shards-v2` is the default for a new installation. A fresh install, one
that finds no `data.json`, also sets `metadataStorageMode: "vault-location"` and
keeps its data inside the plugin folder: metadata and user state in
`<plugin folder>/data`, shards in `<plugin folder>/data/feeds`. Uninstalling the
plugin then removes the data too, and that storage works on one device only
([ADR 0056](../adr/0056-keep-plugin-folder-storage-single-device.md)). The
`.rss-dashboard-data` defaults in the table apply when a stored setting is
missing or empty. The user-state file
follows `metadataStorageFolder` and is independent of `metadataStorageMode`. The metadata file holds the plain settings
object (feed configuration, display preferences, tag definitions, highlight
words, sidebar state, icon ordering, and — in `legacy-json` only — the article
items), either at `<vault>/.obsidian/plugins/rss-dashboard/data.json`
(`metadataStorageMode: "plugin-default"`, through `Plugin.saveData()`) or in a
vault folder such as `<vault>/.rss-dashboard-data/data.json`
(`metadataStorageMode: "vault-location"`).

The split between the two shard generations is [ADR 0004](../adr/0004-split-article-state-from-feed-content-in-shard-storage-v2.md):
Shard v2 keeps frequently changing user state out of the shard, so a synced
shard conflicts less. [ADR 0006](../adr/0006-deprecate-legacy-json-and-shard-storage-v1.md)
makes `legacy-json` and `vault-shards` read-only in 3.0, with a one-way importer
to v2. That cutoff has landed: only v2 is written. A vault on an older mode loads
and displays, but every write is suppressed until the user migrates
([ADR 0024](../adr/0024-enforce-the-read-only-cutoff-at-the-persistence-choke-point.md)).
A change to loading must still handle all three modes.

The storage health check (`src/services/storage-health-check.ts`, v2 only) lists
`storageFolder` once, compares filenames with every configured feed and, on a
mismatch, lists it again after about two seconds. It never opens or writes a file
([ADR 0055](../adr/0055-report-shard-mismatches-without-cleanup.md)).

Not stored: raw RSS/XML documents. There is no hidden local XML archive.

- On startup: the settings and the feed list are loaded into memory, and
  Obsidian goes on starting. The shards and the article state are then hydrated
  per feed. No save runs until that ends, and a file event that arrives
  meanwhile is judged afterwards. Later reloads work the same way, but keep the
  articles that are already in memory on screen.
- On every save, in v2 only: the changed shards and the user-state file are
  written, and the metadata file is overwritten if the settings changed. The
  user-state file is replaced through `user-state.json.tmp`. Over 5 MB it is
  written over in place instead, because Obsidian Sync can take the replacement
  for a deletion and then skips the new file
  ([#2276](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2276)).
  The temporary file stays until the write is checked, and a load uses it when
  the user-state file is damaged.
  The feed files whose articles did not change are checked last, and rewritten
  if they are missing or damaged. With many feeds that takes seconds on a slow
  device, and the settings must not wait for it
  ([#2418](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2418)).
- Single-feed refresh: saves immediately after that feed's merge + retention
  step.
- Multi-feed batch refresh: one save at the end of the entire batch, not
  per-feed.
- While a multi-feed batch is running, completed feeds update the existing global
  progress label in place. The sidebar and article list are not rebuilt between
  feed completions, and image-cache completions produced by the batch do not
  schedule extra dashboard renders. The batch performs one final dashboard
  refresh after all feed attempts settle.

> SQLite was trialled in 2.2.0-beta.2 and reverted in 2.2.0-beta.4 for cross-platform stability. JSON has been the only serialization format since then, in every storage mode.

---

## 3. Fetch and Parse

Each refresh cycle:

1. Sends an HTTP request to the feed URL.
2. Parses the raw XML into structured `FeedItem` objects (title, guid, pubDate, content, media type, cover image, etc.).
3. Passes the parsed items into the merge step.

Feeds with `excludeFromRefresh: true` are skipped by bulk and automatic refresh. They can still be refreshed directly from a feed view.

### Automatic refresh scheduling

Automatic refresh uses one rearmable timeout. When at least one non-excluded
feed has `scanInterval: 0` or no value, the global interval schedules one
all-eligible-feed refresh batch; its next run is anchored to
`lastGlobalRefreshCompletedAt`. `scanInterval: -1` turns automatic scheduling
off for that feed, while a positive value uses that feed's own completion time
and interval. This means a feed with a positive custom value can still refresh
when the global interval is Off.

`lastRefreshAttemptCompletedAt` is persisted per feed after every completed
attempt, including parser-reported failure, thrown error, and timeout.
`lastUpdated` remains the timestamp of the most recent successful parse. The
next due time is derived in memory from the completion timestamp and effective
interval; it is never persisted. A changed feed URL starts a new refresh
identity and clears completion and error history.

### Global refresh completion

`lastGlobalRefreshCompletedAt` is a separate persisted settings value. It
advances only after an explicit refresh of the complete eligible feed set has
settled, including batches with individual failures. It does not advance for
single-feed, folder, selection, due-subset, failed-only, empty, or
excluded-only refreshes. The legacy `lastRefreshTimestamp` remains readable for
older data but is not used or updated by refresh behavior or status UI.

When the user stops an automatic global batch, its completion timestamp remains
unchanged. The in-memory scheduler defers the next automatic global attempt by
one configured global interval, preventing an immediate retry of the stopped
batch while preserving the recorded completion time.

---

## 4. Merge and Carry-Forward

The merge step combines two sources:

| Source                    | What it contains                                               |
| :------------------------ | :------------------------------------------------------------- |
| **Freshly fetched items** | Whatever the remote feed returned this cycle                   |
| **Carried-forward items** | Existing locally-stored items that were absent from this fetch |

Carry-forward exists so local history is not wiped every time a feed server stops returning older items. The local list accumulates over time — up to the retention limits.

The merge actually has three distinct paths:

```
For each item guid seen in this refresh:
        │
        ├── exists locally? ─────────────────────────────────────────────────┐
        │                                                                     │
        │   YES: build updatedItem as { ...existingItem, ...freshFields }    │
        │        Fresh content fields (title, description, content,          │
        │        pubDate, coverImage, etc.) are taken from the remote.       │
        │        Local state fields (read, starred, saved, tags,             │
        │        savedFilePath) are preserved from existingItem.             │
        │        → goes into updatedItems[]                                  │
        │                                                                     │
        │   NO:  brand-new item — read:false, starred:false, tags:[]         │
        │        → goes into newItems[]                              ◄───────┘
        │
        └── (after iterating all fetched items)

For each existing local item NOT seen in this refresh:
        │
        ├── older than autoDeleteCutoff AND unprotected? ──► skip (pre-filter)
        │
        └── otherwise ──► carry forward unchanged into carriedForward[]

Final merged list = [...carriedForward, ...updatedItems, ...newItems]
```

Key implication: refreshing a feed **does not reset read state, tags, or starred status**. Those fields are always taken from the locally-stored version when the item matches by guid.

---

## 5. Retention Rules

Retention runs in two passes during `parseFeed`, both before the write to disk.

**Pass 1 (inline, during carry-forward assembly):** Unprotected carry-forward candidates older than `autoDeleteCutoffMs` are dropped before they enter the merged list at all. This prevents old items from reappearing as unread when a duration is re-enabled after being disabled.

**Pass 2 (`applyFeedLimits`):** Runs `applyFeedRetentionLimits()` on the fully merged list, applying both time-based and count-based rules.

The two passes are separate functions with independent logic. Pass 1 only applies the time-based cutoff to carry-forward items. Pass 2 applies both rules to all items.

### 5a. Time-Based Cleanup (Auto-Delete Duration)

Removes old, unprotected articles so the feed does not grow indefinitely.

- **When it runs**: every feed refresh; also the "Apply feed limits to all feeds" command.
- **What it removes**: articles older than the cutoff that do not match an enabled retention protection.
- **Disabled duration**: an `autoDeleteDuration` of `0` disables the time-based pass.
- **Protections**: starred and saved articles are protected by default; tagged and unread articles are protected only when their respective global setting is enabled.

```
For each article in merged list:
        │
        ├── matches an enabled retention protection? ► KEEP
        │
        ├── pubDate within cutoff window? ──────────► KEEP
        │
        └── older than cutoff + unprotected ─────────► REMOVE
```

### 5b. Count-Based Cleanup (Max Items Limit)

Enforces a hard cap on the number of non-protected articles per feed. This is to maintain optimal plugin performance by automatically removing unwanted feeds.

- Keeps the newest N non-protected items (N = `maxItemsLimit`).
- Protected items are excluded from the count and never removed.
- Any article state can be protected when its corresponding global protection setting is enabled.

```
Non-protected items sorted newest → oldest:
  [1] [2] [3] … [N]  ← kept
  [N+1] [N+2] …      ← removed

Protected items: always appended, never counted
```

### 5c. What Counts as "Protected"?

Protection is determined solely by `isProtectedItem()` and the current global
protection settings:

```ts
function isProtectedItem(
  item: FeedItem,
  protections: FeedRetentionProtections,
): boolean {
  return (
    (protections.protectStarred && item.starred) ||
    (protections.protectSaved && item.saved) ||
    (protections.protectTagged && item.tags?.length > 0) ||
    (protections.protectUnread && !item.read)
  );
}
```

The default policy protects starred and saved articles. Tagged and unread
articles are unprotected by default, but users can enable either protection in
General Settings. Matching any enabled protection shields an article from both
retention passes.

### 5d. Retention Summary

| Article state | Default protection | When its protection is enabled |
| :------------ | :----------------- | :----------------------------- |
| **Starred**   | 🟢 Protected       | 🟢 Protected                   |
| **Saved**     | 🟢 Protected       | 🟢 Protected                   |
| **Tagged**    | 🔴 Unprotected     | 🟢 Protected                   |
| **Unread**    | 🔴 Unprotected     | 🟢 Protected                   |
| **Other**     | 🔴 Unprotected     | 🔴 Unprotected                 |

An unprotected article is removed when it is past the active age cutoff or
falls beyond the newest unprotected `maxItemsLimit` items. An article matching
any enabled protection is retained by both passes.

---

## 6. Display and View Filters

The dashboard reads articles from the in-memory settings object, which mirrors the active storage mode. View filters — unread, read, starred, saved, folder, tags — are applied at render time to decide which articles to show.

View filters are **not** retention. They do not remove articles from storage. An article hidden by the unread filter is still stored; switching the filter back reveals it.

```
stored feed history (active storage mode)
        │
        ▼
  in-memory settings
        │
        ├── view filter: unread  ──► show only !item.read
        ├── view filter: starred ──► show only item.starred
        ├── folder scope         ──► show only feeds in folder
        └── tag filters          ──► show only matching tags

Articles not matching the filter are hidden, not deleted.
```

---

## 7. If I Change the Auto-Delete Setting, What Happens?

The answer depends on _where_ you change the setting.

### Per-Feed Auto-Delete Duration (Edit Feed modal)

When you change `autoDeleteDuration` in the Edit Feed modal and click **Save**, the plugin:

1. Writes the new value to the in-memory feed object and saves it.
2. **Immediately triggers a single-feed refresh** (`FeedRefreshRunner.refreshSelectedFeed`) — the full fetch + merge + retention pipeline runs right away.

The new cutoff is enforced before you close the modal. You do not need to wait for the next scheduled refresh.

### Global Default Auto-Delete Duration (Settings tab)

Changing `defaultAutoDeleteDuration` in the plugin settings tab saves the new value. A longer duration or disabled auto-deletion applies immediately and affects future refreshes. Shortening an active duration, or changing from disabled to an active duration, opens a confirmation dialog.

### Tightening (e.g. 90 days → 30 days) or Re-enabling

For a global setting, users can choose **Apply now**, **Apply on next refresh**, or **Cancel**. Apply now saves the setting and applies retention to all existing feeds, including refreshing the active dashboard view. Apply on next refresh saves the setting without pruning cached articles immediately. Cancel restores the prior control value and does not save.

### Loosening (e.g. 30 days → 90 days) or Disabling

The setting change alone does not restore any articles. Articles that were already pruned from the stored history are gone. On the next refresh, the plugin will carry forward whatever is still in local storage and will no longer remove items that are now within the wider window — but nothing is un-deleted.

### Global Retention Protections

Turning an enabled retention protection off follows the same confirmation flow
as shortening the duration. Turning a protection on saves immediately. The
protection choices apply globally to starred, saved, tagged, and unread article
states, and to both age- and count-based retention.

Old articles only reappear if:

- The remote feed still publishes them and returns them on the next fetch, **or**
- They were still stored when the setting was changed (i.e. they had not yet been pruned).

---

## 8. Implementation Reference

| Concern                             | Location                                                                               |
| :---------------------------------- | :------------------------------------------------------------------------------------- |
| Merge (all three paths)             | `FeedParser.parseFeed()` — `src/services/feed-parser/feed-parser-class.ts`             |
| Carry-forward pre-filter (pass 1)   | `collectCarriedForwardItems()` — `src/services/feed-parser/feed-item-builder.ts`       |
| Final dedup + concat                | `mergeFeedHistoryItems()` — `src/services/feed-parser/feed-retention.ts`               |
| Retention pass 2                    | `applyFeedRetentionLimits()` — `src/services/feed-parser/feed-retention.ts`            |
| Refresh orchestration (single feed) | `FeedRefreshRunner` — `src/services/feed-refresh-runner.ts`                            |
| Refresh orchestration (batch)       | `FeedRefreshRunner` — `src/services/feed-refresh-runner.ts`                            |
| Automatic scheduling                | `FeedRefreshScheduler` — `src/services/feed-refresh-scheduler.ts`                      |
| Exclude from refresh                | `FeedRefreshRunner.getRefreshableFeeds()` — `src/services/feed-refresh-runner.ts`      |
| Persist to disk                     | `SettingsStore.saveSettings()` — `src/services/settings-store.ts`                      |
| Shard write and hydrate             | `src/services/feed-storage-runner.ts`, `src/services/feed-storage-repository.ts`       |
| Metadata storage (vault location)   | `loadMetadata()`, `ensureMetadataFolderExists()` — `src/services/metadata-location.ts` |
| Metadata migration                  | `SettingsStore.migrateMetadataToVaultLocation()`, `revertMetadataToPluginDefault()`    |
| View filter application             | `getFilteredArticles()` / `getUnfilteredArticles()` — `src/views/dashboard-view.ts`    |

---

## 9. Metadata Storage (Dual-Mode Persistence)

### Overview

In addition to feed item storage, the plugin can store metadata (settings/data.json) in two locations:

- **Plugin Default**: `<vault>/.obsidian/plugins/rss-dashboard/data.json`
- **Vault Location**: a folder path, e.g. `<vault>/rss-dashboard-data/data.json`. The plugin-default `data.json` then holds only a small pointer to that folder.

What syncs depends on the folder, not only on the mode:

- **The plugin folder's top-level `data.json`** can sync. Obsidian Sync carries it when **Installed community plugins** is on.
- **A subfolder of the plugin folder**, such as the `data/` folder of a fresh install, never syncs through Obsidian Sync. A second device receives the pointer but not the data. This is a vault location by mode, but it is single-device storage ([ADR 0056](../adr/0056-keep-plugin-folder-storage-single-device.md)).
- **A visible vault folder** syncs with the vault. A folder whose name starts with a dot, such as `.rss-dashboard-data`, is skipped by most sync tools.

To use several devices, follow [Sync across devices](../user/how-to/Sync-across-devices.md). The [Real Sync Runbook](./real-sync-runbook.md) covers how we test it.

### Load and Save Flow

On plugin load:

1. Load the plugin-default `data.json` and check its `metadataStorageMode`
2. If "vault-location": Load the full settings from the folder it names
3. If that file is missing or unreadable, do **not** fall back to other settings and save them. The load counts as failed: a notice and a dashboard message explain it, and nothing is written until a later load succeeds. At startup the session shows defaults in memory only. On a reload the settings already in memory stay.
4. Merge with default settings using `Object.assign()`
5. If there is no `data.json` at all, use the fresh-install defaults (section 2). Loading does not save them; the first change does.

On settings save:

1. Determine save target based on current `metadataStorageMode`
2. If "vault-location": - Call `ensureMetadataFolderExists()` to create folder if needed (idempotent) - Write to vault location using `vault.adapter.write()`
3. If "plugin-default": - Use `Plugin.saveData()` (Obsidian's default)

### Migration and Revert

**Migrate to Vault Location:**

1. Ensure target folder exists (create if needed)
2. Load current metadata from plugin-default
3. Write to vault location
4. Update `settings.metadataStorageMode` to "vault-location"
5. Save settings (which now writes to vault location)
6. On error: revert mode to "plugin-default" (no partial state)

**Revert to Plugin Default:**

1. Load current metadata from vault location
2. Update `settings.metadataStorageMode` to "plugin-default"
3. Save settings using Plugin.saveData()
4. Optionally clean up vault location file
5. On error: keep metadata where it is (no partial state)

### Backup Integration

The `BackupService` writes to the backup folder (`resolveBackupFolder`), whatever the storage and metadata locations are:

- `AutoBackupCoordinator` writes the feed list once per session after a trusted load, and once more on unload if later changes made it stale. Obsidian does not wait for the unload write, so it is best effort
- `FullBackupScheduler` writes the full backup 15 seconds after a load or a save. `BackupService` skips it when the file is from today, or while the data in memory is not whole: a load, a save or an import is running, or some feed files are not loaded
- Each new backup is first written whole to a hidden file beside the last one, which is then written over. The backup itself is never moved or removed, because Obsidian Sync would delete it on the other devices
- Portable data bundles include `metadataStorageMode` and `metadataStorageFolder` fields

### Import/Export

When importing a portable data bundle:

1. Extract `metadataStorageMode` and `metadataStorageFolder` from bundle
2. Back up current metadata before import
3. Restore metadata according to bundle's configuration
4. On import failure: restore backup (no partial state)

### Implementation Details

- **File I/O**: Uses `vault.adapter` for vault-location (mobile-compatible), `Plugin.saveData()` for plugin-default
- **Error Handling**: Migration and revert restore the previous mode on any error
- **Idempotency**: Folder creation handles race conditions and existing folders
- **Type Safety**: Uses `instanceof TFolder` checks (not `isFolder()` which doesn't exist)
