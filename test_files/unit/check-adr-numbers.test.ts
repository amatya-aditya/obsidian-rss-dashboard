import { describe, expect, it } from "vitest";
import { findAdrNumberConflicts } from "../../scripts/check-adr-numbers.mjs";

const conflicts = findAdrNumberConflicts as (
  local: string[],
  base?: string[],
) => string[];

describe("findAdrNumberConflicts()", () => {
  it("accepts unique numbers and ignores non-ADR files", () => {
    expect(
      conflicts(["0001-a.md", "0002-b.md", "README.md", "POLICY.md"]),
    ).toEqual([]);
  });

  it("reports two ADRs with one number in this tree", () => {
    expect(conflicts(["0056-a.md", "0056-b.md"])).toEqual([
      "ADR 0056 is used by 0056-a.md and 0056-b.md.",
    ]);
  });

  it("reports a number the base branch gave to a different ADR", () => {
    expect(
      conflicts(["0056-mine.md"], ["0056-theirs.md", "0055-old.md"]),
    ).toEqual([
      "ADR 0056 is 0056-theirs.md on the base branch, but 0056-mine.md here. Renumber 0056-mine.md.",
    ]);
  });

  it("accepts an ADR that the base branch also has", () => {
    expect(conflicts(["0056-same.md"], ["0056-same.md"])).toEqual([]);
  });
});
