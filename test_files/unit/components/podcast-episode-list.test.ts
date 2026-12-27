import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FeedItem } from "../../../src/types/types";
import { PodcastEpisodeList } from "../../../src/components/podcast-episode-list";
import { Menu } from "../../stubs/obsidian";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

function episode(index: number): FeedItem {
  return {
    title: `Episode ${index}`,
    link: `https://example.com/${index}`,
    description: "",
    pubDate: `2026-01-${String(index).padStart(2, "0")}T00:00:00.000Z`,
    guid: `episode-${index}`,
    read: false,
    starred: false,
    tags: [],
    feedTitle: "AI Data",
    feedUrl: "https://example.com/feed.xml",
    coverImage: "",
    mediaType: "podcast",
  };
}

/** Opens the list's own menu and returns its items by title. */
function openListMenu(container: HTMLElement) {
  container
    .querySelector<HTMLButtonElement>('button[aria-label="Episode list menu"]')!
    .click();
  return new Map(Menu.lastItems.map((item) => [item.title, item]));
}

function rowOf(container: HTMLElement, guid: string): HTMLElement {
  return container.querySelector<HTMLElement>(
    `.episode-list-row-container[data-episode-guid="${guid}"]`,
  )!;
}

describe("PodcastEpisodeList", () => {
  beforeEach(() => {
    installObsidianDomPolyfills();
    document.body.empty();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders a bounded episode list and loads another batch on request", async () => {
    const container = document.body.createDiv();
    new PodcastEpisodeList(container, {
      episodes: Array.from({ length: 45 }, (_, index) => episode(index + 1)),
      activeEpisodeGuid: "episode-1",
      theme: "obsidian",
      sortOrder: "recent",
      onEpisodeSelected: vi.fn(),
      onSortRequested: vi.fn(),
    }).render();

    expect(container.querySelector(".episode-list-title")?.textContent).toBe(
      "More episodes 45",
    );
    expect(container.querySelectorAll(".episode-list-row")).toHaveLength(20);
    const initialStatus = container.querySelector<HTMLElement>(
      ".episode-list-range",
    );
    expect(initialStatus?.getAttribute("role")).toBe("status");
    expect(initialStatus?.textContent).toBe("");
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    expect(initialStatus?.textContent).toBe("Showing 20 of 45");

    (
      container.querySelector(".episode-list-load-more") as HTMLButtonElement
    ).click();

    expect(container.querySelectorAll(".episode-list-row")).toHaveLength(40);
    const updatedStatus = container.querySelector<HTMLElement>(
      ".episode-list-range",
    );
    expect(updatedStatus).not.toBe(initialStatus);
    expect(updatedStatus?.textContent).toBe("");
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    expect(container.querySelector(".episode-list-range")?.textContent).toBe(
      "Showing 40 of 45",
    );
    expect(initialStatus?.isConnected).toBe(false);
  });

  it("renders episode tags using the authoritative registry appearance", () => {
    const first = {
      ...episode(1),
      tags: [{ name: "Topic", color: "#stale", textColor: "#stale" }],
    };
    const container = document.body.createDiv();
    new PodcastEpisodeList(container, {
      episodes: [first, episode(2)],
      theme: "obsidian",
      sortOrder: "recent",
      tagAppearanceSettings: {
        availableTags: [
          { name: "Topic", color: "#234567", textColor: "#765432" },
        ],
      },
      onEpisodeSelected: vi.fn(),
      onSortRequested: vi.fn(),
    }).render();

    const tag = container.querySelector<HTMLElement>(".episode-list-row-tag");
    expect(tag?.style.getPropertyValue("--tag-color")).toBe("#234567");
    expect(tag?.style.getPropertyValue("--tag-text-color")).toBe("#765432");
  });

  it("leaves out a tag that every episode has", () => {
    const tag = (name: string) => ({ name, color: "#234567" });
    const container = document.body.createDiv();
    new PodcastEpisodeList(container, {
      episodes: [
        { ...episode(1), tags: [tag("Podcast"), tag("Topic")] },
        { ...episode(2), tags: [tag("Podcast")] },
      ],
      theme: "obsidian",
      sortOrder: "recent",
      onEpisodeSelected: vi.fn(),
      onSortRequested: vi.fn(),
    }).render();

    expect(
      Array.from(container.querySelectorAll(".episode-list-row-tag")).map(
        (el) => el.textContent,
      ),
    ).toEqual(["Topic"]);
  });

  it("omits the date row rather than showing 'Invalid Date' for an undated episode, and shows first-seen when the fallback is on", () => {
    const undated: FeedItem = { ...episode(1), pubDate: "" };
    const other = episode(2);

    const containerOff = document.body.createDiv();
    new PodcastEpisodeList(containerOff, {
      episodes: [undated, other],
      theme: "obsidian",
      sortOrder: "recent",
      onEpisodeSelected: vi.fn(),
      onSortRequested: vi.fn(),
    }).render();
    const rowOff = containerOff.querySelectorAll(".episode-list-row")[0];
    expect(rowOff?.querySelector(".episode-list-row-date")).toBeNull();

    const firstSeenMs = Date.parse("2026-01-01T00:00:00Z");
    const containerOn = document.body.createDiv();
    new PodcastEpisodeList(containerOn, {
      episodes: [{ ...undated, firstSeenMs }, other],
      theme: "obsidian",
      sortOrder: "recent",
      useFirstSeenDateFallback: true,
      onEpisodeSelected: vi.fn(),
      onSortRequested: vi.fn(),
    }).render();
    const rowOn = containerOn.querySelectorAll(".episode-list-row")[0];
    const dateEl = rowOn?.querySelector(".episode-list-row-date");
    expect(dateEl?.textContent).not.toMatch(/Invalid date/i);
    expect(dateEl?.textContent).toBe(
      new Date(firstSeenMs).toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year:
          new Date(firstSeenMs).getFullYear() === new Date().getFullYear()
            ? undefined
            : "numeric",
      }),
    );
  });

  // The row clamps its title to two lines, so a long title is the one part of a
  // row that can be clipped. The title element keeps the whole text as its
  // accessible name and hover tooltip, which the phone-width rows need most
  // (#1758).
  it("carries the whole episode title on the title element the row clamps", () => {
    const longTitle =
      "A long episode title that a two-line clamp cannot fit on a phone";
    const container = document.body.createDiv();
    new PodcastEpisodeList(container, {
      episodes: [{ ...episode(1), title: longTitle }, episode(2)],
      activeEpisodeGuid: "episode-1",
      theme: "obsidian",
      sortOrder: "recent",
      onEpisodeSelected: vi.fn(),
      onSortRequested: vi.fn(),
    }).render();

    const title = container.querySelector(".episode-list-row-title");
    expect(title?.textContent).toBe(longTitle);
    expect(title?.getAttribute("aria-label")).toBe(longTitle);
    // Obsidian draws its tooltip from aria-label; a title attribute would add a
    // second, browser-drawn popup beside it.
    expect(title?.hasAttribute("title")).toBe(false);
  });

  it("restores the active episode's batch without selecting it", () => {
    const container = document.body.createDiv();
    const onEpisodeSelected = vi.fn();
    new PodcastEpisodeList(container, {
      episodes: Array.from({ length: 45 }, (_, index) => episode(index + 1)),
      activeEpisodeGuid: "episode-36",
      theme: "obsidian",
      sortOrder: "recent",
      onEpisodeSelected,
      onSortRequested: vi.fn(),
    }).render();

    const scrollIntoView = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
    openListMenu(container).get("Go to current episode")?.trigger();

    expect(container.querySelectorAll(".episode-list-row")).toHaveLength(40);
    expect(
      container
        .querySelector(".episode-list-row.active")
        ?.getAttribute("data-episode-guid"),
    ).toBe("episode-36");
    expect(scrollIntoView.mock.contexts).toEqual([
      rowOf(container, "episode-36"),
    ]);
    expect(onEpisodeSelected).not.toHaveBeenCalled();
  });

  it("offers the order, Hide played and Autoplay in one menu", () => {
    const container = document.body.createDiv();
    const onAutoplayChanged = vi.fn();
    const onSortRequested = vi.fn();
    new PodcastEpisodeList(container, {
      episodes: [episode(1), episode(2)],
      activeEpisodeGuid: "episode-1",
      theme: "obsidian",
      sortOrder: "recent",
      onEpisodeSelected: vi.fn(),
      onSortRequested,
      onAutoplayChanged,
    }).render();

    const menu = openListMenu(container);
    expect([...menu].map(([title, { checked }]) => [title, checked])).toEqual([
      ["Newest first", true],
      ["Oldest first", false],
      ["Hide played", false],
      ["Autoplay next episode", false],
      ["Go to current episode", null],
    ]);
    menu.get("Oldest first")?.trigger();
    expect(onSortRequested).toHaveBeenCalledWith("oldest");

    menu.get("Autoplay next episode")?.trigger();
    expect(onAutoplayChanged).toHaveBeenLastCalledWith(true);
    const reopened = openListMenu(container).get("Autoplay next episode");
    expect(reopened?.checked).toBe(true);
    reopened?.trigger();
    expect(onAutoplayChanged).toHaveBeenLastCalledWith(false);
  });

  it("marks what is playing, started or played, and hides the played ones", () => {
    const container = document.body.createDiv();
    const onHidesPlayedChanged = vi.fn();
    const played = { position: 600, duration: 600 };
    new PodcastEpisodeList(container, {
      episodes: [1, 2, 3, 4].map((index) => ({
        ...episode(index),
        duration: "10:00",
      })),
      activeEpisodeGuid: "episode-1",
      theme: "obsidian",
      sortOrder: "recent",
      progressData: new Map([
        ["episode-1", played],
        ["episode-2", played],
        ["episode-3", { position: 150, duration: 600 }],
      ]),
      onEpisodeSelected: vi.fn(),
      onSortRequested: vi.fn(),
      onHidesPlayedChanged,
    }).render();

    const text = (index: number) =>
      rowOf(container, `episode-${index}`).textContent;
    expect(text(1)).toContain("Playing");
    expect(text(2)).toContain("Played");
    expect(text(3)).toContain("8 min left");
    expect(text(4)).toContain("10 min");
    expect(
      Array.from(
        container.querySelectorAll<HTMLElement>(".episode-list-row-progress"),
      ).map((bar) => bar.style.getPropertyValue("--progress-width")),
    ).toEqual(["25%"]);

    openListMenu(container).get("Hide played")?.trigger();
    expect(onHidesPlayedChanged).toHaveBeenCalledWith(true);
    // The current episode stays, also when it is played to the end.
    expect(
      Array.from(container.querySelectorAll(".episode-list-row")).map((row) =>
        row.getAttribute("data-episode-guid"),
      ),
    ).toEqual(["episode-1", "episode-3", "episode-4"]);
    expect(container.querySelector(".episode-list-count")?.textContent).toBe(
      "3",
    );
  });

  it("shows a downloaded episode, and keeps only Undo as a button in the row", async () => {
    const container = document.body.createDiv();
    const episodes = [
      { ...episode(1), audioUrl: "https://example.com/1.mp3" },
      { ...episode(2), audioUrl: "https://example.com/2.mp3" },
    ];
    const onEpisodeSelected = vi.fn();
    const onUndoDeleteRequested = vi.fn();
    new PodcastEpisodeList(container, {
      episodes,
      theme: "obsidian",
      sortOrder: "recent",
      onEpisodeSelected,
      onSortRequested: vi.fn(),
      getAudioDownloadState: () => "not-downloaded",
      onUndoDeleteRequested,
    }).render();

    const firstRow = rowOf(container, "episode-1");
    expect(firstRow.querySelector(".episode-list-audio-action")).toBeNull();
    expect(firstRow.querySelector('[aria-label="Downloaded"]')).toBeNull();

    const downloadedContainer = document.body.createDiv();
    new PodcastEpisodeList(downloadedContainer, {
      episodes,
      activeEpisodeGuid: "episode-2",
      theme: "obsidian",
      sortOrder: "recent",
      onEpisodeSelected,
      onSortRequested: vi.fn(),
      getAudioDownloadState: (item) =>
        item.guid === "episode-1" ? "deletion-pending" : "available",
      onUndoDeleteRequested,
    }).render();

    const downloadedRow = downloadedContainer.querySelector(
      '.episode-list-row[data-episode-guid="episode-2"]',
    )?.parentElement;
    expect(
      downloadedRow?.querySelector(".episode-list-audio-status"),
    ).toBeNull();
    expect(
      downloadedRow
        ?.querySelector(".episode-list-row")
        ?.getAttribute("aria-description"),
    ).toBeNull();
    const downloadedSelection =
      downloadedRow?.querySelector<HTMLButtonElement>(".episode-list-row");
    expect(downloadedSelection?.getAttribute("aria-current")).toBe("true");
    expect(downloadedRow?.classList.contains("active")).toBe(true);
    expect(
      downloadedRow?.querySelector('[role="img"][aria-label="Downloaded"]'),
    ).not.toBeNull();
    expect(
      downloadedRow?.querySelector(".episode-list-audio-action"),
    ).toBeNull();

    downloadedSelection?.focus();
    let caveat = document.body.querySelector<HTMLElement>(
      ".rss-podcast-download-caveat",
    );
    expect(caveat?.textContent).toBe(
      "Downloaded audio is stored on this device and may not sync to other devices.",
    );
    expect(downloadedSelection?.getAttribute("aria-describedby")).toBe(
      caveat?.id,
    );
    downloadedSelection?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(caveat?.isConnected).toBe(false);
    downloadedSelection?.blur();
    const queuedRow = downloadedContainer.querySelector(
      '.episode-list-row[data-episode-guid="episode-1"]',
    )?.parentElement;
    expect(queuedRow?.querySelector(".episode-list-audio-status")).toBeNull();
    queuedRow
      ?.querySelector<HTMLButtonElement>(".episode-list-audio-action")
      ?.click();
    expect(onUndoDeleteRequested).toHaveBeenCalledWith(episodes[0]);
    expect(onEpisodeSelected).not.toHaveBeenCalled();
    downloadedSelection?.click();
    expect(onEpisodeSelected).toHaveBeenCalledWith(episodes[1]);
    downloadedSelection?.focus();
    caveat = document.body.querySelector<HTMLElement>(
      ".rss-podcast-download-caveat",
    );
    downloadedRow?.remove();
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    expect(caveat?.isConnected).toBe(false);
  });

  it("shows truthful percentage or indeterminate progress while it downloads", () => {
    const container = document.body.createDiv();
    const episodes = [
      { ...episode(1), audioUrl: "https://example.com/1.mp3" },
      { ...episode(2), audioUrl: "https://example.com/2.mp3" },
    ];
    let progress: {
      bytesWritten: number;
      totalBytes: number | null;
      canceling?: boolean;
    } | null = {
      bytesWritten: 27,
      totalBytes: 100,
    };
    const cancel = vi.fn<(item: FeedItem) => void>();
    const list = new PodcastEpisodeList(container, {
      episodes,
      theme: "obsidian",
      sortOrder: "recent",
      getAudioDownloadState: () => "not-downloaded",
      getAudioDownloadProgress: () => progress,
      onCancelDownloadRequested: cancel,
      onEpisodeSelected: vi.fn(),
      onSortRequested: vi.fn(),
    });
    list.render();

    const row = container.querySelector(
      '.episode-list-row[data-episode-guid="episode-1"]',
    )?.parentElement;
    const button = row?.querySelector<HTMLButtonElement>(
      'button[aria-label^="Cancel audio"]',
    );
    expect(button).not.toBeNull();
    button?.focus();
    button?.click();
    expect(cancel).toHaveBeenCalledWith(episodes[0]);
    expect(
      row?.querySelector(".episode-list-audio-progress")?.textContent,
    ).toBe("Downloading 27%");

    progress = { bytesWritten: 27, totalBytes: null };
    list.refreshAudioDownloadState(episodes[0]);
    expect(
      row?.querySelector(".episode-list-audio-progress")?.textContent,
    ).toBe("Downloading 27 B");
    expect(row?.querySelector(".episode-list-audio-action")).toBe(button);
    expect(document.activeElement).toBe(button);

    progress = { bytesWritten: 27, totalBytes: null, canceling: true };
    list.refreshAudioDownloadState(episodes[0]);
    expect(row?.querySelector('[role="status"]')?.textContent).toBe(
      "Canceling…",
    );
    expect(button?.getAttribute("aria-disabled")).toBe("true");
    button?.click();
    expect(cancel).toHaveBeenCalledTimes(1);

    progress = null;
    list.refreshAudioDownloadState(episodes[0]);
    expect(row?.querySelector('[role="status"]')).toBeNull();
    expect(document.activeElement).toBe(
      row?.querySelector(".episode-list-row"),
    );
  });
});
