import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  checkNodeModules,
  findEmptyLinkedNodeModules,
  findNestedNodeModules,
  formatEmptyLinkedNodeModulesMessage,
  formatNestedNodeModulesMessage,
  formatNodeModulesFailure,
} from "../../scripts/check-nested-node-modules.mjs";

let workDir: string | null = null;

afterEach(() => {
  if (workDir) rmSync(workDir, { recursive: true, force: true });
  workDir = null;
});

function makeRoot(): string {
  workDir = mkdtempSync(join(tmpdir(), "nested-node-modules-"));
  return workDir;
}

/** A real install of the named packages, created at `dir` itself. */
function makeInstall(dir: string, packages: string[]): string {
  mkdirSync(dir, { recursive: true });
  for (const name of packages) {
    const packageDir = join(dir, name);
    mkdirSync(packageDir, { recursive: true });
    writeFileSync(join(packageDir, "package.json"), `{"name":"${name}"}\n`);
  }
  return dir;
}

describe("findNestedNodeModules", () => {
  it("reports nothing when there is no node_modules", () => {
    expect(findNestedNodeModules(makeRoot())).toEqual([]);
  });

  it("reports nothing for a normal node_modules", () => {
    const root = makeRoot();
    mkdirSync(join(root, "node_modules", "jsdom"), { recursive: true });

    expect(findNestedNodeModules(root)).toEqual([]);
  });

  it("reports a node_modules inside node_modules", () => {
    const root = makeRoot();
    mkdirSync(join(root, "node_modules", "node_modules", "jsdom"), {
      recursive: true,
    });

    expect(findNestedNodeModules(root)).toEqual([
      join(root, "node_modules", "node_modules"),
    ]);
  });
});

describe("formatNestedNodeModulesMessage", () => {
  it("names the path, the symptom, and the fix", () => {
    const message = formatNestedNodeModulesMessage([
      "/repo/node_modules/node_modules",
    ]);

    expect(message).toContain("/repo/node_modules/node_modules");
    expect(message).toContain("appendChild");
    expect(message).toContain("Worktree dependencies");
  });
});

describe("findEmptyLinkedNodeModules", () => {
  it("reports nothing when there is no node_modules yet", () => {
    // A worktree before its first install; linking later is the documented step.
    expect(findEmptyLinkedNodeModules(makeRoot())).toBeUndefined();
  });

  it("reports nothing for a real install that holds packages", () => {
    const root = makeRoot();
    makeInstall(join(root, "node_modules"), ["vitest"]);

    expect(findEmptyLinkedNodeModules(root)).toBeUndefined();
  });

  it("reports nothing for a link whose target holds packages", () => {
    const root = makeRoot();
    const target = makeInstall(join(root, "main-checkout"), ["vitest"]);
    symlinkSync(target, join(root, "node_modules"), "junction");

    expect(findEmptyLinkedNodeModules(root)).toBeUndefined();
  });

  it("reports the target of a link to an empty install", () => {
    const root = makeRoot();
    const target = makeInstall(join(root, "main-checkout"), []);

    symlinkSync(target, join(root, "node_modules"), "junction");

    expect(findEmptyLinkedNodeModules(root)).toEqual({
      link: join(root, "node_modules"),
      target,
      reason: "empty",
    });
  });

  it("reports a link whose target does not exist", () => {
    const root = makeRoot();
    const target = join(root, "main-checkout", "node_modules");

    symlinkSync(target, join(root, "node_modules"), "junction");

    expect(findEmptyLinkedNodeModules(root)).toEqual({
      link: join(root, "node_modules"),
      target,
      reason: "missing",
    });
  });
});

describe("formatEmptyLinkedNodeModulesMessage", () => {
  it("names the link, the target, the symptom, and the remedy", () => {
    const message = formatEmptyLinkedNodeModulesMessage({
      link: "/repo/node_modules",
      target: "/main/node_modules",
      reason: "empty",
    });

    expect(message).toContain("/repo/node_modules");
    expect(message).toContain("/main/node_modules");
    expect(message).toContain("vitest");
    expect(message).toContain("Cannot find package");
    // The remedy belongs in the target: installing through the link rewrites it.
    expect(message).toContain("in /main, or remove the link");
    expect(message).toContain("Do not run `npm ci` through the link");
    expect(message).toContain("Worktree dependencies");
  });

  it("says the target is missing rather than empty", () => {
    const message = formatEmptyLinkedNodeModulesMessage({
      link: "/repo/node_modules",
      target: "/main/node_modules",
      reason: "missing",
    });

    expect(message).toContain("does not exist");
    expect(message).not.toContain("has no vitest");
  });

  it("states the missing dev dependency instead of claiming no packages", () => {
    // `npm ci --omit=dev` leaves a target full of packages and no vitest.
    const message = formatEmptyLinkedNodeModulesMessage({
      link: "/repo/node_modules",
      target: "/main/node_modules",
      reason: "empty",
    });

    expect(message).toContain("has no vitest/package.json");
    expect(message).not.toContain("holds no packages");
  });
});

describe("checkNodeModules", () => {
  it("passes a root with nothing to report", () => {
    const root = makeRoot();
    makeInstall(join(root, "node_modules"), ["vitest"]);

    expect(checkNodeModules(root)).toEqual({
      nested: [],
      emptyLink: undefined,
      ok: true,
    });
  });

  it("fails on a nested install", () => {
    const root = makeRoot();
    mkdirSync(join(root, "node_modules", "node_modules"), {
      recursive: true,
    });

    const verdict = checkNodeModules(root);

    expect(verdict.ok).toBe(false);
    expect(verdict.nested).toEqual([
      join(root, "node_modules", "node_modules"),
    ]);
  });

  it("fails on an empty link and names its target", () => {
    const root = makeRoot();
    const target = makeInstall(join(root, "main-checkout"), []);
    symlinkSync(target, join(root, "node_modules"), "junction");

    const verdict = checkNodeModules(root);

    expect(verdict.ok).toBe(false);
    expect(verdict.emptyLink?.target).toBe(target);
  });
});

describe("formatNodeModulesFailure", () => {
  it("prints nothing when the verdict is ok", () => {
    expect(
      formatNodeModulesFailure({ nested: [], emptyLink: undefined }),
    ).toEqual([]);
  });

  it("reports a nested install on its own", () => {
    const root = makeRoot();
    mkdirSync(join(root, "node_modules", "node_modules"), {
      recursive: true,
    });

    const messages = formatNodeModulesFailure(checkNodeModules(root));

    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("Nested node_modules found");
  });

  it("reports the link fault after the nested one", () => {
    const root = makeRoot();
    const target = makeInstall(join(root, "main-checkout"), []);
    symlinkSync(target, join(root, "node_modules"), "junction");
    mkdirSync(join(root, "node_modules", "node_modules"), {
      recursive: true,
    });

    const messages = formatNodeModulesFailure(checkNodeModules(root));

    expect(messages).toHaveLength(2);
    expect(messages[0]).toContain("Nested node_modules found");
    expect(messages[1]).toContain("links to an install that is not usable");
  });
});
