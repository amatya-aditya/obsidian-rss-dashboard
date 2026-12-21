import { EditorView } from "@codemirror/view";
import { Prec } from "@codemirror/state";
import {
  editorInfoField,
  Notice,
  Platform,
  type App,
  type Plugin,
} from "obsidian";
import type { Feed, FeedItem } from "../types/types";
import { isDomNode } from "../utils/dom-node";
import {
  parseYouTubeTimestampLink,
  parseYouTubeTimestampLine,
  type YouTubeTimestamp,
} from "../utils/youtube-timestamps";
import { ReaderView, RSS_READER_VIEW_TYPE } from "../views/reader-view";

export type YouTubeTimestampTarget =
  | { kind: "target"; reader: ReaderView }
  | { kind: "ambiguous" }
  | { kind: "none" };

export function resolveYouTubeTimestampTarget(
  readers: ReaderView[],
  focused: ReaderView | null,
): YouTubeTimestampTarget {
  const eligible = readers.filter((reader) =>
    reader.canCaptureYouTubeTimestamp(),
  );
  if (focused && eligible.includes(focused))
    return { kind: "target", reader: focused };
  const playing = eligible.filter((reader) => reader.isYouTubePlaying());
  if (playing.length === 1) {
    const reader = playing[0];
    return reader ? { kind: "target", reader } : { kind: "none" };
  }
  if (eligible.length === 1) {
    const reader = eligible[0];
    return reader ? { kind: "target", reader } : { kind: "none" };
  }
  return eligible.length === 0 ? { kind: "none" } : { kind: "ambiguous" };
}

function openReaders(app: App): ReaderView[] {
  return app.workspace
    .getLeavesOfType(RSS_READER_VIEW_TYPE)
    .map((leaf) => leaf.view)
    .filter((view) => view instanceof ReaderView);
}

export function registerYouTubeTimestampCommand(plugin: Plugin): void {
  plugin.addCommand({
    id: "add-youtube-timestamp",
    name: "Add YouTube timestamp",
    checkCallback: (checking) => {
      const readers = openReaders(plugin.app);
      const target = resolveYouTubeTimestampTarget(
        readers,
        plugin.app.workspace.getActiveViewOfType(ReaderView),
      );
      if (target.kind === "none") return false;
      if (checking) return true;
      if (target.kind === "ambiguous") {
        new Notice(
          "Focus the reader where you want to add a YouTube timestamp.",
        );
      } else {
        target.reader.captureYouTubeTimestamp();
      }
      return true;
    },
  });
}

function jump(
  event: MouseEvent,
  timestamp: YouTubeTimestamp,
  open: (timestamp: YouTubeTimestamp) => Promise<void>,
): void {
  event.preventDefault();
  event.stopPropagation();
  void open(timestamp).catch((error: unknown) => {
    console.error(
      "[RSS Dashboard] Could not seek to YouTube timestamp:",
      error,
    );
    new Notice("Could not jump to the YouTube timestamp.");
  });
}

export function registerYouTubeTimestampLinks(
  plugin: Plugin,
  open: (timestamp: YouTubeTimestamp) => Promise<void>,
): void {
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
          const parsed = parseYouTubeTimestampLine(line.text);
          if (!parsed) return false;
          jump(event, parsed.timestamp, open);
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
        const anchor = target.closest(".markdown-reading-view a[href]");
        const href = anchor?.getAttribute("href");
        const timestamp = href ? parseYouTubeTimestampLink(href) : null;
        if (timestamp) jump(event, timestamp, open);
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

function chooseItem(
  feeds: Feed[],
  timestamp: YouTubeTimestamp,
): { item: FeedItem; related: FeedItem[] } | null {
  const entries = feeds.flatMap((feed) =>
    feed.items
      .filter((item) => item.videoId === timestamp.video)
      .map((item) => ({ feed, item })),
  );
  const originating = entries.filter(
    ({ feed, item }) =>
      (!timestamp.feed || feed.feedId === timestamp.feed) &&
      (!timestamp.guid || item.guid === timestamp.guid),
  );
  const selected = originating.length === 1 ? originating : entries;
  if (selected.length !== 1) return null;
  const entry = selected[0];
  if (!entry) return null;
  return {
    item: entry.item,
    related: entry.feed.items.filter((item) => item.mediaType === "video"),
  };
}

function showYouTubeTimestampFallbackNotice(
  message: string,
  timestamp: YouTubeTimestamp,
): void {
  const notice = new Notice(message, 0);
  const link = notice.messageEl.createEl("a", {
    text: "Open on YouTube at timestamp",
    href: `https://www.youtube.com/watch?v=${timestamp.video}&t=${timestamp.seconds}s`,
  });
  link.target = "_blank";
  link.rel = "noopener noreferrer";
}

export async function openYouTubeTimestamp(
  app: App,
  feeds: Feed[],
  timestamp: YouTubeTimestamp,
): Promise<void> {
  const readers = openReaders(app);
  const originating = readers.filter((reader) =>
    reader.matchesYouTubeTimestamp(timestamp),
  );
  const uniqueVideoMatch =
    originating.length === 0
      ? readers.filter((reader) =>
          reader.matchesYouTubeTimestamp({
            video: timestamp.video,
            seconds: 0,
          }),
        )
      : [];
  const matching = originating.length === 1 ? originating : uniqueVideoMatch;
  if (matching.length === 1) {
    const reader = matching[0];
    if (!reader) return;
    const seekTimestamp =
      originating.length === 1
        ? timestamp
        : { video: timestamp.video, seconds: timestamp.seconds };
    if (!reader.seekYouTubeTimestamp(seekTimestamp)) {
      reader.showYouTubeTimestampFallback(timestamp);
    }
    await app.workspace.revealLeaf(reader.leaf);
    reader.focusReaderView();
    return;
  }

  const target = chooseItem(feeds, timestamp);
  if (!target) {
    showYouTubeTimestampFallbackNotice(
      "Could not find a unique reader for this video. ",
      timestamp,
    );
    return;
  }
  const knownDuration = target.item.playbackProgress?.duration;
  if (
    knownDuration !== undefined &&
    Number.isFinite(knownDuration) &&
    knownDuration > 0 &&
    timestamp.seconds >= knownDuration
  ) {
    showYouTubeTimestampFallbackNotice(
      "Timestamp is outside the known video duration. ",
      timestamp,
    );
    return;
  }
  const leaf = app.workspace.getLeaf("tab");
  await leaf.setViewState({ type: RSS_READER_VIEW_TYPE, active: true });
  await app.workspace.revealLeaf(leaf);
  if (leaf.view instanceof ReaderView) {
    const openTimestamp = {
      video: timestamp.video,
      seconds: timestamp.seconds,
      ...(target.item.guid === timestamp.guid ? { guid: timestamp.guid } : {}),
      ...(target.item.feedUrl ===
      feeds.find((feed) => feed.feedId === timestamp.feed)?.url
        ? { feed: timestamp.feed }
        : {}),
    };
    await leaf.view.displayYouTubeTimestamp(
      target.item,
      openTimestamp,
      target.related,
    );
    leaf.view.focusReaderView();
  }
}
