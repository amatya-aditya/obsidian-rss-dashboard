import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Menu } from "obsidian";
import {
  showReaderMenu,
  type ReaderMenuOptions,
} from "../../../src/components/reader-menu";
import { DEFAULT_SETTINGS, type FeedItem } from "../../../src/types/types";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

installObsidianDomPolyfills();

function makeItem(overrides: Partial<FeedItem> = {}): FeedItem {
  return {
    title: "Article",
    link: "https://example.com/article",
    description: "",
    pubDate: "",
    guid: "guid-1",
    read: false,
    starred: false,
    tags: [],
    feedTitle: "Feed",
    feedUrl: "https://example.com/rss.xml",
    coverImage: "",
    ...overrides,
  };
}

const titles = () => Menu.lastItems.map((entry) => entry.title);

describe("Reader menu", () => {
  let anchor: HTMLElement;

  const open = (item: FeedItem, options: Partial<ReaderMenuOptions> = {}) =>
    showReaderMenu(anchor, item, {
      settings: DEFAULT_SETTINGS,
      onFind: () => undefined,
      ...options,
    });

  beforeEach(() => {
    anchor = activeDocument.body.createEl("button");
  });

  afterEach(() => {
    activeDocument.body.empty();
    vi.restoreAllMocks();
  });

  it("offers the browser and both URLs, and nothing the toolbar already has", () => {
    open(makeItem());

    expect(titles()).toEqual([
      "Find in article",
      "Open in browser",
      "Copy article URL",
      "Copy feed URL",
    ]);
  });

  it("leaves out what the item has no URL for", () => {
    open(makeItem({ link: "", feedUrl: "" }));

    expect(titles()).toEqual(["Find in article"]);
  });

  it("adds the queue actions and the cover action it is given", () => {
    open(makeItem(), {
      addQueueItems: (menu) => {
        menu.addItem((entry) => entry.setTitle("Play next"));
      },
      coverAction: {
        action: { label: "Fetch cover", icon: "download", role: "fetch" },
        run: vi.fn(),
      },
    });

    expect(titles().slice(-2)).toEqual(["Play next", "Fetch cover"]);
  });

  it("opens below its button", () => {
    const showAtPosition = vi.spyOn(Menu.prototype, "showAtPosition");
    vi.spyOn(anchor, "getBoundingClientRect").mockReturnValue(
      new DOMRect(40, 10, 20, 30),
    );

    open(makeItem());

    expect(showAtPosition).toHaveBeenCalledWith(
      { x: 40, y: 40 },
      anchor.ownerDocument,
    );
  });
});
