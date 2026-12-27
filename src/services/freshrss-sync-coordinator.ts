import { clearFeedImportState } from "../utils/feed-import-status";
import type {
  Feed,
  FeedItem,
  FreshRssConnectionStatus,
  RssDashboardSettings,
} from "../types/types";
import { getDefaultItemLimit } from "../utils/mobile-settings";
import { normalizeUrlForComparison } from "../utils/url-utils";
import {
  applyFeedRetentionLimits,
  mergeFeedHistoryItems,
  retentionProtectionsOf,
} from "./feed-parser";
import type {
  FreshRssConnectionScope,
  FreshRssCredentialBundle,
  FreshRssHttpClient,
} from "./freshrss-connection-service";
import {
  FreshRssConnectionScopeRepository,
  type FreshRssArticleBinding,
  type FreshRssFeedBinding,
  type FreshRssHeadMarker,
  type FreshRssSidecarFile,
  type FreshRssSyncContinuation,
  type FreshRssSyncCheckpoint,
} from "./freshrss-connection-scope-repository";
import type {
  FreshRssSyncClient,
  FreshRssRemoteArticle,
  FreshRssSubscription,
} from "./freshrss-sync-client";
import {
  pullSubscriptionHistory,
  readPullPosition,
  writePullPosition,
  type FreshRssPullPosition,
} from "./freshrss-history-pull";
import {
  exchangeArticleStates,
  type FreshRssStateExchange,
} from "./freshrss-article-state-exchange";
import { openFreshRssSession } from "./freshrss-session";
import type { FreshRssStatePort } from "./freshrss-two-way-sync";
import type { ArrivedArticle } from "./playback-queue-service";
import { getMetadataPath } from "./metadata-location";
import { articleStateFromItem } from "./user-state-journal";

export interface FreshRssSyncOwner {
  signal: AbortSignal;
  beginCommit(): void;
  throwIfInactive(): void;
}

export interface FreshRssStateExchangeSummary {
  outcome: FreshRssStateExchange["outcome"];
  sentCount: number;
  receivedCount: number;
  goneCount: number;
  unsentCount: number;
}

export type FreshRssSyncOutcome =
  | {
      outcome: "synced";
      createdFeedCount: number;
      linkedFeedCount: number;
      ambiguousSubscriptionCount: number;
      ambiguousArticleCount: number;
      failedFeedCount: number;
      limitedFeedCount: number;
      importedArticleCount: number;
      /** New episodes added to the playback queue; absent when none. */
      queuedCount?: number;
      partial: boolean;
      /** Only present while two-way sync is on. */
      articleStates?: FreshRssStateExchangeSummary;
    }
  | { outcome: "incomplete" }
  | { outcome: "credentials-rejected" }
  | { outcome: "scope-mismatch" }
  | { outcome: "server-unavailable" }
  | { outcome: "storage-migration-required" }
  | { outcome: "connection-required" }
  | { outcome: "test-required" }
  | { outcome: "credentials-unavailable" }
  | { outcome: "secret-read-error" }
  | { outcome: "storage-failed" }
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
  readOrphanFeedItems?: (
    feedId: string,
    expectedFeedUrl: string,
  ) => Promise<FeedItem[] | null>;
  /** Adds new episodes to the playback queue; returns how many (#2309). */
  autoQueue?: (arrived: readonly ArrivedArticle[]) => number;
  /** Present while two-way sync of article states is on. */
  statePort?: FreshRssStatePort;
}

interface FreshRssSyncAccumulator {
  feeds: Feed[];
  feedBindings: FreshRssFeedBinding[];
  articleBindings: FreshRssArticleBinding[];
  checkpoints: FreshRssSyncCheckpoint[];
  continuations: FreshRssSyncContinuation[];
  headMarkers: FreshRssHeadMarker[];
  createdFeedCount: number;
  linkedFeedCount: number;
  ambiguousSubscriptionCount: number;
  ambiguousArticleCount: number;
  failedFeedCount: number;
  limitedFeedCount: number;
  importedArticleCount: number;
  arrived: readonly ArrivedArticle[];
  partial: boolean;
  settingsChanged: boolean;
  changedFeedIds: Set<string>;
}

type FreshRssSubscriptionResult =
  | "complete"
  | "failed"
  | "limited"
  | "ambiguous-subscription"
  | "ambiguous-article"
  | "credentials-rejected";

type FreshRssArticleIdentity =
  { kind: "new" } | { kind: "matched"; item: FeedItem } | { kind: "ambiguous" };

function cloneSyncAccumulator(
  state: FreshRssSyncAccumulator,
): FreshRssSyncAccumulator {
  return {
    ...state,
    feeds: state.feeds.map((feed) => ({ ...feed, items: [...feed.items] })),
    feedBindings: state.feedBindings.map((binding) => ({ ...binding })),
    articleBindings: state.articleBindings.map((binding) => ({ ...binding })),
    checkpoints: state.checkpoints.map((checkpoint) => ({ ...checkpoint })),
    continuations: state.continuations.map((continuation) => ({
      ...continuation,
    })),
    headMarkers: state.headMarkers.map((marker) => ({ ...marker })),
    changedFeedIds: new Set(state.changedFeedIds),
  };
}

function createFeedId(): string {
  const randomUuid = window.crypto?.randomUUID?.();
  return (
    randomUuid ||
    `feed-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  );
}

function toFeedItem(
  article: FreshRssRemoteArticle,
  feed: Feed,
  usesServerState: boolean,
): FeedItem {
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
    read: usesServerState && article.state.read,
    ...(usesServerState && article.state.starred ? { starred: true } : {}),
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
    continuations: (sidecar.continuations ?? []).map((continuation) => ({
      ...continuation,
    })),
    headMarkers: (sidecar.headMarkers ?? []).map((marker) => ({ ...marker })),
  };
}

/**
 * Makes FreshRSS the feed's only fetch source. A failed or interrupted direct
 * import no longer applies, so its state is dropped too. Returns whether the
 * feed changed.
 */
function claimFeedForFreshRss(feed: Feed): boolean {
  const hadImportState = clearFeedImportState(feed);
  const changed = hadImportState || feed.excludeFromRefresh !== true;
  feed.excludeFromRefresh = true;
  return changed;
}

function resolveFeedForSubscription(
  subscription: FreshRssSubscription,
  feeds: Feed[],
  bindings: FreshRssFeedBinding[],
  settings: RssDashboardSettings,
  canReuseStaleFeedId: boolean,
):
  | {
      kind: "linked";
      feedId: string;
      changed: boolean;
      staleFeedId?: string;
    }
  | { kind: "created"; feedId: string; staleFeedId?: string }
  | { kind: "ambiguous" } {
  const bindingIndex = bindings.findIndex(
    (candidate) =>
      candidate.remoteSubscriptionId === subscription.remoteSubscriptionId,
  );
  let staleFeedId: string | undefined;
  if (bindingIndex >= 0) {
    const binding = bindings[bindingIndex];
    if (!binding) return { kind: "ambiguous" };
    const feed = feeds.find((candidate) => candidate.feedId === binding.feedId);
    if (feed) {
      const changed = claimFeedForFreshRss(feed);
      return { kind: "linked", feedId: binding.feedId, changed };
    }
    staleFeedId = binding.feedId;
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
    const changed = claimFeedForFreshRss(feed) || !feed.feedId;
    const feedId = feed.feedId ?? createFeedId();
    feed.feedId = feedId;
    bindings.push({
      feedId,
      remoteSubscriptionId: subscription.remoteSubscriptionId,
    });
    return {
      kind: "linked",
      feedId,
      changed,
      ...(staleFeedId ? { staleFeedId } : {}),
    };
  }

  const shouldReuseStaleFeedId = Boolean(
    canReuseStaleFeedId &&
    staleFeedId &&
    /^[A-Za-z0-9_-]+$/.test(staleFeedId) &&
    !feeds.some((candidate) => candidate.feedId === staleFeedId),
  );
  const feedId = shouldReuseStaleFeedId
    ? (staleFeedId ?? createFeedId())
    : createFeedId();
  const feed: Feed = {
    feedId,
    title: subscription.title,
    url: subscription.url,
    folder: settings.media.defaultRssFolder || "RSS",
    items: [],
    lastUpdated: Date.now(),
    autoDeleteDuration: settings.defaultAutoDeleteDuration,
    maxItemsLimit: getDefaultItemLimit(settings),
    // Loading adds this default. Without it here, a synced device that loaded
    // the file seems to have edited the feed (#2271).
    keywordRules: {
      overrideGlobalRules: false,
      includeLogic: "AND",
      rules: [],
    },
    excludeFromRefresh: true,
  };
  feeds.push(feed);
  bindings.push({
    feedId,
    remoteSubscriptionId: subscription.remoteSubscriptionId,
  });
  return {
    kind: "created",
    feedId,
    ...(staleFeedId ? { staleFeedId } : {}),
  };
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

async function recoverStaleFeedItems(
  staleFeedId: string,
  replacementFeedId: string,
  feed: Feed,
  state: FreshRssSyncAccumulator,
  orphanItems: FeedItem[] | null,
  owner: FreshRssSyncOwner,
): Promise<void> {
  owner.throwIfInactive();
  const orphanGuids = new Set(orphanItems?.map((item) => item.guid) ?? []);
  const retainedBindings = state.articleBindings.filter(
    (binding) =>
      binding.feedId === staleFeedId &&
      orphanItems !== null &&
      orphanGuids.has(binding.guid),
  );
  state.articleBindings = [
    ...state.articleBindings.filter(
      (binding) => binding.feedId !== staleFeedId,
    ),
    ...retainedBindings.map((binding) => ({
      ...binding,
      feedId: replacementFeedId,
    })),
  ];
  if (orphanItems !== null && orphanItems.length > 0) {
    feed.items = mergeFeedHistoryItems(feed.items, orphanItems);
    state.settingsChanged = true;
    state.changedFeedIds.add(replacementFeedId);
  }
}

function recordPullProgress(
  state: FreshRssSyncAccumulator,
  remoteSubscriptionId: string,
  pull: { position: FreshRssPullPosition; backlogFailed: boolean },
): FreshRssSubscriptionResult {
  writePullPosition(state, remoteSubscriptionId, pull.position);
  if (pull.backlogFailed) return "failed";
  if (pull.position.gaps.length > 0) return "limited";
  upsertCheckpoint(state.checkpoints, remoteSubscriptionId);
  return "complete";
}

function recordSubscriptionResult(
  state: FreshRssSyncAccumulator,
  result: FreshRssSubscriptionResult,
): void {
  switch (result) {
    case "complete":
    case "credentials-rejected":
      return;
    case "failed":
      state.failedFeedCount++;
      break;
    case "limited":
      state.limitedFeedCount++;
      break;
    case "ambiguous-subscription":
      state.ambiguousSubscriptionCount++;
      break;
    case "ambiguous-article":
      state.ambiguousArticleCount++;
      break;
  }
  state.partial = true;
}

function resolveArticleIdentity(
  article: FreshRssRemoteArticle,
  feed: Feed,
  localItemsByLink: ReadonlyMap<string, FeedItem[]>,
): FreshRssArticleIdentity {
  const linkKey = article.link ? normalizeUrlForComparison(article.link) : null;
  const linkMatches = linkKey ? (localItemsByLink.get(linkKey) ?? []) : [];
  if (linkMatches.length > 1) return { kind: "ambiguous" };

  const exactMatches = feed.items.filter((item) => item.guid === article.guid);
  if (exactMatches.length === 1) {
    if (
      linkMatches.length === 1 &&
      linkMatches[0]?.guid !== exactMatches[0]?.guid
    ) {
      return { kind: "ambiguous" };
    }
    return { kind: "matched", item: exactMatches[0]! };
  }
  if (exactMatches.length > 1) return { kind: "ambiguous" };

  if (linkMatches.length === 1) {
    return { kind: "matched", item: linkMatches[0]! };
  }
  return linkMatches.length > 1 ? { kind: "ambiguous" } : { kind: "new" };
}

function prepareImportedArticles(
  articles: readonly FreshRssRemoteArticle[],
  feed: Feed,
  usesServerState: boolean,
): {
  articles: FreshRssRemoteArticle[];
  items: FeedItem[];
  ambiguous: boolean;
} {
  const localItemsByLink = new Map<string, FeedItem[]>();
  for (const item of feed.items) {
    const key =
      typeof item.link === "string"
        ? normalizeUrlForComparison(item.link)
        : null;
    if (!key) continue;
    const matches = localItemsByLink.get(key) ?? [];
    matches.push(item);
    localItemsByLink.set(key, matches);
  }

  const claimedLocalGuids = new Set<string>();
  const importableArticles: FreshRssRemoteArticle[] = [];
  let ambiguous = false;
  for (const article of articles) {
    const identity = resolveArticleIdentity(article, feed, localItemsByLink);
    if (identity.kind === "ambiguous") {
      ambiguous = true;
      continue;
    }
    if (identity.kind === "matched") {
      if (claimedLocalGuids.has(identity.item.guid)) {
        ambiguous = true;
        continue;
      }
      claimedLocalGuids.add(identity.item.guid);
      importableArticles.push({ ...article, guid: identity.item.guid });
    } else {
      importableArticles.push(article);
    }
  }

  const items = importableArticles.map((article) => {
    const item = toFeedItem(article, feed, usesServerState);
    const existing = feed.items.find(
      (candidate) => candidate.guid === item.guid,
    );
    if (existing) {
      const { read, starred } = item;
      Object.assign(item, articleStateFromItem(existing));
      // An article this vault had before its feed was linked keeps its marks
      // and gains the server's.
      if (read) item.read = true;
      if (starred) item.starred = true;
    }
    return item;
  });
  return { articles: importableArticles, items, ambiguous };
}

function feedKey(feed: Feed): string {
  return feed.feedId ?? feed.url;
}

/**
 * The pulled feed list with what the user added or deleted since the pull
 * started. Without it the save would undo that, and record it as the user's own
 * delete or restore on every device (#2259).
 */
function withFeedsChangedMeanwhile(
  pulled: readonly Feed[],
  startKeys: ReadonlySet<string>,
  current: readonly Feed[],
): Feed[] {
  const currentKeys = new Set(current.map(feedKey));
  const pulledKeys = new Set(pulled.map(feedKey));
  return [
    ...pulled.filter(
      (feed) => !startKeys.has(feedKey(feed)) || currentKeys.has(feedKey(feed)),
    ),
    ...current.filter(
      (feed) => !startKeys.has(feedKey(feed)) && !pulledKeys.has(feedKey(feed)),
    ),
  ];
}

async function commitFreshRssSync(input: {
  settings: RssDashboardSettings;
  /** The feeds listed when the pull started. */
  startKeys: ReadonlySet<string>;
  sidecar: FreshRssSidecarFile;
  nextSidecar: FreshRssSidecarFile;
  nextFeeds: Feed[];
  settingsChanged: boolean;
  previousLastSuccessfulPullAt?: number;
  previousStatus?: FreshRssConnectionStatus;
  isConfigurationCurrent(): boolean;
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
  const originalFeeds = input.settings.feeds;
  try {
    if (input.settingsChanged) {
      input.settings.feeds = withFeedsChangedMeanwhile(
        input.nextFeeds,
        input.startKeys,
        originalFeeds,
      );
      settingsWriteAttempted = true;
      await input.saveSettings();
      const { feeds } = input.settings;
      await input.verifyPersistedFeeds(
        input.changedFeeds.filter((feed) =>
          feeds.some((listed) => listed.feedId === feed.feedId),
        ),
      );
    }
    // Persist and verify article shards before recording bindings or
    // checkpoints. After a crash between these writes, a retry can merge the
    // already-persisted articles by guid without duplicating them.
    sidecarWriteAttempted = true;
    await input.sidecarRepository.write(input.nextSidecar);
  } catch (error) {
    if (settingsWriteAttempted) {
      input.settings.feeds = originalFeeds;
      if (input.settings.freshRss && input.isConfigurationCurrent()) {
        input.settings.freshRss.lastSuccessfulPullAt =
          input.previousLastSuccessfulPullAt;
        if (
          input.previousStatus &&
          input.settings.freshRss.status === "connected"
        ) {
          input.settings.freshRss.status = input.previousStatus;
        }
      }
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

/** A pull may only record state on the configuration it started with. */
function createConfigurationGuard(
  settings: RssDashboardSettings,
  endpoint: string,
): () => boolean {
  const credentialReference = settings.freshRss?.credentialReference;
  return () =>
    settings.freshRss?.endpoint === endpoint &&
    settings.freshRss.credentialReference === credentialReference;
}

/**
 * A pull that authenticated, matched the stored account and listed the
 * subscriptions proves the server is reachable again, so a saved
 * "server-unavailable" no longer holds. Returns the status to restore if the
 * commit fails, or undefined when nothing was changed.
 */
function recoverUnavailableStatus(
  settings: RssDashboardSettings,
  isConfigurationCurrent: () => boolean,
): FreshRssConnectionStatus | undefined {
  const freshRss = settings.freshRss;
  if (freshRss?.status !== "server-unavailable" || !isConfigurationCurrent()) {
    return undefined;
  }
  freshRss.status = "connected";
  return "server-unavailable";
}

/** Copies the stored state so a failed pull leaves the originals untouched. */
function createSyncAccumulator(
  settings: RssDashboardSettings,
  sidecar: FreshRssSidecarFile,
): FreshRssSyncAccumulator {
  return {
    feeds: settings.feeds.map((feed) => ({
      ...feed,
      items: [...feed.items],
    })),
    feedBindings: sidecar.feedBindings.map((binding) => ({ ...binding })),
    articleBindings: sidecar.articleBindings.map((binding) => ({
      ...binding,
    })),
    checkpoints: sidecar.checkpoints.map((checkpoint) => ({ ...checkpoint })),
    continuations: (sidecar.continuations ?? []).map((continuation) => ({
      ...continuation,
    })),
    headMarkers: (sidecar.headMarkers ?? []).map((marker) => ({
      ...marker,
    })),
    createdFeedCount: 0,
    linkedFeedCount: 0,
    ambiguousSubscriptionCount: 0,
    ambiguousArticleCount: 0,
    failedFeedCount: 0,
    limitedFeedCount: 0,
    importedArticleCount: 0,
    arrived: [],
    partial: false,
    settingsChanged: false,
    changedFeedIds: new Set(),
  };
}

function isPullComplete(state: FreshRssSyncAccumulator): boolean {
  return (
    state.failedFeedCount === 0 &&
    state.ambiguousSubscriptionCount === 0 &&
    state.ambiguousArticleCount === 0 &&
    state.limitedFeedCount === 0
  );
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
    const isConfigurationCurrent = createConfigurationGuard(
      settings,
      input.endpoint,
    );

    const session = await openFreshRssSession(this.deps.httpClient, input);
    if (session.outcome !== "open") return session;
    const { client } = session;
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

    const startKeys = new Set(settings.feeds.map(feedKey));
    const syncState = createSyncAccumulator(settings, sidecar);
    const previousLastSuccessfulPullAt =
      settings.freshRss?.lastSuccessfulPullAt;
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
      recordSubscriptionResult(syncState, result);
    }

    const exchange = await this.exchangeStates(client, syncState, owner);

    if (
      isPullComplete(syncState) &&
      settings.freshRss &&
      isConfigurationCurrent()
    ) {
      settings.freshRss.lastSuccessfulPullAt = Date.now();
      syncState.settingsChanged = true;
    }

    const previousStatus = recoverUnavailableStatus(
      settings,
      isConfigurationCurrent,
    );
    if (previousStatus) syncState.settingsChanged = true;

    owner.throwIfInactive();
    // Nothing may wait between this and the commit, or a click could get lost.
    if (exchange && this.deps.statePort?.apply(syncState.feeds, exchange)) {
      syncState.settingsChanged = true;
    }
    await commitFreshRssSync({
      settings,
      startKeys,
      sidecar: cloneSidecar(sidecar),
      nextSidecar: {
        ...cloneSidecar(sidecar),
        scope: input.scope,
        feedBindings: syncState.feedBindings,
        articleBindings: syncState.articleBindings,
        checkpoints: syncState.checkpoints,
        continuations: syncState.continuations,
        headMarkers: syncState.headMarkers,
      },
      nextFeeds: syncState.feeds,
      settingsChanged: syncState.settingsChanged,
      previousLastSuccessfulPullAt,
      previousStatus,
      isConfigurationCurrent,
      changedFeeds: syncState.feeds.filter(
        (feed) => feed.feedId && syncState.changedFeedIds.has(feed.feedId),
      ),
      saveSettings: this.deps.saveSettings,
      verifyPersistedFeeds: this.deps.verifyPersistedFeeds,
      sidecarRepository: this.deps.sidecarRepository,
      owner,
    });
    const articleStates = exchange && (await this.finishExchange(exchange));
    const queuedCount = await this.queueArrived(syncState.arrived);

    return {
      outcome: "synced",
      createdFeedCount: syncState.createdFeedCount,
      linkedFeedCount: syncState.linkedFeedCount,
      ambiguousSubscriptionCount: syncState.ambiguousSubscriptionCount,
      ambiguousArticleCount: syncState.ambiguousArticleCount,
      failedFeedCount: syncState.failedFeedCount,
      limitedFeedCount: syncState.limitedFeedCount,
      importedArticleCount: syncState.importedArticleCount,
      partial: syncState.partial,
      ...(queuedCount > 0 ? { queuedCount } : {}),
      ...(articleStates ? { articleStates } : {}),
    };
  }

  /** Waits for the commit, because a failed one takes the articles back. */
  private async queueArrived(
    arrived: readonly ArrivedArticle[],
  ): Promise<number> {
    const count = this.deps.autoQueue?.(arrived) ?? 0;
    if (count > 0) {
      try {
        await this.deps.saveSettings();
      } catch (error) {
        // The pull itself is saved, and the next save writes the queue.
        console.error("[RSS Dashboard] Could not save the queue:", error);
      }
    }
    return count;
  }

  /** Null while two-way sync is off. Sends changes, but applies none here. */
  private async exchangeStates(
    client: FreshRssSyncClient,
    syncState: FreshRssSyncAccumulator,
    owner: FreshRssSyncOwner,
  ): Promise<FreshRssStateExchange | null> {
    const { statePort } = this.deps;
    if (!statePort) return null;
    const { unsent, seen } = await statePort.load();
    owner.throwIfInactive();
    return exchangeArticleStates({
      client,
      feeds: syncState.feeds,
      articleBindings: syncState.articleBindings,
      unsent,
      seen,
      throwIfInactive: () => owner.throwIfInactive(),
    });
  }

  private async finishExchange(
    exchange: FreshRssStateExchange,
  ): Promise<FreshRssStateExchangeSummary> {
    try {
      await this.deps.statePort?.finish(exchange);
    } catch (error) {
      // Harmless: the next refresh sends and compares the same states again.
      console.error(
        "[RSS Dashboard] The FreshRSS exchange could not be recorded:",
        error,
      );
    }
    return {
      outcome: exchange.outcome,
      sentCount: exchange.sentCount,
      receivedCount: exchange.received.length,
      goneCount: exchange.goneCount,
      unsentCount: this.deps.statePort?.countUnsent() ?? 0,
    };
  }

  private async syncSubscription(
    subscription: FreshRssSubscription,
    client: FreshRssSyncClient,
    syncState: FreshRssSyncAccumulator,
    settings: RssDashboardSettings,
    owner: FreshRssSyncOwner,
  ): Promise<FreshRssSubscriptionResult> {
    const targetState = syncState;
    syncState = cloneSyncAccumulator(syncState);
    const priorBinding = syncState.feedBindings.find(
      (binding) =>
        binding.remoteSubscriptionId === subscription.remoteSubscriptionId,
    );
    const staleFeedId =
      priorBinding &&
      !syncState.feeds.some((feed) => feed.feedId === priorBinding.feedId)
        ? priorBinding.feedId
        : undefined;
    const orphanItems = staleFeedId
      ? ((await this.deps.readOrphanFeedItems?.(
          staleFeedId,
          subscription.url,
        )) ?? null)
      : null;
    owner.throwIfInactive();
    const resolution = resolveFeedForSubscription(
      subscription,
      syncState.feeds,
      syncState.feedBindings,
      settings,
      orphanItems !== null,
    );
    if (resolution.kind === "ambiguous") {
      return "ambiguous-subscription";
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

    // A position describes the feed it was pulled into, so a new or replaced
    // local feed starts again from the newest article.
    if (!priorBinding || staleFeedId) {
      writePullPosition(syncState, subscription.remoteSubscriptionId, {
        headArticleId: null,
        gaps: [],
      });
    }
    if (resolution.staleFeedId) {
      await recoverStaleFeedItems(
        resolution.staleFeedId,
        feedId,
        feed,
        syncState,
        orphanItems,
        owner,
      );
    }

    const pullResult = await pullSubscriptionHistory({
      remoteSubscriptionId: subscription.remoteSubscriptionId,
      client,
      articleBindings: syncState.articleBindings.filter(
        (binding) => binding.feedId === feedId,
      ),
      position: readPullPosition(syncState, subscription.remoteSubscriptionId),
      throwIfInactive: () => owner.throwIfInactive(),
    });
    if (pullResult.outcome !== "ok") return pullResult.outcome;

    const prepared = prepareImportedArticles(
      pullResult.articles,
      feed,
      this.deps.statePort !== undefined,
    );
    const newItems = prepared.items;
    const heldGuids = new Set(feed.items.map((item) => item.guid));
    const updatedFeed = applyFeedRetentionLimits(
      {
        ...feed,
        items: mergeFeedHistoryItems(feed.items, newItems),
        lastUpdated: newItems.length > 0 ? Date.now() : feed.lastUpdated,
      },
      {
        protections: retentionProtectionsOf(settings),
        useFirstSeenDateFallback: settings.useFirstSeenDateFallback,
      },
    );
    syncState.feeds[feedIndex] = updatedFeed;

    for (const article of prepared.articles) {
      syncState.articleBindings.push({
        feedId,
        guid: article.guid,
        remoteArticleId: article.remoteArticleId,
      });
    }
    if (newItems.length > 0) {
      const arrived = updatedFeed.items
        .filter((item) => !heldGuids.has(item.guid))
        .map(({ guid }) => ({ feedUrl: updatedFeed.url, guid }));
      syncState.importedArticleCount += arrived.length;
      syncState.arrived = [...syncState.arrived, ...arrived];
      syncState.settingsChanged = true;
      syncState.changedFeedIds.add(feedId);
    }

    if (prepared.ambiguous) {
      Object.assign(targetState, syncState);
      return "ambiguous-article";
    }
    const result = recordPullProgress(
      syncState,
      subscription.remoteSubscriptionId,
      pullResult,
    );
    Object.assign(targetState, syncState);
    return result;
  }
}
