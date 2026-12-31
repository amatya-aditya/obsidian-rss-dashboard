import { describe, expect, it } from "vitest";
import {
  describeFreshness,
  fetchArgs,
  parseArgs,
} from "../../scripts/check-branch-fresh.mjs";

function subjects(count: number) {
  return Array.from(
    { length: count },
    (_, index) => `abc12${index} fix: change number ${index}`,
  );
}

describe("describeFreshness", () => {
  it("is ok and reports the ahead count when the base has not moved", () => {
    const report = describeFreshness({
      base: "origin/dev",
      behind: 0,
      ahead: 3,
      subjects: [],
    });

    expect(report.ok).toBe(true);
    expect(report.message).toContain("origin/dev");
    expect(report.message).toContain("0 behind");
    expect(report.message).toContain("3 ahead");
    expect(report.message.split("\n")).toHaveLength(1);
  });

  it("names the ref, the count, and the missing commits when behind", () => {
    const report = describeFreshness({
      base: "origin/dev",
      behind: 2,
      ahead: 1,
      subjects: ["abc1234 fix: first change", "def5678 fix: second change"],
    });

    expect(report.ok).toBe(false);
    expect(report.message).toContain("2 commit(s) behind origin/dev");
    expect(report.message).toContain("1 ahead");
    expect(report.message).toContain("abc1234 fix: first change");
    expect(report.message).toContain("def5678 fix: second change");
    expect(report.message).toContain("git fetch && git rebase origin/dev");
  });

  it("lists at most ten missing commits and counts the rest", () => {
    const report = describeFreshness({
      base: "origin/upstream-dev",
      behind: 14,
      ahead: 0,
      subjects: subjects(14),
    });

    expect(report.ok).toBe(false);
    expect(report.message).toContain("14 commit(s) behind origin/upstream-dev");
    expect(report.message).toContain("... and 4 more.");

    const listed = report.message
      .split("\n")
      .filter((line) => line.startsWith("  abc12"));
    expect(listed).toHaveLength(10);
    expect(report.message).not.toContain("abc1210");
    expect(report.message).toContain(
      "git fetch && git rebase origin/upstream-dev",
    );
  });
});

describe("parseArgs", () => {
  it("defaults to origin/dev with a fetch", () => {
    expect(parseArgs([])).toEqual({ base: "origin/dev", fetch: true });
  });

  it("reads --base", () => {
    expect(parseArgs(["--base", "origin/main"])).toEqual({
      base: "origin/main",
      fetch: true,
    });
  });

  it("reads --no-fetch", () => {
    expect(parseArgs(["--no-fetch"])).toEqual({
      base: "origin/dev",
      fetch: false,
    });
    expect(parseArgs(["--base", "upstream/dev", "--no-fetch"])).toEqual({
      base: "upstream/dev",
      fetch: false,
    });
  });

  it("rejects a missing value, a bare branch name, and an unknown flag", () => {
    expect(() => parseArgs(["--base"])).toThrow(/needs a ref/);
    expect(() => parseArgs(["--base", "--no-fetch"])).toThrow(/needs a ref/);
    // A bare name would compare the local branch, which no fetch can update.
    expect(() => parseArgs(["--base", "dev"])).toThrow(/remote ref/);
    expect(() => parseArgs(["--no-fetchh"])).toThrow(/unknown argument/);
  });
});

describe("check-branch-fresh fetch arguments", () => {
  it("fetches the base without pruning the remote-tracking refs", () => {
    // `fetch.prune=true` is common, and a pruning refspec fetch deletes
    // refs/remotes/origin/dev — the ref this command reads.
    expect(fetchArgs("origin/dev")).toEqual([
      "fetch",
      "--no-prune",
      "--quiet",
      "origin",
      "dev:refs/remotes/origin/dev",
    ]);
    expect(fetchArgs("origin/release/2.8.1")).toContain(
      "release/2.8.1:refs/remotes/origin/release/2.8.1",
    );
  });
});
