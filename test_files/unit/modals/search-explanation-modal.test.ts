import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "obsidian";
import { SearchExplanationModal } from "../../../src/modals/search-explanation-modal";
import type {
  SearchWorker,
  SearchWorkerFactory,
  SearchWorkerMessageEvent,
} from "../../../src/utils/article-regex-search-worker";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

installObsidianDomPolyfills();

afterEach(() => {
  document.body.empty();
});

function immediateWorkerFactory(): SearchWorkerFactory {
  return () => {
    const worker: SearchWorker = {
      onmessage: null,
      onerror: null,
      postMessage(message) {
        const request = message as {
          entries: Array<{ title: string }>;
          pattern: string;
          flags: string;
        };
        const expression = new RegExp(request.pattern, request.flags);
        const matchedIndexes = request.entries.flatMap((entry, index) =>
          expression.test(entry.title) ? [index] : [],
        );
        worker.onmessage?.({
          data: { matchedIndexes },
        } as SearchWorkerMessageEvent);
      },
      terminate: vi.fn(),
    };
    return worker;
  };
}

describe("SearchExplanationModal", () => {
  it("shows the exact query, announces progress, then displays the count", async () => {
    const opener = document.body.createEl("button", { text: "Explain search" });
    opener.focus();
    const modal = new SearchExplanationModal(
      new App(),
      {
        surface: "dashboard",
        query: "/OpenAI/i",
        scope: "page",
        targets: [
          {
            key: "one",
            value: "OpenAI launches a tool",
            group: "articles",
            plainMatch: false,
          },
          {
            key: "two",
            value: "Another article",
            group: "articles",
            plainMatch: false,
          },
        ],
      },
      immediateWorkerFactory(),
    );

    modal.open();
    expect(modal.containerEl.getAttribute("role")).toBe("dialog");
    expect(modal.containerEl.getAttribute("aria-modal")).toBe("true");
    expect(modal.contentEl.textContent).toContain("/OpenAI/i");
    expect(modal.contentEl.textContent).toContain("Counting matches…");
    await vi.waitFor(() =>
      expect(modal.contentEl.textContent).toContain("Articles: 1"),
    );
    expect(modal.contentEl.querySelector('[role="status"]')?.textContent).toBe(
      "Count complete. Articles: 1.",
    );

    const escape = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    modal.containerEl.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(opener);
    expect(modal.contentEl.textContent).toBe("");
  });

  it("tells Dashboard users that plain search matches the whole query", () => {
    const modal = new SearchExplanationModal(
      new App(),
      { surface: "dashboard", query: "chip AI", scope: "page", targets: [] },
      immediateWorkerFactory(),
    );

    modal.open();

    expect(modal.contentEl.textContent).toContain(
      "The whole query must appear in the article title, as typed apart from case.",
    );
    modal.close();
  });

  it("cancels regex work when closed and never renders a late count", async () => {
    const terminate = vi.fn();
    const pendingWorker: SearchWorkerFactory = () => {
      return {
        onmessage: null,
        onerror: null,
        postMessage() {},
        terminate,
      };
    };
    const modal = new SearchExplanationModal(
      new App(),
      {
        surface: "sidebar",
        query: "feed:/example/i",
        targets: [
          {
            key: "feed",
            value: "Example feed",
            group: "feeds",
            plainMatch: false,
          },
        ],
      },
      pendingWorker,
    );
    modal.open();
    modal.close();

    expect(terminate).toHaveBeenCalledOnce();
    expect(modal.contentEl.textContent).toBe("");
    await Promise.resolve();
    expect(modal.contentEl.textContent).toBe("");
  });
});
