import type { Feed, FeedItem, RssDashboardSettings } from "../types/types";
import { normalizeUrlForComparison } from "../utils/url-utils";
import { applyFeedRetentionLimits, mergeFeedHistoryItems } from "./feed-parser";
import {
  authenticateFreshRss,
  identifyFreshRssUser,
  type FreshRssConnectionScope,
  type FreshRssCredentialBundle,
  type FreshRssHttpClient,
} from "./freshrss-connection-service";
import {
  FreshRssConnectionScopeRepository,
  type FreshRssArticleBinding,
  type FreshRssFeedBinding,
  type FreshRssSidecarFile,
  type FreshRssSyncCheckpoint,
} from "./freshrss-connection-scope-repository";
import {
  FreshRssSyncClient,
  type FreshRssRemoteArticle,
  type FreshRssSubscription,
} from "./freshrss-sync-client";
import { getMetadataPath } from "./metadata-location";

export const FRESHRSS_SYNC_ARTICLES_PER_SUBSCRIPTION = 50;

export interface FreshRssSyncOwner {
  signal: AbortSignal;
  beginCommit(): void;
  throwIfInactive(): void;
}

export type FreshRssSyncOutcome =
  | {
      outcome: "synced";
      createdFeedCount: number;
      linkedFeedCount: number;
      ambiguousSubscriptionCount: number;
      importedArticleCount: number;
      partial: boolean;
    }
  | { outcome: "incomplete" }
  | { outcome: "credentials-rejected" }
  | { outcome: "scope-mismatch" }
  | { outcome: "server-unavailable" }
  | { outcome: "storage-migration-required" }
  | { outcome: "connection-required" }
  | { outcome: "credentials-unavailable" }
  | { outcome: "secret-read-error" }
  | { outcome: "not-started" }
  | { outcome: "cancelled" };

export interface FreshRssSyncRunInput {
  endpoint: string;
  credentials: FreshRssCredentialBundle;
  scope: FreshRssConnectionScope;
  owner: FreshRssSyncOwner;
}

export interface FreshRssSyncCoordinatorDeps {
  httpClient: FreshRssHttpClient;
  getSettings: () => RssDashboardSettings;
  saveSettings: () => Promise<void>;
  verifyPersistedFeeds: (feeds: readonly Feed[]) => Promise<void>;
  sidecarRepository: Pick<FreshRssConnectionScopeRepository, "read" | "write">;
}

interface FreshRssSyncAccumulator {
  feeds: Feed[];
  feedBindings: FreshRssFeedBinding[];
  articleBindings: FreshRssArticleBinding[];
  checkpoints: FreshRssSyncCheckpoint[];
  createdFeedCount: number;
  linkedFeedCount: number;
  ambiguousSubscriptionCount: number;
  importedArticleCount: number;
  partial: boolean;
  settingsChanged: boolean;
  changedFeedIds: Set<string>;
}

type FreshRssSubscriptionResult =
  "complete" | "partial" | "credentials-rejected";

function createFeedId(): string {
  const randomUuid = window.crypto?.randomUUID?.();
  return (
    randomUuid ||
    `feed-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  );
}

function toFeedItem(article: FreshRssRemoteArticle, feed: Feed): FeedItem {
  return {
    title: article.title,
    link: article.link ?? "",
    description: article.content ?? "",
    pubDate:
      article.publishedMs !== null
        ? new Date(article.publishedMs).toISOString()
        : new Date().toISOString(),
    guid: article.guid,
    feedTitle: feed.title,
    feedUrl: feed.url,
    coverImage: "",
    content: article.content ?? undefined,
    author: article.author ?? undefined,
    read: false,
  };
}

function isFreshRssStorageReady(settings: RssDashboardSettings): boolean {
  return (
    settings.storageMode === "vault-shards-v2" &&
    settings.metadataStorageMode === "vault-location" &&
    settings.metadataStorageSchemaVersion >= 2 &&
    Boolean(getMetadataPath(settings))
  );
}

function cloneSidecar(sidecar: FreshRssSidecarFile): FreshRssSidecarFile {
  return {
    ...sidecar,
    feedBindings: sidecar.feedBindings.map((binding) => ({ ...binding })),
    articleBindings: sidecar.articleBindings.map((binding) => ({ ...binding })),
    checkpoints: sidecar.checkpoints.map((checkpoint) => ({ ...checkpoint })),
  };
}

function resolveFeedForSubscription(
  subscription: FreshRssSubscription,
  feeds: Feed[],
  bindings: FreshRssFeedBinding[],
  settings: RssDashboardSettings,
):
  | { kind: "linked"; feedId: string; changed: boolean }
  | { kind: "created"; feedId: string }
  | { kind: "ambiguous" } {
  const bindingIndex = bindings.findIndex(
    (candidate) =>
      candidate.remoteSubscriptionId === subscription.remoteSubscriptionId,
  );
  if (bindingIndex >= 0) {
    const binding = bindings[bindingIndex];
    if (!binding) return { kind: "ambiguous" };
    const feed = feeds.find((candidate) => candidate.feedId === binding.feedId);
    if (feed) return { kind: "linked", feedId: binding.feedId, changed: false };
    bindings.splice(bindingIndex, 1);
  }

  const normalizedUrl = normalizeUrlForComparison(subscription.url);
  const boundFeedIds = new Set(bindings.map((candidate) => candidate.feedId));
  const candidates = feeds.filter(
    (feed) =>
      !boundFeedIds.has(feed.feedId ?? "") &&
      normalizeUrlForComparison(feed.url) === normalizedUrl,
  );
  if (candidates.length > 1) return { kind: "ambiguous" };

  if (candidates.length === 1) {
    const feed = candidates[0];
    if (!feed) return { kind: "ambiguous" };
    const changed = !feed.feedId;
    const feedId = feed.feedId ?? createFeedId();
    feed.feedId = feedId;
    bindings.push({
      feedId,
      remoteSubscriptionId: subscription.remoteSubscriptionId,
    });
    return { kind: "linked", feedId, changed };
  }

  const feedId = createFeedId();
  const feed: Feed = {
    feedId,
    title: subscription.title,
    url: subscription.url,
    folder: settings.media.defaultRssFolder || "RSS",
    items: [],
    lastUpdated: Date.now(),
    autoDeleteDuration: settings.defaultAutoDeleteDuration,
    maxItemsLimit: settings.maxItems,
    excludeFromRefresh: true,
  };
  feeds.push(feed);
  bindings.push({
    feedId,
    remoteSubscriptionId: subscription.remoteSubscriptionId,
  });
  return { kind: "created", feedId };
}

function upsertCheckpoint(
  checkpoints: FreshRssSyncCheckpoint[],
  remoteSubscriptionId: string,
): void {
  const checkpoint = { remoteSubscriptionId, completedAtMs: Date.now() };
  const index = checkpoints.findIndex(
    (current) => current.remoteSubscriptionId === remoteSubscriptionId,
  );
  if (index < 0) checkpoints.push(checkpoint);
  else checkpoints[index] = checkpoint;
}

async function commitFreshRssSync(input: {
  settings: RssDashboardSettings;
  originalFeeds: Feed[];
  sidecar: FreshRssSidecarFile;
  nextSidecar: FreshRssSidecarFile;
  nextFeeds: Feed[];
  settingsChanged: boolean;
  changedFeeds: readonly Feed[];
  saveSettings(): Promise<void>;
  verifyPersistedFeeds(feeds: readonly Feed[]): Promise<void>;
  sidecarRepository: Pick<FreshRssConnectionScopeRepository, "write">;
  owner: FreshRssSyncOwner;
}): Promise<void> {
  input.owner.throwIfInactive();
  input.owner.beginCommit();
  let sidecarWriteAttempted = false;
  let settingsWriteAttempted = false;
  try {
    if (input.settingsChanged) {
      input.settings.feeds = input.nextFeeds;
      settingsWriteAttempted = true;
      await input.saveSettings();
      await input.verifyPersistedFeeds(input.changedFeeds);
    }
    // Persist and verify article shards before recording bindings or
    // checkpoints. After a crash between these writes, a retry can merge the
    // already-persisted articles by guid without duplicating them.
    sidecarWriteAttempted = true;
    await input.sidecarRepository.write(input.nextSidecar);
  } catch (error) {
    if (settingsWriteAttempted) {
      input.settings.feeds = input.originalFeeds;
      try {
        await input.saveSettings();
      } catch {
        // Keep the original persistence error; rollback remains best effort.
      }
    }
    if (sidecarWriteAttempted) {
      try {
        await input.sidecarRepository.write(input.sidecar);
      } catch {
        // Keep the original persistence error; rollback remains best effort.
      }
    }
    throw error;
  }
}

export class FreshRssSyncCoordinator {
  constructor(private readonly deps: FreshRssSyncCoordinatorDeps) {}

  public async run(input: FreshRssSyncRunInput): Promise<FreshRssSyncOutcome> {
    const { owner } = input;
    owner.throwIfInactive();
    const settings = this.deps.getSettings();
    if (!isFreshRssStorageReady(settings)) {
      return { outcome: "storage-migration-required" };
    }

    const authResult = await authenticateFreshRss(
      this.deps.httpClient,
      input.endpoint,
      input.credentials,
      owner.signal,
    );
    owner.throwIfInactive();
    if (authResult.outcome !== "authenticated") {
      return { outcome: authResult.outcome };
    }

    const identityResult = await identifyFreshRssUser(
      this.deps.httpClient,
      input.endpoint,
      authResult.authToken,
      owner.signal,
    );
    owner.throwIfInactive();
    if (identityResult.outcome !== "identified") {
      return { outcome: identityResult.outcome };
    }
    if (
      input.scope.endpoint !== input.endpoint ||
      identityResult.remoteUserId !== input.scope.remoteUserId
    ) {
      return { outcome: "scope-mismatch" };
    }

    const client = new FreshRssSyncClient(
      this.deps.httpClient,
      input.endpoint,
      authResult.authToken,
      owner.signal,
    );
    const subscriptionsResult = await client.listSubscriptions();
    owner.throwIfInactive();
    if (subscriptionsResult.outcome === "auth-rejected") {
      return { outcome: "credentials-rejected" };
    }
    if (subscriptionsResult.outcome !== "ok") {
      return { outcome: "server-unavailable" };
    }

    let sidecar: FreshRssSidecarFile | null;
    try {
      sidecar = await this.deps.sidecarRepository.read(input.scope);
    } catch {
      return { outcome: "server-unavailable" };
    }
    owner.throwIfInactive();
    if (!sidecar) return { outcome: "scope-mismatch" };

    const originalFeeds = settings.feeds;
    const syncState: FreshRssSyncAccumulator = {
      feeds: settings.feeds.map((feed) => ({
        ...feed,
        items: [...feed.items],
      })),
      feedBindings: sidecar.feedBindings.map((binding) => ({ ...binding })),
      articleBindings: sidecar.articleBindings.map((binding) => ({
        ...binding,
      })),
      checkpoints: sidecar.checkpoints.map((checkpoint) => ({ ...checkpoint })),
      createdFeedCount: 0,
      linkedFeedCount: 0,
      ambiguousSubscriptionCount: 0,
      importedArticleCount: 0,
      partial: false,
      settingsChanged: false,
      changedFeedIds: new Set(),
    };

    for (const subscription of subscriptionsResult.data) {
      owner.throwIfInactive();
      const result = await this.syncSubscription(
        subscription,
        client,
        syncState,
        settings,
        owner,
      );
      if (result === "credentials-rejected") {
        return { outcome: "credentials-rejected" };
      }
      if (result === "partial") syncState.partial = true;
    }

    owner.throwIfInactive();
    await commitFreshRssSync({
      settings,
      originalFeeds,
      sidecar: cloneSidecar(sidecar),
      nextSidecar: {
        ...cloneSidecar(sidecar),
        scope: input.scope,
        feedBindings: syncState.feedBindings,
        articleBindings: syncState.articleBindings,
        checkpoints: syncState.checkpoints,
      },
      nextFeeds: syncState.feeds,
      settingsChanged: syncState.settingsChanged,
      changedFeeds: syncState.feeds.filter(
        (feed) => feed.feedId && syncState.changedFeedIds.has(feed.feedId),
      ),
      saveSettings: this.deps.saveSettings,
      verifyPersistedFeeds: this.deps.verifyPersistedFeeds,
      sidecarRepository: this.deps.sidecarRepository,
      owner,
    });

    return {
      outcome: "synced",
      createdFeedCount: syncState.createdFeedCount,
      linkedFeedCount: syncState.linkedFeedCount,
      ambiguousSubscriptionCount: syncState.ambiguousSubscriptionCount,
      importedArticleCount: syncState.importedArticleCount,
      partial: syncState.partial,
    };
  }

  private async syncSubscription(
    subscription: FreshRssSubscription,
    client: FreshRssSyncClient,
    syncState: FreshRssSyncAccumulator,
    settings: RssDashboardSettings,
    owner: FreshRssSyncOwner,
  ): Promise<FreshRssSubscriptionResult> {
    const resolution = resolveFeedForSubscription(
      subscription,
      syncState.feeds,
      syncState.feedBindings,
      settings,
    );
    if (resolution.kind === "ambiguous") {
      syncState.ambiguousSubscriptionCount++;
      return "complete";
    }
    if (resolution.kind === "created") {
      syncState.createdFeedCount++;
      syncState.settingsChanged = true;
      syncState.changedFeedIds.add(resolution.feedId);
    } else {
      syncState.linkedFeedCount++;
      if (resolution.changed) {
        syncState.settingsChanged = true;
        syncState.changedFeedIds.add(resolution.feedId);
      }
    }

    const feedIndex = syncState.feeds.findIndex(
      (feed) => feed.feedId === resolution.feedId,
    );
    const feed = syncState.feeds[feedIndex];
    const feedId = feed?.feedId;
    if (!feed || !feedId) return "complete";

    const boundIds = new Set(
      syncState.articleBindings
        .filter((binding) => binding.feedId === feedId)
        .map((binding) => binding.remoteArticleId),
    );
    const idsResult = await client.listItemIds(
      subscription.remoteSubscriptionId,
      FRESHRSS_SYNC_ARTICLES_PER_SUBSCRIPTION,
    );
    owner.throwIfInactive();
    if (idsResult.outcome === "auth-rejected") return "credentials-rejected";
    if (idsResult.outcome === "unavailable") return "partial";

    const requestedIds = [...new Set(idsResult.data.itemRefs)].filter(
      (id) => !boundIds.has(id),
    );
    const contentsResult = await client.getItemContents(requestedIds);
    owner.throwIfInactive();
    if (contentsResult.outcome === "auth-rejected")
      return "credentials-rejected";
    if (contentsResult.outcome === "unavailable") return "partial";

    const requestedIdSet = new Set(requestedIds);
    const importedArticles = contentsResult.data.filter((article) =>
      requestedIdSet.has(article.remoteArticleId),
    );
    const newItems = importedArticles.map((article) =>
      toFeedItem(article, feed),
    );
    syncState.feeds[feedIndex] = applyFeedRetentionLimits(
      {
        ...feed,
        items: mergeFeedHistoryItems(feed.items, newItems),
        lastUpdated: newItems.length > 0 ? Date.now() : feed.lastUpdated,
      },
      {
        protections: {
          protectStarred: settings.protectStarred,
          protectSaved: settings.protectSaved,
          protectTagged: settings.protectTagged,
          protectUnread: settings.protectUnread,
        },
        useFirstSeenDateFallback: settings.useFirstSeenDateFallback,
      },
    );

    for (const article of importedArticles) {
      syncState.articleBindings.push({
        feedId,
        guid: article.guid,
        remoteArticleId: article.remoteArticleId,
      });
    }
    if (newItems.length > 0) {
      syncState.importedArticleCount += newItems.length;
      syncState.settingsChanged = true;
      syncState.changedFeedIds.add(feedId);
    }

    if (idsResult.data.continuation !== null) return "partial";
    upsertCheckpoint(syncState.checkpoints, subscription.remoteSubscriptionId);
    return "complete";
  }
}
