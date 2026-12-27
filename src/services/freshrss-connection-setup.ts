import { normalizePath, type App } from "obsidian";
import type {
  Feed,
  FreshRssConnectionStatus,
  FreshRssSettings,
  RssDashboardSettings,
} from "../types/types";
import {
  ensureMetadataFolderExists,
  getMetadataPath,
} from "./metadata-location";
import {
  canPullFreshRss,
  testFreshRssConnection,
} from "./freshrss-connection-manager";
import {
  canonicalizeFreshRssEndpoint,
  parseCredentialBundle,
  FreshRssConnectionService,
} from "./freshrss-connection-service";
import { FreshRssConnectionScopeRepository } from "./freshrss-connection-scope-repository";
import { comparableFromText } from "./own-write-record";
import {
  createComparableFeedShardJson,
  getFeedShardPath,
} from "./feed-storage-shard";
import { isRecord } from "./freshrss-type-guards";
import {
  FreshRssSyncCoordinator,
  type FreshRssSyncOutcome,
  type FreshRssSyncOwner,
} from "./freshrss-sync-coordinator";
import { createFreshRssHttpClient } from "./freshrss-request-url-client";
import {
  planFirstExchange,
  type FreshRssFirstExchangePlan,
} from "./freshrss-article-state-exchange";
import type {
  FreshRssConnectionScope,
  FreshRssCredentialBundle,
} from "./freshrss-connection-service";
import { openFreshRssSession } from "./freshrss-session";
import type { FreshRssTwoWaySync } from "./freshrss-two-way-sync";
import type { ArrivedArticle } from "./playback-queue-service";

type ScopeRepository = Pick<
  FreshRssConnectionScopeRepository,
  "activate" | "readActiveScope" | "read" | "write"
>;

interface PullContext {
  endpoint: string;
  credentials: FreshRssCredentialBundle;
  scope: FreshRssConnectionScope;
  sidecarRepository: ScopeRepository;
}

export type FreshRssTwoWayComparison =
  | {
      outcome: "compared";
      scope: FreshRssConnectionScope;
      plan: FreshRssFirstExchangePlan;
    }
  | { outcome: "not-pulled" }
  | { outcome: "too-many" }
  | Exclude<FreshRssSyncOutcome, { outcome: "synced" }>;

export class FreshRssConnectionSetup {
  private generation = 0;
  private scopeOperationTail: Promise<void> = Promise.resolve();

  constructor(
    private readonly app: App,
    private readonly getSettings: () => RssDashboardSettings,
    private readonly saveSettings: () => Promise<void>,
    private readonly readOrphanFeedItems?: (
      feedId: string,
      expectedFeedUrl: string,
    ) => Promise<Feed["items"] | null>,
    private readonly twoWay?: FreshRssTwoWaySync,
    private readonly autoQueue?: (arrived: readonly ArrivedArticle[]) => number,
  ) {}

  public async saveConfiguration(
    endpoint: string,
    credentialReference: string,
  ): Promise<void> {
    const normalizedEndpoint = endpoint.trim()
      ? canonicalizeFreshRssEndpoint(endpoint)
      : "";
    const settings = this.getSettings();
    const previous = settings.freshRss;
    const next: FreshRssSettings = {
      endpoint: normalizedEndpoint,
      credentialReference,
      status:
        previous?.endpoint === normalizedEndpoint &&
        previous.credentialReference === credentialReference
          ? previous.status
          : credentialReference
            ? "test-required"
            : "credentials-unconfigured",
    };
    settings.freshRss = next;
    this.generation += 1;
    try {
      await this.saveSettings();
    } catch (error) {
      if (settings.freshRss === next) {
        if (previous) settings.freshRss = previous;
        else delete settings.freshRss;
      }
      throw error;
    }
  }

  public async testConnection(): Promise<FreshRssConnectionStatus> {
    const pluginSettings = this.getSettings();
    const settings: FreshRssSettings = pluginSettings.freshRss ?? {
      endpoint: "",
      credentialReference: "",
      status: "credentials-unconfigured",
    };
    pluginSettings.freshRss ??= settings;
    const generation = ++this.generation;
    const metadataPath = getMetadataPath(pluginSettings);
    const storageMode = pluginSettings.storageMode;
    const metadataStorageMode = pluginSettings.metadataStorageMode;
    const metadataStorageFolder = pluginSettings.metadataStorageFolder;
    const metadataStorageSchemaVersion =
      pluginSettings.metadataStorageSchemaVersion;
    const isStorageReady =
      storageMode === "vault-shards-v2" &&
      metadataStorageMode === "vault-location" &&
      metadataStorageSchemaVersion >= 2 &&
      Boolean(metadataPath);
    const isCurrent = () => {
      const current = this.getSettings();
      return (
        generation === this.generation &&
        current === pluginSettings &&
        current.freshRss === settings &&
        current.storageMode === storageMode &&
        current.metadataStorageMode === metadataStorageMode &&
        current.metadataStorageFolder === metadataStorageFolder &&
        current.metadataStorageSchemaVersion === metadataStorageSchemaVersion &&
        getMetadataPath(current) === metadataPath
      );
    };
    if (!isStorageReady || !metadataPath) {
      if (isCurrent()) {
        settings.status = "storage-migration-required";
        await this.saveSettings();
      }
      return settings.status;
    }

    const sidecarPath = normalizePath(`${metadataPath}/freshrss-state.json`);
    const status = await testFreshRssConnection({
      settings,
      secretStorage: this.app.secretStorage,
      connectionService: new FreshRssConnectionService(
        createFreshRssHttpClient(),
      ),
      getScopeRepository: () =>
        this.createQueuedScopeRepository(sidecarPath, metadataPath, generation),
      ensureSidecarFolder: () =>
        ensureMetadataFolderExists(this.app, pluginSettings),
      saveSettings: this.saveSettings,
      isCurrent,
    });
    if (status === "connected" && isCurrent()) {
      const scope = await this.createQueuedScopeRepository(
        sidecarPath,
        metadataPath,
        generation,
      ).readActiveScope();
      if (scope) await this.twoWay?.turnOffForOtherAccount(scope);
    }
    return status;
  }

  public async syncNow(owner: FreshRssSyncOwner): Promise<FreshRssSyncOutcome> {
    const context = await this.preparePull(owner, true);
    if ("outcome" in context) return context;
    const { endpoint, credentials, scope, sidecarRepository } = context;
    const statePort = await this.createStatePort(scope, sidecarRepository);
    owner.throwIfInactive();

    const coordinator = new FreshRssSyncCoordinator({
      httpClient: createFreshRssHttpClient(),
      getSettings: this.getSettings,
      saveSettings: this.saveSettings,
      verifyPersistedFeeds: (feeds) => this.verifyPersistedFeeds(feeds),
      sidecarRepository,
      readOrphanFeedItems: (feedId, expectedFeedUrl) =>
        this.readOrphanFeedItems?.(feedId, expectedFeedUrl) ??
        Promise.resolve(null),
      ...(this.autoQueue ? { autoQueue: this.autoQueue } : {}),
      ...(statePort ? { statePort } : {}),
    });
    return coordinator.run({ endpoint, credentials, scope, owner });
  }

  /**
   * Compares article states before two-way sync is turned on. Sends nothing
   * and changes nothing.
   */
  public async compareForTwoWay(
    owner: FreshRssSyncOwner,
  ): Promise<FreshRssTwoWayComparison> {
    const context = await this.preparePull(owner, false);
    if ("outcome" in context) return context;
    const { scope, sidecarRepository } = context;
    const session = await openFreshRssSession(createFreshRssHttpClient(), {
      ...context,
      owner,
    });
    if (session.outcome !== "open") return session;
    let sidecar;
    try {
      sidecar = await sidecarRepository.read(scope);
    } catch {
      return { outcome: "storage-failed" };
    }
    owner.throwIfInactive();
    if (!sidecar) return { outcome: "scope-mismatch" };
    // Before the first pull no article is linked, so there is nothing to compare.
    if (sidecar.articleBindings.length === 0) return { outcome: "not-pulled" };
    const plan = await planFirstExchange({
      client: session.client,
      feeds: this.getSettings().feeds,
      articleBindings: sidecar.articleBindings,
      unsent: (await this.twoWay?.listUnsent(scope)) ?? [],
      throwIfInactive: () => owner.throwIfInactive(),
    });
    if ("outcome" in plan) {
      return plan.outcome === "too-many"
        ? { outcome: "too-many" }
        : { outcome: "server-unavailable" };
    }
    return { outcome: "compared", scope, plan };
  }

  private async createStatePort(
    scope: FreshRssConnectionScope,
    repository: ScopeRepository,
  ) {
    if (!this.twoWay || !this.getSettings().freshRssTwoWay) return undefined;
    // An unreadable link file stops the pull itself, with its own message.
    const sidecar = await repository.read(scope).catch(() => null);
    return this.twoWay.createPort(
      scope,
      new Set(sidecar?.feedBindings.map((binding) => binding.feedId)),
    );
  }

  /** Checks storage, credentials and the stored account, or says what is missing. */
  private async preparePull(
    owner: FreshRssSyncOwner,
    recordAttempt: boolean,
  ): Promise<
    PullContext | Exclude<FreshRssSyncOutcome, { outcome: "synced" }>
  > {
    owner.throwIfInactive();
    const pluginSettings = this.getSettings();
    const settings = pluginSettings.freshRss;
    const metadataPath = getMetadataPath(pluginSettings);
    const isStorageReady =
      pluginSettings.storageMode === "vault-shards-v2" &&
      pluginSettings.metadataStorageMode === "vault-location" &&
      pluginSettings.metadataStorageSchemaVersion >= 2 &&
      Boolean(metadataPath);
    if (!isStorageReady || !metadataPath) {
      return { outcome: "storage-migration-required" };
    }
    if (!settings?.endpoint) return { outcome: "connection-required" };
    if (!canPullFreshRss(settings.status)) {
      return settings.credentialReference
        ? { outcome: "test-required" }
        : { outcome: "connection-required" };
    }
    if (!settings.credentialReference) {
      return { outcome: "credentials-unavailable" };
    }

    if (recordAttempt && !(await this.recordPullAttempt(settings))) {
      return { outcome: "storage-failed" };
    }
    owner.throwIfInactive();

    let credentialBundle: string | null;
    try {
      credentialBundle = this.app.secretStorage.getSecret(
        settings.credentialReference,
      );
    } catch {
      return { outcome: "secret-read-error" };
    }
    if (!credentialBundle) return { outcome: "credentials-unavailable" };
    const credentials = parseCredentialBundle(credentialBundle);
    if (!credentials) return { outcome: "credentials-rejected" };

    const sidecarPath = normalizePath(`${metadataPath}/freshrss-state.json`);
    const sidecarRepository = this.createQueuedScopeRepository(
      sidecarPath,
      metadataPath,
      this.generation,
    );
    let scope;
    try {
      scope = await sidecarRepository.readActiveScope();
    } catch {
      return { outcome: "storage-failed" };
    }
    owner.throwIfInactive();
    if (!scope) return { outcome: "test-required" };
    if (scope.endpoint !== settings.endpoint) {
      return { outcome: "scope-mismatch" };
    }

    return {
      endpoint: settings.endpoint,
      credentials,
      scope,
      sidecarRepository,
    };
  }

  private async recordPullAttempt(
    settings: FreshRssSettings,
  ): Promise<boolean> {
    const previousLastPullAttemptAt = settings.lastPullAttemptAt;
    settings.lastPullAttemptAt = Date.now();
    try {
      await this.saveSettings();
      return true;
    } catch {
      if (previousLastPullAttemptAt === undefined) {
        delete settings.lastPullAttemptAt;
      } else {
        settings.lastPullAttemptAt = previousLastPullAttemptAt;
      }
      return false;
    }
  }

  public async getLinkedFeedIds(): Promise<ReadonlySet<string> | null> {
    const settings = this.getSettings();
    const metadataPath = getMetadataPath(settings);
    if (
      settings.storageMode !== "vault-shards-v2" ||
      settings.metadataStorageMode !== "vault-location" ||
      settings.metadataStorageSchemaVersion < 2 ||
      !metadataPath
    ) {
      return null;
    }
    const sidecarPath = normalizePath(`${metadataPath}/freshrss-state.json`);
    const repository = this.createQueuedScopeRepository(
      sidecarPath,
      metadataPath,
      this.generation,
    );
    try {
      const scope = await repository.readActiveScope();
      if (!scope || scope.endpoint !== settings.freshRss?.endpoint) return null;
      const sidecar = await repository.read(scope);
      return sidecar
        ? new Set(sidecar.feedBindings.map((binding) => binding.feedId))
        : null;
    } catch {
      return null;
    }
  }

  private async verifyPersistedFeeds(feeds: readonly Feed[]): Promise<void> {
    const settings = this.getSettings();
    for (const feed of feeds) {
      if (!feed.feedId) {
        throw new Error("FreshRSS feed shard write could not be verified.");
      }
      const shardPath = getFeedShardPath(settings.storageFolder, feed.feedId);
      let persisted: string | null;
      try {
        const parsed: unknown = JSON.parse(
          await this.app.vault.adapter.read(shardPath),
        );
        if (!isRecord(parsed)) {
          throw new Error("Invalid persisted feed shard.");
        }
        const persistedShard = { ...parsed };
        delete persistedShard.updatedAt;
        persisted = comparableFromText(JSON.stringify(persistedShard));
      } catch {
        throw new Error("FreshRSS feed shard write could not be verified.");
      }
      const expected = comparableFromText(
        createComparableFeedShardJson(feed, true),
      );
      if (persisted === null || persisted !== expected) {
        throw new Error("FreshRSS feed shard write could not be verified.");
      }
    }
  }

  private createQueuedScopeRepository(
    sidecarPath: string,
    metadataPath: string,
    generation: number,
  ): ScopeRepository {
    const repository = new FreshRssConnectionScopeRepository(
      this.app.vault.adapter,
      {
        sidecarPath,
        createQuarantinePath: () =>
          normalizePath(
            `${metadataPath}/freshrss-state.quarantine-${Date.now()}-${generation}.json`,
          ),
      },
    );
    return {
      activate: (scope, isCurrent) =>
        this.serializeScopeOperation(() =>
          repository.activate(scope, isCurrent),
        ),
      readActiveScope: () =>
        this.serializeScopeOperation(() => repository.readActiveScope()),
      read: (scope) =>
        this.serializeScopeOperation(() => repository.read(scope)),
      write: (sidecar) =>
        this.serializeScopeOperation(() => repository.write(sidecar)),
    };
  }

  private serializeScopeOperation<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.scopeOperationTail.then(operation);
    this.scopeOperationTail = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }
}
