import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Scope } from "obsidian";
import { ReaderFind } from "../../../src/components/reader-find-bar";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

installObsidianDomPolyfills();

const ARTICLE = `<p>first feed</p><p>second feed</p>
  <details><summary>More</summary><p>third feed</p></details>`;

function setHtml(element: HTMLElement, html: string): void {
  const { body } = new DOMParser().parseFromString(html, "text/html");
  element.replaceChildren(...Array.from(body.childNodes));
}

describe("ReaderFind", () => {
  let content: HTMLElement;
  let item: object;
  let target: boolean;
  let find: ReaderFind;

  beforeEach(() => {
    // jsdom has no layout, so ranges have no boxes there.
    Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 10, 10);
    Range.prototype.getClientRects = () =>
      [new DOMRect(0, 0, 10, 10)] as unknown as DOMRectList;
    content = document.body
      .createDiv()
      .createDiv({ cls: "rss-reader-content", attr: { tabindex: "-1" } });
    setHtml(content, ARTICLE);
    item = {};
    target = true;
    find = new ReaderFind(() => (target ? { content, item } : null));
  });

  afterEach(() => {
    find.close();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    document.body.empty();
  });

  const bar = () => document.querySelector<HTMLElement>("[role='search']");
  const count = () => bar()?.querySelector("[role='status']")?.textContent;
  const input = () => {
    const element = bar()?.querySelector("input");
    if (!element) throw new Error("find bar is not open");
    return element;
  };
  const type = (query: string) => {
    input().value = query;
    input().dispatchEvent(new Event("input", { bubbles: true }));
  };
  const press = (key: string, options: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent("keydown", {
      key,
      bubbles: true,
      cancelable: true,
      ...options,
    });
    input().dispatchEvent(event);
    return event;
  };

  it("opens above the article with the cursor in it", () => {
    expect(find.open()).toBe(true);
    expect(content.previousElementSibling).toBe(bar());
    expect(document.activeElement).toBe(input());
    expect(count()).toBe("");
  });

  it("counts the matches and moves through them with Enter and Shift+Enter", () => {
    find.open();
    type("feed");
    expect(count()).toBe("1 of 3");
    press("Enter");
    expect(count()).toBe("2 of 3");
    press("Enter", { shiftKey: true });
    press("Enter", { shiftKey: true });
    expect(count()).toBe("3 of 3");
    press("Enter");
    expect(count()).toBe("1 of 3");
  });

  it("has buttons for the previous and next match", () => {
    find.open();
    const button = (name: string) =>
      bar()?.querySelector<HTMLButtonElement>(`[aria-label='${name}']`);
    expect(button("Next match")?.disabled).toBe(true);
    type("feed");
    button("Next match")?.click();
    expect(count()).toBe("2 of 3");
    button("Previous match")?.click();
    expect(count()).toBe("1 of 3");
  });

  it("says when there is no match", () => {
    find.open();
    type("absent");
    expect(count()).toBe("No results");
  });

  it("opens a collapsed section that holds the current match", () => {
    find.open();
    type("third");
    expect(content.querySelector("details")?.open).toBe(true);
  });

  it("closes on Escape, keeps the key from the view and returns the focus", () => {
    content.focus();
    find.open();
    const onKey = vi.fn();
    document.body.addEventListener("keydown", onKey, { once: true });
    expect(press("Escape").defaultPrevented).toBe(true);
    expect(onKey).not.toHaveBeenCalled();
    expect(bar()).toBeNull();
    expect(document.activeElement).toBe(content);
  });

  it("searches again when the article's content changes", async () => {
    find.open();
    type("feed");
    press("Enter");
    setHtml(content, "<p>fetched feed, feed, feed and feed</p>");
    await vi.waitFor(() => expect(count()).toBe("2 of 4"));
  });

  describe("when the layout changes after a search", () => {
    let resized: () => void;
    let matchTop: number;

    beforeEach(() => {
      vi.stubGlobal(
        "ResizeObserver",
        class {
          constructor(callback: () => void) {
            resized = callback;
          }
          observe() {}
          unobserve() {}
          disconnect() {}
        },
      );
      matchTop = 200;
      Range.prototype.getBoundingClientRect = () =>
        new DOMRect(0, matchTop, 10, 10);
      Object.defineProperty(content, "scrollHeight", { value: 2000 });
      Object.defineProperty(content, "clientHeight", { value: 600 });
      setHeight(600);
      find.open();
      type("feed");
      expect(content.scrollTop).toBe(0);
    });

    const setHeight = (height: number) => {
      content.getBoundingClientRect = () => new DOMRect(0, 0, 300, height);
    };

    it("moves the match above the on-screen keyboard", () => {
      setHeight(150);
      resized();
      expect(content.scrollTop).toBe(130);
    });

    it("moves a match that a loaded image pushed out of view", () => {
      matchTop = 900;
      resized();
      expect(content.scrollTop).toBe(605);
    });

    it("leaves the article where the reader scrolled it, until the next search", () => {
      content.dispatchEvent(new Event("touchmove"));
      setHeight(150);
      resized();
      expect(content.scrollTop).toBe(0);

      press("Enter");
      expect(content.scrollTop).toBe(130);
    });
  });

  it("offers the last search again when reopened", () => {
    find.open();
    type("second");
    press("Escape");
    find.open();
    expect(input().value).toBe("second");
    expect(count()).toBe("1 of 1");
  });

  it("starts with the selected text", () => {
    const text = content.querySelector("p")?.firstChild;
    if (!text) throw new Error("no text");
    getSelection()?.setBaseAndExtent(text, 0, text, 5);
    find.open();
    expect(input().value).toBe("first");
  });

  it("stays when the same article is drawn again, and closes for another one", () => {
    find.open();
    type("feed");
    const old = content;
    content = createDiv({ cls: "rss-reader-content" });
    setHtml(content, ARTICLE);
    old.parentElement?.replaceChildren(content);

    find.redrawn(true);
    expect(count()).toBe("1 of 3");
    expect(document.activeElement).toBe(input());

    item = {};
    find.redrawn();
    expect(bar()).toBeNull();
    find.open();
    expect(input().value).toBe("");
  });

  it("claims Ctrl+F only while an article is open", () => {
    const scope = new Scope();
    const register = vi.spyOn(scope, "register");
    find.registerHotkey(scope);
    const [modifiers, key, handler] = register.mock.calls[0] ?? [];
    expect([modifiers, key]).toEqual([["Mod"], "f"]);

    target = false;
    const event = new KeyboardEvent("keydown", { key: "f", ctrlKey: true });
    expect(handler?.(event, {} as never)).toBeUndefined();
    target = true;
    expect(handler?.(event, {} as never)).toBe(false);
    expect(bar()).not.toBeNull();
  });

  describe("match colors", () => {
    it("shares the window's highlights and removes only its own matches", () => {
      const registry = new Map<string, Set<Range>>();
      vi.stubGlobal("CSS", { highlights: registry });
      vi.stubGlobal("Highlight", class extends Set<Range> {});
      const foreign = document.createRange();

      find.open();
      type("feed");
      const all = registry.get("rss-reader-find");
      const current = registry.get("rss-reader-find-current");
      all?.add(foreign);
      expect(all?.size).toBe(4);
      expect(current?.size).toBe(1);
      press("Enter");
      expect(current?.size).toBe(1);

      find.close();
      expect([...(all ?? [])]).toEqual([foreign]);
      expect(current?.size).toBe(0);
    });

    it("marks the current match with a box where highlights are missing", () => {
      const boxes = () => content.querySelectorAll(".rss-reader-find-box");
      find.open();
      type("feed");
      expect(boxes()).toHaveLength(1);
      press("Enter");
      expect(boxes()).toHaveLength(1);
      find.close();
      expect(boxes()).toHaveLength(0);
    });
  });
});
