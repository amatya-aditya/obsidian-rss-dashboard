import { Notice, setIcon, setTooltip } from "obsidian";
import { withBindingHint } from "../../../hotkeys/keymap";
import { createIconButton } from "../../../utils/icon-button";
import { addPodcastAudioMenuItem } from "../../../views/podcast-download-menu";
import type { PodcastDownloadService } from "../../../services/podcast-download-service";
import {
  resolveSaveVersion,
  SAVED_ARTICLE_TOOLTIP,
  saveVersionTooltip,
} from "../../../utils/save-version";
import {
  showSaveOptionsMenu,
  type CustomSaveHooks,
  type SaveIntent,
} from "./save-options-menu";
import type {
  ArticleSavingSettings,
  DisplaySettings,
  FeedItem,
  SavedTemplate,
} from "../../../types/types";

export interface ActionDependencies {
  showTagsDropdown(anchor: HTMLElement, article: FeedItem): void;
  isReadOnlyStorage?: boolean;
  onReadOnlyCommandBlocked?: () => void;
}

export type CreateActionButtonArgs = {
  article: FeedItem;
  actionToolbar: HTMLElement;
  mode: "full" | "minimal-read";
  /**
   * The saved template the article's save will use, so the save tooltip can
   * name the version that save writes (#1184).
   */
  savedTemplate?: SavedTemplate;
  /**
   * Present when the dashboard can manage local podcast audio. A podcast row
   * then carries the audio control beside its save control (#1911).
   */
  podcastDownloadService?: PodcastDownloadService;
  settings: {
    articleSaving?: Partial<ArticleSavingSettings>;
    display?: Partial<DisplaySettings>;
  };
  callbacks: {
    onArticleUpdate?: (
      article: FeedItem,
      updates: Partial<FeedItem>,
      shouldRerender?: boolean,
    ) => void;
    onArticleSave?: (article: FeedItem) => Promise<void> | void;
    onArticleCustomSave?: (
      article: FeedItem,
      hooks: CustomSaveHooks,
      intent: SaveIntent,
    ) => Promise<void> | void;
    onOpenSavedArticle?: (article: FeedItem) => Promise<void> | void;
    onOpenInReaderView?: (article: FeedItem) => void;
    onArticleClick?: (article: FeedItem) => void;
    onOpenInBrowser?: (article: FeedItem) => void;
    onMarkPageAsRead?: () => void;
    onMarkAllAsRead?: () => void;
    onMarkAllAsUnread?: () => void;
    onPersistSettings?: () => Promise<void> | void;
  };
  deps: ActionDependencies;
};

export function createReadToggle(
  arg: Pick<CreateActionButtonArgs, "article" | "actionToolbar" | "callbacks">,
): HTMLButtonElement {
  const readToggle = createIconButton({
    parent: arg.actionToolbar,
    cls: `rss-dashboard-read-toggle clickable-icon ${arg.article.read ? "read" : "unread"}`,
    label: withBindingHint(
      arg.article.read ? "Mark as unread" : "Mark as read",
      "toggle-read",
    ),
    icon: arg.article.read ? "check-circle" : "circle",
  });

  const toggleRead = (e: Event) => {
    e.stopPropagation();
    const newReadState = !arg.article.read;
    arg.article.read = newReadState;
    arg.callbacks.onArticleUpdate?.(arg.article, { read: newReadState }, false);
    readToggle.classList.toggle("read", newReadState);
    readToggle.classList.toggle("unread", !newReadState);
    setIcon(readToggle, newReadState ? "check-circle" : "circle");
  };

  readToggle.addEventListener("click", toggleRead);
  return readToggle;
}

export function createSaveButton(
  arg: Pick<
    CreateActionButtonArgs,
    | "article"
    | "actionToolbar"
    | "savedTemplate"
    | "settings"
    | "callbacks"
    | "podcastDownloadService"
    | "deps"
  >,
): HTMLButtonElement {
  const saveButton = createIconButton({
    parent: arg.actionToolbar,
    cls: `rss-dashboard-save-toggle clickable-icon ${arg.article.saved ? "saved" : ""}`,
    label: withBindingHint(
      arg.article.saved
        ? SAVED_ARTICLE_TOOLTIP
        : saveVersionTooltip(
            resolveSaveVersion(
              arg.settings.articleSaving ?? {},
              arg.savedTemplate,
            ),
          ),
      "save-article",
    ),
    icon: "save",
  });
  if (!saveButton.querySelector("svg")) {
    saveButton.textContent = "S";
  }
  if (arg.deps.isReadOnlyStorage && arg.article.mediaType !== "podcast") {
    saveButton.disabled = true;
    saveButton.setAttribute(
      "aria-label",
      "Save to vault unavailable while storage is read-only",
    );
    setTooltip(
      saveButton,
      "Save to vault is unavailable while storage is read-only",
    );
  }

  const setSaving = (saving: boolean) => {
    if (saving) {
      saveButton.classList.add("saving");
      setTooltip(
        saveButton,
        withBindingHint("Saving article...", "save-article"),
      );
    } else {
      saveButton.classList.remove("saving");
    }
  };

  const markSaved = () => {
    arg.article.saved = true;
    saveButton.classList.add("saved");
    setIcon(saveButton, "save");
    if (!saveButton.querySelector("svg")) {
      saveButton.textContent = "S";
    }
    setTooltip(
      saveButton,
      withBindingHint(SAVED_ARTICLE_TOOLTIP, "save-article"),
    );
  };

  const defaultSave = async () => {
    if (!arg.callbacks.onArticleSave) return;
    if (saveButton.classList.contains("saving")) {
      return;
    }

    setSaving(true);

    try {
      await arg.callbacks.onArticleSave(arg.article);
      // A save that wrote nothing (or was blocked) leaves the article unsaved.
      if (arg.article.saved) markSaved();
    } catch (error) {
      console.error("Failed to save article via card button:", error);
      new Notice("Failed to save article.");
    } finally {
      setSaving(false);
    }
  };

  const customSave = async (intent: SaveIntent) => {
    if (!arg.callbacks.onArticleCustomSave) return;
    if (saveButton.classList.contains("saving")) {
      return;
    }
    try {
      // The dialog marks the article saved itself; cancelling changes nothing.
      // A copy is not a save of this article, so the intent travels with it.
      await arg.callbacks.onArticleCustomSave(
        arg.article,
        { onSavingChange: setSaving },
        intent,
      );
    } catch (error) {
      console.error("Failed to save article via save dialog:", error);
      new Notice("Failed to save article.");
      setSaving(false);
    }
  };

  const openSavedNote = () => {
    if (arg.callbacks.onOpenSavedArticle) {
      void arg.callbacks.onOpenSavedArticle(arg.article);
    } else {
      new Notice("Article already saved. Look in your notes.");
    }
  };

  const toggleSave = async (e: UIEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (arg.deps.isReadOnlyStorage && arg.article.mediaType !== "podcast") {
      arg.deps.onReadOnlyCommandBlocked?.();
      return;
    }

    // A saved podcast still opens the menu: the audio action lives there, so
    // jumping straight to the note would strand the download/delete entry.
    if (arg.article.saved && arg.article.mediaType !== "podcast") {
      openSavedNote();
    } else if (arg.callbacks.onArticleCustomSave) {
      if (saveButton.classList.contains("saving")) {
        return;
      }
      showSaveOptionsMenu(e, saveButton, {
        onDefaultSave: () => void defaultSave(),
        onCustomSave: (intent) => void customSave(intent),
        isSaved: Boolean(arg.article.saved),
        openSavedNote,
        extraItems: (menu) => {
          if (arg.article.mediaType !== "podcast") return;
          if (!arg.podcastDownloadService) return;
          addPodcastAudioMenuItem(
            menu,
            arg.podcastDownloadService,
            arg.article,
          );
        },
      });
    } else {
      await defaultSave();
    }
  };

  saveButton.addEventListener("click", (e) => {
    void toggleSave(e);
  });
  return saveButton;
}

export function createStarToggle(
  arg: Pick<
    CreateActionButtonArgs,
    "article" | "actionToolbar" | "callbacks" | "deps"
  >,
): HTMLButtonElement {
  const starToggle = createIconButton({
    parent: arg.actionToolbar,
    cls: `rss-dashboard-star-toggle clickable-icon ${arg.article.starred ? "starred" : "unstarred"}`,
    label: withBindingHint(
      arg.article.starred
        ? "Remove from starred items"
        : "Add to starred items",
      "toggle-star",
    ),
    icon: arg.article.starred ? "star" : "star-off",
  });
  if (arg.deps.isReadOnlyStorage) {
    starToggle.disabled = true;
    starToggle.setAttribute(
      "aria-label",
      "Star changes unavailable while storage is read-only",
    );
    setTooltip(
      starToggle,
      "Star changes are unavailable while storage is read-only",
    );
  }
  // The icon lives in its own span so the list's in-place sync can swap it.
  starToggle.empty();
  const starIcon = starToggle.createSpan({
    cls: "rss-dashboard-star-icon",
  });
  setIcon(starIcon, arg.article.starred ? "star" : "star-off");
  if (!starIcon.querySelector("svg")) {
    starIcon.textContent = arg.article.starred ? "*" : "o";
  }
  const starPreviewIcon = starToggle.createSpan({
    cls: "rss-dashboard-star-preview-icon",
  });
  setIcon(starPreviewIcon, "star");

  const toggleStar = (e: Event) => {
    e.stopPropagation();
    if (arg.deps.isReadOnlyStorage) {
      arg.deps.onReadOnlyCommandBlocked?.();
      return;
    }
    const newStarState = !arg.article.starred;
    arg.article.starred = newStarState;
    arg.callbacks.onArticleUpdate?.(
      arg.article,
      { starred: newStarState },
      false,
    );
    starToggle.classList.toggle("starred", newStarState);
    starToggle.classList.toggle("unstarred", !newStarState);
    const iconEl = starToggle.querySelector(".rss-dashboard-star-icon");
    if (iconEl) {
      setIcon(iconEl as HTMLElement, newStarState ? "star" : "star-off");
      if (!iconEl.querySelector("svg")) {
        iconEl.textContent = newStarState ? "*" : "o";
      }
    }
  };

  starToggle.addEventListener("click", toggleStar);
  return starToggle;
}

export function createTagsToggle(
  arg: Pick<CreateActionButtonArgs, "article" | "actionToolbar" | "deps">,
): HTMLButtonElement {
  const tagsDropdown = arg.actionToolbar.createDiv({
    cls: "rss-dashboard-tags-dropdown",
  });
  const tagsToggle = createIconButton({
    parent: tagsDropdown,
    cls: "rss-dashboard-tags-toggle clickable-icon",
    label: withBindingHint("Manage tags", "toggle-tags"),
    icon: "tag",
    hasPopup: true,
    expanded: false,
  });
  if (arg.deps.isReadOnlyStorage) {
    tagsToggle.disabled = true;
    tagsToggle.setAttribute(
      "aria-label",
      "Tag changes unavailable while storage is read-only",
    );
    setTooltip(
      tagsToggle,
      "Tag changes are unavailable while storage is read-only",
    );
  }
  const handleOpen = (e: Event) => {
    e.stopPropagation();
    if (arg.deps.isReadOnlyStorage) {
      arg.deps.onReadOnlyCommandBlocked?.();
      return;
    }
    arg.deps.showTagsDropdown(tagsToggle, arg.article);
  };
  tagsToggle.addEventListener("click", handleOpen);
  return tagsToggle;
}

export function createActionButtons(arg: CreateActionButtonArgs): void {
  createReadToggle(arg);
  if (arg.mode === "minimal-read") {
    return;
  }
  createSaveButton(arg);
  createStarToggle(arg);
  createTagsToggle(arg);
}
