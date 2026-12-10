/**
 * Keeps the catalogs in step with the code. Lint reads `en.ts`, not the `t()`
 * calls, so this test is what makes `en.ts` a faithful list of the strings the
 * plugin shows: a string added to `t()` without a catalog entry, a leftover
 * entry, or a key that is not a plain literal fails here.
 */
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { en } from "../../../src/i18n/locales/en";
import { ru } from "../../../src/i18n/locales/ru";

const ROOT = path.resolve(__dirname, "../../..");
const I18N_DIR = path.join(ROOT, "src", "i18n");

interface TCall {
  file: string;
  line: number;
  key: string | null;
}

// The i18n module as written in an import specifier: "../i18n", "../../i18n",
// or "../i18n/index".
const I18N_MODULE = /(^|\/)i18n(\/index)?$/;

function collectSources(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return collectSources(entryPath);
    return entry.name.endsWith(".ts") ? [entryPath] : [];
  });
}

interface TBindings {
  // Local names bound to the exported `t`: `t` itself, or `translate` for
  // `import { t as translate }`.
  names: Set<string>;
  // Local names bound to the whole module: `i18n` for `import * as i18n`,
  // called as `i18n.t(...)`.
  namespaces: Set<string>;
}

function findBindings(sourceFile: ts.SourceFile): TBindings {
  const bindings: TBindings = { names: new Set(), namespaces: new Set() };
  for (const statement of sourceFile.statements) {
    if (
      !ts.isImportDeclaration(statement) ||
      !ts.isStringLiteral(statement.moduleSpecifier) ||
      !I18N_MODULE.test(statement.moduleSpecifier.text)
    ) {
      continue;
    }
    const clause = statement.importClause;
    // A phase modifier means `import type` (or `import defer`): no runtime t.
    if (!clause || clause.phaseModifier !== undefined) continue;
    if (!clause.namedBindings) continue;
    if (ts.isNamespaceImport(clause.namedBindings)) {
      bindings.namespaces.add(clause.namedBindings.name.text);
      continue;
    }
    for (const element of clause.namedBindings.elements) {
      // For `t as translate`, propertyName is the exported name and name is
      // the local alias; with no alias, name is both.
      const exported = (element.propertyName ?? element.name).text;
      if (!element.isTypeOnly && exported === "t") {
        bindings.names.add(element.name.text);
      }
    }
  }
  return bindings;
}

function isTCall(node: ts.CallExpression, bindings: TBindings): boolean {
  const callee = node.expression;
  if (ts.isIdentifier(callee)) return bindings.names.has(callee.text);
  return (
    ts.isPropertyAccessExpression(callee) &&
    ts.isIdentifier(callee.expression) &&
    bindings.namespaces.has(callee.expression.text) &&
    callee.name.text === "t"
  );
}

/** Finds every t() call in one source text, however `t` was imported. */
function scanSource(file: string, text: string): TCall[] {
  const sourceFile = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
  );
  const bindings = findBindings(sourceFile);
  if (bindings.names.size === 0 && bindings.namespaces.size === 0) return [];
  const calls: TCall[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && isTCall(node, bindings)) {
      const first = node.arguments[0];
      const isLiteral =
        first !== undefined &&
        (ts.isStringLiteral(first) ||
          ts.isNoSubstitutionTemplateLiteral(first));
      calls.push({
        file,
        line:
          sourceFile.getLineAndCharacterOfPosition(node.getStart()).line + 1,
        key: isLiteral ? first.text : null,
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return calls;
}

function collectTCalls(): TCall[] {
  const files = [
    path.join(ROOT, "main.ts"),
    ...collectSources(path.join(ROOT, "src")),
  ].filter((file) => !file.startsWith(I18N_DIR));
  return files.flatMap((file) =>
    scanSource(
      path.relative(ROOT, file).replaceAll("\\", "/"),
      fs.readFileSync(file, "utf8"),
    ),
  );
}

function placeholders(text: string): string[] {
  return [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1] ?? "").sort();
}

describe("locale catalogs", () => {
  const calls = collectTCalls();
  const englishKeys = new Set(Object.keys(en));

  it("finds the t() calls in the source", () => {
    expect(calls.length).toBeGreaterThan(0);
  });

  it("passes every t() call a plain string literal", () => {
    const dynamic = calls
      .filter((call) => call.key === null)
      .map((call) => `${call.file}:${call.line}`);
    expect(dynamic).toEqual([]);
  });

  it("has an English entry for every string passed to t()", () => {
    const missing = calls
      .filter((call) => call.key !== null && !englishKeys.has(call.key))
      .map((call) => `${call.file}:${call.line} ${call.key}`);
    expect(missing).toEqual([]);
  });

  it("has no English entry that no t() call uses", () => {
    const used = new Set(calls.map((call) => call.key));
    const unused = [...englishKeys].filter((key) => !used.has(key));
    expect(unused).toEqual([]);
  });

  it("has no Russian entry without an English source", () => {
    const orphans = Object.keys(ru).filter((key) => !englishKeys.has(key));
    expect(orphans).toEqual([]);
  });

  it("keeps the placeholders of every Russian entry", () => {
    const mismatched = Object.entries(ru)
      .filter(
        ([key, value]) =>
          JSON.stringify(placeholders(key)) !==
          JSON.stringify(placeholders(value)),
      )
      .map(([key]) => key);
    expect(mismatched).toEqual([]);
  });
});

describe("t() call scanner", () => {
  const keys = (calls: TCall[]): Array<string | null> =>
    calls.map((call) => call.key);

  it("finds calls through a plain import", () => {
    const source = `import { t } from "../../i18n";
      t("One"); t(\`Two\`);`;
    expect(keys(scanSource("a.ts", source))).toEqual(["One", "Two"]);
  });

  it("finds calls through an aliased import", () => {
    const source = `import { t as translate } from "../../i18n";
      translate("Aliased key");`;
    expect(scanSource("a.ts", source)).toMatchObject([
      { file: "a.ts", line: 2, key: "Aliased key" },
    ]);
  });

  it("flags a dynamic key passed to an aliased import", () => {
    const source = `import { t as translate } from "../../i18n";
      const name = "x";
      translate(name);
      translate(\`Hello \${name}\`);`;
    expect(keys(scanSource("a.ts", source))).toEqual([null, null]);
  });

  it("finds calls through a namespace import", () => {
    const source = `import * as i18n from "../i18n";
      i18n.t("Namespaced key");`;
    expect(keys(scanSource("a.ts", source))).toEqual(["Namespaced key"]);
  });

  it("finds calls through the module index path", () => {
    const source = `import { t as tr } from "../i18n/index";
      tr("Index key");`;
    expect(keys(scanSource("a.ts", source))).toEqual(["Index key"]);
  });

  it("ignores a t that does not come from the i18n module", () => {
    const source = `import { t } from "./other";
      t("Not ours");`;
    expect(scanSource("a.ts", source)).toEqual([]);
  });

  it("ignores another export that is called t locally", () => {
    const source = `import { getActiveLocale as t } from "../i18n";
      t("Not the helper");`;
    expect(scanSource("a.ts", source)).toEqual([]);
  });

  it("ignores a type-only import", () => {
    const source = `import type { t } from "../i18n";
      t("Type only");`;
    expect(scanSource("a.ts", source)).toEqual([]);
  });
});
