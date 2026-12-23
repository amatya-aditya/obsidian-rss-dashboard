/**
 * Keeps the wiki reference pages equal to the code (#2125).
 * To update the pages after a change, run `npm run docs:reference`.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { format } from "prettier";
import { beforeEach, describe, expect, it } from "vitest";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import {
  fillBlocks,
  findSettingsPaths,
  listBlocks,
  mergeTable,
  MISSING_TEXT,
  readCommands,
  readSettingsTree,
  readTemplateVariables,
  renderCommandTable,
  renderSettingsReference,
  settingsPathExists,
  type CommandContext,
} from "./wiki-reference";

const WIKI_DIR = "docs/user";
const UPDATE_HINT =
  "The page differs from the code. Run `npm run docs:reference`, then review the page.";

const readPage = (path: string) =>
  readFileSync(join(WIKI_DIR, path), "utf8").replace(/\r\n/g, "\n");

async function expectPageMatches(
  path: string,
  render: (name: string, current: string) => string,
) {
  const expected = await format(fillBlocks(readPage(path), render), {
    parser: "markdown",
  });
  await expect(expected, UPDATE_HINT).toMatchFileSnapshot(
    resolve(WIKI_DIR, path),
  );
  expect(expected, "Describe each new row by hand").not.toContain(MISSING_TEXT);
}

beforeEach(() => {
  installObsidianDomPolyfills();
  document.body.empty();
});

describe("wiki reference pages", () => {
  it("lists every setting with its description and default", async () => {
    const page = "reference/Settings.md";
    expect(listBlocks(readPage(page))).toEqual(["settings"]);
    await expectPageMatches(page, renderSettingsReference);
  });

  it("lists every command", async () => {
    const page = "reference/Commands.md";
    const commands = readCommands();
    expect(listBlocks(readPage(page))).toEqual(Object.keys(commands));
    await expectPageMatches(page, (name, current) =>
      renderCommandTable(commands[name as CommandContext], current),
    );
  });

  it("lists every template variable in its group", async () => {
    const page = "reference/Template-variables.md";
    const groups = readTemplateVariables();
    expect(listBlocks(readPage(page))).toEqual([...groups.keys()]);
    await expectPageMatches(page, (name, current) =>
      mergeTable(current, groups.get(name) ?? [], ["Variable", "Becomes"]),
    );
  });

  it("says what each template variable does in a filename pattern", () => {
    const section = readPage("reference/Template-variables.md")
      .split("### Variables in a filename pattern")[1]
      .split("\n#")[0];
    const listed = section.match(/`{{[^}]+}}`/g) ?? [];
    expect([...new Set(listed)].sort()).toEqual(
      [...readTemplateVariables().values()].flat().sort(),
    );
  });
});

describe("generated tables", () => {
  const current =
    "| Command | Action |\n| --- | --- |\n| Old | Gone |\n| Keep | Kept \\| text |";

  it("keeps hand-written text, drops old rows and marks new ones", () => {
    const table = mergeTable(current, ["New", "Keep"], ["Command", "Action"]);
    expect(table).toContain("| Keep | Kept \\| text |");
    expect(table).toContain(`| New | ${MISSING_TEXT} |`);
    expect(table).not.toContain("Old");
  });
});

describe("settings paths in the wiki", () => {
  const paths = readdirSync(WIKI_DIR, { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".md"))
    .flatMap((name) =>
      findSettingsPaths(readPage(name)).map((path) => ({ name, path })),
    );

  it("finds the paths, with their groups and settings", () => {
    expect(
      findSettingsPaths(
        "Go to **Settings → RSS Dashboard → General →\nProxy → Proxy URL**. See [Settings → RSS Dashboard → Tags](x).",
      ),
    ).toEqual([["General", "Proxy", "Proxy URL"], ["Tags"]]);
    expect(paths.length).toBeGreaterThan(50);
    expect(paths.filter(({ path }) => path.length > 1).length).toBeGreaterThan(
      25,
    );
  });

  it("names only pages, groups and settings that the app has", () => {
    const tree = readSettingsTree();
    expect(
      paths
        .filter(({ path }) => !settingsPathExists(tree, path))
        .map(({ name, path }) => `${name}: ${path.join(" → ")}`),
    ).toEqual([]);
  });

  it("rejects a path with an unknown or misplaced name", () => {
    const tree = readSettingsTree();
    expect(settingsPathExists(tree, ["General", "Proxy", "Proxy URL"])).toBe(
      true,
    );
    expect(settingsPathExists(tree, ["General", "Proxy URL"])).toBe(true);
    expect(settingsPathExists(tree, ["Media", "Proxy URL"])).toBe(false);
    expect(settingsPathExists(tree, ["Proxy"])).toBe(false);
  });
});
