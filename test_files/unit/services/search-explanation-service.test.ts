import { describe, expect, it } from "vitest";
import { SearchExplanationService } from "../../../src/services/search-explanation-service";
import type {
  SearchWorker,
  SearchWorkerFactory,
  SearchWorkerMessageEvent,
} from "../../../src/utils/article-regex-search-worker";

const regexWorkerFactory: SearchWorkerFactory = () => {
  const worker: SearchWorker = {
    onmessage: null,
    onerror: null,
    postMessage(message) {
      const request = message as {
        entries: Array<{ title: string }>;
        pattern: string;
        flags: string;
      };
      try {
        const expression = new RegExp(request.pattern, request.flags);
        const matchedIndexes = request.entries.flatMap((entry, index) =>
          expression.test(entry.title) ? [index] : [],
        );
        worker.onmessage?.({
          data: { matchedIndexes },
        } as SearchWorkerMessageEvent);
      } catch (error) {
        worker.onmessage?.({
          data: {
            error: error instanceof Error ? error.message : String(error),
          },
        } as SearchWorkerMessageEvent);
      }
    },
    terminate() {},
  };
  return worker;
};

describe("SearchExplanationService", () => {
  it("describes the exact regex syntax before counting", () => {
    const service = new SearchExplanationService(window);

    expect(
      service.describe({
        surface: "sidebar",
        query: "/OpenAI/i",
        targets: [],
      }),
    ).toMatchObject({
      state: "ready",
      query: "/OpenAI/i",
      mode: "regex",
      pattern: "OpenAI",
      flags: "i",
      targetDomain: "Feeds, folders/paths, and tags",
    });
  });

  it("does not present an unsupported Sidebar prefix as a resolved qualifier", () => {
    const service = new SearchExplanationService(window);

    const description = service.describe({
      surface: "sidebar",
      query: "author:OpenAI",
      targets: [],
    });

    expect(description).toMatchObject({
      state: "ready",
      mode: "plain",
      targetDomain: "Feeds, folders/paths, and tags",
    });
    expect(description.qualifier).toBeUndefined();
  });

  it("counts plain matches by Sidebar type from the owner's own rules", async () => {
    const service = new SearchExplanationService(window);

    const result = await service.explain({
      surface: "sidebar",
      query: "OpenAI",
      targets: [
        {
          key: "feed-1",
          value: "OpenAI blog",
          group: "feeds",
          plainMatch: true,
        },
        {
          key: "feed-2",
          value: "A different feed",
          group: "feeds",
          plainMatch: false,
        },
      ],
    });

    expect(result).toMatchObject({
      state: "complete",
      mode: "plain",
      query: "OpenAI",
      targetDomain: "Feeds, folders/paths, and tags",
      counts: { feeds: 1, folders: 0, tags: 0 },
    });
  });

  it("counts regex values by Sidebar type and resolves a qualifier", async () => {
    const service = new SearchExplanationService(
      window,
      250,
      regexWorkerFactory,
    );

    const result = await service.explain({
      surface: "sidebar",
      query: "tag:/^saved$/i",
      targets: [
        {
          key: "tag-1",
          value: "Saved",
          group: "tags",
          plainMatch: false,
        },
        {
          key: "tag-2",
          value: "Research",
          group: "tags",
          plainMatch: false,
        },
        {
          key: "feed-1",
          value: "Saved articles",
          group: "feeds",
          plainMatch: false,
        },
      ],
    });

    expect(result).toMatchObject({
      state: "complete",
      mode: "regex",
      query: "tag:/^saved$/i",
      pattern: "^saved$",
      flags: "i",
      qualifier: "tag:",
      targetDomain: "Tags and article tags",
      counts: { feeds: 0, folders: 0, tags: 1 },
    });
  });

  it("does not report a count for empty or invalid queries", async () => {
    const service = new SearchExplanationService(
      window,
      250,
      regexWorkerFactory,
    );

    const empty = await service.explain({
      surface: "sidebar",
      query: "  ",
      targets: [],
    });
    const invalid = await service.explain({
      surface: "sidebar",
      query: "//",
      targets: [],
    });

    expect(empty).toMatchObject({
      state: "empty",
      message: expect.any(String),
    });
    expect(empty).not.toHaveProperty("counts");
    expect(invalid).toMatchObject({ state: "invalid", mode: "regex" });
    expect(invalid).not.toHaveProperty("counts");
  });

  it("never reports a partial count after a regex timeout", async () => {
    const neverResponds: SearchWorkerFactory = () => ({
      onmessage: null,
      onerror: null,
      postMessage() {},
      terminate() {},
    });
    const service = new SearchExplanationService(window, 1, neverResponds);

    const result = await service.explain({
      surface: "sidebar",
      query: "/OpenAI/",
      targets: [
        {
          key: "feed-1",
          value: "OpenAI news",
          group: "feeds",
          plainMatch: false,
        },
      ],
    });

    expect(result).toMatchObject({
      state: "timeout",
      mode: "regex",
      message: expect.stringContaining("timed out"),
    });
    expect(result).not.toHaveProperty("counts");
  });
});
