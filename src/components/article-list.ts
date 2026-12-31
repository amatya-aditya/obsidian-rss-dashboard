import { type App, type Menu, Notice, setIcon, setTooltip } from "obsidian";
import {
  ARTICLE_TITLE_SCALE_DEFAULT,
  ARTICLE_TITLE_SCALE_MAX,
  ARTICLE_TITLE_SCALE_MIN,
  ArticleGroupByOption,
  FeedItem,
  RssDashboardSettings,
  SavedTemplate,
  Tag,
} from "../types/types";
import { ArticleHeader } from "./article-header";
import { confirmTagDeletion } from "../modals/tag-deletion-confirmation";
import type { ArticleMenuSearchControl } from "./article-header-menu";
import { ArticleEmptyState } from "./article-empty-state";
import { withBindingHint } from "../hotkeys/keymap";
import { isNarrowViewport, setCssProps } from "../utils/platform-utils";
import {
  resolveSaveVersion,
  SAVED_ARTICLE_TOOLTIP,
  saveVersionTooltip,
} from "../utils/save-version";
import { resolveSavedTemplateForArticle } from "../utils/saved-template-utils";
import type { FilterContext } from "../utils/filter-detection";
import { HighlightService } from "../services/highlight-service";
import { getEffectiveDateMs } from "../services/feed-parser/feed-retention";
import {
  createTagsDropdownPortal,
  tagsPortalHoldsFocus,
} from "../utils/tags-dropdown-portal";
import {
  ARTICLE_ROW_REMOVING_CLASS,
  ARTICLE_ROW_SELECTOR,
  findRenderedNeighbourRow,
} from "../utils/article-list-focus";
import {
  articleTitleMatchesSearch,
  isArticleSearchActive,
  parseArticleSearchQuery,
  type ArticleSearchScope,
} from "../utils/article-search";
import { getManualTagUpdates } from "../utils/tag-utils";
import {
  groupArticles as groupArticlesUtil,
  hasNestedFeedGroups,
  getFeedFolder as getFeedFolderUtil,
} from "./article-list/utils/article-grouping";
import { renderFeedSections } from "./article-list/views/feed-sections";
import {
  renderTagChips,
  renderSingleRowCardTagChips,
  layoutCardTagRows,
} from "./article-list/utils/tag-layout-utils";
import {
  groupCardsIntoRows,
  resolveCardNavigationTarget,
  type CardNavigationDirection,
} from "./article-list/utils/card-navigation";
import { renderPagination as renderPaginationUtil } from "./article-list/utils/pagination";
import { renderFeedIcon as renderFeedIconUtil } from "./article-list/utils/feed-icon";
import { createActionButtons as createArticleActionButtonsUtil } from "./article-list/utils/article-actions";
import type {
  CustomSaveHooks,
  SaveIntent,
} from "./article-list/utils/save-options-menu";
import { showArticleContextMenu as showArticleContextMenuUtil } from "./article-list/utils/article-context-menu";
import {
  COVER_IMAGE_BUSY_CLASS,
  withCoverImageBusyState,
} from "./article-list/utils/cover-image-busy";
import {
  COVER_IMAGE_FETCH_BUTTON_CLASS,
  resolveCoverImageOffer,
  type CoverImageAction,
  type CoverImageAvailability,
} from "./article-list/utils/cover-image-action";
import { selectBulkCoverImageTargets } from "./article-list/utils/cover-image-bulk";
import { FetchAllCoversController } from "./article-list/utils/fetch-all-covers-controller";
import {
  runCoverImageAction,
  type CoverImageActionDeps,
} from "./article-list/utils/cover-image-run";
import { renderFeedView as renderFeedViewUtil } from "./article-list/views/feed-view";
import { renderListView as renderListViewUtil } from "./article-list/views/list-view";
import { renderCardView as renderCardViewUtil } from "./article-list/views/card-view";
import type {
  BaseViewContext,
  ViewDeps,
} from "./article-list/views/view-types";
import type { PodcastDownloadService } from "../services/podcast-download-service";
import type { ActionButtonsMode } from "./article-list/utils/article-actions";
import {
  areArticleRowSwipesEnabled,
  type RowSwipeAction,
} from "./article-list/utils/article-row-swipe";
import { showRowSwipeUndo } from "./article-list/utils/row-swipe-undo";
import {
  COMPACT_ROW_CLASS,
  renderCompactTagMarks,
} from "./article-list/views/compact-list-row";
import { isDomNode } from "../utils/dom-node";
import { prefersReducedMotion } from "../utils/motion-preference";
import { isSameItem } from "../utils/reading-order";
import {
  LEFT_HANDED_LAYOUT_ROOT_CLASS,
  loadLeftHandedLayout,
} from "../utils/left-handed-layout";

const ARTICLE_CONTROL_SELECTOR = `.${COVER_IMAGE_FETCH_BUTTON_CLASS}`;

interface ArticleListCallbacks {
  onArticleClick: (article: FeedItem) => void;
  /**
   * The separate cover-image control was activated. The dashboard selects
   * that article without opening it; a mouse activation also takes focus back
   * so the shortcut named in the tooltip works at once (#1468).
   */
  onArticleControlActivate?: (article: FeedItem, byMouse: boolean) => void;
  /**
   * The row that holds keyboard focus is about to leave the list. Returns the
   * function that puts focus back once the row is gone (#1468).
   */
  onFocusedRowRemoval?: () => () => void;
  onToggleViewStyle: (style: "list" | "card" | "feed") => void;
  onRefreshFeeds: () => Promise<void>;
  onSearch: (query: string) => void;
  onSearchSubmit?: () => void;
  onSearchScopeChange?: (scope: ArticleSearchScope) => void;
  onSearchMatchCaseChange?: (matchCase: boolean) => void;
  onOpenViewFilters?: (opener?: HTMLElement) => void;
  onOpenPerFeedSettings?: () => void;

  onArticleUpdate: (
    article: FeedItem,
    updates: Partial<FeedItem>,
    shouldRerender?: boolean,
  ) => void;
  onArticleSave?: (article: FeedItem) => Promise<void> | void;
  /** Adds the playback queue's actions to an article's menu (#2295). */
  addQueueItems?: (menu: Menu, article: FeedItem) => void;
  /** Deletes the article for good, with Undo (#2407). */
  onDeleteArticle?: (article: FeedItem) => void;
  onArticleCustomSave?: (
    article: FeedItem,
    hooks: CustomSaveHooks,
    intent: SaveIntent,
  ) => Promise<void> | void;
  onOpenSavedArticle?: (article: FeedItem) => Promise<void> | void;
  /**
   * Present when the dashboard can manage local podcast audio, so a podcast
   * row can render and act on its download state (#1911).
   */
  podcastDownloadService?: PodcastDownloadService;
  onOpenInReaderView?: (article: FeedItem) => void;
  onRenderArticleTitle?: (titleElement: HTMLElement) => void;
  onOpenInBrowser?: (article: FeedItem) => void;
  isReadOnlyStorage?: () => boolean;
  onToggleSidebar: () => void;
  onSortChange: (value: "newest" | "oldest") => void;
  onGroupChange: (value: ArticleGroupByOption) => void;
  onFilterChange: (value: {
    type: string;
    value: unknown;
    checked?: boolean;
    isTag?: boolean;
    logic?: "AND" | "OR";
  }) => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
  onMarkPageAsRead?: () => void;
  onMarkAllAsRead?: () => void;
  onMarkAllAsUnread?: () => void;
  onSelectArticles?: () => void;
  showSelectArticles?: boolean;
  isArticleSelectionMode?: () => boolean;
  isArticleSelected?: (article: FeedItem) => boolean;
  onToggleArticleSelection?: (article: FeedItem, extendRange: boolean) => void;
  onPersistSettings?: () => Promise<void> | void;
  onSearchOptionsToggled?: () => void;
  onOpenTagsSettings?: () => Promise<void> | void;
  onTagsMutated?: () => void;
  onResolveCachedImageUrl?: (remoteUrl: string) => string | null;
  /**
   * Fetches the article page's cover image and stores it on the item (#1314).
   * Resolves true when a usable image was stored. Absent when the dashboard
   * cannot fetch, which hides the action everywhere.
   */
  onFetchCoverImage?: (article: FeedItem) => Promise<boolean>;
  /**
   * The same fetch without its per-card failure Notices. The header's
   * fetch-all run uses it so a page of cards ends with one summary rather than
   * a Notice for every card that had no image. Falls back to
   * `onFetchCoverImage` when the dashboard supplies no separate one.
   */
  onFetchCoverImageQuiet?: (article: FeedItem) => Promise<boolean>;
  /**
   * Puts the feed's own cover image back after the manual fetch replaced it
   * (#1330), locally and with no request. Resolves true when the article was
   * rewritten. Absent when the dashboard cannot restore, which hides that state
   * of the action everywhere.
   */
  onRestoreCoverImage?: (article: FeedItem) => Promise<boolean>;
}

/** The page of articles that replaces the results of a cleared search. */
export interface ClearedSearchResults {
  articles: FeedItem[];
  currentPage: number;
  totalPages: number;
  totalArticles: number;
  emptyStateContext: FilterContext;
  showSelectArticles: boolean;
}

/** The class a search puts on a card whose title does not match it. */
const SEARCH_HIDDEN_CLASS = "rss-dashboard-search-hidden";

export class ArticleList {
  private container: HTMLElement;
  private settings: RssDashboardSettings;
  private title: string;
  private titleTooltip: string | null;
  private headerTitleEl: HTMLElement | null = null;
  private articles: FeedItem[];
  private emptyStateContext: FilterContext | null = null;
  private selectedArticle: FeedItem | null;
  private callbacks: ArticleListCallbacks;
  private refreshButton: HTMLElement | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private cardLayoutFrame: number | null = null;
  private currentPage: number;
  private totalPages: number;
  private pageSize: number;
  private totalArticles: number;
  private currentFeedUrl: string | null = null;
  private header: ArticleHeader | null = null;

  /**
   * The title bar and the Simple status bar. It sits before the scrolling
   * container, so the scrollbar starts below it (#2310).
   */
  private readonly pinnedTopEl = createDiv({
    cls: "rss-dashboard-articles-top",
  });
  private highlightService: HighlightService | null = null;
  // The header's fetch-all-covers run (#1702). The closures read this list
  // lazily, so they are safe to declare before the constructor assigns it.
  private readonly fetchAllCovers = new FetchAllCoversController({
    getTargets: () => this.getFetchAllCoversTargets(),
    fetchOne: (article) =>
      runCoverImageAction(
        {
          article,
          articleEl: this.findArticleElement(article),
          deps: {
            ...this.getCoverImageActionDeps(),
            fetchCoverImage: this.getBulkCoverImageFetcher(),
          },
        },
        "fetch",
      ),
    onStateChange: (state) => this.header?.setFetchAllCoversState(state),
  });

  private showFeedSource: boolean = true;
  private statusFilters: Set<string>;
  private tagFilters: Set<string>;
  private filterLogic: "AND" | "OR";
  private articleSearchQuery: string = "";
  private articleSearchScope: ArticleSearchScope = "page";
  private articleSearchMatchTitles: Set<string> | null = null;
  /** Match case of the applied search, which hides this page's rows. */
  private appliedSearchMatchCase = false;
  private tagsDropdownCleanup: (() => void) | null = null;
  private currentTagsDropdownAnchor: HTMLElement | null = null;
  private tagsDropdownPortal: HTMLElement | null = null;
  private activePortal: HTMLElement | null = null;
  private activeFilterToggleBtn: HTMLElement | null = null;
  private activeFilterOutsideListenerCleanup: (() => void) | null = null;
  private pendingCardTopAnchor: boolean = false;
  private documentListeners: Array<{
    target: Document | Window;
    type: string;
    listener: EventListenerOrEventListenerObject;
  }> = [];

  constructor(
    container: HTMLElement,
    settings: RssDashboardSettings,
    title: string,
    titleTooltip: string | null,
    articles: FeedItem[],
    selectedArticle: FeedItem | null,
    callbacks: ArticleListCallbacks,
    currentPage: number,
    totalPages: number,
    pageSize: number,
    totalArticles: number,
    statusFilters: Set<string>,
    tagFilters: Set<string>,
    filterLogic: "AND" | "OR",
    currentFeedUrl: string | null | undefined,
    showFeedSource: boolean,
    private readonly app: App,
  ) {
    this.container = container;
    this.settings = settings;
    this.title = title;
    this.titleTooltip = titleTooltip;
    this.articles = articles;
    this.selectedArticle = selectedArticle;
    this.callbacks = callbacks;
    this.currentPage = currentPage;
    this.totalPages = totalPages;
    this.pageSize = pageSize;
    this.totalArticles = totalArticles;
    this.statusFilters = statusFilters;
    this.tagFilters = tagFilters;
    this.filterLogic = filterLogic;
    this.currentFeedUrl = currentFeedUrl || null;
    this.showFeedSource = showFeedSource;

    if (this.settings.highlights?.enabled) {
      this.highlightService = new HighlightService(this.settings.highlights);
    }

    // Header and filter logic were extracted to ArticleHeader and ArticleFilterMenu
    // to reduce this file's length and complexity. Legacy methods like renderHeader(),
    // createControls(), and showFiltersMenu() now live in those respective classes.
    this.header = new ArticleHeader(
      this.pinnedTopEl,
      this.settings,
      this.title,
      this.titleTooltip,
      this.currentFeedUrl,
      this.statusFilters,
      this.tagFilters,
      this.filterLogic,
      {
        onToggleSidebar: () => this.callbacks.onToggleSidebar(),
        onSearch: (q) => {
          this.callbacks.onSearch(q);
        },
        onSearchSubmit: () => this.callbacks.onSearchSubmit?.(),
        onSearchScopeChange: (scope) => {
          this.callbacks.onSearchScopeChange?.(scope);
        },
        onSearchMatchCaseChange: (matchCase) =>
          this.callbacks.onSearchMatchCaseChange?.(matchCase),
        onFetchAllCovers: this.getBulkCoverImageFetcher()
          ? () => this.fetchAllCovers.toggle()
          : undefined,
        getFetchAllCoversState: () => this.fetchAllCovers.getState(),
        onSortChange: (s) => this.callbacks.onSortChange(s),
        onGroupChange: (g) => this.callbacks.onGroupChange(g),
        onFilterChange: (f) => this.callbacks.onFilterChange(f),
        onToggleViewStyle: (v) => this.callbacks.onToggleViewStyle(v),
        onPersistSettings: () => {
          if (this.callbacks.onPersistSettings) {
            void this.callbacks.onPersistSettings();
          }
        },
        onSearchOptionsToggled: () => this.callbacks.onSearchOptionsToggled?.(),
        onRefreshFeeds: () => this.callbacks.onRefreshFeeds(),
        onMarkAllAsRead: () => {
          if (this.callbacks.onMarkAllAsRead) {
            this.callbacks.onMarkAllAsRead();
          } else {
            this.articles.forEach((a) => (a.read = true));
            if (this.callbacks.onPersistSettings)
              void this.callbacks.onPersistSettings();
            this.render();
          }
        },
        onMarkAllAsUnread: () => {
          if (this.callbacks.onMarkAllAsUnread) {
            this.callbacks.onMarkAllAsUnread();
          } else {
            this.articles.forEach((a) => (a.read = false));
            if (this.callbacks.onPersistSettings)
              void this.callbacks.onPersistSettings();
            this.render();
          }
        },
        onSelectArticles: () => this.callbacks.onSelectArticles?.(),
        showSelectArticles: this.callbacks.showSelectArticles,
      },
    );
  }

  /** Focuses the article search; resolves false when none could be focused. */
  public focusSearch(): Promise<boolean> {
    return this.header?.focusSearch() ?? Promise.resolve(false);
  }

  /**
   * Focuses one of the article menu's search controls once a rebuilt menu can
   * accept focus; resolves false when none could be focused (#1977).
   */
  public focusMenuSearchControl(
    control: ArticleMenuSearchControl,
  ): Promise<boolean> {
    return (
      this.header?.focusMenuSearchControl(control) ?? Promise.resolve(false)
    );
  }

  /**
   * True while the tag menu a card opened owns keyboard focus: inside it, on
   * its opener, or on the body that a click on its non-focusable text leaves.
   * The dashboard's leaf-activation handler checks it before restoring focus,
   * so the menu opened with `t` is not emptied of focus (#1480).
   */
  public tagsMenuHoldsFocus(): boolean {
    return tagsPortalHoldsFocus(
      this.tagsDropdownPortal,
      this.currentTagsDropdownAnchor,
    );
  }

  /**
   * Restores the article search a rebuilt list has to keep. The dashboard
   * creates a new list on every render, so a page, filter or refresh change
   * would otherwise drop the query with the old list (#1465).
   */
  public setSearchQuery(query: string): void {
    this.articleSearchQuery = query;
    this.header?.setSearchQuery(query);
    this.filterArticlesBySearch(this.articleSearchQuery);
  }

  public setSearchMatchTitles(titles: Set<string> | null): void {
    this.articleSearchMatchTitles = titles;
    this.filterArticlesBySearch(this.articleSearchQuery);
  }

  /** Follows a change the sidebar's Search settings toggle made (#2090). */
  public syncSearchOptions(): void {
    this.header?.syncSearchOptions();
  }

  public setSearchFeedback(message: string | null): void {
    this.header?.setSearchFeedback(message);
  }

  public setSearchScope(scope: ArticleSearchScope): void {
    this.articleSearchScope = scope;
    this.header?.setSearchScope(scope);
    this.filterArticlesBySearch(this.articleSearchQuery);
  }

  /** Sets the Match case of the applied search, not the draft's. */
  public setAppliedSearchMatchCase(matchCase: boolean): void {
    this.appliedSearchMatchCase = matchCase;
    this.filterArticlesBySearch(this.articleSearchQuery);
  }

  public setSearchDraft(
    query: string,
    scope: ArticleSearchScope,
    matchCase: boolean,
  ): void {
    this.header?.setSearchDraft(query, scope, matchCase);
  }

  public destroy(): void {
    this.fetchAllCovers.cancel();
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    if (this.cardLayoutFrame !== null) {
      window.cancelAnimationFrame(this.cardLayoutFrame);
      this.cardLayoutFrame = null;
    }
    if (this.header) {
      this.header.destroy();
    }
    this.documentListeners.forEach(({ target, type, listener }) => {
      target.removeEventListener(type, listener);
    });
    this.documentListeners = [];
    if (this.tagsDropdownCleanup) {
      this.tagsDropdownCleanup();
      this.tagsDropdownCleanup = null;
    }
  }

  private isMobileViewport(): boolean {
    return isNarrowViewport(activeWindow);
  }

  private shouldShowToolbarForView(view: "list" | "card" | "feed"): boolean {
    if (view === "list") {
      return this.settings.display.mobileShowListToolbar;
    }

    if (view === "feed") {
      return true; // Feed view always shows toolbar as per requirements
    }

    if (!this.isMobileViewport()) {
      return true;
    }

    return this.settings.display.mobileShowCardToolbar;
  }

  private getMobileListToolbarStyle(): "left-grid" | "bottom-row" | "minimal" {
    const style = this.settings.display.mobileListToolbarStyle;
    if (
      style === "left-grid" ||
      style === "bottom-row" ||
      style === "minimal"
    ) {
      return style;
    }
    return "minimal";
  }

  public refreshVisibleArticleTags(): void {
    this.articles.forEach((article) => {
      this.updateArticleInPlace(article);
    });
  }

  public refreshTagColors(): void {
    this.header?.refreshTagColors();
    this.refreshVisibleArticleTags();
  }

  public syncVisibleArticlesFromSource(
    resolveSourceArticle: (article: FeedItem) => FeedItem | null,
  ): void {
    this.articles.forEach((article, index) => {
      const sourceArticle = resolveSourceArticle(article);
      if (!sourceArticle) {
        return;
      }

      Object.assign(article, sourceArticle, {
        feedTitle: article.feedTitle,
        feedUrl: article.feedUrl,
      });
      article.tags = sourceArticle.tags?.map((tag) => ({ ...tag })) ?? [];
      article.autoTagExceptions = sourceArticle.autoTagExceptions
        ? [...sourceArticle.autoTagExceptions]
        : undefined;
      this.articles[index] = article;
    });
  }

  private persistSettings(): void {
    const result = this.callbacks.onPersistSettings?.();
    if (result instanceof Promise) {
      void result;
    }
  }

  private getCardColumnsPerRow(): number {
    const value = this.settings.display.cardColumnsPerRow;
    if (!Number.isFinite(value) || value <= 0) {
      return 0;
    }
    return Math.max(1, Math.min(6, Math.round(value)));
  }

  private getCardSpacing(): number {
    const value = this.settings.display.cardSpacing;
    if (!Number.isFinite(value)) {
      return 15;
    }
    return Math.max(0, Math.min(40, Math.round(value)));
  }

  /** The saved title size as a CSS multiplier, kept inside the slider's range. */
  private getArticleTitleScale(): number {
    const value = this.settings.display.articleTitleScale;
    if (!Number.isFinite(value)) {
      return ARTICLE_TITLE_SCALE_DEFAULT / 100;
    }
    return (
      Math.max(
        ARTICLE_TITLE_SCALE_MIN,
        Math.min(ARTICLE_TITLE_SCALE_MAX, value),
      ) / 100
    );
  }

  private getCardGridTemplateColumns(cardColumns: number): string | null {
    if (cardColumns > 0) {
      return `repeat(${cardColumns}, minmax(0, 1fr))`;
    }

    return null;
  }

  private applyCardGridLayout(
    articlesList: HTMLElement,
    _containerWidth: number,
  ): void {
    const cardColumns = this.getCardColumnsPerRow();
    const gridTemplateColumns = this.getCardGridTemplateColumns(cardColumns);

    if (gridTemplateColumns) {
      articlesList.style.setProperty(
        "grid-template-columns",
        gridTemplateColumns,
      );
      return;
    }

    articlesList.style.removeProperty("grid-template-columns");
  }

  private scheduleCardTagLayout(root: ParentNode = this.container): void {
    if (this.settings.viewStyle !== "card") {
      return;
    }

    if (this.cardLayoutFrame !== null) {
      window.cancelAnimationFrame(this.cardLayoutFrame);
    }

    this.cardLayoutFrame = window.requestAnimationFrame(() => {
      this.cardLayoutFrame = null;
      layoutCardTagRows(root, this.articles, this.settings);
    });
  }

  private layoutSingleCardTagRow(card: HTMLElement): void {
    const tagsContainer = card.querySelector<HTMLElement>(
      ".rss-dashboard-card-tags-region .rss-dashboard-tag-container",
    );
    const articleGuid = card.dataset.articleGuid;
    if (!tagsContainer || !articleGuid) {
      return;
    }

    const feedUrl = card.dataset.feedUrl;
    const article = this.articles.find(
      (item) => item.guid === articleGuid && item.feedUrl === feedUrl,
    );
    if (!article?.tags?.length) {
      tagsContainer.empty();
      return;
    }

    renderSingleRowCardTagChips(tagsContainer, article.tags, this.settings);
  }

  private renderTagChips(container: HTMLElement, tags: Tag[]): void {
    renderTagChips(container, tags, this.settings);
  }

  private ensureCardTagsContainer(articleEl: HTMLElement): HTMLElement | null {
    if (!articleEl.classList.contains("rss-dashboard-article-card")) {
      return null;
    }

    let tagsRegion = articleEl.querySelector<HTMLElement>(
      ".rss-dashboard-card-tags-region",
    );
    if (!tagsRegion) {
      tagsRegion = articleEl.win.createDiv();
      tagsRegion.className = "rss-dashboard-card-tags-region";
      const cardFooter = articleEl.querySelector<HTMLElement>(
        ".rss-dashboard-card-footer",
      );
      if (cardFooter) {
        articleEl.insertBefore(tagsRegion, cardFooter);
      } else {
        articleEl.appendChild(tagsRegion);
      }
    }

    let tagsContainer = tagsRegion.querySelector<HTMLElement>(
      ".rss-dashboard-tag-container",
    );
    if (!tagsContainer) {
      tagsContainer = tagsRegion.createDiv({
        cls: "rss-dashboard-tag-container",
      });
    }

    return tagsContainer;
  }

  private ensureFeedTagsContainer(articleEl: HTMLElement): HTMLElement | null {
    if (!articleEl.classList.contains("rss-dashboard-feed-item")) {
      return null;
    }

    let tagsRegion = articleEl.querySelector<HTMLElement>(
      ".rss-dashboard-feed-tags-region",
    );
    if (!tagsRegion) {
      tagsRegion = articleEl.win.createDiv();
      tagsRegion.className = "rss-dashboard-feed-tags-region";
      const feedFooter = articleEl.querySelector<HTMLElement>(
        ".rss-dashboard-feed-footer",
      );
      if (feedFooter) {
        articleEl.insertBefore(tagsRegion, feedFooter);
      } else {
        articleEl.appendChild(tagsRegion);
      }
    }

    let tagsContainer = tagsRegion.querySelector<HTMLElement>(
      ".rss-dashboard-tag-container",
    );
    if (!tagsContainer) {
      tagsContainer = tagsRegion.createDiv({
        cls: "rss-dashboard-tag-container",
      });
    }

    return tagsContainer;
  }

  private addDocumentListener(
    target: Document | Window,
    type: string,
    listener: EventListenerOrEventListenerObject,
  ) {
    target.addEventListener(type, listener);
    const entry = { target, type, listener };
    this.documentListeners.push(entry);
    return () => {
      target.removeEventListener(type, listener);
      this.documentListeners = this.documentListeners.filter(
        (e) => e !== entry,
      );
    };
  }

  setEmptyStateContext(context: FilterContext | null): void {
    this.emptyStateContext = context;
  }

  render(): void {
    const scrollPosition = this.container.scrollTop;

    this.container.empty();
    this.headerTitleEl = null;

    if (this.header) {
      this.container.before(this.pinnedTopEl);
      this.header.render();
    }
    this.renderArticles();
    if (this.articleSearchQuery) {
      this.filterArticlesBySearch(this.articleSearchQuery);
    }
    this.renderArticleSelectionControls();

    window.requestAnimationFrame(() => {
      const shouldForceCardTopAnchor =
        this.pendingCardTopAnchor && this.settings.viewStyle === "card";

      if (!shouldForceCardTopAnchor) {
        this.container.scrollTop = scrollPosition;
      }

      if (this.selectedArticle) {
        this.scrollSelectedArticleIntoViewIfNeeded(this.selectedArticle, {
          forceCardTopAnchor: shouldForceCardTopAnchor,
        });
      }
    });
  }

  /**
   * Replaces the rows and pagination once the applied search is cleared. The
   * header stays mounted, so the search field being typed in keeps its focus,
   * its caret and a phone's keyboard (#2094).
   */
  public showClearedSearch(results: ClearedSearchResults): void {
    // These belong to the rows about to go, as in destroy().
    this.fetchAllCovers.cancel();
    this.tagsDropdownCleanup?.();
    this.tagsDropdownCleanup = null;

    this.articleSearchQuery = "";
    this.articleSearchMatchTitles = null;
    this.articles = results.articles;
    this.currentPage = results.currentPage;
    this.totalPages = results.totalPages;
    this.totalArticles = results.totalArticles;
    this.emptyStateContext = results.emptyStateContext;

    this.container
      .querySelectorAll(
        ":scope > .rss-dashboard-articles-list, :scope > .rss-dashboard-pagination-wrapper",
      )
      .forEach((element) => element.remove());
    this.container.classList.remove("rss-dashboard-selecting-articles");
    this.renderArticles();
    this.container.scrollTop = 0;
    window.requestAnimationFrame(() => {
      if (this.selectedArticle) {
        this.scrollSelectedArticleIntoViewIfNeeded(this.selectedArticle);
      }
    });

    this.header?.setSelectArticlesShown(results.showSelectArticles);
    this.refreshFetchAllCoversState();
  }

  /** Refreshes checkbox state after a selection changes without rebuilding cards. */
  public refreshArticleSelectionControls(): void {
    this.container
      .querySelectorAll<HTMLInputElement>(
        ".rss-dashboard-article-selection-checkbox",
      )
      .forEach((checkbox) => {
        const article = this.articles.find(
          (candidate) =>
            candidate.guid === checkbox.dataset.articleGuid &&
            candidate.feedUrl === checkbox.dataset.feedUrl,
        );
        checkbox.checked = article
          ? (this.callbacks.isArticleSelected?.(article) ?? false)
          : false;
      });
  }

  /** The visible, expanded article order used by Shift-click selection. */
  public getRenderedArticleOrder(): FeedItem[] {
    return Array.from(
      this.container.querySelectorAll<HTMLElement>(
        ".rss-dashboard-article-item, .rss-dashboard-article-card, .rss-dashboard-feed-item",
      ),
    )
      .filter(
        (element) =>
          !element.classList.contains(SEARCH_HIDDEN_CLASS) &&
          !element.closest(
            ".rss-dashboard-article-group-content.collapsed, .rss-dashboard-feed-section-cards.collapsed",
          ),
      )
      .map((element) =>
        this.articles.find(
          (article) =>
            element.id === `article-${article.guid}` &&
            element.dataset.feedUrl === article.feedUrl,
        ),
      )
      .filter((article): article is FeedItem => article !== undefined);
  }

  private renderArticleSelectionControls(): void {
    if (!this.callbacks.isArticleSelectionMode?.()) return;
    const articleElements = this.container.querySelectorAll<HTMLElement>(
      ".rss-dashboard-article-item, .rss-dashboard-article-card, .rss-dashboard-feed-item",
    );
    articleElements.forEach((articleEl) => {
      const article = this.articles.find(
        (candidate) =>
          articleEl.id === `article-${candidate.guid}` &&
          articleEl.dataset.feedUrl === candidate.feedUrl,
      );
      const title = articleEl.querySelector<HTMLElement>(
        ".rss-dashboard-article-title",
      );
      if (!article || !title) return;

      const checkbox = title.ownerDocument.win.createEl("input");
      checkbox.type = "checkbox";
      checkbox.className = "rss-dashboard-article-selection-checkbox";
      checkbox.setAttribute("aria-label", `Select ${article.title}`);
      checkbox.dataset.articleGuid = article.guid;
      checkbox.dataset.feedUrl = article.feedUrl;
      checkbox.checked = this.callbacks.isArticleSelected?.(article) ?? false;
      checkbox.addEventListener("click", (event) => {
        event.stopPropagation();
        this.callbacks.onToggleArticleSelection?.(article, event.shiftKey);
      });
      // A list row starts with its checkbox. A card has it above the title.
      const rowContent = articleEl.querySelector(
        ":scope.rss-dashboard-article-item > .rss-dashboard-article-content",
      );
      if (rowContent) rowContent.prepend(checkbox);
      else title.before(checkbox);

      articleEl.addEventListener(
        "click",
        (event: MouseEvent) => {
          const target = event.target;
          const ElementType = articleEl.ownerDocument.defaultView?.Element;
          if (!ElementType || !(target instanceof ElementType)) return;
          if (
            target.closest("button, input, select, textarea, [role='button']")
          )
            return;
          if (
            target.closest(".rss-dashboard-article-title") ||
            !target.closest("a")
          ) {
            event.preventDefault();
            event.stopPropagation();
            this.callbacks.onToggleArticleSelection?.(article, event.shiftKey);
          }
        },
        true,
      );
    });
    this.container.classList.add("rss-dashboard-selecting-articles");
  }

  private getArticlesListElement(): HTMLElement | null {
    return this.container;
  }

  private isArticleFullyVisibleInList(
    listEl: HTMLElement,
    articleEl: HTMLElement,
  ): boolean {
    const listRect = listEl.getBoundingClientRect();
    const articleRect = articleEl.getBoundingClientRect();

    if (listRect.height <= 0 || articleRect.height <= 0) {
      return false;
    }

    return (
      articleRect.top >= listRect.top && articleRect.bottom <= listRect.bottom
    );
  }

  public getTotalPages(): number {
    return this.totalPages;
  }

  /** Scrolls to the first of these on the page, unless it is in view. */
  public scrollToFirstOf(articles: readonly FeedItem[]): void {
    const first = this.articles.find((shown) =>
      articles.some((article) => isSameItem(article, shown)),
    );
    if (first) this.scrollSelectedArticleIntoViewIfNeeded(first);
  }

  private scrollSelectedArticleIntoViewIfNeeded(
    article: FeedItem,
    options?: { forceCardTopAnchor?: boolean },
  ): void {
    const listEl = this.getArticlesListElement();
    const articleEl = this.container.querySelector<HTMLElement>(
      `#article-${CSS.escape(article.guid)}`,
    );

    if (!listEl || !articleEl) {
      return;
    }

    if (options?.forceCardTopAnchor) {
      const listRect = listEl.getBoundingClientRect();
      const articleRect = articleEl.getBoundingClientRect();
      const nextScrollTop = listEl.scrollTop + (articleRect.top - listRect.top);
      listEl.scrollTop = Math.max(0, nextScrollTop);
      this.pendingCardTopAnchor = false;
      return;
    }

    if (this.isArticleFullyVisibleInList(listEl, articleEl)) {
      this.pendingCardTopAnchor = false;
      return;
    }

    articleEl.scrollIntoView({ block: "nearest", behavior: "auto" });
    this.pendingCardTopAnchor = false;
  }

  /**
   * Update filters and re-render only the articles section,
   * leaving the header (and any open filter menus) intact.
   */
  public refilter(
    statusFilters: Set<string>,
    tagFilters: Set<string>,
    filterLogic: "AND" | "OR",
    articles: FeedItem[],
    currentPage: number,
    totalPages: number,
    pageSize: number,
    totalArticles: number,
  ): void {
    this.statusFilters = statusFilters;
    this.tagFilters = tagFilters;
    this.filterLogic = filterLogic;
    this.articles = articles;
    this.currentPage = currentPage;
    this.totalPages = totalPages;
    this.pageSize = pageSize;
    this.totalArticles = totalArticles;

    // Update all filter trigger badges (desktop + mobile)
    if (this.header) {
      this.header.updateFilters(
        this.statusFilters,
        this.tagFilters,
        this.filterLogic,
      );
      this.header.updateFilterBadge();
    }

    // Remove both the articles list and the pagination wrapper
    // (pagination is rendered as a sibling to the articles list)
    this.container
      .querySelectorAll(
        ".rss-dashboard-articles-list, .rss-dashboard-pagination-wrapper",
      )
      .forEach((el) => el.remove());
    this.renderArticles();

    // Ensure local search filter is reapplied after articles list is recreated
    if (this.articleSearchQuery) {
      this.filterArticlesBySearch(this.articleSearchQuery);
    }
    this.renderArticleSelectionControls();
    this.refreshFetchAllCoversState();
  }

  public updateHeaderTitle(title: string, tooltip: string | null): void {
    this.title = title;
    this.titleTooltip = tooltip;

    if (this.header) {
      this.header.updateTitle(title, tooltip);
    }
  }

  public updateCardSpacingLayout(cardSpacing: number): void {
    this.settings.display.cardSpacing = cardSpacing;

    const articlesList = this.container.querySelector<HTMLElement>(
      ".rss-dashboard-articles-list.rss-dashboard-card-view",
    );
    if (!articlesList) {
      return;
    }

    articlesList.style.setProperty(
      "--rss-dashboard-card-gap",
      `${this.getCardSpacing()}px`,
    );
  }

  public refreshCardTagLayout(): void {
    const articlesList = this.container.querySelector<HTMLElement>(
      ".rss-dashboard-articles-list.rss-dashboard-card-view",
    );
    if (!articlesList) {
      return;
    }

    this.scheduleCardTagLayout(articlesList);
  }

  public removeArticleInPlace(
    guid: string,
    feedUrl?: string,
    { atOnce = false } = {},
  ): void {
    this.articles = this.articles.filter(
      (article) =>
        article.guid !== guid ||
        (feedUrl !== undefined && article.feedUrl !== feedUrl),
    );
    this.refreshFetchAllCoversState();

    const targetEl = this.findRowEl(guid, feedUrl);
    if (!targetEl) return;

    const listEl = this.container.querySelector<HTMLElement>(
      ".rss-dashboard-articles-list",
    );
    // Reading it makes the browser lay out the page, which can take long.
    const scrollPos = atOnce ? 0 : (listEl?.scrollTop ?? 0);

    // A keyboard user loses their place when the focused row leaves. Tell the
    // dashboard before the row goes, then let it take focus back once the row
    // is gone, so the keymap stays live (#1385, #1468).
    const hadFocus = targetEl.contains(targetEl.doc.activeElement);
    const restoreFocus = hadFocus
      ? this.callbacks.onFocusedRowRemoval?.()
      : undefined;
    const moveFocus = (): void => {
      if (!hadFocus) return;
      if (restoreFocus) {
        restoreFocus();
        return;
      }
      listEl?.setAttr("tabindex", "-1");
      listEl?.focus({ preventScroll: true });
    };

    // Script-driven collapse ignores the stylesheet's reduced-motion rules, so
    // honor the preference here: drop the row at once, no collapse.
    if (atOnce || prefersReducedMotion(targetEl.win)) {
      targetEl.remove();
      if (listEl && !atOnce) listEl.scrollTop = scrollPos;
      moveFocus();
      return;
    }

    targetEl.classList.add(ARTICLE_ROW_REMOVING_CLASS);
    const originalHeight = targetEl.offsetHeight;
    setCssProps(targetEl, {
      overflow: "hidden",
      "max-height": `${originalHeight}px`,
      transition:
        "opacity 150ms ease, max-height 200ms ease 100ms, margin 200ms ease 100ms, padding 200ms ease 100ms",
    });

    window.requestAnimationFrame(() => {
      setCssProps(targetEl, {
        opacity: "0",
        "max-height": "0",
        "margin-top": "0",
        "margin-bottom": "0",
        "padding-top": "0",
        "padding-bottom": "0",
      });
    });

    window.setTimeout(() => {
      targetEl.remove();
      if (listEl) listEl.scrollTop = scrollPos;
      moveFocus();
    }, 320);
  }

  /** The articles of the page on screen, in order. */
  public getArticles(): readonly FeedItem[] {
    return [...this.articles];
  }

  public hasArticle(guid: string, feedUrl?: string): boolean {
    return this.articles.some(
      (article) =>
        article.guid === guid &&
        (feedUrl === undefined || article.feedUrl === feedUrl),
    );
  }

  private findSortedInsertIndex(
    article: FeedItem,
    sortOrder: "newest" | "oldest",
  ): number {
    const useFirstSeenDateFallback = this.settings.useFirstSeenDateFallback;
    const newTime = getEffectiveDateMs(article, useFirstSeenDateFallback);
    for (let i = 0; i < this.articles.length; i++) {
      const existingArticle = this.articles[i];
      if (!existingArticle) {
        continue;
      }
      const existingTime = getEffectiveDateMs(
        existingArticle,
        useFirstSeenDateFallback,
      );
      if (
        sortOrder === "newest" ? newTime > existingTime : newTime < existingTime
      ) {
        return i;
      }
    }
    return this.articles.length;
  }

  public insertArticleInPlace(
    article: FeedItem,
    sortOrder: "newest" | "oldest",
  ): boolean {
    if (this.settings.articleGroupBy !== "none") {
      return false;
    }

    const listEl = this.container.querySelector<HTMLElement>(
      ".rss-dashboard-articles-list",
    );
    if (!listEl) {
      return false;
    }

    const insertIdx = this.findSortedInsertIndex(article, sortOrder);
    // Build the row in a detached element: createDiv() on a Document appends to
    // the document itself, which throws once <html> exists (#409).
    const temp = listEl.win.createDiv();

    this.renderArticleInto(temp, article);

    const newEl = this.findArticleElementIn(temp, article);
    if (!newEl) {
      return false;
    }

    const nextArticle = this.articles[insertIdx];
    const referenceEl = nextArticle
      ? listEl.querySelector<HTMLElement>(
          `#article-${CSS.escape(nextArticle.guid)}`,
        )
      : null;

    if (nextArticle && !referenceEl) {
      return false;
    }

    this.articles.splice(insertIdx, 0, article);
    this.refreshFetchAllCoversState();

    if (referenceEl) {
      listEl.insertBefore(newEl, referenceEl);
    } else {
      listEl.appendChild(newEl);
    }

    // Script-driven expand ignores the stylesheet's reduced-motion rules, so
    // honor the preference here: show the row at full size, no expand.
    if (prefersReducedMotion(newEl.win)) {
      return true;
    }

    const naturalHeight = newEl.offsetHeight;
    setCssProps(newEl, {
      overflow: "hidden",
      "max-height": "0",
      opacity: "0",
      "margin-top": "0",
      "margin-bottom": "0",
      "padding-top": "0",
      "padding-bottom": "0",
    });

    window.requestAnimationFrame(() => {
      setCssProps(newEl, {
        transition:
          "opacity 150ms ease, max-height 200ms ease 100ms, margin 200ms ease 100ms, padding 200ms ease 100ms",
        "max-height": `${naturalHeight}px`,
        opacity: "1",
        "margin-top": "",
        "margin-bottom": "",
        "padding-top": "",
        "padding-bottom": "",
      });
    });

    window.setTimeout(() => {
      setCssProps(newEl, {
        overflow: "",
        "max-height": "",
        transition: "",
      });
    }, 320);

    return true;
  }

  /**
   * The article the list would select if `guid` left it now: the next rendered
   * row, else the previous one, read from the order on screen (#1468). Call it
   * before removing the row.
   */
  public getRenderedNeighbour(guid: string, feedUrl?: string): FeedItem | null {
    const targetEl = this.findRowEl(guid, feedUrl);
    const listEl = this.container.querySelector<HTMLElement>(
      ".rss-dashboard-articles-list",
    );
    if (!targetEl) return null;
    const row = findRenderedNeighbourRow(targetEl, listEl);
    if (!row) return null;
    return this.findArticleForRow(row);
  }

  private findRowEl(guid: string, feedUrl?: string): HTMLElement | undefined {
    return Array.from(
      this.container.querySelectorAll<HTMLElement>(
        `#article-${CSS.escape(guid)}`,
      ),
    ).find(
      (article) => feedUrl === undefined || article.dataset.feedUrl === feedUrl,
    );
  }

  private findArticleForRow(row: HTMLElement): FeedItem | null {
    return (
      this.articles.find(
        (article) =>
          row.id === `article-${article.guid}` &&
          (row.dataset.feedUrl === undefined ||
            article.feedUrl === row.dataset.feedUrl),
      ) ?? null
    );
  }

  public setSelectedArticle(
    article: FeedItem | null,
    options?: { forceCardTopAnchor?: boolean },
  ): void {
    this.selectedArticle = article;
    if (options?.forceCardTopAnchor) {
      this.pendingCardTopAnchor = true;
    }
    // Remove active class from any currently active element
    this.container
      .querySelectorAll<HTMLElement>(
        ".rss-dashboard-article-item.active, .rss-dashboard-article-card.active, .rss-dashboard-feed-item.active",
      )
      .forEach((el) => el.classList.remove("active"));
    if (!article) return;
    // Add active class to the newly selected article element
    const targetEl = this.container.querySelector<HTMLElement>(
      `#article-${CSS.escape(article.guid)}`,
    );
    if (targetEl) {
      targetEl.classList.add("active");
      this.scrollSelectedArticleIntoViewIfNeeded(article, {
        forceCardTopAnchor:
          options?.forceCardTopAnchor === true &&
          this.settings.viewStyle === "card",
      });
    }
  }

  public getCardNavigationTargetGuid(
    currentGuid: string,
    direction: CardNavigationDirection,
  ): string | null {
    const cards = Array.from(
      this.container.querySelectorAll<HTMLElement>(
        ".rss-dashboard-article-card",
      ),
    );
    if (cards.length === 0) {
      return null;
    }

    const currentIndex = cards.findIndex(
      (card) => card.dataset.articleGuid === currentGuid,
    );
    if (currentIndex === -1) {
      return cards[0]?.dataset.articleGuid ?? null;
    }

    return resolveCardNavigationTarget(
      groupCardsIntoRows(cards),
      currentGuid,
      direction,
    );
  }

  /**
   * Arm a one-shot ResizeObserver relock for card-view top-anchoring.
   *
   * Call this immediately after opening a split or sidebar reader leaf.
   * The relock fires after the container geometry settles (first resize
   * notification + one rAF debounce), which is later than any fixed
   * requestAnimationFrame delay and therefore captures the final grid
   * layout instead of an intermediate one.
   *
   * A 500 ms fallback timeout handles the edge case where the dashboard
   * container width does not change at all (e.g. the sidebar opens
   * without shrinking the main panel).
   */
  public scheduleCardTopAnchorOnResize(): void {
    this.pendingCardTopAnchor = true;

    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }

    const applyRelock = (): void => {
      if (
        this.pendingCardTopAnchor &&
        this.selectedArticle &&
        this.settings.viewStyle === "card"
      ) {
        this.scrollSelectedArticleIntoViewIfNeeded(this.selectedArticle, {
          forceCardTopAnchor: true,
        });
      }
      if (this.resizeObserver) {
        this.resizeObserver.disconnect();
        this.resizeObserver = null;
      }
    };

    const fallbackId = window.setTimeout(applyRelock, 500);

    this.resizeObserver = new ResizeObserver(() => {
      if (this.cardLayoutFrame !== null) {
        window.cancelAnimationFrame(this.cardLayoutFrame);
      }
      this.cardLayoutFrame = window.requestAnimationFrame(() => {
        this.cardLayoutFrame = null;
        window.clearTimeout(fallbackId);
        applyRelock();
      });
    });

    this.resizeObserver.observe(this.container);
  }

  /**
   * Scroll the selected card so its top edge aligns with the top of the
   * list container. Called from the `layout-change` handler in DashboardView
   * after Obsidian has fully committed its new panel geometry (post-animation).
   */
  public scrollSelectedCardToTop(): void {
    if (!this.selectedArticle || this.settings.viewStyle !== "card") {
      return;
    }
    const listEl = this.getArticlesListElement();
    const articleEl = this.container.querySelector<HTMLElement>(
      `#article-${CSS.escape(this.selectedArticle.guid)}`,
    );
    if (!listEl || !articleEl) {
      return;
    }
    const listRect = listEl.getBoundingClientRect();
    const articleRect = articleEl.getBoundingClientRect();
    listEl.scrollTop = Math.max(
      0,
      listEl.scrollTop + (articleRect.top - listRect.top),
    );
    this.pendingCardTopAnchor = false;
  }

  public updateArticleInPlace(article: FeedItem): void {
    // Merge into the rendered object rather than replacing it: each card's
    // action handlers hold that object, and callers such as Mark page as read
    // pass a fresh copy.
    const existingArticle = this.articles.find(
      (existing) =>
        existing.guid === article.guid && existing.feedUrl === article.feedUrl,
    );
    if (existingArticle && existingArticle !== article) {
      Object.assign(existingArticle, article);
    }

    const targetId = `article-${article.guid}`;
    const articleEls = Array.from(
      this.container.querySelectorAll<HTMLElement>(
        ".rss-dashboard-article-item, .rss-dashboard-article-card, .rss-dashboard-feed-item",
      ),
    ).filter(
      (el) => el.id === targetId && el.dataset.feedUrl === article.feedUrl,
    );

    if (articleEls.length === 0) {
      return;
    }

    articleEls.forEach((articleEl) => {
      this.syncArticleElement(articleEl, article);
    });
  }

  private syncArticleElement(articleEl: HTMLElement, article: FeedItem): void {
    articleEl.classList.toggle("read", !!article.read);
    articleEl.classList.toggle("unread", !article.read);
    articleEl.classList.toggle("saved", !!article.saved);
    articleEl.classList.toggle("starred", !!article.starred);
    articleEl.classList.toggle("unstarred", !article.starred);

    const readToggle = articleEl.querySelector<HTMLElement>(
      ".rss-dashboard-read-toggle",
    );
    if (readToggle) {
      readToggle.classList.toggle("read", !!article.read);
      readToggle.classList.toggle("unread", !article.read);
      setTooltip(
        readToggle,
        withBindingHint(
          article.read ? "Mark as unread" : "Mark as read",
          "toggle-read",
        ),
      );
      setIcon(readToggle, article.read ? "check-circle" : "circle");
    }

    const saveToggle = articleEl.querySelector<HTMLElement>(
      ".rss-dashboard-save-toggle",
    );
    if (saveToggle) {
      saveToggle.classList.toggle("saved", !!article.saved);
      setTooltip(
        saveToggle,
        withBindingHint(
          article.saved
            ? SAVED_ARTICLE_TOOLTIP
            : saveVersionTooltip(
                resolveSaveVersion(
                  this.settings.articleSaving,
                  this.getArticleSavedTemplate(article),
                ),
              ),
          "save-article",
        ),
      );
    }

    const starToggle = articleEl.querySelector<HTMLElement>(
      ".rss-dashboard-star-toggle",
    );
    if (starToggle) {
      starToggle.classList.toggle("starred", !!article.starred);
      starToggle.classList.toggle("unstarred", !article.starred);
      setTooltip(
        starToggle,
        withBindingHint(
          article.starred
            ? "Remove from starred items"
            : "Add to starred items",
          "toggle-star",
        ),
      );
      const starIcon = starToggle.querySelector<HTMLElement>(
        ".rss-dashboard-star-icon",
      );
      if (starIcon) {
        setIcon(starIcon, article.starred ? "star" : "star-off");
      }
    }

    this.syncArticleTags(articleEl, article);
  }

  private syncArticleTags(articleEl: HTMLElement, article: FeedItem): void {
    const tags = article.tags || [];
    // A compact row shows its tags as icons only, never as chips.
    if (articleEl.classList.contains(COMPACT_ROW_CLASS)) {
      renderCompactTagMarks(articleEl, tags, this.settings);
      return;
    }
    const existingContainers = Array.from(
      articleEl.querySelectorAll<HTMLElement>(".rss-dashboard-tag-container"),
    );

    const hasTags = tags.length > 0;
    if (articleEl.classList.contains("rss-dashboard-article-card")) {
      articleEl.classList.toggle(
        "rss-dashboard-article-card--has-tags",
        hasTags,
      );
    }
    if (!hasTags && existingContainers.length > 0) {
      existingContainers.forEach((container) => {
        // An article's tag strip can host its cover-image fetch control
        // (#1314): empty the chips and let the region below decide whether it
        // still has a reason to exist.
        if (
          container.closest(
            ".rss-dashboard-card-tags-region, .rss-dashboard-feed-tags-region",
          )
        ) {
          container.empty();
          return;
        }
        container.remove();
      });
      // A region with nothing left in it goes; one that still holds the control
      // stays, so the control keeps its place on an article with no tags.
      articleEl
        .querySelectorAll<HTMLElement>(
          ".rss-dashboard-card-tags-region, .rss-dashboard-feed-tags-region",
        )
        .forEach((region) => {
          if (!region.querySelector(`.${COVER_IMAGE_FETCH_BUTTON_CLASS}`)) {
            region.remove();
          }
        });
      return;
    }

    let tagsContainerAdded = false;
    if (hasTags && existingContainers.length === 0) {
      if (articleEl.classList.contains("rss-dashboard-article-card")) {
        const tagsContainer = this.ensureCardTagsContainer(articleEl);
        if (tagsContainer) {
          existingContainers.push(tagsContainer);
          tagsContainerAdded = true;
        }
      } else if (
        articleEl.classList.contains("rss-dashboard-list-item-bottom-row")
      ) {
        const articleContent = articleEl.querySelector<HTMLElement>(
          ".rss-dashboard-article-content",
        );
        const listFooter = articleEl.querySelector<HTMLElement>(
          ".rss-dashboard-list-footer",
        );
        if (articleContent) {
          const tagContainer = articleContent.createDiv({
            cls: "rss-dashboard-tag-container rss-dashboard-list-body-tags",
          });
          if (listFooter) {
            articleContent.insertBefore(tagContainer, listFooter);
          }
          existingContainers.push(tagContainer);
          tagsContainerAdded = true;
        }
      } else if (articleEl.classList.contains("rss-dashboard-feed-item")) {
        const tagsContainer = this.ensureFeedTagsContainer(articleEl);
        if (tagsContainer) {
          existingContainers.push(tagsContainer);
          tagsContainerAdded = true;
        }
      } else {
        const toolbar = articleEl.querySelector<HTMLElement>(
          ".rss-dashboard-action-toolbar",
        );
        if (toolbar) {
          const tagContainer = toolbar.createDiv({
            cls: "rss-dashboard-tag-container",
          });
          existingContainers.push(tagContainer);
          tagsContainerAdded = true;
        }
      }
    }

    if (tagsContainerAdded) {
      articleEl.classList.add("rss-dashboard-tags-newly-added");
    }

    existingContainers.forEach((container) => {
      const isCardTagStrip = !!container.closest(
        ".rss-dashboard-card-tags-region",
      );
      const isFeedTagStrip = !!container.closest(
        ".rss-dashboard-feed-tags-region",
      );
      if (
        (articleEl.classList.contains("rss-dashboard-article-card") &&
          isCardTagStrip) ||
        (articleEl.classList.contains("rss-dashboard-feed-item") &&
          isFeedTagStrip)
      ) {
        renderSingleRowCardTagChips(container, tags, this.settings);
        return;
      }

      this.renderTagChips(container, tags);
    });

    if (articleEl.classList.contains("rss-dashboard-article-card")) {
      this.scheduleCardTagLayout(articleEl);
    }
  }

  /**
   * Filter articles by search query (client-side filtering by title)
   */
  private filterArticlesBySearch(query: string): void {
    const articlesList = this.container.querySelector(
      ".rss-dashboard-articles-list",
    );

    if (!articlesList) return;

    const pageSearchActive =
      this.articleSearchScope === "page" && isArticleSearchActive(query);

    const articleElements = articlesList.querySelectorAll(
      ".rss-dashboard-article-item, .rss-dashboard-article-card, .rss-dashboard-feed-item",
    );

    const parsedQuery = parseArticleSearchQuery(query);
    articleElements.forEach((el) => {
      const titleEl = el.querySelector(".rss-dashboard-article-title");
      const title =
        (titleEl as HTMLElement | null)?.dataset.articleTitle ??
        titleEl?.textContent ??
        "";

      const matches =
        parsedQuery.kind === "regex"
          ? (this.articleSearchMatchTitles?.has(title) ?? false)
          : articleTitleMatchesSearch(
              title,
              query,
              this.appliedSearchMatchCase,
            );
      if (!pageSearchActive || matches) {
        (el as HTMLElement).classList.remove(SEARCH_HIDDEN_CLASS);
      } else {
        (el as HTMLElement).classList.add(SEARCH_HIDDEN_CLASS);
      }
    });
    this.refreshFetchAllCoversState();
  }

  /**
   * Applies the per-device mirrored-footer modifier to the articles-list root.
   * The value is read from vault-local storage, so it never reaches settings.
   */
  private applyLeftHandedLayoutClass(articlesList: HTMLElement): void {
    articlesList.toggleClass(
      LEFT_HANDED_LAYOUT_ROOT_CLASS,
      loadLeftHandedLayout(this.app),
    );
  }

  /** Card press scale is a CSS modifier on the articles-list root (#1727). */
  private applyCardPressAnimationClass(articlesList: HTMLElement): void {
    articlesList.toggleClass(
      "rss-dashboard-card-press-scale",
      this.settings.display.cardPressAnimation ?? true,
    );
  }

  /** Re-applies the setting to the rendered list without rebuilding it. */
  public refreshCardPressAnimation(): void {
    const articlesList = this.container.querySelector<HTMLElement>(
      ".rss-dashboard-articles-list",
    );
    if (articlesList) {
      this.applyCardPressAnimationClass(articlesList);
    }
  }

  private renderEmptyState(articlesList: HTMLElement): void {
    const emptyState = new ArticleEmptyState();
    const actionTarget = this.emptyStateContext?.actionTarget;
    const onAction =
      actionTarget === "per-feed-settings"
        ? this.callbacks.onOpenPerFeedSettings
        : actionTarget === "view-filter"
          ? this.callbacks.onOpenViewFilters
          : undefined;
    emptyState.render(
      articlesList,
      this.emptyStateContext ?? {
        type: "NoArticlesAtAll",
        unfilteredCount: 0,
      },
      {
        onAction,
        // The view-filter action opens the Filter menu, a popup.
        hasPopup: actionTarget === "view-filter" ? "dialog" : undefined,
      },
    );
  }

  private renderPagination(): void {
    const paginationWrapper = this.container.createDiv({
      cls: "rss-dashboard-pagination-wrapper",
    });
    renderPaginationUtil({
      container: paginationWrapper,
      currentPage: this.currentPage,
      totalPages: this.totalPages,
      pageSize: this.pageSize,
      totalArticles: this.totalArticles,
      articles: this.articles,
      deps: {
        isMobileViewport: () => this.isMobileViewport(),
        onPageChange: (page: number) => this.callbacks.onPageChange(page),
        onPageSizeChange: (pageSize: number) =>
          this.callbacks.onPageSizeChange(pageSize),
        onMarkPageAsRead: this.callbacks.onMarkPageAsRead,
        onPersistSettings: this.callbacks.onPersistSettings,
        onRerender: () => this.render(),
        notices: {
          show: (message: string) => new Notice(message),
        },
      },
    });
  }

  /**
   * Activating the separate cover-image control selects its card before the
   * control runs, so the shortcut in its tooltip refers to the card just used.
   * The capture phase runs ahead of the control's own handler, which may
   * remove the card (#1468). Article toolbar actions do not change selection.
   * Enter and Space reach the control as keydown, not click.
   */
  private attachControlActivation(articlesList: HTMLElement): void {
    const report = (event: Event, byMouse: boolean): void => {
      const target = event.target;
      // `instanceof HTMLElement` is false for elements a popout window created.
      if (!isDomNode(target) || !target.instanceOf(HTMLElement)) return;
      if (!target.closest(ARTICLE_CONTROL_SELECTOR)) return;
      const row = target.closest<HTMLElement>(ARTICLE_ROW_SELECTOR);
      const article = row ? this.findArticleForRow(row) : null;
      if (article) this.callbacks.onArticleControlActivate?.(article, byMouse);
    };
    articlesList.addEventListener(
      "click",
      (event) => report(event, event.detail > 0),
      true,
    );
    articlesList.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Enter" || event.key === " ") report(event, false);
      },
      true,
    );
  }

  private createArticlesListContainer(): HTMLElement {
    const articlesList = this.container.createDiv({
      cls: `rss-dashboard-articles-list rss-dashboard-${this.settings.viewStyle}-view`,
    });
    this.applyLeftHandedLayoutClass(articlesList);
    this.applyCardPressAnimationClass(articlesList);
    this.attachControlActivation(articlesList);
    articlesList.style.setProperty(
      "--rss-dashboard-article-title-scale",
      String(this.getArticleTitleScale()),
    );
    if (this.settings.viewStyle === "card") {
      // Keep card layout controls in one render-time path so both hamburger
      // controls and formal settings stay in sync with the same persisted fields.
      const cardSpacing = this.getCardSpacing();

      this.applyCardGridLayout(articlesList, this.container.clientWidth);

      articlesList.style.setProperty(
        "--rss-dashboard-card-gap",
        `${cardSpacing}px`,
      );
    }
    if (
      this.settings.viewStyle === "list" &&
      this.settings.display.listDensity === "compact"
    ) {
      // The toolbar settings lay out comfortable rows only (#2292).
      articlesList.addClass("rss-dashboard-compact-list");
      return articlesList;
    }
    const showToolbar = this.shouldShowToolbarForView(this.settings.viewStyle);
    articlesList.toggleClass(
      "rss-dashboard-mobile-toolbar-hidden",
      !showToolbar,
    );

    if (this.settings.viewStyle === "list" && showToolbar) {
      articlesList.addClass(
        `rss-dashboard-mobile-list-style-${this.getMobileListToolbarStyle()}`,
      );
    }
    return articlesList;
  }

  private renderArticlesInView(
    target: HTMLElement,
    articles: FeedItem[],
  ): void {
    if (this.settings.viewStyle === "list") {
      this.renderListView(target, articles);
    } else if (this.settings.viewStyle === "feed") {
      this.renderFeedView(target, articles);
    } else {
      this.renderCardView(target, articles);
      this.scheduleCardTagLayout(target);
    }
  }

  private renderArticleGroup(
    articlesList: HTMLElement,
    groupName: string,
    groupArticles: FeedItem[],
  ): void {
    const groupContainer = articlesList.createDiv({
      cls: "rss-dashboard-article-group",
    });

    const groupHeader = groupContainer.createDiv({
      cls: "rss-dashboard-article-group-header setting-item setting-item-heading",
    });

    // Initialize collapsed state from settings if present
    const isInitiallyCollapsed =
      Array.isArray(this.settings.collapsedFeedSections) &&
      this.settings.collapsedFeedSections.includes(groupName);

    const groupToggle = groupHeader.createEl("button", {
      cls: "rss-dashboard-article-group-toggle",
      attr: {
        type: "button",
        "aria-label": `Toggle ${groupName} group`,
        "aria-expanded": String(!isInitiallyCollapsed),
      },
    });
    setIcon(
      groupToggle,
      isInitiallyCollapsed ? "chevron-right" : "chevron-down",
    );

    this.renderGroupIcon(groupHeader, groupArticles);

    groupHeader.createDiv({
      cls: "rss-dashboard-article-group-title setting-item-name",
      text: groupName,
    });

    const groupContent = groupContainer.createDiv({
      cls: `rss-dashboard-article-group-content ${isInitiallyCollapsed ? "collapsed" : ""}`,
    });

    if (this.settings.articleGroupBy === "feed") {
      groupContent.addClass("rss-dashboard-feed-headed");
    }
    this.renderGroupArticles(groupContent, groupArticles);

    const toggleGroup = (): void => {
      const isCollapsed = groupContent.classList.toggle("collapsed");
      groupToggle.textContent = isCollapsed ? "▶" : "▼";
      setIcon(groupToggle, isCollapsed ? "chevron-right" : "chevron-down");
      groupToggle.setAttribute("aria-expanded", String(!isCollapsed));

      // Persist collapsed state to settings
      this.onToggleFeedSectionCollapse(groupName, isCollapsed);
    };

    groupToggle.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleGroup();
    });
    groupHeader.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).closest("button") === groupToggle) return;
      toggleGroup();
    });
  }

  private renderGroupIcon(header: HTMLElement, articles: FeedItem[]): void {
    const icon = header.createDiv({ cls: "rss-dashboard-group-icon" });
    const groupBy = this.settings.articleGroupBy;
    const first = articles[0];
    if (groupBy === "feed" && first) {
      this.renderFeedIcon(icon, first.feedUrl, first.mediaType);
    } else {
      const isDate = groupBy === "date" || groupBy === "date_feed";
      setIcon(icon, isDate ? "calendar" : "folder");
    }
  }

  private renderGroupArticles(target: HTMLElement, articles: FeedItem[]): void {
    // The feed view draws its own feed sections.
    if (
      this.settings.viewStyle === "feed" ||
      !hasNestedFeedGroups(this.settings.articleGroupBy)
    ) {
      this.renderArticlesInView(target, articles);
      return;
    }
    renderFeedSections(
      target,
      articles,
      this.getBaseViewContext(),
      this.getViewDeps(),
      (cards, feedArticles) => this.renderArticlesInView(cards, feedArticles),
    );
  }

  private renderArticles(): void {
    const paginationOnTop =
      (this.settings.display.paginationPosition ?? "bottom") === "top";
    if (paginationOnTop && this.articles.length > 0) {
      this.renderPagination();
    }

    const articlesList = this.createArticlesListContainer();

    if (this.articles.length === 0) {
      this.renderEmptyState(articlesList);
      return;
    }

    const feedViewGroupsByFeed =
      this.settings.viewStyle === "feed" &&
      this.settings.articleGroupBy === "feed";
    if (this.settings.articleGroupBy === "none" || feedViewGroupsByFeed) {
      this.renderArticlesInView(articlesList, this.articles);
    } else {
      const groupedArticles = this.groupArticles(
        this.articles,
        this.settings.articleGroupBy,
      );
      for (const [groupName, items] of groupedArticles) {
        this.renderArticleGroup(articlesList, groupName, items);
      }
    }

    if (!paginationOnTop) {
      this.renderPagination();
    }
  }

  private groupArticles(
    articles: FeedItem[],
    groupBy: ArticleGroupByOption,
  ): Map<string, FeedItem[]> {
    return groupArticlesUtil(
      articles,
      groupBy,
      (feedUrl: string) => this.getFeedFolder(feedUrl),
      this.settings.useFirstSeenDateFallback,
    );
  }

  private getFeedFolder(feedUrl: string): string | undefined {
    return getFeedFolderUtil(feedUrl, this.settings.feeds);
  }

  private getBaseViewContext(): BaseViewContext {
    return {
      selectedArticle: this.selectedArticle,
      showFeedSource: this.showFeedSource,
      settings: this.settings,
      tagAppearanceSettings: this.settings,
      resolveCachedImageUrl: this.callbacks.onResolveCachedImageUrl,
      highlightService: this.highlightService,
      callbacks: this.callbacks,
    };
  }

  private getViewDeps(): ViewDeps {
    return {
      renderFeedIcon: (container, feedUrl, mediaType) =>
        this.renderFeedIcon(container, feedUrl, mediaType),
      createArticleActionButtons: (actionToolbar, article, mode) =>
        this.createArticleActionButtons(actionToolbar, article, mode),
      showArticleContextMenu: (event, article) =>
        this.showArticleContextMenu(event, article),
      onRowSwipe: this.areRowSwipesActive()
        ? (article, action) => this.runRowSwipe(article, action)
        : undefined,
      ...this.getCoverImageActionDeps(),
      scheduleMathRendering: (element: HTMLElement) =>
        this.callbacks.onRenderArticleTitle?.(element),
      scheduleCardTagLayout: (card) => this.scheduleCardTagLayout(card),
      onToggleFeedSectionCollapse: (feedSourceName, isCollapsed) =>
        this.onToggleFeedSectionCollapse(feedSourceName, isCollapsed),
    };
  }

  private areRowSwipesActive(): boolean {
    return (
      areArticleRowSwipesEnabled(this.settings.display) &&
      !this.callbacks.isReadOnlyStorage?.()
    );
  }

  private runRowSwipe(article: FeedItem, action: RowSwipeAction): void {
    const updates: Partial<FeedItem> =
      action === "read"
        ? { read: !article.read }
        : { starred: !article.starred };
    this.callbacks.onArticleUpdate(article, updates, false);
    // The update drops the row at once when it no longer matches the filters.
    if (this.hasArticle(article.guid, article.feedUrl)) return;
    showRowSwipeUndo(updates, (previous) =>
      this.callbacks.onArticleUpdate(article, previous, false),
    );
  }

  /** The handlers a cover-image action runs through, wherever it starts. */
  private getCoverImageActionDeps(): CoverImageActionDeps {
    return {
      fetchCoverImage: this.callbacks.onFetchCoverImage,
      restoreCoverImage: this.callbacks.onRestoreCoverImage,
      replaceArticle: (article: FeedItem) => {
        this.replaceArticleInPlace(article);
      },
    };
  }

  private renderFeedIcon(
    container: HTMLElement,
    feedUrl: string,
    mediaType?: "article" | "video" | "podcast",
  ): void {
    renderFeedIconUtil(container, feedUrl, mediaType, {
      feeds: this.settings.feeds,
      display: this.settings.display,
    });
  }

  private showTagsDropdownPortal(anchor: HTMLElement, article: FeedItem): void {
    this.createPortalDropdown(anchor, article, (tag, checked) => {
      const previousTags = article.tags ?? [];
      let nextTags = previousTags;
      if (checked) {
        if (!previousTags.some((t) => t.name === tag.name)) {
          nextTags = [...previousTags, { ...tag }];
        }
      } else {
        nextTags = previousTags.filter((t) => t.name !== tag.name);
      }
      const tagUpdates = getManualTagUpdates(article, nextTags);
      article.tags = tagUpdates.tags;
      article.autoTagExceptions = tagUpdates.autoTagExceptions;

      // Keep the rendered object in `this.articles`: the card's handlers hold
      // it, and tag edits resync only the objects listed there.
      this.updateArticleInPlace(article);

      this.callbacks.onArticleUpdate(article, tagUpdates, false);

      const targetId = `article-${article.guid}`;
      const articleEls = Array.from(
        this.container.querySelectorAll<HTMLElement>(
          ".rss-dashboard-article-item, .rss-dashboard-article-card, .rss-dashboard-feed-item",
        ),
      ).filter((el) => el.id === targetId);

      if (articleEls.length > 0) {
        articleEls.forEach((articleEl) => {
          articleEl.classList.add("rss-dashboard-tag-change-feedback");
          window.setTimeout(() => {
            articleEl.classList.remove("rss-dashboard-tag-change-feedback");
          }, 200);
        });
      } else {
        const tempIndicator = activeDocument.body.createDiv({
          cls: "rss-dashboard-tag-change-notification",
          text: `Tag "${tag.name}" ${checked ? "added" : "removed"}`,
        });
        window.setTimeout(() => {
          if (tempIndicator.parentNode) {
            tempIndicator.parentNode.removeChild(tempIndicator);
          }
        }, 1500);
      }
    });
  }

  /**
   * The saved template this article's save will use, so the save tooltip can
   * name the version that save writes (#1184).
   */
  private getArticleSavedTemplate(
    article: FeedItem,
  ): SavedTemplate | undefined {
    const articleSaving = this.settings.articleSaving;
    return resolveSavedTemplateForArticle(
      article,
      this.settings.feeds ?? [],
      articleSaving.savedTemplates ?? [],
      articleSaving.globalDefaultTemplateId,
    );
  }

  private createArticleActionButtons(
    actionToolbar: HTMLElement,
    article: FeedItem,
    mode: ActionButtonsMode,
  ): void {
    createArticleActionButtonsUtil({
      article,
      actionToolbar,
      mode,
      savedTemplate: this.getArticleSavedTemplate(article),
      settings: this.settings,
      callbacks: this.callbacks,
      podcastDownloadService: this.callbacks.podcastDownloadService,
      deps: {
        showTagsDropdown: (anchor, art) =>
          this.showTagsDropdownPortal(anchor, art),
        isReadOnlyStorage: this.callbacks.isReadOnlyStorage?.() ?? false,
      },
    });
  }

  private renderFeedView(container: HTMLElement, articles: FeedItem[]): void {
    renderFeedViewUtil(
      container,
      articles,
      this.getBaseViewContext(),
      this.getViewDeps(),
    );
  }

  private renderListView(container: HTMLElement, articles: FeedItem[]): void {
    renderListViewUtil(
      container,
      articles,
      {
        ...this.getBaseViewContext(),
        showListToolbar: this.shouldShowToolbarForView("list"),
        listToolbarStyle: this.getMobileListToolbarStyle(),
      },
      this.getViewDeps(),
    );
  }

  private renderCardView(container: HTMLElement, articles: FeedItem[]): void {
    renderCardViewUtil(
      container,
      articles,
      {
        ...this.getBaseViewContext(),
        showCardToolbar: this.shouldShowToolbarForView("card"),
      },
      this.getViewDeps(),
    );
  }

  private showArticleContextMenu(event: MouseEvent, article: FeedItem): void {
    const fetchCoverImage = this.callbacks.onFetchCoverImage;
    const coverImageAction = this.resolveOfferedCoverImageAction(article);
    showArticleContextMenuUtil(event, article, {
      callbacks: {
        ...this.callbacks,
        onFetchCoverImage: fetchCoverImage
          ? (target: FeedItem) =>
              this.fetchCoverImageWithBusyState(target, fetchCoverImage)
          : undefined,
        onCoverImageChanged: (updated: FeedItem) =>
          this.replaceArticleInPlace(updated),
        onEditTags: this.callbacks.isReadOnlyStorage?.()
          ? undefined
          : (target: FeedItem) => this.showTagsDropdownForRow(target),
      },
      coverImageAction: coverImageAction ?? undefined,
      settings: { articleSaving: this.settings.articleSaving },
    });
  }

  /** Opens the tag list at the row's own button, or at the row without one. */
  private showTagsDropdownForRow(article: FeedItem): void {
    const rowEl = this.findArticleElement(article);
    if (!rowEl) return;
    const button = rowEl.querySelector<HTMLElement>(
      ".rss-dashboard-tags-toggle",
    );
    this.showTagsDropdownPortal(
      button?.getClientRects().length ? button : rowEl,
      article,
    );
  }

  /**
   * The fetch the header's fetch-all run uses, or undefined when the dashboard
   * supplies none. The quiet variant is preferred so the run ends with one
   * summary rather than a Notice for every card that had no image.
   */
  private getBulkCoverImageFetcher():
    ((article: FeedItem) => Promise<boolean>) | undefined {
    return (
      this.callbacks.onFetchCoverImageQuiet ?? this.callbacks.onFetchCoverImage
    );
  }

  /** What the cover control and the context menu may offer on this surface. */
  private getCoverImageAvailability(
    hasFetcher: boolean,
  ): CoverImageAvailability {
    return {
      hasFetcher,
      hasRestorer: !!this.callbacks.onRestoreCoverImage,
      showCoverImage: this.settings.display.showCoverImage,
    };
  }

  /**
   * The cards the fetch-all button would run on: the page's cards whose own
   * control offers the fetch, that a search has not hidden.
   */
  private getFetchAllCoversTargets(): FeedItem[] {
    if (this.settings.viewStyle === "list") return [];
    const hidden = new Set(
      Array.from(
        this.container.querySelectorAll<HTMLElement>(`.${SEARCH_HIDDEN_CLASS}`),
      ).map((el) => `${el.dataset.feedUrl}\n${el.id}`),
    );
    return selectBulkCoverImageTargets(
      this.articles,
      this.getCoverImageAvailability(!!this.getBulkCoverImageFetcher()),
    ).filter(
      (article) => !hidden.has(`${article.feedUrl}\narticle-${article.guid}`),
    );
  }

  /** Moves the header's fetch-all button to what the page now offers it. */
  private refreshFetchAllCoversState(): void {
    this.header?.setFetchAllCoversState(this.fetchAllCovers.getState());
  }

  /**
   * The cover action this surface offers for an article, or null. Answers
   * through the same offer resolver as the visible control, plus the List view
   * check the context menu applies, because List renders no cover for the
   * action to change.
   */
  private resolveOfferedCoverImageAction(
    article: FeedItem,
  ): CoverImageAction | null {
    if (this.settings.viewStyle === "list") return null;
    return resolveCoverImageOffer(
      article,
      this.getCoverImageAvailability(!!this.callbacks.onFetchCoverImage),
    );
  }

  /**
   * Runs one article's offered cover-image action from the dashboard keyboard
   * route (#1466). The role is resolved at the moment of the press, through the
   * same offer resolver as the control and the context menu, so a fetch and the
   * restore that follows it alternate.
   *
   * Resolves true when the surface offered an action and the press is handled.
   * False leaves the key unhandled, with no notice, request or selection
   * change, exactly as when the control and the menu offer nothing.
   */
  public runSelectedCoverImageAction(article: FeedItem): boolean {
    const action = this.resolveOfferedCoverImageAction(article);
    if (!action) return false;

    const articleEl = this.findArticleElement(article);
    // The article already shows a fetch running, whether this shortcut, the
    // control or the context menu started it. Leave it alone rather than start
    // a second page request; the press still belongs to the surface.
    if (
      action.role === "fetch" &&
      articleEl?.classList.contains(COVER_IMAGE_BUSY_CLASS)
    ) {
      return true;
    }

    void runCoverImageAction(
      { article, articleEl, deps: this.getCoverImageActionDeps() },
      action.role,
    );
    return true;
  }

  /**
   * Rebuilds one article's rendered element from the current article data, so a
   * field the in-place sync does not carry — a fetched cover image (#1314) —
   * appears without a full dashboard re-render. Focus follows to the same
   * control in the new element when the replaced one held it.
   */
  public replaceArticleInPlace(article: FeedItem): boolean {
    const listEl = this.getArticleScrollEl();
    if (!listEl) return false;

    const targetEl = this.findArticleElement(article);
    if (!targetEl) return false;

    // Build the replacement detached: createDiv() on a Document appends to the
    // document itself, which throws once <html> exists (#409).
    const temp = listEl.win.createDiv();
    this.renderArticleInto(temp, article);

    // Find the item by identity rather than taking the first child: in a
    // grouped feed view the renderer wraps one article in a section of its own
    // (#1314), and that wrapper must not replace the item.
    const newEl = this.findArticleElementIn(temp, article);
    if (!newEl) return false;

    const scrollPos = listEl.scrollTop;
    // `activeElement` lives on the Document, not the Window; use the element's
    // own document so a popout window works the same way.
    const ownerDocument = targetEl.ownerDocument;
    const focused = ownerDocument.activeElement;
    const hadFocus = !!focused && targetEl.contains(focused);
    targetEl.replaceWith(newEl);
    listEl.scrollTop = scrollPos;
    // A rebuilt card may have gained or lost the cover the fetch-all run looks for.
    this.refreshFetchAllCoversState();

    if (hadFocus) {
      // The element is new, so focus returns to its cover control, or to the
      // card's opener when the control is no longer offered.
      const focusTarget =
        newEl.querySelector<HTMLElement>(
          `.${COVER_IMAGE_FETCH_BUTTON_CLASS}`,
        ) ??
        newEl.querySelector<HTMLElement>(".rss-dashboard-card-open-button");
      focusTarget?.focus();
    }
    return true;
  }

  /**
   * Renders one article with the current view style into `container`. One
   * implementation for the two in-place paths, so neither can drift from the
   * view the list is actually showing.
   */
  private renderArticleInto(container: HTMLElement, article: FeedItem): void {
    if (this.settings.viewStyle === "list") {
      this.renderListView(container, [article]);
    } else if (this.settings.viewStyle === "feed") {
      this.renderFeedView(container, [article]);
    } else {
      this.renderCardView(container, [article]);
    }
  }

  private getArticleScrollEl(): HTMLElement | null {
    return this.container.querySelector<HTMLElement>(
      ".rss-dashboard-articles-list",
    );
  }

  /** The rendered element for one article, in whichever view rendered it. */
  private findArticleElement(article: FeedItem): HTMLElement | null {
    const listEl = this.getArticleScrollEl();
    if (!listEl) return null;
    return this.findArticleElementIn(listEl, article);
  }

  /** The rendered element for `article` anywhere inside `root`. */
  private findArticleElementIn(
    root: ParentNode,
    article: FeedItem,
  ): HTMLElement | null {
    return (
      Array.from(
        root.querySelectorAll<HTMLElement>(
          ".rss-dashboard-article-card, .rss-dashboard-feed-item, .rss-dashboard-article-item",
        ),
      ).find(
        (el) =>
          el.id === `article-${article.guid}` &&
          el.dataset.feedUrl === article.feedUrl,
      ) ?? null
    );
  }

  /**
   * Runs the cover-image fetch with the progress state the article's element
   * shows (#1314), so the context-menu path reports it exactly as the in-card
   * control does.
   */
  private async fetchCoverImageWithBusyState(
    article: FeedItem,
    fetch: (article: FeedItem) => Promise<boolean>,
  ): Promise<boolean> {
    return withCoverImageBusyState(this.findArticleElement(article), () =>
      fetch(article),
    );
  }

  private createPortalDropdown(
    toggleElement: HTMLElement,
    article: FeedItem,
    onTagChange: (tag: Tag, checked: boolean) => void,
  ): void {
    const isSameAnchor = this.currentTagsDropdownAnchor === toggleElement;
    if (this.tagsDropdownCleanup) {
      this.tagsDropdownCleanup();
      this.tagsDropdownCleanup = null;
      if (isSameAnchor) {
        this.currentTagsDropdownAnchor = null;
        return;
      }
    }

    this.currentTagsDropdownAnchor = toggleElement;

    const cleanup = createTagsDropdownPortal({
      app: this.app,
      anchor: toggleElement,
      settings: this.settings,
      item: article,
      onTagAssignmentChange: onTagChange,
      onConfirmTagDeletion: (tag) => confirmTagDeletion(this.app, tag.name),
      onPersistSettings: () => this.persistSettings(),
      onAfterSettingsTagsMutated: () => {
        this.refreshVisibleArticleTags();
        this.callbacks.onTagsMutated?.();
      },
      onOpenTagsSettings: this.callbacks.onOpenTagsSettings,
      appContainer: this.container,
      containTab: true,
      onOpen: (portal) => {
        this.tagsDropdownPortal = portal;
      },
      onClosed: () => {
        if (this.tagsDropdownCleanup === cleanup) {
          this.tagsDropdownCleanup = null;
          this.currentTagsDropdownAnchor = null;
          this.tagsDropdownPortal = null;
        }
      },
    });
    this.tagsDropdownCleanup = cleanup;
  }

  updateRefreshButtonText(text: string): void {
    if (this.refreshButton) {
      setTooltip(this.refreshButton, text);
    }
  }

  private setRefreshButtonsRefreshing(refreshing: boolean): void {
    this.container
      .querySelectorAll<HTMLElement>(".rss-dashboard-refresh-button")
      .forEach((button) => button.classList.toggle("refreshing", refreshing));
  }

  private async handleRefreshButtonClick(): Promise<void> {
    this.setRefreshButtonsRefreshing(true);
    try {
      await Promise.resolve(this.callbacks.onRefreshFeeds());
    } finally {
      this.setRefreshButtonsRefreshing(false);
    }
  }

  private onToggleFeedSectionCollapse(
    feedSourceName: string,
    isCollapsed: boolean,
  ): void {
    // Initialize collapsedFeedSections if not already present
    if (!this.settings.collapsedFeedSections) {
      this.settings.collapsedFeedSections = [];
    }

    // Update the collapsed state
    if (isCollapsed) {
      // Add to collapsed list if not already there
      if (!this.settings.collapsedFeedSections.includes(feedSourceName)) {
        this.settings.collapsedFeedSections.push(feedSourceName);
      }
    } else {
      // Remove from collapsed list
      this.settings.collapsedFeedSections =
        this.settings.collapsedFeedSections.filter(
          (name) => name !== feedSourceName,
        );
    }

    // Persist the changes
    this.persistSettings();
  }
}
