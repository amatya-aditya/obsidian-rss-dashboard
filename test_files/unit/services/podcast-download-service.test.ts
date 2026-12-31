import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as obsidian from "obsidian";
import type { FeedItem } from "../../../src/types/types";
import { PodcastDownloadService } from "../../../src/services/podcast-download-service";
import {
  expectedPodcastAudioPath,
  legacyExpectedPodcastAudioPath,
} from "../../../src/services/podcast-download-paths";
import { PodcastDownloadRecordStore } from "../../../src/services/podcast-download-records";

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

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("CORS")));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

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

function countTransferWrites(app: obsidian.App): () => number {
  const adapter = app.vault.adapter;
  const originalExists = adapter.exists.bind(adapter);
  let partialPath: string | null = null;
  let byteCount = 0;
  adapter.exists = vi.fn(
    async (path) => path === partialPath || originalExists(path),
  );
  adapter.writeBinary = vi.fn(async (path, data) => {
    partialPath = path;
    byteCount += data.byteLength;
  });
  adapter.appendBinary = vi.fn(async (_path, data) => {
    byteCount += data.byteLength;
  });
  adapter.rename = vi.fn(async (from, to) => {
    if (from !== partialPath) throw new Error("Partial file was not written");
    partialPath = null;
    await app.vault.create(to, "");
  });
  adapter.remove = vi.fn(async (path) => {
    if (path === partialPath) partialPath = null;
  });
  return () => byteCount;
}

function streamingResponse(
  chunks: Uint8Array[],
  headers: Record<string, string> = {},
): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      chunks.forEach((chunk) => controller.enqueue(chunk));
      controller.close();
    },
  });
  return {
    status: 200,
    ok: true,
    headers: new Headers(headers),
    body,
  } as Response;
}

describe("PodcastDownloadService", () => {
  it("writes a streamed response incrementally without assembling the episode", async () => {
    const app = obsidian.App.createMock();
    const writtenBytes = mockBinaryWrites(app);
    mockTransferWrites(app, writtenBytes);
    const firstChunk = new Uint8Array([0, 1, 127]);
    const lastChunk = new Uint8Array([128, 254, 255]);
    vi.mocked(window.fetch).mockResolvedValueOnce(
      streamingResponse([firstChunk, lastChunk], { "content-length": "6" }),
    );
    const service = new PodcastDownloadService(app, () => "Audio");

    const file = await service.downloadEpisode(episode);

    expect(file?.path).toBe(service.getExpectedPath(episode));
    expect(app.vault.adapter.writeBinary).toHaveBeenCalledTimes(1);
    expect(app.vault.adapter.appendBinary).toHaveBeenCalledTimes(1);
    expect(new Uint8Array(writtenBytes.get(file?.path ?? "") ?? [])).toEqual(
      new Uint8Array([0, 1, 127, 128, 254, 255]),
    );
  });

  it("streams episodes larger than the old 2 GiB limit without buffering them", async () => {
    const app = obsidian.App.createMock();
    const bytesPerChunk = new Uint8Array(4 * 1024 * 1024);
    const chunks = Array.from({ length: 513 }, () => bytesPerChunk);
    const totalBytes = bytesPerChunk.byteLength * chunks.length;
    const countWrittenBytes = countTransferWrites(app);
    vi.mocked(window.fetch).mockResolvedValueOnce(
      streamingResponse(chunks, { "content-length": String(totalBytes) }),
    );
    const service = new PodcastDownloadService(app, () => "Audio");

    const file = await service.downloadEpisode(episode);

    expect(file?.path).toBe(service.getExpectedPath(episode));
    expect(countWrittenBytes()).toBe(totalBytes);
    expect(app.vault.adapter.writeBinary).toHaveBeenCalledTimes(1);
    expect(app.vault.adapter.appendBinary).toHaveBeenCalledTimes(512);
  });

  it("refuses a second episode while another podcast transfer is active", async () => {
    const app = obsidian.App.createMock();
    const service = new PodcastDownloadService(app, () => "Audio");
    const notices = vi.spyOn(console, "debug").mockImplementation(() => {});
    let started!: () => void;
    const ready = new Promise<void>((resolve) => {
      started = resolve;
    });
    let fetchCalls = 0;
    vi.mocked(window.fetch).mockImplementation((_input, init) => {
      fetchCalls += 1;
      if (fetchCalls > 1) {
        return Promise.resolve(
          streamingResponse([new Uint8Array([1])], { "content-length": "1" }),
        );
      }
      started();
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener(
          "abort",
          () => reject(new DOMException("Aborted", "AbortError")),
          { once: true },
        );
      });
    });
    const firstDownload = service.downloadEpisode(episode);
    await ready;
    const secondEpisode = {
      ...episode,
      guid: "episode-43",
      link: "https://example.com/episode-43",
      audioUrl: "https://cdn.example.com/audio/episode-43.mp3",
    };

    await expect(service.downloadEpisode(secondEpisode)).resolves.toBeNull();

    expect(vi.mocked(window.fetch)).toHaveBeenCalledTimes(1);
    expect(notices).toHaveBeenCalledWith(
      "[Stub Notice]",
      "Another podcast download is already in progress. Wait for it to finish before downloading another episode.",
    );
    expect(service.cancelDownload(episode)).toBe(true);
    await expect(firstDownload).resolves.toBeNull();
  });

  describe("downloading a list", () => {
    const list = ["one", "two", "three"].map((guid) => ({
      ...episode,
      guid,
      title: guid,
      audioUrl: `https://cdn.example.com/audio/${guid}.mp3`,
    }));

    it("downloads one after the other and skips past a failure", async () => {
      const app = new obsidian.App();
      mockTransferWrites(app, mockBinaryWrites(app));
      const service = new PodcastDownloadService(app);
      const fetchMock = vi.fn((url: string) =>
        url.includes("two")
          ? Promise.reject(new TypeError("CORS"))
          : Promise.resolve(streamingResponse([new Uint8Array([1])])),
      );
      vi.stubGlobal("fetch", fetchMock);
      vi.spyOn(console, "error").mockImplementation(() => {});

      const result = service.downloadAll(list);
      expect(service.downloadingAll).toBe(true);
      expect(
        await service.downloadEpisode({ ...episode, guid: "x" }),
      ).toBeNull();
      expect(await result).toBe(2);
      expect(service.downloadingAll).toBe(false);
      expect(
        list.map((item) => service.findDownloadedEpisode(item) !== null),
      ).toEqual([true, false, true]);
    });

    it("stops the rest when the current download is canceled", async () => {
      const app = new obsidian.App();
      mockTransferWrites(app, mockBinaryWrites(app));
      const service = new PodcastDownloadService(app);
      const fetchMock = vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init.signal?.addEventListener("abort", () =>
              reject(new DOMException("Aborted", "AbortError")),
            );
          }),
      );
      vi.stubGlobal("fetch", fetchMock);

      const result = service.downloadAll(list);
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
      service.cancelAll();
      expect(await result).toBe(0);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });

  it("rejects an incomplete declared response, removes its partial, and explains the retry", async () => {
    const app = obsidian.App.createMock();
    const writtenBytes = mockBinaryWrites(app);
    mockTransferWrites(app, writtenBytes);
    const requestUrl = vi.spyOn(obsidian, "requestUrl");
    const notices = vi.spyOn(console, "debug").mockImplementation(() => {});
    vi.mocked(window.fetch).mockResolvedValueOnce(
      streamingResponse([new Uint8Array([1, 2, 3])], {
        "content-length": "4",
      }),
    );
    const service = new PodcastDownloadService(app, () => "Audio");

    await expect(service.downloadEpisode(episode)).resolves.toBeNull();

    expect(requestUrl).not.toHaveBeenCalled();
    expect(writtenBytes.has(service.getExpectedPath(episode))).toBe(false);
    expect(app.vault.adapter.remove).toHaveBeenCalledTimes(1);
    expect(notices).toHaveBeenCalledWith(
      "[Stub Notice]",
      expect.stringContaining("incomplete audio file"),
    );
  });

  it("rejects a CORS response whose declared length differs from streamed bytes", async () => {
    const app = obsidian.App.createMock();
    const writtenBytes = mockBinaryWrites(app);
    mockTransferWrites(app, writtenBytes);
    const notices = vi.spyOn(console, "debug").mockImplementation(() => {});
    const response = streamingResponse([new Uint8Array([1, 2, 3])], {
      "content-length": "4",
    });
    Object.defineProperty(response, "type", { value: "cors" });
    vi.mocked(window.fetch).mockResolvedValueOnce(response);
    const service = new PodcastDownloadService(app, () => "Audio");

    await expect(service.downloadEpisode(episode)).resolves.toBeNull();

    expect(writtenBytes.has(service.getExpectedPath(episode))).toBe(false);
    expect(app.vault.adapter.remove).toHaveBeenCalledTimes(1);
    expect(notices).toHaveBeenCalledWith(
      "[Stub Notice]",
      expect.stringContaining("incomplete audio file"),
    );
  });

  it("reports the exact partial path when cleanup of a failed transfer also fails", async () => {
    const app = obsidian.App.createMock();
    const writtenBytes = mockBinaryWrites(app);
    mockTransferWrites(app, writtenBytes);
    const remove = vi.mocked(app.vault.adapter.remove);
    remove.mockRejectedValueOnce(new Error("vault is read-only"));
    const notices = vi.spyOn(console, "debug").mockImplementation(() => {});
    vi.mocked(window.fetch).mockResolvedValueOnce(
      streamingResponse([new Uint8Array([1, 2, 3])], {
        "content-length": "4",
      }),
    );
    const service = new PodcastDownloadService(app, () => "Audio");

    await expect(service.downloadEpisode(episode)).resolves.toBeNull();

    const partialPath = String(remove.mock.calls[0]?.[0]);
    expect(partialPath).toContain(".podcast-partial");
    expect(notices).toHaveBeenCalledWith(
      "[Stub Notice]",
      expect.stringContaining(partialPath),
    );
    expect(writtenBytes.has(service.getExpectedPath(episode))).toBe(false);
  });

  it("reports when a source cannot provide streaming and never uses the buffered request", async () => {
    const app = obsidian.App.createMock();
    const requestUrl = vi.spyOn(obsidian, "requestUrl");
    const notices = vi.spyOn(console, "debug").mockImplementation(() => {});
    const service = new PodcastDownloadService(app, () => "Audio");

    await expect(service.downloadEpisode(episode)).resolves.toBeNull();

    expect(requestUrl).not.toHaveBeenCalled();
    expect(notices).toHaveBeenCalledWith(
      "[Stub Notice]",
      expect.stringContaining("streamed download"),
    );
    expect(notices).toHaveBeenCalledWith(
      "[Stub Notice]",
      expect.stringContaining("try another source"),
    );
  });

  it("pauses downloads, deletions, and the carried-over queue while read-only", async () => {
    const app = obsidian.App.createMock();
    const notices = vi.spyOn(console, "debug").mockImplementation(() => {});
    const service = new PodcastDownloadService(
      app,
      () => "Audio",
      undefined,
      undefined,
      () => true,
    );
    const request = vi.spyOn(obsidian, "requestUrl");
    const fetch = vi.mocked(window.fetch);

    await expect(service.downloadEpisode(episode)).resolves.toBeNull();
    await expect(service.queueDeleteEpisode(episode)).resolves.toBe(false);
    expect(service.queueDeletePath("Audio/one.mp3")).toBe(false);
    expect(service.queueDeletePaths(["Audio/one.mp3", "Audio/two.mp3"])).toBe(
      0,
    );
    expect(service.undoDeletePath("Audio/one.mp3")).toBe(false);
    await expect(service.flushPendingDeletions()).resolves.toBeUndefined();
    expect(request).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(notices).not.toHaveBeenCalled();
  });

  it("aborts an active browser request without falling back to Obsidian", async () => {
    const app = obsidian.App.createMock();
    const written = mockBinaryWrites(app);
    mockTransferWrites(app, written);
    const service = new PodcastDownloadService(app, () => "Audio");
    const request = vi.spyOn(obsidian, "requestUrl");
    let started!: () => void;
    const ready = new Promise<void>((resolve) => {
      started = resolve;
    });
    vi.mocked(window.fetch).mockImplementation((_input, init) => {
      started();
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener(
          "abort",
          () => reject(new Error("Browser request canceled")),
          { once: true },
        );
      });
    });

    const download = service.downloadEpisode(episode);
    await ready;
    expect(service.cancelDownload(episode)).toBe(true);
    expect(await download).toBeNull();
    expect(request).not.toHaveBeenCalled();
    expect(written.size).toBe(0);
    expect(service.getDownloadProgress(episode)).toBeNull();
  });

  it("keeps a save already in progress and waits for Obsidian to see the file", async () => {
    const app = obsidian.App.createMock();
    mockTransferWrites(app, mockBinaryWrites(app));
    vi.mocked(window.fetch).mockResolvedValueOnce(
      streamingResponse([new Uint8Array([1, 2, 3, 4])], {
        "content-length": "4",
      }),
    );
    const service = new PodcastDownloadService(app, () => "Audio");
    const rename = vi.mocked(app.vault.adapter.rename).getMockImplementation()!;
    vi.mocked(app.vault.adapter.rename).mockImplementation((source, target) => {
      expect(service.cancelDownload(episode)).toBe(false);
      window.setTimeout(() => {
        void rename(source, target).then(() => {
          app.vault.trigger("create", app.vault.getAbstractFileByPath(target));
        });
      }, 0);
      return Promise.resolve();
    });
    const file = await service.downloadEpisode(episode);
    expect(file?.path).toBe(service.getExpectedPath(episode));
    expect(service.findDownloadedEpisode(episode)).toBe(file);
  });

  it("cleans up a canceled partial and allows a fresh retry", async () => {
    const app = obsidian.App.createMock();
    const written = mockBinaryWrites(app);
    mockTransferWrites(app, written);
    let startReadingAgain!: () => void;
    const secondRead = new Promise<void>((resolve) => {
      startReadingAgain = resolve;
    });
    let fetchCalls = 0;
    const request = vi
      .mocked(window.fetch)
      .mockImplementation((_input, init) => {
        fetchCalls += 1;
        if (fetchCalls > 1) {
          return Promise.resolve(
            streamingResponse([new Uint8Array([1, 2, 3, 4])], {
              "content-length": "4",
            }),
          );
        }
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new Uint8Array([1, 2, 3, 4]));
            init?.signal?.addEventListener(
              "abort",
              () => controller.error(new DOMException("Aborted", "AbortError")),
              { once: true },
            );
          },
          pull() {
            startReadingAgain();
            return new Promise<void>(() => {});
          },
        });
        return Promise.resolve({
          status: 200,
          ok: true,
          headers: new Headers({ "content-length": "8" }),
          body,
        } as Response);
      });
    const service = new PodcastDownloadService(app, () => "Audio");

    const download = service.downloadEpisode(episode);
    await secondRead;
    await vi.waitFor(() => {
      expect(app.vault.adapter.writeBinary).toHaveBeenCalledTimes(1);
    });
    expect(service.cancelDownload(episode)).toBe(true);
    expect(service.getDownloadProgress(episode)?.canceling).toBe(true);
    const duplicate = service.downloadEpisode(episode);
    expect(await download).toBeNull();
    expect(await duplicate).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
    expect(written.size).toBe(0);
    expect(app.vault.adapter.remove).toHaveBeenCalledTimes(1);
    expect(service.getDownloadProgress(episode)).toBeNull();
    expect(await service.downloadEpisode(episode)).not.toBeNull();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("saves the RSS audio bytes unchanged under the configured feed folder", async () => {
    const app = obsidian.App.createMock();
    const bytes = new Uint8Array([0, 1, 127, 128, 254, 255]).buffer;
    const request = vi
      .mocked(window.fetch)
      .mockResolvedValueOnce(
        streamingResponse(
          [new Uint8Array(bytes).slice(0, 3), new Uint8Array(bytes).slice(3)],
          { "content-type": "audio/mpeg", "content-length": "6" },
        ),
      );
    const writtenBytes = mockBinaryWrites(app);
    mockTransferWrites(app, writtenBytes);
    const service = new PodcastDownloadService(
      app,
      () => "RSS Dashboard/Saved podcasts",
    );

    const file = await service.downloadEpisode(episode);

    expect(request).toHaveBeenCalledWith(
      episode.audioUrl,
      expect.objectContaining({ method: "GET", credentials: "omit" }),
    );
    expect(file?.path).toMatch(
      /^RSS Dashboard\/Saved podcasts\/Example Show\/A useful episode - 2026-04-03-[a-z0-9]+\.mp3$/,
    );
    expect(new Uint8Array(writtenBytes.get(file?.path ?? "") ?? [])).toEqual(
      new Uint8Array(bytes),
    );
  });

  it("reports byte progress against a known response length and stores each chunk unchanged", async () => {
    const app = obsidian.App.createMock();
    const writtenBytes = mockBinaryWrites(app);
    mockTransferWrites(app, writtenBytes);
    vi.mocked(window.fetch).mockResolvedValueOnce(
      streamingResponse(
        [new Uint8Array([0, 1, 127, 128]), new Uint8Array([254, 255, 2, 3])],
        { "content-length": "8" },
      ),
    );
    const service = new PodcastDownloadService(app, () => "Audio");
    const observed: Array<{ bytesWritten: number; totalBytes: number | null }> =
      [];
    service.subscribe((item) => {
      if (item?.guid === episode.guid) {
        const progress = service.getDownloadProgress(item);
        if (progress && !progress.saving) observed.push(progress);
      }
    });

    const file = await service.downloadEpisode(episode);

    expect(observed).toEqual([
      { bytesWritten: 0, totalBytes: null },
      { bytesWritten: 0, totalBytes: 8 },
      { bytesWritten: 4, totalBytes: 8 },
      { bytesWritten: 8, totalBytes: 8 },
    ]);
    expect(writtenBytes.get(file?.path ?? "")).toEqual(
      new Uint8Array([0, 1, 127, 128, 254, 255, 2, 3]).buffer,
    );
    expect(service.getDownloadProgress(episode)).toBeNull();
  });

  it("accepts a clean stream with unknown total size and reports bytes written", async () => {
    const app = obsidian.App.createMock();
    const writtenBytes = mockBinaryWrites(app);
    mockTransferWrites(app, writtenBytes);
    vi.mocked(window.fetch).mockResolvedValueOnce(
      streamingResponse([new Uint8Array([1, 2, 3, 4])]),
    );
    const service = new PodcastDownloadService(app, () => "Audio");
    const observed: Array<{ bytesWritten: number; totalBytes: number | null }> =
      [];
    service.subscribe((item) => {
      if (item?.guid === episode.guid) {
        const progress = service.getDownloadProgress(item);
        if (progress && !progress.saving) observed.push(progress);
      }
    });

    await service.downloadEpisode(episode);

    expect(observed).toEqual([
      { bytesWritten: 0, totalBytes: null },
      { bytesWritten: 0, totalBytes: null },
      { bytesWritten: 4, totalBytes: null },
    ]);
  });

  it("does not compare decoded bytes with an exposed compressed response length", async () => {
    const app = obsidian.App.createMock();
    mockTransferWrites(app, mockBinaryWrites(app));
    const response = streamingResponse([new Uint8Array([1, 2, 3, 4])], {
      "content-length": "2",
      "content-encoding": "gzip",
    });
    vi.mocked(window.fetch).mockResolvedValueOnce(response);
    const service = new PodcastDownloadService(app, () => "Audio");

    await expect(service.downloadEpisode(episode)).resolves.not.toBeNull();
  });

  it("uses a stable unique suffix when the publication date is missing", async () => {
    const app = obsidian.App.createMock();
    const writtenBytes = mockBinaryWrites(app);
    mockTransferWrites(app, writtenBytes);
    vi.mocked(window.fetch).mockResolvedValueOnce(
      streamingResponse([new Uint8Array([1])]),
    );
    const service = new PodcastDownloadService(app, () => "Audio");
    const undatedEpisode = { ...episode, pubDate: "5" };
    const file = await service.downloadEpisode(undatedEpisode);

    expect(file?.path).toMatch(
      /^Audio\/Example Show\/A useful episode-[a-z0-9]+\.mp3$/,
    );
    expect(service.findDownloadedEpisode(undatedEpisode)).toBe(file);
  });

  it("creates the folder chain a first download needs", async () => {
    const app = obsidian.App.createMock();
    const bytes = new Uint8Array([0, 1, 127, 128, 254, 255]).buffer;
    vi.mocked(window.fetch).mockResolvedValueOnce(
      streamingResponse([new Uint8Array(bytes)], {
        "content-type": "audio/mpeg",
        "content-length": String(bytes.byteLength),
      }),
    );
    const writtenBytes = mockBinaryWrites(app);
    mockTransferWrites(app, writtenBytes);
    const service = new PodcastDownloadService(
      app,
      () => "RSS Dashboard/Saved podcasts",
    );
    const episodeFolder = "RSS Dashboard/Saved podcasts/Example Show";

    // Nothing is pre-created: this download is the first one in the vault.
    expect(app.vault.getAbstractFileByPath("RSS Dashboard")).toBeNull();
    expect(app.vault.getAbstractFileByPath(episodeFolder)).toBeNull();

    const file = await service.downloadEpisode(episode);

    expect(app.vault.getAbstractFileByPath("RSS Dashboard")).toBeInstanceOf(
      obsidian.TFolder,
    );
    expect(
      app.vault.getAbstractFileByPath("RSS Dashboard/Saved podcasts"),
    ).toBeInstanceOf(obsidian.TFolder);
    expect(app.vault.getAbstractFileByPath(episodeFolder)).toBeInstanceOf(
      obsidian.TFolder,
    );
    expect(file?.path).toBe(service.getExpectedPath(episode));
    expect(writtenBytes.get(file?.path ?? "")).toBeDefined();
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
    const request = vi.mocked(window.fetch);

    const found = service.findDownloadedEpisode(episode);
    const result = await service.downloadEpisode(episode);

    expect(found).toBe(existing);
    expect(result).toBe(existing);
    expect(request).not.toHaveBeenCalled();
    expect(await app.vault.read(existing)).toBe("existing");
  });

  it("finds and reuses an existing download at its legacy endpoint path", async () => {
    const app = obsidian.App.createMock();
    const service = new PodcastDownloadService(app, () => "Audio");
    await app.vault.createFolder("Audio");
    await app.vault.createFolder("Audio/Example Show");
    const legacyEpisode: FeedItem = {
      ...episode,
      audioUrl: "https://cdn.example.com/audio/episode.php",
      enclosure: {
        url: "https://cdn.example.com/audio/episode.php",
        type: "audio/mpeg",
        length: "1024",
      },
    };
    const legacyPath = legacyExpectedPodcastAudioPath("Audio", legacyEpisode);
    const existing = await app.vault.create(legacyPath, "existing");
    const request = vi.mocked(window.fetch);

    expect(service.findDownloadedEpisode(legacyEpisode)).toBe(existing);
    expect(await service.downloadEpisode(legacyEpisode)).toBe(existing);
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

  describe("a stored copy removed from the vault", () => {
    async function storedEpisode(): Promise<{
      app: obsidian.MockApp;
      service: PodcastDownloadService;
      file: obsidian.TFile;
    }> {
      const app = obsidian.App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      await app.vault.createFolder("Audio");
      await app.vault.createFolder("Audio/Example Show");
      const file = await app.vault.create(
        service.getExpectedPath(episode),
        "audio",
      );
      return { app, service, file };
    }

    it("tells listeners, so every surface drops the local copy", async () => {
      const { app, service, file } = await storedEpisode();
      const listener = vi.fn();
      service.subscribe(listener);
      listener.mockClear();

      app.vault.externalDelete(file.path);

      expect(listener).toHaveBeenCalled();
    });

    it("tells listeners when the stored copy is moved away", async () => {
      const { app, service, file } = await storedEpisode();
      const listener = vi.fn();
      service.subscribe(listener);
      listener.mockClear();

      // The stub's own rename fires nothing (the #1403 ledger records that
      // gap), so the host event a move produces is raised directly: the file
      // leaves the audio folder, so only its old path still matches.
      app.vault.trigger("rename", { path: "Archive/Ep 1.wav" }, file.path);

      expect(listener).toHaveBeenCalled();
    });

    it("tells listeners when the podcast folder itself is removed", async () => {
      const { app, service } = await storedEpisode();
      const listener = vi.fn();
      service.subscribe(listener);
      listener.mockClear();

      // Deleting the folder takes every stored copy with it.
      app.vault.trigger("delete", { path: "Audio" });

      expect(listener).toHaveBeenCalled();
    });

    it("ignores a removal outside the podcast folder", async () => {
      const { app, service } = await storedEpisode();
      const listener = vi.fn();
      service.subscribe(listener);
      await app.vault.createFolder("notes");
      app.vault.externalWrite("notes/other.md", "text");
      listener.mockClear();

      app.vault.externalDelete("notes/other.md");

      expect(listener).not.toHaveBeenCalled();
    });

    it("detaches its vault watcher when the last listener leaves", async () => {
      const { app, service, file } = await storedEpisode();
      const offref = vi.spyOn(app.vault, "offref");
      const stop = service.subscribe(() => {});
      stop();

      // The watcher must go with the last listener, not linger on the vault.
      expect(offref).toHaveBeenCalledTimes(2);

      const listener = vi.fn();
      service.subscribe(listener);
      listener.mockClear();
      app.vault.externalDelete(file.path);

      // A watcher left behind would report the same removal twice.
      expect(listener).toHaveBeenCalledTimes(1);
    });
  });
});

describe("PodcastDownloadService - downloaded-podcasts table", () => {
  function recordWriter(): {
    entries: Map<string, number>;
    record: (path: string, at?: number) => number;
    forgetMany: (paths: readonly string[]) => void;
    paths: () => string[];
  } {
    const entries = new Map<string, number>();
    return {
      entries,
      record: vi.fn((path: string, at = 1_767_000_000_000) => {
        entries.set(path, at);
        return at;
      }),
      paths: () => [],
      forgetMany: vi.fn((paths: readonly string[]) => {
        for (const path of paths) entries.delete(path);
      }),
    };
  }

  async function serviceWithAudio(
    records?: ReturnType<typeof recordWriter>,
  ): Promise<{
    app: obsidian.App;
    service: PodcastDownloadService;
    file: obsidian.TFile;
  }> {
    const app = obsidian.App.createMock();
    const service = new PodcastDownloadService(
      app,
      () => "Audio",
      records as never,
    );
    await app.vault.createFolder("Audio");
    await app.vault.createFolder("Audio/Example Show");
    const file = await app.vault.create(
      service.getExpectedPath(episode),
      "audio",
    );
    return { app, service, file };
  }

  it("records the successful download time of the file it wrote", async () => {
    const app = obsidian.App.createMock();
    const records = recordWriter();
    mockTransferWrites(app, mockBinaryWrites(app));
    vi.mocked(window.fetch).mockResolvedValueOnce(
      streamingResponse([new Uint8Array([1, 2])], { "content-length": "2" }),
    );
    const service = new PodcastDownloadService(
      app,
      () => "Audio",
      records as never,
    );

    const file = await service.downloadEpisode(episode);

    expect(file).not.toBeNull();
    expect(records.record).toHaveBeenCalledWith(file?.path);
    expect(records.entries.get(file?.path ?? "")).toBe(1_767_000_000_000);
  });

  it("queues and restores a file by path without needing its episode", async () => {
    const { service, file } = await serviceWithAudio();
    const other = file.path;

    expect(service.queueDeletePath(other)).toBe(true);

    expect(service.isPathDeletionPending(other)).toBe(true);
    expect(service.pendingDeletePaths()).toEqual([other]);
    expect(service.undoDeletePath(other)).toBe(true);
    expect(service.isPathDeletionPending(other)).toBe(false);
    expect(service.pendingDeletePaths()).toEqual([]);
  });

  it("refuses to queue a path that is not a file in the vault", async () => {
    const { service } = await serviceWithAudio();

    expect(service.queueDeletePath("Audio/Example Show/missing.mp3")).toBe(
      false,
    );
    expect(service.pendingDeletePaths()).toEqual([]);
  });

  it("shares pending state between the table and the episode controls", async () => {
    const { service, file } = await serviceWithAudio();

    expect(service.queueDeletePath(file.path)).toBe(true);
    expect(service.isDeletionPending(episode)).toBe(true);
    expect(service.getAudioFileState(episode)).toBe("deletion-pending");

    expect(service.undoDeleteEpisode(episode)).toBe(true);
    expect(service.isPathDeletionPending(file.path)).toBe(false);
  });

  it("notifies subscribers about a change that has no episode behind it", async () => {
    const { service, file } = await serviceWithAudio();
    const seen: Array<FeedItem | undefined> = [];
    service.subscribe((item) => seen.push(item));

    service.queueDeletePath(file.path);
    service.undoDeletePath(file.path);

    expect(seen).toEqual([undefined, undefined]);
  });

  it("forgets the download time of a file it trashes at unload", async () => {
    const records = recordWriter();
    const { service, file } = await serviceWithAudio(records);
    records.record(file.path);

    service.queueDeletePath(file.path);
    await service.flushPendingDeletions();

    expect(records.forgetMany).toHaveBeenCalledWith([file.path]);
    expect(records.entries.has(file.path)).toBe(false);
  });

  it("keeps the download time of a file whose deletion was undone", async () => {
    const records = recordWriter();
    const { service, file } = await serviceWithAudio(records);
    records.record(file.path);

    service.queueDeletePath(file.path);
    service.undoDeletePath(file.path);
    await service.flushPendingDeletions();

    expect(records.entries.get(file.path)).toBe(1_767_000_000_000);
  });
});

describe("PodcastDownloadService - pending deletions that outlive the session", () => {
  function queueStore(): {
    paths: string[];
    load: () => string[];
    save: (paths: readonly string[]) => void;
  } {
    const state = { paths: [] as string[] };
    return {
      get paths() {
        return state.paths;
      },
      load: () => [...state.paths],
      save: (paths) => {
        state.paths = [...paths];
      },
    };
  }

  async function serviceWithQueue(
    store: ReturnType<typeof queueStore>,
  ): Promise<{
    app: obsidian.App;
    service: PodcastDownloadService;
    path: string;
  }> {
    const app = obsidian.App.createMock();
    const service = new PodcastDownloadService(
      app,
      () => "Audio",
      undefined,
      store as never,
    );
    await app.vault.createFolder("Audio");
    await app.vault.createFolder("Audio/Example Show");
    const file = await app.vault.create(
      service.getExpectedPath(episode),
      "audio",
    );
    return { app, service, path: file.path };
  }

  it("persists a queued delete and finishes it on the next load", async () => {
    const store = queueStore();
    const first = await serviceWithQueue(store);

    expect(first.service.queueDeletePath(first.path)).toBe(true);
    expect(store.paths).toEqual([first.path]);

    // A new session: the in-memory set is empty until the queue is read.
    const next = new PodcastDownloadService(
      first.app,
      () => "Audio",
      undefined,
      store as never,
    );
    expect(next.pendingDeletePaths()).toEqual([first.path]);

    await next.flushPendingDeletions();

    expect(first.app.vault.getAbstractFileByPath(first.path)).toBeNull();
    expect(next.pendingDeletePaths()).toEqual([]);
    expect(store.paths).toEqual([]);
  });

  it("keeps a path the trash refused so the next load can retry it", async () => {
    const store = queueStore();
    const { app, service, path } = await serviceWithQueue(store);
    service.queueDeletePath(path);
    vi.spyOn(app.fileManager, "trashFile").mockRejectedValueOnce(
      new Error("file is locked"),
    );
    vi.spyOn(console, "error").mockImplementation(() => {});

    await service.flushPendingDeletions();

    expect(service.pendingDeletePaths()).toEqual([path]);
    expect(store.paths).toEqual([path]);
    expect(app.vault.getAbstractFileByPath(path)).not.toBeNull();
  });

  it("drops an undone path from the persisted queue", async () => {
    const store = queueStore();
    const { service, path } = await serviceWithQueue(store);
    service.queueDeletePath(path);

    expect(service.undoDeletePath(path)).toBe(true);

    expect(store.paths).toEqual([]);
  });
});

describe("PodcastDownloadService - bulk queueing", () => {
  it("queues a selection with one notification and reports the count", async () => {
    const app = obsidian.App.createMock();
    const service = new PodcastDownloadService(app, () => "Audio");
    await app.vault.createFolder("Audio");
    await app.vault.createFolder("Audio/Example Show");
    const first = await app.vault.create("Audio/Example Show/a.mp3", "a");
    const second = await app.vault.create("Audio/Example Show/b.mp3", "b");
    const listener = vi.fn();
    service.subscribe(listener);
    listener.mockClear();

    const queued = service.queueDeletePaths([
      first.path,
      second.path,
      second.path,
      "Audio/Example Show/missing.mp3",
    ]);

    expect(queued).toBe(2);
    expect(service.pendingDeletePaths()).toEqual([first.path, second.path]);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("skips files that are already queued", async () => {
    const app = obsidian.App.createMock();
    const service = new PodcastDownloadService(app, () => "Audio");
    await app.vault.createFolder("Audio");
    await app.vault.createFolder("Audio/Example Show");
    const file = await app.vault.create("Audio/Example Show/a.mp3", "a");
    service.queueDeletePath(file.path);

    expect(service.queueDeletePaths([file.path])).toBe(0);
    expect(service.pendingDeletePaths()).toEqual([file.path]);
  });
});

describe("PodcastDownloadService - folders that differ only in case (#2139)", () => {
  async function download(app: obsidian.App, folder: string) {
    mockTransferWrites(app, mockBinaryWrites(app));
    vi.mocked(window.fetch).mockResolvedValueOnce(
      streamingResponse([new Uint8Array([1])], { "content-length": "1" }),
    );
    const service = new PodcastDownloadService(app, () => folder);
    const file = await service.downloadEpisode(episode);
    const fileName = service.getExpectedPath(episode).split("/").pop() ?? "";
    return { service, file, fileName };
  }

  it("saves into the configured folder's existing spelling and finds the episode there", async () => {
    const app = obsidian.App.createMock();
    await app.vault.createFolder("Media");
    await app.vault.createFolder("Media/Podcasts");

    const { service, file, fileName } = await download(app, "media/podcasts");

    expect(file?.path).toBe(`Media/Podcasts/Example Show/${fileName}`);
    expect(service.findDownloadedEpisode(episode)).toBe(file);
    expect(service.getAudioFileState(episode)).toBe("available");
    await expect(service.queueDeleteEpisode(episode)).resolves.toBe(true);
    expect(service.isDeletionPending(episode)).toBe(true);
  });

  it("saves into a show folder whose case differs from the feed title", async () => {
    const app = obsidian.App.createMock();
    await app.vault.createFolder("Audio");
    await app.vault.createFolder("Audio/EXAMPLE show");

    const { service, file, fileName } = await download(app, "Audio");

    expect(file?.path).toBe(`Audio/EXAMPLE show/${fileName}`);
    expect(service.findDownloadedEpisode(episode)).toBe(file);
  });

  it("creates the folder as typed where the file system tells the two apart", async () => {
    const app = obsidian.App.createMock();
    // Linux file systems treat "podcasts" and "Podcasts" as different.
    app.vault.caseSensitiveFileSystem = true;
    await app.vault.createFolder("Podcasts");

    const { service, file, fileName } = await download(app, "podcasts");

    expect(file?.path).toBe(`podcasts/Example Show/${fileName}`);
    expect(service.findDownloadedEpisode(episode)).toBe(file);
  });

  it("does not take another folder's files for its own on desktop Linux", async () => {
    vi.spyOn(obsidian.Platform, "isLinux", "get").mockReturnValue(true);
    const app = obsidian.App.createMock();
    app.vault.caseSensitiveFileSystem = true;
    await download(app, "Podcasts");
    const service = new PodcastDownloadService(app, () => "podcasts");

    expect(service.findDownloadedEpisode(episode)).toBeNull();
  });

  it("tells listeners when the stored copy is deleted from that folder", async () => {
    const app = obsidian.App.createMock();
    await app.vault.createFolder("Podcasts");
    const { service, file } = await download(app, "podcasts");
    const listener = vi.fn();
    service.subscribe(listener);

    expect(file?.path).toMatch(/^Podcasts\//);
    app.vault.trigger("delete", file);

    expect(listener).toHaveBeenCalled();
  });
});

describe("downloads left in an earlier audio folder (#2430)", () => {
  async function setup() {
    const app = obsidian.App.createMock();
    await app.vault.createFolder("Old audio");
    await app.vault.createFolder("Old audio/Example Show");
    const file = await app.vault.create(
      expectedPodcastAudioPath("Old audio", episode),
      "",
    );
    const records = new PodcastDownloadRecordStore(app, () => 1000);
    records.record(file.path);
    const service = new PodcastDownloadService(app, () => "New audio", records);
    return { app, file, records, service };
  }

  it("still finds the episode's file", async () => {
    const { file, service } = await setup();
    expect(service.findDownloadedEpisode(episode)?.path).toBe(file.path);
    expect(service.getAudioFileState(episode)).toBe("available");
  });

  it("prefers the copy in the current folder", async () => {
    const { app, service } = await setup();
    await app.vault.createFolder("New audio");
    await app.vault.createFolder("New audio/Example Show");
    const current = await app.vault.create(
      expectedPodcastAudioPath("New audio", episode),
      "",
    );
    expect(service.findDownloadedEpisode(episode)?.path).toBe(current.path);
  });

  it("ignores a same-named file this device did not download", async () => {
    const app = obsidian.App.createMock();
    await app.vault.createFolder("Old audio");
    await app.vault.createFolder("Old audio/Example Show");
    await app.vault.create(expectedPodcastAudioPath("Old audio", episode), "");
    const service = new PodcastDownloadService(
      app,
      () => "New audio",
      new PodcastDownloadRecordStore(app),
    );
    expect(service.findDownloadedEpisode(episode)).toBeNull();
  });

  it("tells listeners when that file is deleted", async () => {
    const { app, file, service } = await setup();
    const listener = vi.fn();
    service.subscribe(listener);
    app.vault.trigger("delete", file);
    expect(listener).toHaveBeenCalled();
  });
});

describe("queued deletions of recorded downloads that move (#2430)", () => {
  function setup(path: string) {
    const records = {
      record: () => 0,
      forgetMany: () => undefined,
      paths: () => ["Keepers/a.mp3", "Older/a.mp3"],
    };
    const queue = { load: () => [path], save: vi.fn() };
    return new PodcastDownloadService(
      obsidian.App.createMock(),
      () => "Audio",
      records,
      queue,
    );
  }

  it("cancels one that leaves the current folder", () => {
    const service = setup("Audio/a.mp3");
    service.followRename("Audio/a.mp3", "Keepers/a.mp3");
    expect(service.pendingDeletePaths()).toEqual([]);
  });

  it("follows one that was already in an earlier folder", () => {
    const service = setup("Old/a.mp3");
    service.followRename("Old/a.mp3", "Older/a.mp3");
    expect(service.pendingDeletePaths()).toEqual(["Older/a.mp3"]);
  });
});
