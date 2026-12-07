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

  it("reports a syntax error without returning partial results", async () => {
    const promise = runner.search([{ key: "a", title: "title" }], "[", "");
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
    await vi.advanceTimersByTimeAsync(250);

    await expect(promise).resolves.toEqual({ kind: "timeout" });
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
