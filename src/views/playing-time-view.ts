import { moment, type App } from "obsidian";
import {
  summarizePlaying,
  type PlayingBar,
  type PlayingRange,
  type PlayingRecord,
  type PlayingSummary,
} from "../services/playing-time";
import type { PlayingTimeService } from "../services/playing-time-service";
import { ConfirmActionModal } from "../settings/modals/settings-modals";
import type { Feed } from "../types/types";
import { createIconButton } from "../utils/icon-button";
import { formatLength } from "../utils/media-length";
import { setCssProps } from "../utils/platform-utils";

const RANGES: readonly [PlayingRange, string][] = [
  ["week", "Week"],
  ["month", "Month"],
  ["year", "Year"],
  ["all", "All time"],
];

const TOP_FEED_COUNT = 5;

const PRIVACY =
  "The numbers are saved in your vault, and the plugin sends them nowhere. If you sync your vault, your sync service copies them to your other devices.";

export interface PlayingTimeViewHost {
  app: App;
  time: PlayingTimeService;
  getFeeds: () => readonly Feed[];
  goBack: () => void;
  /** Turns the setting "Count playing time" on. */
  turnOn: () => Promise<void>;
}

function describeTime(seconds: number): string {
  return seconds < 30 ? "0 min" : formatLength(seconds);
}

function describeBar({ label, listened, watched }: PlayingBar): string {
  return `${label}: ${describeTime(listened)} listened, ${describeTime(watched)} watched`;
}

/** The Statistics page of the queue: hours, finished items, top feeds (#2296). */
export class PlayingTimeView {
  private range: PlayingRange = "week";
  private records: PlayingRecord[] = [];
  private bodyEl: HTMLElement | null = null;

  constructor(private readonly host: PlayingTimeViewHost) {}

  render(parent: HTMLElement): void {
    const header = parent.createDiv("rss-dashboard-queue-header");
    createIconButton({
      parent: header,
      cls: "clickable-icon",
      label: "Back to queue",
      icon: "arrow-left",
      onClick: () => this.host.goBack(),
    });
    header.createEl("h2", { text: "Statistics" });
    createIconButton({
      parent: header,
      cls: "clickable-icon",
      label: "Reset statistics",
      icon: "trash-2",
      onClick: () => void this.reset(),
    });

    this.renderRanges(parent);
    this.bodyEl = parent.createDiv("rss-dashboard-playing-time");
    this.redraw();
    void this.load();
  }

  private renderRanges(parent: HTMLElement): void {
    const group = parent.createDiv({
      cls: "rss-dashboard-playing-time-ranges",
      attr: { role: "group", "aria-label": "Period" },
    });
    const buttons = RANGES.map(([range, label]) => {
      const button = group.createEl("button", {
        text: label,
        attr: { type: "button", "aria-pressed": String(range === this.range) },
      });
      button.addEventListener("click", () => {
        this.range = range;
        for (const other of buttons) {
          other.setAttribute("aria-pressed", String(other === button));
        }
        this.redraw();
      });
      return button;
    });
  }

  private async load(): Promise<void> {
    const { bodyEl } = this;
    this.records = await this.host.time.records();
    if (bodyEl === this.bodyEl) this.redraw();
  }

  private async reset(): Promise<void> {
    const modal = new ConfirmActionModal(this.host.app, {
      title: "Reset statistics?",
      message:
        "This clears all counted time and finished items on all your devices. Your history notes stay. This cannot be undone.",
      confirmLabel: "Reset",
    });
    const answer = modal.waitForClose();
    modal.open();
    if (!(await answer)) return;
    await this.host.time.reset();
    await this.load();
  }

  private redraw(): void {
    const { bodyEl } = this;
    if (!bodyEl) return;
    bodyEl.empty();
    const isOn = this.host.time.isEnabled();
    if (!isOn) this.renderOff(bodyEl);
    const summary = summarizePlaying(
      this.records,
      this.range,
      new Date(),
      moment.localeData().firstDayOfWeek(),
    );
    this.renderTotals(bodyEl, summary);
    this.renderChart(bodyEl, summary.bars);
    this.renderFeeds(bodyEl, summary);
    this.renderTable(bodyEl, summary.bars);
    bodyEl.createEl("p", {
      cls: "rss-dashboard-playing-time-hint",
      text: "Real playing time on all your devices. Pauses and skipped parts are left out, and so is Twitch.",
    });
    if (isOn) this.renderPrivacy(bodyEl);
  }

  private renderPrivacy(parent: HTMLElement): void {
    parent.createEl("p", {
      cls: "rss-dashboard-playing-time-hint",
      text: PRIVACY,
    });
  }

  /** What was counted before stays visible below this. */
  private renderOff(parent: HTMLElement): void {
    const box = parent.createDiv("rss-dashboard-playing-time-off");
    box.createEl("p", {
      text: "Statistics are off, so nothing is counted now.",
    });
    this.renderPrivacy(box);
    box
      .createEl("button", {
        cls: "mod-cta",
        text: "Turn on statistics",
        attr: { type: "button" },
      })
      .addEventListener("click", () => {
        void this.host.turnOn().then(() => this.redraw());
      });
  }

  private renderTotals(parent: HTMLElement, { total }: PlayingSummary): void {
    const list = parent.createEl("dl", {
      cls: "rss-dashboard-playing-time-totals",
    });
    for (const [label, value] of [
      ["Listened", describeTime(total.listened)],
      ["Watched", describeTime(total.watched)],
      ["Items finished", String(total.podcasts + total.videos)],
      ["Saved by podcast speed", describeTime(total.saved)],
    ] as const) {
      const tile = list.createDiv();
      tile.createEl("dt", { text: label });
      tile.createEl("dd", { text: value });
    }
  }

  private renderChart(parent: HTMLElement, bars: PlayingBar[]): void {
    const legend = parent.createDiv("rss-dashboard-playing-time-legend");
    legend.createSpan({ cls: "is-listened", text: "Podcasts" });
    legend.createSpan({ cls: "is-watched", text: "Videos" });
    const detail = parent.createDiv({
      cls: "rss-dashboard-playing-time-detail",
      text: "Select a bar for its hours.",
      attr: { "aria-live": "polite" },
    });

    const most = Math.max(
      1,
      ...bars.map(({ listened, watched }) => listened + watched),
    );
    const chart = parent.createDiv("rss-dashboard-playing-time-chart");
    for (const bar of bars) {
      const button = chart.createEl("button", {
        cls: "rss-dashboard-playing-time-bar",
        attr: { type: "button", "aria-label": describeBar(bar) },
      });
      const stack = button.createSpan("rss-dashboard-playing-time-stack");
      for (const [cls, seconds] of [
        ["is-watched", bar.watched],
        ["is-listened", bar.listened],
      ] as const) {
        if (seconds <= 0) continue;
        setCssProps(stack.createSpan(cls), {
          height: `${(seconds / most) * 100}%`,
        });
      }
      button.createSpan({
        cls: "rss-dashboard-playing-time-label",
        text: bar.label,
      });
      const show = (): void => detail.setText(describeBar(bar));
      button.addEventListener("click", show);
      button.addEventListener("mouseenter", show);
    }
  }

  private renderFeeds(parent: HTMLElement, { feeds }: PlayingSummary): void {
    if (feeds.length === 0) return;
    const titles = new Map(
      this.host.getFeeds().map(({ feedId, title }) => [feedId, title]),
    );
    parent.createEl("h3", { text: "Top feeds" });
    const list = parent.createEl("ol", {
      cls: "rss-dashboard-playing-time-feeds",
    });
    const [first] = feeds;
    const most = first ? first.listened + first.watched : 1;
    for (const { feedId, listened, watched } of feeds.slice(
      0,
      TOP_FEED_COUNT,
    )) {
      const row = list.createEl("li");
      row.createSpan({
        cls: "rss-dashboard-playing-time-feed",
        text: titles.get(feedId) ?? "Deleted feed",
      });
      const track = row.createSpan("rss-dashboard-playing-time-track");
      setCssProps(
        track.createSpan(listened >= watched ? "is-listened" : "is-watched"),
        { width: `${((listened + watched) / most) * 100}%` },
      );
      row.createSpan({ text: describeTime(listened + watched) });
    }
  }

  private renderTable(parent: HTMLElement, bars: PlayingBar[]): void {
    const details = parent.createEl("details");
    details.createEl("summary", { text: "Show as a table" });
    const table = details.createEl("table");
    const head = table.createEl("thead").createEl("tr");
    for (const text of ["Period", "Listened", "Watched"]) {
      head.createEl("th", { text, attr: { scope: "col" } });
    }
    const body = table.createEl("tbody");
    for (const { label, listened, watched } of bars) {
      const row = body.createEl("tr");
      row.createEl("th", { text: label, attr: { scope: "row" } });
      row.createEl("td", { text: describeTime(listened) });
      row.createEl("td", { text: describeTime(watched) });
    }
  }
}
