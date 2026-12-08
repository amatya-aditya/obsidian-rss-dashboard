import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Menu, Scope } from "obsidian";
import { ReaderView } from "../../../src/views/reader-view";
import { PodcastDownloadService } from "../../../src/services/podcast-download-service";
import {
  DEFAULT_SETTINGS,
  type FeedItem,
  type RssDashboardSettings,
} from "../../../src/types/types";

function createPodcastItem(): FeedItem {
  return {
    title: "Offline episode",
    link: "https://example.com/episode",
    description: "",
    pubDate: "2026-04-03T12:00:00Z",
    guid: "episode-42",
    feedTitle: "Example Show",
    feedUrl: "https://example.com/feed.xml",
    coverImage: "",
    mediaType: "podcast",
    audioUrl: "https://cdn.example.com/episode.mp3",
  };
}

beforeEach(() => {
  document.body.empty();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Reader podcast audio download action", () => {
  it("offers the shared single-episode download operation in the Save menu", async () => {
    const app = {
      scope: new Scope(),
      workspace: {},
      vault: { getRoot: () => ({ children: [] }) },
    };
    const item = createPodcastItem();
    const settings = { ...DEFAULT_SETTINGS } as RssDashboardSettings;
    const downloadEpisode = vi.fn(async () => null);
    const service = { downloadEpisode } as unknown as PodcastDownloadService;
    const leaf = { app, view: { app } };
    const view = new ReaderView(
      leaf as never,
      settings,
      { saveArticle: vi.fn() } as never,
      vi.fn(),
      vi.fn(),
      { podcastDownloadService: service },
    );
    const viewInternals = view as unknown as {
      currentItem: FeedItem | null;
      contentEl?: HTMLElement;
    };
    viewInternals.contentEl ??= view.containerEl.createDiv();
    document.body.appendChild(view.containerEl);
    await view.onOpen();
    viewInternals.currentItem = item;

    view.containerEl
      .querySelector<HTMLElement>('[aria-label="Save article"]')
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    const downloadOption = Menu.lastItems.find(
      (menuItem) => menuItem.title === "Download podcast audio",
    );
    expect(downloadOption?.icon).toBe("download");
    expect(Menu.lastItems.map((menuItem) => menuItem.title)).toContain(
      "Save with default settings",
    );
    downloadOption?.trigger();

    expect(downloadEpisode).toHaveBeenCalledWith(item);
  });
});
