// Builds the second device of a plugin-folder-storage vault from outside
// Obsidian: a bare vault that holds only what Obsidian Sync's plugin-folder
// filter delivers. See docs/development/fixture-vault/simulating-sync.md.
//
//   npm run fixture:sync-plugin-folder -- <second-vault> [--vault <folder>] [--dry-run] [--force]
//
// The source must be a fixture vault made with
// `npm run fixture:vault -- --storage plugin-folder`, so the script can never
// read from or write next to a real vault. It copies files; it is not a model
// of Sync (#1401 DEC-001).

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  DEFAULT_TARGET,
  MARKER_FILE,
  PLUGIN_DIR,
} from "./setup-fixture-vault.mjs";

/**
 * The only files Obsidian 1.15.1's Sync filter carries from a plugin's folder:
 * its top-level files, never a subfolder (ADR 0056). If a later Obsidian
 * release changes the filter, this list is the one line to edit.
 */
export const PLUGIN_FOLDER_SYNC_FILES = [
  "manifest.json",
  "main.js",
  "styles.css",
  "data.json",
];

/**
 * Vault files that are not plugin files. A vault opened for the first time has
 * the plugin turned off, so these are copied only when the second vault lacks
 * them, to let the plugin run there.
 */
export const VAULT_SETUP_FILES = ["app.json", "community-plugins.json"];

/** What the dashboard on the second device shows, quoted from source. */
export const EXPECTED_RESULT =
  'The dashboard shows the banner "This device has no feed data. This vault keeps its data in the plugin folder, which is not synced between devices…" (src/components/plugin-folder-data-missing-banner.ts), with no feeds or articles, and nothing is saved.';

const USAGE = `Usage: npm run fixture:sync-plugin-folder -- <second-vault> [options]

Copies the plugin folder's ${PLUGIN_FOLDER_SYNC_FILES.join(", ")} from a
plugin-folder-storage fixture vault into a bare second vault: the files
Obsidian Sync carries, and nothing from the plugin's data/ folder (ADR 0056).

  second-vault           Folder for the second device's vault. It is created if
                         missing. A folder that is not empty is refused unless
                         you pass --force.

Options:
  --vault <folder>       The first device's fixture vault (default:
                         ${DEFAULT_TARGET}/), made with
                         npm run fixture:vault -- --storage plugin-folder.
  --force                Use a non-empty folder, such as a second vault you
                         already opened. Rerun with it to reset that vault.
  --dry-run              List the files that would be copied; write nothing.
  -h, --help             Show this help.`;

export class SimulatePluginFolderSyncError extends Error {
  constructor(message) {
    super(message);
    this.name = "SimulatePluginFolderSyncError";
  }
}

export function parseArgs(argv) {
  const options = {
    second: undefined,
    vault: undefined,
    dryRun: false,
    force: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg === "--dry-run") {
      options.dryRun = true;
    } else if (arg === "--force") {
      options.force = true;
    } else if (arg === "--vault") {
      options.vault = argv[++i];
      if (options.vault === undefined) {
        throw new SimulatePluginFolderSyncError("--vault needs a folder.");
      }
    } else if (arg.startsWith("-")) {
      throw new SimulatePluginFolderSyncError(
        `Unknown option "${arg}".\n\n${USAGE}`,
      );
    } else if (options.second === undefined) {
      options.second = arg;
    } else {
      throw new SimulatePluginFolderSyncError(
        `Unexpected extra argument "${arg}".`,
      );
    }
  }

  if (!options.help && options.second === undefined) {
    throw new SimulatePluginFolderSyncError(
      `Name the second vault's folder.\n\n${USAGE}`,
    );
  }
  return options;
}

/** Throws unless `vaultDir` is a fixture vault seeded with plugin-folder storage. */
export function assertPluginFolderFixtureVault(vaultDir) {
  const markerPath = join(vaultDir, MARKER_FILE);
  if (!existsSync(markerPath)) {
    throw new SimulatePluginFolderSyncError(
      `Refusing to copy from ${vaultDir}: it has no ${MARKER_FILE} marker, so it is not a fixture vault made by npm run fixture:vault.`,
    );
  }
  let marker;
  try {
    marker = JSON.parse(readFileSync(markerPath, "utf8"));
  } catch {
    throw new SimulatePluginFolderSyncError(
      `Refusing to copy from ${vaultDir}: its ${MARKER_FILE} marker is not valid JSON.`,
    );
  }
  if (marker.storage !== "plugin-folder") {
    throw new SimulatePluginFolderSyncError(
      `Refusing to copy from ${vaultDir}: it holds ${String(marker.storage)} storage. Make it with npm run fixture:vault -- --storage plugin-folder.`,
    );
  }
}

function isSameOrInside(child, parent) {
  const path = relative(parent, child);
  return path === "" || (!path.startsWith("..") && !isAbsolute(path));
}

/**
 * Throws unless `secondDir` may receive the files: it is not the first vault,
 * its plugin folder holds nothing beyond the synced files, and it is missing or
 * empty, unless `force`.
 */
export function assertSecondVault(secondDir, firstDir, { force = false } = {}) {
  const refuse = (reason) => {
    throw new SimulatePluginFolderSyncError(
      `Refusing to use ${secondDir} as the second vault: ${reason}.`,
    );
  };

  if (
    isSameOrInside(secondDir, firstDir) ||
    isSameOrInside(firstDir, secondDir)
  ) {
    refuse("it overlaps the first vault");
  }
  if (!existsSync(secondDir)) return;
  if (!statSync(secondDir).isDirectory()) refuse("it is a file");

  const pluginDir = join(secondDir, ...PLUGIN_DIR.split("/"));
  if (existsSync(pluginDir)) {
    const extra = readdirSync(pluginDir).filter(
      (name) => !PLUGIN_FOLDER_SYNC_FILES.includes(name),
    );
    if (extra.length > 0) {
      refuse(
        `its plugin folder holds ${extra.join(", ")}, which Sync would not have delivered`,
      );
    }
  }

  if (!force && readdirSync(secondDir).length > 0) {
    refuse("it is not empty (pass --force to use it)");
  }
}

/**
 * The ordered copies: `{ from, to, kind }` with vault-relative `to`.
 * `kind` is "synced" for a plugin-folder file, "setup" for a vault file that
 * only lets the plugin run on the second device.
 */
export function planCopy(firstDir, secondDir) {
  const pluginDir = PLUGIN_DIR;
  const steps = PLUGIN_FOLDER_SYNC_FILES.map((file) => ({
    to: `${pluginDir}/${file}`,
    kind: "synced",
  }));
  for (const file of VAULT_SETUP_FILES) {
    const to = `.obsidian/${file}`;
    if (
      existsSync(join(firstDir, ".obsidian", file)) &&
      !existsSync(join(secondDir, ".obsidian", file))
    ) {
      steps.push({ to, kind: "setup" });
    }
  }
  return steps.map((step) => ({
    ...step,
    from: join(firstDir, ...step.to.split("/")),
    target: join(secondDir, ...step.to.split("/")),
  }));
}

export function simulatePluginFolderSync({
  first,
  second,
  dryRun = false,
  force = false,
  log = (line) => void line,
}) {
  const firstDir = resolve(first);
  const secondDir = resolve(second);
  assertPluginFolderFixtureVault(firstDir);
  assertSecondVault(secondDir, firstDir, { force });
  const steps = planCopy(firstDir, secondDir);

  const missing = steps.filter(
    (step) => step.kind === "synced" && !existsSync(step.from),
  );
  if (missing.length > 0) {
    throw new SimulatePluginFolderSyncError(
      `${firstDir} lacks ${missing.map((step) => step.to).join(", ")}. Run npm run build, then npm run fixture:vault -- --storage plugin-folder.`,
    );
  }

  log(
    `${dryRun ? "Dry run: would copy" : "Copying"} the plugin-folder sync files from:\n  ${firstDir}\nto the second vault:\n  ${secondDir}`,
  );
  for (const step of steps) {
    log(
      `  ${step.to}${step.kind === "setup" ? " (vault setup, not synced)" : ""}`,
    );
  }
  if (dryRun) {
    log("Nothing was written.");
    return { firstDir, secondDir, steps, written: [] };
  }

  for (const step of steps) {
    mkdirSync(dirname(step.target), { recursive: true });
    copyFileSync(step.from, step.target);
  }
  log(
    `Open the second vault in its own profile (docs/development/fixture-vault/cdp-launch.md):\n  npm run fixture:drive -- --profile <profile> --vault "${secondDir}"\nthen drive it with:\n  node scripts/obsidian-cdp.mjs --profile <profile> --expect-vault "${secondDir}"\nExpected: ${EXPECTED_RESULT}`,
  );
  return { firstDir, secondDir, steps, written: steps.map((s) => s.target) };
}

function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(2);
  }
  if (options.help) {
    console.log(USAGE);
    return;
  }

  try {
    const invokedFrom = process.env.INIT_CWD ?? process.cwd();
    simulatePluginFolderSync({
      first: options.vault
        ? resolve(invokedFrom, options.vault)
        : resolve(join(import.meta.dirname, ".."), DEFAULT_TARGET),
      second: resolve(invokedFrom, options.second),
      dryRun: options.dryRun,
      force: options.force,
      log: (line) => console.log(line),
    });
  } catch (error) {
    if (error instanceof SimulatePluginFolderSyncError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
