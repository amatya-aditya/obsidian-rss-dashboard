import { MarkdownView, Notice, Platform, type App, type TFile } from "obsidian";
import type { FeedItem } from "../types/types";
import {
  appendYouTubeTimestamp,
  parseYouTubeTimestampMarkers,
  type YouTubeTimestampIdentity,
} from "../utils/youtube-timestamps";

export interface YouTubeNotesActions {
  identity: (item: FeedItem) => YouTubeTimestampIdentity | null;
  canCapture: (item: FeedItem) => boolean;
  capture: (item: FeedItem, seconds: number) => Promise<void>;
  read: (item: FeedItem) => Promise<{
    path: string;
    markers: ReturnType<typeof parseYouTubeTimestampMarkers>;
  } | null>;
}

interface YouTubeNotesOptions {
  identity: YouTubeNotesActions["identity"];
  readOnly: () => boolean;
  findNote: (item: FeedItem) => Promise<TFile | null>;
  saveNote: (item: FeedItem) => Promise<TFile | null>;
}

const captureQueues = new WeakMap<App, Promise<void>>();

async function openNoteEditor(app: App, file: TFile): Promise<MarkdownView> {
  const workspace = app.workspace;
  const open = workspace
    .getLeavesOfType("markdown")
    .find((leaf) => leaf.getViewState().state?.file === file.path);
  const leaf = open ?? workspace.getLeaf(Platform.isMobile ? "tab" : "split");
  await leaf.openFile(file, { state: { mode: "source" }, active: true });
  await workspace.revealLeaf(leaf);
  if (
    !(leaf.view instanceof MarkdownView) ||
    leaf.view.getMode() !== "source"
  ) {
    throw new Error("Could not open the video note for editing.");
  }
  return leaf.view;
}

export function createYouTubeNotesActions(
  app: App,
  options: YouTubeNotesOptions,
): YouTubeNotesActions {
  return {
    identity: options.identity,
    canCapture: (item) =>
      !options.readOnly() && options.identity(item) !== null,
    async capture(item, seconds) {
      const identity = options.identity(item);
      if (!identity || options.readOnly()) return;
      const previous = captureQueues.get(app) ?? Promise.resolve();
      const pending = previous
        .then(async () => {
          if (options.readOnly()) return;
          const file =
            (await options.findNote(item)) ?? (await options.saveNote(item));
          if (!file) {
            new Notice("Could not save the video note.");
            return;
          }
          const { editor } = await openNoteEditor(app, file);
          const edit = appendYouTubeTimestamp(editor.getValue(), {
            ...identity,
            seconds,
          });
          editor.replaceRange(edit.text, editor.offsetToPos(edit.offset));
          editor.setCursor(editor.offsetToPos(edit.cursor));
          const cursor = editor.getCursor();
          editor.scrollIntoView({ from: cursor, to: cursor });
          editor.focus();
        })
        .catch((error: unknown) => {
          console.error(
            "[RSS Dashboard] Could not capture YouTube timestamp:",
            error,
          );
          new Notice("Could not add the timestamp to the video note.");
        });
      captureQueues.set(app, pending);
      await pending;
      if (captureQueues.get(app) === pending) captureQueues.delete(app);
    },
    async read(item) {
      const identity = options.identity(item);
      if (!identity) return null;
      try {
        const file = await options.findNote(item);
        if (!file) return null;
        const view = app.workspace
          .getLeavesOfType("markdown")
          .map((leaf) => leaf.view)
          .find(
            (candidate) =>
              candidate instanceof MarkdownView &&
              candidate.file === file &&
              candidate.getMode() === "source",
          );
        const content =
          view instanceof MarkdownView
            ? view.editor.getValue()
            : await app.vault.cachedRead(file);
        return {
          path: file.path,
          markers: parseYouTubeTimestampMarkers(content, identity.video),
        };
      } catch (error) {
        console.error(
          "[RSS Dashboard] Could not read YouTube note markers:",
          error,
        );
        return null;
      }
    },
  };
}
