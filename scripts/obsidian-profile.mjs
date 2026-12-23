// Answers "which Obsidian is this test actually running?" before a checklist
// starts, and makes the answer true when it is not.
//
// A disposable `--user-data-dir` has no app archive, so Obsidian boots the
// installer's bundled build - which stays the same forever, because updates ship
// as `obsidian-<version>.asar` downloaded into the user-data directory and
// loaded at the *next* launch. A drive can therefore spend an hour on last
// year's build without a single signal saying so (#732 did exactly that).
//
// The expected version is never written down here. It is derived, in order, from
// the archive the profile will load, the newest archive on this machine, or the
// installer - whichever exists. A literal version in a script or a doc goes
// stale within weeks; the archive on disk cannot.
//
//   npm run fixture:doctor                       # passive: files and the log
//   npm run fixture:doctor -- --json
//   node scripts/obsidian-profile.mjs prime --profile <dir>
//   node scripts/obsidian-profile.mjs doctor --profile <dir> --verify
//   node scripts/obsidian-profile.mjs doctor --profile <dir> --launch
//
// The profile is primed by copying an archive Obsidian itself downloaded, so a
// run starts on the build the maintainer actually runs, offline. Downloading is
// opt-in (`--fetch`) and documented as unverified-signature: only Obsidian's own
// updater checks the signature.
//
// Attaching to the running app lives in obsidian-cdp.mjs; this script only reads
// the profile, the log, and the fixture's build files. `doctor` is passive unless
// `--launch` explicitly asks it to refresh the profile and start Obsidian.

import { spawn, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, posix, resolve, win32 } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

import {
  ObsidianReleaseError,
  compareVersions,
  downloadReleaseAsar,
  fetchNewestRelease,
  isOlder,
  listLocalAsars,
  newestLocalAsar,
  readAsarVersion,
  scanLocalAsars,
  VERSION_PATTERN,
} from "./obsidian-release.mjs";

const SCRIPT_DIR = import.meta.dirname;
const ROOT_DIR = resolve(SCRIPT_DIR, "..");
const HARNESS = join(SCRIPT_DIR, "obsidian-cdp.mjs");

export const DEFAULT_INSTALLER = "C:\\Program Files\\Obsidian\\Obsidian.exe";
const LOG_NAME = "obsidian.log";
const INSTALLER_ASAR = "resources/obsidian.asar";
const FIXTURE_VAULT = ".fixture-vault";

/** The line Obsidian writes when it picks the app package to load. */
const LOADED_APP_LINE = /Loaded (?:main|updated) app (?:package )?(.+)$/gm;

const COMMANDS = ["prime", "version", "doctor", "stop", "help"];

const USAGE = `Check, and make true, which Obsidian build a test drive runs.

Usage: node scripts/obsidian-profile.mjs [options] <command>

Commands:
  prime              Put the newest app archive this machine already has into
                     <profile>, so the next launch loads it. Offline; it copies
                     an archive Obsidian itself downloaded.
  version            Print the versions involved: the profile's archive, the
                     newest archive on this machine, and the installer's.
  doctor             Compare what the profile will load, what the log says
                     loaded, and the fixture build. Older supported versions
                     warn and continue; the plugin's minAppVersion still fails.
  stop               Stop the Obsidian processes whose --user-data-dir is exactly
                     <profile>, and no others. Needs --profile.

Options:
  --profile <dir>        Disposable --user-data-dir. Required by prime and stop;
                         doctor and version read it when given.
  --app-data <dir>       Obsidian's real user-data directory, where its
                         downloaded archives live. Default:
                         %APPDATA%\\obsidian.
  --installer <path>     The installed executable. Default:
                         ${DEFAULT_INSTALLER}
  --repo <dir>           Repository root holding .fixture-vault and main.js.
                         Default: this script's parent.
  --vault <dir>          Fixture vault. Default: <repo>/${FIXTURE_VAULT}.
  --expect-version <v>   Assert this version instead of the derived one. Use it
                         for a release-gate run, never as a standing default.
  --refresh              With prime, replace an archive the profile already
                         holds when a newer one is available.
  --fetch                With prime, download the newest public archive when
                         this machine has none. Asks for nothing: passing the
                         flag is the consent. Obsidian's signature is NOT
                         verified by this path.
  --verify               With doctor, attach over CDP and read the running
                         version and plugin identity as well. Read-only; needs
                         the app running.
  --launch               With doctor, copy the newest updater-managed archive
                         when available, start Obsidian, and report what loaded.
                         Without a cached archive, keep the profile/installer
                         build and report the version source.
  --delete               With stop, delete the profile directory afterwards. It
                         refuses a directory without obsidian.log or
                         DevToolsActivePort, and Obsidian's own data directory.
  --json                 Print machine-readable output.
  -h, --help             Show this help.`;

export function parseArgs(argv, env = process.env) {
  const options = {
    command: undefined,
    args: [],
    profile: env.CDP_PROFILE || undefined,
    appData: env.APPDATA ? join(env.APPDATA, "obsidian") : undefined,
    installer: DEFAULT_INSTALLER,
    repo: ROOT_DIR,
    vault: undefined,
    expectVersion: undefined,
    refresh: false,
    fetch: false,
    verify: false,
    launch: false,
    delete: false,
    json: false,
    help: false,
  };

  const value = (index, name, inline) => {
    if (inline !== undefined) return inline;
    const next = argv[index + 1];
    if (next === undefined || next.startsWith("--")) {
      throw new ObsidianReleaseError(`Option ${name} needs a value.`);
    }
    return next;
  };

  const positionals = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const [flag, inline] = arg.startsWith("--")
      ? [
          arg.slice(0, arg.includes("=") ? arg.indexOf("=") : undefined),
          arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : undefined,
        ]
      : [arg, undefined];

    if (flag === "-h" || flag === "--help") {
      options.help = true;
    } else if (flag === "--json") {
      options.json = true;
    } else if (flag === "--refresh") {
      options.refresh = true;
    } else if (flag === "--fetch") {
      options.fetch = true;
    } else if (flag === "--verify") {
      options.verify = true;
    } else if (flag === "--launch") {
      options.launch = true;
    } else if (flag === "--delete") {
      options.delete = true;
    } else if (flag === "--profile") {
      const profile = value(index, "--profile", inline);
      // Absolute, so `stop` finds the process however the launch spelled it.
      options.profile = pathFlavour(profile).isAbsolute(profile)
        ? profile
        : resolve(profile);
      if (inline === undefined) index += 1;
    } else if (flag === "--app-data") {
      options.appData = value(index, "--app-data", inline);
      if (inline === undefined) index += 1;
    } else if (flag === "--installer") {
      options.installer = value(index, "--installer", inline);
      if (inline === undefined) index += 1;
    } else if (flag === "--repo") {
      options.repo = value(index, "--repo", inline);
      if (inline === undefined) index += 1;
    } else if (flag === "--vault") {
      options.vault = value(index, "--vault", inline);
      if (inline === undefined) index += 1;
    } else if (flag === "--expect-version") {
      options.expectVersion = value(index, "--expect-version", inline);
      if (inline === undefined) index += 1;
      if (!VERSION_PATTERN.test(options.expectVersion)) {
        throw new ObsidianReleaseError(
          `--expect-version expects a version like 1.15.0, got "${options.expectVersion}".`,
        );
      }
    } else if (arg.startsWith("-") && arg !== "-") {
      throw new ObsidianReleaseError(`Unknown option "${arg}".\n\n${USAGE}`);
    } else {
      positionals.push(arg);
    }
  }

  const [command, ...args] = positionals;
  if (options.help) return options;
  if (command === undefined) {
    throw new ObsidianReleaseError(`No command given.\n\n${USAGE}`);
  }
  if (!COMMANDS.includes(command)) {
    throw new ObsidianReleaseError(`Unknown command "${command}".\n\n${USAGE}`);
  }
  if (command === "help") {
    options.help = true;
    return options;
  }
  if (command === "prime" && !options.profile) {
    throw new ObsidianReleaseError(
      "prime needs --profile: the disposable --user-data-dir to prime.",
    );
  }
  if (command === "stop" && !options.profile) {
    throw new ObsidianReleaseError(
      "stop needs --profile: the --user-data-dir whose Obsidian to stop.",
    );
  }
  options.command = command;
  options.args = args;
  options.vault = options.vault ?? join(options.repo, FIXTURE_VAULT);
  return options;
}

/**
 * A path's flavour, chosen from the path itself rather than the host. A drive
 * letter or a backslash means Windows even when the tests run on Linux, where
 * `dirname("C:\\...")` would otherwise answer ".".
 */
export function pathFlavour(value) {
  const text = String(value ?? "");
  return /^[A-Za-z]:[\\/]/.test(text) || text.includes("\\") ? win32 : posix;
}

/** The installed build's app archive, the one a fresh profile boots. */
export function installerAsarPath(installerPath) {
  const flavour = pathFlavour(installerPath);
  return flavour.join(flavour.dirname(String(installerPath)), INSTALLER_ASAR);
}

/**
 * The last app package Obsidian's log names, with the version that package
 * carries. `readVersion` is injected so the parsing is tested without archives.
 *
 * The log is the only local record of what actually loaded: Obsidian writes
 * `Loaded main app package <path>` when it boots the installer build and
 * `Loaded updated app <path>` when it boots a downloaded archive.
 */
export function parseLoadedAppLog(text, readVersion = readAsarVersion) {
  let last;
  for (const match of String(text ?? "").matchAll(LOADED_APP_LINE)) {
    last = match[1].trim();
  }
  if (!last) return undefined;
  return { path: last, version: readVersion(last) };
}

/** Number of app-package load records already present in an Obsidian log. */
export function countLoadedAppLines(text) {
  const expression = new RegExp(LOADED_APP_LINE.source, "gm");
  return [...String(text ?? "").matchAll(expression)].length;
}

/**
 * Waits for this launch to append an app-package load record. If Obsidian
 * routes the request to an already-running process or fails to start, return
 * the last recorded identity and make that limitation visible to the caller.
 *
 * @param {string} profile
 * @param {number} previousLoadCount
 * @param {{ timeoutMs?: number, intervalMs?: number, now?: () => number, delay?: (milliseconds: number) => Promise<void> }} [options]
 * @returns {Promise<{ observed: boolean, loaded?: { path: string, version?: string } }>}
 */
export async function waitForProfileLoad(
  profile,
  previousLoadCount,
  { timeoutMs = 60_000, intervalMs = 250, now = () => Date.now(), delay } = {},
) {
  const wait =
    delay ??
    ((ms) => new Promise((resolveDelay) => setTimeout(resolveDelay, ms)));
  const deadline = now() + timeoutMs;

  while (true) {
    const logText = readFileSyncSafe(join(profile, LOG_NAME)) ?? "";
    const loaded = parseLoadedAppLog(logText);
    const observed = countLoadedAppLines(logText) > previousLoadCount;
    if (observed || now() >= deadline) return { observed, loaded };
    await wait(intervalMs);
  }
}

/**
 * The version a drive should expect, and where that expectation came from.
 * Order: an explicit --expect-version, the profile's archive, the newest archive
 * on this machine, the installer's.
 *
 * @param {{ expectVersion?: string, profileAsar?: { version: string }, newestLocal?: { version: string }, installerVersion?: string }} [input]
 * @returns {{ version: string | undefined, source: string }}
 */
export function selectExpectedVersion({
  expectVersion,
  profileAsar,
  newestLocal,
  installerVersion,
} = {}) {
  if (expectVersion) {
    return { version: expectVersion, source: "expect-version" };
  }
  if (profileAsar?.version) {
    return { version: profileAsar.version, source: "profile" };
  }
  if (newestLocal?.version) {
    return { version: newestLocal.version, source: "newest-local" };
  }
  if (installerVersion) {
    return { version: installerVersion, source: "installer" };
  }
  return { version: undefined, source: "unknown" };
}

/**
 * Compares the app that loaded with the requested/derived target. A version
 * mismatch is evidence to report, not a reason to prevent checks, as long as the
 * app still meets the plugin's separate minAppVersion floor.
 *
 * @param {{ expected?: { version?: string, source?: string }, loaded?: { version?: string, path?: string }, installerVersion?: string }} [input]
 * @returns {{ status: "ok" | "warn" | "fail", severity: string, message: string }}
 */
export function assessVersion({ expected, loaded, installerVersion } = {}) {
  const expectedVersion = expected?.version;
  const loadedVersion = loaded?.version;

  if (!expectedVersion) {
    return {
      status: "warn",
      severity: "unknown",
      message:
        "No app archive found, so the expected version is unknown. Run prime, or pass --expect-version.",
    };
  }
  if (!loadedVersion) {
    return {
      status: "warn",
      severity: "unloaded",
      message: `No load line in ${LOG_NAME} yet. Launch Obsidian once on this profile, then re-run doctor.`,
    };
  }

  const mismatch = compareVersions(loadedVersion, expectedVersion);
  if (mismatch === 0) {
    return {
      status: "ok",
      severity: "none",
      message: `Running ${loadedVersion}, the expected build.`,
    };
  }

  const older = mismatch < 0;
  const detail = older
    ? `Running ${loadedVersion}, older than the expected ${expectedVersion} (${expected?.source}).`
    : `Running ${loadedVersion}, newer than the expected ${expectedVersion} (${expected?.source}).`;

  if (!older) {
    return { status: "warn", severity: "newer", message: detail };
  }

  const installerDetail =
    installerVersion && loadedVersion === installerVersion
      ? ` That is the installer's build; the exe's ProductVersion (${installerVersion}) is not the running app version.`
      : "";
  return {
    status: "warn",
    severity: "older",
    message: `${detail}${installerDetail} Continuing with ${loadedVersion}; record it with the fixture evidence.`,
  };
}

/**
 * The narrowest desktop canvas the harness allows. Below it a drive is in the
 * compact layout, which hides the sidebar and moves header controls into the
 * menu — so a row "passing" there is testing a different screen.
 */
export const DESKTOP_FLOOR = 1400;

/**
 * Judges the viewport a verified run is using. The floor is the only hard rule:
 * a row captured below it exercises the compact layout, so it cannot stand in
 * for a desktop row. Exported for unit tests.
 *
 * @param {{ width?: number, band?: string, onEdge?: boolean } | undefined} viewport
 */
export function assessViewport(viewport) {
  if (!viewport || typeof viewport.width !== "number") {
    return {
      status: "warn",
      message: "Viewport not reported; record it beside every capture.",
    };
  }
  if (viewport.width < DESKTOP_FLOOR) {
    return {
      status: "fail",
      message: `Viewport ${viewport.width}px is below the desktop floor ${DESKTOP_FLOOR}px. Run "node scripts/obsidian-cdp.mjs --profile <dir> viewport desktop" before the desktop rows.`,
    };
  }
  if (viewport.onEdge) {
    return {
      status: "warn",
      message: `Viewport ${viewport.width}px sits on a layout breakpoint (band ${viewport.band}); re-run at a width inside a band.`,
    };
  }
  return {
    status: "ok",
    message: `Viewport ${viewport.width}px, band ${viewport.band}.`,
  };
}

/** Trims an archive to a printable label, keeping the path for evidence. */
function describeAsar(entry) {
  if (!entry) return undefined;
  return { version: entry.version, path: entry.path };
}

/**
 * Puts the newest archive this machine has into `profile`, so the next launch
 * loads it. Returns the archive the profile now holds.
 *
 * @param {object} [input]
 * @param {string} [input.profile]
 * @param {string} [input.appData]
 * @param {boolean} [input.refresh]
 * @param {boolean} [input.fetch]
 * @param {(message: string) => void} [input.log]
 * @param {(version: string) => Promise<Buffer | Uint8Array>} [input.downloadAsar]
 * @param {() => Promise<{ version: string }>} [input.newestRelease]
 * @returns {Promise<{ version: string, path: string, copied: boolean }>}
 */
export async function primeProfile({
  profile,
  appData,
  refresh = false,
  fetch: allowFetch = false,
  log = console.log,
  downloadAsar = downloadReleaseAsar,
  newestRelease = fetchNewestRelease,
} = {}) {
  if (!profile) {
    throw new ObsidianReleaseError("prime needs a profile directory.");
  }
  mkdirSync(profile, { recursive: true });
  const flavour = pathFlavour(profile);

  const existing = newestLocalAsar(profile);
  const local = newestLocalAsar(appData);

  if (existing && !local) {
    const verified = readAsarVersion(existing.path);
    if (!verified) {
      throw new ObsidianReleaseError(
        `The profile's archive ${existing.path} does not declare a readable version; delete it and prime again.`,
      );
    }
    log(
      `Profile already holds Obsidian ${existing.version}; this machine has no newer archive to copy.`,
    );
    return { version: existing.version, path: existing.path, copied: false };
  }

  if (existing && !refresh && !isOlder(existing.version, local.version)) {
    const verified = readAsarVersion(existing.path);
    if (!verified) {
      throw new ObsidianReleaseError(
        `The profile's archive ${existing.path} does not declare a readable version; delete it and prime again.`,
      );
    }
    log(
      `Profile already holds Obsidian ${existing.version} (${existing.path}). Pass --refresh to replace it.`,
    );
    return { version: existing.version, path: existing.path, copied: false };
  }

  let source = local;
  if (!source) {
    if (!allowFetch) {
      throw new ObsidianReleaseError(
        `No obsidian-<version>.asar in ${appData ?? "(no app-data directory)"}, so there is nothing to copy. Pass --fetch to download the newest public archive (Obsidian's signature is not verified by that path), or launch Obsidian once so its updater downloads the archive.`,
      );
    }
    const release = await newestRelease();
    const bytes = await downloadAsar(release.version);
    const path = flavour.join(profile, `obsidian-${release.version}.asar`);
    writeFileSync(path, bytes);
    const verified = readAsarVersion(path);
    if (verified !== release.version) {
      throw new ObsidianReleaseError(
        `Downloaded ${release.version} but the archive declares ${verified ?? "nothing"}; refusing to launch it.`,
      );
    }
    log(`Downloaded and primed Obsidian ${verified} (${path}).`);
    return { version: verified, path, copied: true };
  }

  const target = flavour.join(profile, flavour.basename(String(source.path)));
  copyFileSync(source.path, target);
  const verified = readAsarVersion(target);
  if (verified !== source.version) {
    throw new ObsidianReleaseError(
      `Copied ${source.version} but the archive declares ${verified ?? "nothing"}; among ${
        listLocalAsars(profile)
          .map((entry) => entry.version)
          .join(", ") || "none"
      } the next launch may load another build. Delete ${target} and re-prime.`,
    );
  }
  log(`Primed ${profile} with Obsidian ${verified} (${target}).`);
  return { version: verified, path: target, copied: true };
}

function rejectedArchiveNote(...directories) {
  const rejected = directories.flatMap(
    (directory) => scanLocalAsars(directory).rejected,
  );
  if (rejected.length === 0) return "";
  return ` Skipped invalid local archive(s): ${rejected
    .map(({ path, reason }) => `${path} (${reason})`)
    .join("; ")}.`;
}

/**
 * Prepares an isolated app profile for `doctor --launch`. Only a valid archive
 * already downloaded by Obsidian is copied. If none is available, preserve an
 * existing profile archive or let Obsidian start from its installer build.
 *
 * @param {{profile?: string, appData?: string, installer?: string, log?: (message: string) => void}} [input]
 * @returns {Promise<{version?: string, path?: string, copied: boolean, source: string, status: string, updaterVersion?: string, message: string}>}
 */
export async function prepareProfileForLaunch({
  profile,
  appData,
  installer = DEFAULT_INSTALLER,
  log = () => {},
} = {}) {
  if (!profile) {
    throw new ObsidianReleaseError("--launch needs --profile.");
  }

  const updaterScan = scanLocalAsars(appData);
  const updaterArchive = updaterScan.archives[0];
  const updaterRejectedNote = rejectedArchiveNote(appData);
  if (updaterArchive) {
    const result = await primeProfile({ profile, appData, log: () => {} });
    const source = result.copied ? "updater-cache" : "profile";
    const message =
      (result.copied
        ? `Refreshed the profile from Obsidian's updater archive ${result.version}.`
        : `Kept the profile's Obsidian ${result.version} archive; it is not older than the updater archive ${updaterArchive.version}.`) +
      updaterRejectedNote;
    log(message);
    return {
      ...result,
      source,
      status: result.copied ? "refreshed" : "current",
      updaterVersion: updaterArchive.version,
      message,
    };
  }

  const profileScan = scanLocalAsars(profile);
  const profileArchive = profileScan.archives[0];
  const rejectedNote = rejectedArchiveNote(appData, profile);
  if (profileArchive) {
    const message = `No valid updater-managed archive was found; continuing with the profile's Obsidian ${profileArchive.version} archive.${rejectedNote}`;
    log(message);
    return {
      ...profileArchive,
      copied: false,
      source: "profile",
      status: "fallback",
      updaterVersion: undefined,
      message,
    };
  }

  const path = installerAsarPath(installer);
  const version = readAsarVersion(path);
  const message = version
    ? `No valid updater-managed archive was found; continuing with the installer's Obsidian ${version} build.${rejectedNote}`
    : `No valid updater-managed archive or readable installer build was found; continuing to launch Obsidian and recording its version if available.${rejectedNote}`;
  log(message);
  return {
    version,
    path,
    copied: false,
    source: "installer",
    status: "fallback",
    updaterVersion: undefined,
    message,
  };
}

/** sha256 of a file, or undefined when it is absent. */
export function hashFile(path) {
  if (!existsSync(path)) return undefined;
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

/** The plugin's install folder inside the fixture vault. */
export function fixturePluginDir({ repo, vault } = {}) {
  return join(
    vault ?? join(repo, FIXTURE_VAULT),
    ".obsidian",
    "plugins",
    "rss-dashboard",
  );
}

/**
 * The repo build vs the build copied into the fixture vault. `main.js` and
 * `styles.css` are gitignored, so a fresh worktree has neither until it builds.
 *
 * @param {{ repo?: string, vault?: string }} [input]
 * @returns {{ name: string, repo?: string, fixture?: string, state: string }[]}
 */
export function compareFixtureBuild({ repo, vault } = {}) {
  const pluginDir = fixturePluginDir({ repo, vault });
  const artifacts = ["main.js", "styles.css"];
  const rows = [];
  for (const name of artifacts) {
    const repoHash = hashFile(join(repo, name));
    const fixtureHash = hashFile(join(pluginDir, name));
    rows.push({
      name,
      repo: repoHash,
      fixture: fixtureHash,
      state:
        repoHash === undefined
          ? "no-repo-build"
          : fixtureHash === undefined
            ? "not-copied"
            : repoHash === fixtureHash
              ? "match"
              : "stale",
    });
  }
  return rows;
}

/**
 * Judges whether the plugin code in the running window is the code on disk.
 * Both halves are required: the repo build must equal the vault copy, and the
 * running `onload` text must appear verbatim in the vault's `main.js`.
 * `unverifiable` is deliberate when the probe could not run, the instance is
 * missing, or the source is `[native code]`: none of those says anything about
 * whether the file chain is right, and none should be blamed on the plugin.
 *
 * @param {{ build?: { name: string, state: string }[], probe?: { ok?: boolean, instance?: boolean, onloadSource?: string, reason?: string }, vaultMain?: string }} [input]
 * @returns {{ status: "ok" | "fail" | "unverifiable", mainJs: string, sourceLength?: number, message: string }}
 */
export function compareRunningBuild({ build = [], probe, vaultMain } = {}) {
  const mainJs =
    build.find((row) => row.name === "main.js")?.state ?? "unknown";
  const source =
    typeof probe?.onloadSource === "string" ? probe.onloadSource : undefined;

  if (!probe) {
    return {
      status: "unverifiable",
      mainJs,
      message:
        "The running plugin could not be probed; run plugin-build with --profile and --expect-vault <the open vault>.",
    };
  }
  if (probe.ok === false) {
    const reason = String(probe.reason ?? "no reason reported").trim();
    return {
      status: "unverifiable",
      mainJs,
      message: `The running plugin could not be probed: ${reason}`,
    };
  }
  if (!probe.instance) {
    return {
      status: "unverifiable",
      mainJs,
      message:
        "The plugin instance is not loaded, so the running code cannot be identified.",
    };
  }
  if (!source) {
    return {
      status: "unverifiable",
      mainJs,
      message:
        "The running plugin has no readable onload source, so it cannot be matched to a file.",
    };
  }
  if (source.includes("[native code]")) {
    return {
      status: "unverifiable",
      mainJs,
      message:
        "The running onload is native code, so it cannot be matched to a file.",
    };
  }
  if (mainJs !== "match") {
    const remedy =
      mainJs === "no-repo-build"
        ? "Run npm run build first."
        : `Run npm run fixture:vault -- --plugin-only, then reload the app.`;
    return {
      status: "fail",
      mainJs,
      message: `The fixture vault's main.js is ${mainJs}, so the loaded code cannot be the repo build. ${remedy}`,
    };
  }
  if (!vaultMain?.includes(source)) {
    return {
      status: "fail",
      mainJs,
      message:
        "The running onload is not in the vault's main.js: the app is running a different bundle. Reload after copying the build.",
    };
  }
  return {
    status: "ok",
    mainJs,
    sourceLength: source.length,
    message:
      "The running onload is in the vault's main.js, and the vault copy matches the repo build.",
  };
}

/** The plugin's own declared support floor, from the repo's manifest. */
export function readPluginFloor(repo) {
  const text = readFileSyncSafe(join(repo, "manifest.json"));
  if (!text) return undefined;
  try {
    const manifest = JSON.parse(text);
    return {
      version: String(manifest.version ?? ""),
      minAppVersion: String(manifest.minAppVersion ?? ""),
    };
  } catch {
    return undefined;
  }
}

function readFileSyncSafe(path) {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
}

/** Asks the harness for the running version, without changing the window. */
function verifyRunningVersion({ options, env }) {
  if (!options.profile) return undefined;
  const result = spawnSync(
    process.execPath,
    [HARNESS, "--profile", options.profile, "--json", "version"],
    { encoding: "utf8", env },
  );
  if (result.status !== 0) return undefined;
  try {
    return JSON.parse(result.stdout.trim());
  } catch {
    return undefined;
  }
}

/** Asks the harness what the window's viewport is right now. Read-only. */
function verifyViewport({ options, env }) {
  if (!options.profile) return undefined;
  const result = spawnSync(
    process.execPath,
    [HARNESS, "--profile", options.profile, "--json", "viewport", "report"],
    { encoding: "utf8", env },
  );
  if (result.status !== 0) return undefined;
  try {
    return JSON.parse(result.stdout.trim());
  } catch {
    return undefined;
  }
}

/** Asks the harness which plugin code is in memory. Read-only. */
function verifyPluginBuild({ options, env }) {
  if (!options.profile) {
    return { ok: false, reason: "no --profile was given" };
  }
  const result = spawnSync(
    process.execPath,
    [
      HARNESS,
      "--profile",
      options.profile,
      "--expect-vault",
      options.vault,
      "--json",
      "plugin-build",
    ],
    { encoding: "utf8", env },
  );
  if (result.status !== 0) {
    const reason =
      result.error?.message ||
      String(result.stderr ?? "")
        .trim()
        .split(/\r?\n/, 1)[0] ||
      `plugin-build exited with status ${result.status}`;
    return { ok: false, reason };
  }
  try {
    return { ok: true, ...JSON.parse(result.stdout.trim()) };
  } catch {
    return { ok: false, reason: "plugin-build printed no readable JSON" };
  }
}

/** The three versions that matter before a launch, without the doctor's noise. */
function renderVersionTable(report) {
  const rows = [
    [
      "profile app",
      report.profileAsar
        ? `${report.profileAsar.version}  ${report.profileAsar.path}`
        : report.profile
          ? "(none yet — run prime)"
          : "(no profile given)",
    ],
    [
      "newest local",
      report.newestLocal
        ? `${report.newestLocal.version}  ${report.newestLocal.path}`
        : "(none)",
    ],
    [
      "installer",
      report.installerVersion
        ? `${report.installerVersion}  ${report.installerAsar}`
        : "not readable",
    ],
    [
      "expected",
      report.expected.version
        ? `${report.expected.version}  (${report.expected.source})`
        : "unknown",
    ],
  ];
  const width = Math.max(...rows.map(([label]) => label.length));
  return rows
    .map(([label, value]) => `  ${label.padEnd(width)}  ${value}`)
    .join("\n");
}

function formatIdentityTable(report) {
  const rows = [];
  const add = (label, value) => rows.push([label, value ?? "-"]);
  add("profile", report.profile);
  add(
    "profile app",
    report.profileAsar
      ? `${report.profileAsar.version}  ${report.profileAsar.path}`
      : undefined,
  );
  add(
    "loaded (log)",
    report.loaded
      ? `${report.loaded.version ?? "unreadable"}  ${report.loaded.path}`
      : "no load line yet",
  );
  add(
    "newest local",
    report.newestLocal
      ? `${report.newestLocal.version}  ${report.newestLocal.path}`
      : undefined,
  );
  add(
    "installer",
    report.installerVersion
      ? `${report.installerVersion}  ${report.installerAsar}`
      : "not readable",
  );
  add(
    "expected",
    report.expected.version
      ? `${report.expected.version}  (${report.expected.source})`
      : undefined,
  );
  add(
    "running (attached)",
    report.running ? (report.running.version ?? "unreadable") : undefined,
  );
  add("plugin code", report.identity?.status);
  add(
    "plugin floor",
    report.pluginFloor
      ? `minAppVersion ${report.pluginFloor.minAppVersion}  (plugin ${report.pluginFloor.version})`
      : undefined,
  );
  for (const row of report.build ?? []) {
    add(
      `fixture ${row.name}`,
      `${row.state}${row.state === "match" ? "" : `  repo ${row.repo?.slice(0, 12) ?? "-"} / vault ${row.fixture?.slice(0, 12) ?? "-"}`}`,
    );
  }
  const width = Math.max(...rows.map(([label]) => label.length));
  return rows
    .map(([label, value]) => `  ${label.padEnd(width)}  ${value}`)
    .join("\n");
}

/** Collects the identity report from files, the log, and optionally the app. */
export async function buildDoctorReport(
  options,
  env = process.env,
  probes = {},
) {
  const profile = options.profile;
  const profileAsar = profile ? newestLocalAsar(profile) : undefined;
  const newestLocal = newestLocalAsar(options.appData);
  const installerAsar = installerAsarPath(options.installer);
  const installerVersion = readAsarVersion(installerAsar);
  const expected = selectExpectedVersion({
    expectVersion: options.expectVersion,
    profileAsar,
    newestLocal,
    installerVersion,
  });

  const logText = profile
    ? readFileSyncSafe(join(profile, LOG_NAME))
    : undefined;
  const loaded = logText ? parseLoadedAppLog(logText) : undefined;

  const pluginFloor = readPluginFloor(options.repo);
  const build = compareFixtureBuild({
    repo: options.repo,
    vault: options.vault,
  });

  let running;
  let viewport;
  let pluginBuild;
  if (options.verify && profile) {
    running = verifyRunningVersion({ options, env });
  }
  if (options.verify && profile) {
    viewport = verifyViewport({ options, env });
    pluginBuild = (probes.pluginBuild ?? verifyPluginBuild)({ options, env });
  }
  const viewportVerdict = options.verify
    ? assessViewport(viewport)
    : { status: "ok", message: "Not checked (pass --verify)." };
  const identity = options.verify
    ? compareRunningBuild({
        build,
        probe: pluginBuild,
        vaultMain: readFileSyncSafe(
          join(
            fixturePluginDir({ repo: options.repo, vault: options.vault }),
            "main.js",
          ),
        ),
      })
    : {
        status: "unverifiable",
        mainJs: build.find((row) => row.name === "main.js")?.state ?? "unknown",
        message: "Not checked (pass --verify).",
      };

  const versionToAssess = running?.version
    ? { version: running.version, path: running.source ?? "renderer" }
    : loaded;
  const verdict = options.profile
    ? assessVersion({
        expected,
        loaded: versionToAssess,
        installerVersion,
      })
    : {
        status: "warn",
        severity: "no-profile",
        message:
          "No --profile given, so this machine's archives were checked but no run's identity was. Pass --profile <dir> to check a drive.",
      };

  const actualVersion = running?.version ?? loaded?.version;
  const floorVerdict =
    pluginFloor?.minAppVersion && actualVersion
      ? compareVersions(actualVersion, pluginFloor.minAppVersion) < 0
        ? {
            status: "fail",
            message: `The loaded build ${actualVersion} is below the plugin's minAppVersion ${pluginFloor.minAppVersion}.`,
          }
        : {
            status: "ok",
            message: `Loaded build ${actualVersion} is at or above minAppVersion ${pluginFloor.minAppVersion}.`,
          }
      : { status: "warn", message: "minAppVersion not compared." };

  return {
    profile,
    appData: options.appData,
    installer: options.installer,
    installerAsar,
    installerVersion,
    profilePreparation: probes.profilePreparation,
    profileAsar,
    newestLocal: describeAsar(newestLocal),
    loaded,
    expected,
    running,
    verifyRequested: Boolean(options.verify),
    viewport,
    viewportVerdict,
    identity,
    pluginFloor,
    build,
    verdict,
    floorVerdict,
  };
}

function renderReport(report) {
  const lines = ["Obsidian harness identity", formatIdentityTable(report), ""];
  if (report.profilePreparation) {
    lines.push(`  profile: ${report.profilePreparation.message}`);
  }
  if (report.profilePreparation?.loadObserved === false) {
    lines.push(
      "  warn: no new app-load line was observed; the loaded version may be from an earlier launch.",
    );
  }
  lines.push(
    `  ${report.verdict.status === "ok" ? "ok" : report.verdict.status}: ${report.verdict.message}`,
  );
  lines.push(`  floor: ${report.floorVerdict.message}`);
  const viewportVerdict = report.viewportVerdict;
  if (viewportVerdict) {
    lines.push(
      `  viewport: ${viewportVerdict.status === "ok" ? "" : `${viewportVerdict.status}: `}${viewportVerdict.message}`,
    );
  }
  const identity = report.identity;
  if (identity) {
    lines.push(
      `  identity: ${identity.status === "ok" ? "" : `${identity.status}: `}${identity.message}`,
    );
  }
  if (report.verifyRequested && !report.running) {
    lines.push(
      "  warn: --verify could not attach; the app may not be running on this profile. The log and archive were still checked.",
    );
  }
  for (const row of report.build ?? []) {
    if (row.state === "stale") {
      lines.push(
        `  warn: ${row.name} in the fixture vault is stale — run npm run fixture:vault -- --plugin-only`,
      );
    }
    if (row.state === "no-repo-build") {
      lines.push(
        `  warn: no repo ${row.name}; run npm run build before comparing the fixture build`,
      );
    }
  }
  return lines.join("\n");
}

export async function runCommand(
  options,
  env = process.env,
  dependencies = {},
) {
  const log = dependencies.log ?? console.log;
  const narrative = options.json ? () => {} : log;
  if (options.command === "version") {
    const profileAsar = options.profile
      ? newestLocalAsar(options.profile)
      : undefined;
    const newestLocal = newestLocalAsar(options.appData);
    const installerAsar = installerAsarPath(options.installer);
    const installerVersion = readAsarVersion(installerAsar);
    const expected = selectExpectedVersion({
      expectVersion: options.expectVersion,
      profileAsar,
      newestLocal,
      installerVersion,
    });
    const report = {
      profile: options.profile,
      appData: options.appData,
      profileAsar: describeAsar(profileAsar),
      newestLocal: describeAsar(newestLocal),
      installerAsar,
      installerVersion,
      expected,
    };
    log(
      options.json
        ? JSON.stringify(report, null, 2)
        : renderVersionTable(report),
    );
    return 0;
  }

  if (options.command === "stop") {
    const result = (dependencies.stopProfile ?? stopProfile)({
      profile: options.profile,
      remove: options.delete,
      appData: options.appData,
      log: narrative,
    });
    if (options.json) log(JSON.stringify(result, null, 2));
    return 0;
  }

  if (options.command === "prime") {
    const result = await (dependencies.primeProfile ?? primeProfile)({
      profile: options.profile,
      appData: options.appData,
      refresh: options.refresh,
      fetch: options.fetch,
      log: narrative,
    });
    if (options.json) log(JSON.stringify(result, null, 2));
    return 0;
  }

  let profilePreparation;
  if (options.launch) {
    if (!options.profile) {
      throw new ObsidianReleaseError("--launch needs --profile.");
    }
    const previousLoadCount = countLoadedAppLines(
      readFileSyncSafe(join(options.profile, LOG_NAME)),
    );
    profilePreparation = await (
      dependencies.prepareProfileForLaunch ?? prepareProfileForLaunch
    )({
      profile: options.profile,
      appData: options.appData,
      installer: options.installer,
      log: narrative,
    });
    await (dependencies.launchObsidian ?? launchObsidian)({
      ...options,
      log: narrative,
    });
    const observation = await (
      dependencies.waitForProfileLoad ?? waitForProfileLoad
    )(options.profile, previousLoadCount);
    profilePreparation.loadObserved = observation.observed;
    profilePreparation.loadedAfterLaunch = observation.loaded;
    if (observation.loaded?.version) {
      profilePreparation.message += observation.observed
        ? ` Obsidian loaded ${observation.loaded.version}.`
        : ` Last recorded app load is ${observation.loaded.version}.`;
    }
  }

  const report = await (dependencies.buildDoctorReport ?? buildDoctorReport)(
    options,
    env,
    { profilePreparation },
  );
  log(options.json ? JSON.stringify(report, null, 2) : renderReport(report));
  return report.verdict.status === "fail" ||
    report.floorVerdict.status === "fail" ||
    report.viewportVerdict?.status === "fail" ||
    report.identity?.status === "fail"
    ? 1
    : 0;
}

function comparablePath(value, flavour) {
  const text = String(value).replace(/\\/g, "/").replace(/\/+$/, "");
  return flavour === win32 ? text.toLowerCase() : text;
}

/**
 * The ids of the processes whose `--user-data-dir` is exactly `profile`.
 * Equality, not a prefix or substring: a profile named `x` must not claim the
 * Obsidian of a profile named `x2`, which belongs to another session.
 * Only the `=` form counts, since Chromium ignores `--user-data-dir <dir>`; a
 * script that takes the option that way is not an Obsidian on the profile.
 * Quotes may wrap the value or, as Node spawns it on Windows, the argument.
 * `processes` is `[{ pid, commandLine }]`.
 */
export function profileProcessIds(processes, profile) {
  const flavour = pathFlavour(profile);
  const wanted = comparablePath(profile, flavour);
  const flag = /"--user-data-dir=([^"]*)"|--user-data-dir=(?:"([^"]*)"|(\S+))/g;
  return processes
    .filter(({ commandLine }) =>
      [...String(commandLine ?? "").matchAll(flag)].some(
        (match) =>
          comparablePath(match[1] ?? match[2] ?? match[3], flavour) === wanted,
      ),
    )
    .map(({ pid }) => pid);
}

/** Every process with a command line, as `[{ pid, commandLine }]`. */
export function listProcesses() {
  if (process.platform === "win32") {
    const run = spawnSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-Command",
        "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine } | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress",
      ],
      { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
    );
    const text = run.stdout?.trim();
    if (!text) return [];
    const rows = JSON.parse(text);
    return (Array.isArray(rows) ? rows : [rows]).map((row) => ({
      pid: row.ProcessId,
      commandLine: row.CommandLine,
    }));
  }
  const run = spawnSync("ps", ["-eo", "pid=,args="], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  return (run.stdout ?? "").split("\n").flatMap((line) => {
    const match = /^\s*(\d+)\s+(.*)$/.exec(line);
    return match ? [{ pid: Number(match[1]), commandLine: match[2] }] : [];
  });
}

function looksLikeObsidianProfile(profile) {
  return (
    existsSync(join(profile, LOG_NAME)) ||
    existsSync(join(profile, "DevToolsActivePort"))
  );
}

/**
 * Stops this profile's Obsidian and nothing else, the way the test-drive docs
 * ask. With `remove` it then deletes the profile directory, but only a
 * directory that looks like an Obsidian profile and is not Obsidian's own.
 *
 * @param {{
 *   profile?: string,
 *   remove?: boolean,
 *   appData?: string,
 *   listProcesses?: () => {pid: number, commandLine: string}[],
 *   kill?: (pid: number) => void,
 *   removeDir?: (directory: string) => void,
 *   log?: (message: string) => void,
 * }} [options]
 */
export function stopProfile({
  profile,
  remove = false,
  appData,
  listProcesses: list = listProcesses,
  kill = (pid) => {
    try {
      process.kill(pid);
    } catch (error) {
      if (error?.code !== "ESRCH") throw error;
    }
  },
  removeDir = (directory) =>
    rmSync(directory, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 300,
    }),
  log = console.log,
} = {}) {
  if (!profile) {
    throw new ObsidianReleaseError("stop needs --profile.");
  }
  if (remove) {
    if (appData && resolve(profile) === resolve(appData)) {
      throw new ObsidianReleaseError(
        `Refusing to delete ${profile}: it is Obsidian's own data directory.`,
      );
    }
    if (!looksLikeObsidianProfile(profile)) {
      throw new ObsidianReleaseError(
        `Refusing to delete ${profile}: it does not look like an Obsidian profile (no ${LOG_NAME} or DevToolsActivePort).`,
      );
    }
  }
  const stopped = profileProcessIds(list(), profile);
  for (const pid of stopped) kill(pid);
  log(
    stopped.length > 0
      ? `Stopped ${stopped.length} Obsidian process(es) on ${profile}.`
      : `No Obsidian is running on ${profile}.`,
  );
  if (remove) {
    removeDir(profile);
    log(`Deleted ${profile}.`);
  }
  return { stopped, removed: remove };
}

/**
 * A window that other windows cover stops drawing, and then a scroll or a drag
 * from the debugger never ends. These keep a covered test window drawing.
 */
const KEEP_DRAWING_FLAGS = [
  "--disable-features=CalculateNativeWinOcclusion",
  "--disable-backgrounding-occluded-windows",
  "--disable-renderer-backgrounding",
];

/** Starts the installed app on the primed profile and leaves it running. */
export function launchObsidian({ installer, profile, log = console.log }) {
  if (!profile) {
    throw new ObsidianReleaseError("--launch needs --profile.");
  }
  if (!existsSync(installer)) {
    throw new ObsidianReleaseError(`No Obsidian at ${installer}.`);
  }
  const child = spawn(
    installer,
    [
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      ...KEEP_DRAWING_FLAGS,
    ],
    { detached: true, stdio: "ignore" },
  );
  child.unref();
  log(
    `Launched ${installer} on ${profile}. The debug port is in that profile's DevToolsActivePort.`,
  );
  return child.pid;
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
    return;
  }

  if (options.help) {
    console.log(USAGE);
    return;
  }

  try {
    process.exitCode = await runCommand(options);
  } catch (error) {
    console.error(
      `obsidian-profile failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  void main();
}
