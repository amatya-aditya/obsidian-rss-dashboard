import {
  Notice,
  normalizePath,
  TFile,
  type App,
  type EventRef,
  type TAbstractFile,
} from "obsidian";
import type { FeedItem } from "../types/types";
import { ensureVaultFolder, trashVaultFile } from "../utils/vault-files";
import {
  downloadPodcastAudio,
  type PodcastDownloadProgress,
} from "./podcast-download-transfer";

const DEFAULT_AUDIO_FOLDER = "RSS Dashboard/Saved podcasts";

function safePathSegment(value: string, fallback: string): string {
  const safe = Array.from(value, (character) =>
    character.charCodeAt(0) < 32 ? "-" : character,
  )
    .join("")
    .replace(/[\\/:*?"<>|]/g, "-")
    .replace(/[. ]+$/g, "")
    .trim()
    .slice(0, 120)
    .replace(/[. ]+$/g, "");
  return safe && safe !== "." && safe !== ".." ? safe : fallback;
}

function stableEpisodeSuffix(guid: string): string {
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (let index = 0; index < guid.length; index += 1) {
    const code = guid.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193);
    second = Math.imul(second ^ code, 0x85ebca6b);
  }
  return `${(first >>> 0).toString(36)}${(second >>> 0).toString(36)}`;
}

function publicationDate(item: FeedItem): string | null {
  const publishedAt = item.pubDate?.trim();
  if (!publishedAt || !/^\d{4}/.test(publishedAt)) return null;
  const timestamp = Date.parse(publishedAt);
  if (!Number.isFinite(timestamp)) return null;
  const date = new Date(timestamp);
  if (date.getUTCFullYear() < 1970) return null;
  return date.toISOString().slice(0, 10);
}

function audioExtension(item: FeedItem): string {
  const audioUrl = item.audioUrl || item.enclosure?.url || "";
  try {
    const pathname = new URL(audioUrl).pathname;
    const extension = pathname.match(/\.([a-z0-9]{2,5})$/i)?.[1];
    if (extension) return extension.toLowerCase();
  } catch {
    // Fall back to the enclosure's MIME type below.
  }

  const mimeType = item.enclosure?.type?.toLowerCase();
  const extensionByMimeType: Record<string, string> = {
    "audio/aac": "aac",
    "audio/flac": "flac",
    "audio/mp4": "m4a",
    "audio/mpeg": "mp3",
    "audio/ogg": "ogg",
    "audio/opus": "opus",
    "audio/wav": "wav",
    "audio/x-wav": "wav",
  };
  return extensionByMimeType[mimeType ?? ""] ?? "audio";
}

function filePathForEpisode(folder: string, item: FeedItem): string {
  const podcastFolder = safePathSegment(item.feedTitle, "Podcast");
  const title = safePathSegment(item.title, "Episode");
  const date = publicationDate(item);
  const uniqueSuffix = stableEpisodeSuffix(item.guid || item.link);
  const dateSuffix = date ? ` - ${date}` : "";
  const path = `${folder}/${podcastFolder}/${title}${dateSuffix}-${uniqueSuffix}.${audioExtension(item)}`;
  return normalizePath(path);
}

export interface PodcastDownloadServiceOptions {
  getFolder?: () => string;
}

export type PodcastAudioFileState =
  "not-downloaded" | "available" | "deletion-pending";

interface PodcastDownloadJob {
  controller: AbortController;
  progress: PodcastDownloadProgress;
  committing: boolean;
  result: Promise<TFile | null>;
}

function episodeKey(item: FeedItem): string {
  return JSON.stringify([item.feedUrl, item.guid || item.link]);
}

export class PodcastDownloadService {
  private readonly listeners = new Set<(item?: FeedItem) => void>();
  private readonly pendingDeletes = new Set<string>();
  private readonly downloadsInProgress = new Map<string, PodcastDownloadJob>();
  private readonly folderWatchers: EventRef[] = [];

  constructor(
    private readonly app: App,
    private readonly getFolder: () => string = () => DEFAULT_AUDIO_FOLDER,
  ) {}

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
    this.notifyChanged(item);
    return true;
  }

  getExpectedPath(item: FeedItem): string {
    return filePathForEpisode(this.normalizedFolder(), item);
  }

  findDownloadedEpisode(item: FeedItem): TFile | null {
    const path = this.getExpectedPath(item);
    const file = this.app.vault.getAbstractFileByPath(path);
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

  async downloadEpisode(item: FeedItem): Promise<TFile | null> {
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

    const targetPath = this.getExpectedPath(item);
    const job: PodcastDownloadJob = {
      controller: new AbortController(),
      progress: { bytesWritten: 0, totalBytes: null },
      committing: false,
      result: Promise.resolve().then(() =>
        this.fetchAndSave(item, audioUrl, targetPath, job),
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
    const file = this.findDownloadedEpisode(item);
    if (!file) {
      new Notice("No downloaded audio was found on this device.");
      return false;
    }
    if (this.pendingDeletes.has(file.path)) return true;

    this.pendingDeletes.add(file.path);
    new Notice(
      "Podcast audio will move to the configured trash when Obsidian closes. Use undo in the episode controls to cancel.",
    );
    this.notifyChanged(item);
    return true;
  }

  undoDeleteEpisode(item: FeedItem): boolean {
    const file = this.findDownloadedEpisode(item);
    if (!file || !this.pendingDeletes.delete(file.path)) return false;
    this.notifyChanged(item);
    new Notice("Podcast audio deletion canceled.");
    return true;
  }

  async flushPendingDeletions(): Promise<void> {
    const queued = [...this.pendingDeletes];
    this.pendingDeletes.clear();
    for (const path of queued) {
      try {
        await trashVaultFile(this.app, path);
      } catch (error) {
        console.error(
          `[RSS Dashboard] Could not trash podcast audio: ${path}`,
          error,
        );
        new Notice("Could not move podcast audio to the configured trash.");
      }
    }
    if (queued.length > 0) this.notifyChanged();
  }

  private async fetchAndSave(
    item: FeedItem,
    audioUrl: string,
    targetPath: string,
    job: PodcastDownloadJob,
  ): Promise<TFile | null> {
    const { signal } = job.controller;
    try {
      signal.throwIfAborted();
      await ensureVaultFolder(
        this.app,
        targetPath.slice(0, targetPath.lastIndexOf("/")),
      );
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
        throw new Error(
          "The downloaded podcast file is not available in the vault.",
        );
      }
      new Notice(
        `Saved “${item.title}” for offline listening on this device. It may not sync to other devices.`,
      );
      return file;
    } catch (error) {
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
      new Notice(
        `Could not download “${item.title}”. Check the audio URL and try again.`,
      );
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
    const configured = this.getFolder().trim() || DEFAULT_AUDIO_FOLDER;
    const segments = normalizePath(configured)
      .split("/")
      .filter(Boolean)
      .map((segment) => safePathSegment(segment, ""))
      .filter(Boolean);
    return segments.join("/") || DEFAULT_AUDIO_FOLDER;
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
    const holdsStoredCopy = (path: string): boolean => {
      const folder = this.normalizedFolder();
      // The folder itself counts: deleting or moving it removes every copy.
      return path === folder || path.startsWith(`${folder}/`);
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
