import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "obsidian";
import {
  addPlayed,
  dayKey,
  newPlayingRecord,
  type PlayingRecord,
} from "../../../src/services/playing-time";
import type { PlayingTimeService } from "../../../src/services/playing-time-service";
import { ConfirmActionModal } from "../../../src/settings/modals/settings-modals";
import { PlayingTimeView } from "../../../src/views/playing-time-view";
import { queueFeed } from "../services/playback-queue-fixtures";

describe("PlayingTimeView (#2296)", () => {
  let record: PlayingRecord;
  let parent: HTMLElement;
  const reset = vi.fn(async () => {
    record = newPlayingRecord(2);
  });
  const goBack = vi.fn();

  beforeEach(async () => {
    vi.restoreAllMocks();
    document.body.empty();
    record = newPlayingRecord(1);
    addPlayed(record, dayKey(new Date()), "id-a", {
      listened: 3600,
      saved: 600,
      podcasts: 2,
    });
    addPlayed(record, "2020-01", "gone", { watched: 7200, videos: 1 });
    parent = document.body.createDiv();
    new PlayingTimeView({
      app: new App(),
      time: {
        records: () => Promise.resolve([record]),
        reset,
        isCounting: () => true,
      } as unknown as PlayingTimeService,
      getFeeds: () => [queueFeed("a", [], "Show")],
      goBack,
    }).render(parent);
    await vi.waitFor(() => expect(totals()).toContain("1 h"));
  });

  const totals = () =>
    Array.from(parent.querySelectorAll("dd")).map((el) => el.textContent);
  const press = (name: string) =>
    Array.from(parent.querySelectorAll("button"))
      .find((el) => (el.getAttribute("aria-label") ?? el.textContent) === name)
      ?.click();

  it("shows this week first, and all time on request", () => {
    expect(totals()).toEqual(["1 h", "0 min", "2", "10 min"]);
    press("All time");
    expect(totals()).toEqual(["1 h", "2 h", "3", "10 min"]);
    expect(parent.querySelector('[aria-pressed="true"]')?.textContent).toBe(
      "All time",
    );
  });

  it("names feeds, also one that is gone", () => {
    press("All time");
    expect(
      Array.from(
        parent.querySelectorAll(".rss-dashboard-playing-time-feed"),
      ).map((el) => el.textContent),
    ).toEqual(["Deleted feed", "Show"]);
  });

  it("gives every bar a name and the same numbers in a table", () => {
    press("Year");
    const bars = Array.from(
      parent.querySelectorAll(".rss-dashboard-playing-time-bar"),
    );
    expect(bars).toHaveLength(12);
    expect(bars[new Date().getMonth()]?.getAttribute("aria-label")).toMatch(
      /: 1 h listened, 0 min watched$/,
    );
    expect(parent.querySelectorAll("tbody tr")).toHaveLength(12);
  });

  it("asks before a reset", async () => {
    const answer = vi
      .spyOn(ConfirmActionModal.prototype, "waitForClose")
      .mockResolvedValueOnce(false);
    press("Reset statistics");
    await vi.waitFor(() => expect(answer).toHaveBeenCalled());
    expect(reset).not.toHaveBeenCalled();

    answer.mockResolvedValueOnce(true);
    press("Reset statistics");
    await vi.waitFor(() => expect(totals()[0]).toBe("0 min"));
  });

  it("goes back to the queue", () => {
    press("Back to queue");
    expect(goBack).toHaveBeenCalled();
  });
});
