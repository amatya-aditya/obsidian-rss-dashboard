import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "obsidian";
import * as ObsidianStubs from "../../stubs/obsidian";
import { PlaybackQueueService } from "../../../src/services/playback-queue-service";
import { PodcastDownloadService } from "../../../src/services/podcast-download-service";
import {
  DEFAULT_SETTINGS,
  type FeedItem,
  type RssDashboardSettings,
} from "../../../src/types/types";
import {
  QueuePlayback,
  showQueueUndo,
} from "../../../src/views/queue-playback";
import { addToQueue } from "../../../src/services/playback-queue";
import { QueueView } from "../../../src/views/queue-view";
import { queueFeed, queueItem } from "../services/playback-queue-fixtures";

const FEED = "https://show.example/feed";

function setup(options: { isMobile?: boolean; readOnly?: boolean } = {}) {
  const items = ["a", "b", "c"].map((guid) =>
    queueItem({ guid, feedUrl: FEED }),
  );
  const settings = {
    ...DEFAULT_SETTINGS,
    feeds: [queueFeed(FEED, items)],
    playbackQueue: undefined,
  } as RssDashboardSettings;
  let readOnly = false;
  const queue = new PlaybackQueueService({
    getSettings: () => settings,
    saveSettings: () => Promise.resolve(),
    setRead: (item, read) => {
      item.read = read;
    },
    setPosition: () => {},
    isReadOnly: () => readOnly,
  });
  for (const item of items) queue.add(item, "end");
  readOnly = options.readOnly ?? false;
  const play = vi.fn();
  const app = new App();
  const downloads = new PodcastDownloadService(app);
  const view = new QueueView({
    app,
    queue,
    getSettings: () => settings,
    play,
    toggleSidebar: vi.fn(),
    openSettings: vi.fn(),
    turnOnStatistics: () => Promise.resolve(),
    downloads,
    isMobile: options.isMobile ?? false,
  });
  const parent = document.body.createDiv();
  view.render(parent);
  const [a, b, c] = items as [FeedItem, FeedItem, FeedItem];
  return { a, b, c, queue, play, view, parent, settings, downloads };
}

type Setup = ReturnType<typeof setup>;

const titles = ({ parent }: Setup) =>
  Array.from(parent.querySelectorAll(".rss-dashboard-queue-title")).map(
    (el) => el.textContent,
  );
const order = ({ queue }: Setup) => queue.items().map(({ item }) => item.guid);
const rows = ({ parent }: Setup) =>
  Array.from(parent.querySelectorAll<HTMLElement>(".rss-dashboard-queue-row"));
const button = (root: ParentNode, name: string) => {
  const found = Array.from(root.querySelectorAll("button")).find(
    (el) => (el.getAttribute("aria-label") ?? el.textContent) === name,
  );
  if (!found) throw new Error(`No button ${name}`);
  return found;
};
const choose = (title: string) => {
  const item = ObsidianStubs.Menu.lastItems.find((one) => one.title === title);
  if (!item) throw new Error(`No menu item ${title}`);
  (item as unknown as { callback: () => void }).callback();
};
let undoButton: HTMLElement | null = null;
const undo = () => {
  if (!undoButton) throw new Error("No Undo was offered");
  undoButton.click();
};
const pointer = (el: Element, type: string, x: number, y: number) =>
  el.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId: 1,
      isPrimary: true,
      pointerType: "touch",
      clientX: x,
      clientY: y,
    }),
  );

const addGone = ({ settings, queue }: Setup) => {
  settings.playbackQueue = addToQueue(
    settings.playbackQueue,
    [
      { feedId: "gone", guid: "x" },
      { feedId: "gone", guid: "y" },
    ],
    "end",
  );
  queue.notify();
};
const summary = ({ parent }: Setup) =>
  parent.querySelector(".rss-dashboard-queue-summary")?.textContent;

describe("QueueView", () => {
  beforeEach(() => {
    undoButton = null;
    const setMessage = ObsidianStubs.Notice.prototype.setMessage;
    vi.spyOn(ObsidianStubs.Notice.prototype, "setMessage").mockImplementation(
      function (this: ObsidianStubs.Notice, message) {
        if (message instanceof DocumentFragment) {
          undoButton = message.querySelector("button");
        }
        return setMessage.call(this, message);
      },
    );
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.empty();
  });

  it("shows the queue in order with its length", () => {
    const s = setup();
    expect(titles(s)).toEqual(["Episode a", "Episode b", "Episode c"]);
    expect(
      s.parent.querySelector(".rss-dashboard-queue-summary")?.textContent,
    ).toBe("3 items · 30 min left");
  });

  it("removes only the unavailable items, with Undo (#2398)", () => {
    const s = setup();
    addGone(s);
    expect(summary(s)).toBe("3 items · 30 min left · 2 unavailableRemove");

    button(s.parent, "Remove 2 unavailable items").click();
    expect(summary(s)).toBe("3 items · 30 min left");
    expect(order(s)).toEqual(["a", "b", "c"]);
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Filter");

    undo();
    expect(summary(s)).toContain("2 unavailable");
  });

  it("only counts the unavailable items while storage is read-only", () => {
    const s = setup({ readOnly: true });
    addGone(s);
    expect(summary(s)).toBe("3 items · 30 min left · 2 unavailable");
  });

  it("plays the chosen row", () => {
    const s = setup();
    rows(s)[1]
      ?.querySelector<HTMLElement>(".rss-dashboard-queue-row-main")
      ?.click();
    expect(s.play).toHaveBeenCalledWith(s.b);
  });

  it("removes a row, keeps the focus in the list and offers Undo", () => {
    const s = setup();
    const remove = button(s.parent, "Remove Episode b");
    remove.focus();
    remove.click();
    expect(order(s)).toEqual(["a", "c"]);
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "Remove Episode c",
    );
    undo();
    expect(order(s)).toEqual(["a", "b", "c"]);
  });

  it("moves a row with the arrow keys and keeps its handle focused", () => {
    const s = setup();
    const name = "Move Episode a. Use the up and down arrow keys.";
    const press = (key: string) => {
      const handle = button(s.parent, name);
      handle.focus();
      handle.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true }),
      );
    };
    press("ArrowDown");
    expect(order(s)).toEqual(["b", "a", "c"]);
    expect(document.activeElement?.getAttribute("aria-label")).toBe(name);
    press("ArrowDown");
    press("ArrowDown");
    expect(order(s)).toEqual(["b", "c", "a"]);
  });

  /** jsdom has no layout: each row is 50 pixels high, in document order. */
  const layOut = (s: Setup) => {
    for (const row of rows(s)) {
      row.getBoundingClientRect = () => {
        const top = rows(s).indexOf(row) * 50;
        return { top, height: 50, bottom: top + 50 } as DOMRect;
      };
    }
  };

  it("moves a row by dragging its handle", () => {
    const s = setup();
    layOut(s);
    const handle = button(
      s.parent,
      "Move Episode a. Use the up and down arrow keys.",
    );
    pointer(handle, "pointerdown", 5, 25);
    pointer(handle, "pointermove", 5, 130);
    expect(order(s)).toEqual(["a", "b", "c"]);
    pointer(handle, "pointerup", 5, 130);
    expect(order(s)).toEqual(["b", "c", "a"]);
    undo();
    expect(order(s)).toEqual(["a", "b", "c"]);
  });

  it("waits with a change from elsewhere until the drag ends", () => {
    const s = setup();
    layOut(s);
    const handle = button(
      s.parent,
      "Move Episode a. Use the up and down arrow keys.",
    );
    pointer(handle, "pointerdown", 5, 25);
    s.queue.remove([s.c]);
    expect(rows(s)).toHaveLength(3);
    pointer(handle, "pointercancel", 5, 25);
    expect(titles(s)).toEqual(["Episode a", "Episode b"]);
  });

  it("searches without changing the queue and turns moving off", () => {
    const s = setup();
    const input = s.parent.querySelector("input");
    if (!input) throw new Error("No search field");
    input.value = "episode b";
    input.dispatchEvent(new Event("input"));
    expect(titles(s)).toEqual(["Episode b"]);
    expect(s.parent.querySelector(".rss-dashboard-queue-handle")).toBeNull();
    expect(
      s.parent.querySelector(".rss-dashboard-queue-note")?.textContent,
    ).toContain("Showing 1 of 3.");
    expect(order(s)).toEqual(["a", "b", "c"]);
    button(s.parent, "Clear").click();
    expect(rows(s)).toHaveLength(3);
    expect(input.value).toBe("");
  });

  it("filters from the menu, and the same choice takes it off", () => {
    const s = setup();
    button(s.parent, "Filter").click();
    choose("Videos");
    expect(rows(s)).toHaveLength(0);
    button(s.parent, "Filter").click();
    choose("Videos");
    expect(rows(s)).toHaveLength(3);
  });

  it("sorts once and puts the old order back on Undo", () => {
    const s = setup();
    s.a.title = "Zebra";
    button(s.parent, "Sort").click();
    choose("Title");
    expect(order(s)).toEqual(["b", "c", "a"]);
    undo();
    expect(order(s)).toEqual(["a", "b", "c"]);
  });

  it("clears the queue and offers Undo", () => {
    const s = setup();
    button(s.parent, "Queue options").click();
    choose("Clear queue");
    expect(order(s)).toEqual([]);
    expect(s.parent.textContent).toContain("The queue is empty.");
    undo();
    expect(order(s)).toEqual(["a", "b", "c"]);
  });

  describe("selecting items", () => {
    const pick = (s: Setup, index: number, shiftKey = false) =>
      rows(s)
        .at(index)
        ?.querySelector(".rss-dashboard-queue-title")
        ?.dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey }));
    const selected = (s: Setup) =>
      rows(s).map((row) => row.querySelector("input")!.checked);

    it("removes a range that Shift selects, and puts it back on Undo", () => {
      const s = setup();
      button(s.parent, "Select items").click();
      expect(button(s.parent, "Remove").disabled).toBe(true);
      pick(s, 2);
      pick(s, 1, true);
      expect(selected(s)).toEqual([false, true, true]);
      expect(s.play).not.toHaveBeenCalled();
      expect(s.parent.textContent).toContain("2 selected");

      button(s.parent, "Remove").click();
      expect(order(s)).toEqual(["a"]);
      expect(rows(s)[0].querySelector("input")).toBeNull();
      undo();
      expect(order(s)).toEqual(["a", "b", "c"]);
    });

    it("toggles one item from its checkbox", () => {
      const s = setup();
      button(s.parent, "Select items").click();
      const checkbox = rows(s)[0].querySelector("input")!;
      checkbox.click();
      expect(selected(s)).toEqual([true, false, false]);
      checkbox.click();
      expect(selected(s)).toEqual([false, false, false]);
    });

    it("selects all that the search shows, and nothing hidden", () => {
      const s = setup();
      button(s.parent, "Select items").click();
      pick(s, 0);
      const search = s.parent.querySelector<HTMLInputElement>(
        ".rss-dashboard-queue-search",
      )!;
      search.value = "Episode b";
      search.dispatchEvent(new Event("input"));
      expect(s.parent.textContent).toContain("0 selected");
      button(s.parent, "Select all").click();
      button(s.parent, "Remove").click();
      expect(order(s)).toEqual(["a", "c"]);
    });

    it("leaves with Escape and forgets what was selected", () => {
      const s = setup();
      button(s.parent, "Select items").click();
      button(s.parent, "Select all").click();
      expect(selected(s)).toEqual([true, true, true]);
      rows(s)[0].dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
      expect(rows(s)[0].querySelector("input")).toBeNull();
      button(s.parent, "Select items").click();
      expect(selected(s)).toEqual([false, false, false]);
    });
  });

  it("locks the order, also for the next time", () => {
    const s = setup();
    button(s.parent, "Lock the order").click();
    expect(s.parent.querySelector(".rss-dashboard-queue-handle")).toBeNull();
    expect(
      button(s.parent, "Lock the order").getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("removes a row with a swipe left on a phone, and not to the right", () => {
    const s = setup({ isMobile: true });
    const swipe = (dx: number) => {
      const row = rows(s)[0];
      if (!row) throw new Error("No row");
      pointer(row, "pointerdown", 200, 10);
      pointer(row, "pointermove", 200 + dx / 2, 10);
      pointer(row, "pointermove", 200 + dx, 10);
      pointer(row, "pointerup", 200 + dx, 10);
      vi.advanceTimersByTime(300);
    };
    swipe(120);
    expect(order(s)).toEqual(["a", "b", "c"]);
    swipe(-120);
    expect(order(s)).toEqual(["b", "c"]);
  });

  it("only plays while storage is read-only", () => {
    const s = setup({ readOnly: true });
    expect(s.parent.querySelector(".rss-dashboard-queue-handle")).toBeNull();
    button(s.parent, "More actions for Episode a").click();
    expect(ObsidianStubs.Menu.lastItems.map((item) => item.title)).toEqual([
      "Play now",
    ]);
  });
});

describe("QueuePlayback", () => {
  afterEach(() => document.body.empty());

  function playing(startsNext = true) {
    const s = setup();
    const play = vi.fn();
    const playback = new QueuePlayback(s.queue, {
      play,
      openQueue: vi.fn(),
      startsNext: () => startsNext,
    });
    const parent = document.body.createDiv();
    playback.render(parent, s.a);
    return { ...s, play, playback, parent };
  }

  it("goes on with the next item and marks the finished one as read", () => {
    const s = playing();
    expect(s.playback.handleEnded(s.a)).toBe(true);
    expect(s.a.read).toBe(true);
    expect(s.play).toHaveBeenCalledWith(s.b);
    expect(s.queue.takeStartRequest(s.b)).toBe(true);
  });

  it("tells podcasts and videos apart, and follows the podcast theme", () => {
    const s = playing();
    Object.assign(s.b, { mediaType: "video", videoId: "aaaaaaaaaaa" });
    const box = () => s.parent.querySelector(".rss-dashboard-up-next")!;
    expect(box().hasAttribute("data-podcast-theme")).toBe(false);

    s.playback.render(s.parent, s.a, undefined, "nord");
    expect(box().getAttribute("data-podcast-theme")).toBe("nord");
    const icons = box().querySelectorAll("li .rss-dashboard-up-next-icon");
    expect([...icons].map((icon) => icon.className.split(" ")[1])).toEqual([
      "is-video",
      "is-podcast",
    ]);
  });

  it("shows what plays above what follows, with the time that is left", () => {
    const s = playing();
    s.a.duration = "60:00";
    s.playback.render(s.parent, s.a);
    const row = () => s.parent.querySelector(".rss-dashboard-now-playing");
    const length = () =>
      row()?.querySelector(".rss-dashboard-up-next-length")?.textContent;
    const headings = Array.from(s.parent.querySelectorAll("h4"));
    expect(headings.map((el) => el.textContent)).toEqual([
      "Now playing",
      "Up next",
    ]);
    expect(row()?.textContent).toContain(s.a.title);
    expect(length()).toBe("1 h");

    s.playback.notePlaying(s.a, 1200, 1);
    expect(length()).toBe("40 min left");

    // Another change to the queue draws the row again, at the same place.
    s.queue.remove([s.c]);
    expect(length()).toBe("40 min left");

    s.queue.remove([s.b]);
    expect(row()).toBeNull();
  });

  it("shows on the queue page what a player holds, and plays or pauses it", () => {
    const s = playing();
    s.a.duration = "60:00";
    const page = document.body.createDiv();
    s.view.render(page);
    const section = () =>
      page.querySelector<HTMLElement>(".rss-dashboard-queue-now-playing")!;
    const toggle = vi.fn();
    s.playback.render(s.parent, s.a, toggle);
    expect(section().hidden).toBe(false);
    expect(section().textContent).toContain(s.a.title);

    const control = button(section(), "Play");
    control.click();
    expect(toggle).toHaveBeenCalledOnce();
    s.playback.notePlaying(s.a, 1200, 1);
    expect(section().textContent).toContain("40 min left");
    // The same button, so that it keeps the focus.
    expect(button(section(), "Pause")).toBe(control);
    s.playback.notePaused();
    expect(button(section(), "Play")).toBe(control);
    expect(section().textContent).toContain("40 min left");

    s.playback.clear();
    expect(section().hidden).toBe(true);
  });

  it("has no play button on the queue page for a player without controls", () => {
    const s = playing();
    const section = s.view["rootEl"]!.querySelector(
      ".rss-dashboard-queue-now-playing",
    )!;
    expect(section.textContent).toContain(s.a.title);
    expect(section.querySelector('[aria-label="Play"]')).toBeNull();
  });

  it("goes to the player when the item in Now playing is selected", () => {
    const s = playing();
    const show = vi.fn();
    s.queue.nowPlaying.open({}, s.b, undefined, show);
    s.view["rootEl"]!.querySelector<HTMLButtonElement>(
      ".rss-dashboard-queue-now-playing-text",
    )!.click();
    expect(show).toHaveBeenCalledOnce();
  });

  it("stops after the last item", () => {
    const s = playing();
    s.queue.remove([s.b, s.c]);
    expect(s.playback.handleEnded(s.a)).toBe(true);
    expect(s.play).not.toHaveBeenCalled();
  });

  it("does not start the next item when that is off or a timer stops playback", () => {
    const off = playing(false);
    off.playback.handleEnded(off.a);
    expect(off.play).not.toHaveBeenCalled();
    const timer = playing();
    timer.playback.handleEnded(timer.a, false);
    expect(timer.play).not.toHaveBeenCalled();
    expect(timer.a.read).toBe(true);
  });

  it("leaves the end of playback to the player when the queue is empty", () => {
    const s = playing();
    s.queue.clear();
    expect(s.playback.handleEnded(s.a)).toBe(false);
    expect(s.a.read).toBe(false);
  });

  it("steps through the queue in its order without taking anything out", () => {
    const s = playing();
    expect(button(s.parent, "Previous in the queue").disabled).toBe(true);
    button(s.parent, "Next in the queue: Episode b").click();
    expect(s.play).toHaveBeenLastCalledWith(s.b);

    s.playback.render(s.parent, s.b);
    button(s.parent, "Next in the queue: Episode c").click();
    expect(s.play).toHaveBeenLastCalledWith(s.c);
    button(s.parent, "Previous in the queue: Episode a").click();
    expect(s.play).toHaveBeenLastCalledWith(s.a);

    s.playback.render(s.parent, s.c);
    expect(button(s.parent, "Next in the queue").disabled).toBe(true);
    expect(order({ ...s, view: undefined as never })).toEqual(["a", "b", "c"]);
  });

  it("steps from an item outside the queue to the one that plays next", () => {
    const s = playing();
    s.queue.remove([s.a]);
    expect(s.parent.querySelector('[aria-label^="Previous"]')).toBeNull();
    button(s.parent, "Next in the queue: Episode b").click();
    expect(s.play).toHaveBeenCalledWith(s.b);
  });

  it("offers the way to the queue beside Undo only where it is out of sight", () => {
    let shown = createDiv();
    const setMessage = vi
      .spyOn(ObsidianStubs.Notice.prototype, "setMessage")
      .mockImplementation(function (this: ObsidianStubs.Notice, message) {
        shown = createDiv();
        shown.append(message);
        return this;
      });
    const s = setup();
    showQueueUndo("Moved", s.queue.add(s.a, "end"));
    expect(shown.querySelectorAll("button")).toHaveLength(1);

    const openQueue = vi.fn();
    showQueueUndo("Added to the queue", s.queue.add(s.b, "end"), openQueue);
    button(shown, "Show queue").click();
    expect(openQueue).toHaveBeenCalledOnce();
    setMessage.mockRestore();
  });

  it("names the feed under every waiting item", () => {
    const s = playing();
    const feeds = Array.from(
      s.parent.querySelectorAll("li .rss-dashboard-up-next-feed"),
    ).map((el) => el.textContent);
    const title = s.settings.feeds[0]?.title;
    expect(title).toBeTruthy();
    expect(feeds).toEqual([title, title]);
  });

  it("puts a queue button on an item in the player's list and keeps it right", () => {
    const s = playing();
    s.queue.remove([s.c]);
    const row = s.parent.createDiv();
    s.playback.attachListItem(row, row, s.c, vi.fn());

    button(row, "Add Episode c to the queue").click();
    expect(s.queue.isQueued(s.c)).toBe(true);
    button(row, "Remove Episode c from the queue").click();
    expect(s.queue.isQueued(s.c)).toBe(false);

    s.queue.add(s.c, "next");
    expect(button(row, "Remove Episode c from the queue")).toBeTruthy();
  });

  it("adds the whole list with one button, which then says so", () => {
    const s = playing();
    s.queue.remove([s.b, s.c]);
    const header = s.parent.createDiv();
    s.playback.attachAddAll(header, [s.c, s.a, s.b]);
    const addAll = header.querySelector("button")!;
    expect(addAll.textContent).toBe("Add all");

    addAll.click();
    expect(order({ ...s, view: undefined as never })).toEqual(["a", "c", "b"]);
    expect(addAll.textContent).toBe("All added");
    expect(addAll.disabled).toBe(true);

    s.queue.remove([s.b]);
    expect(addAll.textContent).toBe("Add all");
    expect(addAll.disabled).toBe(false);
  });

  it("does not say that all is added while a finished one is left out", () => {
    const s = playing();
    s.queue.remove([s.b, s.c]);
    s.b.playbackProgress = { position: 100, duration: 100, lastUpdated: 1 };
    const header = s.parent.createDiv();
    s.playback.attachAddAll(header, [s.c, s.a, s.b]);
    const addAll = header.querySelector("button")!;

    addAll.click();
    expect(s.queue.isQueued(s.b)).toBe(false);
    expect(addAll.textContent).toBe("Add 1 finished");
    addAll.click();
    expect(s.queue.isQueued(s.b)).toBe(true);
    expect(addAll.textContent).toBe("All added");
  });

  it("downloads one podcast from its menu, and shows that in the row", () => {
    const queue = setup();
    const download = vi
      .spyOn(queue.downloads, "downloadEpisode")
      .mockResolvedValue(null);
    vi.spyOn(queue.downloads, "getDownloadProgress").mockImplementation(
      (item) =>
        download.mock.calls.some(([one]) => one === item)
          ? { bytesWritten: 0, totalBytes: null }
          : null,
    );
    const [row] = rows(queue);
    row?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }));
    choose("Download podcast audio");
    expect(download).toHaveBeenCalledWith(queue.a);
    (
      queue.view as unknown as { onDownloadChange(item: FeedItem): void }
    ).onDownloadChange(queue.a);
    expect(rows(queue)[0]?.textContent).toContain("Downloading");
  });

  it("downloads all podcasts and leaves the videos out", () => {
    const queue = setup();
    queue.b.mediaType = "video";
    queue.b.videoId = "video";
    const all = vi.spyOn(queue.downloads, "downloadAll").mockResolvedValue(2);
    button(queue.parent, "Queue options").click();
    choose("Download all podcasts");
    expect(all).toHaveBeenCalledWith([queue.a, queue.c]);
  });

  it("opens the menu on a long press without also opening the item", () => {
    vi.useFakeTimers();
    const s = setup();
    const showItemMenu = vi.fn();
    const playback = new QueuePlayback(s.queue, {
      play: vi.fn(),
      openQueue: vi.fn(),
      startsNext: () => true,
      showItemMenu,
    });
    const row = document.body.createDiv();
    const open = vi.fn();
    playback.attachListItem(row, row, s.a, open);
    row.addEventListener("click", open);

    row.dispatchEvent(
      new PointerEvent("pointerdown", { pointerType: "touch", bubbles: true }),
    );
    vi.advanceTimersByTime(500);
    row.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    expect(showItemMenu).toHaveBeenCalledOnce();
    expect(open).not.toHaveBeenCalled();

    row.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 }));
    expect(open).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });

  it("lists what comes next and follows changes to the queue", () => {
    const s = playing();
    const upNext = () =>
      Array.from(
        s.parent.querySelectorAll("li .rss-dashboard-up-next-title"),
      ).map((el) => el.textContent);
    expect(upNext()).toEqual(["Episode b", "Episode c"]);
    s.queue.reorder([s.a, s.c, s.b]);
    expect(upNext()).toEqual(["Episode c", "Episode b"]);
    s.playback.destroy();
    s.queue.clear();
    expect(s.parent.childElementCount).toBe(0);
  });
});
