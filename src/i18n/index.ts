/**
 * UI localization helper.
 *
 * `t("English text")` returns the text for Obsidian's configured language.
 * The English text is the lookup key and the fallback, so a string with no
 * entry in the active catalog (or any string under English) renders exactly as
 * written. Catalogs live in `./locales/`; `en.ts` is the English source that
 * lint and the sync test check, and is not loaded at runtime.
 *
 * Placeholders are written `{name}` in the English text and filled from `vars`.
 * A placeholder without a matching var is left as written.
 */
import { getLanguage } from "obsidian";
import { ru } from "./locales/ru";
import type { LocaleCatalog, TranslationVars } from "./types";

export type { LocaleCatalog, TranslationVars };

// Keyed by lower-case language code, as Obsidian reports it ("ru", "zh-tw").
// Add a language by adding its catalog file and one entry here.
const CATALOGS: Readonly<Record<string, LocaleCatalog>> = { ru };

// Own-property lookup, so a key such as "constructor" never reaches the
// prototype chain.
function own<T>(
  record: Readonly<Record<string, T>>,
  key: string,
): T | undefined {
  return Object.prototype.hasOwnProperty.call(record, key)
    ? record[key]
    : undefined;
}

// Exact code first ("pt-br"), then its base language ("pt").
function findCatalog(language: string): LocaleCatalog | undefined {
  const code = language.toLowerCase();
  return own(CATALOGS, code) ?? own(CATALOGS, code.split("-")[0] ?? code);
}

function fill(text: string, vars: TranslationVars | undefined): string {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (placeholder, name: string) => {
    const value = own(vars, name);
    return value === undefined ? placeholder : String(value);
  });
}

export function t(text: string, vars?: TranslationVars): string {
  const catalog = findCatalog(getLanguage());
  const translated = (catalog && own(catalog, text)) ?? text;
  return fill(translated, vars);
}
