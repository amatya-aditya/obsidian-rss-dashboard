import { describe, expect, it } from "vitest";
import {
  packageManifestAffectsTests,
  planStagedChecks,
  formatProgressHeartbeat,
  formatProgressStart,
  summarizeStep,
  vitestFileSummary,
} from "../../scripts/run-staged-checks.mjs";

describe("packageManifestAffectsTests", () => {
  const manifest = (extra: Record<string, unknown>) =>
    JSON.stringify({ name: "x", scripts: { a: "1" }, ...extra });

  it("ignores a change to scripts alone", () => {
    expect(
      packageManifestAffectsTests(
        manifest({}),
        JSON.stringify({ name: "x", scripts: { a: "1", b: "2" } }),
      ),
    ).toBe(false);
  });

  it("counts a dependency, version, or other field change", () => {
    expect(
      packageManifestAffectsTests(
        manifest({}),
        manifest({ devDependencies: { vitest: "5" } }),
      ),
    ).toBe(true);
    expect(
      packageManifestAffectsTests(
        manifest({ version: "1" }),
        manifest({ version: "2" }),
      ),
    ).toBe(true);
  });

  it("assumes it matters when either side cannot be read", () => {
    expect(packageManifestAffectsTests("", manifest({}))).toBe(true);
    expect(packageManifestAffectsTests(manifest({}), "{not json")).toBe(true);
  });
});

describe("planStagedChecks", () => {
  it("skips linting and tests when only prose changed", () => {
    expect(planStagedChecks(["README.md", "docs/guide.md"])).toEqual({
      lint: [],
      needsFullSuite: false,
      tests: { mode: "none", files: [] },
    });
  });

  it("lints staged source and runs only the tests related to it", () => {
    const plan = planStagedChecks(["src/views/reader-view.ts", "main.ts"]);

    expect(plan.lint).toEqual(["src/views/reader-view.ts", "main.ts"]);
    expect(plan.tests).toEqual({
      mode: "related",
      files: ["src/views/reader-view.ts", "main.ts"],
    });
  });

  it("runs a staged test file even when no source changed with it", () => {
    const plan = planStagedChecks(["test_files/unit/views/reader.test.ts"]);

    expect(plan.lint).toEqual(["test_files/unit/views/reader.test.ts"]);
    expect(plan.tests).toEqual({
      mode: "related",
      files: ["test_files/unit/views/reader.test.ts"],
    });
  });

  it("runs stylesheet contract tests when a plugin stylesheet changes", () => {
    expect(planStagedChecks(["src/styles/podcast-player.css"]).tests).toEqual({
      mode: "styles",
      files: [],
    });
  });

  it("keeps related tests when a stylesheet and code change together", () => {
    expect(
      planStagedChecks([
        "src/styles/podcast-player.css",
        "src/views/podcast-player.ts",
      ]).tests,
    ).toEqual({ mode: "styles", files: ["src/views/podcast-player.ts"] });
  });

  it("follows bundled What's New notes and repository scripts to their tests", () => {
    const plan = planStagedChecks([
      "src/whats-new/2.7.0.md",
      "scripts/check-doc-links.mjs",
    ]);

    expect(plan.lint).toEqual(["scripts/check-doc-links.mjs"]);
    expect(plan.tests.mode).toBe("related");
    expect(plan.tests.files).toEqual([
      "src/whats-new/2.7.0.md",
      "scripts/check-doc-links.mjs",
    ]);
  });

  it.each([
    "vitest.config.mjs",
    "package.json",
    "package-lock.json",
    "tsconfig.json",
    "test_files/tsconfig.json",
    "test_files/stubs/obsidian.ts",
    "test_files/unit/vitest.setup.ts",
    "test_files/unit/test-dom-polyfills.ts",
    "test_files/unit/fixtures/sample-feed.xml",
  ])("leaves the whole suite to CI when %s changes", (file) => {
    const plan = planStagedChecks(["src/main.ts", file]);

    expect(plan.needsFullSuite).toBe(true);
    expect(plan.tests).toEqual({ mode: "related", files: ["src/main.ts"] });
  });

  it("runs only related tests when package.json changes nothing a test can see", () => {
    const plan = planStagedChecks(
      ["package.json", "scripts/simulate-plugin-folder-sync.mjs"],
      { packageJsonAffectsTests: false },
    );
    expect(plan.needsFullSuite).toBe(false);
    expect(plan.tests.mode).toBe("related");
    expect(plan.lint).toContain("package.json");
  });

  it("still needs the full suite for a lockfile change, whatever package.json did", () => {
    expect(
      planStagedChecks(["package.json", "package-lock.json"], {
        packageJsonAffectsTests: false,
      }).needsFullSuite,
    ).toBe(true);
  });

  it("lints the staged package manifest for banned dependencies", () => {
    expect(planStagedChecks(["package.json"]).lint).toEqual(["package.json"]);
  });

  it("normalizes Windows path separators from git", () => {
    expect(planStagedChecks(["src\\utils\\tag-utils.ts"]).lint).toEqual([
      "src/utils/tag-utils.ts",
    ]);
  });
});

describe("vitestFileSummary", () => {
  it("extracts the file count from the colored dot reporter summary", () => {
    expect(
      vitestFileSummary(
        "...\n\u001b[1m Test Files \u001b[0m  1 failed | 9 passed (10)\n",
      ),
    ).toBe("Test Files 1 failed | 9 passed (10)");
  });

  it("distinguishes an empty selection from a missing summary", () => {
    expect(vitestFileSummary("No test files found, exiting with code 0")).toBe(
      "Test Files 0",
    );
    expect(vitestFileSummary("A worker stopped before reporting")).toBe("");
  });
});

describe("summarizeStep", () => {
  it("reduces a passing step to one line without its output", () => {
    const summary = summarizeStep(
      "Linting 2 staged file(s)...",
      { status: 0, stdout: "x".repeat(10_000), stderr: "" },
      1250,
    );

    expect(summary.ok).toBe(true);
    expect(summary.text).toBe(
      "[pre-commit] Linting 2 staged file(s)... ok (1.3s)\n",
    );
  });

  it("replays the full output of a failing step", () => {
    const summary = summarizeStep(
      "Running unit tests...",
      { status: 1, stdout: "FAIL a.test.ts\n", stderr: "boom\n" },
      900,
    );

    expect(summary.ok).toBe(false);
    expect(summary.text).toBe(
      "[pre-commit] Running unit tests... FAILED\nFAIL a.test.ts\nboom\n",
    );
  });
});

describe("related-test progress messages", () => {
  it("prints a short start message", () => {
    expect(formatProgressStart("Related unit tests")).toBe(
      "[pre-commit] Related unit tests started\n",
    );
  });

  it("rounds elapsed time up in heartbeat messages", () => {
    expect(formatProgressHeartbeat("Related unit tests", 18_100)).toBe(
      "[pre-commit] Related unit tests still running (19s)...\n",
    );
  });
});
