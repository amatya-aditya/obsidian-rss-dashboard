import type { RssDashboardSettings } from "../types/types";
import { createIconButton } from "../utils/icon-button";
import {
  describeSidebarSearchDraft,
  formatSidebarSearchCounts,
  type SidebarSearchCounts,
} from "./sidebar-search-breakdown";

const SEARCH_HINT =
  "Search by name or /regular expression/; try feed:news, folder:tech, url:.co.uk, or tag:/^science$/i.";

export interface SidebarSearchOptionsHost {
  /** Read on each use: the sidebar's settings object can be replaced. */
  getSettings: () => RssDashboardSettings;
  getQuery: () => string;
  /** The user pressed the toggle; the preference already holds the new state. */
  onToggled: () => void;
}

/** How the last search ended: still to settle, counted, or shown as an error. */
type SearchOutcome =
  | { kind: "pending" }
  | { kind: "counted"; counts: SidebarSearchCounts }
  | { kind: "failed" };

interface RenderedSearchOptions {
  input: HTMLInputElement;
  button: HTMLButtonElement;
  panel: HTMLElement;
  errorId: string;
}

/**
 * The sidebar's Search settings toggle and the Search options it shows: the
 * operator hint while the field is empty, then the Query breakdown and the
 * match counts. The open state is the Dashboard's `showSearchOptions` (#2090).
 */
export class SidebarSearchOptions {
  private rendered: RenderedSearchOptions | null = null;
  private outcome: SearchOutcome = { kind: "pending" };

  constructor(private readonly host: SidebarSearchOptionsHost) {}

  /** Adds the toggle to the field row and the options below it. */
  render(
    row: HTMLElement,
    dock: HTMLElement,
    input: HTMLInputElement,
    errorId: string,
  ): void {
    const button = createIconButton({
      parent: row,
      cls: "rss-dashboard-sidebar-search-settings clickable-icon",
      label: "Search settings",
      icon: "sliders-horizontal",
      expanded: this.isShown(),
      onClick: () => this.toggle(),
    });
    const panel = dock.createDiv({
      cls: "rss-dashboard-sidebar-search-options",
      attr: { id: `${errorId}-options` },
    });
    this.rendered = { input, button, panel, errorId };
    this.update();
  }

  /** The filter settled, or stopped filtering when there are no counts. */
  setCounts(counts: SidebarSearchCounts | null): void {
    this.outcome = counts ? { kind: "counted", counts } : { kind: "pending" };
    this.update();
  }

  /** Follows the error line: while it shows, the list is an older query's. */
  setFailed(failed: boolean): void {
    if (failed) this.outcome = { kind: "failed" };
    else if (this.outcome.kind === "failed") this.outcome = { kind: "pending" };
    this.update();
  }

  /** Redraws from the preference and typed query, keeping the field's focus. */
  update(): void {
    if (!this.rendered) return;
    const { input, button, panel, errorId } = this.rendered;
    const shown = this.isShown();
    button.setAttribute("aria-expanded", String(shown));
    input.setAttribute(
      "aria-describedby",
      shown ? `${panel.id} ${errorId}` : errorId,
    );
    panel.empty();
    if (!shown) return;
    for (const text of this.getLines()) panel.createDiv({ text });
  }

  private isShown(): boolean {
    return this.host.getSettings().display.showSearchOptions === true;
  }

  private toggle(): void {
    this.host.getSettings().display.showSearchOptions = !this.isShown();
    this.update();
    this.host.onToggled();
  }

  private getLines(): string[] {
    const query = this.host.getQuery();
    if (!query.trim()) return [SEARCH_HINT];

    const { scopeLine, expressionLine, minimumLength, invalid } =
      describeSidebarSearchDraft(query);
    const lines = scopeLine ? [scopeLine] : [];
    // The error line alone says what is wrong with a pattern.
    if (invalid || this.outcome.kind === "failed") return lines;
    if (expressionLine) lines.push(expressionLine);
    if (minimumLength !== null) {
      const noun = minimumLength === 1 ? "character" : "characters";
      lines.push(`Type at least ${minimumLength} ${noun} to search`);
    } else if (this.outcome.kind === "counted") {
      lines.push(formatSidebarSearchCounts(this.outcome.counts));
    }
    return lines;
  }
}
