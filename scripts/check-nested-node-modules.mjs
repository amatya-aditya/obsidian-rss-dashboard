// Guard: `node_modules` must be a usable install, not just a path that exists.
//
// Runs as `npm run check:node-modules`, from `check:compliance`, so
// `npm run build:validated`, the pre-commit hook, and CI all run it.
//
// Two states it refuses, both of which otherwise surface far from their cause:
//
// 1. A nested `node_modules` (issue #1637). It is a partial second install,
//    usually left by an `npm install` or `npm ci` run through a worktree's
//    `node_modules` junction. It puts a second copy of jsdom in play, and jsdom
//    refuses to move a node between windows built by different copies. The
//    cross-window unit tests then fail with `Failed to execute 'appendChild' on
//    'Node'`, which reads as a bug in the tests rather than in the install.
// 2. A `node_modules` link whose target holds no packages. Worktrees link the
//    main checkout's install, so an emptied main install leaves every worktree
//    with a `node_modules` that resolves but cannot run anything, and the next
//    command fails as `Cannot find package 'vitest'` from a Vite temp folder.
//
// Every worktree junctions its `node_modules` to the main checkout's, so both
// states are reached through the junction and one stray or missing copy shows up
// everywhere.

import { existsSync, lstatSync, readlinkSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT_DIR = join(import.meta.dirname, "..");

/**
 * The package that proves a linked install holds packages. Every command that
 * runs the suite needs `vitest`, so its absence is the cheapest reliable signal;
 * this is a canary for "the install has content", not a rule about vitest.
 */
export const INSTALL_CANARY = join("vitest", "package.json");

/** The canary as prose, spelled with a slash whatever the platform uses. */
const CANARY_LABEL = "vitest/package.json";

/**
 * Returns the nested `node_modules` paths under `rootDir`, or an empty array.
 *
 * @param {string} rootDir
 * @returns {string[]}
 */
export function findNestedNodeModules(rootDir) {
  const nested = join(rootDir, "node_modules", "node_modules");
  return existsSync(nested) ? [nested] : [];
}

/**
 * Returns the link and target of a `node_modules` link that has no install
 * behind it, or undefined when the install is absent, real, or sound.
 *
 * An absent `node_modules` is not a fault: a fresh worktree links it later (see
 * "Worktree dependencies" in AGENTS.md).
 *
 * @param {string} rootDir
 * @returns {{ link: string, target: string, reason: "empty" | "missing" } | undefined}
 */
export function findEmptyLinkedNodeModules(rootDir) {
  const link = join(rootDir, "node_modules");
  let stats;
  try {
    stats = lstatSync(link);
  } catch {
    return undefined;
  }
  if (!stats.isSymbolicLink()) return undefined;

  // A junction stores an absolute path, a symlink may store a relative one.
  const target = resolve(dirname(link), readlinkSync(link));
  if (existsSync(join(target, INSTALL_CANARY))) return undefined;

  return {
    link,
    target,
    reason: existsSync(target) ? "empty" : "missing",
  };
}

/**
 * @param {string[]} nestedPaths
 * @returns {string}
 */
export function formatNestedNodeModulesMessage(nestedPaths) {
  return [
    ...nestedPaths.map((path) => `Nested node_modules found: ${path}`),
    "",
    "It is a partial second install. It loads a second copy of jsdom, and the",
    "cross-window unit tests then fail with \"Failed to execute 'appendChild' on",
    "'Node': parameter 1 is not of type 'Node'\".",
    "",
    "Delete the nested directory itself (not the node_modules junction above",
    "it). Do not run `npm install` or `npm ci` through a worktree's",
    "node_modules junction; see 'Worktree dependencies' in AGENTS.md.",
  ].join("\n");
}

/**
 * @param {{ link: string, target: string, reason: "empty" | "missing" }} problem
 * @returns {string}
 */
export function formatEmptyLinkedNodeModulesMessage({ link, target, reason }) {
  return [
    `node_modules links to an install that is not usable: ${link}`,
    reason === "missing"
      ? `The link target does not exist: ${target}`
      : `The link target has no ${CANARY_LABEL}, so its dev dependencies are missing: ${target}`,
    "",
    "Anything that needs dependencies fails with `Cannot find package 'vitest'`.",
    "",
    `Install the target: run \`npm ci\` in ${dirname(target)}, or remove the link`,
    "and run `npm ci` in this worktree. Do not run `npm ci` through the link: it",
    "rewrites the target's packages. See 'Worktree dependencies' in AGENTS.md.",
  ].join("\n");
}

/**
 * The verdict for one repository root. `ok` is the only thing the exit status
 * follows, so it is asserted directly rather than through `main()`.
 *
 * @param {string} rootDir
 * @returns {{
 *   nested: string[],
 *   emptyLink: { link: string, target: string, reason: "empty" | "missing" } | undefined,
 *   ok: boolean,
 * }}
 */
export function checkNodeModules(rootDir) {
  const nested = findNestedNodeModules(rootDir);
  const emptyLink = findEmptyLinkedNodeModules(rootDir);
  return {
    nested,
    emptyLink,
    ok: nested.length === 0 && emptyLink === undefined,
  };
}

/**
 * The failure messages for a verdict, in print order. Empty when `ok`.
 *
 * @param {{
 *   nested: string[],
 *   emptyLink: { link: string, target: string, reason: "empty" | "missing" } | undefined,
 * }} verdict
 * @returns {string[]}
 */
export function formatNodeModulesFailure({ nested, emptyLink }) {
  const messages = [];
  if (nested.length > 0) messages.push(formatNestedNodeModulesMessage(nested));
  if (emptyLink !== undefined) {
    messages.push(formatEmptyLinkedNodeModulesMessage(emptyLink));
  }
  return messages;
}

function main() {
  const verdict = checkNodeModules(ROOT_DIR);
  if (verdict.ok) return;

  for (const [index, message] of formatNodeModulesFailure(verdict).entries()) {
    if (index > 0) console.error("");
    console.error(message);
  }
  process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
