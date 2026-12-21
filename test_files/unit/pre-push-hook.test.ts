import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const HOOK = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../.githooks/pre-push",
);
const ZEROS = "0".repeat(40);

const scratch: string[] = [];

/**
 * Git exports GIT_DIR and friends into hooks, so a test that runs git from the
 * pre-commit hook's environment would otherwise operate on this repository
 * instead of its scratch one ("must be run in a work tree").
 */
const INHERITED_GIT_VARS = [
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_OBJECT_DIRECTORY",
  "GIT_COMMON_DIR",
  "GIT_PREFIX",
  "GIT_CEILING_DIRECTORIES",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
];

function cleanEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of INHERITED_GIT_VARS) delete env[key];
  return { ...env, ...extra };
}

afterEach(() => {
  for (const dir of scratch.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    env: cleanEnv(),
  });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  }
  return result.stdout.trim();
}

/** A repo with two commits, so one tip can be an ancestor of the other. */
function repoWithTwoCommits(): { dir: string; older: string; newer: string } {
  const dir = mkdtempSync(join(tmpdir(), "pre-push-"));
  scratch.push(dir);
  git(dir, "init", "-q", "--initial-branch=main");
  git(
    dir,
    "-c",
    "user.email=t@example.com",
    "-c",
    "user.name=T",
    "commit",
    "-q",
    "--allow-empty",
    "-m",
    "one",
  );
  const older = git(dir, "rev-parse", "HEAD");
  git(
    dir,
    "-c",
    "user.email=t@example.com",
    "-c",
    "user.name=T",
    "commit",
    "-q",
    "--allow-empty",
    "-m",
    "two",
  );
  const newer = git(dir, "rev-parse", "HEAD");
  return { dir, older, newer };
}

function pushLine(
  localRef: string,
  localSha: string,
  remoteRef: string,
  remoteSha: string,
): string {
  return `${localRef} ${localSha} ${remoteRef} ${remoteSha}\n`;
}

function runHook(
  cwd: string,
  line: string,
  env: Record<string, string> = {},
): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync("bash", [HOOK], {
    cwd,
    encoding: "utf8",
    input: line,
    env: cleanEnv({ SKIP_GIT_HOOKS: "", ALLOW_PROTECTED_PUSH: "", ...env }),
  });
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

// Each case spawns several git processes and the hook; a loaded full-suite run
// took more than the default 5 s for one of them.
describe("pre-push protected-branch guard", { timeout: 30_000 }, () => {
  it("lets a fast-forward to dev through", () => {
    const { dir, older, newer } = repoWithTwoCommits();

    const result = runHook(
      dir,
      pushLine("refs/heads/dev", newer, "refs/heads/dev", older),
    );

    expect(result.status).toBe(0);
    expect(result.stderr).toBe("");
  });

  it("refuses a push that would drop commits from dev, and says how many", () => {
    const { dir, older, newer } = repoWithTwoCommits();

    const result = runHook(
      dir,
      pushLine("refs/heads/dev", older, "refs/heads/dev", newer),
    );

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("non-fast-forward push to dev");
    expect(result.stderr).toContain("drop 1 commit");
    expect(result.stderr).toContain("ALLOW_PROTECTED_PUSH=1");
  });

  it("refuses the same rewrite on master and on a release branch", () => {
    const { dir, older, newer } = repoWithTwoCommits();

    for (const branch of ["master", "release/2.8.1"]) {
      const result = runHook(
        dir,
        pushLine(`refs/heads/${branch}`, older, `refs/heads/${branch}`, newer),
      );
      expect(result.status, branch).toBe(1);
      expect(result.stderr).toContain(branch);
    }
  });

  it("refuses deleting a shared branch", () => {
    const { dir, newer } = repoWithTwoCommits();

    const result = runHook(
      dir,
      pushLine(":refs/heads/dev", ZEROS, "refs/heads/dev", newer),
    );

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Refusing to delete dev");
  });

  it("leaves feature branches, new branches and an explicit override alone", () => {
    const { dir, older, newer } = repoWithTwoCommits();

    const feature = runHook(
      dir,
      pushLine("refs/heads/feat/x", older, "refs/heads/feat/x", newer),
    );
    expect(feature.status).toBe(0);

    const fresh = runHook(
      dir,
      pushLine("refs/heads/dev", newer, "refs/heads/dev", ZEROS),
    );
    expect(fresh.status).toBe(0);

    const override = runHook(
      dir,
      pushLine("refs/heads/dev", older, "refs/heads/dev", newer),
      { ALLOW_PROTECTED_PUSH: "1" },
    );
    expect(override.status).toBe(0);
  });

  it("still honours SKIP_GIT_HOOKS", () => {
    const { dir, older, newer } = repoWithTwoCommits();

    const result = runHook(
      dir,
      pushLine("refs/heads/dev", older, "refs/heads/dev", newer),
      { SKIP_GIT_HOOKS: "1" },
    );

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("SKIP_GIT_HOOKS=1");
  });
});
