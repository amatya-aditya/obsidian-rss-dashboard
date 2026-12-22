// Ties a test-evidence screenshot to the source it shows (#2097).
//
// obsidian-cdp.mjs calls recordShot for every capture saved under
// `.agent/test-evidence/`; the pr-screenshots formatter calls checkCapture
// before it puts an "after" image in a pull request.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { env } from "node:process";

import { compareFixtureBuild } from "./obsidian-profile.mjs";

/** Everything that decides what main.js and styles.css contain. */
const BUILD_INPUTS = [
  "src",
  "main.ts",
  "esbuild.config.mjs",
  "tsconfig.json",
  "package-lock.json",
];

const MANIFEST = "manifest.json";

/**
 * The entry fields this module owns, in the order they are written. A retake
 * replaces all of them; any other field is the agent's and is kept.
 */
const TOOL_FIELDS = [
  "capturedAt",
  "commit",
  "dirty",
  "sourceFingerprint",
  "mainJsSha256",
  "buildMatchesRepo",
  "unverified",
  "viewport",
  "obsidianVersion",
  "theme",
  "profile",
];

function git(repo, args, input) {
  // Inside a hook, git exports GIT_DIR and friends, which would override `cwd`.
  const cleanEnv = Object.fromEntries(
    Object.entries(env).filter(([key]) => !key.startsWith("GIT_")),
  );
  const result = spawnSync("git", args, {
    cwd: repo,
    env: cleanEnv,
    input,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) {
    const reason = result.error?.message ?? result.stderr.trim();
    throw new Error(`git ${args[0]} failed: ${reason}`);
  }
  return result.stdout;
}

/**
 * Identifies the shipped source by content: the working tree, uncommitted edits
 * included, or a commit when `ref` is given. Both sides use git's own blob
 * hashes, so committing an edit or checking it out with other line endings
 * leaves the fingerprint unchanged.
 *
 * @param {{ repo: string, ref?: string }} input
 */
export function sourceFingerprint({ repo, ref }) {
  let blobs;
  if (ref) {
    blobs = git(repo, ["ls-tree", "-r", "-z", ref, "--", ...BUILD_INPUTS])
      .split("\0")
      .filter(Boolean)
      .map((line) => {
        const [meta, path] = line.split("\t");
        return `${path} ${meta.split(" ")[2]}`;
      });
  } else {
    const listed = git(repo, [
      "ls-files",
      "-z",
      "--cached",
      "--others",
      "--exclude-standard",
      "--",
      ...BUILD_INPUTS,
    ]);
    // A deleted but uncommitted file is still listed.
    const paths = [...new Set(listed.split("\0"))].filter(
      (path) => path && existsSync(join(repo, path)),
    );
    const hashes = git(
      repo,
      ["hash-object", "--stdin-paths"],
      paths.map((path) => `${path}\n`).join(""),
    ).split("\n");
    blobs = paths.map((path, index) => `${path} ${hashes[index]}`);
  }
  return createHash("sha256").update(blobs.sort().join("\n")).digest("hex");
}

/** Whether a file sits under a `.agent/test-evidence/` folder. */
export function isEvidencePath(path) {
  return /[\\/]\.agent[\\/]test-evidence[\\/]/.test(resolve(path));
}

function readManifest(path) {
  if (!existsSync(path)) return {};
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(`${path} is not valid JSON: ${error.message}`);
  }
  const isObject = (value) =>
    value !== null && typeof value === "object" && !Array.isArray(value);
  if (!isObject(manifest) || !isObject(manifest.captures ?? {})) {
    throw new Error(
      `${path} is not in the expected format: "captures" must be an object keyed by file name. Rename the file and retake the capture.`,
    );
  }
  return manifest;
}

/** Finds a capture's manifest and its entry there, which may not exist yet. */
function openEntry(path) {
  const file = resolve(path);
  const manifestPath = join(dirname(file), MANIFEST);
  const manifest = readManifest(manifestPath);
  const name = basename(file);
  const stored = manifest.captures?.[name];
  // Manifests written by hand used the scenario text as the whole entry.
  const entry = typeof stored === "string" ? { scenario: stored } : stored;
  const save = (next) => {
    const captures = { ...manifest.captures, [name]: next };
    writeFileSync(
      manifestPath,
      `${JSON.stringify({ ...manifest, captures }, null, 2)}\n`,
    );
  };
  return { entry, save };
}

/** Why the vault's build cannot stand for the repo's, or undefined. */
function buildProblem(rows) {
  if (!rows) return "the open vault could not be identified";
  const reasons = {
    "no-repo-build": "has not been built in this checkout",
    "not-copied": "is missing from the vault",
    stale: "in the vault differs from this checkout's build",
  };
  const problems = rows
    .filter((row) => row.state !== "match")
    .map((row) => `${row.name} ${reasons[row.state]}`);
  return problems.length > 0 ? problems.join("; ") : undefined;
}

/** What the agent added to an entry, such as `scenario`. */
function agentFields(entry = {}) {
  return Object.fromEntries(
    Object.entries(entry).filter(([key]) => !TOOL_FIELDS.includes(key)),
  );
}

/**
 * Clears what the tool recorded about a capture that is about to be replaced, so
 * the old entry cannot vouch for the new image if recording it then fails.
 *
 * @param {string} path
 */
export function forgetShot(path) {
  const { entry, save } = openEntry(path);
  if (entry) save(agentFields(entry));
}

/**
 * Adds or replaces the manifest entry of a capture that was just written. Text
 * the agent added, such as `scenario`, survives a retake.
 *
 * @param {string} path
 * @param {{ repo: string, vault?: string, viewport?: string, obsidianVersion?: string, theme?: string, profile?: string }} details
 */
export function recordShot(
  path,
  { repo, vault, profile, viewport, obsidianVersion, theme },
) {
  const { entry: previous, save } = openEntry(path);
  const build = vault ? compareFixtureBuild({ repo, vault }) : undefined;
  const unverified = buildProblem(build);
  const recorded = {
    capturedAt: new Date().toISOString(),
    commit: git(repo, ["rev-parse", "HEAD"]).trim(),
    dirty: git(repo, ["status", "--porcelain"]) !== "",
    sourceFingerprint: sourceFingerprint({ repo }),
    mainJsSha256: build?.find((row) => row.name === "main.js")?.fixture,
    buildMatchesRepo: unverified === undefined,
    unverified,
    viewport,
    obsidianVersion,
    theme,
    // The name only: a profile's full path is personal.
    profile: profile ? basename(resolve(profile)) : undefined,
  };
  const entry = agentFields(previous);
  for (const field of TOOL_FIELDS) entry[field] = recorded[field];
  save(entry);
  return entry;
}

/**
 * Why a capture cannot stand for the commit at `HEAD`, or undefined when it can.
 *
 * @param {string} path
 * @param {string} repo
 */
export function checkCapture(path, repo) {
  let entry;
  try {
    ({ entry } = openEntry(path));
  } catch (error) {
    return error.message;
  }
  if (!entry?.sourceFingerprint) {
    return `it has no entry with a source fingerprint in the ${MANIFEST} beside it`;
  }
  if (entry.unverified) {
    return `its build is unverified: ${entry.unverified}`;
  }
  if (entry.sourceFingerprint === sourceFingerprint({ repo, ref: "HEAD" })) {
    return undefined;
  }
  return entry.sourceFingerprint === sourceFingerprint({ repo })
    ? "it shows source edits that are not committed yet; commit them first"
    : `the shipped source changed since it was captured at ${String(entry.commit).slice(0, 8)}`;
}

/** The repository root containing `dir`. */
export function repositoryRoot(dir) {
  return git(dir, ["rev-parse", "--show-toplevel"]).trim();
}
