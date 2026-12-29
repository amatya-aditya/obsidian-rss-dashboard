import { setIcon } from "obsidian";
import type { NowPlaying, NowPlayingPlayers } from "../services/now-playing";
import { createIconButton } from "../utils/icon-button";
import { describeTimeLeft } from "../utils/media-length";

/** "Now playing" at the top of the queue page; hidden without a player (#2318). */
export class QueueNowPlaying {
  private readonly el: HTMLElement;
  private lengthEl: HTMLElement | null = null;
  private button: HTMLButtonElement | null = null;
  /** What the row was drawn for. */
  private shown: NowPlaying | null = null;
  private readonly stopListening: () => void;

  constructor(
    parent: HTMLElement,
    private readonly players: NowPlayingPlayers,
  ) {
    this.el = parent.createDiv({
      cls: "rss-dashboard-queue-now-playing",
      attr: { role: "group", "aria-label": "Now playing" },
    });
    this.stopListening = players.subscribe(() => this.update());
    this.update();
  }

  destroy(): void {
    this.stopListening();
  }

  /** Runs several times a second while something plays. */
  private update(): void {
    const now = this.players.current();
    const { shown } = this;
    this.el.hidden = !now;
    if (
      now?.item !== shown?.item ||
      (now?.toggle === undefined) !== (shown?.toggle === undefined)
    ) {
      this.draw(now);
    }
    this.shown = now && { ...now };
    if (!now) return;
    const text = describeTimeLeft(now.item, now.position);
    if (this.lengthEl?.textContent !== text) this.lengthEl?.setText(text);
    if (this.button && now.isPlaying !== shown?.isPlaying) {
      this.showState(this.button, now.isPlaying);
    }
  }

  private draw(now: NowPlaying | null): void {
    this.el.empty();
    this.lengthEl = null;
    this.button = null;
    if (!now) return;
    this.el.createEl("h3", { text: "Now playing" });
    const row = this.el.createDiv("rss-dashboard-queue-now-playing-row");
    if (now.toggle) {
      this.button = createIconButton({
        parent: row,
        cls: "clickable-icon",
        label: "Play",
        icon: "play",
        onClick: () => this.players.current()?.toggle?.(),
      });
      this.showState(this.button, now.isPlaying);
    }
    const text = row.createEl("button", {
      cls: "rss-dashboard-queue-now-playing-text",
      attr: { type: "button" },
    });
    text.addEventListener("click", () => this.players.current()?.show?.());
    text.createDiv({
      cls: "rss-dashboard-queue-now-playing-title",
      text: now.item.title,
    });
    text.createDiv({
      cls: "rss-dashboard-queue-meta",
      text: now.item.feedTitle,
    });
    this.lengthEl = row.createSpan("rss-dashboard-queue-now-playing-length");
  }

  private showState(button: HTMLButtonElement, isPlaying: boolean): void {
    setIcon(button, isPlaying ? "pause" : "play");
    button.setAttribute("aria-label", isPlaying ? "Pause" : "Play");
  }
}
