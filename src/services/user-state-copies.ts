import { type App, normalizePath } from "obsidian";
import type { UserStateFile } from "../types/types";
import { getUserStateJournalFolder } from "./user-state-journal";

const COPY_FILES = {
  first: "user-state-copy-a.json",
  second: "user-state-copy-b.json",
};
const DAMAGED_FILE = "user-state-damaged.txt";
const COPY_INTERVAL_MS = 60 * 60 * 1000;

interface UserStateCopy {
  /** The `user-state.json` this is a copy of; another folder's is no use. */
  source: string;
  savedAt: number;
  snapshot: UserStateFile;
}

function storageError(_message: string, _error: unknown): void {}

/** The snapshot in the text of `user-state.json`, or null when unreadable. */
export function parseUserStateFile(text: string): UserStateFile | null {
  try {
    const parsed = JSON.parse(text) as UserStateFile | null;
    return parsed && typeof parsed.states === "object" && parsed.states
      ? parsed
      : null;
  } catch {
    return null;
  }
}

/**
 * Two older copies of `user-state.json`, kept on this device (#2268).
 *
 * A device crash can empty a file that was written shortly before, even though
 * the plugin read it back. Each new copy therefore overwrites the older of the
 * two, at least an hour after the last one, so a crash can damage only one of
 * them. The device journal holds changes made since, up to its own limits.
 */
export class UserStateCopies {
  private readonly app: App;
  private readonly folder: string;
  private lastSaved: { source: string; at: number } | null = null;

  constructor(app: App, options: { pluginDir: string }) {
    this.app = app;
    this.folder = getUserStateJournalFolder(options.pluginDir);
  }

  /** The newest usable copy of `source`, or null. */
  public async newest(source: string): Promise<UserStateFile | null> {
    const copies = (await this.readAll()).filter(
      (copy): copy is UserStateCopy => copy?.source === source,
    );
    copies.sort(
      (left, right) =>
        Number(this.isFromFuture(left)) - Number(this.isFromFuture(right)) ||
        right.savedAt - left.savedAt,
    );
    return copies[0]?.snapshot ?? null;
  }

  /** Copies a saved snapshot when due. A failure never fails the save. */
  public async saveIfDue(
    source: string,
    snapshot: UserStateFile,
  ): Promise<void> {
    // A snapshot without marks must not push out a copy that has some.
    if (Object.keys(snapshot.states).length === 0) return;
    if (this.isRecent(source, this.lastSaved)) return;
    try {
      const copies = await this.readAll();
      const savedAt = (copy: UserStateCopy | null) =>
        copy?.source === source && !this.isFromFuture(copy)
          ? copy.savedAt
          : -Infinity;
      const first = savedAt(copies[0]);
      const second = savedAt(copies[1]);
      this.lastSaved = { source, at: Math.max(first, second) };
      if (this.isRecent(source, this.lastSaved)) return;
      const now = Date.now();
      const copy: UserStateCopy = { source, savedAt: now, snapshot };
      await this.write(
        first <= second ? COPY_FILES.first : COPY_FILES.second,
        JSON.stringify(copy),
      );
      this.lastSaved = { source, at: now };
    } catch (error) {
      storageError("Failed to copy user-state.json", error);
    }
  }

  /** Keeps the text of a damaged file, in case it can be repaired by hand. */
  public async keepDamaged(text: string): Promise<void> {
    if (text.replaceAll("\0", "").trim() === "") return;
    try {
      await this.write(DAMAGED_FILE, text);
    } catch (error) {
      storageError("Failed to keep the damaged user-state.json", error);
    }
  }

  /**
   * Whether the clock was set back since the copy. Its age is then unknown, so
   * it counts as the older one, or it would stay the newest for good.
   */
  private isFromFuture(copy: UserStateCopy): boolean {
    return copy.savedAt > Date.now();
  }

  /** A time in the future, after a clock change, does not count as recent. */
  private isRecent(
    source: string,
    saved: { source: string; at: number } | null,
  ): boolean {
    if (saved?.source !== source) return false;
    const age = Date.now() - saved.at;
    return age >= 0 && age < COPY_INTERVAL_MS;
  }

  private readAll(): Promise<[UserStateCopy | null, UserStateCopy | null]> {
    return Promise.all([
      this.read(COPY_FILES.first),
      this.read(COPY_FILES.second),
    ]);
  }

  private async read(file: string): Promise<UserStateCopy | null> {
    const path = this.pathOf(file);
    try {
      if (!(await this.app.vault.adapter.exists(path))) return null;
      const copy = JSON.parse(
        await this.app.vault.adapter.read(path),
      ) as Partial<UserStateCopy> | null;
      const states: unknown = copy?.snapshot?.states;
      return typeof copy?.savedAt === "number" &&
        typeof copy.source === "string" &&
        typeof states === "object" &&
        states !== null
        ? (copy as UserStateCopy)
        : null;
    } catch {
      return null;
    }
  }

  private async write(file: string, text: string): Promise<void> {
    if (!(await this.app.vault.adapter.exists(this.folder))) {
      await this.app.vault.adapter.mkdir(this.folder);
    }
    await this.app.vault.adapter.write(this.pathOf(file), text);
  }

  private pathOf(file: string): string {
    return normalizePath(`${this.folder}/${file}`);
  }
}
