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
// Desktop pass — opens the plugin's settings list itself:
//   node scripts/check-settings-layout.mjs --profile <dir> --expect-vault <vault>
//
// Phone pass — drives the vault window instead, so no Settings window is needed:
//   node scripts/check-settings-layout.mjs --profile <dir> --expect-vault <vault> --mobile
//
// Exits 0 when every row passes, 1 with a per-page list otherwise. `--touch`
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
// An 11-inch-class tablet in portrait, then in landscape. Its portrait pane is a
// few pixels wider than the 400px at which Obsidian stacks a row (#2414).
const TABLET_WIDTHS = [686, 1143];
const SETTINGS_READY_TIMEOUT_MS = 10_000;

/**
 * Pages that must exist. The sweep audits every page the running app lists, so a
 * new page is covered without an entry here; a removed or renamed one fails.
 */
const REQUIRED_PAGES = [
  "Display",
  "General",
  "Sidebar",
  "Media",
  "Article saving",
  "Highlights",
  "Rules",
  "Tags",
  "Storage",
  "Import/Export",
  "FreshRSS",
  "About",
];

/** Pages left out for a known layout bug, each with its issue number. */
const EXCLUDED_PAGES = new Map();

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
  --tablet               The same on a tablet, in portrait and landscape, and check
                         that no control squeezes its row's name. Implies
                         --mobile and defaults --widths to ${TABLET_WIDTHS.join(",")}.
  --widths <list>        Comma-separated window widths. Default: ${DEFAULT_WIDTHS.join(",")}.
  --port <n>             Debug port, when the profile has no DevToolsActivePort.
  --help                 Print this text.
`;

function parseArgs(argv) {
  const options = {
    touch: false,
    mobile: false,
    tablet: false,
    widths: undefined,
  };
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
    } else if (arg === "--tablet") {
      options.tablet = true;
      options.mobile = true;
      options.touch = true;
    } else if (arg === "--widths") {
      options.widths = String(value ?? "")
        .split(",")
        .map((entry) => Number(entry.trim()))
        .filter((entry) => Number.isFinite(entry) && entry > 0);
      i += 1;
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
    options.widths = options.tablet
      ? TABLET_WIDTHS
      : options.mobile
        ? MOBILE_WIDTHS
        : DEFAULT_WIDTHS;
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

/** The Settings popout, or the vault window when Settings opens inside it. */
function settingsWindow(pages, expectedVault) {
  const name = vaultNameOf(expectedVault);
  const [page] = pages.filter(
    (entry) =>
      typeof entry.title === "string" &&
      entry.title.startsWith("Settings - ") &&
      (!name || entry.title.includes(` - ${name} - Obsidian `)),
  );
  return page ?? vaultWindow(pages, expectedVault);
}

/**
 * Runs inside the page. Returns the failures for the open settings page at one
 * viewport, plus the truncations a human should look at even though the layout
 * still holds.
 */
function auditExpression(name) {
  const importExport = name === "Import/Export";
  return String.raw`(() => {
  const marker = document.querySelector('.rss-dashboard-import-export-native');
  const pane = document.querySelector('.setting-page-content');
  if (!pane || (${importExport} && !pane.contains(marker))) return JSON.stringify({ missing: true });
  const issues = [];
  const truncations = [];
  if (${importExport}) {
    if (pane.querySelectorAll('.checkbox-container').length !== 2)
      issues.push('expected two backup toggles');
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

  // Obsidian's toggle is 40px wide; one that grows with its row reads as a slider.
  for (const toggle of pane.querySelectorAll('.checkbox-container')) {
    const width = Math.round(toggle.getBoundingClientRect().width);
    if (width > 64) issues.push(describe(toggle) + ': toggle is ' + width + 'px wide');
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
    // Tags nests an unfilled group inside core's filled one: the fill counts.
    const groups = '.rss-dashboard-settings-group, .setting-items';
    let group = row.closest(groups);
    let groupColor = null;
    while (group) {
      groupColor = getComputedStyle(group).backgroundColor;
      if (!transparent(groupColor)) break;
      group = group.parentElement?.closest(groups);
    }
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

/** Splits the pages the app lists into those to audit and those it lacks. */
export function planSettingsPages(found, { required, excluded }) {
  return {
    audited: found.filter((name) => !excluded.has(name)),
    missing: required.filter((name) => !found.includes(name)),
  };
}

async function listSettingsPages(connection) {
  const names = await evaluate(
    connection,
    `JSON.stringify([...document.querySelectorAll('.setting-item.mod-navigable .setting-item-name')]
      .map((name) => name.textContent.trim()))`,
  );
  return JSON.parse(names.value);
}

async function clickSettingsPage(connection, name) {
  return evaluate(
    connection,
    `(() => {
      const candidates = [...document.querySelectorAll('.setting-item.mod-navigable')];
      const page = candidates.find((candidate) => candidate.querySelector('.setting-item-name')?.textContent.trim() === ${JSON.stringify(name)});
      if (!page) return 'missing';
      page.click();
      return 'clicked';
    })()`,
  );
}

/**
 * Puts the desktop app on the plugin's settings list, whether Settings was
 * closed or left on a page, and connects to the window that shows it. Retries,
 * because the vault window is still reloading right after a `--mobile` pass.
 */
async function prepareDesktopSettings(options) {
  let lastError;
  const attempt = async () => {
    const pages = await pageTargetsOn(HOST, options.port);
    const vaultPage = vaultWindow(pages, options.expectVault);
    let connection = connect(vaultPage.webSocketDebuggerUrl);
    let found = false;
    try {
      await connection.opened;
      await evaluate(
        connection,
        "window.app.commands.executeCommandById('app:open-settings'); Boolean(window.app.setting.openTabById('rss-dashboard'))",
      );
      await delay(350);
      const page = settingsWindow(
        await pageTargetsOn(HOST, options.port),
        options.expectVault,
      );
      // Settings that open inside the vault window keep its connection.
      if (page.id !== vaultPage.id) {
        connection.close();
        connection = connect(page.webSocketDebuggerUrl);
        await connection.opened;
      }
      await evaluate(
        connection,
        "document.querySelector('.setting-page-back-button')?.click()",
      );
      await delay(350);
      found = (await listSettingsPages(connection)).length > 0;
      return found ? connection : undefined;
    } finally {
      if (!found) connection.close();
    }
  };
  const connection = await pollUntilReady({
    attempt: () =>
      attempt().catch((error) => {
        lastError = error;
        return undefined;
      }),
    budgetMs: SETTINGS_READY_TIMEOUT_MS,
    onTimeout: () =>
      new Error(
        `The plugin's settings pages did not open. ${lastError?.message ?? ""}`,
      ),
  });
  return { connection, mobileConnection: null };
}

/** Waits for one mobile-settings setup condition, keeping setup failures clear. */
export async function waitForMobileSettingsReadiness({
  attempt,
  phase,
  budgetMs = SETTINGS_READY_TIMEOUT_MS,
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
    // Obsidian picks phone or tablet from the window size while it loads.
    if (options.tablet)
      await setWindowSize(connection, TABLET_WIDTHS[0], options);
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
      phase: "plugin settings page list",
      attempt: async () => {
        try {
          const readyExpression =
            "[...document.querySelectorAll('.setting-item.mod-navigable')]" +
            ".some((row) => row.textContent.trim() === 'About')";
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

/**
 * Checks clear buttons stay compact and pinned to the input end. An empty input
 * hides its button, so it is filled for the measurement and restored; setting
 * `value` fires no event, so nothing is saved.
 */
export function auditSettingsClearButtons(pane, requireVisible) {
  const view = pane.ownerDocument.defaultView;
  const issues = [];
  let visibleButtons = 0;
  for (const wrap of pane.querySelectorAll(".rss-input-clear")) {
    const input = wrap.querySelector("input");
    const button = wrap.querySelector(
      "button.search-input-clear-button.rss-input-clear-button",
    );
    if (!input || !button || input.disabled || input.readOnly) continue;

    const wasEmpty = input.value === "";
    try {
      if (wasEmpty) input.value = "1";
      const inputBox = input.getBoundingClientRect();
      const buttonBox = button.getBoundingClientRect();
      if (buttonBox.width === 0) continue;

      visibleButtons += 1;
      const label =
        wrap
          .closest(".setting-item")
          ?.querySelector(".setting-item-name")
          ?.textContent?.trim() || "Input";
      const rtl = view.getComputedStyle(wrap).direction === "rtl";
      const endOffset = rtl
        ? Math.abs(buttonBox.left - inputBox.left)
        : Math.abs(buttonBox.right - inputBox.right);
      if (buttonBox.width > 32 || endOffset > 2) {
        issues.push(
          `${label}: clear button is ${Math.round(buttonBox.width)}px wide with ${Math.round(endOffset)}px end offset (expected at most 32px wide and 2px offset)`,
        );
      }
    } finally {
      if (wasEmpty) input.value = "";
    }
  }
  if (requireVisible && visibleButtons === 0)
    issues.push("expected a visible clear button");
  return issues;
}

/**
 * Lists the rows whose control sits beside the name and leaves it less than
 * 150px, when the name needs more than it has. A tag in the tags editor is one short chip and may be narrow.
 */
export function auditSqueezedNames(pane) {
  const issues = [];
  for (const row of pane.querySelectorAll(".setting-item")) {
    if (row.closest(".rss-dashboard-tags-editor")) continue;
    const info = row.querySelector(":scope > .setting-item-info");
    const control = row.querySelector(":scope > .setting-item-control");
    const nameEl = info?.querySelector(".setting-item-name");
    const name = nameEl?.textContent?.trim();
    if (!name || !control) continue;
    const infoBox = info.getBoundingClientRect();
    const controlBox = control.getBoundingClientRect();
    if (controlBox.width === 0 || controlBox.top >= infoBox.bottom - 2)
      continue;
    if (infoBox.width >= 150) continue;
    const whiteSpace = nameEl.style.whiteSpace;
    nameEl.style.whiteSpace = "nowrap";
    const needed = nameEl.scrollWidth;
    nameEl.style.whiteSpace = whiteSpace;
    if (needed > infoBox.width + 2)
      issues.push(
        `${name}: the name has ${Math.round(infoBox.width)}px beside its control (expected at least 150px)`,
      );
  }
  return issues;
}

/** Lists the tag color buttons whose wrapped text is taller than the button. */
export function auditTagColorLabels(pane) {
  const issues = [];
  for (const label of pane.querySelectorAll(
    ".rss-dashboard-tag-color-palette-control-selected-label",
  )) {
    const height = label.getBoundingClientRect().height;
    const button = label.closest("button").getBoundingClientRect();
    if (height > button.height)
      issues.push(
        `${label.textContent}: the text is ${Math.round(height)}px high in a ${Math.round(button.height)}px button`,
      );
  }
  return issues;
}

/** Sizes the window. A tablet turns, so its two sides trade places. */
function setWindowSize(connection, width, options) {
  // `mobile: true` would lay the page out at the 980px default viewport unless
  // the document carries a viewport meta; only touch emulation is switched on.
  const [portrait, landscape] = TABLET_WIDTHS;
  const tabletHeight = width > portrait ? portrait : landscape;
  return connection.send("Emulation.setDeviceMetricsOverride", {
    width,
    height: options.tablet ? tabletHeight : options.mobile ? 844 : 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
}

async function runSweep(connection, options) {
  const failures = [];
  const truncationNotes = new Set();
  let checks = 0;

  for (const width of options.widths) {
    await setWindowSize(connection, width, options);
    await connection.send("Emulation.setTouchEmulationEnabled", {
      enabled: options.touch,
      maxTouchPoints: 5,
    });
    await delay(300);

    const measured = await evaluate(
      connection,
      "JSON.stringify({ width: innerWidth, hoverNone: matchMedia('(hover: none)').matches, tablet: document.body.classList.contains('is-tablet') })",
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

    if (options.tablet && !viewport.tablet) {
      failures.push("--tablet asked for a tablet but Obsidian reports a phone");
      continue;
    }

    const plan = planSettingsPages(await listSettingsPages(connection), {
      required: REQUIRED_PAGES,
      excluded: EXCLUDED_PAGES,
    });
    for (const name of plan.missing)
      failures.push(`${width}px ${name}: native page navigation item missing`);

    for (const name of plan.audited) {
      checks += 1;
      const page = await clickSettingsPage(connection, name);
      if (page.value === "missing") {
        failures.push(
          `${width}px ${name}: native page navigation item missing`,
        );
        continue;
      }
      await delay(350);
      const result = await evaluate(connection, auditExpression(name));
      const audit = JSON.parse(result.value);
      if (audit.missing) {
        failures.push(`${width}px ${name}: native page not rendered`);
      } else {
        for (const issue of audit.issues)
          failures.push(`${width}px ${name}: ${issue}`);
        for (const note of audit.truncations)
          truncationNotes.add(`${width}px ${name}: ${note}`);

        const controls = await evaluate(
          connection,
          `(() => {
            const pane = document.querySelector('.setting-page-content');
            const issues = (${auditSettingsClearButtons.toString()})(pane, ${name === "Storage"});
            if (${name === "Tags"}) issues.push(...(${auditTagOpacity.toString()})(pane));
            issues.push(...(${auditTagColorLabels.toString()})(pane));
            if (${options.tablet}) issues.push(...(${auditSqueezedNames.toString()})(pane));
            return JSON.stringify(issues);
          })()`,
        );
        for (const issue of JSON.parse(controls.value))
          failures.push(`${width}px ${name}: ${issue}`);
      }
      await evaluate(
        connection,
        "document.querySelector('.setting-page-back-button')?.click()",
      );
      await delay(350);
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

  options.port ??= readDevToolsActivePort(options.profile);
  const connections = options.mobile
    ? await prepareMobileSettings(
        await pageTargetsOn(HOST, options.port),
        options,
      )
    : await prepareDesktopSettings(options);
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

  for (const [name, issue] of EXCLUDED_PAGES)
    console.log(`not audited: ${name} (issue #${issue})`);
  for (const note of sweep.truncationNotes) {
    console.log(`truncated (not a failure): ${note}`);
  }
  if (sweep.failures.length > 0) {
    console.error(
      `settings layout check failed (${sweep.checks} page checks):`,
    );
    for (const failure of sweep.failures) console.error(`- ${failure}`);
    return 1;
  }
  console.log(
    `settings layout check passed: ${sweep.checks} page checks across ` +
      `${options.widths.join(", ")}px${options.tablet ? " (tablet)" : options.mobile ? " (mobile)" : options.touch ? " (touch)" : ""}.`,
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
