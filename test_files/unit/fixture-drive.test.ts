import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildOpenScript,
  ELECTRON_WAIT_MS,
} from "../../scripts/fixture-drive-open-script.mjs";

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

describe("fixture-drive open script", () => {
  const AsyncFunction = Object.getPrototypeOf(async () => undefined)
    .constructor as new (
    ...args: string[]
  ) => (...args: unknown[]) => Promise<unknown>;

  // Runtime.evaluate returns the last expression; a function needs a return.
  function run(win: unknown, vault = "C:\\vaults\\second") {
    const body = `${buildOpenScript(vault)}\nreturn opened;`;
    return new AsyncFunction("window", body)(win);
  }

  it("waits for window.electron instead of throwing while the page loads (#2060)", async () => {
    const calls: unknown[][] = [];
    const win: { electron?: unknown } = {};
    setTimeout(() => {
      win.electron = {
        ipcRenderer: {
          sendSync: (...args: unknown[]) => {
            calls.push(args);
            return true;
          },
        },
      };
    }, 100);

    await expect(run(win)).resolves.toBe(true);
    expect(calls).toEqual([["vault-open", "C:/vaults/second", false]]);
  });

  it("opens at once when window.electron is already there", async () => {
    const win = {
      electron: { ipcRenderer: { sendSync: () => true } },
    };
    await expect(run(win)).resolves.toBe(true);
  });

  it("reports a refused vault-open", async () => {
    const win = {
      electron: { ipcRenderer: { sendSync: () => "no such vault" } },
    };
    await expect(run(win)).rejects.toThrow("vault-open failed: no such vault");
  });

  it("gives up with a clear message when the window never finishes loading", async () => {
    vi.useFakeTimers();
    try {
      const outcome = expect(run({})).rejects.toThrow(
        `window.electron was not available after ${ELECTRON_WAIT_MS} ms`,
      );
      await vi.advanceTimersByTimeAsync(ELECTRON_WAIT_MS + 100);
      await outcome;
    } finally {
      vi.useRealTimers();
    }
  });
});
