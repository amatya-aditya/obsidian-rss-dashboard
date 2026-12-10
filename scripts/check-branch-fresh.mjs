import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { isGitCheckout, skipWithoutGit } from "./git-repository.mjs";

const ROOT_DIR = join(import.meta.dirname, "..");
const DEFAULT_BASE = "origin/dev";
const DEFAULT_REMOTE = "origin";

// Enough commits to see what moved the base without flooding the terminal.
const MAX_LISTED_COMMITS = 10;

/**
 * Turns the two rev-list counts into the report and the exit mapping. Kept pure
 * so the wording is unit-testable without a git checkout.
 *
 * @param {{ base: string, behind: number, ahead: number, subjects?: string[] }} freshness
 * @returns {{ ok: boolean, message: string }}
 */
export function describeFreshness({ base, behind, ahead, subjects = [] }) {
  if (behind === 0) {
    return {
      ok: true,
      message: `HEAD sits on ${base} (0 behind, ${ahead} ahead), so the base has not moved.`,
    };
  }

  const listed = subjects.slice(0, MAX_LISTED_COMMITS);
  const lines = [
    `HEAD is ${behind} commit(s) behind ${base} (${ahead} ahead):`,
    ...listed.map((subject) => `  ${subject}`),
  ];

  if (subjects.length > listed.length) {
    lines.push(`  ... and ${subjects.length - listed.length} more.`);
  }

  lines.push(`Move onto the latest base: git fetch && git rebase ${base}`);
  return { ok: false, message: lines.join("\n") };
}

/**
 * `--base <ref>` picks the comparison ref; `--no-fetch` uses local refs.
 *
 * @param {string[]} argv
 * @returns {{ base: string, fetch: boolean }}
 */
export function parseArgs(argv) {
  const options = { base: DEFAULT_BASE, fetch: true };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--base") {
      options.base = argv[(index += 1)] ?? DEFAULT_BASE;
    } else if (arg === "--no-fetch") {
      options.fetch = false;
    }
  }

  return options;
}

/**
 * `origin/dev` lives on the `origin` remote as `dev`; a bare ref name is
 * fetched from `origin` as-is.
 */
function splitBaseRef(base) {
  const slash = base.indexOf("/");

  if (slash === -1) {
    return { remote: DEFAULT_REMOTE, branch: base };
  }

  return { remote: base.slice(0, slash), branch: base.slice(slash + 1) };
}

function runGit(args) {
  return execFileSync("git", args, {
    cwd: ROOT_DIR,
    encoding: "utf8",
    // No stdin: a fetch that wants credentials must fail fast, not wait.
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

/**
 * Updates the local ref the counts read. The destination is spelled out so a
 * single-branch clone or a rewritten `remote.<name>.fetch` still refreshes the
 * ref being compared instead of only FETCH_HEAD.
 */
function fetchBase(base) {
  const { remote, branch } = splitBaseRef(base);

  try {
    runGit([
      "fetch",
      "--quiet",
      remote,
      `${branch}:refs/remotes/${remote}/${branch}`,
    ]);
    return { ok: true };
  } catch (error) {
    const detail = `${error?.stderr ?? ""}${error?.message ?? ""}`.trim();
    return { ok: false, reason: detail.split(/\r?\n/)[0] || "unknown error" };
  }
}

function hasCommit(ref) {
  try {
    runGit(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
    return true;
  } catch {
    return false;
  }
}

function countCommits(range) {
  return Number(runGit(["rev-list", "--count", range]));
}

function missingSubjects(base) {
  const log = runGit(["log", "--oneline", `HEAD..${base}`]);
  return log ? log.split(/\r?\n/).filter(Boolean) : [];
}

function main() {
  if (!isGitCheckout(ROOT_DIR)) {
    skipWithoutGit("check:branch-fresh");
    return;
  }

  const options = parseArgs(process.argv.slice(2));
  const fetched = options.fetch ? fetchBase(options.base) : { ok: true };

  if (!fetched.ok) {
    console.warn(
      `check:branch-fresh: could not fetch ${options.base} (${fetched.reason}). Using the local ref as the best available answer, so a base that moved may still be reported as current.`,
    );
  }

  if (!hasCommit(options.base)) {
    if (!fetched.ok) {
      console.warn(
        `check:branch-fresh: ${options.base} is not available locally either, so this run cannot say whether the base moved.`,
      );
      return;
    }

    console.error(
      `check:branch-fresh: ${options.base} is not a local git ref, so freshness cannot be checked. Run git fetch origin or pass --base <ref>.`,
    );
    process.exitCode = 1;
    return;
  }

  const { ok, message } = describeFreshness({
    base: options.base,
    behind: countCommits(`HEAD..${options.base}`),
    ahead: countCommits(`${options.base}..HEAD`),
    subjects: missingSubjects(options.base),
  });

  if (ok) {
    console.log(message);
  } else {
    console.error(message);

    // Without a successful fetch the local ref may itself be stale, so the
    // report stands but the run does not fail on an answer it cannot vouch for.
    if (fetched.ok) {
      process.exitCode = 1;
    } else {
      console.warn(
        "check:branch-fresh: the fetch failed, so this report may be out of date; exiting 0 instead of failing the run.",
      );
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
