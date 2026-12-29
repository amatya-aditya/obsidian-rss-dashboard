import { setIcon } from "obsidian";
import type { FeedItem } from "../types/types";
import {
  formatChapterTime,
  type PodcastChapter,
} from "../utils/podcast-chapters";
import {
  linkTimestamps,
  unlinkTimestampsFrom,
  type TimestampLink,
} from "../utils/timestamp-links";
import { renderEpisodeDetails } from "../views/podcast-episode-details";
import { NoteMarkerList, type NoteMarker } from "./note-marker-list";

export type PodcastEpisodeTab = "chapters" | "timestamps" | "about";

export interface PodcastEpisodeTabsOptions {
  /** Moves the playhead, or null when the episode has no audio. */
  onSeek: ((seconds: number) => void) | null;
  /** Adds a timestamp to the note, or null when that is not possible. */
  onAddTimestamp: (() => void) | null;
  onOpenNote: () => void;
  onShowArrows: (visible: boolean) => void;
  areArrowsVisible: () => boolean;
  /** The tab that the reader selected before, kept from episode to episode. */
  selected: PodcastEpisodeTab | null;
  onSelect: (tab: PodcastEpisodeTab) => void;
}

interface TabParts {
  button: HTMLButtonElement;
  count: HTMLElement;
  panel: HTMLElement;
  available: boolean;
}

/** Show notes taller than this start folded. */
const FOLDED_NOTES_PX = 160;

let nextId = 0;

/**
 * Chapters, timestamps and episode details as tabs below the seek bar (#2326).
 * A tab without content is absent, and the first available one is open until
 * the reader selects another.
 */
export class PodcastEpisodeTabs {
  private readonly rootEl: HTMLElement;
  private readonly tablistEl: HTMLElement;
  private readonly tabs: Record<PodcastEpisodeTab, TabParts>;
  private readonly noteList = new NoteMarkerList();
  private readonly noteToolbarEl: HTMLElement;
  private readonly chapterListEl: HTMLElement;
  private chapterRows: { start: number; button: HTMLElement }[] = [];
  private currentChapter = -1;
  private addTimeEl: HTMLElement | null = null;
  private notesBodyEl: HTMLElement | null = null;
  private moreButtonEl: HTMLButtonElement | null = null;
  private isNotesUnfolded = false;
  private timeLinks: TimestampLink[] = [];
  private selected: PodcastEpisodeTab | null;
  private open: PodcastEpisodeTab | null = null;

  constructor(
    parent: HTMLElement,
    item: FeedItem,
    private readonly options: PodcastEpisodeTabsOptions,
  ) {
    this.selected = options.selected;
    this.rootEl = parent.createDiv({ cls: "podcast-episode-tabs" });
    this.tablistEl = this.rootEl.createDiv({
      cls: "podcast-episode-tablist",
      attr: { role: "tablist", "aria-label": "Episode" },
    });
    this.tabs = {
      chapters: this.createTab("chapters", "Chapters"),
      timestamps: this.createTab("timestamps", "Timestamps"),
      about: this.createTab("about", "About"),
    };
    this.tablistEl.addEventListener("keydown", (event) =>
      this.handleTabKey(event),
    );

    this.chapterListEl = this.tabs.chapters.panel.createEl("ol", {
      cls: "podcast-chapter-list",
      attr: { "aria-label": "Chapters" },
    });
    this.noteToolbarEl = this.renderTimestampTools();
    this.renderAbout(item);
    this.update();
  }

  /** `duration` is null while the length of the audio is unknown. */
  setChapters(
    chapters: readonly PodcastChapter[],
    duration: number | null,
  ): void {
    const { onSeek } = this.options;
    this.chapterListEl.empty();
    this.chapterRows = [];
    this.currentChapter = -1;
    if (onSeek) {
      this.chapterRows = chapters.map(({ start, title }, index) => {
        const button = this.chapterListEl.createEl("li").createEl("button", {
          cls: "podcast-tab-row",
          attr: { type: "button" },
        });
        button.createSpan({
          cls: "podcast-tab-row-time",
          text: formatChapterTime(start),
        });
        button.createSpan({ cls: "podcast-tab-row-text", text: title });
        const end = chapters[index + 1]?.start ?? duration;
        if (end !== null) {
          button.createSpan({
            cls: "podcast-tab-row-length",
            text: formatChapterTime(end - start),
          });
        }
        button.addEventListener("click", () => onSeek(start));
        return { start, button };
      });
    }
    if (duration !== null) unlinkTimestampsFrom(this.timeLinks, duration);
    this.setCount("chapters", this.chapterRows.length);
    this.tabs.chapters.available = this.chapterRows.length > 0;
    this.update();
  }

  setTimestamps(markers: readonly NoteMarker[]): void {
    const { onSeek, onAddTimestamp } = this.options;
    const hasMarkers = markers.length > 0;
    if (hasMarkers && onSeek) {
      this.noteList.show(this.noteToolbarEl, markers, onSeek);
    } else {
      this.noteList.hide();
    }
    this.noteToolbarEl.hidden = !hasMarkers;
    this.setCount("timestamps", markers.length);
    this.tabs.timestamps.available = hasMarkers || onAddTimestamp !== null;
    this.update();
  }

  setActiveTime(seconds: number): void {
    this.noteList.setActiveTime(seconds);
    const time = formatChapterTime(seconds);
    if (this.addTimeEl && this.addTimeEl.textContent !== time) {
      this.addTimeEl.textContent = time;
    }

    let current = -1;
    this.chapterRows.forEach(({ start }, index) => {
      if (start <= seconds) current = index;
    });
    if (current === this.currentChapter) return;
    this.chapterRows[this.currentChapter]?.button.removeAttribute(
      "aria-current",
    );
    this.chapterRows[current]?.button.setAttribute("aria-current", "true");
    this.currentChapter = current;
    this.revealCurrentChapter();
  }

  private createTab(id: PodcastEpisodeTab, name: string): TabParts {
    const base = `podcast-episode-tab-${nextId++}`;
    const button = this.tablistEl.createEl("button", {
      cls: "podcast-episode-tab",
      text: name,
      attr: {
        type: "button",
        role: "tab",
        id: base,
        "aria-controls": `${base}-panel`,
      },
    });
    const count = button.createSpan({ cls: "podcast-episode-tab-count" });
    const panel = this.rootEl.createDiv({
      cls: "podcast-episode-tab-panel",
      attr: {
        role: "tabpanel",
        id: `${base}-panel`,
        "aria-labelledby": base,
      },
    });
    button.addEventListener("click", () => this.select(id));
    return { button, count, panel, available: false };
  }

  private renderTimestampTools(): HTMLElement {
    const { panel } = this.tabs.timestamps;
    const toolbar = panel.createDiv({ cls: "podcast-timestamp-toolbar" });
    toolbar.hidden = true;
    const label = toolbar.createEl("label");
    const checkbox = label.createEl("input", { attr: { type: "checkbox" } });
    checkbox.checked = this.options.areArrowsVisible();
    checkbox.addEventListener("change", () =>
      this.options.onShowArrows(checkbox.checked),
    );
    label.createSpan({ text: "Arrows on the bar" });
    toolbar
      .createEl("button", {
        cls: "podcast-tab-link",
        text: "Open note",
        attr: { type: "button" },
      })
      .addEventListener("click", () => this.options.onOpenNote());

    const { onAddTimestamp } = this.options;
    if (onAddTimestamp) {
      const add = panel.createEl("button", {
        cls: ["podcast-tab-row", "podcast-add-timestamp"],
        attr: { type: "button" },
      });
      setIcon(
        add.createSpan({
          cls: "podcast-tab-row-time",
          attr: { "aria-hidden": "true" },
        }),
        "plus",
      );
      add.createSpan({ cls: "podcast-tab-row-text", text: "Add timestamp" });
      this.addTimeEl = add.createSpan({
        cls: "podcast-tab-row-length",
        text: formatChapterTime(0),
      });
      add.addEventListener("click", onAddTimestamp);
      this.tabs.timestamps.available = true;
    }
    return toolbar;
  }

  private renderAbout(item: FeedItem): void {
    const { panel } = this.tabs.about;
    this.notesBodyEl = renderEpisodeDetails(panel, item);
    this.tabs.about.available = panel.childElementCount > 0;
    const notes = this.notesBodyEl;
    if (!notes) return;

    if (this.options.onSeek) {
      this.timeLinks = linkTimestamps(notes, this.options.onSeek);
    }
    // The keyboard must not move into text that the fold hides.
    notes.addEventListener("focusin", (event) => {
      const target = event.target as HTMLElement;
      if (!notes.hasClass("is-folded")) return;
      const bottom = notes.getBoundingClientRect().bottom;
      if (target.getBoundingClientRect().bottom > bottom) this.setFolded(false);
    });
    this.moreButtonEl = panel.createEl("button", {
      cls: "podcast-tab-link",
      attr: { type: "button" },
    });
    this.moreButtonEl.hidden = true;
    this.moreButtonEl.addEventListener("click", () =>
      this.setFolded(this.isNotesUnfolded),
    );
  }

  private setFolded(folded: boolean): void {
    this.isNotesUnfolded = !folded;
    this.notesBodyEl?.toggleClass("is-folded", folded);
    if (this.notesBodyEl) this.notesBodyEl.scrollTop = 0;
    this.moreButtonEl?.setText(folded ? "Show more" : "Show less");
    this.moreButtonEl?.setAttribute("aria-expanded", String(!folded));
  }

  /** Needs layout, so it runs each time that the tab opens. */
  private foldLongNotes(): void {
    if (!this.notesBodyEl || !this.moreButtonEl || this.isNotesUnfolded) return;
    const isLong = this.notesBodyEl.scrollHeight > FOLDED_NOTES_PX;
    this.moreButtonEl.hidden = !isLong;
    if (isLong) this.setFolded(true);
  }

  private setCount(id: PodcastEpisodeTab, count: number): void {
    this.tabs[id].count.setText(count > 0 ? String(count) : "");
  }

  private select(id: PodcastEpisodeTab): void {
    this.selected = id;
    this.options.onSelect(id);
    this.update();
  }

  private availableTabs(): PodcastEpisodeTab[] {
    const order: PodcastEpisodeTab[] = ["chapters", "timestamps", "about"];
    return order.filter((id) => this.tabs[id].available);
  }

  private defaultTab(): PodcastEpisodeTab | null {
    const hasTimestamps = !this.noteToolbarEl.hidden;
    const order: PodcastEpisodeTab[] = hasTimestamps
      ? ["chapters", "timestamps", "about"]
      : ["chapters", "about", "timestamps"];
    return order.find((id) => this.tabs[id].available) ?? null;
  }

  private update(): void {
    const available = this.availableTabs();
    this.rootEl.hidden = available.length === 0;
    const open =
      this.selected && available.includes(this.selected)
        ? this.selected
        : this.defaultTab();
    for (const [id, { button, panel }] of Object.entries(this.tabs)) {
      const isOpen = id === open;
      button.hidden = !this.tabs[id as PodcastEpisodeTab].available;
      button.setAttribute("aria-selected", String(isOpen));
      button.tabIndex = isOpen ? 0 : -1;
      panel.hidden = !isOpen;
    }
    if (open === this.open) return;
    this.open = open;
    if (open === "about") this.foldLongNotes();
    if (open === "chapters") this.revealCurrentChapter();
  }

  /** Scrolls the list only, so the page stays where the reader left it. */
  private revealCurrentChapter(): void {
    const row = this.chapterRows[this.currentChapter]?.button;
    if (!row || this.open !== "chapters") return;
    const list = this.chapterListEl.getBoundingClientRect();
    const rect = row.getBoundingClientRect();
    if (rect.top >= list.top && rect.bottom <= list.bottom) return;
    this.chapterListEl.scrollTop += rect.top - list.top - rect.height;
  }

  private handleTabKey(event: KeyboardEvent): void {
    const available = this.availableTabs();
    const index = this.open ? available.indexOf(this.open) : -1;
    const target = {
      ArrowLeft: available[(index - 1 + available.length) % available.length],
      ArrowRight: available[(index + 1) % available.length],
      Home: available[0],
      End: available[available.length - 1],
    }[event.key];
    if (!target) return;
    event.preventDefault();
    event.stopPropagation();
    this.select(target);
    this.tabs[target].button.focus();
  }
}
