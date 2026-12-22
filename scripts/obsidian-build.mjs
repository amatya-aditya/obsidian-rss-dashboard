// Fetches, verifies and extracts one pinned Obsidian build, so a fixture-vault
// test drive can run exactly that version (for example the 3.0 floor, 1.13.4).
//
// Why the installer and not the app archive: `Obsidian.exe` is permanently the
// installer's build, and it keeps loading its own bundled app. A standalone
// `obsidian-<version>.asar` therefore cannot make an older version run. The
// older build's own executable is needed, and the official installer carries it.
//
//   node scripts/obsidian-build.mjs [version]      # default: manifest minAppVersion
//
// It prints the path of the extracted `Obsidian.exe`; pass that to
// `scripts/obsidian-profile.mjs --installer <path>`. See
// docs/development/fixture-vault.md ("Run an older Obsidian build") for the full launch recipe.
//
// Files live under OBSIDIAN_BUILDS_DIR (default %LOCALAPPDATA%\obsidian-builds):
//   installers/Obsidian-<version>.exe   the verified official installer
//   <version>/app/Obsidian.exe          the extracted build
// Nothing is written inside the repository.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  ObsidianReleaseError,
  RELEASE_DOWNLOAD_BASE,
  VERSION_PATTERN,
  httpsGet,
} from "./obsidian-release.mjs";

const RELEASE_BY_TAG_API =
  "https://api.github.com/repos/obsidianmd/obsidian-releases/releases/tags";
const APP_ARCHIVE = "app-64.7z";
const EXECUTABLE = "Obsidian.exe";

export function installerAssetName(version) {
  return `Obsidian-${version}.exe`;
}

/** `sha256:ABC` as GitHub publishes it, to bare lowercase hex. */
export function parseDigest(digest) {
  if (typeof digest !== "string" || digest === "") {
    throw new ObsidianReleaseError(
      "The release publishes no digest for the installer.",
    );
  }
  const match = /^sha256:([0-9a-f]{64})$/i.exec(digest);
  if (!match) {
    throw new ObsidianReleaseError(`Expected a sha256 digest, got ${digest}.`);
  }
  return match[1].toLowerCase();
}

export function buildsDirectory(env = process.env) {
  if (env.OBSIDIAN_BUILDS_DIR) {
    if (!isAbsolute(env.OBSIDIAN_BUILDS_DIR)) {
      throw new ObsidianReleaseError(
        "OBSIDIAN_BUILDS_DIR must be an absolute path.",
      );
    }
    return env.OBSIDIAN_BUILDS_DIR;
  }
  if (!env.LOCALAPPDATA) {
    throw new ObsidianReleaseError(
      "Set OBSIDIAN_BUILDS_DIR; LOCALAPPDATA is unset.",
    );
  }
  return join(env.LOCALAPPDATA, "obsidian-builds");
}

/** The first 7-Zip executable that exists: PATH entries, then the usual installs. */
export function findSevenZip({
  candidates = defaultSevenZipCandidates(),
  exists = existsSync,
} = {}) {
  const found = candidates.find((candidate) => exists(candidate));
  if (!found) {
    throw new ObsidianReleaseError(
      "7-Zip is required to unpack the installer. Install it from https://www.7-zip.org or put 7z on PATH.",
    );
  }
  return found;
}

function defaultSevenZipCandidates() {
  const names = process.platform === "win32" ? ["7z.exe"] : ["7z", "7zz"];
  const onPath = (process.env.PATH ?? "")
    .split(process.platform === "win32" ? ";" : ":")
    .filter(Boolean)
    .flatMap((directory) => names.map((name) => join(directory, name)));
  return [
    ...onPath,
    "C:\\Program Files\\7-Zip\\7z.exe",
    "C:\\Program Files (x86)\\7-Zip\\7z.exe",
  ];
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function sha256OfFile(path) {
  return sha256(readFileSync(path));
}

/** The published SHA-256 of the release's installer, from the GitHub release. */
export async function fetchInstallerDigest(version) {
  const body = await httpsGet(`${RELEASE_BY_TAG_API}/v${version}`);
  const release = JSON.parse(body.toString("utf8"));
  const asset = (release.assets ?? []).find(
    (candidate) => candidate.name === installerAssetName(version),
  );
  if (!asset) {
    throw new ObsidianReleaseError(
      `Release v${version} has no ${installerAssetName(version)}.`,
    );
  }
  return parseDigest(asset.digest);
}

export function downloadInstaller(version) {
  return httpsGet(
    `${RELEASE_DOWNLOAD_BASE}/v${version}/${installerAssetName(version)}`,
  );
}

/**
 * The path of a verified installer: the cached one when its hash matches the
 * published digest, otherwise a fresh download that must match before it is kept.
 */
export async function ensureInstaller({
  version,
  directory,
  fetchDigest = fetchInstallerDigest,
  download = downloadInstaller,
}) {
  const expected = (await fetchDigest(version)).toLowerCase();
  const folder = join(directory, "installers");
  const target = join(folder, installerAssetName(version));

  if (existsSync(target) && sha256OfFile(target) === expected) return target;

  const bytes = await download(version);
  const actual = sha256(bytes);
  if (actual !== expected) {
    throw new ObsidianReleaseError(
      `Installer hash mismatch for ${version}: expected ${expected}, got ${actual}. Nothing was kept.`,
    );
  }
  mkdirSync(folder, { recursive: true });
  const partial = `${target}.partial`;
  writeFileSync(partial, bytes);
  renameSync(partial, target);
  return target;
}

function runProgram(command, args) {
  const result = spawnSync(command, args, { stdio: "pipe", encoding: "utf8" });
  if (result.error || result.status !== 0) {
    throw new ObsidianReleaseError(
      `${command} failed: ${result.error?.message ?? result.stderr ?? result.status}`,
    );
  }
}

/** Unpacks the installer's app archive and returns the extracted `Obsidian.exe`. */
export function extractBuild({
  version,
  directory,
  installerPath,
  sevenZip,
  run = runProgram,
}) {
  const root = join(directory, version);
  const appDirectory = join(root, "app");
  const executable = join(appDirectory, EXECUTABLE);
  if (existsSync(executable)) return executable;

  rmSync(root, { recursive: true, force: true });
  mkdirSync(root, { recursive: true });
  run(sevenZip, ["e", "-y", `-o${root}`, installerPath, APP_ARCHIVE, "-r"]);
  run(sevenZip, ["x", "-y", `-o${appDirectory}`, join(root, APP_ARCHIVE)]);
  rmSync(join(root, APP_ARCHIVE), { force: true });

  if (!existsSync(executable)) {
    rmSync(root, { recursive: true, force: true });
    throw new ObsidianReleaseError(
      `Extraction produced no ${EXECUTABLE} for ${version}.`,
    );
  }
  return executable;
}

function manifestFloor() {
  const manifest = join(
    fileURLToPath(new URL("..", import.meta.url)),
    "manifest.json",
  );
  return JSON.parse(readFileSync(manifest, "utf8")).minAppVersion;
}

async function main(argv) {
  const version = argv[0] ?? manifestFloor();
  if (!VERSION_PATTERN.test(version)) {
    throw new ObsidianReleaseError(
      `Expected a version like 1.13.4, got ${version}.`,
    );
  }
  const directory = resolve(buildsDirectory());
  const extracted = join(directory, version, "app", EXECUTABLE);
  if (existsSync(extracted)) {
    console.log(extracted);
    return;
  }
  const sevenZip = findSevenZip();
  const installerPath = await ensureInstaller({ version, directory });
  console.log(extractBuild({ version, directory, installerPath, sevenZip }));
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
