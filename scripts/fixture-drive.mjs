// Launches Obsidian on a disposable profile, opens the fixture vault, enables
// the plugin and clears the window, so a checklist can be driven over CDP.
// It runs the steps in docs/development/fixture-vault.md, "Driving the vault
// over CDP", and prints the harness prefix to reuse.
//
//   npm run fixture:drive -- [--profile <dir>] [--vault <dir>]
//
// Stop only the Obsidian whose command line carries your --profile path.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT_DIR = join(import.meta.dirname, "..");
const USAGE =
  "usage: npm run fixture:drive -- [--profile <dir>] [--vault <dir>]";

function option(name, fallback) {
  const index = process.argv.indexOf(name);
  return index > 0 ? process.argv[index + 1] : fallback;
}

function node(script, args, { allowFailure = false } = {}) {
  const result = spawnSync(
    process.execPath,
    [join(ROOT_DIR, "scripts", script), ...args],
    { cwd: ROOT_DIR, encoding: "utf8" },
  );
  if (result.status !== 0 && !allowFailure) {
    console.error(
      `${script} ${args.join(" ")} failed:\n${result.stdout}${result.stderr}`,
    );
    process.exit(1);
  }
  return result;
}

if (process.argv.includes("--help")) {
  console.log(USAGE);
  process.exit(0);
}

const vault = resolve(option("--vault", join(ROOT_DIR, ".fixture-vault")));
const profile = resolve(
  option(
    "--profile",
    join(tmpdir(), `rss-dashboard-cdp-profile-${process.pid}`),
  ),
);

node("obsidian-profile.mjs", [
  "doctor",
  "--profile",
  profile,
  "--vault",
  vault,
  "--launch",
]);

const scratch = mkdtempSync(join(tmpdir(), "fixture-drive-"));
const openScript = join(scratch, "open.js");
writeFileSync(
  openScript,
  `const opened = window.electron.ipcRenderer.sendSync("vault-open", ${JSON.stringify(vault.replace(/\\/g, "/"))}, false);
if (opened !== true) throw new Error("vault-open failed: " + String(opened));
opened;`,
);
node("obsidian-cdp.mjs", [
  "--profile",
  profile,
  "--wait",
  "20000",
  "eval",
  openScript,
]);

const guard = ["--profile", profile, "--expect-vault", vault];
node("obsidian-cdp.mjs", [...guard, "enable-plugin"]);
node("obsidian-cdp.mjs", [...guard, "prepare-vault"]);
// Install the Notice observer now: it only sees Notices raised after this.
node("obsidian-cdp.mjs", [...guard, "notices"]);

const port = readFileSync(join(profile, "DevToolsActivePort"), "utf8").split(
  "\n",
)[0];
console.log(`Ready. Vault ${vault}, profile ${profile}, debug port ${port}.`);
console.log(
  `Drive it with: node scripts/obsidian-cdp.mjs --profile "${profile}" --expect-vault "${vault}" <command>`,
);
console.log(
  `Stop it by killing only the Obsidian whose command line carries "${profile}".`,
);
