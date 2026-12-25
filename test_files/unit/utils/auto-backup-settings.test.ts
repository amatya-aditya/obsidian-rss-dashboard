import { describe, expect, it } from "vitest";
import { normalizeAutoBackupSettings } from "../../../src/utils/auto-backup-settings";

const OFF = { feedList: false, fullBackup: false, folder: "" };

describe("automatic backup settings", () => {
  it.each([undefined, null, "on", []])("turns backups off for %j", (raw) => {
    expect(normalizeAutoBackupSettings(raw)).toEqual(OFF);
  });

  it("keeps the feed list on for a vault that had the old defaults", () => {
    expect(
      normalizeAutoBackupSettings({
        backupDataJson: false,
        backupOpml: true,
        backupUserdata: true,
      }),
    ).toEqual({ ...OFF, feedList: true });
  });

  it("keeps the feed list off when the old feeds backup was off", () => {
    expect(
      normalizeAutoBackupSettings({
        backupDataJson: false,
        backupOpml: false,
        backupUserdata: true,
      }),
    ).toEqual(OFF);
  });

  it("turns a chosen data.json backup into the full backup", () => {
    expect(
      normalizeAutoBackupSettings({ backupDataJson: true, backupOpml: false }),
    ).toEqual({ ...OFF, fullBackup: true });
  });

  it("prefers the new choices when a file holds both", () => {
    expect(
      normalizeAutoBackupSettings({
        feedList: false,
        fullBackup: false,
        folder: "Backups",
        backupDataJson: true,
        backupOpml: true,
      }),
    ).toEqual({ ...OFF, folder: "Backups" });
  });
});
