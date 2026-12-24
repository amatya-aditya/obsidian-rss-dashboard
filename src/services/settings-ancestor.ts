import type { App } from "obsidian";
import { SETTINGS_ANCESTOR_STORAGE_KEY } from "../utils/settings-loader";
import {
  loadVaultLocalStorage,
  saveVaultLocalStorage,
} from "../utils/vault-local-storage";
import {
  addOwnValues,
  digestSettings,
  dropSettledOwnValues,
  type OwnSettingsValues,
  type SettingsAncestor,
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

/**
 * The `data.json` state this device last knew to be shared (ADR 0036), kept in
 * Obsidian's device-local storage for the vault so Sync never carries it.
 * Content hashes only, so no feed title or URL is stored.
 */
export class SettingsAncestorStore {
  constructor(private readonly app: App) {}

  /** The stored ancestor, or null when none was recorded or it is unreadable. */
  load(): SettingsAncestor | null {
    const stored = loadVaultLocalStorage(
      this.app,
      SETTINGS_ANCESTOR_STORAGE_KEY,
    );
    if (typeof stored !== "object" || stored === null) return null;
    const { groups, feeds, folders, own } = stored as Record<string, unknown>;
    if (!isHashMap(groups)) return null;
    const ancestor: SettingsAncestor = { groups };
    if (isHashMap(feeds)) ancestor.feeds = feeds;
    if (isHashMap(folders)) ancestor.folders = folders;
    const ownValues = readOwnValues(own);
    if (ownValues) ancestor.own = ownValues;
    return ancestor;
  }

  private save(ancestor: SettingsAncestor): void {
    saveVaultLocalStorage(this.app, SETTINGS_ANCESTOR_STORAGE_KEY, ancestor);
  }

  /** Makes a file this device loaded from outside the new ancestor. */
  record(file: Record<string, unknown>): void {
    let own: OwnSettingsValues | undefined;
    try {
      own = this.load()?.own;
    } catch {
      // Without them, an earlier change made here reads as the other device's.
    }
    this.save({ ...digestSettings(file), ...(own && { own }) });
  }

  /**
   * Remembers what this device wrote, so a delivery that still holds an earlier
   * change made here is not read as the other device's edit (#2237). Never
   * moves the ancestor, and does nothing before there is one.
   */
  noteOwnWrite(file: Record<string, unknown>): void {
    const ancestor = this.load();
    if (ancestor === null) return;
    const own = addOwnValues(ancestor, digestSettings(file));
    if (own !== null) this.save({ ...ancestor, own });
  }

  /** Forgets this device's own values for all that a delivery settled. */
  settle(
    delivered: Record<string, unknown>,
    merged: Record<string, unknown>,
  ): void {
    const ancestor = this.load();
    if (!ancestor?.own) return;
    this.save({
      ...ancestor,
      own: dropSettledOwnValues(
        ancestor.own,
        digestSettings(delivered),
        digestSettings(merged),
      ),
    });
  }

  /** Records a file only when there is no ancestor yet; never moves one. */
  seedIfMissing(file: Record<string, unknown>): void {
    if (this.load() === null) this.record(file);
  }
}
