import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as obsidian from "obsidian";
import { DEFAULT_SETTINGS } from "../../../src/types/types";
import { renderHighlightsSettingsTab } from "../../../src/settings/tabs/highlights-settings-tab";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import type RssDashboardPlugin from "../../../main";

// The edit and delete dialogs are separate UI; they answer from here.
const modalAnswers = vi.hoisted(() => ({ confirm: false }));

vi.mock("../../../src/settings/modals/settings-modals", () => ({
  HighlightWordEditModal: class {
    open(): void {}
    waitForClose(): Promise<string | null> {
      return Promise.resolve(null);
    }
  },
  ConfirmDeleteModal: class {
    open(): void {}
    waitForClose(): Promise<boolean> {
      return Promise.resolve(modalAnswers.confirm);
    }
  },
}));

interface Word {
  id: string;
  text: string;
  color: string;
  enabled: boolean;
  wholeWord: boolean;
  caseSensitive: boolean;
  createdAt: number;
}

function makeWord(text: string, extra: Partial<Word> = {}): Word {
  return {
    id: `hw-${text}`,
    text,
    color: "#112233",
    enabled: true,
    wholeWord: false,
    caseSensitive: false,
    createdAt: 1,
    ...extra,
  };
}

function render(words: Word[]): HTMLElement {
  const containerEl = document.body.appendChild(createDiv());
  const settings = JSON.parse(
    JSON.stringify(DEFAULT_SETTINGS),
  ) as typeof DEFAULT_SETTINGS;
  settings.highlights.words = words;
  const plugin = {
    app: obsidian.App.createMock(),
    settings,
    saveSettings: vi.fn(async () => {}),
    getActiveDashboardView: vi.fn(async () => null),
    getActiveReaderView: vi.fn(async () => null),
  } as unknown as RssDashboardPlugin;
  renderHighlightsSettingsTab(containerEl, plugin, vi.fn());
  return containerEl;
}

function names(containerEl: HTMLElement): string[] {
  return Array.from(containerEl.querySelectorAll(".setting-item-name")).map(
    (el) => el.textContent ?? "",
  );
}

function descriptions(containerEl: HTMLElement): string[] {
  return Array.from(
    containerEl.querySelectorAll(".setting-item-description"),
  ).map((el) => el.textContent ?? "");
}

function row(containerEl: HTMLElement, word: string): HTMLElement {
  const match = Array.from(
    containerEl.querySelectorAll<HTMLElement>(
      ".rss-dashboard-highlight-word-setting",
    ),
  ).find((el) => el.querySelector(".setting-item-name")?.textContent === word);
  if (!match) throw new Error(`Word row not found: ${word}`);
  return match;
}

function buttonTexts(root: HTMLElement): string[] {
  return Array.from(root.querySelectorAll("button")).map(
    (button) => button.textContent ?? "",
  );
}

function tooltips(root: HTMLElement): string[] {
  return Array.from(root.querySelectorAll("button"))
    .map((button) => button.getAttribute("aria-label"))
    .filter((label): label is string => label !== null);
}

function button(root: HTMLElement, text: string): HTMLButtonElement {
  const match = Array.from(root.querySelectorAll("button")).find(
    (candidate) => candidate.textContent === text,
  );
  if (!match) throw new Error(`Button not found: ${text}`);
  return match;
}

const flush = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  installObsidianDomPolyfills();
  document.body.empty();
  vi.restoreAllMocks();
  modalAnswers.confirm = false;
});

afterEach(() => {
  obsidian.__resetObsidianLanguage();
});

describe("Highlights tab under English", () => {
  it("shows the English text exactly as before", () => {
    const containerEl = render([
      makeWord("alpha"),
      makeWord("Beta", {
        wholeWord: true,
        caseSensitive: true,
        enabled: false,
      }),
    ]);

    expect(names(containerEl)).toEqual(
      expect.arrayContaining([
        "Enable word highlighting",
        "Highlight locations",
        "Highlight in titles",
        "Highlight in summaries",
        "Highlight in content",
        "Highlight words",
        "Add new word",
        "Word or phrase",
        "Whole word only",
        "Case sensitive",
        "Highlight color",
      ]),
    );
    expect(descriptions(containerEl)).toEqual(
      expect.arrayContaining([
        "Highlight specified words in article titles, summaries, and content",
        "Apply highlights to article titles in the list/card view",
        "Apply highlights to article summaries in card view and feed view",
        "Apply highlights to article content in reader view",
        "Only highlight complete words (not partial matches)",
        "Only match this word/phrase with exact letter case",
        "Partial match | Enabled",
        "Whole word | Disabled | Case sensitive",
      ]),
    );
    expect(buttonTexts(row(containerEl, "alpha"))).toEqual(
      expect.arrayContaining(["Partial", "Case: off"]),
    );
    expect(buttonTexts(row(containerEl, "Beta"))).toEqual(
      expect.arrayContaining(["Whole word", "Case: on"]),
    );
    expect(tooltips(row(containerEl, "alpha"))).toEqual(
      expect.arrayContaining([
        "Toggle whole-word matching",
        "Toggle case sensitivity",
        'Edit "alpha"',
        'Delete "alpha"',
      ]),
    );
    expect(buttonTexts(containerEl)).toContain("Add word");
    expect(
      containerEl.querySelector<HTMLInputElement>('input[type="text"]')
        ?.placeholder,
    ).toBe("Enter word to highlight");
  });

  it("shows the empty-list text", () => {
    expect(render([]).textContent).toContain(
      "No highlight words configured. Add words below to highlight them in articles.",
    );
  });
});

describe("Highlights tab under Russian", () => {
  beforeEach(() => {
    obsidian.__setObsidianLanguage("ru");
  });

  it("translates the labels, descriptions and section titles", () => {
    const containerEl = render([makeWord("alpha")]);

    expect(names(containerEl)).toEqual(
      expect.arrayContaining([
        "Включить подсветку слов",
        "Где подсвечивать",
        "Подсвечивать в заголовках",
        "Подсвечивать в кратких содержаниях",
        "Подсвечивать в тексте",
        "Подсвечиваемые слова",
        "Добавить новое слово",
        "Слово или фраза",
        "Только целые слова",
        "С учётом регистра",
        "Цвет подсветки",
      ]),
    );
    expect(descriptions(containerEl)).toEqual(
      expect.arrayContaining([
        "Подсвечивать заданные слова в заголовках, кратких содержаниях и тексте статей",
        "Применять подсветку к заголовкам статей в виде списка и карточек",
        "Подсвечивать только целые слова (не частичные совпадения)",
      ]),
    );
    expect(containerEl.textContent).toContain(
      "Выберите, где применять подсветку:",
    );
  });

  it("translates the status line, row buttons and tooltips", () => {
    const containerEl = render([
      makeWord("alpha"),
      makeWord("Beta", {
        wholeWord: true,
        caseSensitive: true,
        enabled: false,
      }),
    ]);

    expect(descriptions(containerEl)).toEqual(
      expect.arrayContaining([
        "Частичное совпадение | Включено",
        "Целое слово | Отключено | С учётом регистра",
      ]),
    );
    expect(buttonTexts(row(containerEl, "alpha"))).toEqual(
      expect.arrayContaining(["Частично", "Регистр: выкл."]),
    );
    expect(buttonTexts(row(containerEl, "Beta"))).toEqual(
      expect.arrayContaining(["Целое слово", "Регистр: вкл."]),
    );
    expect(tooltips(row(containerEl, "alpha"))).toEqual(
      expect.arrayContaining([
        "Переключить поиск целых слов",
        "Переключить учёт регистра",
        "Изменить «alpha»",
        "Удалить «alpha»",
      ]),
    );
  });

  it("translates the add form and the empty list", () => {
    const empty = render([]);
    expect(empty.textContent).toContain(
      "Слова для подсветки не заданы. Добавьте слова ниже, чтобы подсвечивать их в статьях.",
    );
    expect(buttonTexts(empty)).toContain("Добавить слово");
    expect(
      empty.querySelector<HTMLInputElement>('input[type="text"]')?.placeholder,
    ).toBe("Введите слово для подсветки");
  });

  it("shows the notices in Russian", async () => {
    const notice = vi.spyOn(console, "debug").mockImplementation(() => {});
    const containerEl = render([makeWord("alpha")]);

    button(containerEl, "Добавить слово").click();
    await flush();
    expect(notice).toHaveBeenCalledWith(
      "[Stub Notice]",
      "Введите слово для подсветки",
    );

    const input =
      containerEl.querySelector<HTMLInputElement>('input[type="text"]');
    if (!input) throw new Error("Word input not found");
    input.value = "alpha";
    button(containerEl, "Добавить слово").click();
    await flush();
    expect(notice).toHaveBeenCalledWith(
      "[Stub Notice]",
      "Это слово уже есть в списке",
    );

    modalAnswers.confirm = true;
    const remove = Array.from(
      row(containerEl, "alpha").querySelectorAll("button"),
    ).find(
      (candidate) => candidate.getAttribute("aria-label") === "Удалить «alpha»",
    );
    if (!remove) throw new Error("Delete button not found");
    remove.click();
    await flush();
    expect(notice).toHaveBeenCalledWith(
      "[Stub Notice]",
      "Слово подсветки «alpha» удалено. Обновите панель, чтобы изменения подсветки вступили в силу.",
    );
  });
});

describe("Highlights tab notices under English", () => {
  it("keeps the English notices", async () => {
    const notice = vi.spyOn(console, "debug").mockImplementation(() => {});
    const containerEl = render([makeWord("alpha")]);

    button(containerEl, "Add word").click();
    await flush();
    expect(notice).toHaveBeenCalledWith(
      "[Stub Notice]",
      "Please enter a word to highlight",
    );

    modalAnswers.confirm = true;
    const remove = Array.from(
      row(containerEl, "alpha").querySelectorAll("button"),
    ).find(
      (candidate) => candidate.getAttribute("aria-label") === 'Delete "alpha"',
    );
    if (!remove) throw new Error("Delete button not found");
    remove.click();
    await flush();
    expect(notice).toHaveBeenCalledWith(
      "[Stub Notice]",
      'Deleted highlight word "alpha". Refresh the dashboard to apply highlight changes.',
    );
  });
});
