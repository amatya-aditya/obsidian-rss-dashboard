import { openAfterArticleLoad } from "./articles-loading";
import {
  type Menu,
  ItemView,
  WorkspaceLeaf,
  Notice,
  TFile,
  requireApiVersion,
  Platform,
  setIcon,
  Scope,
  type EventRef,
  setTooltip,
} from "obsidian";
import { countTagRows, type TagRowCount } from "../utils/tag-row-counts";
import {
  STARRED_FILTER,
  filterTagLabel,
  filterTagNames,
} from "../utils/starred-filter";
import { resolveReaderMediaRoute } from "../utils/reader-article-render";
import { renderReaderTagChips } from "../utils/reader-tag-chips";
import {
  createTagsDropdownPortal,
  refreshTagsDropdownPortalColors,
  tagsPortalHoldsFocus,
} from "../utils/tags-dropdown-portal";
import { refreshTagMultiSelectMenuColors } from "../components/tag-multi-select-menu";
import { confirmTagDeletion } from "../modals/tag-deletion-confirmation";
import {
  Feed,
  FeedKeywordRulesSettings,
  FeedItem,
  HighlightWord,
  RssDashboardSettings,
  SavedTemplate,
  Folder,
  ViewLocation,
  ReaderViewLocation,
  ArticleContentFirst,
  ReaderFormatSettings,
  Tag,
  FeedEncoding,
  ArticleGroupByOption,
  DisplaySettings,
  DEFAULT_SETTINGS,
} from "../types/types";
import type {
  FiltersUpdatedEventPayload,
  default as RssDashboardPlugin,
} from "../../main";
import type { ArticleStateChange } from "../utils/article-update";
import {
  captureArticleListFocus,
  restoreArticleListFocus,
} from "../utils/article-list-focus";
import {
  captureArticleScrollAnchor,
  restoreArticleScrollAnchor,
  type ArticleScrollAnchor,
} from "../utils/article-scroll-anchor";
import { Sidebar, type SidebarOptions } from "../components/sidebar";
import { ArticleList } from "../components/article-list";
import {
  getFeedFolder,
  orderPagesForGrouping,
} from "../components/article-list/utils/article-grouping";
import { renderPluginFolderDataMissingBanner } from "../components/plugin-folder-data-missing-banner";
import { isInsidePluginFolder } from "../utils/plugin-folder";
import { renderSettingsLoadFailedBanner } from "../components/settings-load-failed-banner";
import { renderStorageReadOnlyBanner } from "../components/storage-read-only-banner";
import { renderStagedStorageRecoveryStatus } from "../components/staged-storage-recovery-status";
import { openFilterMenuFrom } from "../components/article-filter-menu";
import { ArticleSaver } from "../services/article-saver";
import { CustomSaveModal } from "../modals/custom-save-modal";
import {
  showSaveOptionsMenu,
  type CustomSaveHooks,
  type SaveIntent,
} from "../components/article-list/utils/save-options-menu";
import { addPodcastAudioMenuItem } from "./podcast-download-menu";
import { resolveSavedTemplateForArticle } from "../utils/saved-template-utils";
import {
  resolveSaveVersion,
  SAVED_ARTICLE_TOOLTIP,
  saveVersionTooltip,
} from "../utils/save-version";
import { getEffectiveDateMs } from "../services/feed-parser/feed-retention.js";
import {
  createFeedScopePredicate,
  getFilteredArticleScope,
  getUnfilteredArticleScope,
  getTotalArticleScopeCount,
  type ArticleScopeState,
} from "../services/article-scope";
import { ArticleRenderer } from "../components/article-renderer";
import {
  getLastClosedMainReaderArticle,
  playInOpenReader,
  showLeaf,
  ReaderView,
  RSS_READER_VIEW_TYPE,
} from "./reader-view";
import { showArticleContextMenu } from "../components/article-list/utils/article-context-menu";
import { DiscoverPage } from "./discover-page";
import type { ShowPlayerItemMenu } from "./queue-playback";
import { addQueuePlaceItems, addSettingsItem, openQueueTab } from "./queue-tab";
import { addQueueMenuItems, QueueView } from "./queue-view";
import {
  QUEUE_SCOPE,
  queuedMediaKind,
  type PlaybackQueueService,
} from "../services/playback-queue-service";
import { FeedManagerModal } from "../modals/feed-manager-modal";
import { MobileNavigationModal } from "../modals/mobile-navigation-modal";
import { ShortcutHelpModal } from "../modals/shortcut-help-modal";
import {
  KeywordDecisionCache,
  KeywordFilterService,
  KeywordRuleEvaluator,
} from "../services/keyword-filter-service";
import { matchesArticleFilters } from "../services/article-filters";
import { resolveSidebarRangeSelection } from "../services/sidebar-range-selection";
import {
  shouldUseMobileSidebarLayout,
  setCssProps,
} from "../utils/platform-utils";
import {
  areSwipePanelsEnabled,
  SwipeNavigator,
  type SwipeDirection,
} from "../utils/swipe-gesture";
import { afterFirstPaint } from "../utils/after-first-paint";
import { LONG_PRESS_MS } from "../utils/long-press";
import {
  formatArticlesTitle,
  formatDashboardMultiFiltersTitle,
} from "../utils/filter-title-format";
import { computePagination } from "../utils/pagination-utils";
import {
  articleSearchKey,
  articleTitleMatchesSearch,
  formatArticleSearchResult,
  isArticleSearchActive,
  parseArticleSearchQuery,
  type ArticleSearchScope,
} from "../utils/article-search";
import { ArticleRegexSearchWorkerRunner } from "../utils/article-regex-search-worker";
import { computeHighlightMatchCounts } from "../utils/highlight-match-counts";
import { removeFolderByPath } from "../utils/folder-tree";
import { createIconButton, getIconButtonAction } from "../utils/icon-button";
import { createReaderFormatPortal } from "../utils/reader-format-portal";
import { readerMaxWidth } from "../utils/reader-text-width";
import { createLiveRegion, type LiveRegion } from "../utils/live-region";
import { markMainLandmark, markNamedLandmark } from "../utils/landmarks";
import { SIDEBAR_ROW_SELECTOR } from "../utils/sidebar-row-interactions";
import { clearViewReady, markViewReady } from "../utils/view-ready";
import { REFRESH_ANNOUNCEMENT_EVENT } from "../services/refresh-announcements";
import { coverImageFailureNotice } from "../services/cover-image-notice";
import { resolveStoredItemFeedCover } from "../services/feed-parser/feed-item-builder";
import {
  renderReaderToolbar,
  syncReaderReadButton,
  syncReaderStarButton,
} from "../components/reader-toolbar";
import type { ArticleNavigation } from "../components/reader-article-navigation";
import { ReaderFind } from "../components/reader-find-bar";
import { ReaderAutoScroll } from "../components/reader-auto-scroll";
import { isSameItem, ReadingOrder } from "../utils/reading-order";
import type { DeleteReadCallback } from "../components/sidebar-delete-read-menu";
import { deleteAllRead, deleteWithUndo } from "./article-deletion";
import {
  showReaderMenu,
  type ReaderCoverAction,
} from "../components/reader-menu";
import { resolveCoverImageOffer } from "../components/article-list/utils/cover-image-action";
import { toggleFeedInMultiSelection } from "../utils/feed-multi-select";
import {
  applyAutomaticArticleTags,
  getManualTagUpdates,
} from "../utils/tag-utils";
import {
  buildArticleEmptyStateContext,
  type FilterContext,
} from "../utils/filter-detection";
import {
  getFailingFeeds,
  getRefreshStatus,
  type RefreshStatus,
  type RefreshStatusScope,
} from "../utils/refresh-status";
import { getFeedErrorDetail } from "../utils/feed-error";
import {
  buildKeywordRulesTooltip,
  RuleHideCounts,
  type TooltipFeedRules,
} from "../utils/keyword-rules-tooltip";
import {
  buildStatusBarItems,
  type StatusBarInput,
  type StatusBarItem,
  type StatusBarItemId,
} from "../utils/status-bar-items";
import {
  focusStatusBarToggle,
  getPinnedTop,
  loadStatusBarMode,
  removeStatusBar,
  renderStatusBar,
  saveStatusBarMode,
  type StatusBarMode,
} from "../components/dashboard-status-bar";
import { updateLateArticlesButton } from "../components/late-articles-button";
import { DrawnArticles } from "./drawn-articles";
import { findLiveFeed } from "../utils/live-feed";
import { DISCOVER_SCOPE } from "../discover/discover-topics";
import { FolderSelectorPopup } from "../components/folder-selector-popup";
import { RefreshDetailsModal } from "../modals/refresh-details-modal";
import type { ArticleMenuSearchControl } from "../components/article-header-menu";
import { setupDashboardHotkeys } from "../hotkeys/dashboard-hotkeys";
import { withBindingHint } from "../hotkeys/keymap";
import {
  getGlobalRefreshInterval,
  isSidebarCollapsed,
  toggleSidebarCollapsed,
} from "../utils/mobile-settings";
import { scheduleProcessMathElements } from "../utils/math-rendering";
import {
  handleReaderMathCopy,
  trackReaderMathSelection,
} from "../utils/math-copy";

export const RSS_DASHBOARD_VIEW_TYPE = "rss-dashboard-view";

type SidebarKeyboardController = {
  focusSidebar: () => void;
  hasKeyboardFocus: () => boolean;
  moveFocusToNextItem: () => void;
  moveFocusToPreviousItem: () => void;
  jumpToNextFolder: () => void;
  jumpToPreviousFolder: () => void;
  openFocusedItem: () => void;
  blurSidebarFocus: () => void;
  toggleFocusedFolderCollapse: () => void;
  deleteFocusedItem: () => void;
  renameFocusedItem: () => void;
};

interface DashboardFilterChange {
  type: string;
  value: unknown;
  checked?: boolean;
  isTag?: boolean;
  logic?: "AND" | "OR";
  batch?: {
    statusFilters?: Set<string>;
    tagFilters?: Set<string>;
    logic?: "AND" | "OR";
    bypassAll?: boolean;
    highlightsEnabled?: boolean;
    statusBarVisible?: boolean;
    listDensity?: DisplaySettings["listDensity"];
    cardColumnsPerRow?: number;
    cardSpacing?: number;
  };
}

type TagRemovalUndoItem = {
  feedUrl: string;
  guid: string;
  tag: Tag | undefined;
  index: number;
  exception: string | undefined;
};

/** The article list's place, captured before a render replaces its container. */
interface ArticleScrollSnapshot {
  anchor: ArticleScrollAnchor | null;
  scrollTop: number;
}

/** A snapshot owed a restore by the frame that follows its render. */
interface PendingArticleScroll extends ArticleScrollSnapshot {
  renderGeneration: number;
  restoreAttempt: number;
}

const QUEUE_ROW_UPDATE_MS = 30_000;

export class RssDashboardView extends ItemView {
  private static readonly CARD_LAYOUT_RELAYOUT_DELAY_MS = 90;
  private static readonly CARD_LAYOUT_SAVE_DELAY_MS = 120;
  private settings: RssDashboardSettings;
  private saver: ArticleSaver;
  /** Articles whose Custom save dialog is open, so they cannot be saved twice. */
  private articlesWithSaveDialog = new Set<string>();
  private listenForHotkeysInHostDocument: () => void = () => {};
  public currentFolder: string | null = null;
  private queueView: QueueView | null = null;
  private discoverPage: DiscoverPage | null = null;
  public selectedFolders: string[] = [];
  public selectedFeeds: string[] = [];
  private currentFeed: Feed | null = null;
  private selectedTags: string[] = [];
  private selectedArticle: FeedItem | null = null;
  /**
   * The article search the list is showing. The list is rebuilt on every
   * render, so the query lives here and is handed back to the new list (#1465).
   */
  private articleSearchQuery = "";
  private articleSearchScope: ArticleSearchScope = "page";
  private appliedArticleSearchQuery = "";
  private appliedArticleSearchScope: ArticleSearchScope = "page";
  /** Match case is part of the Search draft and applies on submit (#1927). */
  private articleSearchMatchCase = false;
  private appliedArticleSearchMatchCase = false;
  private articleRegexSearchMatchKeys: Set<string> | null = null;
  private articleSearchFeedback: string | null = null;
  /**
   * The one region that announces the article search's result state. It lives
   * in this view's root, outside the re-rendered content, so a render changes
   * its text instead of replacing the node (#1931).
   */
  private articleSearchStatus: LiveRegion | null = null;
  /** The last text written to {@link articleSearchStatus}. */
  private lastArticleSearchAnnouncement = "";
  private articleRegexSearchWorker: ArticleRegexSearchWorkerRunner | null =
    null;
  private articleSearchSubmissionId = 0;
  /**
   * Set when a removal moved the selection to its neighbour, so `,` opens that
   * neighbour instead of advancing a second time (#1468).
   */
  private selectionAdvancedByRemoval: { next: FeedItem | null } | null = null;
  private articleSelectionMode = false;
  private selectedArticleKeys = new Set<string>();
  private lastShiftSelectedArticleKey: string | null = null;
  private articleSelectionCountEl: HTMLElement | null = null;
  private articleSelectionRemoveButton: HTMLButtonElement | null = null;
  private articleSelectionDeleteButton: HTMLButtonElement | null = null;
  private articleSelectionPageCheckbox: HTMLInputElement | null = null;
  private articleSelectionHintEl: HTMLElement | null = null;
  /** What the select bar compares the selection with, taken at each render. */
  private articleSelectionTotals: { pageKeys: string[]; all: number } = {
    pageKeys: [],
    all: 0,
  };
  private pendingTagRemovalUndo: {
    tagName: string;
    articles: TagRemovalUndoItem[];
  } | null = null;
  private tagsCollapsed = true;
  private collapsedFolders: string[] = [];
  private allArticlesPage = 1;
  private unreadArticlesPage = 1;
  private readArticlesPage = 1;
  private savedArticlesPage = 1;
  private starredArticlesPage = 1;
  private activeStatusFilters = new Set<string>();
  private activeTagFilters = new Set<string>();
  private filterLogic: "AND" | "OR" = "OR";
  public sidebar!: Sidebar;
  private articleList!: ArticleList;
  private sidebarContainer: HTMLElement | null = null;
  private scheduledRenderTimeout: number | null = null;
  private isRenderInProgress = false;
  /** Articles that arrived since the last render, which showed all others. */
  private readonly drawnArticles = new DrawnArticles();
  /** Set while a page change draws, so late articles keep waiting (#2389). */
  private keepsLateArticlesWaiting = false;
  /** Set by drawAroundOpenArticle(), so an open article stays as it is. */
  private keepsOpenArticle = false;
  /** The article that the inline Reader on screen was drawn for. */
  private drawnInlineArticle: FeedItem | null = null;
  private hasPendingRender = false;
  private pendingArticleScroll: PendingArticleScroll | null = null;
  /** Counts renders, so a snapshot cannot outlive the render it was taken for. */
  private renderGeneration = 0;
  private dashboardMultiFiltersDirty = false;
  private dashboardMultiFiltersSaveTimeout: number | null = null;
  private cardLayoutSaveTimeout: number | null = null;
  private cardLayoutRefreshTimeout: number | null = null;
  private headerTitleRefreshTimeout: number | null = null;
  private folderPages: Record<string, number> = {};
  private feedPages: Record<string, number> = {};
  private articleReaderLeafWhilePodcast: WorkspaceLeaf | null = null;
  private isResizing: boolean = false;
  private resizeHandle: HTMLElement | null = null;
  private layoutChangeRef: EventRef | null = null;
  private dashboardContainer: HTMLElement | null = null;
  private keywordFilterStats = {
    articlesRetrieved: 0,
    globalExcluded: 0,
    feedExcluded: 0,
    finalVisible: 0,
    bypassActive: false,
    filtersActive: false,
  };
  private dashboardMultiFilterCounts: {
    shown: number;
    filteredOut: number;
    total: number;
  } | null = null;
  private keywordFilterTooltip = "";
  private readonly keywordDecisions = new KeywordDecisionCache();
  private statusBarItems: StatusBarItem[] = [];
  private mobileSidebarModal: MobileNavigationModal | null = null;
  private lastViewportMobileSidebarMode: boolean | null = null;
  private viewportResizeBinding: {
    win: Window;
    listener: () => void;
  } | null = null;
  private inlineArticle: FeedItem | null = null;
  private readonly readingOrder = new ReadingOrder(() => this.settings.feeds);
  private readonly find = new ReaderFind(
    () => this.getInlineReadingTarget(),
    () => this.autoScroll.close(),
  );
  private readonly autoScroll = new ReaderAutoScroll({
    getTarget: () => this.getInlineReadingTarget(),
    getSpeed: () => this.settings.readerAutoScrollSpeed,
    setSpeed: (speed) => {
      this.settings.readerAutoScrollSpeed = speed;
      void this.plugin.saveSettings();
    },
  });
  private inlineTagsDropdownCleanup: (() => void) | null = null;
  private inlineTagsDropdownPortal: HTMLElement | null = null;
  private inlineTagsDropdownAnchor: HTMLElement | null = null;
  private inlineReaderFormatPortal: {
    close: (flushSave: boolean) => void;
  } | null = null;
  private inlineReaderFormatSaveTimeout: number | null = null;
  private swipeNavigator: SwipeNavigator | null = null;
  private inlineSwipeOriginTrackingBound = false;
  private swipeStartedInsideInlineReader = false;
  private inlineReturnOverlay: HTMLElement | null = null;
  private inlineReturnAnimationTimeout: number | null = null;
  /** The article most recently opened from this dashboard, for swipe-left. */
  private lastOpenedArticle: {
    article: FeedItem;
    location: ReaderViewLocation;
    leaf: WorkspaceLeaf | null;
  } | null = null;
  private lastOpenedReaderLeaf: WorkspaceLeaf | null = null;
  private articleRenderer: ArticleRenderer | null = null;
  private lastClickAnchorKey: string | null = null;
  /**
   * The refresh attempt generation whose error icon the user dismissed
   * (#1353). In memory per view: a re-render at the same generation keeps the
   * icon hidden, the next refresh attempt brings it back, and reopening the
   * dashboard starts fresh.
   */
  private dismissedRefreshErrorGeneration: number | null = null;

  // ── Highlight match stats ─────────────────────────────────────────────────
  // Populated by computeHighlightMatchCounts() on every render cycle (before
  // the status bar is drawn). Each entry holds one enabled highlight word
  // and the count of currently-displayed articles that contain it.
  // Reset to [] when highlights are disabled or no words are enabled.
  private highlightMatchCounts: Array<{ word: HighlightWord; count: number }> =
    [];

  // --- View lifecycle and initial setup ---
  private cancelWaitForArticles: (() => void) | null = null;

  constructor(
    leaf: WorkspaceLeaf,
    private plugin: RssDashboardPlugin,
  ) {
    super(leaf);
    this.settings = this.plugin.settings;
    this.collapsedFolders = this.settings.collapsedFolders || [];

    // Restore dashboard multi-filter state (status/tag + AND/OR) from settings
    if (this.settings.dashboardMultiFilters) {
      this.activeStatusFilters = new Set(
        this.settings.dashboardMultiFilters.statusFilters || [],
      );
      this.activeTagFilters = new Set(
        this.settings.dashboardMultiFilters.tagFilters || [],
      );
      this.filterLogic =
        this.settings.dashboardMultiFilters.logic === "AND" ? "AND" : "OR";
    }
    this.saver = new ArticleSaver(
      this.app,
      // Read the live group at each save: a settings reload replaces
      // `plugin.settings` (and its `articleSaving` group), and this view's own
      // `settings` snapshot only follows it on refresh.
      () => this.plugin.settings.articleSaving,
      this.settings.corsProxyEnabled ? this.settings.corsProxyUrl : undefined,
      () => this.settings.useFirstSeenDateFallback,
      () => this.settings.feeds,
    );

    // Always open the dashboard in All Feeds view. Any startup filtering is
    // applied via dashboard multi-filters instead of hard switching views.
    this.currentFolder = null;
    this.selectedFolders = [];

    this.scope = new Scope(this.app?.scope || undefined);
    this.setupScope();
    this.find.registerHotkey(this.scope);
  }

  getViewType(): string {
    return RSS_DASHBOARD_VIEW_TYPE;
  }

  getDisplayText(): string {
    return "RSS Dashboard";
  }

  onPaneMenu(menu: Menu, source: string): void {
    super.onPaneMenu(menu, source);
    if (source !== "more-options") return;
    addQueuePlaceItems(menu, (place) => void openQueueTab(this.app, place));
    addSettingsItem(
      menu,
      "RSS Dashboard settings",
      () => void this.plugin.openSettingsToTab("General"),
    );
  }

  getIcon(): string {
    return "rss";
  }

  private setupScope() {
    this.listenForHotkeysInHostDocument = setupDashboardHotkeys(this);
  }

  /**
   * Action: Refresh feeds.
   * @internal
   */
  public async actionRefreshFeeds(): Promise<void> {
    await this.handleRefreshFeeds();
  }

  private getSidebarKeyboardController(): SidebarKeyboardController | null {
    return this.sidebar ?? null;
  }

  public actionFocusSidebar(): void {
    this.getSidebarKeyboardController()?.focusSidebar();
  }

  public actionFocusReader(): void {
    const readerLeaf =
      this.app.workspace.getLeavesOfType(RSS_READER_VIEW_TYPE)[0] ?? null;
    if (!readerLeaf) {
      new Notice("No reader pane is currently open.");
      return;
    }

    if (readerLeaf.view instanceof ReaderView) {
      readerLeaf.view.focusReaderView();
      return;
    }

    this.app.workspace.setActiveLeaf(readerLeaf, { focus: true });
  }

  public isSidebarFocused(): boolean {
    return this.getSidebarKeyboardController()?.hasKeyboardFocus() ?? false;
  }

  public actionSidebarMoveNext(): void {
    this.getSidebarKeyboardController()?.moveFocusToNextItem();
  }

  public actionSidebarMovePrevious(): void {
    this.getSidebarKeyboardController()?.moveFocusToPreviousItem();
  }

  public actionSidebarJumpNextFolder(): void {
    this.getSidebarKeyboardController()?.jumpToNextFolder();
  }

  public actionSidebarJumpPreviousFolder(): void {
    this.getSidebarKeyboardController()?.jumpToPreviousFolder();
  }

  public actionSidebarOpenFocused(): void {
    this.getSidebarKeyboardController()?.openFocusedItem();
    this.actionFocusDashboard();
  }

  /**
   * Whether `article` is the dashboard's current selection. `feedUrl` names the
   * backing feed when the selection carries that URL instead of the article's.
   */
  public isSelectedArticle(article: FeedItem, feedUrl?: string): boolean {
    return (
      this.selectedArticle?.guid === article.guid &&
      (this.selectedArticle.feedUrl === article.feedUrl ||
        (feedUrl !== undefined && this.selectedArticle.feedUrl === feedUrl))
    );
  }

  /** Reads and clears what the last removal did to the selection. */
  private takeSelectionAdvance(): { next: FeedItem | null } | null {
    const advance = this.selectionAdvancedByRemoval;
    this.selectionAdvancedByRemoval = null;
    return advance;
  }

  /** Puts keyboard focus on the dashboard itself, where its keymap is live. */
  private focusDashboardContainer(): void {
    this.containerEl.focus({ preventScroll: true });
  }

  public actionFocusDashboard(): void {
    this.app.workspace.setActiveLeaf(this.leaf, { focus: true });
    this.getSidebarKeyboardController()?.blurSidebarFocus();
    window.requestAnimationFrame(() => {
      this.containerEl.focus({ preventScroll: true });
    });
  }

  public actionSidebarToggleFocusedFolder(): void {
    this.getSidebarKeyboardController()?.toggleFocusedFolderCollapse();
  }

  public actionSidebarDeleteFocused(): void {
    this.getSidebarKeyboardController()?.deleteFocusedItem();
  }

  public actionSidebarRenameFocused(): void {
    this.getSidebarKeyboardController()?.renameFocusedItem();
  }

  /**
   * Action: Navigate to next article.
   * @internal
   */
  public actionNavigateNext(options?: { open?: boolean }): void {
    this.getSidebarKeyboardController()?.blurSidebarFocus();
    const allFilteredArticles = this.getFilteredArticles();
    const pageSize = this.getCurrentPageSize();
    const totalArticles = allFilteredArticles.length;
    if (totalArticles === 0) return;

    const currentPage = this.getCurrentPage();
    const pagination = computePagination({
      totalItems: totalArticles,
      pageSize,
      requestedPage: currentPage,
    });
    const articlesForPage = allFilteredArticles.slice(
      pagination.startIdx,
      pagination.endIdx,
    );

    if (articlesForPage.length === 0) return;

    let nextIndex = 0;
    if (this.selectedArticle) {
      const currentIndex = articlesForPage.findIndex(
        (a) => a.guid === this.selectedArticle?.guid,
      );
      if (currentIndex !== -1) {
        if (currentIndex < articlesForPage.length - 1) {
          nextIndex = currentIndex + 1;
        } else {
          // Last item on current page, go to next page if available
          if (currentPage < pagination.totalPages) {
            this.selectOnPageAfterRender(
              currentPage + 1,
              (pageArticles) => pageArticles[0],
              { open: options?.open },
            );
            return;
          } else {
            // Already on last page, stay on last item
            return;
          }
        }
      }
    }

    const nextArticle = articlesForPage[nextIndex];
    if (nextArticle) {
      void this.selectArticle(nextArticle, { open: options?.open });
    }
  }

  /**
   * Action: Navigate to previous article.
   * @internal
   */
  public actionNavigatePrevious(options?: { open?: boolean }): void {
    this.getSidebarKeyboardController()?.blurSidebarFocus();
    const allFilteredArticles = this.getFilteredArticles();
    const pageSize = this.getCurrentPageSize();
    const totalArticles = allFilteredArticles.length;
    if (totalArticles === 0) return;

    const currentPage = this.getCurrentPage();
    const pagination = computePagination({
      totalItems: totalArticles,
      pageSize,
      requestedPage: currentPage,
    });
    const articlesForPage = allFilteredArticles.slice(
      pagination.startIdx,
      pagination.endIdx,
    );

    if (articlesForPage.length === 0) return;

    let prevIndex = articlesForPage.length - 1;
    if (this.selectedArticle) {
      const currentIndex = articlesForPage.findIndex(
        (a) => a.guid === this.selectedArticle?.guid,
      );
      if (currentIndex !== -1) {
        if (currentIndex > 0) {
          prevIndex = currentIndex - 1;
        } else {
          // First item on current page, go to previous page if available
          if (currentPage > 1) {
            this.selectOnPageAfterRender(
              currentPage - 1,
              (pageArticles) => pageArticles[pageArticles.length - 1],
              { open: options?.open },
            );
            return;
          } else {
            // Already on first page, stay on first item
            return;
          }
        }
      }
    }

    const prevArticle = articlesForPage[prevIndex];
    if (prevArticle) {
      void this.selectArticle(prevArticle, { open: options?.open });
    }
  }

  /**
   * Action: Put the article list back at the start of the current scope and
   * select its first article without opening it. Returns false for an empty
   * scope, so the key stays unhandled instead of swallowing a no-op.
   * @internal
   */
  public actionSelectFirst(): boolean {
    const allFilteredArticles = this.getFilteredArticles();
    // Landing on page 1 is part of the action, so the article to select is
    // page 1's first visible one, decided before the page moves. A search
    // hides rows client side without changing the scope, so "the first
    // article" means the first one the user can see (#1465).
    const firstArticle = this.firstArticleInSearchScope(
      allFilteredArticles.slice(0, this.getCurrentPageSize()),
    );
    if (!firstArticle) return false;
    this.getSidebarKeyboardController()?.blurSidebarFocus();

    if (this.getCurrentPage() === 1) {
      void this.selectArticle(firstArticle);
      return true;
    }

    this.selectOnPageAfterRender(1, () => firstArticle);
    return true;
  }

  /** The first of the given rows that the article search leaves visible. */
  private firstArticleInSearchScope(
    articles: FeedItem[],
  ): FeedItem | undefined {
    const query = this.appliedArticleSearchQuery;
    if (!isArticleSearchActive(query)) return articles[0];
    return articles.find((article) =>
      this.articleMatchesAppliedSearch(article),
    );
  }

  /**
   * Action: Navigate arrow keys in the article list. Card view moves across
   * the grid; list and feed views stack one article per row, so Up and Down
   * step the selection like `k` and `j` (without opening) and Left and Right
   * do nothing. Returns false when the key was not used, so the caller can
   * leave it uncancelled.
   * @internal
   */
  public actionNavigateCard(
    direction: "left" | "right" | "up" | "down",
  ): boolean {
    this.getSidebarKeyboardController()?.blurSidebarFocus();
    const isCard = this.settings.viewStyle === "card";
    if (!isCard && (direction === "left" || direction === "right")) {
      return false;
    }

    const allFilteredArticles = this.getFilteredArticles();
    const pageSize = this.getCurrentPageSize();
    const totalArticles = allFilteredArticles.length;
    if (totalArticles === 0) return true;

    const currentPage = this.getCurrentPage();
    const pagination = computePagination({
      totalItems: totalArticles,
      pageSize,
      requestedPage: currentPage,
    });
    const articlesForPage = allFilteredArticles.slice(
      pagination.startIdx,
      pagination.endIdx,
    );

    if (articlesForPage.length === 0) return true;

    if (!this.selectedArticle) {
      const firstArticle = articlesForPage[0];
      if (firstArticle) {
        void this.selectArticle(firstArticle);
      }
      return true;
    }

    if (!isCard) {
      if (direction === "up") {
        this.actionNavigatePrevious();
      } else {
        this.actionNavigateNext();
      }
      return true;
    }

    const targetGuid = this.articleList?.getCardNavigationTargetGuid(
      this.selectedArticle.guid,
      direction,
    );
    if (!targetGuid) {
      return true;
    }

    const targetArticle = articlesForPage.find(
      (article) => article.guid === targetGuid,
    );
    if (!targetArticle) {
      return true;
    }

    void this.selectArticle(targetArticle);
    return true;
  }

  /**
   * Action: Open/Close (select and display) the currently selected article.
   * @internal
   */
  public actionToggleArticleOpen(): void {
    this.getSidebarKeyboardController()?.blurSidebarFocus();
    if (this.selectedArticle) {
      void this.selectArticle(this.selectedArticle, { open: true });
    }
  }

  /**
   * Action: Close the Reader if one is open; does nothing otherwise, so it
   * never changes the selection.
   * @internal
   */
  public actionCloseReader(): void {
    const readerLeaf =
      this.app.workspace.getLeavesOfType(RSS_READER_VIEW_TYPE)[0];
    if (!readerLeaf) return;

    // The Reader's own close action also returns focus to the dashboard. A
    // leaf whose view has not loaded yet has no such action, so detach it.
    if (readerLeaf.view instanceof ReaderView) {
      readerLeaf.view.actionToggleArticleOpen();
      return;
    }
    readerLeaf.detach();
  }

  /**
   * Action: Toggle read/unread status of selected article.
   * @internal
   */
  public async actionToggleReadStatus(): Promise<void> {
    if (this.selectedArticle) {
      this.selectedArticle.read = !this.selectedArticle.read;
      await this.handleArticleUpdate(
        this.selectedArticle,
        { read: this.selectedArticle.read },
        false,
      );
    }
  }

  /**
   * Action: Mark article read (never unread) and advance to next article.
   * @internal
   */
  public async actionMarkReadAndNext(): Promise<void> {
    this.selectionAdvancedByRemoval = null;
    if (this.selectedArticle && !this.selectedArticle.read) {
      await this.actionToggleReadStatus();
    }
    // A filter that dropped the card already moved the selection; open that
    // neighbour rather than advancing past it (#1468).
    const advanced = this.takeSelectionAdvance();
    if (advanced) {
      if (advanced.next) {
        await this.selectArticle(advanced.next, { open: true });
      }
      return;
    }
    this.actionNavigateNext({ open: true });
  }

  /**
   * Action: Delete the selected article, or the marked ones in selection mode.
   * @internal
   */
  public actionDeleteArticle(): void {
    if (this.articleSelectionMode) this.deleteSelectedArticles();
    else if (this.selectedArticle) this.deleteArticle(this.selectedArticle);
  }

  /**
   * Deletes an article, and goes on to the one after it when it was selected.
   * A Reader that showed it opens that one, or closes when none is left.
   */
  public deleteArticle(article: FeedItem): void {
    const next = this.findNextAfterDelete(article);
    deleteWithUndo(this.plugin, [article], () => {
      const isSelected = this.isSelectedArticle(article);
      const isInline =
        this.inlineArticle !== null && isSameItem(this.inlineArticle, article);
      const reader = this.app.workspace
        .getLeavesOfType(RSS_READER_VIEW_TYPE)
        .map(({ view }) => view)
        .find((view) => view instanceof ReaderView && view.isShowing(article));
      if (this.lastOpenedArticle?.article.guid === article.guid) {
        this.lastOpenedArticle = null;
      }
      if (next && (isInline || reader)) {
        void this.selectArticle(next, { open: true });
        return;
      }
      if (isSelected) this.moveSelectionTo(next);
      if (isInline) this.closeInlineArticle();
      else if (reader) this.actionCloseReader();
    });
  }

  private deleteSelectedArticles(): void {
    const articles = this.findSelectedArticles();
    deleteWithUndo(this.plugin, articles, () => {
      this.clearArticleSelection();
      this.leaveDeletedArticles();
    });
  }

  /** Lets go of the open and the selected article when a bulk delete took it. */
  /** The rows know the neighbour; a list behind an open article has none. */
  private findNextAfterDelete(article: FeedItem): FeedItem | null {
    const neighbour = this.inlineArticle
      ? null
      : this.articleList?.getRenderedNeighbour(article.guid, article.feedUrl);
    if (neighbour) return neighbour;
    const listed = this.getFilteredArticles();
    const index = listed.findIndex((item) => isSameItem(item, article));
    if (index === -1) return null;
    return listed[index + 1] ?? listed[index - 1] ?? null;
  }

  public hideDeletedArticles(articles: readonly FeedItem[]): void {
    if (this.inlineArticle || !this.articleList) return;
    for (const { guid, feedUrl } of articles) {
      if (this.articleList.hasArticle(guid, feedUrl))
        this.articleList.removeArticleInPlace(guid, feedUrl, { atOnce: true });
    }
  }

  /** With thousands of articles a full redraw takes long, so one row avoids it. */
  public finishDelete(articles: readonly FeedItem[]): void {
    this.plugin.playbackQueue?.notify();
    // The select bar and the checkboxes only leave with a full redraw.
    const wasSelecting =
      this.containerEl.querySelector(".rss-dashboard-selection-bar") !== null;
    if (
      articles.length > 1 ||
      wasSelecting ||
      !this.fillPageAfterDelete(articles)
    ) {
      this.refresh();
    }
  }

  /** Moves the next page's first article up. False when only a redraw can. */
  private fillPageAfterDelete(articles: readonly FeedItem[]): boolean {
    const list = this.articleList;
    if (this.inlineArticle || this.articleSelectionMode || !list) return false;
    const filtered = this.getFilteredArticles();
    const { pagination, articlesForPage } =
      this.getCurrentPageResults(filtered);
    if (
      articlesForPage.length === 0 ||
      pagination.currentPage !== this.getCurrentPage() ||
      pagination.totalPages !== list.getTotalPages()
    ) {
      return false;
    }
    for (const item of articlesForPage) {
      if (list.hasArticle(item.guid, item.feedUrl)) continue;
      if (!list.insertArticleInPlace(item, this.settings.articleSort))
        return false;
    }
    // The starred and tag rows show counts, which only a full redraw updates.
    if (articles.some(({ starred, tags }) => starred || tags?.length)) {
      this.refreshSidebarOnly();
    } else {
      this.refreshSidebarStatusOnly(
        new Set(articles.map(({ feedUrl }) => feedUrl)),
      );
    }
    this.refreshFilterStatusBarOnly(filtered);
    return true;
  }

  public revealRestoredArticles(articles: readonly FeedItem[]): void {
    // After the redraw put the old scroll position back, which it does in a
    // frame too. That position hides articles restored above it.
    window.requestAnimationFrame(() =>
      this.articleList?.scrollToFirstOf(articles),
    );
  }

  private leaveDeletedArticles(): void {
    const isGone = (article: FeedItem | null): boolean =>
      article !== null && !this.findBackingArticleForDisplayItem(article);
    if (isGone(this.selectedArticle)) this.moveSelectionTo(null);
    if (isGone(this.lastOpenedArticle?.article ?? null)) {
      this.lastOpenedArticle = null;
    }
    if (isGone(this.inlineArticle)) this.closeInlineArticle();
  }

  /**
   * Action: Toggle star status of selected article.
   * @internal
   */
  public async actionToggleStarStatus(): Promise<void> {
    if (this.selectedArticle) {
      this.selectedArticle.starred = !this.selectedArticle.starred;
      await this.handleArticleUpdate(
        this.selectedArticle,
        { starred: this.selectedArticle.starred },
        false,
      );
    }
  }

  /**
   * Action: Toggle tags dropdown menu.
   * @internal
   */
  public actionToggleTagsMenu(): void {
    if (this.selectedArticle) {
      const articleEl = this.containerEl.querySelector(
        `#article-${CSS.escape(this.selectedArticle.guid)}`,
      );
      if (articleEl) {
        const tagsToggle = articleEl.querySelector<HTMLElement>(
          ".rss-dashboard-tags-toggle",
        );
        if (tagsToggle) {
          tagsToggle.click();
        }
      }
    }
  }

  /**
   * Action: Save selected article.
   * @internal
   */
  public async actionSaveSelectedArticle(): Promise<void> {
    if (this.selectedArticle) {
      if (this.selectedArticle.saved) {
        await this.handleOpenSavedArticle(this.selectedArticle);
      } else {
        await this.handleArticleSave(this.selectedArticle);
      }
    }
  }

  /**
   * Action: Run the selected article's cover-image action from the `Shift+C`
   * keymap binding (#1466).
   *
   * Resolves the role at the moment of the press through the same gate as the
   * visible control and the context menu, so a fetch and the restore that
   * follows it alternate. Returns false when the surface offers no action, so
   * the key is left unhandled with no notice or request.
   * @internal
   */
  public actionRunCoverImageAction(): boolean {
    if (!this.selectedArticle || !this.articleList) return false;
    return this.articleList.runSelectedCoverImageAction(this.selectedArticle);
  }

  /**
   * Action: Mark all filtered articles as read. The Notice names the view,
   * using the same title the article header shows.
   * @internal
   */
  public actionMarkAllAsRead(): void {
    if (this.plugin.isStorageWriteBlocked ?? this.plugin.isReadOnlyStorage)
      return;
    const { count, changes } = this.updateFilteredArticleReadStatus(true);

    if (count > 0) {
      void this.plugin.queueArticleStateSave(changes);
      if (this.inlineArticle) {
        this.sidebar?.render();
        this.syncInlineReaderState({ read: true });
      } else {
        this.scheduleRender();
      }
      new Notice(
        `Marked ${count} items as read in ${this.getArticlesTitleInfo().title}`,
      );
    } else {
      new Notice("No unread items in current view");
    }
  }

  /**
   * Action: Mark all filtered articles as unread.
   * @internal
   */
  public actionMarkAllAsUnread(): void {
    if (this.plugin.isStorageWriteBlocked ?? this.plugin.isReadOnlyStorage)
      return;
    const { count, changes } = this.updateFilteredArticleReadStatus(false);

    if (count > 0) {
      void this.plugin.queueArticleStateSave(changes);
      if (this.inlineArticle) {
        this.sidebar?.render();
        this.syncInlineReaderState({ read: false });
      } else {
        this.scheduleRender();
      }
      new Notice(
        `Marked ${count} items as unread in ${this.getArticlesTitleInfo().title}`,
      );
    } else {
      new Notice("No read items in current view");
    }
  }

  private updateFilteredArticleReadStatus(read: boolean): {
    count: number;
    changes: ArticleStateChange[];
  } {
    let count = 0;
    const changes: ArticleStateChange[] = [];

    this.getFilteredArticles().forEach((article) => {
      const backingArticle = this.findBackingArticleForDisplayItem(article);
      if (backingArticle && backingArticle.read !== read) {
        backingArticle.read = read;
        article.read = read;
        if (
          this.inlineArticle?.guid === backingArticle.guid &&
          this.inlineArticle.feedUrl === backingArticle.feedUrl
        ) {
          this.inlineArticle.read = read;
        }
        count++;
        const feed = this.findFeedForBackingArticle(article, backingArticle);
        if (feed) {
          changes.push({
            feedUrl: feed.url,
            guid: backingArticle.guid,
            changes: { read },
          });
        }
      }
    });

    return { count, changes };
  }

  /** The feed that owns a display item's backing article, for its identity. */
  private findFeedForBackingArticle(
    displayArticle: FeedItem,
    backingArticle: FeedItem,
  ): Feed | null {
    if (this.currentFeed?.items.includes(backingArticle)) {
      return this.currentFeed;
    }
    const byUrl = this.settings.feeds.find(
      (feed) => feed.url === displayArticle.feedUrl,
    );
    if (byUrl?.items.includes(backingArticle)) return byUrl;
    if (byUrl?.items.some((item) => item.guid === backingArticle.guid)) {
      return byUrl;
    }
    return (
      this.settings.feeds.find((feed) => feed.items.includes(backingArticle)) ??
      null
    );
  }

  /**
   * Action: Set status filters on the dashboard.
   * @internal
   */
  public actionSetStatusFilter(status: "all" | "unread" | "read"): void {
    const statusFilters = new Set<string>();
    if (status === "unread") {
      statusFilters.add("unread");
    } else if (status === "read") {
      statusFilters.add("read");
    }

    this.handleFilterChange({
      type: "batch",
      value: null,
      batch: {
        statusFilters,
        tagFilters: new Set<string>(),
      },
    });
  }

  /**
   * Action: Show the Starred view, the same view the sidebar Starred entry opens.
   * @internal
   */
  public actionShowStarred(): void {
    this.handleFolderClick("starred");
  }

  /**
   * Action: Clear the status and tag filters and the sidebar tag selection.
   * @internal
   */
  public actionClearFilters(): void {
    this.actionSetStatusFilter("all");
    if (this.selectedTags.length > 0) {
      this.handleClearTags();
    }
  }

  /**
   * Action: Focus and select the article search input, opening the header
   * menu that holds it when the desktop controls are not displayed.
   * @internal
   */
  public actionFocusSearch(): void {
    if (this.isQueueOpen() && !this.inlineArticle) {
      this.queueView?.focusSearch();
      return;
    }
    if (this.isDiscoverOpen() && !this.inlineArticle) {
      this.discoverPage?.focusSearch();
      return;
    }
    const focused = this.articleList?.focusSearch() ?? Promise.resolve(false);
    void focused.then((ok) => {
      if (!ok) new Notice("The article search box is not visible.");
    });
  }

  /**
   * Action: Collapse or expand every sidebar folder.
   * @internal
   */
  public actionSetAllFoldersCollapsed(collapse: boolean): void {
    this.sidebar?.setAllFoldersCollapsed(collapse);
  }

  /**
   * Action: Change dashboard view style/layout.
   * @internal
   */
  public actionSetViewStyle(style: "list" | "card" | "feed"): void {
    this.handleToggleViewStyle(style);
  }

  /**
   * Action: Open keyboard shortcuts help modal.
   * @internal
   */
  public actionOpenShortcutHelp(): void {
    new ShortcutHelpModal(this.app, this.settings).open();
  }

  /**
   * Action: Toggle Video Focus mode from the `Shift+F` keymap binding.
   * @internal
   */
  public actionToggleVideoFocusMode(): void {
    void this.plugin.toggleVideoFocusMode();
  }

  // --- Render pipeline ---
  onOpen(): Promise<void> {
    const container = this.containerEl.children[1];
    if (!this.plugin.areArticlesLoading || !container) return this.openLoaded();

    container.addClass("rss-dashboard-container");
    this.cancelWaitForArticles = openAfterArticleLoad(
      this.plugin,
      container as HTMLElement,
      () => {
        this.cancelWaitForArticles = null;
        // The load may have replaced the settings this view was made with.
        this.settings = this.plugin.settings;
        this.collapsedFolders = this.settings.collapsedFolders || [];
        void this.openLoaded();
      },
    );
    return Promise.resolve();
  }

  /** True while the tab shows only the loading message of the startup. */
  public get waitsForArticles(): boolean {
    return this.cancelWaitForArticles !== null;
  }

  private openLoaded(): Promise<void> {
    this.listenForHotkeysInHostDocument();
    this.createArticleRenderer();
    this.syncInlineSwipeOriginTracking();

    this.swipeNavigator = new SwipeNavigator(this.containerEl, {
      isEnabled: () => areSwipePanelsEnabled(this.settings),
      onSwipe: (direction) => this.handleSwipe(direction),
    });
    this.swipeNavigator.sync();
    this.registerInterval(
      window.setInterval(() => this.updateStatusBarAge(), 60_000),
    );

    this.registerEvent(
      (
        this.app.workspace as unknown as {
          on: (
            name: string,
            callback: (payload: FiltersUpdatedEventPayload) => void,
          ) => unknown;
        }
      ).on(
        "rss-dashboard:filters-updated",
        (_payload: FiltersUpdatedEventPayload) => {
          this.syncCurrentFeedReference();
          this.syncDashboardMultiFiltersFromSettings();
          this.render();
        },
      ) as never,
    );

    this.registerTagsMutatedListener();

    this.bindViewportResizeListener();
    // Obsidian moves a leaf between the main window and popouts without
    // reopening its view; follow the view to whichever window now shows it.
    this.registerEvent(
      this.app.workspace.on("layout-change", () => {
        this.bindViewportResizeListener();
      }),
    );

    // Make the view container focusable so keyboard events are routed through
    // Obsidian's scope system when this view is active.
    this.containerEl.tabIndex = -1;
    this.registerDomEvent(this.containerEl, "click", (evt) => {
      // Only grab focus back to the container if the click was not on an
      // interactive element (input, button, select, textarea, link, etc.).
      const target = evt.target as HTMLElement;
      if (!target.closest(".rss-dashboard-sidebar")) {
        this.getSidebarKeyboardController()?.blurSidebarFocus();
      }
      const interactive = target.closest(
        'input, button, select, textarea, a, [tabindex]:not([tabindex="-1"])',
      );
      // The sidebar row holding the Tab stop (tabindex="0") is not a control
      // here: a click on it still hands focus to the view, as for any other row.
      if (!interactive || interactive.matches(SIDEBAR_ROW_SELECTOR)) {
        this.containerEl.focus({ preventScroll: true });
      }
    });
    this.registerDomEvent(this.containerEl, "copy", (event) => {
      const readerRoot = this.containerEl.querySelector<HTMLElement>(
        ".rss-reader-content.inline-reader-content",
      );
      if (!readerRoot) return;

      const result = handleReaderMathCopy(event, readerRoot);
      if (result === "failed") {
        new Notice(
          "Could not copy formula source; copied rendered selection instead.",
        );
      }
    });
    this.register(
      trackReaderMathSelection(this.containerEl, () =>
        this.containerEl.querySelector<HTMLElement>(
          ".rss-reader-content.inline-reader-content",
        ),
      ),
    );
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", (leaf) => {
        if (
          leaf === this.leaf &&
          !this.articleList?.tagsMenuHoldsFocus() &&
          !tagsPortalHoldsFocus(
            this.inlineTagsDropdownPortal,
            this.inlineTagsDropdownAnchor,
          ) &&
          !this.containerEl.contains(
            this.containerEl.ownerDocument.activeElement,
          )
        ) {
          this.containerEl.focus({ preventScroll: true });
        }
      }),
    );

    this.mountRefreshAnnouncer();

    const container = this.containerEl.children[1];
    if (!container) {
      return Promise.resolve();
    }
    container.addClass("rss-dashboard-container");
    let dashboardContainer = container.querySelector(
      ".rss-dashboard-layout",
    ) as HTMLElement;
    if (!dashboardContainer) {
      dashboardContainer = container.createDiv({
        cls: "rss-dashboard-layout",
      });
    }

    if (!this.sidebarContainer) {
      this.sidebarContainer = dashboardContainer.createDiv({
        cls: "rss-dashboard-sidebar-container",
      });
    } else if (this.sidebarContainer.parentElement !== dashboardContainer) {
      dashboardContainer.appendChild(this.sidebarContainer);
    }

    this.setUpQueue();
    this.setUpDiscover();
    this.ensureSidebar(this.sidebarContainer);

    // Keep a stable reference to the dashboard root for later renders.
    this.dashboardContainer = dashboardContainer;

    this.render();
    markViewReady(this.containerEl);

    return Promise.resolve();
  }

  private createArticleRenderer(): void {
    this.articleRenderer = new ArticleRenderer({
      app: this.app,
      component: this,
      settings: this.settings,
      getSettings: () => this.plugin.settings,
      onArticleSave: (item) => {
        item.saved = true;
        void this.render();
      },
      onArticleUpdate: (item, updates, shouldRerender) => {
        void this.updateArticleStatus(item, updates, shouldRerender);
      },
      onOpenSavedArticle: (file) => {
        void this.app.workspace.getLeaf().openFile(file);
      },
      onPlaybackProgress: (item, position, duration, flush) => {
        this.plugin.updatePlaybackProgress(
          item.feedUrl,
          item.guid,
          position,
          duration,
          flush,
          item,
        );
      },
      onPersistSettings: () => this.plugin.saveSettings(),
      podcastDownloadService: this.plugin.podcastDownloadService,
      playbackQueue: this.plugin.playbackQueue,
      openQueue: () => this.openQueue(),
      showPlayerItemMenu: (...args) => this.showPlayerItemMenu(...args),
      showPlayer: () => void showLeaf(this.app, this.leaf),
      onOpenItem: (item) => {
        this.inlineArticle = item;
        void this.render();
      },
      getNavigation: (item) => this.getArticleNavigation(item),
    });
  }

  /**
   * The article menu for an item in a player's list, such as another episode.
   * It has no cover action, because those lists follow their own cover rules.
   */
  public showPlayerItemMenu(
    ...[event, item, itemEl, open]: Parameters<ShowPlayerItemMenu>
  ): void {
    const callbacks = this.buildArticleListCallbacks();
    showArticleContextMenu(event, item, {
      callbacks: {
        ...callbacks,
        onArticleClick: open,
        addQueueItems: (menu, article) => {
          callbacks.addQueueItems?.(menu, article);
          const downloads = this.plugin.podcastDownloadService;
          if (downloads) addPodcastAudioMenuItem(menu, downloads, article);
        },
        onEditTags: callbacks.isReadOnlyStorage?.()
          ? undefined
          : (target) => {
              this.closeInlineTagsDropdown();
              this.openTagsDropdown(
                target,
                itemEl,
                itemEl.closest<HTMLElement>(".workspace-leaf-content") ??
                  this.containerEl,
              );
            },
      },
      settings: { articleSaving: this.settings.articleSaving },
    });
  }

  private setUpQueue(): void {
    const queue = this.plugin.playbackQueue;
    if (!queue) return;
    this.queueView = new QueueView({
      app: this.app,
      queue,
      getSettings: () => this.settings,
      play: (item) => void this.playFromQueue(queue, item),
      toggleSidebar: () => this.handleToggleSidebar(),
      openIn: (place) => void openQueueTab(this.app, place),
      openSettings: () => void this.plugin.openSettingsToTab("Media"),
      turnOnStatistics: async () => {
        this.settings.media.countPlayingTime = true;
        await this.plugin.saveSettings();
      },
      downloads: this.plugin.podcastDownloadService,
      isMobile: Platform.isMobile,
    });
    this.register(() => this.queueView?.destroy());
    this.register(
      queue.subscribe(() => {
        this.sidebar?.refreshQueueRow();
        this.mobileSidebarModal?.refreshQueueRow();
      }),
    );
    this.registerInterval(
      window.setInterval(() => {
        this.sidebar?.updateQueueRowTime();
        this.mobileSidebarModal?.updateQueueRowTime();
      }, QUEUE_ROW_UPDATE_MS),
    );
  }

  private setUpDiscover(): void {
    const { plugin } = this;
    this.discoverPage = new DiscoverPage({
      app: this.app,
      get settings() {
        return plugin.settings;
      },
      get isMultiFeedRefreshActive() {
        return plugin.isMultiFeedRefreshActive;
      },
      saveSettings: () => plugin.saveSettings(),
      addFeed: async (title, url, folder) => {
        await plugin.ensureFolderExists(folder);
        return plugin.addFeed(
          title,
          url,
          folder,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          { showNotice: false, globalOperation: true },
        );
      },
      addFeeds: (feeds, options) =>
        plugin.ingestFeedsForBackgroundImport(feeds, options),
      moveFeed: (feed, folder) => this.moveFeedToFolder(feed, folder),
      pickFolder: (anchorEl, defaultFolder, onSelect) =>
        void new FolderSelectorPopup(plugin, {
          anchorEl,
          defaultFolder,
          onSelect,
        }),
      toggleSidebar: () => this.handleToggleSidebar(),
      openFeed: (feed) => this.handleFeedClick(feed),
      removeFeed: (feed) => this.sidebar.confirmDeleteFeed(feed),
    });
    this.register(() => this.discoverPage?.destroy());
  }

  private async moveFeedToFolder(feed: Feed, folder: string): Promise<void> {
    await this.plugin.ensureFolderExists(folder, {
      saveSettings: false,
      refreshView: false,
    });
    const live = findLiveFeed(this.plugin.settings.feeds, feed);
    if (!live) return;
    live.folder = folder;
    await this.plugin.saveSettings();
    this.render();
  }

  public openDiscover(): void {
    this.handleFolderClick(DISCOVER_SCOPE);
  }

  private isDiscoverOpen(): boolean {
    return this.currentFolder === DISCOVER_SCOPE;
  }

  public openQueue(): void {
    this.handleFolderClick(QUEUE_SCOPE);
  }

  /** A choice of tags or feeds shows articles, so it leaves these pages. */
  private leaveQueueAndDiscover(): void {
    if (this.isQueueOpen() || this.isDiscoverOpen()) this.currentFolder = null;
  }

  private isQueueOpen(): boolean {
    return this.currentFolder === QUEUE_SCOPE;
  }

  /** Plays in the Reader that has a player, else where articles open. */
  public async playFromQueue(
    queue: PlaybackQueueService,
    item: FeedItem,
  ): Promise<void> {
    if (await playInOpenReader(this.app, queue, item)) return;
    await this.openSelectedArticle(item);
  }

  private registerTagsMutatedListener(): void {
    this.registerEvent(
      (
        this.app.workspace as unknown as {
          on: (name: string, callback: () => void) => unknown;
        }
      ).on("rss-dashboard:tags-mutated", () => {
        const availableTagNames = new Set(
          this.settings.availableTags.map((t) => t.name),
        );

        let changed = false;

        // 1. Sidebar selected tags
        const filteredSelectedTags = this.selectedTags.filter(
          (tag) => tag === STARRED_FILTER || availableTagNames.has(tag),
        );
        if (filteredSelectedTags.length !== this.selectedTags.length) {
          this.selectedTags = filteredSelectedTags;
          changed = true;
        }

        // 2. Header multi-filter tags
        for (const tag of Array.from(this.activeTagFilters)) {
          if (!availableTagNames.has(tag)) {
            this.activeTagFilters.delete(tag);
            changed = true;
          }
        }

        if (changed) {
          void this.render();
        } else if (this.sidebar) {
          this.sidebar.render();
        }
      }) as never,
    );
  }

  private ensureSidebar(sidebarContainer: HTMLElement): void {
    if (!this.sidebar) {
      this.sidebar = new Sidebar(
        this.app,
        sidebarContainer,
        this.plugin,
        this.settings,
        {
          currentFolder: this.currentFolder,
          currentFeed: this.currentFeed,
          selectedTags: this.selectedTags,
          tagsCollapsed: this.tagsCollapsed,
          collapsedFolders: this.collapsedFolders,
          selectedFolders: this.selectedFolders,
          selectedFeeds: this.selectedFeeds,
        },
        {
          onFolderClick: this.handleFolderClick.bind(this),
          onRangeSelect: this.handleSidebarRangeSelect?.bind(this),
          onFolderMultiSelect: this.handleFolderMultiSelect?.bind(this),
          onSelectionCleared: this.handleSelectionCleared.bind(this),
          onFeedClick: this.handleFeedClick.bind(this),
          onActivateDiscover: () => this.openDiscover(),
          onTagToggle: this.handleTagToggle.bind(this),
          getTagRowCounts: () => this.getTagRowCounts(),
          onClearTags: this.handleClearTags.bind(this),
          onTagFilterModeChange: this.handleTagFilterModeChange.bind(this),
          onToggleTagsCollapse: this.handleToggleTagsCollapse.bind(this),
          onToggleFolderCollapse: this.handleToggleFolderCollapse.bind(this),
          onBatchToggleFolders: this.handleBatchToggleFolders.bind(this),
          onAddFolder: this.handleAddFolder.bind(this),
          onAddSubfolder: this.handleAddSubfolder.bind(this),
          onAddFeed: this.handleAddFeed.bind(this),
          onEditFeed: this.handleEditFeed.bind(this),
          onDeleteFeed: this.handleDeleteFeed.bind(this),
          onDeleteFolder: this.handleDeleteFolder.bind(this),
          onDeleteRead: this.getDeleteReadCallback(),
          onRefreshFeeds: this.handleRefreshFeeds.bind(this),
          onRetryFailedFeeds: this.handleRetryFailedFeeds.bind(this),
          onRetryImport: this.handleRetryImport.bind(this),
          onUpdateFeed: this.handleUpdateFeed.bind(this),
          onImportOpml: this.handleImportOpml.bind(this),
          onExportOpml: this.handleExportOpml.bind(this),
          onToggleSidebar: this.handleToggleSidebar.bind(this),
          onManageFeeds: () => {
            const modal = new FeedManagerModal(this.app, this.plugin);
            modal.open();
          },
          onSearchOptionsToggled: () => this.articleList?.syncSearchOptions(),
        },
      );
    }
  }

  private syncInlineSwipeOriginTracking(): void {
    if (
      this.inlineSwipeOriginTrackingBound ||
      !Platform.isMobile ||
      !this.settings.display.swipeBetweenPanels
    ) {
      return;
    }

    this.registerDomEvent(this.containerEl, "touchstart", (event) => {
      const target = event.target as HTMLElement | null;
      this.swipeStartedInsideInlineReader = Boolean(
        this.inlineArticle && target?.closest?.(".rss-inline-reader-pane"),
      );
    });
    this.registerDomEvent(this.containerEl, "touchend", () => {
      this.swipeStartedInsideInlineReader = false;
    });
    this.registerDomEvent(this.containerEl, "touchcancel", () => {
      this.swipeStartedInsideInlineReader = false;
    });
    this.inlineSwipeOriginTrackingBound = true;
  }

  /**
   * One polite live region in this view's own root, written by refresh
   * announcements (WCAG 2.2 4.1.3). It sits outside the re-rendered content,
   * so a render never clears or recreates it.
   */
  private mountRefreshAnnouncer(): void {
    const region = createLiveRegion(
      this.containerEl,
      "rss-dashboard-refresh-announcer",
    );
    this.registerEvent(
      (
        this.app.workspace as unknown as {
          on: (name: string, callback: (message: string) => void) => unknown;
        }
      ).on(REFRESH_ANNOUNCEMENT_EVENT, (message: string) => {
        region.announce(message);
      }) as never,
    );
  }

  /**
   * One polite live region for the article search's result state, beside the
   * view's root and outside the re-rendered content, so every render writes
   * new text into the same node instead of replacing a status node that
   * carried its text from birth, which assistive technology does not announce
   * (#1931).
   */
  private ensureArticleSearchAnnouncer(): void {
    if (this.articleSearchStatus) return;
    const region = createLiveRegion(
      this.containerEl,
      "rss-dashboard-article-search-announcer",
    );
    // role=status takes its accessible name from aria-label only, so name the
    // region rather than leaving every "status" it reports anonymous (#1931).
    region.el.setAttribute("aria-label", "Article search results");
    this.articleSearchStatus = region;
    this.lastArticleSearchAnnouncement = "";
  }

  /**
   * Announces the search result state, and only when it changed: a polite
   * region says nothing about unchanged text, and renders that keep the same
   * search would otherwise rewrite it for nothing.
   */
  private announceArticleSearchResults(matchCount: number | undefined): void {
    const region = this.articleSearchStatus;
    if (!region) return;
    const message =
      matchCount === undefined
        ? ""
        : formatArticleSearchResult(
            this.appliedArticleSearchQuery,
            this.appliedArticleSearchScope,
            matchCount,
          );
    if (message === this.lastArticleSearchAnnouncement) return;
    this.lastArticleSearchAnnouncement = message;
    if (message.length === 0) {
      region.el.empty();
      return;
    }
    region.announce(message);
  }

  render(): void {
    if (this.isRenderInProgress) {
      this.hasPendingRender = true;
      return;
    }

    const openReader = this.keepsOpenArticle ? this.findOpenReader() : null;
    if (!openReader) {
      this.closeInlineTagsDropdown();
      this.closeInlineReaderFormatPortal(true);
      this.articleRenderer?.cancelPendingDisplay();
    }
    this.isRenderInProgress = true;
    this.renderGeneration += 1;
    // An open article hides the list, which then stays as it was.
    if (!this.inlineArticle && !this.keepsLateArticlesWaiting) {
      this.drawnArticles.capture(this.settings.feeds);
    }
    const findHadFocus = this.find.hasFocus;

    try {
      this.syncInlineSwipeOriginTracking();
      this.swipeNavigator?.sync();
      this.syncCurrentFeedReference();
      this.syncDashboardMultiFiltersFromSettings();
      if (!this.shouldUseMobileSidebarMode()) {
        this.closeMobileSidebarModal();
      }

      if (this.articleList) {
        this.articleList.destroy();
      }
      this.clearCardLayoutRefreshTimeout();

      if (isSidebarCollapsed(this.settings)) {
        this.containerEl.addClass("sidebar-collapsed");
      } else {
        this.containerEl.removeClass("sidebar-collapsed");
      }

      // Reapply persisted sidebar width before painting the list.
      this.applySidebarWidth();

      if (this.sidebar) {
        this.sidebar.clearFolderPathCache();
        this.sidebar["options"] = {
          currentFolder: this.currentFolder,
          currentFeed: this.currentFeed,
          selectedTags: this.selectedTags,
          tagsCollapsed: this.tagsCollapsed,
          collapsedFolders: this.collapsedFolders,
          selectedFolders: this.selectedFolders,
          selectedFeeds: this.selectedFeeds,
        };
        this.sidebar["settings"] = this.settings;
        this.sidebar.render();
      }

      if (openReader) {
        this.updateOpenReader(openReader);
        return;
      }

      const container = this.containerEl.children[1];
      if (!container) {
        return;
      }
      this.ensureArticleSearchAnnouncer();
      let dashboardContainer = container.querySelector(
        ".rss-dashboard-layout",
      ) as HTMLElement;
      if (!dashboardContainer) {
        dashboardContainer = container.createDiv({
          cls: "rss-dashboard-layout",
        });
      }
      let inlineToolbarFocus: string | null = null;
      let contentContainer = dashboardContainer.querySelector(
        ".rss-dashboard-content",
      ) as HTMLElement;
      if (!contentContainer) {
        contentContainer = dashboardContainer.createDiv({
          cls: "rss-dashboard-content",
        });
      } else {
        inlineToolbarFocus = this.captureInlineToolbarFocus(contentContainer);
        this.discoverPage?.rememberState();
        contentContainer.empty();
      }
      contentContainer.removeClass("rss-inline-reader-pane");
      this.renderStorageNotices(contentContainer);
      // The content area is the dashboard's one `main` landmark (#826).
      markMainLandmark(contentContainer);

      if (this.renderQueueOrDiscover(contentContainer)) return;

      const feedsByUrl = this.buildFeedUrlIndex();
      const { scopedArticles, articlesIgnoringAge, allFilteredArticles } =
        this.collectArticleResults(feedsByUrl);

      if (this.inlineArticle) {
        this.renderInlineArticle(contentContainer);
        this.restoreInlineToolbarFocus(contentContainer, inlineToolbarFocus);
        return;
      }

      this.renderArticleResults(
        contentContainer,
        allFilteredArticles,
        scopedArticles,
        articlesIgnoringAge,
      );
    } finally {
      this.find.redrawn(findHadFocus);
      this.autoScroll.redrawn();
      this.isRenderInProgress = false;

      if (this.hasPendingRender) {
        this.hasPendingRender = false;
        this.render();
      }
    }
  }

  private renderStorageNotices(container: HTMLElement): void {
    renderStagedStorageRecoveryStatus(container, this.plugin);
    renderPluginFolderDataMissingBanner(container, {
      isMissing: this.plugin.isPluginFolderDataMissing,
    });
    this.renderSettingsLoadFailedAlert(container);
    renderStorageReadOnlyBanner(container, {
      isReadOnly: this.plugin.isReadOnlyStorage,
      storageMode: this.plugin.settings.storageMode,
      onMigrate: () => this.plugin.openStorageMigrationModal(),
      onExport: () => void this.plugin.exportPortableDataBundle(),
    });
  }

  /** The header of the inline Reader on screen, if it shows the open article. */
  private findOpenReader(): HTMLElement | null {
    if (!this.inlineArticle || this.inlineArticle !== this.drawnInlineArticle) {
      return null;
    }
    return this.containerEl.querySelector<HTMLElement>(
      ".rss-inline-reader-pane > .inline-reader-header",
    );
  }

  /**
   * Brings the notices and buttons around the open article up to date. The
   * article itself stays: drawing it again would fetch its page again, go back
   * to the RSS version and lose the reading position (#2406).
   */
  private updateOpenReader(header: HTMLElement): void {
    const pane = header.parentElement;
    if (!pane || !this.inlineArticle) return;
    while (header.previousElementSibling) {
      header.previousElementSibling.remove();
    }
    const last = pane.lastElementChild;
    this.renderStorageNotices(pane);
    while (last?.nextElementSibling) header.before(last.nextElementSibling);

    const { read, starred, tags, saved } = this.inlineArticle;
    this.syncInlineReaderState({ read, starred, tags });
    this.applyInlineReaderSaveState(Boolean(saved));
    this.applyInlineReaderFormat();
  }

  /** Draws the page that is open in place of the articles, if there is one. */
  private renderQueueOrDiscover(contentContainer: HTMLElement): boolean {
    this.discoverPage?.hide();
    if (this.inlineArticle) return false;
    const page = this.isQueueOpen()
      ? this.queueView
      : this.isDiscoverOpen()
        ? this.discoverPage
        : null;
    if (!page) return false;
    contentContainer.removeClass("rss-dashboard-content-compact");
    page.render(contentContainer);
    return true;
  }

  private collectArticleResults(feedsByUrl = this.buildFeedUrlIndex()) {
    const scopedArticles = this.getUnfilteredArticles(feedsByUrl);
    const articlesIgnoringAge = scopedArticles.filter((item) =>
      this.matchesFilters(item, { ignoreAgeFilter: true }),
    );
    const allFilteredArticles = this.getFilteredArticles(feedsByUrl);
    // Must run after getFilteredArticles() so counts reflect the active view,
    // and before the status bar, which reads this.highlightMatchCounts.
    this.computeHighlightMatchCounts(allFilteredArticles);
    return { scopedArticles, articlesIgnoringAge, allFilteredArticles };
  }

  private renderArticleResults(
    contentContainer: HTMLElement,
    allFilteredArticles: FeedItem[],
    scopedArticles: FeedItem[],
    articlesIgnoringAge: FeedItem[],
  ): void {
    contentContainer.toggleClass(
      "rss-dashboard-content-compact",
      this.settings.viewStyle === "list" &&
        this.settings.display.listDensity === "compact",
    );
    this.renderToolbar(contentContainer);
    const totalArticles = allFilteredArticles.length;
    const { pageSize, pagination, articlesForPage } =
      this.getCurrentPageResults(allFilteredArticles);
    if (pagination.currentPage !== this.getCurrentPage()) {
      this.setCurrentPageState(pagination.currentPage);
    }
    const searchMatchCount = this.getArticleSearchMatchCount(
      allFilteredArticles,
      articlesForPage,
    );
    this.renderResultsSummary(contentContainer, searchMatchCount);

    const articlesContainer = contentContainer.createDiv({
      cls: "rss-dashboard-articles",
    });
    const titleInfo = this.getArticlesTitleInfo();
    this.articleList = new ArticleList(
      articlesContainer,
      this.settings,
      titleInfo.title,
      titleInfo.tooltip,
      articlesForPage,
      this.selectedArticle,
      this.buildArticleListCallbacks(allFilteredArticles),
      pagination.currentPage,
      pagination.totalPages,
      pageSize,
      totalArticles,
      new Set(this.activeStatusFilters),
      new Set(this.activeTagFilters),
      this.filterLogic,
      this.currentFeed?.url,
      this.currentFeed === null,
      this.app,
    );

    const emptyStateContext = this.buildEmptyStateContext(
      allFilteredArticles,
      scopedArticles,
      articlesIgnoringAge,
    );
    if (
      this.appliedArticleSearchScope === "all" &&
      isArticleSearchActive(this.appliedArticleSearchQuery)
    ) {
      emptyStateContext.searchQuery = this.appliedArticleSearchQuery.trim();
    }
    this.articleList.setEmptyStateContext(emptyStateContext);

    // The list is rebuilt on every render, so keep the search controls in sync.
    this.articleList.setSearchQuery(this.appliedArticleSearchQuery);
    this.articleList.setSearchMatchTitles?.(
      this.getArticleRegexSearchMatchTitles(allFilteredArticles),
    );
    this.articleList.setSearchFeedback?.(this.articleSearchFeedback);
    this.articleList.setSearchScope?.(this.appliedArticleSearchScope);
    this.articleList.setAppliedSearchMatchCase?.(
      this.appliedArticleSearchMatchCase,
    );
    this.articleList.setSearchDraft?.(
      this.articleSearchQuery,
      this.articleSearchScope,
      this.articleSearchMatchCase,
    );
    this.articleList.render();
    this.pinNotices(contentContainer, articlesContainer);
    this.renderDashboardStatusBar(articlesContainer, searchMatchCount);

    this.updateRefreshButtonText();
    this.setupSidebarResize();
  }

  /**
   * Moves everything above the list into the pinned block with the title. No
   * edge is then left between two pinned elements where iOS can show a line of
   * the scrolled articles (#1736, #2293).
   */
  private pinNotices(
    contentContainer: HTMLElement,
    articlesContainer: HTMLElement,
  ): void {
    const pinned = getPinnedTop(articlesContainer);
    if (!pinned) return;
    // The select bar stands in for the title bar.
    pinned.classList.toggle(
      "rss-dashboard-selecting-articles",
      this.articleSelectionMode,
    );
    let notices = pinned.querySelector<HTMLElement>(
      ":scope > .rss-dashboard-articles-notices",
    );
    if (!notices) {
      notices = createDiv({ cls: "rss-dashboard-articles-notices" });
      pinned.prepend(notices);
    }
    const children = Array.from(contentContainer.children);
    notices.append(
      ...children
        .slice(0, children.indexOf(articlesContainer))
        .filter((element) => element !== pinned),
    );
  }

  /** Renders the data warnings and the selection or undo bar above the list. */
  private renderResultsSummary(
    container: HTMLElement,
    searchMatchCount: number | undefined,
  ): void {
    this.renderDataAlerts(container);
    this.announceArticleSearchResults(searchMatchCount);
    if (this.articleSelectionMode) {
      this.renderArticleSelectionBar(container);
    } else if (this.pendingTagRemovalUndo) {
      this.renderArticleUndoBar(container);
    }
  }

  private buildEmptyStateContext(
    allFilteredArticles: FeedItem[],
    scopedArticles: FeedItem[],
    articlesIgnoringAge: FeedItem[],
  ): FilterContext {
    return buildArticleEmptyStateContext({
      visibleCount: allFilteredArticles.length,
      scopedCount: scopedArticles.length,
      availableBeforeAgeFilterCount: articlesIgnoringAge.length,
      viewFilterReasonLabel: this.getViewFilterReasonLabel(),
      articleFilter: this.settings.articleFilter,
      refreshDiagnostics: this.currentFeed?.lastRefreshDiagnostics,
    });
  }

  private getCurrentPageResults(allFilteredArticles: FeedItem[]) {
    const pageSize = this.getCurrentPageSize();
    const pagination = computePagination({
      totalItems: allFilteredArticles.length,
      pageSize,
      requestedPage: this.getCurrentPage(),
    });
    return {
      pageSize,
      pagination,
      articlesForPage: allFilteredArticles.slice(
        pagination.startIdx,
        pagination.endIdx,
      ),
    };
  }

  private buildArticleListCallbacks(
    listed: readonly FeedItem[] = [],
  ): ConstructorParameters<typeof ArticleList>[6] {
    return {
      onArticleClick: (article) => {
        void this.handleArticleClick(article);
      },
      onArticleControlActivate: (article, byMouse) => {
        void this.selectArticle(article);
        if (byMouse) this.focusDashboardContainer();
      },
      onFocusedRowRemoval: () => () => this.focusDashboardContainer(),
      onToggleViewStyle: this.handleToggleViewStyle.bind(this),
      onRefreshFeeds: this.handleRefreshFeeds.bind(this),
      onSearch: (query) => {
        this.updateArticleSearchQuery(query);
      },
      onSearchSubmit: () => {
        void this.submitArticleSearch();
      },
      onSearchScopeChange: (scope) => this.updateArticleSearchScope(scope),
      onSearchMatchCaseChange: (matchCase) => {
        this.articleSearchMatchCase = matchCase;
      },
      onOpenViewFilters: (opener) => {
        this.openViewingFiltersMenu(opener);
      },
      onOpenPerFeedSettings: () => {
        if (this.currentFeed) {
          this.showEditFeedModal(this.currentFeed, {
            expandSection: "per-feed",
            highlightSection: "per-feed",
          });
        }
      },
      addQueueItems: (menu, article) => this.addQueueItems(menu, article),
      onDeleteArticle: this.plugin.articleDeletion?.canDelete()
        ? (article) => this.deleteArticle(article)
        : undefined,
      onArticleUpdate: (article, updates, shouldRerender) => {
        void this.handleArticleUpdate(article, updates, shouldRerender);
      },
      onArticleSave: (article) => {
        void this.handleArticleSave(article);
      },
      onArticleCustomSave: (article, hooks, intent) => {
        this.handleArticleCustomSave(article, hooks, intent);
      },
      onOpenSavedArticle: (article) => {
        void this.handleOpenSavedArticle(article);
      },
      podcastDownloadService: this.plugin.podcastDownloadService,
      isReadOnlyStorage: () =>
        this.plugin.isStorageWriteBlocked ?? this.plugin.isReadOnlyStorage,
      onOpenInReaderView: (article) => {
        void this.handleOpenInReaderView(article);
      },
      onRenderArticleTitle: (titleElement) => {
        void scheduleProcessMathElements(titleElement, {
          app: this.app,
          component: this,
        });
      },
      onToggleSidebar: this.handleToggleSidebar.bind(this),
      onSortChange: this.handleSortChange.bind(this),
      onGroupChange: this.handleGroupChange.bind(this),
      onFilterChange: (value: {
        type: string;
        value: unknown;
        checked?: boolean;
        isTag?: boolean;
      }) => {
        void this.handleFilterChange(value);
      },
      onPageChange: this.handlePageChange.bind(this),
      onPageSizeChange: this.handlePageSizeChange.bind(this),
      onMarkPageAsRead: () => {
        this.markCurrentPageAsRead();
      },
      onOpenTagsSettings: () => {
        void this.plugin.openTagsSettings();
      },
      onTagsMutated: () => {
        void this.plugin.refreshOpenTagColorViews();
        this.app.workspace.trigger("rss-dashboard:tags-mutated");
      },
      onPersistSettings: async () => {
        await this.plugin.saveSettings();
      },
      onSearchOptionsToggled: () => this.sidebar?.syncSearchOptions(),
      onResolveCachedImageUrl: (remoteUrl) =>
        this.plugin.resolveCachedImageUrl(remoteUrl),
      onFetchCoverImage: (article) => this.handleFetchCoverImage(article),
      onFetchCoverImageQuiet: (article) =>
        this.handleFetchCoverImage(article, { quiet: true }),
      onRestoreCoverImage: (article) => this.handleRestoreCoverImage(article),
      onMarkAllAsRead: () => {
        this.actionMarkAllAsRead();
      },
      onMarkAllAsUnread: () => {
        this.actionMarkAllAsUnread();
      },
      onSelectArticles: () => this.enterArticleSelectionMode(),
      showSelectArticles: this.canSelectArticles(listed),
      isArticleSelectionMode: () => this.articleSelectionMode,
      isArticleSelected: (article) =>
        this.selectedArticleKeys.has(this.articleSelectionKey(article)),
      onToggleArticleSelection: (article, extendRange) =>
        this.toggleArticleSelection(article, extendRange),
    };
  }

  private getDeleteReadCallback(): DeleteReadCallback | undefined {
    if (!this.plugin.articleDeletion?.canDelete()) return undefined;
    return (feeds, name) =>
      deleteAllRead(this.plugin, feeds, name, () =>
        this.leaveDeletedArticles(),
      );
  }

  private updateArticleSearchQuery(query: string): void {
    if (query === this.articleSearchQuery) return;
    this.articleSearchQuery = query;
    this.articleSearchFeedback = null;
    this.articleList?.setSearchFeedback?.(null);
    if (isArticleSearchActive(query)) return;

    this.articleSearchSubmissionId += 1;
    this.articleRegexSearchWorker?.cancel();
    if (!isArticleSearchActive(this.appliedArticleSearchQuery)) return;
    this.appliedArticleSearchQuery = "";
    this.articleRegexSearchMatchKeys = null;
    this.setCurrentPageState(1);
    if (this.articleSelectionMode) this.clearArticleSelection();
    this.renderClearedArticleSearch();
  }

  /**
   * Shows the unsearched results around the mounted article header. A full
   * render would replace the search field while the person is typing in it, and
   * the new one refuses focus until its menu has faded in, so keys pressed
   * meanwhile were lost (#2094).
   */
  private renderClearedArticleSearch(): void {
    const articlesContainer = this.containerEl.querySelector<HTMLElement>(
      ".rss-dashboard-content > .rss-dashboard-articles",
    );
    const contentContainer = articlesContainer?.parentElement;
    if (!this.articleList || !articlesContainer || !contentContainer) {
      this.renderAfterSearchControlChange();
      return;
    }

    const { scopedArticles, articlesIgnoringAge, allFilteredArticles } =
      this.collectArticleResults();
    const { pagination, articlesForPage } =
      this.getCurrentPageResults(allFilteredArticles);

    contentContainer
      .querySelectorAll(
        ".rss-dashboard-data-alerts, .rss-dashboard-selection-bar, .rss-dashboard-undo-bar",
      )
      .forEach((element) => element.remove());
    const summary = contentContainer.createDiv();
    this.renderResultsSummary(summary, undefined);
    contentContainer.prepend(...Array.from(summary.children));
    summary.remove();
    this.pinNotices(contentContainer, articlesContainer);

    this.renderDashboardStatusBar(articlesContainer, undefined);
    this.articleList.showClearedSearch({
      articles: articlesForPage,
      currentPage: pagination.currentPage,
      totalPages: pagination.totalPages,
      totalArticles: allFilteredArticles.length,
      emptyStateContext: this.buildEmptyStateContext(
        allFilteredArticles,
        scopedArticles,
        articlesIgnoringAge,
      ),
      showSelectArticles: this.canSelectArticles(allFilteredArticles),
    });
  }

  private canSelectArticles(listed: readonly FeedItem[]): boolean {
    return (
      !this.articleSelectionMode &&
      this.canUseSelection() &&
      listed.some((article) => this.articleMatchesAppliedSearch(article))
    );
  }

  /** Selected articles can be deleted, or lose the one tag that is filtered. */
  private canUseSelection(): boolean {
    return (
      this.getEligibleSelectionTag() !== null ||
      Boolean(this.plugin.articleDeletion?.canDelete())
    );
  }

  private updateArticleSearchScope(scope: ArticleSearchScope): void {
    this.articleSearchScope = scope;
  }

  private async submitArticleSearch(): Promise<void> {
    const submissionId = ++this.articleSearchSubmissionId;
    this.articleRegexSearchWorker?.cancel();
    const submittedQuery = this.articleSearchQuery;
    const submittedScope = this.articleSearchScope;
    const submittedMatchCase = this.articleSearchMatchCase;
    // An empty draft has nothing to reject, so the submit gesture dismisses the
    // menu like an accepted one (#1977).
    if (!isArticleSearchActive(submittedQuery)) {
      this.collapseArticleSearchMenu();
      return;
    }
    if (
      submittedQuery === this.appliedArticleSearchQuery &&
      submittedScope === this.appliedArticleSearchScope &&
      submittedMatchCase === this.appliedArticleSearchMatchCase
    ) {
      this.collapseArticleSearchMenu();
      return;
    }

    const parsed = parseArticleSearchQuery(submittedQuery);
    if (parsed.kind === "invalid") {
      this.articleSearchFeedback = parsed.message;
      this.renderAfterSearchControlChange();
      return;
    }

    this.articleSearchFeedback = null;
    if (parsed.kind === "regex") {
      const candidates = this.getUnfilteredArticles();
      const result = await this.getArticleRegexSearchWorker().search(
        candidates.map((article) => ({
          key: articleSearchKey(article.feedUrl, article.guid),
          title: article.title ?? "",
        })),
        parsed.pattern,
        parsed.flags,
      );
      if (
        result.kind === "cancelled" ||
        submissionId !== this.articleSearchSubmissionId
      ) {
        return;
      }
      if (result.kind === "timeout") {
        this.articleSearchFeedback =
          "Regular expression search timed out after 250 ms. Try a simpler pattern.";
        this.renderAfterSearchControlChange();
        return;
      }
      if (result.kind === "invalid") {
        this.articleSearchFeedback = `Invalid JavaScript regular expression: ${result.message}`;
        this.renderAfterSearchControlChange();
        return;
      }
      this.articleRegexSearchMatchKeys = new Set(result.keys);
    } else {
      this.articleRegexSearchMatchKeys = null;
    }

    if (
      submittedScope === "all" ||
      submittedScope !== this.appliedArticleSearchScope
    ) {
      this.setCurrentPageState(1);
    }
    this.appliedArticleSearchQuery = submittedQuery;
    this.appliedArticleSearchScope = submittedScope;
    this.appliedArticleSearchMatchCase = submittedMatchCase;
    if (this.articleSelectionMode) this.clearArticleSelection();
    this.renderAfterSearchControlChange({ closeMenu: true });
  }

  private getArticleRegexSearchWorker(): ArticleRegexSearchWorkerRunner {
    if (!this.articleRegexSearchWorker) {
      const view = this.containerEl.ownerDocument.defaultView;
      if (!view) throw new Error("Dashboard document has no window.");
      this.articleRegexSearchWorker = new ArticleRegexSearchWorkerRunner(view);
    }
    return this.articleRegexSearchWorker;
  }

  private getArticleRegexSearchMatchTitles(
    articles: FeedItem[],
  ): Set<string> | null {
    if (!this.articleRegexSearchMatchKeys) return null;
    const titles = new Set<string>();
    for (const article of articles) {
      if (
        this.articleRegexSearchMatchKeys.has(
          articleSearchKey(article.feedUrl, article.guid),
        )
      ) {
        titles.add(article.title ?? "");
      }
    }
    return titles;
  }

  private articleMatchesAppliedSearch(article: FeedItem): boolean {
    if (!isArticleSearchActive(this.appliedArticleSearchQuery)) return true;
    if (this.articleRegexSearchMatchKeys) {
      return this.articleRegexSearchMatchKeys.has(
        articleSearchKey(article.feedUrl, article.guid),
      );
    }
    return articleTitleMatchesSearch(
      article.title,
      this.appliedArticleSearchQuery,
      this.appliedArticleSearchMatchCase,
    );
  }

  private renderAfterSearchControlChange(options?: {
    closeMenu?: boolean;
  }): void {
    const ownerDocument = this.containerEl.ownerDocument;
    const focused = ownerDocument.activeElement as HTMLElement | null;
    const focusSnapshot = this.getArticleSearchFocusSnapshot(focused);
    const menuWasOpen = this.isArticleSearchMenuOpen();

    this.render();

    // The render rebuilds the menu closed. An accepted search therefore only
    // has to hand focus back to the control that reopens it; every other search
    // state change returns the person to the control they were using, with a
    // rejected pattern keeping the menu open so its message stays visible
    // (#1977).
    if (options?.closeMenu) {
      if (menuWasOpen) this.focusArticleSearchMenuButton();
      return;
    }
    if (!menuWasOpen) return;
    if (focusSnapshot.control === null) {
      this.reopenArticleSearchMenu();
      return;
    }
    this.restoreArticleSearchFocus(focusSnapshot);
  }

  private isArticleSearchMenuOpen(): boolean {
    return Boolean(
      this.containerEl.querySelector(
        ".rss-dashboard-dropdown-menu.is-menu-open",
      ),
    );
  }

  /** The control that opens the article menu, and reopens the one a render rebuilt. */
  private articleSearchMenuButton(): HTMLElement | null {
    return this.containerEl.querySelector<HTMLElement>(
      ".rss-dashboard-hamburger-button",
    );
  }

  /** Closes an open article menu and leaves focus on the control that reopens it. */
  private collapseArticleSearchMenu(): void {
    if (!this.isArticleSearchMenuOpen()) return;
    const button = this.articleSearchMenuButton();
    button?.click();
    button?.focus();
  }

  private focusArticleSearchMenuButton(): void {
    this.articleSearchMenuButton()?.focus();
  }

  /** Opens the menu a render rebuilt, without moving focus into it. */
  private reopenArticleSearchMenu(): void {
    this.articleSearchMenuButton()?.click();
  }

  private getArticleSearchFocusSnapshot(focused: HTMLElement | null) {
    let control: ArticleMenuSearchControl | null = null;
    if (focused?.classList.contains("rss-dashboard-article-search-input")) {
      control = "search";
    } else if (
      focused?.classList.contains("rss-dashboard-article-search-scope")
    ) {
      control = "scope";
    }

    const input = control === "search" ? (focused as HTMLInputElement) : null;
    return {
      control,
      selectionStart: input?.selectionStart ?? null,
      selectionEnd: input?.selectionEnd ?? null,
    };
  }

  private restoreArticleSearchFocus(focus: {
    control: ArticleMenuSearchControl | null;
    selectionStart: number | null;
    selectionEnd: number | null;
  }): void {
    if (focus.control === null) return;
    this.reopenArticleSearchMenu();
    // The menu a render just rebuilt is still appearing, and a control that is
    // not laid out yet refuses focus, so the person lost the control they were
    // about to retry from. The menu owns that wait (#1977).
    const { selectionStart, selectionEnd } = focus;
    void this.articleList
      ?.focusMenuSearchControl(focus.control)
      .then((focused) => {
        if (!focused || focus.control !== "search") return;
        if (selectionStart === null || selectionEnd === null) return;
        this.containerEl
          .querySelector<HTMLInputElement>(
            ".rss-dashboard-article-search-input",
          )
          ?.setSelectionRange(selectionStart, selectionEnd);
      });
  }

  private articleSelectionKey(article: FeedItem): string {
    return `${article.feedUrl}\u0000${article.guid}`;
  }

  private getEligibleSelectionTag(): string | null {
    const tags = new Map<string, string>();
    for (const tag of [...this.selectedTags, ...this.activeTagFilters]) {
      // Bulk selection removes a tag, and Starred is not one.
      if (tag === STARRED_FILTER) continue;
      const key = tag.toLowerCase();
      if (!tags.has(key)) tags.set(key, tag);
    }
    return tags.size === 1 ? ([...tags.values()][0] ?? null) : null;
  }

  private getSelectableLoadedArticles(): FeedItem[] {
    return this.getFilteredArticles().filter((article) =>
      this.articleMatchesAppliedSearch(article),
    );
  }

  private enterArticleSelectionMode(): void {
    if (
      !this.canUseSelection() ||
      this.getSelectableLoadedArticles().length === 0
    ) {
      return;
    }
    this.articleSelectionMode = true;
    this.selectedArticleKeys.clear();
    this.lastShiftSelectedArticleKey = null;
    this.renderPreservingArticleScroll();
    // Focus the bar, not the first row's checkbox: focusing a row the reader
    // had scrolled past would scroll the list back to the top (#2141).
    window.requestAnimationFrame(() => {
      this.containerEl
        .querySelector<HTMLElement>(".rss-dashboard-selection-bar")
        ?.focus({ preventScroll: true });
    });
  }

  private toggleArticleSelection(
    article: FeedItem,
    extendRange: boolean,
  ): void {
    if (!this.articleSelectionMode) return;
    const key = this.articleSelectionKey(article);
    const visible = this.articleList?.getRenderedArticleOrder() ?? [];
    const lastIndex = visible.findIndex(
      (candidate) =>
        this.articleSelectionKey(candidate) ===
        this.lastShiftSelectedArticleKey,
    );
    const currentIndex = visible.findIndex(
      (candidate) => this.articleSelectionKey(candidate) === key,
    );
    if (extendRange && lastIndex >= 0 && currentIndex >= 0) {
      const start = Math.min(lastIndex, currentIndex);
      const end = Math.max(lastIndex, currentIndex);
      for (const candidate of visible.slice(start, end + 1)) {
        this.selectedArticleKeys.add(this.articleSelectionKey(candidate));
      }
    } else if (this.selectedArticleKeys.has(key)) {
      this.selectedArticleKeys.delete(key);
    } else {
      this.selectedArticleKeys.add(key);
    }
    this.lastShiftSelectedArticleKey = key;
    this.articleList?.refreshArticleSelectionControls();
    this.updateArticleSelectionBar();
  }

  private renderArticleSelectionBar(container: HTMLElement): void {
    if (!this.canUseSelection()) return;
    const tagName = this.getEligibleSelectionTag();
    const bar = container.createDiv({
      cls: "rss-dashboard-selection-bar",
      attr: {
        role: "group",
        "aria-label": tagName
          ? `Select articles tagged ${tagName}`
          : "Select articles",
        tabindex: "-1",
      },
    });
    const row = bar.createDiv({ cls: "rss-dashboard-selection-row" });
    this.renderArticleSelectionCheckbox(row);
    const actions = row.createDiv({ cls: "rss-dashboard-selection-actions" });
    const addAction = (cls: string, icon: string, text: string) => {
      const button = actions.createEl("button", {
        cls: `rss-dashboard-selection-${cls}`,
        attr: { type: "button" },
      });
      setIcon(button.createSpan(), icon);
      button.createSpan({
        cls: "rss-dashboard-selection-action-text",
        text,
      });
      return button;
    };
    if (this.plugin.articleDeletion?.canDelete()) {
      this.articleSelectionDeleteButton = addAction(
        "delete",
        "trash-2",
        "Delete",
      );
      this.articleSelectionDeleteButton.addClass("mod-warning");
      this.articleSelectionDeleteButton.addEventListener("click", () =>
        this.deleteSelectedArticles(),
      );
    }
    if (tagName) {
      this.articleSelectionRemoveButton = addAction(
        "remove",
        "tag",
        "Remove tag",
      );
      this.articleSelectionRemoveButton.addEventListener("click", () => {
        void this.removeSelectedArticleTag(tagName);
      });
    }
    actions
      .createEl("button", {
        cls: "rss-dashboard-selection-cancel",
        attr: { type: "button" },
        text: "Cancel",
      })
      .addEventListener("click", () => this.cancelArticleSelection(true));
    this.articleSelectionHintEl = row.createDiv({
      cls: "rss-dashboard-selection-hint",
    });
    this.updateArticleSelectionBar();
    container.addEventListener("keydown", (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !this.articleSelectionMode) return;
      event.preventDefault();
      event.stopPropagation();
      this.cancelArticleSelection(true);
    });
  }

  /** One checkbox for the page, next to the count of selected articles. */
  private renderArticleSelectionCheckbox(row: HTMLElement): void {
    const pageArticles = this.getSelectablePageArticles();
    this.articleSelectionTotals = {
      pageKeys: pageArticles.map((article) =>
        this.articleSelectionKey(article),
      ),
      all: this.getSelectableLoadedArticles().length,
    };
    const label = row.createEl("label", {
      cls: "rss-dashboard-selection-toggle",
    });
    const checkbox = label.createEl("input", {
      cls: "rss-dashboard-selection-page",
      attr: { type: "checkbox", "aria-label": "Select this page" },
    });
    checkbox.addEventListener("change", () => {
      if (this.selectedArticleKeys.size === 0) {
        this.addToArticleSelection(this.getSelectablePageArticles());
        return;
      }
      this.selectedArticleKeys.clear();
      this.lastShiftSelectedArticleKey = null;
      this.articleList?.refreshArticleSelectionControls();
      this.updateArticleSelectionBar();
    });
    this.articleSelectionPageCheckbox = checkbox;
    this.articleSelectionCountEl = label.createSpan({
      cls: "rss-dashboard-selection-count",
      attr: { "aria-live": "polite", role: "status" },
    });
  }

  private getSelectablePageArticles(): FeedItem[] {
    return this.getCurrentPageResults(
      this.getFilteredArticles(),
    ).articlesForPage.filter((article) =>
      this.articleMatchesAppliedSearch(article),
    );
  }

  /** Once the whole page is selected, a link offers the other pages. */
  private updateArticleSelectionScope(): void {
    const { pageKeys, all } = this.articleSelectionTotals;
    const count = this.selectedArticleKeys.size;
    const pageSelected =
      pageKeys.length > 0 &&
      pageKeys.every((key) => this.selectedArticleKeys.has(key));
    if (this.articleSelectionPageCheckbox) {
      this.articleSelectionPageCheckbox.checked = pageSelected;
      this.articleSelectionPageCheckbox.indeterminate =
        !pageSelected && count > 0;
    }
    const hint = this.articleSelectionHintEl;
    if (!hint) return;
    hint.empty();
    if (!pageSelected || count >= all) return;
    hint.createSpan({
      text: `All ${pageKeys.length.toLocaleString()} on this page.`,
    });
    hint
      .createEl("button", {
        cls: "rss-dashboard-selection-select-all",
        attr: { type: "button" },
        text: `Select all ${all.toLocaleString()}`,
      })
      .addEventListener("click", () => {
        this.addToArticleSelection(this.getSelectableLoadedArticles());
        this.articleSelectionPageCheckbox?.focus({ preventScroll: true });
      });
  }

  /** Articles selected on another page stay selected. */
  private addToArticleSelection(articles: readonly FeedItem[]): void {
    for (const article of articles) {
      this.selectedArticleKeys.add(this.articleSelectionKey(article));
    }
    this.articleList?.refreshArticleSelectionControls();
    this.updateArticleSelectionBar();
  }

  private updateArticleSelectionBar(): void {
    const count = this.selectedArticleKeys.size;
    const articles = `${count} article${count === 1 ? "" : "s"}`;
    const tagName = this.getEligibleSelectionTag();
    if (this.articleSelectionCountEl) {
      this.articleSelectionCountEl.textContent = `${count.toLocaleString()} selected`;
    }
    if (this.articleSelectionRemoveButton) {
      this.articleSelectionRemoveButton.setAttribute(
        "aria-label",
        `Remove tag ${tagName ? `${tagName} ` : ""}from ${articles}`,
      );
      this.articleSelectionRemoveButton.disabled = count === 0;
    }
    if (this.articleSelectionDeleteButton) {
      this.articleSelectionDeleteButton.setAttribute(
        "aria-label",
        `Delete ${articles}`,
      );
      this.articleSelectionDeleteButton.disabled = count === 0;
    }
    this.updateArticleSelectionScope();
  }

  private clearArticleSelection(): void {
    this.articleSelectionMode = false;
    this.selectedArticleKeys.clear();
    this.lastShiftSelectedArticleKey = null;
    this.articleSelectionCountEl = null;
    this.articleSelectionRemoveButton = null;
    this.articleSelectionDeleteButton = null;
    this.articleSelectionPageCheckbox = null;
    this.articleSelectionHintEl = null;
  }

  private cancelArticleSelection(focusMenu: boolean): void {
    if (!this.articleSelectionMode) return;
    this.clearArticleSelection();
    this.renderPreservingArticleScroll();
    if (focusMenu) this.focusArticleMenu();
  }

  private focusArticleMenu(): void {
    window.requestAnimationFrame(() => {
      this.containerEl
        .querySelector<HTMLElement>(".rss-dashboard-hamburger-button")
        ?.focus();
    });
  }

  private findSelectedArticles(): FeedItem[] {
    return this.settings.feeds.flatMap((feed) =>
      feed.items.filter((article) =>
        this.selectedArticleKeys.has(this.articleSelectionKey(article)),
      ),
    );
  }

  private async removeSelectedArticleTag(tagName: string): Promise<void> {
    const targetKey = tagName.toLowerCase();
    const selectedArticles = this.findSelectedArticles();
    if (selectedArticles.length === 0) return;
    // The updates below change the list in place, so remember the reader's
    // place before the first of them (#2141).
    const scrollSnapshot = this.captureArticleScrollSnapshot();

    const undoItems: TagRemovalUndoItem[] = [];
    for (const article of selectedArticles) {
      const tags = article.tags ?? [];
      const index = tags.findIndex(
        (tag) => tag.name.toLowerCase() === targetKey,
      );
      const priorException = article.autoTagExceptions?.find(
        (name) => name.toLowerCase() === targetKey,
      );
      const tag = index >= 0 ? tags[index] : undefined;
      const tagUpdates = getManualTagUpdates(
        article,
        tags.filter((candidate) => candidate.name.toLowerCase() !== targetKey),
      );
      if (await this.updateArticleStatus(article, tagUpdates, false)) {
        undoItems.push({
          feedUrl: article.feedUrl,
          guid: article.guid,
          tag: tag ? { ...tag } : undefined,
          index,
          exception: priorException,
        });
      }
    }

    if (undoItems.length === 0) return;
    this.clearArticleSelection();
    this.showTagRemovalUndo(tagName, undoItems, scrollSnapshot);
  }

  private showTagRemovalUndo(
    tagName: string,
    undoItems: TagRemovalUndoItem[],
    scrollSnapshot: ArticleScrollSnapshot | null,
  ): void {
    this.pendingTagRemovalUndo = { tagName, articles: undoItems };
    this.renderPreservingArticleScroll(scrollSnapshot);
    this.focusArticleMenu();
  }

  private renderArticleUndoBar(container: HTMLElement): void {
    const undo = this.pendingTagRemovalUndo;
    if (!undo) return;
    const bar = container.createDiv({
      cls: "rss-dashboard-undo-bar",
      attr: { role: "group", "aria-label": "Undo tag removal" },
    });
    bar.createSpan({
      cls: "rss-dashboard-undo-message",
      attr: { role: "status", "aria-live": "polite" },
      text: `Removed ${undo.tagName} from ${undo.articles.length} articles.`,
    });
    const undoButton = bar.createEl("button", {
      cls: "rss-dashboard-tag-removal-undo",
      attr: { type: "button" },
      text: "Undo",
    });
    undoButton.addEventListener("click", () => {
      void this.undoSelectedArticleTag(undo.tagName, undo.articles);
    });
  }

  private async undoSelectedArticleTag(
    tagName: string,
    undoItems: TagRemovalUndoItem[],
  ): Promise<void> {
    // Restoring the tags changes the list in place, so remember the reader's
    // place before the first of them (#2141).
    const scrollSnapshot = this.captureArticleScrollSnapshot();
    this.pendingTagRemovalUndo = null;
    const targetKey = tagName.toLowerCase();
    for (const undoItem of undoItems) {
      const feed = this.settings.feeds.find(
        (candidate) => candidate.url === undoItem.feedUrl,
      );
      const article = feed?.items.find(
        (candidate) => candidate.guid === undoItem.guid,
      );
      if (!article) continue;

      const tags = (article.tags ?? []).filter(
        (tag) => tag.name.toLowerCase() !== targetKey,
      );
      if (undoItem.tag) {
        tags.splice(Math.min(undoItem.index, tags.length), 0, {
          ...undoItem.tag,
        });
      }
      const exceptions = (article.autoTagExceptions ?? []).filter(
        (name) => name.toLowerCase() !== targetKey,
      );
      if (undoItem.exception) exceptions.push(undoItem.exception);
      await this.updateArticleStatus(
        article,
        { tags, autoTagExceptions: exceptions },
        false,
      );
    }
    this.renderPreservingArticleScroll(scrollSnapshot);
    new Notice(`Restored ${tagName} on selected articles.`);
  }

  private scheduleRender(): void {
    if (this.scheduledRenderTimeout !== null) {
      return;
    }

    this.scheduledRenderTimeout = window.setTimeout(() => {
      this.scheduledRenderTimeout = null;
      this.render();
    }, 0);
  }

  private renderToolbar(container: HTMLElement): void {
    container.createDiv({ cls: "rss-dashboard-toolbar" });
  }

  // --- Status bar / dashboard filter summary ---
  /** The generic failed-load alert, which yields to any more specific one (#2042). */
  private renderSettingsLoadFailedAlert(container: HTMLElement): void {
    renderSettingsLoadFailedBanner(container, {
      issue: this.plugin.settingsLoadIssue,
      moreSpecificAlertShown:
        this.plugin.isPluginFolderDataMissing ||
        this.plugin.isUserStateUnreadable ||
        this.plugin.isShardFolderHiddenFromSync,
    });
  }

  /**
   * Every shard is missing here. A plugin-folder path gets its own text: the
   * folder is not hidden by mistake, Obsidian Sync never carries it, and the
   * way out is a visible vault folder (#2028).
   */
  private getHiddenStorageAlertText(): string {
    const folder = this.settings.storageFolder;
    if (
      isInsidePluginFolder(
        folder,
        this.plugin.manifest,
        this.app.vault.configDir,
      )
    ) {
      return `No feed articles have reached this device because they are stored in the plugin folder ("${folder}"), which Obsidian Sync does not carry. Do not run Repair here. On the device where your articles appear, move storage to a visible vault folder: in Settings > Storage, set the feed storage folder and then the metadata data.json location to folders without a leading ".". Then let sync finish and reload the plugin here.`;
    }
    return `No feed articles have reached this device because they are stored in the hidden folder "${folder}", which Obsidian sync and most sync tools skip. Do not run Repair here. On the device where your articles appear, change the storage folder and the metadata data.json location in Settings > Storage to folders without a leading ".", then let sync finish and reload the plugin here. If you renamed or moved the folder yourself, update the storage folder in Settings > Storage to match.`;
  }

  /**
   * Warnings about data that is not being saved or synced. They sit above the
   * title at full width and ignore the status bar preference and its mode.
   */
  private renderDataAlerts(container: HTMLElement): void {
    const userStateUnreadable = this.plugin.isUserStateUnreadable;
    const shardFolderHiddenFromSync = this.plugin.isShardFolderHiddenFromSync;
    if (!userStateUnreadable && !shardFolderHiddenFromSync) return;

    const alerts = container.createDiv({ cls: "rss-dashboard-data-alerts" });
    if (userStateUnreadable) {
      const alertEl = alerts.createDiv({
        cls: "rss-dashboard-user-state-alert",
        attr: { role: "alert" },
      });
      setIcon(alertEl.createSpan(), "alert-triangle");
      alertEl.createSpan({
        text: "user-state.json could not be read. Read, starred, and tag changes are not being saved. Do not delete the file; use the recovery options above.",
      });
    }
    if (shardFolderHiddenFromSync) {
      // Replaces the per-feed missing-shard badges: every shard is absent
      // because the folder is hidden from sync, not because any one is damaged.
      const alertEl = alerts.createDiv({
        cls: "rss-dashboard-user-state-alert rss-dashboard-hidden-storage-alert",
        attr: { role: "alert" },
      });
      setIcon(alertEl.createSpan(), "alert-triangle");
      alertEl.createSpan({ text: this.getHiddenStorageAlertText() });
    }
  }

  /**
   * Draws the status bar under the title (#2293). The counts come from the last
   * getFilteredArticles() and computeHighlightMatchCounts() calls.
   */
  private renderDashboardStatusBar(
    articlesEl: HTMLElement,
    searchMatchCount: number | undefined,
  ): void {
    if (this.settings.display.showFilterStatusBar === false) {
      this.statusBarItems = [];
      removeStatusBar(articlesEl);
      return;
    }
    this.statusBarItems = buildStatusBarItems(
      this.getStatusBarInput(searchMatchCount),
    );
    this.drawStatusBar(articlesEl);
  }

  private drawStatusBar(articlesEl: HTMLElement): void {
    renderStatusBar(articlesEl, this.statusBarItems, {
      mode: loadStatusBarMode(this.app),
      onModeChange: (mode) => this.changeStatusBarMode(articlesEl, mode),
      onAction: (id, opener) => this.runStatusBarAction(id, opener),
      // Attached before the click handler: a long press swallows the trailing
      // click before it can reach the dialog.
      onFailingButton: (button) =>
        this.attachRefreshErrorDismissGestures(button),
    });
  }

  /** Keeps "2h" true while nothing else redraws the bar. */
  private updateStatusBarAge(): void {
    const articlesEl = this.containerEl.querySelector<HTMLElement>(
      ".rss-dashboard-articles",
    );
    const shown = this.statusBarItems.find((item) => item.id === "refresh");
    if (!articlesEl || !shown) return;
    const current = buildStatusBarItems(this.getStatusBarInput(undefined)).find(
      (item) => item.id === "refresh",
    );
    if (!current || current.text === shown.text) return;
    this.statusBarItems = this.statusBarItems.map((item) =>
      item === shown ? current : item,
    );
    this.drawStatusBar(articlesEl);
  }

  private changeStatusBarMode(
    articlesEl: HTMLElement,
    mode: StatusBarMode,
  ): void {
    saveStatusBarMode(this.app, mode);
    this.drawStatusBar(articlesEl);
    // Detailed scrolls with the articles, so opening it from further down
    // would otherwise show nothing.
    if (mode === "detailed") articlesEl.scrollTop = 0;
    focusStatusBarToggle(articlesEl);
  }

  private runStatusBarAction(
    id: StatusBarItemId,
    opener: HTMLButtonElement,
  ): void {
    if (id === "filtered") {
      this.openViewingFiltersMenu(opener);
    } else if (id === "failing") {
      new RefreshDetailsModal(this.app, {
        title: "Feed error",
        lines: [],
        errors: getFailingFeeds(this.getCurrentRefreshScope()).map(
          getFeedErrorDetail,
        ),
      }).open();
    } else if (id === "rules") {
      void this.plugin.openSettingsToTab("Rules");
    } else if (id === "highlights") {
      void this.plugin.openSettingsToTab("Highlights");
    }
  }

  /** Every rule that is on, also of feeds outside the current view. */
  private countEnabledKeywordRules(): number {
    const { settings } = this;
    return [settings.keywordRules, ...settings.feeds.map((f) => f.keywordRules)]
      .map(
        (set) => KeywordFilterService.getActiveRules(set?.rules ?? []).length,
      )
      .reduce((sum, count) => sum + count, 0);
  }

  private getStatusBarInput(
    searchMatchCount: number | undefined,
  ): StatusBarInput {
    return {
      counts: this.dashboardMultiFilterCounts,
      activeFilters: [
        ...Array.from(
          this.activeStatusFilters,
          (status) => status.charAt(0).toUpperCase() + status.slice(1),
        ),
        ...this.activeTagFilters,
      ],
      search:
        searchMatchCount === undefined
          ? null
          : {
              count: searchMatchCount,
              text: formatArticleSearchResult(
                this.appliedArticleSearchQuery,
                this.appliedArticleSearchScope,
                searchMatchCount,
              ),
            },
      refresh: this.getCurrentRefreshStatus(),
      failingDismissed: this.isRefreshErrorDismissed(),
      keywordRules: {
        ...this.keywordFilterStats,
        enabledRules: this.countEnabledKeywordRules(),
      },
      keywordRulesTooltip: this.keywordFilterTooltip,
      highlights: this.highlightMatchCounts.map(({ word, count }) => ({
        text: word.text,
        color: word.color || this.settings.highlights.defaultColor,
        count,
      })),
      now: Date.now(),
    };
  }

  private getArticleSearchMatchCount(
    allFilteredArticles: FeedItem[],
    articlesForPage: FeedItem[],
  ): number | undefined {
    if (!isArticleSearchActive(this.appliedArticleSearchQuery))
      return undefined;
    if (this.appliedArticleSearchScope === "all")
      return allFilteredArticles.length;
    return articlesForPage.filter((article) =>
      this.articleMatchesAppliedSearch(article),
    ).length;
  }

  /**
   * Right-click, the platform context-menu key, and a touch long-press
   * hide the error icon until the next refresh attempt (#1353). Left click,
   * Enter, and Space keep opening the Feed error dialog.
   */
  private attachRefreshErrorDismissGestures(button: HTMLButtonElement): void {
    const dismiss = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
      this.dismissRefreshErrorButton(button);
    };
    button.addEventListener("contextmenu", dismiss);

    // Shift+F10 and the Menu key normally dispatch `contextmenu` on the
    // focused button; handle the key itself as a fallback so keyboard
    // dismissal never depends on that.
    button.addEventListener("keydown", (event) => {
      if (
        event.key === "ContextMenu" ||
        (event.shiftKey && event.key === "F10")
      ) {
        dismiss(event);
      }
    });

    let longPressTimer: number | null = null;
    let longPressTriggered = false;
    const clearLongPressTimer = () => {
      if (longPressTimer !== null) {
        window.clearTimeout(longPressTimer);
        longPressTimer = null;
      }
    };
    button.addEventListener("pointerdown", (event) => {
      if (event.pointerType === "mouse") return;

      longPressTriggered = false;
      clearLongPressTimer();
      longPressTimer = window.setTimeout(() => {
        longPressTimer = null;
        longPressTriggered = true;
        this.dismissRefreshErrorButton(button);
      }, LONG_PRESS_MS);
    });
    button.addEventListener("pointerup", clearLongPressTimer);
    button.addEventListener("pointercancel", clearLongPressTimer);
    button.addEventListener("pointermove", clearLongPressTimer);
    button.addEventListener("click", (event) => {
      if (longPressTriggered) {
        event.preventDefault();
        event.stopImmediatePropagation();
        longPressTriggered = false;
      }
    });
  }

  /**
   * Hides the icon alone: the status text and its live region stay. Idempotent,
   * because a touch long-press and native Android may both fire the dismissal.
   */
  private dismissRefreshErrorButton(button: HTMLElement): void {
    if (this.isRefreshErrorDismissed()) {
      return;
    }
    this.dismissedRefreshErrorGeneration = this.plugin.refreshAttemptGeneration;
    const hadFocus = button.ownerDocument.activeElement === button;
    const articlesEl = this.containerEl.querySelector<HTMLElement>(
      ".rss-dashboard-articles",
    );
    button.remove();
    this.statusBarItems = this.statusBarItems.map((item) =>
      item.id === "failing" ? { ...item, action: undefined } : item,
    );
    if (articlesEl) this.drawStatusBar(articlesEl);
    if (hadFocus) {
      this.containerEl.focus({ preventScroll: true });
    }
    new Notice("Feed error icon hidden until the next refresh.");
  }

  /** Whether the current refresh attempt's icon has been dismissed (#1353). */
  private isRefreshErrorDismissed(): boolean {
    return (
      this.dismissedRefreshErrorGeneration !== null &&
      this.dismissedRefreshErrorGeneration ===
        this.plugin.refreshAttemptGeneration
    );
  }

  // --- Highlight match counting ---
  /**
   * Called once per render cycle, after getFilteredArticles() returns and
   * before the status bar reads this.highlightMatchCounts. The
   * per-article matching and its cache live in utils/highlight-match-counts.
   */
  private computeHighlightMatchCounts(articles: FeedItem[]): void {
    // Always reset so stale data from a previous render does not linger.
    this.highlightMatchCounts = computeHighlightMatchCounts(
      articles,
      this.settings.highlights,
      this.settings.display.showSummary,
    );
  }

  // --- Title and article-scope helpers ---
  /** The feeds the refresh status row covers, and the scope that named them. */
  private getCurrentRefreshScope(): {
    scope: RefreshStatusScope;
    feeds: Feed[];
  } {
    this.syncCurrentFeedReference();
    let scope: RefreshStatusScope = "all";
    let feeds: Feed[] = this.settings.feeds;

    if (this.currentFeed) {
      scope = "feed";
      feeds = [this.currentFeed];
    } else if (
      this.selectedFolders.length > 0 ||
      this.selectedFeeds.length > 0
    ) {
      scope = "aggregate";
      feeds = this.getFeedsForSelectedRefreshScope();
    } else if (
      this.currentFolder &&
      ![
        "read",
        "unread",
        "starred",
        "saved",
        "videos",
        "podcasts",
        QUEUE_SCOPE,
        DISCOVER_SCOPE,
      ].includes(this.currentFolder)
    ) {
      scope = "aggregate";
      const folderPaths = new Set([
        this.currentFolder,
        ...this.getAllDescendantFolders(this.currentFolder),
      ]);
      feeds = this.settings.feeds.filter(
        (feed) => Boolean(feed.folder) && folderPaths.has(feed.folder),
      );
    }

    return { scope, feeds };
  }

  private getCurrentRefreshStatus(): RefreshStatus {
    const { scope, feeds } = this.getCurrentRefreshScope();

    return getRefreshStatus({
      feeds,
      globalIntervalMinutes: getGlobalRefreshInterval(this.settings),
      globalCompletionAt: this.settings.lastGlobalRefreshCompletedAt,
      activeFeedUrls: new Set(this.plugin.activeRefreshState?.keys() ?? []),
      scope,
    });
  }

  private getFeedsForSelectedRefreshScope(): Feed[] {
    const folderPaths = new Set<string>();
    for (const folder of this.selectedFolders) {
      folderPaths.add(folder);
      for (const descendant of this.getAllDescendantFolders(folder)) {
        folderPaths.add(descendant);
      }
    }
    const selectedFeeds = new Set(this.selectedFeeds);
    return this.settings.feeds.filter(
      (feed) =>
        selectedFeeds.has(feed.url) ||
        (Boolean(feed.folder) && folderPaths.has(feed.folder)),
    );
  }

  private getTotalFeedsInSelection(): number {
    const includedFeeds = new Set<string>(this.selectedFeeds || []);
    if (this.selectedFolders && this.selectedFolders.length > 0) {
      const descendants = new Set<string>();
      for (const folderPath of this.selectedFolders) {
        descendants.add(folderPath);
        for (const child of this.getAllDescendantFolders(folderPath)) {
          descendants.add(child);
        }
      }
      for (const feed of this.settings.feeds) {
        if (feed.folder && descendants.has(feed.folder)) {
          includedFeeds.add(feed.url);
        }
      }
    }
    return includedFeeds.size;
  }

  private getArticlesTitle(): string {
    return formatArticlesTitle({
      currentFeedTitle: this.currentFeed ? this.currentFeed.title : null,
      currentFolder: this.currentFolder,
      selectedTags: this.selectedTags,
      selectedFolders: this.selectedFolders,
      selectedFeeds: this.selectedFeeds,
      tagFilterMode: this.settings.sidebarTagFilterMode,
      getTotalFeedsInSelection: () => this.getTotalFeedsInSelection(),
    });
  }

  private getArticlesTitleInfo(): { title: string; tooltip: string | null } {
    const baseTitle = this.getArticlesTitle();

    // Check if there are any active filters
    const hasActiveFilters =
      this.activeStatusFilters.size > 0 || this.activeTagFilters.size > 0;

    // If no active filters, return basic title
    if (!hasActiveFilters) {
      return { title: baseTitle, tooltip: null };
    }

    // For individual feed pages, include feed name in the base title
    let effectiveBaseTitle = baseTitle;
    if (this.currentFeed !== null) {
      // When viewing a single feed, use "Latest from [Feed Name]" as the base
      effectiveBaseTitle = `Latest from ${this.currentFeed.title}`;
    }

    // Format the filter text (works for both All Feeds and individual feeds)
    return formatDashboardMultiFiltersTitle({
      baseTitle: effectiveBaseTitle,
      statusFilters: this.activeStatusFilters,
      tagFilters: this.activeTagFilters,
      logic: this.filterLogic,
    });
  }

  /** The list as it was drawn, without articles that arrived since (#2389). */
  private getFilteredArticles(
    feedsByUrl?: ReadonlyMap<string, Feed>,
  ): FeedItem[] {
    return this.buildFilteredArticles(feedsByUrl).filter((article) =>
      this.drawnArticles.has(article),
    );
  }

  private buildFilteredArticles(
    feedsByUrl?: ReadonlyMap<string, Feed>,
    applySearch = true,
  ): FeedItem[] {
    this.syncCurrentFeedReference();
    let articles = getFilteredArticleScope(this.getArticleScopeState());

    // Apply keyword rules (global/per-feed) before status/tag/age filters.
    articles = this.applyKeywordFiltersWithStats(articles, feedsByUrl);

    // Capture dashboard multi-filter counts using the post-keyword-filter pool.
    this.computeDashboardMultiFilterCounts(articles);

    // Every remaining article already passed the keyword-only pass above.
    // Reuse that verdict to avoid evaluating keyword rules a second time.
    articles = articles.filter((item) =>
      this.matchesArticleEligibility(item, true),
    );

    if (
      applySearch &&
      this.appliedArticleSearchScope === "all" &&
      isArticleSearchActive(this.appliedArticleSearchQuery)
    ) {
      articles = articles.filter((article) =>
        this.articleMatchesAppliedSearch(article),
      );
    }

    if (this.settings.articleSort === "oldest") {
      articles.sort(
        (a, b) =>
          getEffectiveDateMs(a, this.settings.useFirstSeenDateFallback) -
          getEffectiveDateMs(b, this.settings.useFirstSeenDateFallback),
      );
    } else {
      articles.sort(
        (a, b) =>
          getEffectiveDateMs(b, this.settings.useFirstSeenDateFallback) -
          getEffectiveDateMs(a, this.settings.useFirstSeenDateFallback),
      );
    }

    return orderPagesForGrouping(
      articles,
      this.getCurrentPageSize(),
      this.settings.articleGroupBy,
      (feedUrl) => getFeedFolder(feedUrl, this.settings.feeds),
      this.settings.useFirstSeenDateFallback,
    );
  }

  private getArticleScopeState(): ArticleScopeState {
    return {
      currentFeed: this.currentFeed,
      currentFolder: this.currentFolder,
      selectedFolders: this.selectedFolders,
      selectedFeeds: this.selectedFeeds,
      selectedTags: this.selectedTags,
      settings: {
        feeds: this.settings.feeds,
        sidebarTagFilterMode: this.settings.sidebarTagFilterMode,
        articleFilter: this.settings.articleFilter,
        useFirstSeenDateFallback: this.settings.useFirstSeenDateFallback,
      },
      getAllDescendantFolders: (path) => this.getAllDescendantFolders(path),
    };
  }

  /**
   * Get all articles in the current view BEFORE filter matching is applied.
   * Used for empty state detection to determine if articles exist but are filtered out.
   */
  private getUnfilteredArticles(
    feedsByUrl?: ReadonlyMap<string, Feed>,
  ): FeedItem[] {
    return this.buildUnfilteredArticles(feedsByUrl);
  }

  private buildUnfilteredArticles(
    feedsByUrl?: ReadonlyMap<string, Feed>,
  ): FeedItem[] {
    this.syncCurrentFeedReference();
    let articles = getUnfilteredArticleScope(this.getArticleScopeState());

    // Apply keyword rules but not filter matching
    articles = this.applyKeywordFiltersWithStats(articles, feedsByUrl);

    return articles;
  }

  private setCurrentPageState(page: number): void {
    if (this.currentFeed && this.currentFeed.url) {
      this.feedPages[this.currentFeed.url] = page;
    } else if (
      this.currentFolder &&
      ![
        "unread",
        "read",
        "saved",
        "starred",
        "videos",
        "podcasts",
        QUEUE_SCOPE,
        DISCOVER_SCOPE,
      ].includes(this.currentFolder)
    ) {
      this.folderPages[this.currentFolder] = page;
    } else if (
      this.currentFolder === null &&
      this.currentFeed === null &&
      this.selectedTags.length === 0
    ) {
      this.allArticlesPage = page;
    } else if (this.currentFolder === "unread") {
      this.unreadArticlesPage = page;
    } else if (this.currentFolder === "read") {
      this.readArticlesPage = page;
    } else if (this.currentFolder === "saved") {
      this.savedArticlesPage = page;
    } else if (this.currentFolder === "starred") {
      this.starredArticlesPage = page;
    } else {
      this.allArticlesPage = page;
    }
  }

  private syncCurrentFeedReference(): void {
    if (!this.currentFeed) {
      return;
    }

    const feedByUrl = this.settings.feeds.find(
      (feed) => feed.url === this.currentFeed?.url,
    );
    if (feedByUrl) {
      this.currentFeed = feedByUrl;
      return;
    }

    const fallbackFeed = this.settings.feeds.find(
      (feed) =>
        feed.title === this.currentFeed?.title &&
        feed.folder === this.currentFeed?.folder,
    );
    if (fallbackFeed) {
      this.currentFeed = fallbackFeed;
    }
  }

  private syncDashboardMultiFiltersFromSettings(): void {
    const mf = this.settings.dashboardMultiFilters;
    if (!mf) {
      return;
    }

    this.activeStatusFilters = new Set(mf.statusFilters || []);
    this.activeTagFilters = new Set(mf.tagFilters || []);
    this.filterLogic = mf.logic === "AND" ? "AND" : "OR";
  }

  // --- Keyword filtering and filter matching ---
  private applyKeywordFiltersWithStats(
    articles: FeedItem[],
    feedsByUrl: ReadonlyMap<string, Feed> = this.buildFeedUrlIndex(),
  ): FeedItem[] {
    const globalRules = this.ensureKeywordRules();

    const hasGlobalRules = KeywordFilterService.hasActiveRules(
      globalRules.rules,
    );
    const hasFeedRules = this.hasActiveFeedRulesInScope(articles, feedsByUrl);
    const filtersActive = hasGlobalRules || hasFeedRules;
    const activeGlobalRules = KeywordFilterService.getActiveRules(
      globalRules.rules,
    );
    const activeFeedRules = this.getActiveFeedRulesForScope(
      articles,
      feedsByUrl,
    );
    const hiddenPerRule = globalRules.bypassAll ? null : new RuleHideCounts();
    const updateTooltip = () => {
      this.keywordFilterTooltip = buildKeywordRulesTooltip({
        global: {
          includeLogic: globalRules.includeLogic,
          rules: activeGlobalRules,
        },
        feeds: activeFeedRules,
        enabledRules: this.countEnabledKeywordRules(),
        hiddenPerRule,
      });
    };

    if (globalRules.bypassAll) {
      this.keywordFilterStats = {
        articlesRetrieved: articles.length,
        globalExcluded: 0,
        feedExcluded: 0,
        finalVisible: articles.length,
        bypassActive: true,
        filtersActive,
      };
      updateTooltip();
      return articles;
    }

    let globalExcluded = 0;
    let feedExcluded = 0;
    const filtered: FeedItem[] = [];
    const evaluator = new KeywordRuleEvaluator(
      globalRules,
      this.keywordDecisions,
    );

    for (const article of articles) {
      const feed = this.findFeedForArticle(article, feedsByUrl);
      const decision = evaluator.evaluate(article, feed);
      if (decision.included) {
        filtered.push(article);
        continue;
      }
      const ruleIds =
        decision.excludedByRuleIds ?? decision.missedIncludeRuleIds ?? [];
      if (decision.excludedBy === "global") {
        globalExcluded++;
        hiddenPerRule?.add(ruleIds);
      } else if (decision.excludedBy === "feed") {
        feedExcluded++;
        hiddenPerRule?.add(ruleIds, feed?.url);
      }
    }
    this.keywordDecisions.prune(this.settings.feeds);
    updateTooltip();

    this.keywordFilterStats = {
      articlesRetrieved: articles.length,
      globalExcluded,
      feedExcluded,
      finalVisible: filtered.length,
      bypassActive: false,
      filtersActive,
    };

    return filtered;
  }

  /** Combines a known keyword verdict with the remaining viewing filters. */
  private matchesArticleEligibility(
    article: FeedItem,
    keywordIncluded: boolean,
  ): boolean {
    return keywordIncluded && this.matchesFilters(article);
  }

  /** What each sidebar tag row would list in the open folder or feed. */
  private getTagRowCounts(): Map<string, TagRowCount> {
    // A tag click leaves the Queue and Discover, so count from all feeds there.
    const currentFolder =
      this.isQueueOpen() || this.isDiscoverOpen() ? null : this.currentFolder;
    const pool = getFilteredArticleScope({
      ...this.getArticleScopeState(),
      currentFolder,
      selectedTags: [],
    });
    const feedsByUrl = this.buildFeedUrlIndex();
    const evaluator = new KeywordRuleEvaluator(
      this.ensureKeywordRules(),
      this.keywordDecisions,
    );
    return countTagRows(
      pool,
      (item) =>
        matchesArticleFilters(item, {
          selectedTags: [],
          currentFolder,
          activeStatusFilters: this.activeStatusFilters,
          activeTagFilters: this.activeTagFilters,
          filterLogic: this.filterLogic,
          settings: this.settings,
        }),
      (item) =>
        evaluator.evaluate(item, this.findFeedForArticle(item, feedsByUrl))
          .included,
    );
  }

  private hasActiveFeedRulesInScope(
    articles: FeedItem[],
    feedsByUrl: ReadonlyMap<string, Feed>,
  ): boolean {
    const seenFeeds = new Set<string>();
    for (const article of articles) {
      const feed = this.findFeedForArticle(article, feedsByUrl);
      if (!feed || !feed.url || seenFeeds.has(feed.url)) {
        continue;
      }
      seenFeeds.add(feed.url);
      if (KeywordFilterService.hasActiveRules(feed.keywordRules?.rules || [])) {
        return true;
      }
    }
    return false;
  }

  private getActiveFeedRulesForScope(
    articles: FeedItem[],
    feedsByUrl: ReadonlyMap<string, Feed>,
  ): TooltipFeedRules[] {
    const seenFeeds = new Set<string>();
    const result: TooltipFeedRules[] = [];

    for (const article of articles) {
      const feed = this.findFeedForArticle(article, feedsByUrl);
      if (!feed || !feed.url || seenFeeds.has(feed.url)) {
        continue;
      }
      seenFeeds.add(feed.url);

      const rules = KeywordFilterService.getActiveRules(
        feed.keywordRules?.rules || [],
      );
      if (rules.length === 0) {
        continue;
      }

      result.push({
        feedUrl: feed.url,
        feedTitle: feed.title || "Untitled feed",
        includeLogic: feed.keywordRules?.includeLogic || "AND",
        rules,
      });
    }

    return result;
  }

  private buildFeedUrlIndex(): ReadonlyMap<string, Feed> {
    const feedsByUrl = new Map<string, Feed>();
    for (const feed of this.settings.feeds) {
      // Match Array.find: duplicate URLs resolve to the first feed in settings.
      if (!feedsByUrl.has(feed.url)) {
        feedsByUrl.set(feed.url, feed);
      }
    }
    return feedsByUrl;
  }

  private findFeedForArticle(
    article: FeedItem,
    feedsByUrl: ReadonlyMap<string, Feed>,
  ): Feed | undefined {
    if (article.feedUrl) {
      return feedsByUrl.get(article.feedUrl);
    }

    if (this.currentFeed) {
      return this.currentFeed;
    }

    return this.settings.feeds.find((feed) =>
      feed.items.some((item) => item.guid === article.guid),
    );
  }

  private findFolderByPath(path: string): Folder | null {
    const parts = path.split("/");
    let current: Folder | undefined = this.settings.folders.find(
      (f) => f.name === parts[0],
    );
    for (let i = 1; i < parts.length && current; i++) {
      current = (current.subfolders || []).find((f) => f.name === parts[i]);
    }
    return current || null;
  }

  private getAllDescendantFolders(folderPath: string): string[] {
    const result: string[] = [folderPath];
    const folder = this.findFolderByPath(folderPath);

    function collect(f: Folder, base: string) {
      if (f.subfolders) {
        for (const sub of f.subfolders) {
          const subPath = base + "/" + sub.name;
          result.push(subPath);
          collect(sub, subPath);
        }
      }
    }

    if (folder) {
      collect(folder, folderPath);
    }

    return result;
  }

  // --- Sidebar navigation and selection ---
  private resetArticleSearchForNavigation(): void {
    this.articleSearchSubmissionId += 1;
    this.articleRegexSearchWorker?.cancel();
    this.articleSearchQuery = "";
    this.articleSearchScope = "page";
    this.appliedArticleSearchQuery = "";
    this.appliedArticleSearchScope = "page";
    this.articleSearchMatchCase = false;
    this.appliedArticleSearchMatchCase = false;
    this.articleRegexSearchMatchKeys = null;
    this.articleSearchFeedback = null;
  }

  private handleFolderClick(folder: string | null): void {
    const navigationChanged =
      this.currentFolder !== folder ||
      this.currentFeed !== null ||
      this.selectedFolders.length > 0 ||
      this.selectedFeeds.length > 0;
    this.clearArticleSelection();
    this.queueView?.resetToList();
    this.discoverPage?.resetToFront();
    this.inlineArticle = null;
    this.selectedFolders = [];
    this.selectedFeeds = [];
    let scrollPosition = 0;
    if (this.sidebarContainer) {
      const foldersSection = this.sidebarContainer.querySelector(
        ".rss-dashboard-feed-folders-section",
      );
      if (foldersSection)
        scrollPosition = (foldersSection as HTMLElement).scrollTop;
    }

    this.currentFeed = null;
    this.selectedTags = [];

    if (navigationChanged) {
      // A different scope starts a fresh search (#1465).
      this.resetArticleSearchForNavigation();
      if (folder === "unread") {
        this.unreadArticlesPage = 1;
      } else if (folder === "read") {
        this.readArticlesPage = 1;
      } else if (folder === "saved") {
        this.savedArticlesPage = 1;
      } else if (folder === "starred") {
        this.starredArticlesPage = 1;
      } else if (folder === null) {
        this.allArticlesPage = 1;
      } else if (folder) {
        this.folderPages[folder] = 1;
      }
    }

    this.currentFolder = folder;

    // Update anchor for subsequent Shift+click range selections
    this.lastClickAnchorKey = folder ? `folder:${folder}` : "all-feeds";

    if (this.sidebarContainer) {
      const foldersSection = this.sidebarContainer.querySelector(
        ".rss-dashboard-feed-folders-section",
      );
      if (foldersSection)
        (foldersSection as HTMLElement).scrollTop = scrollPosition;
    }

    void this.render();
  }

  private handleFeedMultiSelectClick(feed: Feed): void {
    this.leaveQueueAndDiscover();
    this.clearArticleSelection();
    // Adding or removing a feed changes the scope, which starts a fresh search
    // (#1465).
    this.resetArticleSearchForNavigation();
    const next = toggleFeedInMultiSelection(
      {
        currentFolder: this.currentFolder,
        currentFeed: this.currentFeed,
        selectedFolders: this.selectedFolders,
        selectedFeeds: this.selectedFeeds,
      },
      feed,
      {
        feeds: this.settings.feeds,
        isRealFolder: (path) => !!this.findFolderByPath(path),
        getDescendantFolders: (path) => this.getAllDescendantFolders(path),
      },
    );
    this.currentFeed = next.currentFeed;
    this.selectedFolders = next.selectedFolders;
    this.selectedFeeds = next.selectedFeeds;
    this.lastClickAnchorKey = `feed:${feed.url}`;
    void this.plugin.saveSettings();
    void this.render();
  }

  private handleFeedClick(feed: Feed, e?: MouseEvent): void {
    if (e && (Platform.isMacOS ? e.metaKey : e.ctrlKey)) {
      this.handleFeedMultiSelectClick(feed);
      return;
    }

    this.inlineArticle = null;
    this.clearArticleSelection();
    this.selectedFolders = [];
    this.selectedFeeds = [];
    let scrollPosition = 0;
    if (this.sidebarContainer) {
      const foldersSection = this.sidebarContainer.querySelector(
        ".rss-dashboard-feed-folders-section",
      );
      if (foldersSection)
        scrollPosition = (foldersSection as HTMLElement).scrollTop;
    }
    // A different feed starts a fresh search (#1465).
    if (this.currentFeed?.url !== feed.url) {
      this.resetArticleSearchForNavigation();
    }
    this.currentFeed = feed;
    this.currentFolder = null;
    this.selectedTags = [];
    this.selectedArticle = null;

    // Update anchor for subsequent Shift+click range selections
    if (feed && feed.url) this.lastClickAnchorKey = `feed:${feed.url}`;

    if (feed && feed.url) {
      this.feedPages[feed.url] = 1;
    }
    void this.render();
    if (this.sidebarContainer) {
      window.setTimeout(() => {
        const foldersSection = this.sidebarContainer?.querySelector(
          ".rss-dashboard-feed-folders-section",
        );
        if (foldersSection)
          (foldersSection as HTMLElement).scrollTop = scrollPosition;
      }, 0);
    }
  }

  private handleTagToggle(tag: string): void {
    this.leaveQueueAndDiscover();
    this.clearArticleSelection();
    this.inlineArticle = null;
    if (this.selectedTags.includes(tag)) {
      this.selectedTags = this.selectedTags.filter((t) => t !== tag);
    } else {
      this.selectedTags.push(tag);
    }
    this.selectedArticle = null;
    void this.render();
  }

  private handleClearTags(): void {
    this.clearArticleSelection();
    this.selectedTags = [];
    void this.render();
  }

  private handleTagFilterModeChange(mode: "and" | "or" | "not"): void {
    this.clearArticleSelection();
    this.settings.sidebarTagFilterMode = mode;
    void this.plugin.saveSettings();
    void this.render();
  }

  private handleToggleTagsCollapse(): void {
    this.tagsCollapsed = !this.tagsCollapsed;
    this.rerenderSidebarOnly();
  }

  private handleToggleFolderCollapse(
    folder: string,
    shouldRerender = true,
  ): void {
    if (this.collapsedFolders.includes(folder)) {
      this.collapsedFolders = this.collapsedFolders.filter((f) => f !== folder);
    } else {
      this.collapsedFolders.push(folder);
    }
    this.settings.collapsedFolders = this.collapsedFolders;
    void this.plugin.saveSettings();

    if (shouldRerender) {
      void this.render();
    }
  }

  private handleBatchToggleFolders(
    foldersToCollapse: string[],
    foldersToExpand: string[],
  ): void {
    this.collapsedFolders = this.collapsedFolders.filter(
      (f) => !foldersToExpand.includes(f),
    );
    foldersToCollapse.forEach((folder) => {
      if (!this.collapsedFolders.includes(folder)) {
        this.collapsedFolders.push(folder);
      }
    });

    this.settings.collapsedFolders = this.collapsedFolders;
    void this.plugin.saveSettings();
    this.rerenderSidebarOnly();
  }

  /**
   * Re-render only the sidebar with current view state. For changes that
   * affect nothing outside the sidebar (folder/tags collapse state).
   */
  private rerenderSidebarOnly(): void {
    if (!this.sidebar) return;
    this.sidebar.clearFolderPathCache();
    this.sidebar["options"] = {
      currentFolder: this.currentFolder,
      currentFeed: this.currentFeed,
      selectedTags: this.selectedTags,
      tagsCollapsed: this.tagsCollapsed,
      collapsedFolders: this.collapsedFolders,
      selectedFolders: this.selectedFolders,
      selectedFeeds: this.selectedFeeds,
    };
    this.sidebar["settings"] = this.settings;
    this.sidebar.render();
  }

  private handleFolderMultiSelect(folders: string[]): void {
    this.resetArticleSearchForNavigation();
    this.inlineArticle = null;
    this.selectedFolders = folders;
    this.selectedFeeds = [];
    // When entering multi-select, clear single-folder and feed selection
    this.currentFeed = null;
    this.currentFolder = folders.length === 1 ? (folders[0] ?? null) : null;
    this.selectedTags = [];
    void this.render();

    // Update anchor to most-recently selected folder
    if (folders && folders.length > 0) {
      const lastFolder = folders[folders.length - 1];
      if (lastFolder) {
        this.lastClickAnchorKey = `folder:${lastFolder}`;
      }
    }
  }

  // The sidebar moved the selection; the tag filter and open folder stay.
  private handleSelectionCleared(): void {
    if (this.selectedFolders.length > 0 || this.selectedFeeds.length > 0) {
      this.resetArticleSearchForNavigation();
    }
    this.selectedFolders = [];
    this.selectedFeeds = [];
    void this.render();
  }

  private handleSidebarRangeSelect(
    clickedKey: string,
    visibleKeys: string[],
  ): void {
    const anchorKey = this.lastClickAnchorKey || clickedKey;
    const selection = resolveSidebarRangeSelection({
      anchorKey,
      clickedKey,
      visibleKeys,
      feeds: this.settings.feeds,
      getAllDescendantFolders: (path) => this.getAllDescendantFolders(path),
      findFolderByPath: (path) => this.findFolderByPath(path),
    });

    if (!selection) {
      this.lastClickAnchorKey = clickedKey;
      return;
    }

    this.resetArticleSearchForNavigation();
    this.inlineArticle = null;
    this.selectedFolders = selection.selectedFolders;
    this.selectedFeeds = selection.selectedFeeds;
    this.currentFolder =
      this.selectedFolders.length === 1 && this.selectedFeeds.length === 0
        ? (this.selectedFolders[0] ?? null)
        : null;
    this.currentFeed =
      this.selectedFeeds.length === 1 && this.selectedFolders.length === 0
        ? this.settings.feeds.find((f) => f.url === this.selectedFeeds[0]) ||
          null
        : null;
    this.selectedTags = [];
    this.lastClickAnchorKey = clickedKey;

    void this.render();
  }

  // --- Feed and folder management ---
  private handleAddFolder(name: string): void {
    void this.plugin.ensureFolderExists(name);
  }

  private handleAddSubfolder(parent: string, name: string): void {
    void this.plugin.addSubfolder(parent, name);
  }

  private async handleAddFeed(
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
  ): Promise<void> {
    await this.plugin.addFeed(
      title,
      url,
      folder,
      autoDeleteDuration,
      maxItemsLimit,
      scanInterval,
      feedKeywordRules,
      customTemplate,
      excludeFromRefresh,
      customTags,
      { feedEncoding, articleContentFirst },
    );
    void this.render();
  }

  private handleEditFeed(
    feed: Feed,
    title: string,
    url: string,
    folder: string,
  ): void {
    void this.plugin.editFeed(feed, title, url, folder);
    void this.render();
  }

  private handleDeleteFeed(feed: Feed): void {
    const live = findLiveFeed(this.plugin.settings.feeds, feed) ?? feed;
    this.plugin.settings.feeds = this.plugin.settings.feeds.filter(
      (f: Feed) => f !== live,
    );
    void this.plugin.removeCachedImagesForDeletedFeed(live);
    void this.plugin.saveSettings();

    if (this.currentFeed === feed || this.currentFeed === live) {
      this.currentFeed = null;
    }
    // Drop the deleted feed from a multi-selection so the header title
    // stops listing it.
    this.selectedFeeds = this.selectedFeeds.filter((url) => url !== feed.url);

    void this.render();
  }

  private handleDeleteFolder(folder: string): void {
    const folderPaths = new Set([
      folder,
      ...this.getAllDescendantFolders(folder),
    ]);
    const removedFeedUrls = new Set(
      this.plugin.settings.feeds
        .filter((feed: Feed) => feed.folder && folderPaths.has(feed.folder))
        .map((feed: Feed) => feed.url),
    );
    this.plugin.settings.feeds = this.plugin.settings.feeds.filter(
      (feed: Feed) => !feed.folder || !folderPaths.has(feed.folder),
    );
    // Drop the deleted folders and their feeds from a multi-selection so the
    // header title stops listing them.
    this.selectedFolders = this.selectedFolders.filter(
      (path) => !folderPaths.has(path),
    );
    this.selectedFeeds = this.selectedFeeds.filter(
      (url) => !removedFeedUrls.has(url),
    );

    this.plugin.settings.folders = removeFolderByPath(
      this.plugin.settings.folders,
      folder,
    );

    void this.plugin.saveSettings();

    if (this.currentFolder === folder) {
      this.currentFolder = null;
    }

    void this.render();
  }

  private async handleRefreshFeeds(): Promise<void> {
    if (this.currentFeed) {
      await this.plugin.refreshSelectedFeed(this.currentFeed);
    } else if (
      this.currentFolder &&
      ![
        "read",
        "unread",
        "starred",
        "saved",
        "videos",
        "podcasts",
        QUEUE_SCOPE,
        DISCOVER_SCOPE,
      ].includes(this.currentFolder)
    ) {
      await this.plugin.refreshFeedsInFolder(this.currentFolder);
    } else if (this.selectedTags.length > 0) {
      const feedsWithTags = this.settings.feeds.filter((feed) =>
        feed.items.some((item) => {
          const itemTags = filterTagNames(item);
          return this.selectedTags.some((tag) => itemTags.includes(tag));
        }),
      );
      if (feedsWithTags.length > 0) {
        this.plugin.cancelPendingStartupRefresh();
        await this.plugin.refreshFeeds(feedsWithTags);
      } else {
        new Notice("No feeds found with the selected tags");
      }
    } else {
      this.plugin.cancelPendingStartupRefresh();
      await this.plugin.refreshFeeds();
    }
  }

  private async handleRetryFailedFeeds(): Promise<void> {
    this.plugin.cancelPendingStartupRefresh();
    await this.plugin.refreshFailedFeeds();
  }

  /**
   * Re-import one feed whose background import failed (#1309). This is not a
   * refresh: the label and notice name the re-import, and the background
   * import service owns the state transition. A feed since linked to FreshRSS
   * is pulled from there instead, which clears the failed import.
   */
  private async handleRetryImport(feed: Feed): Promise<void> {
    this.plugin.cancelPendingStartupRefresh();
    if (!(await this.plugin.pullLinkedFeed(feed))) {
      this.plugin.retryFeedImport(feed);
    }
    this.render();
  }

  private handleImportOpml(): void {
    void this.plugin.importOpml();
  }

  private handleExportOpml(): void {
    void this.plugin.exportOpml();
  }

  // --- Mobile sidebar and article opening ---
  public openMobileSidebar(): void {
    if (!this.shouldUseMobileSidebarMode()) {
      this.closeMobileSidebarModal();
      return;
    }

    // Keep one sidebar modal instance to prevent duplicate overlays.
    if (this.mobileSidebarModal) {
      return;
    }

    const drawerOptions: SidebarOptions = {
      currentFolder: this.currentFolder,
      currentFeed: this.currentFeed,
      selectedTags: this.selectedTags,
      tagsCollapsed: this.tagsCollapsed,
      collapsedFolders: this.collapsedFolders,
      selectedFolders: this.selectedFolders,
      selectedFeeds: this.selectedFeeds,
    };
    const modal = new MobileNavigationModal(
      this.app,
      this.plugin,
      this.settings,
      drawerOptions,
      {
        onFolderClick: this.handleFolderClick.bind(this),
        onFeedClick: (feed, e) => {
          this.handleFeedClick(feed, e);
          // A Ctrl/Cmd+click keeps the drawer open, so mirror the selection
          // the click changed into the options it redraws from.
          drawerOptions.selectedFolders = this.selectedFolders;
          drawerOptions.selectedFeeds = this.selectedFeeds;
        },
        onRangeSelect: this.handleSidebarRangeSelect.bind(this),
        onFolderMultiSelect: this.handleFolderMultiSelect.bind(this),
        onSelectionCleared: this.handleSelectionCleared.bind(this),
        // The dashboard owns the selection and may replace its array, so hand
        // the drawer the current one before the sidebar redraws from it.
        onTagToggle: (tag) => {
          this.handleTagToggle(tag);
          drawerOptions.selectedTags = this.selectedTags;
        },
        getTagRowCounts: () => this.getTagRowCounts(),
        onClearTags: () => {
          this.handleClearTags();
          drawerOptions.selectedTags = this.selectedTags;
        },
        onTagFilterModeChange: this.handleTagFilterModeChange.bind(this),
        onToggleTagsCollapse: this.handleToggleTagsCollapse.bind(this),
        onToggleFolderCollapse: this.handleToggleFolderCollapse.bind(this),
        onBatchToggleFolders: this.handleBatchToggleFolders.bind(this),
        onAddFolder: this.handleAddFolder.bind(this),
        onAddSubfolder: this.handleAddSubfolder.bind(this),
        onAddFeed: this.handleAddFeed.bind(this),
        onEditFeed: this.handleEditFeed.bind(this),
        onDeleteFeed: this.handleDeleteFeed.bind(this),
        onDeleteFolder: this.handleDeleteFolder.bind(this),
        onDeleteRead: this.getDeleteReadCallback(),
        onRefreshFeeds: this.handleRefreshFeeds.bind(this),
        onRetryImport: this.handleRetryImport.bind(this),
        onUpdateFeed: this.handleUpdateFeed.bind(this),
        onImportOpml: this.handleImportOpml.bind(this),
        onExportOpml: this.handleExportOpml.bind(this),
        onToggleSidebar: this.handleToggleSidebar.bind(this),
        onManageFeeds: () => new FeedManagerModal(this.app, this.plugin).open(),
        onSearchOptionsToggled: () => this.articleList?.syncSearchOptions(),
        onActivateDashboard: () => void this.plugin.activateView(),
        onActivateDiscover: () => this.openDiscover(),
      },
    );

    const originalOnClose = modal.onClose.bind(modal);
    modal.onClose = () => {
      originalOnClose();
      if (this.mobileSidebarModal === modal) {
        this.mobileSidebarModal = null;
      }
    };

    this.mobileSidebarModal = modal;
    modal.open();
  }

  /**
   * Swipe right closes an inline article or else opens the sidebar; swipe left
   * returns to the last article.
   */
  private handleSwipe(direction: SwipeDirection): void {
    const startedInsideInlineReader = this.swipeStartedInsideInlineReader;
    this.swipeStartedInsideInlineReader = false;

    if (direction === "right") {
      if (this.inlineArticle && startedInsideInlineReader) {
        this.closeInlineArticle();
        return;
      }
      if (this.isQueueOpen() && this.queueView?.closeStatistics()) return;
      if (this.isDiscoverOpen() && this.discoverPage?.goBack()) return;
      this.openMobileSidebar();
      return;
    }
    void this.reopenLastArticle();
  }

  private closeInlineArticle(): void {
    if (!this.inlineArticle || this.inlineReturnOverlay) return;

    const contentContainer = this.containerEl.querySelector<HTMLElement>(
      ".rss-dashboard-content.rss-inline-reader-pane",
    );
    const overlay = contentContainer?.cloneNode(true) as
      HTMLElement | undefined;
    const layout = contentContainer?.parentElement;

    this.inlineArticle = null;
    this.find.close();
    this.autoScroll.close();
    void this.render();

    if (!overlay || !layout) return;

    overlay.addClass("rss-inline-reader-return-overlay");
    overlay.setAttribute("aria-hidden", "true");
    overlay.setAttribute("inert", "");
    overlay.removeAttribute("id");
    overlay.querySelectorAll("[id]").forEach((element) => {
      element.removeAttribute("id");
    });

    const dashboardContent = layout.querySelector<HTMLElement>(
      ":scope > .rss-dashboard-content",
    );
    if (!dashboardContent) return;

    dashboardContent.addClass("rss-inline-reader-return-container");
    dashboardContent.appendChild(overlay);
    overlay.addClass("rss-inline-reader-return-waiting");
    afterFirstPaint(overlay, () =>
      overlay.removeClass("rss-inline-reader-return-waiting"),
    );
    this.inlineReturnOverlay = overlay;
    overlay.addEventListener("animationend", this.finishInlineReturnAnimation);
    this.inlineReturnAnimationTimeout = window.setTimeout(
      this.finishInlineReturnAnimation,
      500,
    );
  }

  private readonly finishInlineReturnAnimation = (event?: Event): void => {
    const overlay = this.inlineReturnOverlay;
    if (!overlay || (event && event.target !== overlay)) return;

    overlay.removeEventListener(
      "animationend",
      this.finishInlineReturnAnimation,
    );
    overlay.remove();
    this.inlineReturnOverlay = null;

    if (this.inlineReturnAnimationTimeout !== null) {
      window.clearTimeout(this.inlineReturnAnimationTimeout);
      this.inlineReturnAnimationTimeout = null;
    }

    this.containerEl
      .querySelector<HTMLElement>(".rss-inline-reader-return-container")
      ?.removeClass("rss-inline-reader-return-container");
  };

  private async reopenLastArticle(): Promise<void> {
    const last = this.lastOpenedArticle;

    if (last?.location === "inline") {
      if (this.getReaderViewLocation() !== "inline" || this.inlineArticle) {
        return;
      }
      this.inlineArticle = last.article;
      void this.render();
      return;
    }

    if (last && last.location !== "main") return;

    const lastClosedMainReaderArticle = getLastClosedMainReaderArticle(
      this.app,
    );
    if (lastClosedMainReaderArticle) {
      const feed = this.settings.feeds.find(
        (candidate) => candidate.url === lastClosedMainReaderArticle.feedUrl,
      );
      const article = feed?.items.find(
        (item) => item.guid === lastClosedMainReaderArticle.guid,
      );
      if (!article) return;

      await this.openArticleInNewTab(article);
      return;
    }

    // Sidebar reader locations are not part of the swipe flow.
    if (!last?.leaf) return;
    const { workspace } = this.app;
    if (!workspace.getLeavesOfType(RSS_READER_VIEW_TYPE).includes(last.leaf)) {
      return;
    }
    await workspace.revealLeaf(last.leaf);
    workspace.setActiveLeaf(last.leaf, { focus: true });
  }

  /** Decides drawer vs inline sidebar from the window showing this view. */
  private shouldUseMobileSidebarMode(
    viewportWidth = this.containerEl.win.innerWidth,
  ): boolean {
    return shouldUseMobileSidebarLayout(viewportWidth);
  }

  /**
   * Listens for viewport resizes on the window that currently shows this
   * view, moving the listener when the view has moved to another window.
   */
  private bindViewportResizeListener(): void {
    const win = this.containerEl.win;
    if (this.viewportResizeBinding?.win === win) {
      return;
    }
    this.unbindViewportResizeListener();
    const listener = () => this.handleViewportResizeModeTransition();
    win.addEventListener("resize", listener);
    this.viewportResizeBinding = { win, listener };
    // The new window may be a different width than the old one.
    this.handleViewportResizeModeTransition();
  }

  private unbindViewportResizeListener(): void {
    if (!this.viewportResizeBinding) {
      return;
    }
    const { win, listener } = this.viewportResizeBinding;
    win.removeEventListener("resize", listener);
    this.viewportResizeBinding = null;
  }

  private closeMobileSidebarModal(): void {
    if (!this.mobileSidebarModal) {
      return;
    }
    this.mobileSidebarModal.close();
    this.mobileSidebarModal = null;
  }

  private handleViewportResizeModeTransition(): void {
    const currentMode = this.shouldUseMobileSidebarMode();

    if (this.lastViewportMobileSidebarMode === null) {
      this.lastViewportMobileSidebarMode = currentMode;
      return;
    }

    if (this.lastViewportMobileSidebarMode === currentMode) {
      return;
    }

    this.lastViewportMobileSidebarMode = currentMode;

    if (!currentMode) {
      this.closeMobileSidebarModal();
    }

    this.drawAroundOpenArticle(() => this.render());
  }

  /** Applies the Card press animation setting without a re-render (#1727). */
  public refreshCardPressAnimation(): void {
    this.articleList?.refreshCardPressAnimation();
  }

  private handleToggleSidebar(): void {
    if (this.shouldUseMobileSidebarMode()) {
      this.openMobileSidebar();
      return;
    }
    if (toggleSidebarCollapsed(this.settings)) void this.plugin.saveSettings();
    this.applySidebarCollapsedState();
  }

  /**
   * Collapsed state is purely presentational (CSS class + sidebar width/handle),
   * so toggling it must not rebuild the article list or content area.
   */
  private applySidebarCollapsedState(): void {
    this.containerEl.toggleClass(
      "sidebar-collapsed",
      isSidebarCollapsed(this.settings),
    );
    this.applySidebarWidth();
  }

  // --- Article open/save actions ---
  private async selectArticle(
    article: FeedItem,
    options?: { open?: boolean; keepOrder?: boolean },
  ): Promise<void> {
    if (options?.open && !options.keepOrder) {
      this.readingOrder.capture(this.getFilteredArticles());
    }
    this.selectedArticle = article;
    this.articleList?.setSelectedArticle(article);

    if (options?.open) {
      await this.openSelectedArticle(article);
    }
  }

  private async handleArticleClick(article: FeedItem): Promise<void> {
    await this.selectArticle(article, { open: true });
  }

  /** The articles before and after `item` in the list it was opened from. */
  public getArticleNavigation(item: FeedItem): ArticleNavigation {
    return {
      previous: this.readingOrder.neighbor(item, -1),
      next: this.readingOrder.neighbor(item, 1),
      showImages: this.settings.display.showCoverImage,
      open: (article) => void this.openNeighbor(article),
    };
  }

  /** Opens an article from the Reader, and keeps the list on its page. */
  private async openNeighbor(article: FeedItem): Promise<void> {
    // The list holds copies of the stored articles.
    const index = this.getFilteredArticles().findIndex((listed) =>
      isSameItem(listed, article),
    );
    const page = Math.floor(index / this.getCurrentPageSize()) + 1;
    if (index !== -1 && page !== this.getCurrentPage()) {
      this.handlePageChange(page);
    }
    await this.selectArticle(article, { open: true, keepOrder: true });
  }

  private async openSelectedArticle(article: FeedItem): Promise<void> {
    const readerLocation = this.getReaderViewLocation();
    const shouldForceCardTopAnchor =
      this.settings.viewStyle === "card" &&
      (readerLocation === "left-sidebar" ||
        readerLocation === "right-sidebar" ||
        (readerLocation === "main" && !Platform.isMobile));

    if (!article.read && this.settings.display.autoMarkReadOnOpen) {
      await this.updateArticleStatus(article, { read: true }, false);
    }
    this.lastOpenedReaderLeaf = null;
    await this.openArticleInConfiguredReaderLocation(article);
    this.lastOpenedArticle = {
      article,
      location: readerLocation,
      leaf: this.lastOpenedReaderLeaf,
    };

    if (shouldForceCardTopAnchor) {
      // Clear any stale ref from a previous rapid click.
      this._clearLayoutChangeRef();
      // ResizeObserver + 500ms fallback: sets pendingCardTopAnchor so
      // intermediate render()s don't clobber scroll position.
      this.articleList?.scheduleCardTopAnchorOnResize();
      // layout-change fires after Obsidian fully commits the new panel
      // geometry (post-CSS-transition), ensuring final rects are accurate.
      this.layoutChangeRef = this.app.workspace.on("layout-change", () => {
        this._clearLayoutChangeRef();
        this.articleList?.scrollSelectedCardToTop();
      });
    }
  }

  private _clearLayoutChangeRef(): void {
    if (this.layoutChangeRef) {
      this.app.workspace.offref(this.layoutChangeRef);
      this.layoutChangeRef = null;
    }
  }

  private async openArticleInNewTab(article: FeedItem): Promise<WorkspaceLeaf> {
    const { workspace } = this.app;
    const leaf = workspace.getLeaf(
      Platform.isMobile || this.getReaderViewLocation() === "main-tab"
        ? "tab"
        : "split",
    );
    if (leaf) {
      await leaf.setViewState({
        type: RSS_READER_VIEW_TYPE,
        active: true,
      });
      await workspace.revealLeaf(leaf);
      workspace.setActiveLeaf(leaf, { focus: true });
      this.lastOpenedReaderLeaf = leaf;

      if (leaf.view instanceof ReaderView) {
        const view = leaf.view;
        view.setReturnLeaf(this.leaf);
        const relatedItems = this.getRelatedItems(article);
        const displaying = view.displayItem(article, relatedItems);
        view.focusReaderView();
        await displaying;
      }
    }
    return leaf;
  }

  private async openArticleInSpecificLeaf(
    article: FeedItem,
    leaf: WorkspaceLeaf,
  ): Promise<void> {
    if (leaf) {
      await leaf.setViewState({
        type: RSS_READER_VIEW_TYPE,
        active: true,
      });
      await this.app.workspace.revealLeaf(leaf);
      this.app.workspace.setActiveLeaf(leaf, { focus: true });
      this.lastOpenedReaderLeaf = leaf;

      if (leaf.view instanceof ReaderView) {
        const view = leaf.view;
        view.setReturnLeaf(this.leaf);
        const relatedItems = this.getRelatedItems(article);
        const displaying = view.displayItem(article, relatedItems);
        view.focusReaderView();
        await displaying;
      }
    }
  }

  private getRelatedItems(article: FeedItem): FeedItem[] {
    if (!article.feedUrl) return [];

    const feed = this.settings.feeds.find(
      (f: Feed) => f.url === article.feedUrl,
    );
    if (!feed) return [];

    return feed.items
      .filter((item) => item.guid !== article.guid)
      .sort(
        (a, b) =>
          getEffectiveDateMs(b, this.settings.useFirstSeenDateFallback) -
          getEffectiveDateMs(a, this.settings.useFirstSeenDateFallback),
      )
      .slice(0, 5);
  }

  private handleToggleViewStyle(style: "list" | "card" | "feed"): void {
    this.clearArticleSelection();
    this.settings.viewStyle = style;
    void this.plugin.saveSettings();
    void this.render();
  }

  private async handleArticleUpdate(
    article: FeedItem,
    updates: Partial<FeedItem>,
    shouldRerender = true,
  ): Promise<void> {
    await this.updateArticleStatus(article, updates, shouldRerender);
  }

  private getSavedTemplateForArticle(
    article: FeedItem,
  ): SavedTemplate | undefined {
    return resolveSavedTemplateForArticle(
      article,
      this.settings.feeds ?? [],
      this.settings.articleSaving.savedTemplates || [],
      this.settings.articleSaving.globalDefaultTemplateId,
    );
  }

  /** Default save: the resolved folder and template, with no per-save overrides. */
  private async handleArticleSave(article: FeedItem): Promise<void> {
    if (this.articlesWithSaveDialog.has(article.guid)) {
      new Notice("Finish or cancel the save dialog for this article first.");
      return;
    }
    const file = await this.saveArticleToNote(article, {
      savedTemplate: this.getSavedTemplateForArticle(article),
    });
    if (file) {
      await this.markArticleSaved(article, file.path);
    }
  }

  /**
   * Custom save: the dialog collects the folder, template, and filename pattern.
   * `intent` is the entry the surface showed: a copy must not rewrite the note
   * the article is already associated with (#1948).
   */
  private handleArticleCustomSave(
    article: FeedItem,
    hooks?: CustomSaveHooks,
    intent?: SaveIntent,
  ): void {
    if (this.articlesWithSaveDialog.has(article.guid)) return;
    this.articlesWithSaveDialog.add(article.guid);
    new CustomSaveModal(this.app, article, {
      mode: intent === "copy" ? "copy" : undefined,
      getSettings: () => this.settings,
      getArticleSaver: () => this.saver,
      displayTitle: undefined,
      getSavedTemplateForArticle: (item) =>
        this.getSavedTemplateForArticle(item),
      saveSettings: () => this.plugin.saveSettings(),
      saveArticle: async (item, request) => {
        hooks?.onSavingChange(true);
        try {
          return await this.saveArticleToNote(item, request);
        } finally {
          hooks?.onSavingChange(false);
        }
      },
      onArticleSave: (item) => {
        if (item.savedFilePath) {
          void this.markArticleSaved(item, item.savedFilePath);
        }
      },
      onClose: () => this.articlesWithSaveDialog.delete(article.guid),
    }).open();
  }

  private async saveArticleToNote(
    article: FeedItem,
    options: {
      folder?: string;
      template?: string;
      savedTemplate?: SavedTemplate;
    },
  ): Promise<TFile | null> {
    const { folder, template, savedTemplate } = options;
    const file = await this.saver.saveArticleWithContentPolicy(
      article,
      folder,
      template,
      savedTemplate,
    );
    if (
      resolveSaveVersion(this.settings.articleSaving, savedTemplate) === "rss"
    )
      return file;
    // Propagate restrictedReason if set during save
    if (article.restrictedReason) {
      // Update selectedArticle and inlineArticle if they match
      if (this.selectedArticle && this.selectedArticle.guid === article.guid) {
        this.selectedArticle.restrictedReason = article.restrictedReason;
      }
      if (this.inlineArticle && this.inlineArticle.guid === article.guid) {
        this.inlineArticle.restrictedReason = article.restrictedReason;
      }
    }
    return file;
  }

  private async markArticleSaved(
    article: FeedItem,
    savedFilePath: string,
  ): Promise<void> {
    const shouldRerenderAfterSave = Boolean(
      article.restrictedReason &&
      this.inlineArticle &&
      this.inlineArticle.guid === article.guid,
    );

    await this.updateArticleStatus(
      article,
      {
        saved: true,
        savedFilePath,
        restrictedReason: article.restrictedReason,
      },
      shouldRerenderAfterSave,
    );

    if (!shouldRerenderAfterSave) {
      this.updateArticleSaveButton(article.guid);
      if (
        this.inlineArticle?.guid === article.guid &&
        this.inlineArticle.feedUrl === article.feedUrl
      ) {
        this.applyInlineReaderSaveState(true);
      }
    }
  }

  // --- Article mutation, sync, and persistence ---

  /**
   * The dashboard's manual cover-image fetch (#1314): one page request, the
   * image stored on the item with the marker that records where it came from
   * (#1330), and nothing else about the article changed. Warms the disk cache
   * when image caching is on. Resolves true when an image was stored, so the
   * calling card can rebuild itself.
   *
   * A `quiet` fetch (the header's fetch-all run, #1702) reports its failures
   * through the false result alone, because the run ends with one summary
   * rather than one Notice per card.
   */
  private async handleFetchCoverImage(
    article: FeedItem,
    { quiet = false }: { quiet?: boolean } = {},
  ): Promise<boolean> {
    const result = await this.plugin.fetchPageCoverImage(article.link);
    if (result.status === "found") {
      const stored = await this.updateArticleStatus(
        article,
        { coverImage: result.url, coverImageFromPage: true },
        false,
      );
      if (!stored) {
        // The article is no longer in a feed this dashboard can update; say so
        // rather than leaving the reader with a silent no-op.
        if (!quiet) {
          new Notice("Could not save the cover image on this article.");
        }
        return false;
      }
      // The cache itself decides whether caching is on for this image.
      this.plugin.warmCoverImage(result.url);
      return true;
    }

    const notice = quiet ? null : coverImageFailureNotice(result);
    if (notice) {
      new Notice(notice);
    }
    return false;
  }

  /**
   * Puts the feed's own cover back after a manual fetch replaced it (#1330).
   * Local and offline: the image is recomputed from the fields the item already
   * stores, with the parser's precedence, so no page is requested and no cache
   * is warmed. The marker goes with it, which returns the control to the fetch
   * label — or, when the feed supplies no image, clears the cover so the card
   * goes back to its blank state.
   */
  private async handleRestoreCoverImage(article: FeedItem): Promise<boolean> {
    const feedCover = resolveStoredItemFeedCover(article);
    const stored = await this.updateArticleStatus(
      article,
      { coverImage: feedCover, coverImageFromPage: undefined },
      false,
    );
    if (!stored) {
      // The article is no longer in a feed this dashboard can update.
      new Notice("Could not restore the cover image on this article.");
      return false;
    }
    return true;
  }

  private async updateArticleStatus(
    article: FeedItem,
    updates: Partial<FeedItem>,
    shouldRerender = true,
  ): Promise<boolean> {
    const normalizedUpdates = applyAutomaticArticleTags(
      article,
      updates,
      this.settings,
    );
    const feed =
      this.settings.feeds.find((f: Feed) => f.url === article.feedUrl) ||
      this.settings.feeds.find((f: Feed) =>
        f.items.some((item: FeedItem) => item.guid === article.guid),
      );

    if (!feed) return false;

    const originalArticle = feed.items.find(
      (item: FeedItem) => item.guid === article.guid,
    );

    if (!originalArticle) return false;

    Object.assign(originalArticle, normalizedUpdates);
    Object.assign(article, normalizedUpdates);

    if (
      this.inlineArticle?.guid === originalArticle.guid &&
      this.inlineArticle.feedUrl === feed.url
    ) {
      Object.assign(this.inlineArticle, normalizedUpdates);
    }

    if (normalizedUpdates.tags) {
      originalArticle.tags = normalizedUpdates.tags;
      article.tags = normalizedUpdates.tags;
      if (
        this.inlineArticle?.guid === originalArticle.guid &&
        this.inlineArticle.feedUrl === feed.url
      ) {
        this.inlineArticle.tags = normalizedUpdates.tags;
      }
    }
    this.syncInlineReaderState(normalizedUpdates);

    // Reflect the change in the list, sidebar, and filter counts first. The
    // plugin facade owns persistence and its coalesced queue, so the write is
    // requested after this interaction and never awaited here (#1385).
    if (
      shouldRerender &&
      !this.preservesInlineReaderPosition(normalizedUpdates)
    ) {
      void this.render();
    } else {
      if (
        (normalizedUpdates.tags ||
          normalizedUpdates.read !== undefined ||
          normalizedUpdates.starred !== undefined) &&
        this.sidebar
      ) {
        this.sidebar.render();
      }
      this.syncArticleListAfterUpdate(article, feed);
    }

    try {
      void this.plugin
        .updateArticle(originalArticle.guid, feed.url, normalizedUpdates, false)
        .catch((error: unknown) => {
          console.error("Failed to persist dashboard article update", error);
          new Notice(
            `RSS Dashboard: Failed to save article changes: ${
              error instanceof Error ? error.message : "Unknown error"
            }`,
          );
        });
    } catch (error) {
      console.error("Failed to persist dashboard article update", error);
      new Notice(
        `RSS Dashboard: Failed to save article changes: ${
          error instanceof Error ? error.message : "Unknown error"
        }`,
      );
    }

    return true;
  }

  public applyExternalArticleUpdate(
    articleGuid: string,
    feedUrl: string,
    updates: Partial<FeedItem>,
    shouldRerender = false,
  ): void {
    const feed = this.settings.feeds.find((f) => f.url === feedUrl);
    if (!feed) return;

    const originalArticle = feed.items.find(
      (item) => item.guid === articleGuid,
    );
    if (!originalArticle) return;

    Object.assign(originalArticle, updates);
    if (updates.tags) {
      originalArticle.tags = updates.tags;
    }

    if (
      this.selectedArticle?.guid === articleGuid &&
      this.selectedArticle.feedUrl === feedUrl
    ) {
      Object.assign(this.selectedArticle, updates);
      if (updates.tags) {
        this.selectedArticle.tags = updates.tags;
      }
    }

    if (
      this.inlineArticle?.guid === articleGuid &&
      this.inlineArticle.feedUrl === feedUrl
    ) {
      Object.assign(this.inlineArticle, updates);
      if (updates.tags) this.inlineArticle.tags = updates.tags;
      this.syncInlineReaderState(updates);
      if (updates.saved !== undefined) {
        this.applyInlineReaderSaveState(updates.saved);
      }
    }

    if (shouldRerender && !this.preservesInlineReaderPosition(updates)) {
      void this.render();
      return;
    }

    if (
      (updates.tags ||
        updates.read !== undefined ||
        updates.starred !== undefined) &&
      this.sidebar
    ) {
      this.sidebar.render();
    }

    this.syncArticleListAfterUpdate(originalArticle, feed);
  }

  public setSelectedArticleFromExternal(article: FeedItem): void {
    this.selectedArticle = article;
    this.articleList?.setSelectedArticle(article);
  }

  public setVideoFocusMode(hide: boolean): void {
    const backButton =
      this.containerEl.querySelector<HTMLElement>(
        ".inline-reader-header .rss-reader-back-button",
      ) ?? null;
    this.articleRenderer?.setVideoFocusMode(hide, backButton);
    this.syncInlineVideoFocusChrome(hide);
  }

  /** Apply the chapter-marker setting to an open inline podcast player. */
  public setPodcastChapterMarkers(enabled: boolean): void {
    this.articleRenderer?.setPodcastChapterMarkers(enabled);
  }

  /** Apply the sleep timer band setting to an open inline podcast player. */
  public setPodcastSleepTimerBand(enabled: boolean): void {
    this.articleRenderer?.setPodcastSleepTimerBand(enabled);
  }

  /**
   * In Focus mode an inline video drops the toolbar and title from the
   * inline header and keeps only the back button.
   */
  private syncInlineVideoFocusChrome(
    focusMode: boolean,
    header: HTMLElement | null = this.containerEl.querySelector<HTMLElement>(
      ".inline-reader-header",
    ),
  ): void {
    const isVideo =
      this.inlineArticle !== null &&
      resolveReaderMediaRoute(this.inlineArticle) === "video";
    header?.toggleClass("rss-video-focus", focusMode && isVideo);
  }

  public refreshTagColors(): void {
    refreshTagMultiSelectMenuColors(
      this.containerEl.ownerDocument,
      this.settings,
    );
    refreshTagsDropdownPortalColors(
      this.containerEl.ownerDocument,
      this.settings,
    );
    this.refreshInlineArticleTags();
    this.sidebar?.refreshTagColors();
    this.articleList?.syncVisibleArticlesFromSource((article) =>
      this.findBackingArticleForDisplayItem(article),
    );
    this.articleList?.refreshTagColors();
  }

  /**
   * Brings the open inline Reader's tag chips up to date with the stored
   * article and tag definitions, touching only the chip container so the
   * article body and reading position stay put.
   */
  private refreshInlineArticleTags(): void {
    const inline = this.inlineArticle;
    if (!inline) return;

    const backing = this.findBackingArticleForDisplayItem(inline);
    const source = backing ?? inline;
    inline.tags = (source.tags ?? []).map((tag) => ({ ...tag }));

    const header = this.containerEl.querySelector<HTMLElement>(
      ".inline-reader-content .rss-reader-article-header",
    );
    if (header) {
      renderReaderTagChips(header, inline.tags, this.settings);
    }
    this.articleRenderer?.setVideoTags(inline.tags);
  }

  private syncInlineReaderState(updates: Partial<FeedItem>): void {
    const inline = this.inlineArticle;
    if (!inline) return;

    if (updates.read !== undefined) {
      const readButton = this.containerEl.querySelector<HTMLElement>(
        ".inline-reader-header .rss-reader-read-toggle",
      );
      if (readButton) {
        syncReaderReadButton(readButton, inline.read);
        setTooltip(readButton, inline.read ? "Mark as unread" : "Mark as read");
      }
    }

    if (updates.starred !== undefined) {
      const starButton = this.containerEl.querySelector<HTMLElement>(
        ".inline-reader-header .rss-reader-star-toggle",
      );
      if (starButton) syncReaderStarButton(starButton, inline.starred);
    }

    if (updates.tags !== undefined) {
      this.refreshInlineArticleTags();
    }
  }

  private preservesInlineReaderPosition(updates: Partial<FeedItem>): boolean {
    const updateKeys = Object.keys(updates);
    const stateKeys = new Set(["read", "starred", "tags"]);
    return (
      this.inlineArticle !== null &&
      updateKeys.length > 0 &&
      updateKeys.every((key) => stateKeys.has(key)) &&
      (updates.read !== undefined ||
        updates.starred !== undefined ||
        updates.tags !== undefined)
    );
  }

  private syncArticleListAfterUpdate(article: FeedItem, feed: Feed): void {
    if (!this.articleList) {
      return;
    }

    const keywordDecision = KeywordFilterService.evaluateForArticle(
      article,
      this.findFeedForArticle(article, this.buildFeedUrlIndex()),
      this.ensureKeywordRules(),
    );
    const isInScope = createFeedScopePredicate(this.getArticleScopeState());
    const feedInScope = isInScope(feed);
    if (
      !feedInScope ||
      !this.matchesArticleEligibility(article, keywordDecision.included)
    ) {
      // Scope pools use the backing feed URL; keep the existing display
      // identity for status/keyword removals within the current feed.
      const removalFeedUrl = feedInScope ? article.feedUrl : feed.url;
      const removedSelection = this.isSelectedArticle(article, feed.url);
      // The neighbour comes from the order on screen, so it must be read
      // before the row leaves the list (#1468).
      const neighbour = removedSelection
        ? this.articleList.getRenderedNeighbour(article.guid, removalFeedUrl)
        : null;
      if (removedSelection) this.moveSelectionTo(neighbour);
      this.articleList.removeArticleInPlace(article.guid, removalFeedUrl);
      this.reconcilePageAfterInPlaceRemoval(removedSelection && !neighbour);
      this.refreshFilterStatusBarOnly();
      return;
    }

    if (!this.articleList.hasArticle(article.guid, article.feedUrl)) {
      const inserted = this.articleList.insertArticleInPlace(
        article,
        this.settings.articleSort,
      );

      if (!inserted) {
        const filtered = this.getFilteredArticles();
        const pageSize = this.getCurrentPageSize();
        const currentPage = this.getCurrentPage();
        const pagePagination = computePagination({
          totalItems: filtered.length,
          pageSize,
          requestedPage: currentPage,
        });
        const articlesForPage = filtered.slice(
          pagePagination.startIdx,
          pagePagination.endIdx,
        );
        this.articleList.refilter(
          new Set(this.activeStatusFilters),
          new Set(this.activeTagFilters),
          this.filterLogic,
          articlesForPage,
          pagePagination.currentPage,
          pagePagination.totalPages,
          pageSize,
          filtered.length,
        );
      }

      this.refreshFilterStatusBarOnly();
      return;
    }

    this.articleList.updateArticleInPlace(article);
    this.refreshFilterStatusBarOnly();
  }

  /**
   * A row that leaves the filtered list can empty the current page or remove
   * the last page. Clamp the page the way a pagination render would, and
   * rebuild only for those boundary cases, so an ordinary in-place removal
   * keeps its animation (#1385). The rebuild recomputes the empty state and
   * the page footer for the smaller result set.
   */
  private reconcilePageAfterInPlaceRemoval(
    selectLastOfClampedPage = false,
  ): void {
    if (!this.articleList) return;

    const filtered = this.getFilteredArticles();
    const pageSize = this.getCurrentPageSize();
    const currentPage = this.getCurrentPage();
    const pagination = computePagination({
      totalItems: filtered.length,
      pageSize,
      requestedPage: currentPage,
    });

    const pageEmptied = pagination.currentPage !== currentPage;
    const listEmptied = filtered.length === 0;
    const pageGone = currentPage > pagination.totalPages;
    // A total that happens to be a page multiple is not itself a boundary:
    // page 1 can lose a row and still have rows. Rebuild only when the page
    // emptied, the list emptied, or the current page no longer exists (#1380).
    if (!pageEmptied && !listEmptied && !pageGone) return;

    if (pageEmptied) {
      this.setCurrentPageState(pagination.currentPage);
      if (selectLastOfClampedPage) {
        // The removed card was the page's only row, so there was no rendered
        // neighbour; the previous page's last article is the nearest one.
        const pageArticles = filtered.slice(
          pagination.startIdx,
          pagination.endIdx,
        );
        this.moveSelectionTo(pageArticles[pageArticles.length - 1] ?? null);
      }
    }
    // The list is hidden while an Inline Reader article is open. Its page
    // metadata and selection are already updated above; rebuilding the whole
    // Dashboard here would recreate the article body and lose its position.
    if (this.inlineArticle) return;
    // The rebuild below replaces the list. Remember whether the keyboard user
    // was in it and hand focus back to the dashboard afterwards, never to a
    // card's inner control (#1387, #1468).
    const hadFocus = captureArticleListFocus(this.containerEl);
    void this.render();
    restoreArticleListFocus(this.containerEl, hadFocus);
  }

  /**
   * Moves the selection off a card that left the list without opening
   * anything. `null` clears it, so no hidden article can be acted on (#1468).
   */
  private moveSelectionTo(article: FeedItem | null): void {
    this.selectedArticle = article;
    this.articleList?.setSelectedArticle(article);
    this.selectionAdvancedByRemoval = { next: article };
  }

  private markPageArticlesAsRead(
    currentPageArticles: readonly FeedItem[],
    previousPage: number,
    previousTotalPages: number,
    pageSize: number,
    previousTotalArticles: number,
  ): void {
    if (!this.articleList) {
      return;
    }

    const updatedArticles: FeedItem[] = [];
    const changes: ArticleStateChange[] = [];
    currentPageArticles.forEach((article) => {
      if (article.read) {
        return;
      }

      const originalArticle = this.findBackingArticleForDisplayItem(article);
      if (!originalArticle || originalArticle.read) {
        return;
      }

      originalArticle.read = true;
      article.read = true;
      updatedArticles.push(article);
      const feed = this.findFeedForBackingArticle(article, originalArticle);
      if (feed) {
        changes.push({
          feedUrl: feed.url,
          guid: originalArticle.guid,
          changes: { read: true },
        });
      }
    });

    if (updatedArticles.length === 0) {
      new Notice("No unread items on current page");
      return;
    }

    if (
      this.inlineArticle &&
      updatedArticles.some(
        (article) =>
          article.guid === this.inlineArticle?.guid &&
          article.feedUrl === this.inlineArticle.feedUrl,
      )
    ) {
      this.inlineArticle.read = true;
      this.syncInlineReaderState({ read: true });
    }

    void this.plugin.queueArticleStateSave(changes);

    const filtered = this.getFilteredArticles();
    const pagination = computePagination({
      totalItems: filtered.length,
      pageSize,
      requestedPage: previousPage,
    });
    if (pagination.currentPage !== previousPage) {
      this.setCurrentPageState(pagination.currentPage);
    }

    const nextPageArticles = filtered.slice(
      pagination.startIdx,
      pagination.endIdx,
    );
    const currentPageGuids = currentPageArticles.map((article) => article.guid);
    const nextPageGuids = nextPageArticles.map((article) => article.guid);
    const pageCompositionChanged =
      currentPageGuids.length !== nextPageGuids.length ||
      currentPageGuids.some((guid, index) => guid !== nextPageGuids[index]);
    const paginationChanged =
      pagination.currentPage !== previousPage ||
      pagination.totalPages !== previousTotalPages ||
      filtered.length !== previousTotalArticles;

    if (!pageCompositionChanged && !paginationChanged) {
      if (this.sidebar) {
        this.sidebar.render();
      }
      updatedArticles.forEach((article) => {
        this.articleList.updateArticleInPlace(article);
      });
      this.refreshFilterStatusBarOnly();
      new Notice(`Marked ${updatedArticles.length} items as read`);
      return;
    }

    if (this.sidebar) {
      this.sidebar.render();
    }
    this.articleList.refilter(
      new Set(this.activeStatusFilters),
      new Set(this.activeTagFilters),
      this.filterLogic,
      nextPageArticles,
      pagination.currentPage,
      pagination.totalPages,
      pageSize,
      filtered.length,
    );
    this.refreshFilterStatusBarOnly();
    new Notice(`Marked ${updatedArticles.length} items as read`);
  }

  private markCurrentPageAsRead(): void {
    if (this.plugin.isStorageWriteBlocked ?? this.plugin.isReadOnlyStorage)
      return;
    if (!this.articleList) {
      return;
    }

    const filtered = this.getFilteredArticles();
    const pageSize = this.getCurrentPageSize();
    const requestedPage = this.getCurrentPage();
    const pagination = computePagination({
      totalItems: filtered.length,
      pageSize,
      requestedPage,
    });

    if (pagination.currentPage !== requestedPage) {
      this.setCurrentPageState(pagination.currentPage);
    }

    // The rows on screen: a row that left the page in place is not refilled.
    const currentPageArticles =
      this.articleList.getArticles?.() ??
      filtered.slice(pagination.startIdx, pagination.endIdx);

    this.markPageArticlesAsRead(
      currentPageArticles,
      pagination.currentPage,
      pagination.totalPages,
      pageSize,
      filtered.length,
    );
  }

  private findBackingArticleForDisplayItem(article: FeedItem): FeedItem | null {
    if (this.currentFeed) {
      const currentFeedMatch = this.currentFeed.items.find(
        (item) => item.guid === article.guid,
      );
      if (currentFeedMatch) {
        return currentFeedMatch;
      }
    }

    if (article.feedUrl) {
      const feed = this.settings.feeds.find((f) => f.url === article.feedUrl);
      const feedMatch = feed?.items.find((item) => item.guid === article.guid);
      if (feedMatch) {
        return feedMatch;
      }
    }

    for (const feed of this.settings.feeds) {
      const match = feed.items.find((item) => item.guid === article.guid);
      if (match) {
        return match;
      }
    }

    return null;
  }

  private openViewingFiltersMenu(opener?: HTMLElement): void {
    const root = this.containerEl ?? activeDocument.body;

    const trigger =
      root.querySelector<HTMLElement>(
        ".rss-dashboard-mobile-filter-button.rss-dashboard-filter-trigger",
      ) ??
      root.querySelector<HTMLElement>(
        ".rss-dashboard-multi-filter-btn.rss-dashboard-filter-trigger",
      ) ??
      root.querySelector<HTMLElement>(".rss-dashboard-filter-trigger");

    if (trigger && opener) {
      openFilterMenuFrom(trigger, opener);
    } else {
      trigger?.click();
    }
  }

  private getViewFilterReasonLabel(): string | null {
    const specialFolderLabels: Record<string, string> = {
      unread: "the Unread view filter",
      read: "the Read view filter",
      starred: "the Starred view filter",
      saved: "the Saved view filter",
      videos: "the Videos view filter",
      podcasts: "the Podcasts view filter",
    };

    if (this.currentFolder && specialFolderLabels[this.currentFolder]) {
      return specialFolderLabels[this.currentFolder] ?? null;
    }

    if (
      this.activeStatusFilters.size === 1 &&
      this.activeTagFilters.size === 0
    ) {
      const [statusFilter] = Array.from(this.activeStatusFilters);
      if (!statusFilter) {
        return null;
      }
      const statusLabel =
        statusFilter.charAt(0).toUpperCase() + statusFilter.slice(1);
      return `the ${statusLabel} view filter`;
    }

    if (
      this.activeStatusFilters.size === 0 &&
      this.activeTagFilters.size === 1
    ) {
      const [tagFilter] = Array.from(this.activeTagFilters);
      return `the "${tagFilter}" tag filter`;
    }

    if (this.activeStatusFilters.size > 0 || this.activeTagFilters.size > 0) {
      return "the current view filters";
    }

    if (this.selectedTags.length === 1) {
      return this.selectedTags[0] === STARRED_FILTER
        ? "the Starred filter"
        : `the "${this.selectedTags[0]}" tag filter`;
    }

    if (this.selectedTags.length > 1) {
      return "the current tag filters";
    }

    return null;
  }

  /**
   * Checks if an item matches all active filters (sidebar tag/folder, header multi-filters, age filter).
   */
  private matchesFilters(
    item: FeedItem,
    options: {
      ignoreDashboardMultiFilters?: boolean;
      ignoreAgeFilter?: boolean;
    } = {},
  ): boolean {
    return matchesArticleFilters(
      item,
      {
        selectedTags: this.selectedTags,
        currentFolder: this.currentFolder,
        activeStatusFilters: this.activeStatusFilters,
        activeTagFilters: this.activeTagFilters,
        filterLogic: this.filterLogic,
        settings: this.settings,
      },
      options,
    );
  }

  private computeDashboardMultiFilterCounts(
    keywordFilteredArticles: FeedItem[],
  ): { shown: number; filteredOut: number; total: number } {
    let total = 0;
    let shown = 0;

    for (const item of keywordFilteredArticles) {
      if (this.matchesFilters(item, { ignoreDashboardMultiFilters: true })) {
        total++;
      }
      if (this.matchesFilters(item)) {
        shown++;
      }
    }

    const result = {
      shown,
      total,
      filteredOut: Math.max(0, total - shown),
    };

    this.dashboardMultiFilterCounts = result;
    return result;
  }

  public updateArticleSaveButton(articleGuid: string): void {
    const articleEl = activeDocument.getElementById(`article-${articleGuid}`);
    if (articleEl) {
      const saveButton = articleEl.querySelector(".rss-dashboard-save-toggle");
      if (saveButton?.instanceOf(HTMLElement)) {
        saveButton.classList.add("saved");
        // The same saved-state name the footer control is built with (#1467),
        // including the binding's hint; this path writes it outside the list's
        // in-place sync.
        setTooltip(
          saveButton,
          withBindingHint(SAVED_ARTICLE_TOOLTIP, "save-article"),
        );
      }
    }
  }

  /**
   * Applies the saved state to the inline Reader header's save control without
   * a full re-render. The control's accessible name changes with that state, so
   * find it by its action hook rather than by its tooltip text.
   */
  private applyInlineReaderSaveState(saved: boolean): void {
    const article = this.inlineArticle;
    if (!article) return;
    const buttons = this.containerEl.querySelectorAll<HTMLButtonElement>(
      ".inline-reader-header [role='toolbar'] button",
    );
    // Identify the control by its action hook, not its state-dependent tooltip.
    const saveButton = Array.from(buttons).find(
      (button) => getIconButtonAction(button) === "save",
    );
    if (!saveButton) return;
    saveButton.classList.toggle("saved", saved);
    setTooltip(
      saveButton,
      saved ? SAVED_ARTICLE_TOOLTIP : this.getInlineReaderSaveTooltip(article),
    );
  }

  /** The inline Reader's save tooltip, naming the version its save will write (#1184). */
  private getInlineReaderSaveTooltip(article: FeedItem): string {
    return saveVersionTooltip(
      resolveSaveVersion(
        this.settings.articleSaving,
        this.getSavedTemplateForArticle(article),
      ),
    );
  }

  showEditFeedModal(
    feed: Feed,
    options?: {
      expandSection?: "per-feed" | "rules";
      highlightSection?: "per-feed" | "rules";
    },
  ): void {
    this.sidebar.showEditFeedModal(feed, options);
  }

  /**
   * Refresh only the status bar and the data warnings without rebuilding the
   * articles list. This preserves current scroll position while keeping counts
   * and chips in sync with latest settings.
   */
  refreshFilterStatusBarOnly(filtered?: FeedItem[]): void {
    // The inline article view, the queue and Discover have no status bar;
    // render() adds it back when the list returns.
    if (this.inlineArticle || this.isQueueOpen() || this.isDiscoverOpen()) {
      return;
    }

    const contentContainer = this.containerEl.querySelector<HTMLElement>(
      ".rss-dashboard-content",
    );
    if (!contentContainer) return;

    const articlesContainer = contentContainer.querySelector<HTMLElement>(
      ".rss-dashboard-articles",
    );
    if (!articlesContainer) return;

    const allFilteredArticles = filtered ?? this.getFilteredArticles();
    this.computeHighlightMatchCounts(allFilteredArticles);
    const { articlesForPage } = this.getCurrentPageResults(allFilteredArticles);
    this.renderDashboardStatusBar(
      articlesContainer,
      this.getArticleSearchMatchCount(allFilteredArticles, articlesForPage),
    );
    this.refreshDataAlerts(contentContainer, articlesContainer);
  }

  private refreshDataAlerts(
    contentContainer: HTMLElement,
    articlesContainer: HTMLElement,
  ): void {
    contentContainer.querySelector(".rss-dashboard-data-alerts")?.remove();
    this.renderDataAlerts(contentContainer);
    const alerts = contentContainer.querySelector(".rss-dashboard-data-alerts");
    if (!alerts) return;
    contentContainer.prepend(alerts);
    this.pinNotices(contentContainer, articlesContainer);
    contentContainer
      .querySelector(".rss-dashboard-selection-bar, .rss-dashboard-undo-bar")
      ?.before(alerts);
  }

  private currentSidebarOptions(): SidebarOptions {
    return {
      currentFolder: this.currentFolder,
      currentFeed: this.currentFeed,
      selectedTags: this.selectedTags,
      tagsCollapsed: this.tagsCollapsed,
      collapsedFolders: this.collapsedFolders,
      selectedFolders: this.selectedFolders,
      selectedFeeds: this.selectedFeeds,
    };
  }

  refreshSidebarOnly(): void {
    this.settings = this.plugin.settings;
    const sidebarOptions = this.currentSidebarOptions();
    // On mobile the visible sidebar is the navigation drawer's own instance,
    // so refresh status and the current selection have to reach it while the
    // drawer stays open.
    this.mobileSidebarModal?.refreshSidebar(sidebarOptions);
    if (!this.sidebar) return;

    this.sidebar.clearFolderPathCache();
    this.sidebar["options"] = sidebarOptions;
    this.sidebar["settings"] = this.settings;
    this.sidebar.render();

    if (this.sidebarContainer && !isSidebarCollapsed(this.settings)) {
      this.applySidebarWidth();
      this.setupSidebarResize();
    }
  }

  /**
   * Applies refresh-status changes to the sidebar rows in place. Unlike
   * refreshSidebarOnly(), this keeps the scrolling element, so a status tick
   * during a refresh never interrupts the user's scroll.
   */
  refreshSidebarStatusOnly(changedFeedUrls?: ReadonlySet<string>): void {
    this.settings = this.plugin.settings;
    this.mobileSidebarModal?.refreshSidebarStatus(changedFeedUrls);
    if (!this.sidebar) return;

    this.sidebar["settings"] = this.settings;
    this.sidebar.refreshStatusInPlace(changedFeedUrls);
  }

  refreshGlobalRefreshProgressOnly(): void {
    this.sidebar?.refreshGlobalRefreshProgressOnly();
    this.mobileSidebarModal?.refreshGlobalRefreshProgressOnly();
  }

  refresh(): void {
    this.settings = this.plugin.settings;
    // A refresh runs on a timer and when the app comes back to the foreground,
    // so it can re-render under an open menu with nobody having touched it. The
    // menu a render rebuilds is closed, so reopen it afterwards; focus is left
    // alone, because pulling it back into the search field would raise a phone's
    // keyboard with no gesture to explain it (#1977).
    const menuWasOpen = this.isArticleSearchMenuOpen();
    this.drawAroundOpenArticle(() =>
      this.renderPreservingArticleScroll(undefined, true),
    );
    // render() draws only the inline sidebar; an open drawer has its own (#2220).
    this.mobileSidebarModal?.refreshSidebar(this.currentSidebarOptions());
    if (menuWasOpen) this.reopenArticleSearchMenu();
  }

  /** Runs a redraw nobody asked for; an open article stays (#2406, #2410). */
  private drawAroundOpenArticle(draw: () => void): void {
    this.keepsOpenArticle = true;
    try {
      draw();
    } finally {
      this.keepsOpenArticle = false;
    }
  }

  /** Offers articles that arrived after the list was drawn (#2364). */
  offerLateArticles(): void {
    this.updateLateArticlesButton();
  }

  /** Redraws, unless late articles wait for the user to ask for them. */
  refreshUnlessOffering(): void {
    this.settings = this.plugin.settings;
    if (this.updateLateArticlesButton() === 0) {
      this.refresh();
      return;
    }
    this.refreshSidebarOnly();
    this.refreshFilterStatusBarOnly();
  }

  /** Counts the late articles that this list would show; returns the count. */
  private updateLateArticlesButton(): number {
    const count = this.drawnArticles.hasAllOf(this.settings.feeds)
      ? 0
      : this.buildFilteredArticles().filter(
          (article) => !this.drawnArticles.has(article),
        ).length;
    const articlesContainer = this.containerEl.querySelector<HTMLElement>(
      ".rss-dashboard-articles",
    );
    if (articlesContainer) {
      updateLateArticlesButton(articlesContainer, count, () =>
        this.showLateArticles(),
      );
    }
    return count;
  }

  /** Newest first, the new articles are at the top of the first page. */
  private showLateArticles(): void {
    if (this.settings.articleSort === "oldest") {
      this.renderPreservingArticleScroll();
    } else {
      this.setCurrentPageState(1);
      this.renderPreservingArticleScroll({ anchor: null, scrollTop: 0 });
    }
    this.focusArticleMenu();
  }

  private captureArticleScrollSnapshot(): ArticleScrollSnapshot | null {
    const articlesContainer = this.containerEl.querySelector<HTMLElement>(
      ".rss-dashboard-articles",
    );
    if (!articlesContainer) return null;
    return {
      anchor: captureArticleScrollAnchor(articlesContainer),
      scrollTop: articlesContainer.scrollTop,
    };
  }

  /**
   * Re-renders the dashboard while keeping the article list where the reader
   * left it (#1855, #2141). render() replaces the list's scroll container, so
   * remember the reader's place before it goes and put it back in the frame
   * after. A full refresh leaves a selected article's own position alone
   * (`selectedArticleWins`); selection, tag removal and undo do not, because an
   * article opened earlier may be far from where the reader is now. A second
   * render before the frame reuses the first capture, because the live container is
   * already back at the top. A pending capture is only reused by the render
   * that follows it, so one held across a frame the document never delivered
   * (hidden tab or popout) cannot outlive an intervening plain render.
   * `snapshot` is the place to restore when the caller already changed the
   * list in place before re-rendering.
   */
  private renderPreservingArticleScroll(
    snapshot?: ArticleScrollSnapshot | null,
    selectedArticleWins = false,
  ): void {
    const pendingIsCurrent =
      this.pendingArticleScroll !== null &&
      this.pendingArticleScroll.renderGeneration === this.renderGeneration;
    if (selectedArticleWins && this.selectedArticle) {
      this.pendingArticleScroll = null;
    } else if (!pendingIsCurrent) {
      const captured =
        snapshot === undefined ? this.captureArticleScrollSnapshot() : snapshot;
      this.pendingArticleScroll = captured && {
        ...captured,
        renderGeneration: this.renderGeneration,
        restoreAttempt: 0,
      };
    }
    const pending = this.pendingArticleScroll;
    this.render();
    if (pending === null) return;
    pending.renderGeneration = this.renderGeneration;
    const generation = this.renderGeneration;
    const attempt = ++pending.restoreAttempt;

    window.requestAnimationFrame(() => {
      if (
        this.pendingArticleScroll !== pending ||
        pending.restoreAttempt !== attempt ||
        this.renderGeneration !== generation
      ) {
        return;
      }
      this.pendingArticleScroll = null;
      const articlesContainer = this.containerEl.querySelector<HTMLElement>(
        ".rss-dashboard-articles",
      );
      if (articlesContainer) {
        restoreArticleScrollAnchor(
          articlesContainer,
          pending.anchor,
          pending.scrollTop,
        );
      }
    });
  }

  async onClose(): Promise<void> {
    if (this.cancelWaitForArticles) {
      this.cancelWaitForArticles();
      this.cancelWaitForArticles = null;
      return;
    }
    this.articleSearchSubmissionId += 1;
    this.articleRegexSearchWorker?.cancel();
    this.clearArticleSelection();
    this.closeInlineTagsDropdown();
    this.closeInlineReaderFormatPortal(true);
    this.find.close();
    this.articleRenderer?.cancelPendingDisplay();
    clearViewReady(this.containerEl);
    this.finishInlineReturnAnimation();
    this.closeMobileSidebarModal();
    this.swipeNavigator?.destroy();
    this.swipeNavigator = null;
    this.unbindViewportResizeListener();
    this.lastViewportMobileSidebarMode = null;
    this.pendingArticleScroll = null;

    if (this.scheduledRenderTimeout !== null) {
      window.clearTimeout(this.scheduledRenderTimeout);
      this.scheduledRenderTimeout = null;
    }
    if (this.dashboardMultiFiltersSaveTimeout !== null) {
      window.clearTimeout(this.dashboardMultiFiltersSaveTimeout);
      this.dashboardMultiFiltersSaveTimeout = null;
    }
    this.clearCardLayoutRefreshTimeout();
    this.clearCardLayoutSaveTimeout();
    this._clearLayoutChangeRef();
    if (this.dashboardMultiFiltersDirty) {
      this.dashboardMultiFiltersDirty = false;
      await this.plugin.saveSettings();
    }
    // Article-state changes are queued after the interaction, so a close is the
    // last chance to write them before the view's in-memory list goes away
    // (#1380). A partial view double in tests may not expose the facade.
    void this.plugin.flushPendingWrites?.();
    if (this.articleList) {
      this.articleList.destroy();
    }
    this.sidebar?.destroy();
    this.resizeHandle = null;
    this.dashboardContainer = null;
  }

  // --- Layout and resize controls ---
  private setupSidebarResize(): void {
    // Don't setup resize on mobile/tablet
    if (this.shouldUseMobileSidebarMode()) {
      return;
    }

    // Remove existing resize handle if any
    if (this.resizeHandle) {
      this.resizeHandle.remove();
    }

    // Append the resize handle to the LAYOUT container, not the sidebar.
    // The layout container is bounded (overflow: hidden, height: 100%) so the
    // handle's top:0/bottom:0 spans the full visible panel height. Attaching
    // to the sidebar fails because: (a) the sidebar's overflow: hidden clips
    // half the handle's width, cutting the hitbox in half; and (b) when
    // sidebar content is taller than the viewport the handle stops short of
    // the bottom of the panel.
    if (this.dashboardContainer) {
      this.resizeHandle = this.dashboardContainer.createDiv({
        cls: "rss-dashboard-sidebar-resize-handle",
      });
    }

    // Apply saved width
    this.applySidebarWidth();

    // Setup drag handlers using registerDomEvent for proper cleanup
    if (this.resizeHandle) {
      this.registerDomEvent(this.resizeHandle, "mousedown", (e) => {
        this.handleResizeStart(e);
      });
    }
    this.registerDomEvent(activeDocument, "mousemove", (e) => {
      this.handleResizeMove(e);
    });
    this.registerDomEvent(activeDocument, "mouseup", () => {
      this.handleResizeEnd();
    });
  }

  private handleResizeStart(e: MouseEvent): void {
    e.preventDefault();
    this.isResizing = true;
    this.resizeHandle?.addClass("dragging");
    this.dashboardContainer?.addClass("resizing");
  }

  private handleResizeMove(e: MouseEvent): void {
    if (!this.isResizing) return;

    const containerRect = this.containerEl.getBoundingClientRect();
    let newWidth = e.clientX - containerRect.left;

    // Apply constraints
    const minWidth = 200;
    const maxWidth = 500;
    newWidth = Math.max(minWidth, Math.min(maxWidth, newWidth));

    this.settings.sidebarWidth = newWidth;
    this.applySidebarWidth();
  }

  private handleResizeEnd(): void {
    if (!this.isResizing) return;

    this.isResizing = false;
    this.resizeHandle?.removeClass("dragging");
    this.dashboardContainer?.removeClass("resizing");

    // Save width to settings
    void this.plugin.saveSettings();
  }

  private applySidebarWidth(): void {
    if (!this.sidebarContainer) return;

    if (!isSidebarCollapsed(this.settings)) {
      const width = this.settings.sidebarWidth || 310;
      // Drive width/min-width via CSS custom property — avoids direct style.width/minWidth
      setCssProps(this.sidebarContainer, {
        "--rss-sidebar-width": `${width}px`,
      });
      this.sidebarContainer.removeClass("sidebar-hidden");
      // Keep the resize handle pinned to the sidebar's right edge.
      // CSS `transform: translateX(-50%)` on the handle centers it on this
      // position, giving equal hitbox on both sides of the border line.
      if (this.resizeHandle) {
        this.resizeHandle.style.left = `${width}px`;
        this.resizeHandle.removeClass("resize-handle-hidden");
      }
    } else {
      this.sidebarContainer.addClass("sidebar-hidden");
      if (this.resizeHandle) {
        this.resizeHandle.addClass("resize-handle-hidden");
      }
    }
  }

  private async handleUpdateFeed(feed: Feed): Promise<void> {
    try {
      // FreshRSS is the only fetch source for a linked feed (ADR 0054).
      if (await this.plugin.pullLinkedFeed(feed)) {
        void this.render();
        return;
      }

      new Notice(`Updating feed "${feed.title}"...`);

      const finished = await this.plugin.runFeedFetch(
        () => this.plugin.feedParser.parseFeed(feed.url, feed),
        async (updatedFeed) => {
          if (!updatedFeed) return;
          const feedIndex = this.settings.feeds.findIndex(
            (f) => f.url === feed.url,
          );
          if (feedIndex >= 0) {
            this.settings.feeds[feedIndex] = updatedFeed;
            await this.plugin.saveSettings();
          }
        },
      );
      if (!finished) {
        new Notice(
          `Couldn't update "${feed.title}" because an import started.`,
        );
        return;
      }

      void this.render();
      new Notice(`Feed "${feed.title}" updated successfully`);
    } catch (error) {
      new Notice(
        `Error updating feed "${feed.title}": ${error instanceof Error ? error.message : "Unknown error"}`,
      );
    }
  }

  // --- Filter state and refresh affordances ---
  private updateRefreshButtonText(): void {
    if (!this.articleList) return;

    let refreshText = "Refresh all feeds";

    if (this.currentFeed) {
      refreshText = `Refresh feed: "${this.currentFeed.title}"`;
    } else if (
      this.currentFolder &&
      ![
        "read",
        "unread",
        "starred",
        "saved",
        "videos",
        "podcasts",
        QUEUE_SCOPE,
        DISCOVER_SCOPE,
      ].includes(this.currentFolder)
    ) {
      const feedsInFolder = this.settings.feeds.filter((feed) => {
        if (!feed.folder) return false;
        return (
          feed.folder === this.currentFolder ||
          feed.folder.startsWith(this.currentFolder + "/")
        );
      });
      refreshText = `Refresh ${feedsInFolder.length} feed${feedsInFolder.length !== 1 ? "s" : ""} in folder: "${this.currentFolder}"`;
    } else if (this.selectedTags.length > 0) {
      const mode = (this.settings.sidebarTagFilterMode || "or").toUpperCase();
      const feedsWithTags = this.settings.feeds.filter((feed) =>
        feed.items.some((item) => {
          const itemTags = filterTagNames(item);
          return this.selectedTags.some((tag) => itemTags.includes(tag));
        }),
      );
      refreshText = `Refresh ${feedsWithTags.length} feed${feedsWithTags.length !== 1 ? "s" : ""} with tags (${mode}): "${this.selectedTags.map(filterTagLabel).join(", ")}"`;
    } else {
      refreshText = `Refresh all ${this.settings.feeds.length} feeds`;
    }

    this.articleList.updateRefreshButtonText(refreshText);
  }

  private handleSortChange(value: "newest" | "oldest"): void {
    this.settings.articleSort = value;
    void this.plugin.saveSettings();
    void this.render();
  }

  private handleFilterChange(filter: DashboardFilterChange): void {
    if (this.shouldClearArticleSelectionForFilterChange(filter)) {
      this.clearArticleSelection();
    }
    if (filter.type === "batch" && filter.batch) {
      if (this.applyBatchFilterChange(filter.batch)) {
        return;
      }
    } else if (
      filter.type === "card-spacing-live" ||
      filter.type === "card-spacing-commit"
    ) {
      this.applyCardSpacingChange(filter);
      return;
    } else if (filter.type === "logic" && filter.logic) {
      this.filterLogic = filter.logic;
    } else if (filter.type === "status-bar-visibility") {
      this.applyStatusBarVisibility(filter);
      return;
    } else if (filter.type === "bypass-filters") {
      this.applyBypassFilters(filter);
      return;
    } else if (filter.type === "highlights") {
      this.applyHighlightsToggle(filter);
      return;
    } else if (filter.isTag) {
      this.applyTagFilterToggle(filter);
    } else if (filter.checked !== undefined) {
      this.applyStatusFilterToggle(filter);
    } else {
      this.applyAgeFilter(filter);
      return;
    }

    this.refilterAfterFilterChange();
  }

  private shouldClearArticleSelectionForFilterChange(
    filter: DashboardFilterChange,
  ): boolean {
    if (!this.articleSelectionMode) return false;
    if (filter.isTag || filter.checked !== undefined) return true;
    if (filter.type === "age" || filter.type === "logic") return true;
    return Boolean(
      filter.type === "batch" &&
      (filter.batch?.tagFilters ||
        filter.batch?.statusFilters ||
        filter.batch?.logic),
    );
  }

  /** Creates the default global keyword rules when settings lack them. */
  private ensureKeywordRules(): RssDashboardSettings["keywordRules"] {
    // A saved data.json may predate these settings, so guard despite the type.
    this.settings.keywordRules ??= structuredClone(
      DEFAULT_SETTINGS.keywordRules,
    );
    return this.settings.keywordRules;
  }

  /** Creates the default highlight settings when settings lack them. */
  private ensureHighlights(): RssDashboardSettings["highlights"] {
    this.settings.highlights ??= structuredClone(DEFAULT_SETTINGS.highlights);
    return this.settings.highlights;
  }

  /** Rounds a card layout value, then clamps it to 0..max. NaN stays NaN. */
  private clampCardLayoutValue(value: number, max: number): number {
    return Math.max(0, Math.min(max, Math.round(value)));
  }

  /** Returns true when a setting changed and the view was fully re-rendered. */
  private applyBatchFilterChange(
    b: NonNullable<DashboardFilterChange["batch"]>,
  ): boolean {
    if (b.logic) this.filterLogic = b.logic;
    if (b.statusFilters) this.activeStatusFilters = new Set(b.statusFilters);
    if (b.tagFilters) this.activeTagFilters = new Set(b.tagFilters);

    let needsFullRender = false;
    if (b.bypassAll !== undefined) {
      const keywordRules = this.ensureKeywordRules();
      if (keywordRules.bypassAll !== b.bypassAll) {
        keywordRules.bypassAll = b.bypassAll;
        needsFullRender = true;
      }
    }
    if (b.highlightsEnabled !== undefined) {
      const highlights = this.ensureHighlights();
      if (highlights.enabled !== b.highlightsEnabled) {
        highlights.enabled = b.highlightsEnabled;
        needsFullRender = true;
      }
    }
    if (b.statusBarVisible !== undefined) {
      if (this.settings.display.showFilterStatusBar !== b.statusBarVisible) {
        this.settings.display.showFilterStatusBar = b.statusBarVisible;
        needsFullRender = true;
      }
    }
    if (b.listDensity !== undefined) {
      if (this.settings.display.listDensity !== b.listDensity) {
        this.settings.display.listDensity = b.listDensity;
        needsFullRender = true;
      }
    }
    if (b.cardColumnsPerRow !== undefined) {
      const nextCardColumnsPerRow = this.clampCardLayoutValue(
        b.cardColumnsPerRow,
        6,
      );
      if (this.settings.display.cardColumnsPerRow !== nextCardColumnsPerRow) {
        this.settings.display.cardColumnsPerRow = nextCardColumnsPerRow;
        needsFullRender = true;
      }
    }
    if (b.cardSpacing !== undefined) {
      const nextCardSpacing = this.clampCardLayoutValue(b.cardSpacing, 40);
      if (this.settings.display.cardSpacing !== nextCardSpacing) {
        this.settings.display.cardSpacing = nextCardSpacing;
        needsFullRender = true;
      }
    }

    if (needsFullRender) {
      void this.plugin.saveSettings();
      void this.render();
    }
    return needsFullRender;
  }

  private applyCardSpacingChange(filter: DashboardFilterChange): void {
    const nextCardSpacing = this.clampCardLayoutValue(Number(filter.value), 40);
    if (!Number.isFinite(nextCardSpacing)) {
      return;
    }

    if (this.settings.display.cardSpacing !== nextCardSpacing) {
      this.settings.display.cardSpacing = nextCardSpacing;
    }

    this.articleList?.updateCardSpacingLayout(nextCardSpacing);

    if (filter.type === "card-spacing-live") {
      this.scheduleCardLayoutRefresh();
      this.scheduleCardLayoutSave();
    } else {
      this.clearCardLayoutRefreshTimeout();
      this.articleList?.refreshCardTagLayout();
      this.clearCardLayoutSaveTimeout();
      void this.plugin.saveSettings();
    }
  }

  private applyStatusBarVisibility(filter: DashboardFilterChange): void {
    this.settings.display.showFilterStatusBar = filter.checked ?? true;
    void this.plugin.saveSettings();
    void this.render();
  }

  private applyBypassFilters(filter: DashboardFilterChange): void {
    this.ensureKeywordRules().bypassAll = filter.checked ?? false;
    void this.plugin.saveSettings();
    void this.render();
  }

  private applyHighlightsToggle(filter: DashboardFilterChange): void {
    // Highlights toggle - requires saving settings and full re-render
    this.ensureHighlights().enabled = filter.checked ?? false;
    void this.plugin.saveSettings();
    void this.render();
  }

  private applyTagFilterToggle(filter: DashboardFilterChange): void {
    if (filter.checked) {
      this.activeTagFilters.add(filter.type);
    } else {
      this.activeTagFilters.delete(filter.type);
    }
  }

  private applyStatusFilterToggle(filter: DashboardFilterChange): void {
    const filterType = filter.type.toLowerCase();
    if (filter.checked) {
      this.activeStatusFilters.add(filterType);
    } else {
      this.activeStatusFilters.delete(filterType);
    }
  }

  private applyAgeFilter(filter: DashboardFilterChange): void {
    // Age filter - requires saving settings and full re-render
    this.settings.articleFilter = {
      type: filter.type as
        "age" | "read" | "unread" | "starred" | "saved" | "none",
      value: filter.value,
    };
    void this.plugin.saveSettings();
    void this.render();
  }

  private refilterAfterFilterChange(): void {
    this.schedulePersistDashboardMultiFilters();

    // For status/tag/logic changes, do a partial re-render
    // so the filter menu stays open
    if (this.articleList) {
      // Typically we want to reset to page 1 when filters change
      this.setCurrentPageState(1);

      const filtered = this.getFilteredArticles();
      const pageSize = this.getCurrentPageSize();
      const currentPage = this.getCurrentPage();
      const pagePagination = computePagination({
        totalItems: filtered.length,
        pageSize,
        requestedPage: currentPage,
      });

      const articlesForPage = filtered.slice(
        pagePagination.startIdx,
        pagePagination.endIdx,
      );

      this.articleList.refilter(
        new Set(this.activeStatusFilters),
        new Set(this.activeTagFilters),
        this.filterLogic,
        articlesForPage,
        pagePagination.currentPage,
        pagePagination.totalPages,
        pageSize,
        filtered.length,
      );
      this.refreshFilterStatusBarOnly();
      this.scheduleHeaderTitleRefresh();
    }
  }

  private scheduleHeaderTitleRefresh(): void {
    if (!this.articleList) {
      return;
    }

    if (this.headerTitleRefreshTimeout !== null) {
      window.clearTimeout(this.headerTitleRefreshTimeout);
    }

    // Apply triggers multiple handleFilterChange() calls back-to-back. Coalesce
    // them into a single header title update after the batch completes.
    this.headerTitleRefreshTimeout = window.setTimeout(() => {
      this.headerTitleRefreshTimeout = null;
      if (!this.articleList) {
        return;
      }
      if (typeof this.articleList.updateHeaderTitle !== "function") {
        return;
      }
      const titleInfo = this.getArticlesTitleInfo();
      this.articleList.updateHeaderTitle(titleInfo.title, titleInfo.tooltip);
    }, 0);
  }

  private schedulePersistDashboardMultiFilters(): void {
    this.settings.dashboardMultiFilters = {
      statusFilters: Array.from(this.activeStatusFilters),
      tagFilters: Array.from(this.activeTagFilters),
      logic: this.filterLogic,
    };

    this.dashboardMultiFiltersDirty = true;
    if (this.dashboardMultiFiltersSaveTimeout !== null) {
      window.clearTimeout(this.dashboardMultiFiltersSaveTimeout);
    }

    this.dashboardMultiFiltersSaveTimeout = window.setTimeout(() => {
      this.dashboardMultiFiltersSaveTimeout = null;
      if (!this.dashboardMultiFiltersDirty) {
        return;
      }
      this.dashboardMultiFiltersDirty = false;
      void this.plugin.saveSettings();
    }, 150);
  }

  private scheduleCardLayoutRefresh(): void {
    this.clearCardLayoutRefreshTimeout();
    this.cardLayoutRefreshTimeout = window.setTimeout(() => {
      this.cardLayoutRefreshTimeout = null;
      this.articleList?.refreshCardTagLayout();
    }, RssDashboardView.CARD_LAYOUT_RELAYOUT_DELAY_MS);
  }

  private clearCardLayoutRefreshTimeout(): void {
    if (this.cardLayoutRefreshTimeout !== null) {
      window.clearTimeout(this.cardLayoutRefreshTimeout);
      this.cardLayoutRefreshTimeout = null;
    }
  }

  private async waitForAnimationFrames(count = 1): Promise<void> {
    for (let index = 0; index < count; index += 1) {
      await new Promise<void>((resolve) => {
        if (typeof window.requestAnimationFrame === "function") {
          window.requestAnimationFrame(() => resolve());
          return;
        }

        window.setTimeout(resolve, 0);
      });
    }
  }

  private getReaderViewLocation(): ReaderViewLocation {
    const location = this.settings.readerViewLocation;
    if (
      Platform.isMobile &&
      (location === "left-sidebar" ||
        location === "right-sidebar" ||
        location === "main-tab")
    ) {
      return "main";
    }
    if (
      location === "left-sidebar" ||
      location === "right-sidebar" ||
      location === "inline" ||
      location === "main-tab"
    ) {
      return location;
    }
    return "main";
  }

  private getSavedArticleOpenLocation(): ViewLocation {
    const location = this.settings.savedArticleOpenLocation;
    if (
      location === "left-sidebar" ||
      location === "right-sidebar" ||
      location === "inline"
    ) {
      return location;
    }
    return "main";
  }

  /**
   * `getLeftLeaf(false)` and `getRightLeaf(false)` open a new tab each call.
   * Every extra Reader tab keeps its own video player playing and saving into
   * the same item, so a stale player overwrites the newer position (#1236).
   * A Reader already in that sidebar is reused, unless `excluded` names it.
   */
  private getConfiguredReaderLeaf(
    excluded: WorkspaceLeaf[] = [],
  ): WorkspaceLeaf | null {
    const { workspace } = this.app;
    const readerLeaves = workspace.getLeavesOfType(RSS_READER_VIEW_TYPE);
    const readerIn = (split: unknown): WorkspaceLeaf | undefined =>
      readerLeaves.find(
        (leaf) => !excluded.includes(leaf) && leaf.getRoot() === split,
      );

    switch (this.getReaderViewLocation()) {
      case "left-sidebar":
        return readerIn(workspace.leftSplit) ?? workspace.getLeftLeaf(false);
      case "right-sidebar":
        return readerIn(workspace.rightSplit) ?? workspace.getRightLeaf(false);
      case "inline":
        return null;
      case "main-tab":
        return workspace.rootSplit
          ? (readerIn(workspace.rootSplit) ?? null)
          : null;
      default:
        return readerLeaves.find((leaf) => !excluded.includes(leaf)) ?? null;
    }
  }

  private getConfiguredSavedArticleLeaf(
    location: ViewLocation,
  ): WorkspaceLeaf | null {
    const { workspace } = this.app;

    switch (location) {
      case "left-sidebar":
        return workspace.getLeftLeaf(false);
      case "right-sidebar":
        return workspace.getRightLeaf(false);
      case "inline":
        return null;
      default:
        return workspace.getLeaf("split");
    }
  }

  private async getPodcastPlayingReaderLeaves(): Promise<WorkspaceLeaf[]> {
    const readerLeaves =
      this.app.workspace.getLeavesOfType(RSS_READER_VIEW_TYPE);
    const playingLeaves = await Promise.all(
      readerLeaves.map(async (leaf) => {
        if (requireApiVersion("1.7.2")) {
          await leaf.loadIfDeferred();
        }
        if (leaf.view instanceof ReaderView && leaf.view.isPodcastPlaying()) {
          return leaf;
        }
        return null;
      }),
    );

    return playingLeaves.filter((leaf): leaf is WorkspaceLeaf => leaf !== null);
  }

  private async openArticleInConfiguredReaderLocation(
    article: FeedItem,
  ): Promise<void> {
    // A second player for the item that plays would start it over.
    const playing = this.plugin.playbackQueue?.nowPlaying.current();
    if (
      playing?.isPlaying &&
      playing.show &&
      playing.item.guid === article.guid &&
      playing.item.feedUrl === article.feedUrl
    ) {
      playing.show();
      return;
    }

    const readerLocation = this.getReaderViewLocation();

    const readerLeaves =
      this.app.workspace.getLeavesOfType(RSS_READER_VIEW_TYPE);
    const podcastPlayingLeaves = await this.getPodcastPlayingReaderLeaves();
    const targetLeaf = this.getConfiguredReaderLeaf(podcastPlayingLeaves);

    if (podcastPlayingLeaves.length > 0) {
      const reusablePodcastLeaf =
        this.articleReaderLeafWhilePodcast &&
        readerLeaves.includes(this.articleReaderLeafWhilePodcast)
          ? this.articleReaderLeafWhilePodcast
          : null;

      if (
        reusablePodcastLeaf &&
        !podcastPlayingLeaves.includes(reusablePodcastLeaf)
      ) {
        await this.openArticleInSpecificLeaf(article, reusablePodcastLeaf);
        return;
      }

      if (targetLeaf && !podcastPlayingLeaves.includes(targetLeaf)) {
        this.articleReaderLeafWhilePodcast = targetLeaf;
        await this.openArticleInSpecificLeaf(article, targetLeaf);
        return;
      }

      const newLeaf = await this.openArticleInNewTab(article);
      this.articleReaderLeafWhilePodcast = newLeaf;
      return;
    }

    this.articleReaderLeafWhilePodcast = null;

    if (readerLocation === "inline") {
      this.inlineArticle = article;
      void this.render();
      return;
    }

    if (targetLeaf) {
      await this.openArticleInSpecificLeaf(article, targetLeaf);
      return;
    }

    await this.openArticleInNewTab(article);
  }

  /**
   * The action of the inline Reader toolbar button that holds focus, or null
   * when focus is elsewhere. A render discards the toolbar, so this is read
   * first to put focus back on the same button afterwards (WCAG 2.2 2.4.3).
   */
  private captureInlineToolbarFocus(container: HTMLElement): string | null {
    const focused = container.ownerDocument.activeElement;
    // instanceOf, not instanceof: a popout window has its own HTMLElement.
    if (!focused?.instanceOf(HTMLElement)) return null;
    const button = focused.closest<HTMLElement>(
      ".inline-reader-header [role='toolbar'] button",
    );
    return button ? getIconButtonAction(button) : null;
  }

  private restoreInlineToolbarFocus(
    container: HTMLElement,
    action: string | null,
  ): void {
    if (action === null) return;
    const buttons = container.querySelectorAll<HTMLButtonElement>(
      ".inline-reader-header [role='toolbar'] button",
    );
    // Focusing the button also moves the roving Tab stop onto it.
    Array.from(buttons)
      .find((button) => getIconButtonAction(button) === action)
      ?.focus({ preventScroll: true });
  }

  private getInlineReaderFormat(): ReaderFormatSettings {
    if (!this.settings.readerFormat) {
      this.settings.readerFormat = { ...DEFAULT_SETTINGS.readerFormat };
    }
    return this.settings.readerFormat;
  }

  private applyInlineReaderFormatToContent(
    content = this.containerEl.querySelector<HTMLElement>(
      ".rss-reader-content.inline-reader-content",
    ),
  ): void {
    if (!content) return;

    const format = this.getInlineReaderFormat();
    let fontFamily: string;
    switch (format.fontFamily) {
      case "serif":
        fontFamily =
          'ui-serif, Georgia, Cambria, "Times New Roman", Times, serif';
        break;
      case "sans":
        fontFamily =
          'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif';
        break;
      case "mono":
        fontFamily =
          'var(--font-monospace), ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace';
        break;
      case "default":
      default:
        fontFamily = "inherit";
    }

    setCssProps(content, {
      "--rss-reader-body-font-size": `${format.fontScalePct / 100}em`,
      "--rss-reader-font-scale": String(format.fontScalePct / 100),
      "--rss-reader-line-height": String(format.lineHeightPct / 100),
      "--rss-reader-max-width": readerMaxWidth(format.paragraphWidth),
      "--rss-reader-font-family": fontFamily,
    });
    content.dataset.rssReaderAlign = format.textAlign;
    content.dataset.rssReaderFont = format.fontFamily;
    content.dataset.rssReaderParagraph = format.paragraphSpacing;
    content.dataset.rssReaderColors = format.colors;
  }

  private toggleInlineTagsDropdown(anchor: HTMLElement): void {
    if (this.inlineTagsDropdownCleanup) {
      this.closeInlineTagsDropdown();
      return;
    }

    const item = this.inlineArticle;
    if (item) this.openTagsDropdown(item, anchor, this.containerEl);
  }

  private openTagsDropdown(
    item: FeedItem,
    anchor: HTMLElement,
    appContainer: HTMLElement,
  ): void {
    let cleanup: (() => void) | null = null;
    cleanup = createTagsDropdownPortal({
      app: this.app,
      anchor,
      settings: this.settings,
      item,
      onTagAssignmentChange: (tag, checked) => {
        this.toggleInlineArticleTag(item, tag, checked);
      },
      onConfirmTagDeletion: (tag) => confirmTagDeletion(this.app, tag.name),
      onPersistSettings: () => this.plugin.saveSettings(),
      onAfterSettingsTagsMutated: () => {
        this.refreshInlineArticleTags();
        void this.plugin.refreshOpenTagColorViews();
        this.app.workspace.trigger("rss-dashboard:tags-mutated");
      },
      onOpenTagsSettings: () => this.plugin.openTagsSettings(),
      appContainer,
      containTab: true,
      onOpen: (portal) => {
        this.inlineTagsDropdownPortal = portal;
      },
      onClosed: () => {
        if (this.inlineTagsDropdownCleanup === cleanup) {
          this.inlineTagsDropdownCleanup = null;
          this.inlineTagsDropdownPortal = null;
          this.inlineTagsDropdownAnchor = null;
        }
      },
    });
    this.inlineTagsDropdownCleanup = cleanup;
    this.inlineTagsDropdownAnchor = anchor;
  }

  private closeInlineTagsDropdown(): void {
    const cleanup = this.inlineTagsDropdownCleanup;
    this.inlineTagsDropdownCleanup = null;
    this.inlineTagsDropdownPortal = null;
    this.inlineTagsDropdownAnchor = null;
    cleanup?.();
  }

  private toggleInlineArticleTag(item: FeedItem, tag: Tag, add: boolean): void {
    const previousTags = item.tags ?? [];
    const alreadyAssigned = previousTags.some(
      (currentTag) => currentTag.name === tag.name,
    );
    if (alreadyAssigned === add) return;

    const nextTags = add
      ? [...previousTags, { ...tag }]
      : previousTags.filter((currentTag) => currentTag.name !== tag.name);
    void this.updateArticleStatus(
      item,
      getManualTagUpdates(item, nextTags),
      false,
    );
    this.refreshInlineArticleTags();
  }

  private toggleInlineReaderFormatDropdown(anchor: HTMLElement): void {
    if (this.inlineReaderFormatPortal) {
      this.closeInlineReaderFormatPortal(true);
      return;
    }

    const portal = createReaderFormatPortal({
      app: this.app,
      anchor,
      format: this.getInlineReaderFormat(),
      defaults: DEFAULT_SETTINGS.readerFormat,
      applyFormat: () => this.applyInlineReaderFormat(),
      scheduleSave: () => this.scheduleInlineReaderFormatSave(),
      flushSave: () => this.flushInlineReaderFormatSave(),
      openReaderDisplaySettings: () => {
        anchor.focus();
        this.plugin.openReaderSettingsModal();
      },
      onClosed: () => {
        if (this.inlineReaderFormatPortal === portal) {
          this.inlineReaderFormatPortal = null;
        }
        anchor.setAttribute("aria-expanded", "false");
      },
    });

    this.inlineReaderFormatPortal = portal;
    anchor.setAttribute("aria-expanded", "true");
  }

  private closeInlineReaderFormatPortal(flushSave: boolean): void {
    const portal = this.inlineReaderFormatPortal;
    this.inlineReaderFormatPortal = null;
    portal?.close(flushSave);
  }

  private scheduleInlineReaderFormatSave(): void {
    if (this.inlineReaderFormatSaveTimeout !== null) {
      window.clearTimeout(this.inlineReaderFormatSaveTimeout);
    }

    this.inlineReaderFormatSaveTimeout = window.setTimeout(() => {
      void this.flushInlineReaderFormatSave();
    }, 300);
  }

  private async flushInlineReaderFormatSave(): Promise<void> {
    if (this.inlineReaderFormatSaveTimeout !== null) {
      window.clearTimeout(this.inlineReaderFormatSaveTimeout);
      this.inlineReaderFormatSaveTimeout = null;
    }

    try {
      await this.plugin.saveSettings();
    } catch {
      // Formatting still applies for this session when persistence fails.
    }
  }

  private getInlineReadingTarget(): {
    content: HTMLElement;
    item: FeedItem;
  } | null {
    const content = this.containerEl.querySelector<HTMLElement>(
      ".inline-reader-content",
    );
    return this.inlineArticle && content
      ? { content, item: this.inlineArticle }
      : null;
  }

  /** Action: start or stop auto-scroll in the inline Reader. */
  public actionToggleAutoScroll(): boolean {
    return this.autoScroll.toggle();
  }

  private renderInlineReaderActions(header: HTMLElement): void {
    if (!this.inlineArticle) return;
    const withArticle = (run: (article: FeedItem) => void) => () => {
      if (this.inlineArticle) run(this.inlineArticle);
    };
    // The whole inline Reader is rebuilt on every state change, so the
    // toolbar is discarded with it; nothing outlives the render to clean up.
    renderReaderToolbar(header, {
      region: "inline-reader-toolbar",
      item: this.inlineArticle,
      saveLabel: this.inlineArticle.saved
        ? SAVED_ARTICLE_TOOLTIP
        : this.getInlineReaderSaveTooltip(this.inlineArticle),
      onSave: (event, button) => this.handleInlineReaderSave(event, button),
      onToggleRead: withArticle((article) => {
        void this.handleArticleUpdate(article, { read: !article.read }, false);
      }),
      onToggleStar: withArticle((article) => {
        void this.handleArticleUpdate(
          article,
          { starred: !article.starred },
          false,
        );
      }),
      onTags: (button) => this.toggleInlineTagsDropdown(button),
      onFormat: (button) => this.toggleInlineReaderFormatDropdown(button),
      onMenu: (button) =>
        withArticle((article) =>
          showReaderMenu(button, article, {
            settings: this.settings,
            addQueueItems: (menu, item) => this.addQueueItems(menu, item),
            coverAction: this.getReaderCoverAction(article),
            onFind: () => this.find.open(),
            autoScroll: this.autoScroll.isAvailable
              ? {
                  isOn: this.autoScroll.isOn,
                  toggle: () => void this.autoScroll.toggle(),
                }
              : null,
            onDelete: this.plugin.articleDeletion?.canDelete()
              ? (item) => this.deleteArticle(item)
              : undefined,
          }),
        )(),
    });
  }

  private handleInlineReaderSave(event: MouseEvent, button: HTMLElement): void {
    const article = this.inlineArticle;
    if (!article) return;
    if (article.saved) {
      void this.handleOpenSavedArticle(article);
      return;
    }
    showSaveOptionsMenu(event, button, {
      onDefaultSave: () => void this.handleArticleSave(article),
      onCustomSave: (intent) =>
        this.handleArticleCustomSave(article, undefined, intent),
      extraItems: (menu) => {
        const podcastDownloads = this.plugin.podcastDownloadService;
        if (article.mediaType !== "podcast" || !podcastDownloads) return;
        addPodcastAudioMenuItem(menu, podcastDownloads, article);
      },
    });
  }

  /** Adds the queue's actions for an item the queue can hold. */
  private addQueueItems(menu: Menu, article: FeedItem): void {
    const queue = this.plugin.playbackQueue;
    if (!queue?.canEdit() || !queuedMediaKind(article)) return;
    addQueueMenuItems(menu, queue, article, () => this.openQueue());
  }

  /**
   * The cover action a Reader's menu offers for an article, or null. The rules
   * are those of the article's own menu, so List view offers none: it shows no
   * cover for the action to change.
   */
  public getReaderCoverAction(article: FeedItem): ReaderCoverAction | null {
    if (this.settings.viewStyle === "list") return null;
    const action = resolveCoverImageOffer(article, {
      hasFetcher: true,
      hasRestorer: true,
      showCoverImage: this.settings.display.showCoverImage,
    });
    if (!action) return null;
    return {
      action,
      run: async () => {
        const changed =
          action.role === "restore"
            ? await this.handleRestoreCoverImage(article)
            : await this.handleFetchCoverImage(article);
        if (changed) this.articleList?.replaceArticleInPlace(article);
      },
    };
  }

  private renderInlineArticle(container: HTMLElement): void {
    this.drawnInlineArticle = this.inlineArticle;
    container.addClass("rss-inline-reader-pane");
    const header = container.createDiv({
      cls: "rss-reader-header inline-reader-header",
    });
    this.syncInlineVideoFocusChrome(
      this.settings.media.youtubeFocusMode,
      header,
    );
    createIconButton({
      parent: header,
      cls: "rss-reader-back-button clickable-icon",
      label: "Back to dashboard",
      icon: "arrow-left",
      action: "back",
      onClick: () => {
        this.closeInlineArticle();
      },
    });

    const titleEl = header.createDiv({
      cls: "rss-reader-title",
      text: this.inlineArticle?.title || "Article",
    });

    this.renderInlineReaderActions(header);

    const body = container.createDiv({
      cls: "rss-reader-content inline-reader-content",
    });
    markNamedLandmark(body, "region", titleEl);

    if (this.articleRenderer && this.inlineArticle) {
      const related = this.getRelatedItems(this.inlineArticle);
      void this.articleRenderer.render(body, this.inlineArticle, related);
    }
    this.applyInlineReaderFormatToContent(body);
  }

  /** Refreshes the formatting of an already-open inline Reader without rebuilding its article. */
  public applyInlineReaderFormat(): void {
    const body = this.containerEl.querySelector<HTMLElement>(
      ".inline-reader-content",
    );
    if (body) this.applyInlineReaderFormatToContent(body);
  }

  private scheduleCardLayoutSave(): void {
    this.clearCardLayoutSaveTimeout();
    this.cardLayoutSaveTimeout = window.setTimeout(() => {
      this.cardLayoutSaveTimeout = null;
      void this.plugin.saveSettings();
    }, RssDashboardView.CARD_LAYOUT_SAVE_DELAY_MS);
  }

  private clearCardLayoutSaveTimeout(): void {
    if (this.cardLayoutSaveTimeout !== null) {
      window.clearTimeout(this.cardLayoutSaveTimeout);
      this.cardLayoutSaveTimeout = null;
    }
  }

  private handleGroupChange(value: ArticleGroupByOption): void {
    this.clearArticleSelection();
    this.settings.articleGroupBy = value;
    void this.plugin.saveSettings();
    void this.render();
  }

  private getTotalArticlesCountForCurrentView(): number {
    return getTotalArticleScopeCount(this.getArticleScopeState());
  }

  // --- Saved article file lookup and reader handoff ---
  private getCurrentPage(): number {
    if (this.currentFeed && this.currentFeed.url) {
      return this.feedPages[this.currentFeed.url] || 1;
    } else if (
      this.currentFolder &&
      ![
        "unread",
        "read",
        "saved",
        "starred",
        "videos",
        "podcasts",
        QUEUE_SCOPE,
        DISCOVER_SCOPE,
      ].includes(this.currentFolder)
    ) {
      return this.folderPages[this.currentFolder] || 1;
    } else if (
      this.currentFolder === null &&
      this.currentFeed === null &&
      this.selectedTags.length === 0
    ) {
      return this.allArticlesPage;
    } else if (this.currentFolder === "unread") {
      return this.unreadArticlesPage;
    } else if (this.currentFolder === "read") {
      return this.readArticlesPage;
    } else if (this.currentFolder === "saved") {
      return this.savedArticlesPage;
    } else if (this.currentFolder === "starred") {
      return this.starredArticlesPage;
    } else {
      return this.allArticlesPage;
    }
  }

  public async openSavedArticleFile(
    file: TFile,
    article?: FeedItem,
  ): Promise<void> {
    try {
      const location = this.getSavedArticleOpenLocation();

      if (location === "inline" && article) {
        this.inlineArticle = article;
        void this.render();
        new Notice(`Opened saved article: ${file.basename}`);
        return;
      }

      const leaf = this.getConfiguredSavedArticleLeaf(location);
      if (!leaf) {
        throw new Error("No workspace leaf available for saved article");
      }

      await leaf.openFile(file);
      void this.app.workspace.revealLeaf(leaf);

      new Notice(`Opened saved article: ${file.basename}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      new Notice(`Error opening saved article: ${message}`);
    }
  }

  private async handleOpenSavedArticle(article: FeedItem): Promise<void> {
    if (!article.saved) {
      new Notice("Article is not saved locally");
      return;
    }

    const loadingNotice = new Notice("Opening saved article...", 0);

    try {
      const savedFile = await this.saver.findSavedArticleFile(article);
      if (savedFile) {
        await this.openSavedArticleFile(savedFile, article);
        loadingNotice.hide();
      } else {
        const tags = (article.tags ?? []).filter(
          (tag) => tag.name.toLowerCase() !== "saved",
        );
        await this.updateArticleStatus(
          article,
          { saved: false, savedFilePath: undefined, tags },
          false,
        );

        loadingNotice.hide();
        new Notice("Saved article file not found. Saved status was cleared.");
      }
    } catch (error) {
      loadingNotice.hide();
      const message = error instanceof Error ? error.message : String(error);
      new Notice(`Error opening saved article: ${message}`);
    }
  }

  private async handleOpenInReaderView(article: FeedItem): Promise<void> {
    this.selectedArticle = article;

    if (!article.read && this.settings.display.autoMarkReadOnOpen) {
      await this.updateArticleStatus(article, { read: true }, false);
    }
    await this.openArticleInConfiguredReaderLocation(article);
  }

  private handlePageChange(page: number): void {
    this.setCurrentPageState(page);
    // Late articles on top would shift every page, so they keep waiting.
    this.keepsLateArticlesWaiting = true;
    try {
      this.render();
    } finally {
      this.keepsLateArticlesWaiting = false;
    }
    this.updateLateArticlesButton();
  }

  /**
   * Change page, wait for that render to settle, then select the article
   * `pick` chooses from the rows now on the page. The next, previous and
   * scope-start actions all need this sequence, and the wait has to come after
   * the render has replaced the rows.
   */
  private selectOnPageAfterRender(
    page: number,
    pick: (pageArticles: FeedItem[]) => FeedItem | undefined,
    options?: { open?: boolean },
  ): void {
    const pageSize = this.getCurrentPageSize();
    this.handlePageChange(page);
    window.requestAnimationFrame(() => {
      const articles = this.getFilteredArticles();
      const pagination = computePagination({
        totalItems: articles.length,
        pageSize,
        requestedPage: page,
      });
      const pageArticles = articles.slice(
        pagination.startIdx,
        pagination.endIdx,
      );
      const target = pick(pageArticles);
      if (target) {
        void this.selectArticle(target, options);
      }
    });
  }

  private handlePageSizeChange(pageSize: number): void {
    this.settings.allArticlesPageSize = pageSize;
    this.settings.unreadArticlesPageSize = pageSize;
    this.settings.readArticlesPageSize = pageSize;
    this.settings.savedArticlesPageSize = pageSize;
    this.settings.starredArticlesPageSize = pageSize;
    this.setCurrentPageState(1);
    void this.plugin.saveSettings();
    void this.render();
  }

  private getCurrentPageSize(): number {
    if (this.currentFolder === "unread")
      return this.settings.unreadArticlesPageSize;
    if (this.currentFolder === "read")
      return this.settings.readArticlesPageSize;
    if (this.currentFolder === "saved")
      return this.settings.savedArticlesPageSize;
    if (this.currentFolder === "starred")
      return this.settings.starredArticlesPageSize;
    return this.settings.allArticlesPageSize;
  }
}
