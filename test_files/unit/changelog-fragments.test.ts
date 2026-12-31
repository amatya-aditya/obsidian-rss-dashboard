import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  compileFiles,
  compileFragments,
  parseFragment,
  validateFragments,
} from "../../scripts/changelog-fragments.mjs";
import {
  changelogCheckHint,
  validatePullRequest,
} from "../../scripts/check-changelog-pr.mjs";

const issueUrl = (number: number) =>
  `https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/${number}`;
let temporaryDirectory: string | undefined;
const makeFragment = (
  number: number,
  type = "feature",
  body = "- A user-visible change.",
  docs = "docs: none - no page describes this\n",
) => ({
  path: `changelog/${number}-example-change.md`,
  source: `---\ntype: ${type}\nissue: ${issueUrl(number)}\n${docs}---\n\n${body}\n`,
});

describe("changelog fragments", () => {
  afterEach(() => {
    if (temporaryDirectory)
      rmSync(temporaryDirectory, { recursive: true, force: true });
    temporaryDirectory = undefined;
  });

  it("explains that local PR changelog checks inspect committed changes", () => {
    expect(changelogCheckHint(["--base", "origin/dev"])).toContain(
      "compares committed changes between the base and HEAD",
    );
    expect(changelogCheckHint([])).toBeNull();
  });
  it("accepts the supported types and canonical issue URLs", () => {
    expect(
      validateFragments([
        makeFragment(1),
        makeFragment(2, "fix"),
        makeFragment(3, "developer"),
      ]),
    ).toEqual([]);
  });

  it("reports missing, unsupported, malformed, and mismatched fields", () => {
    const parsed = parseFragment(
      "---\ntype: typo\nissue: https://example.com/1\n---\n",
      "changelog/2-bad.md",
    );
    expect(parsed.issues.join(" ")).toContain("unsupported type");
    expect(parsed.issues.join(" ")).toContain("canonical");
    expect(parsed.issues.join(" ")).toContain("does not match");
    expect(
      parseFragment("No frontmatter", "changelog/1-nope.md").issues,
    ).toHaveLength(1);
  });

  it("rejects duplicate active issues", () => {
    expect(
      validateFragments(
        [makeFragment(1), makeFragment(1, "fix")].map((fragment, i) => ({
          ...fragment,
          path: `changelog/1-example-${i}.md`,
        })),
      ).join(" "),
    ).toContain("duplicate active issue URL");
  });

  it("requires a valid changed fragment or the explicit none label", () => {
    expect(
      validatePullRequest({ labels: [], changedFiles: [] }).issues,
    ).toContain(
      "PR must change a valid changelog fragment or carry the changelog: none label.",
    );
    expect(
      validatePullRequest({ labels: ["changelog: none"], changedFiles: [] })
        .issues,
    ).toEqual([]);
    expect(
      validatePullRequest({ labels: [], changedFiles: [makeFragment(9)] })
        .issues,
    ).toEqual([]);
    expect(
      validatePullRequest({
        labels: [],
        changedFiles: [{ ...makeFragment(9), source: "bad" }],
      }).issues,
    ).not.toEqual([]);
  });

  describe("docs field", () => {
    const issuesFor = (docs: string, requireDocs = true) =>
      parseFragment(
        makeFragment(9, "fix", "- A change.", docs).source,
        "changelog/9-example-change.md",
        { requireDocs, wikiPages: new Set(["Settings", "Tags"]) },
      ).issues.join(" ");

    it("accepts wiki pages, or none with a reason", () => {
      expect(issuesFor("docs: Settings\n")).toBe("");
      expect(issuesFor("docs: Settings, Tags\n")).toBe("");
      expect(issuesFor("docs: none - only the build changed\n")).toBe("");
    });

    it("rejects an unknown page, an empty value and none without a reason", () => {
      expect(issuesFor("docs: Setings\n")).toContain('names "Setings"');
      expect(issuesFor("docs: Settings,\n")).toContain('names ""');
      expect(issuesFor("docs:\n", false)).toContain("missing docs");
      expect(issuesFor("docs: none\n")).toContain("needs a reason");
      expect(issuesFor("docs: none -\n")).toContain("needs a reason");
    });

    it("is required for a fragment in a pull request, not for older ones", () => {
      const fragment = makeFragment(9, "fix", "- A change.", "");
      const check = (baseRef: string, headRef: string) =>
        validatePullRequest({
          labels: [],
          changedFiles: [fragment],
          baseRef,
          headRef,
        }).issues.join(" ");
      expect(validateFragments([fragment])).toEqual([]);
      expect(check("dev", "fix/9-example")).toContain("missing docs");
      expect(check("master", "release/2.9.0")).toBe("");
      expect(check("release/3.0.0", "chore/pick")).toBe("");
    });
  });

  it("rejects direct generated changelog edits outside a release PR to master", () => {
    const generatedFile = { path: "CHANGELOG.md", source: "## Unreleased\n" };
    expect(
      validatePullRequest({
        labels: [],
        changedFiles: [generatedFile, makeFragment(10)],
        baseRef: "dev",
        headRef: "feature/example",
      }).issues,
    ).toContain(
      "CHANGELOG.md is generated from changelog fragments; update a fragment instead. Direct edits are allowed only from a release/* branch to master, or together with the fragments that the compiler archived.",
    );
  });

  it("allows direct generated changelog edits from a release branch to master", () => {
    expect(
      validatePullRequest({
        labels: [],
        changedFiles: [{ path: "CHANGELOG.md", source: "## 2.9.0\n" }],
        baseRef: "master",
        headRef: "release/2.9.0",
      }).issues,
    ).toEqual([]);
  });

  it("allows a compiled changelog that comes with its archived fragments", () => {
    const issuesFor = (baseRef: string, headRef: string) =>
      validatePullRequest({
        labels: ["changelog: none"],
        changedFiles: [
          { path: "CHANGELOG.md", source: "## 2.9.0\n" },
          { path: "changelog/archive/2.9.0/9-example.md", source: "" },
        ],
        baseRef,
        headRef,
      }).issues;
    expect(issuesFor("release/2.9.0", "chore/bump")).toEqual([]);
    expect(issuesFor("dev", "chore/sync")).toEqual([]);
  });

  it("compiles entries into the established release sections and removes Unreleased", () => {
    const changelog =
      "## Unreleased\n\n### Features\n\n- Old text\n\n## 2.8.1 - December 4, 2026\n\n- Historical text\n";
    const output = compileFragments(
      "2.9.0",
      "December 5, 2026",
      [makeFragment(1), makeFragment(2, "fix")],
      changelog,
    );
    expect(output).toContain("## 2.9.0 - December 5, 2026");
    expect(output).toContain("### Features\n\n- A user-visible change.");
    expect(output).toContain("### Fixes\n\n- A user-visible change.");
    expect(output).not.toContain("## Unreleased");
    expect(output).toContain("## 2.8.1 - December 4, 2026");
  });

  it("rewrites fragment-root relative links for the generated changelog", () => {
    const fragment = makeFragment(
      4,
      "feature",
      "- Read the [guide](../docs/user/example.md).",
    );
    const output = compileFragments(
      "2.9.0",
      "December 5, 2026",
      [fragment],
      "## Unreleased\n\n## 2.8.1 - December 4, 2026\n",
    );
    expect(fragment.source).toContain("../docs/user/example.md");
    expect(output).toContain("](docs/user/example.md)");
  });

  it("leaves files untouched in dry-run and archives them after compilation", () => {
    const directory = mkdtempSync(join(tmpdir(), "changelog-fragments-"));
    temporaryDirectory = directory;
    const fragmentDirectory = join(directory, "changelog");
    const fragmentPath = join(fragmentDirectory, "1-example-change.md");
    const changelogPath = join(directory, "CHANGELOG.md");
    const fragment = makeFragment(1);
    mkdirSync(fragmentDirectory);
    writeFileSync(fragmentPath, fragment.source);
    writeFileSync(
      changelogPath,
      "## Unreleased\n\n## 2.8.1 - December 4, 2026\n",
    );
    compileFiles({
      version: "2.9.0",
      date: "December 5, 2026",
      directory: fragmentDirectory,
      changelogPath,
      dryRun: true,
    });
    expect(readdirSync(fragmentDirectory)).toContain("1-example-change.md");
    compileFiles({
      version: "2.9.0",
      date: "December 5, 2026",
      directory: fragmentDirectory,
      changelogPath,
    });
    expect(readdirSync(fragmentDirectory)).toEqual(
      expect.arrayContaining(["archive"]),
    );
    expect(readdirSync(join(fragmentDirectory, "archive", "2.9.0"))).toEqual([
      "1-example-change.md",
    ]);
    expect(readFileSync(changelogPath, "utf8")).toContain("### Features");
  });
});
