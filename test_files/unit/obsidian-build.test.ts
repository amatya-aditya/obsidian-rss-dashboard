import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildsDirectory,
  ensureInstaller,
  extractBuild,
  findSevenZip,
  installerAssetName,
  parseDigest,
} from "../../scripts/obsidian-build.mjs";

const temporaryDirectories: string[] = [];

beforeEach(() => {
  vi.restoreAllMocks();
});

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function makeTemporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), "rss-dashboard-build-"));
  temporaryDirectories.push(directory);
  return directory;
}

function sha256(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

describe("installerAssetName", () => {
  it("names the official Windows installer asset", () => {
    expect(installerAssetName("1.13.4")).toBe("Obsidian-1.13.4.exe");
  });
});

describe("parseDigest", () => {
  it("rejects a truncated digest", () => {
    expect(() => parseDigest("sha256:abc123")).toThrow(/sha256/);
  });

  it("strips the sha256 prefix GitHub publishes", () => {
    expect(parseDigest(`sha256:${"A".repeat(64)}`)).toBe("a".repeat(64));
  });

  it("rejects a digest that is not sha256", () => {
    expect(() => parseDigest("md5:abc")).toThrow(/sha256/);
    expect(() => parseDigest(undefined)).toThrow(/digest/);
  });
});

describe("buildsDirectory", () => {
  it("prefers OBSIDIAN_BUILDS_DIR", () => {
    expect(
      buildsDirectory({ OBSIDIAN_BUILDS_DIR: tmpdir(), LOCALAPPDATA: "X" }),
    ).toBe(tmpdir());
  });

  it("rejects a relative OBSIDIAN_BUILDS_DIR", () => {
    expect(() => buildsDirectory({ OBSIDIAN_BUILDS_DIR: "builds" })).toThrow(
      /absolute/,
    );
  });

  it("falls back to a folder under LOCALAPPDATA", () => {
    expect(buildsDirectory({ LOCALAPPDATA: "C:\\local" })).toBe(
      join("C:\\local", "obsidian-builds"),
    );
  });
});

describe("findSevenZip", () => {
  it("returns the first candidate that exists", () => {
    const found = findSevenZip({
      candidates: ["a\\7z.exe", "b\\7z.exe"],
      exists: (path: unknown) => path === "b\\7z.exe",
    });
    expect(found).toBe("b\\7z.exe");
  });

  it("explains how to get 7-Zip when none is found", () => {
    expect(() =>
      findSevenZip({ candidates: ["a"], exists: () => false }),
    ).toThrow(/7-Zip/);
  });
});

describe("ensureInstaller", () => {
  it("reuses a cached installer whose hash matches without downloading", async () => {
    const directory = makeTemporaryDirectory();
    mkdirSync(join(directory, "installers"));
    writeFileSync(
      join(directory, "installers", "Obsidian-1.13.4.exe"),
      "cached",
    );
    const download = vi.fn();

    const path = await ensureInstaller({
      version: "1.13.4",
      directory,
      fetchDigest: async () => sha256("cached"),
      download,
    });

    expect(path).toBe(join(directory, "installers", "Obsidian-1.13.4.exe"));
    expect(download).not.toHaveBeenCalled();
  });

  it("downloads a missing installer and keeps it when the hash matches", async () => {
    const directory = makeTemporaryDirectory();

    const path = await ensureInstaller({
      version: "1.13.4",
      directory,
      fetchDigest: async () => sha256("fresh"),
      download: async () => Buffer.from("fresh"),
    });

    expect(path).toBe(join(directory, "installers", "Obsidian-1.13.4.exe"));
  });

  it("refuses a download whose hash does not match and keeps nothing", async () => {
    const directory = makeTemporaryDirectory();

    await expect(
      ensureInstaller({
        version: "1.13.4",
        directory,
        fetchDigest: async () => sha256("expected"),
        download: async () => Buffer.from("tampered"),
      }),
    ).rejects.toThrow(/hash/i);

    expect(
      existsSync(join(directory, "installers", "Obsidian-1.13.4.exe")),
    ).toBe(false);
  });

  it("replaces a cached installer whose hash no longer matches", async () => {
    const directory = makeTemporaryDirectory();
    mkdirSync(join(directory, "installers"));
    writeFileSync(
      join(directory, "installers", "Obsidian-1.13.4.exe"),
      "corrupt",
    );

    const path = await ensureInstaller({
      version: "1.13.4",
      directory,
      fetchDigest: async () => sha256("good"),
      download: async () => Buffer.from("good"),
    });

    expect(path).toContain("Obsidian-1.13.4.exe");
    expect(readFileSync(path, "utf8")).toBe("good");
  });
});

describe("extractBuild", () => {
  it("returns the extracted executable without extracting again when present", () => {
    const directory = makeTemporaryDirectory();
    mkdirSync(join(directory, "1.13.4", "app"), { recursive: true });
    writeFileSync(join(directory, "1.13.4", "app", "Obsidian.exe"), "x");
    const run = vi.fn();

    const exe = extractBuild({
      version: "1.13.4",
      directory,
      installerPath: join(directory, "installers", "Obsidian-1.13.4.exe"),
      sevenZip: "7z",
      run,
    });

    expect(exe).toBe(join(directory, "1.13.4", "app", "Obsidian.exe"));
    expect(run).not.toHaveBeenCalled();
  });

  it("extracts the installer's app archive, then the app, and returns the executable", () => {
    const directory = makeTemporaryDirectory();
    const calls: string[][] = [];
    const run = (_command: string, args: string[]) => {
      calls.push(args);
      if (args[0] === "x") {
        const out = args.find((a) => a.startsWith("-o"))!.slice(2);
        mkdirSync(out, { recursive: true });
        writeFileSync(join(out, "Obsidian.exe"), "x");
      }
    };

    const exe = extractBuild({
      version: "1.13.4",
      directory,
      installerPath: "installer.exe",
      sevenZip: "7z",
      run,
    });

    expect(calls[0]).toContain("app-64.7z");
    expect(calls[1][0]).toBe("x");
    expect(exe).toBe(join(directory, "1.13.4", "app", "Obsidian.exe"));
  });

  it("fails when the extracted app has no Obsidian.exe", () => {
    const directory = makeTemporaryDirectory();

    expect(() =>
      extractBuild({
        version: "1.13.4",
        directory,
        installerPath: "installer.exe",
        sevenZip: "7z",
        run: () => undefined,
      }),
    ).toThrow(/Obsidian\.exe/);
  });
});
