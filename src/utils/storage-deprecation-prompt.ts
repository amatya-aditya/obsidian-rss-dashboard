import type { RssDashboardSettings } from "../types/types";

type DeprecationPromptSettings = Pick<RssDashboardSettings, "storageMode">;

function toNumericParts(version: string): number[] {
  const core = version.split("-")[0] ?? "";
  return core.split(".").map((part) => {
    const value = Number(part);
    return Number.isFinite(value) ? value : 0;
  });
}

/** Orders plugin versions while ignoring a prerelease suffix. */
export function compareVersions(left: string, right: string): number {
  const leftParts = toNumericParts(left);
  const rightParts = toNumericParts(right);
  const length = Math.max(leftParts.length, rightParts.length);

  for (let index = 0; index < length; index += 1) {
    const difference = (leftParts[index] ?? 0) - (rightParts[index] ?? 0);
    if (difference !== 0) {
      return difference;
    }
  }

  return 0;
}

export function isDeprecatedStorageMode(
  mode: RssDashboardSettings["storageMode"],
): boolean {
  return mode === "legacy-json" || mode === "vault-shards";
}

export function shouldShowStorageDeprecationPrompt(
  settings: DeprecationPromptSettings,
): boolean {
  return isDeprecatedStorageMode(settings.storageMode);
}

export function describeStorageMode(
  mode: RssDashboardSettings["storageMode"],
): string {
  if (mode === "legacy-json") {
    return "Legacy JSON";
  }
  if (mode === "vault-shards") {
    return "Shard storage v1";
  }
  return "Shard storage v2";
}

/** Names the deprecated storage format as it should appear in cutoff messages. */
export function describeReadOnlyStorageMode(
  mode: RssDashboardSettings["storageMode"],
): string {
  return mode === "legacy-json"
    ? "Legacy JSON storage"
    : describeStorageMode(mode);
}
