import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { parseFragment } from "./changelog-fragments.mjs";

export function validatePullRequest({
  labels,
  changedFiles,
  baseRef = "",
  headRef = "",
}) {
  const none = labels.includes("changelog: none");
  const generatedChangelogFiles = changedFiles.filter(
    (file) => file.path === "CHANGELOG.md",
  );
  // Compiling a release archives its fragments, so a generated changelog that
  // arrives with archived fragments is a release PR, or a release merged back.
  const isCompiledRelease = changedFiles.some((file) =>
    file.path.startsWith("changelog/archive/"),
  );
  const isReleaseBranch =
    baseRef === "master" && headRef.startsWith("release/");
  const fragments = changedFiles.filter(
    (file) =>
      file.path.startsWith("changelog/") &&
      file.path.endsWith(".md") &&
      !file.path.startsWith("changelog/archive/"),
  );
  const issues = generatedChangelogFiles.flatMap(() =>
    isReleaseBranch || isCompiledRelease
      ? []
      : [
          "CHANGELOG.md is generated from changelog fragments; update a fragment instead. Direct edits are allowed only from a release/* branch to master, or together with the fragments that the compiler archived.",
        ],
  );
  issues.push(
    ...fragments.flatMap(
      (file) =>
        parseFragment(file.source, file.path, {
          // Release branches carry picks of fragments that dev already checked.
          requireDocs: !isReleaseBranch && !baseRef.startsWith("release/"),
        }).issues,
    ),
  );
  if (!none && fragments.length === 0 && !isReleaseBranch) {
    issues.push(
      "PR must change a valid changelog fragment or carry the changelog: none label.",
    );
  }
  return { fragments, issues, none };
}

/**
 * The changed paths the gate reads. CI passes them through
 * `CHANGELOG_CHANGED_FILES`; locally `--base <ref>` derives them with git so
 * the same rule runs before pushing without shell plumbing.
 */
function changedPathsFromArgs(argv) {
  const baseFlag = argv.indexOf("--base");
  if (baseFlag === -1) {
    return (process.env.CHANGELOG_CHANGED_FILES ?? "")
      .split(/\r?\n/)
      .filter(Boolean);
  }
  const base = argv[baseFlag + 1];
  if (!base) {
    throw new Error("--base needs a git ref, for example origin/dev.");
  }
  return execFileSync("git", ["diff", "--name-only", `${base}...HEAD`], {
    encoding: "utf8",
  })
    .split(/\r?\n/)
    .filter(Boolean);
}

export function changelogCheckHint(argv) {
  return argv.includes("--base")
    ? "This check compares committed changes between the base and HEAD; stage and commit the changelog fragment before running it."
    : null;
}

if (process.argv[1]?.endsWith("check-changelog-pr.mjs")) {
  const args = process.argv.slice(2);
  const paths = changedPathsFromArgs(args);
  // A deleted fragment has no source left to validate.
  const changedFiles = paths
    .filter((path) => existsSync(path))
    .map((path) => ({ path, source: readFileSync(path, "utf8") }));
  const { fragments, issues, none } = validatePullRequest({
    labels: JSON.parse(process.env.CHANGELOG_LABELS ?? "[]"),
    changedFiles,
    baseRef: process.env.CHANGELOG_BASE_REF,
    headRef: process.env.CHANGELOG_HEAD_REF,
  });
  if (issues.length) {
    console.error(issues.map((issue) => `- ${issue}`).join("\n"));
    const hint = changelogCheckHint(args);
    if (hint) console.error(hint);
    process.exitCode = 1;
  } else if (none) {
    console.log("PR is explicitly marked changelog: none.");
  } else {
    console.log(`PR changes ${fragments.length} changelog fragment(s).`);
  }
}
