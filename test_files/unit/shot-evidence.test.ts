import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { env, execPath } from "node:process";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { captureShot } from "../../scripts/obsidian-cdp.mjs";
import {
  isEvidencePath,
  sourceFingerprint,
} from "../../scripts/shot-evidence.mjs";

const FORMATTER = resolve(
  import.meta.dirname,
  "../../.agents/skills/pr-screenshots/scripts/format.mjs",
);
const BEFORE = ".agent/test-evidence/feat-x/01-menu-before.png";
const AFTER = ".agent/test-evidence/feat-x/01-menu-after.png";
const MANIFEST = ".agent/test-evidence/feat-x/manifest.json";

// Git exports GIT_DIR and friends into hooks; inherited, they would point these
// throwaway repositories at the real one.
const cleanEnv = Object.fromEntries(
  Object.entries(env).filter(([key]) => !key.startsWith("GIT_")),
);

// Every case runs git, and the formatter cases start Node, so a busy machine
// needs more than the default limits.
const SLOW = 30_000;

let repo: string;
let vault: string;

function write(path: string, content: string): void {
  const target = join(repo, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function git(...args: string[]): string {
  return execFileSync(
    "git",
    [
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.com",
      "-c",
      "core.hooksPath=",
      ...args,
    ],
    { cwd: repo, env: cleanEnv, encoding: "utf8" },
  ).trim();
}

function commit(message: string): void {
  git("add", "-A");
  git("commit", "-q", "-m", message);
}

/** Puts the same build in the repo and the vault, as a fixture setup does. */
function installBuild(content = "bundle"): void {
  for (const name of ["main.js", "styles.css"]) {
    write(name, `${name} ${content}`);
    write(
      `.fixture-vault/.obsidian/plugins/rss-dashboard/${name}`,
      `${name} ${content}`,
    );
  }
}

/** An Obsidian window that answers the capture and the metadata probes. */
function fakeWindow(vaultPath: string | null = vault) {
  return {
    send: async (method: string, params?: { expression?: string }) => {
      if (method === "Page.captureScreenshot") {
        return { data: Buffer.from("png").toString("base64") };
      }
      const expression = params?.expression ?? "";
      let value: unknown = null;
      if (expression.includes("getBasePath")) value = vaultPath;
      else if (expression.includes("innerWidth")) {
        value = JSON.stringify({
          width: 390,
          height: 844,
          devicePixelRatio: 2,
        });
      } else if (expression.includes("theme-dark")) value = "dark";
      else if (expression.includes("document.title")) {
        value = JSON.stringify({ title: ".fixture-vault - Obsidian 1.14.0" });
      }
      return { result: { value } };
    },
  };
}

function shoot(
  file: string,
  { vaultPath = vault }: { vaultPath?: string | null } = {},
) {
  return captureShot(fakeWindow(vaultPath), join(repo, file), {
    repo,
    profile: join("C:", "Users", "someone", "profiles", "fixture-a"),
  });
}

function readManifest() {
  return JSON.parse(readFileSync(join(repo, MANIFEST), "utf8"));
}

function format(...extra: string[]) {
  return spawnSync(
    execPath,
    [
      FORMATTER,
      "--case",
      "Menu",
      "--before",
      BEFORE,
      "--after",
      AFTER,
      ...extra,
    ],
    { cwd: repo, env: cleanEnv, encoding: "utf8" },
  );
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  repo = mkdtempSync(join(tmpdir(), "shot-evidence-"));
  vault = join(repo, ".fixture-vault");
  git("init", "-q");
  write(
    ".gitignore",
    ".agent/\n.fixture-vault/\n/main.js\n/styles.css\nnode_modules\n",
  );
  write(".gitattributes", "* text=auto eol=lf\n");
  write("main.ts", "export {};\n");
  write("src/view.ts", "export const title = 'one';\n");
  write("esbuild.config.mjs", "// build\n");
  write("package-lock.json", "{}\n");
  commit("base");
  installBuild();
  write(BEFORE, "png");
}, SLOW);

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(repo, { recursive: true, force: true });
});

describe("source fingerprint", { timeout: SLOW }, () => {
  it("is the same before and after the same edit is committed", () => {
    const base = sourceFingerprint({ repo });
    write("src/view.ts", "export const title = 'two';\n");
    write("src/added.ts", "export {};\n");
    const edited = sourceFingerprint({ repo });
    commit("edit");

    expect(edited).not.toBe(base);
    expect(sourceFingerprint({ repo, ref: "HEAD" })).toBe(edited);
  });

  it("ignores line endings and files outside the shipped build", () => {
    const base = sourceFingerprint({ repo });
    write("src/view.ts", "export const title = 'one';\r\n");
    write("docs/note.md", "note\n");

    expect(sourceFingerprint({ repo })).toBe(base);
  });

  it("changes when a source file is deleted", () => {
    const base = sourceFingerprint({ repo });
    rmSync(join(repo, "src/view.ts"));

    expect(sourceFingerprint({ repo })).not.toBe(base);
  });
});

describe("capture manifest", { timeout: SLOW }, () => {
  it("records the build and window behind a capture, without the vault path", async () => {
    await shoot(AFTER);

    const entry = readManifest().captures["01-menu-after.png"];
    expect(entry).toMatchObject({
      commit: git("rev-parse", "HEAD"),
      dirty: false,
      sourceFingerprint: sourceFingerprint({ repo, ref: "HEAD" }),
      buildMatchesRepo: true,
      viewport: "390x844 @ 2",
      obsidianVersion: "1.14.0",
      theme: "dark",
      profile: "fixture-a",
    });
    expect(entry.mainJsSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(Date.parse(entry.capturedAt)).not.toBeNaN();
    expect(entry).not.toHaveProperty("unverified");
    expect(JSON.stringify(readManifest())).not.toContain("someone");
    expect(JSON.stringify(readManifest())).not.toContain("fixture-vault");
  });

  it("updates a retaken capture and keeps the scenario and unknown fields", async () => {
    await shoot(AFTER);
    const manifest = readManifest();
    manifest.note = "kept";
    manifest.captures["01-menu-after.png"].scenario = "Menu open";
    write(MANIFEST, JSON.stringify(manifest));
    write("src/view.ts", "export const title = 'two';\n");

    await shoot(AFTER);

    const updated = readManifest();
    expect(updated.note).toBe("kept");
    expect(updated.captures["01-menu-after.png"]).toMatchObject({
      scenario: "Menu open",
      dirty: true,
      sourceFingerprint: sourceFingerprint({ repo }),
    });
  });

  it("keeps a scenario that an older manifest stored as plain text", async () => {
    write(
      MANIFEST,
      JSON.stringify({ captures: { "01-menu-after.png": "Menu open" } }),
    );

    await shoot(AFTER);

    const entry = readManifest().captures["01-menu-after.png"];
    expect(entry.scenario).toBe("Menu open");
    expect(entry).not.toHaveProperty("0");
    expect(entry.buildMatchesRepo).toBe(true);
  });

  it("warns and marks the entry unverified when the vault has another build", async () => {
    write(
      ".fixture-vault/.obsidian/plugins/rss-dashboard/styles.css",
      "old styles",
    );

    await shoot(AFTER);

    const entry = readManifest().captures["01-menu-after.png"];
    expect(existsSync(join(repo, AFTER))).toBe(true);
    expect(entry.buildMatchesRepo).toBe(false);
    expect(entry.unverified).toContain("styles.css");
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining("styles.css"),
    );

    installBuild();
    await shoot(AFTER);
    expect(readManifest().captures["01-menu-after.png"]).not.toHaveProperty(
      "unverified",
    );
  });

  it("marks a capture unverified when the open vault is unknown", async () => {
    await shoot(AFTER, { vaultPath: null });

    expect(readManifest().captures["01-menu-after.png"].unverified).toContain(
      "vault",
    );
  });

  it("uses the vault the caller names when the page cannot, as in Settings", async () => {
    await captureShot(fakeWindow(null), join(repo, AFTER), { repo, vault });

    expect(readManifest().captures["01-menu-after.png"].buildMatchesRepo).toBe(
      true,
    );
  });

  it("writes no manifest for a screenshot outside the evidence folder", async () => {
    await shoot("shots/dashboard.png");

    expect(existsSync(join(repo, "shots/dashboard.png"))).toBe(true);
    expect(existsSync(join(repo, "shots/manifest.json"))).toBe(false);
    expect(isEvidencePath(join(repo, AFTER))).toBe(true);
    expect(isEvidencePath(join(repo, "shots/dashboard.png"))).toBe(false);
  });

  it("keeps the image and fails when the manifest cannot be updated", async () => {
    write(MANIFEST, "not json");

    await expect(shoot(AFTER)).rejects.toThrow(/manifest\.json/);
    expect(existsSync(join(repo, AFTER))).toBe(true);
    expect(readFileSync(join(repo, MANIFEST), "utf8")).toBe("not json");
  });

  it("does not replace an image whose entry cannot be updated", async () => {
    write(AFTER, "old image");
    write(MANIFEST, "not json");

    await expect(shoot(AFTER)).rejects.toThrow(/manifest\.json/);
    expect(readFileSync(join(repo, AFTER), "utf8")).toBe("old image");
  });

  it("stops the old entry vouching for a retake that could not be recorded", async () => {
    await shoot(AFTER);
    const manifest = readManifest();
    manifest.captures["01-menu-after.png"].scenario = "Menu open";
    write(MANIFEST, JSON.stringify(manifest));
    const page = fakeWindow();
    const broken = {
      send: async (method: string, params?: { expression?: string }) => {
        if (params?.expression?.includes("innerWidth")) {
          throw new Error("window closed");
        }
        return page.send(method, params);
      },
    };

    await expect(
      captureShot(broken, join(repo, AFTER), { repo, vault }),
    ).rejects.toThrow(/window closed/);

    expect(readManifest().captures["01-menu-after.png"]).toEqual({
      scenario: "Menu open",
    });
    expect(format().status).toBe(1);
  });
});

describe("pr-screenshots formatter", { timeout: SLOW }, () => {
  it("accepts a current capture and leaves the before image unchecked", async () => {
    await shoot(AFTER);

    const result = format();

    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`| Menu | ![Before — Menu](./${BEFORE})`);
    expect(format("--attach-list").stdout).toBe(`./${BEFORE}\n./${AFTER}\n`);
  });

  it("still accepts it after a commit that leaves the shipped source alone", async () => {
    await shoot(AFTER);
    write("docs/note.md", "note\n");
    commit("docs");

    expect(format().status).toBe(0);
  });

  it("accepts a capture taken before its source edit was committed", async () => {
    write("src/view.ts", "export const title = 'two';\n");
    await shoot(AFTER);

    const uncommitted = format();
    expect(uncommitted.status).toBe(1);
    expect(uncommitted.stderr).toContain("ommit");

    commit("edit");
    expect(format().status).toBe(0);
  });

  it("refuses an after image without a manifest entry", () => {
    write(AFTER, "png");

    const result = format();

    expect(result.status).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain(AFTER);
    expect(result.stderr).toContain("obsidian-cdp.mjs");
    expect(result.stderr).toContain(`--accept-after "${AFTER}=<reason>"`);
  });

  it("refuses an after image whose build was unverified", async () => {
    await shoot(AFTER, { vaultPath: null });

    const result = format();

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(AFTER);
    expect(result.stderr).toContain("unverified");
  });

  it("refuses an outdated after image for the table and the attach list", async () => {
    await shoot(AFTER);
    write("src/view.ts", "export const title = 'two';\n");
    commit("redesign");

    for (const result of [format(), format("--attach-list")]) {
      expect(result.status).toBe(1);
      expect(result.stdout).toBe("");
      expect(result.stderr).toContain(AFTER);
      expect(result.stderr).toContain("source changed");
    }
  });

  it("lets an override through and prints its reason under the table", () => {
    write(AFTER, "png");

    const result = format("--accept-after", `./${AFTER}=Android via adb`);

    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(
      /\| Menu \|.*\|\n\n.*\*\*Menu\*\*.*Android via adb\n<!-- pr-screenshots:end -->/,
    );
  });

  it("explains a refusal when the manifest is unreadable", () => {
    write(AFTER, "png");
    write(MANIFEST, "not json");

    const result = format();

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`Refused "after" image ${AFTER}`);
    expect(result.stderr).toContain("not valid JSON");
    expect(result.stderr).toContain(`--accept-after "${AFTER}=<reason>"`);
  });

  it("does not label a current capture as unverified when an override is left over", async () => {
    await shoot(AFTER);

    const result = format("--accept-after", `${AFTER}=Android via adb`);

    expect(result.status).toBe(0);
    expect(result.stdout).not.toContain("Android via adb");
    expect(result.stderr).toContain("not needed");
  });

  it("accepts an override for a file name that contains an equals sign", () => {
    const file = ".agent/test-evidence/feat-x/a=b-after.png";
    write(file, "png");

    const result = spawnSync(
      execPath,
      [
        FORMATTER,
        ...["--case", "Menu", "--before", BEFORE, "--after", file],
        ...["--accept-after", `${file}=x = <1>`],
      ],
      { cwd: repo, env: cleanEnv, encoding: "utf8" },
    );

    expect(result.status).toBe(0);
    // An unescaped "<" would vanish from the rendered PR as an HTML tag.
    expect(result.stdout).toContain("x = &lt;1>");
  });

  it("rejects an override without a reason or for an image not in the table", () => {
    write(AFTER, "png");

    expect(format("--accept-after", `${AFTER}=`).status).toBe(1);
    expect(format("--accept-after", AFTER).status).toBe(1);
    expect(format("--accept-after", `${AFTER}=<reason>`).status).toBe(1);
    const other = format("--accept-after", "other.png=why");
    expect(other.status).toBe(1);
    expect(other.stderr).toContain("other.png");
  });
});
