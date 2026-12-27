import { requestUrl, setIcon } from "obsidian";
import {
  parseSmallwebAtomFeed,
  type SmallwebEntry,
} from "../discover/smallweb-atom-feed-parser";
import type { RssDashboardSettings } from "../types/types";
import { extractDomain, getFaviconUrl } from "../utils/favicon-utils";
import { formatRelativeTime } from "../utils/relative-time";
import { renderDiscoverAvatar } from "./discover-avatar";

const SMALL_WEB_URL = "https://kagi.com/api/v1/smallweb/feed?limit=50";
const SMALL_WEB_PAGE = "https://kagi.com/smallweb";
const SOURCE_NAME = "Kagi Small Web";
const CACHE_MS = 5 * 60 * 1000;

export interface SmallWebHost {
  getSettings: () => RssDashboardSettings;
  /** Runs when the posts have arrived, or could not be loaded. */
  onLoaded: () => void;
  openLink: (url: string) => void;
  renderAddButton: (parent: HTMLElement, entry: SmallwebEntry) => void;
}

/** Recent posts of independent blogs, from Kagi Small Web. */
export class DiscoverSmallWeb {
  private entries: SmallwebEntry[] = [];
  private loadedAt = 0;
  private isLoading = false;
  private hasFailed = false;

  constructor(private readonly host: SmallWebHost) {}

  /** Loads the posts, unless recent ones are already here. */
  async load(): Promise<void> {
    if (this.isLoading || Date.now() - this.loadedAt < CACHE_MS) return;
    this.isLoading = true;
    this.hasFailed = false;
    try {
      const { text } = await requestUrl({ url: SMALL_WEB_URL });
      this.entries = parseSmallwebAtomFeed(text, () => {});
      this.loadedAt = Date.now();
    } catch (error) {
      console.error("[RSS Dashboard] Could not load Kagi Small Web:", error);
      this.hasFailed = true;
    }
    this.isLoading = false;
    this.host.onLoaded();
  }

  describe(text: string): string {
    if (this.isLoading) return "Loading";
    const count = this.find(text).length;
    return `${count} recent post${count === 1 ? "" : "s"}`;
  }

  render(parent: HTMLElement, text: string): void {
    const source = parent.createDiv("rss-dashboard-discover-note");
    source.appendText("New posts from independent blogs, chosen by ");
    source.createEl("a", {
      text: SOURCE_NAME,
      href: SMALL_WEB_PAGE,
      attr: { target: "_blank", rel: "noopener" },
    });
    if (this.hasFailed && this.entries.length === 0) {
      this.renderFailure(parent);
      return;
    }
    const shown = this.find(text);
    if (shown.length === 0) {
      parent.createDiv({
        cls: "rss-dashboard-discover-empty",
        text: this.isLoading ? "Loading posts…" : "No posts match.",
        attr: { role: "status" },
      });
      return;
    }
    const list = parent.createDiv({
      cls: "rss-dashboard-discover-rows",
      attr: { role: "list", "aria-label": "Posts" },
    });
    for (const entry of shown) this.renderEntry(list, entry);
  }

  private find(text: string): SmallwebEntry[] {
    const wanted = text.trim().toLowerCase();
    return this.entries.filter((entry) =>
      [entry.blogName, entry.domain, entry.postTitle, entry.excerpt].some(
        (value) => value.toLowerCase().includes(wanted),
      ),
    );
  }

  private renderFailure(parent: HTMLElement): void {
    const failure = parent.createDiv({
      cls: "rss-dashboard-discover-empty",
      attr: { role: "alert" },
    });
    failure.createDiv({ text: `${SOURCE_NAME} could not be reached.` });
    failure
      .createEl("button", { text: "Try again", attr: { type: "button" } })
      .addEventListener("click", () => {
        void this.load();
        this.host.onLoaded();
      });
  }

  private renderEntry(list: HTMLElement, entry: SmallwebEntry): void {
    const row = list.createDiv({
      cls: "rss-dashboard-discover-row",
      attr: { role: "listitem" },
    });
    const main = row.createEl("button", {
      cls: "rss-dashboard-discover-open",
      attr: {
        type: "button",
        "data-discover-key": `post:${entry.postUrl}`,
      },
    });
    renderDiscoverAvatar(
      main,
      {
        title: entry.blogName,
        imageUrl: getFaviconUrl(extractDomain(entry.blogUrl)),
      },
      this.host.getSettings().display,
    );
    const words = main.createSpan("rss-dashboard-discover-text");
    words.createSpan({
      cls: "rss-dashboard-discover-title",
      text: entry.postTitle,
    });
    words.createSpan({
      cls: "rss-dashboard-discover-summary",
      text: `${entry.blogName} · ${formatRelativeTime(entry.updatedAt)}`,
    });
    setIcon(
      main.createSpan("rss-dashboard-discover-external"),
      "external-link",
    );
    main.addEventListener("click", () => this.host.openLink(entry.postUrl));
    this.host.renderAddButton(row, entry);
  }
}
