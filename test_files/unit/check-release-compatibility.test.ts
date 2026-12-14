import { describe, expect, it } from "vitest";
import {
  DEV_VERSION_MARKER,
  findBranchPolicyViolations,
  findReleaseCompatibilityViolations,
  minimumAppVersionFor,
} from "../../scripts/check-release-compatibility.mjs";

describe("support floor by release line", () => {
  it("keeps the 1.8.7 floor for releases below 3.0", () => {
    expect(minimumAppVersionFor("2.9.0")).toBe("1.8.7");
    expect(minimumAppVersionFor("2.9.0-beta.2")).toBe("1.8.7");
  });

  it("raises the floor to 1.13.4 starting with 3.0", () => {
    expect(minimumAppVersionFor("3.0.0")).toBe("1.13.4");
    expect(minimumAppVersionFor(DEV_VERSION_MARKER)).toBe("1.13.4");
    expect(minimumAppVersionFor("3.1.0")).toBe("1.13.4");
  });
});

describe("release compatibility metadata", () => {
  it("accepts a release whose map and manifest honor the support floor", () => {
    expect(
      findReleaseCompatibilityViolations(
        { version: "2.7.0", minAppVersion: "1.8.7" },
        {
          "2.6.0": "1.8.7",
          "2.7.0": "1.8.7",
        },
      ),
    ).toEqual([]);
  });

  it("accepts a 3.0 release at 1.13.4 beside the historical 1.8.7 mappings", () => {
    expect(
      findReleaseCompatibilityViolations(
        { version: "3.0.0", minAppVersion: "1.13.4" },
        {
          "2.9.0": "1.8.7",
          "3.0.0": "1.13.4",
        },
      ),
    ).toEqual([]);
  });

  it("rejects mappings below the declared support floor", () => {
    expect(
      findReleaseCompatibilityViolations(
        { version: "2.7.0", minAppVersion: "1.8.7" },
        {
          "2.6.0": "1.1.0",
          "2.7.0": "1.8.7",
        },
      ),
    ).toContainEqual(
      expect.objectContaining({
        rule: "minimum-support-floor",
        version: "2.6.0",
      }),
    );
  });

  it("rejects a 3.0 release below the 1.13.4 floor", () => {
    expect(
      findReleaseCompatibilityViolations(
        { version: "3.0.0", minAppVersion: "1.11.5" },
        {
          "2.9.0": "1.8.7",
          "3.0.0": "1.11.5",
        },
      ),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ rule: "manifest-support-floor" }),
        expect.objectContaining({
          rule: "minimum-support-floor",
          version: "3.0.0",
        }),
      ]),
    );
  });

  it("rejects a mapping whose floor drops below an earlier release", () => {
    expect(
      findReleaseCompatibilityViolations(
        { version: "2.9.0", minAppVersion: "1.8.7" },
        {
          "2.8.0": "1.13.4",
          "2.9.0": "1.8.7",
        },
      ),
    ).toContainEqual(
      expect.objectContaining({
        rule: "support-floor-regression",
        version: "2.9.0",
      }),
    );
  });

  it("requires the current release mapping to match its manifest", () => {
    expect(
      findReleaseCompatibilityViolations(
        { version: "2.7.0", minAppVersion: "1.8.7" },
        { "2.7.0": "1.7.2" },
      ),
    ).toContainEqual(
      expect.objectContaining({
        rule: "current-release-mapping",
        version: "2.7.0",
      }),
    );
  });

  it("requires the manifest version to be the newest mapped release", () => {
    expect(
      findReleaseCompatibilityViolations(
        { version: "2.6.0", minAppVersion: "1.8.7" },
        {
          "2.6.0": "1.8.7",
          "2.7.0-beta.1": "1.8.7",
        },
      ),
    ).toContainEqual(
      expect.objectContaining({ rule: "current-release-version" }),
    );
  });

  it("accepts the development marker without a versions.json entry", () => {
    expect(
      findReleaseCompatibilityViolations(
        { version: DEV_VERSION_MARKER, minAppVersion: "1.13.4" },
        {
          "2.9.0": "1.8.7",
        },
      ),
    ).toEqual([]);
  });

  it("still enforces the 1.13.4 floor on the development marker", () => {
    expect(
      findReleaseCompatibilityViolations(
        { version: DEV_VERSION_MARKER, minAppVersion: "1.8.7" },
        { "2.9.0": "1.8.7" },
      ),
    ).toContainEqual(
      expect.objectContaining({
        rule: "manifest-support-floor",
        version: DEV_VERSION_MARKER,
      }),
    );
  });
});

describe("branch policy", () => {
  it("accepts a stable manifest on master", () => {
    expect(
      findBranchPolicyViolations(
        { version: "2.9.0", minAppVersion: "1.8.7" },
        "master",
      ),
    ).toEqual([]);
  });

  it("rejects a pre-release manifest on master", () => {
    expect(
      findBranchPolicyViolations(
        { version: "2.7.0-beta.1", minAppVersion: "1.8.7" },
        "master",
      ),
    ).toEqual([
      expect.objectContaining({
        rule: "stable-branch-version",
        version: "2.7.0-beta.1",
      }),
    ]);
  });

  it("rejects the development marker on master", () => {
    expect(
      findBranchPolicyViolations(
        { version: DEV_VERSION_MARKER, minAppVersion: "1.13.4" },
        "master",
      ),
    ).toEqual([
      expect.objectContaining({
        rule: "stable-branch-version",
        version: DEV_VERSION_MARKER,
      }),
    ]);
  });

  it("accepts a stable manifest and the development marker on dev", () => {
    expect(
      findBranchPolicyViolations(
        { version: "2.9.0", minAppVersion: "1.8.7" },
        "dev",
      ),
    ).toEqual([]);
    expect(
      findBranchPolicyViolations(
        { version: DEV_VERSION_MARKER, minAppVersion: "1.13.4" },
        "dev",
      ),
    ).toEqual([]);
  });

  it("rejects another pre-release manifest on dev", () => {
    expect(
      findBranchPolicyViolations(
        { version: "3.0.0-beta.1", minAppVersion: "1.13.4" },
        "dev",
      ),
    ).toContainEqual(
      expect.objectContaining({
        rule: "dev-branch-version",
        version: "3.0.0-beta.1",
      }),
    );
  });

  it("accepts a publishable pre-release on a release branch", () => {
    expect(
      findBranchPolicyViolations(
        { version: "3.0.0-beta.1", minAppVersion: "1.13.4" },
        "release/3.0",
      ),
    ).toEqual([]);
  });

  it("rejects the development marker on a release branch", () => {
    expect(
      findBranchPolicyViolations(
        { version: DEV_VERSION_MARKER, minAppVersion: "1.13.4" },
        "release/3.0",
      ),
    ).toContainEqual(
      expect.objectContaining({
        rule: "dev-marker-on-release-branch",
        version: DEV_VERSION_MARKER,
      }),
    );
  });
});
