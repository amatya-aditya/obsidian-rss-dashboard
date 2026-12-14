import { readFileSync } from "node:fs";

/**
 * The development manifest version carried on `dev` while 3.0 is in
 * development. It is the only pre-release allowed on `dev` and it never
 * appears in `versions.json` (ADR 0052).
 */
export const DEV_VERSION_MARKER = "3.0.0-dev";

/**
 * Obsidian support floors by RSS Dashboard release band. Bands are listed from
 * newest to oldest; the first band a release belongs to decides its floor.
 * 2.9 retains Obsidian 1.8.7 while 3.0 requires 1.13.4 (ADR 0052).
 */
const SUPPORT_FLOOR_BANDS = [
  { fromVersion: "3.0.0", minimumAppVersion: "1.13.4" },
  { fromVersion: "0.0.0", minimumAppVersion: "1.8.7" },
];

function compareVersions(left, right) {
  const leftParts = left.split(".").map(Number);
  const rightParts = right.split(".").map(Number);

  for (
    let index = 0;
    index < Math.max(leftParts.length, rightParts.length);
    index += 1
  ) {
    const difference = (leftParts[index] ?? 0) - (rightParts[index] ?? 0);
    if (difference !== 0) {
      return difference;
    }
  }

  return 0;
}

function comparePluginVersions(left, right) {
  const [leftVersion, leftPrerelease] = left.split("-", 2);
  const [rightVersion, rightPrerelease] = right.split("-", 2);
  const versionDifference = compareVersions(leftVersion, rightVersion);

  if (versionDifference !== 0) {
    return versionDifference;
  }
  if (leftPrerelease === undefined) {
    return rightPrerelease === undefined ? 0 : 1;
  }
  if (rightPrerelease === undefined) {
    return -1;
  }
  return leftPrerelease.localeCompare(rightPrerelease, undefined, {
    numeric: true,
  });
}

/**
 * The oldest Obsidian version a given RSS Dashboard release may declare.
 * Prerelease suffixes belong to the band of their core version, so
 * `3.0.0-dev` and `3.0.0-beta.1` share 3.0's floor.
 */
export function minimumAppVersionFor(pluginVersion) {
  const coreVersion = String(pluginVersion).split("-")[0] ?? "";
  const band = SUPPORT_FLOOR_BANDS.find(
    ({ fromVersion }) => compareVersions(coreVersion, fromVersion) >= 0,
  );
  return band.minimumAppVersion;
}

export function findReleaseCompatibilityViolations(manifest, versions) {
  const violations = [];
  const isDevelopmentMarker = manifest.version === DEV_VERSION_MARKER;

  const manifestFloor = minimumAppVersionFor(manifest.version);
  if (compareVersions(manifest.minAppVersion, manifestFloor) < 0) {
    violations.push({
      rule: "manifest-support-floor",
      version: manifest.version,
      message: `manifest.json must require Obsidian ${manifestFloor} or later.`,
    });
  }

  for (const [version, minAppVersion] of Object.entries(versions)) {
    const floor = minimumAppVersionFor(version);
    if (compareVersions(minAppVersion, floor) < 0) {
      violations.push({
        rule: "minimum-support-floor",
        version,
        message: `versions.json entry ${version} must require Obsidian ${floor} or later.`,
      });
    }
  }

  const chronologicalEntries = Object.entries(versions).sort(
    ([leftVersion], [rightVersion]) =>
      comparePluginVersions(leftVersion, rightVersion),
  );
  for (let index = 1; index < chronologicalEntries.length; index += 1) {
    const [previousVersion, previousFloor] = chronologicalEntries[index - 1];
    const [version, minAppVersion] = chronologicalEntries[index];
    if (compareVersions(minAppVersion, previousFloor) < 0) {
      violations.push({
        rule: "support-floor-regression",
        version,
        message: `versions.json entry ${version} requires Obsidian ${minAppVersion}, below ${previousVersion}'s ${previousFloor}.`,
      });
    }
  }

  if (isDevelopmentMarker) {
    // The marker stays out of versions.json, so it has no mapping to match
    // and is not a numbered release (ADR 0052).
    return violations;
  }

  if (versions[manifest.version] !== manifest.minAppVersion) {
    violations.push({
      rule: "current-release-mapping",
      version: manifest.version,
      message:
        "The current manifest version must have a matching versions.json entry.",
    });
  }

  const latestVersion = Object.keys(versions)
    .toSorted(comparePluginVersions)
    .at(-1);
  if (latestVersion !== manifest.version) {
    violations.push({
      rule: "current-release-version",
      version: manifest.version,
      message: `manifest.json version must match the latest versions.json entry (${latestVersion ?? "none"}).`,
    });
  }

  return violations;
}

/**
 * Obsidian's community directory reads manifest.json and the source from the
 * default branch (master), so master must advertise a shipped stable version
 * and a pre-release there delists the plugin (#529). `dev` may also carry the
 * exact 3.0 development marker while 3.0 is in development (ADR 0052), and a
 * release branch carries publishable versions only — never the marker.
 */
export function findBranchPolicyViolations(manifest, branch) {
  if (branch === "master" && manifest.version.includes("-")) {
    return [
      {
        rule: "stable-branch-version",
        version: manifest.version,
        message:
          "manifest.json on master must carry a stable published release, not a pre-release.",
      },
    ];
  }

  if (
    branch === "dev" &&
    manifest.version !== DEV_VERSION_MARKER &&
    manifest.version.includes("-")
  ) {
    return [
      {
        rule: "dev-branch-version",
        version: manifest.version,
        message: `manifest.json on dev must carry the last stable release or the ${DEV_VERSION_MARKER} development marker, not another pre-release.`,
      },
    ];
  }

  if (
    typeof branch === "string" &&
    branch.startsWith("release/") &&
    manifest.version.includes("-dev")
  ) {
    return [
      {
        rule: "dev-marker-on-release-branch",
        version: manifest.version,
        message: `manifest.json on ${branch} must carry a publishable version, not the ${DEV_VERSION_MARKER} development marker.`,
      },
    ];
  }

  return [];
}

function readJson(fileName) {
  return JSON.parse(readFileSync(fileName, "utf8"));
}

function readBranchArgument(args) {
  const index = args.indexOf("--branch");
  if (index === -1) {
    return null;
  }

  const branch = args[index + 1];
  if (!branch || branch.startsWith("--")) {
    throw new Error("--branch requires a branch name.");
  }

  return branch;
}

if (process.argv[1]?.endsWith("check-release-compatibility.mjs")) {
  const manifest = readJson("manifest.json");
  const violations = findReleaseCompatibilityViolations(
    manifest,
    readJson("versions.json"),
  );
  const branch = readBranchArgument(process.argv.slice(2));
  if (branch !== null) {
    violations.push(...findBranchPolicyViolations(manifest, branch));
  }

  if (violations.length > 0) {
    for (const violation of violations) {
      console.error(`${violation.rule}: ${violation.message}`);
    }
    process.exitCode = 1;
  } else {
    console.log("Release compatibility metadata check passed.");
  }
}
