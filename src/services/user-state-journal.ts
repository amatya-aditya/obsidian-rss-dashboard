import { App, normalizePath } from "obsidian";
import type { ArticleUserState, FeedItem, Tag } from "../types/types";
import { cloneJson } from "./storage-json";
import { replaceFileWithTemp, writeVerifiedTemp } from "../utils/file-replace";
import {
  loadVaultLocalStorage,
  saveVaultLocalStorage,
} from "../utils/vault-local-storage";

/**
 * Device-local folder inside the plugin directory (#1386). It is deliberately
 * outside the shared metadata folder and outside the feed shards folder, so no
 * sync, export, migration, repair, or auto-backup path reaches the journal.
 */
export const USER_STATE_JOURNAL_FOLDER = "device-local";
export const USER_STATE_JOURNAL_FILE = "user-state-journal.jsonl";

/**
 * Obsidian local-storage key of this device's journal ID (#2126). It is not a
 * file in the device-local folder because a tool that syncs the whole plugin
 * folder would give two devices the same ID. A factory reset keeps it.
 */
const JOURNAL_DEVICE_ID_STORAGE_KEY = "rss-journal-device-id";

/**
 * Obsidian local-storage key of the highest change number this device has used
 * (#2158). It is kept next to the device ID because neither the journal, which
 * cleanup empties, nor `user-state.json`, which a sync tool can replace with an
 * older copy, always remembers it.
 */
const JOURNAL_LAST_SEQUENCE_STORAGE_KEY = "rss-journal-last-sequence";

/**
 * Obsidian local-storage key of the highest change number of this device that
 * was seen saved in the shared snapshot. A snapshot written by a version
 * without per-device checkpoints does not say it (#2191).
 */
const JOURNAL_SAVED_SEQUENCE_STORAGE_KEY = "rss-journal-saved-sequence";

/**
 * How long this device keeps a record that the shared snapshot already holds,
 * and how many it keeps at most. A sync tool can still replace the snapshot
 * with another device's copy that never had the change (#2191).
 */
const SAVED_RECORD_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_SAVED_RECORDS = 2000;

/**
 * Cleanup waits for this many of this device's expired records, so playback
 * progress does not rewrite the journal on every save (#2191).
 */
const MIN_EXPIRED_RECORDS_TO_REWRITE = 200;

/**
 * Article-state fields that can be absent on an article and therefore need an
 * explicit tombstone to clear on replay: `read`, `starred`, and `saved` are
 * booleans whose `false` value is itself the cleared state, but `tags`,
 * `savedFilePath`, and `playbackProgress` have no "empty" JSON value.
 */
export type ClearedArticleStateField =
  "tags" | "autoTagExceptions" | "savedFilePath" | "playbackProgress";

/**
 * The changed fields of one article plus the fields a change explicitly clears.
 * `clearedFields` is a tombstone: JSON drops `undefined`, so a rollback that
 * restores "this article never had tags" cannot be expressed by omitting
 * `tags` — replay must be told to delete it (#1380).
 */
export interface UserStateJournalChanges extends ArticleUserState {
  clearedFields?: readonly ClearedArticleStateField[];
}

/** The changed fields of one article, appended as one journal record. */
export interface UserStateJournalChange {
  feedId: string;
  guid: string;
  changes: UserStateJournalChanges;
}

/**
 * One self-contained, append-only journal record. `seq` orders records and is
 * compared with the shared snapshot's per-device checkpoint on replay.
 */
export interface UserStateJournalRecord {
  seq: number;
  deviceId: string;
  timestamp: number;
  feedId: string;
  guid: string;
  changes: UserStateJournalChanges;
}

export interface UserStateJournalOptions {
  /** Device-local plugin folder (`manifest.dir`), never a shared folder. */
  pluginDir: string;
}

function storageError(_message: string, _error: unknown): void {}

export function getUserStateJournalFolder(pluginDir: string): string {
  return normalizePath(
    `${pluginDir.replace(/^\/+|\/+$/g, "")}/${USER_STATE_JOURNAL_FOLDER}`,
  );
}

export function getUserStateJournalPath(pluginDir: string): string {
  return normalizePath(
    `${getUserStateJournalFolder(pluginDir)}/${USER_STATE_JOURNAL_FILE}`,
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function copyTag(tag: Tag): Tag {
  return {
    name: tag.name,
    ...(tag.color === undefined ? {} : { color: tag.color }),
    ...(tag.textColor === undefined ? {} : { textColor: tag.textColor }),
  };
}

function readAutoReadRuleIds(
  value: Record<string, unknown>,
  changes: UserStateJournalChanges,
): boolean {
  if (!("autoReadRuleIds" in value)) return true;
  const ruleIds = value.autoReadRuleIds;
  if (
    !Array.isArray(ruleIds) ||
    !ruleIds.every((id) => typeof id === "string")
  ) {
    return false;
  }
  changes.autoReadRuleIds = [...ruleIds];
  return true;
}

function readAutoTagExceptions(
  value: Record<string, unknown>,
  changes: UserStateJournalChanges,
): boolean {
  if (!("autoTagExceptions" in value)) return true;
  const names = value.autoTagExceptions;
  if (
    !Array.isArray(names) ||
    !names.every((name) => typeof name === "string")
  ) {
    return false;
  }
  changes.autoTagExceptions = [...names];
  return true;
}

/**
 * The article-state fields of an in-memory update, ready to journal. Fields the
 * update does not carry are omitted so replay leaves them as the snapshot has
 * them (#1387). A field the update carries with an explicit `undefined` value
 * becomes a tombstone in `clearedFields`, so replay removes it instead of
 * leaving a stale value (#1380).
 */
export function articleStateFromUpdates(
  updates: Partial<FeedItem>,
): UserStateJournalChanges {
  const state: UserStateJournalChanges = {};
  const clearedFields: ClearedArticleStateField[] = [];
  if (typeof updates.read === "boolean") state.read = updates.read;
  if (
    Array.isArray(updates.autoReadRuleIds) &&
    updates.autoReadRuleIds.every((id) => typeof id === "string")
  ) {
    state.autoReadRuleIds = [...updates.autoReadRuleIds];
  }
  if (typeof updates.starred === "boolean") state.starred = updates.starred;
  if (typeof updates.saved === "boolean") state.saved = updates.saved;
  if (typeof updates.savedFilePath === "string") {
    state.savedFilePath = updates.savedFilePath;
  } else if (
    "savedFilePath" in updates &&
    updates.savedFilePath === undefined
  ) {
    clearedFields.push("savedFilePath");
  }
  if (Array.isArray(updates.tags)) {
    state.tags = updates.tags.map(copyTag);
  } else if ("tags" in updates && updates.tags === undefined) {
    clearedFields.push("tags");
  }
  if (Array.isArray(updates.autoTagExceptions)) {
    state.autoTagExceptions = [...updates.autoTagExceptions];
  } else if (
    "autoTagExceptions" in updates &&
    updates.autoTagExceptions === undefined
  ) {
    clearedFields.push("autoTagExceptions");
  }
  if (updates.playbackProgress) {
    state.playbackProgress = {
      position: updates.playbackProgress.position,
      duration: updates.playbackProgress.duration,
      lastUpdated: updates.playbackProgress.lastUpdated,
    };
  } else if (
    "playbackProgress" in updates &&
    updates.playbackProgress === undefined
  ) {
    clearedFields.push("playbackProgress");
  }
  if (clearedFields.length > 0) state.clearedFields = clearedFields;
  return state;
}

/** The article state an item currently holds, for a save-path journal record. */
export function articleStateFromItem(item: FeedItem): ArticleUserState {
  const state: ArticleUserState = {
    read: Boolean(item.read),
    starred: Boolean(item.starred),
    saved: Boolean(item.saved),
    ...(item.autoReadRuleIds
      ? { autoReadRuleIds: [...item.autoReadRuleIds] }
      : {}),
  };
  if (item.tags && item.tags.length > 0) {
    state.tags = item.tags.map(copyTag);
  }
  if (item.autoTagExceptions && item.autoTagExceptions.length > 0) {
    state.autoTagExceptions = [...item.autoTagExceptions];
  }
  if (item.savedFilePath) state.savedFilePath = item.savedFilePath;
  if (item.playbackProgress) {
    state.playbackProgress = {
      position: item.playbackProgress.position,
      duration: item.playbackProgress.duration,
      lastUpdated: item.playbackProgress.lastUpdated,
    };
  }
  return state;
}

function isTag(value: unknown): value is Tag {
  return (
    isRecord(value) &&
    typeof value.name === "string" &&
    (!("color" in value) || typeof value.color === "string") &&
    (!("textColor" in value) || typeof value.textColor === "string")
  );
}

const CLEARABLE_FIELDS = new Set<ClearedArticleStateField>([
  "tags",
  "autoTagExceptions",
  "savedFilePath",
  "playbackProgress",
]);

/**
 * Validates a record's `clearedFields` tombstone list, rejecting an entry that
 * is not a clearable article-state field. Absent is an empty list.
 */
function parseClearedFields(value: unknown): ClearedArticleStateField[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return null;
  const fields: ClearedArticleStateField[] = [];
  for (const field of value) {
    if (
      typeof field !== "string" ||
      !CLEARABLE_FIELDS.has(field as ClearedArticleStateField)
    ) {
      return null;
    }
    fields.push(field as ClearedArticleStateField);
  }
  return fields;
}

/**
 * Keeps only the known article-state fields a record carries, and rejects the
 * record when a present field has the wrong shape. Rejecting rather than
 * coercing keeps a partially written record from corrupting replay.
 */
function readChangedFields(value: unknown): UserStateJournalChanges | null {
  const changes: UserStateJournalChanges = {};
  if (
    !isRecord(value) ||
    !readAutoReadRuleIds(value, changes) ||
    !readAutoTagExceptions(value, changes)
  ) {
    return null;
  }
  for (const field of ["read", "starred", "saved"] as const) {
    if (!(field in value)) continue;
    if (typeof value[field] !== "boolean") return null;
    changes[field] = value[field];
  }

  if ("tags" in value) {
    if (!Array.isArray(value.tags) || !value.tags.every(isTag)) return null;
    changes.tags = value.tags.map(copyTag);
  }

  if ("savedFilePath" in value) {
    if (typeof value.savedFilePath !== "string") return null;
    changes.savedFilePath = value.savedFilePath;
  }

  if ("playbackProgress" in value) {
    const progress = value.playbackProgress;
    if (
      !isRecord(progress) ||
      typeof progress.position !== "number" ||
      typeof progress.duration !== "number" ||
      typeof progress.lastUpdated !== "number"
    ) {
      return null;
    }
    changes.playbackProgress = {
      position: progress.position,
      duration: progress.duration,
      lastUpdated: progress.lastUpdated,
    };
  }

  const clearedFields = parseClearedFields(value.clearedFields);
  if (clearedFields === null) return null;
  if (clearedFields.length > 0) changes.clearedFields = clearedFields;

  return Object.keys(changes).length > 0 ? changes : null;
}

function toJournalRecord(value: unknown): UserStateJournalRecord | null {
  if (!isRecord(value)) return null;
  const { seq, deviceId, timestamp, feedId, guid } = value;
  if (typeof seq !== "number" || !Number.isFinite(seq) || seq < 0) return null;
  if (typeof deviceId !== "string" || deviceId.length === 0) return null;
  if (typeof timestamp !== "number" || !Number.isFinite(timestamp)) return null;
  if (typeof feedId !== "string" || feedId.length === 0) return null;
  if (typeof guid !== "string" || guid.length === 0) return null;
  const changes = readChangedFields(value.changes);
  if (!changes) return null;
  return { seq, deviceId, timestamp, feedId, guid, changes };
}

/** One journal line as written, with its record when this version can read it. */
interface JournalLine {
  text: string;
  record: UserStateJournalRecord | null;
  /** The line's change number, or 0 when it has none. */
  seq: number;
}

/**
 * Every journal line in file order, without a torn final line. A line that is
 * not a valid record has a null record: a newer plugin version may have written
 * it, so a rewrite must keep its text (#2158).
 */
function parseJournalLines(raw: string): JournalLine[] {
  const texts = raw.split("\n").filter((text) => text.trim().length > 0);
  const lines: JournalLine[] = [];
  texts.forEach((text, index) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      // An interrupted append can only cut the final line short.
      if (index < texts.length - 1) lines.push({ text, record: null, seq: 0 });
      return;
    }
    const record = toJournalRecord(parsed);
    const seq = isRecord(parsed) ? parsed.seq : undefined;
    lines.push({
      text,
      record,
      seq: record?.seq ?? (Number.isSafeInteger(seq) ? (seq as number) : 0),
    });
  });
  return lines;
}

function recordsInSequence(
  lines: readonly JournalLine[],
): UserStateJournalRecord[] {
  return lines
    .flatMap((line) => (line.record ? [line.record] : []))
    .sort((left, right) => left.seq - right.seq);
}

/**
 * Parses journal lines in order, skipping any line that is not a complete,
 * valid record. An interrupted append leaves a partial final line; skipping it
 * keeps every earlier record and never fails startup.
 */
export function parseUserStateJournal(raw: string): UserStateJournalRecord[] {
  return recordsInSequence(parseJournalLines(raw));
}

/**
 * True when the snapshot already holds a record: its own device's checkpoint is
 * at or above its sequence. Replay and cleanup share this check, so cleanup
 * never drops a record that replay would still apply (#2129).
 */
function isCoveredByCheckpoint(
  record: UserStateJournalRecord,
  checkpointByDevice: Readonly<Record<string, number>>,
): boolean {
  return record.seq <= (checkpointByDevice[record.deviceId] ?? 0);
}

/** Every article-state field a record sets or clears on replay. */
function fieldsWrittenBy(changes: UserStateJournalChanges): string[] {
  const { clearedFields = [], ...values } = changes;
  return [
    ...Object.keys(values),
    ...clearedFields,
    ...(changes.saved === false ? ["savedFilePath"] : []),
  ];
}

/**
 * This device's records that the snapshot holds and that are no longer worth
 * keeping for a later replay: a newer record writes all the same fields, or the
 * record is past the age or count limit (#2191).
 */
function findExpiredRecords(
  records: readonly UserStateJournalRecord[],
  deviceId: string,
  checkpointByDevice: Readonly<Record<string, number>>,
): Set<UserStateJournalRecord> {
  const expired = new Set<UserStateJournalRecord>();
  const newerFieldsByArticle = new Map<string, Set<string>>();
  const oldestKept = Date.now() - SAVED_RECORD_RETENTION_MS;
  let kept = 0;
  for (const record of [...records].reverse()) {
    if (record.deviceId !== deviceId) continue;
    const key = `${record.feedId}:${record.guid}`;
    const newerFields = newerFieldsByArticle.get(key) ?? new Set<string>();
    newerFieldsByArticle.set(key, newerFields);
    const fields = fieldsWrittenBy(record.changes);
    const superseded = fields.every((field) => newerFields.has(field));
    for (const field of fields) newerFields.add(field);
    if (!isCoveredByCheckpoint(record, checkpointByDevice)) continue;
    if (
      superseded ||
      record.timestamp < oldestKept ||
      kept >= MAX_SAVED_RECORDS
    ) {
      expired.add(record);
    } else {
      kept += 1;
    }
  }
  return expired;
}

/** What the shared snapshot holds, to compare this device's records with. */
export interface SavedArticleStates {
  states: Readonly<Record<string, ArticleUserState>>;
  checkpointByDevice: Readonly<Record<string, number>>;
}

/** A field value in a form where every empty value, such as `false`, is equal. */
function comparableValue(field: string, value: unknown): string {
  if (!value || (Array.isArray(value) && value.length === 0)) return "";
  if (field === "tags") return JSON.stringify((value as Tag[]).map(copyTag));
  if (field === "playbackProgress") {
    const { position, duration, lastUpdated } = value as NonNullable<
      ArticleUserState["playbackProgress"]
    >;
    return JSON.stringify([position, duration, lastUpdated]);
  }
  return JSON.stringify(value);
}

/**
 * This device's saved records whose value the snapshot no longer has, mapped to
 * what is left of each record, or null when nothing is. The value was changed
 * later, by another device, by code that does not journal, or by deleting the
 * feed, so a kept record must not bring it back (#2191).
 *
 * Empty while the newest record of every field agrees with the snapshot, as
 * older ones then do no harm. A newer playback position is normal during
 * playback and is not a reason to rewrite the journal.
 */
function trimOutdatedRecords(
  records: readonly UserStateJournalRecord[],
  deviceId: string,
  { states, checkpointByDevice }: SavedArticleStates,
): Map<UserStateJournalRecord, UserStateJournalRecord | null> {
  const trimmed = new Map<
    UserStateJournalRecord,
    UserStateJournalRecord | null
  >();
  const checkedFields = new Set<string>();
  let mustTrim = false;
  for (const record of [...records].reverse()) {
    if (record.deviceId !== deviceId) continue;
    if (!isCoveredByCheckpoint(record, checkpointByDevice)) continue;
    const key = `${record.feedId}:${record.guid}`;
    const state = states[key] as ArticleUserState | undefined;
    const { clearedFields = [], ...values } = record.changes;
    const isCurrent = (field: string, value: unknown): boolean => {
      const current =
        state !== undefined &&
        comparableValue(field, state[field as keyof ArticleUserState]) ===
          comparableValue(field, value);
      const fieldKey = JSON.stringify([key, field]);
      const isNewest = !checkedFields.has(fieldKey);
      checkedFields.add(fieldKey);
      if (!current && isNewest) {
        mustTrim ||= !(field === "playbackProgress" && state?.playbackProgress);
      }
      return current;
    };
    const keptValues = Object.entries(values).filter(([field, value]) =>
      isCurrent(field, value),
    );
    const keptCleared = clearedFields.filter((field) =>
      isCurrent(field, undefined),
    );
    if (
      keptValues.length === Object.keys(values).length &&
      keptCleared.length === clearedFields.length
    ) {
      continue;
    }
    const changes: UserStateJournalChanges = {
      ...Object.fromEntries(keptValues),
      ...(keptCleared.length > 0 ? { clearedFields: keptCleared } : {}),
    };
    trimmed.set(
      record,
      Object.keys(changes).length > 0 ? { ...record, changes } : null,
    );
  }
  if (!mustTrim) trimmed.clear();
  return trimmed;
}

/**
 * Applies replayable records onto a snapshot-keyed state map in sequence order.
 * A record is already folded into the snapshot when its own device's checkpoint
 * is at or above its sequence; replay skips it, so applying the same journal
 * twice produces the same state. Another device's checkpoint never suppresses a
 * record. Returns the per-device checkpoint map after folding (#1380).
 */
export function foldUserStateJournalRecords(
  states: Record<string, ArticleUserState>,
  records: readonly UserStateJournalRecord[],
  checkpointByDevice: Readonly<Record<string, number>>,
): Record<string, number> {
  const foldedByDevice: Record<string, number> = { ...checkpointByDevice };
  for (const record of records) {
    if (isCoveredByCheckpoint(record, checkpointByDevice)) continue;

    const key = `${record.feedId}:${record.guid}`;
    const base = states[key] ? cloneJson(states[key]) : {};
    const changes = cloneJson(record.changes);
    const clearedFields = changes.clearedFields ?? [];
    delete changes.clearedFields;
    const merged = { ...base, ...changes };
    // Unsaving clears the note association, but a self-contained record cannot
    // carry an absent field. Treat `saved: false` as removing the old path so a
    // replay never resurrects a note the user detached (#1387). A tombstoned
    // field is removed outright (#1380).
    if (record.changes.saved === false) delete merged.savedFilePath;
    for (const field of clearedFields) delete merged[field];
    states[key] = merged;

    const deviceFloor = foldedByDevice[record.deviceId] ?? 0;
    if (record.seq > deviceFloor) foldedByDevice[record.deviceId] = record.seq;
  }
  return foldedByDevice;
}

/** The highest sequence in a per-device checkpoint map, for legacy readers. */
export function maxCheckpointSequence(
  checkpointByDevice: Readonly<Record<string, number>>,
): number {
  let max = 0;
  for (const sequence of Object.values(checkpointByDevice)) {
    if (Number.isFinite(sequence) && sequence > max) {
      max = Math.floor(sequence);
    }
  }
  return max;
}

/**
 * This device's random identifier, created once and kept in Obsidian's local
 * storage for the vault. The shared snapshot's `checkpointByDevice` is keyed by
 * it, so it must differ between devices and survive restarts (#2126). When
 * storage is unavailable the identifier lasts for this session only; replay
 * still works because each record carries the identifier it was written with.
 *
 * Known limit: cloning a computer's disk copies local storage, so both
 * computers then share one identifier.
 */
export function loadOrCreateDeviceId(app: App): string {
  try {
    const stored = loadVaultLocalStorage(app, JOURNAL_DEVICE_ID_STORAGE_KEY);
    if (typeof stored === "string" && stored.length > 0) return stored;
  } catch (error) {
    storageError("Failed to read the journal device ID", error);
  }

  const randomUuid = window.crypto?.randomUUID?.();
  const deviceId = `device-${randomUuid ?? `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`}`;
  try {
    saveVaultLocalStorage(app, JOURNAL_DEVICE_ID_STORAGE_KEY, deviceId);
  } catch (error) {
    storageError("Failed to store the journal device ID", error);
  }
  return deviceId;
}

/** A change number this device has stored, or 0 without one (#2158). */
function loadStoredSequence(app: App, key: string): number {
  try {
    const stored = loadVaultLocalStorage(app, key);
    if (Number.isSafeInteger(stored)) return Math.max(0, stored as number);
  } catch (error) {
    storageError("Failed to read a journal change number", error);
  }
  return 0;
}

/**
 * The identifier earlier versions derived from the vault path, or null where
 * the adapter exposes no path (mobile). Two computers with the same vault path
 * share it, so it is only used to read a v3/v4 snapshot (#2126).
 */
function pathHashDeviceId(app: App): string | null {
  let basePath = "";
  try {
    // `getBasePath` is a desktop-only adapter member.
    const adapter = app.vault.adapter as unknown as {
      getBasePath?: () => string;
    };
    basePath = adapter.getBasePath?.() ?? "";
  } catch {
    basePath = "";
  }
  if (!basePath) return null;

  let hash = 0x811c9dc5;
  for (let index = 0; index < basePath.length; index += 1) {
    hash ^= basePath.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `device-${hash.toString(16).padStart(8, "0")}`;
}

/**
 * Append-only, device-local journal for the shared article-state snapshot.
 * It intentionally covers only Shard storage v2's `user-state.json`: Shard
 * storage v1 keeps state in shard content and Legacy JSON keeps it in
 * `data.json`, both deprecated by ADR 0006 (#1380). Owned by `UserStateStore`;
 * callers append through that store so the write gate stays in one place.
 */
export class UserStateJournal {
  private readonly app: App;
  private readonly path: string;
  private readonly folder: string;
  /** Stable identifier for this device, recorded on every appended record. */
  readonly deviceId: string;
  /** Owner of a v3/v4 snapshot's single checkpoint counter; null on mobile. */
  readonly legacyCheckpointDeviceId: string | null;
  private loaded = false;
  /**
   * Serializes file operations so an append and a checkpoint's truncation
   * cannot interleave: a rewrite must never drop a record appended while it
   * was reading the file (#1387).
   */
  private operationChain: Promise<unknown> = Promise.resolve();
  /** Highest sequence assigned or read, so appended records stay ordered. */
  lastSequence = 0;
  /** Highest own sequence seen saved in the shared snapshot (#2191). */
  savedSequence = 0;

  constructor(app: App, options: UserStateJournalOptions) {
    this.app = app;
    this.path = getUserStateJournalPath(options.pluginDir);
    this.folder = getUserStateJournalFolder(options.pluginDir);
    this.deviceId = loadOrCreateDeviceId(app);
    this.legacyCheckpointDeviceId = pathHashDeviceId(app);
    this.lastSequence = loadStoredSequence(
      app,
      JOURNAL_LAST_SEQUENCE_STORAGE_KEY,
    );
    this.savedSequence = loadStoredSequence(
      app,
      JOURNAL_SAVED_SEQUENCE_STORAGE_KEY,
    );
  }

  /** Every complete record on disk, ordered by sequence. Missing is empty. */
  public async read(): Promise<UserStateJournalRecord[]> {
    this.loaded = true;
    await this.promoteInterruptedRewrite();
    const exists = await this.app.vault.adapter.exists(this.path);
    if (!exists) return [];
    try {
      const raw = await this.app.vault.adapter.read(this.path);
      const lines = parseJournalLines(raw);
      this.ensureSequenceAbove(lines);
      return recordsInSequence(lines);
    } catch (error) {
      storageError("Failed to read the user-state journal", error);
      return [];
    }
  }

  /**
   * A `rewrite` replaces the journal by removing it and renaming a completed
   * `.tmp` into place. A crash in that gap leaves the journal missing with the
   * whole content still in the `.tmp`; promote it so the records a truncation
   * was about to drop — or the tail repair just rewrote — are not lost (#1380).
   */
  private async promoteInterruptedRewrite(): Promise<void> {
    if (await this.app.vault.adapter.exists(this.path)) return;
    const tempPath = `${this.path}.tmp`;
    if (!(await this.app.vault.adapter.exists(tempPath))) return;
    try {
      await this.app.vault.adapter.rename(tempPath, this.path);
    } catch (error) {
      storageError("Failed to recover the user-state journal rewrite", error);
    }
  }

  /**
   * Raises the next sequence above a value the journal cannot see, such as this
   * device's checkpoint in the shared snapshot or records a checkpoint just
   * truncated. Without this, a fresh or emptied journal starts at 1 again and
   * replay skips every new record as already folded in (#1380).
   */
  public ensureSequenceFloor(sequence: number): void {
    if (!Number.isFinite(sequence)) return;
    const floor = Math.floor(sequence);
    if (floor <= this.lastSequence) return;
    this.lastSequence = floor;
    this.storeLastSequence();
  }

  /** Raises the floor over every line, also one this version cannot read. */
  private ensureSequenceAbove(lines: readonly JournalLine[]): void {
    this.ensureSequenceFloor(
      lines.reduce((highest, line) => Math.max(highest, line.seq), 0),
    );
  }

  /**
   * Remembers the highest number outside the journal and the shared snapshot,
   * so a restart with an empty journal and an older snapshot never reuses one
   * (#2158).
   */
  private storeLastSequence(): void {
    this.storeSequence(JOURNAL_LAST_SEQUENCE_STORAGE_KEY, this.lastSequence);
  }

  private storeSequence(key: string, sequence: number): void {
    if (!Number.isSafeInteger(sequence)) return;
    try {
      saveVaultLocalStorage(this.app, key, sequence);
    } catch (error) {
      storageError("Failed to store a journal change number", error);
    }
  }

  /** Remembers how far the shared snapshot was seen to hold this device. */
  private raiseSavedSequence(sequence: number): void {
    if (sequence <= this.savedSequence) return;
    this.savedSequence = sequence;
    this.storeSequence(JOURNAL_SAVED_SEQUENCE_STORAGE_KEY, sequence);
  }

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    await this.read();
  }

  private runExclusive<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.operationChain.then(operation, operation);
    this.operationChain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  /** True when the journal can safely receive another appended line. */
  private hasCompleteTail(raw: string): boolean {
    if (raw.length === 0) return true;
    if (!raw.endsWith("\n")) return false;

    const lines = raw.split("\n");
    const lastLine = lines[lines.length - 2] ?? "";
    if (lastLine.trim().length === 0) return true;
    try {
      JSON.parse(lastLine);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Rewrites the journal with the given lines, unchanged, through a temporary
   * file plus rename, so a crash leaves either the old file or the new one. The
   * caller has already validated that a rewrite is needed.
   */
  private async rewrite(lines: readonly JournalLine[]): Promise<void> {
    const content = lines.map((line) => `${line.text}\n`).join("");
    const tempPath = `${this.path}.tmp`;
    await writeVerifiedTemp(this.app.vault.adapter, tempPath, content);
    await replaceFileWithTemp(this.app.vault.adapter, tempPath, this.path);
  }

  /**
   * Drops a partial final line left by an interrupted append. Leaving it in
   * place would concatenate the next append onto the fragment, losing the
   * fragment and the new record together (#1380).
   */
  private async repairTornTail(): Promise<void> {
    if (!(await this.app.vault.adapter.exists(this.path))) return;
    const raw = await this.app.vault.adapter.read(this.path);
    if (this.hasCompleteTail(raw)) return;

    const lines = parseJournalLines(raw);
    this.ensureSequenceAbove(lines);
    await this.rewrite(lines);
  }

  /**
   * Appends one self-contained record per change. Invalid changes are skipped
   * rather than failing the append of valid ones.
   */
  public async append(
    changes: readonly UserStateJournalChange[],
  ): Promise<void> {
    if (changes.length === 0) return;
    await this.runExclusive(async () => {
      await this.ensureLoaded();
      await this.repairTornTail();

      const timestamp = Date.now();
      const lines: string[] = [];
      for (const change of changes) {
        const feedId = change.feedId.trim();
        const guid = change.guid.trim();
        const changedFields = readChangedFields(change.changes);
        if (!feedId || !guid || !changedFields) continue;
        this.lastSequence += 1;
        lines.push(
          JSON.stringify({
            seq: this.lastSequence,
            deviceId: this.deviceId,
            timestamp,
            feedId,
            guid,
            changes: changedFields,
          }),
        );
      }
      if (lines.length === 0) return;
      this.storeLastSequence();

      if (!(await this.app.vault.adapter.exists(this.folder))) {
        await this.app.vault.adapter.mkdir(this.folder);
      }
      await this.app.vault.adapter.append(this.path, `${lines.join("\n")}\n`);
    });
  }

  /**
   * Removes records that the shared snapshot already holds. Each device numbers
   * its own records, so one device's checkpoint never drops another's (#2129).
   * Another device's saved record goes at once. This device's own stay for a
   * while, because a sync tool can replace the snapshot with a copy that never
   * had them; its lower checkpoint then makes replay apply them again (#2191).
   * Values that `saved` shows were changed since are taken out of them.
   * A line this version cannot read stays as it is (#2158). Keeps the sequence
   * floor above this device's checkpoint so records appended later are
   * replayed. The rewrite goes through a temporary file plus rename so a crash
   * leaves either the old journal or the new one, never a half-written file; an
   * absent journal stays valid and only raises the floor (#1387, #1380).
   */
  public async dropCoveredRecords(
    checkpointByDevice: Readonly<Record<string, number>>,
    saved?: SavedArticleStates,
  ): Promise<void> {
    if (
      Object.keys(checkpointByDevice).length === 0 &&
      Object.keys(saved?.checkpointByDevice ?? {}).length === 0
    ) {
      return;
    }
    await this.runExclusive(async () => {
      this.ensureSequenceFloor(checkpointByDevice[this.deviceId] ?? 0);
      this.raiseSavedSequence(checkpointByDevice[this.deviceId] ?? 0);
      await this.ensureLoaded();
      if (!(await this.app.vault.adapter.exists(this.path))) return;
      const raw = await this.app.vault.adapter.read(this.path);
      const allLines = parseJournalLines(raw);
      const trimmed = saved
        ? trimOutdatedRecords(recordsInSequence(allLines), this.deviceId, saved)
        : new Map<UserStateJournalRecord, UserStateJournalRecord | null>();
      const lines = allLines.flatMap((line): JournalLine[] => {
        const record = line.record && trimmed.get(line.record);
        if (record === undefined || line.record === null) return [line];
        return record
          ? [{ ...line, record, text: JSON.stringify(record) }]
          : [];
      });
      const expired = findExpiredRecords(
        recordsInSequence(lines),
        this.deviceId,
        checkpointByDevice,
      );
      const isOtherDeviceSaved = ({ record }: JournalLine) =>
        record !== null &&
        record.deviceId !== this.deviceId &&
        isCoveredByCheckpoint(record, checkpointByDevice);
      if (
        trimmed.size === 0 &&
        expired.size < MIN_EXPIRED_RECORDS_TO_REWRITE &&
        !lines.some(isOtherDeviceSaved)
      ) {
        return;
      }
      const remaining = lines.filter(
        (line) =>
          !isOtherDeviceSaved(line) &&
          !(line.record && expired.has(line.record)),
      );

      await this.rewrite(remaining);
    });
  }
}
