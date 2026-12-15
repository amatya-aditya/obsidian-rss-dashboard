import { describe, expect, it, vi } from "vitest";
import {
  createFreshRssHttpClient,
  FreshRssRequestCancelledError,
} from "../../../src/services/freshrss-request-url-client";

describe("FreshRSS requestUrl adapter", () => {
  it("uses non-throwing Obsidian requests without forwarding the AbortSignal", async () => {
    const invokeRequestUrl = vi.fn(async () => ({ status: 200, text: "ok" }));
    const client = createFreshRssHttpClient(invokeRequestUrl);
    const controller = new AbortController();

    await expect(
      client.request({
        url: "https://reader.example.test/reader/api/0/token",
        method: "GET",
        signal: controller.signal,
      }),
    ).resolves.toEqual({ status: 200, text: "ok" });
    expect(invokeRequestUrl).toHaveBeenCalledWith({
      url: "https://reader.example.test/reader/api/0/token",
      method: "GET",
      throw: false,
    });
  });

  it("rejects an in-flight request when its operation is stopped", async () => {
    const invokeRequestUrl = vi.fn(
      () => new Promise<{ status: number; text: string }>(() => {}),
    );
    const client = createFreshRssHttpClient(invokeRequestUrl);
    const controller = new AbortController();
    const request = client.request({
      url: "https://reader.example.test/reader/api/0/token",
      method: "GET",
      signal: controller.signal,
    });

    controller.abort();

    await expect(request).rejects.toBeInstanceOf(FreshRssRequestCancelledError);
  });
});
