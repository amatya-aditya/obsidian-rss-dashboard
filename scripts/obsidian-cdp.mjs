// Drives a running Obsidian instance (or any Chromium) over the Chrome
// DevTools Protocol, so an agent or maintainer can read the app's DOM, click,
// and screenshot without a human at the keyboard. Batch scripts can also press
// real keys and read the accessibility tree. See "Driving the vault over CDP"
// in docs/development/fixture-vault.md and docs/development/fixture-vault/.
//
//   node scripts/obsidian-cdp.mjs targets
//   node scripts/obsidian-cdp.mjs eval ./probe.js
//   echo '1 + 1' | node scripts/obsidian-cdp.mjs eval -
//   node scripts/obsidian-cdp.mjs shot ./dashboard.png
//   node scripts/obsidian-cdp.mjs shot ./episode.png --focus ".episode-row"
//   node scripts/obsidian-cdp.mjs repl ./steps.txt
//   node scripts/obsidian-cdp.mjs open-settings rss-dashboard
//   node scripts/obsidian-cdp.mjs --settings shot ./settings.png
//   node scripts/obsidian-cdp.mjs --profile <dir> --expect-vault <vault> prepare-vault
//
// Dependency-free: it uses Node's built-in http module and the global
// WebSocket, so it needs Node 22 or newer. The app under test must have been
// started with --remote-debugging-port=<port>; running without that flag is
// unattachable.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { dirname, join } from "node:path";
import { clearTimeout, setTimeout } from "node:timers";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { forgetShot, isEvidencePath, recordShot } from "./shot-evidence.mjs";

const ROOT_DIR = join(import.meta.dirname, "..");

/** Electron and Chromium debug ports worth probing when none is given. */
export const DEFAULT_PORTS = [9222, 9333, 9334];
const DEFAULT_HOST = "localhost";
const ENV_PORT = "CDP_PORT";
const ENV_TARGET = "CDP_TARGET";
const ENV_EXPECT_VAULT = "CDP_EXPECT_VAULT";
const ENV_PROFILE = "CDP_PROFILE";
const ENV_WAIT = "CDP_WAIT";
const ENV_URL_PREFIX = "CDP_URL_PREFIX";
const OBSIDIAN_URL_PREFIX = "app://obsidian.md";
/** The real vault window. The picker (starter.html) opens without a vault. */
const OBSIDIAN_VAULT_URL = "app://obsidian.md/index.html";
/** Abandons a DevTools call that never answers, so the CLI cannot hang. */
const DEFAULT_CALL_TIMEOUT_MS = 30_000;
/** Gap between polls while waiting for a ready target. */
const DEFAULT_POLL_INTERVAL_MS = 150;
/** How long open-settings waits for the Settings window when --wait is 0. */
const DEFAULT_SETTINGS_WAIT_MS = 10_000;
/** Obsidian 1.14 opens Settings as its own page; this is its url. */
const SETTINGS_URL = "about:blank";
/** `Settings - <vault name> - Obsidian <version>`; a vault name may hold " - ". */
const SETTINGS_TITLE = /^Settings - (.+) - Obsidian (\S+)$/;
/** How long enable-plugin waits for the plugin to appear after enabling it. */
const DEFAULT_PLUGIN_WAIT_MS = 30_000;
/** How long the Dashboard must go without a DOM change to count as rendered. */
const DASHBOARD_QUIET_MS = 500;
/** Must stay under the CDP call timeout, since the wait runs in the window. */
const DASHBOARD_TIMEOUT_MS = 10_000;
/**
 * After enable-plugin clicks Obsidian's trust prompt, how long it waits for the
 * plugin to load on its own before running the enable sequence itself.
 */
const ENABLE_TRUST_GRACE_MS = 3_000;
/** The notices buffer keeps this many entries, dropping the oldest. */
const NOTICE_BUFFER_LIMIT = 200;

/** Chromium writes this into --user-data-dir, naming the bound debug port. */
const DEVTOOLS_ACTIVE_PORT_FILE = "DevToolsActivePort";

const COMMANDS = [
  "targets",
  "eval",
  "shot",
  "repl",
  "batch",
  "open-settings",
  "prepare-vault",
  "enable-plugin",
  "notices",
  "version",
  "plugin-build",
  "viewport",
  "help",
];
const STEP_NAMES = [
  "eval",
  "shot",
  "wait",
  "target",
  "settings",
  "vault",
  "key",
  "click",
  "ax",
  "axquery",
  "viewport",
  "dashboard",
];

/** CDP `Input.dispatchKeyEvent` modifier bits. */
const MODIFIER_BITS = {
  alt: 1,
  ctrl: 2,
  control: 2,
  meta: 4,
  cmd: 4,
  shift: 8,
};
/** Modifiers that turn a key into a shortcut, so it types no text. */
const SHORTCUT_MODIFIERS =
  MODIFIER_BITS.alt | MODIFIER_BITS.ctrl | MODIFIER_BITS.meta;

/** Named keys: [key, code, Windows virtual key code, text it types]. */
const NAMED_KEYS = {
  tab: ["Tab", "Tab", 9],
  enter: ["Enter", "Enter", 13, "\r"],
  escape: ["Escape", "Escape", 27],
  esc: ["Escape", "Escape", 27],
  space: [" ", "Space", 32, " "],
  backspace: ["Backspace", "Backspace", 8],
  delete: ["Delete", "Delete", 46],
  home: ["Home", "Home", 36],
  end: ["End", "End", 35],
  pageup: ["PageUp", "PageUp", 33],
  pagedown: ["PageDown", "PageDown", 34],
  arrowleft: ["ArrowLeft", "ArrowLeft", 37],
  arrowup: ["ArrowUp", "ArrowUp", 38],
  arrowright: ["ArrowRight", "ArrowRight", 39],
  arrowdown: ["ArrowDown", "ArrowDown", 40],
  contextmenu: ["ContextMenu", "ContextMenu", 93],
};
for (let n = 1; n <= 12; n += 1) {
  NAMED_KEYS[`f${n}`] = [`F${n}`, `F${n}`, 111 + n];
}
/** Punctuation keys: [code, virtual key code, needs Shift on a US layout]. */
const PUNCTUATION_KEYS = {
  "?": ["Slash", 191, true],
  "/": ["Slash", 191, false],
  ",": ["Comma", 188, false],
  "`": ["Backquote", 192, false],
};
const STEP_LINE = new RegExp(`^@(?:${STEP_NAMES.join("|")})(?:[ \\t]|$)`);

/**
 * The `max-width` breakpoints the plugin's stylesheet actually uses. A test
 * canvas is picked to sit *between* two of them, never on one: 1023px is one
 * pixel inside the `<=1024` group, which is how #732's "desktop" run landed in a
 * compact layout and still recorded it as desktop.
 */
export const LAYOUT_BREAKPOINTS = [
  319, 380, 400, 520, 599, 600, 768, 900, 920, 1024, 1100, 1200, 1400, 1600,
];

/** Named canvases a drive can ask for. */
export const CANVASES = {
  desktop: { width: 1440, height: 900, minWidth: 1400, maxWidth: 1599 },
  phone: {
    width: 390,
    height: 844,
    mobile: true,
    deviceScaleFactor: 2,
  },
};

const USAGE = `Drive a running Obsidian instance over the Chrome DevTools Protocol.

Usage: node scripts/obsidian-cdp.mjs [options] <command> [argument]

Commands:
  targets            List debuggable page targets on the probed ports.
  eval <file|->      Evaluate JavaScript in the target and print the result.
  shot <out.png> [--focus <selector>]
                     Capture a PNG screenshot of the target. --focus names the
                     element the capture must show: it is revealed first (see
                     the --focus option below). Under .agent/test-evidence/ the
                     capture is also recorded in that folder's manifest.json.
  repl [file|->]     Run a batch of steps over one connection (alias: batch).
  open-settings <id> Open Settings on the tab with this id (for example
                     rss-dashboard) and wait for the Settings window. Needs
                     --profile and --expect-vault.
  prepare-vault      Close the vault picker and the Settings window, and collapse
                     the workspace side panes, leaving only the vault window.
                     Needs --profile and --expect-vault; --keep-settings and
                     --keep-left leave the named surface open.
  enable-plugin      Turn community plugins on and enable rss-dashboard in the
                     attached vault. A fresh profile starts in Restricted mode
                     with them off, so this clicks a "Trust author" prompt when
                     one is shown, loads the manifests, and waits for the plugin
                     to appear. If the plugin has not loaded a few seconds
                     after the click, it runs the enable sequence itself.
                     Waits up to 30 s unless --wait sets another budget.
                     Leaves the Settings window open; run prepare-vault next
                     to close it and collapse the panes.
                     Needs --profile and --expect-vault.
  notices            Print the Notices raised since the last call, one
                     "time  text" line each, and clear them. The first call
                     installs the observer and only sees later Notices, so run
                     it before the action that raises one. A window reload
                     drops the buffer. Watches the main vault window only,
                     not popouts. Use --json for a machine-readable list.
                     Needs --profile and --expect-vault.
  version            Print the running Obsidian version, read from the renderer.
                     Use --json for a machine-readable record. This is the
                     version to quote in evidence; Obsidian.exe's ProductVersion
                     is the installer's build and never the running one.
  plugin-build       Print whether rss-dashboard is loaded and the text of its
                     running onload function, so the loaded code can be matched
                     to the vault's main.js. Read-only; use --json for a
                     machine-readable record. Needs --profile and
                     --expect-vault.
  viewport <size>    Resize the vault window to a stated canvas and print the
                     measured innerWidth x innerHeight @ devicePixelRatio.
                     Sizes: desktop (1440x900), phone (390x844), WxH, or
                     "report" to only print what the window is now. Needs
                     --profile; window bounds are real, so the display must be
                     able to host the size.

Batch steps (one per line in a repl script):
  @eval <expr>       Evaluate an expression, or a multi-line body below it.
  @shot <out.png> [--focus <selector>]
                     Capture a screenshot. --focus reveals the named element
                     before the capture, as the shot command does.
  @wait <ms>         Pause.
  @target <text>     Switch to the page whose title contains <text>.
  @settings          Switch to the Settings window.
  @vault             Switch back to the vault window, checked against
                     --expect-vault.
  @dashboard         Bring the Dashboard to the front, opening it if needed, and
                     wait until it has stopped rendering. Needs --profile and
                     --expect-vault.
  @key <key> [n]     Press a real key n times: Tab, Shift+Tab, Enter, Escape,
                     Shift+F10, ArrowDown, t, \`, and so on.
  @click [button] <selector>
                     Send a real mouse click to the visible center of a CSS
                     selector (button: left, middle, or right; default left).
                     Needs --profile and --expect-vault.
  @ax <selector>     Print the accessibility node (role, name, state) of the
                     first element matching <selector>.
  @axquery <role> <selector>
                     Print the exposed accessibility nodes with <role> inside
                     the first element matching <selector>.
  @viewport <size>   Emulate <size> in this connection: desktop (1440x900),
                     phone (390x844), or WxH. Emulation lasts only while the
                     connection is open, so it must stay in one repl script with
                     the steps it applies to. "@viewport window <size>" resizes
                     the real window instead, which the display must be able to
                     host. Either form prints the measured viewport.

Options:
  --port <n>         Debug port to use (default: probe ${DEFAULT_PORTS.join(", ")}).
  --host <host>      Debug host (default: ${DEFAULT_HOST}).
  --target <text>    Pick the page whose title contains <text>.
  --expect-vault <p> Refuse unless this vault path is the one open in the target.
  --profile <dir>    Pin the port recorded in <dir>/${DEVTOOLS_ACTIVE_PORT_FILE}, and
                     refuse any target that is not the expected vault.
  --settings         Attach to the Settings window (Obsidian 1.14 opens it as its
                     own page) instead of the vault window, for eval, shot and
                     repl. Needs --profile and --expect-vault; the window must
                     be titled for the expected vault. In a repl, the
                     @settings step switches to it and @vault switches back.
  --keep-settings    With prepare-vault, leave the Settings window open (a
                     checklist item that tests a settings feature).
  --keep-left        With prepare-vault, leave the workspace side panes open.
  --url-prefix <t>   Treat pages whose url starts with <t> as the Obsidian window
                     instead of app://obsidian.md, for example http://localhost
                     for Obsidian Android's WebView.
  --wait <ms>        Poll for a ready vault target for up to <ms> before failing
                     (default: 0, fail fast; enable-plugin defaults to 30000).
  --focus <selector>
                     With shot, guarantee the capture shows this element: open
                     any collapsed <details> ancestor, scroll it to the center
                     of the viewport, and wait for layout before capturing. A
                     selector that matches nothing fails the shot. In a repl
                     script, put --focus on the @shot step instead.
  --json             Print machine-readable output where supported.
  -h, --help         Show this help.

Environment:
  ${ENV_PORT}        Same as --port.
  ${ENV_TARGET}      Same as --target.
  ${ENV_EXPECT_VAULT}   Same as --expect-vault.
  ${ENV_PROFILE}     Same as --profile.
  ${ENV_WAIT}        Same as --wait.
  ${ENV_URL_PREFIX}  Same as --url-prefix.`;

export class CdpError extends Error {
  constructor(message) {
    super(message);
    this.name = "CdpError";
  }
}

function optionValue(argv, index, name) {
  const arg = argv[index];
  if (arg.includes("=")) {
    return arg.slice(arg.indexOf("=") + 1);
  }
  if (index + 1 >= argv.length) {
    throw new CdpError(`Option ${name} needs a value.`);
  }
  return argv[index + 1];
}

function parsePort(value, source) {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new CdpError(`Invalid port "${value ?? ""}" from ${source}.`);
  }
  return port;
}

function parseWait(value, source) {
  const ms = Number(value);
  if (!Number.isInteger(ms) || ms < 0) {
    throw new CdpError(
      `Invalid wait "${value ?? ""}" from ${source}; use a whole number of milliseconds.`,
    );
  }
  return ms;
}

function nonEmptyValue(value, name) {
  const text = String(value ?? "").trim();
  if (text === "") {
    throw new CdpError(`Option ${name} needs a value.`);
  }
  return text;
}

function assertArity(command, args) {
  if (command === "targets" && args.length > 0) {
    throw new CdpError(`targets takes no argument, got "${args[0]}".`);
  }
  if (command === "eval" && args.length !== 1) {
    throw new CdpError(
      'eval needs one argument: a file path, or "-" for stdin.',
    );
  }
  if (command === "shot" && args.length !== 1) {
    throw new CdpError(
      "shot needs an output path, for example shot dashboard.png.",
    );
  }
  if (command === "repl" && args.length > 1) {
    throw new CdpError(`repl takes at most one argument, got ${args.length}.`);
  }
  if (command === "open-settings" && args.length !== 1) {
    throw new CdpError(
      "open-settings needs one argument: a settings tab id, for example rss-dashboard.",
    );
  }
  if (command === "prepare-vault" && args.length > 0) {
    throw new CdpError(`prepare-vault takes no argument, got "${args[0]}".`);
  }
  if (command === "enable-plugin" && args.length > 0) {
    throw new CdpError(`enable-plugin takes no argument, got "${args[0]}".`);
  }
  if (command === "notices" && args.length > 0) {
    throw new CdpError(`notices takes no argument, got "${args[0]}".`);
  }
  if (command === "version" && args.length > 0) {
    throw new CdpError(`version takes no argument, got "${args[0]}".`);
  }
  if (command === "plugin-build" && args.length > 0) {
    throw new CdpError(`plugin-build takes no argument, got "${args[0]}".`);
  }
  if (command === "viewport") {
    if (args.length > 1) {
      throw new CdpError(
        `viewport takes at most one argument, got ${args.length}.`,
      );
    }
    if (args.length === 1 && args[0] !== "report") {
      parseCanvasSpec(args[0]);
    }
  }
}

function assertSettingsFlag(options) {
  if (!options.settings) return;
  if (
    options.command === "targets" ||
    options.command === "open-settings" ||
    options.command === "prepare-vault" ||
    options.command === "enable-plugin" ||
    options.command === "notices" ||
    options.command === "plugin-build" ||
    options.command === "viewport"
  ) {
    throw new CdpError(`--settings does not apply to ${options.command}.`);
  }
  if (options.target) {
    throw new CdpError(
      "--settings and --target both pick the window; pass only one.",
    );
  }
}

/** `--focus` names the element a shot must reveal, so only shot takes it. */
function assertFocusFlag(options) {
  if (options.focus !== undefined && options.command !== "shot") {
    throw new CdpError(
      "--focus applies to the shot command only; in a repl script put --focus on the @shot step.",
    );
  }
}

/** `--keep-settings` and `--keep-left` only mean anything to prepare-vault. */
function assertKeepFlags(options) {
  if (
    options.command !== "prepare-vault" &&
    (options.keepSettings || options.keepLeft)
  ) {
    throw new CdpError(
      "--keep-settings and --keep-left apply to prepare-vault only.",
    );
  }
}

/**
 * Turns the command line and environment into the options main() consumes.
 * Exported so the parsing rules are unit-tested without a live app.
 */
export function parseArgs(argv, env = process.env) {
  const options = {
    command: undefined,
    args: [],
    ports: [...DEFAULT_PORTS],
    host: DEFAULT_HOST,
    target: env[ENV_TARGET] || undefined,
    expectVault: env[ENV_EXPECT_VAULT] || undefined,
    profile: env[ENV_PROFILE] || undefined,
    urlPrefix: env[ENV_URL_PREFIX] || undefined,
    settings: false,
    focus: undefined,
    keepSettings: false,
    keepLeft: false,
    waitMs: 0,
    json: false,
    help: false,
  };

  let port;
  if (env[ENV_PORT] !== undefined && env[ENV_PORT] !== "") {
    port = parsePort(env[ENV_PORT], ENV_PORT);
  }
  if (env[ENV_WAIT] !== undefined && env[ENV_WAIT] !== "") {
    options.waitMs = parseWait(env[ENV_WAIT], ENV_WAIT);
  }

  const positionals = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      options.help = true;
    } else if (arg === "--json") {
      options.json = true;
    } else if (arg === "--settings") {
      options.settings = true;
    } else if (arg === "--focus" || arg.startsWith("--focus=")) {
      options.focus = nonEmptyValue(optionValue(argv, i, "--focus"), "--focus");
      if (!arg.includes("=")) i += 1;
    } else if (arg === "--keep-settings") {
      options.keepSettings = true;
    } else if (arg === "--keep-left") {
      options.keepLeft = true;
    } else if (arg === "--port" || arg.startsWith("--port=")) {
      port = parsePort(optionValue(argv, i, "--port"), "--port");
      if (!arg.includes("=")) i += 1;
    } else if (arg === "--host" || arg.startsWith("--host=")) {
      options.host = optionValue(argv, i, "--host");
      if (!arg.includes("=")) i += 1;
      if (options.host.trim() === "") {
        throw new CdpError("Option --host needs a value.");
      }
    } else if (arg === "--target" || arg.startsWith("--target=")) {
      options.target = optionValue(argv, i, "--target");
      if (!arg.includes("=")) i += 1;
    } else if (arg === "--expect-vault" || arg.startsWith("--expect-vault=")) {
      options.expectVault = nonEmptyValue(
        optionValue(argv, i, "--expect-vault"),
        "--expect-vault",
      );
      if (!arg.includes("=")) i += 1;
    } else if (arg === "--profile" || arg.startsWith("--profile=")) {
      options.profile = nonEmptyValue(
        optionValue(argv, i, "--profile"),
        "--profile",
      );
      if (!arg.includes("=")) i += 1;
    } else if (arg === "--url-prefix" || arg.startsWith("--url-prefix=")) {
      options.urlPrefix = nonEmptyValue(
        optionValue(argv, i, "--url-prefix"),
        "--url-prefix",
      );
      if (!arg.includes("=")) i += 1;
    } else if (arg === "--wait" || arg.startsWith("--wait=")) {
      options.waitMs = parseWait(optionValue(argv, i, "--wait"), "--wait");
      if (!arg.includes("=")) i += 1;
    } else if (arg.startsWith("-") && arg !== "-") {
      throw new CdpError(`Unknown option "${arg}".\n\n${USAGE}`);
    } else {
      positionals.push(arg);
    }
  }

  if (port !== undefined) {
    options.ports = [port];
  }

  const [command, ...args] = positionals;
  if (options.help) {
    return options;
  }
  if (command === "help") {
    options.help = true;
    return options;
  }
  if (command === undefined) {
    throw new CdpError(`No command given.\n\n${USAGE}`);
  }
  if (!COMMANDS.includes(command)) {
    throw new CdpError(`Unknown command "${command}".\n\n${USAGE}`);
  }

  options.command = command === "batch" ? "repl" : command;
  assertArity(options.command, args);
  assertSettingsFlag(options);
  assertFocusFlag(options);
  assertKeepFlags(options);
  options.args = args;
  return options;
}

function isPageTarget(candidate) {
  return Boolean(
    candidate &&
    candidate.type === "page" &&
    typeof candidate.webSocketDebuggerUrl === "string" &&
    candidate.webSocketDebuggerUrl !== "",
  );
}

function isObsidianTarget(target, urlPrefix = OBSIDIAN_URL_PREFIX) {
  return String(target.url || "").startsWith(urlPrefix);
}

function isStarterTarget(target) {
  return String(target.url || "").includes("starter.html");
}

/**
 * True only for the real vault window (`index.html`), not the vault picker.
 * With `urlPrefix` (Obsidian Android serves its WebView from http://localhost),
 * any page under that prefix is the vault window. Exported for unit tests.
 */
export function isObsidianVaultTarget(target, urlPrefix) {
  const url = String(target.url || "");
  if (urlPrefix) return url.startsWith(urlPrefix);
  return (
    url === OBSIDIAN_VAULT_URL ||
    url.startsWith(`${OBSIDIAN_VAULT_URL}?`) ||
    url.startsWith(`${OBSIDIAN_VAULT_URL}#`)
  );
}

function describeTarget(target) {
  return `${target.title || "(untitled)"} — ${target.url || "(no url)"}`;
}

function describeTargets(pages) {
  return pages.map((target) => `  ${describeTarget(target)}`).join("\n");
}

function describeOwnershipRefusal(ownership, port, target) {
  return (
    `${ownership.message}\n` +
    `CDP port probed: ${port}.\n` +
    `Selected window title: ${target.title || "(untitled)"}.\n` +
    "Inspect available windows with `node scripts/obsidian-cdp.mjs targets`. " +
    "Pass --profile <dir> for the intended session's recorded port."
  );
}

/**
 * Picks the page target to attach to: the one whose title matches `title`, or
 * the Obsidian app window, or the only page. Exported for unit tests.
 */
export function selectTarget(pages, { title, urlPrefix } = {}) {
  const candidates = (Array.isArray(pages) ? pages : []).filter(isPageTarget);
  if (candidates.length === 0) {
    throw new CdpError("No debuggable page target found on this port.");
  }

  if (title) {
    const needle = String(title).toLowerCase();
    const matches = candidates.filter((target) =>
      String(target.title || "")
        .toLowerCase()
        .includes(needle),
    );
    if (matches.length === 0) {
      throw new CdpError(
        `No page title contains "${title}". Open targets:\n${describeTargets(candidates)}`,
      );
    }
    if (matches.length > 1) {
      throw new CdpError(
        `Several page titles contain "${title}"; narrow it. Open targets:\n${describeTargets(matches)}`,
      );
    }
    return matches[0];
  }

  const vaults = candidates.filter((target) =>
    isObsidianVaultTarget(target, urlPrefix),
  );
  if (vaults.length > 0) {
    return vaults[0];
  }
  // The picker (starter.html) is not an Obsidian app window with a vault, so
  // never treat it as "the Obsidian target" while other pages are open.
  const apps = candidates.filter(
    (target) => isObsidianTarget(target, urlPrefix) && !isStarterTarget(target),
  );
  if (apps.length > 0) {
    return apps[0];
  }
  if (candidates.length === 1) {
    return candidates[0];
  }
  throw new CdpError(
    `Several page targets match; pass --target. Open targets:\n${describeTargets(candidates)}`,
  );
}

function trimBlankLines(lines) {
  let start = 0;
  let end = lines.length;
  while (start < end && lines[start].trim() === "") start += 1;
  while (end > start && lines[end - 1].trim() === "") end -= 1;
  return lines.slice(start, end);
}

function dedent(lines) {
  const widths = lines
    .filter((line) => line.trim() !== "")
    .map((line) => /^[ \t]*/.exec(line)[0].length);
  const width = widths.length > 0 ? Math.min(...widths) : 0;
  return lines.map((line) => line.slice(width));
}

/**
 * Turns a key spec such as `Tab`, `Shift+Tab`, `Shift+F10`, `Enter` or `t` into
 * the fields `Input.dispatchKeyEvent` needs. Modifiers are `Shift`, `Ctrl`,
 * `Alt` and `Meta` (or `Cmd`). A key that types a character carries `text`
 * unless Ctrl, Alt or Meta is held; Enter and Space carry it too, because
 * native buttons activate on the typed character. Exported for unit tests.
 */
export function parseKeySpec(spec) {
  const parts = String(spec ?? "").split("+");
  const keyName = parts.pop() ?? "";
  if (keyName.trim() === "" || parts.some((part) => part.trim() === "")) {
    throw new CdpError(
      `Could not read the key "${spec ?? ""}". Use a key such as Tab, Shift+Tab or t.`,
    );
  }

  let modifiers = 0;
  for (const part of parts) {
    const bit = MODIFIER_BITS[part.trim().toLowerCase()];
    if (bit === undefined) {
      throw new CdpError(
        `Unknown modifier "${part}" in "${spec}". Use Shift, Ctrl, Alt or Meta.`,
      );
    }
    modifiers |= bit;
  }
  const shifted = (modifiers & MODIFIER_BITS.shift) !== 0;
  const types = (modifiers & SHORTCUT_MODIFIERS) === 0;
  const withText = (fields, text) =>
    types && text !== undefined ? { ...fields, text } : fields;

  const named = NAMED_KEYS[keyName.toLowerCase()];
  if (named) {
    const [key, code, windowsVirtualKeyCode, text] = named;
    return withText({ key, code, windowsVirtualKeyCode, modifiers }, text);
  }
  if (/^[A-Za-z]$/.test(keyName)) {
    const upper = keyName.toUpperCase();
    const key = shifted ? upper : keyName.toLowerCase();
    return withText(
      {
        key,
        code: `Key${upper}`,
        windowsVirtualKeyCode: upper.charCodeAt(0),
        modifiers,
      },
      key,
    );
  }
  if (/^[0-9]$/.test(keyName)) {
    return withText(
      {
        key: keyName,
        code: `Digit${keyName}`,
        windowsVirtualKeyCode: keyName.charCodeAt(0),
        modifiers,
      },
      keyName,
    );
  }
  const punctuation = PUNCTUATION_KEYS[keyName];
  if (punctuation) {
    const [code, windowsVirtualKeyCode, needsShift] = punctuation;
    return withText(
      {
        key: keyName,
        code,
        windowsVirtualKeyCode,
        modifiers: needsShift ? modifiers | MODIFIER_BITS.shift : modifiers,
      },
      keyName,
    );
  }
  throw new CdpError(
    `Unknown key "${keyName}" in "${spec}". Use a letter, a digit, ?, /, a comma or \`, ` +
      "or a named key such as Tab, Enter, Escape, Space, an arrow key, Home, " +
      "End, PageUp, PageDown, ContextMenu or F1 to F12.",
  );
}

function axValue(value) {
  return value && "value" in value ? value.value : undefined;
}

/**
 * Reduces one `Accessibility` AXNode to its role, name, ignored flag and
 * properties. Exported for unit tests.
 */
export function summarizeAxNode(node) {
  const properties = {};
  for (const property of node?.properties ?? []) {
    properties[property.name] = axValue(property.value);
  }
  return {
    role: axValue(node?.role) ?? "",
    name: axValue(node?.name) ?? "",
    ignored: Boolean(node?.ignored),
    properties,
  };
}

/**
 * Reduces an `Accessibility.queryAXTree` result to the nodes an assistive
 * technology would meet: ignored nodes are left out. Exported for unit tests.
 */
export function summarizeAxQuery(nodes) {
  const exposed = (Array.isArray(nodes) ? nodes : []).filter(
    (node) => !node.ignored,
  );
  return {
    count: exposed.length,
    nodes: exposed.map((node) => ({
      role: axValue(node.role) ?? "",
      name: axValue(node.name) ?? "",
    })),
  };
}

/**
 * Reads a shot's arguments: an output path and an optional `--focus <selector>`
 * (also `--focus=<selector>`). The selector runs to the end of the line, so it
 * may contain spaces. Exported for unit tests.
 *
 * @param {string} tokens
 * @returns {{ path: string, focus?: string }}
 */
export function parseShotArgs(tokens) {
  const text = String(tokens ?? "").trim();
  if (text === "") {
    throw new CdpError(
      "shot needs an output path, for example shot dashboard.png.",
    );
  }
  const marker = /(?:^|\s)--focus(?==|\s|$)/.exec(text);
  if (!marker) {
    return { path: text };
  }
  const path = text.slice(0, marker.index).trim();
  if (path === "") {
    throw new CdpError(
      "shot needs an output path, for example shot dashboard.png.",
    );
  }
  const focus = text
    .slice(marker.index)
    .replace(/^\s*--focus/, "")
    .replace(/^\s*=?\s*/, "")
    .trim();
  if (focus === "") {
    throw new CdpError("Option --focus needs a selector value.");
  }
  return { path, focus };
}

/**
 * What a shot does before capturing when `--focus <selector>` names its
 * subject: find the element, open a collapsed `<details>` ancestor (or the
 * element itself when it is one), read layout so the reopened panel has relaid
 * out, then scroll it to the centre of the viewport. It stays **synchronous**:
 * a promise result arrives as `{}` through the harness's REPL-mode evaluate, so
 * an `await` here would silently break the flag. Returns
 * `{ matched: false, selector }` when nothing matches, which the CLI turns into
 * a failure naming the selector. Exported for unit tests.
 */
export function focusTarget(element, selector) {
  if (!element) {
    return { matched: false, selector };
  }

  let opened = 0;
  for (let node = element; node; node = node.parentElement ?? null) {
    if (String(node.tagName ?? "").toUpperCase() === "DETAILS" && !node.open) {
      node.open = true;
      opened += 1;
    }
  }

  // Reading layout forces the reflow a just-opened details needs, so the scroll
  // below lands on the settled position. The script stays synchronous because a
  // promise result arrives as `{}` through the harness's REPL-mode evaluate.
  void element.getBoundingClientRect();
  element.scrollIntoView({ block: "center", inline: "nearest" });
  return { matched: true, selector, opened };
}

/**
 * The page script `--focus` evaluates. The element work lives in
 * `focusTarget`, which is stringified into the page and unit-tested directly,
 * so the DOM behaviour is exercised in jsdom rather than through eval here. The
 * script's value is JSON text: an object returned from a promise does not
 * survive `replMode`, and a capture must not read that as "matched nothing".
 */
export function focusScript(selector) {
  const selection = JSON.stringify(String(selector ?? ""));
  return `JSON.stringify((${focusTarget.toString()})(document.querySelector(${selection}), ${selection}))`;
}

/**
 * Turns the focus script's result into the error the CLI fails with: a shot
 * whose `--focus` selector matched nothing must not silently capture some other
 * part of the page. Exported for unit tests.
 *
 * @param {string} selector
 * @param {unknown} value
 * @returns {CdpError | undefined}
 */
export function focusResultError(selector, value) {
  let result = value;
  if (typeof value === "string") {
    try {
      result = JSON.parse(value);
    } catch {
      result = undefined;
    }
  }
  if (result && result.matched === true) return undefined;
  if (result && result.matched === false) {
    return new CdpError(`shot: --focus selector matched nothing: ${selector}`);
  }
  return new CdpError(
    `shot: --focus could not be applied to ${selector} (unexpected result).`,
  );
}

/**
 * Reads a batch script into steps. Each step starts on a line beginning with
 * `@`: `@eval` (with an inline expression or a multi-line body up to the next
 * `@` line), `@shot <path> [--focus <selector>]`, `@wait <ms>`,
 * `@target <title>`, `@settings`, `@vault`, `@dashboard`, `@key <key> [count]`,
 * `@click [button] <selector>`, `@ax <selector>`,
 * `@axquery <role> <selector>`, or `@viewport [window] <size>`.
 * Blank lines between steps are ignored. Exported for unit tests.
 */
export function parseBatch(text) {
  const lines = String(text)
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .split("\n");
  const steps = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === "") {
      i += 1;
      continue;
    }
    if (!line.startsWith("@")) {
      throw new CdpError(
        `Line ${i + 1}: expected a step starting with "@", got ${JSON.stringify(line)}.`,
      );
    }
    const match = /^@([A-Za-z]+)(?:[ \t](.*))?$/.exec(line);
    if (!match) {
      throw new CdpError(
        `Line ${i + 1}: could not read the step ${JSON.stringify(line)}.`,
      );
    }
    const name = match[1];
    const inline = match[2] ?? "";
    const stepLine = i + 1;
    i += 1;

    if (name === "eval") {
      if (inline.trim() !== "") {
        steps.push({ kind: "eval", code: inline });
        continue;
      }
      const body = [];
      while (i < lines.length && !STEP_LINE.test(lines[i])) {
        body.push(lines[i]);
        i += 1;
      }
      steps.push({
        kind: "eval",
        code: dedent(trimBlankLines(body)).join("\n"),
      });
    } else if (name === "shot") {
      if (inline.trim() === "") {
        throw new CdpError(`Line ${stepLine}: @shot needs an output path.`);
      }
      let shot;
      try {
        shot = parseShotArgs(inline);
      } catch (error) {
        throw new CdpError(`Line ${stepLine}: ${errorMessage(error)}`);
      }
      steps.push({
        kind: "shot",
        path: shot.path,
        ...(shot.focus ? { focus: shot.focus } : {}),
      });
    } else if (name === "wait") {
      const ms = Number(inline.trim());
      if (inline.trim() === "" || !Number.isFinite(ms) || ms < 0) {
        throw new CdpError(
          `Line ${stepLine}: @wait needs a number of milliseconds.`,
        );
      }
      steps.push({ kind: "wait", ms });
    } else if (name === "target") {
      if (inline.trim() === "") {
        throw new CdpError(
          `Line ${stepLine}: @target needs a title substring.`,
        );
      }
      steps.push({ kind: "target", title: inline.trim() });
    } else if (name === "settings") {
      if (inline.trim() !== "") {
        throw new CdpError(`Line ${stepLine}: @settings takes no argument.`);
      }
      steps.push({ kind: "settings" });
    } else if (name === "vault") {
      if (inline.trim() !== "") {
        throw new CdpError(`Line ${stepLine}: @vault takes no argument.`);
      }
      steps.push({ kind: "vault" });
    } else if (name === "dashboard") {
      if (inline.trim() !== "") {
        throw new CdpError(`Line ${stepLine}: @dashboard takes no argument.`);
      }
      steps.push({ kind: "dashboard" });
    } else if (name === "key") {
      const [spec, countText, ...rest] = inline.trim().split(/\s+/);
      if (!spec || rest.length > 0) {
        throw new CdpError(
          `Line ${stepLine}: @key needs a key and an optional count, for example @key Shift+Tab 3.`,
        );
      }
      const count = countText === undefined ? 1 : Number(countText);
      if (!Number.isInteger(count) || count < 1) {
        throw new CdpError(
          `Line ${stepLine}: @key count must be a whole number of at least 1.`,
        );
      }
      let key;
      try {
        key = parseKeySpec(spec);
      } catch (error) {
        throw new CdpError(`Line ${stepLine}: ${errorMessage(error)}`);
      }
      steps.push({ kind: "key", key, spec, count });
    } else if (name === "click") {
      let button = "left";
      let selector = inline.trim();
      const buttonPrefix = /^(left|middle|right)[ \t]+([\s\S]+)$/.exec(
        selector,
      );
      if (buttonPrefix) {
        button = buttonPrefix[1];
        selector = buttonPrefix[2].trim();
      } else if (/^(left|middle|right)$/.test(selector)) {
        throw new CdpError(
          `Line ${stepLine}: @click needs a CSS selector after the mouse button.`,
        );
      }
      if (selector === "") {
        throw new CdpError(
          `Line ${stepLine}: @click needs a CSS selector, optionally preceded by left, middle, or right.`,
        );
      }
      steps.push({ kind: "click", button, selector });
    } else if (name === "ax") {
      if (inline.trim() === "") {
        throw new CdpError(`Line ${stepLine}: @ax needs a CSS selector.`);
      }
      steps.push({ kind: "ax", selector: inline.trim() });
    } else if (name === "axquery") {
      const match = /^(\S+)\s+(.+)$/.exec(inline.trim());
      if (!match) {
        throw new CdpError(
          `Line ${stepLine}: @axquery needs a role and a CSS selector, for example @axquery heading .modal.`,
        );
      }
      steps.push({ kind: "axquery", role: match[1], selector: match[2] });
    } else if (name === "viewport") {
      let token = inline.trim();
      let mechanism = "emulate";
      if (token === "window") {
        throw new CdpError(
          `Line ${stepLine}: @viewport window needs a size: desktop, phone, or WxH.`,
        );
      }
      if (token.startsWith("window ")) {
        mechanism = "window";
        token = token.slice("window ".length).trim();
      }
      if (token === "") {
        throw new CdpError(
          `Line ${stepLine}: @viewport needs a size: desktop, phone, or WxH.`,
        );
      }
      let canvas;
      try {
        canvas = parseCanvasSpec(token);
      } catch (error) {
        throw new CdpError(`Line ${stepLine}: ${errorMessage(error)}`);
      }
      steps.push({ kind: "viewport", canvas, mechanism, spec: token });
    } else {
      throw new CdpError(
        `Line ${stepLine}: unknown step "@${name}". Use ${STEP_NAMES.map((step) => `@${step}`).join(", ")}.`,
      );
    }
  }

  if (steps.length === 0) {
    throw new CdpError("No steps found. A batch needs at least one @step.");
  }
  return steps;
}

/**
 * Reads `Settings - <vault name> - Obsidian <version>`, the title Obsidian 1.14
 * gives its Settings window, or returns undefined for any other title.
 * Exported for unit tests.
 */
export function parseSettingsTitle(title) {
  const match = SETTINGS_TITLE.exec(String(title ?? ""));
  return match ? { vaultName: match[1], version: match[2] } : undefined;
}

/**
 * The vault's folder name, lower case: the last segment of a vault path.
 * Exported for unit tests.
 */
export function vaultBasename(value) {
  const normalized = normalizeVaultPath(value);
  if (normalized === undefined) return undefined;
  return normalized.slice(normalized.lastIndexOf("/") + 1);
}

/**
 * @typedef {object} CompanionVerdict
 * @property {boolean} ok
 * @property {string} code
 * @property {string} [message] Why it was refused; set when `ok` is false.
 * @property {any} [target] The accepted page; set when `ok` is true.
 */

/** @returns {CompanionVerdict | undefined} */
function companionPreconditions({ expectedVault, pinned }) {
  if (normalizeVaultPath(expectedVault) === undefined) {
    return {
      ok: false,
      code: "no-expectation",
      message:
        "Refusing the Settings window: pass --expect-vault so it can be " +
        "matched to the vault you meant.",
    };
  }
  if (!pinned) {
    return {
      ok: false,
      code: "unpinned",
      message:
        "Refusing the Settings window: pass --profile so the port is pinned " +
        "to this session's own Obsidian. Without it the window may belong to " +
        "another session.",
    };
  }
  return undefined;
}

/**
 * Decides whether a page is the Settings window of the expected vault. The
 * Settings window has no `app`, so its identity is its title, and the title is
 * only trusted on a port that --profile pinned to this session's own
 * instance. Pure; exported so the rule is unit-tested without a live socket.
 *
 * @returns {CompanionVerdict}
 */
export function assessCompanionTarget({ target, expectedVault, pinned } = {}) {
  const refusal = companionPreconditions({ expectedVault, pinned });
  if (refusal) return refusal;
  const parsed = parseSettingsTitle(target?.title);
  if (!parsed || String(target?.url ?? "") !== SETTINGS_URL) {
    return {
      ok: false,
      code: "not-settings",
      message:
        `Refusing to attach: ${describeTarget(target ?? {})} is not an ` +
        "Obsidian Settings window.",
    };
  }
  if (parsed.vaultName.toLowerCase() !== vaultBasename(expectedVault)) {
    return {
      ok: false,
      code: "wrong-vault",
      message:
        `Refusing to attach: the Settings window is for the vault ` +
        `"${parsed.vaultName}", but ${expectedVault} was expected.`,
    };
  }
  return { ok: true, code: "ok", target };
}

/**
 * Picks the Settings window among a port's pages. Returns `{ ok: true, target }`,
 * or `{ ok: false, code, message }`; `none-open` means it may simply not have
 * appeared yet, so a caller can keep polling. Exported for unit tests.
 *
 * @returns {CompanionVerdict}
 */
export function selectSettingsTarget(pages, { expectedVault, pinned } = {}) {
  const refusal = companionPreconditions({ expectedVault, pinned });
  if (refusal) return refusal;
  const titled = (Array.isArray(pages) ? pages : []).filter(
    (candidate) =>
      isPageTarget(candidate) && parseSettingsTitle(candidate.title),
  );
  if (titled.length === 0) {
    return {
      ok: false,
      code: "none-open",
      message: "No Obsidian Settings window is open on this port.",
    };
  }
  const verdicts = titled.map((target) =>
    assessCompanionTarget({ target, expectedVault, pinned }),
  );
  const accepted = verdicts.filter((verdict) => verdict.ok);
  if (accepted.length === 1) return accepted[0];
  if (accepted.length > 1) {
    return {
      ok: false,
      code: "ambiguous",
      message: `Several Settings windows match ${expectedVault}:\n${describeTargets(titled)}`,
    };
  }
  return verdicts[0];
}

/**
 * The vault-picker page targets (`starter.html`) on a port. A fresh
 * `--user-data-dir` opens one, and it lingers after the vault opens, so
 * prepare-vault closes it. Exported for unit tests.
 */
export function selectStarterTargets(pages) {
  return (Array.isArray(pages) ? pages : []).filter(
    (candidate) => isPageTarget(candidate) && isStarterTarget(candidate),
  );
}

/**
 * Every Settings window for the expected vault on this port. Unlike
 * `selectSettingsTarget`, which picks one, this returns them all so
 * prepare-vault can close each. Exported for unit tests.
 *
 * @param {any} pages
 * @param {{ expectedVault?: string, pinned?: boolean }} [options]
 * @returns {any[]}
 */
export function selectSettingsTargets(
  pages,
  { expectedVault, pinned = true } = {},
) {
  return (Array.isArray(pages) ? pages : [])
    .filter(isPageTarget)
    .filter(
      (candidate) =>
        assessCompanionTarget({ target: candidate, expectedVault, pinned }).ok,
    );
}

/**
 * The expression prepare-vault runs in the vault window: close the Settings
 * surface the plugin-enable step opened, and collapse the workspace side panes
 * so the dashboard is not covered. Each switch can be left alone. Exported for
 * unit tests.
 */
export function buildPrepareScript({
  keepSettings = false,
  keepLeft = false,
} = {}) {
  const lines = ["(() => {", "  const done = {};"];
  if (!keepSettings) {
    lines.push(
      "  try { app.setting.close(); done.settings = true; } catch { done.settings = false; }",
    );
  }
  if (!keepLeft) {
    lines.push(
      "  try { app.workspace?.leftSplit?.collapse?.(); app.workspace?.rightSplit?.collapse?.(); done.panes = true; } catch { done.panes = false; }",
    );
  }
  lines.push("  return done;", "})()");
  return lines.join("\n");
}

/**
 * The enable sequence, as page script. A rejection is kept on
 * window.__rssCdpEnableError so a later probe can name it; evaluate does not
 * await a promise in repl mode, so nothing else could report it. The running
 * flag lets the follow-up sequence see this one is still in flight.
 */
const ENABLE_SEQUENCE_JS = `window.__rssCdpEnableError = undefined;
    window.__rssCdpEnableRunning = true;
    Promise.resolve()
      .then(() => app.plugins.setEnable(true))
      .then(() => app.plugins.loadManifests())
      .then(() => app.plugins.enablePluginAndSave("rss-dashboard"))
      .catch((error) => {
        window.__rssCdpEnableError = String(error);
      })
      .finally(() => {
        window.__rssCdpEnableRunning = false;
      });`;

/**
 * The expression enable-plugin runs in the vault window. When Obsidian's trust
 * prompt is showing, its button enables the vault's plugins itself; do not also
 * run the programmatic enable sequence or the plugin can load twice. Otherwise
 * enable the plugin directly. It returns synchronously because evaluate does
 * not await a promise in repl mode; the command polls until the plugin appears.
 * It deliberately leaves the Settings window for prepare-vault to close.
 * Exported for unit tests.
 */
export function buildEnablePluginScript() {
  return `(() => {
  const enabled = () => {
    try {
      return Boolean(app.plugins.plugins["rss-dashboard"]);
    } catch {
      return false;
    }
  };
  try {
    const trust = [...document.querySelectorAll("button")].find((button) =>
      /Trust author/.test(button.textContent ?? ""),
    );
    if (trust) {
      trust.click();
      return { enabled: enabled(), trustClicked: true };
    }
    ${ENABLE_SEQUENCE_JS}
  } catch (error) {
    return { enabled: enabled(), error: String(error) };
  }
  return { enabled: enabled() };
})()`;
}

/**
 * The expression enable-plugin runs after a trust click has had its grace
 * period: the programmatic enable sequence, but only while the plugin is still
 * absent, so it cannot load twice. Exported for unit tests.
 */
export function buildEnableSequenceScript() {
  return `(() => {
  const enabled = () => {
    try {
      return Boolean(app.plugins.plugins["rss-dashboard"]);
    } catch {
      return false;
    }
  };
  if (enabled()) return { enabled: true };
  if (window.__rssCdpEnableRunning) return { enabled: false, running: true };
  try {
    ${ENABLE_SEQUENCE_JS}
  } catch (error) {
    return { enabled: enabled(), error: String(error) };
  }
  return { enabled: enabled() };
})()`;
}

/** A read-only check for plugin-manager readiness and plugin state. */
export function buildPluginEnabledProbeScript() {
  return `(() => {
  try {
    const plugins = app.plugins;
    const ready = Boolean(
      plugins?.plugins &&
      typeof plugins.setEnable === "function" &&
      typeof plugins.loadManifests === "function" &&
      typeof plugins.enablePluginAndSave === "function",
    );
    return {
      ready,
      enabled: ready && Boolean(plugins.plugins["rss-dashboard"]),
      error:
        typeof window === "undefined" ? undefined : window.__rssCdpEnableError,
    };
  } catch {
    return { ready: false, enabled: false };
  }
})()`;
}

/**
 * The expression notices runs in the vault window. The first call installs a
 * MutationObserver that buffers each Notice; every call returns the buffer and
 * clears it. The buffer lives on window, so it survives CDP connections but
 * not a window reload. Exported for unit tests.
 */
export function buildNoticesScript() {
  return `(() => {
  const KEY = "__rssCdpNotices";
  const created = !window[KEY];
  if (created) {
    const state = { buffer: [] };
    // A new Notice can arrive as its container and as itself in one batch.
    const seen = new WeakSet();
    const record = (node) => {
      if (!node || node.nodeType !== 1) return;
      const found = node.matches?.(".notice")
        ? [node]
        : [...(node.querySelectorAll?.(".notice") ?? [])];
      for (const el of found) {
        if (seen.has(el)) continue;
        seen.add(el);
        state.buffer.push({ t: new Date().toISOString(), text: el.textContent ?? "" });
        if (state.buffer.length > ${NOTICE_BUFFER_LIMIT}) state.buffer.shift();
      }
    };
    new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) record(node);
      }
    }).observe(document.body, { childList: true, subtree: true });
    window[KEY] = state;
  }
  return { installed: !created, notices: window[KEY].buffer.splice(0) };
})()`;
}

/** One "time  text" line per notice, for the notices command. */
export function formatNotices(notices) {
  return notices.map((notice) => `${notice.t}  ${notice.text}`).join("\n");
}

/**
 * The expression plugin-build runs in the vault window: report whether the
 * plugin is loaded and the text of its running `onload`, which
 * `Function.prototype.toString` returns as a slice of the evaluated source.
 * Read-only; it never enables, disables, or closes anything. Exported for unit
 * tests.
 */
export function buildPluginBuildScript() {
  return `(() => {
  const plugin = app.plugins.plugins["rss-dashboard"];
  return {
    instance: Boolean(plugin),
    onloadSource:
      typeof plugin?.onload === "function"
        ? Function.prototype.toString.call(plugin.onload)
        : undefined,
  };
})()`;
}

/** Fails with a pointed message when the runtime lacks a global WebSocket. */
export function assertWebSocket(
  hasWebSocket = typeof WebSocket === "function",
) {
  if (!hasWebSocket) {
    throw new CdpError(
      "This harness needs Node 22 or newer, which provides a global WebSocket.",
    );
  }
}

function readInput(spec) {
  if (spec === undefined || spec === "-") {
    return readFileSync(0, "utf8");
  }
  return readFileSync(spec, "utf8");
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function httpGetJson(url) {
  return new Promise((resolve, reject) => {
    const req = request(url, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => {
        body += chunk;
      });
      res.on("end", () => {
        if (res.statusCode !== 200) {
          reject(new CdpError(`HTTP ${res.statusCode}`));
          return;
        }
        try {
          resolve(JSON.parse(body));
        } catch {
          reject(new CdpError(`invalid JSON from ${url}`));
        }
      });
    });
    req.on("error", (error) =>
      reject(new CdpError(error.message || error.code || "request failed")),
    );
    req.setTimeout(2000, () =>
      req.destroy(new CdpError(`timed out requesting ${url}`)),
    );
    req.end();
  });
}

/** Like httpGetJson, but for endpoints that answer plain text (the close API). */
function httpGetText(url) {
  return new Promise((resolve, reject) => {
    const req = request(url, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => {
        body += chunk;
      });
      res.on("end", () => {
        if (res.statusCode !== 200) {
          reject(new CdpError(`HTTP ${res.statusCode}`));
          return;
        }
        resolve(body);
      });
    });
    req.on("error", (error) =>
      reject(new CdpError(error.message || error.code || "request failed")),
    );
    req.setTimeout(2000, () =>
      req.destroy(new CdpError(`timed out requesting ${url}`)),
    );
    req.end();
  });
}

/**
 * Asks Chromium's debug HTTP endpoint to close one page target. It answers
 * "Target is closing"; a target that is already gone answers 404, which
 * closeTargets ignores.
 */
async function closePageTarget(host, port, id) {
  return httpGetText(
    `http://${host}:${port}/json/close/${encodeURIComponent(id)}`,
  );
}

/** Closes each page target, skipping any that is already gone. */
async function closeTargets(host, port, targets) {
  let closed = 0;
  for (const target of targets) {
    try {
      await closePageTarget(host, port, target.id);
      closed += 1;
    } catch {
      // app.setting.close() or a concurrent step already closed it.
    }
  }
  return closed;
}

async function fetchTargets(host, port) {
  const payload = await httpGetJson(`http://${host}:${port}/json/list`);
  if (!Array.isArray(payload)) {
    throw new CdpError("unexpected /json/list response");
  }
  return payload;
}

export async function pageTargetsOn(host, port) {
  return (await fetchTargets(host, port)).filter(isPageTarget);
}

function noDebuggablePage(host, ports, detail) {
  return new CdpError(
    `No debuggable page found on ${ports.join(", ")} (host ${host}).\n` +
      "Start Obsidian with --remote-debugging-port=<port> and a disposable " +
      "--user-data-dir, then try again. See docs/development/fixture-vault/cdp-launch.md." +
      (detail ? `\n${detail}` : ""),
  );
}

/**
 * Prefers a port with a real Obsidian vault window, then one with any Obsidian
 * page (for example a picker), over one that only has other pages (such as a
 * Chrome on 9222); falls back to the first reachable port. Exported for tests.
 */
export function choosePort(candidates, urlPrefix) {
  if (candidates.length === 0) {
    return undefined;
  }
  return (
    candidates.find((candidate) =>
      candidate.pages.some((page) => isObsidianVaultTarget(page, urlPrefix)),
    ) ??
    candidates.find((candidate) =>
      candidate.pages.some((page) => isObsidianTarget(page, urlPrefix)),
    ) ??
    candidates[0]
  );
}

/**
 * Normalizes a vault path for comparison: forward slashes, no trailing slash,
 * lower case, so Windows paths compare case-insensitively. Exported for tests.
 */
export function normalizeVaultPath(value) {
  if (value === undefined || value === null) return undefined;
  const text = String(value).trim();
  if (text === "") return undefined;
  const slashed = text.replace(/\\/g, "/").replace(/\/+$/, "");
  return slashed === "" ? undefined : slashed.toLowerCase();
}

/**
 * Decides whether the attached window is the intended vault. Pure: give it the
 * target URL, the vault path read from the page, and the expected vault.
 * Exported so the guard is unit-tested without a live socket. With no
 * expectation it has no opinion, which keeps the default CLI behavior.
 */
export function assessVaultOwnership({
  targetUrl,
  vaultPath,
  expectedVault,
  urlPrefix,
} = {}) {
  const expectation = normalizeVaultPath(expectedVault);
  const found = normalizeVaultPath(vaultPath);

  if (expectation === undefined) {
    return { ok: true, code: "no-expectation", foundVault: vaultPath };
  }
  if (!isObsidianVaultTarget({ url: targetUrl }, urlPrefix)) {
    return {
      ok: false,
      code: "not-a-vault",
      foundVault: vaultPath,
      message:
        `Refusing to attach: ${targetUrl || "(no url)"} is not an open ` +
        "Obsidian vault window (the picker and other targets have none). " +
        "Open the expected vault, or pass --port/--profile to target the " +
        "right instance.",
    };
  }
  if (found === undefined) {
    return {
      ok: false,
      code: "no-vault",
      foundVault: vaultPath,
      message:
        "Refusing to attach: the target reports no vault path " +
        "(app.vault.adapter.getBasePath() returned nothing). Expected " +
        `${expectedVault}.`,
    };
  }
  if (found !== expectation) {
    return {
      ok: false,
      code: "mismatch",
      foundVault: vaultPath,
      message:
        `Refusing to attach: the open vault is ${vaultPath}, but ` +
        `${expectedVault} was expected. Pass --port/--profile for the ` +
        "instance that has the expected vault.",
    };
  }
  return { ok: true, code: "ok", foundVault: vaultPath };
}

/**
 * Reads the bound port from a ${DEVTOOLS_ACTIVE_PORT_FILE} file's first line.
 * Exported for tests.
 */
export function parseDevToolsActivePort(text) {
  const first = String(text).split(/\r?\n/, 1)[0].trim();
  const port = Number(first);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new CdpError(
      `DevToolsActivePort does not name a port (read ${JSON.stringify(first)}).`,
    );
  }
  return port;
}

export function readDevToolsActivePort(profileDir) {
  const file = join(profileDir, DEVTOOLS_ACTIVE_PORT_FILE);
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    throw new CdpError(
      `Could not read ${file}: ${errorMessage(error)}. Is --profile the ` +
        "--user-data-dir the app was launched with?",
    );
  }
  return parseDevToolsActivePort(text);
}

/**
 * @typedef {object} PollOptions
 * @property {() => Promise<unknown>} attempt Returns a value when ready, else undefined to keep polling.
 * @property {number} [budgetMs] Total time to keep polling; zero tries once and fails fast.
 * @property {number} [intervalMs] Gap between polls.
 * @property {() => number} [now] Clock, injectable for tests.
 * @property {(ms: number) => Promise<void>} [sleep] Delay, injectable for tests.
 * @property {() => Error} [onTimeout] Builds the error thrown when the budget runs out.
 */

/**
 * Polls `attempt` until it returns a value or `budgetMs` runs out. One attempt
 * always runs, so a zero budget fails fast. `now` and `sleep` are injectable so
 * the wait is tested without real time. Exported for tests.
 *
 * @param {PollOptions} options
 */
export async function pollUntilReady({
  attempt,
  budgetMs = 0,
  intervalMs = DEFAULT_POLL_INTERVAL_MS,
  now = () => Date.now(),
  sleep = delay,
  onTimeout = () => new CdpError("Timed out waiting for a ready target."),
} = {}) {
  const deadline = now() + Math.max(0, budgetMs);
  for (;;) {
    const value = await attempt();
    if (value !== undefined && value !== null) {
      return value;
    }
    const remaining = deadline - now();
    if (remaining <= 0) {
      throw onTimeout();
    }
    await sleep(Math.min(intervalMs, remaining));
  }
}

async function discoverOnce(host, ports) {
  const attempts = [];
  const reachable = [];
  for (const port of ports) {
    try {
      const pages = await pageTargetsOn(host, port);
      if (pages.length === 0) {
        attempts.push(`  ${port}: no page targets`);
        continue;
      }
      reachable.push({ port, pages });
    } catch (error) {
      attempts.push(`  ${port}: ${errorMessage(error)}`);
    }
  }
  return { reachable, attempts };
}

export function connect(
  webSocketUrl,
  {
    WebSocketImpl = WebSocket,
    timeoutMs = DEFAULT_CALL_TIMEOUT_MS,
    onEvent = () => {},
  } = {},
) {
  const socket = new WebSocketImpl(webSocketUrl);
  const pending = new Map();
  let nextId = 1;
  let closed = false;

  const failPending = (error) => {
    for (const waiter of pending.values()) {
      waiter.reject(error);
    }
    pending.clear();
  };

  const opened = new Promise((resolve, reject) => {
    socket.addEventListener("open", () => resolve());
    socket.addEventListener("error", () => {
      const error = new CdpError(`Could not open ${webSocketUrl}.`);
      failPending(error);
      reject(error);
    });
  });

  // A dropped socket (the app reloaded or crashed) must not leave a caller
  // waiting on a reply that will never come.
  socket.addEventListener("close", () => {
    closed = true;
    failPending(new CdpError(`Connection to ${webSocketUrl} closed.`));
  });

  socket.addEventListener("message", (event) => {
    let message;
    try {
      message = JSON.parse(String(event.data));
    } catch {
      return;
    }
    if (message.id === undefined) {
      onEvent(message);
      return;
    }
    const waiter = pending.get(message.id);
    if (!waiter) return;
    pending.delete(message.id);
    if (message.error) {
      waiter.reject(
        new CdpError(message.error.message ?? JSON.stringify(message.error)),
      );
    } else {
      waiter.resolve(message.result);
    }
  });

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      if (closed) {
        reject(new CdpError(`Connection to ${webSocketUrl} is closed.`));
        return;
      }
      const id = nextId;
      nextId += 1;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(
          new CdpError(`Timed out after ${timeoutMs}ms waiting for ${method}.`),
        );
      }, timeoutMs);
      pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      try {
        socket.send(JSON.stringify({ id, method, params }));
      } catch (error) {
        pending.delete(id);
        clearTimeout(timer);
        reject(new CdpError(errorMessage(error)));
      }
    });

  return { opened, send, close: () => socket.close() };
}

export async function evaluate(connection, expression) {
  // replMode lets a batch redeclare `const`/`let` across steps and use
  // top-level `await`, the way the developer console does.
  const result = await connection.send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true,
    replMode: true,
  });
  if (result.exceptionDetails) {
    const details = result.exceptionDetails;
    const description =
      details.exception?.description ?? details.text ?? "evaluation failed";
    throw new CdpError(description);
  }
  return result.result;
}

/** Renders a `Runtime.evaluate` result as printable text. Exported for tests. */
export function renderValue(result) {
  if (!result) return "undefined";
  if (result.unserializableValue !== undefined) {
    return String(result.unserializableValue);
  }
  if ("value" in result) {
    const text = JSON.stringify(result.value, null, 2);
    return text === undefined ? "undefined" : text;
  }
  if (result.type === "undefined") return "undefined";
  return result.description ?? JSON.stringify(result);
}

async function screenshot(connection, path) {
  await connection.send("Page.enable");
  const { data } = await connection.send("Page.captureScreenshot", {
    format: "png",
  });
  if (!data) {
    throw new CdpError("screenshot returned no image data");
  }
  try {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, Buffer.from(data, "base64"));
  } catch (error) {
    throw new CdpError(`Could not write ${path}: ${errorMessage(error)}`);
  }
  return path;
}

/**
 * Takes a screenshot and, under `.agent/test-evidence/`, records the build and
 * window it shows in that folder's manifest.json. `vault` stands in when the
 * captured page cannot name its own vault. Exported for tests.
 *
 * @param {{ send: Function }} connection
 * @param {string} path
 * @param {{ repo?: string, vault?: string, profile?: string }} [context]
 */
export async function captureShot(
  connection,
  path,
  { repo = ROOT_DIR, vault, profile } = {},
) {
  if (!isEvidencePath(path)) {
    await screenshot(connection, path);
    return;
  }
  try {
    forgetShot(path);
  } catch (error) {
    // With no image to protect, take the capture and let recordShot report this.
    if (existsSync(path)) {
      throw new CdpError(
        `Did not replace ${path}, because its manifest.json entry cannot be updated: ${errorMessage(error)}`,
      );
    }
  }
  await screenshot(connection, path);
  try {
    const { width, height, devicePixelRatio } =
      await measureViewport(connection);
    const theme = await evaluate(
      connection,
      "document.body.classList.contains('theme-dark') ? 'dark' : 'light'",
    );
    const { unverified } = recordShot(path, {
      repo,
      vault: await resolveVault(connection, vault),
      profile,
      viewport: `${width}x${height} @ ${devicePixelRatio}`,
      obsidianVersion: (await readRunningVersion(connection)).version,
      theme: theme.value,
    });
    if (unverified) {
      console.warn(
        `Unverified capture ${path}: ${unverified}. It cannot be used as an "after" image in a PR.`,
      );
    }
  } catch (error) {
    throw new CdpError(
      `Saved ${path}, but could not record it in manifest.json: ${errorMessage(error)}`,
    );
  }
}

/**
 * Sends one real key press through the browser's input pipeline, so focus
 * moves, buttons activate and `contextmenu` fires the way a keyboard user
 * would see. A synthetic `dispatchEvent` does none of that.
 */
export async function pressKey(connection, key) {
  const base = {
    key: key.key,
    code: key.code,
    windowsVirtualKeyCode: key.windowsVirtualKeyCode,
    nativeVirtualKeyCode: key.windowsVirtualKeyCode,
    modifiers: key.modifiers,
  };
  if (key.text !== undefined) {
    await connection.send("Input.dispatchKeyEvent", {
      type: "keyDown",
      ...base,
      text: key.text,
      unmodifiedText: key.text,
    });
  } else {
    await connection.send("Input.dispatchKeyEvent", {
      type: "rawKeyDown",
      ...base,
    });
  }
  await connection.send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
}

/**
 * Resolves a viewport argument to a canvas: a named one (`desktop`, `phone`) or
 * an explicit `WxH`. Exported so the sizes are unit-tested without a live app.
 */
export function parseCanvasSpec(token) {
  const text = String(token ?? "")
    .trim()
    .toLowerCase();
  if (Object.hasOwn(CANVASES, text)) {
    return { name: text, ...CANVASES[text] };
  }
  const match = /^(\d{3,4})x(\d{3,4})$/.exec(text);
  if (!match) {
    throw new CdpError(
      `Unknown viewport "${token}". Use ${Object.keys(CANVASES).join(", ")}, or WIDTHxHEIGHT such as 1440x900.`,
    );
  }
  return { name: text, width: Number(match[1]), height: Number(match[2]) };
}

/**
 * Names the layout band a measured viewport sits in, and whether it landed on a
 * breakpoint. The band is the pair of stylesheet breakpoints around the width,
 * so "1400-1600" means every `max-width: 1400px` rule is off and the
 * `max-width: 1600px` one is on. `hover` and `pointer` are optional: a desktop
 * render measures them as `hover`/`fine`, a phone as `none`/`coarse`. Exported
 * for unit tests.
 *
 * @param {{ width: number | string, height: number | string, devicePixelRatio: number | string, hover?: string, pointer?: string }} input
 */
export function describeViewport(input) {
  const { width, height, devicePixelRatio, hover, pointer } = input;
  const measured = Math.round(Number(width));
  const onEdge = LAYOUT_BREAKPOINTS.includes(measured);
  let lower = 0;
  let upper;
  for (const edge of LAYOUT_BREAKPOINTS) {
    if (edge < measured) {
      lower = edge;
    } else if (edge > measured && upper === undefined) {
      upper = edge;
    }
  }
  return {
    width: measured,
    height: Math.round(Number(height)),
    devicePixelRatio: Number(devicePixelRatio),
    band: onEdge ? String(measured) : `${lower}-${upper ?? "inf"}`,
    onEdge,
    // A phone reports `hover: none` and `pointer: coarse`; a desktop canvas does
    // not, so a checklist item about touch needs these read back.
    hover,
    pointer,
  };
}

/** `hover`/`pointer` as the renderer reports them, for the viewport line. */
export function touchQuerySummary(viewport) {
  return viewport?.hover && viewport?.pointer
    ? `, hover ${viewport.hover}, pointer ${viewport.pointer}`
    : "";
}

/** What the target's viewport is right now, as CSS pixels. */
async function measureViewport(connection) {
  const result = await evaluate(
    connection,
    "JSON.stringify({ width: innerWidth, height: innerHeight, devicePixelRatio, " +
      "hover: matchMedia('(hover: none)').matches ? 'none' : 'hover', " +
      "pointer: matchMedia('(pointer: coarse)').matches ? 'coarse' : 'fine' })",
  );
  return describeViewport(JSON.parse(result.value));
}

/**
 * Asks the window for `canvas` until the viewport measures what was asked.
 *
 * Electron implements no `Browser.getWindowForTarget`/`setWindowBounds`, so the
 * only lever is the renderer's `window.resizeTo`. That sets the viewport rather
 * than the frame, but not exactly: at devicePixelRatio 2 it can return one CSS
 * pixel short (1440 asks for 1439), so the next request adds whatever the last
 * one did not deliver. `apply` performs one resize-and-measure and is injected
 * so the convergence is unit-tested without a live app.
 *
 * @param {{ width: number, height: number }} canvas
 * @param {(request: { width: number, height: number }) => Promise<{ width: number, height: number }>} apply
 * @param {number} [attempts]
 */
export async function convergeWindowSize(canvas, apply, attempts = 3) {
  let request = { width: canvas.width, height: canvas.height };
  let viewport;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    viewport = await apply(request);
    if (viewport.width === canvas.width && viewport.height === canvas.height) {
      return viewport;
    }
    request = {
      width: request.width + (canvas.width - viewport.width),
      height: request.height + (canvas.height - viewport.height),
    };
  }
  return viewport;
}

/**
 * Resizes the real window, which the display must be able to host. A maximized
 * window is restored to the requested size rather than left maximized.
 */
async function resizeWindowTo(connection, canvas) {
  return convergeWindowSize(canvas, async ({ width, height }) => {
    await evaluate(connection, `window.resizeTo(${width}, ${height}); true`);
    await delay(400);
    return measureViewport(connection);
  });
}

/**
 * Emulates a viewport. The override lives only as long as this CDP connection,
 * which is why it is a repl step and never a separate call before a shot.
 */
async function emulateViewport(connection, canvas) {
  await connection.send("Emulation.setDeviceMetricsOverride", {
    width: canvas.width,
    height: canvas.height,
    deviceScaleFactor: canvas.deviceScaleFactor ?? 1,
    mobile: Boolean(canvas.mobile),
  });
  // `setEmulatedMedia` cannot turn on `hover: none`/`pointer: coarse`; touch
  // emulation is what makes a phone canvas behave like a phone. Without it a
  // checklist item about touch silently measures a mouse.
  await connection.send("Emulation.setTouchEmulationEnabled", {
    enabled: Boolean(canvas.mobile),
    maxTouchPoints: 5,
  });
  await delay(150);
  return measureViewport(connection);
}

/** Applies a canvas and refuses a result outside the size it asked for. */
export async function applyCanvas(connection, canvas, mechanism = "emulate") {
  const viewport =
    mechanism === "window"
      ? await resizeWindowTo(connection, canvas)
      : await emulateViewport(connection, canvas);
  if (
    canvas.minWidth !== undefined &&
    (viewport.width < canvas.minWidth || viewport.width > canvas.maxWidth)
  ) {
    const hint =
      mechanism === "window"
        ? `The window did not take that size: the display may be too small for it. Exit fullscreen if it is in it, or emulate with "@viewport ${canvas.name}".`
        : "Emulation did not take; keep the step in the same connection and retry.";
    throw new CdpError(
      `Asked for ${canvas.width}x${canvas.height} (${canvas.name}) and measured ` +
        `${viewport.width}x${viewport.height} @ ${viewport.devicePixelRatio}. ${hint}`,
    );
  }
  return viewport;
}

/**
 * Extracts the running version from a renderer probe. `app.version` is not in
 * `obsidian.d.ts`, so the probe records whatever the build happens to expose and
 * falls back to the window title, which Obsidian titles
 * `<vault> - Obsidian <version>`. Exported for unit tests.
 */
export function runningVersionFromProbe(probe) {
  const record = probe ?? {};
  for (const key of ["version", "appVersion", "currentVersion"]) {
    const value = record[key];
    if (typeof value === "string" && VERSION_LIKE.test(value)) {
      return { version: value.trim(), source: key, probe: record };
    }
  }
  const match = /\bObsidian\s+v?(\d+\.\d+\.\d+)\b/i.exec(
    String(record.title ?? ""),
  );
  if (match) {
    return { version: match[1], source: "title", probe: record };
  }
  return { version: undefined, source: undefined, probe: record };
}

const VERSION_LIKE = /^\d+\.\d+\.\d+$/;

/** Asks the running renderer which version it is. */
export async function readRunningVersion(connection) {
  const result = await evaluate(
    connection,
    `JSON.stringify((() => {
      const probe = { title: String(document.title ?? "") };
      for (const name of ["version", "appVersion", "currentVersion"]) {
        try {
          const value = app[name];
          if (typeof value === "string" && value) probe[name] = value;
        } catch {}
      }
      return probe;
    })())`,
  );
  return runningVersionFromProbe(JSON.parse(result.value));
}

/** Reads the loaded plugin's instance state and running onload text. */
async function readPluginBuild(connection) {
  const result = await evaluate(connection, buildPluginBuildScript());
  const value = result?.value ?? {};
  return {
    instance: Boolean(value.instance),
    onloadSource:
      typeof value.onloadSource === "string" ? value.onloadSource : undefined,
  };
}

/** Resolves a visible selector to the center of its bounds in CSS viewport pixels. */
async function clickPoint(connection, selector) {
  const expression = `(() => {
    const selector = ${JSON.stringify(selector)};
    const element = document.querySelector(selector);
    if (!element) return { error: "No element matches " + selector + "." };
    element.scrollIntoView({ block: "center", inline: "center" });
    for (let node = element; node instanceof Element; node = node.parentElement) {
      const style = window.getComputedStyle(node);
      if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
        return { error: "Element is not visible: " + selector + "." };
      }
    }
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return { error: "Element has no visible bounds: " + selector + "." };
    }
    const x = Math.max(0, Math.min(window.innerWidth - 1, rect.left + rect.width / 2));
    const y = Math.max(0, Math.min(window.innerHeight - 1, rect.top + rect.height / 2));
    const hit = document.elementFromPoint(x, y);
    if (!hit || (hit !== element && !element.contains(hit))) {
      return { error: "Element is covered at its center: " + selector + "." };
    }
    return { x, y };
  })()`;
  const result = await evaluate(connection, expression);
  if (result?.value?.error) throw new CdpError(result.value.error);
  if (
    !Number.isFinite(result?.value?.x) ||
    !Number.isFinite(result?.value?.y)
  ) {
    throw new CdpError(`Could not resolve a click point for ${selector}.`);
  }
  return result.value;
}

/**
 * The script behind `@dashboard`. `data-rss-ready` marks the first render only
 * and later renders keep it, so the script also waits for the Dashboard's DOM to
 * go quiet. It never detaches a leaf: that would discard the view's search, page
 * and selection, and hide a reveal that does not work. Exported for unit tests.
 */
export function buildDashboardScript({
  quietMs = DASHBOARD_QUIET_MS,
  timeoutMs = DASHBOARD_TIMEOUT_MS,
} = {}) {
  return `(async () => {
    const deadline = Date.now() + ${timeoutMs};
    let opened = false;
    let root;
    let changedAt = Date.now();
    let problem = "";
    const observer = new MutationObserver(() => {
      changedAt = Date.now();
    });
    try {
      while (Date.now() < deadline) {
        await new Promise((resolve) => window.setTimeout(resolve, ${Math.min(50, quietMs)}));
        // A reloading window, as after app.emulateMobile, has neither at first.
        if (typeof app === "undefined") {
          problem = "this window has no app. If it is the Settings window, run @vault first.";
          continue;
        }
        if (!app.workspace?.layoutReady || !app.plugins?.plugins["rss-dashboard"]) {
          problem = "rss-dashboard is not loaded. Run enable-plugin first.";
          continue;
        }
        if (!opened) {
          opened = true;
          // Off this call: a command that opens a view can hang it.
          window.setTimeout(
            () => app.commands.executeCommandById("rss-dashboard:open-dashboard"),
            0,
          );
          continue;
        }
        const leaf = app.workspace.getLeavesOfType("rss-dashboard-view")[0];
        const current = leaf?.view?.containerEl;
        if (current !== root) {
          root = current;
          changedAt = Date.now();
          observer.disconnect();
          if (root) observer.observe(root, { childList: true, subtree: true });
        }
        if (!root) {
          problem = "the Dashboard did not open.";
          continue;
        }
        if (root.ownerDocument !== document) {
          return { error: "the Dashboard is in a popout window, not the vault window." };
        }
        const rect = root.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) {
          problem = "the Dashboard leaf is still hidden after open-dashboard.";
          changedAt = Date.now();
        } else if (!root.hasAttribute("data-rss-ready")) {
          problem = "the Dashboard never set data-rss-ready, so its first render did not finish.";
        } else if (Date.now() - changedAt < ${quietMs}) {
          problem = "the Dashboard kept re-rendering and was never quiet for ${quietMs} ms.";
        } else {
          return { ok: true };
        }
      }
      return { error: problem + " Gave up after ${timeoutMs} ms." };
    } finally {
      observer.disconnect();
    }
  })()`;
}

/** Brings the Dashboard to the front and waits until it has finished rendering. */
export async function openDashboard(connection) {
  // repl mode awaits only a top-level `await`, not a returned promise.
  const result = await evaluate(connection, `await ${buildDashboardScript()}`);
  if (result?.value?.ok) return;
  throw new CdpError(
    `@dashboard: ${result?.value?.error ?? "the window gave no result."}`,
  );
}

/** Sends a physical mouse-button press and release through Chromium's input pipeline. */
export async function clickElement(connection, selector, button) {
  const point = await clickPoint(connection, selector);
  const buttons = { left: 1, middle: 4, right: 2 }[button];
  await connection.send("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: point.x,
    y: point.y,
    button: "none",
    buttons: 0,
  });
  await connection.send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: point.x,
    y: point.y,
    button,
    buttons,
    clickCount: 1,
  });
  await connection.send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: point.x,
    y: point.y,
    button,
    buttons: 0,
    clickCount: 1,
  });
  return point;
}

const axEnabled = new WeakSet();

/** Resolves a CSS selector to a DOM node id, enabling the domains once. */
async function axNodeId(connection, selector) {
  if (!axEnabled.has(connection)) {
    await connection.send("DOM.enable");
    await connection.send("Accessibility.enable");
    axEnabled.add(connection);
  }
  const { root } = await connection.send("DOM.getDocument", { depth: 0 });
  const { nodeId } = await connection.send("DOM.querySelector", {
    nodeId: root.nodeId,
    selector,
  });
  if (!nodeId) {
    throw new CdpError(`No element matches ${selector}.`);
  }
  return nodeId;
}

/** The accessibility node of the first element matching `selector`. */
async function readAxNode(connection, selector) {
  const nodeId = await axNodeId(connection, selector);
  const { nodes } = await connection.send("Accessibility.getPartialAXTree", {
    nodeId,
    fetchRelatives: false,
  });
  return summarizeAxNode(nodes?.[0]);
}

/**
 * Accessibility nodes with `role` inside the first element matching
 * `selector`. On a large subtree with no match, Chromium can take longer than
 * the call timeout; scope the selector tightly.
 */
async function queryAxRole(connection, role, selector) {
  const nodeId = await axNodeId(connection, selector);
  const { nodes } = await connection.send("Accessibility.queryAXTree", {
    nodeId,
    role,
  });
  return summarizeAxQuery(nodes);
}

// Reads the open vault's base path from the page. A missing `app` (the picker)
// or a missing adapter returns null, which readVaultPath turns into undefined.
const VAULT_PATH_EXPRESSION =
  "(() => { try { return (typeof app !== 'undefined' && app.vault && " +
  "app.vault.adapter && typeof app.vault.adapter.getBasePath === 'function') " +
  "? app.vault.adapter.getBasePath() : null; } catch { return null; } })()";

/** Returns the page's vault base path, or undefined when there is none. */
async function readVaultPath(connection) {
  const result = await evaluate(connection, VAULT_PATH_EXPRESSION);
  const value = result && typeof result.value === "string" ? result.value : "";
  return value.trim() === "" ? undefined : value;
}

/** The page's vault, or `fallback` for a page that cannot name its own. */
async function resolveVault(connection, fallback) {
  return (await readVaultPath(connection)) ?? fallback;
}

/**
 * One attempt to attach. Returns `{ ok: true, ... }` on success, or
 * `{ ok: false, sawTargets, reason }` when nothing usable is up yet. A pinned
 * profile never falls back to another port; an expected-vault mismatch throws,
 * while a missing path can be retried when the caller asked to wait.
 */
async function tryAttachOnce({
  host,
  ports,
  title,
  expectVault,
  pinnedPort,
  waitMs,
  settings,
  urlPrefix,
}) {
  const { reachable, attempts } = await discoverOnce(host, ports);
  if (reachable.length === 0) {
    return { ok: false, sawTargets: false, reason: attempts.join("\n") };
  }
  const chosen = choosePort(reachable, urlPrefix);
  let target;
  try {
    target = selectTarget(chosen.pages, { title, urlPrefix });
  } catch (error) {
    return { ok: false, sawTargets: true, reason: errorMessage(error) };
  }
  let connection;
  try {
    connection = connect(target.webSocketDebuggerUrl);
    await connection.opened;
  } catch (error) {
    return { ok: false, sawTargets: true, reason: errorMessage(error) };
  }
  let vaultPath;
  try {
    vaultPath = await readVaultPath(connection);
  } catch (error) {
    connection.close();
    return { ok: false, sawTargets: true, reason: errorMessage(error) };
  }
  const ownership = assessVaultOwnership({
    targetUrl: target.url,
    vaultPath,
    expectedVault: expectVault,
    urlPrefix,
  });
  if (!ownership.ok) {
    connection.close();
    const refusal = describeOwnershipRefusal(ownership, chosen.port, target);
    const targetIsStillLoading =
      waitMs > 0 &&
      (ownership.code === "no-vault" || ownership.code === "not-a-vault");
    if (pinnedPort && !targetIsStillLoading) {
      throw new CdpError(refusal);
    }
    return { ok: false, sawTargets: true, reason: refusal };
  }
  if (!settings) {
    return { ok: true, connection, port: chosen.port, target, vaultPath };
  }

  // The vault window on this port is the expected vault, so the Settings
  // window beside it is a companion target: trust it by its title.
  connection.close();
  const picked = selectSettingsTarget(chosen.pages, {
    expectedVault: expectVault,
    pinned: pinnedPort,
  });
  if (!picked.ok) {
    if (picked.code === "none-open") {
      return { ok: false, sawTargets: true, reason: picked.message };
    }
    throw new CdpError(picked.message);
  }
  try {
    const companion = connect(picked.target.webSocketDebuggerUrl);
    await companion.opened;
    return {
      ok: true,
      connection: companion,
      port: chosen.port,
      target: picked.target,
      vaultPath,
    };
  } catch (error) {
    return { ok: false, sawTargets: true, reason: errorMessage(error) };
  }
}

/**
 * Attaches to the intended target. With `waitMs > 0`, polls until a ready
 * target appears or the budget expires; otherwise a single attempt fails fast.
 */
async function openTarget(host, ports, title, options = {}) {
  const {
    expectVault,
    waitMs = 0,
    pinnedPort = false,
    settings = false,
    urlPrefix,
  } = options;
  const request = {
    host,
    ports,
    title,
    expectVault,
    pinnedPort,
    waitMs,
    settings,
    urlPrefix,
  };

  if (waitMs > 0) {
    let lastReason = "";
    return pollUntilReady({
      attempt: async () => {
        const outcome = await tryAttachOnce(request);
        if (outcome.ok) return outcome;
        lastReason = outcome.reason;
        return undefined;
      },
      budgetMs: waitMs,
      onTimeout: () => {
        const base = noDebuggablePage(host, ports, lastReason || undefined);
        return new CdpError(
          `Timed out after ${waitMs}ms waiting for a ready Obsidian vault ` +
            `target${expectVault ? ` (${expectVault})` : ""}.\n${base.message}`,
        );
      },
    });
  }

  const outcome = await tryAttachOnce(request);
  if (outcome.ok) {
    return outcome;
  }
  if (!outcome.sawTargets) {
    throw noDebuggablePage(host, ports, outcome.reason);
  }
  throw new CdpError(outcome.reason);
}

/** Reveals a shot's `--focus` subject, failing when its selector matches nothing. */
async function focusOn(connection, selector) {
  if (selector === undefined) return;
  const value = (await evaluate(connection, focusScript(selector))).value;
  const failure = focusResultError(selector, value);
  if (failure) throw failure;
}

/** Runs every step over one connection, reconnecting on `@target`, `@settings` and `@vault`. */
async function runBatch(options, initialConnection, steps) {
  let connection = initialConnection;
  try {
    // Read before any switch to a page, such as Settings, that may not name it.
    const vault = steps.some(
      (step) => step.kind === "shot" && isEvidencePath(step.path),
    )
      ? await resolveVault(connection, options.expectVault)
      : undefined;
    for (const step of steps) {
      if (step.kind === "target") {
        const clickGuard = steps.some(
          (candidate) =>
            candidate.kind === "click" || candidate.kind === "dashboard",
        );
        const next = await openTarget(options.host, options.ports, step.title, {
          ...(clickGuard
            ? {
                expectVault: options.expectVault,
                pinnedPort: Boolean(options.profile),
              }
            : {}),
          urlPrefix: options.urlPrefix,
        });
        connection.close();
        connection = next.connection;
      } else if (step.kind === "settings") {
        const next = await openTarget(options.host, options.ports, undefined, {
          expectVault: options.expectVault,
          waitMs: options.waitMs,
          pinnedPort: Boolean(options.profile),
          settings: true,
          urlPrefix: options.urlPrefix,
        });
        connection.close();
        connection = next.connection;
      } else if (step.kind === "vault") {
        const next = await openTarget(options.host, options.ports, undefined, {
          expectVault: options.expectVault,
          waitMs: options.waitMs,
          pinnedPort: Boolean(options.profile),
          urlPrefix: options.urlPrefix,
        });
        connection.close();
        connection = next.connection;
      } else if (step.kind === "wait") {
        await delay(step.ms);
      } else if (step.kind === "dashboard") {
        await openDashboard(connection);
        console.log("dashboard -> in front and rendered");
      } else if (step.kind === "shot") {
        await focusOn(connection, step.focus);
        await captureShot(connection, step.path, {
          vault,
          profile: options.profile,
        });
        console.log(
          `shot -> ${step.path}${step.focus ? ` (focus ${step.focus})` : ""}`,
        );
      } else if (step.kind === "key") {
        for (let i = 0; i < step.count; i += 1) {
          await pressKey(connection, step.key);
        }
        console.log(
          `key ${step.spec}${step.count > 1 ? ` x${step.count}` : ""}`,
        );
      } else if (step.kind === "click") {
        const point = await clickElement(
          connection,
          step.selector,
          step.button,
        );
        console.log(
          `click ${step.button} ${step.selector} @ ${point.x},${point.y} CSS px`,
        );
      } else if (step.kind === "ax") {
        console.log(
          JSON.stringify(await readAxNode(connection, step.selector), null, 2),
        );
      } else if (step.kind === "viewport") {
        const viewport = await applyCanvas(
          connection,
          step.canvas,
          step.mechanism,
        );
        console.log(
          `viewport ${step.spec} (${step.mechanism}) -> ${viewport.width}x${viewport.height} @ ${viewport.devicePixelRatio}, band ${viewport.band}${viewport.onEdge ? ", on a breakpoint" : ""}${touchQuerySummary(viewport)}`,
        );
      } else if (step.kind === "axquery") {
        console.log(
          JSON.stringify(
            await queryAxRole(connection, step.role, step.selector),
            null,
            2,
          ),
        );
      } else {
        console.log(renderValue(await evaluate(connection, step.code)));
      }
    }
  } finally {
    connection.close();
  }
}

/** Refuses before any side effect unless the Settings guard can hold. */
function assertCompanionGuard(options, pinnedPort) {
  const refusal = companionPreconditions({
    expectedVault: options.expectVault,
    pinned: pinnedPort,
  });
  if (refusal) throw new CdpError(refusal.message);
}

/** Refuses mouse input unless the target is pinned to the expected vault. */
export function assertClickGuard(options, pinnedPort) {
  if (normalizeVaultPath(options.expectVault) === undefined) {
    throw new CdpError(
      "Refusing @click: pass --expect-vault so the target can be matched to the vault you meant.",
    );
  }
  if (!pinnedPort) {
    throw new CdpError(
      "Refusing @click: pass --profile so the port is pinned to this session's own Obsidian.",
    );
  }
}

/** Refuses @dashboard before it changes the layout of a vault this session does not own. */
export function assertDashboardGuard(options, pinnedPort) {
  assertVaultScopedGuard(options, pinnedPort, {
    command: "@dashboard",
    expectVault: "so the Dashboard is opened only in the vault you meant.",
    profile: "so the port is pinned to this session's own Obsidian.",
  });
}

/**
 * Refuses a vault-scoped write unless the port is pinned and the expected vault
 * is known, so it can only touch this session's own instance.
 */
function assertVaultScopedGuard(
  options,
  pinnedPort,
  { command, expectVault, profile },
) {
  if (normalizeVaultPath(options.expectVault) === undefined) {
    throw new CdpError(
      `Refusing ${command}: pass --expect-vault ${expectVault}`,
    );
  }
  if (!pinnedPort) {
    throw new CdpError(`Refusing ${command}: pass --profile ${profile}`);
  }
}

/** Refuses prepare-vault before any side effect unless it can only touch our windows. */
function assertPrepareVaultGuard(options, pinnedPort) {
  assertVaultScopedGuard(options, pinnedPort, {
    command: "prepare-vault",
    expectVault:
      "so the Settings window it closes can be matched to the vault you meant.",
    profile:
      "so the port is pinned to this session's own Obsidian. Without it it may " +
      "close another session's picker or Settings window.",
  });
}

/** Refuses enable-plugin before it changes a profile this session does not own. */
export function assertEnablePluginGuard(options, pinnedPort) {
  assertVaultScopedGuard(options, pinnedPort, {
    command: "enable-plugin",
    expectVault: "so the plugin is enabled only in the vault you meant.",
    profile:
      "so the port is pinned to this session's own Obsidian. Without it it may " +
      "enable plugins in another session's vault.",
  });
}

/** Refuses notices unless the observer is installed only in this session's vault. */
export function assertNoticesGuard(options, pinnedPort) {
  assertVaultScopedGuard(options, pinnedPort, {
    command: "notices",
    expectVault: "so the observer is installed in the vault you meant.",
    profile: "so the port is pinned to this session's own Obsidian.",
  });
}

/** Refuses plugin-build unless the probe can only read this session's vault. */
export function assertPluginBuildGuard(options, pinnedPort) {
  assertVaultScopedGuard(options, pinnedPort, {
    command: "plugin-build",
    expectVault: "so the probe reads the vault you meant.",
    profile: "so the port is pinned to this session's own Obsidian.",
  });
}

/** Waits for the expected vault's Settings window and returns its target. */
async function waitForCompanion(options, budgetMs) {
  const port = options.ports[0];
  return pollUntilReady({
    attempt: async () => {
      const picked = selectSettingsTarget(
        await pageTargetsOn(options.host, port),
        { expectedVault: options.expectVault, pinned: true },
      );
      if (!picked.ok) {
        if (picked.code === "none-open") return undefined;
        throw new CdpError(picked.message);
      }
      const companion = connect(picked.target.webSocketDebuggerUrl);
      try {
        await companion.opened;
        const state = await evaluate(companion, "document.readyState");
        return state.value === "complete" ? picked.target : undefined;
      } finally {
        companion.close();
      }
    },
    budgetMs,
    onTimeout: () =>
      new CdpError(
        `No ready Settings window for ${options.expectVault} appeared within ${budgetMs}ms.`,
      ),
  });
}

/**
 * Opens Settings on one tab from the guarded vault window, then waits for the
 * Settings window to become the ready companion target.
 */
async function openSettings(options, connection) {
  const tabId = options.args[0];
  const budgetMs = options.waitMs || DEFAULT_SETTINGS_WAIT_MS;
  await evaluate(
    connection,
    'app.commands.executeCommandById("app:open-settings")',
  );
  const openTab =
    "(() => { try { return Boolean(app.setting.openTabById(" +
    `${JSON.stringify(tabId)})); } catch { return false; } })()`;
  await pollUntilReady({
    attempt: async () =>
      (await evaluate(connection, openTab)).value === true ? true : undefined,
    budgetMs,
    onTimeout: () =>
      new CdpError(`Obsidian has no settings tab with the id "${tabId}".`),
  });
  const target = await waitForCompanion(options, budgetMs);
  console.log(`Settings tab ${tabId} is open: ${describeTarget(target)}`);
}

/**
 * Leaves a clean fixture window: close the vault picker that lingers after
 * `vault-open`, close the Settings surface the plugin-enable step opens, and
 * collapse the workspace side panes so the dashboard is not covered. Needs a
 * pinned profile and the expected vault so it can only touch this session's
 * windows.
 */
async function prepareVault(options, connection) {
  const port = options.ports[0];
  const pickers = selectStarterTargets(await pageTargetsOn(options.host, port));
  const pickersClosed = await closeTargets(options.host, port, pickers);

  await evaluate(
    connection,
    buildPrepareScript({
      keepSettings: options.keepSettings,
      keepLeft: options.keepLeft,
    }),
  );

  let settingsClosed = 0;
  if (!options.keepSettings) {
    const settings = selectSettingsTargets(
      await pageTargetsOn(options.host, port),
      { expectedVault: options.expectVault },
    );
    settingsClosed = await closeTargets(options.host, port, settings);
  }

  console.log(
    `prepare-vault: closed ${pickersClosed} picker window(s), ` +
      (options.keepSettings
        ? "kept the Settings window"
        : `closed ${settingsClosed} Settings window(s)`) +
      (options.keepLeft
        ? ", kept the side panes."
        : ", collapsed the side panes."),
  );
}

/**
 * Enables rss-dashboard in the attached vault. A fresh `--user-data-dir` keeps
 * Restricted mode on, and the only documented alternative is a UI click, so the
 * sequence has to run in the renderer. It is separate from prepare-vault
 * because prepare-vault is cleanup: folding an enable into it would re-enable a
 * plugin a drive had deliberately disabled. The Settings window that enabling
 * opens is left to prepare-vault, which runs next.
 */
export async function enablePlugin(
  options,
  connection,
  {
    graceMs: trustGraceMs = ENABLE_TRUST_GRACE_MS,
    intervalMs = DEFAULT_POLL_INTERVAL_MS,
  } = {},
) {
  const budgetMs = options.waitMs || DEFAULT_PLUGIN_WAIT_MS;
  const probe = async () => {
    try {
      return (await evaluate(connection, buildPluginEnabledProbeScript()))
        .value;
    } catch {
      // The vault window can still be initialising after CDP answers.
      return undefined;
    }
  };
  const initial = await pollUntilReady({
    attempt: async () => {
      const value = await probe();
      return value?.ready ? value : undefined;
    },
    budgetMs,
    intervalMs,
    onTimeout: () =>
      new CdpError(
        `rss-dashboard could not become ready within ${budgetMs}ms. Confirm the vault was ` +
          `opened with the IPC vault-open call, and see its obsidian.log.`,
      ),
  });
  if (!initial.enabled) {
    const kickoff = (await evaluate(connection, buildEnablePluginScript()))
      .value;
    if (kickoff?.error) {
      throw new CdpError(`Could not start rss-dashboard: ${kickoff.error}`);
    }
    let lastProbe;
    // A rejected enable sequence will not recover, so fail on it at once
    // instead of waiting out the budget.
    const loaded = async () => {
      lastProbe = await probe();
      if (lastProbe?.error) {
        throw new CdpError(`Could not start rss-dashboard: ${lastProbe.error}`);
      }
      return lastProbe?.enabled ? lastProbe : undefined;
    };
    if (!kickoff?.enabled && kickoff?.trustClicked) {
      // The trust button enables the vault's plugins itself. Give it a moment,
      // then enable the plugin directly if it still has not loaded. A probe
      // that failed (the window can be reloading) says nothing, so only a
      // successful probe that finds the plugin absent triggers the follow-up.
      const deadline = Date.now() + Math.min(trustGraceMs, budgetMs);
      while (!(await loaded()) && Date.now() < deadline) {
        await delay(intervalMs);
      }
      if (lastProbe?.ready && !lastProbe.enabled) {
        await evaluate(connection, buildEnableSequenceScript());
      }
    }
    if (!kickoff?.enabled && !lastProbe?.enabled) {
      await pollUntilReady({
        attempt: loaded,
        budgetMs,
        intervalMs,
        onTimeout: () =>
          new CdpError(
            `rss-dashboard did not load within ${budgetMs}ms. Confirm the vault was ` +
              `opened with the IPC vault-open call, and see its obsidian.log.`,
          ),
      });
    }
  }
  console.log(
    `enable-plugin: rss-dashboard is enabled in ${options.expectVault}.`,
  );
}

export async function readNotices(options, connection) {
  const result = (await evaluate(connection, buildNoticesScript())).value;
  // stderr, so it never corrupts the --json output on stdout.
  if (!result.installed) {
    console.error(
      "notices: observer installed just now; Notices raised earlier were not captured.",
    );
  }
  if (options.json) {
    console.log(JSON.stringify(result.notices, null, 2));
    return;
  }
  if (result.notices.length > 0) {
    console.log(formatNotices(result.notices));
  }
}

async function listTargets(options) {
  const found = [];
  for (const port of options.ports) {
    try {
      const pages = await pageTargetsOn(options.host, port);
      for (const page of pages) found.push({ port, ...page });
    } catch {
      // Port not in use; skip it.
    }
  }
  if (found.length === 0) {
    throw noDebuggablePage(options.host, options.ports);
  }
  if (options.json) {
    console.log(JSON.stringify(found, null, 2));
    return;
  }
  for (const page of found) {
    console.log(
      `${page.port}\t${page.title || "(untitled)"}\t${page.url || ""}`,
    );
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(USAGE);
    return;
  }

  // Resolve `--profile` to its recorded port before anything reads `ports`, so
  // `targets` cannot fall back to probing the default ports of some other
  // instance while this session's window is open under it.
  let ports = options.ports;
  let pinnedPort = false;
  if (options.profile) {
    ports = [readDevToolsActivePort(options.profile)];
    pinnedPort = true;
    options.ports = ports;
  }

  if (options.command === "targets") {
    await listTargets(options);
    return;
  }

  assertWebSocket();

  const steps =
    options.command === "repl" ? parseBatch(readInput(options.args[0])) : [];
  if (
    options.settings ||
    options.command === "open-settings" ||
    steps.some((step) => step.kind === "settings" || step.kind === "vault")
  ) {
    assertCompanionGuard(options, pinnedPort);
  }
  if (steps.some((step) => step.kind === "click")) {
    assertClickGuard(options, pinnedPort);
  }
  if (steps.some((step) => step.kind === "dashboard")) {
    assertDashboardGuard(options, pinnedPort);
  }
  if (options.command === "prepare-vault") {
    assertPrepareVaultGuard(options, pinnedPort);
  }
  if (options.command === "enable-plugin") {
    assertEnablePluginGuard(options, pinnedPort);
  }
  if (options.command === "plugin-build") {
    assertPluginBuildGuard(options, pinnedPort);
  }
  if (options.command === "notices") {
    assertNoticesGuard(options, pinnedPort);
  }
  if (
    (options.command === "viewport" ||
      steps.some((step) => step.kind === "viewport")) &&
    !pinnedPort
  ) {
    throw new CdpError(
      "viewport needs --profile: it resizes a window, so the port must be pinned to this session's own instance.",
    );
  }

  const { connection } = await openTarget(options.host, ports, options.target, {
    expectVault: options.expectVault,
    // enable-plugin runs right after vault-open, so the window may still be opening.
    waitMs:
      options.command === "enable-plugin"
        ? options.waitMs || DEFAULT_PLUGIN_WAIT_MS
        : options.waitMs,
    pinnedPort,
    settings: options.settings,
    urlPrefix: options.urlPrefix,
  });
  try {
    if (options.command === "open-settings") {
      await openSettings(options, connection);
      return;
    }
    if (options.command === "prepare-vault") {
      await prepareVault(options, connection);
      return;
    }
    if (options.command === "enable-plugin") {
      await enablePlugin(options, connection);
      return;
    }
    if (options.command === "notices") {
      await readNotices(options, connection);
      return;
    }
    if (options.command === "plugin-build") {
      const probe = await readPluginBuild(connection);
      if (options.json) {
        console.log(JSON.stringify(probe, null, 2));
      } else {
        console.log(
          `plugin-build: instance ${probe.instance ? "true" : "false"}, ` +
            `onload ${probe.onloadSource ? `${probe.onloadSource.length} chars` : "unreadable"}.`,
        );
      }
      return;
    }
    if (options.command === "version") {
      const running = await readRunningVersion(connection);
      if (options.json) {
        console.log(JSON.stringify(running, null, 2));
      } else if (running.version) {
        console.log(
          `Obsidian ${running.version} (from ${running.source}) — quote this in evidence; the exe's ProductVersion is the installer's build.`,
        );
      } else {
        console.log(
          `Running version not reported (title ${JSON.stringify(running.probe.title)}). Record the Settings window's "Version" row instead.`,
        );
      }
      if (!running.version) process.exitCode = 1;
      return;
    }
    if (options.command === "viewport") {
      const requested = options.args[0];
      if (requested === undefined || requested === "report") {
        const viewport = await measureViewport(connection);
        console.log(
          options.json
            ? JSON.stringify(viewport, null, 2)
            : `viewport ${viewport.width}x${viewport.height} @ ${viewport.devicePixelRatio}, band ${viewport.band}${viewport.onEdge ? ", on a breakpoint" : ""}${touchQuerySummary(viewport)}`,
        );
        return;
      }
      const canvas = parseCanvasSpec(requested);
      const viewport = await applyCanvas(connection, canvas, "window");
      console.log(
        options.json
          ? JSON.stringify(
              { requested: canvas.name, mechanism: "window", ...viewport },
              null,
              2,
            )
          : `viewport ${requested} (window bounds) -> ${viewport.width}x${viewport.height} @ ${viewport.devicePixelRatio}, band ${viewport.band}${viewport.onEdge ? ", on a breakpoint" : ""}${touchQuerySummary(viewport)}`,
      );
      return;
    }
    if (options.command === "eval") {
      const code = readInput(options.args[0]);
      console.log(renderValue(await evaluate(connection, code)));
      return;
    }
    if (options.command === "shot") {
      await focusOn(connection, options.focus);
      await captureShot(connection, options.args[0], {
        vault: options.expectVault,
        profile: options.profile,
      });
      console.log(
        `Wrote ${options.args[0]}${options.focus ? ` (focus ${options.focus})` : ""}`,
      );
      return;
    }
    await runBatch(options, connection, steps);
  } finally {
    connection.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    if (error instanceof CdpError) {
      console.error(error.message);
    } else {
      console.error(error);
    }
    process.exitCode = 1;
  });
}
