import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ArticleRegexSearchWorkerRunner,
  type SearchWorkerFactory,
} from "../../../src/utils/article-regex-search-worker";

interface ControlledWorker {
  onmessage: ((event: MessageEvent) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  postMessage(message: unknown): void;
  terminate(): void;
  postMessageSpy: (message: unknown) => void;
  terminateSpy: () => void;
}

function createControlledWorker(): ControlledWorker {
  return {
    onmessage: null,
    onerror: null,
    postMessageSpy: vi.fn(),
    terminateSpy: vi.fn(),
    postMessage(message: unknown) {
      this.postMessageSpy(message);
    },
    terminate() {
      this.terminateSpy();
    },
  };
}

describe("ArticleRegexSearchWorkerRunner", () => {
  let worker: ControlledWorker;
  let runner: ArticleRegexSearchWorkerRunner;

  beforeEach(() => {
    vi.useFakeTimers();
    worker = createControlledWorker();
    const factory: SearchWorkerFactory = () => worker;
    runner = new ArticleRegexSearchWorkerRunner(window, 250, factory);
  });

  it("returns only the complete set of matched article keys", async () => {
    const promise = runner.search(
      [
        { key: "a", title: "YouTube video" },
        { key: "b", title: "Podcast episode" },
      ],
      "video|episode",
      "i",
    );
    worker.onmessage?.({
      data: { matchedIndexes: [0, 1, 90] },
    } as MessageEvent);

    await expect(promise).resolves.toEqual({
      kind: "matches",
      keys: ["a", "b"],
    });
    expect(worker.terminateSpy).toHaveBeenCalledOnce();
  });

  it("reports a malformed pattern's syntax error without starting a worker", async () => {
    const factory = vi.fn(() => worker);
    runner = new ArticleRegexSearchWorkerRunner(window, 250, factory);

    const search = runner.search(
      [
        { key: "a", title: "lantern festival" },
        { key: "b", title: "unrelated" },
      ],
      "lantern[",
      "i",
    );
    // Race the search with the deadline: a syntax error that only arrives when
    // the worker answers would settle as a timeout instead (#1931).
    const outcome = await Promise.race([
      search.then((result) => ({ result })),
      vi.advanceTimersByTimeAsync(250).then(() => ({ deadlinePassed: true })),
    ]);

    expect(outcome).toEqual({
      result: {
        kind: "invalid",
        message: expect.stringContaining("Unterminated character class"),
      },
    });
    expect(factory).not.toHaveBeenCalled();
  });

  it("reports an error a worker reports without returning partial results", async () => {
    const promise = runner.search([{ key: "a", title: "title" }], "title", "");
    worker.onmessage?.({
      data: { error: "Invalid regular expression" },
    } as MessageEvent);

    await expect(promise).resolves.toEqual({
      kind: "invalid",
      message: "Invalid regular expression",
    });
    expect(worker.terminateSpy).toHaveBeenCalledOnce();
  });

  it("terminates a worker when the 250 ms deadline expires", async () => {
    const promise = runner.search([], "slow", "");
    await vi.advanceTimersByTimeAsync(249);
    await expect(
      Promise.race([promise, Promise.resolve("still waiting")]),
    ).resolves.toBe("still waiting");

    await vi.advanceTimersByTimeAsync(1);

    await expect(promise).resolves.toEqual({ kind: "timeout" });
    expect(worker.terminateSpy).toHaveBeenCalledOnce();
  });

  it("keeps a valid pattern's matches when the worker answers before the deadline", async () => {
    const promise = runner.search(
      [{ key: "a", title: "Lantern" }],
      "lantern",
      "i",
    );
    await vi.advanceTimersByTimeAsync(200);
    worker.onmessage?.({ data: { matchedIndexes: [0] } } as MessageEvent);

    await expect(promise).resolves.toEqual({ kind: "matches", keys: ["a"] });
    expect(worker.terminateSpy).toHaveBeenCalledOnce();
  });

  it("cancels an older request and ignores its later response", async () => {
    const workers: ControlledWorker[] = [];
    const factory: SearchWorkerFactory = () => {
      const next = createControlledWorker();
      workers.push(next);
      return next;
    };
    runner = new ArticleRegexSearchWorkerRunner(window, 250, factory);

    const olderPromise = runner.search([], "first", "");
    const newerPromise = runner.search([], "second", "");
    workers[0]?.onmessage?.({ data: { matchedIndexes: [] } } as MessageEvent);
    workers[1]?.onmessage?.({ data: { matchedIndexes: [] } } as MessageEvent);

    await expect(olderPromise).resolves.toEqual({ kind: "cancelled" });
    await expect(newerPromise).resolves.toEqual({ kind: "matches", keys: [] });
    expect(workers[0]?.terminateSpy).toHaveBeenCalledOnce();
  });
});
