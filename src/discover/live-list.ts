import type { App } from "obsidian";
import {
  loadVaultLocalStorage,
  saveVaultLocalStorage,
} from "../utils/vault-local-storage";

const KEEP_MS = 24 * 60 * 60 * 1000;
const RETRY_MS = 60 * 1000;

export interface LiveSource<T> {
  /** Names the copy that is kept on this device. */
  id: string;
  fetch: () => Promise<T[]>;
  /** Repairs an item that was read back from its stored JSON. */
  revive?: (item: T) => T;
}

/** One list from an outside service, kept on this device for a day. */
export class LiveList<T> {
  items: readonly T[] = [];
  isLoading = false;
  hasFailed = false;
  private loadedAt = 0;
  private failedAt = 0;

  constructor(
    private readonly app: App,
    private readonly source: LiveSource<T>,
    /** Runs when the list has arrived, or could not be loaded. */
    private readonly onLoaded: () => void,
  ) {}

  /** Loads the list, unless a recent one is here or it failed a moment ago. */
  async load(isRetry = false): Promise<void> {
    if (this.isLoading) return;
    if (this.loadedAt === 0) this.restore();
    if (isWithin(this.loadedAt, KEEP_MS)) return;
    if (!isRetry && isWithin(this.failedAt, RETRY_MS)) return;
    this.isLoading = true;
    this.hasFailed = false;
    try {
      const items = await this.source.fetch();
      if (items.length === 0) throw new Error("The list is empty");
      this.items = items;
      this.loadedAt = Date.now();
      saveVaultLocalStorage(this.app, this.storageKey(), {
        loadedAt: this.loadedAt,
        items,
      });
    } catch (error) {
      console.error(`[RSS Dashboard] Could not load ${this.source.id}:`, error);
      this.hasFailed = true;
      this.failedAt = Date.now();
    }
    this.isLoading = false;
    this.onLoaded();
  }

  private restore(): void {
    const stored = loadVaultLocalStorage(this.app, this.storageKey()) as {
      loadedAt?: unknown;
      items?: unknown;
    } | null;
    if (typeof stored?.loadedAt !== "number" || !Array.isArray(stored.items)) {
      return;
    }
    const items = stored.items as T[];
    const { revive } = this.source;
    this.items = revive ? items.map(revive) : items;
    this.loadedAt = stored.loadedAt;
  }

  private storageKey(): string {
    return `rss-dashboard-discover-live-${this.source.id}`;
  }
}

/** False for a time in the future, which a changed clock can leave behind. */
function isWithin(time: number, duration: number): boolean {
  const age = Date.now() - time;
  return age >= 0 && age < duration;
}
