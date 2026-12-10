import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { isGitCheckout, skipWithoutGit } from "./git-repository.mjs";

const ROOT_DIR = join(import.meta.dirname, "..");
const DEFAULT_BASE = "origin/dev";
const DEFAULT_REMOTE = "origin";
const USAGE =
  "usage: node scripts/check-branch-fresh.mjs [--base <remote>/<branch>] [--no-fetch]";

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

  lines.push(
    `Move onto the latest base if this branch tracks it: git fetch && git rebase ${base}`,
  );
  return { ok: false, message: lines.join("\n") };
}

/**
 * `--base <ref>` picks the comparison ref; `--no-fetch` uses local refs. The ref
 * must carry a remote prefix, because a bare branch name compares the local
 * branch — which a fetch can never update — and would report an all-clear from a
 * stale ref, the failure this command exists to catch.
 *
 * @param {string[]} argv
 * @returns {{ base: string, fetch: boolean }}
 */
export function parseArgs(argv) {
  const options = { base: DEFAULT_BASE, fetch: true };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--no-fetch") {
      options.fetch = false;
      continue;
    }
    if (arg === "--base") {
      const value = argv[(index += 1)];
      if (value === undefined || value.startsWith("--")) {
        throw new Error(`--base needs a ref, for example origin/dev
${USAGE}`);
      }
      if (!value.includes("/")) {
        throw new Error(
          `--base needs a remote ref, for example origin/${value} — a bare branch name compares the local branch, which no fetch can update
${USAGE}`,
        );
      }
      options.base = value;
      continue;
    }
    throw new Error(`unknown argument: ${arg}
${USAGE}`);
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
export function fetchArgs(base) {
  const { remote, branch } = splitBaseRef(base);
  return [
    "fetch",
    // `--no-prune` because `fetch.prune=true` (a common global setting) makes a
    // refspec fetch delete the very remote-tracking ref this command compares.
    "--no-prune",
    "--quiet",
    remote,
    `${branch}:refs/remotes/${remote}/${branch}`,
  ];
}

function fetchBase(base) {
  try {
    runGit(fetchArgs(base));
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

  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`check:branch-fresh: ${error.message}`);
    process.exitCode = 1;
    return;
  }

  const fetched = options.fetch ? fetchBase(options.base) : { ok: true };
  const baseKnown = hasCommit(options.base);

  if (!baseKnown && !options.fetch) {
    console.error(
      `check:branch-fresh: ${options.base} is not a local git ref. Run git fetch origin or pass --base <remote>/<branch>.`,
    );
    process.exitCode = 1;
    return;
  }

  if (!baseKnown) {
    // A fetch that reports success but leaves the ref missing has not answered
    // the question, so say so instead of blaming a ref the user did not touch.
    console.warn(
      `check:branch-fresh: ${options.base} is not available even after fetching${
        fetched.ok ? "" : ` (${fetched.reason})`
      }, so this run cannot say whether the base moved.`,
    );
    return;
  }

  if (!fetched.ok) {
    console.warn(
      `check:branch-fresh: could not fetch ${options.base} (${fetched.reason}). Using the local ref as the best available answer, so a base that moved may still be reported as current.`,
    );
  }

  const { ok, message } = describeFreshness({
    base: options.base,
    behind: countCommits(`HEAD..${options.base}`),
    ahead: countCommits(`${options.base}..HEAD`),
    subjects: missingSubjects(options.base),
  });

  if (ok) {
    console.log(message);
    return;
  }

  console.error(message);

  // Without a successful fetch the local ref may itself be stale, so the report
  // stands but the run does not fail on an answer it cannot vouch for.
  if (fetched.ok) {
    process.exitCode = 1;
  } else {
    console.warn(
      "check:branch-fresh: the fetch failed, so this report may be out of date; exiting 0 instead of failing the run.",
    );
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
