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
  type FreshRssPendingReadMutation,
  type FreshRssSidecarFile,
  type FreshRssSyncCheckpoint,
} from "./freshrss-connection-scope-repository";
import {
  isFreshRssPendingReadMutation,
  withFreshRssSidecarMutationLock,
} from "./freshrss-article-state";
import {
  FreshRssSyncClient,
  type FreshRssModificationTokenOutcome,
  type FreshRssMutationOutcome,
  type FreshRssRemoteArticle,
  type FreshRssSubscription,
} from "./freshrss-sync-client";
import { getMetadataPath } from "./metadata-location";

export const FRESHRSS_SYNC_ARTICLES_PER_SUBSCRIPTION = 50;
export const FRESHRSS_SYNC_STATE_PAGE_SIZE = 1000;
export const FRESHRSS_SYNC_STATE_ID_CAP = 25_000;
const FRESHRSS_READ_STATE_STREAM = "user/-/state/com.google/read";
const FRESHRSS_UNREAD_STATE_STREAM = "user/-/state/com.google/unread";
const FRESHRSS_MUTATION_RETRY_DELAYS_MS = [1000, 2000, 4000] as const;
const FRESHRSS_MUTATION_RETRY_JITTER_MS = 250;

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
  sidecarRepository: Pick<FreshRssConnectionScopeRepository, "read" | "write">;
  waitForRetry?: (delayMs: number, signal: AbortSignal) => Promise<void>;
  retryJitter?: () => number;
}

interface FreshRssSyncAccumulator {
  feeds: Feed[];
  feedBindings: FreshRssFeedBinding[];
  articleBindings: FreshRssArticleBinding[];
  checkpoints: FreshRssSyncCheckpoint[];
  pendingCheckpointSubscriptionIds: string[];
  createdFeedCount: number;
  linkedFeedCount: number;
  ambiguousSubscriptionCount: number;
  importedArticleCount: number;
  partial: boolean;
  settingsChanged: boolean;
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

type FreshRssAuthRefreshOutcome =
  | "refreshed"
  | "credentials-rejected"
  | "scope-mismatch"
  | "server-unavailable";

async function refreshFreshRssAuthentication(input: {
  httpClient: FreshRssHttpClient;
  endpoint: string;
  credentials: FreshRssCredentialBundle;
  scope: FreshRssConnectionScope;
  owner: FreshRssSyncOwner;
  client: FreshRssSyncClient;
}): Promise<FreshRssAuthRefreshOutcome> {
  const refreshedAuth = await authenticateFreshRss(
    input.httpClient,
    input.endpoint,
    input.credentials,
    input.owner.signal,
  );
  input.owner.throwIfInactive();
  if (refreshedAuth.outcome === "credentials-rejected") {
    return "credentials-rejected";
  }
  if (refreshedAuth.outcome !== "authenticated") {
    return "server-unavailable";
  }

  const refreshedIdentity = await identifyFreshRssUser(
    input.httpClient,
    input.endpoint,
    refreshedAuth.authToken,
    input.owner.signal,
  );
  input.owner.throwIfInactive();
  if (refreshedIdentity.outcome === "credentials-rejected") {
    return "credentials-rejected";
  }
  if (refreshedIdentity.outcome !== "identified") {
    return "server-unavailable";
  }
  if (refreshedIdentity.remoteUserId !== input.scope.remoteUserId) {
    return "scope-mismatch";
  }

  input.client.setAuthToken(refreshedAuth.authToken);
  return "refreshed";
}

async function commitFreshRssSync(input: {
  settings: RssDashboardSettings;
  originalFeeds: Feed[];
  nextSidecar: FreshRssSidecarFile;
  nextFeeds: Feed[];
  settingsChanged: boolean;
  saveSettings(): Promise<void>;
  sidecarRepository: Pick<FreshRssConnectionScopeRepository, "read" | "write">;
  owner: FreshRssSyncOwner;
}): Promise<void> {
  return withFreshRssSidecarMutationLock(async () => {
    const latestSidecar = await input.sidecarRepository.read(
      input.nextSidecar.scope,
    );
    input.owner.throwIfInactive();
    if (!latestSidecar) throw new Error("FreshRSS sync sidecar scope changed.");
    const previousSidecar = cloneSidecar(latestSidecar);
    const pendingReadOverridesChanged = applyPendingReadOverrides(
      input.nextFeeds,
      input.nextSidecar.articleBindings,
      latestSidecar.pendingFacetMutations,
    );
    const settingsChanged =
      input.settingsChanged || pendingReadOverridesChanged;
    input.owner.beginCommit();
    let sidecarWriteAttempted = false;
    let settingsWriteAttempted = false;
    try {
      sidecarWriteAttempted = true;
      await input.sidecarRepository.write({
        ...latestSidecar,
        ...input.nextSidecar,
        pendingFacetMutations: latestSidecar.pendingFacetMutations,
      });
      if (settingsChanged) {
        input.settings.feeds = input.nextFeeds;
        settingsWriteAttempted = true;
        await input.saveSettings();
      }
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
          await input.sidecarRepository.write(previousSidecar);
        } catch {
          // Keep the original persistence error; rollback remains best effort.
        }
      }
      throw error;
    }
  });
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
    let authenticationRefreshAttempted = false;
    const refreshAuthentication =
      async (): Promise<FreshRssAuthRefreshOutcome> => {
        if (authenticationRefreshAttempted) return "credentials-rejected";
        authenticationRefreshAttempted = true;
        return refreshFreshRssAuthentication({
          httpClient: this.deps.httpClient,
          endpoint: input.endpoint,
          credentials: input.credentials,
          scope: input.scope,
          owner,
          client,
        });
      };
    let sidecar: FreshRssSidecarFile | null;
    try {
      sidecar = await this.deps.sidecarRepository.read(input.scope);
    } catch {
      return { outcome: "server-unavailable" };
    }
    owner.throwIfInactive();
    if (!sidecar) return { outcome: "scope-mismatch" };

    const flushOutcome = await flushReadMutationsForMode({
      settings,
      client,
      repository: this.deps.sidecarRepository,
      scope: input.scope,
      pending: sidecar.pendingFacetMutations,
      owner,
      refreshAuthentication,
      waitForRetry: this.deps.waitForRetry ?? waitForRetry,
      retryJitter: this.deps.retryJitter ?? Math.random,
    });
    if (flushOutcome !== "complete") return { outcome: flushOutcome };

    const subscriptionsResult = await client.listSubscriptions();
    owner.throwIfInactive();
    if (subscriptionsResult.outcome === "auth-rejected") {
      return { outcome: "credentials-rejected" };
    }
    if (subscriptionsResult.outcome !== "ok") {
      return { outcome: "server-unavailable" };
    }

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
      pendingCheckpointSubscriptionIds: [],
      createdFeedCount: 0,
      linkedFeedCount: 0,
      ambiguousSubscriptionCount: 0,
      importedArticleCount: 0,
      partial: false,
      settingsChanged: false,
    };

    const subscriptionOutcome = await this.syncSubscriptions(
      subscriptionsResult.data,
      client,
      syncState,
      settings,
      owner,
    );
    if (subscriptionOutcome === "credentials-rejected") {
      return { outcome: "credentials-rejected" };
    }
    const readStateOutcome = await reconcileReadStateForMode(
      settings,
      client,
      syncState,
      owner,
    );
    if (readStateOutcome === "credentials-rejected") {
      return { outcome: "credentials-rejected" };
    }
    if (readStateOutcome === "partial") syncState.partial = true;

    owner.throwIfInactive();
    await commitFreshRssSync({
      settings,
      originalFeeds,
      nextSidecar: {
        ...cloneSidecar(sidecar),
        scope: input.scope,
        feedBindings: syncState.feedBindings,
        articleBindings: syncState.articleBindings,
        checkpoints: syncState.checkpoints,
      },
      nextFeeds: syncState.feeds,
      settingsChanged: syncState.settingsChanged,
      saveSettings: this.deps.saveSettings,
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
    } else {
      syncState.linkedFeedCount++;
      if (resolution.changed) syncState.settingsChanged = true;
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
    }

    if (idsResult.data.continuation !== null) return "partial";
    if ((settings.freshRss?.stateSyncMode ?? "two-way") === "two-way") {
      syncState.pendingCheckpointSubscriptionIds.push(
        subscription.remoteSubscriptionId,
      );
    } else {
      upsertCheckpoint(
        syncState.checkpoints,
        subscription.remoteSubscriptionId,
      );
    }
    return "complete";
  }

  private async syncSubscriptions(
    subscriptions: FreshRssSubscription[],
    client: FreshRssSyncClient,
    syncState: FreshRssSyncAccumulator,
    settings: RssDashboardSettings,
    owner: FreshRssSyncOwner,
  ): Promise<"complete" | "credentials-rejected"> {
    for (const subscription of subscriptions) {
      owner.throwIfInactive();
      const result = await this.syncSubscription(
        subscription,
        client,
        syncState,
        settings,
        owner,
      );
      if (result === "credentials-rejected") return result;
      if (result === "partial") syncState.partial = true;
    }
    return "complete";
  }
}

async function flushReadMutationsForMode(input: {
  settings: RssDashboardSettings;
  client: FreshRssSyncClient;
  repository: Pick<FreshRssConnectionScopeRepository, "read" | "write">;
  scope: FreshRssConnectionScope;
  pending: unknown[];
  owner: FreshRssSyncOwner;
  refreshAuthentication: () => Promise<FreshRssAuthRefreshOutcome>;
  waitForRetry: (delayMs: number, signal: AbortSignal) => Promise<void>;
  retryJitter: () => number;
}): Promise<FreshRssMutationFlushOutcome> {
  if ((input.settings.freshRss?.stateSyncMode ?? "two-way") !== "two-way") {
    return "complete";
  }
  return flushPendingReadMutations(input);
}

async function reconcileReadStateForMode(
  settings: RssDashboardSettings,
  client: FreshRssSyncClient,
  syncState: FreshRssSyncAccumulator,
  owner: FreshRssSyncOwner,
): Promise<"complete" | "partial" | "credentials-rejected"> {
  if ((settings.freshRss?.stateSyncMode ?? "two-way") !== "two-way") {
    return "complete";
  }
  return reconcileReadStateAndCheckpoints(client, syncState, owner);
}

type FreshRssReadStateScanResult =
  | { outcome: "complete" | "partial"; itemIds: Set<string> }
  | { outcome: "credentials-rejected" };

async function scanReadStateIds(
  client: FreshRssSyncClient,
  streamId: string,
  owner: FreshRssSyncOwner,
): Promise<FreshRssReadStateScanResult> {
  const itemIds = new Set<string>();
  const seenContinuations = new Set<string>();
  let continuation: string | null = null;
  let scannedIds = 0;
  while (scannedIds < FRESHRSS_SYNC_STATE_ID_CAP) {
    owner.throwIfInactive();
    const pageSize = Math.min(
      FRESHRSS_SYNC_STATE_PAGE_SIZE,
      FRESHRSS_SYNC_STATE_ID_CAP - scannedIds,
    );
    const result = await client.listItemIds(streamId, pageSize, continuation);
    owner.throwIfInactive();
    if (result.outcome === "auth-rejected") {
      return { outcome: "credentials-rejected" };
    }
    if (result.outcome !== "ok") return { outcome: "partial", itemIds };

    scannedIds += result.data.itemRefs.length;
    for (const itemId of result.data.itemRefs) itemIds.add(itemId);
    if (result.data.continuation === null) {
      return { outcome: "complete", itemIds };
    }
    if (
      result.data.itemRefs.length === 0 ||
      seenContinuations.has(result.data.continuation) ||
      scannedIds >= FRESHRSS_SYNC_STATE_ID_CAP
    ) {
      return { outcome: "partial", itemIds };
    }
    seenContinuations.add(result.data.continuation);
    continuation = result.data.continuation;
  }
  return { outcome: "partial", itemIds };
}

async function reconcileReadStateAndCheckpoints(
  client: FreshRssSyncClient,
  syncState: FreshRssSyncAccumulator,
  owner: FreshRssSyncOwner,
): Promise<"complete" | "partial" | "credentials-rejected"> {
  if (syncState.articleBindings.length === 0) {
    for (const subscriptionId of syncState.pendingCheckpointSubscriptionIds) {
      upsertCheckpoint(syncState.checkpoints, subscriptionId);
    }
    return "complete";
  }

  const readScan = await scanReadStateIds(
    client,
    FRESHRSS_READ_STATE_STREAM,
    owner,
  );
  if (readScan.outcome === "credentials-rejected") return readScan.outcome;
  const unreadScan = await scanReadStateIds(
    client,
    FRESHRSS_UNREAD_STATE_STREAM,
    owner,
  );
  if (unreadScan.outcome === "credentials-rejected") return unreadScan.outcome;
  if (readScan.outcome !== "complete" || unreadScan.outcome !== "complete") {
    return "partial";
  }

  for (const binding of syncState.articleBindings) {
    const remoteIsRead = readScan.itemIds.has(binding.remoteArticleId);
    const remoteIsUnread = unreadScan.itemIds.has(binding.remoteArticleId);
    if (remoteIsRead === remoteIsUnread) continue;
    const article = syncState.feeds
      .find((feed) => feed.feedId === binding.feedId)
      ?.items.find((item) => item.guid === binding.guid);
    if (article && article.read !== remoteIsRead) {
      article.read = remoteIsRead;
      syncState.settingsChanged = true;
    }
  }
  for (const subscriptionId of syncState.pendingCheckpointSubscriptionIds) {
    upsertCheckpoint(syncState.checkpoints, subscriptionId);
  }
  return "complete";
}

type FreshRssMutationFlushOutcome =
  "complete" | "credentials-rejected" | "scope-mismatch" | "server-unavailable";

type FreshRssMutationDispatchOutcome =
  | FreshRssMutationOutcome
  | { outcome: "credentials-rejected" }
  | { outcome: "scope-mismatch" }
  | { outcome: "server-unavailable" };

function waitForRetry(delayMs: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      signal.removeEventListener("abort", finish);
      resolve();
    };
    const timeout = window.setTimeout(finish, delayMs);
    signal.addEventListener("abort", finish, { once: true });
    if (signal.aborted) finish();
  });
}

async function dispatchReadStateMutation(input: {
  client: FreshRssSyncClient;
  remoteArticleIds: string[];
  read: boolean;
  owner: FreshRssSyncOwner;
  refreshAuthentication: () => Promise<FreshRssAuthRefreshOutcome>;
  waitForRetry(delayMs: number, signal: AbortSignal): Promise<void>;
  retryJitter(): number;
}): Promise<FreshRssMutationDispatchOutcome> {
  let transientRetryIndex = 0;

  const waitAfterTransientFailure = async (): Promise<boolean> => {
    const baseDelay = FRESHRSS_MUTATION_RETRY_DELAYS_MS[transientRetryIndex];
    if (baseDelay === undefined) return false;
    transientRetryIndex += 1;
    const jitter = Math.floor(
      Math.max(0, Math.min(1, input.retryJitter())) *
        FRESHRSS_MUTATION_RETRY_JITTER_MS,
    );
    input.owner.throwIfInactive();
    await input.waitForRetry(baseDelay + jitter, input.owner.signal);
    input.owner.throwIfInactive();
    return true;
  };

  while (true) {
    input.owner.throwIfInactive();
    const tokenResult: FreshRssModificationTokenOutcome =
      await input.client.getModificationToken();
    input.owner.throwIfInactive();
    if (tokenResult.outcome === "auth-rejected") {
      const refreshed = await input.refreshAuthentication();
      input.owner.throwIfInactive();
      if (refreshed !== "refreshed") return { outcome: refreshed };
      continue;
    }
    if (tokenResult.outcome === "transient-error") {
      if (await waitAfterTransientFailure()) continue;
      return { outcome: "transient-error" };
    }
    if (tokenResult.outcome !== "ok") {
      return { outcome: "unavailable" };
    }

    const result = await input.client.updateReadState(
      input.remoteArticleIds,
      input.read,
      tokenResult.data,
    );
    input.owner.throwIfInactive();
    if (result.outcome === "auth-rejected") {
      const refreshed = await input.refreshAuthentication();
      input.owner.throwIfInactive();
      if (refreshed !== "refreshed") return { outcome: refreshed };
      continue;
    }
    if (result.outcome === "transient-error") {
      if (await waitAfterTransientFailure()) continue;
    }
    return result;
  }
}

async function flushPendingReadMutations(input: {
  client: FreshRssSyncClient;
  repository: Pick<FreshRssConnectionScopeRepository, "read" | "write">;
  scope: FreshRssConnectionScope;
  pending: unknown[];
  owner: FreshRssSyncOwner;
  refreshAuthentication: () => Promise<FreshRssAuthRefreshOutcome>;
  waitForRetry: (delayMs: number, signal: AbortSignal) => Promise<void>;
  retryJitter: () => number;
}): Promise<FreshRssMutationFlushOutcome> {
  const pending = input.pending.filter(
    (value): value is FreshRssPendingReadMutation =>
      isFreshRssPendingReadMutation(value) &&
      value.retryDisposition !== "manual",
  );
  if (pending.length === 0) return "complete";

  for (let offset = 0; offset < pending.length; offset += 50) {
    const batch = pending.slice(offset, offset + 50);
    for (const read of [true, false]) {
      const mutations = batch.filter(
        (mutation) => mutation.desiredState === read,
      );
      if (mutations.length === 0) continue;
      input.owner.throwIfInactive();
      const result = await dispatchReadStateMutation({
        client: input.client,
        remoteArticleIds: mutations.map((mutation) => mutation.remoteArticleId),
        read,
        owner: input.owner,
        refreshAuthentication: input.refreshAuthentication,
        waitForRetry: input.waitForRetry,
        retryJitter: input.retryJitter,
      });
      if (result.outcome === "credentials-rejected") {
        return "credentials-rejected";
      }
      if (result.outcome === "scope-mismatch") return "scope-mismatch";
      if (result.outcome === "server-unavailable") {
        return "server-unavailable";
      }

      const operationIds = new Set(
        mutations.map((mutation) => mutation.operationId),
      );
      const saved = await withFreshRssSidecarMutationLock(async () => {
        const current = await input.repository.read(input.scope);
        if (!current) return false;
        const currentPending = current.pendingFacetMutations;
        if (result.outcome === "ok") {
          await input.repository.write({
            ...current,
            pendingFacetMutations: currentPending.filter(
              (value) =>
                !isFreshRssPendingReadMutation(value) ||
                !operationIds.has(value.operationId),
            ),
          });
          return true;
        }
        await input.repository.write({
          ...current,
          pendingFacetMutations: currentPending.map((value) => {
            if (
              !isFreshRssPendingReadMutation(value) ||
              !operationIds.has(value.operationId)
            ) {
              return value;
            }
            return {
              ...value,
              attemptCount: value.attemptCount + 1,
              lastError:
                result.outcome === "terminal-error"
                  ? `FreshRSS rejected the read-state update (HTTP ${result.status}).`
                  : result.outcome === "transient-error"
                    ? "FreshRSS did not accept the read-state update after transient retries."
                    : "FreshRSS did not acknowledge the read-state update.",
              ...(result.outcome === "terminal-error"
                ? { retryDisposition: "manual" as const }
                : {}),
            } satisfies FreshRssPendingReadMutation;
          }),
        });
        return true;
      });
      if (!saved) return "server-unavailable";
      if (result.outcome !== "ok") return "server-unavailable";
    }
  }
  return "complete";
}

function applyPendingReadOverrides(
  feeds: Feed[],
  bindings: FreshRssArticleBinding[],
  pendingValues: unknown[],
): boolean {
  const pendingByRemoteId = new Map<string, FreshRssPendingReadMutation>();
  for (const value of pendingValues) {
    if (isFreshRssPendingReadMutation(value)) {
      pendingByRemoteId.set(value.remoteArticleId, value);
    }
  }

  let changed = false;
  for (const binding of bindings) {
    const pending = pendingByRemoteId.get(binding.remoteArticleId);
    if (!pending) continue;
    const article = feeds
      .find((feed) => feed.feedId === binding.feedId)
      ?.items.find((item) => item.guid === binding.guid);
    if (!article || article.read === pending.desiredState) continue;
    article.read = pending.desiredState;
    changed = true;
  }
  return changed;
}
