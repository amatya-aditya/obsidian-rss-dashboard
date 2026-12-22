/** Feed icon toggles for the Sidebar settings page. */
import { Notice } from "obsidian";
import { MediaService } from "../../services/media-service";
import { MastodonService } from "../../services/mastodon-service";
import {
  collectDomainFeeds,
  fetchDomainFeedIcons,
  showDomainIconToggleConfirm,
} from "../../utils/domain-icon-helpers";
import { feedProxyFromSettings } from "../../utils/proxy-utils";
import { FeedItem, Feed } from "../../types/types";
import type { SidebarSettingsPlugin } from "./sidebar-settings-plugin";

// ── Feed icons ────────────────────────────────────────────────────────────────

export type DomainIconKey =
  "useDomainIconsRss" | "useDomainIconsPodcast" | "useDomainIconsMastodon";

interface DomainIconToggle {
  settingKey: DomainIconKey;
  settingName: string;
  settingDesc: string;
  domainName: string;
  heading: string;
  confirmLabel: string;
  matchesDomain: (feed: {
    url: string;
    iconUrl?: string;
    title: string;
    mediaType?: "article" | "video" | "podcast";
    items: FeedItem[];
  }) => boolean;
  clearIconOnDisable: (
    entries: { feed: Feed; needsRefresh: boolean }[],
  ) => void;
}

/** The three feed icon toggles, in the order the page lists them. */
export const DOMAIN_ICON_TOGGLES: DomainIconToggle[] = [
  {
    settingName: "Use site icons/favicons for RSS feeds",
    settingDesc:
      "Replace the standard RSS feed icon with the feed's own logo when it has one, otherwise the site favicon",
    settingKey: "useDomainIconsRss",
    domainName: "RSS",
    heading: "Clear RSS site icons?",
    confirmLabel: "Clear site icons",
    matchesDomain: (feed) =>
      !MastodonService.isResolvedFeedUrl(feed.url) &&
      !MediaService.isYouTubeFeed(feed.url) &&
      feed.mediaType !== "podcast",
    clearIconOnDisable: (entries) => {
      for (const { feed, needsRefresh } of entries) {
        if (needsRefresh && feed.iconUrl) {
          feed.iconUrl = "";
        }
      }
    },
  },
  {
    settingName: "Use album/show artwork for Podcast feeds",
    settingDesc:
      "Replace the standard podcast mic icon with the album/show artwork when one is available",
    settingKey: "useDomainIconsPodcast",
    domainName: "Podcast",
    heading: "Clear podcast artwork?",
    confirmLabel: "Clear artwork",
    matchesDomain: (feed) => feed.mediaType === "podcast",
    clearIconOnDisable: (entries) => {
      for (const { feed, needsRefresh } of entries) {
        if (needsRefresh && feed.iconUrl) {
          feed.iconUrl = "";
        }
      }
    },
  },
  {
    settingName: "Use profile images for Mastodon feeds",
    settingDesc:
      "Replace the standard Mastodon feed icon with the feed profile image when one is available, otherwise the site favicon",
    settingKey: "useDomainIconsMastodon",
    domainName: "Mastodon",
    heading: "Clear Mastodon profile images?",
    confirmLabel: "Clear profile images",
    matchesDomain: (feed) => MastodonService.isResolvedFeedUrl(feed.url),
    clearIconOnDisable: (entries) => {
      for (const { feed, needsRefresh } of entries) {
        if (needsRefresh) {
          feed.iconUrl = "";
        }
      }
    },
  },
];

function isWriteBlocked(plugin: SidebarSettingsPlugin): boolean {
  return (
    (plugin as { isStorageWriteBlocked?: boolean }).isStorageWriteBlocked ===
    true
  );
}

/**
 * Applies a feed icon toggle: turning it on looks up the icons in the
 * background, and turning it off asks first, then clears the cached ones.
 * Declining the prompt leaves the stored value on, so the caller redraws.
 */
export async function applyDomainIconToggle(
  plugin: SidebarSettingsPlugin,
  settingKey: DomainIconKey,
  value: boolean,
): Promise<void> {
  const options = DOMAIN_ICON_TOGGLES.find(
    (toggle) => toggle.settingKey === settingKey,
  );
  if (!options) throw new Error(`Unknown feed icon setting: ${settingKey}`);
  const {
    domainName,
    heading,
    confirmLabel,
    matchesDomain,
    clearIconOnDisable,
  } = options;

  const oldValue = !!plugin.settings.display[settingKey];
  const settings = plugin.settings as unknown as Record<string, unknown>;
  const feeds =
    (settings.feeds as
      | Array<{
          url: string;
          iconUrl?: string;
          title: string;
          mediaType?: "article" | "video" | "podcast";
          items: FeedItem[];
        }>
      | undefined) ?? [];
  const availableTags =
    (settings.availableTags as
      Array<{ name: string; id?: string }> | undefined) ?? [];

  // ── Transition: OFF → ON ───────────────────────────────────────────────
  if (!oldValue && value) {
    plugin.settings.display[settingKey] = true;
    await plugin.saveSettings();

    // Re-fetch all matching feed icons asynchronously
    void (async () => {
      const entries = collectDomainFeeds(
        await plugin.getDirectFeeds(),
        matchesDomain,
      );
      await fetchDomainFeedIcons(
        entries,
        plugin.settings.display,
        availableTags,
        plugin.settings.media,
        feedProxyFromSettings(plugin.settings),
      );
      await plugin.saveSettings();
      new Notice(
        `Looked up profile images for ${entries.filter((e) => e.needsRefresh).length} ${domainName} feed${entries.filter((e) => e.needsRefresh).length === 1 ? "" : "s"}.`,
      );
      const view = await plugin.getActiveDashboardView();
      if (view) {
        view.render();
      }
    })();
    return;
  }

  // ── Transition: ON → OFF ───────────────────────────────────────────────
  if (oldValue && !value) {
    const entries = collectDomainFeeds(feeds, matchesDomain);
    const iconCountByUrl = new Map<string, number>();
    for (const { feed, needsRefresh } of entries as {
      feed: Feed;
      needsRefresh: boolean;
    }[]) {
      if (needsRefresh && feed.iconUrl) {
        iconCountByUrl.set(feed.url, (iconCountByUrl.get(feed.url) || 0) + 1);
      }
    }
    const iconCount = iconCountByUrl.size;

    const confirmed = await showDomainIconToggleConfirm(plugin.app, {
      domainName,
      heading,
      description:
        iconCount > 0
          ? `${iconCount} ${domainName} feed${iconCount === 1 ? "" : "s"} currently use a profile image. Cached profile-image URLs in your feeds will be cleared. Cached favicons or domain images already shown in the feeds list are unaffected.`
          : `Existing feeds may have cached profile-image URLs from when the setting was enabled. Cleared feeds will revert to the standard RSS or domain/favicon icon.`,
      cancelLabel: "Cancel",
      confirmLabel,
      onConfirm() {
        if (isWriteBlocked(plugin)) return;
        clearIconOnDisable(entries as { feed: Feed; needsRefresh: boolean }[]);
      },
    });

    // The prompt can stay open while storage turns read-only or starts syncing.
    if (confirmed && !isWriteBlocked(plugin)) {
      plugin.settings.display[settingKey] = false;
      await plugin.saveSettings();
      const view = await plugin.getActiveDashboardView();
      if (view) {
        view.render();
      }
    }
    return;
  }

  // ── No-op: toggle was already in the target state ──────────────────────
  plugin.settings.display[settingKey] = value;
  await plugin.saveSettings();
}
