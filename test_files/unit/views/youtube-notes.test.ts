import { MarkdownView, type App, type TFile } from "obsidian";
import { describe, expect, it, vi } from "vitest";
import type { FeedItem } from "../../../src/types/types";
import { createYouTubeNotesActions } from "../../../src/views/youtube-notes";
import { appendYouTubeTimestamp } from "../../../src/utils/youtube-timestamps";

function setup(readOnly = false) {
  const file = { path: "Videos/Fixture.md" } as TFile;
  let content = readOnly
    ? "# Video\n" +
      appendYouTubeTimestamp("# Video\n", { video: "dQw4w9WgXcQ", seconds: 23 })
        .text
    : "# Video\n";
  let current: TFile | null = readOnly ? file : null;
  const editor = {
    getValue: () => content,
    offsetToPos: (offset: number) => offset,
    replaceRange: (text: string, offset: number) => {
      content = content.slice(0, offset) + text + content.slice(offset);
    },
    setCursor: vi.fn<(offset: number) => void>(),
    getCursor: () => ({ line: 2, ch: 0 }),
    scrollIntoView: vi.fn(),
    focus: vi.fn(),
  };
  const view = Object.assign(
    Object.create(MarkdownView.prototype) as MarkdownView,
    { getMode: () => "source", editor, file },
  );
  const leaf = {
    view,
    getViewState: () => ({ state: { file: file.path } }),
    openFile: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
  };
  const getLeaf = vi.fn(() => leaf);
  const app = {
    workspace: {
      getLeavesOfType: () => (current ? [leaf] : []),
      getLeaf,
      revealLeaf: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    },
    vault: { cachedRead: vi.fn(async () => content) },
  } as unknown as App;
  const findNote = vi.fn(async () => current);
  const saveNote = vi.fn(async () => {
    current = file;
    return file;
  });
  const actions = createYouTubeNotesActions(app, {
    identity: (item) =>
      item.videoId
        ? { video: item.videoId, feed: "fixture", guid: item.guid }
        : null,
    readOnly: () => readOnly,
    findNote,
    saveNote,
  });
  return { actions, editor, file, getLeaf, saveNote };
}

describe("capturing YouTube timestamps", () => {
  it("creates the note once and appends repeated timestamps with portable links", async () => {
    const { actions, editor, file, saveNote } = setup();
    const item = { guid: "id", videoId: "dQw4w9WgXcQ" } as FeedItem;

    await Promise.all([actions.capture(item, 179), actions.capture(item, 223)]);

    expect(saveNote).toHaveBeenCalledExactlyOnceWith(item);
    expect(editor.getValue().match(/^## Timestamps$/gm)).toHaveLength(1);
    expect(editor.getValue()).toContain(
      "[YouTube](https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=179s)",
    );
    expect(
      editor.getValue().slice(0, editor.setCursor.mock.lastCall?.[0]),
    ).toMatch(/ - $/);
    expect(await actions.read(item)).toEqual({
      path: file.path,
      markers: [
        { start: 179, description: "" },
        { start: 223, description: "" },
      ],
    });
    expect(editor.focus).toHaveBeenCalledTimes(2);
  });

  it("keeps capture unavailable in read-only storage while reading existing markers", async () => {
    const { actions, saveNote } = setup(true);
    const item = { guid: "id", videoId: "dQw4w9WgXcQ" } as FeedItem;

    expect(actions.canCapture(item)).toBe(false);
    await actions.capture(item, 10);

    expect(saveNote).not.toHaveBeenCalled();
    expect(await actions.read(item)).toEqual({
      path: "Videos/Fixture.md",
      markers: [{ start: 23, description: "" }],
    });
  });
});
