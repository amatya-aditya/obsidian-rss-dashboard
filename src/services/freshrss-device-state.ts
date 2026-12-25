import type { App } from "obsidian";
import { replaceFileWithTemp, writeVerifiedTemp } from "../utils/file-replace";
import type { FreshRssConnectionScope } from "./freshrss-connection-service";
import type { FreshRssArticleStateField } from "./freshrss-sync-client";
import { isRecord } from "./freshrss-type-guards";

const DEVICE_STATE_VERSION = 1;

/** A read or starred change the user made here that FreshRSS does not hold yet. */
export interface FreshRssUnsentChange {
  feedId: string;
  guid: string;
  field: FreshRssArticleStateField;
  value: boolean;
  changedAt: number;
  /** Differs for every recorded change, so a later click is told from this one. */
  revision: number;
}

export type FreshRssStateChange = Pick<
  FreshRssUnsentChange,
  "feedId" | "guid" | "field" | "value"
>;

/** What the server lists held for one article when this device last looked. */
export interface FreshRssSeenState {
  unread: boolean;
  starred: boolean;
}

/** Keyed by remote article ID; an article that is not listed was never compared. */
export type FreshRssSeenStates = Map<string, FreshRssSeenState>;

interface UnsentAccount {
  scope: FreshRssConnectionScope;
  changes: Map<string, FreshRssUnsentChange>;
}

export interface FreshRssDeviceStateOptions {
  /** A folder that stays on this device, such as the journal's. */
  folder: string;
  deviceId: string;
}

function accountKey(scope: FreshRssConnectionScope): string {
  return JSON.stringify([scope.endpoint, scope.remoteUserId]);
}

export function freshRssStateChangeKey(
  change: Pick<FreshRssStateChange, "feedId" | "guid" | "field">,
): string {
  return JSON.stringify([change.feedId, change.guid, change.field]);
}

function parseUnsentChange(value: unknown): FreshRssUnsentChange | null {
  if (
    !isRecord(value) ||
    typeof value.feedId !== "string" ||
    typeof value.guid !== "string" ||
    (value.field !== "read" && value.field !== "starred") ||
    typeof value.value !== "boolean" ||
    typeof value.changedAt !== "number" ||
    typeof value.revision !== "number"
  ) {
    return null;
  }
  return {
    feedId: value.feedId,
    guid: value.guid,
    field: value.field,
    value: value.value,
    changedAt: value.changedAt,
    revision: value.revision,
  };
}

function parseScope(value: unknown): FreshRssConnectionScope | null {
  return isRecord(value) &&
    typeof value.endpoint === "string" &&
    typeof value.remoteUserId === "string"
    ? { endpoint: value.endpoint, remoteUserId: value.remoteUserId }
    : null;
}

function parseUnsentFile(contents: string): Map<string, UnsentAccount> {
  const parsed: unknown = JSON.parse(contents);
  if (!isRecord(parsed) || !Array.isArray(parsed.accounts)) {
    throw new Error("Invalid list of unsent FreshRSS changes.");
  }
  const accounts = new Map<string, UnsentAccount>();
  for (const entry of parsed.accounts as unknown[]) {
    if (!isRecord(entry) || !Array.isArray(entry.changes)) continue;
    const scope = parseScope(entry.scope);
    if (!scope) continue;
    const changes = new Map<string, FreshRssUnsentChange>();
    for (const value of entry.changes as unknown[]) {
      const change = parseUnsentChange(value);
      if (change) changes.set(freshRssStateChangeKey(change), change);
    }
    accounts.set(accountKey(scope), { scope, changes });
  }
  return accounts;
}

const SEEN_UNREAD = 1;
const SEEN_STARRED = 2;

function parseSeenFile(
  contents: string,
  scope: FreshRssConnectionScope,
  enabledAt: number,
): FreshRssSeenStates | null {
  const parsed: unknown = JSON.parse(contents);
  if (!isRecord(parsed) || !isRecord(parsed.articles)) return null;
  const savedScope = parseScope(parsed.scope);
  if (
    !savedScope ||
    accountKey(savedScope) !== accountKey(scope) ||
    parsed.enabledAt !== enabledAt
  ) {
    return null;
  }
  const seen: FreshRssSeenStates = new Map();
  for (const [id, flags] of Object.entries(parsed.articles)) {
    if (typeof flags !== "number") continue;
    seen.set(id, {
      unread: (flags & SEEN_UNREAD) !== 0,
      starred: (flags & SEEN_STARRED) !== 0,
    });
  }
  return seen;
}

/**
 * This device's side of two-way FreshRSS sync: the changes it has not sent and
 * the server state it saw last. Two devices that shared one such file could
 * overwrite each other's changes, so it stays out of the synced folders, and
 * its name carries the device ID for tools that copy the whole plugin folder.
 */
export class FreshRssDeviceState {
  private readonly unsentPath: string;
  private readonly seenPath: string;
  private accounts: Map<string, UnsentAccount> | null = null;
  private operationTail: Promise<unknown> = Promise.resolve();
  private queuedWrite: Promise<void> | null = null;

  constructor(
    private readonly adapter: App["vault"]["adapter"],
    private readonly options: FreshRssDeviceStateOptions,
  ) {
    const { folder, deviceId } = options;
    this.unsentPath = `${folder}/freshrss-unsent-${deviceId}.json`;
    this.seenPath = `${folder}/freshrss-seen-${deviceId}.json`;
  }

  /**
   * Records what the user changed here; a newer change to the same field
   * replaces the older one. Resolves to a function that puts the earlier
   * entries back, for a change whose own save failed. Once the list is loaded,
   * `peekUnsent` shows the change as soon as this returns, so a refresh that
   * finishes while the file is written does not undo it.
   */
  public async recordChanges(
    scope: FreshRssConnectionScope,
    changes: readonly FreshRssStateChange[],
  ): Promise<() => Promise<void>> {
    if (!this.accounts) await this.enqueue(() => this.loadAccounts());
    const { changes: unsent } = this.account(scope);
    const previous = new Map<string, FreshRssUnsentChange | undefined>();
    const recorded = new Map<string, number>();
    let revision = Date.now();
    for (const change of unsent.values()) {
      revision = Math.max(revision, change.revision);
    }
    for (const change of changes) {
      const key = freshRssStateChangeKey(change);
      if (!previous.has(key)) previous.set(key, unsent.get(key));
      revision += 1;
      recorded.set(key, revision);
      unsent.set(key, { ...change, changedAt: Date.now(), revision });
    }
    await this.saveUnsent();
    return () => {
      for (const [key, change] of previous) {
        if (unsent.get(key)?.revision !== recorded.get(key)) continue;
        if (change) unsent.set(key, change);
        else unsent.delete(key);
      }
      return this.saveUnsent();
    };
  }

  public listUnsent(
    scope: FreshRssConnectionScope,
  ): Promise<FreshRssUnsentChange[]> {
    return this.enqueue(async () => [
      ...(await this.loadAccount(scope)).changes.values(),
    ]);
  }

  /** The unsent changes in memory now, without waiting; empty before a load. */
  public peekUnsent(
    scope: FreshRssConnectionScope,
  ): ReadonlyMap<string, FreshRssUnsentChange> {
    return this.accounts?.get(accountKey(scope))?.changes ?? new Map();
  }

  /** Removes the given changes, except those the user changed again since. */
  public removeUnsent(
    scope: FreshRssConnectionScope,
    settled: readonly FreshRssUnsentChange[],
  ): Promise<void> {
    return this.enqueue(async () => {
      if (settled.length === 0) return;
      const { changes } = await this.loadAccount(scope);
      for (const change of settled) {
        const key = freshRssStateChangeKey(change);
        if (changes.get(key)?.revision === change.revision) changes.delete(key);
      }
      await this.writeUnsent();
    });
  }

  /** Null when this device has not compared this account since it was turned on. */
  public readSeen(
    scope: FreshRssConnectionScope,
    enabledAt: number,
  ): Promise<FreshRssSeenStates | null> {
    return this.enqueue(async () => {
      const contents = await this.readFile(this.seenPath);
      if (contents === null) return null;
      try {
        return parseSeenFile(contents, scope, enabledAt);
      } catch {
        return null;
      }
    });
  }

  public writeSeen(
    scope: FreshRssConnectionScope,
    enabledAt: number,
    seen: FreshRssSeenStates,
  ): Promise<void> {
    return this.enqueue(async () => {
      const articles: Record<string, number> = {};
      for (const [id, state] of seen) {
        articles[id] =
          (state.unread ? SEEN_UNREAD : 0) + (state.starred ? SEEN_STARRED : 0);
      }
      const contents = JSON.stringify({
        version: DEVICE_STATE_VERSION,
        scope,
        enabledAt,
        articles,
      });
      if ((await this.readFile(this.seenPath)) === contents) return;
      await this.writeFile(this.seenPath, contents);
    });
  }

  /** Forgets an account, for when the user turns two-way sync off. */
  public forget(scope: FreshRssConnectionScope): Promise<void> {
    return this.enqueue(async () => {
      (await this.loadAccount(scope)).changes.clear();
      await this.writeUnsent();
      if (await this.adapter.exists(this.seenPath)) {
        await this.adapter.remove(this.seenPath);
      }
    });
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.operationTail.then(operation);
    this.operationTail = next.catch(() => undefined);
    return next;
  }

  /** One write covers every change made before it starts. */
  private saveUnsent(): Promise<void> {
    this.queuedWrite ??= this.enqueue(() => {
      this.queuedWrite = null;
      return this.writeUnsent();
    });
    return this.queuedWrite;
  }

  private async loadAccounts(): Promise<void> {
    this.accounts ??= await this.readUnsent();
  }

  private async loadAccount(
    scope: FreshRssConnectionScope,
  ): Promise<UnsentAccount> {
    await this.loadAccounts();
    return this.account(scope);
  }

  /** Only after a load; an earlier call would hide what the file holds. */
  private account(scope: FreshRssConnectionScope): UnsentAccount {
    if (!this.accounts) throw new Error("Unsent changes are not loaded.");
    const key = accountKey(scope);
    let account = this.accounts.get(key);
    if (!account) {
      account = { scope: { ...scope }, changes: new Map() };
      this.accounts.set(key, account);
    }
    return account;
  }

  private async readUnsent(): Promise<Map<string, UnsentAccount>> {
    const contents = await this.readFile(this.unsentPath);
    if (contents === null) return new Map();
    try {
      return parseUnsentFile(contents);
    } catch {
      // Keep the damaged file for inspection; the next write must not erase it.
      await this.adapter.write(
        `${this.unsentPath}.unreadable-${Date.now()}`,
        contents,
      );
      return new Map();
    }
  }

  private writeUnsent(): Promise<void> {
    const accounts = [...(this.accounts?.values() ?? [])]
      .filter((account) => account.changes.size > 0)
      .map((account) => ({
        scope: account.scope,
        changes: [...account.changes.values()],
      }));
    return this.writeFile(
      this.unsentPath,
      JSON.stringify({ version: DEVICE_STATE_VERSION, accounts }),
    );
  }

  private async readFile(path: string): Promise<string | null> {
    if (await this.adapter.exists(path)) return this.adapter.read(path);
    // A crash between the remove and the rename of a rewrite leaves only this.
    const tempPath = `${path}.tmp`;
    if (!(await this.adapter.exists(tempPath))) return null;
    await this.adapter.rename(tempPath, path);
    return this.adapter.read(path);
  }

  private async writeFile(path: string, contents: string): Promise<void> {
    if (!(await this.adapter.exists(this.options.folder))) {
      await this.adapter.mkdir(this.options.folder);
    }
    const tempPath = `${path}.tmp`;
    await writeVerifiedTemp(this.adapter, tempPath, contents);
    await replaceFileWithTemp(this.adapter, tempPath, path);
  }
}
