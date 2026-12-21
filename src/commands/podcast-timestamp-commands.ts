import { EditorView } from "@codemirror/view";
import { Prec } from "@codemirror/state";
import {
  editorInfoField,
  Notice,
  Platform,
  type App,
  type Plugin,
} from "obsidian";
import type { Feed } from "../types/types";
import {
  parsePodcastTimestampLink,
  parsePodcastTimestampLine,
  type PodcastTimestamp,
} from "../utils/podcast-timestamps";
import { isDomNode } from "../utils/dom-node";
import { ReaderView, RSS_READER_VIEW_TYPE } from "../views/reader-view";

function openReaders(app: App): ReaderView[] {
  return app.workspace
    .getLeavesOfType(RSS_READER_VIEW_TYPE)
    .map((leaf) => leaf.view)
    .filter((view) => view instanceof ReaderView);
}

export function registerPodcastTimestampCommand(plugin: Plugin): void {
  const { app } = plugin;
  plugin.addCommand({
    id: "capture-podcast-timestamp",
    name: "Add podcast timestamp",
    checkCallback: (checking) => {
      const focused = app.workspace.getActiveViewOfType(ReaderView);
      const available = openReaders(app).filter((view) =>
        view.canCapturePodcastTimestamp(),
      );
      const playing = available.filter((view) => view.isPodcastPlaying());
      const target = focused?.canCapturePodcastTimestamp()
        ? focused
        : playing.length === 1
          ? playing[0]
          : available.length === 1
            ? available[0]
            : null;
      if (!target) return false;
      if (!checking) target.capturePodcastTimestamp();
      return true;
    },
  });
}

export function registerPodcastTimestampLinks(
  plugin: Plugin,
  open: (timestamp: PodcastTimestamp) => Promise<void>,
): void {
  const jump = (event: MouseEvent, timestamp: PodcastTimestamp): void => {
    // Keep the jump in the window and vault that owns the note.
    event.preventDefault();
    event.stopPropagation();
    void open(timestamp).catch((error: unknown) => {
      console.error(
        "[RSS Dashboard] Could not seek to podcast timestamp:",
        error,
      );
      new Notice("Could not jump to the podcast timestamp.");
    });
  };
  plugin.registerEditorExtension(
    Prec.highest(
      EditorView.domEventHandlers({
        click(event, editor) {
          const target = event.target;
          if (
            event.button !== 0 ||
            (!Platform.isMobile && !event.ctrlKey && !event.metaKey) ||
            !isDomNode(target) ||
            !target.instanceOf(HTMLElement)
          )
            return false;
          const link = target.closest(".cm-link");
          if (!link || !editor.state.field(editorInfoField, false)?.file)
            return false;
          const offset = editor.posAtDOM(link);
          const line = editor.state.doc.lineAt(offset);
          if (offset - line.from > line.text.indexOf("]")) return false;
          const parsed = parsePodcastTimestampLine(line.text);
          if (!parsed) return false;
          jump(event, parsed.timestamp);
          return true;
        },
      }),
    ),
  );
  const { workspace } = plugin.app;
  const attached = new WeakSet<Document>();
  const attach = (doc: Document): void => {
    if (attached.has(doc)) return;
    attached.add(doc);
    plugin.registerDomEvent(
      doc,
      "click",
      (event) => {
        const target = event.target;
        if (!isDomNode(target) || !target.instanceOf(HTMLElement)) return;
        const link = target.closest(".markdown-reading-view a[href]");
        const href = link?.getAttribute("href");
        const timestamp = href && parsePodcastTimestampLink(href);
        if (!timestamp) return;
        jump(event, timestamp);
      },
      true,
    );
  };
  attach(workspace.containerEl?.ownerDocument ?? activeDocument);
  workspace.iterateAllLeaves((leaf) => {
    const doc = leaf.view.containerEl?.ownerDocument;
    if (doc) attach(doc);
  });
  plugin.registerEvent(
    workspace.on("window-open", (_leaf, win) => attach(win.document)),
  );
}

export async function openPodcastTimestamp(
  app: App,
  feeds: Feed[],
  timestamp: PodcastTimestamp,
): Promise<void> {
  const { workspace } = app;
  for (const view of openReaders(app)) {
    if (view.seekPodcastTimestamp(timestamp)) {
      await workspace.revealLeaf(view.leaf);
      view.focusReaderView();
      return;
    }
  }

  const feed = feeds.find((candidate) => candidate.feedId === timestamp.feed);
  const related = feed?.items.filter((item) => item.mediaType === "podcast");
  const item = related?.find((episode) => episode.guid === timestamp.guid);
  if (!item) {
    new Notice("This podcast episode is no longer in RSS Dashboard.");
    return;
  }
  const leaf = workspace.getLeaf("tab");
  await leaf.setViewState({ type: RSS_READER_VIEW_TYPE, active: true });
  await workspace.revealLeaf(leaf);
  const view = leaf.view;
  if (view instanceof ReaderView) {
    await view.displayItem(item, related);
    view.seekPodcastTimestamp(timestamp);
    view.focusReaderView();
  }
}
