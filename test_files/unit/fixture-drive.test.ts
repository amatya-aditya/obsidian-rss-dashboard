import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

const SCRIPT = join(
  resolve(dirname(fileURLToPath(import.meta.url)), "..", ".."),
  "scripts",
  "fixture-drive.mjs",
);

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("fixture-drive preflight", () => {
  it("stops before launching Obsidian and names the command that fixes it", () => {
    const scratch = mkdtempSync(join(tmpdir(), "fixture-drive-test-"));
    directories.push(scratch);

    const result = spawnSync(
      process.execPath,
      [
        SCRIPT,
        "--vault",
        join(scratch, "no-such-vault"),
        "--profile",
        join(scratch, "profile"),
      ],
      { encoding: "utf8" },
    );

    expect(result.status).toBe(1);
    // A checkout without a build reports the build first, one with a build
    // reports the missing vault; either way the next command is named.
    expect(result.stderr).toMatch(/npm run (build|fixture:vault)/);
    expect(result.stdout).not.toContain("Launched");
  });
});
