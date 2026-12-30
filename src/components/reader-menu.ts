import { Menu, Notice, setTooltip, type MenuItem } from "obsidian";
import type { FeedItem, RssDashboardSettings } from "../types/types";
import { resolveApplePodcastsShowUrl } from "../services/apple-podcasts-service";
import { resolveItemExternalUrl } from "../utils/item-url-utils";
import { resolvePodcastOpenDestinations } from "../utils/podcast-open-destinations";
import {
  addCopyUrlItems,
  addDeleteArticleItem,
} from "./article-list/utils/article-context-menu";
import type { CoverImageAction } from "./article-list/utils/cover-image-action";

/** The cover action the dashboard offers for an article, ready to run. */
export interface ReaderCoverAction {
  action: CoverImageAction;
  run: () => Promise<void>;
}

export interface ReaderMenuOptions {
  settings: RssDashboardSettings;
  addQueueItems?: (menu: Menu, item: FeedItem) => void;
  coverAction?: ReaderCoverAction | null;
  onFind: () => void;
  /** Left out for video and podcasts. */
  autoScroll?: { isOn: boolean; toggle: () => void } | null;
  onDelete?: (item: FeedItem) => void;
}

function showBelow(menu: Menu, anchor: HTMLElement | null): void {
  const rect = anchor?.getBoundingClientRect();
  menu.showAtPosition(
    { x: rect?.left ?? 0, y: rect?.bottom ?? 0 },
    anchor?.ownerDocument,
  );
}

async function openApplePodcastsShow(
  item: FeedItem,
  settings: RssDashboardSettings,
): Promise<void> {
  const feed = settings.feeds.find((f) => f.url === item.feedUrl);
  const appleUrl =
    feed?.url && feed.title
      ? await resolveApplePodcastsShowUrl(feed.url, feed.title)
      : null;
  if (!appleUrl) {
    new Notice("Could not find this show in apple podcasts.");
    return;
  }
  activeWindow.open(appleUrl, "_blank");
}

function showPodcastDestinations(
  item: FeedItem,
  settings: RssDashboardSettings,
  anchor: HTMLElement | null,
): void {
  const feed = settings.feeds.find((f) => f.url === item.feedUrl) ?? {
    url: item.feedUrl,
    siteUrl: undefined,
  };
  const destinations = resolvePodcastOpenDestinations(item, feed, {
    includeApplePodcasts: Boolean(settings.media.enableApplePodcastsOpen),
  });

  if (destinations.length === 0) {
    new Notice("No link available for this podcast.");
    return;
  }

  const menu = new Menu();
  for (const { id, title, url } of destinations) {
    menu.addItem((menuItem: MenuItem) => {
      menuItem.setTitle(title).setIcon("external-link");

      if (url) {
        const dom = (menuItem as unknown as { dom?: HTMLElement }).dom;
        if (dom) setTooltip(dom, url);
      }

      if (id === "apple_podcasts") {
        menuItem.onClick(() => void openApplePodcastsShow(item, settings));
      } else if (url) {
        menuItem.onClick(() => activeWindow.open(url, "_blank"));
      } else {
        menuItem.setDisabled(true);
      }
    });
  }
  showBelow(menu, anchor);
}

/**
 * Opens the item's original page. A podcast has several places to open, so it
 * shows a menu of them below `anchor` instead.
 */
export function openReaderItemInBrowser(
  item: FeedItem,
  settings: RssDashboardSettings,
  anchor: HTMLElement | null,
): void {
  if (item.mediaType === "podcast") {
    showPodcastDestinations(item, settings, anchor);
    return;
  }
  const url = resolveItemExternalUrl(item);
  if (url) activeWindow.open(url, "_blank");
}

/**
 * The menu of both Readers (#2347). It leaves out what the toolbar already has
 * as a button: save, read, star, tags and Reader settings.
 */
export function showReaderMenu(
  anchor: HTMLElement,
  item: FeedItem,
  options: ReaderMenuOptions,
): void {
  const { settings, addQueueItems, coverAction, onFind, autoScroll } = options;
  const menu = new Menu();

  menu.addItem((entry) =>
    entry.setTitle("Find in article").setIcon("search").onClick(onFind),
  );
  if (autoScroll) {
    menu.addItem((entry) =>
      entry
        .setTitle(autoScroll.isOn ? "Stop auto-scroll" : "Auto-scroll")
        .setIcon("chevrons-down")
        .onClick(autoScroll.toggle),
    );
  }
  if (item.mediaType === "podcast" || resolveItemExternalUrl(item)) {
    menu.addItem((entry) =>
      entry
        .setTitle("Open in browser")
        .setIcon("external-link")
        .onClick(() => openReaderItemInBrowser(item, settings, anchor)),
    );
  }
  addCopyUrlItems(menu, item);
  addQueueItems?.(menu, item);

  if (coverAction) {
    menu.addItem((entry) =>
      entry
        .setTitle(coverAction.action.label)
        .setIcon(coverAction.action.icon)
        .onClick(() => void coverAction.run()),
    );
  }
  addDeleteArticleItem(menu, item, options.onDelete);
  showBelow(menu, anchor);
}
