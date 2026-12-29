import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  PodcastEpisodeTabs,
  type PodcastEpisodeTabsOptions,
} from "../../../src/components/podcast-episode-tabs";
import type { FeedItem } from "../../../src/types/types";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

const CHAPTERS = [
  { start: 0, title: "Intro" },
  { start: 60, title: "Main part" },
];

function mount(
  options: Partial<PodcastEpisodeTabsOptions> = {},
  item: Partial<FeedItem> = {},
) {
  const parent: HTMLDivElement = createDiv();
  document.body.appendChild(parent);
  const all = {
    onSeek: vi.fn(),
    onAddTimestamp: vi.fn(),
    onOpenNote: vi.fn(),
    onShowArrows: vi.fn(),
    areArrowsVisible: () => true,
    selected: null,
    onSelect: vi.fn(),
    ...options,
  };
  const tabs = new PodcastEpisodeTabs(
    parent,
    {
      title: "Episode",
      link: "",
      description: "<p>Starts at 0:30</p>",
      pubDate: "2026-03-01T12:00:00.000Z",
      guid: "g",
      feedTitle: "Show",
      feedUrl: "https://example.com/feed.xml",
      ...item,
    } as FeedItem,
    all,
  );
  const tabNames = () =>
    Array.from(parent.querySelectorAll<HTMLElement>('[role="tab"]'))
      .filter((tab) => !tab.hidden)
      .map((tab) => tab.textContent);
  const tab = (name: string) =>
    Array.from(parent.querySelectorAll<HTMLElement>('[role="tab"]')).find(
      (el) => el.textContent?.startsWith(name),
    )!;
  const openTab = () =>
    parent.querySelector('[role="tab"][aria-selected="true"]')?.textContent;
  const openPanel = () =>
    parent.querySelector<HTMLElement>('[role="tabpanel"]:not([hidden])')!;
  return { parent, tabs, options: all, tabNames, tab, openTab, openPanel };
}

describe("PodcastEpisodeTabs", () => {
  beforeEach(() => {
    installObsidianDomPolyfills();
    document.body.empty();
  });

  it("opens the chapters first and shows how many there are", () => {
    const { tabs, tabNames, openTab } = mount();
    expect(openTab()).toBe("About");
    tabs.setChapters(CHAPTERS, 180);
    expect(tabNames()).toEqual(["Chapters2", "Timestamps", "About"]);
    expect(openTab()).toBe("Chapters2");
  });

  it("jumps to a chapter and marks the one that plays", () => {
    const { tabs, options, openPanel } = mount();
    tabs.setChapters(CHAPTERS, 180);
    const rows = openPanel().querySelectorAll("button");
    expect(Array.from(rows, (row) => row.textContent)).toEqual([
      "0:00Intro1:00",
      "1:00Main part2:00",
    ]);
    rows[1].click();
    expect(options.onSeek).toHaveBeenCalledWith(60);

    tabs.setActiveTime(10);
    expect(rows[0].getAttribute("aria-current")).toBe("true");
    tabs.setActiveTime(61);
    expect(rows[0].hasAttribute("aria-current")).toBe(false);
    expect(rows[1].getAttribute("aria-current")).toBe("true");
  });

  it("lists chapters before the length of the audio is known", () => {
    const { tabs, openPanel } = mount();
    tabs.setChapters(CHAPTERS, null);
    expect(openPanel().textContent).toBe("0:00Intro1:001:00Main part");
  });

  it("keeps Add timestamp as the last row, with the time it would save", () => {
    const { tabs, options, tab, openPanel } = mount();
    tab("Timestamps").click();
    const last = () => openPanel().lastElementChild as HTMLElement;
    expect(last().textContent).toBe("Add timestamp0:00");

    tabs.setTimestamps([{ start: 20, description: "Key point" }]);
    tabs.setActiveTime(75);
    expect(openPanel().querySelector("ol")?.textContent).toBe("0:20Key point");
    expect(last().textContent).toBe("Add timestamp1:15");
    last().click();
    expect(options.onAddTimestamp).toHaveBeenCalledOnce();
  });

  it("offers the arrows switch and the note only when there are timestamps", () => {
    const { parent, tabs, options } = mount();
    const toolbar = parent.querySelector<HTMLElement>(
      ".podcast-timestamp-toolbar",
    )!;
    expect(toolbar.hidden).toBe(true);
    tabs.setTimestamps([{ start: 20, description: "" }]);
    expect(toolbar.hidden).toBe(false);

    toolbar.querySelector("input")?.click();
    expect(options.onShowArrows).toHaveBeenCalledWith(false);
    toolbar.querySelector("button")?.click();
    expect(options.onOpenNote).toHaveBeenCalledOnce();
  });

  it("leaves out tabs without content, and all of them for an empty episode", () => {
    const readOnly = mount({ onAddTimestamp: null });
    expect(readOnly.tabNames()).toEqual(["About"]);

    const empty = mount(
      { onAddTimestamp: null },
      { description: "", pubDate: "" },
    );
    expect(
      empty.parent.querySelector<HTMLElement>(".podcast-episode-tabs")?.hidden,
    ).toBe(true);
  });

  it("keeps the selected tab when chapters arrive and for the next episode", () => {
    const { tabs, options, tab, openTab } = mount();
    tab("About").click();
    tabs.setChapters(CHAPTERS, 180);
    expect(openTab()).toBe("About");
    expect(options.onSelect).toHaveBeenCalledWith("about");

    const next = mount({ selected: "about" });
    next.tabs.setChapters(CHAPTERS, 180);
    expect(next.openTab()).toBe("About");
  });

  it("moves between the visible tabs with the arrow keys", () => {
    const { tab, openTab } = mount();
    const press = (key: string) =>
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true }),
      );
    tab("About").focus();
    press("ArrowRight");
    expect(openTab()).toBe("Timestamps");
    expect(document.activeElement).toBe(tab("Timestamps"));
    press("End");
    expect(openTab()).toBe("About");
  });

  it("links times in the show notes, but not without audio", () => {
    const { parent, options } = mount();
    parent.querySelector<HTMLElement>(".podcast-time-link")?.click();
    expect(options.onSeek).toHaveBeenCalledWith(30);

    const silent = mount({ onSeek: null });
    expect(silent.parent.querySelector(".podcast-time-link")).toBeNull();
  });

  it("folds long show notes until Show more", () => {
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(900);
    const { parent } = mount();
    const body = parent.querySelector<HTMLElement>(
      ".podcast-episode-notes-body",
    )!;
    const more = Array.from(parent.querySelectorAll("button")).find(
      (button) => button.textContent === "Show more",
    )!;
    expect(body.classList.contains("is-folded")).toBe(true);
    more.click();
    expect(body.classList.contains("is-folded")).toBe(false);
    expect(more.textContent).toBe("Show less");
    vi.restoreAllMocks();
  });
});
