import { setIcon } from "obsidian";
import {
  type DiscoverTopic,
  isInTopic,
  PODCASTS_TOPIC,
  SMALL_WEB_TOPIC,
  VIDEOS_TOPIC,
  ALL_TOPICS,
} from "../discover/discover-topics";
import type { LiveList } from "../discover/live-list";
import type { DiscoverSourceId } from "../discover/source-switches";
import { APPLE_PODCASTS, KAGI_SMALL_WEB } from "../discover/live-sources";
import { STARTER_PACKS, type StarterPack } from "../discover/starter-packs";
import type { FeedMetadata } from "../types/discover-types";
import {
  type DiscoverSmallWeb,
  interleave,
  renderFailure,
  renderSourceLink,
} from "./discover-small-web";

const FIRST_TILES = 8;
const SHELF_SIZE = 10;
const POST_COUNT = 6;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface DiscoverFrontPageHost {
  /** The feeds that come with the plugin. */
  readonly feeds: readonly FeedMetadata[];
  readonly catalogTopics: readonly (DiscoverTopic & { count: number })[];
  readonly podcasts: LiveList<FeedMetadata>;
  readonly videos: LiveList<FeedMetadata>;
  readonly smallWeb: DiscoverSmallWeb;
  isOn: (source: DiscoverSourceId) => boolean;
  isAdded: (feed: FeedMetadata) => boolean;
  isAddingAll: () => boolean;
  /** Shows a topic in the full list. */
  openTopic: (id: string) => void;
  addPack: (feeds: FeedMetadata[], folder: string) => void;
  renderCard: (list: HTMLElement, feed: FeedMetadata) => void;
  redraw: () => void;
}

/** What Discover opens with: topics, starter packs and shelves (#2322). */
export class DiscoverFrontPage {
  private hasAllTiles = false;
  /** How far each shelf was scrolled sideways, by its heading. */
  private readonly shelfScroll = new Map<string, number>();

  constructor(private readonly host: DiscoverFrontPageHost) {}

  /** Called before the page is emptied to draw it again. */
  rememberShelves(parent: HTMLElement): void {
    for (const shelf of Array.from(
      parent.querySelectorAll<HTMLElement>("[data-shelf]"),
    )) {
      this.shelfScroll.set(shelf.dataset.shelf ?? "", shelf.scrollLeft);
    }
  }

  render(parent: HTMLElement): void {
    this.renderTiles(parent);
    this.renderPacks(parent);
    this.renderPodcasts(parent);
    this.renderVideos(parent);
    if (!this.host.isOn("kagi") && !this.host.isOn("bear")) return;
    this.renderHeading(parent, "New on the Small Web", SMALL_WEB_TOPIC.id);
    this.host.smallWeb.render(parent, "", POST_COUNT);
  }

  private renderHeading(
    parent: HTMLElement,
    title: string,
    topicId?: string,
  ): void {
    const heading = parent.createDiv("rss-dashboard-discover-heading");
    heading.createEl("h3", { text: title });
    if (topicId === undefined) return;
    const { feeds, openTopic } = this.host;
    const isAll = topicId === ALL_TOPICS.id;
    heading
      .createEl("button", {
        cls: "rss-dashboard-discover-see-all",
        text: isAll ? `See all ${feeds.length}` : "See all",
        attr: {
          type: "button",
          "aria-label": `See all ${isAll ? feeds.length : topicId}`,
          "data-discover-key": `open:${topicId}`,
        },
      })
      .addEventListener("click", () => openTopic(topicId));
  }

  private renderShelf(parent: HTMLElement, name: string): HTMLElement {
    return parent.createDiv({
      cls: "rss-dashboard-discover-shelf",
      attr: { role: "list", "data-shelf": name },
    });
  }

  /** Puts a finished shelf back to where it was scrolled. */
  private restoreShelf(shelf: HTMLElement): void {
    shelf.scrollLeft = this.shelfScroll.get(shelf.dataset.shelf ?? "") ?? 0;
  }

  // --- Topics ---

  private renderTiles(parent: HTMLElement): void {
    const { catalogTopics, openTopic } = this.host;
    this.renderHeading(parent, "Topics", ALL_TOPICS.id);
    const tiles = parent.createDiv("rss-dashboard-discover-tiles");
    const shown = this.hasAllTiles
      ? catalogTopics
      : catalogTopics.slice(0, FIRST_TILES);
    for (const { id, icon, color, count } of shown) {
      const tile = tiles.createEl("button", {
        cls: `rss-dashboard-discover-tile is-topic-${color ?? "accent"}`,
        attr: { type: "button", "data-discover-key": `open:${id}` },
      });
      setIcon(tile.createSpan("rss-dashboard-discover-icon"), icon);
      const words = tile.createSpan("rss-dashboard-discover-text");
      words.createSpan({ cls: "rss-dashboard-discover-title", text: id });
      words.createSpan({
        cls: "rss-dashboard-discover-summary",
        text: `${count} feed${count === 1 ? "" : "s"}`,
      });
      tile.addEventListener("click", () => openTopic(id));
    }
    parent
      .createEl("button", {
        cls: "rss-dashboard-discover-button rss-dashboard-discover-more",
        text: this.hasAllTiles
          ? "Fewer topics"
          : `All ${catalogTopics.length} topics`,
        attr: {
          type: "button",
          "aria-expanded": String(this.hasAllTiles),
          "data-discover-key": "more-tiles",
        },
      })
      .addEventListener("click", () => {
        this.hasAllTiles = !this.hasAllTiles;
        this.host.redraw();
      });
  }

  // --- Starter packs ---

  private renderPacks(parent: HTMLElement): void {
    this.renderHeading(parent, "Starter packs");
    const shelf = this.renderShelf(parent, "packs");
    for (const pack of STARTER_PACKS) this.renderPack(shelf, pack);
    this.restoreShelf(shelf);
  }

  private renderPack(shelf: HTMLElement, { name, feeds }: StarterPack): void {
    const { host } = this;
    const found = feeds.flatMap(
      (title) => host.feeds.find((feed) => feed.title === title) ?? [],
    );
    const left = found.filter((feed) => !host.isAdded(feed));
    const card = shelf.createDiv({
      cls: "rss-dashboard-discover-card",
      attr: { role: "listitem" },
    });
    card.createEl("h4", { text: name });
    const names = card.createEl("ul", "rss-dashboard-discover-pack");
    for (const { title } of found) names.createEl("li", { text: title });
    const isDone = left.length === 0;
    const button = card.createEl("button", {
      cls: "rss-dashboard-discover-button",
      attr: {
        type: "button",
        "aria-label": isDone
          ? `${name} is added`
          : `Add ${left.length} feed${left.length === 1 ? "" : "s"} from ${name}`,
        "data-discover-key": `pack:${name}`,
      },
    });
    setIcon(button.createSpan("svg-icon-box"), isDone ? "check" : "plus");
    button.createSpan({
      text: isDone
        ? "Added"
        : `Add ${left.length} feed${left.length === 1 ? "" : "s"}`,
    });
    button.toggleClass("is-added", isDone);
    button.disabled = isDone || host.isAddingAll();
    button.addEventListener("click", () => host.addPack(left, name));
  }

  // --- Shelves of feeds ---

  private catalogShelf(topicId: string): FeedMetadata[] {
    return this.host.feeds.filter((feed) => isInTopic(feed, topicId));
  }

  private renderPodcasts(parent: HTMLElement): void {
    const { podcasts } = this.host;
    const isLive = this.host.isOn("apple");
    this.renderHeading(
      parent,
      isLive ? "Top podcasts" : "Podcasts",
      PODCASTS_TOPIC.id,
    );
    if (isLive) {
      const note = parent.createDiv("rss-dashboard-discover-note");
      note.appendText("The most popular shows on ");
      renderSourceLink(note, APPLE_PODCASTS);
      this.renderState(parent, podcasts, APPLE_PODCASTS.name);
    }
    if (isLive && podcasts.isLoading && podcasts.items.length === 0) {
      parent.createDiv({
        cls: "rss-dashboard-discover-empty",
        text: "Loading podcasts…",
        attr: { role: "status" },
      });
      return;
    }
    this.renderFeeds(
      parent,
      "podcasts",
      isLive && podcasts.items.length > 0
        ? podcasts.items
        : this.catalogShelf(PODCASTS_TOPIC.id),
    );
  }

  private renderVideos(parent: HTMLElement): void {
    const { videos } = this.host;
    const isLive = this.host.isOn("kagi");
    const catalog = this.catalogShelf(VIDEOS_TOPIC.id);
    this.renderHeading(parent, "Videos", VIDEOS_TOPIC.id);
    if (isLive) {
      const note = parent.createDiv("rss-dashboard-discover-note");
      note.appendText("Our own picks, and small channels from ");
      renderSourceLink(note, KAGI_SMALL_WEB);
      this.renderState(parent, videos, KAGI_SMALL_WEB.name);
    }
    this.renderFeeds(
      parent,
      "videos",
      isLive ? interleave(catalog, pickForToday(videos.items)) : catalog,
    );
  }

  private renderState(
    parent: HTMLElement,
    list: LiveList<FeedMetadata>,
    name: string,
  ): void {
    if (!list.hasFailed) return;
    renderFailure(parent, name, () => {
      void list.load(true);
      this.host.redraw();
    });
  }

  private renderFeeds(
    parent: HTMLElement,
    name: string,
    feeds: readonly FeedMetadata[],
  ): void {
    const shelf = this.renderShelf(parent, name);
    for (const feed of feeds.slice(0, SHELF_SIZE)) {
      this.host.renderCard(shelf, feed);
    }
    this.restoreShelf(shelf);
  }
}

/** Starts the long list at another place each day. */
function pickForToday(feeds: readonly FeedMetadata[]): FeedMetadata[] {
  if (feeds.length === 0) return [];
  const start = (Math.floor(Date.now() / DAY_MS) * SHELF_SIZE) % feeds.length;
  return [...feeds.slice(start), ...feeds.slice(0, start)];
}
