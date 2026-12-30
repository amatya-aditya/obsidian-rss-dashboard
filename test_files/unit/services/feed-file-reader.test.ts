import { App, Platform } from "obsidian";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FeedFileReader } from "../../../src/services/feed-file-reader";

/** The faster way to read feed files on phones and tablets (#2093). */
const PATH = "feeds/a.json";
const parse = (text: string): unknown => JSON.parse(text);

describe("FeedFileReader", () => {
  let app: App;
  let adapterRead: ReturnType<typeof vi.fn>;
  const fetchFile = vi.fn();

  function answer(text: string, status = 200): Response {
    return {
      ok: status === 200,
      status,
      text: () => Promise.resolve(text),
    } as Response;
  }

  function makeReader(): FeedFileReader {
    return new FeedFileReader(app.vault.adapter);
  }

  beforeEach(() => {
    app = new App();
    Platform.isMobileApp = true;
    adapterRead = vi.fn().mockResolvedValue('{"from":"adapter"}');
    Object.assign(app.vault.adapter, {
      read: adapterRead,
      getResourcePath: (path: string) => `http://localhost/file/${path}`,
    });
    fetchFile.mockReset().mockResolvedValue(answer('{"from":"address"}'));
    vi.stubGlobal("fetch", fetchFile);
  });

  afterEach(() => {
    Platform.isMobileApp = false;
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("reads by address in the mobile app, past any cache", async () => {
    const result = await makeReader().read(PATH, parse);

    expect(result).toEqual({
      raw: '{"from":"address"}',
      parsed: { from: "address" },
    });
    expect(fetchFile).toHaveBeenCalledWith(
      `http://localhost/file/${PATH}`,
      expect.objectContaining({ cache: "no-store" }),
    );
    expect(adapterRead).not.toHaveBeenCalled();
  });

  it("uses only the adapter on a computer", async () => {
    Platform.isMobileApp = false;

    const result = await makeReader().read(PATH, parse);

    expect(result.parsed).toEqual({ from: "adapter" });
    expect(fetchFile).not.toHaveBeenCalled();
  });

  it("asks the adapter again for a file that was cut off, and stays with the faster way", async () => {
    fetchFile.mockResolvedValueOnce(answer('{"from":"addr'));
    const reader = makeReader();

    expect((await reader.read(PATH, parse)).parsed).toEqual({
      from: "adapter",
    });
    expect((await reader.read("feeds/b.json", parse)).parsed).toEqual({
      from: "address",
    });
  });

  it("reports a file as damaged only when the adapter's text is damaged too", async () => {
    fetchFile.mockResolvedValue(answer("{ damaged"));
    adapterRead.mockResolvedValue("{ damaged");

    await expect(makeReader().read(PATH, parse)).rejects.toThrow(SyntaxError);
    expect(adapterRead).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["is refused", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["answers with an error", () => Promise.resolve(answer("", 404))],
  ])("stops trying when the address %s", async (_case, respond) => {
    fetchFile.mockImplementation(respond);
    const reader = makeReader();

    await reader.read(PATH, parse);
    const second = await reader.read("feeds/b.json", parse);

    expect(second.parsed).toEqual({ from: "adapter" });
    expect(fetchFile).toHaveBeenCalledTimes(1);
  });

  it("does not wait forever for an address that never answers", async () => {
    vi.useFakeTimers();
    fetchFile.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject(new Error("aborted")),
          );
        }),
    );

    const read = makeReader().read(PATH, parse);
    await vi.advanceTimersByTimeAsync(5_000);

    expect((await read).parsed).toEqual({ from: "adapter" });
  });
});
