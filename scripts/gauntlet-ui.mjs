// Real clicks, keys and file choices for the release gauntlet (#2138). Controls
// are found by the name a user sees (their text or tooltip), the names the wiki
// uses, so a renamed button fails the run. See docs/development/release-gauntlet.md.
import { setTimeout as sleep } from "node:timers/promises";
import {
  applyCanvas,
  CANVASES,
  captureShot,
  clickElement,
  connect,
  evaluate,
  pageTargetsOn,
  parseKeySpec,
  pressKey,
  readDevToolsActivePort,
  readRunningVersion,
} from "./obsidian-cdp.mjs";

const HOST = "127.0.0.1";
const VAULT_PAGE = "app://obsidian.md/index.html";
const TARGET_ATTRIBUTE = "data-gauntlet-target";
const DEFAULT_WAIT_MS = 10_000;
const POLL_MS = 100;
/** Time for a click's own handlers, such as a menu that opens, to finish. */
const AFTER_INPUT_MS = 150;
/** Longer than any opening animation; what still covers a control is a fault. */
const COVERED_WAIT_MS = 3000;
const STILL_MS = 100;

const CLICKABLE = [
  "button",
  "a",
  "summary",
  "select",
  "input",
  "[role]",
  "[aria-label]",
  "[tabindex]",
  ".clickable-icon",
  ".menu-item",
  ".checkbox-container",
  ".vertical-tab-nav-item",
  ".nav-file-title",
  ".nav-folder-title",
  ".suggestion-item",
].join(", ");

/**
 * Marks the visible control named `name` inside `within`. Runs in the page.
 * The last match in the document wins when `last` is set; otherwise more than
 * one match is an error, so a step never clicks the wrong control silently.
 *
 * @param {Document} doc
 * @param {{ name?: string, within?: string, selector: string, last?: boolean, first?: boolean, attribute: string }} options
 */
export function markControl(
  doc,
  { name, within, selector, last, first, attribute },
) {
  const clean = (text) => (text ?? "").replace(/\s+/g, " ").trim();
  const wanted = clean(name);
  const visible = (element) => {
    const rect = element.getBoundingClientRect();
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      doc.defaultView.getComputedStyle(element).visibility !== "hidden"
    );
  };
  for (const marked of doc.querySelectorAll(`[${attribute}]`)) {
    marked.removeAttribute(attribute);
  }
  const scopes = within ? [...doc.querySelectorAll(within)] : [doc.body];
  if (scopes.length === 0) return { error: `Nothing matches ${within}.` };
  // A tooltip can end in its shortcut: "Mark as read (m)".
  const named = (element) => {
    const label = clean(element.getAttribute("aria-label"));
    return (
      label === wanted ||
      label.replace(/ \([^()]+\)$/, "") === wanted ||
      clean(element.textContent) === wanted
    );
  };
  const matches = scopes
    .flatMap((scope) => [...scope.querySelectorAll(selector)])
    .filter((element) => visible(element) && (!wanted || named(element)));
  // A button inside a labelled wrapper with the same name is one control. The
  // wrapper can be wider than its button, so the button takes the click.
  const outer = matches.filter(
    (element) =>
      !matches.some((other) => other !== element && other.contains(element)),
  );
  const unique = [...new Set(outer)].map(
    (element) =>
      matches.find(
        (other) => other.tagName === "BUTTON" && element.contains(other),
      ) ?? element,
  );
  if (unique.length === 0) {
    return { error: `No visible control is named "${wanted}".` };
  }
  if (unique.length > 1 && !last && !first) {
    return {
      error: `${unique.length} visible controls are named "${wanted}".`,
    };
  }
  unique[last ? unique.length - 1 : 0].setAttribute(attribute, "");
  return { ok: true };
}

/**
 * Marks the field that belongs to the label `name`. Runs in the page.
 *
 * @param {Document} doc
 * @param {{ name: string, within?: string, attribute: string }} options
 */
export function markField(doc, { name, within, attribute }) {
  const clean = (text) => (text ?? "").replace(/\s+/g, " ").trim();
  const fields = "input, textarea, select, [contenteditable='true']";
  for (const marked of doc.querySelectorAll(`[${attribute}]`)) {
    marked.removeAttribute(attribute);
  }
  const visible = (element) => element.getBoundingClientRect().width > 0;
  const scope = within ? doc.querySelector(within) : doc.body;
  if (!scope) return { error: `Nothing matches ${within}.` };
  const direct = [...scope.querySelectorAll(fields)].find(
    (field) =>
      visible(field) &&
      (clean(field.getAttribute("aria-label")) === name ||
        clean(field.getAttribute("placeholder")) === name),
  );
  const labels = [
    ...scope.querySelectorAll(".setting-item-name, label, span, div"),
  ].filter((label) => visible(label) && clean(label.textContent) === name);
  let found = direct;
  for (const label of labels) {
    for (
      let node = label;
      !found && node && node !== scope.parentElement;
      node = node.parentElement
    ) {
      const inside = [...node.querySelectorAll(fields)].filter(visible);
      // Several fields can share one parent: take the one after this label.
      found = inside.find(
        (field) =>
          label.contains(field) ||
          label.compareDocumentPosition(field) &
            doc.defaultView.Node.DOCUMENT_POSITION_FOLLOWING,
      );
    }
    if (found) break;
  }
  if (!found) return { error: `No visible field is named "${name}".` };
  // Obsidian hides a toggle's checkbox and draws its container.
  (found.closest(".checkbox-container") ?? found).setAttribute(attribute, "");
  return { ok: true };
}

/**
 * The text of a console error or an uncaught exception that comes from RSS
 * Dashboard, or null. Its script's address and its log messages both name it.
 */
export function pluginError(method, params) {
  let text;
  if (method === "Runtime.exceptionThrown") {
    const details = params.exceptionDetails;
    text = details.exception?.description ?? details.text;
  } else if (
    method === "Runtime.consoleAPICalled" &&
    ["error", "assert"].includes(params.type)
  ) {
    text = params.args
      .map((arg) => arg.description ?? String(arg.value ?? ""))
      .join(" ");
  } else return null;
  const stack = params.stackTrace ?? params.exceptionDetails?.stackTrace;
  const urls = (stack?.callFrames ?? []).map((frame) => frame.url).join(" ");
  return /rss[- ]dashboard/i.test(`${text} ${urls}`)
    ? text.split("\n")[0].slice(0, 300)
    : null;
}

/** One window of the driven Obsidian: the vault window or Settings. */
class Window {
  constructor(connection) {
    this.connection = connection;
    /** The file input of the last picker that opened, set by `attach`. */
    this.fileInput = undefined;
    /** What the last intercepted drag carries. */
    this.dragData = undefined;
    /** Console errors and uncaught exceptions that name the plugin. */
    this.pluginErrors = [];
  }

  onEvent({ method, params }) {
    if (method === "Page.fileChooserOpened")
      this.fileInput = params.backendNodeId;
    else if (method === "Input.dragIntercepted") this.dragData = params.data;
    else {
      const error = pluginError(method, params);
      if (error) this.pluginErrors.push(error);
    }
  }

  /** Runs `expression` in the page and returns its value. */
  async run(expression) {
    return (await evaluate(this.connection, expression))?.value;
  }

  /** Waits until `expression` is truthy and returns its value. */
  async waitFor(what, expression, timeoutMs = DEFAULT_WAIT_MS) {
    const deadline = Date.now() + timeoutMs;
    while (true) {
      const value = await this.run(expression);
      if (value) return value;
      if (Date.now() > deadline) {
        throw new Error(`Waited ${timeoutMs / 1000} s for ${what}.`);
      }
      await sleep(POLL_MS);
    }
  }

  async mark(finder, options, timeoutMs = DEFAULT_WAIT_MS) {
    const expression = `(${finder.toString()})(document, ${JSON.stringify({ ...options, attribute: TARGET_ATTRIBUTE })})`;
    const deadline = Date.now() + timeoutMs;
    while (true) {
      const result = await this.run(expression);
      if (result?.ok) return;
      if (Date.now() > deadline) throw new Error(result?.error ?? "No result.");
      await sleep(POLL_MS);
    }
  }

  /** Waits until an element stops moving, such as on a page that slides in. */
  async settled(selector) {
    const place = () =>
      this.run(
        `(() => { const rect = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect(); return rect && [rect.left, rect.top, rect.width].join(); })()`,
      );
    const deadline = Date.now() + COVERED_WAIT_MS;
    let before = await place();
    while (Date.now() < deadline) {
      await sleep(STILL_MS);
      const now = await place();
      if (now === before) return;
      before = now;
    }
  }

  async press(selector, button, name = selector) {
    await this.settled(selector);
    const deadline = Date.now() + COVERED_WAIT_MS;
    while (true) {
      try {
        await clickElement(this.connection, selector, button);
        break;
      } catch (error) {
        if (!/is covered at its center/.test(error.message)) throw error;
        if (Date.now() > deadline) {
          throw new Error(`Something covers "${name}", so a click misses it.`);
        }
        await sleep(POLL_MS);
      }
    }
    await sleep(AFTER_INPUT_MS);
  }

  /** Clicks the control that a user would call `name`. */
  async click(
    name,
    {
      within,
      selector = CLICKABLE,
      last = false,
      first = false,
      button = "left",
    } = {},
  ) {
    await this.mark(markControl, { name, within, selector, last, first });
    await this.press(`[${TARGET_ATTRIBUTE}]`, button, name);
  }

  /** Clicks the first element that matches a CSS selector. */
  async clickSelector(selector, button = "left") {
    await this.waitFor(
      selector,
      `Boolean(document.querySelector(${JSON.stringify(selector)}))`,
    );
    await this.press(selector, button);
  }

  /** Clicks the field labelled `name`, such as a toggle or a text box. */
  async clickField(name, { within } = {}) {
    await this.mark(markField, { name, within });
    await this.press(`[${TARGET_ATTRIBUTE}]`, "left", name);
  }

  /** Replaces the text of the field labelled `name`. */
  async fill(name, text, { within } = {}) {
    await this.clickField(name, { within });
    await this.run("document.activeElement.select?.()");
    await this.type(text);
  }

  /**
   * Chooses `option` in the drop-down labelled `name` with the arrow keys: its
   * open list is drawn by the system, where the debugger cannot click.
   */
  async choose(name, option, { within } = {}) {
    await this.mark(markField, { name, within });
    const count = await this.run(
      `(() => { const field = document.querySelector("[${TARGET_ATTRIBUTE}]"); field.focus(); return field.options?.length ?? 0; })()`,
    );
    const chosen = () =>
      this.run(
        "document.activeElement.selectedOptions?.[0]?.textContent.trim()",
      );
    await this.key("Home");
    for (let i = 0; i < count; i += 1) {
      if ((await chosen()) === option) return;
      await this.key("ArrowDown");
    }
    if ((await chosen()) !== option) {
      throw new Error(`"${name}" has no option named "${option}".`);
    }
  }

  /** Types text one key at a time, as shortcuts see it. */
  async typeKeys(text) {
    for (const letter of text) {
      await pressKey(
        this.connection,
        parseKeySpec(letter === " " ? "Space" : letter),
      );
    }
    await sleep(AFTER_INPUT_MS);
  }

  /** The visible center of the first element that matches a CSS selector. */
  async center(selector) {
    return this.waitFor(
      selector,
      `(() => { const element = document.querySelector(${JSON.stringify(selector)}); if (!element) return null; element.scrollIntoViewIfNeeded(); const rect = element.getBoundingClientRect(); return rect.width > 0 ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : null; })()`,
    );
  }

  async mouse(type, point, extra = {}) {
    await this.connection.send("Input.dispatchMouseEvent", {
      type,
      ...point,
      ...extra,
    });
  }

  async doubleClick(selector) {
    const point = await this.center(selector);
    await this.mouse("mouseMoved", point);
    for (const clickCount of [1, 2]) {
      const button = { button: "left", clickCount };
      await this.mouse("mousePressed", point, { ...button, buttons: 1 });
      await this.mouse("mouseReleased", point, { ...button, buttons: 0 });
    }
    await sleep(AFTER_INPUT_MS);
  }

  /** Turns the mouse wheel over an element. */
  async wheel(selector, deltaY) {
    const point = await this.center(selector);
    await this.mouse("mouseWheel", point, { deltaX: 0, deltaY });
    await sleep(AFTER_INPUT_MS);
  }

  /**
   * Drags one element onto another. The browser hands the drag to the debugger,
   * so the system's own drag, which would wait for a real mouse, never starts.
   */
  async drag(from, to) {
    this.dragData = undefined;
    await this.connection.send("Input.setInterceptDrags", { enabled: true });
    try {
      const start = await this.center(from);
      const end = await this.center(to);
      const held = { button: "left", buttons: 1, clickCount: 1 };
      await this.mouse("mouseMoved", start);
      await this.mouse("mousePressed", start, held);
      for (const share of [0.2, 0.6, 1]) {
        await this.mouse(
          "mouseMoved",
          {
            x: start.x + (end.x - start.x) * share,
            y: start.y + (end.y - start.y) * share,
          },
          held,
        );
      }
      await sleep(AFTER_INPUT_MS);
      if (!this.dragData) throw new Error("The drag did not start.");
      for (const type of ["dragEnter", "dragOver", "drop"]) {
        await this.connection.send("Input.dispatchDragEvent", {
          type,
          ...end,
          data: this.dragData,
        });
        await sleep(AFTER_INPUT_MS);
      }
      await this.mouse("mouseReleased", end, { button: "left" });
    } finally {
      await this.connection.send("Input.setInterceptDrags", { enabled: false });
    }
  }

  /** Types text into the focused field. */
  async type(text) {
    await this.connection.send("Input.insertText", { text });
    await sleep(AFTER_INPUT_MS);
  }

  /** Presses a key, such as `Enter` or `Shift+s`. */
  async key(spec) {
    await pressKey(this.connection, parseKeySpec(spec));
    await sleep(AFTER_INPUT_MS);
  }

  /** Runs `open`, which opens a file picker, and gives it `file`. */
  async chooseFile(open, file) {
    this.fileInput = undefined;
    await this.connection.send("Page.enable");
    await this.connection.send("Page.setInterceptFileChooserDialog", {
      enabled: true,
    });
    try {
      await open();
      const deadline = Date.now() + DEFAULT_WAIT_MS;
      while (this.fileInput === undefined) {
        if (Date.now() > deadline) throw new Error("No file picker opened.");
        await sleep(POLL_MS);
      }
      // By node id: the plugin's inputs are not always in the document.
      await this.connection.send("DOM.setFileInputFiles", {
        backendNodeId: this.fileInput,
        files: [file],
      });
      await sleep(AFTER_INPUT_MS);
    } finally {
      await this.connection.send("Page.setInterceptFileChooserDialog", {
        enabled: false,
      });
    }
  }

  /** Gives the window the desktop size that shows the dashboard's sidebar. */
  async useDesktopSize() {
    await applyCanvas(this.connection, CANVASES.desktop);
  }

  /** The running Obsidian version. */
  async version() {
    return (await readRunningVersion(this.connection)).version ?? null;
  }

  /** Saves files that the page exports to `folder`, without a dialog. */
  async saveDownloadsTo(folder) {
    await this.connection.send("Browser.setDownloadBehavior", {
      behavior: "allow",
      downloadPath: folder,
    });
  }

  async shot(file) {
    await captureShot(this.connection, file);
  }

  close() {
    this.connection.close();
  }
}

async function attach(target) {
  let page;
  const connection = connect(target.webSocketDebuggerUrl, {
    onEvent: (message) => page.onEvent(message),
  });
  page = new Window(connection);
  await connection.opened;
  await connection.send("Runtime.enable");
  return page;
}

/** The open pages, or none while Obsidian still starts. */
async function openPages(profile) {
  try {
    return await pageTargetsOn(HOST, readDevToolsActivePort(profile));
  } catch {
    return [];
  }
}

async function findTarget(profile, matches, what) {
  const deadline = Date.now() + DEFAULT_WAIT_MS;
  while (true) {
    const target = (await openPages(profile)).find(matches);
    if (target) return target;
    if (Date.now() > deadline) throw new Error(`${what} did not open.`);
    await sleep(POLL_MS);
  }
}

/** The vault window of the Obsidian on `profile`. */
export async function attachVault(profile) {
  return attach(
    await findTarget(
      profile,
      (target) => target.url.startsWith(VAULT_PAGE),
      "The vault window",
    ),
  );
}

const isSettings = (target) => target.title.startsWith("Settings - ");

export async function settingsIsOpen(profile) {
  const pages = await pageTargetsOn(HOST, readDevToolsActivePort(profile));
  return pages.some(isSettings);
}

/** The Settings window, which Obsidian opens as a page of its own. */
export async function attachSettings(profile) {
  return attach(await findTarget(profile, isSettings, "Settings"));
}
