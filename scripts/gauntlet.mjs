// The release gauntlet (#2138): the same run on every release candidate, with a
// pass/fail report. See docs/development/release-gauntlet.md.
//
//   npm run gauntlet -- load [--previous <build folder>] [--build <build folder>]
//     [--runs 5] [--feeds 205] [--articles 40] [--out <folder>] [--exe <Obsidian>] [--port 9444]
//   npm run gauntlet -- tasks --previous <build folder> [--build <folder>] [--out <folder>] [--exe <Obsidian>]
//   npm run gauntlet -- core [--build <folder>] [--out <folder>] [--exe <Obsidian>]
//
// Each run uses new vaults and profiles in a temporary folder and stops only
// the Obsidian that it started.
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  checksPassed,
  formatChecksReport,
  runChecks,
} from "./gauntlet-checks.mjs";
import { DEFAULT_ARTICLES, DEFAULT_FEEDS } from "./gauntlet-feeds.mjs";
import { formatLoadReport, loadPassed, runLoad } from "./gauntlet-load.mjs";
import { DEFAULT_INSTALLER, hashFile } from "./obsidian-profile.mjs";
import { BUILD_FILES } from "./setup-fixture-vault.mjs";

const ROOT_DIR = resolve(import.meta.dirname, "..");
const USAGE =
  "usage: npm run gauntlet -- load|tasks|core [--previous <folder>] [--build <folder>] [--runs <n>] [--feeds <n>] [--articles <n>] [--out <folder>] [--exe <path>] [--port <n>]";

const PARTS = ["load", "tasks", "core"];
const TITLES = { tasks: "user tasks", core: "core Obsidian checks" };

const TEXT_OPTIONS = {
  "--build": "build",
  "--previous": "previous",
  "--out": "out",
  "--exe": "exe",
};
const NUMBER_OPTIONS = {
  "--runs": "runs",
  "--feeds": "feeds",
  "--articles": "articles",
  "--port": "port",
};

export function parseArgs(argv) {
  const [part, ...rest] = argv;
  if (!PARTS.includes(part)) throw new Error(USAGE);
  const options = {
    part,
    build: ROOT_DIR,
    previous: undefined,
    out: undefined,
    exe: DEFAULT_INSTALLER,
    runs: 5,
    feeds: DEFAULT_FEEDS,
    articles: DEFAULT_ARTICLES,
    port: 9444,
  };
  for (let i = 0; i < rest.length; i += 2) {
    const name = rest[i];
    const value = rest[i + 1];
    if (!(name in TEXT_OPTIONS) && !(name in NUMBER_OPTIONS)) {
      throw new Error(`Unknown option "${name}".\n${USAGE}`);
    }
    if (value === undefined) throw new Error(`Option ${name} needs a value.`);
    if (name in TEXT_OPTIONS) {
      options[TEXT_OPTIONS[name]] = value;
      continue;
    }
    const number = Number(value);
    if (!Number.isInteger(number) || number < 1) {
      throw new Error(`${name} must be a positive whole number.`);
    }
    options[NUMBER_OPTIONS[name]] = number;
  }
  if (part === "tasks" && !options.previous) {
    throw new Error("tasks needs --previous: one task upgrades from it.");
  }
  return options;
}

/** The version and the first characters of the `main.js` hash of a build. */
export function describeBuild(folder) {
  const dir = resolve(folder);
  const missing = BUILD_FILES.filter((name) => !existsSync(join(dir, name)));
  if (missing.length > 0) {
    throw new Error(
      `No plugin build in ${dir} (missing ${missing.join(", ")}).`,
    );
  }
  const { version } = JSON.parse(
    readFileSync(join(dir, "manifest.json"), "utf8"),
  );
  return {
    dir,
    version,
    hash: hashFile(join(dir, "main.js")).slice(0, 12),
  };
}

/**
 * A copy of `value` that names no user folder in any of its texts. A report can
 * be shared, and an error can name the folder of a profile or a vault.
 */
export function withoutUserFolders(value) {
  if (typeof value === "string") {
    return value.replace(
      /(?:[A-Za-z]:[\\/]+Users|\/Users|\/home)[\\/]+[^\\/\r\n"'<>|:]+/gi,
      "<user folder>",
    );
  }
  if (Array.isArray(value)) return value.map(withoutUserFolders);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        withoutUserFolders(item),
      ]),
    );
  }
  return value;
}

function git(args) {
  const result = spawnSync("git", args, { cwd: ROOT_DIR, encoding: "utf8" });
  return result.status === 0 ? result.stdout.trim() : null;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const builds = { candidate: describeBuild(options.build) };
  if (options.previous) builds.previous = describeBuild(options.previous);

  if (builds.candidate.dir === ROOT_DIR) {
    const commit = git(["rev-parse", "--short", "HEAD"]);
    const dirty = git(["status", "--porcelain"]) ? " with local changes" : "";
    if (commit) builds.candidate.commit = `${commit}${dirty}`;
  }

  const date = new Date().toISOString();
  const out = resolve(
    options.out ??
      join(
        ROOT_DIR,
        ".agent",
        "gauntlet",
        `${date.slice(0, 19).replace(/:/g, "-")}-${options.part}`,
      ),
  );
  const workDir = mkdtempSync(join(os.tmpdir(), "rss-gauntlet-"));
  let result;
  try {
    result = {
      ...(options.part === "load"
        ? await runLoad({ ...options, workDir, builds })
        : await runChecks({ ...options, out, workDir, builds })),
      builds,
      date,
      machine: {
        cpu: os.cpus()[0]?.model.trim() ?? "unknown",
        threads: os.cpus().length,
        memoryGb: Math.round(os.totalmem() / 1e9),
        os: `${os.type()} ${os.release()}`,
      },
    };
  } finally {
    rmSync(workDir, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 300,
    });
  }

  // The report may be shared, so it names no folder of this computer.
  for (const build of Object.values(builds)) delete build.dir;
  result = withoutUserFolders(result);
  mkdirSync(out, { recursive: true });
  writeFileSync(
    join(out, "result.json"),
    `${JSON.stringify(result, null, 2)}\n`,
  );
  const report =
    options.part === "load"
      ? formatLoadReport(result)
      : formatChecksReport(TITLES[options.part], result);
  writeFileSync(join(out, "report.md"), report);
  console.log(`\n${report}\nWrote ${join(out, "report.md")}`);
  const passed =
    options.part === "load" ? loadPassed(result) : checksPassed(result);
  if (!passed) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
