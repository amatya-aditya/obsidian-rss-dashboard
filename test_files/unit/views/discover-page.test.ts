import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Feed } from "../../../src/types/types";
import * as ObsidianStubs from "../../stubs/obsidian";
import * as loader from "../../../src/modals/feed-manager/feed-preview-loader";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import {
  ARS,
  button,
  CATALOG,
  choose,
  modal,
  RADIOLAB,
  RSS,
  search,
  settle,
  setup,
  type Setup,
  titles,
  topic,
} from "./discover-page-harness";

const { fetchFeedXml } = vi.hoisted(() => ({ fetchFeedXml: vi.fn() }));
vi.mock("../../../src/services/feed-parser", () => ({ fetchFeedXml }));

describe("Discover page in the dashboard (#2322)", () => {
  beforeEach(() => {
    installObsidianDomPolyfills();
    fetchFeedXml.mockResolvedValue(RSS);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
    window.localStorage.clear();
  });

  it("lists the whole catalog from A to Z, with letters instead of icons", () => {
    const view = setup();
    expect(titles(view)).toHaveLength(CATALOG.length);
    expect(titles(view)).toEqual(
      [...titles(view)].sort((a, b) => (a ?? "").localeCompare(b ?? "")),
    );
    expect(view.parent.querySelector("img")).toBeNull();
  });

  it("shows one topic, in the color of that topic", () => {
    const view = setup();
    topic(view, "Technology").click();
    expect(titles(view)).toHaveLength(
      CATALOG.filter(({ domain }) => domain.includes("Technology")).length,
    );
    const selected = topic(view, "Technology");
    expect(selected.getAttribute("aria-pressed")).toBe("true");
    expect(selected.hasClass("is-topic-blue")).toBe(true);
    expect(
      view.parent
        .querySelector(".rss-dashboard-discover-all")
        ?.classList.contains("is-topic-blue"),
    ).toBe(true);
    expect(view.parent.querySelector("h2")?.textContent).toBe("Technology");
  });

  it("reaches every topic through More topics", () => {
    const view = setup();
    const ids = new Set(CATALOG.flatMap(({ domain }) => domain));
    const more = button(view.parent, "More topics");
    more.focus();
    more.click();
    for (const id of ids) expect(topic(view, id)).toBeTruthy();
    expect(document.activeElement?.textContent).toBe("Fewer topics");
  });

  it("stays where the topic row was scrolled when more topics appear", () => {
    const { parent } = setup();
    const row = () =>
      parent.querySelector(".rss-dashboard-discover-topics") as HTMLElement;
    row().scrollLeft = 300;
    button(parent, "More topics").click();
    expect(row().scrollLeft).toBe(300);
  });

  it("keeps the search field and its text while the list changes", async () => {
    const view = setup();
    const input = search(view, "radiolab");
    expect(titles(view)).toEqual(["Radiolab"]);
    button(view.parent, "Add Radiolab").click();
    await settle();
    expect(view.parent.querySelector("input")).toBe(input);
    expect(input.value).toBe("radiolab");
  });

  it("gives the focus back after the dashboard draws the page again", () => {
    const view = setup();
    search(view, "ars");
    view.page.rememberState();
    view.parent.empty();
    view.page.render(view.parent);
    const input = view.parent.querySelector("input");
    expect(input?.value).toBe("ars");
    expect(document.activeElement).toBe(input);
  });

  it("remembers the sorting and the layout", () => {
    const view = setup();
    button(view.parent, "Sort: A to Z").click();
    choose("Z to A");
    button(view.parent, "View and type").click();
    choose("Cards");
    const again = setup(view.app);
    expect(button(again.parent, "Sort: Z to A")).toBeTruthy();
    expect(
      again.parent.querySelector(".rss-dashboard-discover-cards"),
    ).not.toBeNull();
  });

  it("filters by type and drops the type with the next topic", () => {
    const view = setup();
    button(view.parent, "View and type").click();
    choose("Webcomic");
    expect(titles(view)).toHaveLength(3);
    topic(view, "Science").click();
    expect(button(view.parent, "View and type")).toBeTruthy();
  });

  describe("adding", () => {
    it("adds a feed to Uncategorized with one tap", async () => {
      const view = setup();
      button(view.parent, "Add Ars Technica").click();
      expect(button(view.parent, "Adding Ars Technica")).toBeTruthy();
      await settle();
      expect(view.host.addFeed).toHaveBeenCalledWith(
        ARS.title,
        ARS.url,
        "Uncategorized",
      );
      expect(
        button(view.parent, "Ars Technica is added. Options"),
      ).toBeTruthy();
      expect(modal()).toBeNull();
    });

    it("adds two feeds that are tapped quickly, one after the other", async () => {
      const view = setup();
      button(view.parent, "Add Ars Technica").click();
      button(view.parent, "Add Ars Technica".replace("Add", "Adding")).click();
      button(view.parent, "Add xkcd").click();
      await settle();
      expect(view.settings.feeds.map(({ title }) => title)).toEqual([
        "Ars Technica",
        "xkcd",
      ]);
    });

    it("offers Add again when the feed could not be stored", async () => {
      const view = setup();
      view.host.addFeed.mockResolvedValueOnce(false);
      button(view.parent, "Add Ars Technica").click();
      await settle();
      expect(button(view.parent, "Add Ars Technica")).toBeTruthy();
    });

    it("moves, opens and deletes an added feed from its menu", async () => {
      const view = setup();
      button(view.parent, "Add Ars Technica").click();
      await settle();
      const [feed] = view.settings.feeds;
      const open = () =>
        button(view.parent, "Ars Technica is added. Options").click();
      open();
      choose("Move to folder");
      await settle();
      expect(feed?.folder).toBe("News");
      open();
      choose("Show articles");
      expect(view.host.openFeed).toHaveBeenCalledWith(feed);
      open();
      choose("Delete feed");
      expect(view.host.removeFeed).toHaveBeenCalledWith(feed);
    });

    it("adds the feed found at a pasted address", async () => {
      const view = setup();
      vi.spyOn(loader, "resolveAndLoadPreview").mockResolvedValue({
        finalUrl: "https://blog.example/rss",
        title: "A blog",
      } as Awaited<ReturnType<typeof loader.resolveAndLoadPreview>>);
      search(view, "blog.example");
      button(view.parent, "Add https://blog.example").click();
      await settle();
      expect(view.host.addFeed).toHaveBeenCalledWith(
        "A blog",
        "https://blog.example/rss",
        "Uncategorized",
      );
      expect(
        button(view.parent, "https://blog.example is added. Options"),
      ).toBeTruthy();
    });

    it("adds nothing when the address has no feed", async () => {
      const view = setup();
      vi.spyOn(loader, "resolveAndLoadPreview").mockRejectedValue(
        new Error("none"),
      );
      search(view, "blog.example");
      button(view.parent, "Add https://blog.example").click();
      await settle();
      expect(view.host.addFeed).not.toHaveBeenCalled();
      expect(button(view.parent, "Add https://blog.example")).toBeTruthy();
    });
  });

  describe("Add all", () => {
    const count = CATALOG.filter(({ domain }) =>
      domain.includes("Technology"),
    ).length;

    it("asks first, then adds the feeds that are missing to the topic's folder", async () => {
      const view = setup();
      button(view.parent, "Add Ars Technica").click();
      await settle();
      topic(view, "Technology").click();
      button(view.parent, "Add all").click();
      expect(view.host.addFeeds).not.toHaveBeenCalled();
      const wanted = CATALOG.filter(
        ({ domain, url }) => domain.includes("Technology") && url !== ARS.url,
      );
      button(modal()!, `Add ${wanted.length} feeds`).click();
      await settle();
      const [feeds] = view.host.addFeeds.mock.calls[0];
      expect(feeds.map(({ url }) => url).sort()).toEqual(
        wanted.map(({ url }) => url).sort(),
      );
      expect(new Set(feeds.map(({ folder }) => folder))).toEqual(
        new Set(["Technology"]),
      );
    });

    it("adds nothing after Cancel", () => {
      const view = setup();
      topic(view, "Technology").click();
      button(view.parent, "Add all").click();
      expect(button(modal()!, `Add ${count} feeds`)).toBeTruthy();
      button(modal()!, "Cancel").click();
      expect(view.host.addFeeds).not.toHaveBeenCalled();
    });

    it("makes one folder for each topic when all topics are added", async () => {
      const view = setup();
      button(view.parent, "Add all").click();
      button(modal()!, `Add ${CATALOG.length} feeds`).click();
      await settle();
      const [feeds] = view.host.addFeeds.mock.calls[0];
      const found = feeds.find(({ url }) => url === RADIOLAB.url);
      expect(found?.folder).toBe(RADIOLAB.domain[0]);
    });
  });

  it("brings the selected topic into view when the row scrolls sideways", () => {
    const view = setup();
    const rect = (left: number, right: number) =>
      ({ left, right }) as unknown as DOMRect;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      function (this: HTMLElement) {
        return this.matches("[aria-pressed]") ? rect(700, 800) : rect(0, 400);
      },
    );
    topic(view, "Science").click();
    expect(
      view.parent.querySelector(".rss-dashboard-discover-topics")?.scrollLeft,
    ).toBe(550);
  });

  describe("queue question", () => {
    const addRadiolab = async (view: Setup) => {
      button(view.parent, "Add Radiolab").click();
      await settle();
    };

    it("turns on auto-add for the podcast after Yes", async () => {
      const view = setup();
      await addRadiolab(view);
      button(modal()!, "Yes").click();
      await settle();
      expect(view.settings.feeds[0]?.autoQueue?.position).toBe("end");
    });

    it("changes nothing after No, and asks again next time", async () => {
      const view = setup();
      await addRadiolab(view);
      button(modal()!, "No").click();
      await settle();
      expect(view.settings.feeds[0]?.autoQueue).toBeUndefined();
      button(view.parent, "Add 99% Invisible").click();
      await settle();
      expect(modal()).not.toBeNull();
    });

    it("is not asked again after Never show again", async () => {
      const view = setup();
      await addRadiolab(view);
      button(modal()!, "Never show again").click();
      await settle();
      expect(view.settings.media.askAboutAutoQueue).toBe(false);
      button(view.parent, "Add 99% Invisible").click();
      await settle();
      expect(modal()).toBeNull();
    });
  });

  it("names the folder that the plugin chose, not the one it was given", async () => {
    const view = setup();
    view.host.addFeed.mockImplementationOnce((title, url) => {
      view.settings.feeds.push({
        title,
        url,
        folder: "Podcasts",
        items: [],
      } as unknown as Feed);
      return Promise.resolve(true);
    });
    const notice = vi.spyOn(ObsidianStubs, "Notice");
    button(view.parent, "Add Ars Technica").click();
    await settle();
    // The notice takes the nodes out of the fragment that it is given.
    const text = notice.mock.results.map(
      ({ value }) => (value as ObsidianStubs.Notice).messageEl.textContent,
    );
    expect(text.join()).toContain('Added "Ars Technica" to Podcasts');
  });

  it("starts the queue question on No", async () => {
    const view = setup();
    button(view.parent, "Add Radiolab").click();
    await settle();
    button(modal()!, "Never show again").focus(); // as Obsidian does
    await vi.waitFor(() =>
      expect(document.activeElement?.textContent).toBe("No"),
    );
  });

  describe("page of a feed", () => {
    it("shows the latest articles without adding the feed", async () => {
      const view = setup();
      view.parent
        .querySelector<HTMLElement>(`[data-discover-key="feed:${ARS.id}"]`)
        ?.click();
      await settle();
      expect(view.parent.querySelector("h2")?.textContent).toBe(ARS.title);
      expect(view.parent.textContent).toContain("First post");
      expect(view.settings.feeds).toEqual([]);
      expect(view.host.saveSettings).not.toHaveBeenCalled();
    });

    it("goes back to the same row, and then to the front page", async () => {
      const view = setup();
      view.parent
        .querySelector<HTMLElement>(`[data-discover-key="feed:${ARS.id}"]`)
        ?.click();
      await settle();
      button(view.parent, "Back to Discover").click();
      expect(document.activeElement?.getAttribute("data-discover-key")).toBe(
        `feed:${ARS.id}`,
      );
      expect(view.page.goBack()).toBe(true);
      expect(view.page.goBack()).toBe(false);
    });

    it("says why the articles are missing and tries again", async () => {
      fetchFeedXml.mockRejectedValueOnce(new Error("Offline"));
      const view = setup();
      view.parent
        .querySelector<HTMLElement>(`[data-discover-key="feed:${ARS.id}"]`)
        ?.click();
      await settle();
      expect(
        view.parent.querySelector('[role="alert"]')?.textContent,
      ).toContain("Offline");
      button(view.parent, "Try again").click();
      await settle();
      expect(view.parent.textContent).toContain("First post");
    });
  });
});
