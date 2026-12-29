import { type App, setIcon } from "obsidian";
import { LiveList } from "../discover/live-list";
import {
  BEAR_BLOG,
  BEAR_POSTS,
  KAGI_POSTS,
  KAGI_SMALL_WEB,
} from "../discover/live-sources";
import { isSourceOn, type DiscoverSourceId } from "../discover/source-switches";
import type { SmallwebEntry } from "../discover/smallweb-atom-feed-parser";
import type { RssDashboardSettings } from "../types/types";
import { extractDomain, getFaviconUrl } from "../utils/favicon-utils";
import { formatRelativeTime } from "../utils/relative-time";
import { renderDiscoverAvatar } from "./discover-avatar";

export interface SmallWebHost {
  readonly app: App;
  getSettings: () => RssDashboardSettings;
  /** Runs when posts have arrived, or could not be loaded. */
  onLoaded: () => void;
  openLink: (url: string) => void;
  renderAddButton: (parent: HTMLElement, entry: SmallwebEntry) => void;
}

export function renderSourceLink(
  parent: HTMLElement,
  { name, page }: { name: string; page: string },
): void {
  parent.createEl("a", {
    text: name,
    href: page,
    attr: { target: "_blank", rel: "noopener" },
  });
}

/** Posts of independent blogs, from Kagi Small Web and Bear Blog. */
export class DiscoverSmallWeb {
  private readonly kagi: LiveList<SmallwebEntry>;
  private readonly bear: LiveList<SmallwebEntry>;

  constructor(private readonly host: SmallWebHost) {
    this.kagi = new LiveList(host.app, KAGI_POSTS, host.onLoaded);
    this.bear = new LiveList(host.app, BEAR_POSTS, host.onLoaded);
  }

  load(isRetry = false): void {
    if (this.isOn("kagi")) void this.kagi.load(isRetry);
    if (this.isOn("bear")) void this.bear.load(isRetry);
  }

  describe(text: string): string {
    const count = this.find(text).length;
    if (count === 0 && this.isLoading()) return "Loading";
    return `${count} post${count === 1 ? "" : "s"}`;
  }

  /** Draws the posts that match the text, at most `limit` of them. */
  render(parent: HTMLElement, text: string, limit?: number): void {
    const source = parent.createDiv("rss-dashboard-discover-note");
    const hasKagi = this.isOn("kagi");
    const hasBear = this.isOn("bear");
    if (hasKagi) {
      source.appendText("New posts from ");
      renderSourceLink(source, KAGI_SMALL_WEB);
    }
    if (hasBear) {
      source.appendText(
        hasKagi ? " and trending posts from " : "Trending posts from ",
      );
      renderSourceLink(source, BEAR_BLOG);
    }
    const failed = [
      ...(hasKagi && this.kagi.hasFailed ? [KAGI_SMALL_WEB.name] : []),
      ...(hasBear && this.bear.hasFailed ? [BEAR_BLOG.name] : []),
    ];
    if (failed.length > 0) {
      renderFailure(parent, failed.join(" and "), () => {
        this.load(true);
        this.host.onLoaded();
      });
    }
    const shown = this.find(text).slice(0, limit);
    if (shown.length === 0) {
      if (failed.length > 0 && !text.trim()) return;
      parent.createDiv({
        cls: "rss-dashboard-discover-empty",
        text: this.isLoading() ? "Loading posts…" : "No posts match.",
        attr: { role: "status" },
      });
      return;
    }
    const list = parent.createDiv({
      cls: "rss-dashboard-discover-rows",
      attr: { role: "list" },
    });
    for (const entry of shown) this.renderEntry(list, entry);
  }

  private isOn(source: DiscoverSourceId): boolean {
    return isSourceOn(this.host.getSettings(), source);
  }

  private isLoading(): boolean {
    return (
      (this.isOn("kagi") && this.kagi.isLoading) ||
      (this.isOn("bear") && this.bear.isLoading)
    );
  }

  /** The two sources take turns, so that neither fills the top. */
  private find(text: string): SmallwebEntry[] {
    const wanted = text.trim().toLowerCase();
    const kagi = this.isOn("kagi") ? this.kagi.items : [];
    const bear = this.isOn("bear") ? this.bear.items : [];
    return interleave(kagi, bear).filter((entry) =>
      [entry.blogName, entry.domain, entry.postTitle, entry.excerpt].some(
        (value) => value.toLowerCase().includes(wanted),
      ),
    );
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

/** Takes one item from each list in turn. */
export function interleave<T>(a: readonly T[], b: readonly T[]): T[] {
  const length = Math.max(a.length, b.length);
  return Array.from({ length }, (_, i) => [
    ...a.slice(i, i + 1),
    ...b.slice(i, i + 1),
  ]).flat();
}

/** Says that a source is missing, in a line that leaves the rest usable. */
export function renderFailure(
  parent: HTMLElement,
  name: string,
  retry: () => void,
): void {
  const failure = parent.createDiv({
    cls: "rss-dashboard-discover-note rss-dashboard-discover-failure",
    attr: { role: "status" },
  });
  failure.createSpan({ text: `${name} could not be reached.` });
  failure
    .createEl("button", {
      text: "Try again",
      attr: { type: "button", "data-discover-key": `retry:${name}` },
    })
    .addEventListener("click", retry);
}
