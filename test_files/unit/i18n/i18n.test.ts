import { afterEach, describe, expect, it, vi } from "vitest";
import { __resetObsidianLanguage, __setObsidianLanguage } from "obsidian";
import { t } from "../../../src/i18n";
import { en } from "../../../src/i18n/locales/en";
import { ru } from "../../../src/i18n/locales/ru";

const KEYWORD_RULES = "Keyword rules";

afterEach(() => {
  __resetObsidianLanguage();
  vi.doUnmock("../../../src/i18n/locales/ru");
  vi.resetModules();
});

describe("t()", () => {
  it("returns the English text under English", () => {
    expect(t(KEYWORD_RULES)).toBe(KEYWORD_RULES);
  });

  it("returns the English text for a language with no catalog", () => {
    __setObsidianLanguage("de");
    expect(t(KEYWORD_RULES)).toBe(KEYWORD_RULES);
  });

  it("returns the Russian text under Russian", () => {
    __setObsidianLanguage("ru");
    expect(t(KEYWORD_RULES)).toBe(ru[KEYWORD_RULES]);
    expect(t(KEYWORD_RULES)).not.toBe(KEYWORD_RULES);
  });

  it("matches a regional code and any letter case through its base language", () => {
    __setObsidianLanguage("ru-RU");
    expect(t(KEYWORD_RULES)).toBe(ru[KEYWORD_RULES]);
    __setObsidianLanguage("RU");
    expect(t(KEYWORD_RULES)).toBe(ru[KEYWORD_RULES]);
  });

  it("falls back to the English text for a string missing from the catalog", () => {
    __setObsidianLanguage("ru");
    expect(t("A string nobody translated")).toBe("A string nobody translated");
  });

  it("never reads the prototype chain for a key", () => {
    __setObsidianLanguage("ru");
    expect(t("constructor")).toBe("constructor");
    expect(t("__proto__")).toBe("__proto__");
    expect(t("toString")).toBe("toString");
  });

  it("fills {name} placeholders, numbers included", () => {
    expect(t("Moved {count} to {folder}", { count: 3, folder: "News" })).toBe(
      "Moved 3 to News",
    );
  });

  it("leaves a placeholder without a matching variable as written", () => {
    expect(t("Moved {count} to {folder}", { count: 3 })).toBe(
      "Moved 3 to {folder}",
    );
    expect(t("Moved {count} to {folder}")).toBe("Moved {count} to {folder}");
  });

  it("fills placeholders in a translated string", async () => {
    vi.resetModules();
    vi.doMock("../../../src/i18n/locales/ru", () => ({
      ru: { "Delete {count} feeds": "Удалить лент: {count}" },
    }));
    // resetModules also reloads the obsidian stub, so set the language on the
    // fresh instance that the reloaded helper reads.
    const fresh = await import("obsidian");
    const { t: translate } = await import("../../../src/i18n");
    fresh.__setObsidianLanguage("ru");
    expect(translate("Delete {count} feeds", { count: 2 })).toBe(
      "Удалить лент: 2",
    );
  });
});

describe("English catalog", () => {
  it("maps every key to itself, so English output is unchanged", () => {
    for (const [key, value] of Object.entries(en)) {
      expect(value).toBe(key);
    }
  });
});
