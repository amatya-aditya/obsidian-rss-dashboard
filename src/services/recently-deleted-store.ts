import type { App } from "obsidian";
import type { FeedItem } from "../types/types";
import {
  loadVaultLocalStorage,
  saveVaultLocalStorage,
} from "../utils/vault-local-storage";

/** One deleted article, as it was stored. */
export interface RecentlyDeletedArticle {
  feedId: string;
  guid: string;
  feedTitle: string;
  deletedAt: number;
  item: FeedItem;
}

export type RecentlyDeletedKey = Pick<
  RecentlyDeletedArticle,
  "feedId" | "guid"
>;

/** Where deleted articles are kept for a while, so they can come back. */
export interface RecentlyDeletedStore {
  add(articles: readonly RecentlyDeletedArticle[]): Promise<void>;
  remove(keys: readonly RecentlyDeletedKey[]): Promise<void>;
  removeOlderThan(time: number): Promise<void>;
  /** The newest delete first. */
  list(): Promise<RecentlyDeletedArticle[]>;
}

/** All vaults on a device share one place for databases. */
const DATABASE_NAME_KEY = "rss-dashboard-recently-deleted-database";
const STORE = "articles";
const BY_TIME = "deletedAt";

function resultOf<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("The database request failed."));
  });
}

/**
 * Keeps the articles in a database of this device. They are not in the vault,
 * so they do not sync, and nothing reads them when Obsidian starts.
 */
export class DeviceRecentlyDeletedStore implements RecentlyDeletedStore {
  /** Each step waits for the one before, so an Undo follows its delete. */
  private last: Promise<unknown> = Promise.resolve();

  constructor(private readonly app: App) {}

  add(articles: readonly RecentlyDeletedArticle[]): Promise<void> {
    return this.run("readwrite", (store) => {
      for (const article of articles) store.put(article);
    });
  }

  remove(keys: readonly RecentlyDeletedKey[]): Promise<void> {
    return this.run("readwrite", (store) => {
      for (const { feedId, guid } of keys) store.delete([feedId, guid]);
    });
  }

  removeOlderThan(time: number): Promise<void> {
    // This runs at every start, also where nothing was ever deleted.
    if (!this.getKnownName()) return Promise.resolve();
    return this.run("readwrite", async (store) => {
      const old = await resultOf(
        store.index(BY_TIME).getAllKeys(IDBKeyRange.upperBound(time, true)),
      );
      for (const key of old) store.delete(key);
    });
  }

  list(): Promise<RecentlyDeletedArticle[]> {
    return this.run("readonly", async (store) => {
      const articles = await resultOf(
        store.index(BY_TIME).getAll() as IDBRequest<RecentlyDeletedArticle[]>,
      );
      return articles.reverse();
    });
  }

  private run<T>(
    mode: IDBTransactionMode,
    work: (store: IDBObjectStore) => T | Promise<T>,
  ): Promise<T> {
    const result = this.last.then(async () => {
      const database = await this.open();
      try {
        const transaction = database.transaction(STORE, mode);
        const done = new Promise<void>((resolve, reject) => {
          transaction.oncomplete = () => resolve();
          transaction.onabort = () =>
            reject(transaction.error ?? new Error("The change was undone."));
        });
        const [value] = await Promise.all([
          work(transaction.objectStore(STORE)),
          done,
        ]);
        return value;
      } finally {
        database.close();
      }
    });
    this.last = result.catch(() => undefined);
    return result;
  }

  private getKnownName(): string | null {
    const known = loadVaultLocalStorage(this.app, DATABASE_NAME_KEY);
    return typeof known === "string" && known ? known : null;
  }

  private getDatabaseName(): string {
    const known = this.getKnownName();
    if (known) return known;
    const name = `rss-dashboard-recently-deleted-${crypto.randomUUID()}`;
    saveVaultLocalStorage(this.app, DATABASE_NAME_KEY, name);
    return name;
  }

  private open(): Promise<IDBDatabase> {
    const request = window.indexedDB.open(this.getDatabaseName(), 1);
    request.onupgradeneeded = () => {
      request.result
        .createObjectStore(STORE, { keyPath: ["feedId", "guid"] })
        .createIndex(BY_TIME, BY_TIME);
    };
    return resultOf(request);
  }
}
