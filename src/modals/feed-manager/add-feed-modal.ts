import { App, Setting, Notice } from "obsidian";
import { AccessibleModal } from "../../utils/accessible-modal";
import type RssDashboardPlugin from "../../../main";
import type {
  FeedKeywordRulesSettings,
  ArticleContentFirst,
  FeedEncoding,
  Folder,
  Tag,
} from "../../types/types";
import { FolderSuggest } from "../../components/folder-suggest";
import {
  type FeedPreviewLoadResult,
  getDefaultFolderForResolvedFeed,
  resolveAndLoadPreview,
  shouldAutoAssignFolder,
} from "./feed-preview-loader";
import { renderKeywordFilterEditor } from "../../components/keyword-filter-editor";
import { isValidFeedTitle } from "../../utils/validation";
import {
  renderFeedWindowTabs,
  renderSettingGroup,
  type FeedWindowTabs,
} from "./feed-window";
import { renderFeedResultLine, type FeedResultLine } from "./feed-result-line";
import { renderFeedTagsField } from "./feed-tags-field";
import { MediaService } from "../../services/media-service";
import { decorateFolderSelectorInput } from "./folder-selector-field";
import { addInputClearButton } from "../../utils/input-clear-button";
import {
  renderAutoDeleteSetting,
  renderArticleTemplateSetting,
  renderExcludeFromRefreshSetting,
  renderArticleContentFirstSetting,
  renderFeedEncodingSetting,
  renderMaxItemsSetting,
  renderScanIntervalSetting,
  type AddFeedOptionsState,
} from "./add-feed-options-section";
import { getDefaultItemLimit } from "../../utils/mobile-settings";

/** Typed payload emitted by AddFeedModal when the user confirms adding a feed. */
export interface AddFeedRequest {
  title: string;
  url: string;
  folder: string;
  autoDeleteDuration?: number;
  maxItemsLimit?: number;
  scanInterval?: number;
  feedKeywordRules?: FeedKeywordRulesSettings;
  customTemplate?: string;
  excludeFromRefresh?: boolean;
  customTags?: string[];
  feedEncoding?: FeedEncoding;
  articleContentFirst?: ArticleContentFirst;
}

export class AddFeedModal extends AccessibleModal {
  folders: Folder[];
  onAdd: (request: AddFeedRequest) => Promise<boolean | void>;
  onSave: () => void;
  defaultFolder: string;
  plugin?: RssDashboardPlugin;
  initialUrl: string;
  initialTitle: string;

  // --- State properties ---
  private url: string;
  private title: string;
  private folder: string;
  private loadedPreview: FeedPreviewLoadResult | null = null;
  private customTags: string[] = [];
  private feedEncoding: FeedEncoding = "auto";
  private articleContentFirst: ArticleContentFirst | undefined;
  private autoDeleteDuration: number;
  private maxItemsLimit: number;
  private scanInterval: number = 0;
  private excludeFromRefresh: boolean = false;
  private customTemplate: string = "";
  private feedKeywordRules: FeedKeywordRulesSettings;

  // --- DOM References ---
  private titleInput!: HTMLInputElement;
  private urlInput!: HTMLInputElement;
  private folderInput!: HTMLInputElement;
  private loadBtn!: HTMLButtonElement;
  private tabs!: FeedWindowTabs;
  private resultLine!: FeedResultLine;
  private tagsField!: { refresh(): void };

  constructor(
    app: App,
    folders: Folder[],
    onAdd: (request: AddFeedRequest) => Promise<boolean | void>,
    onSave: () => void,
    defaultFolder = "",
    plugin?: RssDashboardPlugin,
    initialUrl = "",
    initialTitle = "",
  ) {
    super(app);
    this.folders = folders;
    this.onAdd = onAdd;
    this.onSave = onSave;
    this.defaultFolder = defaultFolder;
    this.plugin = plugin || undefined;
    this.initialUrl = initialUrl.trim();
    this.initialTitle = initialTitle.trim();

    this.url = this.initialUrl;
    this.title = this.initialTitle;
    this.folder = this.defaultFolder;
    this.autoDeleteDuration =
      this.plugin?.settings?.defaultAutoDeleteDuration ?? 30;
    this.maxItemsLimit = this.plugin?.settings
      ? getDefaultItemLimit(this.plugin.settings)
      : 50;
    this.feedKeywordRules = {
      overrideGlobalRules: false,
      includeLogic: "AND",
      rules: [],
    };
  }

  onOpen() {
    this.setupModalContainer();
    this.renderHeader();
    this.tabs = renderFeedWindowTabs(this.contentEl);
    this.renderUrlSection();
    this.renderDetailsSection();
    this.renderFeedOptionsSection();
    this.renderKeywordRulesSection();
    this.renderActionButtons();

    window.setTimeout(() => {
      this.urlInput?.focus();
      this.urlInput?.select();
    }, 0);
  }

  /* ============================================
   * 1. Modal Setup & Header
   * Initializes modal container and renders titles
   * ============================================ */
  private setupModalContainer() {
    this.modalEl.className +=
      " rss-dashboard-modal rss-dashboard-modal-container rss-feed-window rss-add-feed-modal";
    this.contentEl.empty();
  }

  private renderHeader() {
    new Setting(this.contentEl).setName("Add feed").setHeading();
  }

  /* ============================================
   * 2. URL & Feed Source
   * Handles input parsing and live loading
   * ============================================ */
  private async handleLoadFeed() {
    // Validate that URL is not empty
    if (!this.url || this.url.trim() === "") {
      this.resultLine.showError("Please enter a feed URL");
      return;
    }

    this.loadBtn.addClass("loading");
    this.loadBtn.disabled = true;
    this.resultLine.showLoading();

    try {
      const preview = await resolveAndLoadPreview(this.url, {
        corsProxyEnabled: this.plugin?.settings?.corsProxyEnabled,
        corsProxyUrl: this.plugin?.settings?.corsProxyUrl,
        feedEncoding: this.feedEncoding,
      });

      this.applyPreviewFields(preview);
      this.resultLine.showLoaded(preview);

      if (this.urlInput) {
        this.urlInput.addClass("loaded");
      }

      this.autoAssignFolderForPreview(preview);
      this.loadedPreview = preview;
      this.tagsField.refresh();
    } catch (e) {
      console.error("Feed load error:", e);
      this.resultLine.showError(e instanceof Error ? e.message : String(e));
    } finally {
      // Reset loading state
      this.loadBtn.removeClass("loading");
      this.loadBtn.disabled = false;
    }
  }

  private applyPreviewFields(preview: FeedPreviewLoadResult) {
    this.url = preview.finalUrl;
    if (this.urlInput) this.urlInput.value = preview.finalUrl;

    this.title = preview.title;
    if (this.titleInput) this.titleInput.value = this.title;
  }

  private autoAssignFolderForPreview(preview: FeedPreviewLoadResult) {
    const currentFolder = this.folderInput?.value || "";
    if (
      this.folderInput &&
      shouldAutoAssignFolder(currentFolder, this.plugin?.settings?.media)
    ) {
      const nextFolder = getDefaultFolderForResolvedFeed(
        preview,
        this.plugin?.settings?.media,
      );
      this.folder = nextFolder;
      this.folderInput.value = nextFolder;
    }
  }

  private renderUrlSection() {
    const urlSetting = new Setting(this.tabs.panels.feed)
      .setName("Feed URL")
      .addText((text) => {
        text.onChange((v) => (this.url = v));
        text.setValue(this.url);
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
  }

  /* ============================================
   * 3. Feed Details
   * Title, folder selection, and automatic tags
   * ============================================ */
  private renderDetailsSection() {
    const titleSetting = new Setting(this.tabs.panels.feed)
      .setName("Title")
      .addText((text) => {
        text.setValue(this.title).onChange((v) => (this.title = v));
        this.titleInput = text.inputEl;
        this.titleInput.autocomplete = "off";
        this.titleInput.spellcheck = false;
        this.titleInput.placeholder = "Filled in when the feed loads";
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

        new FolderSuggest(this.app, this.folderInput, this.folders);
      });
    decorateFolderSelectorInput(folderSetting, this.folderInput);
    folderSetting.settingEl.addClass("rss-feed-form-row");

    const settings = this.plugin?.settings;
    const availableTags = settings?.availableTags ?? [];
    this.tagsField = renderFeedTagsField(this.tabs.panels.feed, {
      availableTags,
      appearance: settings,
      getInheritedTags: () => this.getInheritedTags(availableTags),
      getCustomTags: () => this.customTags,
      setCustomTags: (names) => {
        this.customTags = names;
      },
    });
  }

  /** The tags that the loaded feed will get from the Tags settings. */
  private getInheritedTags(availableTags: Tag[]): Tag[] {
    if (!this.loadedPreview) return [];
    const { detectedType, finalUrl } = this.loadedPreview;
    return MediaService.getInheritedTagsAndCategory(
      {
        url: finalUrl,
        folder: this.folderInput.value,
        mediaType:
          detectedType === "podcast"
            ? "podcast"
            : detectedType === "youtube"
              ? "video"
              : "article",
      },
      availableTags,
      this.plugin?.settings?.media,
    ).tags;
  }

  /* ============================================
   * 4. Feed Options (Per-feed Overrides)
   * Refresh, limits, templates, encoding
   * ============================================ */
  private renderFeedOptionsSection() {
    const panel = this.tabs.panels.options;
    const state = this.createFeedOptionsState();

    const refresh = renderSettingGroup(panel, "Refresh");
    renderScanIntervalSetting(refresh, state);
    renderExcludeFromRefreshSetting(refresh, state);

    const articles = renderSettingGroup(panel, "Articles");
    renderAutoDeleteSetting(articles, state);
    renderMaxItemsSetting(articles, state);
    renderArticleContentFirstSetting(articles, state);
    renderArticleTemplateSetting(
      articles,
      state,
      this.plugin?.settings?.articleSaving?.savedTemplates || [],
    );

    renderFeedEncodingSetting(renderSettingGroup(panel, "Advanced"), state);
  }

  private createFeedOptionsState(): AddFeedOptionsState {
    return {
      getFeedEncoding: () => this.feedEncoding,
      setFeedEncoding: (value) => {
        this.feedEncoding = value;
      },
      getArticleContentFirst: () => this.articleContentFirst,
      setArticleContentFirst: (value) => {
        this.articleContentFirst = value;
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

  /* ============================================
   * 5. Keyword Rules
   * Rendering the keyword filter editor
   * ============================================ */
  private renderKeywordRulesSection() {
    const renderFeedFilterEditor = () => {
      this.tabs.setRuleCount(this.feedKeywordRules.rules.length);
      renderKeywordFilterEditor({
        containerEl: this.tabs.panels.rules,
        state: {
          includeLogic: this.feedKeywordRules.includeLogic,
          rules: this.feedKeywordRules.rules,
          overrideGlobalRules: this.feedKeywordRules.overrideGlobalRules,
        },
        showOverrideToggle: true,
        onEnableAutoRead: async () => "current-and-future",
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
    const cancelBtn = btns.createEl("button", { text: "Cancel" });
    const saveBtn = btns.createEl("button", {
      text: "Add feed",
      cls: "rss-feed-window-save",
    });

    saveBtn.onclick = () => {
      if (!this.url) {
        this.tabs.select("feed");
        new Notice("Feed URL cannot be empty");
        return;
      }
      const validation = isValidFeedTitle(this.title);
      if (!validation.valid) {
        this.tabs.select("feed");
        new Notice(validation.error || "Invalid feed title");
        return;
      }

      const finalFolder = this.folderInput?.value || this.folder;
      void (async () => {
        if (this.plugin && finalFolder) {
          await this.plugin.ensureFolderExists(finalFolder);
        }
        const added = await this.onAdd({
          title: this.title,
          url: this.url,
          folder: finalFolder,
          autoDeleteDuration: this.autoDeleteDuration,
          maxItemsLimit: this.maxItemsLimit,
          scanInterval: this.scanInterval,
          feedKeywordRules: this.feedKeywordRules,
          customTemplate: this.customTemplate,
          excludeFromRefresh: this.excludeFromRefresh,
          customTags: this.customTags.length > 0 ? this.customTags : undefined,
          feedEncoding:
            this.feedEncoding === "windows-1251"
              ? this.feedEncoding
              : undefined,
          articleContentFirst: this.articleContentFirst,
        }).catch(() => {
          return false;
        });

        if (added !== false) {
          this.onSave();
          this.close();
        }
      })();
    };
    cancelBtn.onclick = () => this.close();
  }

  onClose() {
    this.contentEl.empty();
  }
}
