import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as obsidian from "obsidian";
import { DEFAULT_SETTINGS, type SavedTemplate } from "../../../src/types/types";
import { SAVE_VERSION_OPTIONS } from "../../../src/utils/save-version";
import { renderArticleSavingSettingsTab } from "../../../src/settings/tabs/article-saving-settings-tab";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

// The confirmation and editor dialogs are separate UI. They record what the
// tab asks them and answer from here.
const modals = vi.hoisted(() => ({
  confirmResult: true,
  confirmOptions: [] as Array<{
    title: string;
    message: string;
    confirmLabel: string;
  }>,
  editorResult: null as null | Record<string, unknown>,
}));

vi.mock("../../../src/settings/modals/settings-modals", () => ({
  ConfirmActionModal: class {
    constructor(
      _app: unknown,
      options: { title: string; message: string; confirmLabel: string },
    ) {
      modals.confirmOptions.push(options);
    }
    open(): void {}
    waitForClose(): Promise<boolean> {
      return Promise.resolve(modals.confirmResult);
    }
  },
  SavedTemplateEditorModal: class {
    open(): void {}
    waitForClose(): Promise<Record<string, unknown> | null> {
      return Promise.resolve(modals.editorResult);
    }
  },
}));

const flush = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 0));

const TIMEOUT = DEFAULT_SETTINGS.articleSaving.fetchTimeout;

/** Everything the tab shows, per language, written out by hand. */
const COPY = {
  en: {
    names: [
      "Save path",
      "Add saved tag",
      "Default save version",
      "Fetch timeout",
      "Default template",
      "Default article template",
      "Saved templates",
    ],
    descriptions: [
      "Default folder to save articles. Leave it blank to save to the vault root.",
      "Automatically add the saved tag to saved articles",
      "Choose what {{content}} saves. RSS content is the feed item's content, falling back to the feed description, then the summary. Fetched content is the article page; if fetching fails, the RSS content is saved and marked as a fallback. {{content}} controls placement in the template; {{summary}} keeps its existing output.",
      "Timeout in seconds for fetching full article content (prevents hanging)",
      "Global default",
    ],
    builtInHint:
      "The built-in template. It is used when neither the feed nor the global default saved template sets one.",
    customHint:
      "Your custom template. It is used when neither the feed nor the global default saved template sets one. Frontmatter properties can start at the beginning of each line.",
    options: ["RSS content", "Fetched content"],
    seconds: `${TIMEOUT} seconds`,
    clearPath: "Clear folder",
    note: "Article saves use a feed-assigned template first, then the global default saved template, then the standalone fallback below. The saved tag remains a global option; a saved template can set its own save version.",
    buttons: ["Use as default", "Save as template", "Reset", "Clear", "Edit"],
    summary: "Template variables",
    statusNamed: "Default saves use: News",
    statusBox: "Default saves use: the template above",
    noTemplates:
      "No saved templates yet. Save the current template using the button above.",
    deleteTooltip: "Delete this template",
    reset: {
      confirm: {
        title: "Reset template?",
        message:
          "This replaces the default article template with the built-in template. Saved templates are not changed.",
        confirmLabel: "Reset",
      },
      notice: "Template reset to default",
    },
    clear: {
      confirm: {
        title: "Clear template?",
        message:
          "This replaces the default article template with a minimal {{content}} template. Saved templates are not changed.",
        confirmLabel: "Clear",
      },
      notice: "Template cleared",
    },
    remove: {
      confirm: {
        title: "Delete this template?",
        message:
          '"News" will be removed. Feeds using it fall back to the global default.',
        confirmLabel: "Delete",
      },
      notice: 'Template "News" deleted',
    },
    saved: 'Template "Fresh" saved',
    updated: 'Template "News" updated',
  },
  ru: {
    names: [
      "Путь сохранения",
      "Добавлять тег сохранения",
      "Версия сохранения по умолчанию",
      "Тайм-аут загрузки",
      "Шаблон по умолчанию",
      "Шаблон статьи по умолчанию",
      "Сохранённые шаблоны",
    ],
    descriptions: [
      "Папка по умолчанию для сохранения статей. Оставьте поле пустым, чтобы сохранять в корень хранилища.",
      "Автоматически добавлять тег сохранения к сохранённым статьям",
      "Выберите, что сохраняет {{content}}. «RSS-контент» — это контент элемента ленты; если его нет, используется описание ленты, затем краткое содержание. «Загруженное» — это страница статьи; если загрузка не удалась, сохраняется RSS-контент с пометкой о запасном варианте. {{content}} определяет место в шаблоне; {{summary}} выводится как и раньше.",
      "Тайм-аут в секундах для загрузки полного текста статьи (предотвращает зависание)",
      "Глобальный по умолчанию",
    ],
    builtInHint:
      "Встроенный шаблон. Он используется, если шаблон не задан ни для ленты, ни глобальным сохранённым шаблоном по умолчанию.",
    customHint:
      "Ваш собственный шаблон. Он используется, если шаблон не задан ни для ленты, ни глобальным сохранённым шаблоном по умолчанию. Свойства frontmatter могут начинаться с начала каждой строки.",
    options: ["RSS-контент", "Загруженное"],
    seconds: `${TIMEOUT} с`,
    clearPath: "Очистить путь",
    note: "При сохранении статьи сначала используется шаблон, назначенный ленте, затем глобальный сохранённый шаблон по умолчанию, затем отдельный запасной шаблон ниже. Тег сохранения остаётся глобальной настройкой; у сохранённого шаблона может быть своя версия сохранения.",
    buttons: [
      "Использовать по умолчанию",
      "Сохранить как шаблон",
      "Сбросить",
      "Очистить",
      "Изменить",
    ],
    summary: "Переменные шаблона",
    statusNamed: "По умолчанию сохранение использует: News",
    statusBox: "По умолчанию сохранение использует шаблон выше",
    noTemplates:
      "Сохранённых шаблонов пока нет. Сохраните текущий шаблон кнопкой выше.",
    deleteTooltip: "Удалить этот шаблон",
    reset: {
      confirm: {
        title: "Сбросить шаблон?",
        message:
          "Шаблон статьи по умолчанию будет заменён встроенным шаблоном. Сохранённые шаблоны не изменятся.",
        confirmLabel: "Сбросить",
      },
      notice: "Шаблон сброшен до значения по умолчанию",
    },
    clear: {
      confirm: {
        title: "Очистить шаблон?",
        message:
          "Шаблон статьи по умолчанию будет заменён минимальным шаблоном {{content}}. Сохранённые шаблоны не изменятся.",
        confirmLabel: "Очистить",
      },
      notice: "Шаблон очищен",
    },
    remove: {
      confirm: {
        title: "Удалить этот шаблон?",
        message:
          "Шаблон «News» будет удалён. Ленты, которые его используют, перейдут на глобальный шаблон по умолчанию.",
        confirmLabel: "Удалить",
      },
      notice: "Шаблон «News» удалён",
    },
    saved: "Шаблон «Fresh» сохранён",
    updated: "Шаблон «News» обновлён",
  },
} as const;

const NEWS: SavedTemplate = {
  id: "t1",
  name: "News",
  template: "body",
  defaultFolder: "",
  filenamePattern: "",
};

function render(options: {
  template?: string;
  saved?: SavedTemplate[];
  globalId?: string;
}): HTMLElement {
  const containerEl = document.body.appendChild(createDiv());
  const plugin = {
    app: obsidian.App.createMock(),
    settings: {
      articleSaving: {
        defaultFolder: "Inbox",
        addSavedTag: false,
        saveVersion: "rss" as const,
        fetchTimeout: undefined,
        defaultTemplate:
          options.template ?? DEFAULT_SETTINGS.articleSaving.defaultTemplate,
        savedTemplates: options.saved,
        globalDefaultTemplateId: options.globalId,
      },
      feeds: [],
    },
    saveSettings: vi.fn(async () => {}),
  };
  renderArticleSavingSettingsTab(containerEl, plugin, vi.fn());
  return containerEl;
}

function texts(containerEl: HTMLElement, selector: string): string[] {
  return Array.from(containerEl.querySelectorAll(selector)).map(
    (el) => el.textContent?.trim() ?? "",
  );
}

function button(root: HTMLElement, label: string): HTMLButtonElement {
  const match = Array.from(root.querySelectorAll("button")).find(
    (candidate) => candidate.textContent?.trim() === label,
  );
  if (!match) throw new Error(`Button not found: ${label}`);
  return match;
}

function byTooltip(root: HTMLElement, tooltip: string): HTMLButtonElement {
  const match = root.querySelector<HTMLButtonElement>(
    `button[aria-label="${tooltip}"]`,
  );
  if (!match) throw new Error(`Tooltip not found: ${tooltip}`);
  return match;
}

beforeEach(() => {
  installObsidianDomPolyfills();
  document.body.empty();
  vi.restoreAllMocks();
  obsidian.__setObsidianVersion("1.8.7");
  modals.confirmResult = true;
  modals.confirmOptions.length = 0;
  modals.editorResult = null;
});

afterEach(() => {
  obsidian.__resetObsidianVersion();
  obsidian.__resetObsidianLanguage();
});

describe.each([
  ["English", "en"],
  ["Russian", "ru"],
] as const)("Article saving tab under %s", (_label, language) => {
  const copy = COPY[language];

  beforeEach(() => {
    if (language !== "en") obsidian.__setObsidianLanguage(language);
  });

  it("shows the settings, hints and buttons", () => {
    const containerEl = render({ saved: [NEWS], globalId: NEWS.id });

    expect(texts(containerEl, ".setting-item-name")).toEqual(
      expect.arrayContaining([...copy.names, NEWS.name]),
    );
    expect(texts(containerEl, ".setting-item-description")).toEqual(
      expect.arrayContaining([...copy.descriptions, copy.builtInHint]),
    );
    expect(texts(containerEl, "select option")).toEqual([...copy.options]);
    expect(containerEl.textContent).toContain(copy.seconds);
    expect(containerEl.textContent).toContain(copy.note);
    expect(
      containerEl.querySelector(`button[aria-label="${copy.clearPath}"]`),
    ).not.toBeNull();
    for (const label of copy.buttons) button(containerEl, label);
    expect(
      containerEl.querySelector(".rss-dashboard-template-variables summary")
        ?.textContent,
    ).toBe(copy.summary);
    expect(byTooltip(containerEl, copy.deleteTooltip)).toBeTruthy();
  });

  it("names the global default template in the status line", () => {
    const named = render({ saved: [NEWS], globalId: NEWS.id });
    expect(
      named.querySelector(".rss-dashboard-template-status")?.textContent,
    ).toBe(copy.statusNamed);

    document.body.empty();
    const boxed = render({ saved: [NEWS] });
    expect(
      boxed.querySelector(".rss-dashboard-template-status")?.textContent,
    ).toBe(copy.statusBox);
  });

  it("explains a custom template differently from the built-in one", () => {
    expect(
      texts(render({ template: "CUSTOM" }), ".setting-item-description"),
    ).toContain(copy.customHint);
  });

  it("says when there are no saved templates", () => {
    expect(render({ saved: [] }).textContent).toContain(copy.noTemplates);
  });

  it("asks and reports in the same language when resetting", async () => {
    const notice = vi.spyOn(console, "debug").mockImplementation(() => {});
    const containerEl = render({ template: "CUSTOM" });

    button(containerEl, copy.buttons[2]).click();
    await flush();
    await flush();

    expect(modals.confirmOptions).toEqual([copy.reset.confirm]);
    expect(notice).toHaveBeenCalledWith("[Stub Notice]", copy.reset.notice);
  });

  it("asks and reports in the same language when clearing", async () => {
    const notice = vi.spyOn(console, "debug").mockImplementation(() => {});
    const containerEl = render({ template: "CUSTOM" });

    button(containerEl, copy.buttons[3]).click();
    await flush();
    await flush();

    expect(modals.confirmOptions).toEqual([copy.clear.confirm]);
    expect(notice).toHaveBeenCalledWith("[Stub Notice]", copy.clear.notice);
  });

  it("asks and reports in the same language when deleting a template", async () => {
    const notice = vi.spyOn(console, "debug").mockImplementation(() => {});
    const containerEl = render({ saved: [{ ...NEWS }] });

    byTooltip(containerEl, copy.deleteTooltip).click();
    await flush();
    await flush();

    expect(modals.confirmOptions).toEqual([copy.remove.confirm]);
    expect(notice).toHaveBeenCalledWith("[Stub Notice]", copy.remove.notice);
  });

  it("reports a saved and an updated template", async () => {
    const notice = vi.spyOn(console, "debug").mockImplementation(() => {});
    const containerEl = render({ saved: [{ ...NEWS }] });

    modals.editorResult = {
      name: "Fresh",
      template: "t",
      defaultFolder: "",
      filenamePattern: "",
      makeGlobalDefault: false,
    };
    button(containerEl, copy.buttons[1]).click();
    await flush();
    await flush();
    expect(notice).toHaveBeenCalledWith("[Stub Notice]", copy.saved);

    modals.editorResult = {
      name: "News",
      template: "body",
      defaultFolder: "",
      filenamePattern: "",
      makeGlobalDefault: false,
    };
    button(containerEl, copy.buttons[4]).click();
    await flush();
    await flush();
    expect(notice).toHaveBeenCalledWith("[Stub Notice]", copy.updated);
  });
});

describe("Default save version options", () => {
  it("shows the same English labels the save version util defines", () => {
    expect(texts(render({}), "select option")).toEqual(
      SAVE_VERSION_OPTIONS.map((option) => option.label),
    );
  });
});
