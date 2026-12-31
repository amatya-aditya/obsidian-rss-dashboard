import {
  Notice,
  normalizePath,
  TFile,
  type App,
  type EventRef,
  type TAbstractFile,
} from "obsidian";
import type { FeedItem } from "../types/types";
import {
  ensureVaultFolder,
  folderCaseKey,
  indexedFolderPath,
  trashVaultFile,
} from "../utils/vault-files";
import {
  DEFAULT_PODCAST_AUDIO_FOLDER,
  expectedPodcastAudioPath,
  legacyExpectedPodcastAudioPath,
  normalizedPodcastAudioFolder,
} from "./podcast-download-paths";
import { renamedVaultPath } from "./podcast-download-rename";
import {
  PodcastDownloadCleanupError,
  PodcastDownloadTransferError,
  downloadPodcastAudio,
  type PodcastDownloadProgress,
} from "./podcast-download-transfer";

export interface PodcastDownloadServiceOptions {
  getFolder?: () => string;
}

export type PodcastAudioFileState =
  "not-downloaded" | "available" | "deletion-pending";

/**
 * Where a completed download's time is written. The service owns the moment;
 * the injected record keeps it, so this module never learns how it is stored.
 */
export interface PodcastDownloadRecordWriter {
  record(path: string, at?: number): number;
  forgetMany(paths: readonly string[]): void;
  paths(): string[];
}

/**
 * Where queued deletions are kept for the next session. Obsidian can tear a
 * vault window down before an async trash finishes, so the in-memory set alone
 * would forget the file and never delete it.
 */
export interface PodcastDeletionQueueStore {
  load(): string[];
  save(paths: readonly string[]): void;
}

interface PodcastDownloadJob {
  controller: AbortController;
  progress: PodcastDownloadProgress;
  committing: boolean;
  result: Promise<TFile | null>;
}

const DOWNLOAD_IN_PROGRESS =
  "Another podcast download is already in progress. Wait for it to finish before downloading another episode.";

function episodeKey(item: FeedItem): string {
  return JSON.stringify([item.feedUrl, item.guid || item.link]);
}

export class PodcastDownloadService {
  private readonly listeners = new Set<(item?: FeedItem) => void>();
  private readonly pendingDeletes = new Set<string>();
  private readonly downloadsInProgress = new Map<string, PodcastDownloadJob>();
  private readonly folderWatchers: EventRef[] = [];
  private isDownloadingAll = false;

  constructor(
    private readonly app: App,
    private readonly getFolder: () => string = () =>
      DEFAULT_PODCAST_AUDIO_FOLDER,
    private readonly records?: PodcastDownloadRecordWriter,
    private readonly pendingQueue?: PodcastDeletionQueueStore,
    private readonly isReadOnlyStorage: () => boolean = () => false,
  ) {
    for (const path of this.pendingQueue?.load() ?? []) {
      this.pendingDeletes.add(normalizePath(path));
    }
  }

  /**
   * Listeners hear every change to the stored copies: a transfer, a queued
   * deletion, or a file that vanished from the vault while it was the source.
   * The folder watcher that reports the last one lives only while somebody is
   * listening, so a plugin with no player open holds no vault subscription.
   */
  subscribe(listener: (item?: FeedItem) => void): () => void {
    this.listeners.add(listener);
    this.watchAudioFolder();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) this.stopWatchingAudioFolder();
    };
  }

  getDownloadProgress(item: FeedItem): PodcastDownloadProgress | null {
    return this.downloadsInProgress.get(episodeKey(item))?.progress ?? null;
  }

  cancelDownload(item: FeedItem): boolean {
    const job = this.downloadsInProgress.get(episodeKey(item));
    if (!job || job.committing || job.controller.signal.aborted) return false;
    job.progress = { ...job.progress, canceling: true };
    job.controller.abort();
    this.isDownloadingAll = false;
    this.notifyChanged(item);
    return true;
  }

  getExpectedPath(item: FeedItem): string {
    return expectedPodcastAudioPath(this.normalizedFolder(), item);
  }

  findDownloadedEpisode(item: FeedItem): TFile | null {
    const folder = this.normalizedFolder();
    const currentPath = expectedPodcastAudioPath(folder, item);
    const currentFile = this.indexedFile(currentPath);
    if (currentFile) return currentFile;

    const legacyPath = legacyExpectedPodcastAudioPath(folder, item);
    if (legacyPath !== currentPath) {
      const legacyFile = this.indexedFile(legacyPath);
      if (legacyFile) return legacyFile;
    }

    return this.fileInEarlierFolder(folder, [currentPath, legacyPath]);
  }

  /**
   * A copy this device downloaded before the audio folder setting changed
   * (#2430). Only recorded files count: the record is what tells the plugin's
   * own download from a same-named file somewhere else in the vault.
   */
  private fileInEarlierFolder(
    folder: string,
    expectedPaths: readonly string[],
  ): TFile | null {
    const tails = expectedPaths.map((path) =>
      folderCaseKey(path.slice(folder.length)),
    );
    for (const path of this.records?.paths() ?? []) {
      const key = folderCaseKey(path);
      if (!tails.some((tail) => key.endsWith(tail))) continue;
      const file = this.indexedFile(path);
      if (file) return file;
    }
    return null;
  }

  /** The file at `path`, also when its folders differ from `path` in case. */
  private indexedFile(path: string): TFile | null {
    const { vault } = this.app;
    const exact = vault.getAbstractFileByPath(path);
    if (exact instanceof TFile) return exact;

    const slash = path.lastIndexOf("/");
    const folder = indexedFolderPath(this.app, path.slice(0, slash));
    const file = vault.getAbstractFileByPath(
      `${folder}/${path.slice(slash + 1)}`,
    );
    return file instanceof TFile ? file : null;
  }

  getAudioFileState(item: FeedItem): PodcastAudioFileState {
    const file = this.findDownloadedEpisode(item);
    if (!file) return "not-downloaded";
    return this.pendingDeletes.has(file.path)
      ? "deletion-pending"
      : "available";
  }

  isDeletionPending(item: FeedItem): boolean {
    return this.getAudioFileState(item) === "deletion-pending";
  }

  /** True while `downloadAll` works through its list. */
  get downloadingAll(): boolean {
    return this.isDownloadingAll;
  }

  /**
   * Downloads the episodes one after the other, because only one transfer runs
   * at a time. Canceling the current transfer also ends the rest. Returns how
   * many are saved, or null when another download is in the way.
   */
  async downloadAll(items: readonly FeedItem[]): Promise<number | null> {
    if (this.isReadOnlyStorage()) return null;
    if (this.isDownloadingAll || this.downloadsInProgress.size > 0) {
      new Notice(DOWNLOAD_IN_PROGRESS);
      return null;
    }
    this.isDownloadingAll = true;
    let saved = 0;
    try {
      for (const item of items) {
        const file =
          this.findDownloadedEpisode(item) ??
          (await this.downloadEpisode(item, true));
        if (file) saved++;
        if (!this.downloadingAll) break;
      }
    } finally {
      this.isDownloadingAll = false;
    }
    return saved;
  }

  /** Ends `downloadAll`, and the transfer it is waiting for. */
  cancelAll(): void {
    this.isDownloadingAll = false;
    for (const job of this.downloadsInProgress.values()) {
      if (!job.committing) job.controller.abort();
    }
  }

  async downloadEpisode(
    item: FeedItem,
    isPartOfAll = false,
  ): Promise<TFile | null> {
    // A read-only vault (ADR 0024) pauses podcast file changes.
    if (this.isReadOnlyStorage()) return null;
    const audioUrl = item.audioUrl || item.enclosure?.url;
    if (!audioUrl) {
      new Notice("This podcast episode has no audio URL to download.");
      return null;
    }

    const existingFile = this.findDownloadedEpisode(item);
    if (existingFile) {
      new Notice("This episode is already saved for offline listening.");
      return existingFile;
    }

    const key = episodeKey(item);
    const inProgress = this.downloadsInProgress.get(key);
    if (inProgress) return inProgress.result;
    if (
      this.downloadsInProgress.size > 0 ||
      (this.isDownloadingAll && !isPartOfAll)
    ) {
      new Notice(DOWNLOAD_IN_PROGRESS);
      return null;
    }

    const expectedPath = this.getExpectedPath(item);
    const job: PodcastDownloadJob = {
      controller: new AbortController(),
      progress: { bytesWritten: 0, totalBytes: null },
      committing: false,
      result: Promise.resolve().then(() =>
        this.fetchAndSave(item, audioUrl, expectedPath, job),
      ),
    };
    this.downloadsInProgress.set(key, job);
    this.notifyChanged(item);
    try {
      return await job.result;
    } finally {
      this.downloadsInProgress.delete(key);
      this.notifyChanged(item);
    }
  }

  async queueDeleteEpisode(item: FeedItem): Promise<boolean> {
    if (this.isReadOnlyStorage()) return false;
    const file = this.findDownloadedEpisode(item);
    if (!file) {
      new Notice("No downloaded audio was found on this device.");
      return false;
    }
    return this.queueDeletePath(file.path);
  }

  /**
   * Queues a file the downloaded-podcasts table found on disk. A table row is
   * a file, not an episode: audio left behind by a renamed or removed feed, a
   * folder change, or the listener's own copy still has to be deletable.
   */
  queueDeletePath(path: string): boolean {
    if (this.isReadOnlyStorage()) return false;
    const file = this.pendingFile(path);
    if (!file) return false;
    if (this.pendingDeletes.has(file.path)) return true;

    this.pendingDeletes.add(file.path);
    this.persistPendingDeletes();
    new Notice(
      "Podcast audio will move to the configured trash when Obsidian closes. Use undo to cancel.",
    );
    this.notifyChanged();
    return true;
  }

  /**
   * Queues a selection at once: one write and one notification, so clearing a
   * whole show does not rebuild every listening surface once per file. Files
   * that are gone or already queued are skipped, and the count is what was
   * actually queued.
   */
  queueDeletePaths(paths: readonly string[]): number {
    if (this.isReadOnlyStorage()) return 0;
    let queued = 0;
    for (const path of paths) {
      const file = this.pendingFile(path);
      if (!file || this.pendingDeletes.has(file.path)) continue;
      this.pendingDeletes.add(file.path);
      queued += 1;
    }
    if (queued === 0) return 0;

    this.persistPendingDeletes();
    new Notice(
      `${queued} podcast audio ${queued === 1 ? "file" : "files"} will move to the configured trash when Obsidian closes. Use undo to cancel.`,
    );
    this.notifyChanged();
    return queued;
  }

  /** The file a path names, or null when it is not a file in this vault. */
  private pendingFile(path: string): TFile | null {
    const file = this.app.vault.getAbstractFileByPath(normalizePath(path));
    return file instanceof TFile ? file : null;
  }

  undoDeleteEpisode(item: FeedItem): boolean {
    if (this.isReadOnlyStorage()) return false;
    const file = this.findDownloadedEpisode(item);
    if (!file) return false;
    return this.undoDeletePath(file.path);
  }

  undoDeletePath(path: string): boolean {
    if (this.isReadOnlyStorage()) return false;
    if (!this.pendingDeletes.delete(normalizePath(path))) return false;
    this.persistPendingDeletes();
    this.notifyChanged();
    new Notice("Podcast audio deletion canceled.");
    return true;
  }

  isPathDeletionPending(path: string): boolean {
    return this.pendingDeletes.has(normalizePath(path));
  }

  /**
   * Keeps queued deletions on a renamed file or folder, so Undo still works. A
   * file moved out of the podcast folder leaves the queue. A download that was
   * already in an earlier folder stays queued, because the list still shows it.
   */
  followRename(oldPath: string, newPath: string): void {
    const queued = [...this.pendingDeletes];
    const inFolder = folderCaseKey(`${this.normalizedFolder()}/`);
    const recorded = new Set(this.records?.paths() ?? []);
    const moved = queued.flatMap((path) => {
      const target = renamedVaultPath(path, oldPath, newPath);
      if (target === null) return [path];
      if (folderCaseKey(target).startsWith(inFolder)) return [target];
      // Leaving the current folder cancels, so automatic deletion never
      // follows a file out of it.
      const wasInFolder = folderCaseKey(path).startsWith(inFolder);
      return !wasInFolder && recorded.has(target) ? [target] : [];
    });
    if (
      moved.length === queued.length &&
      moved.every((path, index) => path === queued[index])
    ) {
      return;
    }
    this.pendingDeletes.clear();
    for (const path of moved) this.pendingDeletes.add(path);
    this.persistPendingDeletes();
    this.notifyChanged();
  }

  /** The files queued for deletion, in the order they were queued. */
  pendingDeletePaths(): string[] {
    return [...this.pendingDeletes];
  }

  /**
   * Moves every queued file to the configured trash. A file the trash refuses
   * stays queued, so the next load retries it instead of losing the deletion.
   */
  async flushPendingDeletions(): Promise<void> {
    // Preserve the carried deletion queue for the next writable launch.
    if (this.isReadOnlyStorage()) return;
    const queued = [...this.pendingDeletes];
    if (queued.length === 0) return;

    const trashed: string[] = [];
    for (const path of queued) {
      try {
        await trashVaultFile(this.app, path);
        trashed.push(path);
      } catch (error) {
        console.error(
          `[RSS Dashboard] Could not trash podcast audio: ${path}`,
          error,
        );
        new Notice("Could not move podcast audio to the configured trash.");
      }
    }

    for (const path of trashed) this.pendingDeletes.delete(path);
    this.persistPendingDeletes();
    if (trashed.length > 0) this.records?.forgetMany(trashed);
    this.notifyChanged();
  }

  private persistPendingDeletes(): void {
    this.pendingQueue?.save([...this.pendingDeletes]);
  }

  private async fetchAndSave(
    item: FeedItem,
    audioUrl: string,
    expectedPath: string,
    job: PodcastDownloadJob,
  ): Promise<TFile | null> {
    const { signal } = job.controller;
    let targetPath = expectedPath;
    try {
      signal.throwIfAborted();
      const slash = expectedPath.lastIndexOf("/");
      // The folder can exist under another case; the vault index only finds the
      // file under the folder's own spelling.
      const folder = await ensureVaultFolder(
        this.app,
        expectedPath.slice(0, slash),
      );
      targetPath = `${folder}/${expectedPath.slice(slash + 1)}`;
      await downloadPodcastAudio(this.app.vault, audioUrl, targetPath, {
        signal,
        onProgress: (progress) => {
          job.progress = progress;
          this.notifyChanged(item);
        },
        onCommit: () => {
          job.committing = true;
          job.progress = { ...job.progress, saving: true };
          this.notifyChanged(item);
        },
      });
      const file = await this.waitForIndexedFile(targetPath);
      if (!(file instanceof TFile)) {
        try {
          if (await this.app.vault.adapter.exists(targetPath)) {
            await this.app.vault.adapter.remove(targetPath);
          }
        } catch (error) {
          throw new PodcastDownloadCleanupError(targetPath, error);
        }
        throw new PodcastDownloadTransferError(
          "The downloaded podcast file is not available in the vault.",
          "The saved file could not be opened by Obsidian. Try downloading it again.",
        );
      }
      this.records?.record(file.path);
      // One notice at the end speaks for a whole list.
      if (!this.isDownloadingAll) {
        new Notice(
          `Saved “${item.title}” for offline listening on this device. It may not sync to other devices.`,
        );
      }
      return file;
    } catch (error) {
      if (error instanceof PodcastDownloadCleanupError) {
        console.error(
          `[RSS Dashboard] Could not clean up podcast download: ${error.filePath}`,
          error,
        );
        new Notice(
          `Could not remove the podcast download at “${error.filePath}”. Remove that file from your vault before retrying.`,
        );
        return null;
      }
      if (signal.aborted) return null;
      // A second caller or sync may have created the file after our first
      // existence check. createBinary refuses to overwrite; reuse that file.
      const existingFile = this.app.vault.getAbstractFileByPath(targetPath);
      if (existingFile instanceof TFile) {
        new Notice("This episode is already saved for offline listening.");
        return existingFile;
      }
      console.error(
        `[RSS Dashboard] Could not download podcast audio: ${audioUrl}`,
        error,
      );
      const nextStep =
        error instanceof PodcastDownloadTransferError
          ? error.noticeMessage
          : "Check your connection or audio URL, then try again.";
      new Notice(`Could not download “${item.title}”. ${nextStep}`);
      return null;
    }
  }

  private waitForIndexedFile(path: string): Promise<TFile | null> {
    const { vault } = this.app;
    const file = vault.getAbstractFileByPath(path);
    if (file instanceof TFile) return Promise.resolve(file);

    return new Promise((resolve) => {
      const check = () => {
        const indexedFile = vault.getAbstractFileByPath(path);
        if (indexedFile instanceof TFile) finish(indexedFile);
      };
      const finish = (indexedFile: TFile | null) => {
        window.clearTimeout(timeout);
        vault.offref(created);
        vault.offref(renamed);
        resolve(indexedFile);
      };
      const created = vault.on("create", check);
      const renamed = vault.on("rename", check);
      const timeout = window.setTimeout(() => {
        const indexedFile = vault.getAbstractFileByPath(path);
        finish(indexedFile instanceof TFile ? indexedFile : null);
      }, 2000);
      check();
    });
  }

  private normalizedFolder(): string {
    return normalizedPodcastAudioFolder(this.getFolder());
  }

  private notifyChanged(item?: FeedItem): void {
    this.listeners.forEach((listener) => listener(item));
  }

  /**
   * Watches the audio folder, because a stored copy is found by path and can go
   * away without the plugin doing it: deleted in the file explorer, moved out
   * of the folder, carried off by a sync. Any of those turns the loaded
   * episode's local source into something the element cannot play, so every
   * surface that reads the download state has to hear about it.
   */
  private watchAudioFolder(): void {
    if (this.folderWatchers.length > 0) return;
    const holdsStoredCopy = (changedPath: string): boolean => {
      // Compared without case: the folder on disk can differ from the setting.
      const path = changedPath.toLowerCase();
      const folder = this.normalizedFolder().toLowerCase();
      // The folder itself counts: deleting or moving it removes every copy.
      if (path === folder || path.startsWith(`${folder}/`)) return true;
      return (this.records?.paths() ?? []).some((recorded) => {
        const key = recorded.toLowerCase();
        return key === path || key.startsWith(`${path}/`);
      });
    };
    this.folderWatchers.push(
      this.app.vault.on("delete", (file: TAbstractFile) => {
        if (holdsStoredCopy(file.path)) this.notifyChanged();
      }),
      this.app.vault.on("rename", (file: TAbstractFile, oldPath: string) => {
        if (holdsStoredCopy(file.path) || holdsStoredCopy(oldPath)) {
          this.notifyChanged();
        }
      }),
    );
  }

  private stopWatchingAudioFolder(): void {
    this.folderWatchers.forEach((ref) => this.app.vault.offref(ref));
    this.folderWatchers.length = 0;
  }
}
