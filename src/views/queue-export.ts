import { Notice, Platform, type App } from "obsidian";
import type { QueuedMedia } from "../services/playback-queue-service";
import { dayKey } from "../services/playing-time";
import { exportBlob, saveExportToVault } from "../utils/export-utils";
import {
  playableEpisodes,
  queueToM3u,
  queueToMarkdown,
} from "../services/queue-export";

function exportName(extension: string): string {
  return `Queue ${dayKey(new Date())}.${extension}`;
}

/** Writes the queue to a new note, where new notes go, and opens it (#2296). */
export async function exportQueueNote(
  app: App,
  entries: readonly QueuedMedia[],
): Promise<void> {
  try {
    const { path: folder } = app.fileManager.getNewFileParent("");
    const base = exportName("md").slice(0, -3);
    const prefix = folder === "/" || folder === "" ? "" : `${folder}/`;
    let path = `${prefix}${base}.md`;
    for (let count = 1; app.vault.getAbstractFileByPath(path); count += 1) {
      path = `${prefix}${base} ${count}.md`;
    }
    const note = await app.vault.create(path, queueToMarkdown(entries));
    await app.workspace.getLeaf("tab").openFile(note);
  } catch (error) {
    console.error("[RSS Dashboard] Could not export the queue:", error);
    new Notice("Could not create the note.");
  }
}

/** Saves the queued podcast audio as a playlist file for other players. */
export async function exportQueuePlaylist(
  app: App,
  entries: readonly QueuedMedia[],
): Promise<void> {
  const count = playableEpisodes(entries).length;
  const result = await exportBlob({
    blob: new Blob([queueToM3u(entries)], { type: "audio/x-mpegurl" }),
    filename: exportName("m3u"),
    isMobile: Platform.isMobileApp,
    saveToVault: (blob, filename) => saveExportToVault(app, blob, filename),
  });
  if (result === "canceled") return;
  if (result === "failed") {
    new Notice("Could not save the playlist.");
    return;
  }
  const episodes = `${count} ${count === 1 ? "episode" : "episodes"}`;
  new Notice(
    typeof result === "object"
      ? `Saved ${episodes} to ${result.savedPath}`
      : `Exported ${episodes}`,
  );
}
