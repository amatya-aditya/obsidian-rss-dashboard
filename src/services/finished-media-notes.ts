import { normalizePath, TFile, type App } from "obsidian";
import type { FeedItem, RssDashboardSettings } from "../types/types";
import { formatLength, mediaLengthSeconds } from "../utils/media-length";
import { ensureVaultFolder } from "../utils/vault-files";
import { webLink } from "../utils/web-link";
import { dayKey } from "./playing-time";

export const DEFAULT_HISTORY_FOLDER = "RSS Dashboard/Playback history";

const KIND_NAMES = { podcast: "Podcast", video: "Video", twitch: "Video" };

/** What marks a line whose item was marked as not finished later. */
const NOT_FINISHED = " · Not finished";

/** What finishing an item wrote, once it is written. */
export interface FinishedEntries {
  line?: { path: string; line: string };
  hasNote?: boolean;
}

export interface FinishedMediaNotesOptions {
  getSettings: () => RssDashboardSettings;
  isReadOnly: () => boolean;
  /** Tells this device's note from another's, such as "Windows 3f2a". */
  getDeviceName: () => string;
  findNote: (item: FeedItem) => Promise<TFile | null>;
  /** Saves the item with its template, as the save button does. */
  saveNote: (item: FeedItem) => Promise<TFile | null>;
}

/** The default when it is empty or, as an import could set, outside the vault. */
function historyFolder(value: string | undefined): string {
  const folder = normalizePath(value?.trim() || DEFAULT_HISTORY_FOLDER);
  return folder.split("/").includes("..") ? DEFAULT_HISTORY_FOLDER : folder;
}

/**
 * Writes finished podcasts and videos to notes (#2296): a line in this month's
 * history note, and a note of its own. Both are off unless the user asks.
 */
export class FinishedMediaNotes {
  private work: Promise<void> = Promise.resolve();

  constructor(
    private readonly app: App,
    private readonly options: FinishedMediaNotesOptions,
  ) {}

  /** Returns what takes the entries back. */
  finished(
    item: FeedItem,
    kind: keyof typeof KIND_NAMES,
    onWritten?: (entries: FinishedEntries) => void,
  ): () => void {
    const { media } = this.options.getSettings();
    const writesHistory = media.writeHistoryNote === true;
    const savesNote = media.saveNoteWhenFinished === true;
    if (this.options.isReadOnly() || !(writesHistory || savesNote)) {
      return () => {};
    }
    const at = new Date();
    let written: { path: string; line: string } | null = null;
    let note: TFile | null = null;
    this.enqueue(async () => {
      if (savesNote) note = await this.saveFinishedNote(item, at);
      if (writesHistory) written = await this.addLine(item, kind, at);
      onWritten?.({
        ...(written && { line: written }),
        ...(note && { hasNote: true }),
      });
    });
    return () => {
      this.enqueue(async () => {
        if (written) await this.replaceLine(written.path, written.line, []);
        if (note) await this.setFinished(note, null);
      });
    };
  }

  /**
   * Notes that an item was not finished after all. Its line stays and says so,
   * and its own note loses the finish date.
   */
  notFinished(item: FeedItem, { line, hasNote }: FinishedEntries): void {
    if (this.options.isReadOnly()) return;
    this.enqueue(async () => {
      if (line) {
        await this.replaceLine(line.path, line.line, [
          line.line + NOT_FINISHED,
        ]);
      }
      const note = hasNote ? await this.options.findNote(item) : null;
      if (note) await this.setFinished(note, null);
    });
  }

  /** This device's history note of the month, when there is one. */
  currentHistoryNote(): TFile | null {
    const { media } = this.options.getSettings();
    const file = this.app.vault.getAbstractFileByPath(
      normalizePath(
        `${historyFolder(media.historyNoteFolder)}/${this.noteName(new Date())}`,
      ),
    );
    return file instanceof TFile ? file : null;
  }

  private noteName(at: Date): string {
    return `${dayKey(at).slice(0, 7)} ${this.options.getDeviceName()}.md`;
  }

  /** Resolves when all notes so far are written. */
  settled(): Promise<void> {
    return this.work;
  }

  private enqueue(task: () => Promise<void>): void {
    this.work = this.work.then(task).catch((error: unknown) => {
      console.error("[RSS Dashboard] Could not write the history:", error);
    });
  }

  private async saveFinishedNote(
    item: FeedItem,
    at: Date,
  ): Promise<TFile | null> {
    const { findNote, saveNote } = this.options;
    const note = (await findNote(item)) ?? (await saveNote(item));
    if (note) {
      const length = mediaLengthSeconds(item);
      await this.setFinished(note, {
        finished: dayKey(at),
        ...(length && { length_minutes: Math.max(1, Math.round(length / 60)) }),
      });
    }
    return note;
  }

  private async setFinished(
    note: TFile,
    values: { finished: string; length_minutes?: number } | null,
  ): Promise<void> {
    await this.app.fileManager.processFrontMatter(
      note,
      (properties: Record<string, unknown>) => {
        if (values) Object.assign(properties, values);
        else delete properties.finished;
      },
    );
  }

  private async addLine(
    item: FeedItem,
    kind: keyof typeof KIND_NAMES,
    at: Date,
  ): Promise<{ path: string; line: string } | null> {
    const { feeds, media } = this.options.getSettings();
    const feed = feeds.find(({ url }) => url === item.feedUrl)?.title;
    const length = mediaLengthSeconds(item);
    const folder = historyFolder(media.historyNoteFolder);
    const path = normalizePath(
      `${await ensureVaultFolder(this.app, folder)}/${this.noteName(at)}`,
    );
    const note = await this.options.findNote(item);
    const title = item.title.trim() || "Untitled";
    const line = `- ${[
      dayKey(at),
      note
        ? this.app.fileManager.generateMarkdownLink(
            note,
            path,
            undefined,
            title.replace(/[[\]|\s]+/g, " ").trim(),
          )
        : webLink(title, item.link),
      webLink(feed ?? item.feedTitle, ""),
      KIND_NAMES[kind],
      length ? formatLength(length) : "",
    ]
      .filter(Boolean)
      .join(" · ")}`;

    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) {
      const month = at.toLocaleDateString(undefined, {
        month: "long",
        year: "numeric",
      });
      await this.app.vault.create(
        path,
        `Finished on this device in ${month}.\n\n${line}\n`,
      );
      return { path, line };
    }
    let isNew = false;
    await this.app.vault.process(file, (text) => {
      // The same item, finished twice on one day, is one line.
      isNew = !text.split(/\r?\n/).includes(line);
      if (!isNew) return text;
      return `${text}${text === "" || text.endsWith("\n") ? "" : "\n"}${line}\n`;
    });
    return isNew ? { path, line } : null;
  }

  private async replaceLine(
    path: string,
    line: string,
    by: string[],
  ): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return;
    await this.app.vault.process(file, (text) => {
      const lines = text.split("\n");
      const index = lines.map((entry) => entry.trimEnd()).lastIndexOf(line);
      if (index >= 0) lines.splice(index, 1, ...by);
      return lines.join("\n");
    });
  }
}
