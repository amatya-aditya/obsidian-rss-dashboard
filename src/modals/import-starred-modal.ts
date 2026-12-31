import { App, Setting, Notice, setIcon } from "obsidian";
import { AccessibleModal } from "../utils/accessible-modal";
import type RssDashboardPlugin from "../../main";
import type { Feed, Tag } from "../types/types";
import {
  buildNewFeedRecord,
  mapStarredExportToCandidates,
  type StarredImportCandidate,
  type StarredImportUnimportableEntry,
  type StarredJsonExport,
} from "../services/starred-import-mapper";
import type { StarredImportPreviewGroupSnapshot } from "../services/starred-import-preview-model";
import { StarredImportPreviewModel } from "../services/starred-import-preview-model";
import { type ArticleRef, restoreArticles } from "../services/deleted-articles";
import { applyStarredImportCandidateToFeed } from "../services/starred-import-merge";
import { shouldUseMobileSidebarLayout } from "../utils/platform-utils";
import { ImporterShell } from "./importer-shell";
import {
  createTagChip,
  renderSingleRowCardTagChips,
} from "../components/article-list/utils/tag-layout-utils";
import { createTagsDropdownPortal } from "../utils/tags-dropdown-portal";
import { DEFAULT_TAG_COLOR, randomTagColors } from "../utils/tag-colors";
import { deleteTagFromSettings, mergeTagUpdate } from "../utils/tag-settings";
import { confirmTagDeletion } from "./tag-deletion-confirmation";
import { createIconButton } from "../utils/icon-button";
import { showEditTagModal, updateTagInSettings } from "../utils/tag-utils";
import { FolderSuggest } from "../components/folder-suggest";
import { decorateFolderSelectorInput } from "./feed-manager/folder-selector-field";
import { addTagColorPaletteControl } from "../components/tag-color-palette-control";
import { addTagOpacityControl } from "../components/tag-opacity-control";
import {
  applyTagAppearance,
  colorOpacity,
  colorRgb,
  colorWithOpacity,
} from "../utils/tag-colors";
import { getDefaultItemLimit } from "../utils/mobile-settings";

/**
 * Default target folder for every feed created by a starred-article import.
 * Only future imports pick up this default — an existing feed/folder
 * already named "Inoreader starred imports" (this constant's
 * pre-generalization value) is never renamed or migrated. A single shared
 * destination, editable once via the Options panel's "New-feed folder"
 * field — not per new-feed group (see `StarredImportPreviewModel`'s class
 * doc for why per-group editing was dropped).
 */
export const DEFAULT_NEW_FEED_FOLDER = "Starred imports";

/**
 * Import Starred Articles Modal.
 *
 * A second consumer of the shared importer shell (see `ImporterShell`),
 * alongside `ImportOpmlModal`. Reads a Google-Reader-API-compatible
 * `starred.json` export (the "Read later"/starred-items format Inoreader
 * popularized, also produced by other compatible services such as
 * FreshRSS) and inserts starred articles into feeds the user already
 * subscribes to. For
 * source feeds the user does not already subscribe to, the preview marks
 * their group with a "*" and groups them the same as any other feed; on
 * execute, the feed is created unconditionally using only the export's own
 * `origin.title`/`origin.htmlUrl` data, placed in the Options panel's
 * "New-feed folder" (`this.newFeedFolder`, shared by every new feed in the
 * run rather than assigned per group), and the historical starred item(s)
 * are inserted immediately. Whether a single background fetch is also
 * triggered to populate that new feed's live metadata/current items is
 * controlled by the Options panel's "New-feed metadata refresh" toggle
 * (234-07), off by default; when off, the feed keeps only the export-derived
 * placeholder data until its next normal refresh. Entries that can never
 * produce a candidate at all are surfaced in an "Unable to import" section
 * (234-03) instead of being silently dropped.
 *
 * Label-to-tag mapping (234-04): `mapStarredExportToCandidates` assigns each
 * imported article its `label/X` categories as `Tag`s, reusing an existing
 * `settings.availableTags` entry's color when the name matches, or a default
 * color for a brand-new label. This modal's `performImport` (the execute
 * step) is the seam that actually persists any brand-new label into
 * `settings.availableTags`, since the mapper itself is pure and must not
 * touch plugin state.
 *
 * Idempotent re-import (234-05): `performImport` runs each candidate through
 * `applyStarredImportCandidateToFeed`, which matches it against the target
 * feed's existing items by guid-or-link identity. A match merges newly
 * present labels into the existing article's tags and forces `starred` back
 * to `true`, without touching `read`, `saved`, `savedFilePath`, or any other
 * locally-edited field. Re-running the import against the same or an updated
 * export is therefore safe and produces no duplicate articles.
 *
 * There is no import-time full-content fetch (234-06 was removed by
 * 234-10). Every imported article starts in the "unfetched" content state
 * stamped by `starred-import-mapper.ts`'s `toFeedItem` (234-09); the
 * reader's manual "Fetch now" banner is the only path to full content for
 * a starred-imported article.
 *
 * Tag-import toggle and unified confirmation (234-11): the Options panel's
 * second toggle, on by default, gates whether a selected candidate's
 * label-derived tags (assigned unconditionally by the pure mapper above)
 * actually reach the imported article and the tag palette. When off,
 * `getEffectiveTags` returns `undefined` for every candidate so no tag ever
 * reaches `applyStarredImportCandidateToFeed` or `settings.availableTags`.
 * The inline "New tags (N)" section (`renderNewTagsSection`) is the single
 * place any brand-new tag is surfaced before execute, sourced from every
 * currently-selected candidate's effective tags — not just the bulk label
 * mapping — so a later ad hoc per-article tagging ticket (234-12) can feed
 * the same section without restructuring it.
 */
export class ImportStarredModal extends AccessibleModal {
  plugin: RssDashboardPlugin;
  private readonly onImportStarted?: () => void;

  private validationErrorKind:
    "invalid_extension" | "invalid_json" | "missing_items" | null = null;
  private previewModel: StarredImportPreviewModel | null = null;
  private newTagsOpacityOpen = false;
  private unimportableEntries: StarredImportUnimportableEntry[] = [];
  private collapsedFeedUrls = new Set<string>();
  private newFeedFolder = DEFAULT_NEW_FEED_FOLDER;
  private newFeedMetadataRefreshEnabled = false;
  private tagImportEnabled = true;
  private readonly importerShell: ImporterShell<
    StarredJsonExport,
    StarredImportPreviewModel
  >;

  private previewContainer!: HTMLDivElement;
  private instructionsEl!: HTMLDivElement;
  private itemTagsDropdownCleanup: (() => void) | null = null;
  private itemTagsDropdownAnchor: HTMLElement | null = null;

  constructor(
    app: App,
    plugin: RssDashboardPlugin,
    onImportStarted?: () => void,
  ) {
    super(app);
    this.plugin = plugin;
    this.onImportStarted = onImportStarted;
    this.importerShell = new ImporterShell({
      acceptedFileTypes: ".json",
      onFileSelected: () => this.resetFileState(),
      validate: (content, file) => this.validateStarredJson(content, file),
      parse: (content) => this.parseStarredJson(content),
      createPreviewModel: (parsed) => {
        const { candidates, unimportable } = mapStarredExportToCandidates(
          parsed,
          this.plugin.settings.feeds,
          this.plugin.settings.availableTags,
        );
        this.unimportableEntries = unimportable;
        if (candidates.length === 0 && unimportable.length === 0) {
          return null;
        }
        this.previewModel = new StarredImportPreviewModel({ candidates });
        return this.previewModel;
      },
      renderer: { render: () => this.renderPreview() },
      execute: (model) => this.performImport(model),
      noItemsError: "No importable starred articles were found in this file.",
      onPreviewVisibilityChange: (visible) =>
        this.setInstructionsVisibility(!visible),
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
    this.modalEl.addClass("rss-import-starred-modal");
    if (isMobile) {
      this.modalEl.addClass("rss-mobile-import-starred-modal");
    }

    contentEl.empty();
    new Setting(contentEl).setName("Import starred articles").setHeading();

    const subtitle = contentEl.createDiv({ cls: "add-feed-subtitle" });
    subtitle.textContent =
      "Import starred articles from a Google Reader-compatible starred.json export. Articles for feeds you don't already subscribe to will create the source feed too.";

    this.renderStarredJsonInstructions(contentEl);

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
  }

  /**
   * Step-by-step instructions for producing a starred.json file, shown
   * above the file picker before anything has been selected. Inoreader
   * only exposes starred.json bundled inside its full account archive
   * (alongside subscriptions.xml and a README) — there's no dedicated
   * "export starred items" download — so first-time users otherwise have
   * no way to know where that file even comes from. Hidden while a preview
   * is showing (the file row stays, so the user can still swap files) and
   * shown again if a replacement file fails to load.
   */
  private renderStarredJsonInstructions(container: HTMLElement): void {
    const wrapper = container.createDiv({
      cls: "import-starred-instructions",
    });
    this.instructionsEl = wrapper;
    wrapper.createDiv({
      cls: "import-starred-instructions-title",
      text: "How to get starred.json from Inoreader",
    });

    const list = wrapper.createEl("ol", {
      cls: "import-starred-instructions-list",
    });

    const step1 = list.createEl("li");
    step1.appendText("Open Inoreader's ");
    const link = step1.createEl("a", {
      text: "Import, export & backup",
      href: "https://www.inoreader.com/preferences/profile/import_export_backup",
    });
    link.setAttribute("target", "_blank");
    link.setAttribute("rel", "noopener noreferrer");
    step1.appendText(" settings.");

    const step2 = list.createEl("li");
    step2.appendText("Click ");
    step2.createEl("strong", { text: "Download full account archive" });
    step2.appendText(".");

    const step3 = list.createEl("li");
    step3.appendText("Unzip the download — it contains three files: ");
    step3.createEl("code", { text: "README.txt" });
    step3.appendText(", ");
    step3.createEl("code", { text: "subscriptions.xml" });
    step3.appendText(" (your feed list, in OPML format), and ");
    step3.createEl("code", { text: "starred.json" });
    step3.appendText(".");

    const step4 = list.createEl("li");
    step4.appendText("Use ");
    step4.createEl("strong", { text: "Import file…" });
    step4.appendText(" below to select ");
    step4.createEl("code", { text: "starred.json" });
    step4.appendText(".");
  }

  private setInstructionsVisibility(visible: boolean): void {
    this.instructionsEl.toggleClass("import-hidden", !visible);
  }

  private resetFileState(): void {
    this.validationErrorKind = null;
    this.previewModel = null;
    this.unimportableEntries = [];
    this.collapsedFeedUrls.clear();
  }

  private async handleFileSelection(file: File): Promise<void> {
    await this.importerShell.handleFileSelection(file);
  }

  private validateStarredJson(content: string, file: File) {
    const fileName = file.name.toLowerCase();
    if (!fileName.endsWith(".json")) {
      this.validationErrorKind = "invalid_extension";
      return {
        valid: false as const,
        error:
          "Please select a valid starred.json file (.json extension required)",
      };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch {
      this.validationErrorKind = "invalid_json";
      return {
        valid: false as const,
        error:
          "This is not a valid starred.json file. The file contains invalid JSON.",
      };
    }

    const items = (parsed as { items?: unknown } | null)?.items;
    if (!Array.isArray(items)) {
      this.validationErrorKind = "missing_items";
      return {
        valid: false as const,
        error: "This is not a valid starred.json file. Missing an items array.",
      };
    }

    return { valid: true as const };
  }

  private parseStarredJson(content: string): StarredJsonExport {
    return JSON.parse(content) as StarredJsonExport;
  }

  private renderPreview() {
    const model = this.previewModel;
    if (!model) return;

    const existingList = this.previewContainer.querySelector<HTMLDivElement>(
      ".import-preview-list",
    );
    const previousScrollTop = existingList?.scrollTop ?? 0;
    // `.modal-content` (this.contentEl) is the scrollable region at typical
    // modal widths (see the @media rule in import-starred-modal.css) — a
    // full teardown/rebuild of the preview list below otherwise resets it
    // to the top on every checkbox toggle, not just the inner list.
    const previousContentScrollTop = this.contentEl.scrollTop;

    this.captureNewTagsOpacityOpenState();
    this.previewContainer.removeClass("import-hidden");
    this.previewContainer.addClass("import-visible");
    this.previewContainer.empty();

    const stats = model.getStats();

    this.renderOptionsPanel();

    const header = this.previewContainer.createDiv({
      cls: "import-preview-header",
    });
    header.createEl("h4", { text: "Preview" });

    const badges = header.createDiv({ cls: "import-preview-badges" });
    badges.createDiv({
      cls: "import-preview-count",
      text: `${stats.totalItems} articles`,
    });
    badges.createDiv({
      cls: "import-preview-count import-preview-count--primary",
      text: `${stats.selectedItems} to import`,
    });
    if (stats.newFeedGroups > 0) {
      badges.createDiv({
        cls: "import-preview-count",
        text:
          stats.newFeedGroups === 1
            ? "1 new feed"
            : `${stats.newFeedGroups} new feeds`,
      });
    }

    if (stats.newFeedGroups > 0) {
      this.previewContainer.createEl("p", {
        cls: "import-preview-helper",
        text: "New feeds are marked with *. They're created in the folder set above.",
      });
    }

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
      model.selectAll();
      this.renderPreview();
      this.importerShell.updateAction();
    });

    makeButton("Select none", "square", () => {
      model.selectNone();
      this.renderPreview();
      this.importerShell.updateAction();
    });

    makeButton("Expand all", "chevrons-down", () => {
      this.collapsedFeedUrls.clear();
      this.renderPreview();
    });

    makeButton("Collapse all", "chevrons-up", () => {
      this.collapsedFeedUrls = new Set(
        model.getGroups().map((group) => group.feedUrl),
      );
      this.renderPreview();
    });

    const list = this.previewContainer.createDiv({
      cls: "import-preview-list import-preview-tree",
    });

    for (const group of model.getGroups()) {
      this.renderGroup(list, group);
    }

    list.scrollTop = previousScrollTop;
    this.contentEl.scrollTop = previousContentScrollTop;

    this.renderUnimportableSection(this.previewContainer);
    this.renderNewTagsSection(this.previewContainer);
  }

  /**
   * "Options" panel (234-07), rendered above the "Preview" section. Hosts
   * the new-feed target folder, the new-feed metadata-refresh toggle, and
   * the tag-import toggle (234-11).
   */
  private renderOptionsPanel(): void {
    const panel = this.previewContainer.createDiv({
      cls: "import-options-panel",
    });
    panel.createEl("h4", {
      cls: "import-options-heading",
      text: "Options",
    });

    this.renderNewFeedFolderSetting(panel);

    const metadataRefreshSetting = new Setting(panel)
      .setName("New-feed metadata refresh")
      .setDesc(
        "When a starred article belongs to a feed you don't already follow, live-fetch that new feed's title, site URL, icon, and the most recent RSS feed items right away. The starred article itself is always imported, whether this is on or off.",
      )
      .addToggle((toggle) => {
        toggle
          .setValue(this.newFeedMetadataRefreshEnabled)
          .onChange((value) => {
            this.newFeedMetadataRefreshEnabled = value;
            this.setOptionDescriptionDimmed(metadataRefreshSetting, !value);
          });
      });
    metadataRefreshSetting.settingEl.addClasses([
      "import-option-setting",
      "import-metadata-refresh-setting",
    ]);
    this.setOptionDescriptionDimmed(
      metadataRefreshSetting,
      !this.newFeedMetadataRefreshEnabled,
    );

    const tagImportSetting = new Setting(panel)
      .setName("Import labels as tags")
      .setDesc(
        "Label-derived tags come from the export's Inoreader labels, reusing a matching tag's color when your palette already has one. Any new tags this creates appear below before you import.",
      )
      .addToggle((toggle) => {
        toggle.setValue(this.tagImportEnabled).onChange((value) => {
          this.tagImportEnabled = value;
          this.setOptionDescriptionDimmed(tagImportSetting, !value);
          this.renderPreview();
          this.importerShell.updateAction();
        });
      });
    tagImportSetting.settingEl.addClasses([
      "import-option-setting",
      "import-tag-import-setting",
    ]);
    this.setOptionDescriptionDimmed(tagImportSetting, !this.tagImportEnabled);
  }

  /**
   * The shared target folder every new feed created by this import lands
   * in. A single `FolderSuggest`-backed field (the same type-ahead-plus-
   * "Add new folder..." combobox Add Feed/Edit Feed already use) rather
   * than a per-new-feed-group control — see `StarredImportPreviewModel`'s
   * class doc for why per-group editing was dropped in favor of this.
   */
  private renderNewFeedFolderSetting(panel: HTMLElement): void {
    const setting = new Setting(panel)
      .setName("New-feed folder")
      .setDesc(
        "Starred articles from a feed you don't already follow create that feed here, inside this folder.",
      );

    let folderInput!: HTMLInputElement;
    setting.addText((text) => {
      text.setValue(this.newFeedFolder);
      folderInput = text.inputEl;
      folderInput.autocomplete = "off";
      folderInput.spellcheck = false;

      const commit = () => {
        this.newFeedFolder =
          folderInput.value.trim() || DEFAULT_NEW_FEED_FOLDER;
        folderInput.value = this.newFeedFolder;
      };
      folderInput.addEventListener("blur", commit);
      folderInput.addEventListener("change", commit);
      // Opens the suggestion dropdown immediately on click, rather than
      // only once the user starts typing (`FolderSuggest`'s own click
      // handler only does this when the field is already empty, which it
      // never is here since it's pre-filled with the default folder).
      folderInput.addEventListener("click", () => {
        folderInput.dispatchEvent(new Event("input", { bubbles: true }));
      });

      new FolderSuggest(this.app, folderInput, this.plugin.settings.folders);
    });
    setting.settingEl.addClass("import-option-setting");
    decorateFolderSelectorInput(setting, folderInput);
  }

  /**
   * Dims an Options-panel toggle's own description text when that toggle is
   * off, per story 17 in draft-20260910-starred-import-followups.md — a
   * scoped CSS class on the description element, not `!important`.
   */
  private setOptionDescriptionDimmed(setting: Setting, dimmed: boolean): void {
    setting.descEl.toggleClass("import-option-description--disabled", dimmed);
  }

  private renderUnimportableSection(container: HTMLElement): void {
    if (this.unimportableEntries.length === 0) return;

    const section = container.createDiv({
      cls: "import-unimportable-section",
    });
    section.createEl("h4", {
      cls: "import-unimportable-heading",
      text: `Unable to import (${this.unimportableEntries.length})`,
    });

    const list = section.createDiv({ cls: "import-unimportable-list" });
    for (const entry of this.unimportableEntries) {
      const row = list.createDiv({ cls: "import-unimportable-row" });

      const icon = row.createDiv({ cls: "import-unimportable-icon" });
      setIcon(icon, "alert-triangle");

      const nameWrap = row.createDiv({ cls: "import-unimportable-name" });
      nameWrap.createSpan({
        cls: "import-unimportable-name-text",
        text: entry.title || entry.id,
      });

      row.createDiv({
        cls: "import-unimportable-reason",
        text: this.describeUnimportableReason(entry.reason),
      });
    }
  }

  private describeUnimportableReason(
    reason: StarredImportUnimportableEntry["reason"],
  ): string {
    switch (reason) {
      case "no_source_feed":
        return "No source feed identified";
      case "no_article_url":
        return "No article link found";
      default:
        return "Unable to import";
    }
  }

  /**
   * A candidate's tags as they will actually be imported and displayed,
   * gated by the Options panel's tag-import toggle (234-11). The pure mapper
   * always assigns `item.tags` from the export's labels regardless of this
   * toggle (it has no plugin-state/settings dependency to gate against);
   * every site that would let a tag reach the imported article, the tag
   * palette, or the per-article chip display must go through this helper
   * instead of reading `item.tags` directly.
   *
   * When the toggle is off, only tags named in `labelDerivedTagNames` are
   * stripped — a tag a user added by hand via the per-article chip (234-12)
   * is never in that set (it's computed once, from labels only, at mapping
   * time), so it always survives here regardless of the toggle's state.
   */
  private getEffectiveTags(
    candidate: Pick<StarredImportCandidate, "item" | "labelDerivedTagNames">,
  ): Tag[] | undefined {
    const tags = candidate.item.tags;
    if (!tags || tags.length === 0) return undefined;
    if (this.tagImportEnabled) return tags;

    const labelNames = new Set(candidate.labelDerivedTagNames ?? []);
    const remaining = tags.filter(
      (tag) => !labelNames.has(tag.name.toLowerCase()),
    );
    return remaining.length > 0 ? remaining : undefined;
  }

  /**
   * Every distinct tag (by case-insensitive name) that is assigned to at
   * least one currently-selected candidate and is not yet present in
   * `settings.availableTags`. This is the "New tags (N)" section's data
   * source (234-11) — it reads every selected candidate's *effective* tags,
   * not only the bulk label mapping, so a future ad hoc per-article tagging
   * ticket (234-12) can add to this same list without a second confirmation
   * path.
   */
  private computeNewTags(model: StarredImportPreviewModel): Tag[] {
    const existingLowerNames = new Set(
      this.plugin.settings.availableTags.map((tag) => tag.name.toLowerCase()),
    );
    const newTagsByLowerName = new Map<string, Tag>();

    for (const candidate of model.getSelectedCandidates()) {
      for (const tag of this.getEffectiveTags(candidate) ?? []) {
        const lowerName = tag.name.toLowerCase();
        if (existingLowerNames.has(lowerName)) continue;
        if (!newTagsByLowerName.has(lowerName)) {
          newTagsByLowerName.set(lowerName, tag);
        }
      }
    }

    return Array.from(newTagsByLowerName.values());
  }

  /**
   * Inline "New tags (N)" confirmation (234-11), visually matching the
   * "Unable to import (N)" section above. Lists every tag `computeNewTags`
   * finds so the user can catch an unwanted tag before it becomes part of
   * their permanent palette — this section, not any other code path, is
   * what actually adds these tags in `performImport`. Recomputed on every
   * `renderPreview` call, so it stays live as articles/labels are
   * (de)selected or the tag-import toggle changes.
   */
  private renderNewTagsSection(container: HTMLElement): void {
    const model = this.previewModel;
    if (!model) return;

    const newTags = this.computeNewTags(model);
    if (newTags.length === 0) return;

    const section = container.createDiv({ cls: "import-new-tags-section" });
    const header = section.createDiv({ cls: "import-new-tags-header" });
    header.createEl("h4", {
      cls: "import-new-tags-heading",
      text: `New tags (${newTags.length})`,
    });
    this.renderNewTagsColorActions(header, newTags);
    const opacityDisclosure = section.querySelector<HTMLDetailsElement>(
      ".rss-dashboard-tag-opacity",
    );
    if (opacityDisclosure) {
      opacityDisclosure.open = this.newTagsOpacityOpen;
      opacityDisclosure.addEventListener("toggle", () => {
        this.newTagsOpacityOpen = opacityDisclosure.open;
      });
    }

    const list = section.createDiv({ cls: "import-new-tags-list" });
    for (const tag of newTags) {
      const chip = createTagChip(list, tag, "button", this.plugin.settings);
      chip.addClass("import-new-tags-chip");
      chip.setAttr("type", "button");
      chip.setAttr("aria-label", `Edit "${tag.name}" tag`);
      chip.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.showNewTagEditor(tag, newTags);
      });
    }
  }

  /**
   * The "New tags (N)" heading's color buttons: set one color for every new
   * tag, randomize them, or reset them to the default. Each recolors the
   * listed tags on every candidate, exactly like editing them one by one.
   *
   * The palette button is a transparent native color input laid over the
   * icon, so a direct tap opens the system picker (mobile webviews do not
   * reliably open a hidden input from script). The input, not its wrapper,
   * carries the focus and the aria-label, so there is one tooltip source
   * and keyboard users reach the real control. It applies on `change`, not
   * `input`: applying redraws this section, which would close the picker
   * mid-drag.
   */
  private renderNewTagsColorActions(
    header: HTMLElement,
    newTags: readonly Tag[],
  ): void {
    const actions = header.createDiv({ cls: "import-new-tags-actions" });

    const setColor = actions.createDiv({
      cls: "import-new-tags-action clickable-icon import-new-tags-set-color",
    });
    const nativePicker = setColor.createDiv({
      cls: "import-new-tags-native-color-picker",
    });
    setIcon(nativePicker, "palette");
    const firstColor = newTags[0]?.color;
    const sharedColor = newTags.every((tag) => tag.color === firstColor)
      ? firstColor
      : undefined;
    const colorInput = nativePicker.createEl("input", {
      cls: "import-new-tags-color-input",
      attr: {
        type: "color",
        value: colorRgb(
          sharedColor ??
            this.plugin.settings.defaultTagColor ??
            DEFAULT_TAG_COLOR,
        ),
        "aria-label": "Set one color for all new tags",
      },
    });
    colorInput.addEventListener("change", () => {
      bulkOpacity.setColor(colorInput.value);
      this.recolorNewTags(
        newTags,
        newTags.map(() => bulkOpacity.value()),
      );
    });
    const initialOpacity = newTags.every(
      (tag) =>
        colorOpacity(tag.color ?? "#000000") ===
        colorOpacity(firstColor ?? "#000000"),
    )
      ? colorOpacity(
          firstColor ??
            this.plugin.settings.defaultTagColor ??
            DEFAULT_TAG_COLOR,
        )
      : 100;
    const bulkOpacity = addTagOpacityControl(
      header.parentElement ?? actions,
      colorWithOpacity(colorInput.value, initialOpacity),
      "Background opacity",
      () => {
        this.previewNewTagsColors(
          newTags,
          newTags.map(() => bulkOpacity.value()),
        );
      },
      "Background opacity",
      () =>
        this.recolorNewTags(
          newTags,
          newTags.map(() => bulkOpacity.value()),
        ),
    );
    colorInput.addEventListener("input", () =>
      bulkOpacity.setColor(colorInput.value),
    );
    colorInput.addEventListener("change", () =>
      bulkOpacity.setColor(colorInput.value),
    );
    addTagColorPaletteControl({
      container: setColor,
      input: colorInput,
      fieldName: "Background",
      showFieldLabels: false,
      showValueReadout: false,
    });

    createIconButton({
      parent: actions,
      cls: "import-new-tags-action clickable-icon import-new-tags-randomize",
      label: "Randomize tag colors",
      icon: "dices",
      onClick: (e) => {
        e.preventDefault();
        this.recolorNewTags(
          newTags,
          randomTagColors(newTags.length).map((color, index) =>
            colorWithOpacity(
              color,
              colorOpacity(
                newTags[index]?.color ??
                  this.plugin.settings.defaultTagColor ??
                  DEFAULT_TAG_COLOR,
              ),
            ),
          ),
        );
      },
    });

    createIconButton({
      parent: actions,
      cls: "import-new-tags-action clickable-icon import-new-tags-reset",
      label: "Reset tag colors",
      icon: "rotate-ccw",
      onClick: (e) => {
        e.preventDefault();
        this.resetNewTagsAppearance(newTags);
      },
    });
  }

  private recolorNewTags(
    tags: readonly Tag[],
    colors: readonly string[],
  ): void {
    tags.forEach((tag, index) => {
      const color = colors[index];
      if (color) this.applyTagEditToCandidates(tag, { ...tag, color });
    });
    this.redrawCandidateTags();
  }

  private previewNewTagsColors(
    tags: readonly Tag[],
    colors: readonly string[],
  ): void {
    const chips = this.previewContainer.querySelectorAll<HTMLElement>(
      ".import-new-tags-section .import-new-tags-chip",
    );
    tags.forEach((tag, index) => {
      const color = colors[index];
      if (!color) return;
      const previewTag = { ...tag, color };
      chips.forEach((chip) => {
        if (chip.textContent?.trim() === tag.name) {
          applyTagAppearance(chip, previewTag, this.plugin.settings);
        }
      });
    });
  }

  private resetNewTagsAppearance(tags: readonly Tag[]): void {
    for (const tag of tags) {
      this.applyTagEditToCandidates(tag, {
        name: tag.name,
        color: undefined,
        textColor: undefined,
      });
    }
    this.redrawCandidateTags();
  }

  /**
   * Opens the standard Edit tag modal for a chip in the "New tags (N)"
   * section. Duplicate-name checks run against the real palette plus every
   * pending tag (the same list a row's portal shows), and the saved edit is
   * applied to every candidate through `applyItemTagEdit`, exactly as an
   * edit made from a row's portal is.
   */
  private showNewTagEditor(tag: Tag, pendingTags: readonly Tag[]): void {
    const previous = { ...tag };
    showEditTagModal({
      app: this.app,
      settings: {
        ...this.plugin.settings,
        availableTags: [...this.plugin.settings.availableTags, ...pendingTags],
      },
      tag,
      onSave: (updated) => this.applyItemTagEdit(previous, updated),
    });
  }

  /**
   * Re-renders only the "New tags (N)" section in place, without tearing
   * down the whole preview list (`renderPreview` would remove the anchor
   * element the per-article tag portal is currently positioned against).
   * Called after every tag change made through a row's tag chip (234-12) so
   * a tag added/created via that control is reflected immediately, while
   * the portal itself stays open for further edits.
   */
  private refreshNewTagsSection(): void {
    this.captureNewTagsOpacityOpenState();
    this.previewContainer
      .querySelectorAll(".import-new-tags-section")
      .forEach((el) => el.remove());
    this.renderNewTagsSection(this.previewContainer);
  }

  private captureNewTagsOpacityOpenState(): void {
    const disclosure = this.previewContainer?.querySelector<HTMLDetailsElement>(
      ".import-new-tags-section .rss-dashboard-tag-opacity",
    );
    if (disclosure) this.newTagsOpacityOpen = disclosure.open;
  }

  private renderGroup(
    listEl: HTMLElement,
    group: StarredImportPreviewGroupSnapshot,
  ): void {
    const model = this.previewModel;
    if (!model) return;

    const groupRow = listEl.createDiv({
      cls: "import-preview-row import-preview-row--folder",
    });
    groupRow.dataset.feedUrl = group.feedUrl;

    const checkbox = groupRow.createEl("input", {
      cls: "import-preview-checkbox",
      attr: { type: "checkbox" },
    });
    const groupSelection = model.getGroupSelectionState(group.feedUrl);
    checkbox.checked = groupSelection.checked;
    checkbox.indeterminate = groupSelection.indeterminate;
    checkbox.addEventListener("change", () => {
      model.toggleGroup(group.feedUrl, checkbox.checked);
      this.renderPreview();
      this.importerShell.updateAction();
    });

    const icon = groupRow.createDiv({ cls: "import-preview-icon" });
    setIcon(icon, "rss");

    const nameWrap = groupRow.createDiv({ cls: "import-preview-name" });
    nameWrap.createSpan({
      cls: "import-preview-name-text",
      text: group.feedTitle,
    });

    if (group.isNewFeed) {
      nameWrap.createSpan({
        cls: "import-preview-new-feed-marker",
        text: "*",
        attr: { "aria-label": "New feed" },
      });
    }

    const selectedCount = group.items.filter((item) => item.selected).length;
    const meta = groupRow.createDiv({ cls: "import-preview-meta" });
    meta.textContent = `${selectedCount}/${group.items.length}`;

    const collapsed = this.collapsedFeedUrls.has(group.feedUrl);
    const toggleCollapse = () => {
      if (this.collapsedFeedUrls.has(group.feedUrl)) {
        this.collapsedFeedUrls.delete(group.feedUrl);
      } else {
        this.collapsedFeedUrls.add(group.feedUrl);
      }
      this.renderPreview();
    };

    createIconButton({
      parent: groupRow,
      cls: "clickable-icon import-preview-toggle",
      label: collapsed ? "Expand feed" : "Collapse feed",
      icon: collapsed ? "chevron-right" : "chevron-down",
      onClick: (e) => {
        e.preventDefault();
        toggleCollapse();
      },
    });

    if (collapsed) return;

    for (const item of group.items) {
      this.renderItemRow(listEl, item);
    }
  }

  private renderItemRow(
    listEl: HTMLElement,
    item: StarredImportPreviewGroupSnapshot["items"][number],
  ): void {
    const model = this.previewModel;
    if (!model) return;

    const candidate = model.getCandidate(item.guid);

    const row = listEl.createDiv({
      cls: "import-preview-row import-preview-row--feed import-preview-row--indented",
    });
    row.dataset.guid = item.guid;

    const checkbox = row.createEl("input", {
      cls: "import-preview-checkbox",
      attr: { type: "checkbox" },
    });
    checkbox.checked = item.selected;
    checkbox.addEventListener("change", () => {
      model.toggleItem(item.guid, checkbox.checked);
      this.renderPreview();
      this.importerShell.updateAction();
    });

    const icon = row.createDiv({ cls: "import-preview-icon" });
    setIcon(icon, "file-text");

    const nameWrap = row.createDiv({ cls: "import-preview-name" });
    nameWrap.createSpan({
      cls: "import-preview-name-text",
      text: item.title || item.link,
    });

    if (candidate) {
      this.renderItemTagsControl(row, candidate);
    } else {
      row.createDiv({ cls: "import-preview-meta" });
    }
  }

  /**
   * Per-article tag chip (234-12), replacing the old meaningless
   * "Read"/"Unread" text that used to occupy this column. Reuses the exact
   * chip renderer already used on dashboard cards
   * (`renderSingleRowCardTagChips`: one or more visible chips plus a "+N"
   * overflow chip) so an article's assigned tags are visible at a glance
   * before import. Clicking the control opens the same tag-editing portal
   * used from the article list and reader view, wired directly against
   * `candidate.item` — the live `FeedItem` backing this row, not a copy — so
   * any edit made here already lives on the object `performImport` reads
   * from later.
   */
  private renderItemTagsControl(
    row: HTMLElement,
    candidate: StarredImportCandidate,
  ): void {
    const control = row.createEl("button", {
      cls: "import-preview-meta import-preview-tags-control rss-dashboard-tag-container",
      attr: {
        type: "button",
        "aria-label": "Manage tags",
      },
    });

    this.renderItemTagsChips(control, candidate);

    control.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.showItemTagsDropdown(control, candidate);
    });
  }

  /**
   * Renders the row's chips from its *effective* tags (234-11's
   * `getEffectiveTags`), not the candidate's raw `item.tags` — so turning
   * "Import labels as tags" off correctly hides label-derived chips here
   * too, while any tag added by hand via this same control's portal keeps
   * showing regardless of that toggle's state.
   */
  private renderItemTagsChips(
    control: HTMLElement,
    candidate: Pick<StarredImportCandidate, "item" | "labelDerivedTagNames">,
  ): void {
    control.empty();
    const tags = this.getEffectiveTags(candidate) ?? [];
    if (tags.length === 0) {
      const placeholder = control.createDiv({
        cls: "import-preview-tags-placeholder",
        attr: { "aria-hidden": "true" },
      });
      setIcon(placeholder, "tag");
      return;
    }
    renderSingleRowCardTagChips(control, tags, this.plugin.settings);
  }

  /**
   * Opens `createTagsDropdownPortal` against `candidateItem` (the live
   * candidate object, not a snapshot). Adding, removing, or creating a tag
   * mutates `candidateItem.tags` in place via `onTagAssignmentChange`, then
   * refreshes this row's chips and the "New tags (N)" confirmation section
   * (234-11) so an ad hoc tag surfaces there immediately — the only
   * palette-confirmation path this work introduces or reuses.
   *
   * The palette shown inside the portal is `settings.availableTags` plus
   * every tag `computeNewTags` currently considers pending (i.e. already
   * assigned to some selected candidate but not yet in the real palette).
   * This lets the user reuse an ad hoc tag created from a different row's
   * portal without recreating it, while keeping the actual mutation of
   * `settings.availableTags` itself confined to `performImport`'s existing
   * `ensureAvailableTagsForSelection` step — the portal never pushes
   * directly into the real palette array here.
   */
  private showItemTagsDropdown(
    anchor: HTMLElement,
    candidate: StarredImportCandidate,
  ): void {
    const model = this.previewModel;
    if (!model) return;
    const candidateItem = candidate.item;

    const isSameAnchor = this.itemTagsDropdownAnchor === anchor;
    if (this.itemTagsDropdownCleanup) {
      this.itemTagsDropdownCleanup();
      this.itemTagsDropdownCleanup = null;
      if (isSameAnchor) {
        this.itemTagsDropdownAnchor = null;
        return;
      }
    }
    this.itemTagsDropdownAnchor = anchor;

    const pendingTags = this.computeNewTags(model);
    const portalSettings: typeof this.plugin.settings = {
      ...this.plugin.settings,
      availableTags: [...this.plugin.settings.availableTags, ...pendingTags],
    };

    const cleanup = createTagsDropdownPortal({
      app: this.app,
      anchor,
      settings: portalSettings,
      item: candidateItem,
      onTagAssignmentChange: (tag, checked) => {
        if (!candidateItem.tags) candidateItem.tags = [];
        if (checked) {
          if (!candidateItem.tags.some((t) => t.name === tag.name)) {
            candidateItem.tags.push({ ...tag });
          }
        } else {
          candidateItem.tags = candidateItem.tags.filter(
            (t) => t.name !== tag.name,
          );
        }
        this.renderItemTagsChips(anchor, candidate);
        this.refreshNewTagsSection();
      },
      onTagEdited: (previous, updated) =>
        this.applyItemTagEdit(previous, updated),
      onConfirmTagDeletion: async (tag) => {
        if (!(await confirmTagDeletion(this.app, tag.name))) return false;
        await this.deleteTagEverywhere(tag.name);
        return true;
      },
      onOpenTagsSettings: () => this.plugin.openTagsSettings(),
      appContainer: this.previewContainer,
      onClosed: () => {
        if (this.itemTagsDropdownCleanup === cleanup) {
          this.itemTagsDropdownCleanup = null;
          this.itemTagsDropdownAnchor = null;
        }
      },
    });
    this.itemTagsDropdownCleanup = cleanup;
  }

  /**
   * Carries a tag edit made through a row's portal onto the preview. The
   * portal edits a copy of the palette, and candidate articles are not in
   * `settings.feeds`, so neither the real palette nor the candidates see the
   * change on their own. Renames/recolors the tag on every candidate (and
   * its label-derived name, so the tag-import toggle still recognises it),
   * updates and saves the real palette entry if there is one, then redraws
   * every row's chips and the "New tags (N)" section.
   */
  private applyItemTagEdit(previous: Tag, updated: Tag): void {
    this.applyTagEditToCandidates(previous, updated);
    this.redrawCandidateTags();
  }

  /**
   * A confirmed tag deletion from a row's portal. The portal holds a copy of
   * the palette, so the real settings and every candidate are updated here.
   */
  private async deleteTagEverywhere(tagName: string): Promise<void> {
    deleteTagFromSettings(this.plugin.settings, tagName);
    const model = this.previewModel;
    for (const group of model?.getGroups() ?? []) {
      for (const { guid } of group.items) {
        const candidate = model?.getCandidate(guid);
        if (!candidate?.item.tags) continue;
        candidate.item.tags = candidate.item.tags.filter(
          (tag) => tag.name !== tagName,
        );
      }
    }
    this.redrawCandidateTags();
    await this.plugin.saveSettings();
    (await this.plugin.getActiveDashboardView())?.render();
  }

  private applyTagEditToCandidates(previous: Tag, updated: Tag): void {
    const model = this.previewModel;
    if (!model) return;

    const paletteTag = this.plugin.settings.availableTags.find(
      (tag) => tag.name === previous.name,
    );
    if (paletteTag) {
      updateTagInSettings(this.plugin.settings, paletteTag, updated);
      void this.plugin.saveSettings();
    }

    const previousLowerName = previous.name.toLowerCase();
    for (const group of model.getGroups()) {
      for (const { guid } of group.items) {
        const candidate = model.getCandidate(guid);
        if (!candidate?.item.tags) continue;
        candidate.item.tags = candidate.item.tags.map((tag) =>
          tag.name === previous.name ? mergeTagUpdate(tag, updated) : tag,
        );
        candidate.labelDerivedTagNames = candidate.labelDerivedTagNames?.map(
          (name) =>
            name === previousLowerName ? updated.name.toLowerCase() : name,
        );
      }
    }
  }

  private redrawCandidateTags(): void {
    const model = this.previewModel;
    if (!model) return;

    this.previewContainer
      .querySelectorAll<HTMLElement>("[data-guid]")
      .forEach((row) => {
        const guid = row.dataset.guid;
        const candidate = guid ? model.getCandidate(guid) : undefined;
        const control = row.querySelector<HTMLElement>(
          ".import-preview-tags-control",
        );
        if (candidate && control) this.renderItemTagsChips(control, candidate);
      });
    this.refreshNewTagsSection();
  }

  private getImportActionState(model: StarredImportPreviewModel | null): {
    text: string;
    disabled: boolean;
    title?: string;
  } {
    if (!model) return { text: "Import articles", disabled: true };

    const count = model.getStats().selectedItems;
    return {
      text: count === 1 ? "Import 1 article" : `Import ${count} articles`,
      disabled: count === 0,
      title: count === 0 ? "Select at least one article to import." : "",
    };
  }

  /**
   * Adds any label-derived tag that appears on a selected candidate but is
   * not yet present in `settings.availableTags` (case-insensitive name
   * match), so it immediately shows up in the normal tag-filter UI. Reuses
   * the exact `{name, color}` the pure mapper already assigned to the
   * candidate's `item.tags` rather than re-deciding a color here. Only ever
   * called when the tag-import toggle is on (234-11) — this is the same
   * palette-mutation step the "New tags (N)" section previews before
   * execute, via `getEffectiveTags`/`computeNewTags`.
   */
  private ensureAvailableTagsForSelection(
    selected: readonly Pick<
      StarredImportCandidate,
      "item" | "labelDerivedTagNames"
    >[],
  ): void {
    const availableTags = this.plugin.settings.availableTags;
    const existingByLowerName = new Map(
      availableTags.map((tag) => [tag.name.toLowerCase(), tag]),
    );

    for (const candidate of selected) {
      for (const tag of this.getEffectiveTags(candidate) ?? []) {
        const lowerName = tag.name.toLowerCase();
        if (existingByLowerName.has(lowerName)) continue;

        const newTag: Tag = {
          name: tag.name,
          ...(tag.color === undefined ? {} : { color: tag.color }),
          ...(tag.textColor === undefined ? {} : { textColor: tag.textColor }),
        };
        availableTags.push(newTag);
        existingByLowerName.set(lowerName, newTag);
      }
    }
  }

  /**
   * Builds the completion Notice text for a starred-import run. When the run
   * only inserted brand-new articles (the common case, and the only case
   * prior to 234-05), the message is unchanged from before. When a re-import
   * matched and updated one or more already-imported articles, the message
   * calls that out separately rather than conflating updates with inserts.
   */
  private buildImportCompleteNotice(
    insertedCount: number,
    updatedCount: number,
  ): string {
    if (updatedCount === 0) {
      return insertedCount === 1
        ? "Imported 1 starred article."
        : `Imported ${insertedCount} starred articles.`;
    }

    if (insertedCount === 0) {
      return updatedCount === 1
        ? "Updated 1 already-imported starred article."
        : `Updated ${updatedCount} already-imported starred articles.`;
    }

    return `Imported ${insertedCount} starred article${insertedCount === 1 ? "" : "s"} and updated ${updatedCount} already-imported article${updatedCount === 1 ? "" : "s"}.`;
  }

  private async performImport(model: StarredImportPreviewModel): Promise<void> {
    if (this.plugin.isStorageWriteBlocked) return;
    const selected = model.getSelectedCandidates();
    if (selected.length === 0) {
      return;
    }

    // Tag-import toggle (234-11): off skips both the bulk label-to-tag
    // palette mutation and stripping any label-derived tag from the items
    // actually persisted below, via `getEffectiveTags`.
    if (this.tagImportEnabled) {
      this.ensureAvailableTagsForSelection(selected);
    }

    const feedByUrl = new Map<string, Feed>(
      this.plugin.settings.feeds.map((feed) => [feed.url, feed]),
    );

    const createdFeedUrls: string[] = [];
    for (const newFeedGroup of model.getSelectedNewFeedGroups()) {
      if (feedByUrl.has(newFeedGroup.feedUrl)) {
        // Feed already exists locally (e.g. added since the file was
        // selected) — reuse it instead of creating a duplicate.
        continue;
      }

      const feed = buildNewFeedRecord({
        url: newFeedGroup.feedUrl,
        title: newFeedGroup.feedTitle,
        folder: this.newFeedFolder,
        siteUrl: newFeedGroup.siteUrl,
      });
      feed.maxItemsLimit = getDefaultItemLimit(this.plugin.settings);

      if (feed.folder) {
        await this.plugin.ensureFolderExists(feed.folder, {
          saveSettings: false,
          refreshView: false,
        });
      }

      this.plugin.settings.feeds.push(feed);
      feedByUrl.set(feed.url, feed);
      createdFeedUrls.push(feed.url);
    }

    let insertedCount = 0;
    let updatedCount = 0;
    const restored: ArticleRef[] = [];
    for (const candidate of selected) {
      const feed = feedByUrl.get(candidate.feedUrl);
      if (!feed) continue;
      // When the tag-import toggle is off, the item actually persisted
      // carries no label-derived tags (234-11), even though the pure
      // mapper always assigned them to `candidate.item.tags` — any tag the
      // user added by hand via the per-article chip (234-12) still survives,
      // since `getEffectiveTags` only strips names in `labelDerivedTagNames`.
      const itemToApply: typeof candidate.item = this.tagImportEnabled
        ? candidate.item
        : { ...candidate.item, tags: this.getEffectiveTags(candidate) };
      // Re-import dedup (234-05): matches against the target feed's existing
      // items by guid-or-link identity. A match is merged (new labels added,
      // starred forced true, locally-edited fields left untouched) instead
      // of being inserted again.
      const result = applyStarredImportCandidateToFeed(feed, itemToApply);
      restored.push({ feed, item: itemToApply });
      if (result === "inserted") {
        insertedCount += 1;
      } else {
        updatedCount += 1;
      }
    }

    // Importing a deleted article brings it back (#2407).
    this.plugin.settings.deletedArticles = restoreArticles(
      this.plugin.settings.deletedArticles,
      restored,
    );

    const totalCount = insertedCount + updatedCount;
    if (totalCount === 0) {
      new Notice("No starred articles were imported.");
      this.close();
      return;
    }

    // Persist the new feed(s) and the historical starred item(s)
    // immediately. The starred/read state must not wait on the
    // new-feed metadata-refresh fetch triggered below.
    await this.plugin.saveSettings();
    this.onImportStarted?.();

    const view = await this.plugin.getActiveDashboardView();
    if (view) {
      view.refresh();
    }

    // Fire-and-forget: populate each newly created feed's metadata and
    // current items via a single background fetch, independent of the
    // starred-item insertion already persisted above. Gated behind the
    // Options panel's "New-feed metadata refresh" toggle (234-07) — the
    // feed itself was already created unconditionally regardless of this
    // toggle's state.
    if (this.newFeedMetadataRefreshEnabled) {
      for (const feedUrl of createdFeedUrls) {
        this.fetchNewlyCreatedFeed(feedUrl);
      }
    }

    new Notice(this.buildImportCompleteNotice(insertedCount, updatedCount));

    this.close();
  }

  /**
   * Triggers exactly one feed-fetch/refresh for a feed created during this
   * import, to populate its metadata (title/siteUrl/icon) and current
   * items. Only called when the Options panel's "New-feed metadata
   * refresh" toggle is on (234-07). Deliberately not awaited by
   * `performImport` — the historical starred item(s) for this feed were
   * already inserted and saved. Any fetch failure is non-fatal:
   * `FeedParser.refreshFeed` already catches and records `lastFetchError`
   * on the feed rather than throwing.
   */
  private fetchNewlyCreatedFeed(feedUrl: string): void {
    const feed = this.plugin.settings.feeds.find((f) => f.url === feedUrl);
    if (!feed) return;

    void this.plugin
      .runFeedFetch(
        () => this.plugin.feedParser.refreshFeed(feed),
        async (refreshedFeed) => {
          const index = this.plugin.settings.feeds.findIndex(
            (f) => f.url === feedUrl,
          );
          if (index < 0) return;

          this.plugin.settings.feeds[index] = refreshedFeed;
          await this.plugin.saveSettings();

          const view = await this.plugin.getActiveDashboardView();
          if (view) {
            view.refresh();
          }
        },
      )
      .catch((error) => {
        console.error(
          `[RSS dashboard] Failed to fetch newly imported feed ${feedUrl}:`,
          error,
        );
      });
  }

  onClose() {
    this.itemTagsDropdownCleanup?.();
    this.itemTagsDropdownCleanup = null;
    this.itemTagsDropdownAnchor = null;
    this.contentEl.empty();
  }
}
