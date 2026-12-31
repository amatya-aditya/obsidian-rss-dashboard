import type { MockApp } from "obsidian";
import type { RssDashboardSettings } from "../../../src/types/types";
import {
  createFeedShard,
  getFeedShardPath,
} from "../../../src/services/feed-storage-shard";

/** Seed the required files for tests whose scenario begins after a full v2 arrival. */
export function seedCompleteV2Storage(
  app: MockApp,
  settings: RssDashboardSettings,
): void {
  if (settings.storageMode !== "vault-shards-v2") return;
  const files = app.vault.filesOnDisk;
  const metadataFolder =
    settings.metadataStorageFolder || ".rss-dashboard-data";
  const userStatePath = `${metadataFolder}/user-state.json`;
  for (const [index, feed] of settings.feeds.entries()) {
    feed.feedId ??= `fixture-feed-${index + 1}`;
  }
  if (!files.has(userStatePath)) {
    const states: Record<string, Record<string, unknown>> = {};
    for (const feed of settings.feeds) {
      if (!feed.feedId) continue;
      for (const item of feed.items ?? []) {
        const state: Record<string, unknown> = {};
        if (item.read) state.read = true;
        if (item.starred) state.starred = true;
        if (item.tags?.length) state.tags = item.tags;
        if (item.autoTagExceptions?.length)
          state.autoTagExceptions = item.autoTagExceptions;
        if (item.autoReadRuleIds?.length)
          state.autoReadRuleIds = item.autoReadRuleIds;
        if (item.saved) state.saved = true;
        if (item.savedFilePath) state.savedFilePath = item.savedFilePath;
        if (item.playbackProgress)
          state.playbackProgress = item.playbackProgress;
        if (Object.keys(state).length > 0) {
          states[`${feed.feedId}:${item.guid}`] = state;
        }
      }
    }
    files.set(userStatePath, JSON.stringify({ version: 5, states }));
  }

  for (const feed of settings.feeds) {
    const feedId = feed.feedId;
    if (!feedId) continue;
    const path = getFeedShardPath(settings.storageFolder, feedId);
    if (!files.has(path)) {
      files.set(path, JSON.stringify(createFeedShard(feed, true)));
    }
  }
}
