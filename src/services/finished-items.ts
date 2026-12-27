import type { App } from "obsidian";
import {
  loadVaultLocalStorage,
  saveVaultLocalStorage,
} from "../utils/vault-local-storage";

const STORAGE_KEY = "rss-dashboard-finished-items";
const KEPT_ITEMS = 300;

/** What finishing an item left behind, for "Mark as not finished" (#2296). */
export interface FinishedItem {
  /** The day it was counted on, "2026-12-26"; absent when it was not counted. */
  countedOn?: string;
  /** Its line in a history note. */
  line?: { path: string; line: string };
  /** Its own note got the `finished` property. */
  hasNote?: boolean;
}

/**
 * The items that finished on this device, the last ones only. It stays in
 * Obsidian's local storage, because each device takes back only its own entries.
 */
export class FinishedItems {
  private readonly items: Map<string, FinishedItem>;

  constructor(private readonly app: App) {
    this.items = new Map(this.load());
  }

  private load(): [string, FinishedItem][] {
    const stored = loadVaultLocalStorage(this.app, STORAGE_KEY);
    if (!Array.isArray(stored)) return [];
    return stored.filter(
      (entry): entry is [string, FinishedItem] =>
        Array.isArray(entry) &&
        typeof entry[0] === "string" &&
        typeof entry[1] === "object" &&
        entry[1] !== null,
    );
  }

  private save(): void {
    saveVaultLocalStorage(
      this.app,
      STORAGE_KEY,
      [...this.items].slice(-KEPT_ITEMS),
    );
  }

  has(key: string): boolean {
    return this.items.has(key);
  }

  add(key: string, item: FinishedItem): void {
    this.items.delete(key);
    this.items.set(key, item);
    this.save();
  }

  /** Adds what became known later, unless the item was taken back meanwhile. */
  update(key: string, change: Partial<FinishedItem>): void {
    const item = this.items.get(key);
    if (item) this.add(key, { ...item, ...change });
  }

  take(key: string): FinishedItem | null {
    const item = this.items.get(key) ?? null;
    if (this.items.delete(key)) this.save();
    return item;
  }
}
