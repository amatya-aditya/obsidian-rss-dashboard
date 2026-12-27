import { beforeEach, describe, expect, it, vi } from "vitest";
import * as ObsidianStubs from "../../stubs/obsidian";
import {
  describeQueueRow,
  showQueueRowMenu,
} from "../../../src/components/sidebar-queue-row";
import { DEFAULT_SETTINGS } from "../../../src/types/types";
import type { QueueListItem } from "../../../src/utils/queue-list";
import { formatShortLength } from "../../../src/utils/media-length";
import { queueItem } from "../services/playback-queue-fixtures";

const entry = (guid: string, duration?: string): QueueListItem => ({
  item: { ...queueItem({ guid, feedUrl: "https://a.example" }), duration },
  feed: { title: "Show" },
  kind: "podcast",
});
const display = () => ({ ...DEFAULT_SETTINGS.display });
const titles = () => ObsidianStubs.Menu.lastItems.map(({ title }) => title);
const choose = (title: string) =>
  ObsidianStubs.Menu.lastItems
    .find((item) => item.title === title)
    ?.callback?.(new MouseEvent("click"));

describe("Queue row in the sidebar", () => {
  beforeEach(() => {
    ObsidianStubs.Menu.lastItems = [];
  });

  it("shows the number of items and the time that is left", () => {
    const items = [entry("a", "20:00"), entry("b", "10:15")];
    expect(describeQueueRow(items, display())).toEqual({
      name: "Queue (2)",
      time: "30m15s",
    });
    expect(
      describeQueueRow(items, { ...display(), showQueueTime: false }),
    ).toEqual({ name: "Queue (2)", time: "" });
    expect(
      describeQueueRow(items, { ...display(), showQueueCount: false }),
    ).toEqual({ name: "Queue", time: "30m15s" });
  });

  it("leaves out a time that no item gives, and an empty queue", () => {
    expect(describeQueueRow([entry("a")], display())).toEqual({
      name: "Queue (1)",
      time: "",
    });
    expect(describeQueueRow([], display())).toEqual({
      name: "Queue",
      time: "",
    });
  });

  it("drops the seconds from an hour on", () => {
    expect(formatShortLength(65)).toBe("1m05s");
    expect(formatShortLength(3599.6)).toBe("1h00m");
    expect(formatShortLength(3 * 3600 + 5 * 60 + 40)).toBe("3h05m");
  });

  it("switches what the row shows, and hides the row", () => {
    const settings = display();
    const save = vi.fn();
    const openIn = vi.fn();
    showQueueRowMenu(new MouseEvent("contextmenu"), {
      display: settings,
      openIn,
      save,
    });
    expect(titles()).toEqual(
      expect.arrayContaining([
        "Open queue in new tab",
        "Items in queue",
        "Total queue time",
        "Hide from sidebar",
      ]),
    );

    choose("Open queue in new tab");
    expect(openIn).toHaveBeenCalledWith("tab");
    choose("Total queue time");
    expect(settings.showQueueTime).toBe(false);
    choose("Hide from sidebar");
    expect(settings.showQueueInSidebar).toBe(false);
    expect(save).toHaveBeenCalledTimes(2);
  });
});
