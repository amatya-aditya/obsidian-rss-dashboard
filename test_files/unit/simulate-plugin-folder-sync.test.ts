import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  MARKER_FILE,
  PLUGIN_DIR as PLUGIN_DIR_PATH,
  setupFixtureVault,
} from "../../scripts/setup-fixture-vault.mjs";
import {
  EXPECTED_RESULT,
  PLUGIN_FOLDER_SYNC_FILES,
  parseArgs,
  simulatePluginFolderSync,
} from "../../scripts/simulate-plugin-folder-sync.mjs";

const PLUGIN_DIR = PLUGIN_DIR_PATH.split("/");
const temporaryDirectories: string[] = [];

function temporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), "rss-dashboard-pf-sync-"));
  temporaryDirectories.push(directory);
  return directory;
}

function fakeBuild(): string {
  const repoRoot = temporaryDirectory();
  writeFileSync(join(repoRoot, "main.js"), "// build\n");
  writeFileSync(join(repoRoot, "styles.css"), "/* build */\n");
  writeFileSync(
    join(repoRoot, "manifest.json"),
    JSON.stringify({ id: "rss-dashboard", version: "9.9.9" }),
  );
  return repoRoot;
}

function pluginFolderVault(): string {
  const target = join(temporaryDirectory(), "first");
  setupFixtureVault({
    repoRoot: fakeBuild(),
    target,
    storage: "plugin-folder",
  });
  return target;
}

function pluginFiles(vault: string): string[] {
  return readdirSync(join(vault, ...PLUGIN_DIR)).sort();
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("simulate-plugin-folder-sync", () => {
  it("pins the four files Obsidian 1.15.1's Sync filter carries (ADR 0056)", () => {
    expect(PLUGIN_FOLDER_SYNC_FILES).toEqual([
      "manifest.json",
      "main.js",
      "styles.css",
      "data.json",
    ]);
  });

  it("copies exactly those files into a bare vault and no data/ folder", () => {
    const first = pluginFolderVault();
    const second = join(temporaryDirectory(), "second");

    simulatePluginFolderSync({ first, second });

    expect(pluginFiles(second)).toEqual([...PLUGIN_FOLDER_SYNC_FILES].sort());
    expect(existsSync(join(second, ...PLUGIN_DIR, "data"))).toBe(false);
    expect(existsSync(join(second, MARKER_FILE))).toBe(false);
    expect(existsSync(join(second, "rss-dashboard-data"))).toBe(false);
    expect(readFileSync(join(second, ...PLUGIN_DIR, "data.json"), "utf8")).toBe(
      readFileSync(join(first, ...PLUGIN_DIR, "data.json"), "utf8"),
    );
  });

  it("turns the plugin on in the second vault without overwriting its own setup", () => {
    const first = pluginFolderVault();
    const second = join(temporaryDirectory(), "second");
    mkdirSync(join(second, ".obsidian"), { recursive: true });
    writeFileSync(
      join(second, ".obsidian", "community-plugins.json"),
      '["other"]',
    );

    simulatePluginFolderSync({ first, second, force: true });

    expect(
      readFileSync(join(second, ".obsidian", "community-plugins.json"), "utf8"),
    ).toBe('["other"]');
    expect(existsSync(join(second, ".obsidian", "app.json"))).toBe(true);
  });

  it("lists the files on a dry run and writes nothing", () => {
    const first = pluginFolderVault();
    const second = join(temporaryDirectory(), "second");
    const lines: string[] = [];

    const result = simulatePluginFolderSync({
      first,
      second,
      dryRun: true,
      log: (line: string) => {
        lines.push(line);
      },
    });

    expect(existsSync(second)).toBe(false);
    expect(result.written).toEqual([]);
    for (const file of PLUGIN_FOLDER_SYNC_FILES) {
      expect(lines.join("\n")).toContain(file);
    }
  });

  it("can be run again to reset the second vault", () => {
    const first = pluginFolderVault();
    const second = join(temporaryDirectory(), "second");
    simulatePluginFolderSync({ first, second });
    writeFileSync(join(second, ...PLUGIN_DIR, "data.json"), "{}");

    expect(() => simulatePluginFolderSync({ first, second })).toThrow(
      /not empty \(pass --force/,
    );
    simulatePluginFolderSync({ first, second, force: true });

    expect(readFileSync(join(second, ...PLUGIN_DIR, "data.json"), "utf8")).toBe(
      readFileSync(join(first, ...PLUGIN_DIR, "data.json"), "utf8"),
    );
  });

  it("refuses a first vault with no marker, or without plugin-folder storage", () => {
    const unmarked = temporaryDirectory();
    const shardV2 = join(temporaryDirectory(), "v2");
    setupFixtureVault({ repoRoot: fakeBuild(), target: shardV2 });
    const second = join(temporaryDirectory(), "second");

    expect(() => simulatePluginFolderSync({ first: unmarked, second })).toThrow(
      /no \.rss-dashboard-fixture-vault\.json marker/,
    );
    expect(() => simulatePluginFolderSync({ first: shardV2, second })).toThrow(
      /shard-v2 storage/,
    );
    expect(existsSync(second)).toBe(false);
  });

  it("refuses a second vault that holds data the filter would not carry", () => {
    const first = pluginFolderVault();
    const second = join(temporaryDirectory(), "second");
    mkdirSync(join(second, ...PLUGIN_DIR, "data"), { recursive: true });

    expect(() => simulatePluginFolderSync({ first, second })).toThrow(
      /would not have delivered/,
    );
  });

  it("refuses any non-empty folder, a vault or not, unless forced", () => {
    const first = pluginFolderVault();
    const second = temporaryDirectory();
    writeFileSync(join(second, "notes.txt"), "keep me");

    expect(() => simulatePluginFolderSync({ first, second })).toThrow(
      /not empty \(pass --force/,
    );
    const openedVault = temporaryDirectory();
    mkdirSync(join(openedVault, ".obsidian"));
    expect(() =>
      simulatePluginFolderSync({ first, second: openedVault }),
    ).toThrow(/not empty \(pass --force/);
    expect(() => simulatePluginFolderSync({ first, second: first })).toThrow(
      /overlaps the first vault/,
    );

    simulatePluginFolderSync({ first, second, force: true });
    expect(readFileSync(join(second, "notes.txt"), "utf8")).toBe("keep me");
  });

  it("prints a runnable command to open the second vault", () => {
    const first = pluginFolderVault();
    const second = join(temporaryDirectory(), "second");
    const lines: string[] = [];

    simulatePluginFolderSync({
      first,
      second,
      log: (line: string) => {
        lines.push(line);
      },
    });

    const output = lines.join("\n");
    expect(output).toContain(
      `npm run fixture:drive -- --profile <profile> --vault "${resolve(second)}"`,
    );
    expect(output).toContain(`--expect-vault "${resolve(second)}"`);
  });

  it("names the dashboard banner as the expected result", () => {
    expect(EXPECTED_RESULT).toContain("This device has no feed data");
  });
});

describe("simulate-plugin-folder-sync arguments", () => {
  it("reads the second vault and options", () => {
    expect(
      parseArgs(["../second", "--vault", "../first", "--dry-run", "--force"]),
    ).toEqual({
      second: "../second",
      vault: "../first",
      dryRun: true,
      force: true,
      help: false,
    });
  });

  it("rejects a missing vault, an unknown option, or an extra argument", () => {
    expect(() => parseArgs([])).toThrow(/Name the second vault/);
    expect(() => parseArgs(["a", "--bogus"])).toThrow(/Unknown option/);
    expect(() => parseArgs(["a", "b"])).toThrow(/Unexpected extra argument/);
    expect(() => parseArgs(["a", "--vault"])).toThrow(/needs a folder/);
  });
});
