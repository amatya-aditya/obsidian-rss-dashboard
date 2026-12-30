import { Menu, MenuItem, Notice, App, Modal, setIcon, Setting } from "obsidian";
import { countTagRows, type TagRowCount } from "../utils/tag-row-counts";
import { renderTagRowCount } from "./sidebar-tag-count";
import { STARRED_FILTER } from "../utils/starred-filter";
import { AccessibleModal } from "../utils/accessible-modal";
import {
  Feed,
  Folder,
  Tag,
  RssDashboardSettings,
  FeedKeywordRulesSettings,
  ArticleContentFirst,
  FeedEncoding,
  FeedShardHealth,
} from "../types/types";
import { collectFolderPaths } from "../utils/folder-paths";
import { isFeedImportFailed } from "../utils/feed-import-status";
import { AddFeedModal, EditFeedModal } from "../modals/feed-manager-modal";
import { FolderAutoTagModal } from "../modals/feed-manager/folder-auto-tag-modal";
import {
  buildFolderTagConfirmMessage,
  removeAllTagsFromFeeds,
  syncFolderAutoTagsOnFeeds,
} from "../utils/folder-tag-sync";
import {
  applyTagAppearance,
  colorRgb,
  createTagWithAppearanceChanges,
  DEFAULT_TAG_COLOR,
  DEFAULT_TAG_TEXT_COLOR,
  sameTagColor,
} from "../utils/tag-colors";
import { AddTagModal } from "../modals/add-tag-modal";
import { confirmTagDeletion } from "../modals/tag-deletion-confirmation";
import { showEditTagModal } from "../utils/tag-utils";
import { deleteTagFromSettings } from "../utils/tag-settings";
import { windowInstanceOf } from "../utils/platform-utils";
import { attachLongPress } from "../utils/long-press";
import type { ArticleStateChange } from "../utils/article-update";
import { addInputClearButton } from "../utils/input-clear-button";
import { addTagColorPaletteControl } from "./tag-color-palette-control";
import { addTagOpacityControl } from "./tag-opacity-control";
import { markMenuItemDestructive } from "../utils/destructive-menu-item";
import { isDomNode } from "../utils/dom-node";
import {
  SidebarSearchService,
  type SidebarSearchMatches,
  type SidebarSearchQuery,
} from "../services/sidebar-search-service";
import {
  ArticleRegexSearchWorkerRunner,
  type SearchWorkerFactory,
} from "../utils/article-regex-search-worker";
import { FolderNameModal } from "../modals/folder-name-modal";
import type RssDashboardPlugin from "../../main";
import { applyFeedSortOrder } from "../utils/sidebar-sort-utils";
import {
  getFeedDropPlacement,
  getFolderDropPlacement,
  isFeedInSelectedFolder,
  resolveMovedCurrentFolder,
  toggleFolderInSelection,
} from "../utils/sidebar-row-interactions";
import { applyFolderSortOrder } from "../utils/sidebar-folder-sort-utils";
import { renderFeedBadges, renderFeedIcon } from "./sidebar-feed-row";
import { applyUnreadBadgeStyles } from "./sidebar-badge-styles";
import {
  applySidebarRowSemantics,
  syncFolderExpanded,
  syncSidebarRowName,
} from "./sidebar-row-semantics";
import { SidebarSearchOptions } from "./sidebar-search-options";
import {
  attachSidebarFocusSync,
  isSidebarRowReachable,
  setSidebarTabStop,
} from "./sidebar-focus-sync";
import { markNamedLandmark } from "../utils/landmarks";
import { clearMovedSelection, reportBatchMove } from "./sidebar-selection";
import { renderSidebarHeader, type SidebarHeaderHost } from "./sidebar-header";
import {
  showSidebarFolderContextMenu,
  type SidebarFolderMenuHost,
} from "./sidebar-folder-menu";
import { DISCOVER_SCOPE } from "../discover/discover-topics";
import { QUEUE_SCOPE } from "../services/playback-queue-service";
import { openQueueTab } from "../views/queue-tab";
import { describeQueueRow, showQueueRowMenu } from "./sidebar-queue-row";
import {
  addDeleteReadItem,
  type DeleteReadCallback,
} from "./sidebar-delete-read-menu";
import { addQueueAllItem, type QueueAllHost } from "./sidebar-queue-menu";
import {
  attachSidebarRootAreaEvents,
  type SidebarRootAreaHost,
} from "./sidebar-root-area";
import {
  moveFeedsAndInsert,
  moveFolder,
  setFolderFeedSortCustom,
  setFolderSortCustom,
} from "../services/sidebar-ordering-controller";
import {
  batchMoveFeedsAndFolders,
  describeBatchMove,
  describeRefusedFolders,
} from "../services/sidebar-batch-move";
import { attachRefreshStatusDetails } from "./refresh-status-details";
import { RefreshDetailsModal } from "../modals/refresh-details-modal";
import {
  IMPORT_FAILURE_LABEL,
  REFRESH_FAILURE_LABEL,
  formatFeedErrorLine,
  getFeedErrorDetail,
} from "../utils/feed-error";
import {
  formatRefreshStatusTime,
  getFailingFeeds,
  getRefreshStatus,
  type RefreshStatus,
  type RefreshStatusScope,
} from "../utils/refresh-status";
import { getEffectiveRefreshIntervalMinutes } from "../utils/refresh-intervals";
import { largeFeedFileWarning } from "../utils/sync-file-size";
import { getGlobalRefreshInterval } from "../utils/mobile-settings";
import { smoothScrollBehavior } from "../utils/motion-preference";

export interface SidebarOptions {
  currentFolder: string | null;
  currentFeed: Feed | null;
  selectedTags: string[];
  tagsCollapsed: boolean;
  collapsedFolders: string[];
  selectedFolders: string[];
  selectedFeeds?: string[];
}

export interface SidebarCallbacks {
  onFolderClick: (folder: string | null) => void;
  onFeedClick: (feed: Feed, e?: MouseEvent) => void;
  onTagToggle: (tag: string) => void;
  /** Per tag row, what a click lists and what keyword rules hide of it. */
  getTagRowCounts?: () => ReadonlyMap<string, TagRowCount>;
  onClearTags: () => void;
  onTagFilterModeChange: (mode: "and" | "or" | "not") => void;
  onToggleTagsCollapse: () => void;
  onToggleFolderCollapse: (folder: string, shouldRerender?: boolean) => void;
  onBatchToggleFolders?: (
    foldersToCollapse: string[],
    foldersToExpand: string[],
  ) => void;
  onAddFolder: (name: string) => void;
  onAddSubfolder: (parent: string, name: string) => void;
  onAddFeed: (
    title: string,
    url: string,
    folder: string,
    autoDeleteDuration?: number,
    maxItemsLimit?: number,
    scanInterval?: number,
    feedKeywordRules?: FeedKeywordRulesSettings,
    customTemplate?: string,
    excludeFromRefresh?: boolean,
    customTags?: string[],
    feedEncoding?: FeedEncoding,
    articleContentFirst?: ArticleContentFirst,
  ) => Promise<void>;
  onEditFeed: (feed: Feed, title: string, url: string, folder: string) => void;
  onDeleteFeed: (feed: Feed) => void;
  onDeleteFolder: (folder: string) => void;
  onDeleteRead?: DeleteReadCallback;
  onRefreshFeeds: () => Promise<void> | void;
  onRetryFailedFeeds?: () => Promise<void> | void;
  onRetryImport?: (feed: Feed) => Promise<void> | void;
  onUpdateFeed: (feed: Feed) => Promise<void>;
  onImportOpml: () => void;
  onExportOpml: () => void;
  onToggleSidebar: () => void;
  onOpenSettings?: () => void;
  onManageFeeds?: () => void;
  onActivateDashboard?: () => void;
  onActivateDiscover?: () => void;
  onFolderMultiSelect?: (folders: string[]) => void;
  // The sidebar moved its selection: clear it, and nothing else.
  onSelectionCleared?: () => void;
  onRangeSelect?: (clickedKey: string, visibleKeys: string[]) => void;
  /** The Search settings toggle changed the preference the Dashboard shares. */
  onSearchOptionsToggled?: () => void;
}

type SidebarFocusTarget =
  | { type: "all-feeds" }
  | { type: "queue" }
  | { type: "folder"; path: string }
  | { type: "feed"; url: string };

type SidebarRowDescriptor = {
  key: string;
  target: SidebarFocusTarget;
  element: HTMLElement;
  feed?: Feed;
  folderPath?: string;
  folderName?: string;
  expandable?: boolean;
};

/**
 * Reads a JSON string-array drag payload. Returns an empty list when the
 * payload is absent or malformed, so the caller falls back to the
 * single-item key.
 */
function parseDraggedStringList(raw: string): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) &&
      parsed.every((item): item is string => typeof item === "string")
      ? parsed
      : [];
  } catch {
    return [];
  }
}

interface InputDraft {
  focused: boolean;
  start: number | null;
  end: number | null;
  direction: "forward" | "backward" | "none" | null;
}

interface EditorDrafts {
  search: InputDraft | null;
  tagName: (InputDraft & { value: string }) | null;
  tagColor: string | null;
}

export class Sidebar {
  private container: HTMLElement;
  private settings: RssDashboardSettings;
  private options: SidebarOptions;
  private callbacks: SidebarCallbacks;
  private app: App;
  private plugin: RssDashboardPlugin;
  private cachedFolderPaths: string[] | null = null;
  private isSearchExpanded = false;
  private searchQuery = "";
  private searchTimeout: number | null = null;
  private regexSearchWorker: ArticleRegexSearchWorkerRunner | null = null;
  private regexSearchVersion = 0;
  private readonly searchOptions = new SidebarSearchOptions({
    getSettings: () => this.settings,
    getQuery: () => this.searchQuery,
    onToggled: () => {
      void this.plugin.saveSettings();
      this.callbacks.onSearchOptionsToggled?.();
    },
  });
  private readonly searchWorkerFactory?: SearchWorkerFactory;
  private isTagsExpanded = false;
  private hasTagSearchResults = false;
  private isAddTagExpanded = false;
  private pendingImportFeedUrls = new Set<string>();
  private processingImportFeedUrls = new Set<string>();
  private iconBtnEls = new Map<string, HTMLElement>();
  private iconActions = new Map<string, (e?: MouseEvent) => void>();
  private resizeObserver: ResizeObserver | null = null;
  private sidebarRows: SidebarRowDescriptor[] = [];
  private openConfirmModal: Modal | null = null;
  private focusedSidebarTarget: SidebarFocusTarget | null = null;
  private isSidebarKeyboardFocused = false;
  private detachFocusSync: (() => void) | null = null;
  private isRestoringRowFocus = false;
  private refreshStatusDetailCleanups = new Map<HTMLElement, () => void>();
  /** The refresh and import state each rendered feed row was drawn with. */
  private feedRowStates = new WeakMap<HTMLElement, string>();

  private getCachedFolderPaths(): string[] {
    if (!this.cachedFolderPaths) {
      this.cachedFolderPaths = collectFolderPaths(this.settings.folders ?? [], {
        sort: false,
      });
    }
    return this.cachedFolderPaths;
  }

  public clearFolderPathCache(): void {
    this.cachedFolderPaths = null;
  }

  private clearRefreshStatusDetails(): void {
    for (const cleanup of this.refreshStatusDetailCleanups.values()) cleanup();
    this.refreshStatusDetailCleanups.clear();
  }

  private getRefreshDetailLines(
    feeds: Feed[],
    scope: RefreshStatusScope,
  ): string[] {
    const status = getRefreshStatus({
      feeds,
      globalIntervalMinutes: getGlobalRefreshInterval(this.settings),
      globalCompletionAt: this.settings.lastGlobalRefreshCompletedAt,
      activeFeedUrls: new Set(this.plugin.activeRefreshState?.keys() ?? []),
      scope,
    });
    const lines = [
      `${status.completionLabel}: ${formatRefreshStatusTime(status.completionAt, true)}`,
    ];
    if (!status.isApplicable) return lines;

    if (scope === "feed") {
      const feed = feeds[0];
      if (!feed) return lines;
      const interval = getEffectiveRefreshIntervalMinutes(
        feed,
        getGlobalRefreshInterval(this.settings),
      );
      lines.push(
        interval === null
          ? "Automatic refresh off"
          : `Effective interval: ${interval} minutes`,
      );
      if (status.nextDueAt !== null) {
        lines.push(
          `Next scheduled refresh: ${status.nextDueAt === 0 ? "Due now" : formatRefreshStatusTime(status.nextDueAt, true)}`,
        );
      }
      lines.push(...this.getFeedShardWarnings(feed));
      if (status.refreshingCount > 0) lines.push("In progress");
      if (feed.excludeFromRefresh) lines.push("Excluded from global refresh");
      return lines;
    }

    const coverage = getRefreshStatus({
      feeds,
      globalIntervalMinutes: getGlobalRefreshInterval(this.settings),
      scope: "aggregate",
    });
    lines.push(
      `Aggregate coverage: ${formatRefreshStatusTime(coverage.completionAt, true)}`,
    );
    if (status.nextDueAt !== null) {
      lines.push(
        `Next scheduled refresh: ${status.nextDueAt === 0 ? "Due now" : formatRefreshStatusTime(status.nextDueAt, true)}`,
      );
    }
    this.appendRefreshStatusCounts(lines, status);
    return lines;
  }

  private appendRefreshStatusCounts(
    lines: string[],
    status: RefreshStatus,
  ): void {
    if (status.failingCount > 0)
      lines.push(`Feeds currently failing: ${status.failingCount}`);
    if (status.refreshingCount > 0)
      lines.push(`Refreshing ${status.refreshingCount} feeds...`);
    if (status.automaticOffCount > 0)
      lines.push(`Automatic refresh off: ${status.automaticOffCount}`);
    if (status.excludedCount > 0)
      lines.push(`Feeds excluded from global refresh: ${status.excludedCount}`);
    if (status.neverCheckedCount > 0)
      lines.push(`Feeds not yet checked: ${status.neverCheckedCount}`);
  }

  /**
   * The feed's own error lines, refresh failure first, for the surfaces that
   * show the message inline without the dialog's structured error area: the
   * hover popup and the row's screen-reader description.
   *
   * Capped here, like the badge name and the status-bar segment. The stored
   * message is kept in full, and the full text is what the dialog and the copy
   * action show.
   */
  private getFeedErrorLines(
    feeds: Feed[],
    scope: RefreshStatusScope,
  ): string[] {
    if (scope !== "feed") return [];
    const feed = feeds[0];
    if (!feed) return [];
    const detail = getFeedErrorDetail(feed);
    const lines: string[] = [];
    if (detail.refreshError) {
      lines.push(
        formatFeedErrorLine(REFRESH_FAILURE_LABEL, detail.refreshError, true),
      );
    }
    if (detail.importError) {
      lines.push(
        formatFeedErrorLine(IMPORT_FAILURE_LABEL, detail.importError, true),
      );
    }
    return lines;
  }

  private attachRefreshDetails(
    row: HTMLElement,
    feeds: Feed[],
    scope: RefreshStatusScope,
  ): void {
    const getLines = () => [
      ...this.getRefreshDetailLines(feeds, scope),
      ...this.getFeedErrorLines(feeds, scope),
    ];
    this.refreshStatusDetailCleanups.set(
      row,
      attachRefreshStatusDetails({
        row,
        description: () => `Refresh details. ${getLines().join(". ")}`,
        render: (popup) => {
          popup.createEl("strong", { text: "Refresh details" });
          for (const line of getLines()) {
            popup.createDiv({
              cls: "rss-dashboard-refresh-details-line",
              text: line,
            });
          }
        },
      }),
    );
  }

  private attachRefreshActionDetails(row: HTMLElement): void {
    const actionText = "Refresh all feeds. Shift+click to retry failed feeds.";
    this.refreshStatusDetailCleanups.set(
      row,
      attachRefreshStatusDetails({
        row,
        description: () => actionText,
        render: (popup) => {
          popup.createDiv({
            cls: "rss-dashboard-refresh-details-line",
            text: actionText,
          });
        },
      }),
    );
  }

  /**
   * The merged feed error dialog, shared by every `Refresh details` item.
   *
   * `_anchor` is the row or container the menu item was opened from. It is kept
   * because the folder-menu host passes it and that contract is unchanged; the
   * dialog needs no anchor of its own.
   */
  private showRefreshDetails(
    _anchor: HTMLElement,
    feeds: Feed[],
    scope: RefreshStatusScope,
  ): void {
    new RefreshDetailsModal(this.app, {
      title: "Refresh details",
      lines: this.getRefreshDetailLines(feeds, scope),
      errors: getFailingFeeds({ feeds, scope }).map(getFeedErrorDetail),
    }).open();
  }

  /** Opens the feed error dialog for one feed, from its sidebar badge or menu. */
  private showFeedErrorDialog(feed: Feed): void {
    new RefreshDetailsModal(this.app, {
      title: "Feed error",
      lines: [],
      errors: [getFeedErrorDetail(feed)],
    }).open();
  }

  constructor(
    app: App,
    container: HTMLElement,
    plugin: RssDashboardPlugin,
    settings: RssDashboardSettings,
    options: SidebarOptions,
    callbacks: SidebarCallbacks,
    searchWorkerFactory?: SearchWorkerFactory,
  ) {
    this.app = app;
    this.container = container;
    this.plugin = plugin;
    this.settings = settings;
    this.options = options;
    this.callbacks = callbacks;
    this.searchWorkerFactory = searchWorkerFactory;
    this.detachFocusSync = attachSidebarFocusSync(container, {
      onKeyboardFocus: (target) => this.syncKeyboardFocusFromDom(target),
      onFocusLeaveSidebar: () => this.blurSidebarFocus(),
    });
  }

  public destroy(): void {
    this.detachFocusSync?.();
    this.detachFocusSync = null;
    this.clearSearchTimeout();
    this.cancelRegexSearch();
    this.clearRefreshStatusDetails();
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
  }

  public render(): void {
    this.clearSearchTimeout();
    this.cancelRegexSearch();
    const scrollPosition = this.container.scrollTop;

    // Also preserve folders section scroll if it exists
    let foldersScroll = 0;
    const oldFoldersSection = this.container.querySelector(
      ".rss-dashboard-feed-folders-section",
    );
    if (oldFoldersSection) {
      foldersScroll = oldFoldersSection.scrollTop;
    }

    const editorDrafts = this.captureEditorDrafts();

    this.clearRefreshStatusDetails();
    this.container.empty();
    this.container.addClass("rss-dashboard-sidebar");
    this.container.tabIndex = -1;
    this.sidebarRows = [];

    const spacing = this.settings.display.sidebarRowSpacing ?? 10;
    this.container.style.setProperty("--sidebar-row-spacing", `${spacing}px`);

    const indentation = this.settings.display.sidebarRowIndentation ?? 20;
    this.container.style.setProperty(
      "--sidebar-row-indentation",
      `${indentation}px`,
    );
    const itemPaddingLeft = this.settings.display.sidebarItemPaddingLeft ?? 2;
    this.container.style.setProperty(
      "--sidebar-item-padding-left",
      `${itemPaddingLeft}px`,
    );
    const itemPaddingRight = this.settings.display.sidebarItemPaddingRight ?? 2;
    this.container.style.setProperty(
      "--sidebar-item-padding-right",
      `${itemPaddingRight}px`,
    );
    this.container.style.setProperty(
      "--rss-unread-badge-all-feeds-color",
      this.settings.display.allFeedsUnreadBadgeColor || "#8e44ad",
    );
    this.container.style.setProperty(
      "--rss-unread-badge-folder-color",
      this.settings.display.folderUnreadBadgeColor || "#d85b9f",
    );
    this.container.style.setProperty(
      "--rss-unread-badge-feed-color",
      this.settings.display.feedUnreadBadgeColor || "#8e44ad",
    );
    applyUnreadBadgeStyles(this.container, this.settings.display);
    this.refreshImportStatusLookups();

    const controlsSurface = this.container.createDiv({
      cls: "rss-dashboard-sidebar-controls-surface",
    });

    this.renderHeader(controlsSurface);
    // Legacy toggle-row flow (disabled):
    // this.renderToolbarToggle(controlsSurface);
    // if (!this.isSidebarToolbarCollapsed) {
    //   this.renderSearchDock(controlsSurface);
    // }
    this.renderSearchDock(controlsSurface);
    this.renderFeedFolders();
    this.applySearchFilterFromState();
    this.renderNavigationLandmark();
    this.syncFocusedSidebarTargetAfterRender();
    this.applySidebarFocusState();

    this.restoreEditorDrafts(editorDrafts);

    // Restore synchronously so a coalesced status redraw never snapshots the
    // transient zero scroll position left by the previous DOM rebuild.
    this.container.scrollTop = scrollPosition;
    const newFoldersSection = this.container.querySelector(
      ".rss-dashboard-feed-folders-section",
    );
    if (newFoldersSection) {
      newFoldersSection.scrollTop = foldersScroll;
    }

    // Attach ResizeObserver once; keep it across re-renders
    if (!this.resizeObserver) {
      this.resizeObserver = new ResizeObserver(() => {
        this.updateIconRowFades();
      });
      this.resizeObserver.observe(this.container);
    }
    // Update scroll fade indicators after layout settles
    window.requestAnimationFrame(() => {
      this.updateIconRowFades();
    });

    window.requestAnimationFrame(() => {
      this.container.scrollTop = scrollPosition;
      const newFoldersSection = this.container.querySelector(
        ".rss-dashboard-feed-folders-section",
      );
      if (newFoldersSection) {
        newFoldersSection.scrollTop = foldersScroll;
      }
    });
  }

  /**
   * Snapshots the search field and the inline add-tag editor, whose text,
   * colour, focus and caret live only in the DOM that render() discards.
   */
  private captureEditorDrafts(): EditorDrafts {
    const snapshot = (el: HTMLInputElement | null): InputDraft | null =>
      el
        ? {
            focused: el.ownerDocument.activeElement === el,
            start: el.selectionStart,
            end: el.selectionEnd,
            direction: el.selectionDirection,
          }
        : null;
    const query = <T extends HTMLElement>(sel: string) =>
      this.container.querySelector<T>(sel);
    const search = query<HTMLInputElement>(".rss-dashboard-search-input");
    const tagName = query<HTMLInputElement>(
      ".rss-dashboard-sidebar-add-tag-input",
    );
    const tagColor = query<HTMLInputElement>(".rss-dashboard-tag-color-picker");
    return {
      search: snapshot(search),
      tagName: tagName ? { ...snapshot(tagName)!, value: tagName.value } : null,
      tagColor: tagColor?.value ?? null,
    };
  }

  private restoreEditorDrafts(drafts: EditorDrafts): void {
    const apply = (
      el: HTMLInputElement | null,
      draft: InputDraft | null,
    ): void => {
      if (!el || !draft) return;
      // Queued after the render's own focus/select rAFs, so it has the last word.
      window.requestAnimationFrame(() => {
        if (!el.isConnected) return;
        if (draft.focused) {
          el.focus();
          if (draft.start !== null && draft.end !== null) {
            el.setSelectionRange(
              draft.start,
              draft.end,
              draft.direction ?? undefined,
            );
          }
        } else if (el.ownerDocument.activeElement === el) {
          el.blur();
        }
      });
    };
    const search = this.container.querySelector<HTMLInputElement>(
      ".rss-dashboard-search-input",
    );
    const tagName = this.container.querySelector<HTMLInputElement>(
      ".rss-dashboard-sidebar-add-tag-input",
    );
    const tagColor = this.container.querySelector<HTMLInputElement>(
      ".rss-dashboard-tag-color-picker",
    );
    apply(search, drafts.search);
    if (tagName && drafts.tagName) {
      tagName.value = drafts.tagName.value;
      apply(tagName, drafts.tagName);
    }
    if (tagColor && drafts.tagColor) tagColor.value = drafts.tagColor;
  }

  private refreshImportStatusLookups(): void {
    this.pendingImportFeedUrls.clear();
    this.processingImportFeedUrls.clear();

    const queue = this.plugin.backgroundImportQueue;
    if (!queue || queue.length === 0) {
      return;
    }

    for (const queuedFeed of queue) {
      this.pendingImportFeedUrls.add(queuedFeed.url);
      if (queuedFeed.importStatus === "processing") {
        this.processingImportFeedUrls.add(queuedFeed.url);
      }
    }
  }

  private renderFeedFolders(): void {
    const feedFoldersSection = this.container.createDiv({
      cls: "rss-dashboard-feed-folders-section",
    });
    const folderUnreadCountMap = this.buildFolderUnreadCountMap();

    // Render "All Feeds" button at the top
    this.renderAllFeedsButton(feedFoldersSection);
    this.renderQueueRow(feedFoldersSection);
    this.renderTagsSection(feedFoldersSection);

    if (this.settings.feeds.length === 0) {
      feedFoldersSection.createDiv({
        cls: "rss-dashboard-empty-state",
        text: "No feeds yet — add one of your own or visit the RSS Discover tab!",
      });
    }

    if (this.settings.folders && this.settings.folders.length > 0) {
      const sortOrder = this.settings.folderSortOrder || {
        by: "name",
        ascending: true,
      };
      const sortedFolders = this.applySortOrder(
        [...this.settings.folders],
        sortOrder,
      );

      sortedFolders.forEach((folderObj: Folder) =>
        this.renderFolder(
          folderObj,
          "",
          0,
          feedFoldersSection,
          folderUnreadCountMap,
        ),
      );
    }

    const allFolderPaths = new Set(this.getCachedFolderPaths());
    const rootFeeds = this.settings.feeds.filter(
      (feed) => !feed.folder || !allFolderPaths.has(feed.folder),
    );

    if (rootFeeds.length > 0) {
      // Wrap root feeds in indentation container
      const rootFeedsContainer = feedFoldersSection.createDiv({
        cls: "rss-dashboard-folder-feeds",
      });

      let filteredRootFeeds = this.settings.display.hideEmptyFeeds
        ? rootFeeds.filter(
            (feed) =>
              feed.items.length > 0 && feed.items.some((item) => !item.read),
          )
        : rootFeeds;

      const rootSortOrder = this.settings.folderFeedSortOrders?.[""];
      if (rootSortOrder) {
        filteredRootFeeds = this.applyFeedSortOrder(
          [...filteredRootFeeds],
          rootSortOrder,
        );
      }

      filteredRootFeeds.forEach((feed) => {
        this.renderFeed(feed, rootFeedsContainer);
      });
    }

    attachSidebarRootAreaEvents(feedFoldersSection, this.buildRootAreaHost());
  }

  private buildRootAreaHost(): SidebarRootAreaHost {
    return {
      settings: this.settings,
      options: this.options,
      callbacks: this.callbacks,
      plugin: this.plugin,
      render: () => this.render(),
      extractDragPayload: (dataTransfer) =>
        this.extractDragPayload(dataTransfer),
      batchMoveFeedsAndFoldersToFolder: (
        destinationFolderPath,
        feedUrls,
        folderPaths,
      ) =>
        this.batchMoveFeedsAndFoldersToFolder(
          destinationFolderPath,
          feedUrls,
          folderPaths,
        ),
      clearFolderPathCache: () => this.clearFolderPathCache(),
      showFolderNameModal: (options) => this.showFolderNameModal(options),
      addTopLevelFolder: (folderName) => this.addTopLevelFolder(folderName),
      showAddFeedModal: () => this.showAddFeedModal(),
    };
  }

  private renderTagsSection(
    container: HTMLElement,
    revealForSearch = false,
  ): void {
    if (!this.isTagsExpanded && !revealForSearch) return;

    const tagsSection = container.createDiv({
      cls: "rss-dashboard-sidebar-tags-section",
    });

    // Filter Mode Segmented Control
    const modeGroup = tagsSection.createDiv({
      cls: "rss-dashboard-tag-filter-mode-group",
    });

    const modes: ("and" | "or" | "not")[] = ["and", "or", "not"];
    modes.forEach((m) => {
      const active = this.settings.sidebarTagFilterMode === m;
      const btn = modeGroup.createEl("button", {
        cls: "rss-dashboard-tag-filter-mode-btn" + (active ? " is-active" : ""),
        text: m.toUpperCase(),
      });
      btn.addEventListener("click", () => {
        this.callbacks.onTagFilterModeChange(m);
        this.render();
      });
    });

    // Tag list
    const tagsList = tagsSection.createDiv({
      cls: "rss-dashboard-sidebar-tags-list",
    });

    const counts =
      this.callbacks.getTagRowCounts?.() ??
      countTagRows(
        this.settings.feeds.flatMap((feed) => feed.items),
        () => true,
        () => true,
      );

    this.renderStarredRow(tagsList, counts.get(STARRED_FILTER));

    this.settings.availableTags.forEach((tag) => {
      const selected = this.options.selectedTags.includes(tag.name);
      const row = tagsList.createDiv({
        cls: "rss-dashboard-sidebar-tag-row" + (selected ? " is-selected" : ""),
        attr: { "data-tag-name": tag.name },
      });

      const tagCheckbox = row.createEl("input", {
        attr: { type: "checkbox", "aria-label": tag.name },
        cls: "rss-dashboard-tag-checkbox",
      });
      tagCheckbox.checked = selected;

      const dot = row.createDiv({ cls: "rss-dashboard-tag-color-dot" });
      applyTagAppearance(dot, tag, this.settings);

      row.createSpan({
        text: tag.name,
        cls: "rss-dashboard-sidebar-tag-label",
      });

      renderTagRowCount(row, counts.get(tag.name));

      attachLongPress(row, (event) => {
        this.showTagContextMenu(event, tag);
      });

      row.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.showTagContextMenu(event, tag);
      });

      row.addEventListener("click", (e) => {
        e.preventDefault();
        this.callbacks.onTagToggle(tag.name);
        this.render();
      });
    });
    this.renderAddTagForm(tagsSection, revealForSearch);
  }

  /** A filter row that works like a tag row, with no tag behind it. */
  private renderStarredRow(
    tagsList: HTMLElement,
    count: TagRowCount | undefined,
  ): void {
    const selected = this.options.selectedTags.includes(STARRED_FILTER);
    const row = tagsList.createDiv({
      cls:
        "rss-dashboard-sidebar-tag-row rss-dashboard-sidebar-starred-row" +
        (selected ? " is-selected" : ""),
    });

    const checkbox = row.createEl("input", {
      attr: { type: "checkbox", "aria-label": "Starred" },
      cls: "rss-dashboard-tag-checkbox",
    });
    checkbox.checked = selected;

    setIcon(
      row.createDiv({ cls: "rss-dashboard-sidebar-starred-icon" }),
      "star",
    );
    row.createSpan({
      text: "Starred",
      cls: "rss-dashboard-sidebar-tag-label",
    });
    renderTagRowCount(row, count);

    row.addEventListener("click", (e) => {
      e.preventDefault();
      this.callbacks.onTagToggle(STARRED_FILTER);
      this.render();
    });
    // Not a tag, so no menu: neither the tag one nor the sidebar's.
    row.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
  }

  public refreshTagColors(): void {
    this.container
      .querySelectorAll<HTMLElement>(
        ".rss-dashboard-sidebar-tag-row[data-tag-name] .rss-dashboard-tag-color-dot",
      )
      .forEach((dot) => {
        const row = dot.closest<HTMLElement>(
          ".rss-dashboard-sidebar-tag-row[data-tag-name]",
        );
        const tag = this.settings.availableTags.find(
          (candidate) => candidate.name === row?.dataset.tagName,
        );
        if (tag) applyTagAppearance(dot, tag, this.settings);
      });
  }

  private renderAddTagForm(
    tagsSection: HTMLElement,
    revealForSearch: boolean,
  ): void {
    if (this.isAddTagExpanded) {
      const addRow = tagsSection.createDiv({
        cls: "rss-dashboard-sidebar-add-tag-row",
      });
      const defaultTagColor =
        this.settings.defaultTagColor ?? DEFAULT_TAG_COLOR;
      const defaultTagTextColor =
        this.settings.defaultTagTextColor ?? DEFAULT_TAG_TEXT_COLOR;
      const backgroundColorField = addRow.createDiv({
        cls: "rss-dashboard-sidebar-add-tag-color-field",
      });
      const cp = backgroundColorField.createEl("input", {
        attr: {
          type: "color",
          value: colorRgb(defaultTagColor),
          "aria-label": "Tag background color",
        },
        cls: "rss-dashboard-tag-color-picker",
      });
      addTagColorPaletteControl({
        container: backgroundColorField,
        input: cp,
        fieldName: "Background",
      });
      const backgroundOpacity = addTagOpacityControl(
        backgroundColorField,
        defaultTagColor,
        "Background opacity",
      );
      cp.addEventListener("input", () => backgroundOpacity.setColor(cp.value));
      cp.addEventListener("change", () => backgroundOpacity.setColor(cp.value));
      const textColorField = addRow.createDiv({
        cls: "rss-dashboard-sidebar-add-tag-color-field",
      });
      const textColorInput = textColorField.createEl("input", {
        attr: {
          type: "color",
          value: colorRgb(defaultTagTextColor),
          "aria-label": "Tag text color",
        },
        cls: "rss-dashboard-tag-color-picker rss-dashboard-sidebar-add-tag-text-color",
      });
      addTagColorPaletteControl({
        container: textColorField,
        input: textColorInput,
        fieldName: "Text",
      });
      const textOpacity = addTagOpacityControl(
        textColorField,
        defaultTagTextColor,
        "Text opacity",
      );
      textColorInput.addEventListener("input", () =>
        textOpacity.setColor(textColorInput.value),
      );
      textColorInput.addEventListener("change", () =>
        textOpacity.setColor(textColorInput.value),
      );
      const input = addRow.createEl("input", {
        attr: { type: "text", placeholder: "New tag..." },
        cls: "rss-dashboard-sidebar-add-tag-input",
      });
      addInputClearButton(input, { fill: true });
      const addBtn = addRow.createEl("button", {
        cls: "rss-dashboard-sidebar-add-tag-btn",
        text: "Add",
      });
      const cancelBtn = addRow.createDiv({
        cls: "rss-dashboard-sidebar-add-tag-cancel-btn",
      });
      setIcon(cancelBtn, "x");

      cancelBtn.addEventListener("click", () => {
        this.isAddTagExpanded = false;
        this.render();
      });

      const submit = () => {
        const val = input.value.trim();
        if (!val) {
          this.isAddTagExpanded = false;
          this.render();
          return;
        }
        if (
          this.settings.availableTags.some(
            (t) => t.name.toLowerCase() === val.toLowerCase(),
          )
        ) {
          new Notice("Tag already exists");
          return;
        }
        this.settings.availableTags.push(
          createTagWithAppearanceChanges(
            val,
            {
              background: backgroundOpacity.value(),
              text: textOpacity.value(),
            },
            {
              background: !sameTagColor(
                backgroundOpacity.value(),
                defaultTagColor,
              ),
              text: !sameTagColor(textOpacity.value(), defaultTagTextColor),
            },
          ),
        );
        void this.plugin.saveSettings();
        this.app.workspace.trigger("rss-dashboard:tags-mutated");
        input.value = "";
        this.isAddTagExpanded = false;
        this.render();
      };

      addBtn.addEventListener("click", submit);
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") submit();
        if (e.key === "Escape") {
          this.isAddTagExpanded = false;
          this.render();
        }
      });

      // Auto-focus the input
      if (!revealForSearch) {
        window.requestAnimationFrame(() => {
          input.focus();
        });
      }
    } else {
      const addToggle = tagsSection.createDiv({
        cls: "rss-dashboard-sidebar-add-tag-toggle",
      });
      setIcon(addToggle, "plus");
      addToggle.createSpan({
        text: "Add new tag...",
        cls: "rss-dashboard-sidebar-add-tag-toggle-label",
      });
      addToggle.addEventListener("click", () => {
        this.isAddTagExpanded = true;
        this.render();
      });
    }
  }

  private renderAllFeedsButton(container: HTMLElement): void {
    const totalFeeds = this.settings.display.hideEmptyFeeds
      ? this.settings.feeds.filter(
          (f) => f.items.length > 0 && f.items.some((i) => !i.read),
        ).length
      : this.settings.feeds.length;

    const totalUnread = this.settings.feeds.reduce(
      (sum, feed) => sum + feed.items.filter((item) => !item.read).length,
      0,
    );

    const isAllActive =
      this.options.currentFolder === null &&
      this.options.currentFeed === null &&
      this.options.selectedTags.length === 0;

    const allFeedsButton = container.createDiv({
      cls: "rss-dashboard-all-feeds-button" + (isAllActive ? " active" : ""),
    });
    allFeedsButton.setAttr("tabindex", "-1");
    this.attachRefreshActionDetails(allFeedsButton);
    this.registerSidebarRow({ type: "all-feeds" }, allFeedsButton);
    const isRefreshActive =
      this.plugin.isMultiFeedRefreshActive ||
      (this.plugin.activeRefreshState?.size ?? 0) > 0;
    const isCancellable = this.plugin.isGlobalRefreshCancellable ?? false;

    // Feed icon (refresh button) - clickable
    const refreshLabelId = `rss-dashboard-refresh-all-feeds-${Math.random()
      .toString(36)
      .slice(2)}`;
    allFeedsButton.createSpan({
      cls: "rss-dashboard-refresh-details-sr-only",
      text: isCancellable
        ? "Refresh in progress. Click to stop."
        : "Refresh all feeds. Shift+click to retry failed feeds.",
      attr: { id: refreshLabelId },
    });
    const feedIcon = allFeedsButton.createEl("button", {
      cls:
        "rss-dashboard-all-feeds-icon" +
        (isCancellable ? " stop" : isRefreshActive ? " refreshing" : ""),
      attr: {
        type: "button",
        "aria-label": isCancellable ? "Stop refresh" : "Refresh all feeds",
        "aria-labelledby": refreshLabelId,
      },
    });
    setIcon(feedIcon, isCancellable ? "square-stop" : "refresh-cw");
    feedIcon.addEventListener("click", (e) => {
      e.stopPropagation();
      if (this.plugin.isGlobalRefreshCancellable) {
        this.plugin.cancelGlobalRefresh();
        return;
      }
      if (this.plugin.isMultiFeedRefreshActive) return;
      void this.handleRefresh(e);
    });

    // Label with count
    const labelContainer = allFeedsButton.createDiv({
      cls: "rss-dashboard-all-feeds-label-container",
    });

    labelContainer.createDiv({
      cls: "rss-dashboard-all-feeds-label",
      text: `All feeds (${totalFeeds})`,
    });

    if (isCancellable) {
      const progress = this.plugin.globalRefreshProgress ?? {
        completed: 0,
        total: 0,
      };
      labelContainer.createSpan({
        cls: "rss-dashboard-all-feeds-progress",
        text: `${progress.completed}/${progress.total}`,
      });
    }

    const rightContainer = allFeedsButton.createDiv({
      cls: "rss-dashboard-all-feeds-right",
    });

    // Unread count badge (purple)
    if (this.settings.display.showAllFeedsUnreadBadges && totalUnread > 0) {
      rightContainer.createDiv({
        cls: "rss-dashboard-all-feeds-unread",
        text: totalUnread.toString(),
      });
    }

    applySidebarRowSemantics(allFeedsButton, { current: isAllActive });

    // Click handler
    allFeedsButton.addEventListener("click", () => {
      this.callbacks.onFolderClick(null);
    });

    // Context menu for mark all as read
    allFeedsButton.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.showAllFeedsContextMenu(e);
    });
  }

  private renderQueueRow(container: HTMLElement): void {
    const queue = this.plugin.playbackQueue;
    if (!queue || this.settings.display.showQueueInSidebar === false) return;
    const isActive = this.options.currentFolder === QUEUE_SCOPE;
    const row = container.createDiv({
      cls: "rss-dashboard-all-feeds-button rss-dashboard-queue-button",
    });
    row.toggleClass("active", isActive);
    row.setAttr("tabindex", "-1");
    this.registerSidebarRow({ type: "queue" }, row);
    setIcon(row.createSpan("rss-dashboard-queue-button-icon"), "list-music");
    const { name, time } = describeQueueRow(
      queue.items(),
      this.settings.display,
    );
    row
      .createDiv("rss-dashboard-all-feeds-label-container")
      .createDiv({ cls: "rss-dashboard-all-feeds-label", text: name });
    if (time) {
      row
        .createDiv("rss-dashboard-all-feeds-right")
        .createDiv({ cls: "rss-dashboard-queue-time", text: time });
    }
    applySidebarRowSemantics(row, { current: isActive });
    row.addEventListener("click", () => {
      this.callbacks.onFolderClick(QUEUE_SCOPE);
    });
    const showMenu = (event: MouseEvent): void =>
      showQueueRowMenu(event, {
        display: this.settings.display,
        openIn: (place) => void openQueueTab(this.app, place),
        save: () => void this.plugin.saveSettings().then(() => this.render()),
      });
    attachLongPress(row, showMenu);
    row.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
      showMenu(event);
    });
  }

  /** Keeps the time in the Queue row current while something plays. */
  public updateQueueRowTime(): void {
    const queue = this.plugin.playbackQueue;
    const textEl = this.container.querySelector(".rss-dashboard-queue-time");
    if (!queue || !textEl) return;
    const { time } = describeQueueRow(queue.items(), this.settings.display);
    if (textEl.textContent !== time) textEl.setText(time);
  }

  /** Shows the queue's new item count without redrawing the sidebar. */
  public refreshQueueRow(): void {
    const row = this.sidebarRows.find(({ target }) => target.type === "queue");
    if (!row) return;
    this.replaceRenderedRow(row.element, (scratch) =>
      this.renderQueueRow(scratch),
    );
  }

  public refreshGlobalRefreshProgressOnly(): void {
    const progress = this.plugin.globalRefreshProgress ?? {
      completed: 0,
      total: 0,
    };
    const progressEl = this.container.querySelector<HTMLElement>(
      ".rss-dashboard-all-feeds-progress",
    );
    if (progressEl) {
      progressEl.setText(`${progress.completed}/${progress.total}`);
    }
  }

  /**
   * Applies refresh-status changes to the rendered rows without rebuilding
   * the sidebar. render() replaces the scrolling element, which ends an
   * in-progress touch scroll on iOS, so a refresh run reports through here
   * and leaves structural changes to the full render that ends the run.
   * Only feed rows whose feed or refresh state changed are redrawn, and those
   * of `changedFeedUrls`, whose articles changed.
   */
  public refreshStatusInPlace(changedFeedUrls?: ReadonlySet<string>): void {
    if (!this.container.querySelector(".rss-dashboard-feed-folders-section")) {
      this.render();
      return;
    }

    this.refreshImportStatusLookups();
    const feedsByUrl = new Map(
      this.settings.feeds.map((feed) => [feed.url, feed]),
    );
    for (const row of [...this.sidebarRows]) {
      if (row.target.type === "all-feeds") {
        this.replaceRenderedRow(row.element, (scratch) =>
          this.renderAllFeedsButton(scratch),
        );
        continue;
      }
      if (row.target.type !== "feed") continue;
      const feed = feedsByUrl.get(row.target.url);
      if (
        !feed ||
        (feed === row.feed &&
          !changedFeedUrls?.has(feed.url) &&
          this.feedRowStates.get(row.element) === this.getFeedRowState(feed))
      ) {
        continue;
      }
      this.replaceRenderedRow(row.element, (scratch) =>
        this.renderFeed(feed, scratch),
      );
    }
    this.updateFolderUnreadBadges();
  }

  private getFeedRowState(feed: Feed): string {
    return [
      this.plugin.activeRefreshState?.get(feed.url)?.status ?? "",
      this.processingImportFeedUrls.has(feed.url),
      this.pendingImportFeedUrls.has(feed.url),
      this.getFeedShardWarnings(feed).length > 0,
      feed.importStatus ?? "",
      feed.importError ?? "",
    ].join("|");
  }

  /**
   * Swaps one rendered row for a freshly built one at the same position,
   * keeping its keyboard-focus, search-filter and DOM-focus state.
   */
  private replaceRenderedRow(
    oldEl: HTMLElement,
    build: (scratch: HTMLElement) => void,
  ): void {
    const scratch = oldEl.win.createDiv();
    const firstNewRow = this.sidebarRows.length;
    build(scratch);
    const newEl = scratch.firstElementChild;
    const newRows = this.sidebarRows.splice(firstNewRow);
    if (!newEl?.instanceOf(HTMLElement)) return;

    const index = this.sidebarRows.findIndex((row) => row.element === oldEl);
    if (index >= 0) this.sidebarRows.splice(index, 1, ...newRows);
    for (const cls of [
      "rss-dashboard-sidebar-row-focused",
      "rss-dashboard-search-hidden",
    ]) {
      newEl.toggleClass(cls, oldEl.hasClass(cls));
    }
    this.refreshStatusDetailCleanups.get(oldEl)?.();
    this.refreshStatusDetailCleanups.delete(oldEl);

    const hadFocus = oldEl.contains(oldEl.ownerDocument.activeElement);
    oldEl.replaceWith(newEl);
    this.syncSidebarTabStop();
    if (hadFocus) {
      // Handing focus to the redrawn row is not a new keyboard arrival.
      this.isRestoringRowFocus = true;
      newEl.focus({ preventScroll: true });
      this.isRestoringRowFocus = false;
    }
  }

  private updateFolderUnreadBadges(): void {
    const unreadCounts = this.buildFolderUnreadCountMap();
    for (const row of this.sidebarRows) {
      if (row.target.type !== "folder") continue;
      const count = this.settings.display.showFolderUnreadBadges
        ? (unreadCounts.get(row.target.path) ?? 0)
        : 0;
      let badge = row.element.querySelector<HTMLElement>(
        ":scope > .rss-dashboard-folder-unread-count",
      );
      if (count === 0) {
        badge?.remove();
        syncSidebarRowName(row.element);
        continue;
      }
      if (!badge) {
        badge = row.element.createDiv({
          cls: "rss-dashboard-folder-unread-count",
        });
        row.element
          .querySelector(":scope > .rss-dashboard-feed-folder-name")
          ?.after(badge);
      }
      badge.setText(count.toString());
      syncSidebarRowName(row.element);
    }
  }

  private showAllFeedsContextMenu(event: MouseEvent): void {
    const menu = new Menu();
    const anchor = event.currentTarget;

    this.appendRefreshDetailsItem(menu, this.settings.feeds, "all", anchor);

    menu.addItem((item: MenuItem) => {
      item
        .setTitle("Mark all as read")
        .setIcon("check-circle")
        .onClick(() => {
          void this.markAllUnreadAsRead();
        });
    });

    menu.addItem((item: MenuItem) => {
      item
        .setTitle("Refresh all feeds")
        .setIcon("refresh-cw")
        .onClick(() => {
          void this.callbacks.onRefreshFeeds();
        });
    });
    menu.addItem((item: MenuItem) => {
      item
        .setTitle("Retry failed feeds")
        .setIcon("refresh-cw")
        .onClick(() => {
          if (this.plugin.isMultiFeedRefreshActive) return;
          void this.callbacks.onRetryFailedFeeds?.();
        });
    });

    if (typeof menu.showAtMouseEvent === "function") {
      menu.showAtMouseEvent(event);
    } else {
      menu.showAtPosition({ x: event.clientX, y: event.clientY });
    }
  }

  private applySortOrder(
    folders: Folder[],
    sortOrder: {
      by: "name" | "created" | "modified" | "custom";
      ascending: boolean;
    },
  ): Folder[] {
    return applyFolderSortOrder(folders, sortOrder);
  }

  private renderFolder(
    folderObj: Folder,
    parentPath = "",
    depth = 0,
    container: HTMLElement,
    folderUnreadCountMap: Map<string, number>,
  ): void {
    const folderName = folderObj.name;
    const fullPath = parentPath ? `${parentPath}/${folderName}` : folderName;
    const isCollapsed = (this.settings.collapsedFolders || []).includes(
      fullPath,
    );
    const hasSubfolders = (folderObj.subfolders?.length || 0) > 0;
    const isActive = this.options.currentFolder === fullPath;

    const folderFeeds = this.settings.feeds.filter(
      (feed) => feed.folder === fullPath,
    );
    const isExpandable = hasSubfolders || folderFeeds.length > 0;
    const hasActiveFeed = folderFeeds.some(
      (feed) => feed === this.options.currentFeed,
    );
    const shouldHighlight = isActive || hasActiveFeed;

    const folderEl = container.createDiv({
      cls: "rss-dashboard-feed-folder",
    });

    const folderHeader = folderEl.createDiv({
      cls:
        "rss-dashboard-feed-folder-header" +
        (isCollapsed ? " collapsed" : "") +
        (shouldHighlight ? " active" : "") +
        ((this.options.selectedFolders || []).includes(fullPath)
          ? " multi-selected"
          : ""),
      attr: {
        draggable: "true",
        "data-folder-name": folderName,
        "data-folder-path": fullPath,
      },
    });
    folderHeader.setAttr("tabindex", "-1");
    const folderRefreshFeeds = this.getAllDescendantFolderPaths(fullPath);
    this.attachRefreshDetails(
      folderHeader,
      this.settings.feeds.filter(
        (feed) =>
          Boolean(feed.folder) && folderRefreshFeeds.includes(feed.folder),
      ),
      "aggregate",
    );
    this.registerSidebarRow({ type: "folder", path: fullPath }, folderHeader, {
      folderPath: fullPath,
      folderName,
      expandable: isExpandable,
    });

    const toggleButton = folderHeader.createDiv({
      cls: "rss-dashboard-feed-folder-toggle",
    });
    toggleButton.setAttr(
      "aria-label",
      isCollapsed ? "Expand folder" : "Collapse folder",
    );
    // The folder row itself carries the expanded state (aria-expanded below).
    toggleButton.setAttr("aria-hidden", "true");
    setIcon(toggleButton, isCollapsed ? "chevron-right" : "chevron-down");

    if (folderObj.pinned) {
      const pinIcon = folderHeader.createDiv({
        cls: "rss-dashboard-folder-pin-icon",
      });
      setIcon(pinIcon, "lock");
    }

    folderHeader.createDiv({
      cls: "rss-dashboard-feed-folder-name",
      text: folderName,
    });

    const folderUnreadCount = folderUnreadCountMap.get(fullPath) ?? 0;
    if (this.settings.display.showFolderUnreadBadges && folderUnreadCount > 0) {
      folderHeader.createDiv({
        cls: "rss-dashboard-folder-unread-count",
        text: folderUnreadCount.toString(),
      });
    }

    applySidebarRowSemantics(folderHeader, {
      current: isActive,
      folder: { expandable: isExpandable, collapsed: isCollapsed },
    });

    // Create the container for both subfolders and feeds
    const folderFeedsList = folderEl.createDiv({
      cls: "rss-dashboard-folder-feeds" + (isCollapsed ? " collapsed" : ""),
    });

    this.attachFolderHeaderInteractions(
      folderHeader,
      { toggleButton, folderFeedsList, isExpandable },
      folderObj,
      fullPath,
    );
    this.attachFolderFeedsListDrop(folderFeedsList, fullPath);
    this.renderFolderChildren(
      folderObj,
      fullPath,
      depth,
      folderFeedsList,
      folderUnreadCountMap,
    );
  }

  private attachFolderHeaderInteractions(
    folderHeader: HTMLElement,
    refs: {
      toggleButton: HTMLElement;
      folderFeedsList: HTMLElement;
      isExpandable: boolean;
    },
    folderObj: Folder,
    fullPath: string,
  ): void {
    const folderName = folderObj.name;

    attachLongPress(folderHeader, (event) => {
      this.showFolderContextMenu(event, folderObj, fullPath, folderName);
    });

    folderHeader.addEventListener("click", (e) => {
      this.handleFolderHeaderClick(e, folderHeader, refs, fullPath);
    });

    folderHeader.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.showFolderContextMenu(e, folderObj, fullPath, folderName);
    });

    folderHeader.addEventListener("dragstart", (e) => {
      this.handleFolderDragStart(e, fullPath);
    });

    this.attachFolderHeaderDropTarget(folderHeader, fullPath);
  }

  private handleFolderHeaderClick(
    e: MouseEvent,
    folderHeader: HTMLElement,
    refs: {
      toggleButton: HTMLElement;
      folderFeedsList: HTMLElement;
      isExpandable: boolean;
    },
    fullPath: string,
  ): void {
    const { toggleButton, folderFeedsList, isExpandable } = refs;

    // Only handle primary (left) clicks here
    if (e.button !== 0) return;

    // If the click was on the toggleButton, handle collapse/expand first
    if (e.target === toggleButton || toggleButton.contains(e.target as Node)) {
      if (!isExpandable) {
        this.callbacks.onFolderClick(fullPath);
        return;
      }

      // Local DOM toggle to avoid scroll-bounce
      const isNowCollapsed = !folderHeader.classList.contains("collapsed");
      folderHeader.classList.toggle("collapsed", isNowCollapsed);
      folderFeedsList.classList.toggle("collapsed", isNowCollapsed);
      syncFolderExpanded(folderHeader);
      // Rows inside the folder may hold the Tab stop; move it if they are now hidden.
      this.syncSidebarTabStop();

      setIcon(toggleButton, isNowCollapsed ? "chevron-right" : "chevron-down");

      toggleButton.setAttr(
        "aria-label",
        isNowCollapsed ? "Expand folder" : "Collapse folder",
      );

      this.callbacks.onToggleFolderCollapse(fullPath, false);
      return;
    }

    // Shift+click: range selection (delegate computation to caller)
    if (e.shiftKey) {
      const clickedKey = this.getSidebarTargetKey({
        type: "folder",
        path: fullPath,
      });
      const visibleKeys = this.sidebarRows.map((r) => r.key);
      this.callbacks.onRangeSelect?.(clickedKey, visibleKeys);
      return;
    }

    // Ctrl+click (or Meta+click on macOS): toggle this folder in multi-selection
    if (e.ctrlKey || e.metaKey) {
      if (this.callbacks.onFolderMultiSelect) {
        this.callbacks.onFolderMultiSelect(
          toggleFolderInSelection(
            this.options.selectedFolders,
            this.options.currentFolder,
            fullPath,
          ),
        );
      }
      return;
    }

    // Plain click: activate folder
    this.callbacks.onFolderClick(fullPath);
  }

  private handleFolderDragStart(e: DragEvent, fullPath: string): void {
    if (!e.dataTransfer) return;
    let folderPaths: string[] = [];
    const selectedFolders = this.options.selectedFolders || [];
    if (selectedFolders.length > 0) {
      if (!selectedFolders.includes(fullPath)) {
        selectedFolders.push(fullPath);
      }
      folderPaths = [...selectedFolders];
    } else {
      folderPaths = [fullPath];
    }
    e.dataTransfer.setData("folder-path", fullPath);
    e.dataTransfer.setData("folder-paths", JSON.stringify(folderPaths));

    const selectedFeeds = this.options.selectedFeeds || [];
    if (selectedFeeds.length > 0) {
      e.dataTransfer.setData("feed-urls", JSON.stringify(selectedFeeds));
    }
    e.dataTransfer.effectAllowed = "move";
  }

  private clearFolderHeaderDropClasses(folderHeader: HTMLElement): void {
    folderHeader.classList.remove("drag-over");
    folderHeader.classList.remove("drag-over-before");
    folderHeader.classList.remove("drag-over-after");
    folderHeader.classList.remove("drag-over-nest");
  }

  private attachFolderHeaderDropTarget(
    folderHeader: HTMLElement,
    fullPath: string,
  ): void {
    folderHeader.addEventListener("dragover", (e) => {
      if (!e.dataTransfer) return;

      e.preventDefault();
      e.stopPropagation(); // Prevent event from bubbling up to root section

      const isFolderDrag =
        e.dataTransfer.types.includes("folder-path") ||
        e.dataTransfer.types.includes("folder-paths");
      const isFeedDrag =
        e.dataTransfer.types.includes("feed-url") ||
        e.dataTransfer.types.includes("feed-urls");
      if (!isFolderDrag && !isFeedDrag) return;

      this.clearFolderHeaderDropClasses(folderHeader);

      if (isFolderDrag) {
        const placement = getFolderDropPlacement(
          e.clientY,
          folderHeader.getBoundingClientRect(),
        );
        folderHeader.classList.add(
          placement === "before"
            ? "drag-over-before"
            : placement === "after"
              ? "drag-over-after"
              : "drag-over-nest",
        );
        return;
      }

      folderHeader.classList.add("drag-over");
    });

    folderHeader.addEventListener("dragleave", (e) => {
      e.stopPropagation(); // Prevent event from bubbling up to root section
      this.clearFolderHeaderDropClasses(folderHeader);
    });

    folderHeader.addEventListener("drop", (e) => {
      this.handleFolderHeaderDrop(e, folderHeader, fullPath);
    });
  }

  private handleFolderHeaderDrop(
    e: DragEvent,
    folderHeader: HTMLElement,
    fullPath: string,
  ): void {
    e.preventDefault();
    e.stopPropagation(); // Prevent event from bubbling up to root section
    this.clearFolderHeaderDropClasses(folderHeader);

    if (!e.dataTransfer) return;

    const { feedUrls, folderPaths } = this.extractDragPayload(e.dataTransfer);
    if (feedUrls.length > 0) {
      this.batchMoveFeedsAndFoldersToFolder(fullPath, feedUrls, folderPaths);
      return;
    }

    if (folderPaths.length > 1) {
      this.batchMoveFeedsAndFoldersToFolder(fullPath, [], folderPaths);
      return;
    }

    const draggedFolderPath = e.dataTransfer.getData("folder-path");
    if (draggedFolderPath) {
      const placement = getFolderDropPlacement(
        e.clientY,
        folderHeader.getBoundingClientRect(),
      );
      const result = moveFolder(this.settings, {
        draggedPath: draggedFolderPath,
        targetPath: fullPath,
        placement,
      });

      if (!result.ok || !result.newPath) {
        new Notice(result.error || "Unable to move folder.");
        return;
      }

      this.clearFolderPathCache();

      const nextFolder = resolveMovedCurrentFolder(
        this.options.currentFolder,
        draggedFolderPath,
        result.newPath,
      );
      if (nextFolder !== null) {
        this.callbacks.onFolderClick(nextFolder);
      }

      void this.plugin.saveSettings().then(() => this.render());
      return;
    }
  }

  private attachFolderFeedsListDrop(
    folderFeedsList: HTMLElement,
    fullPath: string,
  ): void {
    // Add drag and drop support for the folder's feed list
    folderFeedsList.addEventListener("dragover", (e) => {
      e.preventDefault();
      e.stopPropagation();
      folderFeedsList.classList.add("drag-over");
    });

    folderFeedsList.addEventListener("dragleave", (e) => {
      e.stopPropagation();
      folderFeedsList.classList.remove("drag-over");
    });

    folderFeedsList.addEventListener("drop", (e) => {
      e.preventDefault();
      e.stopPropagation();
      folderFeedsList.classList.remove("drag-over");
      if (e.dataTransfer) {
        const { feedUrls, folderPaths } = this.extractDragPayload(
          e.dataTransfer,
        );
        if (feedUrls.length > 0 || folderPaths.length > 0) {
          this.batchMoveFeedsAndFoldersToFolder(
            fullPath,
            feedUrls,
            folderPaths,
          );
        }
      }
    });
  }

  private renderFolderChildren(
    folderObj: Folder,
    fullPath: string,
    depth: number,
    folderFeedsList: HTMLElement,
    folderUnreadCountMap: Map<string, number>,
  ): void {
    const folderFeeds = this.settings.feeds.filter(
      (feed) => feed.folder === fullPath,
    );

    // First, render subfolders inside folderFeedsList
    if (folderObj.subfolders && folderObj.subfolders.length > 0) {
      const sortOrder = this.settings.folderSortOrder || {
        by: "name",
        ascending: true,
      };
      const sortedSubfolders = this.applySortOrder(
        [...folderObj.subfolders],
        sortOrder,
      );

      sortedSubfolders.forEach((subfolder: Folder) => {
        this.renderFolder(
          subfolder,
          fullPath,
          depth + 1,
          folderFeedsList,
          folderUnreadCountMap,
        );
      });
    }

    const folderSortOrder = this.settings.folderFeedSortOrders?.[fullPath];
    let sortedFeedsInFolder = folderSortOrder
      ? this.applyFeedSortOrder([...folderFeeds], folderSortOrder)
      : folderFeeds;

    if (this.settings.display.hideEmptyFeeds) {
      sortedFeedsInFolder = sortedFeedsInFolder.filter(
        (feed) =>
          feed.items.length > 0 && feed.items.some((item) => !item.read),
      );
    }

    sortedFeedsInFolder.forEach((feed) => {
      this.renderFeed(feed, folderFeedsList);
    });
  }

  private buildFolderUnreadCountMap(): Map<string, number> {
    const unreadCountByFolderPath = new Map<string, number>();

    for (const feed of this.settings.feeds) {
      if (!feed.folder) continue;

      const unreadCount = feed.items.reduce(
        (count, item) => count + (item.read ? 0 : 1),
        0,
      );
      if (unreadCount === 0) continue;

      const parts = feed.folder.split("/").filter((part) => part.length > 0);
      let path = "";

      for (const part of parts) {
        path = path ? `${path}/${part}` : part;
        unreadCountByFolderPath.set(
          path,
          (unreadCountByFolderPath.get(path) ?? 0) + unreadCount,
        );
      }
    }

    return unreadCountByFolderPath;
  }

  private renderFeed(feed: Feed, container: HTMLElement): void {
    const isSelected =
      (this.options.selectedFeeds || []).includes(feed.url) ||
      isFeedInSelectedFolder(feed.folder, this.options.selectedFolders);

    const feedEl = container.createDiv({
      cls:
        "rss-dashboard-feed" +
        (feed === this.options.currentFeed || isSelected ? " active" : "") +
        (isSelected ? " multi-selected" : ""),
      attr: {
        draggable: "true",
        "data-feed-url": feed.url,
        "data-feed-title": feed.title,
        "data-feed-folder": feed.folder || "",
      },
    });
    feedEl.setAttr("tabindex", "-1");
    this.attachRefreshDetails(feedEl, [feed], "feed");
    this.registerSidebarRow({ type: "feed", url: feed.url }, feedEl, { feed });

    const unreadCount = feed.items.filter((item) => !item.read).length;
    const feedNameContainer = feedEl.createDiv({
      cls: "rss-dashboard-feed-name-container",
    });

    const feedIcon = feedNameContainer.createDiv({
      cls: "rss-dashboard-feed-icon",
    });

    const isProcessing =
      feed.items.length === 0 && this.processingImportFeedUrls.has(feed.url);
    const isQueuedForImport =
      feed.items.length === 0 && this.pendingImportFeedUrls.has(feed.url);
    const refreshState = this.plugin.activeRefreshState?.get(feed.url);
    const isRefreshProcessing = refreshState?.status === "processing";
    const isQueuedForRefresh = refreshState?.status === "pending";
    const hasShardWarning = this.getFeedShardWarnings(feed).length > 0;
    this.feedRowStates.set(feedEl, this.getFeedRowState(feed));

    renderFeedIcon(
      feed,
      feedEl,
      feedIcon,
      { isProcessing, isRefreshProcessing },
      this.settings,
    );

    feedNameContainer.createDiv({
      cls: "rss-dashboard-feed-name",
      text: feed.title,
    });

    renderFeedBadges(
      feedNameContainer,
      feed,
      {
        unreadCount,
        hasShardWarning,
        isProcessing,
        isQueuedForImport,
        isRefreshProcessing,
        isQueuedForRefresh,
      },
      this.settings,
      (failingFeed) => this.showFeedErrorDialog(failingFeed),
    );

    applySidebarRowSemantics(feedEl, {
      current: feed === this.options.currentFeed,
    });
    this.attachFeedRowInteractions(feedEl, feed);
  }

  private attachFeedRowInteractions(feedEl: HTMLElement, feed: Feed): void {
    attachLongPress(feedEl, (event) => {
      this.showFeedContextMenu(event, feed);
    });

    feedEl.addEventListener("click", (e) => {
      e.stopPropagation();
      // Shift+click: range selection (delegate to caller)
      if (e.shiftKey) {
        const clickedKey = this.getSidebarTargetKey({
          type: "feed",
          url: feed.url,
        });
        const visibleKeys = this.sidebarRows.map((r) => r.key);
        this.callbacks.onRangeSelect?.(clickedKey, visibleKeys);
        return;
      }

      this.callbacks.onFeedClick(feed, e);
    });

    feedEl.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.showFeedContextMenu(e, feed);
    });

    feedEl.addEventListener("dragstart", (e) => {
      this.handleFeedDragStart(e, feed);
    });

    feedEl.addEventListener("dragover", (e) => {
      this.handleFeedRowDragOver(e, feedEl);
    });

    feedEl.addEventListener("dragleave", (e) => {
      e.stopPropagation();
      this.clearFeedDropClasses(feedEl);
    });

    feedEl.addEventListener("drop", (e) => {
      this.handleFeedRowDrop(e, feedEl, feed);
    });
  }

  private handleFeedDragStart(e: DragEvent, feed: Feed): void {
    if (!e.dataTransfer) return;
    let feedUrls: string[] = [];
    const selectedFeeds = this.options.selectedFeeds || [];
    if (selectedFeeds.length > 0) {
      if (!selectedFeeds.includes(feed.url)) {
        selectedFeeds.push(feed.url);
      }
      feedUrls = [...selectedFeeds];
    } else {
      feedUrls = [feed.url];
    }

    e.dataTransfer.setData("feed-url", feed.url);
    e.dataTransfer.setData("feed-urls", JSON.stringify(feedUrls));

    const selectedFolders = this.options.selectedFolders || [];
    if (selectedFolders.length > 0) {
      e.dataTransfer.setData("folder-paths", JSON.stringify(selectedFolders));
    }
    e.dataTransfer.effectAllowed = "move";
  }

  private clearFeedDropClasses(feedEl: HTMLElement): void {
    feedEl.classList.remove("drag-over-before");
    feedEl.classList.remove("drag-over-after");
  }

  private handleFeedRowDragOver(e: DragEvent, feedEl: HTMLElement): void {
    if (!e.dataTransfer) return;
    // Ignore folder drags; those are handled on folder headers/root.
    if (
      e.dataTransfer.types.includes("folder-path") ||
      e.dataTransfer.types.includes("folder-paths")
    ) {
      return;
    }

    const hasFeedDrag =
      e.dataTransfer.types.includes("feed-url") ||
      e.dataTransfer.types.includes("feed-urls");
    if (!hasFeedDrag) return;

    e.preventDefault();
    e.stopPropagation();

    const before =
      getFeedDropPlacement(e.clientY, feedEl.getBoundingClientRect()) ===
      "before";
    feedEl.classList.toggle("drag-over-before", before);
    feedEl.classList.toggle("drag-over-after", !before);
  }

  private handleFeedRowDrop(
    e: DragEvent,
    feedEl: HTMLElement,
    feed: Feed,
  ): void {
    if (!e.dataTransfer) return;
    if (
      e.dataTransfer.types.includes("folder-path") ||
      e.dataTransfer.types.includes("folder-paths")
    ) {
      return;
    }

    const { feedUrls } = this.extractDragPayload(e.dataTransfer);
    if (feedUrls.length === 0) return;
    if (feedUrls.includes(feed.url)) return; // No-op drop if target is one of the dragged feeds

    e.preventDefault();
    e.stopPropagation();
    this.clearFeedDropClasses(feedEl);

    const oldFolderPaths = new Set<string>();
    for (const u of feedUrls) {
      const f = this.settings.feeds.find((item) => item.url === u);
      if (f?.folder) oldFolderPaths.add(f.folder);
    }
    const destinationFolderPath = feed.folder ?? "";

    const placement = getFeedDropPlacement(
      e.clientY,
      feedEl.getBoundingClientRect(),
    );

    const result = moveFeedsAndInsert(this.settings, {
      draggedUrls: feedUrls,
      targetUrl: feed.url,
      placement,
    });

    if (!result.ok) {
      new Notice(result.error || "Unable to move feed.");
      return;
    }

    for (const oldPath of oldFolderPaths) {
      if (oldPath !== destinationFolderPath) {
        const oldFolder = this.findFolderByPath(oldPath);
        if (oldFolder) oldFolder.modifiedAt = Date.now();
      }
    }
    if (destinationFolderPath) {
      const newFolder = this.findFolderByPath(destinationFolderPath);
      if (newFolder) newFolder.modifiedAt = Date.now();
    }

    clearMovedSelection(this.options, this.callbacks.onSelectionCleared);

    void this.plugin.saveSettings().then(() => this.render());
  }

  /**
   * Per-feed shard health to surface. When every shard is missing because
   * the storage folder is hidden from sync, the dashboard shows one alert
   * explaining that instead of a repair prompt on every feed.
   */
  private getReportedShardHealth(feed: Feed): FeedShardHealth | null {
    if (this.plugin.isShardFolderHiddenFromSync) return null;
    return this.plugin.getFeedShardHealth?.(feed) ?? null;
  }

  private getFeedShardWarnings(feed: Feed): string[] {
    const health = this.getReportedShardHealth(feed);
    const largeBytes = this.plugin.getLargeShardBytes?.(feed) ?? null;
    return [
      ...(health ? [this.getFeedShardWarningMessage(health, feed)] : []),
      ...(largeBytes === null ? [] : [largeFeedFileWarning(largeBytes)]),
    ];
  }

  private getFeedShardWarningMessage(
    health: FeedShardHealth,
    feed: Feed,
  ): string {
    if (health === "rebuilt") {
      return "Feed shard file was missing or corrupted and was rebuilt. Restore the shard from the last known backup if one exists, or refresh the feed to fetch newest articles.";
    }
    if (health === "missing" && feed.items.length > 0) {
      return "Feed shard file is missing. Your articles are still loaded. Run Settings > Storage > Repair/rebuild storage to recreate it.";
    }
    const problem = health === "missing" ? "missing" : "missing or corrupted";
    return `Feed shard file is ${problem}. Please run Settings > Storage > Repair/rebuild storage and refetch the feed.`;
  }

  private isMultiSelectionTarget(
    targetType: "folder" | "feed",
    targetKey: string,
    feedFolder?: string,
  ): boolean {
    const { selectedFolders, selectedFeeds } = this.options;
    const folderCount = selectedFolders?.length || 0;
    const feedCount = selectedFeeds?.length || 0;
    // Multi-selection exists if more than 1 feed is selected, or if any folder is selected.
    const hasMultiSelection = folderCount > 0 || feedCount > 1;

    if (!hasMultiSelection) return false;

    if (targetType === "folder") {
      return selectedFolders?.includes(targetKey) || false;
    }

    if (selectedFeeds?.includes(targetKey)) return true;

    // A feed with no explicit entry in selectedFeeds is still part of the
    // multi-selection when its folder (or an ancestor folder) is selected —
    // renderFeed shows it with the same "multi-selected" styling, so the
    // context menu must treat it the same way.
    if (feedFolder && selectedFolders && selectedFolders.length > 0) {
      let current = feedFolder;
      while (current) {
        if (selectedFolders.includes(current)) return true;
        if (current.includes("/")) {
          current = current.substring(0, current.lastIndexOf("/"));
        } else {
          break;
        }
      }
    }

    return false;
  }

  private appendSelectionContextMenu(menu: Menu): void {
    menu.addItem((item: MenuItem) => {
      item
        .setTitle("Mark selection as read")
        .setIcon("check-circle")
        .onClick(() => {
          this.markSelectionReadStatus(true);
        });
    });
    menu.addItem((item: MenuItem) => {
      item
        .setTitle("Mark selection as unread")
        .setIcon("circle")
        .onClick(() => {
          this.markSelectionReadStatus(false);
        });
    });
    menu.addItem((item: MenuItem) => {
      item
        .setTitle("Move selection to folder")
        .setIcon("folder-open")
        .onClick((evt) => {
          if (evt.instanceOf(MouseEvent)) {
            this.showMoveSelectionToFolderMenu(evt);
          }
        });
    });
    menu.addSeparator();
    menu.addItem((item: MenuItem) => {
      markMenuItemDestructive(item)
        .setTitle("Delete selection")
        .setIcon("trash")
        .onClick(() => {
          this.deleteSelection();
        });
    });
  }

  /**
   * Feeds covered by the current multi-selection: those selected explicitly
   * plus those inside a selected folder or any of its subfolders.
   */
  private getEffectiveSelectedFeeds(): Feed[] {
    const { selectedFolders, selectedFeeds } = this.options;

    return this.settings.feeds.filter((feed) => {
      if (selectedFeeds?.includes(feed.url)) return true;
      if (!feed.folder || !selectedFolders || selectedFolders.length === 0) {
        return false;
      }
      let current = feed.folder;
      while (current) {
        if (selectedFolders.includes(current)) return true;
        if (!current.includes("/")) break;
        current = current.substring(0, current.lastIndexOf("/"));
      }
      return false;
    });
  }

  private markSelectionReadStatus(read: boolean): void {
    let count = 0;
    const changes: ArticleStateChange[] = [];

    for (const feed of this.getEffectiveSelectedFeeds()) {
      for (const item of feed.items) {
        if (item.read !== read) {
          item.read = read;
          count++;
          changes.push({
            feedUrl: feed.url,
            guid: item.guid,
            changes: { read },
          });
        }
      }
    }

    if (count > 0) {
      new Notice(`Marked ${count} items as ${read ? "read" : "unread"}`);
      void this.plugin.queueArticleStateSave(changes);
      this.render();
    } else {
      new Notice(`No items to mark as ${read ? "read" : "unread"}`);
    }
  }

  private deleteSelection(): void {
    const { selectedFolders, selectedFeeds } = this.options;
    const folderCount = selectedFolders?.length || 0;
    const feedCount = selectedFeeds?.length || 0;

    if (folderCount === 0 && feedCount === 0) return;

    const msg = this.describeSelectionDeletion();

    this.showConfirmModal(msg, () => {
      if (selectedFolders) {
        for (const folder of selectedFolders) {
          this.callbacks.onDeleteFolder(folder);
        }
      }
      if (selectedFeeds) {
        for (const feedUrl of selectedFeeds) {
          const feed = this.settings.feeds.find((f) => f.url === feedUrl);
          if (feed) {
            this.callbacks.onDeleteFeed(feed);
          }
        }
      }
      this.options.selectedFolders = [];
      this.options.selectedFeeds = [];
      this.render();
    });
  }

  /**
   * Confirmation text naming everything "Delete selection" removes: the
   * selected folders (a selected subfolder of a selected folder counts once),
   * their subfolders, the feeds inside them, and the other selected feeds.
   */
  private describeSelectionDeletion(): string {
    const selectedFolders = this.options.selectedFolders || [];
    const selectedFeeds = new Set(this.options.selectedFeeds || []);
    const isInside = (path: string, folder: string) =>
      path === folder || path.startsWith(`${folder}/`);

    const folders = selectedFolders.filter(
      (path) =>
        !selectedFolders.some(
          (other) => other !== path && path.startsWith(`${other}/`),
        ),
    );
    const allFolderPaths: string[] = [];
    const collectPaths = (list: Folder[], parent: string) => {
      for (const folder of list) {
        const path = parent ? `${parent}/${folder.name}` : folder.name;
        allFolderPaths.push(path);
        collectPaths(folder.subfolders || [], path);
      }
    };
    collectPaths(this.settings.folders, "");
    const subfolderCount = allFolderPaths.filter((path) =>
      folders.some((folder) => path.startsWith(`${folder}/`)),
    ).length;

    let folderFeedCount = 0;
    let otherFeedCount = 0;
    for (const feed of this.settings.feeds) {
      const feedFolder = feed.folder;
      if (
        feedFolder &&
        folders.some((folder) => isInside(feedFolder, folder))
      ) {
        folderFeedCount++;
      } else if (selectedFeeds.has(feed.url)) {
        otherFeedCount++;
      }
    }

    const count = (n: number, noun: string) =>
      `${n} ${noun}${n === 1 ? "" : "s"}`;
    const undo = "This can't be undone.";

    if (folders.length === 0) {
      return `Delete ${count(otherFeedCount, "feed")}? ${undo}`;
    }

    const subfolders =
      subfolderCount > 0 ? ` (and ${count(subfolderCount, "subfolder")})` : "";
    if (folderFeedCount === 0) {
      const feeds =
        otherFeedCount > 0 ? ` and ${count(otherFeedCount, "feed")}` : "";
      return `Delete ${count(folders.length, "empty folder")}${subfolders}${feeds}? ${undo}`;
    }

    const others =
      otherFeedCount > 0 ? `, plus ${count(otherFeedCount, "other feed")}` : "";
    return `Delete ${count(folders.length, "folder")}${subfolders} containing ${count(folderFeedCount, "feed")}${others}? ${undo}`;
  }

  private extractDragPayload(dataTransfer: DataTransfer | null): {
    feedUrls: string[];
    folderPaths: string[];
  } {
    if (!dataTransfer) return { feedUrls: [], folderPaths: [] };

    let feedUrls = parseDraggedStringList(dataTransfer.getData("feed-urls"));
    if (feedUrls.length === 0) {
      const singleFeed = dataTransfer.getData("feed-url");
      if (singleFeed) feedUrls = [singleFeed];
    }

    let folderPaths = parseDraggedStringList(
      dataTransfer.getData("folder-paths"),
    );
    if (folderPaths.length === 0) {
      const singleFolder = dataTransfer.getData("folder-path");
      if (singleFolder) folderPaths = [singleFolder];
    }

    return { feedUrls, folderPaths };
  }

  private batchMoveFeedsAndFoldersToFolder(
    destinationFolderPath: string,
    feedUrls: string[],
    folderPaths: string[] = [],
  ): void {
    const result = batchMoveFeedsAndFolders(this.settings, {
      destinationFolderPath,
      feedUrls,
      folderPaths,
      findFolder: (path) => this.findFolderByPath(path),
    });

    if (result.feedMoveError) {
      new Notice(result.feedMoveError);
    }

    this.clearFolderPathCache();

    for (const reason of describeRefusedFolders(result)) {
      new Notice(reason);
    }

    const summary = describeBatchMove(result, destinationFolderPath);
    if (summary) {
      new Notice(summary);
    }

    reportBatchMove(this.options, this.callbacks, result);

    void this.plugin.saveSettings().then(() => this.render());
  }

  private showMoveSelectionToFolderMenu(event: MouseEvent): void {
    const menu = new Menu();

    const selectedFeeds = [...(this.options.selectedFeeds || [])];
    const selectedFolders = [...(this.options.selectedFolders || [])];

    // Add option to move to root (no folder)
    menu.addItem((item: MenuItem) => {
      item
        .setTitle("Root (no folder)")
        .setIcon("folder")
        .onClick(() => {
          this.batchMoveFeedsAndFoldersToFolder(
            "",
            selectedFeeds,
            selectedFolders,
          );
        });
    });

    menu.addSeparator();

    // Add all available folders
    const allFolders = this.getCachedFolderPaths();
    if (allFolders.length > 0) {
      allFolders.sort((a, b) => a.localeCompare(b));

      allFolders.forEach((folderPath) => {
        menu.addItem((item: MenuItem) => {
          item
            .setTitle(folderPath)
            .setIcon("folder")
            .onClick(() => {
              this.batchMoveFeedsAndFoldersToFolder(
                folderPath,
                selectedFeeds,
                selectedFolders,
              );
            });
        });
      });
    }

    menu.addSeparator();
    menu.addItem((item: MenuItem) => {
      item
        .setTitle("Create new folder...")
        .setIcon("folder-plus")
        .onClick(() => {
          this.showFolderNameModal({
            title: "Create new folder",
            existingNames: this.settings.folders.map((f) => f.name),
            onSubmit: (folderName) => {
              void (async () => {
                await this.addTopLevelFolder(folderName);
                this.batchMoveFeedsAndFoldersToFolder(
                  folderName,
                  selectedFeeds,
                  selectedFolders,
                );
              })();
            },
          });
        });
    });

    if (typeof menu.showAtMouseEvent === "function") {
      menu.showAtMouseEvent(event);
    } else {
      menu.showAtPosition({ x: event.clientX, y: event.clientY });
    }
  }

  private showFolderContextMenu(
    event: MouseEvent,
    folderObj: Folder,
    fullPath: string,
    folderName: string,
  ): void {
    showSidebarFolderContextMenu(
      event,
      folderObj,
      fullPath,
      folderName,
      this.buildFolderMenuHost(),
    );
  }

  private buildFolderMenuHost(): SidebarFolderMenuHost {
    return {
      container: this.container,
      settings: this.settings,
      callbacks: this.callbacks,
      plugin: this.plugin,
      render: () => this.render(),
      toggleFolderCollapse: (folderPath) => {
        this.callbacks.onToggleFolderCollapse(folderPath, false);
        this.render();
      },
      showRefreshDetails: (anchor, feeds, scope) =>
        this.showRefreshDetails(anchor, feeds, scope),
      getAllDescendantFolderPaths: (path) =>
        this.getAllDescendantFolderPaths(path),
      isMultiSelectionTarget: (targetType, targetKey) =>
        this.isMultiSelectionTarget(targetType, targetKey),
      appendSelectionContextMenu: (menu) =>
        this.appendSelectionContextMenu(menu),
      showAddFeedModal: (defaultFolder) => this.showAddFeedModal(defaultFolder),
      showFolderNameModal: (options) => this.showFolderNameModal(options),
      findFolderByPath: (path) => this.findFolderByPath(path),
      addSubfolderByPath: (parentPath, subfolderName) =>
        this.addSubfolderByPath(parentPath, subfolderName),
      renameFolderByPath: (oldPath, newName) =>
        this.renameFolderByPath(oldPath, newName),
      sortFeedsInFolder: (folderPath, by, ascending) =>
        this.sortFeedsInFolder(folderPath, by, ascending),
      showFolderAutoTagModal: (folderPath) =>
        this.showFolderAutoTagModal(folderPath),
      showConfirmModal: (message, onConfirm) =>
        this.showConfirmModal(message, onConfirm),
      queueAll: this.queueAllHost(),
    };
  }

  private queueAllHost(): QueueAllHost {
    return {
      queue: this.plugin.playbackQueue,
      confirm: (message, onConfirm) =>
        this.showConfirmModal(message, onConfirm),
      openQueue: () => this.callbacks.onFolderClick(QUEUE_SCOPE),
    };
  }

  private findFolderByPath(path: string): Folder | null {
    const parts = path.split("/");
    let current: Folder | undefined = this.settings.folders.find(
      (f) => f.name === parts[0],
    );
    for (let i = 1; i < parts.length && current; i++) {
      current = current.subfolders.find((f) => f.name === parts[i]);
    }
    return current || null;
  }

  private async renameFolderByPath(oldPath: string, newName: string) {
    const parts = oldPath.split("/");
    const parentPath = parts.slice(0, -1).join("/");
    const folder = this.findFolderByPath(oldPath);
    if (folder) {
      folder.name = newName;
      folder.modifiedAt = Date.now();

      if (parentPath) {
        const parent = this.findFolderByPath(parentPath);
        if (parent) parent.modifiedAt = Date.now();
      }

      const newPath = parentPath ? `${parentPath}/${newName}` : newName;

      this.settings.feeds.forEach((feed: Feed) => {
        if (feed.folder) {
          if (feed.folder === oldPath) {
            feed.folder = newPath;
          } else if (feed.folder.startsWith(oldPath + "/")) {
            feed.folder = feed.folder.replace(oldPath, newPath);
          }
        }
      });

      await this.plugin.saveSettings();
      this.clearFolderPathCache();
      this.render();
    }
  }

  public focusSidebar(): void {
    this.isSidebarKeyboardFocused = true;

    const target =
      this.getFocusedSidebarRow() ??
      this.findDefaultSidebarFocusRow() ??
      this.sidebarRows[0];
    if (!target) {
      return;
    }

    this.focusedSidebarTarget = target.target;
    this.applySidebarFocusState();
  }

  public blurSidebarFocus(): void {
    this.isSidebarKeyboardFocused = false;
    this.applySidebarFocusState();
  }

  public hasKeyboardFocus(): boolean {
    return this.isSidebarKeyboardFocused;
  }

  public moveFocusToNextItem(): void {
    this.moveSidebarFocusByOffset(1);
  }

  public moveFocusToPreviousItem(): void {
    this.moveSidebarFocusByOffset(-1);
  }

  public jumpToNextFolder(): void {
    this.jumpToFolder(1);
  }

  public jumpToPreviousFolder(): void {
    this.jumpToFolder(-1);
  }

  public openFocusedItem(): void {
    const row = this.getKeyboardActionRow();
    if (!row) {
      return;
    }

    switch (row.target.type) {
      case "all-feeds":
        this.callbacks.onFolderClick(null);
        break;
      case "queue":
        this.callbacks.onFolderClick(QUEUE_SCOPE);
        break;
      case "folder":
        if (row.folderPath) {
          this.callbacks.onFolderClick(row.folderPath);
        }
        break;
      case "feed":
        if (row.feed) {
          this.callbacks.onFeedClick(row.feed);
        }
        break;
    }
  }

  public toggleFocusedFolderCollapse(): void {
    const row = this.getKeyboardActionRow();
    if (
      !row ||
      row.target.type !== "folder" ||
      !row.folderPath ||
      !row.expandable
    ) {
      return;
    }

    this.callbacks.onToggleFolderCollapse(row.folderPath);
  }

  public deleteFocusedItem(): void {
    const row = this.getKeyboardActionRow();
    if (!row) {
      return;
    }

    if (row.target.type === "feed" && row.feed) {
      this.showConfirmModal(
        `Are you sure you want to delete the feed "${row.feed.title}"?`,
        () => {
          this.callbacks.onDeleteFeed(row.feed!);
        },
      );
      return;
    }

    if (row.target.type === "folder" && row.folderPath && row.folderName) {
      this.showConfirmModal(
        `Are you sure you want to delete the folder '${row.folderName}' and all its subfolders and feeds?`,
        () => {
          this.callbacks.onDeleteFolder(row.folderPath!);
        },
      );
    }
  }

  public renameFocusedItem(): void {
    const row = this.getKeyboardActionRow();
    if (!row) {
      return;
    }

    if (row.target.type === "feed" && row.feed) {
      this.showEditFeedModal(row.feed);
      return;
    }

    if (row.target.type === "folder" && row.folderPath && row.folderName) {
      const { folderPath, folderName } = row;
      this.showFolderNameModal({
        title: "Rename folder",
        defaultValue: folderName,
        existingNames: (() => {
          const parentPath = folderPath.includes("/")
            ? folderPath.split("/").slice(0, -1).join("/")
            : "";
          return parentPath
            ? (this.findFolderByPath(parentPath)?.subfolders.map(
                (folder) => folder.name,
              ) ?? [])
            : this.settings.folders.map((folder) => folder.name);
        })(),
        onSubmit: (newName) => {
          if (newName !== row.folderName) {
            void this.renameFolderByPath(row.folderPath!, newName).then(() =>
              this.render(),
            );
          }
        },
      });
    }
  }

  private registerSidebarRow(
    target: SidebarFocusTarget,
    element: HTMLElement,
    extras?: Omit<SidebarRowDescriptor, "key" | "target" | "element">,
  ): void {
    this.sidebarRows.push({
      key: this.getSidebarTargetKey(target),
      target,
      element,
      ...extras,
    });
  }

  private getSidebarTargetKey(target: SidebarFocusTarget): string {
    switch (target.type) {
      case "all-feeds":
        return "all-feeds";
      case "queue":
        // As the dashboard names an open folder, which the queue passes for.
        return `folder:${QUEUE_SCOPE}`;
      case "folder":
        return `folder:${target.path}`;
      case "feed":
        return `feed:${target.url}`;
    }
  }

  private getFocusedSidebarRow(): SidebarRowDescriptor | null {
    if (!this.focusedSidebarTarget) {
      return null;
    }

    const key = this.getSidebarTargetKey(this.focusedSidebarTarget);
    return this.sidebarRows.find((row) => row.key === key) ?? null;
  }

  /**
   * The row a keyboard action (open, collapse, delete, rename) acts on: the
   * remembered row, but only while the sidebar has keyboard focus. Once the
   * keyboard moves to the dashboard the target is kept so Shift+S resumes
   * there, yet no action may fire on it.
   */
  private getKeyboardActionRow(): SidebarRowDescriptor | null {
    return this.isSidebarKeyboardFocused ? this.getFocusedSidebarRow() : null;
  }

  private findDefaultSidebarFocusRow(): SidebarRowDescriptor | null {
    if (this.options.currentFeed) {
      const targetKey = this.getSidebarTargetKey({
        type: "feed",
        url: this.options.currentFeed.url,
      });
      const feedRow = this.sidebarRows.find((row) => row.key === targetKey);
      if (feedRow) {
        return feedRow;
      }
    }

    if (this.options.currentFolder) {
      const targetKey = this.getSidebarTargetKey({
        type: "folder",
        path: this.options.currentFolder,
      });
      const folderRow = this.sidebarRows.find((row) => row.key === targetKey);
      if (folderRow) {
        return folderRow;
      }
    }

    return (
      this.sidebarRows.find((row) => row.target.type === "all-feeds") ?? null
    );
  }

  private syncFocusedSidebarTargetAfterRender(): void {
    if (!this.focusedSidebarTarget) {
      return;
    }

    if (!this.getFocusedSidebarRow()) {
      const fallback = this.findDefaultSidebarFocusRow() ?? this.sidebarRows[0];
      this.focusedSidebarTarget = fallback?.target ?? null;
    }
  }

  /**
   * The sidebar is a `navigation` landmark named by a visually hidden "Feeds"
   * label (WCAG 2.2 1.3.1, 2.4.1). The label is the last child so no
   * first-child layout rule meets it, and it is rebuilt with every render.
   */
  private renderNavigationLandmark(): void {
    const label = this.container.createSpan({
      cls: "rss-dashboard-sidebar-landmark-label",
      text: "Feeds",
    });
    markNamedLandmark(this.container, "navigation", label);
  }

  /**
   * The row that holds the sidebar's single Tab stop: the remembered row, else
   * the open feed or folder, else "All feeds". A row that is collapsed away
   * or hidden by a search cannot hold it, so the next reachable row does.
   */
  private findTabStopRow(): SidebarRowDescriptor | null {
    const candidates = [
      this.getFocusedSidebarRow(),
      this.findDefaultSidebarFocusRow(),
      ...this.sidebarRows,
    ];
    return (
      candidates.find(
        (row): row is SidebarRowDescriptor =>
          row !== null && isSidebarRowReachable(row.element),
      ) ?? null
    );
  }

  /** Puts `tabindex="0"` on one row and `-1` on the rest (WCAG 2.2 2.4.3). */
  private syncSidebarTabStop(): void {
    setSidebarTabStop(
      this.sidebarRows.map((row) => row.element),
      this.findTabStopRow()?.element ?? null,
    );
  }

  /**
   * A row reached with Tab (or any non-pointer focus) becomes the keyboard
   * row, as if Shift+S had put focus there, so the arrow keys, Enter, Shift+X
   * and Shift+F10 act on it. Focus on anything else in the sidebar, such as
   * a button inside a row, changes nothing.
   */
  private syncKeyboardFocusFromDom(target: HTMLElement): void {
    if (this.isRestoringRowFocus) return;
    const row = this.sidebarRows.find((r) => r.element === target);
    if (!row) return;
    const focused = this.getFocusedSidebarRow();
    if (this.isSidebarKeyboardFocused && focused?.key === row.key) return;

    this.isSidebarKeyboardFocused = true;
    this.focusedSidebarTarget = row.target;
    this.applySidebarFocusClasses();
  }

  private applySidebarFocusClasses(): void {
    this.container.toggleClass(
      "rss-dashboard-sidebar-keyboard-focused",
      this.isSidebarKeyboardFocused,
    );

    const focusedRow = this.getFocusedSidebarRow();
    this.sidebarRows.forEach((row) => {
      row.element.toggleClass(
        "rss-dashboard-sidebar-row-focused",
        this.isSidebarKeyboardFocused && row.key === focusedRow?.key,
      );
    });
    this.syncSidebarTabStop();
  }

  private applySidebarFocusState(): void {
    this.applySidebarFocusClasses();

    const focusedRow = this.getFocusedSidebarRow();
    if (!this.isSidebarKeyboardFocused || !focusedRow) {
      return;
    }

    this.container.focus({ preventScroll: true });
    focusedRow.element.focus({ preventScroll: true });
    focusedRow.element.scrollIntoView({ block: "nearest", behavior: "auto" });
  }

  private moveSidebarFocusByOffset(offset: 1 | -1): void {
    if (this.sidebarRows.length === 0) {
      return;
    }

    if (!this.isSidebarKeyboardFocused) {
      this.focusSidebar();
      return;
    }

    const currentIndex = this.getFocusedSidebarRow()
      ? this.sidebarRows.findIndex(
          (row) => row.key === this.getFocusedSidebarRow()?.key,
        )
      : -1;
    const startIndex = currentIndex >= 0 ? currentIndex : 0;

    for (
      let idx = startIndex + offset;
      idx >= 0 && idx < this.sidebarRows.length;
      idx += offset
    ) {
      const row = this.sidebarRows[idx];
      if (!row || this.isSidebarRowHidden(row)) continue;
      this.focusedSidebarTarget = row.target;
      this.applySidebarFocusState();
      return;
    }
  }

  /** Rows inside a collapsed folder stay rendered but are hidden by CSS. */
  private isSidebarRowHidden(row: SidebarRowDescriptor): boolean {
    return (
      row.element.closest(".rss-dashboard-folder-feeds.collapsed") !== null
    );
  }

  private jumpToFolder(direction: 1 | -1): void {
    if (this.sidebarRows.length === 0) {
      return;
    }

    if (!this.isSidebarKeyboardFocused) {
      this.focusSidebar();
      return;
    }

    const currentRow = this.getFocusedSidebarRow();
    const startIndex = currentRow
      ? this.sidebarRows.findIndex((row) => row.key === currentRow.key)
      : -1;

    for (
      let idx = startIndex + direction;
      idx >= 0 && idx < this.sidebarRows.length;
      idx += direction
    ) {
      const row = this.sidebarRows[idx];
      if (!row || this.isSidebarRowHidden(row)) continue;
      if (row.target.type !== "feed") {
        this.focusedSidebarTarget = row.target;
        this.applySidebarFocusState();
        return;
      }
    }
  }

  private async addSubfolderByPath(parentPath: string, subfolderName: string) {
    const parent = this.findFolderByPath(parentPath);
    if (parent && !parent.subfolders.some((f) => f.name === subfolderName)) {
      parent.subfolders.push({
        name: subfolderName,
        subfolders: [],
        createdAt: Date.now(),
        modifiedAt: Date.now(),
      });
      parent.modifiedAt = Date.now();

      this.settings.folders = [...this.settings.folders];
      await this.plugin.saveSettings();

      if (
        this.options.currentFolder &&
        !this.findFolderByPath(this.options.currentFolder)
      ) {
        this.options.currentFolder = null;
      }
      if (
        this.options.currentFeed &&
        !this.settings.feeds.includes(this.options.currentFeed)
      ) {
        this.options.currentFeed = null;
      }
      this.clearFolderPathCache();
      this.render();
    }
  }

  public async addTopLevelFolder(folderName: string) {
    if (!this.settings.folders.some((f) => f.name === folderName)) {
      this.settings.folders.push({
        name: folderName,
        subfolders: [],
        createdAt: Date.now(),
        modifiedAt: Date.now(),
      });

      this.settings.folders = [...this.settings.folders];
      await this.plugin.saveSettings();

      if (
        this.options.currentFolder &&
        !this.findFolderByPath(this.options.currentFolder)
      ) {
        this.options.currentFolder = null;
      }
      if (
        this.options.currentFeed &&
        !this.settings.feeds.includes(this.options.currentFeed)
      ) {
        this.options.currentFeed = null;
      }
      this.clearFolderPathCache();
      this.render();
    }
  }

  public showFolderNameModal(options: {
    title: string;
    defaultValue?: string;
    existingNames?: string[];
    onSubmit: (name: string) => void;
  }) {
    // Delegate to FolderNameModal (extends Obsidian Modal) for focus stability.
    // See FolderNameModal class comments for context on why Modal is required.
    new FolderNameModal(this.app, options).open();
  }

  private getAllDescendantFolderPaths(path: string): string[] {
    const result: string[] = [path];
    const folder = this.findFolderByPath(path);
    function collect(f: Folder, base: string) {
      for (const sub of f.subfolders) {
        const subPath = base + "/" + sub.name;
        result.push(subPath);
        collect(sub, subPath);
      }
    }
    if (folder) collect(folder, path);
    return result;
  }

  private showConfirmModal(message: string, onConfirm: () => void): void {
    // One confirmation at a time: a second one stacked underneath would be
    // confirmed by the next OK click without the user seeing its message.
    if (this.openConfirmModal) return;

    const confirmModal = new AccessibleModal(this.app);
    this.openConfirmModal = confirmModal;
    confirmModal.onClose = () => {
      if (this.openConfirmModal === confirmModal) {
        this.openConfirmModal = null;
      }
    };
    confirmModal.modalEl.addClass("rss-sidebar-confirm-modal");

    const { contentEl } = confirmModal;
    contentEl.empty();

    new Setting(contentEl).setName("Confirm").setHeading();
    contentEl.createDiv({ cls: "rss-sidebar-confirm-message", text: message });

    const buttonContainer = contentEl.createDiv({
      cls: "rss-dashboard-modal-buttons rss-folder-name-modal-buttons",
    });

    const okButton = buttonContainer.createEl("button");
    okButton.addClass("rss-folder-name-modal-ok");
    const okIcon = okButton.createSpan();
    setIcon(okIcon, "check");
    okButton.createSpan({ text: "OK" });
    okButton.onclick = () => {
      confirmModal.close();
      onConfirm();
    };

    const cancelButton = buttonContainer.createEl("button");
    cancelButton.addClass("rss-folder-name-modal-cancel");
    const cancelIcon = cancelButton.createSpan();
    setIcon(cancelIcon, "x");
    cancelButton.createSpan({ text: "Cancel" });
    cancelButton.onclick = () => confirmModal.close();

    confirmModal.open();
    window.setTimeout(() => okButton.focus(), 50);
  }

  public showAddTagModal(): void {
    new AddTagModal(this.app, {
      settings: this.settings,
      onAdded: () => {
        void this.plugin.saveSettings();
        this.render();
      },
    }).open();
  }

  public showTagContextMenu(event: MouseEvent, tag: Tag): void {
    const menu = new Menu();
    menu.addItem((item: MenuItem) => {
      item
        .setTitle("Edit tag")
        .setIcon("pencil")
        .onClick(() => {
          this.showEditTagModal(tag);
        });
    });

    menu.addItem((item: MenuItem) => {
      markMenuItemDestructive(item)
        .setTitle("Delete tag")
        .setIcon("trash")
        .onClick(() => {
          void confirmTagDeletion(this.app, tag.name).then((confirmed) => {
            if (confirmed) this.deleteTag(tag);
          });
        });
    });

    menu.showAtMouseEvent(event);
  }

  private showEditTagModal(tag: Tag): void {
    showEditTagModal({
      app: this.app,
      settings: this.settings,
      tag,
      onSave: async () => {
        await this.plugin.saveSettings();
        await this.plugin.refreshOpenTagColorViews();
        this.app.workspace.trigger("rss-dashboard:tags-mutated");
        this.render();
      },
    });
  }

  private deleteTag(tag: Tag): void {
    if (this.options.selectedTags.includes(tag.name)) {
      this.callbacks.onTagToggle(tag.name);
    }

    deleteTagFromSettings(this.settings, tag.name);

    void this.plugin.saveSettings().then(async () => {
      await this.plugin.refreshOpenTagColorViews();
    });
    this.app.workspace.trigger("rss-dashboard:tags-mutated");

    this.render();

    new Notice(`Tag "${tag.name}" deleted successfully!`);
  }

  private showUnreadItemsContextMenu(event: MouseEvent): void {
    const menu = new Menu();

    menu.addItem((item: MenuItem) => {
      item
        .setTitle("Mark all unread as read")
        .setIcon("check-circle")
        .onClick(() => {
          void this.markAllUnreadAsRead();
        });
    });

    menu.showAtMouseEvent(event);
  }

  private showReadItemsContextMenu(event: MouseEvent): void {
    const menu = new Menu();

    menu.addItem((item: MenuItem) => {
      item
        .setTitle("Mark all read as unread")
        .setIcon("circle")
        .onClick(() => {
          void this.markAllReadAsUnread();
        });
    });

    menu.showAtMouseEvent(event);
  }

  private markAllUnreadAsRead(): void {
    let count = 0;
    const changes: ArticleStateChange[] = [];
    this.settings.feeds.forEach((feed) => {
      feed.items.forEach((item) => {
        if (!item.read) {
          item.read = true;
          count++;
          changes.push({
            feedUrl: feed.url,
            guid: item.guid,
            changes: { read: true },
          });
        }
      });
    });

    if (count > 0) {
      void this.plugin.queueArticleStateSave(changes);
      this.render();
      new Notice(`Marked ${count} items as read`);
    } else {
      new Notice("No unread items found");
    }
  }

  private markAllReadAsUnread(): void {
    let count = 0;
    const changes: ArticleStateChange[] = [];
    this.settings.feeds.forEach((feed) => {
      feed.items.forEach((item) => {
        if (item.read) {
          item.read = false;
          count++;
          changes.push({
            feedUrl: feed.url,
            guid: item.guid,
            changes: { read: false },
          });
        }
      });
    });

    if (count > 0) {
      void this.plugin.queueArticleStateSave(changes);
      this.render();
      new Notice(`Marked ${count} items as unread`);
    } else {
      new Notice("No read items found");
    }
  }

  public renderHeader(parentEl: HTMLElement = this.container): void {
    renderSidebarHeader(parentEl, this.buildHeaderHost());
  }

  private buildHeaderHost(): SidebarHeaderHost {
    return {
      app: this.app,
      container: this.container,
      settings: this.settings,
      callbacks: this.callbacks,
      iconBtnEls: this.iconBtnEls,
      iconActions: this.iconActions,
      isSearchExpanded: () => this.isSearchExpanded,
      isTagsExpanded: () => this.isTagsExpanded,
      toggleSearch: () => {
        this.isSearchExpanded = !this.isSearchExpanded;
      },
      toggleTags: () => {
        if (!this.hasTagSearchResults) {
          this.isTagsExpanded = !this.isTagsExpanded;
        }
      },
      render: () => this.render(),
      getPluginId: () => this.plugin.manifest.id,
      activateDiscoverView: () => void this.plugin.activateDiscoverView(),
      isDiscoverOpen: () => this.options.currentFolder === DISCOVER_SCOPE,
      getCachedFolderPaths: () => this.getCachedFolderPaths(),
      toggleAllFolders: () => this.toggleAllFolders(),
      showAddFeedModal: () => this.showAddFeedModal(),
      showFolderNameModal: (options) => this.showFolderNameModal(options),
      addTopLevelFolder: (name) => this.addTopLevelFolder(name),
      fireIconAction: (id, e) => this.fireIconAction(id, e),
      updateIconRowFades: () => this.updateIconRowFades(),
      addHorizontalScrollBehavior: (iconRow) =>
        this.addHorizontalScrollBehavior(iconRow),
    };
  }

  private addHorizontalScrollBehavior(iconRow: HTMLElement): void {
    // 1. Mouse wheel horizontal scrolling
    iconRow.addEventListener(
      "wheel",
      (e: WheelEvent) => {
        if (e.deltaY !== 0) {
          e.preventDefault();
          iconRow.scrollLeft += e.deltaY;
        }
      },
      { passive: false },
    );

    // 2. Touch/Mouse drag scrolling
    let isDown = false;
    let startX: number;
    let scrollLeft: number;
    let isDragging = false;

    const startDrag = (e: MouseEvent | TouchEvent) => {
      isDown = true;
      isDragging = false;
      const clientX = e.instanceOf(MouseEvent)
        ? e.clientX
        : e.touches[0]?.clientX;
      if (clientX === undefined) return;
      startX = clientX - iconRow.offsetLeft;
      scrollLeft = iconRow.scrollLeft;
    };

    const stopDrag = () => {
      isDown = false;
      iconRow.classList.remove("dragging");
    };

    const drag = (e: MouseEvent | TouchEvent) => {
      if (!isDown) return;
      e.preventDefault();
      const clientX = e.instanceOf(MouseEvent)
        ? e.clientX
        : e.touches[0]?.clientX;
      if (clientX === undefined) return;
      const x = clientX - iconRow.offsetLeft;
      const walk = (x - startX) * 2; // Scroll speed multiplier
      if (Math.abs(walk) > 5) {
        isDragging = true;
        iconRow.classList.add("dragging");
      }
      iconRow.scrollLeft = scrollLeft - walk;
    };

    iconRow.addEventListener("mousedown", startDrag);
    iconRow.addEventListener("mouseleave", stopDrag);
    iconRow.addEventListener("mouseup", stopDrag);
    iconRow.addEventListener("mousemove", drag);

    iconRow.addEventListener("touchstart", startDrag, { passive: true });
    iconRow.addEventListener("touchend", stopDrag);
    iconRow.addEventListener("touchcancel", stopDrag);
    iconRow.addEventListener("touchmove", drag, { passive: false });

    // Prevent clicks if we were dragging
    iconRow.addEventListener(
      "click",
      (e) => {
        if (isDragging) {
          e.preventDefault();
          e.stopPropagation();
          isDragging = false;
        }
      },
      { capture: true },
    );
  }

  private updateIconRowFades(): void {
    const iconRow = this.container.querySelector<HTMLElement>(
      ".rss-dashboard-header-icon-row",
    );
    const wrapper = this.container.querySelector<HTMLElement>(
      ".rss-icon-row-wrapper",
    );
    if (!iconRow || !wrapper) return;
    wrapper.toggleClass("has-overflow-left", iconRow.scrollLeft > 0);
    wrapper.toggleClass(
      "has-overflow-right",
      iconRow.scrollLeft + iconRow.clientWidth < iconRow.scrollWidth - 1,
    );
  }

  private fireIconAction(id: string, e?: MouseEvent): void {
    if (id === "sort") {
      const menu = new Menu();

      menu.addItem((item) =>
        item.setTitle("Custom").onClick(() => {
          void this.setAllSidebarSortModesCustom();
        }),
      );
      menu.addSeparator();

      menu.addItem((item) =>
        item
          .setTitle("Feed name (a to z)")
          .onClick(() => void this.sortAllFeeds("name", true)),
      );
      menu.addItem((item) =>
        item
          .setTitle("Feed name (z to a)")
          .onClick(() => void this.sortAllFeeds("name", false)),
      );
      menu.addItem((item) =>
        item
          .setTitle("Unread count (high to low)")
          .onClick(() => void this.sortAllFeeds("unreadCount", false)),
      );
      menu.addItem((item) =>
        item
          .setTitle("Unread count (low to high)")
          .onClick(() => void this.sortAllFeeds("unreadCount", true)),
      );
      menu.addItem((item) =>
        item
          .setTitle("Folder name (a to z)")
          .onClick(() => void this.sortFolders("name", true)),
      );
      menu.addItem((item) =>
        item
          .setTitle("Folder name (z to a)")
          .onClick(() => void this.sortFolders("name", false)),
      );
      menu.addItem((item) =>
        item
          .setTitle("Modified time (new to old)")
          .onClick(() => void this.sortFolders("modified", false)),
      );
      menu.addItem((item) =>
        item
          .setTitle("Modified time (old to new)")
          .onClick(() => void this.sortFolders("modified", true)),
      );
      menu.addItem((item) =>
        item
          .setTitle("Created time (new to old)")
          .onClick(() => void this.sortFolders("created", false)),
      );
      menu.addItem((item) =>
        item
          .setTitle("Created time (old to new)")
          .onClick(() => void this.sortFolders("created", true)),
      );
      if (e) {
        menu.showAtMouseEvent(e);
      } else {
        const sortBtn = this.iconBtnEls.get("sort");
        if (sortBtn) {
          const rect = sortBtn.getBoundingClientRect();
          menu.showAtPosition({ x: rect.left, y: rect.bottom });
        }
      }
      return;
    }
    const action = this.iconActions.get(id);
    if (action) action(e);
  }

  private clearSearchTimeout(): void {
    if (this.searchTimeout !== null) {
      window.clearTimeout(this.searchTimeout);
      this.searchTimeout = null;
    }
  }

  private cancelRegexSearch(): void {
    this.regexSearchVersion += 1;
    this.regexSearchWorker?.cancel();
  }

  private getRegexSearchWorker(): ArticleRegexSearchWorkerRunner | null {
    if (this.regexSearchWorker) return this.regexSearchWorker;
    const view = this.container.ownerDocument.defaultView;
    if (!view) return null;
    this.regexSearchWorker = new ArticleRegexSearchWorkerRunner(
      view,
      undefined,
      this.searchWorkerFactory,
    );
    return this.regexSearchWorker;
  }

  private setSearchError(message: string | null): void {
    const error = this.container.querySelector<HTMLElement>(
      ".rss-dashboard-search-error",
    );
    const input = this.getSearchInput();
    if (!error || !input) return;
    error.setText(message ?? "");
    if (message) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");
    this.searchOptions.setFailed(message !== null);
  }

  /** Follows a change the Dashboard's Search settings toggle made. */
  public syncSearchOptions(): void {
    this.searchOptions.update();
  }

  private renderSearchDock(parentEl: HTMLElement): void {
    if (!this.isSearchExpanded) return;

    const searchDock = parentEl.createDiv({
      cls: "rss-dashboard-search-dock",
    });
    const searchRow = searchDock.createDiv({
      cls: "rss-dashboard-sidebar-search-row",
    });
    const searchContainer = searchRow.createDiv({
      cls: "rss-dashboard-search-container",
    });
    const errorId = `rss-dashboard-sidebar-search-error-${Math.random()
      .toString(36)
      .slice(2)}`;
    const searchInput = searchContainer.createEl("input", {
      cls: "rss-dashboard-search-input",
      attr: {
        type: "text",
        placeholder: "Search sidebar",
        "aria-label": "Search sidebar",
        autocomplete: "off",
        spellcheck: "false",
        value: this.searchQuery,
      },
    });
    this.searchOptions.render(searchRow, searchDock, searchInput, errorId);

    searchDock.createDiv({
      cls: "rss-dashboard-search-error",
      attr: { id: errorId, role: "alert", "aria-live": "assertive" },
    });

    searchDock.createDiv({
      cls: "rss-dashboard-search-status",
      attr: { role: "status", "aria-live": "polite", "aria-atomic": "true" },
    });

    addInputClearButton(searchInput, {
      container: searchContainer,
      label: "Clear search",
      onClear: () => {
        this.searchQuery = "";
        this.clearSearchTimeout();
        this.cancelRegexSearch();
        this.setSearchError(null);
        this.filterFeedsAndFolders("");
      },
    });

    searchInput.addEventListener("focus", () => {
      searchInput.select();

      // On mobile, ensure the input is visible above the keyboard
      if (activeWindow.innerWidth <= 768) {
        window.setTimeout(() => {
          searchInput.scrollIntoView({
            behavior: smoothScrollBehavior(searchInput.win),
            block: "center",
          });
        }, 100);
      }
    });

    searchInput.addEventListener("input", (e) => {
      const rawQuery = (e.target as HTMLInputElement)?.value || "";
      this.searchQuery = rawQuery;
      this.clearSearchTimeout();
      this.cancelRegexSearch();
      // A pattern that is still broken keeps its error until filtering settles,
      // so the line does not flicker with each key.
      if (SidebarSearchService.parseQuery(rawQuery).regex.kind === "invalid") {
        this.searchOptions.update();
      } else {
        this.setSearchError(null);
      }
      this.searchTimeout = window.setTimeout(() => {
        this.searchTimeout = null;
        this.filterFeedsAndFolders(rawQuery);
      }, 150);
    });

    window.requestAnimationFrame(() => {
      searchInput.focus();
      if (activeWindow.innerWidth <= 768) {
        window.setTimeout(() => {
          searchInput.scrollIntoView({
            behavior: smoothScrollBehavior(searchInput.win),
            block: "center",
          });
        }, 100);
      }
    });
  }

  private showAddFeedModal(defaultFolder = "Uncategorized"): void {
    new AddFeedModal(
      this.app,
      this.settings.folders,
      async (request) =>
        await this.callbacks.onAddFeed(
          request.title,
          request.url,
          request.folder,
          request.autoDeleteDuration,
          request.maxItemsLimit,
          request.scanInterval,
          request.feedKeywordRules,
          request.customTemplate,
          request.excludeFromRefresh,
          request.customTags,
          request.feedEncoding,
          request.articleContentFirst,
        ),
      () => this.render(),
      defaultFolder,
      this.plugin,
    ).open();
  }

  public showEditFeedModal(
    feed: Feed,
    options?: {
      expandSection?: "per-feed" | "rules";
      highlightSection?: "per-feed" | "rules";
      onDelete?: () => void;
    },
  ): void {
    new EditFeedModal(this.app, this.plugin, feed, () => this.render(), {
      ...options,
      onDelete: () => {
        if (options?.onDelete) {
          options.onDelete();
        } else {
          this.callbacks.onDeleteFeed(feed);
        }
      },
    }).open();
  }

  private showFolderAutoTagModal(folderPath: string): void {
    const folder = this.findFolderByPath(folderPath);
    if (!folder) {
      new Notice("Folder not found");
      return;
    }

    new FolderAutoTagModal(
      this.app,
      this.plugin,
      folderPath,
      (folder.autoTags ?? []).map((tag) => tag.name),
      async (selectedTags, includeSubfolders, existingArticlesAction) => {
        const previousTags = [...(folder.autoTags ?? [])];

        const applyFolderRule = async (): Promise<void> => {
          folder.autoTags = selectedTags;
          folder.modifiedAt = Date.now();
          await this.plugin.saveSettings();
          this.render();
        };

        if (existingArticlesAction === "none") {
          await applyFolderRule();
          return;
        }

        const confirmMessage = buildFolderTagConfirmMessage(
          folderPath,
          includeSubfolders,
          existingArticlesAction,
          previousTags,
          selectedTags,
        );

        this.showConfirmModal(confirmMessage, () => {
          void (async () => {
            const pathsToUpdate = includeSubfolders
              ? this.getAllDescendantFolderPaths(folderPath)
              : [folderPath];

            let articlesUpdated = 0;
            if (existingArticlesAction === "remove_all") {
              articlesUpdated = removeAllTagsFromFeeds(
                this.settings.feeds,
                pathsToUpdate,
              );
            } else {
              articlesUpdated = syncFolderAutoTagsOnFeeds(
                this.settings.feeds,
                pathsToUpdate,
                previousTags,
                selectedTags,
              );
            }

            await applyFolderRule();

            if (existingArticlesAction === "remove_all") {
              new Notice(
                `Removed all tags from ${articlesUpdated} article${articlesUpdated === 1 ? "" : "s"}`,
              );
            } else {
              new Notice(
                `Updated ${articlesUpdated} article${articlesUpdated === 1 ? "" : "s"} with folder auto-tags`,
              );
            }
          })();
        });
      },
    ).open();
  }

  /**
   * Adds the "Refresh details" item that every feed menu shares. The single
   * feed menu places it after Update/Edit feed; a selection menu keeps it
   * first, before the selection actions.
   */
  private appendRefreshDetailsItem(
    menu: Menu,
    feeds: Feed[],
    scope: RefreshStatusScope,
    anchor: EventTarget | null,
  ): void {
    menu.addItem((item: MenuItem) => {
      item
        .setTitle("Refresh details")
        .setIcon("info")
        .onClick(() => {
          this.showRefreshDetails(
            isDomNode(anchor) && anchor.instanceOf(HTMLElement)
              ? anchor
              : this.container,
            feeds,
            scope,
          );
        });
    });
  }

  private showFeedContextMenu(event: MouseEvent, feed: Feed): void {
    const menu = new Menu();
    const anchor = event.currentTarget;

    if (this.isMultiSelectionTarget("feed", feed.url, feed.folder)) {
      this.appendRefreshDetailsItem(menu, [feed], "feed", anchor);
      this.appendSelectionContextMenu(menu);
      menu.showAtMouseEvent(event);
      return;
    }

    if (feed.lastFetchError) {
      menu.addItem((item: MenuItem) => {
        item
          .setTitle("View fetch error")
          .setIcon("alert-circle")
          .onClick(() => {
            this.showFeedErrorDialog(feed);
          });
      });
      menu.addSeparator();
    }

    if (isFeedImportFailed(feed)) {
      // A failed import is not a failed fetch: the feed has no items yet, so
      // offer the re-import that matches the state (#1309).
      menu.addItem((item: MenuItem) => {
        item
          .setTitle("Retry import")
          .setIcon("refresh-cw")
          .onClick(() => {
            void this.callbacks.onRetryImport?.(feed);
          });
      });
      menu.addSeparator();
    }

    menu.addItem((item: MenuItem) => {
      item
        .setTitle("Update feed")
        .setIcon("refresh-cw")
        .onClick(() => {
          void this.callbacks.onUpdateFeed(feed);
        });
    });

    menu.addItem((item: MenuItem) => {
      item
        .setTitle("Edit feed")
        .setIcon("edit")
        .onClick(() => {
          this.showEditFeedModal(feed);
        });
    });

    this.appendRefreshDetailsItem(menu, [feed], "feed", anchor);

    menu.addItem((item: MenuItem) => {
      item
        .setTitle("Mark all as read")
        .setIcon("check-circle")
        .onClick(() => {
          const changes: ArticleStateChange[] = [];
          feed.items.forEach((entry) => {
            if (!entry.read) {
              entry.read = true;
              changes.push({
                feedUrl: feed.url,
                guid: entry.guid,
                changes: { read: true },
              });
            }
          });
          void this.plugin.queueArticleStateSave(changes);
          this.render();
        });
    });

    addDeleteReadItem(menu, [feed], feed.title, this.callbacks.onDeleteRead);
    addQueueAllItem(menu, [feed], this.queueAllHost());

    menu.addItem((item: MenuItem) => {
      item
        .setTitle("Change media type")
        .setIcon("circle-gauge")
        .onClick((evt) => {
          const typeMenu = new Menu();
          typeMenu.addItem((subItem: MenuItem) => {
            subItem
              .setTitle("Article")
              .setIcon("file-text")
              .onClick(() => {
                feed.mediaType = "article";
                void this.plugin.saveSettings().then(() => this.render());
              });
          });
          typeMenu.addItem((subItem: MenuItem) => {
            subItem
              .setTitle("Podcast")
              .setIcon("headphones")
              .onClick(() => {
                feed.mediaType = "podcast";
                void this.plugin.saveSettings().then(() => this.render());
              });
          });
          typeMenu.addItem((subItem: MenuItem) => {
            subItem
              .setTitle("Video")
              .setIcon("play-circle")
              .onClick(() => {
                feed.mediaType = "video";
                void this.plugin.saveSettings().then(() => this.render());
              });
          });
          if (evt.instanceOf(MouseEvent)) {
            typeMenu.showAtMouseEvent(evt);
          }
        });
    });

    menu.addItem((item: MenuItem) => {
      item
        .setTitle("Move to folder")
        .setIcon("folder-open")
        .onClick((evt) => {
          if (evt.instanceOf(MouseEvent)) {
            this.showMoveToFolderMenu(evt, feed);
          }
        });
    });

    menu.addItem((item: MenuItem) => {
      markMenuItemDestructive(item)
        .setTitle("Delete feed")
        .setIcon("trash")
        .onClick(() => {
          this.confirmDeleteFeed(feed);
        });
    });

    menu.showAtMouseEvent(event);
  }

  public confirmDeleteFeed(feed: Feed): void {
    this.showConfirmModal(
      `Are you sure you want to delete the feed "${feed.title}"?`,
      () => {
        this.callbacks.onDeleteFeed(feed);
      },
    );
  }

  private showMoveToFolderMenu(event: MouseEvent, feed: Feed): void {
    const menu = new Menu();

    // Add option to move to root (no folder)
    menu.addItem((item: MenuItem) => {
      const isInRoot = !feed.folder;
      item
        .setTitle("Root (no folder)")
        .setIcon(isInRoot ? "check" : "folder")
        .onClick(() => {
          if (feed.folder) {
            const oldFolder = this.findFolderByPath(feed.folder);
            if (oldFolder) oldFolder.modifiedAt = Date.now();
          }
          feed.folder = "";
          void this.plugin.saveSettings().then(() => {
            this.render();
            new Notice(`Moved "${feed.title}" to root`);
          });
        });
    });

    // Add separator
    menu.addSeparator();

    // Add all available folders
    const allFolders = this.getCachedFolderPaths();
    if (allFolders.length > 0) {
      allFolders.sort((a, b) => a.localeCompare(b));

      allFolders.forEach((folderPath) => {
        const isCurrentFolder = feed.folder === folderPath;
        menu.addItem((item: MenuItem) => {
          item
            .setTitle(folderPath)
            .setIcon(isCurrentFolder ? "check" : "folder")
            .onClick(() => {
              if (feed.folder !== folderPath) {
                if (feed.folder) {
                  const oldFolder = this.findFolderByPath(feed.folder);
                  if (oldFolder) oldFolder.modifiedAt = Date.now();
                }
                feed.folder = folderPath;
                const newFolder = this.findFolderByPath(folderPath);
                if (newFolder) newFolder.modifiedAt = Date.now();

                void this.plugin.saveSettings().then(() => {
                  this.render();
                  new Notice(`Moved "${feed.title}" to "${folderPath}"`);
                });
              }
            });
        });
      });
    }

    // Add option to create new folder
    menu.addSeparator();
    menu.addItem((item: MenuItem) => {
      item
        .setTitle("Create new folder...")
        .setIcon("folder-plus")
        .onClick(() => {
          this.showFolderNameModal({
            title: "Create new folder",
            existingNames: this.settings.folders.map((f) => f.name),
            onSubmit: (folderName) => {
              void (async () => {
                await this.addTopLevelFolder(folderName);
                // Move the feed to the newly created folder
                feed.folder = folderName;
                const newFolder = this.findFolderByPath(folderName);
                if (newFolder) newFolder.modifiedAt = Date.now();
                await this.plugin.saveSettings();
                this.render();
                new Notice(
                  `Created folder "${folderName}" and moved "${feed.title}" to it`,
                );
              })();
            },
          });
        });
    });

    menu.showAtMouseEvent(event);
  }

  private _sortFolders(
    by: "name" | "created" | "modified",
    ascending: boolean,
  ) {
    const sorter = (a: Folder, b: Folder): number => {
      if (a.pinned && !b.pinned) return -1;
      if (!a.pinned && b.pinned) return 1;

      let valA: string | number, valB: string | number;

      switch (by) {
        case "name":
          valA = a.name;
          valB = b.name;
          return (
            valA.localeCompare(valB, undefined, { numeric: true }) *
            (ascending ? 1 : -1)
          );
        case "created":
          valA = a.createdAt || 0;
          valB = b.createdAt || 0;
          break;
        case "modified":
          valA = a.modifiedAt || 0;
          valB = b.modifiedAt || 0;
          break;
        default:
          return 0;
      }

      if (valA < valB) return ascending ? -1 : 1;
      if (valA > valB) return ascending ? 1 : -1;
      return 0;
    };

    const recursiveSort = (folders: Folder[]): Folder[] => {
      const sortedFolders = [...folders].sort(sorter);

      sortedFolders.forEach((f) => {
        if (f.subfolders && f.subfolders.length > 0) {
          f.subfolders = recursiveSort(f.subfolders);
        }
      });

      return sortedFolders;
    };

    this.settings.folders = recursiveSort(this.settings.folders);
  }

  private async sortFolders(
    by: "name" | "created" | "modified",
    ascending: boolean,
  ) {
    this._sortFolders(by, ascending);

    this.settings.folderSortOrder = { by, ascending };
    await this.plugin.saveSettings();
    this.render();
  }

  private showFeedSortMenu(event: MouseEvent, folderPath: string): void {
    const menu = new Menu();

    menu.addItem((item) =>
      item.setTitle("Custom").onClick(() => {
        void this.setFolderFeedSortModeCustom(folderPath);
      }),
    );
    menu.addSeparator();

    menu.addItem((item) =>
      item.setTitle("Feed name (a to z)").onClick(() => {
        void this.sortFeedsInFolder(folderPath, "name", true);
      }),
    );
    menu.addItem((item) =>
      item.setTitle("Feed name (z to a)").onClick(() => {
        void this.sortFeedsInFolder(folderPath, "name", false);
      }),
    );
    menu.addItem((item) =>
      item.setTitle("Created time (new to old)").onClick(() => {
        void this.sortFeedsInFolder(folderPath, "created", false);
      }),
    );
    menu.addItem((item) =>
      item.setTitle("Created time (old to new)").onClick(() => {
        void this.sortFeedsInFolder(folderPath, "created", true);
      }),
    );
    menu.addItem((item) =>
      item.setTitle("Number of items (high to low)").onClick(() => {
        void this.sortFeedsInFolder(folderPath, "itemCount", false);
      }),
    );
    menu.addItem((item) =>
      item.setTitle("Number of items (low to high)").onClick(() => {
        void this.sortFeedsInFolder(folderPath, "itemCount", true);
      }),
    );

    menu.showAtMouseEvent(event);
  }

  private async setAllSidebarSortModesCustom(): Promise<void> {
    setFolderSortCustom(this.settings);

    // Ensure root key exists so root feeds stop re-sorting once custom ordering is used.
    setFolderFeedSortCustom(this.settings, "");

    if (this.settings.folderFeedSortOrders) {
      for (const key of Object.keys(this.settings.folderFeedSortOrders)) {
        setFolderFeedSortCustom(this.settings, key);
      }
    }

    await this.plugin.saveSettings();
    this.render();
  }

  private async setFolderFeedSortModeCustom(folderPath: string): Promise<void> {
    setFolderFeedSortCustom(this.settings, folderPath);
    await this.plugin.saveSettings();
    this.render();
  }

  private async sortFeedsInFolder(
    folderPath: string,
    by: "name" | "created" | "itemCount" | "unreadCount",
    ascending: boolean,
  ) {
    let feedsInFolder: Feed[];

    if (folderPath) {
      feedsInFolder = this.settings.feeds.filter(
        (feed) => feed.folder === folderPath,
      );
    } else {
      const allFolderPaths = new Set(this.getCachedFolderPaths());
      feedsInFolder = this.settings.feeds.filter(
        (feed) => !feed.folder || !allFolderPaths.has(feed.folder),
      );
    }

    if (feedsInFolder.length === 0) {
      new Notice("No feeds found in this folder");
      return;
    }

    const sortedFeeds = this.applyFeedSortOrder([...feedsInFolder], {
      by,
      ascending,
    });

    if (folderPath) {
      this.settings.feeds = this.settings.feeds.filter(
        (feed) => feed.folder !== folderPath,
      );
    } else {
      const allFolderPaths = new Set(this.getCachedFolderPaths());
      this.settings.feeds = this.settings.feeds.filter(
        (feed) => feed.folder && allFolderPaths.has(feed.folder),
      );
    }

    this.settings.feeds.push(...sortedFeeds);

    if (!this.settings.folderFeedSortOrders) {
      this.settings.folderFeedSortOrders = {};
    }
    this.settings.folderFeedSortOrders[folderPath] = { by, ascending };

    await this.plugin.saveSettings();

    new Notice(
      `Feeds in "${folderPath || "root"}" sorted by ${by} (${ascending ? "ascending" : "descending"})`,
    );
    this.render();
  }

  private applyFeedSortOrder(
    feeds: Feed[],
    sortOrder: {
      by: "name" | "created" | "itemCount" | "unreadCount" | "custom";
      ascending: boolean;
    },
  ): Feed[] {
    return applyFeedSortOrder(feeds, sortOrder);
  }

  private async sortAllFeeds(
    by: "name" | "created" | "itemCount" | "unreadCount",
    ascending: boolean,
  ) {
    if (!this.settings.folderFeedSortOrders) {
      this.settings.folderFeedSortOrders = {};
    }

    const allFolderPaths = this.getCachedFolderPaths();
    const pathsToSort = ["", ...allFolderPaths];

    for (const folderPath of pathsToSort) {
      let feedsInFolder: Feed[];
      if (folderPath) {
        feedsInFolder = this.settings.feeds.filter(
          (feed) => feed.folder === folderPath,
        );
      } else {
        const pathsSet = new Set(allFolderPaths);
        feedsInFolder = this.settings.feeds.filter(
          (feed) => !feed.folder || !pathsSet.has(feed.folder),
        );
      }

      if (feedsInFolder.length > 0) {
        const sortedFeeds = this.applyFeedSortOrder([...feedsInFolder], {
          by,
          ascending,
        });

        if (folderPath) {
          this.settings.feeds = this.settings.feeds.filter(
            (feed) => feed.folder !== folderPath,
          );
        } else {
          const pathsSet = new Set(allFolderPaths);
          this.settings.feeds = this.settings.feeds.filter(
            (feed) => feed.folder && pathsSet.has(feed.folder),
          );
        }
        this.settings.feeds.push(...sortedFeeds);
      }
      this.settings.folderFeedSortOrders[folderPath] = { by, ascending };
    }

    await this.plugin.saveSettings();
    this.render();
  }

  private toggleAllFolders(): void {
    const allFolderPaths = this.getCachedFolderPaths();

    if (allFolderPaths.length === 0) {
      return;
    }

    // Use settings.collapsedFolders directly to ensure we have the latest state
    // especially in modal views where options might have stale references
    const collapsedFolders = this.settings.collapsedFolders || [];
    const collapsedSet = new Set(collapsedFolders);
    const allCollapsed = allFolderPaths.every((path) => collapsedSet.has(path));

    this.setAllFoldersCollapsed(!allCollapsed);
  }

  /** Collapses or expands every folder; the toolbar toggle and commands share it. */
  public setAllFoldersCollapsed(collapse: boolean): void {
    const allFolderPaths = this.getCachedFolderPaths();

    if (allFolderPaths.length === 0) {
      return;
    }

    if (collapse) {
      this.callbacks.onBatchToggleFolders?.(allFolderPaths, []);
      new Notice("All folders collapsed");
    } else {
      this.callbacks.onBatchToggleFolders?.([], allFolderPaths);
      new Notice("All folders expanded");
    }

    // Trigger immediate re-render for UI update
    this.render();
  }

  private async handleRefresh(event?: MouseEvent): Promise<void> {
    if (this.plugin.isMultiFeedRefreshActive) return;
    this.plugin.cancelPendingStartupRefresh();
    if (event?.shiftKey) {
      await this.plugin.refreshFailedFeeds();
      return;
    }
    await this.plugin.refreshFeeds();
  }

  private forceExpandFolderForSearch(folderEl: HTMLElement): void {
    const folderHeader = folderEl.querySelector<HTMLElement>(
      ".rss-dashboard-feed-folder-header",
    );
    const folderFeeds = folderEl.querySelector<HTMLElement>(
      ".rss-dashboard-folder-feeds",
    );
    if (!folderHeader || !folderFeeds) return;
    if (folderFeeds.getAttribute("data-search-expanded") === "true") return;

    const wasHeaderCollapsed = folderHeader.classList.contains("collapsed");
    const wasListCollapsed = folderFeeds.classList.contains("collapsed");

    folderHeader.setAttribute("data-search-expanded", "true");
    folderFeeds.setAttribute("data-search-expanded", "true");
    folderHeader.setAttribute(
      "data-search-was-collapsed",
      wasHeaderCollapsed ? "true" : "false",
    );
    folderFeeds.setAttribute(
      "data-search-was-collapsed",
      wasListCollapsed ? "true" : "false",
    );

    folderHeader.removeClass("collapsed");
    folderFeeds.removeClass("collapsed");
    syncFolderExpanded(folderHeader);

    const toggleButton = folderHeader.querySelector<HTMLElement>(
      ".rss-dashboard-feed-folder-toggle",
    );
    if (toggleButton) {
      setIcon(toggleButton, "chevron-down");
    }
  }

  private resetSidebarSearchPresentation(): void {
    this.container
      .querySelectorAll(".rss-dashboard-search-empty-state")
      .forEach((el) => el.remove());

    this.container
      .querySelectorAll<HTMLElement>(".rss-dashboard-search-hidden")
      .forEach((el) => el.removeClass("rss-dashboard-search-hidden"));

    this.container
      .querySelectorAll<HTMLElement>(
        '.rss-dashboard-feed-folder-header[data-search-expanded="true"]',
      )
      .forEach((header) => {
        const wasCollapsed =
          header.getAttribute("data-search-was-collapsed") === "true";
        if (wasCollapsed) {
          header.addClass("collapsed");
        }
        syncFolderExpanded(header);
        const toggleButton = header.querySelector<HTMLElement>(
          ".rss-dashboard-feed-folder-toggle",
        );
        if (toggleButton) {
          setIcon(
            toggleButton,
            wasCollapsed ? "chevron-right" : "chevron-down",
          );
        }
        header.removeAttribute("data-search-expanded");
        header.removeAttribute("data-search-was-collapsed");
      });

    this.container
      .querySelectorAll<HTMLElement>(
        '.rss-dashboard-folder-feeds[data-search-expanded="true"]',
      )
      .forEach((feedList) => {
        const wasCollapsed =
          feedList.getAttribute("data-search-was-collapsed") === "true";
        if (wasCollapsed) {
          feedList.addClass("collapsed");
        }
        feedList.removeAttribute("data-search-expanded");
        feedList.removeAttribute("data-search-was-collapsed");
      });
  }

  /**
   * Reveal only matching tag rows during filtering, without rebuilding the
   * search field that must keep its focus and caret. Outside filtering, the
   * section follows the user's Tags toggle.
   */
  private updateTagsForSearch(active: boolean, matchingTags: Tag[]): void {
    const matchingNames = new Set(matchingTags.map((tag) => tag.name));
    this.hasTagSearchResults = active && matchingTags.length > 0;
    const showTags = active ? matchingTags.length > 0 : this.isTagsExpanded;
    const section = this.container.querySelector<HTMLElement>(
      ".rss-dashboard-sidebar-tags-section",
    );
    if (showTags && !section) {
      this.insertTagsSection();
    } else if (!showTags) {
      section?.remove();
    }

    this.container
      .querySelectorAll<HTMLElement>(".rss-dashboard-sidebar-tag-row")
      .forEach((row) => {
        const matches = !active || matchingNames.has(row.dataset.tagName ?? "");
        row.toggleClass("rss-dashboard-search-hidden", !matches);
      });

    const tagsButton = this.iconBtnEls.get("tags");
    tagsButton?.toggleClass("is-active", showTags);
    tagsButton?.setAttr("aria-pressed", showTags ? "true" : "false");
    tagsButton?.setAttr(
      "aria-disabled",
      this.hasTagSearchResults ? "true" : "false",
    );
    if (this.hasTagSearchResults) {
      tagsButton?.setAttr(
        "aria-description",
        "Matching tags stay visible while tag search is active.",
      );
    } else {
      tagsButton?.removeAttribute("aria-description");
    }
  }

  private insertTagsSection(): void {
    const foldersSection = this.container.querySelector<HTMLElement>(
      ".rss-dashboard-feed-folders-section",
    );
    if (!foldersSection) return;
    this.renderTagsSection(foldersSection, true);
    const section = foldersSection.querySelector<HTMLElement>(
      ".rss-dashboard-sidebar-tags-section",
    );
    // The Queue row shares this class and comes after "All feeds".
    const lastTopRow = Array.from(
      foldersSection.querySelectorAll(".rss-dashboard-all-feeds-button"),
    ).at(-1);
    if (section && lastTopRow) lastTopRow.after(section);
  }

  private applyFeedAndFolderVisibility(matches: SidebarSearchMatches): void {
    const feedElements = Array.from(
      this.container.querySelectorAll<HTMLElement>(".rss-dashboard-feed"),
    );
    const folderElements = Array.from(
      this.container.querySelectorAll<HTMLElement>(
        ".rss-dashboard-feed-folder",
      ),
    );
    const directFolders = new Set(matches.directFolderPaths);

    feedElements.forEach((feedEl) => {
      feedEl.toggleClass(
        "rss-dashboard-search-hidden",
        !matches.matchingFeedUrls.has(feedEl.dataset.feedUrl ?? ""),
      );
    });

    const folderVisible = new Map<HTMLElement, boolean>();
    [...folderElements].reverse().forEach((folderEl) => {
      const header = folderEl.querySelector<HTMLElement>(
        ".rss-dashboard-feed-folder-header",
      );
      const directMatch = directFolders.has(header?.dataset.folderPath ?? "");
      const hasVisibleFeeds =
        folderEl.querySelectorAll(
          ".rss-dashboard-feed:not(.rss-dashboard-search-hidden)",
        ).length > 0;

      const folderFeedContainer = folderEl.querySelector<HTMLElement>(
        ".rss-dashboard-folder-feeds",
      );
      const hasVisibleSubfolder = Array.from(
        folderFeedContainer?.children ?? [],
      ).some(
        (child) =>
          windowInstanceOf(child, HTMLElement) &&
          child.classList.contains("rss-dashboard-feed-folder") &&
          folderVisible.get(child) === true,
      );

      const shouldShow = directMatch || hasVisibleFeeds || hasVisibleSubfolder;
      folderVisible.set(folderEl, shouldShow);

      if (shouldShow) {
        folderEl.removeClass("rss-dashboard-search-hidden");
        header?.removeClass("rss-dashboard-search-hidden");
        this.forceExpandFolderForSearch(folderEl);
      } else {
        folderEl.addClass("rss-dashboard-search-hidden");
        header?.addClass("rss-dashboard-search-hidden");
      }
    });
  }

  /** Feeds still standing after filtering, keyed by URL so each counts once. */
  private getShownFeedUrls(): Set<string> {
    const urls = new Set<string>();
    this.container
      .querySelectorAll<HTMLElement>(
        ".rss-dashboard-feed:not(.rss-dashboard-search-hidden)",
      )
      .forEach((feedEl) => urls.add(feedEl.dataset.feedUrl ?? ""));
    return urls;
  }

  private updateAllFeedsButtonVisibility(shownFeeds: number): void {
    const allFeedsButton = this.container.querySelector<HTMLElement>(
      ".rss-dashboard-all-feeds-button",
    );
    allFeedsButton?.toggleClass(
      "rss-dashboard-search-hidden",
      shownFeeds === 0,
    );
  }

  private formatSearchSummary(
    query: SidebarSearchQuery,
    matchingTags: number,
    matchingFolders: number,
    shownFeeds: number,
    hiddenFeeds: number,
  ): string {
    const summary = [
      `${matchingTags} ${matchingTags === 1 ? "tag" : "tags"}`,
      `${matchingFolders} ${matchingFolders === 1 ? "folder" : "folders"}`,
      `${shownFeeds} ${shownFeeds === 1 ? "feed" : "feeds"}`,
    ].join(", ");
    if (hiddenFeeds > 0) {
      return `${summary} shown for "${query.raw}". ${this.formatHiddenFeedsAnnouncement(hiddenFeeds)}`;
    }
    return `Found ${summary} for "${query.raw}".`;
  }

  private formatHiddenFeedsAnnouncement(hiddenFeeds: number): string {
    const subject =
      hiddenFeeds === 1 ? "matching feed is" : "matching feeds are";
    return `${hiddenFeeds} ${subject} hidden by the "Hide empty feeds/no unread articles" sidebar setting.`;
  }

  private updateSearchFeedback(
    query: SidebarSearchQuery,
    matches: SidebarSearchMatches,
    shownFeedUrls: Set<string>,
  ): void {
    const matchingTags = matches.matchingTags.length;
    const matchingFolders = matches.directFolderPaths.length;
    const shownFeeds = shownFeedUrls.size;
    const hiddenFeeds = [...matches.matchingFeedUrls].filter(
      (url) => !shownFeedUrls.has(url),
    ).length;
    this.searchOptions.setCounts({
      feeds: shownFeeds,
      folders: matchingFolders,
      tags: matchingTags,
      hiddenFeeds,
    });

    if (
      matchingTags === 0 &&
      matchingFolders === 0 &&
      matches.matchingFeedUrls.size === 0
    ) {
      this.renderSearchEmptyState("0 results", "No matches found.");
      this.announceSearchResults("0 results. No matches found.");
      return;
    }

    if (
      hiddenFeeds > 0 &&
      matchingTags === 0 &&
      matchingFolders === 0 &&
      shownFeeds === 0
    ) {
      const explanation = this.formatHiddenFeedsAnnouncement(hiddenFeeds);
      this.renderSearchEmptyState("0 shown", explanation);
      this.announceSearchResults(explanation);
      return;
    }

    this.announceSearchResults(
      this.formatSearchSummary(
        query,
        matchingTags,
        matchingFolders,
        shownFeeds,
        hiddenFeeds,
      ),
    );
  }

  private announceSearchResults(message: string): void {
    const status = this.container.querySelector<HTMLElement>(
      ".rss-dashboard-search-status",
    );
    if (status) status.setText(message);
  }

  private getSearchInput(): HTMLInputElement | null {
    return this.container.querySelector<HTMLInputElement>(
      ".rss-dashboard-search-input",
    );
  }

  private captureFocusedSearchRow(): HTMLElement | null {
    const active = this.container.ownerDocument.activeElement;
    if (!windowInstanceOf(active, HTMLElement)) return null;
    const row = active.closest<HTMLElement>(
      ".rss-dashboard-feed, .rss-dashboard-feed-folder-header, .rss-dashboard-sidebar-tag-row, .rss-dashboard-all-feeds-button",
    );
    return row && this.container.contains(row) ? row : null;
  }

  private restoreFocusAfterSearch(focusedRow: HTMLElement | null): void {
    if (!focusedRow) return;
    // A row removed by the filter, or hidden inside a restored collapsed
    // folder, no longer exists for the user.
    const removed =
      !focusedRow.isConnected ||
      focusedRow.closest(".rss-dashboard-search-hidden") !== null ||
      focusedRow.closest(".rss-dashboard-folder-feeds.collapsed") !== null;
    if (removed) this.getSearchInput()?.focus();
  }

  /**
   * Filter sidebar entities by search query.
   * Supports scoped queries: feed:, folder:/path:, tag:, url:
   */
  private filterFeedsAndFolders(query: string): void {
    const focusedRow = this.captureFocusedSearchRow();
    this.cancelRegexSearch();
    const parsedQuery = SidebarSearchService.parseQuery(query);

    if (parsedQuery.regex.kind === "invalid") {
      this.setSearchError(parsedQuery.regex.message);
      return;
    }

    this.setSearchError(null);
    if (parsedQuery.regex.kind === "regex") {
      if (!SidebarSearchService.isActive(parsedQuery)) {
        this.applyFeedsAndFoldersFilter("");
        this.restoreFocusAfterSearch(focusedRow);
        this.syncSidebarTabStop();
        return;
      }
      const version = this.regexSearchVersion;
      void this.applyRegexSearch(parsedQuery, version, focusedRow);
      return;
    }

    this.applyFeedsAndFoldersFilter(query);
    this.restoreFocusAfterSearch(focusedRow);
    // Rows the search hid or revealed change which row can hold the Tab stop.
    this.syncSidebarTabStop();
  }

  private async applyRegexSearch(
    query: SidebarSearchQuery,
    version: number,
    focusedRow: HTMLElement | null,
  ): Promise<void> {
    if (query.regex.kind !== "regex") return;
    const worker = this.getRegexSearchWorker();
    if (!worker) {
      this.setSearchError("Regular expression search could not start.");
      return;
    }

    const feeds = this.settings.feeds;
    const folders = this.settings.folders ?? [];
    const tags = this.settings.availableTags;
    const entries = SidebarSearchService.createRegexEntries(
      query,
      feeds,
      folders,
      tags,
    );
    const { pattern, flags } = query.regex;
    const result = await worker.search(entries, pattern, flags);
    if (version !== this.regexSearchVersion || result.kind === "cancelled") {
      return;
    }
    if (result.kind === "invalid") {
      this.setSearchError(result.message);
      return;
    }
    if (result.kind === "timeout") {
      this.setSearchError(
        "Regular expression search timed out. Refine the pattern and try again.",
      );
      return;
    }

    const matches = SidebarSearchService.summarizeRegex(
      query,
      new Set(result.keys),
      feeds,
      folders,
      tags,
    );
    this.applyRegexSearchResults(query, matches, focusedRow);
  }

  private applyRegexSearchResults(
    query: SidebarSearchQuery,
    matches: SidebarSearchMatches,
    focusedRow: HTMLElement | null,
  ): void {
    this.setSearchError(null);
    this.resetSidebarSearchPresentation();
    this.updateTagsForSearch(true, matches.matchingTags);
    this.applyFeedAndFolderVisibility(matches);
    const shownFeedUrls = this.getShownFeedUrls();
    this.updateAllFeedsButtonVisibility(shownFeedUrls.size);
    this.updateSearchFeedback(query, matches, shownFeedUrls);
    this.restoreFocusAfterSearch(focusedRow);
    this.syncSidebarTabStop();
  }

  private applyFeedsAndFoldersFilter(query: string): void {
    this.resetSidebarSearchPresentation();

    const parsedQuery = SidebarSearchService.parseQuery(query);
    const active = SidebarSearchService.isActive(parsedQuery);
    const matches = SidebarSearchService.summarize(
      parsedQuery,
      this.settings.feeds,
      this.settings.folders ?? [],
      this.settings.availableTags,
    );

    this.updateTagsForSearch(active, matches.matchingTags);

    if (!active) {
      this.searchOptions.setCounts(null);
      this.announceSearchResults("");
      return;
    }

    this.applyFeedAndFolderVisibility(matches);
    const shownFeedUrls = this.getShownFeedUrls();
    this.updateAllFeedsButtonVisibility(shownFeedUrls.size);
    this.updateSearchFeedback(parsedQuery, matches, shownFeedUrls);
  }

  /** Mirrors Obsidian core search's "0 results / No matches found." feedback. */
  private renderSearchEmptyState(count: string, message: string): void {
    const feedFoldersSection = this.container.querySelector<HTMLElement>(
      ".rss-dashboard-feed-folders-section",
    );
    if (!feedFoldersSection) return;

    const emptyState = feedFoldersSection.createDiv({
      cls: "rss-dashboard-search-empty-state",
      prepend: true,
    });
    emptyState.createDiv({
      cls: "rss-dashboard-search-empty-state-count",
      text: count,
    });
    emptyState.createDiv({
      cls: "rss-dashboard-search-empty-state-message",
      text: message,
    });
  }

  private applySearchFilterFromState(): void {
    const query = this.isSearchExpanded ? this.searchQuery : "";
    this.filterFeedsAndFolders(query);
  }

  /**
   * Clear the search and show all feeds/folders
   */
  public clearFeedSearch(): void {
    this.isSearchExpanded = false;
    this.render();
  }
}
