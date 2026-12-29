import { Menu, setIcon } from "obsidian";
import feedsData from "../discover/discover-feeds.json";
import {
  DISCOVER_SORTS,
  queryFeeds,
  readPastedAddress,
  type DiscoverQuery,
  type DiscoverSort,
} from "../discover/discover-query";
import {
  ALL_TOPICS,
  catalogTopics,
  type DiscoverTopic,
  isInTopic,
  PODCASTS_TOPIC,
  SMALL_WEB_TOPIC,
  VIDEOS_TOPIC,
} from "../discover/discover-topics";
import { LiveList } from "../discover/live-list";
import {
  APPLE_PODCASTS,
  KAGI_SMALL_WEB,
  SMALL_CHANNELS,
  TOP_PODCASTS,
} from "../discover/live-sources";
import {
  DISCOVER_SOURCES,
  isSourceOn,
  setSourceOn,
  type DiscoverSourceId,
} from "../discover/source-switches";
import type { SmallwebEntry } from "../discover/smallweb-atom-feed-parser";
import {
  AddAllFeedsModal,
  FOLDER_PER_TOPIC,
} from "../modals/add-all-feeds-modal";
import type { FeedMetadata } from "../types/discover-types";
import type { Feed } from "../types/types";
import { closeOnAndroidBack } from "../utils/android-back-guard";
import { markMenuItemDestructive } from "../utils/destructive-menu-item";
import { collectFolderPaths } from "../utils/folder-paths";
import { createIconButton } from "../utils/icon-button";
import { getOpenableHttpHref } from "../utils/url-utils";
import {
  loadVaultLocalStorage,
  saveVaultLocalStorage,
} from "../utils/vault-local-storage";
import {
  DEFAULT_FOLDER,
  DiscoverAdder,
  type DiscoverAdderHost,
} from "./discover-adder";
import { renderDiscoverAvatar } from "./discover-avatar";
import { DiscoverFeedPage } from "./discover-feed-page";
import { DiscoverFrontPage } from "./discover-front-page";
import {
  DiscoverSmallWeb,
  renderFailure,
  renderSourceLink,
} from "./discover-small-web";

const LOOK_STORAGE_KEY = "rss-dashboard-discover-look";
const FIRST_TOPICS = 6;
const SEARCH_KEY = "search";

type DiscoverLayout = "list" | "cards";

export interface DiscoverPageHost extends DiscoverAdderHost {
  toggleSidebar(): void;
  /** Leaves Discover for the articles of an added feed. */
  openFeed(feed: Feed): void;
  /** Deletes a feed after the user confirms it. */
  removeFeed(feed: Feed): void;
}

let pageCount = 0;

/** The dashboard's page for finding and adding feeds (#2322). */
export class DiscoverPage {
  private readonly feeds = feedsData as FeedMetadata[];
  private readonly topics: (DiscoverTopic & { count: number })[];
  private readonly adder: DiscoverAdder;
  private readonly smallWeb: DiscoverSmallWeb;
  private readonly podcasts: LiveList<FeedMetadata>;
  private readonly videos: LiveList<FeedMetadata>;
  private readonly frontPage: DiscoverFrontPage;
  private readonly query: DiscoverQuery;
  private layout: DiscoverLayout;
  private isSearchOpen = false;
  private hasAllTopics = false;
  private isFront = true;
  private feedPage: DiscoverFeedPage | null = null;
  private releaseBack: (() => void) | null = null;
  /** What opened the list from the front page, to give it the focus again. */
  private frontKey: string | null = null;
  private rootEl: HTMLElement | null = null;
  private statusEl: HTMLElement | null = null;
  private listEl: HTMLElement | null = null;
  private listScrollTop = 0;
  private frontScrollTop = 0;
  private focusedKey: string | null = null;

  private readonly topicsLabelId = `rss-discover-topics-${++pageCount}`;

  constructor(private readonly host: DiscoverPageHost) {
    const look = (loadVaultLocalStorage(host.app, LOOK_STORAGE_KEY) ??
      {}) as Partial<Record<"sort" | "layout", unknown>>;
    this.layout = look.layout === "cards" ? "cards" : "list";
    this.query = {
      topicId: ALL_TOPICS.id,
      type: "",
      text: "",
      sort:
        typeof look.sort === "string" &&
        Object.keys(DISCOVER_SORTS).includes(look.sort)
          ? (look.sort as DiscoverSort)
          : "title-asc",
    };
    const catalog = catalogTopics(this.feeds);
    const count = (topic: DiscoverTopic): number =>
      this.feeds.filter((feed) => isInTopic(feed, topic.id)).length;
    this.topics = [
      ...[ALL_TOPICS, PODCASTS_TOPIC, VIDEOS_TOPIC].map((topic) => ({
        ...topic,
        count: count(topic),
      })),
      { ...SMALL_WEB_TOPIC, count: 0 },
      ...catalog,
    ];
    const redraw = (): void => this.drawContent();
    this.adder = new DiscoverAdder(host, redraw);
    this.podcasts = new LiveList(host.app, TOP_PODCASTS, redraw);
    this.videos = new LiveList(host.app, SMALL_CHANNELS, redraw);
    this.smallWeb = new DiscoverSmallWeb({
      app: host.app,
      getSettings: () => host.settings,
      onLoaded: redraw,
      openLink: (url) => this.openLink(url),
      renderAddButton: (parent, entry) => this.renderSmallWebAdd(parent, entry),
    });
    this.frontPage = new DiscoverFrontPage({
      feeds: this.feeds,
      catalogTopics: catalog,
      podcasts: this.podcasts,
      videos: this.videos,
      smallWeb: this.smallWeb,
      isOn: (source) => this.isOn(source),
      isAdded: ({ url }) => this.adder.findFeed(url) !== undefined,
      isAddingAll: () => this.adder.isAddingAll(),
      openTopic: (id) => this.openTopic(id),
      addPack: (feeds, folder) => void this.adder.addAll(feeds, () => folder),
      renderCard: (list, feed) =>
        this.renderFeed(list, this.withCatalogCopy(feed), true),
      redraw,
    });
  }

  render(parent: HTMLElement): void {
    this.rootEl = parent.createDiv("rss-dashboard-discover");
    this.draw();
  }

  /** Runs when the dashboard shows something else, so Back is not taken. */
  hide(): void {
    this.releaseBack?.();
    this.releaseBack = null;
    this.rootEl = null;
  }

  destroy(): void {
    this.feedPage?.close();
    this.feedPage = null;
    this.hide();
  }

  /** The next render shows the front page. */
  resetToFront(): void {
    this.closeFeed();
    this.isFront = true;
    this.frontScrollTop = 0;
  }

  /** Returns to the page before this one; false on the front page. */
  goBack(): boolean {
    const { feedPage } = this;
    if (feedPage) {
      this.closeFeed();
      this.focusedKey = `feed:${feedPage.feed.id}`;
    } else if (this.isFront) {
      return false;
    } else {
      this.isFront = true;
      this.focusedKey = this.frontKey;
    }
    this.draw();
    return true;
  }

  private closeFeed(): void {
    this.feedPage?.close();
    this.feedPage = null;
  }

  /** Shows a topic in the full list, without the last search and type. */
  private openTopic(topicId: string): void {
    this.rememberState();
    this.frontKey = this.focusedKey ?? `open:${topicId}`;
    this.isFront = false;
    this.isSearchOpen = false;
    this.focusedKey = "lead";
    this.listScrollTop = 0;
    Object.assign(this.query, { topicId, type: "", text: "" });
    this.draw();
  }

  focusSearch(): void {
    if (this.feedPage) {
      this.closeFeed();
      this.listEl = null; // The scroll place of the feed is not worth keeping.
    }
    if (this.isFront) this.openTopic(ALL_TOPICS.id);
    this.isSearchOpen = true;
    this.focusedKey = SEARCH_KEY;
    this.draw();
  }

  /** Called before the dashboard empties the page to draw it again. */
  rememberState(): void {
    const active = this.rootEl?.doc.activeElement;
    this.focusedKey =
      active && this.rootEl?.contains(active)
        ? (active.getAttribute("data-discover-key") ?? null)
        : null;
    if (!this.listEl || this.feedPage) return;
    if (this.isFront) {
      this.frontScrollTop = this.listEl.scrollTop;
      this.frontPage.rememberShelves(this.listEl);
    } else {
      this.listScrollTop = this.listEl.scrollTop;
    }
  }

  /** Changes what the list shows, which starts again from the top. */
  private change(change: Partial<DiscoverQuery>): void {
    this.rememberState();
    Object.assign(this.query, change);
    this.listScrollTop = 0;
    this.draw();
  }

  private saveLook(): void {
    saveVaultLocalStorage(this.host.app, LOOK_STORAGE_KEY, {
      sort: this.query.sort,
      layout: this.layout,
    });
  }

  private topic(): DiscoverTopic {
    return (
      this.topics.find(({ id }) => id === this.query.topicId) ?? ALL_TOPICS
    );
  }

  private isSmallWeb(): boolean {
    return this.query.topicId === SMALL_WEB_TOPIC.id;
  }

  private openLink(url: string): void {
    const href = getOpenableHttpHref(url);
    if (href) activeWindow.open(href, "_blank");
  }

  private draw(): void {
    const { rootEl, feedPage } = this;
    if (!rootEl) return;
    rootEl.empty();
    if (feedPage) {
      this.renderFeedHeader(rootEl, feedPage.feed);
      this.statusEl = this.createStatus(rootEl);
    } else if (this.isFront) {
      this.renderHeader(rootEl);
      this.statusEl = null;
    } else {
      this.renderHeader(rootEl);
      this.statusEl = this.createStatus(rootEl);
      if (this.isSearchOpen) this.renderSearch(rootEl);
      this.renderTopics(rootEl);
    }
    this.listEl = rootEl.createDiv("rss-dashboard-discover-content");
    if (!feedPage) this.loadLiveLists();
    this.fillContent();
    this.listEl.scrollTop = feedPage
      ? 0
      : this.isFront
        ? this.frontScrollTop
        : this.listScrollTop;
    this.restoreFocus();
    this.catchBack();
  }

  /** Takes the next Android Back press while there is a page to go back to. */
  private catchBack(): void {
    const canGoBack = this.feedPage !== null || !this.isFront;
    if (!canGoBack) {
      this.releaseBack?.();
      this.releaseBack = null;
      return;
    }
    this.releaseBack ??= closeOnAndroidBack(this.host.app, () => {
      this.releaseBack = null;
      this.goBack();
    });
  }

  // --- Live lists ---

  private isOn(source: DiscoverSourceId): boolean {
    return isSourceOn(this.host.settings, source);
  }

  private switchSource(source: DiscoverSourceId, isOn: boolean): void {
    setSourceOn(this.host.settings, source, isOn);
  }

  /** Loads only what the open page shows. */
  private loadLiveLists(): void {
    const { topicId } = this.query;
    const isShown = (topic: DiscoverTopic): boolean =>
      this.isFront || topicId === topic.id;
    if (isShown(PODCASTS_TOPIC) && this.isOn("apple"))
      void this.podcasts.load();
    if (isShown(VIDEOS_TOPIC) && this.isOn("kagi")) void this.videos.load();
    if (isShown(SMALL_WEB_TOPIC)) this.smallWeb.load();
  }

  private liveList(topicId: string): LiveList<FeedMetadata> | null {
    if (topicId === PODCASTS_TOPIC.id) {
      return this.isOn("apple") ? this.podcasts : null;
    }
    return topicId === VIDEOS_TOPIC.id && this.isOn("kagi")
      ? this.videos
      : null;
  }

  /** The feeds of a topic: the catalog, and what its live list adds. */
  private feedsFor(topicId: string): FeedMetadata[] {
    const live = this.liveList(topicId)?.items ?? [];
    return [
      ...this.feeds,
      ...live.filter((feed) => this.withCatalogCopy(feed) === feed),
    ];
  }

  /** The same feed from our catalog, where a live list has it too. */
  private withCatalogCopy(feed: FeedMetadata): FeedMetadata {
    const title = feed.title.toLowerCase();
    return (
      this.feeds.find(
        (one) =>
          one.url === feed.url ||
          (one.type === feed.type && one.title.toLowerCase() === title),
      ) ?? feed
    );
  }

  private renderLiveNote(parent: HTMLElement): void {
    const list = this.liveList(this.query.topicId);
    if (!list) return;
    const isPodcasts = list === this.podcasts;
    const source = isPodcasts ? APPLE_PODCASTS : KAGI_SMALL_WEB;
    if (list.hasFailed) {
      renderFailure(parent, source.name, () => {
        void list.load(true);
        this.drawContent();
      });
      return;
    }
    const note = parent.createDiv("rss-dashboard-discover-note");
    note.appendText(
      isPodcasts
        ? "Our own list, with the most popular shows on "
        : "Our own list, with small channels from ",
    );
    renderSourceLink(note, source);
  }

  private renderLiveListsOff(parent: HTMLElement): void {
    const notice = parent.createDiv("rss-dashboard-discover-empty");
    notice.createDiv({
      text: "These posts come from other services, and both are switched off.",
    });
    notice
      .createEl("button", {
        text: "Turn them on",
        attr: { type: "button", "data-discover-key": "live-lists" },
      })
      .addEventListener("click", () => {
        this.switchSource("kagi", true);
        this.switchSource("bear", true);
        void this.host.saveSettings();
        this.draw();
      });
  }

  /** Draws the feeds again, and keeps the search field and the scroll place. */
  private drawContent(): void {
    if (!this.rootEl?.isConnected || !this.listEl) return;
    this.rememberState();
    const { scrollTop } = this.listEl;
    if (this.feedPage) {
      this.draw();
    } else {
      this.fillContent();
      this.restoreFocus();
    }
    if (this.listEl) this.listEl.scrollTop = scrollTop;
  }

  private fillContent(): void {
    const { listEl, statusEl } = this;
    if (!listEl) return;
    listEl.empty();
    statusEl?.empty();
    if (this.feedPage) {
      const { type, domain } = this.feedPage.feed;
      this.addStatus("rss", type);
      if (domain[0]) this.addStatus("hash", domain.join(", "));
      this.feedPage.render(listEl);
      return;
    }
    if (this.isFront) {
      this.frontPage.render(listEl);
      return;
    }
    this.renderPastedAddress(listEl);
    const { text, topicId } = this.query;
    if (this.isSmallWeb()) {
      if (!this.isOn("kagi") && !this.isOn("bear")) {
        this.renderLiveListsOff(listEl);
        return;
      }
      this.smallWeb.render(listEl, text);
      this.addStatus("list", this.smallWeb.describe(text));
      return;
    }
    const feeds = this.feedsFor(topicId);
    const shown = queryFeeds(feeds, this.query);
    const added = shown.filter(({ url }) => this.adder.findFeed(url)).length;
    this.addStatus(
      "list",
      `${shown.length} feed${shown.length === 1 ? "" : "s"}`,
    );
    this.addStatus("check", `${added} added`, "is-refresh");
    this.renderLiveNote(listEl);
    this.renderFeeds(listEl, shown);
  }

  private restoreFocus(): void {
    const key = this.focusedKey;
    this.focusedKey = null;
    if (key === null) return;
    const target = Array.from(
      this.rootEl?.querySelectorAll<HTMLElement>("[data-discover-key]") ?? [],
    ).find((element) => element.dataset.discoverKey === key);
    if (target && target !== target.doc.activeElement) {
      target.focus({ preventScroll: true });
    }
  }

  // --- Title bar, status line, search and topics ---

  private createHeader(
    parent: HTMLElement,
    title: string,
    lead: { label: string; icon: string; onClick: () => void },
  ): HTMLElement {
    const header = parent.createDiv("rss-dashboard-articles-header");
    const left = header.createDiv("rss-dashboard-header-left");
    createIconButton({
      parent: left,
      cls: "rss-dashboard-sidebar-toggle clickable-icon",
      label: lead.label,
      icon: lead.icon,
      onClick: () => lead.onClick(),
    }).dataset.discoverKey = "lead";
    left.createEl("h2", { cls: "rss-dashboard-articles-title", text: title });
    return header.createDiv("rss-dashboard-header-right");
  }

  private renderHeader(parent: HTMLElement): void {
    const { isFront } = this;
    const { topicId } = this.query;
    const right = isFront
      ? this.createHeader(parent, "Discover", {
          label: "Toggle sidebar",
          icon: "sidebar",
          onClick: () => this.host.toggleSidebar(),
        })
      : this.createHeader(
          parent,
          topicId === ALL_TOPICS.id ? "All topics" : topicId,
          {
            label: "Back to the front page",
            icon: "arrow-left",
            onClick: () => this.goBack(),
          },
        );
    const search = createIconButton({
      parent: right,
      cls: "rss-dashboard-hamburger-button clickable-icon",
      label: "Search feeds",
      icon: "search",
      expanded: !isFront && this.isSearchOpen,
      onClick: () => this.toggleSearch(),
    });
    search.dataset.discoverKey = "search-button";
    search.toggleClass("is-menu-open", !isFront && this.isSearchOpen);
    if (isFront || this.isSmallWeb()) return;
    const menu = createIconButton({
      parent: right,
      cls: "rss-dashboard-hamburger-button clickable-icon",
      label: this.query.type
        ? `View and type: ${this.query.type}`
        : "View and type",
      icon: "menu",
      hasPopup: "menu",
      onClick: (event) => this.openViewMenu(event),
    });
    menu.dataset.discoverKey = "view-button";
    menu.toggleClass("is-menu-open", this.query.type !== "");
  }

  private renderFeedHeader(parent: HTMLElement, feed: FeedMetadata): void {
    const right = this.createHeader(parent, feed.title, {
      label: "Back to Discover",
      icon: "arrow-left",
      onClick: () => this.goBack(),
    });
    this.renderAddButton(right, feed);
  }

  private createStatus(parent: HTMLElement): HTMLElement {
    return parent.createDiv({
      cls: "rss-dashboard-status-bar is-simple",
      attr: { role: "status" },
    });
  }

  private addStatus(icon: string, text: string, cls = "is-count"): void {
    const item = this.statusEl?.createSpan(`rss-dashboard-status-item ${cls}`);
    if (!item) return;
    setIcon(
      item.createSpan({
        cls: "rss-dashboard-status-icon",
        attr: { "aria-hidden": "true" },
      }),
      icon,
    );
    item.createSpan({ text });
  }

  private toggleSearch(): void {
    if (this.isFront || !this.isSearchOpen) {
      this.focusSearch();
      return;
    }
    this.isSearchOpen = false;
    this.change({ text: "" });
  }

  private renderSearch(parent: HTMLElement): void {
    const input = parent.createEl("input", {
      cls: "rss-dashboard-discover-search",
      type: "search",
      placeholder: "Search, or paste an address",
      attr: {
        "aria-label": "Search feeds or paste an address",
        "data-discover-key": SEARCH_KEY,
      },
    });
    input.value = this.query.text;
    input.addEventListener("input", () => {
      this.query.text = input.value;
      this.fillContent();
      if (this.listEl) this.listEl.scrollTop = 0;
    });
    input.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      this.focusedKey = null;
      this.toggleSearch();
      this.focusedKey = "search-button";
      this.restoreFocus();
    });
  }

  private renderTopics(parent: HTMLElement): void {
    const row = parent.createDiv({
      cls: "rss-dashboard-discover-topics",
      attr: { role: "group", "aria-labelledby": this.topicsLabelId },
    });
    // Obsidian would show an aria-label as a tooltip on every topic.
    row.createSpan({
      text: "Topics",
      attr: { id: this.topicsLabelId, hidden: "" },
    });
    const lead = this.topics.length - catalogTopics(this.feeds).length;
    this.topics.forEach((topic, index) => {
      const isSelected = topic.id === this.query.topicId;
      const isShown = this.hasAllTopics || index < lead + FIRST_TOPICS;
      if (!isShown && !isSelected) return;
      const button = row.createEl("button", {
        cls: `rss-dashboard-discover-topic ${topicClass(topic)}`,
        attr: {
          type: "button",
          "aria-pressed": String(isSelected),
          "data-discover-key": `topic:${topic.id}`,
        },
      });
      setIcon(button.createSpan("rss-dashboard-discover-icon"), topic.icon);
      button.createSpan({ text: topic.id });
      if (topic.count > 0 && !hasLiveFeeds(topic.id)) {
        button.createSpan({
          cls: "rss-dashboard-discover-count",
          text: String(topic.count),
        });
      }
      button.addEventListener("click", () =>
        this.change({ topicId: topic.id, type: "" }),
      );
    });
    row
      .createEl("button", {
        cls: "rss-dashboard-discover-topic",
        text: this.hasAllTopics ? "Fewer topics" : "More topics",
        attr: {
          type: "button",
          "aria-expanded": String(this.hasAllTopics),
          "data-discover-key": "more-topics",
        },
      })
      .addEventListener("click", () => {
        this.rememberState();
        this.hasAllTopics = !this.hasAllTopics;
        const { scrollLeft } = row;
        this.draw();
        const newRow = this.rootEl?.querySelector(
          ".rss-dashboard-discover-topics",
        );
        if (newRow) newRow.scrollLeft = scrollLeft;
      });
    this.showSelectedTopic(row);
  }

  /** Scrolls the row sideways when the selected topic is outside it. */
  private showSelectedTopic(row: HTMLElement): void {
    const selected = row.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!selected) return;
    const box = row.getBoundingClientRect();
    const { left, right } = selected.getBoundingClientRect();
    if (left >= box.left && right <= box.right) return;
    row.scrollLeft += (left + right) / 2 - (box.left + box.right) / 2;
  }

  // --- Feeds ---

  private renderPastedAddress(parent: HTMLElement): void {
    const address = readPastedAddress(this.query.text);
    if (!address) return;
    const row = parent.createDiv(
      "rss-dashboard-discover-row rss-dashboard-discover-all",
    );
    setIcon(row.createSpan("rss-dashboard-discover-icon"), "link");
    this.renderWords(row, address, "Look for a feed at this address");
    this.renderAdd(row, {
      key: address,
      title: address,
      add: () =>
        this.adder.addFromPage({
          address,
          notFound: `No feed found at ${address}.`,
        }),
    });
  }

  private renderFeeds(parent: HTMLElement, shown: FeedMetadata[]): void {
    if (shown.length === 0) {
      if (readPastedAddress(this.query.text)) return;
      parent.createDiv({
        cls: "rss-dashboard-discover-empty",
        text: "No feeds match. Clear the search, or choose another topic.",
        attr: { role: "status" },
      });
      return;
    }
    this.renderAllRow(parent, shown);
    const isCards = this.layout === "cards";
    const list = parent.createDiv({
      cls: isCards
        ? "rss-dashboard-discover-cards"
        : "rss-dashboard-discover-rows",
      attr: { role: "list" },
    });
    for (const feed of shown) this.renderFeed(list, feed, isCards);
  }

  private renderWords(
    parent: HTMLElement,
    title: string,
    summary: string,
  ): void {
    const words = parent.createSpan("rss-dashboard-discover-text");
    words.createSpan({ cls: "rss-dashboard-discover-title", text: title });
    words.createSpan({ cls: "rss-dashboard-discover-summary", text: summary });
  }

  private renderFeed(
    list: HTMLElement,
    feed: FeedMetadata,
    isCard: boolean,
  ): void {
    const row = list.createDiv({
      cls: isCard
        ? "rss-dashboard-discover-card"
        : "rss-dashboard-discover-row",
      attr: { role: "listitem" },
    });
    const open = row.createEl("button", {
      cls: "rss-dashboard-discover-open",
      attr: { type: "button", "data-discover-key": `feed:${feed.id}` },
    });
    renderDiscoverAvatar(open, feed, this.host.settings.display);
    this.renderWords(open, feed.title, feed.summary ?? "");
    open.addEventListener("click", () => this.openFeedPage(feed));
    const end = isCard
      ? row.createDiv("rss-dashboard-discover-card-end")
      : open;
    end.createSpan({ cls: "rss-dashboard-discover-type", text: feed.type });
    this.renderAddButton(isCard ? end : row, feed);
  }

  private openFeedPage(feed: FeedMetadata): void {
    this.rememberState();
    this.feedPage?.close();
    this.feedPage = new DiscoverFeedPage(feed, {
      app: this.host.app,
      getSettings: () => this.host.settings,
      onLoaded: () => this.drawContent(),
      openLink: (url) => this.openLink(url),
    });
    this.focusedKey = "lead";
    this.draw();
  }

  // --- Add buttons ---

  private renderAddButton(parent: HTMLElement, feed: FeedMetadata): void {
    this.renderAdd(parent, {
      key: feed.url,
      title: feed.title,
      add: () => this.adder.add(feed),
    });
  }

  private renderSmallWebAdd(parent: HTMLElement, entry: SmallwebEntry): void {
    const address = entry.feedUrl ?? entry.blogUrl;
    this.renderAdd(parent, {
      key: address,
      title: entry.blogName,
      add: () =>
        this.adder.addFromPage({
          address,
          title: entry.blogName,
          notFound: `"${entry.blogName}" has no feed that could be found.`,
        }),
    });
  }

  private renderAdd(
    parent: HTMLElement,
    { key, title, add }: { key: string; title: string; add: () => unknown },
  ): void {
    const added = this.adder.findFeed(key);
    const isAdding = this.adder.isAdding(key);
    const button = createLabelButton(parent, {
      icon: added ? "check" : isAdding ? "loader-2" : "plus",
      text: added ? "Added" : isAdding ? "Adding" : "Add",
      label: added
        ? `${title} is added. Options`
        : `${isAdding ? "Adding" : "Add"} ${title}`,
      key: `add:${key}`,
      onClick: (event) => {
        const feed = this.adder.findFeed(key);
        if (feed) this.openAddedMenu(event, feed);
        else void add();
      },
    });
    button.toggleClass("is-added", added !== undefined);
    button.toggleClass("is-adding", isAdding);
    if (added) button.setAttribute("aria-haspopup", "menu");
  }

  private openAddedMenu(event: MouseEvent, feed: Feed): void {
    const anchor = event.currentTarget as HTMLElement;
    const menu = new Menu();
    menu.addItem((item) =>
      item
        .setTitle("Show articles")
        .setIcon("list")
        .onClick(() => this.host.openFeed(feed)),
    );
    menu.addItem((item) =>
      item
        .setTitle("Move to folder")
        .setIcon("folder-open")
        .onClick(() => this.adder.chooseFolder(anchor, feed.url)),
    );
    menu.addItem((item) =>
      markMenuItemDestructive(item)
        .setTitle("Delete feed")
        .setIcon("trash")
        .onClick(() => this.host.removeFeed(feed)),
    );
    showBelow(menu, anchor);
  }

  private renderAllRow(parent: HTMLElement, shown: FeedMetadata[]): void {
    const topic = this.topic();
    const isNarrowed = this.query.text.trim() !== "" || this.query.type !== "";
    const left = shown.filter(({ url }) => !this.adder.findFeed(url));
    const row = parent.createDiv(
      `rss-dashboard-discover-row rss-dashboard-discover-all ${topicClass(topic)}`,
    );
    setIcon(row.createSpan("rss-dashboard-discover-icon"), topic.icon);
    this.renderWords(
      row,
      isNarrowed
        ? "These results"
        : topic.id === ALL_TOPICS.id
          ? "All topics"
          : topic.id,
      left.length === 0
        ? "You have all of these"
        : `${left.length} of ${shown.length} not added yet`,
    );
    createIconButton({
      parent: row,
      cls: "rss-dashboard-hamburger-button clickable-icon",
      label: "Sort and live lists",
      icon: "menu",
      hasPopup: "menu",
      onClick: (event) => this.openSortMenu(event),
    }).dataset.discoverKey = "sort";
    const isAdding = this.adder.isAddingAll();
    const button = createLabelButton(row, {
      icon: isAdding ? "loader-2" : "plus",
      text: isAdding ? "Adding" : "Add all",
      label: isAdding ? "Adding feeds" : "Add all",
      key: "add-all",
      onClick: () => this.confirmAddAll(left, isNarrowed),
    });
    button.disabled = left.length === 0 || isAdding;
    button.toggleClass("is-adding", isAdding);
  }

  private confirmAddAll(feeds: FeedMetadata[], isNarrowed: boolean): void {
    const { topicId } = this.query;
    const suggested = isNarrowed
      ? DEFAULT_FOLDER
      : topicId === ALL_TOPICS.id
        ? FOLDER_PER_TOPIC
        : topicId;
    const { folders } = this.host.settings;
    new AddAllFeedsModal(this.host.app, {
      count: feeds.length,
      folders: [
        ...new Set([
          suggested,
          DEFAULT_FOLDER,
          ...collectFolderPaths(folders, { sort: true }),
        ]),
      ],
      onConfirm: (folder) =>
        void this.adder.addAll(feeds, (feed) =>
          folder === FOLDER_PER_TOPIC
            ? (feed.domain[0] ?? DEFAULT_FOLDER)
            : folder,
        ),
    }).open();
  }

  // --- Menus ---

  private openSortMenu(event: MouseEvent): void {
    const menu = new Menu();
    for (const sort of Object.keys(DISCOVER_SORTS) as DiscoverSort[]) {
      menu.addItem((item) =>
        item
          .setTitle(DISCOVER_SORTS[sort])
          .setChecked(sort === this.query.sort)
          .onClick(() => {
            this.change({ sort });
            this.saveLook();
          }),
      );
    }
    menu.addSeparator();
    menu.addItem((item) => item.setTitle("Live lists").setIsLabel(true));
    for (const { id, label } of DISCOVER_SOURCES) {
      menu.addItem((item) =>
        item
          .setTitle(label)
          .setChecked(this.isOn(id))
          .onClick(() => {
            this.switchSource(id, !this.isOn(id));
            void this.host.saveSettings();
            this.draw();
          }),
      );
    }
    showBelow(menu, event.currentTarget as HTMLElement);
  }

  private openViewMenu(event: MouseEvent): void {
    const menu = new Menu();
    const layouts: [DiscoverLayout, string][] = [
      ["list", "List"],
      ["cards", "Cards"],
    ];
    for (const [layout, title] of layouts) {
      menu.addItem((item) =>
        item
          .setTitle(title)
          .setChecked(layout === this.layout)
          .onClick(() => {
            this.layout = layout;
            this.change({});
            this.saveLook();
          }),
      );
    }
    menu.addSeparator();
    const types = this.feedsFor(this.query.topicId)
      .filter((feed) => isInTopic(feed, this.query.topicId))
      .map((feed) => feed.type)
      .sort((a, b) => a.localeCompare(b));
    for (const type of ["", ...new Set(types)]) {
      menu.addItem((item) =>
        item
          .setTitle(type || "All types")
          .setChecked(type === this.query.type)
          .onClick(() => this.change({ type })),
      );
    }
    showBelow(menu, event.currentTarget as HTMLElement);
  }
}

function hasLiveFeeds(topicId: string): boolean {
  return topicId === PODCASTS_TOPIC.id || topicId === VIDEOS_TOPIC.id;
}

function topicClass(topic: DiscoverTopic): string {
  return `is-topic-${topic.color ?? "accent"}`;
}

/** Also right for a click from the keyboard, which has no pointer place. */
function showBelow(menu: Menu, anchor: HTMLElement): void {
  const { left, bottom } = anchor.getBoundingClientRect();
  menu.showAtPosition({ x: left, y: bottom }, anchor.doc);
}

function createLabelButton(
  parent: HTMLElement,
  options: {
    icon: string;
    text: string;
    label: string;
    key: string;
    onClick: (event: MouseEvent) => void;
  },
): HTMLButtonElement {
  const button = createIconButton({
    parent,
    cls: "rss-dashboard-discover-button",
    label: options.label,
    icon: options.icon,
    onClick: options.onClick,
  });
  button.dataset.discoverKey = options.key;
  button.createSpan({
    cls: "rss-dashboard-discover-button-text",
    text: options.text,
  });
  return button;
}
