import { describe, expect, it } from "vitest";
import {
  getReleaseNote,
  getReleaseNoteForVersion,
  releaseLineOf,
} from "../../../src/release-notes";

describe("releaseLineOf", () => {
  it("reads the major.minor line from a full version", () => {
    expect(releaseLineOf("2.7.0")).toBe("2.7");
  });

  it("counts a prerelease as its release line", () => {
    expect(releaseLineOf("2.7.0-beta.1")).toBe("2.7");
  });

  it("returns null for a value that is not a version", () => {
    expect(releaseLineOf("not-a-version")).toBeNull();
    expect(releaseLineOf("")).toBeNull();
  });
});

describe("getReleaseNoteForVersion", () => {
  it("resolves a patch release to its release line's note", () => {
    const note = getReleaseNoteForVersion("2.7.1");

    expect(note).toBe(getReleaseNote("2.7"));
    expect(note?.trim().length).toBeGreaterThan(0);
  });

  it("prefers an exact patch note over the release line note", () => {
    const note = getReleaseNoteForVersion("2.7.1", {
      releaseLine: { "2.7": "line note" },
      exactVersion: { "2.7.1": "patch note" },
    });

    expect(note).toBe("patch note");
  });

  it("returns null when the release line has no note", () => {
    expect(getReleaseNoteForVersion("9.9.0")).toBeNull();
  });

  it("resolves the 3.0 development marker to the 3.0 note", () => {
    const note = getReleaseNoteForVersion("3.0.0-dev");

    expect(note).toBe(getReleaseNote("3.0"));
    expect(note).toContain("1.13.4");
  });
});
