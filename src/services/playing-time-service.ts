import { normalizePath, type App } from "obsidian";
import { ensureVaultFolder } from "../utils/vault-files";
import {
  loadVaultLocalStorage,
  saveVaultLocalStorage,
} from "../utils/vault-local-storage";
import {
  addPlayed,
  addRecord,
  dayKey,
  joinOldDays,
  latestReset,
  newPlayingRecord,
  readPlayingRecord,
  writePlayingRecord,
  type PlayingCounts,
  type PlayingRecord,
} from "./playing-time";

const COPY_STORAGE_KEY = "rss-dashboard-playing-time";
const FOLDER_STORAGE_KEY = "rss-dashboard-playing-time-folder";
const SUBFOLDER = "playing-time";

/** While something plays, the file is written this often, for Sync's sake. */
const WRITE_WHILE_PLAYING_MS = 5 * 60 * 1000;
/** Joins a pause, an end and an undo into one write. */
const WRITE_DELAY_MS = 2000;

export interface PlayingTimeServiceOptions {
  /** The folder that holds the read and starred marks. */
  getMetadataFolder: () => string;
  getDeviceId: () => string;
  /** The setting "Count playing time", which is off by default. */
  isEnabled: () => boolean;
  isReadOnly: () => boolean;
}

/**
 * Counts playing time on this device and reads what the other devices counted
 * (#2296). Each device writes only its own file, so Sync has nothing to merge.
 * A copy in Obsidian's local storage covers a crash and a file that was lost.
 */
export class PlayingTimeService {
  private record: PlayingRecord;
  private hasCopy: boolean;
  private isDirty = false;
  private lastWrite = 0;
  private writeTimer: number | null = null;
  private work: Promise<void> = Promise.resolve();

  constructor(
    private readonly app: App,
    private readonly options: PlayingTimeServiceOptions,
  ) {
    const copy = this.loadCopy();
    this.hasCopy = copy !== null;
    this.record = copy ?? newPlayingRecord(Date.now());
  }

  private loadCopy(): PlayingRecord | null {
    try {
      const copy = loadVaultLocalStorage(this.app, COPY_STORAGE_KEY);
      return typeof copy === "string"
        ? readPlayingRecord(JSON.parse(copy))
        : null;
    } catch {
      return null;
    }
  }

  private saveCopy(): void {
    try {
      saveVaultLocalStorage(
        this.app,
        COPY_STORAGE_KEY,
        writePlayingRecord(this.record),
      );
      this.hasCopy = true;
    } catch (error) {
      console.error("[RSS Dashboard] Could not keep the playing time:", error);
    }
  }

  /** Reads this device's file when its copy is gone, and learns of a reset. */
  start(): Promise<void> {
    return this.records().then(() => this.writeSoon());
  }

  isEnabled(): boolean {
    return this.options.isEnabled();
  }

  isCounting(): boolean {
    return this.options.isEnabled() && !this.options.isReadOnly();
  }

  /**
   * Counts a finished item, or takes it back, also when counting is off by
   * then. `day` is the day it finished, which can be part of its month by now.
   */
  countFinished(
    feedId: string,
    what: "podcasts" | "videos",
    by: 1 | -1,
    day: string,
  ): void {
    if (this.options.isReadOnly()) return;
    const { buckets } = this.record;
    const bucket = by > 0 || buckets[day] ? day : day.slice(0, 7);
    // A reset cleared it already.
    if (by < 0 && !buckets[bucket]?.[feedId]) return;
    addPlayed(this.record, bucket, feedId, { [what]: by });
    this.isDirty = true;
    this.saveCopy();
    this.writeSoon();
  }

  /** Counts for today. The feed's id is all that is kept about what played. */
  add(feedId: string, counts: Partial<PlayingCounts>): void {
    if (!this.isCounting()) return;
    addPlayed(this.record, dayKey(new Date()), feedId, counts);
    this.isDirty = true;
    this.saveCopy();
    if (Date.now() - this.lastWrite >= WRITE_WHILE_PLAYING_MS) {
      this.writeSoon();
    }
  }

  /** Writes the file shortly, when there is something new. */
  writeSoon(): void {
    if (!this.isDirty || this.writeTimer !== null) return;
    this.writeTimer = window.setTimeout(() => {
      this.writeTimer = null;
      void this.flush();
    }, WRITE_DELAY_MS);
  }

  /** Writes what is not written yet, now. */
  flush(): Promise<void> {
    if (this.writeTimer !== null) window.clearTimeout(this.writeTimer);
    this.writeTimer = null;
    if (!this.isDirty) return this.work;
    return this.enqueue(async () => {
      await this.refresh();
      await this.write();
    });
  }

  /** All devices' records, this one's own first. */
  async records(): Promise<PlayingRecord[]> {
    let others: PlayingRecord[] = [];
    await this.enqueue(async () => {
      others = await this.refresh();
    });
    return [this.record, ...others];
  }

  /** Clears the totals of every device. */
  async reset(): Promise<void> {
    if (this.options.isReadOnly()) return;
    await this.enqueue(async () => {
      const others = await this.refresh();
      const resetAt = Math.max(
        Date.now(),
        ...[this.record, ...others].map(({ since }) => since),
      );
      this.record = newPlayingRecord(Date.now(), resetAt);
      this.saveCopy();
      await this.write();
    });
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    this.work = this.work.then(task).catch((error: unknown) => {
      console.error("[RSS Dashboard] Could not save the playing time:", error);
    });
    return this.work;
  }

  private get folder(): string {
    return normalizePath(`${this.options.getMetadataFolder()}/${SUBFOLDER}`);
  }

  private get ownPath(): string {
    return `${this.folder}/${this.options.getDeviceId()}.json`;
  }

  private async readFile(path: string): Promise<PlayingRecord | null> {
    try {
      return readPlayingRecord(
        JSON.parse(await this.app.vault.adapter.read(path)),
      );
    } catch {
      // Not there, or not fully synced yet.
      return null;
    }
  }

  private async filesIn(folder: string): Promise<string[]> {
    const { adapter } = this.app.vault;
    if (!(await adapter.exists(folder))) return [];
    const { files } = await adapter.list(folder);
    return files.filter((path) => path.endsWith(".json"));
  }

  /** Reads the other devices' files, and obeys a reset one of them made. */
  private async refresh(): Promise<PlayingRecord[]> {
    await this.followFolder();
    const { ownPath } = this;
    if (!this.hasCopy) {
      // Local storage was cleared, so the file knows more than this session.
      const file = await this.readFile(ownPath);
      if (file) {
        addRecord(file, this.record);
        this.record = file;
      }
      this.hasCopy = true;
    }
    const paths = (await this.filesIn(this.folder)).filter(
      (path) => path !== ownPath,
    );
    const others = (
      await Promise.all(paths.map((path) => this.readFile(path)))
    ).filter((record) => record !== null);
    const resetAt = latestReset(others);
    if (resetAt > this.record.resetAt) {
      this.record =
        this.record.since > resetAt
          ? { ...this.record, resetAt }
          : newPlayingRecord(Date.now(), resetAt);
      this.isDirty = true;
      this.saveCopy();
    }
    return others;
  }

  private async write(): Promise<void> {
    if (this.options.isReadOnly()) return;
    joinOldDays(this.record, Date.now());
    const text = writePlayingRecord(this.record);
    this.isDirty = false;
    try {
      await ensureVaultFolder(this.app, this.folder);
      await this.app.vault.adapter.write(this.ownPath, text);
      this.lastWrite = Date.now();
    } catch (error) {
      this.isDirty = true;
      throw error;
    }
  }

  /** Takes the files along when the metadata folder changed. */
  private async followFolder(): Promise<void> {
    if (this.options.isReadOnly()) return;
    const { folder } = this;
    const before = loadVaultLocalStorage(this.app, FOLDER_STORAGE_KEY);
    if (before === folder) return;
    if (typeof before === "string") {
      const { adapter } = this.app.vault;
      for (const path of await this.filesIn(before)) {
        const target = `${folder}${path.slice(path.lastIndexOf("/"))}`;
        if (await adapter.exists(target)) continue;
        await ensureVaultFolder(this.app, folder);
        await adapter.write(target, await adapter.read(path));
      }
    }
    saveVaultLocalStorage(this.app, FOLDER_STORAGE_KEY, folder);
  }
}
