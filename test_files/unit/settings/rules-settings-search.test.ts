import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from "vitest";
import {
  Setting,
  __resetObsidianLanguage,
  __setObsidianLanguage,
} from "obsidian";
import type { SettingDefinitionRender } from "obsidian";
import { en } from "../../../src/i18n/locales/en";
import { ru } from "../../../src/i18n/locales/ru";
import {
  createRulesSettingsPage,
  type RulesSettingsPagePlugin,
} from "../../../src/settings/rules-search-definitions";
import { SETTINGS_TAB_NAMES } from "../../../src/settings/tab-names";
import { DEFAULT_SETTINGS } from "../../../src/types/types";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

vi.mock("../../../src/components/keyword-filter-editor", () => ({
  renderKeywordFilterEditor: vi.fn((options: { containerEl: HTMLElement }) => {
    options.containerEl.empty();
    options.containerEl.createEl("button", { text: "Add new rule..." });
    options.containerEl.createEl("input", { attr: { type: "text" } });
  }),
}));

installObsidianDomPolyfills();

/** Stored keywordRules keys the "Keyword rules" row edits. */
const EDITED_BY_THE_EDITOR = ["includeLogic", "rules"];
/** Stored keys that stay off the page, with the reason. */
const NOT_ON_THE_PAGE: Record<string, string> = {
  bypassAll:
    "toggled from the dashboard filter menu; the old tab never edited it",
};

function createPlugin(overrides: Record<string, unknown> = {}) {
  return {
    app: {},
    settings: {
      ...DEFAULT_SETTINGS,
      keywordRules: { includeLogic: "AND", bypassAll: false, rules: [] },
    },
    isStorageWriteBlocked: false,
    isReadOnlyStorage: false,
    saveSettings: vi.fn(async () => {}),
    notifyFiltersUpdated: vi.fn(),
    chooseAutoReadMode: vi.fn(async () => "future-only"),
    ...overrides,
  };
}

interface Row {
  name: string;
  searchable?: unknown;
  desc?: string;
  aliases?: string[];
  render?: SettingDefinitionRender["render"];
}

function rows(plugin: ReturnType<typeof createPlugin>): [string, Row][] {
  const page = createRulesSettingsPage(
    plugin as unknown as RulesSettingsPagePlugin,
  );
  return (page.items ?? []).flatMap((group) =>
    ((group as { heading?: string; items?: unknown[] }).items ?? []).map(
      (item) =>
        [(group as { heading?: string }).heading ?? "", item as Row] as [
          string,
          Row,
        ],
    ),
  );
}

function renderEditorRow(plugin: ReturnType<typeof createPlugin>): Setting {
  const row = rows(plugin).find(([, r]) => r.searchable !== false)?.[1];
  const setting = new Setting(document.body.appendChild(createDiv()));
  row?.render?.(
    setting,
    {} as Parameters<SettingDefinitionRender["render"]>[1],
  );
  return setting;
}

async function editorArgs() {
  const editor = await import("../../../src/components/keyword-filter-editor");
  const mock = editor.renderKeywordFilterEditor as Mock;
  return mock.mock.calls[mock.mock.calls.length - 1][0] as {
    state: { includeLogic: string; rules: unknown[] };
    onChange: (next: { includeLogic: string; rules: unknown[] }) => void;
    onEnableAutoRead: (rule: unknown) => Promise<string>;
  };
}

describe("Rules settings page definitions", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    document.body.empty();
  });

  it("is a native page and removes Rules from the old view", () => {
    const plugin = createPlugin();

    expect(
      createRulesSettingsPage(plugin as unknown as RulesSettingsPagePlugin)
        .name,
    ).toBe("Rules");
    expect(SETTINGS_TAB_NAMES).not.toContain("Rules");
  });

  it("has one searchable entry point to the rules editor", () => {
    const searchable = rows(createPlugin()).filter(
      ([, row]) => row.searchable !== false,
    );

    expect(searchable.map(([group, row]) => [group, row.name])).toEqual([
      ["Keyword rules", "Keyword rules"],
    ]);
    expect(searchable[0][1].aliases).toEqual([
      "keyword filter",
      "filter rules",
    ]);
  });

  it("accounts for every stored keyword rules value", () => {
    expect(
      [...EDITED_BY_THE_EDITOR, ...Object.keys(NOT_ON_THE_PAGE)].sort(),
    ).toEqual(Object.keys(DEFAULT_SETTINGS.keywordRules).sort());
  });

  it("keeps the explanatory notes on the page but out of Settings search", () => {
    const notes = rows(createPlugin()).filter(
      ([, row]) => row.searchable === false,
    );

    expect(notes).toHaveLength(3);
  });

  it("mounts the editor with the stored state and saves each change once", async () => {
    const plugin = createPlugin();
    vi.spyOn(Date, "now").mockReturnValue(123);
    renderEditorRow(plugin);

    const first = await editorArgs();
    expect(first.state).toEqual({ includeLogic: "AND", rules: [] });

    first.onChange({
      includeLogic: "OR",
      rules: [{ keyword: "a" }],
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(plugin.settings.keywordRules).toMatchObject({
      includeLogic: "OR",
      bypassAll: false,
      rules: [{ keyword: "a" }],
    });
    expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
    expect(plugin.notifyFiltersUpdated).toHaveBeenCalledWith({
      source: "settings-rules-tab",
      timestamp: 123,
    });
    expect((await editorArgs()).state.includeLogic).toBe("OR");
  });

  it("saves into the current settings object after it was replaced", async () => {
    const plugin = createPlugin();
    renderEditorRow(plugin);
    const args = await editorArgs();

    plugin.settings = {
      ...plugin.settings,
      keywordRules: { includeLogic: "AND", bypassAll: true, rules: [] },
    };
    args.onChange({ includeLogic: "OR", rules: [{ keyword: "a" }] });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(plugin.settings.keywordRules).toMatchObject({
      includeLogic: "OR",
      bypassAll: true,
      rules: [{ keyword: "a" }],
    });
    expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
  });

  it("creates missing keywordRules before mounting the editor", async () => {
    const plugin = createPlugin();
    (plugin.settings as Record<string, unknown>).keywordRules = undefined;
    renderEditorRow(plugin);

    expect((await editorArgs()).state).toEqual({
      includeLogic: "AND",
      rules: [],
    });
    expect(plugin.settings.keywordRules).toMatchObject({ bypassAll: false });
  });

  it("hands the auto-read choice to the plugin", async () => {
    const plugin = createPlugin();
    renderEditorRow(plugin);

    await (await editorArgs()).onEnableAutoRead({ id: "r" });

    expect(plugin.chooseAutoReadMode).toHaveBeenCalledWith({ id: "r" });
  });

  it.each([
    [true, "vault storage is read-only"],
    [false, "synced files are arriving"],
  ])(
    "locks the editor while storage is blocked (read-only: %s)",
    (isReadOnlyStorage, reason) => {
      const plugin = createPlugin({
        isStorageWriteBlocked: true,
        isReadOnlyStorage,
      });
      const row = rows(plugin).find(([, r]) => r.searchable !== false)?.[1];
      const setting = renderEditorRow(plugin);

      expect(row?.desc).toContain(reason);
      const controls = Array.from(
        setting.controlEl.querySelectorAll<
          HTMLInputElement | HTMLButtonElement
        >("input, button, select"),
      );
      expect(controls.length).toBeGreaterThan(0);
      expect(controls.every((control) => control.disabled)).toBe(true);
    },
  );

  it("refuses a change from a page opened before storage became blocked", async () => {
    const plugin = createPlugin();
    const setting = renderEditorRow(plugin);
    const args = await editorArgs();

    plugin.isStorageWriteBlocked = true;
    args.onChange({ includeLogic: "OR", rules: [{ keyword: "a" }] });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(plugin.settings.keywordRules).toEqual({
      includeLogic: "AND",
      bypassAll: false,
      rules: [],
    });
    expect(plugin.saveSettings).not.toHaveBeenCalled();
    expect(plugin.notifyFiltersUpdated).not.toHaveBeenCalled();
    expect((await editorArgs()).state).toEqual({
      includeLogic: "AND",
      rules: [],
    });
    expect(
      Array.from(
        setting.controlEl.querySelectorAll<HTMLButtonElement>("button"),
      ).every((button) => button.disabled),
    ).toBe(true);
  });
});

describe("Rules settings page localization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.body.empty();
  });

  afterEach(() => {
    __resetObsidianLanguage();
  });

  /** Rendered text of the rows: heading, name, description and notes. */
  function renderedText(): string {
    const plugin = createPlugin();
    const page = createRulesSettingsPage(
      plugin as unknown as RulesSettingsPagePlugin,
    );
    const container = document.body.appendChild(createDiv());
    for (const group of page.items ?? []) {
      const items = group as { heading?: string; items?: unknown[] };
      container.appendText(items.heading ?? "");
      for (const item of items.items ?? []) {
        const setting = new Setting(container.createDiv());
        (item as Row).render?.(
          setting,
          {} as Parameters<SettingDefinitionRender["render"]>[1],
        );
        container.appendText(setting.settingEl.textContent ?? "");
      }
    }
    return container.textContent ?? "";
  }

  // The strings this page passes to t(). Typed against the English catalog, so
  // a key that is not in en.ts fails to compile.
  const RULES_PAGE_STRINGS = [
    "Keyword rules",
    "Create global include/exclude keyword rules. Rules are case-insensitive, and per-feed settings can optionally override these global rules.",
    "Each rule can search four fields: title (the article title), preview (the preview text the feed supplied, shown on cards and in the feed view, even when summaries are hidden), content (the article body, or the feed description when there is none), and URL (the article link). Partial matches the keyword anywhere in a field. Exact matches it only as a whole word.",
    "The bypass keyword rules option in the dashboard filter menu turns off all keyword rules at once, including per-feed rules, so it also passes every article.",
    "Opening an article can fetch a page description, which changes the preview text shown on its card. Keyword rules ignore that fetched description: the preview scope matches only the text the feed supplied. Opening an article therefore never changes whether a rule includes or excludes it. Rules are re-checked every time the article list is drawn, and immediately after a rule is edited.",
  ] as const satisfies readonly (keyof typeof en)[];

  it("shows every English string byte for byte under English", () => {
    const text = renderedText();
    for (const english of RULES_PAGE_STRINGS) {
      expect(text).toContain(english);
    }
  });

  it("shows the Russian text under Russian and none of the English", () => {
    __setObsidianLanguage("ru");
    const text = renderedText();
    for (const english of RULES_PAGE_STRINGS) {
      const russian = ru[english];
      expect(russian).toBeDefined();
      expect(text).toContain(russian);
      expect(text).not.toContain(english);
    }
  });
});
