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

function collectSources(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return collectSources(entryPath);
    return entry.name.endsWith(".ts") ? [entryPath] : [];
  });
}

// True when the file imports `t` from the i18n module.
function importsT(sourceFile: ts.SourceFile): boolean {
  return sourceFile.statements.some(
    (statement) =>
      ts.isImportDeclaration(statement) &&
      ts.isStringLiteral(statement.moduleSpecifier) &&
      /(^|\/)i18n$/.test(statement.moduleSpecifier.text) &&
      statement.importClause?.namedBindings !== undefined &&
      ts.isNamedImports(statement.importClause.namedBindings) &&
      statement.importClause.namedBindings.elements.some(
        (element) => element.name.text === "t",
      ),
  );
}

function collectTCalls(): TCall[] {
  const files = [
    path.join(ROOT, "main.ts"),
    ...collectSources(path.join(ROOT, "src")),
  ].filter((file) => !file.startsWith(I18N_DIR));
  const calls: TCall[] = [];
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    const sourceFile = ts.createSourceFile(
      file,
      text,
      ts.ScriptTarget.Latest,
      true,
    );
    if (!importsT(sourceFile)) continue;
    const visit = (node: ts.Node): void => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === "t"
      ) {
        const first = node.arguments[0];
        const isLiteral =
          first !== undefined &&
          (ts.isStringLiteral(first) ||
            ts.isNoSubstitutionTemplateLiteral(first));
        calls.push({
          file: path.relative(ROOT, file).replaceAll("\\", "/"),
          line:
            sourceFile.getLineAndCharacterOfPosition(node.getStart()).line + 1,
          key: isLiteral ? first.text : null,
        });
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  }
  return calls;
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
