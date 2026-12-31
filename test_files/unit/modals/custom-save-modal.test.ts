// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type FeedItem,
  type RssDashboardSettings,
} from "../../../src/types/types";
import { App, TFile } from "obsidian";
import { ArticleSaver } from "../../../src/services/article-saver";
import {
  CustomSaveModal,
  type CustomSaveModalContext,
} from "../../../src/modals/custom-save-modal";
import { ConfirmTemplateReplacementModal } from "../../../src/settings/modals/settings-modals";
import { ONE_SAVE_OVERRIDE_TEMPLATE_ID } from "../../../src/utils/saved-template-utils";
import { lucideIconId } from "../test-icon-helpers";

vi.mock("../../../src/components/folder-suggest", () => ({
  VaultFolderSuggest: class {
    constructor() {}
  },
}));

function createItem(): FeedItem {
  return {
    title: "Fixture article",
    link: "https://example.com/article",
    description: "Fixture article body",
    pubDate: "2026-08-07",
    guid: "fixture-article",
    feedTitle: "Example feed",
    feedUrl: "https://example.com/feed.xml",
    coverImage: "",
  };
}

function createHarness(options?: {
  saveResult?: { path: string } | null;
  displayTitle?: string;
  savedTemplates?: RssDashboardSettings["articleSaving"]["savedTemplates"];
  feedTemplate?: string;
  globalDefaultTemplateId?: string;
}): {
  item: FeedItem;
  feed: Feed;
  settings: RssDashboardSettings;
  saveArticle: ReturnType<typeof vi.fn>;
  getFilenamePreview: ReturnType<typeof vi.fn>;
  onArticleSave: ReturnType<typeof vi.fn>;
  updateSavedLabel: ReturnType<typeof vi.fn>;
  saveSettings: ReturnType<typeof vi.fn>;
  onClose: ReturnType<typeof vi.fn>;
  setSaveAction: (action: CustomSaveModalContext["saveArticle"]) => void;
  open: () => void;
} {
  const item = createItem();
  const feed: Feed = {
    title: "Example feed",
    url: item.feedUrl,
    folder: "Feeds",
    items: [item],
    lastUpdated: 0,
    ...(options?.feedTemplate ? { customTemplate: options.feedTemplate } : {}),
  };
  const settings: RssDashboardSettings = {
    ...DEFAULT_SETTINGS,
    feeds: [feed],
    articleSaving: {
      ...DEFAULT_SETTINGS.articleSaving,
      defaultFolder: "Reading/Queue",
      defaultTemplate: "Default: {{title}}",
      savedTemplates: options?.savedTemplates ?? [],
      globalDefaultTemplateId: options?.globalDefaultTemplateId,
    },
  };
  const saveArticle = vi
    .fn()
    .mockResolvedValue(
      options?.saveResult === undefined
        ? { path: "Saved/Fixture article.md" }
        : options.saveResult,
    );
  const getFilenamePreview = vi.fn(
    (item: FeedItem, _folder: string, pattern?: string) =>
      `${pattern || item.title}.md`,
  );
  const onArticleSave = vi.fn();
  const updateSavedLabel = vi.fn();
  const saveSettings = vi.fn(async () => {});
  const onClose = vi.fn();
  const context: CustomSaveModalContext = {
    getSettings: () => settings,
    getArticleSaver: () => ({ saveArticle, getFilenamePreview }) as never,
    displayTitle: options?.displayTitle,
    getSavedTemplateForArticle: () =>
      settings.articleSaving.savedTemplates.find(
        (template) => template.id === feed.customTemplate,
      ) ||
      settings.articleSaving.savedTemplates.find(
        (template) =>
          template.id === settings.articleSaving.globalDefaultTemplateId,
      ),
    saveSettings,
    saveArticle: (article, request) => {
      const saveItem = options?.displayTitle
        ? { ...article, title: options.displayTitle }
        : article;
      return request.savedTemplate
        ? saveArticle(
            saveItem,
            request.folder,
            request.template,
            "Reader body",
            request.savedTemplate,
          )
        : saveArticle(
            saveItem,
            request.folder,
            request.template,
            "Reader body",
          );
    },
    onArticleSave,
    updateSavedLabel,
    onClose,
  };
  return {
    item,
    feed,
    settings,
    saveArticle,
    getFilenamePreview,
    onArticleSave,
    updateSavedLabel,
    saveSettings,
    onClose,
    setSaveAction: (action) => {
      context.saveArticle = action;
    },
    open: () => new CustomSaveModal(new App(), item, context).open(),
  };
}

function modal(): HTMLElement {
  const element = activeDocument.querySelector<HTMLElement>(
    ".rss-dashboard-custom-save-modal",
  );
  if (!element) throw new Error("Custom save modal was not rendered");
  return element;
}

afterEach(() => {
  activeDocument.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("Save version in the custom save dialog (#1185)", () => {
  function versionLine(): string | undefined {
    return (
      modal().querySelector<HTMLElement>("#rss-dashboard-save-version")
        ?.textContent ?? undefined
    );
  }

  it("names the version the Default save version setting writes", () => {
    const harness = createHarness();
    harness.settings.articleSaving.saveVersion = "rss";
    harness.open();
    expect(versionLine()).toBe("Version this save writes: RSS content");
  });

  it("names the version a selected template overrides it with", () => {
    const harness = createHarness({
      savedTemplates: [
        {
          id: "releases",
          name: "Releases",
          template: "Body",
          saveVersion: "fetched",
        },
      ],
      globalDefaultTemplateId: "releases",
    });
    harness.settings.articleSaving.saveVersion = "rss";
    harness.open();
    expect(versionLine()).toBe("Version this save writes: Fetched content");
  });

  it("falls back to the setting when the selected template sets no version", () => {
    const harness = createHarness({
      savedTemplates: [{ id: "plain", name: "Plain", template: "Body" }],
      globalDefaultTemplateId: "plain",
    });
    harness.settings.articleSaving.saveVersion = "fetched";
    harness.open();
    expect(versionLine()).toBe("Version this save writes: Fetched content");
  });

  it("keeps the template's version in the template a one-save filename override produces (#1185)", async () => {
    const harness = createHarness({
      savedTemplates: [
        {
          id: "releases",
          name: "Releases",
          template: "Body {{content}}",
          saveVersion: "fetched",
        },
      ],
      globalDefaultTemplateId: "releases",
    });
    harness.open();
    const patternInput = modal().querySelector<HTMLInputElement>(
      "#rss-dashboard-filename-pattern",
    );
    if (!patternInput) throw new Error("Filename override was not rendered");
    patternInput.value = "{{title}}-copy";
    patternInput.dispatchEvent(new Event("input", { bubbles: true }));

    modal()
      .querySelector<HTMLButtonElement>(
        ".rss-dashboard-custom-save-confirm-button",
      )
      ?.click();
    await vi.waitFor(() => expect(harness.saveArticle).toHaveBeenCalledOnce());

    expect(harness.saveArticle.mock.calls[0]?.[4]).toMatchObject({
      id: "releases",
      saveVersion: "fetched",
      filenamePattern: "{{title}}-copy",
    });
  });

  it("gives the dialog's synthetic override no version, so the setting decides (#1185)", async () => {
    const harness = createHarness();
    harness.settings.articleSaving.saveVersion = "rss";
    harness.open();
    const patternInput = modal().querySelector<HTMLInputElement>(
      "#rss-dashboard-filename-pattern",
    );
    if (!patternInput) throw new Error("Filename override was not rendered");
    patternInput.value = "{{title}}-copy";
    patternInput.dispatchEvent(new Event("input", { bubbles: true }));

    modal()
      .querySelector<HTMLButtonElement>(
        ".rss-dashboard-custom-save-confirm-button",
      )
      ?.click();
    await vi.waitFor(() => expect(harness.saveArticle).toHaveBeenCalledOnce());

    const savedTemplate = harness.saveArticle.mock.calls[0]?.[4] as {
      id: string;
      saveVersion?: string;
    };
    expect(savedTemplate.id).toBe(ONE_SAVE_OVERRIDE_TEMPLATE_ID);
    expect(savedTemplate.saveVersion).toBeUndefined();
  });

  it("follows the template picked in the dialog", () => {
    const harness = createHarness({
      savedTemplates: [
        { id: "plain", name: "Plain", template: "Plain body" },
        {
          id: "releases",
          name: "Releases",
          template: "Release body",
          saveVersion: "rss",
        },
      ],
    });
    harness.settings.articleSaving.saveVersion = "fetched";
    harness.open();
    expect(versionLine()).toBe("Version this save writes: Fetched content");

    const select = modal().querySelector<HTMLSelectElement>(
      "#rss-dashboard-saved-template",
    );
    if (!select) throw new Error("Template selector was not rendered");
    select.value = "releases";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    expect(versionLine()).toBe("Version this save writes: RSS content");
  });
});

describe("CustomSaveModal", () => {
  it("shows the default-template guidance above the buttons only for that template", () => {
    const harness = createHarness();
    harness.settings.articleSaving.defaultTemplate =
      DEFAULT_SETTINGS.articleSaving.defaultTemplate;
    harness.open();

    const root = modal();
    const hint = root.querySelector<HTMLElement>(
      ".rss-dashboard-custom-save-template-hint",
    );
    const template = root.querySelector<HTMLTextAreaElement>("textarea");

    expect(hint?.textContent).toBe("The prefilled template is ready to use.");
    expect(
      hint?.nextElementSibling?.classList.contains(
        "rss-dashboard-modal-buttons",
      ),
    ).toBe(true);

    if (!hint || !template)
      throw new Error("Template guidance was not rendered");
    template.value = "Custom: {{title}}";
    template.dispatchEvent(new Event("input"));
    expect(hint.hidden).toBe(true);

    template.value = DEFAULT_SETTINGS.articleSaving.defaultTemplate;
    template.dispatchEvent(new Event("input"));
    expect(hint.hidden).toBe(false);
  });

  it("renders the established fields, defaults, and saved template choices", () => {
    const harness = createHarness({
      savedTemplates: [
        { id: "one", name: "First", template: "First: {{content}}" },
        { id: "two", name: "Second", template: "Second: {{content}}" },
      ],
    });
    harness.open();
    const root = modal();

    expect(root.querySelector(".setting-item-name")?.textContent).toBe(
      "Save article",
    );
    expect(
      Array.from(root.querySelectorAll("label"), (label) => label.textContent),
    ).toEqual([
      "Save to folder:",
      "Saved template:",
      "Use template:",
      "Filename pattern override (optional):",
    ]);
    expect(root.querySelector<HTMLInputElement>("input")?.value).toBe(
      "Reading/Queue",
    );
    const folderInput = root.querySelector<HTMLInputElement>("input");
    const templateInput = root.querySelector<HTMLTextAreaElement>("textarea");
    expect(folderInput?.id).toBe("rss-dashboard-save-folder");
    expect(
      root.querySelector<HTMLLabelElement>(
        'label[for="rss-dashboard-save-folder"]',
      )?.textContent,
    ).toBe("Save to folder:");
    expect(templateInput?.id).toBe("rss-dashboard-save-template");
    expect(
      root.querySelector<HTMLLabelElement>(
        'label[for="rss-dashboard-save-template"]',
      )?.textContent,
    ).toBe("Use template:");
    expect(
      Array.from(root.querySelectorAll("select option"), (option) => [
        option.textContent,
        (option as HTMLOptionElement).value,
      ]),
    ).toEqual([
      ["Current template", ""],
      ["First", "one"],
      ["Second", "two"],
    ]);
    expect(root.querySelector("textarea")?.value).toBe("Default: {{title}}");
    expect(
      root.querySelector<HTMLElement>(
        ".rss-dashboard-custom-save-template-hint",
      )?.hidden,
    ).toBe(true);
    const actionButtons = Array.from(
      root.querySelectorAll<HTMLButtonElement>(
        ".rss-dashboard-modal-buttons button",
      ),
    );
    expect(actionButtons.map((button) => button.textContent)).toEqual([
      "Cancel",
      "Save",
      "Save as new template",
    ]);
    expect(actionButtons.map((button) => button.type)).toEqual([
      "button",
      "button",
      "button",
    ]);
    expect(actionButtons.map((button) => button.tabIndex)).toEqual([0, 0, 0]);
    expect(
      root.querySelector<HTMLSelectElement>("#rss-dashboard-saved-template")
        ?.tabIndex,
    ).toBe(0);
    expect(
      root
        .querySelector<HTMLElement>(
          ".rss-dashboard-folder-input-container > button.search-input-clear-button",
        )
        ?.getAttribute("aria-label"),
    ).toBe("Clear save folder");
    expect(
      actionButtons.map((button) => {
        const icon = button.querySelector<HTMLElement>(
          ".rss-dashboard-custom-save-button-icon",
        );
        return [lucideIconId(icon), icon?.getAttribute("aria-hidden")];
      }),
    ).toEqual([
      ["x", "true"],
      ["save", "true"],
      ["file-plus", "true"],
    ]);
  });

  it("previews the selected pattern and supports a one-save override that clearing returns to the template pattern", async () => {
    const harness = createHarness({
      globalDefaultTemplateId: "one",
      savedTemplates: [
        {
          id: "one",
          name: "One",
          template: "First: {{content}}",
          filenamePattern: "{{source}}-{{title}}",
        },
        {
          id: "two",
          name: "Two",
          template: "Second: {{content}}",
          filenamePattern: "{{dateShort}}-{{title}}",
        },
      ],
    });
    harness.open();
    const root = modal();
    const patternInput = root.querySelector<HTMLInputElement>(
      "#rss-dashboard-filename-pattern",
    );
    const select = root.querySelector<HTMLSelectElement>(
      "#rss-dashboard-saved-template",
    );
    const preview = root.querySelector<HTMLElement>(
      ".rss-dashboard-filename-preview",
    );
    if (!patternInput || !select)
      throw new Error("Filename override controls were not rendered");
    if (!preview?.id) throw new Error("Filename preview was not rendered");

    expect(preview.hasAttribute("aria-live")).toBe(false);
    expect(
      patternInput.getAttribute("aria-describedby")?.split(/\s+/),
    ).toContain(preview.id);

    expect(preview.textContent).toContain("{{source}}-{{title}}.md");
    const initialPreview = preview.textContent;

    patternInput.value = "{{title}}-manual";
    patternInput.dispatchEvent(new Event("input", { bubbles: true }));
    expect(preview.textContent).not.toBe(initialPreview);
    select.value = "two";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    expect(patternInput.value).toBe("{{title}}-manual");

    patternInput.value = "";
    patternInput.dispatchEvent(new Event("input", { bubbles: true }));
    expect(preview.textContent).toContain("{{dateShort}}-{{title}}.md");
    expect(root.querySelector("[class*=template-filename-pattern]")).toBeNull();
    expect(root.textContent).not.toContain("Use template pattern");
    root
      .querySelector<HTMLButtonElement>(
        ".rss-dashboard-custom-save-confirm-button",
      )
      ?.click();
    await vi.waitFor(() => expect(harness.saveArticle).toHaveBeenCalledOnce());
    expect(harness.saveArticle).toHaveBeenCalledWith(
      expect.anything(),
      "Reading/Queue",
      "Second: {{content}}",
      "Reader body",
      {
        id: "two",
        name: "Two",
        template: "Second: {{content}}",
        filenamePattern: "{{dateShort}}-{{title}}",
      },
    );
  });

  it("uses a typed override only for the current save", async () => {
    const originalPattern = "{{source}}-{{title}}";
    const harness = createHarness({
      feedTemplate: "one",
      savedTemplates: [
        {
          id: "one",
          name: "One",
          template: "Saved {{title}}",
          filenamePattern: originalPattern,
        },
      ],
    });
    harness.open();
    const root = modal();
    const patternInput = root.querySelector<HTMLInputElement>(
      "#rss-dashboard-filename-pattern",
    );
    if (!patternInput) throw new Error("Filename override was not rendered");
    patternInput.value = "  {{dateShort}} - {{title}}  ";
    patternInput.dispatchEvent(new Event("input", { bubbles: true }));
    root
      .querySelector<HTMLButtonElement>(
        ".rss-dashboard-custom-save-confirm-button",
      )
      ?.click();
    await vi.waitFor(() => expect(harness.saveArticle).toHaveBeenCalledOnce());
    expect(harness.saveArticle).toHaveBeenCalledWith(
      expect.anything(),
      "Reading/Queue",
      "Saved {{title}}",
      "Reader body",
      {
        id: "one",
        name: "One",
        template: "Saved {{title}}",
        filenamePattern: "{{dateShort}} - {{title}}",
      },
    );
    expect(
      harness.settings.articleSaving.savedTemplates[0]?.filenamePattern,
    ).toBe(originalPattern);
  });

  it("selects a feed assignment before the global default, and the global default otherwise", () => {
    const templates = [
      { id: "feed", name: "Feed", template: "Feed body" },
      { id: "global", name: "Global", template: "Global body" },
    ];
    const feedHarness = createHarness({
      savedTemplates: templates,
      feedTemplate: "feed",
      globalDefaultTemplateId: "global",
    });
    feedHarness.open();
    expect(
      modal().querySelector<HTMLSelectElement>("#rss-dashboard-saved-template")
        ?.value,
    ).toBe("feed");
    expect(modal().querySelector<HTMLTextAreaElement>("textarea")?.value).toBe(
      "Feed body",
    );
    activeDocument.body.replaceChildren();

    const globalHarness = createHarness({
      savedTemplates: templates,
      globalDefaultTemplateId: "global",
    });
    globalHarness.open();
    expect(
      modal().querySelector<HTMLSelectElement>("#rss-dashboard-saved-template")
        ?.value,
    ).toBe("global");
    expect(modal().querySelector<HTMLTextAreaElement>("textarea")?.value).toBe(
      "Global body",
    );
  });

  it("keeps an intentionally empty global-template body empty in the editor", () => {
    const harness = createHarness({
      savedTemplates: [{ id: "empty", name: "Empty", template: "" }],
      globalDefaultTemplateId: "empty",
    });

    harness.open();

    expect(
      modal().querySelector<HTMLSelectElement>("#rss-dashboard-saved-template")
        ?.value,
    ).toBe("empty");
    expect(modal().querySelector<HTMLTextAreaElement>("textarea")?.value).toBe(
      "",
    );
  });

  it("keeps the previous feed assignment when replacement is declined but saves with the selected template", async () => {
    const harness = createHarness({
      feedTemplate: "one",
      savedTemplates: [
        { id: "one", name: "Current", template: "Current body" },
        { id: "two", name: "Selected", template: "Selected body" },
      ],
    });
    vi.spyOn(
      ConfirmTemplateReplacementModal.prototype,
      "open",
    ).mockImplementation(() => {});
    vi.spyOn(
      ConfirmTemplateReplacementModal.prototype,
      "waitForClose",
    ).mockResolvedValue(false);
    harness.open();
    const root = modal();
    const select = root.querySelector<HTMLSelectElement>(
      "#rss-dashboard-saved-template",
    );
    if (!select) throw new Error("Template selector was not rendered");
    select.value = "two";
    select.dispatchEvent(new Event("change"));
    await Promise.resolve();

    root
      .querySelector<HTMLButtonElement>(
        ".rss-dashboard-custom-save-confirm-button",
      )
      ?.click();
    await vi.waitFor(() => expect(harness.saveArticle).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(harness.item.saved).toBe(true));

    expect(harness.saveArticle).toHaveBeenCalledWith(
      expect.anything(),
      "Reading/Queue",
      "Selected body",
      "Reader body",
      { id: "two", name: "Selected", template: "Selected body" },
    );
    expect(harness.feed.customTemplate).toBe("one");
  });

  it("clears the folder field with its native clear button and closes when cancelled", () => {
    createHarness().open();
    const root = modal();
    const folder = root.querySelector<HTMLInputElement>("input");
    const clear = root.querySelector<HTMLButtonElement>(
      ".rss-dashboard-folder-input-container > button.search-input-clear-button",
    );
    if (!folder || !clear) throw new Error("Folder controls were not rendered");
    // A native button: the browser supplies Enter and Space activation.
    expect(clear.type).toBe("button");
    expect(clear.hasAttribute("role")).toBe(false);
    expect(clear.hasAttribute("tabindex")).toBe(false);
    clear.click();
    expect(folder.value).toBe("");
    expect(activeDocument.activeElement).toBe(folder);
    root
      .querySelector<HTMLButtonElement>(
        ".rss-dashboard-custom-save-cancel-button",
      )
      ?.click();
    expect(
      activeDocument.querySelector(".rss-dashboard-custom-save-modal"),
    ).toBeNull();
  });

  it("saves with trimmed fields and updates article state only after a successful save", async () => {
    const harness = createHarness({ displayTitle: "Display title" });
    harness.open();
    const root = modal();
    const folder = root.querySelector<HTMLInputElement>("input");
    const template = root.querySelector<HTMLTextAreaElement>("textarea");
    if (!folder || !template) throw new Error("Save fields were not rendered");
    folder.value = "  Articles  ";
    template.value = "  Custom {{title}}  ";
    root
      .querySelector<HTMLButtonElement>(
        ".rss-dashboard-custom-save-confirm-button",
      )
      ?.click();
    await vi.waitFor(() => expect(harness.saveArticle).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(harness.item.saved).toBe(true));

    expect(harness.saveArticle).toHaveBeenCalledWith(
      expect.objectContaining({
        guid: "fixture-article",
        title: "Display title",
      }),
      "Articles",
      "Custom {{title}}",
      "Reader body",
    );
    expect(harness.item.saved).toBe(true);
    expect(harness.item.savedFilePath).toBe("Saved/Fixture article.md");
    expect(harness.onArticleSave).toHaveBeenCalledWith(harness.item);
    expect(harness.updateSavedLabel).toHaveBeenCalledWith(true);
    expect(harness.feed.customTemplate).toBeUndefined();
    await vi.waitFor(() =>
      expect(
        activeDocument.querySelector(".rss-dashboard-custom-save-modal"),
      ).toBeNull(),
    );
  });

  it("stays open without marking the article saved when the saver returns no file", async () => {
    const harness = createHarness({ saveResult: null });
    harness.open();
    const confirm = modal().querySelector<HTMLButtonElement>(
      ".rss-dashboard-custom-save-confirm-button",
    );
    confirm?.click();
    await vi.waitFor(() => expect(harness.saveArticle).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(confirm?.disabled).toBe(false));
    expect(harness.item.saved).toBeUndefined();
    expect(harness.onArticleSave).not.toHaveBeenCalled();
    expect(harness.updateSavedLabel).not.toHaveBeenCalled();
    expect(
      activeDocument.querySelector(".rss-dashboard-custom-save-modal"),
    ).not.toBeNull();
  });

  it("stays open and shows a notice when the caller's save action throws", async () => {
    const harness = createHarness();
    harness.saveArticle.mockRejectedValue(new Error("boom"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    harness.open();
    const confirm = modal().querySelector<HTMLButtonElement>(
      ".rss-dashboard-custom-save-confirm-button",
    );
    confirm?.click();
    await vi.waitFor(() => expect(harness.saveArticle).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(confirm?.disabled).toBe(false));
    expect(harness.item.saved).toBeUndefined();
    expect(harness.onArticleSave).not.toHaveBeenCalled();
    expect(
      activeDocument.querySelector(".rss-dashboard-custom-save-modal"),
    ).not.toBeNull();
  });

  it("still finishes the save and closes when storing the settings fails afterwards", async () => {
    const harness = createHarness();
    harness.saveSettings.mockRejectedValue(new Error("disk full"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    harness.open();
    modal()
      .querySelector<HTMLButtonElement>(
        ".rss-dashboard-custom-save-confirm-button",
      )
      ?.click();
    await vi.waitFor(() =>
      expect(harness.onArticleSave).toHaveBeenCalledOnce(),
    );
    expect(harness.item.saved).toBe(true);
    expect(harness.item.savedFilePath).toBe("Saved/Fixture article.md");
    expect(
      activeDocument.querySelector(".rss-dashboard-custom-save-modal"),
    ).toBeNull();
    expect(harness.onClose).toHaveBeenCalledOnce();
  });

  it("tells the caller once when the dialog is cancelled", () => {
    const harness = createHarness();
    harness.open();
    modal()
      .querySelector<HTMLButtonElement>(
        ".rss-dashboard-custom-save-cancel-button",
      )
      ?.click();
    expect(harness.onClose).toHaveBeenCalledOnce();
  });

  it("hands the chosen folder, template, and saved template to the caller's save action", async () => {
    const harness = createHarness({
      savedTemplates: [
        {
          id: "one",
          name: "First",
          template: "First: {{content}}",
          defaultFolder: "Notes/First",
        },
      ],
      feedTemplate: "one",
    });
    const requests: unknown[] = [];
    harness.setSaveAction(async (_item, request) => {
      requests.push(request);
      return { path: "Elsewhere/Fixture article.md" };
    });
    harness.open();
    modal()
      .querySelector<HTMLButtonElement>(
        ".rss-dashboard-custom-save-confirm-button",
      )
      ?.click();
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]).toEqual({
      folder: "Notes/First",
      template: "First: {{content}}",
      savedTemplate: {
        id: "one",
        name: "First",
        template: "First: {{content}}",
        defaultFolder: "Notes/First",
      },
    });
    expect(harness.saveArticle).not.toHaveBeenCalled();
    await vi.waitFor(() =>
      expect(harness.onArticleSave).toHaveBeenCalledWith(harness.item),
    );
    expect(harness.item.savedFilePath).toBe("Elsewhere/Fixture article.md");
  });

  it("opens inside an Obsidian modal container", () => {
    createHarness().open();

    expect(modal().closest(".modal-container")).not.toBeNull();
  });

  it("keeps the dialog open until the save has finished, and does not save on Cancel", async () => {
    const harness = createHarness();
    let finishSave: (file: { path: string }) => void = () => {};
    harness.saveArticle.mockReturnValue(
      new Promise((resolve) => {
        finishSave = resolve;
      }),
    );
    harness.open();
    modal()
      .querySelector<HTMLButtonElement>(
        ".rss-dashboard-custom-save-confirm-button",
      )
      ?.click();
    await vi.waitFor(() => expect(harness.saveArticle).toHaveBeenCalledOnce());
    expect(
      activeDocument.querySelector(".rss-dashboard-custom-save-modal"),
    ).not.toBeNull();

    finishSave({ path: "Saved/Fixture article.md" });
    await vi.waitFor(() =>
      expect(
        activeDocument.querySelector(".rss-dashboard-custom-save-modal"),
      ).toBeNull(),
    );
    expect(harness.saveArticle).toHaveBeenCalledOnce();

    const second = createHarness();
    second.open();
    modal()
      .querySelector<HTMLButtonElement>(
        ".rss-dashboard-custom-save-cancel-button",
      )
      ?.click();
    expect(second.saveArticle).not.toHaveBeenCalled();
  });
  describe("going back to the default template", () => {
    const saved = [
      {
        id: "t1",
        name: "Custom one",
        template: "Custom: {{title}}",
        defaultFolder: "",
      },
    ];

    function choose(root: HTMLElement, value: string): void {
      const select = root.querySelector<HTMLSelectElement>(
        "#rss-dashboard-saved-template",
      );
      if (!select) throw new Error("Template select was not rendered");
      select.value = value;
      select.dispatchEvent(new Event("change"));
    }

    it("puts the default template back in the editor when 'Current template' is chosen", () => {
      const harness = createHarness({ savedTemplates: saved });
      harness.open();
      const root = modal();
      const editor = root.querySelector<HTMLTextAreaElement>("textarea");

      choose(root, "t1");
      expect(editor?.value).toBe("Custom: {{title}}");

      choose(root, "");
      expect(editor?.value).toBe("Default: {{title}}");
    });

    it("unassigns the feed's saved template when saved with 'Current template' chosen", async () => {
      const harness = createHarness({
        savedTemplates: saved,
        feedTemplate: "t1",
      });
      harness.open();
      const root = modal();
      const select = root.querySelector<HTMLSelectElement>(
        "#rss-dashboard-saved-template",
      );
      expect(select?.value).toBe("t1");

      choose(root, "");
      root
        .querySelector<HTMLButtonElement>(
          ".rss-dashboard-custom-save-confirm-button",
        )
        ?.click();
      await vi.waitFor(() =>
        expect(harness.saveArticle).toHaveBeenCalledOnce(),
      );

      expect(harness.saveArticle).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        "Default: {{title}}",
        "Reader body",
      );
      expect(harness.feed.customTemplate).toBeUndefined();
    });

    it("keeps the feed's saved template when it stays chosen", async () => {
      const harness = createHarness({
        savedTemplates: saved,
        feedTemplate: "t1",
      });
      harness.open();
      modal()
        .querySelector<HTMLButtonElement>(
          ".rss-dashboard-custom-save-confirm-button",
        )
        ?.click();
      await vi.waitFor(() =>
        expect(harness.saveArticle).toHaveBeenCalledOnce(),
      );

      expect(harness.feed.customTemplate).toBe("t1");
    });
  });
});

describe("saving a copy from the custom template dialog", () => {
  it("previews and creates a separate note without repointing or rewriting the original", async () => {
    const app = App.createMock();
    await app.vault.createFolder("Original");
    await app.vault.createFolder("Copies");
    const original = await app.vault.create(
      "Original/Fixture article.md",
      "My notes",
    );
    const collision = await app.vault.create(
      "Copies/Fixture article.md",
      "Keep me",
    );
    const item = {
      ...createItem(),
      mediaType: "podcast" as const,
      saved: true,
      savedFilePath: original.path,
    };
    const settings = structuredClone(DEFAULT_SETTINGS);
    settings.articleSaving.defaultFolder = "Copies";
    settings.articleSaving.saveVersion = "rss";
    const saver = new ArticleSaver(app, settings.articleSaving);
    const onArticleSave = vi.fn();
    const saveSettings = vi.fn(async () => {});
    new CustomSaveModal(app, item, {
      mode: "copy",
      getSettings: () => settings,
      getArticleSaver: () => saver,
      displayTitle: undefined,
      getSavedTemplateForArticle: () => undefined,
      saveSettings,
      saveArticle: (article, request) =>
        saver.saveArticleWithContentPolicy(
          article,
          request.folder,
          request.template,
          request.savedTemplate,
        ),
      onArticleSave,
    }).open();

    const dialog = modal();
    const input = dialog.querySelector<HTMLTextAreaElement>(
      "#rss-dashboard-save-template",
    )!;
    input.value = "Custom copy: {{title}}";
    expect(
      dialog.querySelector("#rss-dashboard-filename-preview")?.textContent,
    ).toContain("Copies/Fixture article 2.md");
    expect(
      dialog.querySelector(".rss-dashboard-custom-save-template-button"),
    ).toBeNull();
    dialog
      .querySelector<HTMLButtonElement>(
        ".rss-dashboard-custom-save-confirm-button",
      )!
      .click();

    await vi.waitFor(() => {
      expect(
        app.vault.getAbstractFileByPath("Copies/Fixture article 2.md"),
      ).not.toBeNull();
      expect(
        document.body.querySelector(".rss-dashboard-custom-save-modal"),
      ).toBeNull();
    });
    const copy = app.vault.getAbstractFileByPath("Copies/Fixture article 2.md");
    if (!(copy instanceof TFile)) throw new Error("Expected the new copy");
    expect(await app.vault.read(copy)).toContain(
      "Custom copy: Fixture article",
    );
    expect(await app.vault.read(original)).toBe("My notes");
    expect(await app.vault.read(collision)).toBe("Keep me");
    expect(item.savedFilePath).toBe(original.path);
    expect(onArticleSave).not.toHaveBeenCalled();
    expect(saveSettings).not.toHaveBeenCalled();
  });
});
