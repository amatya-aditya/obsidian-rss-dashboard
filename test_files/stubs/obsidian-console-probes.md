# Obsidian console probes

These probes observe real Obsidian behavior for the stub contract
(`obsidian.contract.test.ts`, ADR 0014). Run them in a throwaway vault, never
a vault with real data, and record the Obsidian version (**Settings → About**)
with each result.

The records below were re-observed on **Obsidian 1.14.4 desktop (Windows)**,
the current stable, on **2026-10-11**, and re-confirmed on a matched install
(installer 1.14.4, Electron 43.7.7) on **2026-10-13**; every record reproduced
unchanged unless it says otherwise. The reference was 1.13.7 before that. The
stub's reference pin is 1.14.4. To reproduce it, run the `Obsidian-1.14.4.exe`
installer from
[`obsidian-releases`](https://github.com/obsidianmd/obsidian-releases/releases/tag/v1.14.4),
kept outside the repo: it bundles the 1.14.4 renderer, so the installer and the
app both read 1.14.4 with no update step. Obsidian's renderer can update itself
ahead of the installer, so an older install can run a newer app — the first
probe session had installer 1.13.7 with the app self-updated to 1.14.4.

A **mobile (Android)** device run on **2026-10-13** recorded the device-required
items below beside the desktop records; each mobile record names the emulator and
the running app version as `Mobile (Android <version>, <device>)`. That run also
answered [#429](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/429)'s
ENOENT question — see
[the adapter.remove check on Android](#429-the-enoent-check-holds-on-android).

## Re-running these probes (drift check)

The drift check has two halves. The **app-free** half is
`npm run check:stub-drift`
([#1063](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1063)):
it downloads the public `obsidian-<version>.asar.gz` release asset, indexes the
error-message literals and CSS class names the stub pins, and fails when the
certified baseline (`obsidian-baseline.json`) loses one. It needs no Obsidian
install, and a weekly canary will run it and file one `obsidian-update` issue.
The contract test (`obsidian.contract.test.ts`) is also app-free: it fails when
the stub stops matching the recorded expectations.

To confirm the check still detects drift, run it against a release older than
the pin: one that still contains every certified fact exits 0, while one that
predates a fact exits non-zero and names it (the recorded probe was `0.11.1`,
which lacked four of them at the time).

The **device-required** half is this step: it re-runs the whole probe library
and diffs each driver's output against the records below, observing real
Obsidian desktop, which CI has no way to run. The app-free half only proves the
pinned strings still exist in a release; it cannot confirm the behavior the
stub imitates — that is what these probes are for. Why re-observing stays local
is recorded in the
[ADR 0014 amendment](../../docs/adr/0014-obsidian-test-stub-fidelity.md#amendment-2026-10-12).

One command runs every committed driver under `test_files/stubs/probes/`, the
version guard first, each over the merged CDP harness
(`scripts/obsidian-cdp.mjs`):

```sh
npm run stub:probes                  # every driver, version-and-platform first
npm run stub:probes -- --port 9333   # extra options reach obsidian-cdp.mjs
```

It prints a `### <file>` delimiter before each driver's output and exits
non-zero if any driver fails, after running the rest. The probe output is not
committed.

**Setup — a disposable profile and a throwaway vault, never the fixture or a
real vault:**

1. Close Obsidian, then create a worktree-specific disposable profile and
   launch through the fixture preflight, as in
   [Driving the vault over CDP](../../docs/development/fixture-vault.md#driving-the-vault-over-cdp):

   ```powershell
   $worktree = Split-Path -Leaf (git rev-parse --show-toplevel)
   $profile = Join-Path $env:TEMP "rss-dashboard-$worktree-cdp-profile"
   $vault = (Resolve-Path "<absolute scratch vault path>").Path
   npm run fixture:doctor -- --profile $profile --launch
   ```

   The report records a profile/installer fallback or older loaded version and
   lets the probes proceed, subject to the plugin's `minAppVersion` floor.

2. Open the scratch vault through the profile-pinned CDP connection. Set
   the path in the child process environment first:

   ```powershell
   $env:RSS_PROBE_VAULT = $vault
   @'
   const opened = window.electron.ipcRenderer.sendSync("vault-open", process.env.RSS_PROBE_VAULT, false);
   if (opened !== true) throw new Error(`vault-open failed: ${String(opened)}`);
   opened;
   '@ | node scripts/obsidian-cdp.mjs --profile $profile eval -
   ```

   Trust the scratch vault if Obsidian prompts. Pass both
   `--profile $profile --expect-vault $vault` to every later CDP command,
   including `npm run stub:probes -- --profile $profile --expect-vault $vault`.

### Mobile (Android) setup over adb

Android Obsidian ships with webview debugging enabled, so a device is driven
through the same harness over an `adb forward` of the renderer's devtools
socket, with **no code change**. Use a throwaway vault on the device; never the
fixture or a real vault. The repo's precedent AVD is `Pixel_10a_-37api` (see
`docs/development/design-spec.md`); boot it and forward the port:

```powershell
$adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
& "$env:LOCALAPPDATA\Android\Sdk\emulator\emulator.exe" -avd Pixel_10a_-37api
& $adb wait-for-device
& $adb shell getprop sys.boot_completed      # poll until 1

& $adb shell pm list packages | Select-String obsidian
# adb install <obsidian-<version>.apk>       # only when md.obsidian is absent;
                                             # the APK is a public asset on
                                             # obsidianmd/obsidian-releases and
                                             # is never committed

# Keep the renderer in the foreground: a sleeping screen pauses webview timers
# and every probe call times out. Simulate power and keep the screen on.
& $adb shell dumpsys battery set ac 1
& $adb shell settings put global stay_on_while_plugged_in 7

# Reach the renderer over the devtools socket.
& $adb shell pidof md.obsidian
& $adb shell cat /proc/net/unix | Select-String webview_devtools_remote
& $adb forward tcp:9333 localabstract:webview_devtools_remote_<pid>

# The mobile version guard records the running version and the Platform flags.
# The desktop version-and-platform.repl stops at its `@target Settings` step,
# which a device has no separate target for.
node scripts/obsidian-cdp.mjs repl test_files/stubs/probes/mobile-version-and-platform.repl --host localhost --port 9333
node scripts/obsidian-cdp.mjs repl test_files/stubs/probes/adapter.repl --host localhost --port 9333
# ...then vault-index.repl, normalize-path.repl, and dom-helpers.repl the same way.
```

A device vault is a plain folder under shared storage; Obsidian opens the one
named by the webview localStorage key `mobile-selected-vault`. Point a **new**
folder at it and reload — again, never the fixture or a real vault:

```js
localStorage.setItem(
  "mobile-selected-vault",
  "/storage/emulated/0/Documents/rss-431-scratch",
);
localStorage.setItem(
  "mobile-external-vaults",
  JSON.stringify(["/storage/emulated/0/Documents/rss-431-scratch"]),
);
app.commands.executeCommandById("app:reload");
```

Two device quirks. The mobile target URL is `http://localhost/`, not
`app://obsidian.md/index.html`, so `selectTarget` picks it only when it is the
sole page (pass `--target` if a session has more). And `--expect-vault` /
`--profile` cannot guard a mobile session: they rely on
`app.vault.adapter.getBasePath()`, which does not exist on mobile (see
[TFile names and adapter paths](#tfile-names-and-adapter-paths)). On desktop,
`mobile-version-and-platform.repl` is a no-op that prints
`{"skipped":"desktop"}`.

Run `version-and-platform.repl` first (the command does): it records the
running app version from Settings → About, the exported API version, and the
`Platform` flags. Record that version with the result — the installer and the
running renderer can differ.

The console exposes only `Notice`, `moment`, `requestUrl`, the DOM helpers, and
`app` as globals; the API classes (`Setting`, `Menu`, `MarkdownRenderer`,
`Scope`, `setIcon`, `requireApiVersion`, ...) are not. Each driver that needs
them starts by writing a tiny local plugin (`.obsidian/plugins/obsidian-probe`)
that stashes `require("obsidian")` on `window.__obsidianApi`, enabling it with
`app.plugins.setEnable(true)`. That is throwaway-vault-only setup, and it is
idempotent. `Notice`, `moment`, `requestUrl`, and the DOM helpers are reachable
without it.

**Diffing:** compare each driver's output with the matching record below. A
change is a **new ADR 0014 finding**, not a test to fix silently — record the
behavior with the running version and treat it as the stub's new target, or as a
production bug the old stub was hiding. To re-run one file by hand:

```sh
node scripts/obsidian-cdp.mjs repl test_files/stubs/probes/version-and-platform.repl
node scripts/obsidian-cdp.mjs repl test_files/stubs/probes/request-url.repl
# ...and the rest of the files listed below.
```

**Triggers for a re-run:** a reference-pin bump, a `minAppVersion` change, an
`obsidian` package bump, an `obsidian-test-mocks` pinned-baseline bump, or
opportunistically after an Obsidian stable release. A **mobile** run adds the
same triggers for the Android app, plus a new device or API level.

Reinstall the pinned reference before a re-run whenever the machine's renderer
has drifted past it: run the pinned version's installer from the official
[`obsidian-releases`](https://github.com/obsidianmd/obsidian-releases/releases/tag/v1.14.4)
page (`Obsidian-1.14.4.exe`), kept outside the repo. It bundles the 1.14.4
renderer, so the installer and the app both land on the pin with no update step.

The harness quirk to remember: in `repl`/`eval` mode a **promise result must be
awaited at the top level** (`await somePromise` as the last expression), not
returned from an async IIFE — the harness prints `{}` for the IIFE's promise.

## How to run by hand

- Open DevTools with Ctrl+Shift+I (Cmd+Option+I on macOS) and use the
  **Console** tab.
- `require("obsidian")` doesn't work in the console ("Cannot find module
  'obsidian'"). `requestUrl` is available as the global `window.requestUrl`.
  `app`, `activeDocument`, `createDiv`, `Notice`, and `moment` are globals too.
- Use a bare top-level `await`; an async IIFE prints `Promise {<pending>}`.
- `copy()` only works at the top level of a console command, not inside an
  async function. Store results on `window` and call `copy(window.__probe)`
  afterwards.

## requestUrl throws on status 400 and above

**Probe:** `test_files/stubs/probes/request-url.repl`.
**Observed on 1.14.4 (Windows):** unchanged from 1.13.7. Every status at or
above 400 rejects with an `Error` message `Request failed, status <n>` whose own
keys are exactly `["status", "headers"]`; with `throw: false` the response is
returned (`{ status: 403, text: "" }`).

```js
for (const s of [403, 404, 500]) {
  try {
    const r = await requestUrl({ url: `https://httpbin.org/status/${s}` });
    console.log(s, "returned", r.status);
  } catch (e) {
    console.log(s, "threw", e.message, "status=", e.status, Object.keys(e));
  }
}
const r = await requestUrl({
  url: "https://httpbin.org/status/403",
  throw: false,
});
console.log("throw:false returned", r.status);
```

## Document.createDiv appends to the document

**Probe:** `test_files/stubs/probes/dom-helpers.repl`.
**Observed on 1.14.4 (Windows):** unchanged. `activeDocument.createDiv()` throws
`HierarchyRequestError` ("Only one element on document allowed"), because the
document already has its `<html>` element. The global `createDiv()` returns a
detached element instead; use it, or `el.win.createDiv()`, for a temporary
container (#409).

```js
try {
  const d = activeDocument.createDiv();
  console.log("ok, parent:", d.parentNode);
  d.remove();
} catch (e) {
  console.log("threw", e.name, e.message);
}
```

## Hidden paths aren't indexed

**Probe:** `test_files/stubs/probes/vault-index.repl`.
**Observed on 1.14.4 (Windows):** unchanged. `getAbstractFileByPath` returns
`null` for anything under a dot folder (including `configDir`), even when it's
on disk.

```js
for (const p of [
  `${app.vault.configDir}/plugins`,
  `${app.vault.configDir}/community-plugins.json`,
]) {
  console.log(
    p,
    "indexed:",
    app.vault.getAbstractFileByPath(p),
    "on disk:",
    await app.vault.adapter.exists(p),
  );
}
```

Observed: both paths are indexed `null` and on disk `true`.

**Mobile (Android 1.14.4 (389), Pixel_10a\_-37api emulator):** the same — both
paths are indexed `null` and on disk `true`.

## create and createFolder on existing paths

**Probe:** `test_files/stubs/probes/vault-index.repl`.
**Observed on 1.14.4 (Windows):** unchanged. `createFolder` throws `Folder
already exists.` for an existing path and for a case variant of it. `create`
throws `File already exists.` the same way. `getAbstractFileByPath` is
case-sensitive, so the case variant returns `null` while `adapter.exists`
returns `true`. `create` with a missing parent folder throws `ENOENT` with the
absolute path.

**Mobile (Android 1.14.4 (389), Pixel_10a\_-37api emulator):** matches desktop
except for the missing-parent error, which on Android is a plain `Error` whose
message is `Parent folder doesn't exist` and whose `code` is present but
`undefined` (see [Adapter file system model](#adapter-file-system-model)).
`Folder already exists.`, `File already exists.`, and the case-sensitive lookup
(`null` while `adapter.exists` is `true`) are unchanged.

```js
await app.vault.createFolder("probe-folder");
for (const p of ["probe-folder", "PROBE-Folder"]) {
  try {
    await app.vault.createFolder(p);
    console.log(p, "created");
  } catch (e) {
    console.log(p, "threw", e.message);
  }
}
console.log(
  "case-variant lookup:",
  app.vault.getAbstractFileByPath("PROBE-Folder"),
);
console.log(
  "case-variant exists:",
  await app.vault.adapter.exists("PROBE-Folder"),
);
try {
  await app.vault.create("probe-missing/x.md", "");
} catch (e) {
  console.log("missing parent threw", e.message);
}
// Clean up: delete probe-folder from the file explorer.
```

## Adapter file system model

**Probe:** `test_files/stubs/probes/adapter.repl`.
**Observed on 1.14.4 (Windows):** `adapter.write` under a missing parent folder
throws an `Error` with `code: "ENOENT"` and the message `ENOENT: no such file
or directory, open '<absolute path>'`. `adapter.mkdir` creates nested folders
and resolves `undefined`; it also **resolves on an existing folder** (no
throw). `exists` and `list` then report mkdir-made folders, and the folder
**joins the vault index** — `getAbstractFileByPath("probe-adapter/m1/m2")`
returns it — not only `vault.createFolder` folders. After `adapter.write`,
`exists` is true and `getAbstractFileByPath` returns the file. `list` returns
the full vault paths of the direct children (`{ folders: ["probe-adapter/m1"],
files: [] }` for the nested mkdir above).

**Mobile (Android 1.14.4 (389), Pixel_10a\_-37api emulator):**
`adapter.mkdir` (nested and on an existing folder), `exists`, `list`, and the
vault index all match desktop. Only `adapter.write` under a missing parent
diverges: Android rejects with an `Error` (own keys `["stack", "message",
"code", "data"]`, message `Parent folder doesn't exist`) whose `code` is
present but **`undefined`**, where desktop rejects with `code: "ENOENT"`.
`vault.create` with a missing parent throws the same `undefined`-`code` shape.

```js
const A = app.vault.adapter;
const root = "probe-adapter";
if (await A.exists(root)) await A.rmdir(root, true);
await A.mkdir(root);
try {
  await A.write(`${root}/nope/x.md`, "x");
  console.log("missing parent: wrote");
} catch (e) {
  console.log("missing parent threw", e.code, e.message);
}
console.log("mkdir resolved", await A.mkdir(`${root}/m1/m2`));
console.log("mkdir on existing", await A.mkdir(`${root}/m1`));
console.log("exists after mkdir", await A.exists(`${root}/m1/m2`));
console.log("list after mkdir", await A.list(root));
console.log(
  "mkdir folder indexed",
  app.vault.getAbstractFileByPath(`${root}/m1/m2`)?.path ?? null,
);
await A.write(`${root}/w.md`, "w");
console.log(
  "after write: exists",
  await A.exists(`${root}/w.md`),
  "indexed",
  !!app.vault.getAbstractFileByPath(`${root}/w.md`),
);
// Clean up: await A.rmdir(root, true);
```

## Modal lifecycle and DOM

**Probe:** `test_files/stubs/probes/modal.repl`.
**Observed on 1.14.4 (Windows):** unchanged. `onOpen` runs with
`containerEl.isConnected` true. `close()` detaches `containerEl` first and then
runs `onClose` synchronously, so `isConnected` is false inside `onClose`.
`scope` exists, `headerEl` has class `modal-header` and holds `titleEl`.
`modalEl`'s children are, in order, `modal-header-button mod-raised
clickable-icon` (the close button), `modal-header`, and `modal-content`; there
is no `.modal-close-button`. `containerEl`'s class is `modal-container mod-dim`.
Clicking the header button closes the modal.

```js
const findCtor = (o, needs) => {
  let p = Object.getPrototypeOf(o);
  while (p && p !== Object.prototype) {
    const own = Object.getOwnPropertyNames(p);
    if (needs.every((n) => own.includes(n))) return p.constructor;
    p = Object.getPrototypeOf(p);
  }
  return null;
};
const Modal = findCtor(app.setting, ["open", "close", "onOpen", "onClose"]);
const log = [];
const m = new Modal(app);
m.onOpen = () => log.push("onOpen connected=" + m.containerEl.isConnected);
m.onClose = () => log.push("onClose connected=" + m.containerEl.isConnected);
m.setTitle("T");
m.open();
await new Promise((r) => setTimeout(r, 100));
console.log({
  scope: !!m.scope,
  containerElClass: m.containerEl.className,
  headerElClass: m.headerEl?.className,
  titleElParent: m.titleEl?.parentElement?.className,
  modalElChildren: [...m.modalEl.children].map((e) => e.className),
  hasModalCloseButton: !!m.modalEl.querySelector(".modal-close-button"),
});
m.close();
log.push("after close() sync, connected=" + m.containerEl.isConnected);
console.log(log);
```

The driver reaches `Modal` as `api.Modal` from the bootstrapped module; the
console route above (its base class on `app.setting`) gives the same class.

## Minimum version: the 1.8.7 close button

**Probe:** `test_files/stubs/probes/modal.repl`, with
`version-and-platform.repl` for the version guard.
**Observed on Obsidian 1.8.7 desktop (Windows) on 2026-10-13:** Settings →
About read **Current version: v1.8.7** and the exported `apiVersion` was
`"1.8.7"`. A `Modal`'s `modalEl` children are, in order, `modal-close-button`,
`modal-header`, and `modal-content`: the close button is `.modal-close-button`,
and `.modal-header-button` does not exist (0 occurrences in the 1.8.7
`obsidian.asar`, against 11 for `.modal-close-button`). Clicking
`.modal-close-button` closes the modal. The `onOpen`/`close` lifecycle matches
1.14.4: `onOpen` runs with `containerEl` connected, and `close()` detaches
`containerEl` before `onClose`. This is why `NATIVE_CLOSE_BUTTON_SELECTOR` in
`src/utils/modal-close-button.ts` keeps both names and `modals.css` pairs them
(#431).

The `version-and-platform.repl` `@target Settings` step assumes Settings opens
in its own window, which is true on 1.14.4; on 1.8.7 Settings opens inside the
main window, so read the About text from that same target instead.

## DOM helpers on elements

**Probe:** `test_files/stubs/probes/dom-helpers.repl`.
**Observed on 1.14.4 (Windows):** unchanged from 1.13.7, plus the `parent`
option below.

- A `cls` array is joined with spaces (`"a b"`).
- An `attr` value of `null` leaves the attribute out; `false`, `true` and `0`
  become `"false"`, `"true"` and `"0"`. `setAttr(k, null)` removes `k`.
- A `DocumentFragment` given to `setText` or as the `text` option inserts the
  fragment's nodes.
- `createEl(tag, opts, cb)` calls `cb` with the new element, and
  `prepend: true` inserts it as the first child.
- `toggleClass(c)` without a second argument removes `c`, whether or not it
  was there. It doesn't toggle.
- Elements have `detach`, `instanceOf`, `doc` (`=== document`), `win`
  (`=== window`), `show`, `hide`, `toggle`, `isShown`, `find`, `findAll`,
  `setCssProps` and `setCssStyles`. `hide()` sets `style.display` to `"none"`
  and `show()` sets it to `""`. `setCssProps` sets custom properties too.
- `createEl` applies `type` to input and button only, `value` to input and
  option only (not select, textarea, button or div), and `placeholder` to
  input only (a textarea gets neither the property nor the attribute; use
  `attr: { placeholder }`). `title` applies to any element, `href` to a link.
- **`parent` (new):** the global Window helpers (`createEl`, `createDiv`,
  `createSpan`) append the new element to a `parent` option (`createEl("span",
{ parent: host })` puts it in `host`, and `{ parent: fragment }` appends to
  the fragment). A Node receiver ignores `parent`:
  `receiver.createEl("span", { parent: other })` appends to `receiver`, not
  `other`. `test_files/unit/test-dom-polyfills.ts` models this.

**Mobile (Android 1.14.4 (389), Pixel_10a\_-37api emulator):** every recorded
value matches desktop, including `activeDocument.createDiv()` throwing
`HierarchyRequestError` ("Only one element on document allowed") and the global
`createDiv()` returning a detached element (`parentNode` null).

```js
const r = {};
r.clsArray = createEl("div", { cls: ["a", "b"] }).className;
const e1 = createEl("div", { attr: { x: null, z: false, w: true, n: 0 } });
r.attr = {
  hasX: e1.hasAttribute("x"),
  z: e1.getAttribute("z"),
  w: e1.getAttribute("w"),
  n: e1.getAttribute("n"),
};
const e2 = createDiv();
e2.setAttr("k", "v");
e2.setAttr("k", null);
r.setAttrNull = e2.hasAttribute("k");
const e3 = createDiv();
e3.setText(createFragment((f) => f.createSpan({ text: "S" })));
r.setTextFragment = e3.innerHTML;
r.textFragment = createDiv({
  text: createFragment((f) => f.appendText("T")),
}).innerHTML;
const host = createDiv();
let cbArg = null;
const e5 = host.createEl("span", { text: "x" }, (el) => {
  cbArg = el;
});
r.callbackArg = cbArg === e5;
host.createDiv({ cls: "first" });
host.createDiv({ cls: "pre", prepend: true });
r.prepend = [...host.children].map((c) => c.className);
const had = createDiv({ cls: "c" });
had.toggleClass("c");
const lacked = createDiv();
lacked.toggleClass("c");
r.toggleNoForce = [had.className, lacked.className];
r.helpers = Object.fromEntries(
  [
    "detach",
    "instanceOf",
    "show",
    "hide",
    "find",
    "findAll",
    "setCssProps",
    "setCssStyles",
  ].map((n) => [n, typeof host[n]]),
);
r.docWin = [host.doc === document, host.win === window];
r.find = host.find(".first")?.className ?? null;
const e8 = createDiv();
e8.hide();
r.hide = e8.style.display;
e8.show();
r.show = e8.style.display;
const e9 = createDiv();
e9.setCssProps({ "--x": "1", color: "red" });
r.setCssProps = e9.getAttribute("style");
r.byTag = {
  divType: createEl("div", { type: "text" }).getAttribute("type"),
  inputType: createEl("input", { type: "checkbox" }).type,
  buttonType: createEl("button", { type: "submit" }).type,
  inputValue: createEl("input", { value: "v" }).value,
  optionValue: createEl("option", { value: "o" }).value,
  selectValue: createEl("select", { value: "s" }).getAttribute("value"),
  inputPlaceholder: createEl("input", { placeholder: "p" }).placeholder,
  textareaPlaceholder: createEl("textarea", { placeholder: "p" }).placeholder,
  divTitle: createEl("div", { title: "t" }).title,
  aHref: createEl("a", { href: "https://example.com/" }).getAttribute("href"),
};
const pHost = createDiv();
const pChild = createEl("span", { text: "x", parent: pHost });
r.parentOption = { appended: pChild.parentElement === pHost };
const frag = createFragment();
const pChild2 = createEl("span", { text: "y", parent: frag });
r.parentFragment = { appendedToFragment: pChild2.parentNode === frag };
console.log(JSON.stringify(r, null, 1));
```

## normalizePath

**Probe:** `test_files/stubs/probes/normalize-path.repl`.
**Observed on 1.14.4 (Windows):** the 1.13.7 source-audit rules still hold,
confirmed indirectly through `vault.create` and `fileManager.renameFile`:
`/` and `\` are both separators, runs of them collapse to one `/`, leading and
trailing separators are trimmed, non-breaking spaces (U+00A0, U+202F) become
spaces, and the result is NFC-normalized. `normalizePath` itself isn't a
console global, so every result here comes through an API that applies it.

```js
await app.vault.createFolder("probe-np");
const cases = [
  ["probe-np//double.md", "probe-np/double.md"],
  ["/probe-np/lead.md", "probe-np/lead.md"],
  ["probe-np/trail.md/", "probe-np/trail.md"],
  ["probe-np\\back.md", "probe-np/back.md"],
  ["probe-np/nb\u00a0sp.md", "probe-np/nb sp.md"],
  ["probe-np/nnb\u202fsp.md", "probe-np/nnb sp.md"],
  ["probe-np/cafe\u0301.md", "probe-np/caf\u00e9.md"],
];
for (const [input, expected] of cases) {
  try {
    const f = await app.vault.create(input, "x");
    console.log(
      JSON.stringify(input),
      "created",
      JSON.stringify(f.path),
      f.path === expected ? "(normalized)" : "(not normalized)",
    );
  } catch (e) {
    console.log(JSON.stringify(input), "threw", e.message);
  }
}
console.log(
  "root lookups:",
  JSON.stringify(app.vault.getAbstractFileByPath("")?.path ?? null),
  JSON.stringify(app.vault.getAbstractFileByPath("/")?.path ?? null),
);
const target = app.vault
  .getAllLoadedFiles()
  .find((f) => f.path.startsWith("probe-np/") && f.name.endsWith(".md"));
await app.fileManager.renameFile(
  target,
  "\\probe-np\\\\renamed cafe\u0301.md/",
);
console.log("renamed to", JSON.stringify(target.path));
// Clean up: delete probe-np from the file explorer.
```

Observed: every case is normalized, including the combining-accent `cafe\u0301`
→ `caf\u00e9`; `getAbstractFileByPath("")` is `null`, `getAbstractFileByPath("/")`
is `"/"`, and a direct lookup with a backslash (`probe-np\back.md`) is `null`
(lookups don't normalize). The rename lands at `"probe-np/renamed café.md"`.

**Mobile (Android 1.14.4 (389), Pixel_10a\_-37api emulator):** every case
matches desktop — `//` collapses, leading/trailing separators trim, `\` is a
separator, U+00A0 and U+202F become spaces, and the combining-accent
`café` NFC-normalizes; `getAbstractFileByPath("")` is `null`, `("/")` is `"/"`,
the backslash lookup is `null`, and the rename lands at
`"probe-np/renamed café.md"`.

## Reading a missing file

**Probe:** `test_files/stubs/probes/adapter.repl`.
**Observed on 1.14.4 (Windows):** unchanged for the recorded cases.
`adapter.read` of a missing path throws an `Error` with `code: "ENOENT"` and the
message `ENOENT: no such file or directory, open '<absolute path>'`. `vault.read`
of a `TFile` whose file was removed on disk through the adapter throws the same
way. Now probed too: `vault.readBinary` and `adapter.readBinary` of a missing
path throw the same `ENOENT`. **`vault.cachedRead` does not throw**: it returned
the content it had cached before the removal. The cache model was settled on
1.14.4 by reading the running renderer's `Vault`/`TFile` implementation over the
same CDP connection (introspecting `app.vault.cachedRead`, `Vault.read`,
`Vault.create`, and `TFile.cache`):

- `cachedRead(file)` returns the file's entry in a module-level `Map` keyed by
  the `TFile` object, and falls back to `read(file)` on a miss; the entry
  therefore outlives an `adapter.remove` of the file, and a rename carries it
  too (the map is not re-keyed, the same `TFile` object is kept).
- `read(file)` reads the path through the adapter, strips a leading BOM, and
  calls `file.cache(content)`. Only `Vault.read` fills the cache that way;
  `adapter.read` bypasses it. `file.cache` stores content whose length is at or
  under the vault's cache limit (`vault.cacheLimit`, 65536 by default), evicts
  content over it, and clears the entry for `null`.
- `create` writes through the adapter and returns the `TFile` without caching,
  so a file removed before it is ever read has nothing to serve and `cachedRead`
  still throws `ENOENT`.
- `modify(file, content)` updates the cache to the new content on success and
  clears it when the write fails; `append(file, content)` clears it.

**Mobile (Android 1.14.4 (389), Pixel_10a\_-37api emulator):** `adapter.read`,
`vault.read`, `vault.readBinary`, and `adapter.readBinary` of a missing path all
reject with `code: "ENOENT"` and the message `File does not exist` (the code
matches desktop; the message does not). The `cachedRead` cases **diverge**: a
file removed on disk after `vault.create` — never read — still served its
content, and content written through `adapter.write` was served after the
removal, where desktop threw `ENOENT` for both. The file was confirmed gone
(`adapter.exists` false), so the mobile per-`TFile` cache is filled by `create`
and `adapter.write` too, not only by `read`. The stub keeps the desktop cache
model (ADR 0014's reference is the desktop release); this mobile-only difference
is recorded here, not modeled.

The stub models the `cachedRead`/`read`/`create` cases in
`MockDataVault.cachedRead`: a per-`TFile` cache filled by `read`, served by
`cachedRead`, and left empty for content over the limit (#1001). It does not
model the `modify`/`append` cache effects (the stub's `modify` is a no-op that
never changes content) or the BOM strip. The cache cases below are added to
`adapter.repl` (step 4) for the behavioral drift check.

```js
const A = app.vault.adapter;
try {
  await A.read("probe-read-missing.md");
  console.log("adapter.read: returned");
} catch (e) {
  console.log("adapter.read threw", e.code, e.message);
}
const f = await app.vault.create("probe-read.md", "hello");
await A.remove("probe-read.md");
try {
  await app.vault.read(f);
  console.log("vault.read: returned");
} catch (e) {
  console.log("vault.read threw", e.code, e.message);
}
```

## Component lifecycle

**Probe:** `test_files/stubs/probes/component.repl`.
**Observed on 1.14.4 (Windows):** unchanged. A `register` callback runs on
`unload()`, and `unload()` removes a `registerDomEvent` listener (1 click
counted before unload, none after). `addChild` on a loaded parent loads the
child at once, and the parent's `unload()` unloads it (its `onunload` runs,
`_loaded` is `false`). `addChild` on an unloaded parent doesn't load the child;
the parent's later `load()` does.

```js
const findCtor = (o, needs) => {
  let p = Object.getPrototypeOf(o);
  while (p && p !== Object.prototype) {
    const own = Object.getOwnPropertyNames(p);
    if (needs.every((n) => own.includes(n))) return p.constructor;
    p = Object.getPrototypeOf(p);
  }
  return null;
};
const Component = findCtor(Object.values(app.plugins.plugins)[0], [
  "load",
  "unload",
  "register",
  "registerDomEvent",
  "addChild",
]);

const log = [];
const c = new Component();
c.load();
c.register(() => log.push("register cb ran"));
const el = createDiv();
document.body.appendChild(el);
let clicks = 0;
c.registerDomEvent(el, "click", () => clicks++);
el.click();
c.unload();
el.click();
el.remove();

const child = new Component();
child.onunload = () => log.push("child onunload");
const parent = new Component();
parent.load();
parent.addChild(child);
const loadedAfterAdd = child._loaded;
parent.unload();

const late = new Component();
const idle = new Component();
idle.addChild(late);
const lateBeforeLoad = late._loaded;
idle.load();
console.log({
  log,
  clicks,
  loadedAfterAdd,
  loadedAfterParentUnload: child._loaded,
  lateBeforeLoad,
  lateAfterLoad: late._loaded,
});
```

Observed: `{ log: ["register cb ran", "child onunload"], clicks: 1,
loadedAfterAdd: true, loadedAfterParentUnload: false, lateBeforeLoad: false,
lateAfterLoad: true }`. The driver reaches `Component` as `api.Component` (the
console route above needs at least one enabled community plugin).

## Workspace leaves by type

**Probe:** `test_files/stubs/probes/workspace.repl`.
**Observed on 1.14.4 (Windows), with empty, file-explorer, and backlink leaves
open:** unchanged. `getLeavesOfType` filters by view type (`"markdown"` and an
unknown type both returned 0). `revealLeaf` is a function, and
`getLeaf.length` is 2. `openViewTypes` lists the open leaves as a check:
`["empty", "file-explorer", "backlink"]`.

```js
console.log({
  unknownType: app.workspace.getLeavesOfType("definitely-not-a-view").length,
  markdown: app.workspace.getLeavesOfType("markdown").length,
  openViewTypes: (() => {
    const types = [];
    app.workspace.iterateAllLeaves((l) => types.push(l.view.getViewType()));
    return types;
  })(),
  revealLeaf: typeof app.workspace.revealLeaf,
  getLeafLength: app.workspace.getLeaf.length,
});
```

The driver's last step checks `typeof leaf.loadIfDeferred` and its resolved
value. That step was added after the 1.14.4 run, so its output is not recorded
yet; run it against a scratch vault to record it. Until then the stub models
`loadIfDeferred` as resolving immediately, marked "Not probed".

## fileManager.trashFile on a folder

**Probe:** `test_files/stubs/probes/workspace.repl`.
**Observed on 1.14.4 (Windows):** after `fileManager.trashFile(folder)`, the
folder and its whole subtree are gone from the vault index, and `adapter.exists`
reports them gone on disk. Now probed: a descendant nested a level deeper than
one (`tf/nested/c.md`) and the folder path itself are also gone.

```js
const V = app.vault;
const A = V.adapter;
const root = "probe-trash";
if (await A.exists(root)) await A.rmdir(root, true);
await V.createFolder(`${root}/tf`);
await V.create("probe-trash/tf/deep.md", "d");
await V.createFolder(`${root}/tf/nested`);
await V.create(`${root}/tf/nested/c.md`, "c");
await app.fileManager.trashFile(V.getAbstractFileByPath(`${root}/tf`));
await new Promise((r) => setTimeout(r, 400));
console.log({
  folder: !!V.getAbstractFileByPath(`${root}/tf`),
  child: !!V.getAbstractFileByPath(`${root}/tf/deep.md`),
  grandchild: !!V.getAbstractFileByPath(`${root}/tf/nested/c.md`),
  folderOnDisk: await A.exists(`${root}/tf`),
  childOnDisk: await A.exists(`${root}/tf/deep.md`),
  grandchildOnDisk: await A.exists(`${root}/tf/nested/c.md`),
});
// Observed: every field false.
// Clean up: empty the trashed folder from the system trash or the vault's
// .trash folder.
```

## TFile names and adapter paths

**Probe:** `test_files/stubs/probes/vault-index.repl`.
**Observed on 1.14.4 desktop (Windows):** unchanged. For `dir/my.file.name.md`,
`name` is `my.file.name.md`, `basename` is `my.file.name` (up to the last dot),
and `extension` is `md`. For `dir/noext`, `name` and `basename` are `noext` and
`extension` is `""`. `adapter.getBasePath` is a function that returns the
vault's absolute path, and `adapter.getFullPath("a/b.md")` returns it joined
with the vault path in OS separators (`...\rss-431-scratch-vault\a\b.md`). The
stub always joins with `/`.

**Mobile (Android 1.14.4 (389), Pixel_10a\_-37api emulator):** `name`,
`basename`, and `extension` match desktop (`my.file.name.md` / `my.file.name` /
`md`; `noext` / `noext` / `""`). `adapter.getBasePath` is **absent**: `typeof
adapter.getBasePath` is `"undefined"`, which is why `--expect-vault` and
`--profile` cannot guard a mobile session. `adapter.getFullPath("a/b.md")`
exists and joins with forward slashes —
`/storage/emulated/0/Documents/rss-431-scratch/a/b.md` — so mobile matches the
stub's `/` join, where desktop joined in OS separators.

```js
const V = app.vault;
const A = V.adapter;
const root = "probe-names";
await V.createFolder(root).catch(() => {});
const files = [
  await V.create(`${root}/my.file.name.md`, ""),
  await V.create(`${root}/noext`, ""),
];
console.log(
  files.map((f) => ({
    path: f.path,
    name: f.name,
    basename: f.basename,
    extension: f.extension,
  })),
);
console.log({
  getBasePath: typeof A.getBasePath,
  basePath: A.getBasePath?.(),
  getFullPath: A.getFullPath?.("a/b.md"),
});
```

## Removing a missing path or a folder

**Probe:** `test_files/stubs/probes/adapter.repl`.
**Observed on 1.14.4 (Windows):** unchanged. `adapter.remove` of a missing path
throws an `Error` with `code: "ENOENT"` and the message `ENOENT: no such file or
directory, unlink '<absolute path>'`. `adapter.remove` of a folder throws an
`Error` with `code: "EPERM"` and the message `EPERM: operation not permitted,
unlink '<absolute path>'`, and the folder stays. Node's `unlink` on Linux and
macOS reports `EISDIR` for a folder instead; that wasn't probed. Removing a case
variant of an existing file's path wasn't probed either. `adapter.remove` of an
existing file resolves and the file is gone.

**Mobile (Android 1.14.4 (389), Pixel_10a\_-37api emulator):** `adapter.remove`
of a missing path rejects with an `Error` (`instanceof Error` true, own keys
`["stack", "message", "code", "data"]`) whose `code` is **`"ENOENT"`** and whose
message is **`File does not exist`** — the message differs from desktop, but the
code is the same. `adapter.remove` of an **empty folder resolves and removes
it**, where desktop throws `EPERM` and keeps the folder; removing an existing
file resolves as on desktop. This is the one shape the #429 guard depends on —
see below.

```js
const A = app.vault.adapter;
await A.mkdir("probe-remove/m1");
try {
  await A.remove("probe-remove/missing.md");
  console.log("remove missing: returned");
} catch (e) {
  console.log("remove missing threw", e.code, e.message);
}
try {
  await A.remove("probe-remove/m1");
  console.log("remove folder: returned");
} catch (e) {
  console.log("remove folder threw", e.code, e.message);
}
console.log("folder still exists:", await A.exists("probe-remove/m1"));
// Clean up: delete probe-remove from the file explorer.
```

## #429: the ENOENT check holds on Android

`isMissingFileError` in `src/services/image-cache-service.ts` accepts only an
`Error` whose `code` is `"ENOENT"`, guarding the `adapter.remove` of a cached
image file that a user or a sync tool already deleted. That shape was recorded
on desktop only, so it was unknown whether #429's fix worked on phones. The
item-12 device run answers it.

**Observed on Obsidian 1.14.4 Android (build 389), Pixel_10a\_-37api emulator
(Android 17 / API 37) on 2026-10-13:** `adapter.remove` of a missing path
rejects with an `Error` (`instanceof Error`; own keys `stack`, `message`,
`code`, `data`) whose `code` is `"ENOENT"` and whose message is `File does not
exist`. The guard tests `code === "ENOENT"` and never the message, so it
**matches on Android: the #429 fix holds on phones and no production change is
needed.** A future guard must keep keying on `code`, not the message. Android's
missing-parent error from `adapter.write`/`create` is a different shape (message
`Parent folder doesn't exist`, `code` present but `undefined`), but the guard
never wraps a write.

## Renaming a file

**Probe:** `test_files/stubs/probes/vault-index.repl`.
**Observed on 1.14.4 desktop (Windows):** unchanged. After
`fileManager.renameFile(f, newPath)`, `vault.read(f)` returns the old content,
`f.path` is the new path, and the old path is no longer indexed.
`renameFile(f, "probe-rename//r3.md")` leaves `f.path` as `probe-rename/r3.md`
(normalized). Renaming onto an existing path throws "Destination file already
exists!", from both `fileManager.renameFile` and `vault.rename`. Not probed:
`adapter.exists` for the old and new paths, whether `vault.rename` normalizes,
a case-only rename, a missing destination folder, and renaming a folder.

```js
const V = app.vault;
const root = "probe-rename";
await V.createFolder(root).catch(() => {});
const f = await V.create(`${root}/r1.md`, "hello");
await app.fileManager.renameFile(f, `${root}/r2.md`);
console.log({
  path: f.path,
  content: await V.read(f),
  oldIndexed: !!V.getAbstractFileByPath(`${root}/r1.md`),
});
// Observed: { path: "probe-rename/r2.md", content: "hello", oldIndexed: false }
await app.fileManager.renameFile(f, `${root}//r3.md`);
console.log(f.path);
// Observed: "probe-rename/r3.md"
const other = await V.create(`${root}/r4.md`, "4");
for (const [label, rename] of [
  ["renameFile", () => app.fileManager.renameFile(other, `${root}/r3.md`)],
  ["vault.rename", () => V.rename(other, `${root}/r3.md`)],
]) {
  try {
    await rename();
    console.log(label, "resolved");
  } catch (e) {
    console.log(label, "threw", e.message);
  }
}
// Observed: both threw "Destination file already exists!"
// Clean up: await V.adapter.rmdir(root, true);
```

**Mobile (Android 1.14.4 (389), Pixel_10a\_-37api emulator):** matches desktop —
the content follows the rename, the old path is unindexed, the double-slash
rename normalizes to `probe-rename/r3.md`, and both `renameFile` and
`vault.rename` throw `Destination file already exists!` onto an existing path.

`adapter.rename`, which the article-state snapshot and journal atomic writes
use, was probed separately on 1.14.4 desktop (Windows): renaming a temporary
file onto an existing `user-state.json` also throws `Destination file already
exists!`; it does not replace the destination as Node's `fs.rename` does.
Renaming onto a path that does not exist succeeds. The repository stub models
this, and `replaceFileWithTemp` removes the destination first (#1380).

## Step 3: version and Platform

**Probe:** `test_files/stubs/probes/version-and-platform.repl`.
**Observed on 1.14.4 (Windows):** Settings → About reads **Version 1.14.4** and
**Installer version: 1.14.4** on the matched install (**1.13.7** in the first
1.14.4 session, where the renderer had self-updated ahead of the installer). The
exported `apiVersion` is `"1.14.4"`. `Platform` has `isDesktop`, `isDesktopApp`,
`isWin` true; every other flag false; `resourcePathPrefix` is a per-install
`app://<hash>/` URL. The stub keeps the OS flags false and a fixed
`resourcePathPrefix` so tests don't depend on the machine.

**Mobile (Android 1.14.4 (389), Pixel_10a\_-37api emulator):** probe
`test_files/stubs/probes/mobile-version-and-platform.repl`. Settings → General
(**About**) reads **Version 1.14.4 (389)** and there is no `Installer version`
line (desktop only); the exported `apiVersion` is `"1.14.4"` and the webview
user agent ends `obsidian/1.14.4`. `Platform` has `isMobile`, `isMobileApp`,
`isAndroidApp`, `isPhone`, and `isLinux` true; `isDesktop` and `isDesktopApp`
false, with every other flag false; `resourcePathPrefix` is `file:///`. Settings
opens **in the main window** on mobile, so `app.setting.open()` has no separate
target and the desktop driver's `@target Settings` step does not apply; the
mobile driver opens Settings, selects the General tab, and reads the About line
from the same target.

## Step 3: requireApiVersion

**Probe:** `test_files/stubs/probes/require-api-version.repl`.
**Observed on 1.14.4 (Windows):** `true` for every version at or below 1.14.4
(1.0.0, 1.8.7, 1.13.7, 1.14.3, 1.14.4) and `false` above it (1.14.5, 1.15.0,
2.0.0). The stub models this against a running version that defaults to the
pinned reference (1.14.4) and is switchable through a test hook (#431).

## Step 3: debounce

**Probe:** `test_files/stubs/probes/debounce.repl`.
**Observed on 1.14.4 (Windows):** `debounce(cb, timeout?, resetTimer?)` returns
a callable function whose own `cancel` and `run` are functions; calling it or
`cancel` returns the debouncer itself. A call schedules a trailing invocation
after `timeout` ms (0 when omitted), with the arguments of the last call:

- `resetTimer: true` restarts the wait on every call, so a burst inside the
  window fires once, after the last call.
- `resetTimer: false` keeps the first call's deadline; a later call updates the
  arguments the trailing call receives without pushing the call back.
- `cancel()` drops a pending call, and is a no-op with none pending. `run()`
  fires a pending call immediately, returns the callback's value, and leaves no
  trailing call.
- The omitted `resetTimer` behaves like `false`: the first call's deadline
  stands.

Two runs of the driver agree:

```js
{"debounce":"function","callable":"function","cancel":"function","run":"function","returnsSelfOnCall":true,"returnsSelfOnCancel":true}
{"burstResetTrue":["b"],"twoBurstsResetTrue":["x","y"],"resetFalse":{"calls":["b"],"elapsedMs":86},"cancelPending":[],"cancelIdle":{"idleThrew":null,"calls":["b"]},"runPending":{"result":"ran:a","afterRun":["a"],"afterWait":["a"]},"runIdle":{"result":"undefined","calls":[]},"defaultResetTimer":{"calls":["b"],"elapsedMs":92},"defaultTimeout":["a"]}
```

`resetFalse` fired about 86 ms after the first call (the 80 ms timeout) with
the last value `"b"`, which pins both the non-reset deadline and the last-wins
arguments. `defaultResetTimer` fired about 92 ms after the first call, while
the same burst with `resetTimer: true` fires about 112 ms, so the omitted
argument behaves like `false`. `cancelIdle` shows a cancel with nothing pending
neither throws nor breaks the debouncer. The timing records assume the app
window is in the foreground; a backgrounded window clamps timers to about a
second. The stub models these (#358).

## Step 3: Setting

**Probe:** `test_files/stubs/probes/setting.repl`.
**Observed on 1.14.4 (Windows):** a `Setting(containerEl)` builds
`setting-item` → `setting-item-info` (`setting-item-name`,
`setting-item-description`) plus `setting-item-control`.

**Row chrome (modeled):** `setHeading()` adds `setting-item-heading` and leaves
the name, the description and the empty control in place. `setClass(cls)`
splits on spaces and adds every non-empty class, so
`setClass("alpha beta").setClass("gamma")` gives
`setting-item alpha beta gamma`. `setTooltip(text)` sets `aria-label` on
`nameEl` only. `setDisabled(true)` toggles `is-disabled` on `settingEl` and
`setDisabled(false)` removes it. `addToggle(cb)` adds `mod-toggle` to
`settingEl`.

**Component shapes (modeled):** `setDisabled` also calls `setDisabled` on each
component already added, so its reach is order-dependent: after
`setDisabled(true)` the button, text, dropdown, slider, color picker and extra
button are disabled and a toggle gets `is-disabled`, while
`setDisabled(true)` **before** the `add*` calls leaves every one of them
untouched (the row still gets `is-disabled`). `addButton` builds
`<button class="mod-cta" aria-label="...">`; `addExtraButton` builds
`div.clickable-icon.extra-setting-button[tabindex=0][aria-label]` holding an
`<svg class="svg-icon lucide-<id>">`, defaulting to `lucide-settings` until
`setIcon` replaces it; `addText` builds
`<input type="text" spellcheck="false" placeholder="...">`; `addDropdown`
builds a `<select>` with the added options; `addSlider` builds
`<span class="slider-value">` before
`<input class="slider" type="range" data-ignore-swipe="true">`; `addColorPicker`
builds `<input type="color">`. A toggle is a
`<label class="checkbox-container" tabindex="0">` wrapping
`<input type="checkbox" tabindex="-1">`; `setValue` toggles `is-enabled` on the
label and does **not** set the inner input's `checked`, and disabled toggles
`is-disabled` on the label. `ButtonComponent.setWarning()` is
`setDestructive().setCta()`, so it adds `mod-destructive mod-cta`, not
`mod-warning`. Disabling a control writes `buttonEl.disabled` (button),
`inputEl.disabled` (text), `selectEl.disabled` (dropdown),
`sliderEl.disabled` (slider), `colorPickerEl.disabled` (color picker),
`extraSettingsEl` `is-disabled` plus `tabindex` removed (extra button), and the
label `is-disabled` (toggle). `setDisplayFormat` rewrites the slider's
`slider-value` span; the slider's `getValue` reads `valueAsNumber` and
`setValue` fires `onChange` only when the value actually changes. The stub
models all of these; the color picker's element is exposed as `colorPickerEl`,
matching the runtime.

## SearchComponent and the input clear button

**Source:** read from the app bundles, not a console probe: `app.js` and
`app.css` in `obsidian-1.14.4.asar` (the installed 1.14.4 desktop app) and
`obsidian-1.8.7.asar` (the public release asset `check:stub-drift` downloads),
on 2026-10-13. The iPhone and Android Settings search show the same control
(checked by hand on both phones, 2026-10-13).

**Structure (modeled):** `new SearchComponent(containerEl)` builds
`div.search-input-container` holding
`<input type="search" enterkeyhint="search">` and a sibling
`div.search-input-clear-button`, and exposes `containerEl`, `inputEl` and
`clearButtonEl` (`containerEl` is not in the public API types). The clear button cancels `mousedown`, so the input keeps
focus; a click, unless the component is disabled, empties the input, calls
`onChanged()` (which runs the `onChange` handler) and focuses the input.
`Setting.addSearch` adds one to the control. The stub models all of these.

**Styling (not modeled; jsdom does not apply app.css):** the button holds no
svg. `.search-input-clear-button::after` paints a 12-unit filled circle with
an x cut out as a CSS mask in `currentColor`, sized
`--search-clear-button-size`; the button is `position: absolute`,
`inset-inline-end: 2px`, 28px wide and `--input-height` tall, colored
`--search-clear-button-color` (`--text-muted`), and `--text-normal` on hover.
`.search-input-container input:placeholder-shown ~ .search-input-clear-button`
hides it while the input is empty, and a non-empty input gets
`padding-inline-end: 28px`. Both versions match, except the mobile size: 1.8.7
sets `--search-clear-button-size: 16px` under `.is-mobile`, 1.14.4
`max(16px, calc(16px * var(--preferred-text-scale)))`; desktop is 13px in
both. There are no `.is-ios` or `.is-android` clear-button rules. The
plugin's `addInputClearButton` reuses the class (see **Input Clear Buttons**
in `docs/development/design-spec.md`).

## Step 3: Menu

**Probe:** `test_files/stubs/probes/menu.repl`.
**Observed on 1.14.4 (Windows):** a `MenuItem` exposes `disabled` and `checked`
as readable own properties. A **fresh item has `checked: null` and
`disabled: false`**; `setChecked(true)` → `checked: true`, `setChecked(null)` →
`checked: null`, `setChecked(false)` → `checked: false`, and
`setDisabled(true|false)` writes `disabled`. Both setters return the item
(`this`), so they chain. The item also has `setTitle`, `setIcon`, `onClick`,
plus `titleEl`, `iconEl`, `checkIconEl`, `submenu`, `section`, `menu`, `dom`
and `callback`. `Menu` has `addItem`, `addSeparator`, `showAtPosition`,
`showAtMouseEvent`, and also `hide` (returns the menu) and `close` (returns
`undefined`).

**Modeled (#431):** the stub's `MenuItem` stores `checked = null` and
`disabled = false`, and `setChecked(checked: boolean | null)`/`setDisabled`
return `this`. `Menu` models `hide(): this` and `close(): void`. A shown menu
renders in the main window's `document` as
`.menu > .menu-scroll > .menu-group > .menu-item`; a disabled item carries
`is-disabled` and a checked one carries `mod-checked` (`menu-item tappable`,
`menu-item tappable mod-checked`, `menu-item tappable is-disabled`). Close the
Settings popout before probing, or `activeDocument` points at that window and
the menu renders elsewhere.

## Step 3: Notice

**Probe:** `test_files/stubs/probes/notice.repl`.
**Observed on 1.14.4 (Windows):** a `Notice` instance has own keys `timerId`,
`buttonContainerEl`, `win`, `containerEl`, `noticeEl`, `messageEl`; its
prototype has `setMessage`, `setAutoHide`, `addButton`, `hide`; `noticeEl` has
class `notice-message` and holds the message text. The global `Notice` is the
same constructor. The stub models the instance shape and the contract test pins
it (#431).

## Step 3: setIcon

**Probe:** `test_files/stubs/probes/set-icon.repl`.
**Observed on 1.14.4 (Windows):** `setIcon(el, "play")` empties `el` and writes
the inline lucide SVG

```
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="svg-icon lucide-play"><path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"></path></svg>
```

and `setIcon(el, "rss")` writes

```
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="svg-icon lucide-rss"><path d="M4 11a9 9 0 0 1 9 9"></path><path d="M4 4a16 16 0 0 1 16 16"></path><circle cx="5" cy="19" r="1"></circle></svg>
```

The wrapper attributes are identical for every lucide icon; the class is
`svg-icon` plus the id Obsidian resolves. That id differs from the requested
name for Obsidian's aliases, which the probe's final step records directly:
`trash` -> `lucide-trash-2`, `pencil` -> `lucide-edit-3`, `folder` ->
`lucide-folder-open`, `fullscreen` -> `lucide-maximize`, and `link` ->
`svg-icon link` (an id with no `lucide-` prefix). An unknown name empties the
element and inserts nothing (the probe set it on an element that held text).
`"youtube"` is unknown on 1.14.4, so `setIcon(youtubeIcon, "youtube")` renders
nothing (issue #1015). `getIcon("play")` returns a detached `svg` with the same
`class`. `getIconIds()` returned 1979 ids and did **not** include `"play"`
(custom icons only, it seems). The stub models the SVG through
`lucide-icons.ts`: `ICON_BODIES` carries the ids the plugin's code and tests name
and `ICON_ALIASES` the five names above; every other name resolves to
`lucide-<name>` and, if it is not carried, renders empty — the same thing the app
does for a name it does not ship. The stub models neither `getIcon` nor
`getIconIds`, which have no production consumer.

**Observed on 1.14.4 (Windows), 2026-10-12 (#1037):** the probe's final step
resolves the four ids the default article template buttons use, on the pinned
version (`apiVersion` and Settings → About both report 1.14.4).
`circle-check-big` resolves to `svg-icon lucide-circle-check-big` and `eraser`
to `svg-icon lucide-eraser`, so both are shipped under their own names.
`check-circle` resolves to `svg-icon lucide-check-circle` with the same two
paths as `circle-check-big` (the stub already carries it), `x` to `lucide-x`,
`save` to `lucide-save`, and `rotate-ccw` to `lucide-rotate-ccw`. The same
output was seen earlier on 1.13.7, so 1.13.7 matched. The stub now carries
`lucide-circle-check-big` and `lucide-eraser` in `lucide-icons.ts`.
The reconciled icon sweep (issue #1047) recorded the resolved id for every
plugin id the stub did not yet carry, all on 1.14.4: `ban` -> `lucide-ban`,
`type` -> `lucide-type`, `newspaper` -> `lucide-newspaper`, `layout-grid` ->
`lucide-layout-grid`, `history` -> `lucide-history`, `dices` -> `lucide-dices`,
`square` -> `lucide-square`, `check-square` -> `lucide-check-square`,
`chevrons-up` -> `lucide-chevrons-up`, `chevrons-down` -> `lucide-chevrons-down`,
`wand-2` -> `lucide-wand-2`, and `folders` -> `lucide-folders`. `minus-vertical`
is **unknown** on 1.14.4, like `youtube`, so the sidebar divider now uses the
shipped `separator-vertical` (`lucide-separator-vertical`). `lucide-icons.ts`
carries all of them, and `npm run check:icons` fails when
the production code names an icon id the stub does not carry.

## Step 3: Scope

**Probe:** `test_files/stubs/probes/scope.repl`.
**Observed on 1.14.4 (Windows):** `register` returns a handler with own keys
`scope`, `modifiers`, `key`, `func`. `modifiers` is a **comma-joined string**
with `Mod` resolved to the platform key: `["Mod", "Shift"]` → `"Ctrl,Shift"` on
Windows, `["Ctrl", "Alt"]` → `"Alt,Ctrl"`, `null` → `null`, `[]` → `""`. A
`Scope` has no `handlers` property. The stub stores the modifier array that
tests inspect and the contract test pins that divergence; the string form is not
modeled (#431).

## Step 3: AbstractInputSuggest

**Probe:** `test_files/stubs/probes/abstract-input-suggest.repl`.
**Observed on Obsidian 1.14.4 desktop (Windows 11; Settings → About: Version
1.14.4, Installer version 1.14.4; `apiVersion` `"1.14.4"`) on 2026-10-19**, in
the repo's fixture vault (#1376). The first record, the prototype, dates from
the original probe (#431) and reproduced unchanged.

The popover renders into the **active** window's `<body>`, so close the
Settings popout that `version-and-platform.repl` leaves open before probing
(`app.setting.close()`; the driver's second step does it and reports
`mainWindowActive`). Real keys go through `@key`; the CDP harness has no mouse
step, so clicks, `mousedown` and `mousemove` are synthetic events dispatched on
the rows. A class declaration in a `repl` step collides with a `const` of the
same name in another step, so the driver gives every subclass its own name and
wraps each step in an awaited async function. A backgrounded window clamps
timers (a 100 ms wait took about 570 ms here), so the driver resolves its
promises by hand and avoids timers except two deliberate waits (300 ms after a
blur, 1.2 s for the removed input); a full run takes about six seconds.

**Surface.** `AbstractInputSuggest` extends `PopoverSuggest`. The prototype
has `showSuggestions`, `setValue`, `getValue`, `onInputFocus`, `onInputChange`,
`selectSuggestion`, `onSelect`, `close`, `reposition`, `open`, and
`autoReposition` (bound per instance, so also an own key). `PopoverSuggest`
adds `onEscapeKey`, `onHistoryBack`, `attachDom`, `detachDom`, `open`,
`close`, `reposition`, `setAutoDestroy`. **`getSuggestions` and
`renderSuggestion` are on neither prototype** (abstract): a subclass that omits
`getSuggestions` throws `TypeError` ("this.getSuggestions is not a function")
from `onInputChange`, and one that omits `renderSuggestion` throws `TypeError`
from `showSuggestions`. The constructor takes `(app, textInputEl)`
(`length` 2). An instance's own keys are `isOpen`, `win`, `app`, `scope`,
`suggestEl`, `suggestInnerEl`, `suggestions`, `runnable`, `limit`,
`textInputEl`, `autoReposition`: the input is **`textInputEl`; there is no
`inputEl`**. `limit` is `100`, `isOpen` starts `false`, `scope.parent` is
`app.scope`, and construction leaves the input's attributes alone and calls
nothing. `suggestEl` is `div.suggestion-container` holding
`div.suggestion` (`suggestInnerEl`), not yet in the document.

**setValue / getValue.** `setValue("be")` returns `undefined`, writes the
input's `value`, and fires **no** `input` or `change` event, queries nothing and
does not open the popover. `getValue()` reads the input's live `value`. On a
`contenteditable` div the real class uses `innerText` (the probe set `"hello"`
and read it back; the div has no `value` property).

**Input wiring.** The constructor listens for `input` (`onInputChange`),
`focus` (`onInputFocus`) and `blur` (`close`), each bound through the instance,
so a subclass override of `close` runs on blur.

- `onInputChange` returns at once unless the input is the active element: an
  `input` event on a blurred input queried nothing.
- On focus, with the input holding `"gam"`, the order is `getSuggestions("gam")`,
  `renderSuggestion` for each row, then `open()`. Typing (a real `a` key, and a
  dispatched `input` event) repeats it, and calls `open()` again while open. An
  empty input queries `""` and shows every row.
- Rendering is synchronous for a sync `getSuggestions`: the rows exist when
  `dispatchEvent` returns.
- A **click on an already-focused input does not reopen** a closed popover (no
  click listener); typing does.
- **Blur closes the popover at once**, through `close()`, with no delay (still
  closed 300 ms later); the container leaves the document.
- `onInputFocus` calls `onInputChange` on a desktop with a physical keyboard; a
  touch device without one defers it. Not probed: read from the running
  implementation.

**showSuggestions(values).** Returns `undefined`. An **empty list calls
`close()`**. For a non-empty list it renders the rows (`renderSuggestion` per
row, no `getSuggestions` call), then `open()`; it first slices to `limit` (100;
`limit = 3` rendered 3, `limit = 0` rendered all 150). It does nothing when the
input is not shown (`display: none` on the input: not open).

**getSuggestions results.** An array is shown at once. A promise is awaited: the
old rows stay until it resolves, then the new ones replace them; when a newer
`onInputChange` ran meanwhile, the **superseded** promise's result is dropped
(query `"1"` slow, `"2"` fast: only `a:2` rendered). A **falsy non-array**
(`undefined` or `null`) is ignored: the old rows and the open popover stay. An
empty array closes the popover.

**open / close.** `open()` appends `suggestEl` to the active window's `<body>`
and registers `scope` on the keymap; it is a no-op while open. `close()`
empties the rows (`.suggestion` has no children), detaches `suggestEl` and
unregisters the scope; it returns `undefined` and is a no-op while closed. The
popover also closes itself within about a second (a 500 ms poll) once the
input is removed from the document (probe: closed after 1200 ms).

**Container DOM.** While open, `div.suggestion-container` is a direct child of
`<body>` and holds `div.suggestion`, which holds one `div.suggestion-item` per
row, rendered by `renderSuggestion(value, el)` into that row. The first row has
class `is-selected`, and exactly one row has it. Positioning is by inline
style (`left: 10px; bottom: 15px`, plus a transient `opacity: 0` while it
animates in), which is not modeled.

**Keys (real `@key`).** With rows `alpha`, `beta`, `gamma` and the first
selected: `ArrowDown` moves to `beta`, again to `gamma`, again wraps to
`alpha`; `ArrowUp` from `alpha` wraps to `gamma`; `Home` goes to the first row,
`End` to the last; `Ctrl+N` and `Ctrl+P` move down and up. `PageDown` from the
first row of three went to `beta` (not modeled). `Escape` closes the popover and
leaves the input focused; a later `ArrowDown` does nothing, and typing reopens
it. `Enter` runs the selected row's `selectSuggestion` with the `keydown`
event. `scope.keys` is `ArrowUp`, `ArrowDown`, `PageUp`, `PageDown`, `Home`,
`End`, `Ctrl+P`, `Ctrl+N`, `Enter`, `Escape`; `modifiers` is the string `""`
or `"Ctrl"`. Calling each handler's `func` directly returned `false` for every
key except `PageUp` and `PageDown`, which read the selected row's layout and
throw on a handler called with no rows laid out. `Enter` ignores a composing
event.

**Mouse (synthetic events).** `mousemove` on a row selects it; `mouseover` and
`mouseenter` do not. A `mousedown` on a row is `preventDefault`ed, so the input
keeps focus. A `click` on a row selects it and calls
`this.selectSuggestion(value, event)` (the subclass override, with the `click`
event).

**selectSuggestion and onSelect.** The base `selectSuggestion(value, evt)` does
exactly one thing: it calls the callback given to `onSelect`, if any. It does
**not** set the input's value and does **not** close the popover (called
directly with the popover closed: the callback ran, `input.value` stayed `""`;
`Enter` on an open popover: the callback ran and the popover stayed open).
`onSelect(cb)` returns the suggest and **replaces** any earlier callback (a
second registration ran alone). A subclass `selectSuggestion` that does not call
`super` runs on a click and the `onSelect` callback is **never** called; one
that calls `super.selectSuggestion`, then `setValue(value)` and `close()`, ran
in that order, set the input and closed.

```js
class AisProbe extends api.AbstractInputSuggest {
  getSuggestions(q) {
    return ["alpha", "beta", "gamma"].filter((v) => v.includes(q));
  }
  renderSuggestion(v, el) {
    el.setText(v);
  }
}
const s = new AisProbe(app, input);
s.onSelect((v, evt) => console.log("onSelect", v, evt.type));
input.focus(); // getSuggestions, renderSuggestion x3, open
s.selectSuggestion("beta", new MouseEvent("click")); // onSelect beta click
```

**Modeled (#1376):** `AbstractInputSuggestStub` in `obsidian.ts` models every
record above: `textInputEl` (no `inputEl`), `limit`, `isOpen`, `suggestEl`,
`suggestInnerEl`, `scope` with the same keys, `setValue`/`getValue`, the
focus/input/blur wiring gated on the active element, `showSuggestions`,
`open`/`close`, the base `selectSuggestion`/`onSelect`, hover and click
selection, the promise and superseded-query handling, and abstract
`getSuggestions`/`renderSuggestion` (absent from the prototype). The contract
test pins each one.

**Divergences, not modeled:**

- Reposition geometry: `reposition` and `autoReposition` do nothing, so the
  container has no `left`/`top` style and no `opacity: 0` animation.
- `PageUp`/`PageDown` are not registered; the scope's `modifiers` stay an array
  (the real scope stores a comma-joined string), and the scope has no parent.
- jsdom has no `innerText`, so a `contenteditable` div uses `textContent`.
- jsdom has no layout, so "shown" is connected with no `display: none` ancestor.
- The deferral of `onInputFocus` on a touch device without a keyboard, the app
  keymap's scope stack, and the 500 ms poll that closes the popover when the
  input leaves the document.
- The `TypeError` messages differ (the stub's name the missing member, the real
  ones name `this.getSuggestions` and `this.chooser.renderSuggestion`); the
  contract test asserts the error type only.

## Step 3: MarkdownRenderer (the 1.14 math DOM)

**Probe:** `test_files/stubs/probes/markdown-renderer.repl`.
**Observed on 1.14.4 (Windows):** math renders through MathJax 4 CHTML. Inline
`$x^2$` becomes `<span class="math math-inline is-loaded"><mjx-container
class="MathJax" jax="CHTML" overflow="overflow"><mjx-math data-latex="x^2"
class="TEX-N">…</mjx-math></mjx-container></span>`; display math uses a
`div.math.math-block` and `mjx-container … display="true"`. The `.math` span
gains `is-loaded` once MathJax finishes. `renderMath("a+b", false)` returns an
`MJX-CONTAINER` with class `MathJax`; `finishRenderMath` and `loadMathJax`
exist. Plain markdown renders `<h1 data-heading="H" dir="auto">H</h1>` and
`<p dir="auto"><strong>b</strong> and <code>c</code></p>`.

**Containment check:** the plugin's reader math path
(`src/utils/math-rendering.ts`) reads back only `.math` and `mjx-container` and
sets its own `data-math`, all of which the MathJax 4 DOM still provides, so the
swap did not break the plugin; the reference pin moves to 1.14.4. The stub's
math model is a bare `mjx-container` holding the LaTeX text; the contract test
pins that subset and records the divergence (#431).

## Step 3: moment

**Probe:** `test_files/stubs/probes/moment.repl`.
**Observed on 1.14.4 (Windows):** the base step is unchanged: `format("YYYY-MM-DD HH:mm")` → `2026-10-11 13:05`; `format("ddd MMM Do YYYY h:mm A")` → `Sun Oct 11th 2026 1:05 PM`; `locale()` → `"en"`; `isMoment` true; an invalid string is not valid; `duration(90, "minutes").humanize()` → `"2 hours"`; `fromNow` and `calendar` are functions; `utcOffset()` follows the machine time zone (`-240` on the UTC-04:00 probe machine). The second step records the boundary tokens for a local `2026-10-11 13:05:07.123`:

- Year/month/day: `YYYY`/`YY` → `2026`/`26`; `MMMM`/`MMM`/`MM`/`M`/`Mo` → `October`/`Oct`/`10`/`10`/`10th`; `DD`/`D`/`Do` → `11`/`11`/`11th`; `dddd`/`ddd`/`dd`/`d` → `Sunday`/`Sun`/`Su`/`0`.
- Time: `HH`/`H`/`hh`/`h` → `13`/`13`/`01`/`1`; `mm`/`m` → `05`/`5`; `ss`/`s` → `07`/`7`; `SSS`/`SS`/`S` → `123`/`12`/`1`; `A`/`a` → `PM`/`pm`.
- `Q` → `4` (`Q1` is `1`, `Q3` is `3`); `X`/`x` → `1791738307`/`1791738307123` for the local instant (`moment.utc("2026-10-11T13:05:07.123Z")` gives `1791723907`/`1791723907123`).
- Localized `en`: `L`/`LL`/`LLL`/`LLLL` → `10/11/2026`/`October 11, 2026`/`October 11, 2026 1:05 PM`/`Sunday, October 11, 2026 1:05 PM`; `LT`/`LTS` → `1:05 PM`/`1:05:07 PM`.
- Literals: `[Published] YYYY-MM-DD` → `Published 2026-10-11`; `[done]` → `done`; `[[x]] and [y]` → `[x] pmn0 y` (`[[`/`]]` escape a bracket, and `and` is still tokenized: `a`→`pm`, `d`→`0`).
- Zone/week tokens the machine zone decides: `Z`/`ZZ` → `-04:00`/`-0400`; `DDD`/`DDDD` → `284`; `w`/`ww`/`Wo`/`W`/`WW` → `42`/`42`/`41st`/`41`/`41`; `gg`/`gggg`/`GGGG` → `26`/`2026`/`2026`; `e`/`E` → `0`/`7`; `k`/`kk` → `13`/`13`; `N`/`NNNNN` → `AD`.

**Modeled (#431):** `createMoment`'s `format` is a longest-match tokenizer over `YYYY YY MMMM MMM MM M Mo DD D Do dddd ddd dd d HH H hh h mm m ss s SSS SS S A a Q X x L LL LLL LLLL LT LTS`, with `[text]` literals and `[[`/`]]` escapes; any other character passes through. `obsidian.contract.test.ts` pins the observed values (a local `Date` keeps them time-zone independent).

**Unmodeled (documented boundary):** the stub does not model

- the offset and zone tokens `Z`, `ZZ`, `z`, `zz` — their value follows the machine zone, like the unmodeled `utcOffset()`, and `Z` renders as literal text in the stub;
- the calendar-position tokens `DDD`/`DDDD` (day of year), `w`/`ww`/`wo`/`Wo`/`W`/`WW` (week of year), `gg`/`gggg`/`GGGG` (week year), `e`/`E` (locale day of week), `k`/`kk` (ISO hour), `N`…`NNNNN` (era), the ordinals `Qo`/`yo`/`do`, and the lowercase localized set `l`/`ll`/`lll`/`llll`;
- `format("")`, which moment treats as its default `YYYY-MM-DDTHH:mm:ssZ` format (unreachable through `render-template.ts`'s `/{{date:(.+?)}}/g`, which needs a non-empty format);
- an invalid moment's `"Invalid date"` (production always passes a real `Date`);
- the non-`format` members `locale()`, `isMoment`, `isValid`, `duration().humanize()`, `fromNow`, `calendar`, `utcOffset()` and `zone()` — observed here, not modeled because no production path needs them.

## External writes and vault events

**Probe:** `test_files/stubs/probes/external-writes.repl` (#1403, DEC-004 of
#1401). **Observed on Obsidian 1.14.4 desktop (Windows 11, 10.0.26200,
Electron 43.7.7) on 2026-10-20, and re-observed on the #1400 branch in the
same environment.** An Obsidian Sync delivery reaches the plugin
as a file that changed behind the vault adapter, so the driver writes through
Node `fs` from inside Obsidian and records what Obsidian reports. It rewrites
the fixture's storage files and restores them, so run it only on a fresh
`npm run fixture:vault` copy, in an Obsidian on its own debug port and profile:

```sh
node scripts/obsidian-cdp.mjs --port 9333 --expect-vault <fixture-vault> repl test_files/stubs/probes/external-writes.repl
```

`npm run stub:probes` also runs it, like every driver under `probes/`, so the
driver refuses a vault that lacks the marker file `npm run fixture:vault`
writes. Unlike the other drivers it writes to the vault, so it belongs in the
fixture vault and not in the scratch vault the rest of the library uses.

Vault arrangement: the default v2 fixture (`vault-location` metadata folder
`rss-dashboard-data/`, visible, Shard storage v2). The pre-#1400 run and the
branch rerun behave the same per case except for the c1 and c2 rows, which the
fix changes; the millisecond delays, the number of `raw` events, and a reload
left over from a previous step's timer vary. Each
step waits 2.5 s, and an operation does not start until 3.3 s after the
plugin's last storage write, so the plugin's own-write suppression never hides
a reload.

| Case                                             | Operation                                     | `vault.on` events (path)                                                          | `onExternalSettingsChange` | Plugin reload                      | `adapter.stat`                 |
| ------------------------------------------------ | --------------------------------------------- | --------------------------------------------------------------------------------- | -------------------------- | ---------------------------------- | ------------------------------ |
| a1 `data.json`                                   | modify, +1 byte                               | `modify` at about 5 ms                                                            | no                         | yes, `loadSettings` at about 1.5 s | mtime changes, size +1         |
| a1                                               | restore                                       | `modify`                                                                          | no                         | yes                                | size −1                        |
| a2 `user-state.json`                             | modify, +1 byte                               | `modify`                                                                          | no                         | yes, at about 1.5 s                | mtime changes, size +1         |
| a2                                               | restore                                       | `modify`                                                                          | no                         | yes                                | size −1                        |
| a3 `feeds/fx-single.json`                        | modify, +1 byte                               | `modify`                                                                          | no                         | yes, at about 1.5 s (since #1412)  | mtime changes, size +1         |
| a4 `feeds/__sync-probe.json`                     | create                                        | `create`                                                                          | no                         | yes, at about 1.5 s                | absent, then 14 bytes          |
| a4                                               | modify                                        | `modify`                                                                          | no                         | yes                                | mtime and size change          |
| a4                                               | rename to `__sync-probe-2.json`               | `create` (new path), then `delete` (old path) about 100 ms later; **no `rename`** | no                         | yes, once                          | old path gone                  |
| a4                                               | delete                                        | `delete`, about 100 ms later                                                      | no                         | no                                 | gone                           |
| a4                                               | delete then create, same path, back to back   | one `modify`; no `delete`, no `create`                                            | no                         | yes                                | new size                       |
| a5 `data.json`                                   | write identical bytes                         | `modify` still fires                                                              | no                         | yes                                | mtime changes, size same       |
| b1 `.sync-probe/`                                | create folder, create, modify, rename, delete | **none**                                                                          | no                         | no                                 | `adapter.stat` sees every step |
| c1 `<configDir>/plugins/rss-dashboard/data.json` | modify, byte only (+newline)                  | **none**                                                                          | **yes, once, about 60 ms** | no (same parsed content)           | mtime changes, size +1         |
| c1                                               | modify, different content                     | **none**                                                                          | **yes, once, about 60 ms** | **yes, once, at about 1.6 s**      | mtime and size change          |
| c1                                               | restore                                       | none                                                                              | yes, once                  | yes, once                          | size −1                        |
| c2 `<configDir>/plugins/rss-dashboard/data.json` | plugin save (`forceMetadata`)                 | `raw` only; **no `modify`** in the config folder                                  | no                         | no                                 | pointer rewritten, size −1     |

What the table means:

- **`raw` fires for every case**, including the dot-folder and the bootstrap
  pointer, with the changed path as its only argument (several per operation,
  and the parent folder too). It is the only vault event for a hidden path.
  Nothing in the plugin listens to it today.
- **A rename from outside arrives as `create` plus `delete`**, never `rename`.
  The plugin's `rename` listener and its folder-rename handling therefore do not
  run for a synced rename.
- **A delete-then-create inside one watcher tick collapses to a single `modify`.**
- **The plugin reloads for `data.json`, `user-state.json` and the shards under
  its feeds folder**, 1.5 s after the last event, even when the bytes are
  identical (a5). The first run (#1403) saw no reload for a shard edit (a3);
  since #1412 a synced shard create, modify or rename reloads too. Re-observed
  on the #1424 branch (2026-10-20, same environment): a3 and the a4 create,
  modify, rename and delete-then-create rows each reload once, while a lone
  a4 delete did not reload in that run. The dot-folder (b1) still never does.
- **A reload no longer rewrites `user-state.json` when nothing changed**
  (#1411). The pre-#1400 run saw the reload's temp-file create, delete and
  rename about 50 ms later; the branch rerun left the file byte-identical. The
  plugin still ignores watcher events for 3 s after its own writes, so a
  second external change inside that window is dropped (#1413).
- **`onExternalSettingsChange` is the only signal for the bootstrap pointer**
  (c1): no `vault.on` `modify`/`create` event fires for the config folder,
  only `raw` events. Since #1400 the plugin compares the file with the content
  it last loaded or wrote: different content reloads once through the shared
  1.5 s debounce, and a byte-only change (the +newline row) does not.
- **Obsidian does not call `onExternalSettingsChange` for the plugin's own
  save** (c2): a `forceMetadata` save rewrites the pointer through
  `saveData`, and the callback count stays at zero. The content comparison
  would filter that write anyway, but on 1.14.4 it never arrives.
- The dot-folder never fires a reload on its own; the bootstrap pointer does,
  through the callback. Delays quoted here are for a
  foreground window; a throttled window saw the same events 1 to 2 s later.

**Restore and byte identity.** Every file the probe touched was restored to the
exact bytes it started with, and `rss-dashboard-data/data.json`, all twelve
shards, `user-state.json` and the bootstrap pointer hash identically before and
after. The #1400 branch rerun reported `byteIdentical: true` with no differing
files; #1411 is why `user-state.json` now survives a reload that changed no
article state. A run still leaves the plugin disabled, and the next run enables
it again. Hashes the run prints: `data.json` `958e0b08…`, bootstrap pointer
`530e1b62…`.

**Modeled (#1424):** `MockDataVault` has Obsidian `Events` semantics (`on` returns an `EventRef`, `offref`, `trigger`) and `adapter.stat`. The test-only helpers `externalWrite`, `externalDelete`, `externalRename` and `externalTick` change the adapter's files and fire the rows above: modify, create and delete; a rename as `create` then `delete`; a delete then create inside one `externalTick` as one `modify`; `raw` with the path alone for every change; nothing but `raw` under a dot folder; and, for a plugin stub built with a `manifest.dir`, one `onExternalSettingsChange` for its `data.json` and no `vault.on` event. `obsidian.contract.test.ts` pins each row. The stub's own `modify`/`create`/`delete`/`rename` still fire nothing.

**Unmodeled (documented boundary):** the delays (a rename's `delete` is synchronous, about 100 ms later in Obsidian), the several `raw` events per operation and the parent folder's `raw`, the plugin reload, and folder times in `adapter.stat`.

## Real Sync pass, run 1: delivery between two desktop vaults

**Manual record, not a probe driver.** There is no `.repl` file behind this
section and no `npm run stub:probes` step: it records one attended session
against real Obsidian Sync, and some rows describe plugin behavior and not only
Obsidian API behavior. Spec #1401's Real Sync pass (#1430) is the source of
the request, and `docs/development/real-sync-runbook.md` is the procedure.

**Run:** run 1 of 2 of the first Real Sync pass. **Observed on Obsidian 1.14.4
desktop (Windows 11, 10.0.26200, Electron 43.7.7) on 2026-10-21**, with the
real vault ("Device A") and a second local vault ("Device B") on the same PC,
both connected to the same Sync remote vault. The plugin was 2.7.1 in both, in
the supported sync setup (Shard storage v2 with visible storage folders, the
setup `docs/user/syncing.md` describes), with 13 feeds. Sync stayed running.

**Approval and backup.** The maintainer approved run 1 in chat as: S1 to S4 on
both devices, Sync running, no backup, the test feed deleted at the end. A table
of the vaults by role, the folders and the files to be written was printed
before the first write. The maintainer waived the backup, so **no verified
backup was taken and the restore drill the runbook requires was not run**. That
is a deviation from the runbook, not a pass of its backup rule.

**Method.** Both windows were read over one debug port (the page list at
`/json/list` showed one page per vault, so assumption A1 holds for one PC and
two desktop vaults; `--expect-vault` was set on every call). Edits came from the
plugin's own methods (`updateArticle`, `addFeed`, `editFeed`, `saveSettings`) on
one side. An in-memory logger on each side recorded `vault.on`, `raw`,
`onExternalSettingsChange`, `loadSettings` and adapter writes. The logger wrote
nothing to disk and was removed afterwards. "Delay" below runs from the sender's
write to the receiver's first `adapter.writeBinary` for that wave.

| Scenario                                         | Sender's writes                                  | Receiver's events                                                                                  | Delay  | `onExternalSettingsChange` | Reload                          |
| ------------------------------------------------ | ------------------------------------------------ | -------------------------------------------------------------------------------------------------- | ------ | -------------------------- | ------------------------------- |
| S1 mark read and starred, A to B                 | `user-state.json`                                | `modify`                                                                                           | ~15 s  | no                         | one `loadSettings`, +1.8 s      |
| S2a add feed, A to B                             | one shard created, `data.json`                   | `create` shard, then `modify` `data.json` 0.1 s later                                              | ~95 s  | no                         | one, +1.8 s after the last      |
| S2b rename feed, A to B                          | its shard, `data.json`                           | `modify` shard, then `modify` `data.json` 0.1 s later                                              | ~82 s  | no                         | one, +1.7 s                     |
| S3a mark read and starred, B to A                | `user-state.json`                                | `modify`                                                                                           | ~30 s  | no                         | one, +1.8 s                     |
| S3b add and rename on B (4.6 s apart), B to A    | a shard, `data.json`, another shard, `data.json` | `create` shard, `modify` `data.json`, `modify` second shard inside 0.6 s; one `data.json` delivery | ~82 s  | no                         | one, +2.3 s after the last      |
| S4 bootstrap pointer, A to B (one byte appended) | `<configDir>/plugins/rss-dashboard/data.json`    | `raw` only (four events), **no `create` or `modify`**                                              | ~171 s | **yes, once, 0.7 s later** | no (the content did not change) |
| Cleanup wave, A to B (all of the above undone)   | shards removed, bootstrap, `data.json`, state    | `delete` x2, `modify` shard, `modify` `data.json`, `modify` `user-state.json`, `modify` shard      | ~1 s   | yes (the bootstrap bytes)  | one, +2.1 s after the last      |

What the run shows, for the stub, the simulator and the presets:

- **Sync delivers through the vault adapter, inside Obsidian.** Every delivered
  file shows up as an `adapter.writeBinary` call on the receiver, followed by
  the vault event (`create`, `modify` or `delete`) and `raw`. A rename on the
  sender arrives as paths created and removed, never as a `rename`. The sender's
  own temp-file writes (`user-state.json.tmp`, create, delete, rename) never
  reach the receiver.
- **Sync preserves the sender's mtime and size** on delivered files. A file that
  Sync did not change (the bootstrap pointer rewritten with the same bytes, on
  an unrelated save) was not delivered, so the receiver's mtime stayed older
  than the sender's.
- **Delivery delay varied from about 1 s to about 171 s** for the same kind of
  change, and the status bar said "Fully synced" on both sides while a delivery
  was still pending. "Fully synced" did not mean "delivered". The 1 s of the
  cleanup wave is unexplained.
- **Several writes collapsed into one delivery wave.** Two `data.json` writes by
  S3b arrived as one `modify`. Files within a wave landed 0.1 to 0.6 s apart. In
  the three waves that carried a shard and `data.json` (S2a, S2b, S3b) the shard
  came first. The cleanup wave interleaved shard deletes, the bootstrap pointer,
  a shard, `data.json`, `user-state.json` and another shard. Four multi-file
  waves are too few to claim an order rule, but the `data-first` preset's order
  was not what arrived in any of them.
- **The plugin reloaded once per wave, 1.7 to 2.3 s after the last file**, not
  once per file. `onExternalSettingsChange` never fired for a visible-folder
  file, and only fired for the bootstrap pointer, on the sender (an external
  `fs` write, 0.1 s later) and on the receiver (0.7 s after delivery).
- **Not in this run:** conflicts, and the late-shard, `user-state-late` and
  `empty-newer-wins` scenarios. Those are in run 2.

**New device default (setup finding, #1453).** A vault created from the remote
has "Sync all other types" off. Device B reached "Fully synced" with an empty
`feeds/` folder and no `data.json`, `user-state.json` or shards until that
switch was turned on, and plugin files and the bootstrap pointer arrived only
after "Installed community plugins" was turned on and the plugin-sync consent
was accepted. `docs/user/syncing.md`'s new-device order does not say so.

**Restore.** The cleanup restored article read and starred counts (51 and 5), the
two feed titles, 13 feeds and the bootstrap pointer, whose SHA-256 is again
`0ef5611b…`. Device A and Device B then matched byte for byte: 289 data files,
`main.js`, `manifest.json`, `styles.css` and the bootstrap pointer. Not
restored byte for byte: A's `data.json` is 19766 bytes where it was 19748 before
the run. No test feed or renamed title is left in it. The 18 bytes are Sync
nonces, which are expected and intentional (#1455, closed as wontfix on that
triage); this run did not check them itself.

## Real Sync pass, run 2: conflicts, and plugin behavior on late and empty deliveries

**Run:** run 2 of 2 of the first Real Sync pass, the same two vaults and
environment as run 1, on 2026-10-21.

**Approval and backup.** The maintainer approved run 2 in chat as: three conflict
cases, then late shard, `user-state.json` late and an empty newer `data.json`
last, on both devices, Sync paused as described, no backup. The files were
named in the proposal, but **no separate dry-run printout preceded the writes**.
The maintainer again waived the backup. The destructive scenarios were narrowed
afterwards to Device B only, a subset of what was approved, so they could not
reach Device A or the other synced devices. "Create conflict file" was turned
on in Device B **by the agent, on the maintainer's explicit instruction in
chat**; the runbook otherwise reserves that setting for the maintainer. Device A
stayed on "Automatically merge". Sync was paused and resumed in the Sync pane
and no other Sync setting was changed on Device A.

**Method.** Sync was paused on both vaults, each side edited, Device A was
resumed and left to upload, then Device B was resumed. Device A's upload was
confirmed by the Sync instance reporting no pending changes and "Fully synced".

| Case                                                              | Edits while paused                                                    | Result after both resumed                                                                                                                                                                                                         |
| ----------------------------------------------------------------- | --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1 two different feeds renamed, A then B uploads                  | A renamed feed X (`data.json` and X's shard), B renamed feed Y (same) | **B's `data.json` replaced A's whole file**: A kept Y's new name and lost X's. Each shard arrived by its own path. No key merge, no conflict file in either vault.                                                                |
| C2 the same feed renamed differently; B edited first, A 3 s later | B older by mtime, A newer; A resumed and uploaded first, B second     | **B's version won on both sides, though its mtime was older**, judged by the feed's title in memory on both sides. The shard's final content was not compared. No conflict file in either vault, with the setting on in Device B. |

What this shows:

- **For `data.json` in a visible folder, Sync did not merge keys and made no
  conflict file in two runs.** In both, the device that uploaded last won
  (B), and in C2 that was the device with the older mtime. B was also the only
  device with "Create conflict file" on, so these two runs cannot separate
  "last uploader wins" from other causes, and no run with the order reversed
  was done. That contradicts a "last-modified-wins by mtime" policy in the
  simulator for this file. It leaves Obsidian's documented JSON key merge
  (local keys over remote) unobserved for a visible-folder `data.json`, and it
  was not tested at all for the plugin's bootstrap `data.json` in the config
  folder, which is the file that documentation is about.
- **Conflict-file naming for `.json` is not recorded.** Device B resumed with a
  local edit against a newer server copy in both cases and no conflict file
  appeared, so the setting did not do anything visible for these `.json` files.
  The search was a scan of both vault folders for any file with "conflict" in
  its name after each run. Where Sync would put such a file for a `.json` is not
  known, and no conflict preset should be built from this run.
- **The plugin could not recover the losing edit** (plugin 2.7.1, before any
  fix for #1452). In C1 and C2 the loser had
  already saved. When the winner's file replaced it, the plugin adopted the
  incoming `data.json` as the only copy, so the per-entry merge of #1439 had
  nothing to merge against. A rename made on one device while another saves is
  lost without a message. This is a data-loss path for edits made on two
  devices while apart, filed as #1452.
- **Sync status text moves through `Resumed`, `Indexing...`, `Uploading <path>`
  and `Fully synced`.** Device A took about 8 s from resume to "Fully synced".
  Device B spent about 60 s indexing and about 2 minutes uploading one shard and
  `data.json`.

**Plugin behavior on late and empty deliveries.** These ran on Device B only,
with Sync paused there, so nothing reached Device A or the other devices. The
files were written from inside Obsidian through Node `fs`, with a size and mtime
change each, in the order the `simulate-sync` presets use, on real data (13
feeds, 287 shards). These are plugin behavior under a simulated delivery on
real data, not a delivery by Sync itself. Device B was restored from Device A's
copy of the folder afterwards and matched it byte for byte.

| Scenario                                                         | Observed                                                                                                                                                                            |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| late shard: `data.json` and `user-state.json`, shard 4.8 s later | After the first two: the new feed appears with 0 articles, one reload. After the shard: a second reload, 1 article, with its read and starred state from `user-state.json` applied. |
| `user-state.json` late: `data.json` and shard, then state        | After the first two: the new feed with 1 unread article, one reload. After the state file: a second reload and the article is read and starred.                                     |
| `empty-newer-wins`: a newer `data.json` with no feeds or folders | One reload, 0 feeds and 0 folders in memory and on disk. **No shard was deleted** (287 stayed), `user-state.json` was untouched and the plugin wrote nothing in the following 11 s. |

These match what the simulator and presets assume for `late-shard` and
`user-state-late`. `empty-newer-wins` shows the plugin adopting an empty
`data.json` as the new truth and leaving the shards behind as orphans, which a
later delivery of the full `data.json` restores.

**Restore.** After C1 and C2, feed titles were set back on Device A with
Sync running and Device B converged. Device B was then restored from Device A's
copy after each destructive scenario, by copying Device A's files over it, and
resumed. After the last restore, Device A and Device B matched on all 289 data
files and the bootstrap pointer, and a search found no conflict file in either
vault. After Device B resumed, the Sync instance's server version did not
change, which is one observation that Sync compared content and not mtime. A's
`data.json` is 19783 bytes at the end of the pass, 35 more than before it, which
is the same Sync nonce growth (#1455).

**Not observed.** A conflict on the plugin's bootstrap `data.json` in the config
folder. The shard's final content after C2. Notes (Markdown) conflicts and their
merge, and the documented conflict-file naming for notes. A second vault's use
of a remote-vault slot (A2): the maintainer did not check. A second device on
another machine, the mobile app, and the Sync conflict UI.

**Follow-ups filed from this pass:** #1452 (the lost edit), #1453 (the
new-device steps in `syncing.md`), #1454 (feeding these results back into the
simulator and presets, including that `data-first` order was not observed) and
#1455 (the `data.json` size drift, closed as wontfix: Sync nonces).

## Real Sync pass, run 3: the #1452 build, the bootstrap pointer and a restart

**Run:** run 3 of the Real Sync pass, the same two vaults on the same PC as runs
1 and 2, on 2026-10-21. Device A was the maintainer's vault and Device B the
second desktop vault, both signed in to the same Sync remote, and the iPhone
vault was force-quit by the maintainer for the whole run so it could not write.

**Build.** `origin/dev` at `60af9876`, which includes the #1452 fix (PR #1463):
plugin 2.7.1, `main.js` SHA-256 `bf679f34…`. The maintainer copied it into both
vaults' plugin folders by hand and restarted Obsidian, because plugin sync would
have pushed it to the iPhone. Both vaults then showed the plugin loaded and a
device-local ancestor present. Device A's earlier `main.js` was saved and is to
be restored after the pass.

**Approval and backup.** The maintainer approved the run in chat after the cases
below were listed, and the backup was waived as in runs 1 and 2. Sync was paused
and resumed through the Sync instance (`setPause`), which is the pause button
the Sync pane offers. No other Sync setting was changed.

**Method.** As in run 2: Sync paused on both vaults, each side edited, Device A
resumed and left to upload, then Device B resumed. The Sync instance's `syncLog`
was the delivery signal (`Uploading file`, `Upload complete`, `Accepted`,
`Rejected server change`), because `syncing` stayed `true` for minutes after
uploads had finished and "Fully synced" appeared during transfers.

| Case                                                                  | Edits while paused                                                                                                              | Result                                                                                                                                                                                                                                                    |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1 two different feeds renamed (as run 2)                             | A renamed AI Weekly, B renamed the arXiv feed                                                                                   | **Both renames survived on both sides.** B's `data.json` still replaced A's at the Sync level; A merged it against its ancestor and uploaded the merged file, which B accepted. Hashes of `data.json` matched. No Notice for the merge, no conflict file. |
| C2 the same feed renamed differently; B first, A 3 s later (as run 2) | B edited first, A about 12 s later (the script start-up, not 3 s)                                                               | The delivered value won, as before: both sides ended on B's title. **A showed one Notice, "A change synced from another device replaced an edit made on this device."** B showed none. No conflict file.                                                  |
| Edit vs delete of one test feed                                       | A renamed the feed, B deleted it                                                                                                | **The edit won.** After B's `data.json` reached A, A kept the renamed feed and re-uploaded it; B received it back with A's name and showed the same Notice as in C2. A showed none. 14 feeds on both.                                                     |
| Bootstrap pointer conflict                                            | A added one extra key to `<configDir>/plugins/rss-dashboard/data.json`, B added a different one                                 | **Sync merged the file by key** ("Merging conflicted file", then "Merge successful") on B. Both extra keys survived on both sides, no conflict file, and the plugin kept running with its 14 feeds.                                                       |
| Winner arrives while the loser is closed                              | B renamed the arXiv feed with Sync paused, then its window was closed; A renamed AI Weekly and uploaded; B reopened and resumed | **Both renames survived on both sides.** B's reopened window kept its paused state and its ancestor. No Notice, no conflict file.                                                                                                                         |

What this shows:

- **The #1452 fix did what its design says in these runs.** Different-entry
  edits survive on both devices (C1 and the closed case), the same entry takes
  the delivered value with one Notice on the side that lost it (C2), and an edit
  beats a delete (edit vs delete). The Notice on B in the edit vs delete case
  describes a delete as "an edit", which reads slightly off but is true to the
  design.
- **Sync treats the config-folder pointer differently from the visible-folder
  `data.json`.** The pointer is key-merged by Sync; the visible-folder
  `data.json` is not. The plugin is unaffected either way in this run, but a
  conflicting pointer carrying a real change (for example the storage folder)
  was not tried. Only harmless extra keys were used.
- **The ancestor survived a restart.** Its storage is Obsidian's device-local
  storage, which was the design's assumption; the closed case shows it was still
  there on reopen.
- **Sync's own connection dropped three times** in this run: "Disconnected" on
  A's upload of a new feed and on B's pointer upload, and "Cannot read
  properties of null (reading 'send')" on B's C2 upload. Each left that device's
  uploads stuck until Sync was paused and resumed. This is a Sync client
  behavior and not plugin behavior, but a pass that only watches "Fully synced"
  would have missed it. The simulator has no equivalent.
- **Delivery to the second device is slow and arrives in minute-spaced waves.**
  Uploads from the device that had been idle left within a second of resume, but
  the other device took one to two minutes to download and the merged result
  another one to two minutes to come back.

**Cleanup.** The test feed was deleted and both titles restored on Device A
with Sync running. Device B converged, and Device A and Device B matched on all
289 data files and on the bootstrap pointer, whose probe keys were removed first.
The local feed-fixture server was stopped.

**Not observed.** The plugin's reaction to a pointer conflict that changes a
storage setting. The order-reversed variant of C1 and C2 (B uploading first),
and the case where both uploads are in flight at once. What the iPhone does with
the fixed build. A2 (a second vault's use of a remote-vault slot): the
maintainer did not check the plan page. Conflict-file naming for `.json`, which
no run produced. A second device on another machine.

**Follow-ups.** None filed from this run. The simulator preset work stays with
#1454, which should now also cover the config-folder key merge and the Notice
after an edit loses.

## Real Sync pass, run 4: plugin-folder storage does not reach a second device

**Run:** 2026-12-23, for the last criterion of #2028 (ADR 0056). Two disposable
vaults on one Sync remote, not the maintainer's vault: Device A on Windows
desktop with Obsidian 1.16.2, Device B on an Android 16 emulator with Obsidian
1.15.1. Sync carried the plugin files.

**Build.** `origin/dev` at `c0804093` (3.0.0-dev).

**Steps.** With RSS Dashboard off on both devices, every file it had written was
deleted on A, and Sync removed the same files from B. RSS Dashboard was then
turned on for A only, as a new install with the default storage, and two feeds
with three articles each were added.

**Observed.**

- A wrote `data/data.json`, `data/user-state.json` and two files in
  `data/feeds/` inside its plugin folder, next to the small top-level
  `data.json`.
- After 35 s, B's plugin folder held only `data.json`, `main.js`,
  `manifest.json` and `styles.css`. It had no `data/` folder.
- A's Sync log shows an upload of the plugin's top-level `data.json` and no
  entry for any file under `data/`.
- B's `data.json` was A's pointer, unchanged: `vault-location`, with the folder
  `.obsidian/plugins/rss-dashboard/data`.
- With RSS Dashboard turned on, B showed the "This device has no feed data"
  banner (#2034).
- After both storage locations on A were moved to visible folders, as
  [Sync across devices](../../docs/user/how-to/Sync-across-devices.md)
  describes, the four storage files reached B within seconds and both devices
  listed the same feeds and articles.

This confirms the earlier reading of the app code: Sync carries only the four
top-level files of a plugin folder, never a subfolder.

**Not observed.** A physical phone, iOS, and sync tools other than Obsidian Sync.
