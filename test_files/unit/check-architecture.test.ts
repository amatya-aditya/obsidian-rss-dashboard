import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { cwd, execPath } from "node:process";
import { afterEach, describe, expect, it } from "vitest";

const REPO_ROOT = cwd();
const UTIL = "src/utils/example.ts";
const SERVICE = "src/services/example-service.ts";

let workDir: string | null = null;

afterEach(() => {
  if (workDir) rmSync(workDir, { recursive: true, force: true });
  workDir = null;
});

function runCheck(
  sources: Record<string, string>,
  allowedUtilsUpwardImports?: string[][],
) {
  // Inside the repo so the copied script still resolves the typescript package;
  // ESLint ignores `.tmp-*`, and afterEach removes the folder.
  const root = mkdtempSync(join(REPO_ROOT, ".tmp-architecture-"));
  workDir = root;
  const files: Record<string, string> = {
    "main.ts": "export const main = 1;\n",
    "scripts/architecture-baseline.json": JSON.stringify({
      thresholds: { fileLines: 1000, parameters: 5 },
      ratchets: { allowedUtilsUpwardImports },
    }),
    ...sources,
  };
  for (const [file, source] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), source);
  }
  copyFileSync(
    join(REPO_ROOT, "scripts/check-architecture.mjs"),
    join(root, "scripts/check-architecture.mjs"),
  );
  const { status, stderr } = spawnSync(
    execPath,
    [join(root, "scripts/check-architecture.mjs")],
    { encoding: "utf8" },
  );
  return { status, stderr };
}

describe("check-architecture utils dependency direction", () => {
  it.each([
    SERVICE,
    "src/views/example-view.ts",
    "src/components/example-component.ts",
    "src/modals/example-modal.ts",
    "src/settings/example-settings.ts",
    "main.ts",
  ])("fails when a util imports %s", (target) => {
    const specifier = `../${target === "main.ts" ? "../main" : target.slice(4, -3)}`;

    const result = runCheck({
      [target]: "export const value = 1;\n",
      [UTIL]: `import { value } from "${specifier}";\nexport const copy = value;\n`,
    });

    expect(result.stderr).toContain(
      `Utils dependency points upward: ${UTIL} -> ${target}`,
    );
    expect(result.status).toBe(1);
  });

  it.each([
    ["type-only import", "import type { Value }"],
    ["re-export", "export { value }"],
  ])("fails on a %s of a service", (_label, statement) => {
    const result = runCheck({
      [SERVICE]: "export type Value = number;\nexport const value = 1;\n",
      [UTIL]: `${statement} from "../services/example-service";\n`,
    });

    expect(result.stderr).toContain(
      `Utils dependency points upward: ${UTIL} -> ${SERVICE}`,
    );
    expect(result.status).toBe(1);
  });

  it("passes when a util imports types and other utils", () => {
    const result = runCheck({
      "src/types/types.ts": "export type Value = number;\n",
      "src/utils/other.ts": "export const other = 1;\n",
      [UTIL]:
        'import type { Value } from "../types/types";\nimport { other } from "./other";\nexport const copy: Value = other;\n',
    });

    expect(result).toEqual({ status: 0, stderr: "" });
  });

  it("passes when the baseline allows the import", () => {
    const result = runCheck(
      {
        [SERVICE]: "export const value = 1;\n",
        [UTIL]:
          'import { value } from "../services/example-service";\nexport const copy = value;\n',
      },
      [[UTIL, SERVICE]],
    );

    expect(result).toEqual({ status: 0, stderr: "" });
  });

  it("does not extend an allowance to another service", () => {
    const result = runCheck(
      {
        [SERVICE]: "export const value = 1;\n",
        "src/services/other-service.ts": "export const other = 1;\n",
        [UTIL]:
          'import { value } from "../services/example-service";\nimport { other } from "../services/other-service";\nexport const sum = value + other;\n',
      },
      [[UTIL, SERVICE]],
    );

    expect(result.stderr.trim()).toBe(
      `ERROR Utils dependency points upward: ${UTIL} -> src/services/other-service.ts`,
    );
    expect(result.status).toBe(1);
  });

  it("fails when an allowed import no longer exists", () => {
    const result = runCheck(
      {
        [SERVICE]: "export const value = 1;\n",
        [UTIL]: "export const copy = 1;\n",
      },
      [[UTIL, SERVICE]],
    );

    expect(result.stderr).toContain(
      `Remove stale utils upward-import allowance: ${UTIL} -> ${SERVICE}`,
    );
    expect(result.status).toBe(1);
  });
});
