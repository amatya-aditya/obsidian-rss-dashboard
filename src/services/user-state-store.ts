import { App, Notice, normalizePath } from "obsidian";
import { resolveMetadataFolder } from "./storage-defaults";
import type {
  FeedItem,
  Feed,
  ArticleUserState,
  RssDashboardSettings,
  UserStateFile,
} from "../types/types";
import {
  cloneJson,
  comparableSnapshotJson,
  withSyncNonce,
} from "./storage-json";
import {
  FileArrivedDuringReplaceError,
  replaceFileWithTemp,
  writeVerifiedTemp,
} from "../utils/file-replace";
import {
  largeUserStateNotice,
  sizeOverSyncLimit,
} from "../utils/sync-file-size";
import { isHiddenFromSync } from "./feed-storage-shard";
import {
  UserStateJournal,
  foldUserStateJournalRecords,
  maxCheckpointSequence,
  type SavedArticleStates,
  type UserStateJournalChange,
} from "./user-state-journal";
import { UserStateCopies, parseUserStateFile } from "./user-state-copies";

/**
 * `user-state.json` schema version. Version 2 keys `states` by
 * `${feedId}:${guid}` instead of a bare GUID, so two feeds carrying the same
 * GUID no longer overwrite each other's article state (issue #278). Version 3
 * adds hydration-gated garbage-collection timestamps (issue #315). Version 4
 * adds the device-local journal checkpoint sequence (#1386). Version 5 adds the
 * per-device checkpoint map so one device's checkpoint never suppresses another
 * device's pending records (#1380).
 */
const USER_STATE_KEY_VERSION = 5;
/** First version whose files carry `checkpointByDevice` (#1380). */
const PER_DEVICE_CHECKPOINT_VERSION = 5;
const USER_STATE_QUALIFIED_VERSION = 2;
const USER_STATE_GC_HORIZON_MS = 90 * 24 * 60 * 60 * 1000;

function userStateKey(feedId: string, guid: string): string {
  return `${feedId}:${guid}`;
}

function feedIdOfStateKey(key: string): string {
  const separatorIndex = key.indexOf(":");
  return separatorIndex === -1 ? "" : key.slice(0, separatorIndex);
}

/**
 * Copies a persisted entry's article state onto a loaded item. Used both when
 * hydrating and when adopting disk state for an item that missed hydration.
 */
function applyPersistedState(item: FeedItem, state: ArticleUserState): void {
  item.read = state.read ?? false;
  item.starred = state.starred ?? false;
  item.tags = state.tags ? cloneJson(state.tags) : [];
  if (state.autoTagExceptions) {
    item.autoTagExceptions = [...state.autoTagExceptions];
  } else {
    delete item.autoTagExceptions;
  }
  item.saved = state.saved ?? false;
  if (state.autoReadRuleIds) {
    item.autoReadRuleIds = [...state.autoReadRuleIds];
  } else {
    delete item.autoReadRuleIds;
  }
  if (state.savedFilePath) item.savedFilePath = state.savedFilePath;
  if (state.playbackProgress)
    item.playbackProgress = cloneJson(state.playbackProgress);
}

function hasArticleStateSignal(item: FeedItem): boolean {
  return Boolean(
    item.read ||
    item.starred ||
    item.tags?.length ||
    item.autoTagExceptions?.length ||
    item.saved ||
    item.autoReadRuleIds?.length ||
    item.playbackProgress,
  );
}

/** How often a save starts again after a file arrived in its place (#2286). */
const SAVE_ATTEMPTS = 3;

function storageLog(_message: string, _details?: unknown): void {}

function storageError(
  _message: string,
  _error: unknown,
  _details?: unknown,
): void {}

export interface UserStateStoreOptions {
  /**
   * Wraps the write of `user-state.json`; receives the final path and the
   * content that lands there, so the settings store can record it (#1413).
   */
  writeWrapper?: <T>(
    target: { path: string; content: string },
    fn: () => Promise<T>,
  ) => Promise<T>;
  /** Called with the text of `user-state.json` after each read of it. */
  onFileRead?: (path: string, text: string) => void;
  onUserStateHealthChange?: () => void;
  /**
   * Feed IDs whose shard was successfully read and structurally validated in
   * this plugin session, with the GUIDs present in that validated read. Owned
   * and filled by the repository's shard hydration (issue #315).
   */
  hydratedShardGuidsByFeedId: ReadonlyMap<string, ReadonlySet<string>>;
}

/**
 * The contents of `user-state.json`; `restored` when an older copy replaces
 * them, `recovered` when they come from the temporary file of a save that was
 * cut short.
 */
type UserStateReadResult =
  | { status: "missing" }
  | { status: "unreadable" }
  | {
      status: "ok";
      file: UserStateFile;
      restored?: true;
      recovered?: true;
    };

/** What the user can do about an absent or damaged `user-state.json`. */
export interface UserStateRecovery {
  /** Whether this device holds an older copy to restore. */
  hasCopy: boolean;
}

/** Restore this device's older copy, or go on without the file. */
export type UserStateRestoreSource = "copy" | "empty";

export interface UserStateSaveOptions {
  /** Trust loaded flags, including explicit resets and import rollback snapshots. */
  authoritativeLoadedState?: boolean;
  /** Only forward bundle restores invalidate pre-import absence evidence. */
  restoresArticlePresence?: boolean;
  /** A confirmed null-load install is creating its first persisted feed data. */
  initializeEmptySnapshot?: boolean;
  /** Reject instead of skipping the save when the file is unreadable. */
  requireWrite?: boolean;
}

/**
 * Article state (read, starred, tags, saved, playback position) kept in
 * `user-state.json` by Shard storage v2.
 */
export class UserStateStore {
  private hydratedShardGuidsByFeedId: ReadonlyMap<string, ReadonlySet<string>>;
  /**
   * Feed IDs this device removed this session (a feed it loaded or persisted
   * that has since left its feed list) whose article state has not yet been
   * removed by a successful `user-state.json` save. Only these lose their
   * state immediately; any other feed missing from the list may exist on
   * another device (issue #374). Held in memory only.
   */
  private pendingFeedRemovals = new Set<string>();
  private writeWrapper?: <T>(
    target: { path: string; content: string },
    fn: () => Promise<T>,
  ) => Promise<T>;
  private onFileRead?: (path: string, text: string) => void;
  /**
   * `${feedId}:${guid}` keys of items whose in-memory flags are known to
   * reflect persisted user state this session (applied by `hydrateSettings`,
   * or adopted lazily by `saveUserStateFromFeeds` the first time a feed's
   * item becomes available after missing that hydration pass). Until an
   * item is in this set, its default `false` flags are unread parser output,
   * not a deliberate reset, so a persisted entry for it must not be
   * overwritten with those defaults (issue #278).
   */
  private syncedUserStateKeys = new Set<string>();
  /**
   * Explicit bundle restorations invalidate earlier absence evidence for
   * these articles. The exemption spans every later save in this session,
   * not only the import save: the old shard snapshot cannot start another
   * absence timer. The next hydration clears it without treating imported
   * items as a validated shard read (issue #963).
   */
  private restoredUserStateKeys = new Set<string>();
  private warnedUserStateUnreadable = false;
  private userStateUnreadable = false;
  private onUserStateHealthChange?: () => void;
  private app: App;
  private journal: UserStateJournal | null = null;
  private copies: UserStateCopies | null = null;
  private hasNotifiedRestore = false;
  private hasNotifiedLargeFile = false;
  /** Whether the loaded marks come from an older copy that no save wrote yet. */
  private isLoadedFromCopy = false;
  private recovery: UserStateRecovery | null = null;
  /**
   * The states and checkpoints the current load replayed over, waiting for the
   * load to finish so the write gate is open again. The load holds the gate
   * closed while it hydrates, so `truncateJournal` would skip the work if it
   * ran there (#1520).
   */
  private pendingLoadTruncation: SavedArticleStates | null = null;
  /**
   * Highest sequence per device that the last load replayed into the loaded
   * articles, or null when no load replayed the journal. A save folds another
   * device's records only up to it: a later one is not in memory yet, so the
   * save would write this device's older values over it (#2129).
   */
  private replayedThroughByDevice: Record<string, number> | null = null;
  /**
   * Whether the last load replayed a change of this device that the snapshot
   * it read does not hold (#2229), or kept state that it lacks (#2258).
   */
  private hasUnsharedChanges = false;
  /**
   * Article state as this session last loaded or saved it. A feed deleted on
   * another device loses its state in the shared file there. If this device
   * keeps the feed, that file must not clear the state here too (#2258).
   */
  private lastKnownStates: {
    path: string;
    states: Record<string, ArticleUserState>;
  } | null = null;
  /** Settles once every save requested so far has finished (#2091). */
  private saveChain: Promise<void> = Promise.resolve();
  /** Configured by the settings store, which owns the one write gate. */
  private isPersistenceSuppressed!: () => boolean;
  private getStorageMode!: () => RssDashboardSettings["storageMode"];

  constructor(app: App, options: UserStateStoreOptions) {
    this.app = app;
    this.writeWrapper = options.writeWrapper;
    this.onFileRead = options.onFileRead;
    this.onUserStateHealthChange = options.onUserStateHealthChange;
    this.hydratedShardGuidsByFeedId = options.hydratedShardGuidsByFeedId;
  }

  /**
   * Points the store at the device-local journal folder. The settings store
   * owns the plugin folder and the one persistence gate (ADR 0024), so it
   * configures both here rather than the repository duplicating that policy.
   */
  public configureDeviceLocalJournal(options: {
    pluginDir: string;
    isPersistenceSuppressed: () => boolean;
    getStorageMode: () => RssDashboardSettings["storageMode"];
  }): void {
    this.isPersistenceSuppressed = options.isPersistenceSuppressed;
    this.getStorageMode = options.getStorageMode;
    const pluginDir = options.pluginDir.trim();
    // Deliberately no `writeWrapper`: that wrapper records a watched file's
    // content, and the journal is device-local and unwatched. Journal writes
    // never touch `user-state.json` (#1380). Journal writes are serialized by the journal's own chain.
    this.journal = pluginDir
      ? new UserStateJournal(this.app, { pluginDir })
      : null;
    this.copies = pluginDir
      ? new UserStateCopies(this.app, { pluginDir })
      : null;
  }

  /**
   * Appends article-state changes to the device-local journal so they survive
   * an abrupt close before the shared snapshot is rewritten. Callers pass
   * changes already applied to the in-memory items. This does not persist the
   * snapshot; #1387 calls it from the coalesced queue.
   *
   * The journal intentionally covers only the v2 shared snapshot (#1380).
   * Shard storage v1 keeps state in shard content and Legacy JSON keeps it in
   * `data.json`, so those deprecated modes write no journal record.
   */
  public async appendChanges(
    changes: readonly UserStateJournalChange[],
  ): Promise<void> {
    if (!this.journal) return;
    if (this.getStorageMode() !== "vault-shards-v2") return;
    if (this.isPersistenceSuppressed()) return;
    await this.journal.append(changes);
  }

  public isUnreadable(): boolean {
    return this.userStateUnreadable;
  }

  /** The choices for the file the last load could not use, or null. */
  public getRecovery(): UserStateRecovery | null {
    return this.recovery;
  }

  /** Forgets a feed's article state on the next save (issue #374). */
  public markFeedRemoved(feedId: string): void {
    this.pendingFeedRemovals.add(feedId);
  }

  private recordUserStateHealth(status: "missing" | "unreadable" | "ok"): void {
    const unreadable = status === "unreadable";
    if (unreadable) {
      this.warnUserStateUnreadable();
    }
    if (unreadable === this.userStateUnreadable) {
      return;
    }
    this.userStateUnreadable = unreadable;
    this.onUserStateHealthChange?.();
  }

  /**
   * Applies persisted article state to every loaded item, resetting items
   * with none, and reports whether `user-state.json` was loaded.
   */
  public async applyToFeeds(settings: RssDashboardSettings): Promise<boolean> {
    this.pendingLoadTruncation = null;
    this.replayedThroughByDevice = null;
    this.hasUnsharedChanges = false;
    this.restoredUserStateKeys.clear();
    const userStateResult = await this.readUserState(settings);
    this.recordUserStateHealth(userStateResult.status);
    const userState =
      userStateResult.status === "ok" ? userStateResult.file : null;
    const userStateLoaded = Boolean(userState);
    const isRestored =
      userStateResult.status === "ok" && userStateResult.restored === true;
    this.isLoadedFromCopy = isRestored;
    if (isRestored) this.notifyRestored();
    this.recovery = userStateLoaded
      ? null
      : { hasCopy: (await this.readCopy(settings)) !== null };
    const { states: resolvedStates } = this.resolvePersistedUserState(
      userState,
      settings,
    );
    const didKeepStates =
      userState !== null && this.keepKnownStates(settings, resolvedStates);
    // An unreadable snapshot cannot be rewritten, so its file also refuses
    // every save. Replaying pending records over it would show state this
    // session can never persist, so replay is skipped and the default state is
    // shown until the user chooses how to go on (#1387, #2268).
    await this.replayJournal(
      settings,
      userState,
      resolvedStates,
      userStateResult.status !== "unreadable",
    );
    // After the replay, which sets it for the journal's own changes.
    const isRecovered =
      userStateResult.status === "ok" && userStateResult.recovered === true;
    if (didKeepStates || isRestored || isRecovered) {
      this.hasUnsharedChanges = true;
    }
    if (userState) {
      this.lastKnownStates = {
        path: this.getUserStatePath(settings),
        states: { ...this.knownStatesFor(settings), ...resolvedStates },
      };
    }
    for (const feed of settings.feeds) {
      const feedId = feed.feedId ?? "";
      for (const item of feed.items) {
        const state = resolvedStates[userStateKey(feedId, item.guid)];
        if (state) {
          applyPersistedState(item, state);
        } else {
          item.read = false;
          item.starred = false;
          item.tags = [];
          item.saved = false;
          delete item.savedFilePath;
          delete item.playbackProgress;
        }
        this.syncedUserStateKeys.add(userStateKey(feedId, item.guid));
      }
    }
    return userStateLoaded;
  }

  /** Applies article state to one recovered shard without resetting load bookkeeping. */
  public async applyToFeed(
    settings: RssDashboardSettings,
    feed: Feed,
  ): Promise<void> {
    const userStateResult = await this.readUserState(settings);
    this.recordUserStateHealth(userStateResult.status);
    const userState =
      userStateResult.status === "ok" ? userStateResult.file : null;
    const scopedSettings = { ...settings, feeds: [feed] };
    const { states } = this.resolvePersistedUserState(
      userState,
      scopedSettings,
    );
    if (userState) this.keepKnownStates(scopedSettings, states);
    await this.replayJournal(
      scopedSettings,
      userState,
      states,
      userStateResult.status !== "unreadable",
      false,
    );
    for (const item of feed.items) {
      const state = states[userStateKey(feed.feedId ?? "", item.guid)];
      if (state) {
        applyPersistedState(item, state);
      } else {
        item.read = false;
        item.starred = false;
        item.tags = [];
        item.saved = false;
        delete item.savedFilePath;
        delete item.playbackProgress;
      }
    }
  }

  private knownStatesFor(
    settings: RssDashboardSettings,
  ): Record<string, ArticleUserState> {
    return this.lastKnownStates?.path === this.getUserStatePath(settings)
      ? this.lastKnownStates.states
      : {};
  }

  /**
   * Adds the last known state of each loaded article that the file has no entry
   * for, and returns whether it added any. A star or read mark that another
   * device removed keeps its entry, so a missing one is no such change (#2258).
   */
  private keepKnownStates(
    settings: RssDashboardSettings,
    states: Record<string, ArticleUserState>,
  ): boolean {
    const known = this.knownStatesFor(settings);
    let didKeep = false;
    for (const feed of settings.feeds) {
      for (const item of feed.items) {
        const key = userStateKey(feed.feedId ?? "", item.guid);
        if (states[key] || !known[key]) continue;
        states[key] = cloneJson(known[key]);
        didKeep = true;
      }
    }
    return didKeep;
  }

  /** A feed that is gone here must not get its state back later (#2258). */
  public forgetUnlistedStates(settings: RssDashboardSettings): void {
    if (this.lastKnownStates === null) return;
    const listed = new Set(settings.feeds.map((feed) => feed.feedId ?? ""));
    const { path, states } = this.lastKnownStates;
    const isListed = (key: string) => listed.has(feedIdOfStateKey(key));
    if (Object.keys(states).every(isListed)) return;
    this.lastKnownStates = {
      path,
      states: Object.fromEntries(
        Object.entries(states).filter(([key]) => isListed(key)),
      ),
    };
  }

  private getMetadataFolder(settings: RssDashboardSettings): string {
    return resolveMetadataFolder(settings.metadataStorageFolder);
  }

  private getUserStatePath(settings: RssDashboardSettings): string {
    return normalizePath(`${this.getMetadataFolder(settings)}/user-state.json`);
  }

  /**
   * Replays journal records newer than the snapshot's checkpoint over the
   * snapshot's state before it is applied to loaded items. Replay is ordered
   * by sequence and idempotent: the same journal over the same snapshot
   * produces the same state. A record is skipped only when its own device's
   * checkpoint covers it, so another device's checkpoint never suppresses this
   * device's pending records (#1380).
   */
  private async replayJournal(
    settings: RssDashboardSettings,
    snapshot: UserStateFile | null,
    states: Record<string, ArticleUserState>,
    replay: boolean,
    trackLoadBookkeeping = true,
  ): Promise<void> {
    if (!this.journal || settings.storageMode !== "vault-shards-v2") return;
    const checkpointByDevice = this.resolvedCheckpointByDevice(snapshot);
    // Seed this device's appends above its own checkpoint. Another device's
    // higher checkpoint must not inflate this device's sequence, or a record
    // this device never folded could later be mistaken for already-folded
    // (#1380).
    this.journal.ensureSequenceFloor(
      checkpointByDevice[this.journal.deviceId] ?? 0,
    );
    const records = await this.journal.read();
    if (!replay) {
      if (trackLoadBookkeeping) this.replayedThroughByDevice = {};
      return;
    }
    const replayedThroughByDevice = foldUserStateJournalRecords(
      states,
      records,
      checkpointByDevice,
    );
    // This load read the snapshot back with its checkpoints intact, so the
    // records they cover are no longer the only copy. Records replayed just now
    // are not covered until a save writes them (#2129). The load holds the write
    // gate closed until it finishes, though, so hand the truncation to
    // `completeLoad` for once the gate reopens (#1520).
    if (trackLoadBookkeeping) {
      this.pendingLoadTruncation = {
        states: snapshot?.states ?? {},
        checkpointByDevice,
      };
      this.replayedThroughByDevice = replayedThroughByDevice;
      const { deviceId } = this.journal;
      this.hasUnsharedChanges =
        (replayedThroughByDevice[deviceId] ?? 0) >
        (checkpointByDevice[deviceId] ?? 0);
    }
  }

  /**
   * Finishes the current load's journal bookkeeping once the write gate has
   * reopened: drops the records the snapshot read at the start of the load
   * already covers. A load that failed, unreadable vault metadata, and the 3.0
   * read-only cutoff all leave the gate closed, so nothing is dropped then; the
   * remembered checkpoints are cleared either way (#1520).
   */
  public async completeLoad(): Promise<void> {
    const loaded = this.pendingLoadTruncation;
    this.pendingLoadTruncation = null;
    if (loaded) await this.truncateJournal(loaded.checkpointByDevice, loaded);
  }

  /**
   * Whether `user-state.json` lacked a change of this device when it was last
   * loaded, such as after sync replaced it with another device's copy, or the
   * state of a feed this device keeps (#2258). Other
   * devices see that change only once this device writes the file again
   * (#2229). Another device's records do not count: that device writes them.
   */
  public lacksChangesOfThisDevice(): boolean {
    return this.hasUnsharedChanges;
  }

  /**
   * The per-device folded-sequence floor a snapshot records. A v5 snapshot
   * carries `checkpointByDevice` directly; a v3/v4 snapshot has only the legacy
   * global `checkpointSequence`, which is credited to the path-derived ID that
   * this device's records carried at the time (#1380, #2126). Such a file may
   * come from an older version on another device, which would lose its own later
   * changes to every kept record. This device therefore counts as saved what it
   * has already seen saved (#2191).
   */
  private resolvedCheckpointByDevice(
    snapshot: UserStateFile | null,
  ): Record<string, number> {
    if (snapshot?.checkpointByDevice) {
      return cloneJson(snapshot.checkpointByDevice);
    }
    const legacy = snapshot?.checkpointSequence ?? 0;
    const deviceId = this.journal?.legacyCheckpointDeviceId;
    const checkpoints: Record<string, number> = {};
    if (legacy && deviceId) checkpoints[deviceId] = legacy;
    const saved = this.journal?.savedSequence ?? 0;
    if (
      this.journal &&
      snapshot &&
      snapshot.version < PER_DEVICE_CHECKPOINT_VERSION &&
      saved > 0
    ) {
      checkpoints[this.journal.deviceId] = saved;
    }
    return checkpoints;
  }

  /**
   * The per-device checkpoints a previously-read snapshot held, or none. Used by
   * `save` to bound truncation by checkpoints that survived on disk rather than
   * the ones being written right now (#1380).
   */
  private checkpointsReadBack(
    existing:
      | { status: "missing" }
      | { status: "unreadable" }
      | { status: "ok"; file: UserStateFile },
  ): Record<string, number> {
    if (existing.status !== "ok") return {};
    return this.resolvedCheckpointByDevice(existing.file);
  }

  /**
   * Path of a `user-state.json` left behind by a previous Shard storage v2
   * setup, or null when none applies.
   *
   * Only v2 reads that file, so in any other mode it is inert while still
   * holding a full copy of article state. It is surfaced rather than deleted
   * because after a revert it is the only standalone copy of that state.
   */
  public async findOrphaned(
    settings: RssDashboardSettings,
  ): Promise<string | null> {
    if (settings.storageMode === "vault-shards-v2") {
      return null;
    }

    const path = this.getUserStatePath(settings);
    return (await this.app.vault.adapter.exists(path)) ? path : null;
  }

  /**
   * Reads `user-state.json`. A damaged one, such as an empty file after a
   * device crash, is replaced by this device's older copy, and the next save
   * writes that over it. A missing one is not: it may still arrive through
   * sync, so that is the user's choice (#2268).
   */
  private async readUserState(
    settings: RssDashboardSettings,
  ): Promise<UserStateReadResult> {
    const path = this.getUserStatePath(settings);
    const raw = await this.readSnapshotRecoveringTemp(path);
    if (raw === null) return { status: "missing" };
    const file = parseUserStateFile(raw);
    if (file) return { status: "ok", file };
    const interrupted = await this.readInterruptedSave(path);
    if (interrupted) {
      return { status: "ok", file: interrupted, recovered: true };
    }
    const copy = await this.readCopy(settings);
    if (!copy) return { status: "unreadable" };
    await this.copies?.keepDamaged(raw);
    return { status: "ok", file: copy, restored: true };
  }

  /**
   * The marks of a save in place that was cut short, which leaves
   * `user-state.json` damaged and its temporary file whole (#2276).
   */
  private async readInterruptedSave(
    path: string,
  ): Promise<UserStateFile | null> {
    const tempPath = `${path}.tmp`;
    if (!(await this.app.vault.adapter.exists(tempPath))) return null;
    return parseUserStateFile(await this.app.vault.adapter.read(tempPath));
  }

  /** This device's older copy, brought up to date with this session. */
  private async readCopy(
    settings: RssDashboardSettings,
  ): Promise<UserStateFile | null> {
    if (settings.storageMode !== "vault-shards-v2") return null;
    const path = this.getUserStatePath(settings);
    const copy = await this.copies?.newest(path);
    if (!copy) return null;
    const known = cloneJson(this.knownStatesFor(settings));
    return { ...copy, states: { ...copy.states, ...known } };
  }

  /**
   * Writes a usable `user-state.json` in place of an absent or damaged one, as
   * the user chose. A file that has arrived meanwhile stays. False means that
   * there was no copy left to restore (#2268).
   */
  public restore(
    settings: RssDashboardSettings,
    source: UserStateRestoreSource,
  ): Promise<boolean> {
    const run = this.saveChain.then(async () => {
      const path = this.getUserStatePath(settings);
      const raw = await this.readSnapshotRecoveringTemp(path);
      if (raw !== null && parseUserStateFile(raw)) return true;
      const copy = source === "copy" ? await this.readCopy(settings) : null;
      if (source === "copy" && !copy) return false;
      if (raw !== null) await this.copies?.keepDamaged(raw);
      await this.writeUserState(
        settings,
        copy ?? { version: USER_STATE_KEY_VERSION, states: {} },
      );
      return true;
    });
    this.saveChain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  /**
   * Whether sync delivered a usable file after the damaged one was replaced in
   * memory by an older copy. Reads without recording: nothing is loaded yet.
   */
  public async hasFileArrivedAfterRestore(
    settings: RssDashboardSettings,
  ): Promise<boolean> {
    if (!this.isLoadedFromCopy) return false;
    try {
      const path = this.getUserStatePath(settings);
      return (
        parseUserStateFile(await this.app.vault.adapter.read(path)) !== null
      );
    } catch {
      return false;
    }
  }

  /**
   * Reads the file that a save builds on. If the loaded marks come from an
   * older copy and a usable file has arrived since, that file is loaded first.
   * The save would otherwise write the older marks over newer ones (#2268).
   */
  private async readBeforeSave(
    settings: RssDashboardSettings,
    options: UserStateSaveOptions,
  ): Promise<UserStateReadResult> {
    if (
      !this.isLoadedStateFinal(options) &&
      (await this.hasFileArrivedAfterRestore(settings))
    ) {
      await this.applyToFeeds(settings);
    }
    return this.readUserState(settings);
  }

  /** Whether the loaded marks were chosen as a whole, such as by an import. */
  private isLoadedStateFinal(options: UserStateSaveOptions): boolean {
    return Boolean(
      options.authoritativeLoadedState || options.restoresArticlePresence,
    );
  }

  /**
   * Applies what a file that arrived during a save changed since `previous`,
   * the file that save was built on. A save trusts the loaded marks, so the next
   * attempt would otherwise write the older ones over it (#2286). This device's
   * own pending changes stay on top.
   */
  private async takeInArrivedStates(
    settings: RssDashboardSettings,
    previous: UserStateReadResult,
  ): Promise<void> {
    const arrived = await this.readUserState(settings);
    if (arrived.status !== "ok") return;
    const before = this.resolvePersistedUserState(
      previous.status === "ok" ? previous.file : null,
      settings,
    ).states;
    const { states } = this.resolvePersistedUserState(arrived.file, settings);
    await this.replayJournal(settings, arrived.file, states, true, false);
    for (const feed of settings.feeds) {
      for (const item of feed.items) {
        const key = userStateKey(feed.feedId ?? "", item.guid);
        const state = states[key];
        // A missing entry is no change by another device (#2258).
        if (!state || JSON.stringify(state) === JSON.stringify(before[key])) {
          continue;
        }
        applyPersistedState(item, state);
        this.syncedUserStateKeys.add(key);
      }
    }
  }

  private notifyRestored(): void {
    if (this.hasNotifiedRestore) return;
    this.hasNotifiedRestore = true;
    new Notice(
      "RSS Dashboard: user-state.json was damaged. Your read, starred, saved and tag marks were restored from a copy on this device. The latest changes may be missing.",
      10000,
    );
  }

  /**
   * Reads the snapshot, recovering a completed sibling `.tmp` left behind when
   * a checkpoint crashed between removing the old snapshot and renaming the
   * new one into place. In that window `user-state.json` is gone and the
   * journal already lost the records a previous checkpoint folded in, so the
   * `.tmp` — written whole before the remove — is the only copy of the state
   * (#1380).
   */
  private async readSnapshotRecoveringTemp(
    path: string,
  ): Promise<string | null> {
    if (await this.app.vault.adapter.exists(path)) {
      const text = await this.app.vault.adapter.read(path);
      this.onFileRead?.(path, text);
      return text;
    }
    const tempPath = `${path}.tmp`;
    if (await this.app.vault.adapter.exists(tempPath)) {
      return this.app.vault.adapter.read(tempPath);
    }
    return null;
  }

  public async load(
    settings: RssDashboardSettings,
  ): Promise<UserStateFile | null> {
    const result = await this.readUserState(settings);
    return result.status === "ok" ? result.file : null;
  }

  // Without a copy on this device, an unreadable file may be all that is left
  // of the user's article state, so no save overwrites it; warn once instead.
  private warnUserStateUnreadable(): void {
    if (this.warnedUserStateUnreadable) {
      return;
    }
    this.warnedUserStateUnreadable = true;
    new Notice(
      "RSS Dashboard: user-state.json could not be read. Read, starred, and tag changes will not be saved. Open the dashboard to see what you can do.",
    );
  }

  /**
   * Resolves `user-state.json` into the current `${feedId}:${guid}` keyed
   * shape, migrating a pre-#278 file (bare-GUID keys, `version: 1`) in
   * memory: every bare-GUID entry — from a legacy file's `states`, or from a
   * previous migration's leftover `unattributedLegacyStates` — is retried
   * against every feed whose shard has been successfully validated this
   * session. Because the legacy format could not distinguish feeds, a GUID
   * present in more than one validated shard is applied to each of them once,
   * reproducing the old (ambiguous) lookup; from that point each feed's copy
   * diverges independently.
   *
   * A bare-GUID entry whose feed has not hydrated yet in this session
   * matches nothing and is returned in `unattributed` instead of being
   * dropped, so it survives to be retried on a later hydrate or save once
   * that feed's items are available.
   */
  private resolvePersistedUserState(
    userState: UserStateFile | null,
    settings: RssDashboardSettings,
  ): {
    states: Record<string, ArticleUserState>;
    unattributed: Record<string, ArticleUserState>;
  } {
    if (!userState) {
      return { states: {}, unattributed: {} };
    }

    const isMigrated = userState.version >= USER_STATE_QUALIFIED_VERSION;
    const states = isMigrated ? cloneJson(userState.states) : {};
    const pendingLegacy = isMigrated
      ? cloneJson(userState.unattributedLegacyStates ?? {})
      : cloneJson(userState.states);

    const unattributed: Record<string, ArticleUserState> = {};
    for (const [guid, legacyState] of Object.entries(pendingLegacy)) {
      let matchedAny = false;
      for (const feed of settings.feeds) {
        const feedId = feed.feedId ?? "";
        const hydratedGuids = this.hydratedShardGuidsByFeedId.get(feedId);
        if (hydratedGuids?.has(guid)) {
          states[userStateKey(feedId, guid)] = cloneJson(legacyState);
          matchedAny = true;
        }
      }
      if (!matchedAny) {
        unattributed[guid] = legacyState;
      }
    }

    return { states, unattributed };
  }

  /**
   * Merges the loaded article state into the snapshot. Saves run one at a
   * time: they share one temporary file and each builds on the snapshot the
   * save before it wrote, so an overlap could rename an empty file into place
   * or drop a change (#2091). A failed save rejects for its own caller only.
   */
  public save(
    settings: RssDashboardSettings,
    options: UserStateSaveOptions = {},
  ): Promise<void> {
    const run = this.saveChain.then(() =>
      this.saveTakingInArrivals(settings, options),
    );
    this.saveChain = run.catch(() => undefined);
    return run;
  }

  /** Whether a save would be written, rather than skipped for an unreadable file. */
  public async isSnapshotWritable(
    settings: RssDashboardSettings,
  ): Promise<boolean> {
    await this.settleSaves();
    return (await this.readUserState(settings)).status !== "unreadable";
  }

  /** Resolves once every save requested so far has finished or failed. */
  public settleSaves(): Promise<void> {
    return this.saveChain;
  }

  /** Saves again if a file from another device got in the way (#2286). */
  private async saveTakingInArrivals(
    settings: RssDashboardSettings,
    options: UserStateSaveOptions,
  ): Promise<void> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.saveSnapshot(settings, options);
      } catch (error) {
        const isRetried =
          error instanceof FileArrivedDuringReplaceError &&
          attempt < SAVE_ATTEMPTS;
        if (!isRetried) throw error;
      }
    }
  }

  private async saveSnapshot(
    settings: RssDashboardSettings,
    options: UserStateSaveOptions,
  ): Promise<void> {
    // `user-state.json` is a durable store that gets updated, not rebuilt: an
    // item absent from memory (a feed that failed to hydrate, whose shard
    // hasn't synced yet, or whose item retention pruned) must not read as
    // intent to delete its state (issue #278). Start from what's already on
    // disk and only touch entries for items actually loaded right now.
    const existing = await this.readBeforeSave(settings, options);
    this.recordUserStateHealth(existing.status);
    if (existing.status === "unreadable") {
      if (options.requireWrite) {
        throw new Error("user-state.json is unreadable.");
      }
      return;
    }
    const { states, unattributed } = this.resolvePersistedUserState(
      existing.status === "ok" ? existing.file : null,
      settings,
    );
    // Fold pending journal records into the state this save writes, so the
    // checkpoint it records really covers every replayed record — including
    // one whose article is no longer loaded in memory.
    const checkpointByDevice = await this.foldJournalIntoSnapshot(
      settings,
      states,
      existing.status === "ok" ? existing.file : null,
    );
    const missingSinceByStateKey =
      existing.status === "ok"
        ? cloneJson(existing.file.missingSinceByStateKey ?? {})
        : {};
    const unattributedFirstObservedAtByGuid =
      existing.status === "ok"
        ? cloneJson(existing.file.unattributedFirstObservedAtByGuid ?? {})
        : {};
    const unrecognizedFeedSinceByFeedId =
      existing.status === "ok"
        ? cloneJson(existing.file.unrecognizedFeedSinceByFeedId ?? {})
        : {};
    const now = Date.now();
    // Stage new restorations until the write succeeds, so a failed import
    // cannot leave GC exemptions behind when its caller rolls back.
    const stagedRestoredKeys = options.restoresArticlePresence
      ? new Set(this.restoredUserStateKeys)
      : this.restoredUserStateKeys;

    const currentFeedIds = this.mergeLoadedItems(
      settings,
      states,
      Boolean(options.authoritativeLoadedState),
      options.restoresArticlePresence ? stagedRestoredKeys : undefined,
    );
    // A stateless restored article can have an old timer but no entry in
    // `states`. Invalidate all restored keys, not only the entries GC visits.
    for (const key of stagedRestoredKeys) {
      delete missingSinceByStateKey[key];
    }

    const { settleRemovals, stateKeysByUnrecognizedFeedId } =
      this.applyFeedRemovals(states, missingSinceByStateKey, currentFeedIds);

    this.expireUnrecognizedFeeds(
      states,
      missingSinceByStateKey,
      unrecognizedFeedSinceByFeedId,
      stateKeysByUnrecognizedFeedId,
      now,
    );

    this.expireMissingArticles(
      states,
      missingSinceByStateKey,
      currentFeedIds,
      now,
      stagedRestoredKeys,
    );

    this.expireUnattributedLegacy(
      unattributed,
      unattributedFirstObservedAtByGuid,
      now,
    );

    // A confirmed fresh install must establish the v2 snapshot alongside its
    // first persisted feed data, even when every article still has default
    // state. Other missing-file saves may race a real snapshot still syncing
    // in from another device, so keep them read-only.
    if (
      existing.status === "missing" &&
      Object.keys(states).length === 0 &&
      Object.keys(unattributed).length === 0 &&
      !options.initializeEmptySnapshot
    ) {
      this.restoredUserStateKeys = stagedRestoredKeys;
      settleRemovals();
      return;
    }

    const userStateFile = this.createUserStateFile({
      states,
      unattributed,
      checkpointByDevice,
      missingSinceByStateKey,
      unattributedFirstObservedAtByGuid,
      unrecognizedFeedSinceByFeedId,
    });

    await this.writeIfChanged(settings, options, existing, userStateFile);
    this.isLoadedFromCopy = false;
    await this.saveCopyIfDue(settings, userStateFile);
    // Keep the records this checkpoint just folded in: a sync client can
    // replace the snapshot with an older copy right after the write, and the
    // journal is the only copy of that change until a later read shows the
    // checkpoint on disk. Truncate through the per-device checkpoints that the
    // existing file already held before this write, never the ones just written
    // (#1380).
    // What was just written still shows which kept records are outdated (#2191).
    await this.truncateJournal(this.checkpointsReadBack(existing), {
      states,
      checkpointByDevice,
    });
    this.restoredUserStateKeys = stagedRestoredKeys;
    this.lastKnownStates = { path: this.getUserStatePath(settings), states };
    this.forgetUnlistedStates(settings);
    settleRemovals();
    storageLog(
      "Saved user-state.json with " + Object.keys(states).length + " entries.",
    );
  }

  /**
   * A save that changes nothing must leave the file untouched: the fresh sync
   * nonce alone would make Obsidian Sync see a changed file after every plugin
   * load (#1411).
   */
  private async writeIfChanged(
    settings: RssDashboardSettings,
    options: UserStateSaveOptions,
    existing: UserStateReadResult,
    userStateFile: UserStateFile,
  ): Promise<void> {
    if (await this.isSnapshotUnchanged(settings, existing, userStateFile)) {
      return;
    }
    try {
      await this.writeUserState(settings, userStateFile);
    } catch (error) {
      if (
        error instanceof FileArrivedDuringReplaceError &&
        !this.isLoadedStateFinal(options)
      ) {
        await this.takeInArrivedStates(settings, existing);
      }
      throw error;
    }
  }

  private async saveCopyIfDue(
    settings: RssDashboardSettings,
    saved: UserStateFile,
  ): Promise<void> {
    if (settings.storageMode !== "vault-shards-v2") return;
    await this.copies?.saveIfDue(this.getUserStatePath(settings), saved);
  }

  /**
   * Whether `userStateFile` holds exactly what is already in place on disk.
   * A snapshot recovered from the sibling `.tmp` or from an older copy is not
   * yet in place, so it never counts as unchanged.
   */
  private async isSnapshotUnchanged(
    settings: RssDashboardSettings,
    existing: UserStateReadResult,
    userStateFile: UserStateFile,
  ): Promise<boolean> {
    if (existing.status !== "ok" || existing.restored || existing.recovered) {
      return false;
    }
    if (
      comparableSnapshotJson(existing.file) !==
      comparableSnapshotJson(userStateFile)
    ) {
      return false;
    }
    return this.app.vault.adapter.exists(this.getUserStatePath(settings));
  }

  private createUserStateFile(options: {
    states: Record<string, ArticleUserState>;
    unattributed: Record<string, ArticleUserState>;
    checkpointByDevice: Readonly<Record<string, number>>;
    missingSinceByStateKey: Record<string, number>;
    unattributedFirstObservedAtByGuid: Record<string, number>;
    unrecognizedFeedSinceByFeedId: Record<string, number>;
  }): UserStateFile {
    const {
      states,
      unattributed,
      checkpointByDevice,
      missingSinceByStateKey,
      unattributedFirstObservedAtByGuid,
      unrecognizedFeedSinceByFeedId,
    } = options;
    const checkpointSequence = maxCheckpointSequence(checkpointByDevice);
    return withSyncNonce({
      version: USER_STATE_KEY_VERSION,
      states,
      ...(checkpointSequence > 0 ? { checkpointSequence } : {}),
      ...(Object.keys(checkpointByDevice).length > 0
        ? { checkpointByDevice: { ...checkpointByDevice } }
        : {}),
      ...(Object.keys(unattributed).length > 0
        ? { unattributedLegacyStates: unattributed }
        : {}),
      ...(Object.keys(missingSinceByStateKey).length > 0
        ? { missingSinceByStateKey }
        : {}),
      ...(Object.keys(unattributedFirstObservedAtByGuid).length > 0
        ? { unattributedFirstObservedAtByGuid }
        : {}),
      ...(Object.keys(unrecognizedFeedSinceByFeedId).length > 0
        ? { unrecognizedFeedSinceByFeedId }
        : {}),
    });
  }

  private mergeLoadedItems(
    settings: RssDashboardSettings,
    states: Record<string, ArticleUserState>,
    authoritativeLoadedState: boolean,
    stagedRestoredKeys?: Set<string>,
  ): Set<string> {
    const currentFeedIds = new Set<string>();
    for (const feed of settings.feeds) {
      const feedId = feed.feedId ?? "";
      currentFeedIds.add(feedId);

      for (const item of feed.items) {
        const key = userStateKey(feedId, item.guid);
        stagedRestoredKeys?.add(key);
        this.mergeLoadedItem(key, item, states, authoritativeLoadedState);
      }
    }
    return currentFeedIds;
  }

  private mergeLoadedItem(
    key: string,
    item: FeedItem,
    states: Record<string, ArticleUserState>,
    authoritativeLoadedState: boolean,
  ): void {
    const baseline = states[key];

    // An item this session has never synced with persisted state (it
    // arrived via a refresh after its feed missed the one
    // `hydrateSettings` pass, e.g. a shard that failed to read at
    // startup and only succeeded later) still carries default `false`
    // parser output, not a deliberate reset. Adopt the disk truth for it
    // instead of overwriting that truth with those defaults, then treat
    // it as synced from here on so a genuine later reset is trusted.
    if (!this.syncedUserStateKeys.has(key)) {
      this.syncedUserStateKeys.add(key);
      // A replacing bundle supplies deliberate state, not parser defaults.
      // Trust it only for this save; ordinary missing-shard recovery stays guarded.
      if (baseline && !authoritativeLoadedState) {
        applyPersistedState(item, baseline);
        return;
      }
    }

    if (!hasArticleStateSignal(item) && !baseline) {
      return;
    }

    const state: ArticleUserState = {
      read: Boolean(item.read),
      starred: Boolean(item.starred),
      saved: Boolean(item.saved),
      ...(item.autoReadRuleIds
        ? { autoReadRuleIds: [...item.autoReadRuleIds] }
        : {}),
    };
    if (item.tags && item.tags.length > 0) state.tags = cloneJson(item.tags);
    if (item.autoTagExceptions && item.autoTagExceptions.length > 0) {
      state.autoTagExceptions = [...item.autoTagExceptions];
    }
    if (item.savedFilePath) state.savedFilePath = item.savedFilePath;
    if (item.playbackProgress)
      state.playbackProgress = cloneJson(item.playbackProgress);
    states[key] = state;
  }

  private applyFeedRemovals(
    states: Record<string, ArticleUserState>,
    missingSinceByStateKey: Record<string, number>,
    currentFeedIds: Set<string>,
  ): {
    settleRemovals: () => void;
    stateKeysByUnrecognizedFeedId: Map<string, string[]>;
  } {
    // A feed loses its article state immediately only when this device removed
    // it. A feed merely absent from this device's list may still be listed on
    // another device sharing this file (issue #374).
    const consideredRemovals = [...this.pendingFeedRemovals];
    const removedFeedIds = new Set(
      consideredRemovals.filter((feedId) => !currentFeedIds.has(feedId)),
    );
    const settleRemovals = () => {
      for (const feedId of consideredRemovals) {
        this.pendingFeedRemovals.delete(feedId);
      }
    };
    // Any other feed missing from this device's list keeps its state for the
    // same horizon as a missing article, so a device that has not received
    // the feed yet, or restored an older list, cannot erase it.
    const stateKeysByUnrecognizedFeedId = new Map<string, string[]>();
    for (const key of Object.keys(states)) {
      const feedId = feedIdOfStateKey(key);
      if (removedFeedIds.has(feedId)) {
        delete states[key];
        delete missingSinceByStateKey[key];
        continue;
      }
      if (currentFeedIds.has(feedId)) {
        continue;
      }
      const keys = stateKeysByUnrecognizedFeedId.get(feedId) ?? [];
      keys.push(key);
      stateKeysByUnrecognizedFeedId.set(feedId, keys);
    }
    return { settleRemovals, stateKeysByUnrecognizedFeedId };
  }

  private expireUnrecognizedFeeds(
    states: Record<string, ArticleUserState>,
    missingSinceByStateKey: Record<string, number>,
    unrecognizedFeedSinceByFeedId: Record<string, number>,
    stateKeysByUnrecognizedFeedId: Map<string, string[]>,
    now: number,
  ): void {
    for (const feedId of Object.keys(unrecognizedFeedSinceByFeedId)) {
      if (!stateKeysByUnrecognizedFeedId.has(feedId)) {
        delete unrecognizedFeedSinceByFeedId[feedId];
      }
    }

    for (const [feedId, keys] of stateKeysByUnrecognizedFeedId) {
      let unrecognizedSince = unrecognizedFeedSinceByFeedId[feedId];
      if (
        typeof unrecognizedSince !== "number" ||
        !Number.isFinite(unrecognizedSince)
      ) {
        unrecognizedSince = now;
        unrecognizedFeedSinceByFeedId[feedId] = unrecognizedSince;
      }

      if (now - unrecognizedSince >= USER_STATE_GC_HORIZON_MS) {
        for (const key of keys) {
          delete states[key];
          delete missingSinceByStateKey[key];
        }
        delete unrecognizedFeedSinceByFeedId[feedId];
        storageLog("Expired unrecognized feed state", {
          feedId,
          unrecognizedSince,
        });
      }
    }
  }

  private expireMissingArticles(
    states: Record<string, ArticleUserState>,
    missingSinceByStateKey: Record<string, number>,
    currentFeedIds: Set<string>,
    now: number,
    restoredUserStateKeys: ReadonlySet<string>,
  ): void {
    for (const key of Object.keys(states)) {
      // A confirmed restoration supersedes the pre-import absence, including
      // on later ordinary saves in the same session. Only fresh hydration
      // may supply new absence evidence for this article.
      if (restoredUserStateKeys.has(key)) {
        delete missingSinceByStateKey[key];
        continue;
      }

      const separatorIndex = key.indexOf(":");
      const feedId = separatorIndex === -1 ? "" : key.slice(0, separatorIndex);
      const guid = separatorIndex === -1 ? "" : key.slice(separatorIndex + 1);
      const hydratedGuids = this.hydratedShardGuidsByFeedId.get(feedId);

      // Missing or corrupt shards do not provide deletion evidence. Keep any
      // existing timestamp dormant until a later successful hydrate proves the
      // feed's current contents. An unrecognized feed's state follows the
      // feed-level horizon above instead.
      if (!hydratedGuids || !currentFeedIds.has(feedId)) {
        continue;
      }

      if (hydratedGuids.has(guid)) {
        delete missingSinceByStateKey[key];
        continue;
      }

      let missingSince = missingSinceByStateKey[key];
      if (typeof missingSince !== "number" || !Number.isFinite(missingSince)) {
        missingSince = now;
        missingSinceByStateKey[key] = missingSince;
      }

      if (now - missingSince >= USER_STATE_GC_HORIZON_MS) {
        delete states[key];
        delete missingSinceByStateKey[key];
        storageLog("Expired missing article state", { key, missingSince });
      }
    }
  }

  private expireUnattributedLegacy(
    unattributed: Record<string, ArticleUserState>,
    unattributedFirstObservedAtByGuid: Record<string, number>,
    now: number,
  ): void {
    for (const guid of Object.keys(unattributedFirstObservedAtByGuid)) {
      if (!unattributed[guid]) {
        delete unattributedFirstObservedAtByGuid[guid];
      }
    }

    for (const guid of Object.keys(unattributed)) {
      let firstObservedAt = unattributedFirstObservedAtByGuid[guid];
      if (
        typeof firstObservedAt !== "number" ||
        !Number.isFinite(firstObservedAt)
      ) {
        firstObservedAt = now;
        unattributedFirstObservedAtByGuid[guid] = firstObservedAt;
      }

      if (now - firstObservedAt >= USER_STATE_GC_HORIZON_MS) {
        delete unattributed[guid];
        delete unattributedFirstObservedAtByGuid[guid];
        storageLog("Expired unattributed legacy article state", {
          guid,
          firstObservedAt,
        });
      }
    }
  }

  private async foldJournalIntoSnapshot(
    settings: RssDashboardSettings,
    states: Record<string, ArticleUserState>,
    snapshot: UserStateFile | null,
  ): Promise<Record<string, number>> {
    const checkpointByDevice = this.resolvedCheckpointByDevice(snapshot);
    if (!this.journal || settings.storageMode !== "vault-shards-v2") {
      return checkpointByDevice;
    }
    // Seed this device's appends above its own checkpoint. Another device's
    // higher checkpoint must not inflate this device's sequence (#1380).
    this.journal.ensureSequenceFloor(
      checkpointByDevice[this.journal.deviceId] ?? 0,
    );
    // Another device's record that arrived after the load stays in the journal
    // for the next load to replay (#2129).
    const { deviceId } = this.journal;
    const replayedThrough = this.replayedThroughByDevice;
    const records = (await this.journal.read()).filter(
      (record) =>
        !replayedThrough ||
        record.deviceId === deviceId ||
        record.seq <= (replayedThrough[record.deviceId] ?? 0),
    );
    // The checkpoint covers exactly the records read here and folded below.
    // An append that lands after this read gets a higher sequence and replays
    // next time instead of being truncated unseen (#1387).
    return foldUserStateJournalRecords(states, records, checkpointByDevice);
  }

  /**
   * Drops the records that checkpoints on disk already cover. Callers pass the
   * per-device checkpoints read back from the snapshot, never ones just
   * written, so the journal stays the only copy of a change until the shared
   * file has been seen holding it (#1380). A failure is logged, not surfaced:
   * leftover records are skipped by replay through the snapshot's checkpoint
   * (#1387).
   */
  private async truncateJournal(
    checkpointByDevice: Readonly<Record<string, number>>,
    saved: SavedArticleStates,
  ): Promise<void> {
    if (!this.journal || this.getStorageMode() !== "vault-shards-v2") return;
    if (this.isPersistenceSuppressed()) return;
    try {
      await this.journal.dropCoveredRecords(checkpointByDevice, saved);
    } catch (error) {
      storageError(
        "Failed to truncate the user-state journal after checkpoint",
        error,
      );
    }
  }

  private async writeUserState(
    settings: RssDashboardSettings,
    userStateFile: UserStateFile,
  ): Promise<void> {
    const path = this.getUserStatePath(settings);

    // Ensure metadata folder exists
    const normalizedFolder = normalizePath(this.getMetadataFolder(settings));
    const folderExists = await this.app.vault.adapter.exists(normalizedFolder);
    if (!folderExists) {
      try {
        await this.app.vault.createFolder(normalizedFolder);
      } catch {
        // ignore race conditions
      }
    }

    const indented = JSON.stringify(userStateFile, null, 2);
    const isLarge = sizeOverSyncLimit(indented) !== null;
    const content = isLarge ? JSON.stringify(userStateFile) : indented;
    const writeUserState = () =>
      this.writeUserStateSafely(path, content, isLarge);
    if (this.writeWrapper) {
      await this.writeWrapper({ path, content }, writeUserState);
    } else {
      await writeUserState();
    }
    if (isLarge && !isHiddenFromSync(normalizedFolder)) {
      this.notifyLargeFile(content);
    }
  }

  /** Says once a session that Obsidian Sync Standard skips the file. */
  private notifyLargeFile(content: string): void {
    const bytes = sizeOverSyncLimit(content);
    if (bytes === null || this.hasNotifiedLargeFile) return;
    this.hasNotifiedLargeFile = true;
    new Notice(largeUserStateNotice(bytes), 10000);
  }

  /**
   * Writes the snapshot to a sibling temporary file and renames it into place,
   * so a sync tool or crash never observes a partially written
   * `user-state.json` (#1387). The old snapshot is only removed once the
   * temporary file reads back whole (#2091).
   *
   * With `inPlace`, the snapshot is written over instead. Obsidian Sync can
   * take the replacement for a deletion, and does not undo it when the new file
   * is over its size limit, so the other devices lost the file (#2276). The
   * temporary file stays until the snapshot reads back whole, so one complete
   * copy exists at every step.
   */
  private async writeUserStateSafely(
    path: string,
    content: string,
    inPlace: boolean,
  ): Promise<void> {
    const tempPath = `${path}.tmp`;
    try {
      await writeVerifiedTemp(this.app.vault.adapter, tempPath, content);
      if (!inPlace) {
        await replaceFileWithTemp(this.app.vault.adapter, tempPath, path);
      }
    } catch (error) {
      try {
        // Once the old snapshot is gone the temporary file is the only copy,
        // and the next read recovers from it.
        if (await this.app.vault.adapter.exists(path)) {
          await this.app.vault.adapter.remove(tempPath);
        }
      } catch {
        // The failed write already left an artifact; a lingering temp file is
        // harmless and never read as the snapshot.
      }
      throw error;
    }
    if (!inPlace) return;
    await writeVerifiedTemp(this.app.vault.adapter, path, content);
    try {
      await this.app.vault.adapter.remove(tempPath);
    } catch {
      // It is read only when the snapshot is missing or damaged.
    }
  }
}
