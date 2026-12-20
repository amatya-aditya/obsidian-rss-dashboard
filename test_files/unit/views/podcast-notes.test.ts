import { MarkdownView, type App, type TFile } from "obsidian";
import { describe, expect, it, vi } from "vitest";
import type { FeedItem } from "../../../src/types/types";
import { createPodcastNotesActions } from "../../../src/views/podcast-notes";

function setup() {
  const file = { path: "Episodes/Fixture.md" } as TFile;
  let content = "# Episode\n";
  let current: TFile | null = null;
  const editor = {
    getValue: () => content,
    offsetToPos: (offset: number) => offset,
    replaceRange: (text: string, offset: number) => {
      content = content.slice(0, offset) + text + content.slice(offset);
    },
    setCursor: vi.fn<(offset: number) => void>(),
    getCursor: () => ({ line: 1, ch: 0 }),
    scrollIntoView: vi.fn(),
    focus: vi.fn(),
  };
  const view = Object.assign(
    Object.create(MarkdownView.prototype) as MarkdownView,
    {
      getMode: () => "source",
      editor,
      file,
    },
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
  } as unknown as App;
  const findNote = vi.fn(async () => current);
  const saveNote = vi.fn(async () => {
    current = file;
    return file;
  });
  const actions = createPodcastNotesActions(app, {
    identity: () => ({ feed: "fixture", guid: "id" }),
    readOnly: () => false,
    findNote,
    saveNote,
  });
  return { actions, editor, file, getLeaf, saveNote };
}

describe("capturing podcast timestamps", () => {
  it("saves a missing episode note once, focusses its editor and appends repeated captures", async () => {
    const { actions, editor, file, saveNote } = setup();
    const episode = { guid: "id" } as FeedItem;

    await Promise.all([
      actions.capture(episode, 179),
      actions.capture(episode, 223),
    ]);

    expect(saveNote).toHaveBeenCalledExactlyOnceWith(episode);
    const note = editor.getValue();
    expect(note.match(/^## Timestamps$/gm)).toHaveLength(1);
    expect(note).toContain("[2:59]");
    expect(note).toContain("[3:43]");
    expect(note.slice(0, editor.setCursor.mock.lastCall?.[0])).toMatch(/ - $/);
    expect(editor.focus).toHaveBeenCalledTimes(2);
    expect(await actions.read(episode)).toEqual({
      path: file.path,
      markers: [
        { start: 179, description: "" },
        { start: 223, description: "" },
      ],
    });
  });
});
