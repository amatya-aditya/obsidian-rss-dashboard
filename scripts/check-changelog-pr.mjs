import { readFileSync } from "node:fs";
import { parseFragment } from "./changelog-fragments.mjs";

export function validatePullRequest({ labels, changedFiles }) {
  const none = labels.includes("changelog: none");
  const fragments = changedFiles.filter(
    (file) =>
      file.path.startsWith("changelog/") &&
      file.path.endsWith(".md") &&
      !file.path.startsWith("changelog/archive/"),
  );
  const issues = fragments.flatMap(
    (file) => parseFragment(file.source, file.path).issues,
  );
  if (!none && fragments.length === 0) {
    issues.push(
      "PR must change a valid changelog fragment or carry the changelog: none label.",
    );
  }
  return { fragments, issues, none };
}

if (process.argv[1]?.endsWith("check-changelog-pr.mjs")) {
  const paths = (process.env.CHANGELOG_CHANGED_FILES ?? "")
    .split(/\r?\n/)
    .filter(Boolean);
  const changedFiles = paths.map((path) => {
    try {
      return { path, source: readFileSync(path, "utf8") };
    } catch {
      return { path, source: "" };
    }
  });
  const { fragments, issues, none } = validatePullRequest({
    labels: JSON.parse(process.env.CHANGELOG_LABELS ?? "[]"),
    changedFiles,
  });
  if (issues.length) {
    console.error(issues.map((issue) => `- ${issue}`).join("\n"));
    process.exitCode = 1;
  } else if (none) {
    console.log("PR is explicitly marked changelog: none.");
  } else {
    console.log(`PR changes ${fragments.length} changelog fragment(s).`);
  }
}
