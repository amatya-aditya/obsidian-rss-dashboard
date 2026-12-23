// The Obsidian the release gauntlet drives (#2138): its own profile, opened on
// its own vault and stopped by exact profile path, so an Obsidian that someone
// else has open is never touched. See docs/development/release-gauntlet.md.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { buildOpenScript } from "./fixture-drive-open-script.mjs";
import {
  launchObsidian,
  listProcesses,
  profileProcessIds,
  stopProfile,
} from "./obsidian-profile.mjs";

const STOP_TIMEOUT_MS = 15_000;
/** Time for a new profile to write its trust choice to disk before it is stopped. */
const PROFILE_SETTLE_MS = 3000;

function script(name, args) {
  const result = spawnSync(
    process.execPath,
    [join(import.meta.dirname, name), ...args],
    { encoding: "utf8" },
  );
  if (result.status !== 0) {
    throw new Error(
      `${name} ${args.join(" ")} failed:\n${result.stdout}${result.stderr}`,
    );
  }
  return result.stdout;
}

/** Stops the Obsidian on `profile`, if any, and waits until it is gone. */
export async function stopAndWait(profile) {
  stopProfile({ profile, log: () => {} });
  const deadline = Date.now() + STOP_TIMEOUT_MS;
  while (profileProcessIds(listProcesses(), profile).length > 0) {
    if (Date.now() > deadline) {
      throw new Error(`Obsidian on ${profile} did not stop.`);
    }
    await sleep(250);
  }
}

/**
 * Closes a session that is used again. Obsidian needs a moment to store that
 * the vault is trusted, or it asks again at the next start.
 */
export async function closeSession(profile) {
  await sleep(PROFILE_SETTLE_MS);
  await stopAndWait(profile);
}

/** Starts Obsidian on a new profile with `vault` open and the plugin enabled. */
export function openSession({ exe, profile, vault, buildDir }) {
  script("obsidian-profile.mjs", [
    "doctor",
    "--profile",
    profile,
    "--vault",
    vault,
    "--repo",
    buildDir,
    "--installer",
    exe,
    "--launch",
  ]);
  const scratch = mkdtempSync(join(tmpdir(), "gauntlet-open-"));
  try {
    const openScript = join(scratch, "open.js");
    writeFileSync(openScript, buildOpenScript(vault));
    script("obsidian-cdp.mjs", [
      "--profile",
      profile,
      "--wait",
      "20000",
      "eval",
      openScript,
    ]);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  const guard = ["--profile", profile, "--expect-vault", vault];
  script("obsidian-cdp.mjs", [...guard, "enable-plugin"]);
  script("obsidian-cdp.mjs", [...guard, "prepare-vault"]);
}

/**
 * Makes a profile that opens `vault` with the plugin trusted, then closes it,
 * so later starts need no click.
 */
export async function prepareProfile(options) {
  try {
    openSession(options);
    await sleep(PROFILE_SETTLE_MS);
  } finally {
    await stopAndWait(options.profile);
  }
}

/** How many Obsidian apps are open, counting each app once. */
export function countOtherObsidians(processes = listProcesses()) {
  return processes.filter(
    ({ commandLine }) =>
      /^"?[^"]*[\\/]obsidian(\.exe)?("|\s|$)/i.test(commandLine) &&
      !commandLine.includes("--type="),
  ).length;
}

/**
 * Starts Obsidian again on a profile that `prepareProfile` or `openSession`
 * made. It opens the profile's last vault by itself.
 */
export function relaunch({ exe, profile }) {
  // Written anew by the start; the old one names a port that is closed.
  rmSync(join(profile, "DevToolsActivePort"), { force: true });
  launchObsidian({ installer: exe, profile, log: () => {} });
}
