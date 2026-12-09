import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App, Menu, Scope } from "obsidian";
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

async function openReader(item: FeedItem, service: PodcastDownloadService) {
  const app = {
    scope: new Scope(),
    workspace: {},
    vault: { getRoot: () => ({ children: [] }) },
  };
  const view = new ReaderView(
    { app, view: { app } } as never,
    { ...DEFAULT_SETTINGS } as RssDashboardSettings,
    { saveArticle: vi.fn() } as never,
    vi.fn(),
    vi.fn(),
    { podcastDownloadService: service },
  );
  const internals = view as unknown as {
    currentItem: FeedItem | null;
    contentEl?: HTMLElement;
    openSavedArticle: (article: FeedItem) => Promise<void>;
  };
  const openSavedArticle = vi
    .spyOn(internals, "openSavedArticle")
    .mockResolvedValue();
  internals.contentEl ??= view.containerEl.createDiv();
  document.body.appendChild(view.containerEl);
  await view.onOpen();
  internals.currentItem = item;
  const openMenu = () =>
    view.containerEl
      .querySelector<HTMLButtonElement>('[data-rss-action="save"]')!
      .click();
  return { openMenu, openSavedArticle };
}

function option(title: string) {
  return Menu.lastItems.find((menuItem) => menuItem.title === title);
}

describe("Reader podcast audio download action", () => {
  it("keeps the toolbar audio control in step with the download service", async () => {
    const app = App.createMock();
    const service = new PodcastDownloadService(app, () => "Audio");
    await app.vault.createFolder("Audio");
    await app.vault.createFolder("Audio/Example Show");
    const item = createPodcastItem();
    await app.vault.create(service.getExpectedPath(item), "audio");

    const view = new ReaderView(
      { app, view: { app } } as never,
      { ...DEFAULT_SETTINGS } as RssDashboardSettings,
      { saveArticle: vi.fn() } as never,
      vi.fn(),
      vi.fn(),
      { podcastDownloadService: service },
    );
    const internals = view as unknown as {
      currentItem: FeedItem | null;
      contentEl?: HTMLElement;
      updateToggleButtons: () => void;
    };
    internals.contentEl ??= view.containerEl.createDiv();
    document.body.appendChild(view.containerEl);
    await view.onOpen();
    internals.currentItem = item;
    internals.updateToggleButtons();

    const control = view.containerEl.querySelector<HTMLButtonElement>(
      ".rss-podcast-audio-toggle",
    )!;
    // Downloaded: the toolbar offers nothing, so an unlabeled trash glyph
    // cannot be mistaken for deleting the note.
    expect(control.hasAttribute("hidden")).toBe(true);

    // The playlist row queues the deletion; the toolbar follows without a
    // reopen, which is the mismatch #1923 reported.
    await service.queueDeleteEpisode(item);

    expect(control.hasAttribute("hidden")).toBe(false);
    expect(control.getAttribute("aria-label")).toBe("Undo delete");
    expect(control.classList.contains("is-delete")).toBe(false);

    internals.currentItem = { ...item, mediaType: "article" };
    internals.updateToggleButtons();
    expect(control.hasAttribute("hidden")).toBe(true);
  });

  it("offers to download an episode with no local audio", async () => {
    const item = createPodcastItem();
    const service = new PodcastDownloadService(App.createMock());
    const downloadEpisode = vi
      .spyOn(service, "downloadEpisode")
      .mockResolvedValue(null);
    const { openMenu } = await openReader(item, service);

    openMenu();
    expect(option("Download podcast audio")?.icon).toBe("download");
    expect(option("Save with default settings")).toBeDefined();
    option("Download podcast audio")?.trigger();
    expect(downloadEpisode).toHaveBeenCalledWith(item);
  });

  it("mirrors playlist deletion and undo even when the episode has a saved note", async () => {
    const item = {
      ...createPodcastItem(),
      saved: true,
      savedFilePath: "Notes/Episode.md",
    };
    const app = App.createMock();
    const service = new PodcastDownloadService(app, () => "Audio");
    await app.vault.createFolder("Audio");
    await app.vault.createFolder("Audio/Example Show");
    await app.vault.create(service.getExpectedPath(item), "audio");
    const { openMenu, openSavedArticle } = await openReader(item, service);

    openMenu();
    expect(openSavedArticle).not.toHaveBeenCalled();
    expect(option("Download podcast audio")).toBeUndefined();
    expect(option("Save a copy with a custom template…")).toBeDefined();
    expect(option("Save with default settings")).toBeUndefined();
    option("Open saved note")?.trigger();
    expect(openSavedArticle).toHaveBeenCalledWith(item);
    const staleDelete = option("Delete downloaded audio");
    expect(staleDelete).toBeDefined();
    await service.queueDeleteEpisode(item);
    const queueDelete = vi.spyOn(service, "queueDeleteEpisode");
    staleDelete?.trigger();
    expect(queueDelete).not.toHaveBeenCalled();

    openMenu();
    expect(option("Download podcast audio")).toBeUndefined();
    expect(option("Undo delete")).toBeDefined();
    option("Undo delete")?.trigger();
    expect(service.isDeletionPending(item)).toBe(false);

    openMenu();
    await option("Delete downloaded audio")?.trigger();
    expect(service.isDeletionPending(item)).toBe(true);
    await service.flushPendingDeletions();
    openMenu();
    expect(option("Download podcast audio")).toBeDefined();
    expect(option("Undo delete")).toBeUndefined();
  });

  it("offers Cancel while downloading and disables it while stopping or saving", async () => {
    const item = createPodcastItem();
    const service = new PodcastDownloadService(App.createMock());
    const progress = vi.spyOn(service, "getDownloadProgress").mockReturnValue({
      bytesWritten: 25,
      totalBytes: 100,
    });
    const cancel = vi.spyOn(service, "cancelDownload").mockReturnValue(true);
    const { openMenu } = await openReader(item, service);

    openMenu();
    expect(option("Download podcast audio")).toBeUndefined();
    expect(option("Cancel download")?.disabled).toBe(false);
    option("Cancel download")?.trigger();
    expect(cancel).toHaveBeenCalledWith(item);

    progress.mockReturnValue({
      bytesWritten: 25,
      totalBytes: 100,
      canceling: true,
    });
    openMenu();
    expect(option("Canceling download…")?.disabled).toBe(true);
    progress.mockReturnValue({
      bytesWritten: 100,
      totalBytes: 100,
      saving: true,
    });
    openMenu();
    expect(option("Saving podcast audio…")?.disabled).toBe(true);
  });

  it("still offers note saves for a podcast without an audio URL", async () => {
    const item = { ...createPodcastItem(), audioUrl: undefined };
    const { openMenu } = await openReader(
      item,
      new PodcastDownloadService(App.createMock()),
    );

    openMenu();
    expect(option("Download podcast audio")).toBeUndefined();
    expect(option("Save with default settings")).toBeDefined();
    expect(option("Save to custom folder...")).toBeDefined();
  });

  it("retains the direct saved-note shortcut for non-podcasts", async () => {
    const item: FeedItem = {
      ...createPodcastItem(),
      mediaType: undefined,
      saved: true,
    };
    const { openMenu, openSavedArticle } = await openReader(
      item,
      new PodcastDownloadService(App.createMock()),
    );
    openMenu();
    expect(openSavedArticle).toHaveBeenCalledWith(item);
  });
});
