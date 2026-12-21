// Fails when two ADRs share a number, in this tree or against the base branch.
// A branch that numbers its ADR while another ADR lands on the base takes the
// same number; this catches it before the PR does.
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { isGitCheckout } from "./git-repository.mjs";

const ROOT_DIR = join(import.meta.dirname, "..");
const ADR_DIR = "docs/adr";
const ADR_FILE = /^(\d{4})-.+\.md$/;
const DEFAULT_BASE = "origin/dev";

/**
 * @param {string[]} localFiles ADR file names in this tree
 * @param {string[]} baseFiles ADR file names on the base branch
 * @returns {string[]} one message per conflict
 */
export function findAdrNumberConflicts(localFiles, baseFiles = []) {
  const byNumber = new Map();
  for (const name of localFiles) {
    const number = ADR_FILE.exec(name)?.[1];
    if (number) byNumber.set(number, [...(byNumber.get(number) ?? []), name]);
  }
  const problems = [];
  for (const [number, names] of byNumber) {
    if (names.length > 1) {
      problems.push(`ADR ${number} is used by ${names.join(" and ")}.`);
    }
  }
  const local = new Set(localFiles);
  for (const name of baseFiles) {
    const number = ADR_FILE.exec(name)?.[1];
    if (!number || local.has(name)) continue;
    const clash = byNumber.get(number);
    if (clash && clash.length === 1) {
      problems.push(
        `ADR ${number} is ${name} on the base branch, but ${clash[0]} here. Renumber ${clash[0]}.`,
      );
    }
  }
  return problems;
}

function baseAdrFiles(base) {
  try {
    return execFileSync(
      "git",
      ["ls-tree", "--name-only", base, `${ADR_DIR}/`],
      { cwd: ROOT_DIR, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    )
      .split("\n")
      .filter(Boolean)
      .map((path) => path.slice(path.lastIndexOf("/") + 1));
  } catch {
    return [];
  }
}

function main() {
  const base = process.argv[2] === "--base" ? process.argv[3] : DEFAULT_BASE;
  const local = readdirSync(join(ROOT_DIR, ADR_DIR));
  const problems = findAdrNumberConflicts(
    local,
    isGitCheckout(ROOT_DIR) ? baseAdrFiles(base) : [],
  );
  if (problems.length > 0) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
  console.log(`ADR numbers are unique (${local.length} file(s) checked).`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
