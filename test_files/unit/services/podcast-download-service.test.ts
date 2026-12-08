import { afterEach, describe, expect, it, vi } from "vitest";
import * as obsidian from "obsidian";
import type { FeedItem } from "../../../src/types/types";
import { PodcastDownloadService } from "../../../src/services/podcast-download-service";

const episode: FeedItem = {
  title: "A useful episode",
  link: "https://example.com/episode",
  description: "",
  pubDate: "2026-04-03T12:00:00.000Z",
  guid: "episode-42",
  feedTitle: "Example Show",
  feedUrl: "https://example.com/feed.xml",
  coverImage: "",
  mediaType: "podcast",
  audioUrl: "https://cdn.example.com/audio/episode-42.mp3",
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("PodcastDownloadService", () => {
  function mockBinaryWrites(app: obsidian.App): Map<string, ArrayBuffer> {
    const writtenBytes = new Map<string, ArrayBuffer>();
    app.vault.createBinary = vi.fn(async (path, data) => {
      writtenBytes.set(path, data);
      return app.vault.create(path, "");
    });
    return writtenBytes;
  }

  it("saves the RSS audio bytes unchanged under the configured feed folder", async () => {
    const app = obsidian.App.createMock();
    const bytes = new Uint8Array([0, 1, 127, 128, 254, 255]).buffer;
    const request = vi.spyOn(obsidian, "requestUrl").mockResolvedValue({
      status: 200,
      headers: { "content-type": "audio/mpeg" },
      arrayBuffer: bytes,
      json: null,
      text: "",
    } as unknown as obsidian.RequestUrlResponse);
    const writtenBytes = mockBinaryWrites(app);
    const service = new PodcastDownloadService(
      app,
      () => "RSS Dashboard/Saved podcasts",
    );

    const file = await service.downloadEpisode(episode);

    expect(request).toHaveBeenCalledWith({
      url: episode.audioUrl,
      method: "GET",
    });
    expect(file?.path).toMatch(
      /^RSS Dashboard\/Saved podcasts\/Example Show\/A useful episode - 2026-04-03-[a-z0-9]+\.mp3$/,
    );
    expect(writtenBytes.get(file?.path ?? "")).toBe(bytes);
  });

  it("uses a stable unique suffix when the publication date is missing", async () => {
    const app = obsidian.App.createMock();
    mockBinaryWrites(app);
    vi.spyOn(obsidian, "requestUrl").mockResolvedValue({
      status: 200,
      headers: {},
      arrayBuffer: new ArrayBuffer(0),
      json: null,
      text: "",
    } as unknown as obsidian.RequestUrlResponse);
    const service = new PodcastDownloadService(app, () => "Audio");
    const undatedEpisode = { ...episode, pubDate: "5" };
    const file = await service.downloadEpisode(undatedEpisode);

    expect(file?.path).toMatch(
      /^Audio\/Example Show\/A useful episode-[a-z0-9]+\.mp3$/,
    );
    expect(service.findDownloadedEpisode(undatedEpisode)).toBe(file);
  });

  it("recognizes an existing episode and never fetches or overwrites it", async () => {
    const app = obsidian.App.createMock();
    const service = new PodcastDownloadService(app, () => "Audio");
    await app.vault.createFolder("Audio");
    await app.vault.createFolder("Audio/Example Show");
    const existing = await app.vault.create(
      service.getExpectedPath(episode),
      "existing",
    );
    const request = vi.spyOn(obsidian, "requestUrl");

    const found = service.findDownloadedEpisode(episode);
    const result = await service.downloadEpisode(episode);

    expect(found).toBe(existing);
    expect(result).toBe(existing);
    expect(request).not.toHaveBeenCalled();
    expect(await app.vault.read(existing)).toBe("existing");
  });

  it("keeps a queued deletion available until Obsidian unloads and honors Undo", async () => {
    const app = obsidian.App.createMock();
    const service = new PodcastDownloadService(app, () => "Audio");
    await app.vault.createFolder("Audio");
    await app.vault.createFolder("Audio/Example Show");
    const file = await app.vault.create(
      service.getExpectedPath(episode),
      "audio",
    );
    await service.queueDeleteEpisode(episode);

    expect(service.isDeletionPending(episode)).toBe(true);
    expect(app.vault.getAbstractFileByPath(file.path)).toBe(file);
    expect(service.undoDeleteEpisode(episode)).toBe(true);
    expect(service.isDeletionPending(episode)).toBe(false);
    expect(app.vault.getAbstractFileByPath(file.path)).toBe(file);
    await service.flushPendingDeletions();
    expect(app.vault.getAbstractFileByPath(file.path)).toBe(file);
  });

  it("moves queued files through Obsidian's configured trash behavior at unload", async () => {
    const app = obsidian.App.createMock();
    const service = new PodcastDownloadService(app, () => "Audio");
    await app.vault.createFolder("Audio");
    await app.vault.createFolder("Audio/Example Show");
    const file = await app.vault.create(
      service.getExpectedPath(episode),
      "audio",
    );
    const trashFile = vi.spyOn(app.fileManager, "trashFile");

    await service.queueDeleteEpisode(episode);
    await service.flushPendingDeletions();

    expect(trashFile).toHaveBeenCalledWith(file);
    expect(app.vault.getAbstractFileByPath(file.path)).toBeNull();
  });
});
