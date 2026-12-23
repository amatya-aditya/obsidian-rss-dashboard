import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { isGitCheckout, skipWithoutGit } from "./git-repository.mjs";

const ROOT_DIR = join(import.meta.dirname, "..");
const WIKI_DIR = "docs/user";
/** Durable documents outside the wiki that describe what the code does. */
const DURABLE_DOCS = ["CONTEXT.md", "docs/SECURITY.md"];
const NO_COVERS_PATTERN = /^none\s+-\s+\S/;
const COMMIT_PATTERN = /^[0-9a-f]{7,40}$/;

/** The `verified` and `covers` front matter of a page, with format problems. */
export function parseCoverage(source, filePath) {
  const problem = (reason) => ({ filePath, reason });
  const lines = source.replace(/^\uFEFF/, "").split(/\r?\n/);
  // GitHub shows front matter as a table, so SECURITY.md uses a comment.
  const close = { "---": "---", "<!--": "-->" }[lines[0]];
  const end = close ? lines.indexOf(close, 1) : -1;
  const frontMatter = end < 0 ? [] : lines.slice(1, end);
  const issues = [];

  const valueOf = (key) =>
    frontMatter
      .find((line) => line.startsWith(`${key}:`))
      ?.slice(key.length + 1)
      .trim()
      .replace(/^(["'])(.*)\1$/, "$2");

  const verified = valueOf("verified") ?? "";
  if (!COMMIT_PATTERN.test(verified)) {
    issues.push(problem("`verified` must name a commit on dev"));
  }

  const covers = [];
  const inline = valueOf("covers");
  if (inline === undefined) {
    issues.push(
      problem(
        "missing `covers`; list the source files the page describes, or write `covers: none - <reason>`",
      ),
    );
  } else if (inline === "") {
    const start = frontMatter.findIndex((line) => line.startsWith("covers:"));
    for (const line of frontMatter.slice(start + 1)) {
      if (/^\S/.test(line)) break;
      const item = /^\s+-\s+(\S+)\s*$/.exec(line);
      if (item) covers.push(item[1]);
      else if (line.trim()) {
        issues.push(
          problem(`cannot read this \`covers\` line: ${line.trim()}`),
        );
      }
    }
    if (covers.length === 0) issues.push(problem("`covers` is empty"));
  } else if (!NO_COVERS_PATTERN.test(inline)) {
    issues.push(
      problem("`covers` must be a list of paths, or `none - <reason>`"),
    );
  }

  return { filePath, verified, covers, issues };
}

/** Every page that must declare its coverage, by repo-relative path. */
export function listCoveredDocs(rootDir = ROOT_DIR) {
  const pages = readdirSync(join(rootDir, WIKI_DIR), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((section) =>
      readdirSync(join(rootDir, WIKI_DIR, section.name))
        .filter((name) => name.endsWith(".md"))
        .map((name) => `${WIKI_DIR}/${section.name}/${name}`),
    );
  return [...pages.sort(), ...DURABLE_DOCS];
}

/**
 * Format problems, plus covered paths that name nothing. `kindOf` returns
 * "file", "directory" or null. Paths are compared with git's own spelling, so
 * any other spelling would never match a change.
 */
export function findCoverageIssues(pages, kindOf) {
  return pages.flatMap((page) => [
    ...page.issues,
    ...page.covers
      .filter(
        (path) =>
          /^\.|\\|\/\//.test(path) ||
          kindOf(path) !== (path.endsWith("/") ? "directory" : "file"),
      )
      .map((path) => ({
        filePath: page.filePath,
        reason: `covers ${path}, which is not a file, or a folder ending in "/", relative to the repository`,
      })),
  ]);
}

/** The commits `git log` lists, each with the files it changed. */
function readCommits(git, args) {
  // Without rename detection, a file moved out of a covered folder is listed
  // under its old path too.
  return git([
    "log",
    "--format=commit %H",
    "--name-only",
    "--no-renames",
    ...args,
  ])
    .split(/^commit /m)
    .slice(1)
    .map((block) => {
      const [hash, ...files] = block.split("\n").filter(Boolean);
      return { hash, files };
    });
}

/**
 * What happened after a commit: every later commit with its files, and which
 * pages each one checked, meaning that it changed their `verified` line.
 */
function readHistory(git, since) {
  // On a release branch, this leaves out the cherry-picks of commits that the
  // verified commit on dev already has.
  const range = ["--cherry-pick", "--right-only", `${since}...HEAD`];
  const checks = new Map(
    readCommits(git, ["-G^verified:", ...range, "--", "*.md"]).map(
      ({ hash, files }) => [hash, new Set(files)],
    ),
  );
  return readCommits(git, range).map((commit) => ({
    ...commit,
    checked: checks.get(commit.hash) ?? new Set(),
  }));
}

const isCovered = (file, covers) =>
  covers.some((path) =>
    path.endsWith("/") ? file.startsWith(path) : file === path,
  );

/**
 * The covered files that changed since the page was last checked.
 *
 * A commit that also sets the page's `verified` line does not count: that pull
 * request checked the page against its own code. Counting it would make every
 * such page outdated on merge, because the squash commit's hash is not known
 * while the pull request is open.
 */
export function findChangedCoverage(page, history) {
  const files = history
    .filter(({ checked }) => !checked.has(page.filePath))
    .flatMap((commit) => commit.files)
    .filter((file) => isCovered(file, page.covers));
  return [...new Set(files)].sort();
}

/** One item per page that needs a new check before a release. */
export function findOutdatedDocs(pages, git) {
  const histories = new Map();
  return pages.flatMap((page) => {
    if (page.covers.length === 0) return [];
    if (!histories.has(page.verified)) {
      let history = null;
      try {
        history = readHistory(git, page.verified);
      } catch {
        // The commit is unknown here; reported below for each page.
      }
      histories.set(page.verified, history);
    }
    const history = histories.get(page.verified);
    if (!history) {
      return [
        {
          filePath: page.filePath,
          reason: `verified commit ${page.verified} is not in this checkout; run git fetch origin dev, or correct it`,
        },
      ];
    }
    const changed = findChangedCoverage(page, history);
    return changed.length === 0
      ? []
      : [
          {
            filePath: page.filePath,
            reason: `code changed since ${page.verified}; check the page again and update \`verified\`: ${changed.join(", ")}`,
          },
        ];
  });
}

/**
 * Pages whose `verified` commit is not on dev, such as a commit of a pull
 * request, which is gone after the squash merge. A checkout that cannot tell
 * (no git, a shallow clone, or no origin/dev) reports nothing.
 */
export function findUnknownCommits(pages, git) {
  try {
    if (git(["rev-parse", "--is-shallow-repository"]).trim() !== "false") {
      return [];
    }
    git(["rev-parse", "--verify", "--quiet", "origin/dev^{commit}"]);
  } catch {
    return [];
  }
  const unknown = new Set(
    [...new Set(pages.map((page) => page.verified))].filter((commit) => {
      try {
        git(["merge-base", "--is-ancestor", commit, "origin/dev"]);
        return false;
      } catch {
        return true;
      }
    }),
  );
  return pages
    .filter((page) => unknown.has(page.verified))
    .map((page) => ({
      filePath: page.filePath,
      reason: `verified commit ${page.verified} is not on origin/dev`,
    }));
}

function runGit(args) {
  return execFileSync("git", args, {
    cwd: ROOT_DIR,
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
    stdio: ["ignore", "pipe", "ignore"],
  });
}

function readPages() {
  return listCoveredDocs().map((filePath) =>
    parseCoverage(readFileSync(join(ROOT_DIR, filePath), "utf8"), filePath),
  );
}

/** Format problems, or, when there are none, the pages to check again. */
export function auditDocsCurrent({ history = true } = {}) {
  const pages = readPages();
  const issues = findCoverageIssues(pages, (path) => {
    const stats = statSync(join(ROOT_DIR, path), { throwIfNoEntry: false });
    if (!stats) return null;
    return stats.isDirectory() ? "directory" : "file";
  });
  if (issues.length > 0) return issues;
  return history
    ? findOutdatedDocs(pages, runGit)
    : findUnknownCommits(pages, runGit);
}

function main() {
  // `--validate` also runs without git and in a shallow checkout.
  const history = !process.argv.includes("--validate");
  if (history && !isGitCheckout(ROOT_DIR)) {
    skipWithoutGit("check:docs-current");
    return;
  }
  const issues = auditDocsCurrent({ history });
  if (issues.length === 0) {
    console.log(
      history
        ? "check:docs-current: no covered code changed since the pages were checked."
        : "check:docs-coverage: every page lists the code it covers.",
    );
    return;
  }
  for (const { filePath, reason } of issues) {
    console.error(`- ${filePath}: ${reason}`);
  }
  console.error(
    `\n${issues.length} item(s). See "Keep pages current" in docs/development/wiki-style-guide.md.`,
  );
  process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
