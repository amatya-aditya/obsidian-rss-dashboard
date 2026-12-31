import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../src/utils/platform-utils", () => ({
  robustFetch: vi.fn(),
  robustFetchDetailed: vi.fn(),
  ensureUtf8Meta: (html: string) => html,
}));

import { robustFetchDetailed } from "../../../src/utils/platform-utils";
import { fetchWithProxyFallbackDetailed } from "../../../src/utils/fetch-helpers";

const detailedMock = vi.mocked(robustFetchDetailed);
const ARTICLE = `<html><head><title>T</title></head><body><article><p>${"Real article text. ".repeat(40)}</p></article></body></html>`;
const PAGE = "https://example.com/a?b=1";

describe("full-article proxy address (#2145)", () => {
  beforeEach(() => {
    detailedMock.mockReset();
    detailedMock
      .mockResolvedValueOnce({ text: "", status: 200 })
      .mockResolvedValue({ text: ARTICLE, status: 200 });
  });

  it.each([
    [
      "https://cors.isomorphic-git.org/",
      `https://cors.isomorphic-git.org/${PAGE}`,
    ],
    [
      "https://thingproxy.freeboard.io/fetch/",
      `https://thingproxy.freeboard.io/fetch/${encodeURIComponent(PAGE)}`,
    ],
    [
      "https://proxy.example/get/",
      `https://proxy.example/get/${encodeURIComponent(PAGE)}`,
    ],
  ])("keeps the trailing slash of %s", async (prefix, expected) => {
    await fetchWithProxyFallbackDetailed(PAGE, prefix);
    expect(detailedMock.mock.calls[1]?.[0]).toBe(expected);
  });
});
