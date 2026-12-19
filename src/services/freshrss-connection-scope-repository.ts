import { isRecord } from "./freshrss-type-guards";
import type { FreshRssConnectionScope } from "./freshrss-connection-service";

const FRESHRSS_SIDECAR_VERSION = 2;

export interface FreshRssConnectionScopeStore {
  exists(path: string): Promise<boolean>;
  read(path: string): Promise<string>;
  write(path: string, contents: string): Promise<void>;
}

export interface FreshRssFeedBinding {
  feedId: string;
  remoteSubscriptionId: string;
}

export interface FreshRssArticleBinding {
  feedId: string;
  guid: string;
  remoteArticleId: string;
}

export interface FreshRssSyncCheckpoint {
  remoteSubscriptionId: string;
  completedAtMs: number;
}

export interface FreshRssSyncContinuation {
  remoteSubscriptionId: string;
  cursor: string;
  /** Newest article already imported below this gap. */
  stopAtRemoteArticleId?: string;
}

/** The newest article a subscription had when it was last pulled. */
export interface FreshRssHeadMarker {
  remoteSubscriptionId: string;
  remoteArticleId: string;
}

export interface FreshRssSidecarFile {
  version: number;
  scope: FreshRssConnectionScope;
  pendingFacetMutations: unknown[];
  feedBindings: FreshRssFeedBinding[];
  articleBindings: FreshRssArticleBinding[];
  checkpoints: FreshRssSyncCheckpoint[];
  /** Unfinished history, newest first within each subscription. */
  continuations?: FreshRssSyncContinuation[];
  headMarkers?: FreshRssHeadMarker[];
  [key: string]: unknown;
}

export type FreshRssConnectionScopeActivationResult =
  { outcome: "activated" } | { outcome: "sidecar-invalid" };

function isConnectionScope(value: unknown): value is FreshRssConnectionScope {
  return (
    isRecord(value) &&
    typeof value.endpoint === "string" &&
    Boolean(value.endpoint) &&
    typeof value.remoteUserId === "string" &&
    Boolean(value.remoteUserId)
  );
}

function isFeedBinding(value: unknown): value is FreshRssFeedBinding {
  return (
    isRecord(value) &&
    typeof value.feedId === "string" &&
    Boolean(value.feedId) &&
    typeof value.remoteSubscriptionId === "string" &&
    Boolean(value.remoteSubscriptionId)
  );
}

function isArticleBinding(value: unknown): value is FreshRssArticleBinding {
  return (
    isRecord(value) &&
    typeof value.feedId === "string" &&
    Boolean(value.feedId) &&
    typeof value.guid === "string" &&
    Boolean(value.guid) &&
    typeof value.remoteArticleId === "string" &&
    Boolean(value.remoteArticleId)
  );
}

function isSyncCheckpoint(value: unknown): value is FreshRssSyncCheckpoint {
  return (
    isRecord(value) &&
    typeof value.remoteSubscriptionId === "string" &&
    Boolean(value.remoteSubscriptionId) &&
    typeof value.completedAtMs === "number" &&
    Number.isFinite(value.completedAtMs)
  );
}

function isSyncContinuation(value: unknown): value is FreshRssSyncContinuation {
  return (
    isRecord(value) &&
    typeof value.remoteSubscriptionId === "string" &&
    Boolean(value.remoteSubscriptionId) &&
    typeof value.cursor === "string" &&
    Boolean(value.cursor) &&
    (value.stopAtRemoteArticleId === undefined ||
      (typeof value.stopAtRemoteArticleId === "string" &&
        Boolean(value.stopAtRemoteArticleId)))
  );
}

function isHeadMarker(value: unknown): value is FreshRssHeadMarker {
  return (
    isRecord(value) &&
    typeof value.remoteSubscriptionId === "string" &&
    Boolean(value.remoteSubscriptionId) &&
    typeof value.remoteArticleId === "string" &&
    Boolean(value.remoteArticleId)
  );
}

function isOptionalArrayOf<T>(
  value: unknown,
  isEntry: (entry: unknown) => entry is T,
): value is T[] | undefined {
  return value === undefined || (Array.isArray(value) && value.every(isEntry));
}

function parseSidecar(contents: string): FreshRssSidecarFile | null {
  try {
    const parsed: unknown = JSON.parse(contents);
    if (
      !isRecord(parsed) ||
      parsed.version !== FRESHRSS_SIDECAR_VERSION ||
      !isConnectionScope(parsed.scope) ||
      !Array.isArray(parsed.pendingFacetMutations) ||
      !Array.isArray(parsed.feedBindings) ||
      !parsed.feedBindings.every(isFeedBinding) ||
      !Array.isArray(parsed.articleBindings) ||
      !parsed.articleBindings.every(isArticleBinding) ||
      !Array.isArray(parsed.checkpoints) ||
      !parsed.checkpoints.every(isSyncCheckpoint) ||
      !isOptionalArrayOf(parsed.continuations, isSyncContinuation) ||
      !isOptionalArrayOf(parsed.headMarkers, isHeadMarker)
    ) {
      return null;
    }

    return {
      ...(parsed as unknown as FreshRssSidecarFile),
      continuations: parsed.continuations ?? [],
    };
  } catch {
    return null;
  }
}

function hasSameScope(
  left: FreshRssConnectionScope,
  right: FreshRssConnectionScope,
): boolean {
  return (
    left.endpoint === right.endpoint && left.remoteUserId === right.remoteUserId
  );
}

function createEmptySidecar(scope: FreshRssConnectionScope): string {
  return JSON.stringify(
    {
      version: FRESHRSS_SIDECAR_VERSION,
      scope,
      pendingFacetMutations: [],
      feedBindings: [],
      articleBindings: [],
      checkpoints: [],
      continuations: [],
      labelMappings: [],
      syncHealth: {
        consecutiveTransientFailureCount: 0,
        backoffUntilMs: null,
      },
    },
    null,
    2,
  );
}

/** Keeps the connection scope in the version-2 FreshRSS sidecar namespace. */
export class FreshRssConnectionScopeRepository {
  private operationTail: Promise<void> = Promise.resolve();

  constructor(
    private readonly store: FreshRssConnectionScopeStore,
    private readonly paths: {
      sidecarPath: string;
      createQuarantinePath(): string;
    },
  ) {}

  public async activate(
    scope: FreshRssConnectionScope,
    isCurrent: () => boolean = () => true,
  ): Promise<FreshRssConnectionScopeActivationResult> {
    return this.serialize(() => this.activateNow(scope, isCurrent));
  }

  private async activateNow(
    scope: FreshRssConnectionScope,
    isCurrent: () => boolean,
  ): Promise<FreshRssConnectionScopeActivationResult> {
    if (!isCurrent()) return { outcome: "sidecar-invalid" };
    if (!(await this.store.exists(this.paths.sidecarPath))) {
      if (!isCurrent()) return { outcome: "sidecar-invalid" };
      await this.writeEmptySidecar(scope);
      return { outcome: "activated" };
    }

    let contents: string;
    try {
      contents = await this.store.read(this.paths.sidecarPath);
    } catch {
      return { outcome: "sidecar-invalid" };
    }
    if (!isCurrent()) return { outcome: "sidecar-invalid" };

    const current = parseSidecar(contents);
    if (!current) {
      if (isCurrent()) {
        await this.store.write(this.paths.createQuarantinePath(), contents);
      }
      return { outcome: "sidecar-invalid" };
    }

    if (hasSameScope(current.scope, scope)) {
      return { outcome: "activated" };
    }

    if (!isCurrent()) return { outcome: "sidecar-invalid" };
    await this.store.write(this.paths.createQuarantinePath(), contents);
    if (!isCurrent()) return { outcome: "sidecar-invalid" };
    await this.writeEmptySidecar(scope);
    return { outcome: "activated" };
  }

  public async read(
    scope: FreshRssConnectionScope,
  ): Promise<FreshRssSidecarFile | null> {
    return this.serialize(() => this.readNow(scope));
  }

  private async readNow(
    scope: FreshRssConnectionScope,
  ): Promise<FreshRssSidecarFile | null> {
    if (!(await this.store.exists(this.paths.sidecarPath))) return null;
    const contents = await this.store.read(this.paths.sidecarPath);
    const sidecar = parseSidecar(contents);
    if (!sidecar || !hasSameScope(sidecar.scope, scope)) return null;
    return sidecar;
  }

  public async readActiveScope(): Promise<FreshRssConnectionScope | null> {
    return this.serialize(() => this.readActiveScopeNow());
  }

  private async readActiveScopeNow(): Promise<FreshRssConnectionScope | null> {
    if (!(await this.store.exists(this.paths.sidecarPath))) return null;
    const contents = await this.store.read(this.paths.sidecarPath);
    return parseSidecar(contents)?.scope ?? null;
  }

  public async write(sidecar: FreshRssSidecarFile): Promise<void> {
    return this.serialize(() => this.writeNow(sidecar));
  }

  private async writeNow(sidecar: FreshRssSidecarFile): Promise<void> {
    if (!(await this.store.exists(this.paths.sidecarPath))) {
      throw new Error("FreshRSS sync sidecar is missing or has changed scope.");
    }
    const previousContents = await this.store.read(this.paths.sidecarPath);
    const current = parseSidecar(previousContents);
    if (!current || !hasSameScope(current.scope, sidecar.scope)) {
      throw new Error("FreshRSS sync sidecar is missing or has changed scope.");
    }
    const nextContents = JSON.stringify(
      { ...current, ...sidecar, version: FRESHRSS_SIDECAR_VERSION },
      null,
      2,
    );
    const expected = parseSidecar(nextContents);

    try {
      await this.store.write(this.paths.sidecarPath, nextContents);
      const persisted = parseSidecar(
        await this.store.read(this.paths.sidecarPath),
      );
      if (
        !expected ||
        !persisted ||
        JSON.stringify(persisted) !== JSON.stringify(expected)
      ) {
        throw new Error("FreshRSS sync sidecar write could not be verified.");
      }
    } catch (error) {
      try {
        await this.store.write(this.paths.sidecarPath, previousContents);
        if (
          (await this.store.read(this.paths.sidecarPath)) !== previousContents
        ) {
          throw new Error(
            "Restored FreshRSS sync sidecar did not match its saved contents.",
          );
        }
      } catch (restoreError) {
        const restoreMessage =
          restoreError instanceof Error
            ? restoreError.message
            : "Unknown error";
        throw new Error(
          `FreshRSS sync sidecar write failed and prior progress could not be restored: ${restoreMessage}`,
        );
      }
      throw error;
    }
  }

  private serialize<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.operationTail.then(operation);
    this.operationTail = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private async writeEmptySidecar(
    scope: FreshRssConnectionScope,
  ): Promise<void> {
    await this.store.write(this.paths.sidecarPath, createEmptySidecar(scope));
  }
}
