import type { App, PluginManifest } from "obsidian";
import type {
  Feed,
  FeedItem,
  FreshRssTwoWaySettings,
  RssDashboardSettings,
} from "../types/types";
import { resolvePluginDir } from "../utils/plugin-folder";
import {
  getUserStateJournalFolder,
  loadOrCreateDeviceId,
  type UserStateJournalChange,
} from "./user-state-journal";
import type { ArticleStateChange } from "../utils/article-update";
import type { FreshRssConnectionScope } from "./freshrss-connection-service";
import type {
  FreshRssFirstExchangePlan,
  FreshRssStateExchange,
} from "./freshrss-article-state-exchange";
import {
  freshRssStateChangeKey,
  FreshRssDeviceState,
  type FreshRssSeenStates,
  type FreshRssStateChange,
  type FreshRssUnsentChange,
} from "./freshrss-device-state";

export interface FreshRssTwoWaySyncDeps {
  getSettings(): RssDashboardSettings;
  saveSettings(): Promise<void>;
  deviceState: FreshRssDeviceState;
  /** Journals state that came from the server, so a replay keeps it. */
  journalReceived(changes: readonly FreshRssStateChange[]): void;
}

/** What one refresh needs to exchange article states for the active account. */
export interface FreshRssStatePort {
  load(): Promise<{
    unsent: FreshRssUnsentChange[];
    seen: FreshRssSeenStates | null;
  }>;
  /** Puts the exchanged states on the pulled feeds. Returns whether any changed. */
  apply(feeds: Feed[], exchange: FreshRssStateExchange): boolean;
  /** Call after the applied states are saved. */
  finish(exchange: FreshRssStateExchange): Promise<void>;
  countUnsent(): number;
}

const nothingToUndo = () => Promise.resolve();

/** Replaces the changed articles with updated copies; returns the changes made. */
function applyArticleStates(
  feeds: readonly Feed[],
  changes: Iterable<FreshRssStateChange>,
): FreshRssStateChange[] {
  const applied: FreshRssStateChange[] = [];
  const feedsById = new Map(feeds.map((feed) => [feed.feedId, feed]));
  const positions = new Map<string, Map<string, number>>();
  for (const change of changes) {
    const feed = feedsById.get(change.feedId);
    if (!feed) continue;
    let indexes = positions.get(change.feedId);
    if (!indexes) {
      indexes = new Map(feed.items.map((item, index) => [item.guid, index]));
      positions.set(change.feedId, indexes);
    }
    const index = indexes.get(change.guid);
    const item = index === undefined ? undefined : feed.items[index];
    if (index === undefined || !item) continue;
    if (Boolean(item[change.field]) === change.value) continue;
    feed.items[index] = { ...item, [change.field]: change.value };
    applied.push(change);
  }
  return applied;
}

/**
 * Two-way sync of read and starred articles (#2264): when it applies, which
 * local changes it records, and what a refresh does with the result.
 */
export class FreshRssTwoWaySync {
  private linkedFeedIds: ReadonlySet<string> = new Set();

  constructor(private readonly deps: FreshRssTwoWaySyncDeps) {}

  private get account(): FreshRssConnectionScope | null {
    const setting = this.deps.getSettings().freshRssTwoWay;
    return setting
      ? { endpoint: setting.endpoint, remoteUserId: setting.remoteUserId }
      : null;
  }

  private isOnFor(scope: FreshRssConnectionScope): boolean {
    const account = this.account;
    return (
      account?.endpoint === scope.endpoint &&
      account.remoteUserId === scope.remoteUserId
    );
  }

  /**
   * Records what the user just changed. Changes made by an auto-read rule are
   * left out: they carry the rule's marker, and the user did not make them.
   * Resolves to a function that undoes the record when the change is not saved.
   */
  public async recordUserChanges(
    descriptors: readonly ArticleStateChange[],
  ): Promise<() => Promise<void>> {
    const account = this.account;
    if (!account) return nothingToUndo;
    const { feeds } = this.deps.getSettings();
    const changes = descriptors.flatMap(
      ({ feedUrl, guid, changes: updates }) => {
        if ("autoReadRuleIds" in updates) return [];
        const feed = feeds.find((candidate) => candidate.url === feedUrl);
        if (!feed?.feedId || !this.canBeLinked(feed)) return [];
        const { feedId } = feed;
        return (["read", "starred"] as const).flatMap((field) => {
          const value = updates[field];
          return typeof value === "boolean"
            ? [{ feedId, guid, field, value }]
            : [];
        });
      },
    );
    if (changes.length === 0) return nothingToUndo;
    try {
      return await this.deps.deviceState.recordChanges(account, changes);
    } catch (error) {
      console.error(
        "[RSS Dashboard] A change could not be kept for FreshRSS:",
        error,
      );
      return nothingToUndo;
    }
  }

  /** A pull marks its feeds, but Edit feed can clear that mark until the next one. */
  private canBeLinked(feed: Feed): boolean {
    return (
      feed.excludeFromRefresh === true ||
      this.linkedFeedIds.has(feed.feedId ?? "")
    );
  }

  /** Undefined while the account syncs one way. */
  public createPort(
    scope: FreshRssConnectionScope,
    linkedFeedIds: ReadonlySet<string>,
  ): FreshRssStatePort | undefined {
    const enabledAt = this.deps.getSettings().freshRssTwoWay?.enabledAt;
    if (enabledAt === undefined || !this.isOnFor(scope)) return undefined;
    this.linkedFeedIds = linkedFeedIds;
    const { deviceState } = this.deps;
    return {
      load: async () => {
        await this.dropReplaced(scope);
        return {
          unsent: await deviceState.listUnsent(scope),
          seen: await deviceState.readSeen(scope, enabledAt),
        };
      },
      apply: (feeds, exchange) => {
        // The pull worked on a copy of the feeds, so a click made during it can
        // be missing there. Clicks go on top of what the server sent.
        const clicked = deviceState.peekUnsent(scope);
        const isReplaced = this.findReplaced();
        const own = applyArticleStates(
          feeds,
          exchange.settled.filter((change) => !isReplaced(change)),
        );
        const received = applyArticleStates(
          feeds,
          exchange.received.filter(
            (change) => !clicked.has(freshRssStateChangeKey(change)),
          ),
        );
        own.push(
          ...applyArticleStates(
            feeds,
            [...clicked.values()].filter((change) => !isReplaced(change)),
          ),
        );
        if (received.length > 0) this.deps.journalReceived(received);
        return own.length + received.length > 0;
      },
      finish: async (exchange) => {
        // Turned off meanwhile: do not bring the forgotten state back.
        if (this.deps.getSettings().freshRssTwoWay?.enabledAt !== enabledAt) {
          return;
        }
        await deviceState.removeUnsent(scope, exchange.settled);
        if (exchange.seen) {
          await deviceState.writeSeen(scope, enabledAt, exchange.seen);
        }
      },
      countUnsent: () => deviceState.peekUnsent(scope).size,
    };
  }

  public async listUnsent(
    scope: FreshRssConnectionScope,
  ): Promise<FreshRssUnsentChange[]> {
    const unsent = await this.deps.deviceState.listUnsent(scope);
    const isReplaced = this.findReplaced();
    return unsent.filter((change) => !isReplaced(change));
  }

  /**
   * Tells whether the vault now holds another value than an unsent change. A
   * later change replaced it: one from another device through Obsidian Sync, or
   * one made while two-way sync was off. An article that is gone here counts as
   * unchanged.
   */
  private findReplaced(): (change: FreshRssStateChange) => boolean {
    const articles = new Map<string, Map<string, FeedItem>>();
    const feedsById = new Map(
      this.deps.getSettings().feeds.map((feed) => [feed.feedId, feed]),
    );
    return ({ feedId, guid, field, value }) => {
      let items = articles.get(feedId);
      if (!items) {
        items = new Map(
          feedsById.get(feedId)?.items.map((item) => [item.guid, item]),
        );
        articles.set(feedId, items);
      }
      const item = items.get(guid);
      return item !== undefined && Boolean(item[field]) !== value;
    };
  }

  /** Forgets replaced changes, so an old click never undoes a newer one. */
  private async dropReplaced(scope: FreshRssConnectionScope): Promise<void> {
    const { deviceState } = this.deps;
    const unsent = await deviceState.listUnsent(scope);
    const replaced = unsent.filter(this.findReplaced());
    if (replaced.length > 0) await deviceState.removeUnsent(scope, replaced);
  }

  /** Turns two-way sync on with a plan the user confirmed. */
  public async enable(
    scope: FreshRssConnectionScope,
    plan: FreshRssFirstExchangePlan,
  ): Promise<void> {
    const settings = this.deps.getSettings();
    const enabledAt = Date.now();
    const undo = await this.deps.deviceState.recordChanges(scope, plan.changes);
    const next = { ...scope, enabledAt };
    try {
      await this.deps.deviceState.writeSeen(scope, enabledAt, plan.seen);
      settings.freshRssTwoWay = next;
      await this.deps.saveSettings();
    } catch (error) {
      if (settings.freshRssTwoWay === next) delete settings.freshRssTwoWay;
      await undo();
      throw error;
    }
  }

  /** Turns it off and forgets what was not sent; local states stay as they are. */
  public async disable(): Promise<void> {
    const previous = this.deps.getSettings().freshRssTwoWay;
    if (!previous) return;
    await this.saveAsOff(previous);
    await this.deps.deviceState.forget({
      endpoint: previous.endpoint,
      remoteUserId: previous.remoteUserId,
    });
  }

  /**
   * Goes back to one-way after a test connected another account. The first
   * account's unsent changes stay on this device for when it is turned on again.
   */
  public async turnOffForOtherAccount(
    scope: FreshRssConnectionScope,
  ): Promise<void> {
    const settings = this.deps.getSettings();
    const previous = settings.freshRssTwoWay;
    if (!previous || this.isOnFor(scope)) return;
    await this.saveAsOff(previous);
  }

  private async saveAsOff(previous: FreshRssTwoWaySettings): Promise<void> {
    const settings = this.deps.getSettings();
    delete settings.freshRssTwoWay;
    try {
      await this.deps.saveSettings();
    } catch (error) {
      settings.freshRssTwoWay = previous;
      throw error;
    }
  }
}

/** Keeps this device's list beside the article-state journal, which never syncs. */
export function createFreshRssTwoWaySync(
  app: App,
  manifest: PluginManifest,
  deps: Pick<FreshRssTwoWaySyncDeps, "getSettings" | "saveSettings"> & {
    recordArticleStates(changes: UserStateJournalChange[]): Promise<void>;
  },
): FreshRssTwoWaySync {
  return new FreshRssTwoWaySync({
    getSettings: () => deps.getSettings(),
    saveSettings: () => deps.saveSettings(),
    deviceState: new FreshRssDeviceState(app.vault.adapter, {
      folder: getUserStateJournalFolder(
        resolvePluginDir(manifest, app.vault.configDir),
      ),
      deviceId: loadOrCreateDeviceId(app),
    }),
    journalReceived: (changes) => {
      void deps.recordArticleStates(
        changes.map(({ feedId, guid, field, value }) => ({
          feedId,
          guid,
          changes: { [field]: value },
        })),
      );
    },
  });
}
