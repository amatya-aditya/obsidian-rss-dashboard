import { formatChapterTime } from "../utils/podcast-chapters";

export interface NoteMarker {
  start: number;
  description: string;
}

/**
 * The timestamps of a saved note with their text, below a player (#2296). It
 * only reads: the text is edited in the note, and the player shows it again.
 */
export class NoteMarkerList {
  private listEl: HTMLElement | null = null;
  private rows: { start: number; button: HTMLElement }[] = [];

  /** Shows the markers below `anchor`, in place of those shown before. */
  show(
    anchor: HTMLElement,
    markers: readonly NoteMarker[],
    onSeek: (seconds: number) => void,
  ): void {
    this.hide();
    const list = anchor.doc.win.createEl("ol");
    list.addClass("rss-note-marker-list");
    list.setAttribute("aria-label", "Notes");
    this.rows = [...markers]
      .sort((left, right) => left.start - right.start)
      .map(({ start, description }) => {
        const button = list.createEl("li").createEl("button", {
          attr: { type: "button" },
        });
        button.createSpan({
          cls: "rss-note-marker-time",
          text: formatChapterTime(start),
        });
        button.createSpan({
          cls: description ? "rss-note-marker-text" : "rss-note-marker-empty",
          text: description || "No text",
        });
        button.addEventListener("click", () => onSeek(start));
        return { start, button };
      });
    anchor.after(list);
    this.listEl = list;
  }

  /** Marks the last note that playback has reached. */
  setActiveTime(seconds: number): void {
    const current = this.rows.filter(({ start }) => start <= seconds).pop();
    for (const row of this.rows) {
      if (row === current) row.button.setAttribute("aria-current", "true");
      else row.button.removeAttribute("aria-current");
    }
  }

  hide(): void {
    this.listEl?.remove();
    this.listEl = null;
    this.rows = [];
  }
}
