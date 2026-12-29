import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "obsidian";
import { setRequestUrlHandler } from "../../stubs/obsidian";
import { STARTER_PACKS } from "../../../src/discover/starter-packs";
import * as backGuard from "../../../src/utils/android-back-guard";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import {
  byTitle,
  button,
  choose,
  CATALOG,
  RSS,
  settle,
  setup,
  type Setup,
  titles,
  topic,
} from "./discover-page-harness";

const { fetchFeedXml } = vi.hoisted(() => ({ fetchFeedXml: vi.fn() }));
vi.mock("../../../src/services/feed-parser", () => ({ fetchFeedXml }));

const DAY = 24 * 60 * 60 * 1000;
const atom = (blog: string) => `<feed><entry>
  <title>Post of ${blog}</title><link href="https://${blog}/post"/>
  <updated>2026-12-27T10:00:00Z</updated><author><name>${blog}</name></author>
</entry></feed>`;

/** What each service answers, by a part of its address. */
const ANSWERS: Record<string, string> = {
  "rss.marketingtools.apple.com": JSON.stringify({
    feed: { results: [{ id: "2" }, { id: "1" }, { id: "3" }] },
  }),
  "itunes.apple.com/lookup?id=2,1,3": JSON.stringify({
    results: [
      {
        collectionId: 1,
        collectionName: "radiolab",
        feedUrl: "https://apple.example/radiolab",
      },
      {
        collectionId: 2,
        collectionName: "Top show",
        artistName: "Someone",
        primaryGenreName: "Comedy",
        feedUrl: "https://apple.example/top",
      },
      { collectionId: 3, collectionName: "Without a feed" },
    ],
  }),
  "raw.githubusercontent.com":
    "http://www.youtube.com/feeds/videos.xml?channel_id=UC1 # Small channel https://www.youtube.com/@small\nhttps://www.youtube.com/feeds/videos.xml?channel_id=UC2",
  "kagi.com/api": atom("kagi.example"),
  "bearblog.dev": atom("bear.example"),
};

let requests: string[] = [];
let broken: string[] = [];

const front = (app = new App()) =>
  setup(app, { isFront: true, hasLiveLists: true });
const shelf = ({ parent }: Setup, name: string) =>
  Array.from(
    parent.querySelectorAll(
      `[data-shelf="${name}"] .rss-dashboard-discover-title`,
    ),
  ).map((el) => el.textContent);
const heading = ({ parent }: Setup) => parent.querySelector("h2")?.textContent;

describe("Discover front page (#2322)", () => {
  beforeEach(() => {
    installObsidianDomPolyfills();
    vi.spyOn(console, "error").mockImplementation(() => {});
    fetchFeedXml.mockResolvedValue(RSS);
    requests = [];
    broken = [];
    setRequestUrlHandler(({ url }) => {
      requests.push(url);
      const key = Object.keys(ANSWERS).find((part) => url.includes(part));
      if (!key || broken.includes(key)) return { status: 500, text: "" };
      return { status: 200, text: ANSWERS[key] };
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    setRequestUrlHandler(null);
    document.body.replaceChildren();
    window.localStorage.clear();
  });

  it("only has starter packs of five feeds from the catalog", () => {
    for (const { feeds } of STARTER_PACKS) {
      expect(feeds).toHaveLength(5);
      for (const title of feeds) expect(byTitle(title)).toBeTruthy();
    }
  });

  describe("without live lists", () => {
    const offline = () => setup(undefined, { isFront: true });

    it("contacts no service, and still shows topics, packs and feeds", async () => {
      const view = offline();
      button(view.parent, "See all Videos").click();
      view.page.goBack();
      await settle();
      expect(requests).toEqual([]);
      expect(view.parent.textContent).toContain("Science starter");
      expect(shelf(view, "podcasts")).toHaveLength(10);
      expect(view.parent.textContent).not.toContain("Apple");
    });

    it("reaches every topic, in the color that it has in the list", () => {
      const view = offline();
      const ids = new Set(CATALOG.flatMap(({ domain }) => domain));
      button(view.parent, `All ${ids.size} topics`).click();
      const tiles = view.parent.querySelectorAll<HTMLElement>(
        ".rss-dashboard-discover-tile",
      );
      expect(tiles).toHaveLength(ids.size);
      const last = tiles[tiles.length - 1];
      const id = last.dataset.discoverKey?.slice("open:".length) ?? "";
      const color = /is-topic-\w+/.exec(last.className)?.[0] ?? "none";
      last.click();
      expect(heading(view)).toBe(id);
      expect(topic(view, id).className).toContain(color);
    });

    it("goes back to the front page, on the tile that was used", () => {
      const view = offline();
      view.parent
        .querySelector<HTMLElement>('[data-discover-key="open:Science"]')
        ?.click();
      button(view.parent, "Back to the front page").click();
      expect(heading(view)).toBe("Discover");
      expect(document.activeElement?.getAttribute("data-discover-key")).toBe(
        "open:Science",
      );
      expect(view.page.goBack()).toBe(false);
    });

    it("searches the full list", () => {
      const view = offline();
      button(view.parent, "Search feeds").click();
      expect(heading(view)).toBe("All topics");
      expect(document.activeElement?.tagName).toBe("INPUT");
    });

    it("adds what is missing of a pack to a folder with its name", async () => {
      const view = offline();
      const [{ name, feeds }] = STARTER_PACKS;
      const { title, url } = byTitle(feeds[0]);
      await view.host.addFeed(title, url, "News");
      view.page.rememberState();
      view.parent.empty();
      view.page.render(view.parent);
      button(view.parent, `Add 4 feeds from ${name}`).click();
      await settle();
      const [added] = view.host.addFeeds.mock.calls[0];
      expect(added.map((feed) => feed.title)).toEqual(feeds.slice(1));
      expect(new Set(added.map(({ folder }) => folder))).toEqual(
        new Set([name]),
      );
      const done = button(view.parent, `${name} is added`);
      expect(done).toHaveProperty("disabled", true);
    });

    it("offers to turn live lists on for Small Web", async () => {
      const view = offline();
      button(view.parent, "Search feeds").click();
      topic(view, "Small Web").click();
      button(view.parent, "Turn them on").click();
      await settle();
      expect(view.settings.discoverSources).toMatchObject({
        kagi: true,
        bear: true,
      });
      expect(view.host.saveSettings).toHaveBeenCalled();
      expect(view.parent.textContent).toContain("Post of kagi.example");
    });
  });

  describe("with live lists", () => {
    it("fills the shelves, in the order of the chart", async () => {
      const view = front();
      await settle();
      // The catalog has Radiolab too, and its own entry is used.
      expect(shelf(view, "podcasts")).toEqual(["Top show", "Radiolab"]);
      expect(shelf(view, "videos")).toContain("Small channel");
      expect(view.parent.textContent).toContain("Post of kagi.example");
      expect(view.parent.textContent).toContain("Post of bear.example");
      expect(view.parent.querySelector("img")).toBeNull();
    });

    it("adds a live feed with the address of the show", async () => {
      const view = front();
      await settle();
      button(view.parent, "Add Top show").click();
      await settle();
      expect(view.host.addFeed).toHaveBeenCalledWith(
        "Top show",
        "https://apple.example/top",
        "Uncategorized",
      );
    });

    it("stops fetching and showing a source that is switched off", async () => {
      const off = setup(undefined, { isFront: true });
      off.settings.discoverSources = { kagi: true, apple: false, bear: false };
      requests = [];
      button(off.parent, "Search feeds").click();
      topic(off, "Small Web").click();
      await settle();
      expect(off.parent.textContent).not.toContain("Post of bear.example");
      expect(off.parent.textContent).toContain("Post of kagi.example");
      expect(requests.join()).not.toContain("bearblog.dev");
    });

    it("switches a source from the menu next to Add all", async () => {
      const view = front();
      await settle();
      button(view.parent, "See all Videos").click();
      button(view.parent, "Sort and live lists").click();
      choose("Apple Podcasts");
      expect(view.settings.discoverSources?.apple).toBe(false);
      expect(view.host.saveSettings).toHaveBeenCalled();
    });

    it("lists live feeds with ours, without doubles", async () => {
      const view = front();
      await settle();
      button(view.parent, "See all Podcasts").click();
      const own = CATALOG.filter(({ type }) => type === "Podcast").length;
      expect(titles(view)).toHaveLength(own + 1);
      expect(topic(view, "Podcasts").textContent).toBe("Podcasts");
      topic(view, "All").click();
      expect(titles(view)).toHaveLength(CATALOG.length);
    });

    it("keeps the lists for a day", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      const app = new App();
      front(app);
      await settle();
      const count = requests.length;
      const again = front(app);
      await settle();
      expect(requests).toHaveLength(count);
      expect(shelf(again, "podcasts")).toEqual(["Top show", "Radiolab"]);
      expect(again.parent.textContent).toContain("Post of kagi.example");
      vi.setSystemTime(Date.now() + DAY);
      front(app);
      await settle();
      expect(requests).toHaveLength(count * 2);
    });

    it("says which service is missing, keeps the rest, and tries again", async () => {
      broken = ["rss.marketingtools.apple.com", "bearblog.dev"];
      const view = front();
      await settle();
      expect(view.parent.textContent).toContain(
        "Apple Podcasts could not be reached.",
      );
      expect(view.parent.textContent).toContain(
        "Bear Blog could not be reached.",
      );
      expect(shelf(view, "podcasts")).toHaveLength(10);
      expect(view.parent.textContent).toContain("Post of kagi.example");
      broken = [];
      view.parent
        .querySelector<HTMLElement>(
          '[data-discover-key="retry:Apple Podcasts"]',
        )
        ?.click();
      await settle();
      expect(shelf(view, "podcasts")).toEqual(["Top show", "Radiolab"]);
    });

    it("does not ask a missing service again on every change", async () => {
      broken = Object.keys(ANSWERS);
      const view = front();
      await settle();
      const count = requests.length;
      button(view.parent, "See all Podcasts").click();
      view.page.goBack();
      await settle();
      expect(requests).toHaveLength(count);
    });
  });

  it("takes Android Back once for each page, and none on the front page", async () => {
    const waiting: (() => void)[] = [];
    vi.spyOn(backGuard, "closeOnAndroidBack").mockImplementation(
      (_app, onBack) => {
        waiting.push(onBack);
        return () => void waiting.splice(waiting.indexOf(onBack), 1);
      },
    );
    const view = setup(undefined, { isFront: true });
    expect(waiting).toHaveLength(0);
    button(view.parent, "See all Podcasts").click();
    view.parent
      .querySelector<HTMLElement>('[data-discover-key^="feed:"]')
      ?.click();
    await settle();
    expect(waiting).toHaveLength(1);
    waiting.pop()?.();
    expect(heading(view)).toBe("Podcasts");
    waiting.pop()?.();
    expect(heading(view)).toBe("Discover");
    expect(waiting).toHaveLength(0);
  });

  it("gives Back away while the dashboard shows something else", () => {
    const release = vi.fn();
    vi.spyOn(backGuard, "closeOnAndroidBack").mockReturnValue(release);
    const view = setup(undefined, { isFront: true });
    button(view.parent, "See all Podcasts").click();
    view.page.hide();
    expect(release).toHaveBeenCalledTimes(1);
  });
});
