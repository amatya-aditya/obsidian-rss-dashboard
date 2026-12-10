import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from "vitest";
import { __resetObsidianLanguage, __setObsidianLanguage } from "obsidian";
import { en } from "../../../src/i18n/locales/en";
import { ru } from "../../../src/i18n/locales/ru";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import type RssDashboardPlugin from "../../../main";

vi.mock("../../../src/components/keyword-filter-editor", () => {
  return {
    renderKeywordFilterEditor: vi.fn(),
  };
});

describe("renderRulesSettingsTab()", () => {
  beforeEach(() => {
    installObsidianDomPolyfills();
    document.body.empty();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("initializes missing keywordRules and persists updates via editor onChange()", async () => {
    const { renderRulesSettingsTab } =
      await import("../../../src/settings/tabs/rules-settings-tab");
    const editor =
      await import("../../../src/components/keyword-filter-editor");

    const containerEl = createDiv();
    document.body.appendChild(containerEl);
    const saveSettings = vi.fn(async () => {});
    const notifyFiltersUpdated = vi.fn();
    const plugin = {
      settings: {},
      saveSettings,
      notifyFiltersUpdated,
    } as unknown as RssDashboardPlugin;
    const onRefresh = vi.fn();

    vi.spyOn(Date, "now").mockReturnValue(123);

    renderRulesSettingsTab(containerEl, plugin, onRefresh);

    expect(plugin.settings.keywordRules).toMatchObject({
      includeLogic: "AND",
      bypassAll: false,
      rules: [],
    });

    const mockRender = editor.renderKeywordFilterEditor as Mock;
    expect(mockRender).toHaveBeenCalledTimes(1);

    interface EditorArgs {
      state: unknown;
      onChange: (newState: {
        includeLogic: string;
        rules: {
          kind: string;
          keyword: string;
          autoReadOnMatch?: boolean;
        }[];
      }) => void;
    }
    const callArgs = mockRender.mock.calls[0][0] as EditorArgs;
    expect(callArgs.state).toEqual({ includeLogic: "AND", rules: [] });

    callArgs.onChange({
      includeLogic: "OR",
      rules: [{ kind: "exclude", keyword: "a", autoReadOnMatch: true }],
    });

    expect(plugin.settings.keywordRules?.includeLogic).toBe("OR");
    expect(plugin.settings.keywordRules?.rules).toEqual([
      { kind: "exclude", keyword: "a", autoReadOnMatch: true },
    ]);
    expect(onRefresh).toHaveBeenCalledTimes(1);

    await new Promise((r) => setTimeout(r, 0));

    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(notifyFiltersUpdated).toHaveBeenCalledWith({
      source: "settings-rules-tab",
      timestamp: 123,
    });
  });

  it("explains that opening an article cannot change what the Preview scope matches", async () => {
    const { renderRulesSettingsTab } =
      await import("../../../src/settings/tabs/rules-settings-tab");

    const containerEl = createDiv();
    document.body.appendChild(containerEl);
    const plugin = {
      settings: {},
      saveSettings: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    } as unknown as RssDashboardPlugin;

    renderRulesSettingsTab(containerEl, plugin, vi.fn());

    const text = containerEl.textContent ?? "";
    expect(text).toContain("Opening an article can fetch a page description");
    expect(text).toContain("the feed supplied");
    expect(text).toContain(
      "never changes whether a rule includes or excludes it",
    );
  });

  it("says that bypassing keyword rules also passes every article", async () => {
    const { renderRulesSettingsTab } =
      await import("../../../src/settings/tabs/rules-settings-tab");

    const containerEl = createDiv();
    document.body.appendChild(containerEl);
    const plugin = {
      settings: {},
      saveSettings: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    } as unknown as RssDashboardPlugin;

    renderRulesSettingsTab(containerEl, plugin, vi.fn());

    const text = containerEl.textContent ?? "";
    expect(text).toContain("bypass keyword rules");
    expect(text).toContain("so it also passes every article");
  });
});

describe("renderRulesSettingsTab() localization", () => {
  beforeEach(() => {
    installObsidianDomPolyfills();
    document.body.empty();
    vi.clearAllMocks();
  });

  afterEach(() => {
    __resetObsidianLanguage();
  });

  async function renderText(): Promise<string> {
    const { renderRulesSettingsTab } =
      await import("../../../src/settings/tabs/rules-settings-tab");
    const containerEl = createDiv();
    document.body.appendChild(containerEl);
    const plugin = {
      settings: {},
      saveSettings: vi.fn(async () => {}),
      notifyFiltersUpdated: vi.fn(),
    } as unknown as RssDashboardPlugin;
    renderRulesSettingsTab(containerEl, plugin, vi.fn());
    return containerEl.textContent ?? "";
  }

  // The strings this tab passes to t(). Typed against the English catalog, so a
  // key that is not in en.ts fails to compile.
  const RULES_TAB_STRINGS = [
    "Keyword rules",
    "Create global include/exclude keyword rules. Rules are case-insensitive, and per-feed settings can optionally override these global rules.",
    "Each rule can search four fields: title (the article title), preview (the preview text the feed supplied, shown on cards and in the feed view, even when summaries are hidden), content (the article body, or the feed description when there is none), and URL (the article link). Partial matches the keyword anywhere in a field. Exact matches it only as a whole word.",
    "The bypass keyword rules option in the dashboard filter menu turns off all keyword rules at once, including per-feed rules, so it also passes every article.",
    "Opening an article can fetch a page description, which changes the preview text shown on its card. Keyword rules ignore that fetched description: the preview scope matches only the text the feed supplied. Opening an article therefore never changes whether a rule includes or excludes it. Rules are re-checked every time the article list is drawn, and immediately after a rule is edited.",
  ] as const satisfies readonly (keyof typeof en)[];

  it("shows every English string byte for byte under English", async () => {
    const text = await renderText();
    for (const english of RULES_TAB_STRINGS) {
      expect(text).toContain(english);
    }
  });

  it("shows the Russian text under Russian and none of the English", async () => {
    __setObsidianLanguage("ru");
    const text = await renderText();
    for (const english of RULES_TAB_STRINGS) {
      const russian = ru[english];
      expect(russian).toBeDefined();
      expect(text).toContain(russian);
      expect(text).not.toContain(english);
    }
  });
});
