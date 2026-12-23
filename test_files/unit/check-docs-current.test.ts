import { describe, expect, it } from "vitest";
import {
  findCoverageIssues,
  findOutdatedDocs,
  findUnknownCommits,
  parseCoverage,
} from "../../scripts/check-docs-current.mjs";

const PAGE = "docs/user/concepts/Tags.md";
const SHA = "a39ca281";

const parse = (frontMatter: string) =>
  parseCoverage(`---\n${frontMatter}\n---\n\n# Tags\n`, PAGE);
const reasons = (issues: { reason: string }[]) =>
  issues.map(({ reason }) => reason).join(" ");

describe("parseCoverage", () => {
  it("reads the verified commit and the covered paths", () => {
    const page = parse(
      `type: concept\nverified: ${SHA}\ncovers:\n  - src/a.ts\n  - src/tags/\nsince: 1.0.0`,
    );
    expect(page).toMatchObject({
      verified: SHA,
      covers: ["src/a.ts", "src/tags/"],
      issues: [],
    });
  });

  it("reads the same fields from a comment", () => {
    const page = parseCoverage(
      `<!--\nverified: ${SHA}\ncovers:\n  - src/a.ts\n-->\n\n# Security\n`,
      "docs/SECURITY.md",
    );
    expect(page).toMatchObject({ covers: ["src/a.ts"], issues: [] });
  });

  it("accepts none only with a reason", () => {
    expect(parse(`verified: ${SHA}\ncovers: none - links only`).issues).toEqual(
      [],
    );
    expect(parse(`verified: ${SHA}\ncovers: none`).issues).toHaveLength(1);
  });

  it("reports missing fields and an empty list", () => {
    const missing = reasons(parse("type: concept").issues);
    expect(missing).toContain("`verified`");
    expect(missing).toContain("missing `covers`");
    expect(reasons(parse(`verified: ${SHA}\ncovers:`).issues)).toContain(
      "empty",
    );
  });

  it("reports a line in the list that it cannot read, and reads on", () => {
    const page = parse(
      `verified: ${SHA}\ncovers:\n  - src/a.ts # note\n  - src/b.ts`,
    );
    expect(page.covers).toEqual(["src/b.ts"]);
    expect(reasons(page.issues)).toContain("src/a.ts # note");
  });

  it("reports a path that git would spell differently", () => {
    const page = parse(
      `verified: ${SHA}\ncovers:\n  - ./src/a.ts\n  - src\\a.ts\n  - src/tags\n  - src/tags/`,
    );
    const issues = findCoverageIssues([page], (path: string) =>
      path.includes("tags") ? "directory" : "file",
    );
    expect(issues).toHaveLength(3);
  });

  it("reports a covered path that no longer exists", () => {
    const page = parse(`verified: ${SHA}\ncovers:\n  - src/a.ts\n  - src/b.ts`);
    const issues = findCoverageIssues([page], (path: string) =>
      path === "src/b.ts" ? null : "file",
    );
    expect(reasons(issues)).toContain("covers src/b.ts");
    expect(issues).toHaveLength(1);
  });
});

describe("findOutdatedDocs", () => {
  const page = parse(`verified: ${SHA}\ncovers:\n  - src/a.ts\n  - src/tags/`);
  /** A git stub: `checks` are the commits that changed a `verified` line. */
  const git =
    (commits: string, checks = "") =>
    (args: string[]) =>
      args.includes("-G^verified:") ? checks : commits;

  it("lists a page with the covered files that changed", () => {
    const issues = findOutdatedDocs(
      [page],
      git(
        "commit 1\n\nsrc/a.ts\nsrc/other.ts\n\ncommit 2\n\nsrc/tags/x.ts\nsrc/a.ts\n",
      ),
    );
    expect(issues).toHaveLength(1);
    expect(issues[0].filePath).toBe(PAGE);
    expect(issues[0].reason).toMatch(/: src\/a\.ts, src\/tags\/x\.ts$/);
  });

  it("does not list a page whose covered files did not change", () => {
    expect(
      findOutdatedDocs([page], git("commit 1\n\nsrc/a.ts.bak\nsrc/tagsx.ts\n")),
    ).toEqual([]);
  });

  it("ignores only the commit that checked this page", () => {
    const commits = `commit 1\n\nsrc/a.ts\n${PAGE}\n`;
    expect(
      findOutdatedDocs([page], git(commits, `commit 1\n\n${PAGE}\n`)),
    ).toEqual([]);
    expect(
      findOutdatedDocs([page], git(commits, "commit 1\n\ndocs/other.md\n")),
    ).toHaveLength(1);
  });

  it("reports a verified commit that the checkout does not have", () => {
    const issues = findOutdatedDocs([page], () => {
      throw new Error("unknown revision");
    });
    expect(reasons(issues)).toContain("not in this checkout");
  });
});

describe("findUnknownCommits", () => {
  const page = parse(`verified: ${SHA}\ncovers: none - links only`);
  const git =
    ({ shallow = "false", onDev = true }) =>
    (args: string[]) => {
      if (args[0] === "merge-base" && !onDev) throw new Error("not on dev");
      return args.includes("--is-shallow-repository") ? shallow : "";
    };

  it("reports a verified commit that is not on dev", () => {
    expect(findUnknownCommits([page], git({}))).toEqual([]);
    expect(
      reasons(findUnknownCommits([page], git({ onDev: false }))),
    ).toContain("not on origin/dev");
  });

  it("reports nothing in a shallow checkout", () => {
    expect(
      findUnknownCommits([page], git({ shallow: "true", onDev: false })),
    ).toEqual([]);
  });
});
