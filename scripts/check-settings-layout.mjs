// Verifies the reviewed settings rows in the running app, where jsdom cannot
// look: nothing clips its content, dropdown rows follow the pane-width rule, and
// the grouping stays visible with the platform's own tokens.
//
// Every check here was a hand-run CDP sweep before issue #1819, and two layout
// regressions reached a pull request because no script owned them. The phone
// pass exists because the invisible-group bug only reproduces with Obsidian's
// mobile token set (`--settings-background` collapses onto
// `--background-secondary`), which a desktop-touch render cannot show.
//
// Desktop pass — needs the Settings window open on the plugin tab:
//   node scripts/obsidian-cdp.mjs --profile <dir> --expect-vault <vault> \
//     open-settings rss-dashboard
//   node scripts/check-settings-layout.mjs --profile <dir> --expect-vault <vault>
//
// Phone pass — drives the vault window instead, so no Settings window is needed:
//   node scripts/check-settings-layout.mjs --profile <dir> --expect-vault <vault> --mobile
//
// Exits 0 when every row passes, 1 with a per-tab list otherwise. `--touch`
// turns on touch emulation (`hover: none`, `pointer: coarse`) on the Settings
// popout; `--mobile` also switches Obsidian to its mobile platform. Use a
// disposable profile: `app.emulateMobile` persists in it.

import {
  connect,
  evaluate,
  pageTargetsOn,
  pollUntilReady,
  readDevToolsActivePort,
} from "./obsidian-cdp.mjs";
import { basename, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout } from "node:timers";

/**
 * Window widths that put the settings pane either side of the 400px row rule and
 * the 560px palette rule. The pane is core's setting-group column: a 600px window
 * is a 324px pane, 700 is 424, 850 is 562, 900 is 599 and 1440 saturates at 688.
 */
const DEFAULT_WIDTHS = [600, 700, 850, 900, 1440];
const MOBILE_WIDTHS = [390];
const MOBILE_SETTINGS_READY_TIMEOUT_MS = 10_000;

const HOST = "localhost";

const USAGE = `Check the reviewed settings rows in the running app over CDP.

Usage: node scripts/check-settings-layout.mjs --profile <dir> --expect-vault <path> [options]

Options:
  --profile <dir>        The --user-data-dir Obsidian was launched with.
  --expect-vault <path>  Refuse unless the window belongs to this vault.
  --touch                Emulate touch input on the Settings popout and check the
                         touch presentation too.
  --mobile               Switch the app to its mobile platform, open Settings in
                         the vault window and check a phone pane. Implies --touch
                         and defaults --widths to ${MOBILE_WIDTHS.join(",")}.
  --widths <list>        Comma-separated window widths. Default: ${DEFAULT_WIDTHS.join(",")}.
  --tag-opacity          Open and measure tag opacity controls on the Tags page.
  --port <n>             Debug port, when the profile has no DevToolsActivePort.
  --help                 Print this text.
`;

function parseArgs(argv) {
  const options = { touch: false, mobile: false, widths: undefined };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = argv[i + 1];
    if (arg === "--profile") {
      options.profile = value;
      i += 1;
    } else if (arg === "--expect-vault") {
      options.expectVault = value;
      i += 1;
    } else if (arg === "--touch") {
      options.touch = true;
    } else if (arg === "--mobile") {
      options.mobile = true;
      options.touch = true;
    } else if (arg === "--widths") {
      options.widths = String(value ?? "")
        .split(",")
        .map((entry) => Number(entry.trim()))
        .filter((entry) => Number.isFinite(entry) && entry > 0);
      i += 1;
    } else if (arg === "--tag-opacity") {
      options.tagOpacity = true;
    } else if (arg === "--port") {
      options.port = Number(value);
      i += 1;
    } else if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else {
      throw new Error(`Unknown argument ${JSON.stringify(arg)}.\n\n${USAGE}`);
    }
  }
  if (options.help) return options;
  if (!options.profile) throw new Error(`--profile is required.\n\n${USAGE}`);
  if (!options.widths || options.widths.length === 0) {
    options.widths = options.mobile ? MOBILE_WIDTHS : DEFAULT_WIDTHS;
  }
  return options;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function vaultNameOf(value) {
  return value ? basename(String(value).replace(/[\\/]+$/, `${sep}`)) : null;
}

/** The window whose title names this vault, excluding the Settings popout. */
function vaultWindow(pages, expectedVault) {
  const name = vaultNameOf(expectedVault);
  const [page] = pages.filter(
    (entry) =>
      typeof entry.title === "string" &&
      (!name || entry.title.includes(` - ${name} - Obsidian `)) &&
      !entry.title.startsWith("Settings - "),
  );
  if (!page) {
    throw new Error(
      `No open window for ${expectedVault}. Open the fixture vault first; see docs/development/fixture-vault/cdp-launch.md.`,
    );
  }
  return page;
}

function settingsWindow(pages, expectedVault, allowInline = false) {
  const name = vaultNameOf(expectedVault);
  const [page] = pages.filter(
    (entry) =>
      typeof entry.title === "string" &&
      entry.title.startsWith("Settings - ") &&
      (!name || entry.title.includes(` - ${name} - Obsidian `)),
  );
  if (!page && allowInline) return vaultWindow(pages, expectedVault);
  if (!page) {
    throw new Error(
      "No Settings window is open on the expected vault. Run `node scripts/obsidian-cdp.mjs " +
        "--profile <dir> --expect-vault <vault> open-settings rss-dashboard` first, or use --mobile.",
    );
  }
  return page;
}

/**
 * Runs inside the page. Returns the failures for one tab at one viewport, plus
 * the truncations a human should look at even though the layout still holds.
 */
function auditExpression(native = false) {
  return String.raw`(() => {
  const marker = document.querySelector('.rss-dashboard-import-export-native');
  const pane = ${native}
    ? marker?.closest('.setting-page-content')
    : document.querySelector('.rss-dashboard-settings-tab-content');
  if (!pane) return JSON.stringify({ missing: true });
  const issues = [];
  const truncations = [];
  if (${native}) {
    if (pane.querySelectorAll('.checkbox-container').length !== 3)
      issues.push('expected three backup toggles');
    if (!marker.querySelector('.rss-dashboard-settings-export-pair'))
      issues.push('expected a multi-button action row');
  }
  const overflow = (el) => el.scrollWidth - el.clientWidth;
  const describe = (el) => {
    const row = el.closest('.setting-item');
    const name = row?.querySelector('.setting-item-name')?.textContent?.trim();
    const cls = (el.className || '').toString().split(/\s+/).filter(Boolean).slice(0, 2).join('.');
    return name ? name + ' > ' + el.tagName.toLowerCase() + (cls ? '.' + cls : '') : el.tagName.toLowerCase() + (cls ? '.' + cls : '');
  };
  const ellipsized = (style) => style.textOverflow === 'ellipsis';
  // Sub-pixel rounding moves scrollWidth by a pixel or two; the regressions this
  // guards against lost 15px and more.
  const SLACK = 2;

  if (overflow(pane) > SLACK) issues.push('pane overflows by ' + overflow(pane) + 'px');
  for (const el of pane.querySelectorAll('*')) {
    const style = getComputedStyle(el);
    if (!ellipsized(style) && style.overflow === 'hidden') continue;
    const lost = overflow(el);
    if (lost <= SLACK) continue;
    (ellipsized(style) ? truncations : issues).push(describe(el) + ' loses ' + lost + 'px');
  }

  const paneWidth = pane.clientWidth;
  const expected = paneWidth <= 400 ? 'column' : 'row';
  for (const row of pane.querySelectorAll('.setting-item')) {
    // Only the canonical dropdown row is asserted: rows that pair a select with
    // other controls (the Proxy URL field) keep their own touch-first rule.
    if (!row.querySelector(':scope > .setting-item-control > select:only-child'))
      continue;
    const direction = getComputedStyle(row).flexDirection;
    if (direction !== expected) {
      issues.push(describe(row) + ': dropdown row is ' + direction + ' at a ' + paneWidth + 'px pane (expected ' + expected + ')');
    }
  }

  const transparent = (color) => color === 'rgba(0, 0, 0, 0)' || color === 'transparent';
  const pageColor = getComputedStyle(pane.parentElement ?? pane).backgroundColor;
  for (const row of pane.querySelectorAll('.setting-item')) {
    // Section headings are labels, not rows: they carry no control and no fill.
    if (row.classList.contains('setting-item-heading')) continue;
    const control = row.querySelector(':scope > .setting-item-control');
    if (!control || control.children.length === 0) continue;
    const rowColor = getComputedStyle(row).backgroundColor;
    const group = row.closest('.rss-dashboard-settings-group, .setting-items');
    const groupColor = group ? getComputedStyle(group).backgroundColor : null;
    if (transparent(rowColor) && (!groupColor || transparent(groupColor))) {
      issues.push(describe(row) + ': no row or group background');
    }
    if (groupColor && !transparent(groupColor) && groupColor === pageColor) {
      issues.push(describe(row) + ': group background matches the page (' + groupColor + ')');
    }
  }

  return JSON.stringify({ pane: paneWidth, issues, truncations });
})()`;
}

async function clickTab(connection, tab) {
  return evaluate(
    connection,
    `(() => {\n` +
      `  const button = [...document.querySelectorAll('.rss-dashboard-settings-tab-btn')]\n` +
      `    .find((candidate) => candidate.textContent.trim() === ${JSON.stringify(tab)});\n` +
      `  if (!button) return 'missing';\n` +
      `  button.click();\n` +
      `  return 'clicked';\n` +
      `})()`,
  );
}

async function clickSettingsPage(connection, name) {
  return evaluate(
    connection,
    `(() => {
      const candidates = [...document.querySelectorAll('.setting-item.mod-navigable')];
      const page = candidates.find((candidate) => candidate.textContent.trim() === ${JSON.stringify(name)});
      if (!page) return 'missing';
      page.click();
      return 'clicked';
    })()`,
  );
}

/** Waits for one mobile-settings setup condition, keeping setup failures clear. */
export async function waitForMobileSettingsReadiness({
  attempt,
  phase,
  budgetMs = MOBILE_SETTINGS_READY_TIMEOUT_MS,
  intervalMs,
  now,
  sleep,
}) {
  return pollUntilReady({
    attempt: async () => ((await attempt()) ? true : undefined),
    budgetMs,
    intervalMs,
    now,
    sleep,
    onTimeout: () =>
      new Error(
        `Mobile settings fixture setup did not become ready: ${phase} (timed out after ${budgetMs}ms).`,
      ),
  });
}

/** Opens Settings on the plugin tab inside the vault window, as a phone does. */
async function prepareMobileSettings(pages, options) {
  const page = vaultWindow(pages, options.expectVault);
  const connection = connect(page.webSocketDebuggerUrl);
  let settingsConnection = connection;
  try {
    await connection.opened;
    await waitForMobileSettingsReadiness({
      phase: "Obsidian mobile settings API",
      attempt: async () => {
        try {
          return (
            (
              await evaluate(
                connection,
                "Boolean(window.app?.setting && typeof window.app.emulateMobile === 'function')",
              )
            ).value === true
          );
        } catch {
          return false;
        }
      },
    });
    await evaluate(
      connection,
      "(() => { window.app.emulateMobile(true); return 'mobile'; })()",
    );
    await waitForMobileSettingsReadiness({
      phase: "mobile workspace initialization",
      attempt: async () => {
        try {
          return (
            (
              await evaluate(
                connection,
                "document.readyState === 'complete' && Boolean(window.app?.setting && window.app.workspace?.activeLeaf)",
              )
            ).value === true
          );
        } catch {
          return false;
        }
      },
    });
    await waitForMobileSettingsReadiness({
      phase: "opening Obsidian Settings",
      attempt: async () => {
        try {
          return (
            (
              await evaluate(
                connection,
                "(() => { if (!window.app?.setting?.open) return false; window.app.setting.open(); return true; })()",
              )
            ).value === true
          );
        } catch {
          return false;
        }
      },
    });
    await waitForMobileSettingsReadiness({
      phase: "rss-dashboard settings tab registration",
      attempt: async () => {
        try {
          return (
            (
              await evaluate(
                connection,
                "window.app.setting.pluginTabs.some((entry) => entry.id === 'rss-dashboard')",
              )
            ).value === true
          );
        } catch {
          return false;
        }
      },
    });
    await waitForMobileSettingsReadiness({
      phase: "opening the rss-dashboard settings tab",
      attempt: async () => {
        try {
          return (
            (
              await evaluate(
                connection,
                "(() => { if (!window.app?.setting?.openTabById) return false; window.app.setting.openTabById('rss-dashboard'); return true; })()",
              )
            ).value === true
          );
        } catch {
          return false;
        }
      },
    });
    await waitForMobileSettingsReadiness({
      phase: "plugin settings pane and tab controls",
      attempt: async () => {
        try {
          const readyExpression =
            "(() => { const pane = document.querySelector('.rss-dashboard-settings-tab-content'); " +
            "return Boolean(pane && document.querySelectorAll('.rss-dashboard-settings-tab-btn').length >= 3); })()";
          if (
            (await evaluate(settingsConnection, readyExpression)).value === true
          ) {
            return true;
          }

          if (settingsConnection === connection) {
            const settingsPage = settingsWindow(
              await pageTargetsOn(
                HOST,
                options.port ?? readDevToolsActivePort(options.profile),
              ),
              options.expectVault,
            );
            settingsConnection = connect(settingsPage.webSocketDebuggerUrl);
            await settingsConnection.opened;
          }
          return (
            (await evaluate(settingsConnection, readyExpression)).value === true
          );
        } catch {
          return false;
        }
      },
    });
    return { connection: settingsConnection, mobileConnection: connection };
  } catch (error) {
    try {
      await evaluate(
        connection,
        "(() => { window.app.emulateMobile(false); return 'desktop'; })()",
      );
    } catch {
      // The profile is disposable; cleanup is best effort if setup failed.
    }
    if (settingsConnection !== connection) settingsConnection.close();
    connection.close();
    throw error;
  }
}

export function auditTagOpacity(pane) {
  const controls = pane.querySelectorAll("details.rss-dashboard-tag-opacity");
  if (controls.length < 2) return ["expected at least two opacity disclosures"];

  const issues = [];
  const pixels = (value) => Number.parseFloat(value) || 0;
  for (const disclosure of controls) {
    const wasOpen = disclosure.open;
    try {
      disclosure.open = true;
      const row = disclosure.querySelector(".rss-dashboard-tag-opacity-row");
      const slider = row?.querySelector('input[type="range"]');
      const number = row?.querySelector('input[type="number"]');
      const suffix = row?.querySelector(".rss-dashboard-tag-opacity-percent");
      const label = slider?.getAttribute("aria-label") ?? "Opacity";
      if (!slider || !number || !suffix) {
        issues.push(
          label + ": slider, number field, or percent suffix missing",
        );
        continue;
      }

      const view = pane.ownerDocument.defaultView;
      const box = (el) => el.getBoundingClientRect();
      const visible = (el) =>
        box(el).width > 0 &&
        box(el).height > 0 &&
        view.getComputedStyle(el).visibility === "visible";
      if (![slider, number, suffix].every(visible)) {
        issues.push(label + ": slider, number field, or percent suffix hidden");
        continue;
      }

      const parent = disclosure.parentElement;
      const parentStyle = view.getComputedStyle(parent);
      const availableWidth =
        parent.clientWidth -
        pixels(parentStyle.paddingLeft) -
        pixels(parentStyle.paddingRight);
      const rowStyle = view.getComputedStyle(row);
      const rowWidth =
        row.clientWidth -
        pixels(rowStyle.paddingLeft) -
        pixels(rowStyle.paddingRight);
      const margins = [slider, number, suffix].reduce((total, control) => {
        const style = view.getComputedStyle(control);
        return total + pixels(style.marginLeft) + pixels(style.marginRight);
      }, 0);
      const expectedWidth =
        rowWidth -
        box(number).width -
        box(suffix).width -
        margins -
        2 * pixels(rowStyle.columnGap);
      if (
        Math.abs(box(row).width - availableWidth) > 2 ||
        Math.abs(box(slider).width - expectedWidth) > 2 ||
        box(slider).right > box(number).left + 2 ||
        box(number).right > box(suffix).left + 2
      ) {
        issues.push(
          label +
            ": slider is " +
            box(slider).width +
            "px (expected " +
            expectedWidth +
            "px), row is " +
            box(row).width +
            "px (expected " +
            availableWidth +
            "px)",
        );
      }
    } finally {
      disclosure.open = wasOpen;
    }
  }
  return issues;
}

/** Checks visible Storage clear buttons stay compact and pinned to the input end. */
export function auditSettingsClearButtons(pane) {
  const view = pane.ownerDocument.defaultView;
  const issues = [];
  let visibleButtons = 0;
  for (const wrap of pane.querySelectorAll(".rss-input-clear-wrap")) {
    const input = wrap.querySelector("input");
    const button = wrap.querySelector(
      "button.search-input-clear-button.rss-input-clear-button",
    );
    if (!input || !button) continue;
    if (view.getComputedStyle(button).display === "none") continue;

    visibleButtons += 1;
    const inputBox = input.getBoundingClientRect();
    const buttonBox = button.getBoundingClientRect();
    const label =
      wrap
        .closest(".setting-item")
        ?.querySelector(".setting-item-name")
        ?.textContent?.trim() || "Storage input";
    const rtl = view.getComputedStyle(wrap).direction === "rtl";
    const endOffset = rtl
      ? Math.abs(buttonBox.left - inputBox.left)
      : Math.abs(buttonBox.right - inputBox.right);
    if (buttonBox.width > 32 || endOffset > 2) {
      issues.push(
        `${label}: clear button is ${Math.round(buttonBox.width)}px wide with ${Math.round(endOffset)}px end offset (expected at most 32px wide and 2px offset)`,
      );
    }
  }
  if (visibleButtons === 0)
    issues.push("expected a visible Storage clear button");
  return issues;
}

async function runSweep(connection, options) {
  const failures = [];
  const truncationNotes = new Set();
  let checks = 0;

  for (const width of options.widths) {
    // `mobile: true` would lay the page out at the 980px default viewport unless
    // the document carries a viewport meta; only touch emulation is switched on.
    await connection.send("Emulation.setDeviceMetricsOverride", {
      width,
      height: options.mobile ? 844 : 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await connection.send("Emulation.setTouchEmulationEnabled", {
      enabled: options.touch,
      maxTouchPoints: 5,
    });
    await delay(300);

    const measured = await evaluate(
      connection,
      "JSON.stringify({ width: innerWidth, hoverNone: matchMedia('(hover: none)').matches })",
    );
    const viewport = JSON.parse(measured.value);
    if (viewport.width !== width) {
      failures.push(`asked for ${width}px, measured ${viewport.width}px`);
      continue;
    }
    if (options.touch && !viewport.hoverNone) {
      failures.push(
        `${options.mobile ? "--mobile" : "--touch"} asked for a phone but the window still reports hover: hover`,
      );
      continue;
    }

    checks += 1;
    const generalTab = await clickTab(connection, "General");
    if (generalTab.value === "missing") {
      failures.push(`${width}px General: no tab button`);
    } else {
      await delay(350);
      const result = await evaluate(connection, auditExpression());
      const audit = JSON.parse(result.value);
      if (audit.missing) {
        failures.push(`${width}px General: settings pane not rendered`);
      } else {
        for (const issue of audit.issues)
          failures.push(`${width}px General: ${issue}`);
        for (const note of audit.truncations)
          truncationNotes.add(`${width}px General: ${note}`);
      }
    }

    if (!options.mobile) {
      checks += 1;
      const storageTab = await clickTab(connection, "Storage");
      if (storageTab.value === "missing") {
        failures.push(`${width}px Storage: no tab button`);
      } else {
        await delay(350);
        const audit = await evaluate(
          connection,
          `JSON.stringify((${auditSettingsClearButtons.toString()})(document.querySelector('.rss-dashboard-settings-tab-content')))`,
        );
        for (const issue of JSON.parse(audit.value)) {
          failures.push(`${width}px Storage: ${issue}`);
        }
      }
    }
    checks += 1;
    const nativePage = await clickSettingsPage(connection, "Import/Export");
    if (nativePage.value === "missing") {
      failures.push(
        `${width}px Import/Export: native page navigation item missing`,
      );
    } else {
      await delay(350);
      const result = await evaluate(connection, auditExpression(true));
      const audit = JSON.parse(result.value);
      if (audit.missing) {
        failures.push(`${width}px Import/Export: native page not rendered`);
      } else {
        for (const issue of audit.issues)
          failures.push(`${width}px Import/Export: ${issue}`);
        for (const note of audit.truncations)
          truncationNotes.add(`${width}px Import/Export: ${note}`);
      }
    }
    await evaluate(
      connection,
      "document.querySelector('.setting-page-back-button')?.click()",
    );
    await delay(350);
    if (options.tagOpacity) {
      checks += 1;
      const tagsPage = await clickSettingsPage(connection, "Tags");
      if (tagsPage.value === "missing") {
        failures.push(`${width}px Tags: native page navigation item missing`);
      } else {
        await delay(350);
        const opacity = await evaluate(
          connection,
          `JSON.stringify((${auditTagOpacity.toString()})(document.querySelector('.setting-page-content')))`,
        );
        for (const issue of JSON.parse(opacity.value))
          failures.push(`${width}px Tags: ${issue}`);
        await evaluate(
          connection,
          "document.querySelector('.setting-page-back-button')?.click()",
        );
        await delay(350);
      }
    }
  }

  return { failures, truncationNotes, checks };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(USAGE);
    return 0;
  }

  const port = options.port ?? readDevToolsActivePort(options.profile);
  const pages = await pageTargetsOn(HOST, port);

  const connections = options.mobile
    ? await prepareMobileSettings(pages, options)
    : await (async () => {
        const page = settingsWindow(pages, options.expectVault, true);
        const opened = connect(page.webSocketDebuggerUrl);
        await opened.opened;
        return { connection: opened, mobileConnection: null };
      })();
  const { connection, mobileConnection } = connections;

  let sweep;
  try {
    sweep = await runSweep(connection, options);
  } finally {
    if (options.mobile) {
      try {
        await evaluate(
          mobileConnection,
          "(() => { window.app.emulateMobile(false); return 'desktop'; })()",
        );
      } catch {
        // Best effort: the setting also persists in the profile, so the run may
        // leave the app in mobile mode until the next launch.
      }
    }
    connection.close();
    if (mobileConnection && mobileConnection !== connection)
      mobileConnection.close();
  }

  for (const note of sweep.truncationNotes) {
    console.log(`truncated (not a failure): ${note}`);
  }
  if (sweep.failures.length > 0) {
    console.error(`settings layout check failed (${sweep.checks} tab checks):`);
    for (const failure of sweep.failures) console.error(`- ${failure}`);
    return 1;
  }
  console.log(
    `settings layout check passed: ${sweep.checks} tab checks across ` +
      `${options.widths.join(", ")}px${options.mobile ? " (mobile)" : options.touch ? " (touch)" : ""}.`,
  );
  return 0;
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  main()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    });
}
