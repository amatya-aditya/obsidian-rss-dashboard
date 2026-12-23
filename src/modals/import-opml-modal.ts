import { App, Setting, Notice, Platform, setIcon, setTooltip } from "obsidian";
import { AccessibleModal } from "../utils/accessible-modal";
import type RssDashboardPlugin from "../../main";
import type { Feed, Folder } from "../types/types";
import { OpmlManager } from "../services/opml-manager";
import { shouldUseMobileSidebarLayout } from "../utils/platform-utils";
import type { OpmlImportPreviewFolderSnapshot } from "../services/opml-import-preview-model";
import {
  OpmlImportPreviewModel,
  UNCATEGORIZED_FOLDER,
} from "../services/opml-import-preview-model";
import { isValidFeedTitle, isValidFolderName } from "../utils/validation";
import { ImporterShell } from "./importer-shell";
import { OpmlOverwriteConfirmModal } from "./opml-overwrite-confirm-modal";
import { addInputClearButton } from "../utils/input-clear-button";
import { createIconButton } from "../utils/icon-button";
import { IMPORT_ANNOUNCEMENT_EVENT } from "../services/import-announcements";

/**
 * Import OPML Modal - Provides a preview-based import experience
 * Allows users to select, validate, preview, and import OPML files
 */
export class ImportOpmlModal extends AccessibleModal {
  private static nextAccessibilityId = 0;
  plugin: RssDashboardPlugin;
  private readonly onImportStarted?: () => void;

  private static readonly OPML_CLEANER_URL =
    "https://www.freecodeformat.com/opml-to-format.php";

  // State
  private selectedFile: File | null = null;
  private opmlContent: string | null = null;
  private parsedFeeds: Feed[] = [];
  private parsedFolders: Folder[] = [];
  private importMode: "update" | "overwrite" = "update";
  private validationErrorKind:
    | "invalid_extension"
    | "invalid_xml"
    | "missing_opml"
    | "missing_body"
    | "parse_failed"
    | "no_feeds"
    | null = null;
  private previewModel: OpmlImportPreviewModel | null = null;
  private collapsedFolderPaths = new Set<string>();
  private readonly importerShell: ImporterShell<
    { feeds: Feed[]; folders: Folder[] },
    OpmlImportPreviewModel
  >;

  // UI References
  private previewContainer!: HTMLDivElement;
  private modeSelectorContainer!: HTMLDivElement;

  constructor(
    app: App,
    plugin: RssDashboardPlugin,
    onImportStarted?: () => void,
  ) {
    super(app);
    this.plugin = plugin;
    this.onImportStarted = onImportStarted;
    this.importerShell = new ImporterShell({
      acceptedFileTypes: Platform.isAndroidApp
        ? undefined
        : ".opml,.xml,.backup",
      onFileSelected: (file) => this.resetFileState(file),
      validate: (content, file) => this.validateOpml(content, file),
      parse: (content) => this.parseOpml(content),
      createPreviewModel: (parsed) => {
        if (parsed.feeds.length === 0) {
          this.validationErrorKind = "no_feeds";
          return null;
        }
        this.previewModel = new OpmlImportPreviewModel({
          feeds: parsed.feeds,
          folders: parsed.folders,
          importMode: this.importMode,
          existingUrls: new Set(
            this.plugin.settings.feeds.map((feed) => feed.url),
          ),
        });
        return this.previewModel;
      },
      renderer: { render: () => this.renderPreview() },
      execute: async () => this.performImport(),
      onAction: () => {
        if (this.importMode === "overwrite") {
          this.showOverwriteWarning();
        } else {
          void this.importerShell.execute();
        }
      },
      noItemsError: "No feeds found in the OPML file.",
      renderError: (container, error) => this.renderOpmlError(container, error),
      onPreviewVisibilityChange: (visible) =>
        this.setModeSelectorVisibility(visible),
      getActionState: (model) => this.getImportActionState(model),
    });
  }

  onOpen() {
    const { contentEl } = this;
    const isMobile = shouldUseMobileSidebarLayout();

    this.modalEl.addClasses([
      "rss-dashboard-modal",
      "rss-dashboard-modal-container",
    ]);
    this.modalEl.addClass("rss-import-opml-modal");
    if (isMobile) {
      this.modalEl.addClass("rss-mobile-import-opml-modal");
    }

    contentEl.empty();
    new Setting(contentEl).setName("Import OPML/XML").setHeading();

    // Add subtitle
    const subtitle = contentEl.createDiv({ cls: "add-feed-subtitle" });
    subtitle.textContent =
      "Import feeds from an OPML file with preview and validation";

    // Button container
    const buttonContainer = contentEl.createDiv({
      cls: "rss-dashboard-modal-buttons",
    });

    const cancelButton = buttonContainer.createEl("button", {
      text: "Cancel",
    });
    cancelButton.onclick = () => this.close();

    this.importerShell.mount(contentEl, buttonContainer);
    this.previewContainer = contentEl.querySelector<HTMLDivElement>(
      ".import-preview-container",
    )!;
    this.modeSelectorContainer = contentEl.createDiv({
      cls: "import-mode-selector import-hidden",
    });
    buttonContainer.parentElement?.insertBefore(
      this.modeSelectorContainer,
      buttonContainer,
    );
    this.createModeSelector(this.modeSelectorContainer);
  }

  private resetFileState(file: File): void {
    this.selectedFile = file;
    this.validationErrorKind = null;
    this.parsedFeeds = [];
    this.parsedFolders = [];
    this.opmlContent = null;
    this.previewModel = null;
    this.collapsedFolderPaths.clear();
  }

  private async handleFileSelection(file: File) {
    await this.importerShell.handleFileSelection(file);
  }

  private validateOpml(content: string, file: File) {
    // Check file extension
    const fileName = file.name.toLowerCase();
    if (
      !fileName.endsWith(".opml") &&
      !fileName.endsWith(".xml") &&
      !fileName.endsWith(".backup")
    ) {
      this.validationErrorKind = "invalid_extension";
      return {
        valid: false as const,
        error:
          "Please select a valid OPML or XML file (.opml, .xml, or .backup extension required)",
      };
    }

    // Basic XML validation
    const parser = new DOMParser();
    const xmlDoc = parser.parseFromString(content, "text/xml");

    // Check for parsing errors
    const parseError = xmlDoc.querySelector("parsererror");
    if (parseError) {
      this.validationErrorKind = "invalid_xml";
      return {
        valid: false as const,
        error: "This is not a valid OPML file. The file contains invalid XML.",
      };
    }

    // Check for OPML structure
    const opmlRoot = xmlDoc.querySelector("opml");
    if (!opmlRoot) {
      this.validationErrorKind = "missing_opml";
      return {
        valid: false as const,
        error: "This is not a valid OPML file. Missing OPML root element.",
      };
    }

    const body = xmlDoc.querySelector("body");
    if (!body) {
      this.validationErrorKind = "missing_body";
      return {
        valid: false as const,
        error: "This is not a valid OPML file. Missing body element.",
      };
    }

    return { valid: true as const };
  }

  private parseOpml(content: string): { feeds: Feed[]; folders: Folder[] } {
    try {
      const result = OpmlManager.parseOpml(content);
      this.parsedFeeds = result.feeds;
      this.parsedFolders = result.folders;
      this.opmlContent = content;
      return result;
    } catch (error) {
      this.validationErrorKind = "parse_failed";
      throw new Error(
        `Failed to parse OPML: ${error instanceof Error ? error.message : "Unknown error"}`,
      );
    }
  }

  private renderPreview() {
    const model = this.previewModel;
    if (!model) return;

    // Preserve scroll position across re-renders
    const existingList = this.previewContainer.querySelector<HTMLDivElement>(
      ".import-preview-list",
    );
    const previousScrollTop = existingList?.scrollTop ?? 0;

    this.previewContainer.removeClass("import-hidden");
    this.previewContainer.addClass("import-visible");
    this.previewContainer.empty();

    const stats = model.getStats();

    const header = this.previewContainer.createDiv({
      cls: "import-preview-header",
    });
    header.createEl("h4", { text: "Preview" });

    const badges = header.createDiv({ cls: "import-preview-badges" });
    badges.createDiv({
      cls: "import-preview-count",
      text: `${stats.totalFeeds} feeds`,
    });
    badges.createDiv({
      cls: "import-preview-count import-preview-count--primary",
      text: `${stats.selectedImportableFeeds} to import`,
    });
    if (this.importMode === "update" && stats.duplicateFeeds > 0) {
      badges.createDiv({
        cls: "import-preview-count",
        text: `${stats.duplicateFeeds} already exist`,
      });
    }

    this.previewContainer.createDiv({
      cls: "import-selection-summary",
      text: `${stats.selectedImportableFeeds} ${stats.selectedImportableFeeds === 1 ? "feed" : "feeds"} selected to import.`,
    });

    const toolbar = this.previewContainer.createDiv({
      cls: "import-preview-toolbar",
    });

    const makeButton = (
      text: string,
      iconName: string,
      onClick: () => void,
    ) => {
      const btn = toolbar.createEl("button");
      setIcon(btn, iconName);
      btn.createSpan({ text });
      btn.onclick = onClick;
      return btn;
    };

    makeButton("Select all", "check-square", () => {
      const urls = this.collectAllFeedUrls(model.getFolderTree());
      urls.forEach((url) => model.toggleFeed(url, true));
      this.renderPreview();
      this.updateImportButtonFromModel();
      this.announceSelectionSummary();
    });

    makeButton("Select none", "square", () => {
      const urls = this.collectAllFeedUrls(model.getFolderTree());
      urls.forEach((url) => model.toggleFeed(url, false));
      this.renderPreview();
      this.updateImportButtonFromModel();
      this.announceSelectionSummary();
    });

    makeButton("Expand all", "chevrons-down", () => {
      this.collapsedFolderPaths.clear();
      this.renderPreview();
    });

    makeButton("Collapse all", "chevrons-up", () => {
      this.collapsedFolderPaths = new Set(
        this.collectAllFolderPaths(model.getFolderTree()),
      );
      this.renderPreview();
    });

    makeButton("Auto-fix invalid names", "wand-2", () => {
      model.autoFixInvalidNames();
      this.renderPreview();
      this.updateImportButtonFromModel();
    });

    const list = this.previewContainer.createDiv({
      cls: "import-preview-list import-preview-tree",
    });

    const tree = model.getFolderTree();
    for (const node of tree) {
      this.renderFolderNode(list, node, 0);
    }
    // Browsers clamp scrollTop on an empty scroll container to zero. Restore it
    // only after the rows are present so selection re-renders keep their place.
    list.scrollTop = previousScrollTop;
  }

  private updateImportButtonFromModel(): void {
    this.importerShell.updateAction();
  }

  private getImportActionState(model: OpmlImportPreviewModel | null): {
    text: string;
    disabled: boolean;
    title?: string;
  } {
    if (!model) return { text: "Import feeds", disabled: true };

    const stats = model.getStats();
    const count = stats.selectedImportableFeeds;
    if (stats.hasBlockingErrors) {
      return {
        text: count === 1 ? "Import 1 feed" : `Import ${count} feeds`,
        disabled: true,
        title: "Fix invalid names (or unselect them) to import.",
      };
    }
    return {
      text: count === 1 ? "Import 1 feed" : `Import ${count} feeds`,
      disabled: count === 0,
      title: count === 0 ? "Select at least one feed to import." : "",
    };
  }

  private setModeSelectorVisibility(visible: boolean): void {
    this.modeSelectorContainer.toggleClass("import-hidden", !visible);
    this.modeSelectorContainer.toggleClass("import-visible", visible);
  }

  private renderOpmlError(container: HTMLElement, error: string): void {
    container.createDiv({ cls: "import-error-message", text: error });
    if (
      this.validationErrorKind === "invalid_xml" ||
      this.validationErrorKind === "missing_opml" ||
      this.validationErrorKind === "missing_body" ||
      this.validationErrorKind === "parse_failed"
    ) {
      this.renderOpmlCleanerSuggestion(container);
    }
  }

  private renderOpmlCleanerSuggestion(container: HTMLElement): void {
    const wrapper = container.createDiv({
      cls: "import-opml-cleaner-suggestion",
    });
    wrapper.createDiv({
      cls: "import-opml-cleaner-title",
      text: "Tip: try cleaning/formatting your OPML file",
    });
    const row = wrapper.createDiv({ cls: "import-opml-cleaner-row" });
    const link = row.createEl("a", {
      cls: "import-opml-cleaner-link",
      text: ImportOpmlModal.OPML_CLEANER_URL,
      href: ImportOpmlModal.OPML_CLEANER_URL,
    });
    link.setAttribute("target", "_blank");
    link.setAttribute("rel", "noopener noreferrer");

    const open = () => {
      const opened = activeWindow.open(
        ImportOpmlModal.OPML_CLEANER_URL,
        "_blank",
        "noopener,noreferrer",
      );
      if (!opened) {
        new Notice(
          `Unable to open browser. Copy/paste: ${ImportOpmlModal.OPML_CLEANER_URL}`,
        );
      }
    };

    createIconButton({
      parent: row,
      cls: "clickable-icon import-opml-cleaner-external",
      label: "Open OPML cleaner in browser",
      icon: "external-link",
      onClick: (e) => {
        e.preventDefault();
        open();
      },
    });
  }

  private collectAllFeedUrls(
    tree: OpmlImportPreviewFolderSnapshot[],
  ): string[] {
    const urls: string[] = [];
    const stack = [...tree];
    while (stack.length > 0) {
      const node = stack.pop();
      if (!node) break;
      urls.push(...node.feedUrls);
      stack.push(...(node.children ?? []));
    }
    return urls;
  }

  private collectAllFolderPaths(
    tree: OpmlImportPreviewFolderSnapshot[],
  ): string[] {
    const paths: string[] = [];
    const stack = [...tree];
    while (stack.length > 0) {
      const node = stack.pop();
      if (!node) break;
      paths.push(node.path);
      stack.push(...(node.children ?? []));
    }
    return paths;
  }

  private renderFolderNode(
    listEl: HTMLElement,
    node: OpmlImportPreviewFolderSnapshot,
    depth: number,
  ): void {
    if (!this.previewModel) return;

    const model = this.previewModel;
    const folderRow = listEl.createDiv({
      cls: "import-preview-row import-preview-row--folder",
    });
    folderRow.dataset.folderPath = node.path;
    folderRow.style.setProperty("--import-indent", `${depth * 14}px`);

    const checkbox = folderRow.createEl("input", {
      cls: "import-preview-checkbox",
      attr: { type: "checkbox" },
    });

    const folderSelection = model.getFolderSelectionState(node.path);
    checkbox.checked = folderSelection.checked;
    checkbox.indeterminate = folderSelection.indeterminate;

    const descendantUrls = this.collectAllFeedUrls([node]);
    checkbox.disabled = descendantUrls.length === 0;

    checkbox.addEventListener("change", () => {
      model.toggleFolder(node.path, checkbox.checked);
      this.updateSelectionPresentation();
    });

    const icon = folderRow.createDiv({ cls: "import-preview-icon" });
    setIcon(icon, "folder");

    const nameWrap = folderRow.createDiv({ cls: "import-preview-name" });
    const displayName =
      node.name === UNCATEGORIZED_FOLDER ? "<None>" : node.name;
    const nameText = nameWrap.createSpan({
      cls: "import-preview-name-text",
      text: displayName,
    });
    nameText.id = `import-folder-name-${++ImportOpmlModal.nextAccessibilityId}`;
    checkbox.setAttribute("aria-labelledby", nameText.id);

    const nameValidation = isValidFolderName(node.name);
    if (!nameValidation.valid) {
      folderRow.addClass("is-invalid");
      setTooltip(nameText, nameValidation.error ?? "Invalid folder name");
    }

    const startEdit = () => {
      const input = nameText.win.createEl("input");
      input.className = "import-preview-edit-input";
      input.value = node.name;
      nameText.replaceWith(input);
      const clearBtn = addInputClearButton(input, {
        fill: true,
        label: "Clear folder name",
      });
      input.focus();
      input.select();

      const commit = () => {
        const next = input.value.trim();
        const validation = isValidFolderName(next);
        if (!validation.valid) {
          input.classList.add("is-invalid");
          setTooltip(input, validation.error ?? "Invalid folder name");
          input.focus();
          return;
        }
        model.renameFolderSegment(node.path, next);
        this.renderPreview();
        this.updateImportButtonFromModel();
      };

      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commit();
        } else if (e.key === "Escape") {
          e.preventDefault();
          this.renderPreview();
        }
      });
      // Focus moving between the input and its clear button is not a commit.
      const onFocusLeave = (e: FocusEvent) => {
        const next = e.relatedTarget;
        if (next === input || next === clearBtn) return;
        commit();
      };
      input.addEventListener("blur", onFocusLeave);
      clearBtn.addEventListener("blur", onFocusLeave);
    };

    createIconButton({
      parent: nameWrap,
      cls: "clickable-icon import-preview-edit",
      label: `Rename folder ${node.path === UNCATEGORIZED_FOLDER ? "<None>" : node.path}`,
      icon: "pencil",
      onClick: (e) => {
        e.preventDefault();
        startEdit();
      },
    });

    const meta = folderRow.createDiv({ cls: "import-preview-meta" });
    const selectedCount = descendantUrls.filter(
      (url) => model.getFeedState(url).selected,
    ).length;
    meta.textContent = `${selectedCount}/${descendantUrls.length}`;

    const hasChildren =
      (node.children?.length ?? 0) > 0 || node.feedUrls.length > 0;
    const collapsed = this.collapsedFolderPaths.has(node.path);
    const toggleCollapse = () => {
      if (!hasChildren) return;
      if (this.collapsedFolderPaths.has(node.path)) {
        this.collapsedFolderPaths.delete(node.path);
      } else {
        this.collapsedFolderPaths.add(node.path);
      }
      this.renderPreview();
    };

    const toggle = createIconButton({
      parent: folderRow,
      cls: "clickable-icon import-preview-toggle",
      label: `${collapsed ? "Expand" : "Collapse"} folder ${node.path === UNCATEGORIZED_FOLDER ? "<None>" : node.path}`,
      icon: collapsed ? "chevron-right" : "chevron-down",
      onClick: (e) => {
        e.preventDefault();
        toggleCollapse();
      },
    });
    if (!hasChildren) {
      toggle.addClass("is-disabled");
      toggle.disabled = true;
    }

    if (collapsed) return;

    // Render feeds directly under this folder
    for (const url of node.feedUrls) {
      this.renderFeedRow(listEl, url, depth + 1);
    }

    // Render children folders
    for (const child of node.children ?? []) {
      this.renderFolderNode(listEl, child, depth + 1);
    }
  }

  private renderFeedRow(listEl: HTMLElement, url: string, depth: number): void {
    if (!this.previewModel) return;
    const model = this.previewModel;

    const { feed, selected, duplicate } = model.getFeedState(url);

    const row = listEl.createDiv({
      cls: "import-preview-row import-preview-row--feed",
    });
    row.dataset.feedUrl = url;
    row.style.setProperty("--import-indent", `${depth * 14}px`);

    const checkbox = row.createEl("input", {
      cls: "import-preview-checkbox",
      attr: { type: "checkbox" },
    });
    checkbox.checked = selected;
    checkbox.disabled = duplicate;
    if (duplicate) {
      setTooltip(row, "Already exists — unavailable in Update mode.");
    }
    checkbox.addEventListener("change", () => {
      model.toggleFeed(url, checkbox.checked);
      this.updateSelectionPresentation();
    });

    const icon = row.createDiv({ cls: "import-preview-icon" });
    setIcon(icon, "rss");

    const nameWrap = row.createDiv({ cls: "import-preview-name" });
    const titleText = nameWrap.createSpan({
      cls: "import-preview-name-text",
      text: feed.title,
    });
    titleText.id = `import-feed-name-${++ImportOpmlModal.nextAccessibilityId}`;
    checkbox.setAttribute("aria-labelledby", titleText.id);

    const titleValidation = isValidFeedTitle(feed.title);
    if (!titleValidation.valid && selected && !duplicate) {
      row.addClass("is-invalid");
      setTooltip(titleText, titleValidation.error ?? "Invalid feed title");
    }

    const startEdit = () => {
      const input = titleText.win.createEl("input");
      input.className = "import-preview-edit-input";
      input.value = feed.title;
      titleText.replaceWith(input);
      const clearBtn = addInputClearButton(input, {
        fill: true,
        label: "Clear feed title",
      });
      input.focus();
      input.select();

      const commit = () => {
        const next = input.value;
        const validation = isValidFeedTitle(next);
        if (!validation.valid) {
          input.classList.add("is-invalid");
          setTooltip(input, validation.error ?? "Invalid feed title");
          input.focus();
          return;
        }
        model.renameFeedTitle(url, next);
        this.renderPreview();
        this.updateImportButtonFromModel();
      };

      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commit();
        } else if (e.key === "Escape") {
          e.preventDefault();
          this.renderPreview();
        }
      });
      // Focus moving between the input and its clear button is not a commit.
      const onFocusLeave = (e: FocusEvent) => {
        const next = e.relatedTarget;
        if (next === input || next === clearBtn) return;
        commit();
      };
      input.addEventListener("blur", onFocusLeave);
      clearBtn.addEventListener("blur", onFocusLeave);
    };

    createIconButton({
      parent: nameWrap,
      cls: "clickable-icon import-preview-edit",
      label: `Rename feed ${feed.title}`,
      icon: "pencil",
      onClick: (e) => {
        e.preventDefault();
        startEdit();
      },
    });

    const meta = row.createDiv({ cls: "import-preview-meta" });
    meta.id = `import-feed-status-${++ImportOpmlModal.nextAccessibilityId}`;
    if (duplicate) checkbox.setAttribute("aria-describedby", meta.id);
    if (this.importMode === "update" && duplicate) {
      meta.textContent = "Already exists";
      row.addClass("is-duplicate");
    } else if (!titleValidation.valid && selected) {
      meta.textContent = "Needs fix";
    } else {
      meta.textContent = "";
    }

    // Keep grid alignment: empty toggle cell
    row.createDiv({ cls: "import-preview-toggle-spacer" });
  }

  private updateSelectionPresentation(): void {
    const model = this.previewModel;
    if (!model) return;

    const selectionSummary = this.previewContainer.querySelector<HTMLElement>(
      ".import-selection-summary",
    );
    if (selectionSummary) {
      const selectedCount = model.getStats().selectedImportableFeeds;
      selectionSummary.textContent = `${selectedCount} ${selectedCount === 1 ? "feed" : "feeds"} selected to import.`;
    }

    const primaryBadge = this.previewContainer.querySelector<HTMLElement>(
      ".import-preview-count--primary",
    );
    if (primaryBadge) {
      primaryBadge.textContent = `${model.getStats().selectedImportableFeeds} to import`;
    }

    const folderUrls = new Map<string, string[]>();
    const collectFolderUrls = (
      nodes: OpmlImportPreviewFolderSnapshot[],
    ): string[] => {
      const collected: string[] = [];
      for (const node of nodes) {
        const urls = [
          ...node.feedUrls,
          ...collectFolderUrls(node.children ?? []),
        ];
        folderUrls.set(node.path, urls);
        collected.push(...urls);
      }
      return collected;
    };
    collectFolderUrls(model.getFolderTree());

    this.previewContainer
      .querySelectorAll<HTMLElement>(".import-preview-row--folder")
      .forEach((row) => {
        const path = row.dataset.folderPath;
        if (!path) return;
        const checkbox = row.querySelector<HTMLInputElement>(
          ".import-preview-checkbox",
        );
        const meta = row.querySelector<HTMLElement>(".import-preview-meta");
        const selection = model.getFolderSelectionState(path);
        if (checkbox) {
          checkbox.checked = selection.checked;
          checkbox.indeterminate = selection.indeterminate;
        }
        const urls = folderUrls.get(path) ?? [];
        if (meta) {
          const selectedCount = urls.filter(
            (url) => model.getFeedState(url).selected,
          ).length;
          meta.textContent = `${selectedCount}/${urls.length}`;
        }
      });

    this.previewContainer
      .querySelectorAll<HTMLElement>(".import-preview-row--feed")
      .forEach((row) => {
        const url = row.dataset.feedUrl;
        if (!url) return;
        const { feed, selected, duplicate } = model.getFeedState(url);
        const checkbox = row.querySelector<HTMLInputElement>(
          ".import-preview-checkbox",
        );
        if (checkbox) checkbox.checked = selected;
        const titleValidation = isValidFeedTitle(feed.title);
        row.classList.toggle(
          "is-invalid",
          !titleValidation.valid && selected && !duplicate,
        );
        const meta = row.querySelector<HTMLElement>(".import-preview-meta");
        if (meta) {
          meta.textContent = duplicate
            ? "Already exists"
            : !titleValidation.valid && selected
              ? "Needs fix"
              : "";
        }
      });

    this.updateImportButtonFromModel();
  }

  private announceSelectionSummary(): void {
    const summary = this.previewContainer.querySelector<HTMLElement>(
      ".import-selection-summary",
    )?.textContent;
    if (summary) {
      this.app.workspace.trigger(IMPORT_ANNOUNCEMENT_EVENT, summary);
    }
  }

  private createModeSelector(container: HTMLElement) {
    container.empty();
    const groupId = ++ImportOpmlModal.nextAccessibilityId;
    const group = container.createEl("fieldset", {
      cls: "import-mode-label",
    });
    group.createEl("legend", { text: "Import mode:" });
    const optionsWrapper = group.createDiv({ cls: "import-mode-options" });

    const chooseMode = (mode: "update" | "overwrite") => {
      this.importMode = mode;
      if (!this.previewModel) return;
      const existingUrls = new Set(
        this.plugin.settings.feeds.map((feed) => feed.url),
      );
      this.previewModel.setImportMode(
        mode,
        mode === "update" ? existingUrls : new Set(),
      );
      this.renderPreview();
      this.updateImportButtonFromModel();
      this.announceSelectionSummary();
    };

    const createOption = (
      value: "update" | "overwrite",
      title: string,
      description: string,
    ) => {
      const id = `import-mode-${value}-${groupId}`;
      const option = optionsWrapper.createEl("label", {
        cls: `import-mode-option${this.importMode === value ? " selected" : ""}`,
        attr: { for: id },
      });
      const radio = option.createEl("input", {
        cls: "import-mode-radio",
        attr: {
          type: "radio",
          name: `import-mode-${groupId}`,
          value,
          id,
        },
      });
      radio.checked = this.importMode === value;
      radio.addEventListener("change", () => {
        if (radio.checked) {
          optionsWrapper
            .querySelectorAll<HTMLElement>(".import-mode-option")
            .forEach((optionEl) => {
              optionEl.classList.toggle(
                "selected",
                optionEl.querySelector<HTMLInputElement>("input")?.checked ??
                  false,
              );
            });
          chooseMode(value);
        }
      });
      const content = option.createDiv({ cls: "import-mode-option-content" });
      content.createDiv({ cls: "import-mode-option-title", text: title });
      content.createDiv({ cls: "import-mode-option-desc", text: description });
    };

    createOption(
      "update",
      "Update",
      "Add new feeds to your existing list (duplicates will be skipped)",
    );
    createOption(
      "overwrite",
      "Replace",
      "Replace all existing feeds and folders with the imported ones",
    );
  }

  private showOverwriteWarning() {
    // Obsidian stacks this dialog on top of the import modal
    new OpmlOverwriteConfirmModal(this.app, {
      onExport: () => {
        this.plugin.exportOpml();
      },
      onConfirm: () => {
        void this.executeImport();
      },
    }).open();
  }

  private async executeImport() {
    await this.importerShell.execute();
  }

  private async performImport() {
    if (this.plugin.isStorageWriteBlocked) return;
    if (!this.previewModel) {
      return;
    }

    try {
      const selectedFeeds = this.previewModel.getSelectedImportableFeeds();
      if (selectedFeeds.length === 0) {
        return;
      }

      const derivedFolders =
        this.previewModel.getDerivedFoldersForSelectedFeeds();
      const result = await this.plugin.ingestFeedsForBackgroundImport(
        selectedFeeds,
        {
          mode: this.importMode,
          folders: derivedFolders,
          globalOperation: true,
        },
      );

      if (result.refused) {
        this.close();
        return;
      }

      this.onImportStarted?.();

      if (this.importMode === "update" && result.addedCount === 0) {
        const message = "No new feeds found in the OPML file.";
        new Notice(message);
        this.app.workspace.trigger(IMPORT_ANNOUNCEMENT_EVENT, message);
        this.close();
        return;
      }

      const modeText =
        this.importMode === "overwrite" ? "replaced with" : "updated with";
      new Notice(
        `Feeds ${modeText} ${selectedFeeds.length} imported feeds. Articles will be fetched in the background.`,
      );

      this.close();
    } catch (error) {
      const message = `Error importing OPML: ${error instanceof Error ? error.message : "Unknown error"}`;
      new Notice(message);
      this.app.workspace.trigger(IMPORT_ANNOUNCEMENT_EVENT, message);
    }
  }

  onClose() {
    this.contentEl.empty();
  }
}
