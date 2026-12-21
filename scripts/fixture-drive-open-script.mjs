// The renderer script that asks a just-launched Obsidian to open a vault.
//
// `doctor --launch` returns once starter.html has committed, so the first eval
// can land while the page is still loading and `window.electron` is not
// installed yet. The script waits for it instead of throwing (#2060). It runs
// through `Runtime.evaluate` in replMode, which allows top-level `await`.

/** Longest the script waits for `window.electron`, in milliseconds. */
export const ELECTRON_WAIT_MS = 10000;
const ELECTRON_POLL_MS = 25;

/** The `eval` script that opens `vault` (an absolute path) in the app. */
export function buildOpenScript(vault) {
  return `const waitStart = Date.now();
while (!(window.electron && window.electron.ipcRenderer)) {
  if (Date.now() - waitStart > ${ELECTRON_WAIT_MS}) {
    throw new Error("window.electron was not available after ${ELECTRON_WAIT_MS} ms; the app window did not finish loading");
  }
  await new Promise((resolve) => setTimeout(resolve, ${ELECTRON_POLL_MS}));
}
const opened = window.electron.ipcRenderer.sendSync("vault-open", ${JSON.stringify(vault.replace(/\\/g, "/"))}, false);
if (opened !== true) throw new Error("vault-open failed: " + String(opened));
opened;`;
}
