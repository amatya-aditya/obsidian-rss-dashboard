import type { App } from "obsidian";
import { SETTINGS_ANCESTOR_STORAGE_KEY } from "../utils/settings-loader";
import {
  loadVaultLocalStorage,
  saveVaultLocalStorage,
} from "../utils/vault-local-storage";
import { hasNewerFeedRemovals, mergeFeedRemovals } from "./feed-removals";
import {
  addOwnValues,
  countOverrides,
  deletedFeedsAfterWrite,
  digestSettings,
  dropSettledOwnValues,
  type OwnSettingsValues,
  type SettingsAncestor,
  type SettingsOverride,
  type SettingsOverrides,
} from "./settings-group-merge";

function isHashMap(value: unknown): value is Record<string, string> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((entry) => typeof entry === "string")
  );
}

function isHashListMap(value: unknown): value is Record<string, string[]> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every(
      (list) =>
        Array.isArray(list) && list.every((entry) => typeof entry === "string"),
    )
  );
}

function readOwnValues(value: unknown): OwnSettingsValues | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { groups, feeds, folders } = value as Record<string, unknown>;
  if (!isHashListMap(groups) || !isHashListMap(feeds)) return undefined;
  if (!isHashListMap(folders)) return undefined;
  return { groups, feeds, folders };
}

function isOverrideMap(
  value: unknown,
): value is Record<string, SettingsOverride> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value as Record<string, unknown>).every((entry) => {
      if (typeof entry !== "object" || entry === null) return false;
      const { pair, times } = entry as Record<string, unknown>;
      return typeof pair === "string" && typeof times === "number";
    })
  );
}

function readOverrides(value: unknown): SettingsOverrides | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { groups, feeds, folders } = value as Record<string, unknown>;
  if (!isOverrideMap(groups) || !isOverrideMap(feeds)) return undefined;
  if (!isOverrideMap(folders)) return undefined;
  return { groups, feeds, folders };
}

/**
 * The `data.json` state this device last knew to be shared (ADR 0036), kept in
 * Obsidian's device-local storage for the vault so Sync never carries it.
 * Content hashes only, so no feed title or URL is stored.
 */
export class SettingsAncestorStore {
  /** Keys of the feeds in the file this device last loaded or wrote (#2244). */
  private listedFeeds: string[] = [];

  constructor(private readonly app: App) {}

  /**
   * Notes the feeds of a loaded file. A later write that lacks one of them
   * deletes it here; one that was already gone was deleted elsewhere.
   */
  noteListedFeeds(file: Record<string, unknown>): void {
    this.listedFeeds = Object.keys(digestSettings(file).feeds ?? {});
  }

  /** The stored ancestor, or null when none was recorded or it is unreadable. */
  load(): SettingsAncestor | null {
    const stored = loadVaultLocalStorage(
      this.app,
      SETTINGS_ANCESTOR_STORAGE_KEY,
    );
    if (typeof stored !== "object" || stored === null) return null;
    const {
      groups,
      feeds,
      folders,
      own,
      overrides,
      deletedFeeds,
      feedRemovals,
    } = stored as Record<string, unknown>;
    if (!isHashMap(groups)) return null;
    const ancestor: SettingsAncestor = { groups };
    if (isHashMap(feeds)) ancestor.feeds = feeds;
    if (isHashMap(folders)) ancestor.folders = folders;
    const ownValues = readOwnValues(own);
    if (ownValues) ancestor.own = ownValues;
    const overrideCounts = readOverrides(overrides);
    if (overrideCounts) ancestor.overrides = overrideCounts;
    if (
      Array.isArray(deletedFeeds) &&
      deletedFeeds.every((key) => typeof key === "string")
    ) {
      ancestor.deletedFeeds = deletedFeeds;
    }
    const removals = mergeFeedRemovals(feedRemovals, undefined);
    if (removals) ancestor.feedRemovals = removals;
    return ancestor;
  }

  private save(ancestor: SettingsAncestor): void {
    saveVaultLocalStorage(this.app, SETTINGS_ANCESTOR_STORAGE_KEY, ancestor);
  }

  /** Makes a file this device loaded from outside the new ancestor. */
  record(file: Record<string, unknown>): void {
    let previous: SettingsAncestor | null = null;
    try {
      previous = this.load();
    } catch {
      // Without them, an earlier change made here reads as the other device's.
    }
    const feedRemovals = mergeFeedRemovals(
      previous?.feedRemovals,
      file.feedRemovals,
    );
    this.save({
      ...digestSettings(file),
      ...(previous?.own && { own: previous.own }),
      ...(previous?.overrides && { overrides: previous.overrides }),
      ...(previous?.deletedFeeds && { deletedFeeds: previous.deletedFeeds }),
      ...(feedRemovals && { feedRemovals }),
    });
  }

  /**
   * Remembers what this device wrote, so a delivery that still holds an earlier
   * change made here is not read as the other device's edit (#2237). Never
   * moves the ancestor, and does nothing before there is one.
   */
  noteOwnWrite(file: Record<string, unknown>): void {
    const written = digestSettings(file);
    const listed = this.listedFeeds;
    this.listedFeeds = Object.keys(written.feeds ?? {});
    const ancestor = this.load();
    if (ancestor === null) return;
    const own = addOwnValues(ancestor, written);
    const deletedFeeds = deletedFeedsAfterWrite(
      ancestor.deletedFeeds,
      listed,
      written,
    );
    const feedRemovals = mergeFeedRemovals(
      ancestor.feedRemovals,
      file.feedRemovals,
    );
    const isSame =
      deletedFeeds.join() === (ancestor.deletedFeeds ?? []).join() &&
      !hasNewerFeedRemovals(feedRemovals, ancestor.feedRemovals);
    if (own === null && isSame) return;
    this.save({
      ...ancestor,
      ...(own && { own }),
      deletedFeeds,
      ...(feedRemovals && { feedRemovals }),
    });
  }

  /**
   * Forgets this device's own values for all that a delivery settled, and
   * counts the values that stood against it. `isWritten` is false while
   * storage is read-only: the other device cannot have seen them yet.
   */
  settle(
    delivered: Record<string, unknown>,
    merged: Record<string, unknown>,
    isWritten: boolean,
  ): void {
    const ancestor = this.load();
    if (ancestor === null) return;
    const left = digestSettings(delivered);
    const right = digestSettings(merged);
    this.save({
      ...ancestor,
      deletedFeeds: (ancestor.deletedFeeds ?? []).filter(
        (key) =>
          left.feeds?.[key] !== undefined && right.feeds?.[key] === undefined,
      ),
      ...(ancestor.own && {
        own: dropSettledOwnValues(ancestor.own, left, right),
      }),
      ...(isWritten && {
        overrides: countOverrides(ancestor.overrides, left, right),
      }),
    });
  }

  /** Records a file only when there is no ancestor yet; never moves one. */
  seedIfMissing(file: Record<string, unknown>): void {
    if (this.load() === null) this.record(file);
  }
}
