import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Platform } from "obsidian";
import * as ObsidianStubs from "../../stubs/obsidian";
import type {
  DisplaySettings,
  FeedItem,
  RssDashboardSettings,
} from "../../../src/types/types";
import { buildArticle, createArticleListHarness } from "./article-list-harness";

const originalIsMobile = Platform.isMobile;

function setup(
  display: Partial<DisplaySettings> = {},
  options: {
    article?: Partial<FeedItem>;
    viewStyle?: RssDashboardSettings["viewStyle"];
    /** Mimics a filter that the article no longer matches after an update. */
    leavesList?: boolean;
    readOnly?: boolean;
  } = {},
) {
  const article = buildArticle({
    guid: "1",
    title: "One",
    ...options.article,
  });
  const onArticleClick = vi.fn();
  const onArticleUpdate = vi.fn(
    (target: FeedItem, updates: Partial<FeedItem>) => {
      Object.assign(target, updates);
      if (options.leavesList) h.list.removeArticleInPlace("1");
      else h.list.updateArticleInPlace(target);
    },
  );
  const h = createArticleListHarness({
    settings: {
      viewStyle: options.viewStyle ?? "list",
      articleGroupBy: "none",
      display: { listDensity: "compact", ...display },
    },
    articles: [article],
    showFeedSource: true,
    callbacks: {
      onArticleClick,
      onArticleUpdate,
      isReadOnlyStorage: () => options.readOnly ?? false,
    },
  });
  if (!h.container.isConnected) document.body.appendChild(h.container);
  h.list.render();
  const row = h.getArticleEl("1");
  if (!row) throw new Error("Expected the article row");
  return { h, row, article, onArticleClick, onArticleUpdate };
}

function pointer(el: Element, type: string, x: number, y = 10): void {
  el.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerType: "touch",
      isPrimary: true,
      pointerId: 1,
      clientX: x,
      clientY: y,
    }),
  );
}

function swipe(row: Element, dx: number, dy = 0): void {
  pointer(row, "pointerdown", 200);
  pointer(row, "pointermove", 200 + dx / 2, 10 + dy / 2);
  pointer(row, "pointermove", 200 + dx, 10 + dy);
  pointer(row, "pointerup", 200 + dx, 10 + dy);
  row.dispatchEvent(
    new MouseEvent("click", { bubbles: true, cancelable: true }),
  );
  vi.advanceTimersByTime(300);
}

describe("compact list rows and row gestures (#2292)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    Platform.isMobile = true;
    ObsidianStubs.Menu.lastItems = [];
  });

  afterEach(() => {
    Platform.isMobile = originalIsMobile;
    document.body.empty();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("keeps today's row when the density is comfortable", () => {
    const { row } = setup({ listDensity: "comfortable" });

    expect(row.querySelector(".rss-dashboard-article-grid")).not.toBeNull();
    expect(row.classList.contains("rss-dashboard-compact-row")).toBe(false);
  });

  it("shows the star apart from the other buttons, with title, tags, preview and time", () => {
    const { row } = setup(
      {},
      { article: { tags: [{ name: "Later", color: "#ff0000" }] } },
    );
    const text = (selector: string) => row.querySelector(selector)?.textContent;

    expect(
      row.querySelector(
        ".rss-dashboard-compact-star .rss-dashboard-star-toggle",
      ),
    ).not.toBeNull();
    const actions = row.querySelector(".rss-dashboard-compact-actions");
    expect(actions?.querySelectorAll("button")).toHaveLength(3);
    expect(actions?.querySelector(".rss-dashboard-star-toggle")).toBeNull();
    expect(text(".rss-dashboard-article-title")).toBe("One");
    expect(text(".rss-dashboard-tag-container")).toBe("Later");
    expect(text(".rss-dashboard-compact-preview")).toBe("desc");
    expect(text(".rss-dashboard-article-source")).toBe("Feed");
    expect(text(".rss-dashboard-compact-time")).not.toBe("");
  });

  it("adds tag chips between the title and the preview when an article gets its first tag", () => {
    const { h, row, article } = setup();

    h.list.updateArticleInPlace({
      ...article,
      tags: [{ name: "Later", color: "#ff0000" }],
    });

    const main = row.querySelector(".rss-dashboard-compact-main");
    expect(
      Array.from(main?.children ?? []).map((el) => el.classList[0]),
    ).toEqual([
      "rss-dashboard-article-title",
      "rss-dashboard-tag-container",
      "rss-dashboard-compact-preview",
    ]);
  });

  it("shows an icon for each state of the article", () => {
    const { row } = setup({}, { article: { read: true, saved: true } });
    const labels = Array.from(
      row.querySelectorAll(".rss-dashboard-compact-marks [role=img]"),
    ).map((el) => el.getAttribute("aria-label"));

    expect(labels.slice(0, 3)).toEqual(["Starred", "Read", "Saved"]);
    expect(row.classList.contains("read")).toBe(true);
    expect(row.classList.contains("saved")).toBe(true);
  });

  it("shows one icon per tag in its color, and follows a tag change", () => {
    const tag = (name: string, color: string) => ({ name, color });
    const tags = [
      tag("Red", "#ff0000"),
      tag("Blue", "#0000ff"),
      tag("Green", "#00ff00"),
    ];
    const { h, row, article } = setup({}, { article: { tags } });
    const group = row.querySelector(".rss-dashboard-compact-tag-marks");
    const colors = () =>
      Array.from(
        group?.querySelectorAll<HTMLElement>(
          ".rss-dashboard-compact-tag-mark",
        ) ?? [],
      ).map((el) => el.style.getPropertyValue("--tag-color"));

    expect(colors()).toEqual(["#ff0000", "#0000ff", "#00ff00"]);
    expect(group?.getAttribute("aria-label")).toBe("Tags: Red, Blue, Green");
    expect(group?.textContent).toBe("");

    h.list.updateArticleInPlace({
      ...article,
      tags: [...tags, ...["4", "5", "6"].map((name) => tag(name, "#ffffff"))],
    });
    expect(colors()).toHaveLength(4);
    expect(group?.textContent).toBe("+2");

    h.list.updateArticleInPlace({ ...article, tags: [] });
    expect(group?.childNodes).toHaveLength(0);
  });

  it("marks how much room the tag names need, and follows a tag change", () => {
    const tags = (...names: string[]) =>
      names.map((name) => ({ name, color: "#ffffff" }));
    const { h, row, article } = setup({}, { article: { tags: tags("Saved") } });
    expect(row.dataset.tagWidth).toBe("small");

    const cases: [string[], string][] = [
      [["Saved", "Video"], "medium"],
      [["Saved", "Video", "Podcast"], "large"],
      [["Saved", "Read later", "Video"], "x-large"],
      [["AI", "ML", "JS"], "medium"],
      [[], "small"],
    ];
    for (const [names, width] of cases) {
      h.list.updateArticleInPlace({ ...article, tags: tags(...names) });
      expect(row.dataset.tagWidth, names.join(", ")).toBe(width);
    }
  });

  it.each([
    [true, 0],
    [false, 1],
  ])(
    "leaves a swipe from the row's edge to the panels only while they swipe (%s)",
    (swipeBetweenPanels, updates) => {
      vi.stubGlobal("innerWidth", 390);
      const { row, onArticleUpdate } = setup({ swipeBetweenPanels });
      row.getBoundingClientRect = () => new DOMRect(0, 0, 230, 58);

      // The helper starts at x = 200, inside the right edge of a 230px panel.
      swipe(row, -90);
      expect(onArticleUpdate).toHaveBeenCalledTimes(updates);

      row.getBoundingClientRect = () => new DOMRect(0, 0, 390, 58);
      swipe(row, -90);
      expect(onArticleUpdate).toHaveBeenCalledTimes(updates + 1);
      vi.unstubAllGlobals();
    },
  );

  it("toggles read on a swipe right and the star on a swipe left, without opening the article", () => {
    const { row, article, onArticleUpdate, onArticleClick } = setup();

    swipe(row, 90);
    expect(onArticleUpdate).toHaveBeenLastCalledWith(
      article,
      { read: true },
      false,
    );
    swipe(row, 90);
    expect(onArticleUpdate).toHaveBeenLastCalledWith(
      article,
      { read: false },
      false,
    );
    swipe(row, -90);
    expect(onArticleUpdate).toHaveBeenLastCalledWith(
      article,
      { starred: true },
      false,
    );
    expect(onArticleUpdate).toHaveBeenCalledTimes(3);
    expect(onArticleClick).not.toHaveBeenCalled();
    expect(row.querySelector(".rss-dashboard-row-swipe-panel")).toBeNull();
  });

  it("names the action while dragging and marks the point where letting go runs it", () => {
    const { row } = setup();
    pointer(row, "pointerdown", 200);
    pointer(row, "pointermove", 260);
    const panel = () => row.querySelector(".rss-dashboard-row-swipe-panel");

    expect(panel()?.textContent).toBe("Read");
    expect(panel()?.classList.contains("is-armed")).toBe(false);
    pointer(row, "pointermove", 272);
    expect(panel()?.classList.contains("is-armed")).toBe(true);
    pointer(row, "pointermove", 120);
    expect(panel()?.textContent).toBe("Star");
  });

  it("changes nothing on a short swipe, a scroll or a cancelled touch", () => {
    const { row, onArticleUpdate, onArticleClick } = setup();

    swipe(row, 71);
    swipe(row, 90, 200);
    pointer(row, "pointerdown", 200);
    pointer(row, "pointermove", 290);
    pointer(row, "pointercancel", 290);
    vi.advanceTimersByTime(300);

    expect(onArticleUpdate).not.toHaveBeenCalled();
    // The scroll ends without a click in a real browser; the test sends one.
    expect(onArticleClick).toHaveBeenCalledTimes(1);
  });

  it.each<[Partial<DisplaySettings>, boolean, boolean, boolean]>([
    [{ articleRowSwipes: "compact" }, true, false, true],
    [
      { articleRowSwipes: "compact", listDensity: "comfortable" },
      true,
      false,
      false,
    ],
    [
      { articleRowSwipes: "all", listDensity: "comfortable" },
      true,
      false,
      true,
    ],
    [{ articleRowSwipes: "off" }, true, false, false],
    [{ articleRowSwipes: "all" }, false, false, false],
    [{ articleRowSwipes: "all" }, true, true, false],
  ])(
    "with %j, mobile %s and read-only storage %s, row swipes are %s",
    (display, isMobile, readOnly, expected) => {
      Platform.isMobile = isMobile;
      const { row, onArticleUpdate } = setup(display, { readOnly });

      swipe(row, 90);

      expect(onArticleUpdate).toHaveBeenCalledTimes(expected ? 1 : 0);
    },
  );

  it("offers Undo only when the swipe takes the row out of the list", () => {
    const debug = vi.spyOn(console, "debug").mockImplementation(() => {});
    const notices = () =>
      debug.mock.calls
        .filter(([label]) => label === "[Stub Notice]")
        .map(([, message]) => message as DocumentFragment);

    swipe(setup().row, 90);
    expect(notices()).toHaveLength(0);

    const { row, article, onArticleUpdate } = setup({}, { leavesList: true });
    const undoButtons: HTMLButtonElement[] = [];
    const original = window.createFragment.bind(window);
    vi.spyOn(window, "createFragment").mockImplementation((build) => {
      const fragment = original(build);
      undoButtons.push(...Array.from(fragment.querySelectorAll("button")));
      return fragment;
    });
    swipe(row, 90);
    expect(notices()).toHaveLength(1);
    undoButtons[0]?.click();
    expect(onArticleUpdate).toHaveBeenLastCalledWith(
      article,
      { read: false },
      false,
    );
  });

  it.each(["list", "card", "feed"] as const)(
    "opens the article menu once after a 400 ms press in %s view, without opening the article",
    (viewStyle) => {
      const { row, onArticleClick } = setup({}, { viewStyle });
      const show = vi.spyOn(ObsidianStubs.Menu.prototype, "showAtMouseEvent");

      pointer(row, "pointerdown", 200);
      vi.advanceTimersByTime(399);
      expect(show).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(show).toHaveBeenCalledTimes(1);

      // Obsidian and Android send their own contextmenu later in the press.
      row.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
      );
      pointer(row, "pointerup", 200);
      row.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true }),
      );
      expect(show).toHaveBeenCalledTimes(1);
      expect(onArticleClick).not.toHaveBeenCalled();
    },
  );

  it("does not swipe after the menu opened, and does not open the menu during a swipe", () => {
    const { row, onArticleUpdate } = setup();
    const show = vi.spyOn(ObsidianStubs.Menu.prototype, "showAtMouseEvent");

    pointer(row, "pointerdown", 200);
    vi.advanceTimersByTime(400);
    pointer(row, "pointermove", 300);
    pointer(row, "pointerup", 300);
    vi.advanceTimersByTime(300);
    expect(onArticleUpdate).not.toHaveBeenCalled();

    pointer(row, "pointerdown", 200);
    pointer(row, "pointermove", 230);
    vi.advanceTimersByTime(1000);
    expect(show).toHaveBeenCalledTimes(1);
  });

  it("has a Tags entry in the article menu, except while storage is read-only", () => {
    const titles = () => {
      const { row } = setup();
      row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }));
      return ObsidianStubs.Menu.lastItems.map((item) => item.title);
    };
    expect(titles()).toContain("Tags");

    const { row } = setup({}, { readOnly: true });
    row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }));
    expect(
      ObsidianStubs.Menu.lastItems.map((item) => item.title),
    ).not.toContain("Tags");
  });
});
