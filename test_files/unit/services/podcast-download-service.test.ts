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

  function mockTransferWrites(
    app: obsidian.App,
    writtenBytes: Map<string, ArrayBuffer>,
  ): void {
    const adapter = app.vault.adapter;
    const partials = new Map<string, Uint8Array>();
    const originalExists = adapter.exists.bind(adapter);
    adapter.exists = vi.fn(
      async (path) => partials.has(path) || originalExists(path),
    );
    adapter.writeBinary = vi.fn(async (path, data) => {
      partials.set(path, new Uint8Array(data));
    });
    adapter.appendBinary = vi.fn(async (path, data) => {
      const current = partials.get(path) ?? new Uint8Array();
      const next = new Uint8Array(current.length + data.byteLength);
      next.set(current);
      next.set(new Uint8Array(data), current.length);
      partials.set(path, next);
    });
    adapter.rename = vi.fn(async (from, to) => {
      const bytes = partials.get(from);
      if (!bytes) throw new Error("Partial file was not written");
      const buffer = bytes.slice().buffer;
      writtenBytes.set(to, buffer);
      await app.vault.createBinary(to, buffer);
      partials.delete(from);
    });
    adapter.remove = vi.fn(async (path) => {
      partials.delete(path);
    });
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
    mockTransferWrites(app, writtenBytes);
    const service = new PodcastDownloadService(
      app,
      () => "RSS Dashboard/Saved podcasts",
    );

    const file = await service.downloadEpisode(episode);

    expect(request).toHaveBeenCalledWith({
      url: episode.audioUrl,
      method: "GET",
      headers: { Range: "bytes=0-4194303" },
    });
    expect(file?.path).toMatch(
      /^RSS Dashboard\/Saved podcasts\/Example Show\/A useful episode - 2026-04-03-[a-z0-9]+\.mp3$/,
    );
    expect(new Uint8Array(writtenBytes.get(file?.path ?? "") ?? [])).toEqual(
      new Uint8Array(bytes),
    );
  });

  it("reports byte progress against a known Range total and stores each chunk unchanged", async () => {
    const app = obsidian.App.createMock();
    const writtenBytes = mockBinaryWrites(app);
    mockTransferWrites(app, writtenBytes);
    vi.spyOn(obsidian, "requestUrl")
      .mockResolvedValueOnce({
        status: 206,
        headers: { "content-range": "bytes 0-3/8" },
        arrayBuffer: new Uint8Array([0, 1, 127, 128]).buffer,
      } as unknown as obsidian.RequestUrlResponse)
      .mockResolvedValueOnce({
        status: 206,
        headers: { "content-range": "bytes 4-7/8" },
        arrayBuffer: new Uint8Array([254, 255, 2, 3]).buffer,
      } as unknown as obsidian.RequestUrlResponse);
    const service = new PodcastDownloadService(app, () => "Audio");
    const observed: Array<{ bytesWritten: number; totalBytes: number | null }> =
      [];
    service.subscribe((item) => {
      if (item?.guid === episode.guid) {
        const progress = service.getDownloadProgress(item);
        if (progress) observed.push(progress);
      }
    });

    const file = await service.downloadEpisode(episode);

    expect(observed).toEqual([
      { bytesWritten: 0, totalBytes: null },
      { bytesWritten: 4, totalBytes: 8 },
      { bytesWritten: 8, totalBytes: 8 },
    ]);
    expect(writtenBytes.get(file?.path ?? "")).toEqual(
      new Uint8Array([0, 1, 127, 128, 254, 255, 2, 3]).buffer,
    );
    expect(service.getDownloadProgress(episode)).toBeNull();
  });

  it("keeps progress indeterminate when the server omits the total size", async () => {
    const app = obsidian.App.createMock();
    const writtenBytes = mockBinaryWrites(app);
    mockTransferWrites(app, writtenBytes);
    vi.spyOn(obsidian, "requestUrl").mockResolvedValue({
      status: 206,
      headers: { "content-range": "bytes 0-3/*" },
      arrayBuffer: new Uint8Array([1, 2, 3, 4]).buffer,
    } as unknown as obsidian.RequestUrlResponse);
    const service = new PodcastDownloadService(app, () => "Audio");
    const observed: Array<{ bytesWritten: number; totalBytes: number | null }> =
      [];
    service.subscribe((item) => {
      if (item?.guid === episode.guid) {
        const progress = service.getDownloadProgress(item);
        if (progress) observed.push(progress);
      }
    });

    await service.downloadEpisode(episode);

    expect(observed).toEqual([
      { bytesWritten: 0, totalBytes: null },
      { bytesWritten: 4, totalBytes: null },
    ]);
  });

  it("keeps the full-response fallback on Obsidian versions without appendBinary", async () => {
    const app = obsidian.App.createMock();
    const bytes = new Uint8Array([4, 5, 6]).buffer;
    const request = vi.spyOn(obsidian, "requestUrl").mockResolvedValue({
      status: 200,
      headers: {},
      arrayBuffer: bytes,
      json: null,
      text: "",
    } as unknown as obsidian.RequestUrlResponse);
    const writtenBytes = mockBinaryWrites(app);
    vi.spyOn(obsidian, "requireApiVersion").mockReturnValue(false);
    const service = new PodcastDownloadService(app, () => "Audio");

    const file = await service.downloadEpisode(episode);

    expect(request).toHaveBeenCalledWith({
      url: episode.audioUrl,
      method: "GET",
    });
    expect(writtenBytes.get(file?.path ?? "")).toBe(bytes);
  });

  it("uses a stable unique suffix when the publication date is missing", async () => {
    const app = obsidian.App.createMock();
    const writtenBytes = mockBinaryWrites(app);
    mockTransferWrites(app, writtenBytes);
    vi.spyOn(obsidian, "requestUrl").mockResolvedValue({
      status: 200,
      headers: {},
      arrayBuffer: new Uint8Array([1]).buffer,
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
