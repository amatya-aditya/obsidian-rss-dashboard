import type { RssDashboardSettings } from "../types/types";
import type { ArticleStateChange } from "../utils/article-update";
import type {
  FreshRssConnectionScopeRepository,
  FreshRssPendingReadMutation,
} from "./freshrss-connection-scope-repository";

function createOperationId(): string {
  return (
    window.crypto?.randomUUID?.() ??
    `freshrss-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`
  );
}

let pendingSidecarMutation: Promise<unknown> = Promise.resolve();

/** Tracks UI-triggered read-state persistence so unload can wait for it. */
export class FreshRssPendingWriteTracker {
  private readonly pending = new Set<Promise<unknown>>();

  public track<T>(operation: Promise<T>): Promise<T> {
    this.pending.add(operation);
    const remove = () => this.pending.delete(operation);
    void operation.then(remove, remove);
    return operation;
  }

  public async flush(): Promise<void> {
    while (this.pending.size > 0) {
      await Promise.allSettled([...this.pending]);
    }
  }
}

/** Serializes sidecar read-modify-write operations across repository instances. */
export function withFreshRssSidecarMutationLock<T>(
  mutation: () => Promise<T>,
): Promise<T> {
  const next = pendingSidecarMutation.then(mutation);
  pendingSidecarMutation = next.catch(() => undefined);
  return next;
}

/** Persists bound local read choices, including while outbound sync is paused. */
export function queueFreshRssReadStateChanges(input: {
  settings: RssDashboardSettings;
  changes: readonly ArticleStateChange[];
  sidecarRepository: Pick<
    FreshRssConnectionScopeRepository,
    "readActiveScope" | "read" | "write"
  >;
}): Promise<void> {
  return withFreshRssSidecarMutationLock(() =>
    persistFreshRssReadStateChanges(input),
  );
}

async function persistFreshRssReadStateChanges(input: {
  settings: RssDashboardSettings;
  changes: readonly ArticleStateChange[];
  sidecarRepository: Pick<
    FreshRssConnectionScopeRepository,
    "readActiveScope" | "read" | "write"
  >;
}): Promise<void> {
  const changes = input.changes.filter(
    (change) => typeof change.changes.read === "boolean",
  );
  if (changes.length === 0) return;

  const scope = await input.sidecarRepository.readActiveScope();
  if (!scope || scope.endpoint !== input.settings.freshRss?.endpoint) return;

  const sidecar = await input.sidecarRepository.read(scope);
  if (!sidecar) return;

  const updates: FreshRssPendingReadMutation[] = [];
  for (const change of changes) {
    const feed = input.settings.feeds.find(
      (candidate) => candidate.url === change.feedUrl,
    );
    if (!feed?.feedId) continue;
    const binding = sidecar.articleBindings.find(
      (candidate) =>
        candidate.feedId === feed.feedId && candidate.guid === change.guid,
    );
    if (!binding) continue;
    updates.push({
      operationId: createOperationId(),
      remoteArticleId: binding.remoteArticleId,
      facet: "read",
      desiredState: change.changes.read as boolean,
      createdAtMs: Date.now(),
      attemptCount: 0,
      lastError: null,
    });
  }
  if (updates.length === 0) return;

  const pending = [...sidecar.pendingFacetMutations];
  for (const update of updates) {
    const index = pending.findIndex(
      (candidate) =>
        isFreshRssPendingReadMutation(candidate) &&
        candidate.remoteArticleId === update.remoteArticleId,
    );
    if (index < 0) pending.push(update);
    else pending[index] = update;
  }
  await input.sidecarRepository.write({
    ...sidecar,
    pendingFacetMutations: pending,
  });
}

export function isFreshRssPendingReadMutation(
  value: unknown,
): value is FreshRssPendingReadMutation {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.operationId === "string" &&
    Boolean(record.operationId) &&
    typeof record.remoteArticleId === "string" &&
    Boolean(record.remoteArticleId) &&
    record.facet === "read" &&
    typeof record.desiredState === "boolean" &&
    typeof record.createdAtMs === "number" &&
    Number.isFinite(record.createdAtMs) &&
    typeof record.attemptCount === "number" &&
    Number.isFinite(record.attemptCount) &&
    (record.lastError === null || typeof record.lastError === "string") &&
    (record.retryDisposition === undefined ||
      record.retryDisposition === "automatic" ||
      record.retryDisposition === "manual")
  );
}
