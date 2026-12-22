export const ARTICLE_REGEX_SEARCH_TIMEOUT_MS = 250;

export interface ArticleRegexSearchEntry {
  key: string;
  title: string;
}

export type ArticleRegexSearchResult =
  | { kind: "matches"; keys: string[] }
  | { kind: "invalid"; message: string }
  | { kind: "timeout" }
  | { kind: "cancelled" };

export interface SearchWorkerMessageEvent extends MessageEvent {
  data: { matchedIndexes?: number[]; error?: string };
}

export interface SearchWorker {
  onmessage: ((event: SearchWorkerMessageEvent) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  postMessage(message: unknown): void;
  terminate(): void;
}

type WorkerWindow = Window & {
  Blob: typeof Blob;
  URL: typeof URL;
  Worker: typeof Worker;
};

export type SearchWorkerFactory = () => SearchWorker;

const WORKER_SOURCE = `
self.onmessage = (event) => {
  const { entries, pattern, flags } = event.data;
  try {
    const expression = new RegExp(pattern, flags);
    const matchedIndexes = [];
    for (let index = 0; index < entries.length; index += 1) {
      if (expression.test(entries[index].title)) matchedIndexes.push(index);
    }
    self.postMessage({ matchedIndexes });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};`;

/**
 * Compiles the pattern on the calling thread before a worker exists. Compiling
 * only reads the syntax: the backtracking a deadline has to guard against
 * happens while matching, never here. Doing it before the worker round trip
 * keeps a malformed pattern's syntax error independent of the worker's
 * start-up latency, which can exceed the deadline on a loaded machine (#1931).
 * Returns the engine's message, or null when the pattern compiles.
 */
export function findPatternSyntaxError(
  pattern: string,
  flags: string,
): string | null {
  try {
    // The call form compiles exactly like `new RegExp` and throws the same
    // SyntaxError; the compiled expression is deliberately not kept because the
    // worker compiles its own private copy to match off the view thread.
    RegExp(pattern, flags);
    return null;
  } catch (error) {
    return error instanceof Error
      ? error.message
      : "Invalid regular expression.";
  }
}

function createBrowserSearchWorker(view: Window): SearchWorker {
  const browserWindow = view as WorkerWindow;
  const blob = new browserWindow.Blob([WORKER_SOURCE], {
    type: "text/javascript",
  });
  const url = browserWindow.URL.createObjectURL(blob);
  let worker: SearchWorker;
  try {
    worker = new browserWindow.Worker(url) as SearchWorker;
  } finally {
    browserWindow.URL.revokeObjectURL(url);
  }
  return worker;
}

/** Runs every regex match off the view thread and terminates at the deadline. */
export class ArticleRegexSearchWorkerRunner {
  private activeWorker: SearchWorker | null = null;
  private activeTimeout: number | null = null;
  private activeResolve: ((result: ArticleRegexSearchResult) => void) | null =
    null;

  constructor(
    private readonly view: Window,
    private readonly timeoutMs = ARTICLE_REGEX_SEARCH_TIMEOUT_MS,
    private readonly workerFactory?: SearchWorkerFactory,
  ) {}

  public search(
    entries: ArticleRegexSearchEntry[],
    pattern: string,
    flags: string,
  ): Promise<ArticleRegexSearchResult> {
    this.cancel();

    // A pattern that cannot compile never reaches the worker, so its syntax
    // error cannot race the deadline and read as a timeout.
    const syntaxError = findPatternSyntaxError(pattern, flags);
    if (syntaxError !== null) {
      return Promise.resolve({ kind: "invalid", message: syntaxError });
    }

    return new Promise((resolve) => {
      let worker: SearchWorker;
      try {
        worker = this.workerFactory?.() ?? createBrowserSearchWorker(this.view);
      } catch (error) {
        resolve({
          kind: "invalid",
          message:
            error instanceof Error
              ? error.message
              : "Regular expression search could not start.",
        });
        return;
      }

      this.activeWorker = worker;
      this.activeResolve = resolve;
      const finish = (result: ArticleRegexSearchResult) => {
        if (this.activeWorker !== worker) return;
        this.clearActive();
        worker.terminate();
        resolve(result);
      };
      worker.onmessage = (event: SearchWorkerMessageEvent) => {
        if (event.data.error) {
          finish({ kind: "invalid", message: event.data.error });
          return;
        }
        const indexes = event.data.matchedIndexes ?? [];
        finish({
          kind: "matches",
          keys: indexes
            .map((index) => entries[index]?.key)
            .filter((key): key is string => key !== undefined),
        });
      };
      worker.onerror = (event) => {
        finish({
          kind: "invalid",
          message: event.message || "Regular expression search failed.",
        });
      };
      this.activeTimeout = this.view.setTimeout(
        () => finish({ kind: "timeout" }),
        this.timeoutMs,
      );
      worker.postMessage({ entries, pattern, flags });
    });
  }

  public cancel(): void {
    const worker = this.activeWorker;
    if (!worker) return;
    const resolve = this.activeResolve;
    this.clearActive();
    worker.terminate();
    resolve?.({ kind: "cancelled" });
  }

  private clearActive(): void {
    if (this.activeTimeout !== null) {
      this.view.clearTimeout(this.activeTimeout);
      this.activeTimeout = null;
    }
    this.activeWorker = null;
    this.activeResolve = null;
  }
}
