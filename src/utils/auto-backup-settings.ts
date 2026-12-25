import type { AutoBackupSettings } from "../types/types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/**
 * Completes the automatic backup settings. A choice saved before the redesign
 * (#2029) carries over: "Back up feeds" becomes the feed list, and "Back up
 * data.json", which was always off unless turned on, becomes the full backup.
 * Those settings had feeds on by default, so a missing value means on.
 */
export function normalizeAutoBackupSettings(raw: unknown): AutoBackupSettings {
  const saved = isRecord(raw) ? raw : {};
  const isLegacy =
    "backupOpml" in saved ||
    "backupDataJson" in saved ||
    "backupUserdata" in saved;
  return {
    feedList:
      typeof saved.feedList === "boolean"
        ? saved.feedList
        : isLegacy && saved.backupOpml !== false,
    fullBackup:
      typeof saved.fullBackup === "boolean"
        ? saved.fullBackup
        : saved.backupDataJson === true,
    folder: typeof saved.folder === "string" ? saved.folder : "",
  };
}
