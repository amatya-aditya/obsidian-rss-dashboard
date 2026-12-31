import { App, Setting, Notice, setIcon } from "obsidian";
import { AccessibleModal } from "../../utils/accessible-modal";
import type RssDashboardPlugin from "../../../main";
import type {
  Feed,
  ArticleContentFirst,
  AutoQueueSettings,
  FeedEncoding,
  FeedKeywordRulesSettings,
} from "../../types/types";
import { FolderSuggest } from "../../components/folder-suggest";
import { renderKeywordFilterEditor } from "../../components/keyword-filter-editor";
import { settingsUiCompatibility } from "../../settings/settings-ui-compat";
import { isValidFeedTitle } from "../../utils/validation";
import { renderFeedWindowTabs, type FeedWindowTabs } from "./feed-window";
import { renderFeedResultLine, type FeedResultLine } from "./feed-result-line";
import { renderFeedTagsField } from "./feed-tags-field";
import { MediaService } from "../../services/media-service";
import { canAutoQueue } from "../../services/playback-queue-service";
import { renderFeedErrorKinds } from "../../components/feed-error-section";
import { getFeedErrorDetail } from "../../utils/feed-error";
import { addInputClearButton } from "../../utils/input-clear-button";
import { decorateFolderSelectorInput } from "./folder-selector-field";
import { loadEditFeed } from "./edit-feed-load";
import type { EditFeedLoadHost } from "./edit-feed-load";
import {
  renderAutoQueueSetting,
  renderEditFeedOptionsSection,
} from "./edit-feed-options-section";
import type { EditFeedOptionsHost } from "./edit-feed-options-section";
import { saveEditedFeed } from "./edit-feed-save";
import type { EditFeedSaveHost } from "./edit-feed-save";
import { readEditFeedFields, rebaseEditFeedFields } from "./edit-feed-fields";
import type { EditFeedFields } from "./edit-feed-fields";
import { getDefaultItemLimit } from "../../utils/mobile-settings";
import { findLiveFeed } from "../../utils/live-feed";

/**
 * The edit modal's read-only label for the refresh kind. The dialog uses the
 * shorter `Refresh failed`; this surface names it as the stored last attempt so
 * it reads apart from the live result of Load above it.
 */
const STORED_REFRESH_FAILURE_LABEL = "Last refresh failed";

export interface EditFeedModalOptions {
  expandSection?: "per-feed" | "rules";
  highlightSection?: "per-feed" | "rules";
  onDelete?: () => void;
}

const PER_FEED_HIGHLIGHT_DURATION_MS = 3000;

export class EditFeedModal extends AccessibleModal {
  private readonly openedFeed: Feed;
  /** The feed's values the window started from. */
  private openedFields: EditFeedFields;
  plugin: RssDashboardPlugin;
  onSave: () => void;

  // --- State properties ---
  private url: string;
  private title: string;
  private folder: string;
  private customTags: string[];
  private feedEncoding: FeedEncoding;
  private articleContentFirst: ArticleContentFirst | undefined;
  private autoQueuePosition: AutoQueueSettings["position"] | undefined;
  private originalCustomTags: string[];
  private autoDeleteDuration: number;
  private maxItemsLimit: number;
  private scanInterval: number;
  private refreshTimeoutSeconds: number | undefined;
  private excludeFromRefresh: boolean;
  private customTemplate: string;
  private feedKeywordRules: FeedKeywordRulesSettings;

  // --- DOM References ---
  private titleInput!: HTMLInputElement;
  private urlInput!: HTMLInputElement;
  private folderInput!: HTMLInputElement;
  private loadBtn!: HTMLButtonElement;
  private tabs!: FeedWindowTabs;
  private resultLine!: FeedResultLine;

  constructor(
    app: App,
    plugin: RssDashboardPlugin,
    feed: Feed,
    onSave: () => void,
    private options?: EditFeedModalOptions,
  ) {
    super(app);
    this.openedFeed = feed;
    this.plugin = plugin;
    this.onSave = onSave;

    const fields = this.readFeedFields();
    this.openedFields = fields;
    this.url = fields.url;
    this.title = fields.title;
    this.folder = fields.folder;
    this.originalCustomTags = [...fields.customTags];
    this.customTags = [...fields.customTags];
    this.feedEncoding = fields.feedEncoding;
    this.articleContentFirst = fields.articleContentFirst;
    this.autoQueuePosition = fields.autoQueuePosition;
    this.autoDeleteDuration = fields.autoDeleteDuration;
    this.maxItemsLimit = fields.maxItemsLimit;
    this.scanInterval = fields.scanInterval;
    this.refreshTimeoutSeconds = fields.refreshTimeoutSeconds;
    this.excludeFromRefresh = fields.excludeFromRefresh;
    this.customTemplate = fields.customTemplate;
    // The rules editor changes them in place.
    this.feedKeywordRules = structuredClone(fields.feedKeywordRules);
  }

  private readFeedFields(): EditFeedFields {
    return readEditFeedFields(
      this.feed,
      getDefaultItemLimit(this.plugin.settings),
    );
  }

  private windowFields(): EditFeedFields {
    return {
      url: this.url,
      title: this.title,
      folder: this.folderInput?.value || this.folder,
      customTags: this.customTags,
      feedEncoding: this.feedEncoding,
      articleContentFirst: this.articleContentFirst,
      autoQueuePosition: this.autoQueuePosition,
      autoDeleteDuration: this.autoDeleteDuration,
      maxItemsLimit: this.maxItemsLimit,
      scanInterval: this.scanInterval,
      refreshTimeoutSeconds: this.refreshTimeoutSeconds,
      excludeFromRefresh: this.excludeFromRefresh,
      customTemplate: this.customTemplate,
      feedKeywordRules: this.feedKeywordRules,
    };
  }

  private setWindowFields(fields: EditFeedFields, opened: EditFeedFields) {
    Object.assign(this, fields);
    if (this.folderInput) this.folderInput.value = fields.folder;
    this.originalCustomTags = [...opened.customTags];
    this.openedFields = opened;
  }

  /** Keeps what synced files changed since the window opened (#2240). */
  takeSyncedFields(): void {
    const live = this.readFeedFields();
    this.setWindowFields(
      rebaseEditFeedFields(this.windowFields(), this.openedFields, live),
      live,
    );
  }

  /** Whether the feed still exists; tells the user when it does not. */
  checkFeedExists(): boolean {
    if (findLiveFeed(this.plugin.settings.feeds, this.openedFeed)) return true;
    new Notice("This feed no longer exists");
    return false;
  }

  /** The feed this window edits, also after synced files replaced it (#2227). */
  get feed(): Feed {
    return (
      findLiveFeed(this.plugin.settings.feeds, this.openedFeed) ??
      this.openedFeed
    );
  }

  onOpen() {
    this.setupModalContainer();
    this.renderHeader();
    this.tabs = renderFeedWindowTabs(this.contentEl, this.initialTab());
    this.renderUrlSection();
    this.renderDetailsSection();
    this.renderFeedOptionsSection();
    this.renderKeywordRulesSection();
    this.renderActionButtons();

    window.setTimeout(() => {
      this.titleInput?.focus();
      this.titleInput?.select();
    }, 0);
  }

  private initialTab() {
    const section =
      this.options?.expandSection ?? this.options?.highlightSection;
    if (section === "per-feed") return "options";
    return section ?? "feed";
  }

  /* ============================================
   * 1. Modal Setup & Header
   * Initializes modal container and renders titles
   * ============================================ */
  private setupModalContainer() {
    this.modalEl.className +=
      " rss-dashboard-modal rss-dashboard-modal-container rss-feed-window rss-edit-feed-modal";
    this.contentEl.empty();
  }

  private renderHeader() {
    new Setting(this.contentEl).setName("Edit feed").setHeading();
  }

  private handleLoadFeed(): Promise<void> {
    return loadEditFeed(this.asLoadHost());
  }

  private renderUrlSection() {
    const urlSetting = new Setting(this.tabs.panels.feed)
      .setName("Feed URL")
      .addText((text) => {
        text.setValue(this.url).onChange((v) => (this.url = v));
        this.urlInput = text.inputEl;
        this.urlInput.autocomplete = "off";
        this.urlInput.spellcheck = false;
        this.urlInput.placeholder = "https://example.com/feed.xml";
        this.urlInput.addClass("feed-url-input");
        addInputClearButton(this.urlInput, {
          fill: true,
          label: "Clear feed URL",
        });
        this.urlInput.addEventListener("focus", () => this.urlInput.select());
        const handleEnter = (e: KeyboardEvent) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.stopImmediatePropagation();
            if (e.type === "keydown") {
              void this.handleLoadFeed();
            }
          } else if (e.key === "Escape" && e.type === "keydown") {
            this.close();
          }
        };
        this.urlInput.addEventListener("keydown", handleEnter, {
          capture: true,
        });
        this.urlInput.addEventListener("keypress", handleEnter, {
          capture: true,
        });
        this.urlInput.addEventListener("keyup", handleEnter, { capture: true });
      })
      .addButton((btn) => {
        btn.setButtonText("Load");
        btn.buttonEl.addClass("rss-dashboard-load-button");
        this.loadBtn = btn.buttonEl;
        btn.onClick(() => {
          void this.handleLoadFeed();
        });
      });

    urlSetting.settingEl.addClass("rss-feed-form-row");
    urlSetting.settingEl.addClass("rss-feed-form-row-url");
    this.resultLine = renderFeedResultLine(this.tabs.panels.feed);
    this.resultLine.showFeed(this.feed);
    this.renderStoredFeedErrors();
  }

  /* ============================================
   * 3. Feed Details
   * Title, folder selection, automatic tags and queue
   * ============================================ */
  private renderDetailsSection() {
    const titleSetting = new Setting(this.tabs.panels.feed)
      .setName("Title")
      .addText((text) => {
        text.setValue(this.title).onChange((v) => (this.title = v));
        this.titleInput = text.inputEl;
        this.titleInput.autocomplete = "off";
        this.titleInput.spellcheck = false;
        this.titleInput.addClass("title-input");
        addInputClearButton(this.titleInput, {
          fill: true,
          label: "Clear title",
        });
        this.titleInput.addEventListener("focus", () =>
          this.titleInput.select(),
        );
        this.titleInput.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            this.folderInput?.focus();
          } else if (e.key === "Escape") {
            this.close();
          }
        });
      });
    titleSetting.settingEl.addClass("rss-feed-form-row");

    const folderSetting = new Setting(this.tabs.panels.feed)
      .setName("Folder")
      .addText((text) => {
        text.setValue(this.folder).setPlaceholder("Type or select folder...");
        this.folderInput = text.inputEl;
        this.folderInput.autocomplete = "off";
        this.folderInput.spellcheck = false;
        this.folderInput.addClass("folder-input");
        this.folderInput.addEventListener("focus", () =>
          this.folderInput.select(),
        );

        new FolderSuggest(
          this.app,
          this.folderInput,
          this.plugin.settings.folders,
        );
      });
    decorateFolderSelectorInput(folderSetting, this.folderInput);
    folderSetting.settingEl.addClass("rss-feed-form-row");

    const { settings } = this.plugin;
    const availableTags = settings.availableTags ?? [];
    renderFeedTagsField(this.tabs.panels.feed, {
      availableTags,
      appearance: settings,
      getInheritedTags: () =>
        MediaService.getInheritedTagsAndCategory(
          this.feed,
          availableTags,
          settings.media,
        ).tags,
      getCustomTags: () => this.customTags,
      setCustomTags: (names) => {
        this.customTags = names;
      },
    });
    if (canAutoQueue(this.feed)) {
      renderAutoQueueSetting(
        this.tabs.panels.feed,
        this.createFeedOptionsHost(),
      );
    }
  }

  /**
   * The feed's stored feed errors, exactly as stored. A debugging surface, not
   * a diagnostics runner: it reads persisted state and never re-checks the
   * feed, so it survives a restart without holding the modal on a network
   * round-trip. The Load action owns the result line above; this is separate.
   */
  private renderStoredFeedErrors(): void {
    const detail = getFeedErrorDetail(this.feed);
    if (!detail.refreshError && !detail.importError) return;

    const section = this.tabs.panels.feed.createDiv({
      cls: "rss-dashboard-feed-error-section",
    });
    renderFeedErrorKinds(section, detail, {
      refreshLabel: STORED_REFRESH_FAILURE_LABEL,
    });
  }

  /* ============================================
   * 4. Feed Options (Per-feed Overrides)
   * Refresh, limits, templates, storage
   * ============================================ */
  private renderFeedOptionsSection() {
    renderEditFeedOptionsSection(
      this.tabs.panels.options,
      this.createFeedOptionsHost(),
    );
  }

  /* ============================================
   * 5. Keyword Rules
   * Rendering the keyword filter editor
   * ============================================ */
  private renderKeywordRulesSection() {
    const highlightElement = (el: HTMLElement, className: string): void => {
      el.addClass(className);
      window.setTimeout(() => {
        el.removeClass(className);
      }, PER_FEED_HIGHLIGHT_DURATION_MS);
    };

    const panel = this.tabs.panels.rules;
    if (this.options?.highlightSection === "rules") {
      highlightElement(panel, "rss-per-feed-controls-highlight");
    }

    const renderFeedFilterEditor = () => {
      this.tabs.setRuleCount(this.feedKeywordRules.rules.length);
      renderKeywordFilterEditor({
        containerEl: panel,
        state: {
          includeLogic: this.feedKeywordRules.includeLogic,
          rules: this.feedKeywordRules.rules,
          overrideGlobalRules: this.feedKeywordRules.overrideGlobalRules,
        },
        showOverrideToggle: true,
        onEnableAutoRead: (rule) =>
          this.plugin.chooseAutoReadMode(
            rule,
            this.feed,
            this.feedKeywordRules,
          ),
        onChange: (nextState) => {
          this.feedKeywordRules = {
            includeLogic: nextState.includeLogic,
            rules: nextState.rules,
            overrideGlobalRules: !!nextState.overrideGlobalRules,
          };
          renderFeedFilterEditor();
        },
      });
    };
    renderFeedFilterEditor();
  }

  /* ============================================
   * 6. Action Buttons
   * Save and Cancel actions
   * ============================================ */
  private renderActionButtons() {
    const btns = this.contentEl.createDiv({ cls: "rss-feed-window-actions" });
    const deleteBtn = btns.createEl("button", {
      cls: "rss-feed-window-delete",
      attr: { "aria-label": "Delete feed" },
    });
    setIcon(
      deleteBtn.createSpan({ cls: "rss-feed-window-delete-icon" }),
      "trash",
    );
    deleteBtn.createSpan({ text: "Delete" });
    const cancelBtn = btns.createEl("button", { text: "Cancel" });
    const saveBtn = btns.createEl("button", {
      text: "Save",
      cls: "rss-feed-window-save",
    });

    saveBtn.onclick = () => {
      const validation = isValidFeedTitle(this.title);
      if (!validation.valid) {
        this.tabs.select("feed");
        new Notice(validation.error || "Invalid feed title");
        return;
      }
      if (!this.checkFeedExists()) return;
      const shown = this.windowFields();
      const opened = this.openedFields;
      // The controls still show these when the window stays open.
      const keepOpen = () => this.setWindowFields(shown, opened);
      this.takeSyncedFields();
      if (
        this.url !== this.feed.url &&
        this.plugin.settings.feeds.some(
          (other) => other !== this.feed && other.url === this.url,
        )
      ) {
        this.tabs.select("feed");
        new Notice("This feed URL already exists");
        keepOpen();
        return;
      }

      void saveEditedFeed(this.asSaveHost()).then((saved) => {
        if (!saved) keepOpen();
      });
    };
    cancelBtn.onclick = () => this.close();
    deleteBtn.onclick = () => this.handleDeleteFeed();
  }

  /**
   * The Load and Save modules read the modal's fields by name. The modal is
   * the host so each read sees the current field, as the inline code did.
   */
  private asLoadHost(): EditFeedLoadHost {
    return this as unknown as EditFeedLoadHost;
  }

  private asSaveHost(): EditFeedSaveHost {
    return this as unknown as EditFeedSaveHost;
  }

  private createFeedOptionsHost(): EditFeedOptionsHost {
    return {
      app: this.app,
      plugin: this.plugin,
      feed: this.feed,
      options: this.options,
      getFeedEncoding: () => this.feedEncoding,
      setFeedEncoding: (value) => {
        this.feedEncoding = value;
      },
      getArticleContentFirst: () => this.articleContentFirst,
      setArticleContentFirst: (value) => {
        this.articleContentFirst = value;
      },
      getAutoQueuePosition: () => this.autoQueuePosition,
      setAutoQueuePosition: (value) => {
        this.autoQueuePosition = value;
      },
      getAutoDeleteDuration: () => this.autoDeleteDuration,
      setAutoDeleteDuration: (value) => {
        this.autoDeleteDuration = value;
      },
      getMaxItemsLimit: () => this.maxItemsLimit,
      setMaxItemsLimit: (value) => {
        this.maxItemsLimit = value;
      },
      getScanInterval: () => this.scanInterval,
      setScanInterval: (value) => {
        this.scanInterval = value;
      },
      getRefreshTimeoutSeconds: () => this.refreshTimeoutSeconds,
      setRefreshTimeoutSeconds: (value) => {
        this.refreshTimeoutSeconds = value;
      },
      getExcludeFromRefresh: () => this.excludeFromRefresh,
      setExcludeFromRefresh: (value) => {
        this.excludeFromRefresh = value;
      },
      getCustomTemplate: () => this.customTemplate,
      setCustomTemplate: (value) => {
        this.customTemplate = value;
      },
    };
  }

  private handleDeleteFeed(): void {
    const confirmModal = new AccessibleModal(this.app);
    confirmModal.modalEl.addClass("rss-dashboard-confirm-modal");
    const { contentEl } = confirmModal;
    contentEl.empty();

    new Setting(contentEl).setName("Delete feed").setHeading();
    contentEl.createEl("p", {
      text: `Are you sure you want to delete the feed "${this.feed.title}"?`,
    });

    const buttonsSetting = new Setting(contentEl);
    buttonsSetting.controlEl.addClass("rss-dashboard-modal-buttons");
    buttonsSetting
      .addButton((btn) =>
        btn.setButtonText("Cancel").onClick(() => {
          confirmModal.close();
        }),
      )
      .addButton((btn) => {
        btn.setButtonText("Delete");
        settingsUiCompatibility.markDestructive(btn);
        btn.onClick(() => {
          confirmModal.close();
          this.close();

          void (async () => {
            if (this.options?.onDelete) {
              this.options.onDelete();
            } else {
              const deleted = this.feed;
              this.plugin.settings.feeds = this.plugin.settings.feeds.filter(
                (f: Feed) => f !== deleted,
              );
              await this.plugin.removeCachedImagesForDeletedFeed?.(deleted);
              await this.plugin.saveSettings();
              this.onSave();
            }
            new Notice(`Feed "${this.feed.title}" deleted`);
          })();
        });
      });

    confirmModal.open();
  }

  onClose() {
    this.contentEl.empty();
  }
}
