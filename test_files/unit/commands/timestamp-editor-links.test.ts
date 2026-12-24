import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorView } from "@codemirror/view";
import { editorInfoField, Platform, type Plugin } from "obsidian";
import { keepAndroidTapForTimestamp } from "../../../src/commands/timestamp-editor-links";

const TIMESTAMP = "[0:06](obsidian://rss-dashboard) note";

function setup(line: string, linkOffset = 0) {
  const host = activeDocument.body.createDiv();
  const obsidianHandler = vi.fn();
  host.addEventListener("mousedown", obsidianHandler, { capture: true });
  const editor = new EditorView({
    doc: line,
    extensions: [editorInfoField],
    parent: host,
  });
  vi.spyOn(editor.state, "field").mockReturnValue({ file: {} });
  vi.spyOn(editor, "posAtDOM").mockReturnValue(linkOffset);
  const link = editor.contentDOM.querySelector(".cm-line") as HTMLElement;
  link.classList.add("cm-link");
  const removers: (() => void)[] = [];
  const plugin = {
    registerDomEvent: (
      doc: Document,
      type: "mousedown",
      callback: (event: MouseEvent) => void,
      options: boolean,
    ) => {
      doc.addEventListener(type, callback, options);
      removers.push(() => doc.removeEventListener(type, callback, options));
    },
  } as unknown as Plugin;
  keepAndroidTapForTimestamp(plugin, activeDocument, (text) =>
    text.startsWith("[0:06]"),
  );
  link.dispatchEvent(
    new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
  );
  removers.forEach((remove) => remove());
  editor.destroy();
  host.remove();
  return obsidianHandler;
}

describe("timestamp links in the editor on Android", () => {
  beforeEach(() => {
    Object.assign(Platform, { isMobile: true, isAndroidApp: true });
  });
  afterEach(() => {
    Object.assign(Platform, { isMobile: false, isAndroidApp: false });
    vi.restoreAllMocks();
  });

  it("keeps Obsidian from also opening a tapped timestamp link", () => {
    expect(setup(TIMESTAMP)).not.toHaveBeenCalled();
  });

  it("leaves other links to Obsidian", () => {
    expect(setup("[site](https://example.com)")).toHaveBeenCalledOnce();
  });

  it("leaves the YouTube link on a timestamp line to Obsidian", () => {
    const line = "[0:06](obsidian://rss-dashboard) [YouTube](https://y.test) -";
    expect(setup(line, line.indexOf("YouTube"))).toHaveBeenCalledOnce();
  });

  it("does nothing on other platforms", () => {
    Object.assign(Platform, { isAndroidApp: false });
    expect(setup(TIMESTAMP)).toHaveBeenCalledOnce();
  });
});
