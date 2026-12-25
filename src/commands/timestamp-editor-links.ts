import { editorInfoField, Platform, type Plugin } from "obsidian";
import { EditorView } from "@codemirror/view";
import { isDomNode } from "../utils/dom-node";

/** The text of the line whose first link was pressed, or null. */
export function timestampLinkLine(
  event: MouseEvent,
  editor: EditorView,
): string | null {
  const target = event.target;
  if (
    event.button !== 0 ||
    (!Platform.isMobile && !event.ctrlKey && !event.metaKey) ||
    !isDomNode(target) ||
    !target.instanceOf(HTMLElement)
  )
    return null;
  const link = target.closest(".cm-link");
  if (!link || !editor.state.field(editorInfoField, false)?.file) return null;
  const offset = editor.posAtDOM(link);
  const line = editor.state.doc.lineAt(offset);
  return offset - line.from > line.text.indexOf("]") ? null : line.text;
}

/**
 * Obsidian for Android opens an editor link on `mousedown`, from a capture
 * listener above the editor. Without this the later `click` jump also leaves
 * its "Run action from external link?" prompt open.
 */
export function keepAndroidTapForTimestamp(
  plugin: Plugin,
  doc: Document,
  isTimestampLine: (line: string) => boolean,
): void {
  if (!Platform.isAndroidApp) return;
  plugin.registerDomEvent(
    doc,
    "mousedown",
    (event) => {
      const target = event.target;
      if (!isDomNode(target) || !target.instanceOf(HTMLElement)) return;
      const editor = EditorView.findFromDOM(target);
      const line = editor && timestampLinkLine(event, editor);
      if (!line || !isTimestampLine(line)) return;
      event.preventDefault();
      event.stopPropagation();
    },
    true,
  );
}
