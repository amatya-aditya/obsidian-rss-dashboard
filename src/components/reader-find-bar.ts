import type { Scope } from "obsidian";
import { findText, indexText } from "../utils/find-text";
import { createIconButton } from "../utils/icon-button";
import { scrollRangeIntoView } from "../utils/scroll-range";
import { ReaderFindFollow } from "./reader-find-follow";
import { isFindBox, ReaderFindMarks } from "./reader-find-marks";

/** Lets a burst of changes, such as math being drawn, finish first. */
const REFRESH_DELAY_MS = 150;
/** A longer selection is text to copy, not a word to look for. */
const MAX_SELECTION_LENGTH = 100;

/**
 * Finds text in the article that a Reader shows, like Ctrl+F in a browser
 * (#2349). The bar sits above the article, so an on-screen keyboard does not
 * cover it. It searches again when the article's content changes, for example
 * when the person switches between the RSS and the fetched version.
 */
export class ReaderFindBar {
  private readonly bar: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly count: HTMLElement;
  private readonly stepButtons: HTMLButtonElement[];
  private readonly marks: ReaderFindMarks;
  private readonly observer: MutationObserver;
  private readonly follow: ReaderFindFollow;
  private readonly returnFocusTo: Element | null;
  private refreshTimer: number | null = null;
  private matches: Range[] = [];
  private current = -1;

  constructor(
    private readonly content: HTMLElement,
    query: string,
    private readonly onClosed: (query: string) => void,
  ) {
    const doc = content.ownerDocument;
    this.returnFocusTo = doc.activeElement;
    this.marks = new ReaderFindMarks(content);
    this.follow = new ReaderFindFollow(content, () => this.scrollToMatch());

    this.bar = createDiv({
      cls: "rss-reader-find-bar",
      attr: { role: "search", "aria-label": "Find in article" },
    });
    content.before(this.bar);
    this.input = this.bar.createEl("input", {
      cls: "rss-reader-find-input",
      type: "text",
      value: query,
      placeholder: "Find in article",
      attr: {
        "aria-label": "Find in article",
        autocapitalize: "off",
        autocomplete: "off",
        enterkeyhint: "search",
        spellcheck: "false",
      },
    });
    this.count = this.bar.createDiv({
      cls: "rss-reader-find-count",
      attr: { role: "status", "aria-label": "Matches" },
    });
    this.stepButtons = [
      this.createButton("Previous match", "arrow-up", () => this.step(-1)),
      this.createButton("Next match", "arrow-down", () => this.step(1)),
    ];
    this.createButton("Close find", "x", () => this.close());

    this.input.addEventListener("input", () => this.search());
    this.bar.addEventListener("keydown", (event) => this.handleKey(event));
    this.observer = new MutationObserver((records) => {
      if (records.some((record) => !this.isOwnChange(record))) {
        this.scheduleRefresh();
      }
    });
    this.observer.observe(content, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    this.refresh();
  }

  get hasFocus(): boolean {
    return this.bar.contains(this.bar.ownerDocument.activeElement);
  }

  /** Whether the bar still sits above `content` and searches it. */
  isAttachedTo(content: HTMLElement): boolean {
    return this.content === content && this.bar.isConnected;
  }

  /** Puts the cursor in the bar and fills in the selected text, if any. */
  focus(): void {
    const selected = this.selectedText();
    if (selected) this.input.value = selected;
    this.input.focus();
    this.input.select();
    this.search();
  }

  close(): void {
    const { hasFocus } = this;
    this.destroy();
    const target = this.returnFocusTo as HTMLElement | null;
    if (hasFocus && target?.isConnected) target.focus({ preventScroll: true });
  }

  /** Removes the bar and leaves the focus alone. */
  destroy(): void {
    if (this.refreshTimer !== null) window.clearTimeout(this.refreshTimer);
    this.refreshTimer = null;
    this.observer.disconnect();
    this.follow.destroy();
    this.marks.clear();
    this.bar.remove();
    this.onClosed(this.input.value);
  }

  private createButton(
    label: string,
    icon: string,
    onClick: () => void,
  ): HTMLButtonElement {
    return createIconButton({
      parent: this.bar,
      cls: "rss-reader-find-button clickable-icon",
      label,
      icon,
      onClick,
    });
  }

  private handleKey(event: KeyboardEvent): void {
    if (event.isComposing) return;
    if (event.key === "Escape") {
      this.close();
    } else if (event.key === "Enter" && event.target === this.input) {
      this.step(event.shiftKey ? -1 : 1);
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  private selectedText(): string {
    const selection = this.content.ownerDocument.getSelection();
    if (!selection || !this.content.contains(selection.anchorNode)) return "";
    const text = selection.toString().trim();
    return text.length > MAX_SELECTION_LENGTH || text.includes("\n")
      ? ""
      : text;
  }

  /** Runs a changed query and shows the first match from here on. */
  private search(): void {
    const from = this.matches[this.current] ?? null;
    this.collect();
    this.current = this.firstMatchFrom(from);
    this.showMatches();
    this.reveal();
  }

  /** Searches changed content and leaves the scroll position alone. */
  private refresh(): void {
    this.collect();
    this.follow.watch();
    this.current = Math.min(Math.max(this.current, 0), this.matches.length - 1);
    this.showMatches();
  }

  private collect(): void {
    this.matches = this.input.value
      ? findText(indexText(this.content), this.input.value)
      : [];
  }

  private firstMatchFrom(from: Range | null): number {
    if (this.matches.length === 0) return -1;
    const top = this.content.getBoundingClientRect().top;
    const index = this.matches.findIndex((match) =>
      from
        ? match.compareBoundaryPoints(Range.START_TO_START, from) >= 0
        : match.getBoundingClientRect().bottom > top,
    );
    return Math.max(index, 0);
  }

  private step(by: 1 | -1): void {
    const total = this.matches.length;
    if (total === 0) return;
    this.current = (this.current + by + total) % total;
    this.reveal();
    this.showCount();
  }

  private showMatches(): void {
    this.marks.showAll(this.matches);
    const match = this.matches[this.current];
    if (match) this.marks.showCurrent(match);
    this.showCount();
  }

  private reveal(): void {
    const match = this.matches[this.current];
    if (!match) return;
    this.openDetailsAround(match);
    this.scrollToMatch();
    this.follow.start();
  }

  private scrollToMatch(): void {
    const match = this.matches[this.current];
    if (!match) return;
    scrollRangeIntoView(match, this.content);
    this.marks.showCurrent(match);
  }

  /** A match in a collapsed section, such as the description, opens it. */
  private openDetailsAround(match: Range): void {
    let element = match.startContainer.parentElement;
    while (element && element !== this.content) {
      if (element.matches("details:not([open])")) {
        element.setAttribute("open", "");
      }
      element = element.parentElement;
    }
  }

  private showCount(): void {
    const total = this.matches.length;
    const text = total > 0 ? `${this.current + 1} of ${total}` : "No results";
    this.count.setText(this.input.value ? text : "");
    this.bar.toggleClass("has-no-results", !!this.input.value && total === 0);
    for (const button of this.stepButtons) button.disabled = total === 0;
  }

  private isOwnChange(record: MutationRecord): boolean {
    return (
      record.type === "childList" &&
      [
        ...Array.from(record.addedNodes),
        ...Array.from(record.removedNodes),
      ].every(isFindBox)
    );
  }

  private scheduleRefresh(): void {
    if (this.refreshTimer !== null) window.clearTimeout(this.refreshTimer);
    this.refreshTimer = window.setTimeout(() => {
      this.refreshTimer = null;
      this.refresh();
    }, REFRESH_DELAY_MS);
  }
}

export interface ReaderFindTarget {
  /** The scroll area with the article. */
  content: HTMLElement;
  /** Identifies the article, so a redraw of it can keep the bar. */
  item: object;
}

/** Opens and closes the find bar of one Reader. */
export class ReaderFind {
  private bar: ReaderFindBar | null = null;
  private item: object | null = null;
  private lastQuery = "";

  constructor(
    private readonly getTarget: () => ReaderFindTarget | null,
    private readonly onOpen?: () => void,
  ) {}

  get hasFocus(): boolean {
    return this.bar?.hasFocus ?? false;
  }

  /** Returns false when no article is open to search. */
  open(): boolean {
    const target = this.getTarget();
    if (!target) return false;
    this.onOpen?.();
    (this.bar ?? this.createBar(target)).focus();
    return true;
  }

  /** Closes the bar when the Reader shows something else. */
  close(): void {
    this.bar?.destroy();
    this.lastQuery = "";
  }

  /**
   * Call this after the Reader has drawn its content. The bar stays when the
   * same article was drawn again, and closes otherwise.
   */
  redrawn(hadFocus = false): void {
    if (!this.bar) return;
    const target = this.getTarget();
    if (!target || target.item !== this.item) {
      this.close();
      return;
    }
    if (this.bar.isAttachedTo(target.content)) return;
    this.bar.destroy();
    const bar = this.createBar(target);
    if (hadFocus) bar.focus();
  }

  /** Ctrl+F, or Cmd+F on a Mac, while the view has focus. */
  registerHotkey(scope: Scope): void {
    // Undefined lets another scope handle the key.
    scope.register(["Mod"], "f", () => (this.open() ? false : undefined));
  }

  private createBar({ content, item }: ReaderFindTarget): ReaderFindBar {
    this.item = item;
    this.bar = new ReaderFindBar(content, this.lastQuery, (query) => {
      this.bar = null;
      this.item = null;
      this.lastQuery = query;
    });
    return this.bar;
  }
}
