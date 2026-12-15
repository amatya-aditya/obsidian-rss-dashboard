import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FeedItem } from "../../../src/types/types";
import { PodcastEpisodeList } from "../../../src/components/podcast-episode-list";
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
      "More episodes from AI Data",
    );
    expect(container.querySelectorAll(".episode-list-row")).toHaveLength(20);
    const initialStatus = container.querySelector<HTMLElement>(
      ".episode-list-range",
    );
    expect(initialStatus?.getAttribute("role")).toBe("status");
    expect(initialStatus?.textContent).toBe("");
    const statusRow = container.querySelector(".episode-list-status-row");
    const sort = container.querySelector(".episode-list-sort");
    expect(
      statusRow?.contains(container.querySelector(".episode-list-range")),
    ).toBe(true);
    expect(statusRow?.contains(sort)).toBe(true);
    expect(sort?.tagName).toBe("SELECT");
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
      new Date(firstSeenMs).toLocaleDateString(),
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

    expect(container.querySelector(".episode-list-current")).not.toBeNull();
    (
      container.querySelector(".episode-list-current") as HTMLButtonElement
    ).click();

    expect(container.querySelectorAll(".episode-list-row")).toHaveLength(40);
    expect(
      container
        .querySelector(".episode-list-row.active")
        ?.getAttribute("data-episode-guid"),
    ).toBe("episode-36");
    expect(onEpisodeSelected).not.toHaveBeenCalled();
  });

  it("keeps Autoplay next episode interactive in its own episode-list row", () => {
    const container = document.body.createDiv();
    const onAutoplayChanged = vi.fn();
    new PodcastEpisodeList(container, {
      episodes: Array.from({ length: 2 }, (_, index) => episode(index + 1)),
      activeEpisodeGuid: "episode-1",
      theme: "obsidian",
      sortOrder: "recent",
      isAutoplayEnabled: false,
      onEpisodeSelected: vi.fn(),
      onSortRequested: vi.fn(),
      onAutoplayChanged,
    }).render();

    const statusRow = container.querySelector(".episode-list-status-row");
    const autoplayRow = container.querySelector(".episode-list-autoplay-row");
    const autoplay = container.querySelector<HTMLInputElement>(
      ".podcast-autoplay-checkbox",
    );
    const controls = container.querySelector(".episode-list-controls");
    expect(autoplayRow?.contains(autoplay)).toBe(true);
    expect(statusRow?.contains(controls)).toBe(true);

    autoplay?.click();

    expect(onAutoplayChanged).toHaveBeenCalledWith(true);
  });

  it("keeps download actions inside rows without a downloaded status line", async () => {
    const container = document.body.createDiv();
    const episodes = [
      { ...episode(1), audioUrl: "https://example.com/1.mp3" },
      { ...episode(2), audioUrl: "https://example.com/2.mp3" },
    ];
    const onEpisodeSelected = vi.fn();
    const onDownloadRequested = vi.fn();
    const onDeleteRequested = vi.fn();
    const onUndoDeleteRequested = vi.fn();
    new PodcastEpisodeList(container, {
      episodes,
      theme: "obsidian",
      sortOrder: "recent",
      onEpisodeSelected,
      onSortRequested: vi.fn(),
      getAudioDownloadState: () => "not-downloaded",
      onDownloadRequested,
      onDeleteRequested,
      onUndoDeleteRequested,
    }).render();

    const firstRow = container.querySelector(
      '.episode-list-row[data-episode-guid="episode-1"]',
    )?.parentElement;
    const firstSelection =
      firstRow?.querySelector<HTMLButtonElement>(".episode-list-row");
    const firstAction = firstRow?.querySelector<HTMLButtonElement>(
      ".episode-list-audio-action",
    );
    expect(firstRow?.contains(firstSelection ?? null)).toBe(true);
    expect(firstRow?.contains(firstAction ?? null)).toBe(true);
    expect(firstAction?.parentElement).toBe(firstRow);
    expect(firstSelection?.getAttribute("aria-current")).toBeNull();
    expect(firstSelection?.getAttribute("aria-description")).toBeNull();
    expect(firstRow?.querySelector(".episode-list-audio-status")).toBeNull();
    expect(firstAction?.querySelector("svg")).not.toBeNull();
    expect(firstAction?.textContent).toBe("Download");
    firstRow
      ?.querySelector<HTMLButtonElement>(".episode-list-audio-action")
      ?.click();

    expect(onDownloadRequested).toHaveBeenCalledWith(episodes[0]);
    expect(onEpisodeSelected).not.toHaveBeenCalled();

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
      onDownloadRequested,
      onDeleteRequested,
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
    const deleteAction = downloadedRow?.querySelector<HTMLButtonElement>(
      ".episode-list-audio-action",
    );
    expect(deleteAction?.textContent).toBe("Delete");
    expect(deleteAction?.classList.contains("is-delete")).toBe(true);
    expect(deleteAction?.querySelector("svg")).not.toBeNull();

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
    downloadedRow
      ?.querySelector<HTMLButtonElement>(".episode-list-audio-action")
      ?.click();
    expect(onDeleteRequested).toHaveBeenCalledWith(episodes[1]);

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

  it("shows truthful percentage or indeterminate progress in place of Download", () => {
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
      onDownloadRequested: vi.fn(),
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
    expect(document.activeElement?.textContent).toBe("Download");
  });

  it("places Autoplay next episode above the count and sort row", () => {
    const container = document.body.createDiv();
    new PodcastEpisodeList(container, {
      episodes: Array.from({ length: 2 }, (_, index) => episode(index + 1)),
      activeEpisodeGuid: "episode-1",
      theme: "obsidian",
      sortOrder: "recent",
      onEpisodeSelected: vi.fn(),
      onSortRequested: vi.fn(),
    }).render();

    const section = container.querySelector(".podcast-episode-list-section");
    const children = Array.from(section?.children ?? []);
    const autoplayIndex = children.findIndex((child) =>
      child.classList.contains("episode-list-autoplay-row"),
    );
    const statusIndex = children.findIndex((child) =>
      child.classList.contains("episode-list-status-row"),
    );

    expect(autoplayIndex).toBe(1);
    expect(statusIndex).toBe(autoplayIndex + 1);
    expect(
      section?.querySelector(
        ".episode-list-autoplay-row .podcast-autoplay-container",
      ),
    ).not.toBeNull();
  });
});
