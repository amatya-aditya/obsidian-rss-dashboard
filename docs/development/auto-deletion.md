# Auto-Deletion Mechanism

This document describes how the RSS Dashboard plugin handles automatic article deletion and data persistence. [Feed Data Lifecycle](./data-flow.md) covers the same pipeline in more detail.

## 1. Data Persistence

The plugin reads three storage modes: **Legacy JSON**, **Vault Shards v1**, and **Vault Shards v2**. Since 3.0 it writes only **Vault Shards v2**. A vault on either older mode opens read-only, so retention does not change its stored articles until the vault migrates to v2 ([ADR 0024](../adr/0024-enforce-the-read-only-cutoff-at-the-persistence-choke-point.md)). The sections on the older modes describe how their data was written before 3.0.

### 1.1 Legacy JSON (`data.json`, read-only since 3.0)

- **Storage Location**: `.obsidian/plugins/rss-dashboard/data.json`.
- **Mechanism**: The entire settings object (including all feed items) is loaded into memory when the plugin starts.
- **Deletion (before 3.0)**: When items were deleted by retention rules, they were removed from the in-memory JavaScript array. The plugin then called `saveSettings()`, which overwrote the `data.json` file with the updated data.
- **Note**: This mechanism replaced an experimental SQLite implementation (reverted in `2.2.0-beta.4`) to ensure better stability across different platforms (Windows, macOS, iOS, Android).

### 1.2 Shard Storage v1 (`vault-shards`, read-only since 3.0)

- **Storage Location**: Per-feed `.json` files in a vault folder (default: `.rss-dashboard-data/feeds/`).
- **Mechanism**: Plugin metadata (feed definitions, settings, and last-refresh timestamps) is stored in `data.json`, but feed item history is moved to individual shard files. Feed IDs map to shard filenames (`<feedId>.json`).
- **State**: User state (read, starred, tags, saved, savedFilePath, playbackProgress) is embedded directly in each feed's shard alongside the items.
- **Write Path (before 3.0)**: `applyFeedRetentionLimits()` ran against in-memory items, then `persistSettings()` wrote each feed's updated items (with embedded state) back to its shard. The metadata file was saved without item arrays.

### 1.3 Shard Storage v2 (`vault-shards-v2`)

- **Storage Location**: Per-feed content-only `.json` shard files in a vault folder, plus a separate `user-state.json` in the metadata folder.
- **Mechanism**: The same shard file structure as v1, but user state is stripped from feed shards and mirrored to a dedicated state file.
- **State Separation**: Feed shards contain only article content and metadata; per-item interaction state is written to `<metadataFolder>/user-state.json`.
- **Metadata Schema**: Storage mode is forced to vault-location, and the metadata schema is upgraded to v2.
- **Write Path**: `applyFeedRetentionLimits()` modifies in-memory items. `persistSettings()` writes feed shards without user-state fields, then `UserStateStore.save()` writes the current user state to `user-state.json`.

## 2. Auto-Deletion Logic

The core logic for automatic item removal is implemented in `applyFeedRetentionLimits()` (within `src/services/feed-parser/feed-retention.ts`).

### A. Time-based Cleanup (Auto-delete duration)

This removes old articles, read or unread, to prevent the database from growing indefinitely.

- **Trigger**: Every feed refresh and the `Apply feed limits to all feeds` command.
- **Criteria**:
  - **Read State**: Not considered. Any unprotected article is eligible, whether it is read or unread.
  - **Age**: The article's `pubDate` must be older than the configured `autoDeleteDuration` (in days). A duration of `0` turns this cleanup off. An article with no usable date counts as old, unless the first-seen date fallback is on.
- **Protection**: See [Retention protections](#c-retention-protections).

### B. Count-based Cleanup (Max item limit)

This enforces a hard cap on the number of non-protected articles per feed.

- **Criteria**:
  - It keeps the newest $N$ items (where $N$ is the `maxItemsLimit`).
  - It calculates this limit only on **non-protected** items.
- **Protection**: Protected articles do not count towards this limit and are never removed by it.

### C. Retention protections

Four global settings decide which articles are protected. An article that matches any enabled protection is kept by both cleanups ([ADR 0002](../adr/0002-configurable-retention-protections-and-unread-expiration.md)).

| Setting          | Protects                       | Default |
| :--------------- | :----------------------------- | :------ |
| `protectStarred` | Starred articles               | On      |
| `protectSaved`   | Saved articles                 | On      |
| `protectTagged`  | Articles with at least one tag | Off     |
| `protectUnread`  | Unread articles                | Off     |

## 3. Article Retention ("Carrying Forward")

The plugin is designed to retain articles even if they are no longer present in the source RSS feed XML.

- **Logic**: During a refresh, the `mergeFeedHistoryItems()` function identifies existing items that are missing from the latest XML fetch and "carries them forward" into the new feed state.
- **Persistence**: These items remain in storage (the feed's shard file, with their state in `user-state.json`) unless they are manually deleted or caught by the auto-deletion criteria described above.

## 4. How Retention Applies Across Storage Modes

- The in-memory retention functions run identically regardless of storage mode.
- In **Legacy JSON** and **Shard Storage v1**, nothing is written since 3.0. The stored articles stay as they are until the vault migrates to v2.
- In **Shard Storage v2**, the surviving feed items are written without user-state fields to shard files, and the current per-item read/starred/saved/tags/playback state is extracted and written to `user-state.json`.
- Carried-forward items that survive retention remain in the appropriate store and can still be matched to refetched GUIDs on subsequent refreshes.

## 5. Summary Table

| Article State | Time-based Deletion                | Max Item Limit                                     |
| :------------ | :--------------------------------- | :------------------------------------------------- |
| **Unread**    | 🔴 Deleted (kept if protected)     | 🔴 Deleted if beyond the limit (kept if protected) |
| **Read**      | 🔴 Deleted                         | 🔴 Deleted if beyond the limit                     |
| **Tagged**    | 🔴 Deleted (kept if protected)     | 🔴 Deleted if beyond the limit (kept if protected) |
| **Starred**   | 🟢 Kept (unless protection is off) | 🟢 Kept (unless protection is off)                 |
| **Saved**     | 🟢 Kept (unless protection is off) | 🟢 Kept (unless protection is off)                 |

An article in several states is kept if any one of them has an enabled protection.
