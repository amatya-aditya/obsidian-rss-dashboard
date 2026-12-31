import { setIcon, setTooltip } from "obsidian";

export type ImporterShellState =
  "idle" | "validating" | "preview" | "executing" | "done" | "error";

export type ImporterShellValidation =
  { valid: true } | { valid: false; error: string };

export interface ImporterPreviewModel {
  getStats(): unknown;
}

export interface ImporterPreviewRenderer<TModel extends ImporterPreviewModel> {
  render(
    container: HTMLElement,
    model: TModel,
    controls: {
      rerender: () => void;
      updateAction: () => void;
    },
  ): void;
}

export interface ImporterShellOptions<
  TParsed,
  TModel extends ImporterPreviewModel,
> {
  acceptedFileTypes?: string;
  /**
   * Runs at the start of every file selection, including ones made through
   * the shell's own "Import file..." picker, so importers can reset
   * per-file state before the new file is validated.
   */
  onFileSelected?: (file: File) => void;
  validate: (content: string, file: File) => ImporterShellValidation;
  parse: (content: string) => TParsed;
  createPreviewModel: (parsed: TParsed) => TModel | null;
  renderer: ImporterPreviewRenderer<TModel>;
  execute: (model: TModel) => Promise<void>;
  onAction?: () => void;
  noItemsError?: string;
  renderError?: (container: HTMLElement, error: string) => void;
  onPreviewVisibilityChange?: (visible: boolean) => void;
  getActionState: (model: TModel | null) => {
    text: string;
    disabled: boolean;
    title?: string;
  };
}

/**
 * Format-agnostic file import lifecycle and shared preview chrome.
 * Format-specific validation, parsing, preview behavior, and execution are
 * supplied by the importer that composes this shell.
 */
export class ImporterShell<TParsed, TModel extends ImporterPreviewModel> {
  private static nextId = 0;
  private readonly options: ImporterShellOptions<TParsed, TModel>;
  private filePathInput!: HTMLInputElement;
  private fileButton!: HTMLButtonElement;
  private fileStatus!: HTMLElement;
  private errorContainer!: HTMLDivElement;
  private previewContainer!: HTMLDivElement;
  private previewHeadingId = "";
  private actionButton!: HTMLButtonElement;
  private model: TModel | null = null;

  state: ImporterShellState = "idle";
  selectedFile: File | null = null;

  constructor(options: ImporterShellOptions<TParsed, TModel>) {
    this.options = options;
  }

  mount(contentEl: HTMLElement, buttonContainer: HTMLElement): void {
    const id = ++ImporterShell.nextId;
    this.previewHeadingId = `import-preview-heading-${id}`;
    const fileSelector = contentEl.createDiv({ cls: "import-file-selector" });
    this.filePathInput = fileSelector.createEl("input", {
      type: "text",
      cls: "import-file-path-input",
      attr: { placeholder: "No file selected...", disabled: "true" },
    });

    this.fileButton = fileSelector.createEl("button", {
      cls: "import-file-button",
    });
    setIcon(this.fileButton, "folder-open");
    this.fileButton.createSpan({ text: " Import file..." });
    this.fileButton.onclick = () => this.openFilePicker();

    this.fileStatus = fileSelector.createDiv({
      cls: "import-file-status",
      attr: {
        id: `import-file-status-${id}`,
        role: "status",
        "aria-live": "polite",
      },
    });

    this.errorContainer = contentEl.createDiv({
      cls: "import-error-container import-hidden",
    });
    this.previewContainer = contentEl.createDiv({
      cls: "import-preview-container import-hidden",
      attr: {
        id: `import-preview-${id}`,
        "aria-labelledby": this.previewHeadingId,
      },
    });
    this.fileButton.setAttribute("aria-controls", this.previewContainer.id);
    this.fileButton.setAttribute("aria-describedby", this.fileStatus.id);
    // The modal creates its action row first so it can add format-specific
    // controls. Move it after the shell content to preserve the established
    // file selector -> preview -> format controls -> actions reading order.
    contentEl.appendChild(buttonContainer);
    this.actionButton = buttonContainer.createEl("button", {
      text: "Import feeds",
      cls: "rss-dashboard-primary-button",
    });
    this.actionButton.disabled = true;
    this.actionButton.onclick = () => {
      if (this.options.onAction) {
        this.options.onAction();
        return;
      }
      void this.execute();
    };
  }

  async handleFileSelection(file: File): Promise<void> {
    this.options.onFileSelected?.(file);
    this.selectedFile = file;
    this.filePathInput.value = file.name;
    this.fileStatus.textContent = `Reading ${file.name}…`;
    this.model = null;
    this.state = "validating";

    try {
      const content = await file.text();
      const validation = this.options.validate(content, file);
      if (!validation.valid) {
        this.showError(validation.error);
        return;
      }
      this.model = this.options.createPreviewModel(this.options.parse(content));
      if (!this.model) {
        this.showError(
          this.options.noItemsError ?? "No items found in the import file.",
        );
        return;
      }
      this.state = "preview";
      this.fileStatus.textContent = `Loaded ${file.name}.`;
      this.renderPreview();
      this.fileButton.focus();
    } catch (error) {
      this.showError(
        error instanceof Error ? error.message : "Unable to import file.",
      );
    }
  }

  async execute(): Promise<void> {
    if (!this.model || this.state !== "preview") return;
    this.state = "executing";
    this.updateAction();
    try {
      await this.options.execute(this.model);
      this.state = "done";
    } catch (error) {
      this.state = "preview";
      this.updateAction();
      throw error;
    }
  }

  getPreviewModel(): TModel | null {
    return this.model;
  }

  refreshPreview(): void {
    if (this.model) this.renderPreview();
  }

  updateAction(): void {
    const action = this.options.getActionState(this.model);
    this.actionButton.textContent = action.text;
    this.actionButton.disabled = action.disabled || this.state === "executing";
    this.actionButton.classList.toggle(
      "is-disabled",
      this.actionButton.disabled,
    );
    if (action.title) {
      setTooltip(this.actionButton, action.title);
    } else {
      this.actionButton.removeAttribute("aria-label");
    }
  }

  private openFilePicker(): void {
    const input = activeDocument.body.createEl("input", {
      attr: { type: "file" },
    });
    if (this.options.acceptedFileTypes) {
      input.setAttribute("accept", this.options.acceptedFileTypes);
    }
    input.onchange = async () => {
      const file = input.files?.[0];
      if (file) await this.handleFileSelection(file);
      input.remove();
    };
    input.click();
  }

  private renderPreview(): void {
    const model = this.model;
    if (!model) return;
    this.errorContainer.removeClass("import-visible");
    this.errorContainer.addClass("import-hidden");
    this.previewContainer.removeClass("import-hidden");
    this.previewContainer.addClass("import-visible");
    this.previewContainer.empty();
    this.options.onPreviewVisibilityChange?.(true);
    this.options.renderer.render(this.previewContainer, model, {
      rerender: () => this.refreshPreview(),
      updateAction: () => this.updateAction(),
    });
    const heading = this.previewContainer.querySelector<HTMLElement>(
      "h1, h2, h3, h4, h5, h6",
    );
    if (heading) heading.id = this.previewHeadingId;
    this.updateAction();
  }

  private showError(error: string): void {
    this.state = "error";
    this.errorContainer.removeClass("import-hidden");
    this.errorContainer.addClass("import-visible");
    this.errorContainer.empty();
    this.errorContainer.setAttribute("tabindex", "-1");
    this.errorContainer.setAttribute("role", "group");
    this.errorContainer.setAttribute("aria-label", "File validation error");
    if (this.options.renderError) {
      this.options.renderError(this.errorContainer, error);
    } else {
      this.errorContainer.createDiv({
        cls: "import-error-message",
        text: error,
      });
    }
    this.errorContainer.focus();
    this.previewContainer.removeClass("import-visible");
    this.previewContainer.addClass("import-hidden");
    this.options.onPreviewVisibilityChange?.(false);
    this.updateAction();
  }
}
