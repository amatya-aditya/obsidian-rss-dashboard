import { vi } from "vitest";
import { App } from "obsidian";
import * as ObsidianStubs from "../../stubs/obsidian";
import feedsData from "../../../src/discover/discover-feeds.json";
import type { FeedMetadata } from "../../../src/types/discover-types";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type RssDashboardSettings,
} from "../../../src/types/types";
import { DiscoverPage } from "../../../src/views/discover-page";

export const CATALOG = feedsData as FeedMetadata[];
export const byTitle = (title: string): FeedMetadata => {
  const feed = CATALOG.find((one) => one.title === title);
  if (!feed) throw new Error(`No feed ${title}`);
  return feed;
};
export const ARS = byTitle("Ars Technica");
export const RADIOLAB = byTitle("Radiolab");

export const RSS = `<rss><channel>
  <item><title>First post</title><link>https://example.com/1</link></item>
</channel></rss>`;

export function setup(
  app = new App(),
  { isFront = false, hasLiveLists = false } = {},
) {
  const settings = {
    ...structuredClone(DEFAULT_SETTINGS),
    feeds: [],
    folders: [{ name: "News", subfolders: [] }],
  } as unknown as RssDashboardSettings;
  settings.display.useDomainIconsRss = false;
  settings.discoverSources = {
    kagi: hasLiveLists,
    apple: hasLiveLists,
    bear: hasLiveLists,
  };
  const store = (title: string, url: string, folder: string): Feed => {
    const isMedia = CATALOG.find((feed) => feed.url === url)?.type;
    const feed = {
      title,
      url,
      folder,
      items: [],
      mediaType: isMedia === "Podcast" ? "podcast" : "article",
    } as unknown as Feed;
    settings.feeds.push(feed);
    return feed;
  };
  const host = {
    app,
    settings,
    isMultiFeedRefreshActive: false,
    saveSettings: vi.fn(() => Promise.resolve()),
    addFeed: vi.fn((title: string, url: string, folder: string) => {
      store(title, url, folder);
      return Promise.resolve(true);
    }),
    addFeeds: vi.fn((feeds: { title: string; url: string; folder: string }[]) =>
      Promise.resolve({
        addedCount: feeds.length,
        skippedCount: 0,
        queuedFeeds: feeds.map((feed) =>
          store(feed.title, feed.url, feed.folder),
        ),
      }),
    ),
    moveFeed: vi.fn((feed: Feed, folder: string) => {
      feed.folder = folder;
      return Promise.resolve();
    }),
    pickFolder: vi.fn(
      (_anchor: HTMLElement, _now: string, select: (path: string) => void) =>
        select("News"),
    ),
    toggleSidebar: vi.fn(),
    openFeed: vi.fn(),
    removeFeed: vi.fn(),
  };
  const page = new DiscoverPage(host);
  const parent = activeDocument.body.createDiv();
  page.render(parent);
  if (!isFront) button(parent, `See all ${CATALOG.length}`).click();
  return { page, parent, host, settings, app };
}

export type Setup = ReturnType<typeof setup>;

export const name = (el: Element) =>
  el.getAttribute("aria-label") ?? el.textContent;
export const button = (root: ParentNode, wanted: string) => {
  const found = Array.from(root.querySelectorAll("button")).find(
    (el) => name(el) === wanted,
  );
  if (!found) throw new Error(`No button ${wanted}`);
  return found;
};
export const topic = ({ parent }: Setup, id: string) => {
  const found = parent.querySelector<HTMLElement>(
    `[data-discover-key="topic:${id}"]`,
  );
  if (!found) throw new Error(`No topic ${id}`);
  return found;
};
export const titles = ({ parent }: Setup) =>
  Array.from(
    parent.querySelectorAll('[role="listitem"] .rss-dashboard-discover-title'),
  ).map((el) => el.textContent);
export const choose = (title: string) => {
  const item = ObsidianStubs.Menu.lastItems.find((one) => one.title === title);
  if (!item) throw new Error(`No menu item ${title}`);
  (item as unknown as { callback: () => void }).callback();
};
export const search = (view: Setup, text: string) => {
  view.page.focusSearch();
  const input = view.parent.querySelector("input");
  if (!input) throw new Error("No search field");
  input.value = text;
  input.dispatchEvent(new Event("input"));
  return input;
};
export const settle = async () => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};
export const modal = () => activeDocument.querySelector<HTMLElement>(".modal");
