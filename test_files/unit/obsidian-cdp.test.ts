import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { execPath } from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createContext, runInContext, runInNewContext } from "node:vm";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  CANVASES,
  CdpError,
  DEFAULT_PORTS,
  LAYOUT_BREAKPOINTS,
  assessCompanionTarget,
  assessVaultOwnership,
  assertWebSocket,
  assertClickGuard,
  assertDashboardGuard,
  assertEnablePluginGuard,
  assertPluginBuildGuard,
  assertNoticesGuard,
  buildDashboardScript,
  buildEnablePluginScript,
  buildEnableSequenceScript,
  buildNoticesScript,
  buildPluginEnabledProbeScript,
  enablePlugin,
  openDashboard,
  readNotices,
  formatNotices,
  buildPluginBuildScript,
  buildPrepareScript,
  choosePort,
  connect,
  clickElement,
  convergeWindowSize,
  touchQuerySummary,
  describeViewport,
  focusResultError,
  focusScript,
  focusTarget,
  isObsidianVaultTarget,
  normalizeVaultPath,
  parseArgs,
  parseBatch,
  parseCanvasSpec,
  parseDevToolsActivePort,
  parseKeySpec,
  parseSettingsTitle,
  parseShotArgs,
  pollUntilReady,
  renderValue,
  runningVersionFromProbe,
  selectSettingsTarget,
  selectSettingsTargets,
  selectStarterTargets,
  selectTarget,
  summarizeAxNode,
  summarizeAxQuery,
  vaultBasename,
} from "../../scripts/obsidian-cdp.mjs";

const noEnv = {};

const SETTINGS_TITLE = "Settings - .fixture-vault - Obsidian 1.14.0";
const FIXTURE_VAULT = "C:\\work\\rss\\.fixture-vault";

function page(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: "page-1",
    type: "page",
    title: "Obsidian",
    url: "app://obsidian.md/index.html",
    webSocketDebuggerUrl: "ws://localhost:9333/devtools/page/page-1",
    ...overrides,
  };
}

/** A WebSocket stand-in that lets a test drive open/message/close by hand. */
class FakeSocket {
  static last: FakeSocket | undefined;

  listeners = new Map<string, Array<(event: unknown) => void>>();
  sent: Array<Record<string, unknown>> = [];

  constructor() {
    FakeSocket.last = this;
  }

  addEventListener(type: string, listener: (event: unknown) => void): void {
    const listeners = this.listeners.get(type) ?? [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }

  emit(type: string, event: unknown = {}): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }

  send(data: string): void {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }

  close(): void {
    this.emit("close");
  }
}

function connectWithFakeSocket(timeoutMs: number) {
  const connection = connect("ws://example", {
    WebSocketImpl: FakeSocket as unknown as typeof WebSocket,
    timeoutMs,
  });
  const socket = FakeSocket.last;
  if (!socket) throw new Error("the fake socket was not created");
  return { connection, socket };
}

describe("obsidian-cdp parseArgs", () => {
  it("defaults to the common debug ports and localhost", () => {
    const options = parseArgs(["targets"], noEnv);
    expect(options.command).toBe("targets");
    expect(options.args).toEqual([]);
    expect(options.ports).toEqual(DEFAULT_PORTS);
    expect(options.host).toBe("localhost");
    expect(options.target).toBeUndefined();
    expect(options.expectVault).toBeUndefined();
    expect(options.profile).toBeUndefined();
    expect(options.waitMs).toBe(0);
    expect(options.json).toBe(false);
    expect(options.help).toBe(false);
  });

  it("reads the command and its positional arguments", () => {
    const evalOptions = parseArgs(["eval", "probe.js"], noEnv);
    expect(evalOptions.command).toBe("eval");
    expect(evalOptions.args).toEqual(["probe.js"]);
    expect(parseArgs(["shot", "out.png"], noEnv).args).toEqual(["out.png"]);
  });

  it("keeps - as a stdin argument", () => {
    expect(parseArgs(["eval", "-"], noEnv).args).toEqual(["-"]);
  });

  it("treats batch as a synonym for repl", () => {
    expect(parseArgs(["batch", "steps.txt"], noEnv).command).toBe("repl");
    expect(parseArgs(["batch"], noEnv).command).toBe("repl");
  });

  it("accepts --port in both forms and pins a single port", () => {
    expect(parseArgs(["--port", "9333", "targets"], noEnv).ports).toEqual([
      9333,
    ]);
    expect(parseArgs(["--port=9333", "targets"], noEnv).ports).toEqual([9333]);
  });

  it("falls back to CDP_PORT, and lets --port win", () => {
    expect(parseArgs(["targets"], { CDP_PORT: "9334" }).ports).toEqual([9334]);
    expect(
      parseArgs(["--port", "9333", "targets"], { CDP_PORT: "9334" }).ports,
    ).toEqual([9333]);
  });

  it("reads the target selector from the flag or CDP_TARGET", () => {
    expect(parseArgs(["--target", "Settings", "targets"], noEnv).target).toBe(
      "Settings",
    );
    expect(parseArgs(["--target=Settings", "targets"], noEnv).target).toBe(
      "Settings",
    );
    expect(parseArgs(["targets"], { CDP_TARGET: "Settings" }).target).toBe(
      "Settings",
    );
  });

  it("reads the host and the json flag", () => {
    expect(parseArgs(["--host", "127.0.0.1", "targets"], noEnv).host).toBe(
      "127.0.0.1",
    );
    expect(parseArgs(["--json", "targets"], noEnv).json).toBe(true);
  });

  it("reads the vault expectation, profile, and wait in both forms", () => {
    const spaced = parseArgs(
      [
        "--expect-vault",
        "C:\\vault",
        "--profile",
        "C:\\profile",
        "--wait",
        "5000",
        "eval",
        "probe.js",
      ],
      noEnv,
    );
    expect(spaced.expectVault).toBe("C:\\vault");
    expect(spaced.profile).toBe("C:\\profile");
    expect(spaced.waitMs).toBe(5000);

    const equals = parseArgs(
      [
        "--expect-vault=C:\\vault",
        "--profile=C:\\profile",
        "--wait=0",
        "targets",
      ],
      noEnv,
    );
    expect(equals.expectVault).toBe("C:\\vault");
    expect(equals.profile).toBe("C:\\profile");
    expect(equals.waitMs).toBe(0);
  });

  it("falls back to CDP_EXPECT_VAULT, CDP_PROFILE, and CDP_WAIT", () => {
    const options = parseArgs(["targets"], {
      CDP_EXPECT_VAULT: "C:\\vault",
      CDP_PROFILE: "C:\\profile",
      CDP_WAIT: "250",
    });
    expect(options.expectVault).toBe("C:\\vault");
    expect(options.profile).toBe("C:\\profile");
    expect(options.waitMs).toBe(250);
  });

  it("rejects bad ownership and wait values", () => {
    expect(() => parseArgs(["--wait", "-1", "targets"], noEnv)).toThrow(
      CdpError,
    );
    expect(() => parseArgs(["--wait", "soon", "targets"], noEnv)).toThrow(
      CdpError,
    );
    expect(() => parseArgs(["--expect-vault", "", "targets"], noEnv)).toThrow(
      CdpError,
    );
    expect(() => parseArgs(["--profile", "", "targets"], noEnv)).toThrow(
      CdpError,
    );
    expect(() => parseArgs(["targets"], { CDP_WAIT: "x" })).toThrow(CdpError);
  });

  it("reads --settings and the open-settings command", () => {
    expect(parseArgs(["eval", "probe.js"], noEnv).settings).toBe(false);
    expect(parseArgs(["--settings", "eval", "probe.js"], noEnv).settings).toBe(
      true,
    );
    const open = parseArgs(["open-settings", "rss-dashboard"], noEnv);
    expect(open.command).toBe("open-settings");
    expect(open.args).toEqual(["rss-dashboard"]);
  });

  it("rejects --settings where it has no meaning", () => {
    expect(() => parseArgs(["--settings", "targets"], noEnv)).toThrow(CdpError);
    expect(() =>
      parseArgs(["--settings", "open-settings", "rss-dashboard"], noEnv),
    ).toThrow(CdpError);
    expect(() =>
      parseArgs(["--settings", "--target", "x", "eval", "p.js"], noEnv),
    ).toThrow(CdpError);
    expect(() => parseArgs(["open-settings"], noEnv)).toThrow(CdpError);
  });

  it("reads the prepare-vault command and its keep flags", () => {
    const prep = parseArgs(["prepare-vault"], noEnv);
    expect(prep.command).toBe("prepare-vault");
    expect(prep.keepSettings).toBe(false);
    expect(prep.keepLeft).toBe(false);
    expect(
      parseArgs(["--keep-settings", "prepare-vault"], noEnv).keepSettings,
    ).toBe(true);
    expect(parseArgs(["--keep-left", "prepare-vault"], noEnv).keepLeft).toBe(
      true,
    );
  });

  it("rejects prepare-vault misuse", () => {
    expect(() => parseArgs(["prepare-vault", "extra"], noEnv)).toThrow(
      CdpError,
    );
    expect(() => parseArgs(["--settings", "prepare-vault"], noEnv)).toThrow(
      CdpError,
    );
    expect(() => parseArgs(["--keep-settings", "eval", "p.js"], noEnv)).toThrow(
      CdpError,
    );
    expect(() => parseArgs(["--keep-left", "targets"], noEnv)).toThrow(
      CdpError,
    );
  });

  it("reads the enable-plugin command", () => {
    const options = parseArgs(["enable-plugin"], noEnv);
    expect(options.command).toBe("enable-plugin");
    expect(options.args).toEqual([]);
  });

  it("rejects enable-plugin misuse", () => {
    expect(() => parseArgs(["enable-plugin", "extra"], noEnv)).toThrow(
      CdpError,
    );
    expect(() => parseArgs(["--settings", "enable-plugin"], noEnv)).toThrow(
      CdpError,
    );
  });

  it("reads the read-only plugin-build command", () => {
    const options = parseArgs(["plugin-build"], noEnv);
    expect(options.command).toBe("plugin-build");
    expect(options.args).toEqual([]);
  });

  it("rejects plugin-build misuse", () => {
    expect(() => parseArgs(["plugin-build", "extra"], noEnv)).toThrow(CdpError);
    expect(() => parseArgs(["--settings", "plugin-build"], noEnv)).toThrow(
      CdpError,
    );
  });

  it("reads the shot command's optional --focus selector", () => {
    expect(parseArgs(["shot", "out.png"], noEnv).focus).toBeUndefined();
    expect(
      parseArgs(["shot", "out.png", "--focus", ".episode-row"], noEnv),
    ).toMatchObject({
      command: "shot",
      args: ["out.png"],
      focus: ".episode-row",
    });
    expect(
      parseArgs(["shot", "out.png", "--focus=.episode-row"], noEnv).focus,
    ).toBe(".episode-row");
    expect(
      parseArgs(["--focus", ".episode-row", "shot", "out.png"], noEnv).focus,
    ).toBe(".episode-row");
  });

  it("rejects --focus without a selector, or outside shot", () => {
    expect(() => parseArgs(["shot", "out.png", "--focus"], noEnv)).toThrow(
      /--focus needs a value/,
    );
    expect(() => parseArgs(["shot", "out.png", "--focus="], noEnv)).toThrow(
      /--focus needs a value/,
    );
    expect(() => parseArgs(["--focus", "", "shot", "out.png"], noEnv)).toThrow(
      /--focus needs a value/,
    );
    expect(() => parseArgs(["targets", "--focus", ".x"], noEnv)).toThrow(
      /shot command only/,
    );
    expect(() => parseArgs(["repl", "--focus", ".x"], noEnv)).toThrow(/@shot/);
  });

  it("recognises help", () => {
    expect(parseArgs(["--help"], noEnv).help).toBe(true);
    expect(parseArgs(["-h"], noEnv).help).toBe(true);
    expect(parseArgs(["help"], noEnv).help).toBe(true);
  });

  it("lets --help win over a command and its arity check", () => {
    expect(parseArgs(["eval", "--help"], noEnv).help).toBe(true);
    expect(parseArgs(["shot", "--help"], noEnv).help).toBe(true);
    expect(parseArgs(["targets", "extra", "--help"], noEnv).help).toBe(true);
  });

  it("rejects bad usage", () => {
    expect(() => parseArgs([], noEnv)).toThrow(CdpError);
    expect(() => parseArgs(["--nope"], noEnv)).toThrow(CdpError);
    expect(() => parseArgs(["frobnicate"], noEnv)).toThrow(CdpError);
    expect(() => parseArgs(["--port"], noEnv)).toThrow(CdpError);
    expect(() => parseArgs(["--port", "abc", "targets"], noEnv)).toThrow(
      CdpError,
    );
    expect(() => parseArgs(["--port", "70000", "targets"], noEnv)).toThrow(
      CdpError,
    );
    expect(() => parseArgs(["--host", "", "targets"], noEnv)).toThrow(CdpError);
    expect(() => parseArgs(["eval"], noEnv)).toThrow(CdpError);
    expect(() => parseArgs(["shot"], noEnv)).toThrow(CdpError);
    expect(() => parseArgs(["repl", "a", "b"], noEnv)).toThrow(CdpError);
    expect(() => parseArgs(["targets", "extra"], noEnv)).toThrow(CdpError);
    expect(() => parseArgs(["targets"], { CDP_PORT: "abc" })).toThrow(CdpError);
  });
});

describe("obsidian-cdp selectTarget", () => {
  it("prefers the Obsidian app window over other pages", () => {
    const picked = selectTarget(
      [
        page({
          id: "devtools",
          title: "DevTools",
          url: "devtools://devtools/bundled/inspector.html",
        }),
        page({ id: "main", title: "Obsidian" }),
      ],
      {},
    );
    expect(picked.id).toBe("main");
  });

  it("selects a window by a case-insensitive title substring", () => {
    const picked = selectTarget(
      [
        page({ id: "main", title: "Obsidian" }),
        page({
          id: "settings",
          title: "Settings - RSS Dashboard",
          url: "app://obsidian.md/settings.html",
        }),
      ],
      { title: "settings" },
    );
    expect(picked.id).toBe("settings");
  });

  it("refuses to guess between several windows matching the same title text", () => {
    expect(() =>
      selectTarget(
        [
          page({ id: "a", title: "Obsidian - vault one" }),
          page({ id: "b", title: "Obsidian - vault two" }),
        ],
        { title: "obsidian" },
      ),
    ).toThrow(CdpError);
  });

  it("ignores targets that cannot be connected to", () => {
    const picked = selectTarget(
      [
        page({
          id: "worker",
          type: "service_worker",
          webSocketDebuggerUrl: undefined,
        }),
        page({ id: "main" }),
      ],
      {},
    );
    expect(picked.id).toBe("main");
  });

  it("falls back to the only page target", () => {
    const picked = selectTarget(
      [page({ id: "only", url: "https://example.com/" })],
      {},
    );
    expect(picked.id).toBe("only");
  });

  it("prefers a real vault window over the picker", () => {
    const picked = selectTarget(
      [
        page({
          id: "picker",
          title: "Obsidian",
          url: "app://obsidian.md/starter.html",
        }),
        page({
          id: "vault",
          title: "Obsidian",
          url: "app://obsidian.md/index.html",
        }),
      ],
      {},
    );
    expect(picked.id).toBe("vault");
  });

  it("does not silently pick the picker while other pages are open", () => {
    expect(() =>
      selectTarget(
        [
          page({ id: "picker", url: "app://obsidian.md/starter.html" }),
          page({ id: "settings", url: "about:blank" }),
        ],
        {},
      ),
    ).toThrow(CdpError);
  });

  it("reports the available titles when the requested one is missing", () => {
    expect(() =>
      selectTarget([page({ id: "main", title: "Obsidian" })], {
        title: "Settings",
      }),
    ).toThrow(/Obsidian/);
  });

  it("refuses to guess between several non-Obsidian pages", () => {
    expect(() =>
      selectTarget(
        [
          page({ id: "a", title: "A", url: "https://a.example/" }),
          page({ id: "b", title: "B", url: "https://b.example/" }),
        ],
        {},
      ),
    ).toThrow(CdpError);
  });

  it("throws when there is no page target", () => {
    expect(() => selectTarget([], {})).toThrow(CdpError);
  });
});

describe("obsidian-cdp --url-prefix (Android WebView)", () => {
  const android = page({
    id: "android",
    title: "RSS dashboard - Obsidian",
    url: "http://localhost/",
  });

  it("reads --url-prefix and CDP_URL_PREFIX, and defaults to none", () => {
    expect(parseArgs(["targets"], noEnv).urlPrefix).toBeUndefined();
    expect(
      parseArgs(["--url-prefix", "http://localhost", "targets"], noEnv)
        .urlPrefix,
    ).toBe("http://localhost");
    expect(
      parseArgs(["targets"], { CDP_URL_PREFIX: "http://localhost" }).urlPrefix,
    ).toBe("http://localhost");
    expect(() => parseArgs(["--url-prefix", "targets"], noEnv)).toThrow(
      CdpError,
    );
  });

  it("selects the Android page by url prefix", () => {
    const picked = selectTarget(
      [page({ id: "blank", title: "", url: "about:blank" }), android],
      { urlPrefix: "http://localhost" },
    );
    expect(picked.id).toBe("android");
  });

  it("ignores the Android url without a prefix, as before", () => {
    expect(() =>
      selectTarget(
        [page({ id: "blank", title: "", url: "about:blank" }), android],
        {},
      ),
    ).toThrow(CdpError);
    expect(isObsidianVaultTarget({ url: "http://localhost/" })).toBe(false);
  });

  it("replaces the Obsidian prefix rather than adding to it", () => {
    const picked = selectTarget([page({ id: "desktop" }), android], {
      urlPrefix: "http://localhost",
    });
    expect(picked.id).toBe("android");
  });

  it("still handles a Settings about:blank page beside the vault", () => {
    const picked = selectTarget(
      [
        page({
          id: "settings",
          title: "Settings - Vault - Obsidian 1.14.0",
          url: "about:blank",
        }),
        android,
      ],
      { urlPrefix: "http://localhost" },
    );
    expect(picked.id).toBe("android");
    expect(
      isObsidianVaultTarget({ url: "about:blank" }, "http://localhost"),
    ).toBe(false);
  });

  it("chooses the port holding the Android page", () => {
    const chosen = choosePort(
      [
        { port: 9222, pages: [page({ id: "chrome", url: "https://a.test/" })] },
        { port: 9444, pages: [android] },
      ],
      "http://localhost",
    );
    expect(chosen.port).toBe(9444);
  });

  it("accepts the Android page as the vault window for ownership", () => {
    const result = assessVaultOwnership({
      targetUrl: "http://localhost/",
      vaultPath: "/storage/emulated/0/Vault",
      expectedVault: "/storage/emulated/0/Vault",
      urlPrefix: "http://localhost",
    });
    expect(result.ok).toBe(true);
  });
});

describe("obsidian-cdp choosePort", () => {
  it("prefers a port with an Obsidian window over an earlier other app", () => {
    const chosen = choosePort([
      {
        port: 9222,
        pages: [page({ id: "chrome", url: "https://example.com/" })],
      },
      { port: 9333, pages: [page({ id: "obsidian" })] },
    ]);
    expect(chosen.port).toBe(9333);
  });

  it("falls back to the first reachable port when none is Obsidian", () => {
    const chosen = choosePort([
      {
        port: 9222,
        pages: [page({ id: "chrome", url: "https://example.com/" })],
      },
    ]);
    expect(chosen.port).toBe(9222);
  });

  it("returns undefined when no port is reachable", () => {
    expect(choosePort([])).toBeUndefined();
  });

  it("prefers a real vault port over a picker-only port", () => {
    const chosen = choosePort([
      {
        port: 9333,
        pages: [page({ id: "picker", url: "app://obsidian.md/starter.html" })],
      },
      {
        port: 9334,
        pages: [page({ id: "vault", url: "app://obsidian.md/index.html" })],
      },
    ]);
    expect(chosen.port).toBe(9334);
  });
});

describe("obsidian-cdp vault ownership", () => {
  it("accepts the expected vault, ignoring case and separators", () => {
    const result = assessVaultOwnership({
      targetUrl: "app://obsidian.md/index.html",
      vaultPath: "C:\\Work\\Vault\\",
      expectedVault: "c:/work/vault",
    });
    expect(result.ok).toBe(true);
    expect(result.code).toBe("ok");
  });

  it("refuses a different vault and names the one it found", () => {
    const result = assessVaultOwnership({
      targetUrl: "app://obsidian.md/index.html",
      vaultPath: "C:\\other\\worktree\\.fixture-vault",
      expectedVault: "C:\\mine\\.fixture-vault",
    });
    expect(result.ok).toBe(false);
    expect(result.code).toBe("mismatch");
    expect(result.message).toContain("C:\\other\\worktree\\.fixture-vault");
    expect(result.message).toContain("--port");
  });

  it("refuses the vault picker, which has no vault", () => {
    const result = assessVaultOwnership({
      targetUrl: "app://obsidian.md/starter.html",
      vaultPath: undefined,
      expectedVault: "C:\\mine\\.fixture-vault",
    });
    expect(result.ok).toBe(false);
    expect(result.code).toBe("not-a-vault");
    expect(result.message).toContain("starter.html");
  });

  it("refuses a vault window whose path is missing", () => {
    const result = assessVaultOwnership({
      targetUrl: "app://obsidian.md/index.html",
      vaultPath: undefined,
      expectedVault: "C:\\mine",
    });
    expect(result.ok).toBe(false);
    expect(result.code).toBe("no-vault");
  });

  it("has no opinion without an expectation (backward compatible)", () => {
    const result = assessVaultOwnership({
      targetUrl: "app://obsidian.md/starter.html",
      vaultPath: undefined,
    });
    expect(result.ok).toBe(true);
    expect(result.code).toBe("no-expectation");
  });

  it("recognises only the vault window, not the picker or other urls", () => {
    expect(isObsidianVaultTarget({ url: "app://obsidian.md/index.html" })).toBe(
      true,
    );
    expect(
      isObsidianVaultTarget({ url: "app://obsidian.md/starter.html" }),
    ).toBe(false);
    expect(isObsidianVaultTarget({ url: "about:blank" })).toBe(false);
    expect(isObsidianVaultTarget({ url: "https://example.com/" })).toBe(false);
  });

  it("normalises Windows paths for comparison", () => {
    expect(normalizeVaultPath("C:\\Vault\\")).toBe("c:/vault");
    expect(normalizeVaultPath("c:/vault")).toBe("c:/vault");
    expect(normalizeVaultPath("  ")).toBeUndefined();
    expect(normalizeVaultPath(undefined)).toBeUndefined();
  });
});

describe("obsidian-cdp companion Settings target", () => {
  const settingsPage = (overrides: Record<string, unknown> = {}) =>
    page({
      id: "settings",
      title: SETTINGS_TITLE,
      url: "about:blank",
      ...overrides,
    });

  it("reads the vault name and version from the Settings title", () => {
    expect(parseSettingsTitle(SETTINGS_TITLE)).toEqual({
      vaultName: ".fixture-vault",
      version: "1.14.0",
    });
    expect(
      parseSettingsTitle("Settings - My - Vault - Obsidian 1.14.0")?.vaultName,
    ).toBe("My - Vault");
    expect(parseSettingsTitle("Obsidian")).toBeUndefined();
    expect(parseSettingsTitle("Settings - RSS Dashboard")).toBeUndefined();
    expect(parseSettingsTitle(undefined)).toBeUndefined();
  });

  it("takes the vault name from the last path segment, ignoring case", () => {
    expect(vaultBasename("C:\\Work\\.Fixture-Vault\\")).toBe(".fixture-vault");
    expect(vaultBasename("/home/me/vault")).toBe("vault");
    expect(vaultBasename("  ")).toBeUndefined();
  });

  it("accepts the Settings window of the expected vault on a pinned port", () => {
    const result = assessCompanionTarget({
      target: settingsPage(),
      expectedVault: FIXTURE_VAULT,
      pinned: true,
    });
    expect(result.ok).toBe(true);
    expect(result.code).toBe("ok");
  });

  it("refuses a Settings window that names another vault", () => {
    const result = assessCompanionTarget({
      target: settingsPage({
        title: "Settings - Personal - Obsidian 1.14.0",
      }),
      expectedVault: FIXTURE_VAULT,
      pinned: true,
    });
    expect(result.ok).toBe(false);
    expect(result.code).toBe("wrong-vault");
    expect(result.message).toContain("Personal");
  });

  it("refuses the Settings window when the port is not pinned by --profile", () => {
    const result = assessCompanionTarget({
      target: settingsPage(),
      expectedVault: FIXTURE_VAULT,
      pinned: false,
    });
    expect(result.ok).toBe(false);
    expect(result.code).toBe("unpinned");
    expect(result.message).toContain("--profile");
  });

  it("refuses the Settings window without an expected vault", () => {
    const result = assessCompanionTarget({
      target: settingsPage(),
      expectedVault: undefined,
      pinned: true,
    });
    expect(result.ok).toBe(false);
    expect(result.code).toBe("no-expectation");
    expect(result.message).toContain("--expect-vault");
  });

  it("refuses a page that is not titled as a Settings window", () => {
    const result = assessCompanionTarget({
      target: page({ title: "Some page", url: "about:blank" }),
      expectedVault: FIXTURE_VAULT,
      pinned: true,
    });
    expect(result.ok).toBe(false);
    expect(result.code).toBe("not-settings");
  });

  it("refuses a Settings-titled page that is not about:blank", () => {
    const result = assessCompanionTarget({
      target: settingsPage({ url: "https://evil.example/" }),
      expectedVault: FIXTURE_VAULT,
      pinned: true,
    });
    expect(result.ok).toBe(false);
    expect(result.code).toBe("not-settings");
  });

  it("selects the matching Settings window among the open pages", () => {
    const picked = selectSettingsTarget(
      [page({ id: "vault" }), settingsPage()],
      { expectedVault: FIXTURE_VAULT, pinned: true },
    );
    expect(picked.ok).toBe(true);
    expect(picked.target?.id).toBe("settings");
  });

  it("reports that no Settings window is open yet", () => {
    const picked = selectSettingsTarget([page({ id: "vault" })], {
      expectedVault: FIXTURE_VAULT,
      pinned: true,
    });
    expect(picked.ok).toBe(false);
    expect(picked.code).toBe("none-open");
  });

  it("refuses to pick when only another vault's Settings window is open", () => {
    const picked = selectSettingsTarget(
      [
        page({ id: "vault" }),
        settingsPage({ title: "Settings - Personal - Obsidian 1.14.0" }),
      ],
      { expectedVault: FIXTURE_VAULT, pinned: true },
    );
    expect(picked.ok).toBe(false);
    expect(picked.code).toBe("wrong-vault");
  });

  it("refuses to pick on an unpinned port even when the name matches", () => {
    const picked = selectSettingsTarget(
      [page({ id: "vault" }), settingsPage()],
      {
        expectedVault: FIXTURE_VAULT,
        pinned: false,
      },
    );
    expect(picked.ok).toBe(false);
    expect(picked.code).toBe("unpinned");
  });
});

describe("obsidian-cdp prepare-vault", () => {
  const starterPage = (overrides: Record<string, unknown> = {}) =>
    page({
      id: "picker",
      title: "Obsidian",
      url: "app://obsidian.md/starter.html",
      ...overrides,
    });
  const settingsPage = (overrides: Record<string, unknown> = {}) =>
    page({
      id: "settings",
      title: SETTINGS_TITLE,
      url: "about:blank",
      ...overrides,
    });

  it("finds the vault-picker windows and ignores the vault", () => {
    const pickers = selectStarterTargets([
      page({ id: "vault" }),
      starterPage(),
      page({ id: "other", url: "https://example.com/" }),
    ]);
    expect(pickers.map((target) => target.id)).toEqual(["picker"]);
  });

  it("finds every Settings window of the expected vault", () => {
    const found = selectSettingsTargets(
      [
        page({ id: "vault" }),
        settingsPage(),
        settingsPage({ id: "settings-2" }),
        settingsPage({
          id: "foreign",
          title: "Settings - Personal - Obsidian 1.14.0",
        }),
      ],
      { expectedVault: FIXTURE_VAULT },
    );
    expect(found.map((target) => target.id)).toEqual([
      "settings",
      "settings-2",
    ]);
  });

  it("finds no Settings windows on an unpinned port", () => {
    expect(
      selectSettingsTargets([settingsPage()], {
        expectedVault: FIXTURE_VAULT,
        pinned: false,
      }),
    ).toEqual([]);
  });

  it("builds a script that closes Settings and collapses the panes", () => {
    const script = buildPrepareScript();
    expect(script).toContain("app.setting.close()");
    expect(script).toContain("leftSplit?.collapse");
    expect(script).toContain("rightSplit?.collapse");
  });

  it("leaves a surface alone when its keep flag is set", () => {
    const keepSettings = buildPrepareScript({ keepSettings: true });
    expect(keepSettings).not.toContain("app.setting.close()");
    expect(keepSettings).toContain("leftSplit?.collapse");

    const keepLeft = buildPrepareScript({ keepLeft: true });
    expect(keepLeft).toContain("app.setting.close()");
    expect(keepLeft).not.toContain("collapse");
  });
});

describe("obsidian-cdp enable-plugin", () => {
  it("requires a vault expectation and a pinned profile", () => {
    expect(() =>
      assertEnablePluginGuard({ expectVault: FIXTURE_VAULT }, false),
    ).toThrow(/pass --profile/);
    expect(() => assertEnablePluginGuard({ expectVault: "" }, true)).toThrow(
      /pass --expect-vault/,
    );
    expect(() =>
      assertEnablePluginGuard({ expectVault: FIXTURE_VAULT }, true),
    ).not.toThrow();
  });

  it("does not start a second plugin load after trusting the vault", () => {
    const trust = {
      textContent: "Trust author and enable plugins",
      click: vi.fn(),
    };
    const app = {
      plugins: {
        plugins: {},
        setEnable: vi.fn(),
        loadManifests: vi.fn(),
        enablePluginAndSave: vi.fn(),
      },
    };
    const document = { querySelectorAll: () => [trust] };

    const result = runInNewContext(buildEnablePluginScript(), {
      app,
      document,
    });

    expect(trust.click).toHaveBeenCalledOnce();
    expect(app.plugins.setEnable).not.toHaveBeenCalled();
    expect(app.plugins.loadManifests).not.toHaveBeenCalled();
    expect(app.plugins.enablePluginAndSave).not.toHaveBeenCalled();
    expect(result.trustClicked).toBe(true);
  });

  it("turns community plugins on and enables ours when no trust prompt is open", () => {
    const script = buildEnablePluginScript();
    expect(script).toContain("app.plugins.setEnable(true)");
    expect(script).toContain("app.plugins.loadManifests()");
    expect(script).toContain('enablePluginAndSave("rss-dashboard")');
    expect(script).toContain('Boolean(app.plugins.plugins["rss-dashboard"])');
    // evaluate does not await a promise in repl mode, so the result is sync.
    expect(script).toContain("return { enabled: enabled() };");
  });

  it("leaves the Settings window for prepare-vault to close", () => {
    expect(buildEnablePluginScript()).not.toContain("app.setting.close()");
  });

  it("records a rejection from the enable sequence instead of swallowing it", async () => {
    const window: Record<string, unknown> = {};
    const app = {
      plugins: {
        plugins: {},
        setEnable: vi.fn(),
        loadManifests: vi.fn().mockRejectedValue(new Error("manifest boom")),
        enablePluginAndSave: vi.fn(),
      },
    };
    runInNewContext(buildEnablePluginScript(), {
      app,
      window,
      document: { querySelectorAll: () => [] },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(window.__rssCdpEnableError).toMatch(/manifest boom/);
  });

  it("follow-up sequence runs when the plugin is still absent", async () => {
    const app = {
      plugins: {
        plugins: {},
        setEnable: vi.fn(),
        loadManifests: vi.fn(),
        enablePluginAndSave: vi.fn(),
      },
    };
    const result = runInNewContext(buildEnableSequenceScript(), {
      app,
      window: {},
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(result.enabled).toBe(false);
    expect(app.plugins.setEnable).toHaveBeenCalledWith(true);
    expect(app.plugins.loadManifests).toHaveBeenCalledOnce();
    expect(app.plugins.enablePluginAndSave).toHaveBeenCalledWith(
      "rss-dashboard",
    );
  });

  it("follow-up sequence does nothing when the plugin already loaded", async () => {
    const app = {
      plugins: {
        plugins: { "rss-dashboard": {} },
        setEnable: vi.fn(),
        loadManifests: vi.fn(),
        enablePluginAndSave: vi.fn(),
      },
    };
    const result = runInNewContext(buildEnableSequenceScript(), {
      app,
      window: {},
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(result.enabled).toBe(true);
    expect(app.plugins.setEnable).not.toHaveBeenCalled();
    expect(app.plugins.loadManifests).not.toHaveBeenCalled();
    expect(app.plugins.enablePluginAndSave).not.toHaveBeenCalled();
  });

  it("follow-up sequence waits while this harness's own sequence is running", async () => {
    const app = {
      plugins: {
        plugins: {},
        setEnable: vi.fn(),
        loadManifests: vi.fn(),
        enablePluginAndSave: vi.fn(),
      },
    };
    runInNewContext(buildEnableSequenceScript(), {
      app,
      window: { __rssCdpEnableRunning: true },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(app.plugins.setEnable).not.toHaveBeenCalled();
  });

  it("clears a stale sequence error before running again", async () => {
    const window: Record<string, unknown> = { __rssCdpEnableError: "old" };
    const app = {
      plugins: {
        plugins: {},
        setEnable: vi.fn(),
        loadManifests: vi.fn(),
        enablePluginAndSave: vi.fn(),
      },
    };
    runInNewContext(buildEnableSequenceScript(), { app, window });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(window.__rssCdpEnableError).toBeUndefined();
    expect(window.__rssCdpEnableRunning).toBe(false);
  });

  it("probe reports the stored sequence error", () => {
    const app = {
      plugins: {
        plugins: {},
        setEnable: () => {},
        loadManifests: () => {},
        enablePluginAndSave: () => {},
      },
    };
    const probe = runInNewContext(buildPluginEnabledProbeScript(), {
      app,
      window: { __rssCdpEnableError: "Error: manifest boom" },
    });

    expect(probe.error).toBe("Error: manifest boom");
  });
});

describe("obsidian-cdp notices", () => {
  type Observed = (mutations: unknown[]) => void;
  function notice(text: string) {
    return {
      nodeType: 1,
      matches: (selector: string) => selector === ".notice",
      querySelectorAll: () => [],
      textContent: text,
    };
  }
  function container(...texts: string[]) {
    return {
      nodeType: 1,
      matches: () => false,
      querySelectorAll: () => texts.map(notice),
    };
  }
  function vaultWindow() {
    let callback: Observed = () => {};
    const observe = vi.fn();
    class FakeObserver {
      constructor(cb: Observed) {
        callback = cb;
      }
      observe = observe;
    }
    const context = createContext({
      window: {},
      document: { body: {} },
      MutationObserver: FakeObserver,
    });
    return {
      run: () => runInContext(buildNoticesScript(), context),
      raise: (text: string) =>
        callback([{ addedNodes: [notice(text), { nodeType: 3 }] }]),
      deliver: (mutations: unknown[]) => callback(mutations),
      raiseTogether: (...texts: string[]) =>
        callback([{ addedNodes: [container(...texts)] }]),
      observe,
    };
  }

  it("installs the observer once and reports whether it was already there", () => {
    const win = vaultWindow();

    expect(win.run().installed).toBe(false);
    expect(win.run().installed).toBe(true);
    expect(win.observe).toHaveBeenCalledOnce();
  });

  it("returns a notice raised after install, with a timestamp, then clears it", () => {
    const win = vaultWindow();
    win.run();
    win.raise("Feed saved");

    const first = win.run();
    expect(first.notices).toHaveLength(1);
    expect(first.notices[0].text).toBe("Feed saved");
    expect(Number.isNaN(Date.parse(first.notices[0].t))).toBe(false);
    expect(win.run().notices).toEqual([]);
  });

  it("returns nothing when no notice was raised", () => {
    const win = vaultWindow();
    win.run();

    expect(win.run().notices).toEqual([]);
  });

  it("keeps only the newest 200 notices", () => {
    const win = vaultWindow();
    win.run();
    for (let i = 0; i < 205; i += 1) win.raise(`n${i}`);

    const { notices } = win.run();
    expect(notices).toHaveLength(200);
    expect(notices[0].text).toBe("n5");
    expect(notices[199].text).toBe("n204");
  });

  it("keeps every Notice added inside one container", () => {
    const win = vaultWindow();
    win.run();
    win.raiseTogether("first", "second");

    expect(win.run().notices.map((n: { text: string }) => n.text)).toEqual([
      "first",
      "second",
    ]);
  });

  it("records one Notice once when its container and its element arrive in the same batch", () => {
    const win = vaultWindow();
    win.run();
    const element = notice("first ever");
    const wrapper = {
      nodeType: 1,
      matches: () => false,
      querySelectorAll: () => [element],
    };
    win.deliver([{ addedNodes: [wrapper] }, { addedNodes: [element] }]);

    expect(win.run().notices.map((n: { text: string }) => n.text)).toEqual([
      "first ever",
    ]);
  });

  it("says the observer was only just installed, with or without --json", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const connection = {
      send: async () => ({
        result: { value: { installed: false, notices: [] } },
      }),
    };

    await readNotices({ json: true }, connection);
    await readNotices({ json: false }, connection);

    expect(error).toHaveBeenCalledTimes(2);
    expect(error.mock.calls[0][0]).toMatch(/earlier were not captured/);
    expect(log).toHaveBeenCalledWith("[]");
    vi.restoreAllMocks();
  });

  it("formats one time-stamped line per notice", () => {
    expect(
      formatNotices([{ t: "2026-12-20T10:00:00.000Z", text: "Hello" }]),
    ).toBe("2026-12-20T10:00:00.000Z  Hello");
    expect(formatNotices([])).toBe("");
  });

  it("requires a vault expectation and a pinned profile", () => {
    expect(() =>
      assertNoticesGuard({ expectVault: FIXTURE_VAULT }, false),
    ).toThrow(/pass --profile/);
    expect(() => assertNoticesGuard({ expectVault: "" }, true)).toThrow(
      /pass --expect-vault/,
    );
    expect(() =>
      assertNoticesGuard({ expectVault: FIXTURE_VAULT }, true),
    ).not.toThrow();
  });
});

describe("obsidian-cdp plugin-build", () => {
  it("requires a vault expectation and a pinned profile", () => {
    expect(() =>
      assertPluginBuildGuard({ expectVault: FIXTURE_VAULT }, false),
    ).toThrow(/pass --profile/);
    expect(() => assertPluginBuildGuard({ expectVault: "" }, true)).toThrow(
      /pass --expect-vault/,
    );
    expect(() =>
      assertPluginBuildGuard({ expectVault: FIXTURE_VAULT }, true),
    ).not.toThrow();
  });

  it("reports the instance and the text of the running onload", () => {
    const script = buildPluginBuildScript();
    expect(script).toContain('app.plugins.plugins["rss-dashboard"]');
    expect(script).toContain("Boolean(plugin)");
    expect(script).toContain("Function.prototype.toString.call(plugin.onload)");
    expect(script).toContain('typeof plugin?.onload === "function"');
  });

  it("does not close or change anything", () => {
    const script = buildPluginBuildScript();
    expect(script).not.toContain("setEnable");
    expect(script).not.toContain("app.setting.close()");
  });
});

describe("obsidian-cdp parseDevToolsActivePort", () => {
  it("reads the bound port from the first line", () => {
    expect(parseDevToolsActivePort("9333\n/devtools/browser/abc\n")).toBe(9333);
    expect(parseDevToolsActivePort("  9437  \r\n")).toBe(9437);
  });

  it("rejects a file without a usable port", () => {
    expect(() => parseDevToolsActivePort("")).toThrow(CdpError);
    expect(() => parseDevToolsActivePort("nope")).toThrow(CdpError);
    expect(() => parseDevToolsActivePort("99999")).toThrow(CdpError);
  });
});

describe("obsidian-cdp pollUntilReady", () => {
  function fakeClock() {
    let value = 0;
    return {
      now: () => value,
      sleep: async (ms: number) => {
        value += ms;
      },
    };
  }

  it("returns the value once the target appears after N polls", async () => {
    let polls = 0;
    const clock = fakeClock();
    const result = await pollUntilReady({
      attempt: async () => {
        polls += 1;
        return polls >= 3 ? { id: "ready" } : undefined;
      },
      budgetMs: 1000,
      intervalMs: 100,
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result).toEqual({ id: "ready" });
    expect(polls).toBe(3);
  });

  it("throws when the budget expires with no target", async () => {
    let polls = 0;
    const clock = fakeClock();
    await expect(
      pollUntilReady({
        attempt: async () => {
          polls += 1;
          return undefined;
        },
        budgetMs: 300,
        intervalMs: 100,
        now: clock.now,
        sleep: clock.sleep,
        onTimeout: () => new CdpError("nothing ready yet"),
      }),
    ).rejects.toThrow(/nothing ready yet/);
    expect(polls).toBeGreaterThan(1);
  });

  it("tries once and fails fast with no budget", async () => {
    let polls = 0;
    await expect(
      pollUntilReady({
        attempt: async () => {
          polls += 1;
          return undefined;
        },
        budgetMs: 0,
      }),
    ).rejects.toThrow(CdpError);
    expect(polls).toBe(1);
  });
});

describe("obsidian-cdp renderValue", () => {
  it("prints a serializable value as JSON", () => {
    expect(renderValue({ type: "number", value: 3 })).toBe("3");
  });

  it("prints non-finite numbers and bigints from unserializableValue", () => {
    expect(renderValue({ type: "number", unserializableValue: "NaN" })).toBe(
      "NaN",
    );
    expect(renderValue({ type: "number", unserializableValue: "-0" })).toBe(
      "-0",
    );
    expect(renderValue({ type: "bigint", unserializableValue: "42n" })).toBe(
      "42n",
    );
  });

  it("prints undefined and a missing result", () => {
    expect(renderValue({ type: "undefined" })).toBe("undefined");
    expect(renderValue(undefined)).toBe("undefined");
  });
});

describe("obsidian-cdp parseShotArgs", () => {
  it("reads a path on its own", () => {
    expect(parseShotArgs("out.png")).toEqual({ path: "out.png" });
    expect(parseShotArgs("  shots/dashboard.png  ")).toEqual({
      path: "shots/dashboard.png",
    });
  });

  it("reads --focus in both forms, keeping spaces in the selector", () => {
    expect(parseShotArgs("out.png --focus .episode-row")).toEqual({
      path: "out.png",
      focus: ".episode-row",
    });
    expect(parseShotArgs("out.png --focus=.episode-row")).toEqual({
      path: "out.png",
      focus: ".episode-row",
    });
    expect(
      parseShotArgs("out.png --focus details.episodes .episode-row"),
    ).toEqual({ path: "out.png", focus: "details.episodes .episode-row" });
  });

  it("rejects a missing path, a missing selector, and a selector-only line", () => {
    expect(() => parseShotArgs("")).toThrow(/output path/);
    expect(() => parseShotArgs("--focus .x")).toThrow(/output path/);
    expect(() => parseShotArgs("out.png --focus")).toThrow(
      /needs a selector value/,
    );
    expect(() => parseShotArgs("out.png --focus=")).toThrow(
      /needs a selector value/,
    );
  });
});

describe("obsidian-cdp focus target", () => {
  type FocusResult = { matched?: boolean; selector?: string; opened?: number };

  it("opens a collapsed details ancestor and scrolls the settled layout into view", () => {
    const details = { tagName: "DETAILS", open: false, parentElement: null };
    const element = {
      tagName: "DIV",
      parentElement: details,
      getBoundingClientRect: vi.fn(),
      scrollIntoView: vi.fn(),
    };

    const value = focusTarget(element, ".episode-row") as FocusResult;

    expect(details.open).toBe(true);
    // The layout read is what makes the scroll land after the details reopened.
    expect(element.getBoundingClientRect).toHaveBeenCalled();
    expect(element.scrollIntoView).toHaveBeenCalledWith({
      block: "center",
      inline: "nearest",
    });
    expect(element.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(value).toEqual({
      matched: true,
      selector: ".episode-row",
      opened: 1,
    });
  });

  it("leaves an already open details ancestor alone", () => {
    const details = { tagName: "DETAILS", open: true, parentElement: null };
    const element = {
      tagName: "DIV",
      parentElement: details,
      getBoundingClientRect: vi.fn(),
      scrollIntoView: vi.fn(),
    };

    const value = focusTarget(element, ".episode-row") as FocusResult;

    expect(details.open).toBe(true);
    expect(value).toMatchObject({ matched: true, opened: 0 });
  });

  it("reports a selector that matched nothing as a failure naming it", () => {
    const value = { matched: false, selector: ".missing" };

    expect(focusResultError(".missing", value)).toBeInstanceOf(CdpError);
    expect(focusResultError(".missing", value)?.message).toBe(
      "shot: --focus selector matched nothing: .missing",
    );
  });

  it("reads the JSON text the page script returns", () => {
    expect(
      focusResultError(".x", JSON.stringify({ matched: true, opened: 0 })),
    ).toBeUndefined();
    expect(
      focusResultError(".x", JSON.stringify({ matched: false }))?.message,
    ).toBe("shot: --focus selector matched nothing: .x");
    expect(focusResultError(".x", "not json")?.message).toMatch(
      /unexpected result/,
    );
  });

  it("accepts only a matched result", () => {
    expect(focusResultError(".x", { matched: true })).toBeUndefined();
    expect(focusResultError(".x", undefined)?.message).toMatch(
      /could not be applied to \.x/,
    );
  });

  it("builds a page script that queries the selector and calls the target", () => {
    const script = focusScript(".episode-row");

    expect(script).toContain('document.querySelector(".episode-row")');
    expect(script).toContain("scrollIntoView");
    expect(script).toContain("DETAILS");
  });

  it("runs the emitted page script in a bare context, so a module-scope leak fails here", () => {
    // The page script embeds focusTarget by source. Running it in a fresh
    // context is what catches a helper or constant it can no longer reach.
    const scrollIntoView = vi.fn();
    const details = { tagName: "DETAILS", open: false, parentElement: null };
    const element = {
      tagName: "DIV",
      parentElement: details,
      getBoundingClientRect: () => ({ top: 0, bottom: 1 }),
      scrollIntoView,
    };
    const value = runInNewContext(focusScript(".episode-list-row"), {
      document: {
        querySelector: (selector: string) =>
          selector === ".episode-list-row" ? element : null,
      },
    });

    expect(JSON.parse(value as string)).toEqual({
      matched: true,
      selector: ".episode-list-row",
      opened: 1,
    });
    expect(details.open).toBe(true);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it("reports an unmatched selector from the emitted script rather than capturing", () => {
    const value = runInNewContext(focusScript(".missing"), {
      document: { querySelector: () => null },
    });

    expect(JSON.parse(value as string)).toEqual({
      matched: false,
      selector: ".missing",
    });
  });
});

describe("obsidian-cdp parseBatch", () => {
  it("reads a single-line eval", () => {
    expect(parseBatch("@eval 1 + 1")).toEqual([
      { kind: "eval", code: "1 + 1" },
    ]);
  });

  it("reads a multi-line eval body, dedented and trimmed", () => {
    const text = [
      "@eval",
      "  const a = 1;",
      "  a + 1",
      "",
      "@shot out.png",
    ].join("\n");
    expect(parseBatch(text)).toEqual([
      { kind: "eval", code: "const a = 1;\na + 1" },
      { kind: "shot", path: "out.png" },
    ]);
  });

  it("keeps an @-line that is not a step inside an eval body", () => {
    const text = [
      "@eval",
      "const css = `@media { color: red }`;",
      "css",
      "@shot out.png",
    ].join("\n");
    expect(parseBatch(text)).toEqual([
      { kind: "eval", code: "const css = `@media { color: red }`;\ncss" },
      { kind: "shot", path: "out.png" },
    ]);
  });

  it("reads wait and target steps", () => {
    expect(parseBatch("@wait 250\n@target Settings")).toEqual([
      { kind: "wait", ms: 250 },
      { kind: "target", title: "Settings" },
    ]);
  });

  it("ignores blank lines and handles CRLF", () => {
    expect(parseBatch("\r\n\r\n@eval 1\r\n\r\n")).toEqual([
      { kind: "eval", code: "1" },
    ]);
  });

  it("reads the settings step", () => {
    expect(parseBatch("@settings\n@shot s.png")).toEqual([
      { kind: "settings" },
      { kind: "shot", path: "s.png" },
    ]);
  });

  it("reads the vault step", () => {
    expect(parseBatch("@settings\n@vault\n@shot v.png")).toEqual([
      { kind: "settings" },
      { kind: "vault" },
      { kind: "shot", path: "v.png" },
    ]);
  });

  it("ends a multi-line @eval body at a vault step", () => {
    expect(parseBatch("@settings\n@eval\n1 + 1\n@vault")).toEqual([
      { kind: "settings" },
      { kind: "eval", code: "1 + 1" },
      { kind: "vault" },
    ]);
  });

  it("rejects an argument on the vault step", () => {
    expect(() => parseBatch("@vault my-vault")).toThrow(CdpError);
  });

  it("reads a shot with a --focus selector", () => {
    expect(parseBatch("@shot out.png --focus .episode-row")).toEqual([
      { kind: "shot", path: "out.png", focus: ".episode-row" },
    ]);
    expect(parseBatch("@shot out.png")).toEqual([
      { kind: "shot", path: "out.png" },
    ]);
  });

  it("rejects a shot whose --focus has no selector", () => {
    expect(() => parseBatch("@shot out.png --focus")).toThrow(
      /needs a selector value/,
    );
  });

  it("rejects stray, unknown, or incomplete steps", () => {
    expect(() => parseBatch("just text")).toThrow(CdpError);
    expect(() => parseBatch("@frob")).toThrow(CdpError);
    expect(() => parseBatch("@shot")).toThrow(CdpError);
    expect(() => parseBatch("@wait soon")).toThrow(CdpError);
    expect(() => parseBatch("")).toThrow(CdpError);
  });

  it("reads key steps with an optional repeat count", () => {
    expect(parseBatch("@key Tab\n@key Shift+Tab 3")).toEqual([
      { kind: "key", key: parseKeySpec("Tab"), spec: "Tab", count: 1 },
      {
        kind: "key",
        key: parseKeySpec("Shift+Tab"),
        spec: "Shift+Tab",
        count: 3,
      },
    ]);
  });

  it("reads selector clicks and an optional mouse button", () => {
    expect(parseBatch("@click .feed-row\n@click right .feed-row")).toEqual([
      { kind: "click", button: "left", selector: ".feed-row" },
      { kind: "click", button: "right", selector: ".feed-row" },
    ]);
  });

  it("rejects a click button without a selector", () => {
    for (const button of ["left", "middle", "right"]) {
      expect(() => parseBatch(`@click ${button}`)).toThrow(
        /@click needs a CSS selector/,
      );
    }
  });

  it("reads ax and axquery steps, keeping spaces in the selector", () => {
    const text = [
      '@ax .workspace-leaf-content[data-type="rss-dashboard-view"] .rss-dashboard-feed',
      "@axquery heading .modal-container .modal",
    ].join("\n");
    expect(parseBatch(text)).toEqual([
      {
        kind: "ax",
        selector:
          '.workspace-leaf-content[data-type="rss-dashboard-view"] .rss-dashboard-feed',
      },
      { kind: "axquery", role: "heading", selector: ".modal-container .modal" },
    ]);
  });

  it("rejects incomplete key, ax and axquery steps", () => {
    expect(() => parseBatch("@key")).toThrow(CdpError);
    expect(() => parseBatch("@key Tab zero")).toThrow(CdpError);
    expect(() => parseBatch("@key Tab 0")).toThrow(CdpError);
    expect(() => parseBatch("@key Hyper+Tab")).toThrow(CdpError);
    expect(() => parseBatch("@ax")).toThrow(CdpError);
    expect(() => parseBatch("@axquery heading")).toThrow(CdpError);
  });
});

describe("obsidian-cdp click guard", () => {
  it("requires a vault expectation and a pinned profile", () => {
    expect(() =>
      assertClickGuard({ expectVault: FIXTURE_VAULT }, false),
    ).toThrow(/pass --profile/);
    expect(() => assertClickGuard({ expectVault: "" }, true)).toThrow(
      /pass --expect-vault/,
    );
    expect(() =>
      assertClickGuard({ expectVault: FIXTURE_VAULT }, true),
    ).not.toThrow();
  });
});

describe("obsidian-cdp click input", () => {
  it("dispatches a right-button click at the selector's resolved point", async () => {
    const sent: Array<{ method: string; params?: Record<string, unknown> }> =
      [];
    const connection = {
      send: async (method: string, params?: Record<string, unknown>) => {
        sent.push({ method, params });
        return method === "Runtime.evaluate"
          ? { result: { type: "object", value: { x: 24, y: 42 } } }
          : {};
      },
    };

    await clickElement(connection, ".feed-row", "right");

    expect(sent.map(({ method }) => method)).toEqual([
      "Runtime.evaluate",
      "Input.dispatchMouseEvent",
      "Input.dispatchMouseEvent",
      "Input.dispatchMouseEvent",
    ]);
    expect(sent[0].params?.expression).toContain(
      'const selector = ".feed-row";',
    );
    expect(sent.slice(1).map(({ params }) => params)).toEqual([
      {
        type: "mouseMoved",
        x: 24,
        y: 42,
        button: "none",
        buttons: 0,
      },
      {
        type: "mousePressed",
        x: 24,
        y: 42,
        button: "right",
        buttons: 2,
        clickCount: 1,
      },
      {
        type: "mouseReleased",
        x: 24,
        y: 42,
        button: "right",
        buttons: 0,
        clickCount: 1,
      },
    ]);
  });
});

describe("obsidian-cdp @dashboard step", () => {
  const TIMING = { quietMs: 40, timeoutMs: 400 };

  afterEach(() => {
    document.body.replaceChildren();
  });

  /** A Dashboard leaf in a background tab, which has no size until revealed. */
  function dashboardLeaf({ ready = true, visible = false } = {}) {
    const containerEl = document.createElement("div");
    containerEl.className = "workspace-leaf-content";
    if (ready) containerEl.setAttribute("data-rss-ready", "");
    const state = { visible };
    containerEl.getBoundingClientRect = () =>
      new DOMRect(0, 0, state.visible ? 800 : 0, state.visible ? 600 : 0);
    document.body.append(containerEl);
    return { leaf: { view: { containerEl } }, containerEl, state };
  }

  function runScript({
    leaves = [] as unknown[],
    loaded = true,
    onOpen = () => {},
    appAfterMs = 0,
  }): Promise<unknown> {
    const app = {
      plugins: { plugins: loaded ? { "rss-dashboard": {} } : {} },
      commands: {
        executeCommandById: (id: string) => {
          if (id === "rss-dashboard:open-dashboard") onOpen();
        },
      },
      workspace: { layoutReady: true, getLeavesOfType: () => leaves },
    };
    const context: Record<string, unknown> = {
      document,
      window,
      MutationObserver,
    };
    if (appAfterMs === 0) context.app = app;
    else if (Number.isFinite(appAfterMs)) {
      window.setTimeout(() => {
        context.app = app;
      }, appAfterMs);
    }
    return runInNewContext(
      buildDashboardScript(TIMING),
      context,
    ) as Promise<unknown>;
  }

  it("reads the step and rejects an argument", () => {
    expect(parseBatch("@dashboard\n@shot d.png")).toEqual([
      { kind: "dashboard" },
      { kind: "shot", path: "d.png" },
    ]);
    expect(() => parseBatch("@dashboard now")).toThrow(/takes no argument/);
  });

  it("ends a multi-line @eval body", () => {
    expect(parseBatch("@eval\n1 + 1\n@dashboard")).toEqual([
      { kind: "eval", code: "1 + 1" },
      { kind: "dashboard" },
    ]);
  });

  it("requires a vault expectation and a pinned profile", () => {
    expect(() =>
      assertDashboardGuard({ expectVault: FIXTURE_VAULT }, false),
    ).toThrow(/@dashboard: pass --profile/);
    expect(() => assertDashboardGuard({ expectVault: "" }, true)).toThrow(
      /@dashboard: pass --expect-vault/,
    );
    expect(() =>
      assertDashboardGuard({ expectVault: FIXTURE_VAULT }, true),
    ).not.toThrow();
  });

  it("brings a background Dashboard to the front", async () => {
    const { leaf, state } = dashboardLeaf();
    const result = await runScript({
      leaves: [leaf],
      onOpen: () => {
        state.visible = true;
      },
    });
    expect(result).toMatchObject({ ok: true });
  });

  it("opens the Dashboard when none exists", async () => {
    const leaves: unknown[] = [];
    const result = await runScript({
      leaves,
      onOpen: () => leaves.push(dashboardLeaf({ visible: true }).leaf),
    });
    expect(result).toMatchObject({ ok: true });
  });

  it("waits for the app while the window is reloading", async () => {
    const { leaf } = dashboardLeaf({ visible: true });
    const result = await runScript({ leaves: [leaf], appAfterMs: 80 });
    expect(result).toMatchObject({ ok: true });
  });

  it("points to @vault when the window never has an app", async () => {
    expect(await runScript({ appAfterMs: Infinity })).toMatchObject({
      error: expect.stringMatching(/no app.*@vault/),
    });
  });

  it("waits for a re-render that follows the first one", async () => {
    const { leaf, containerEl } = dashboardLeaf({ visible: true });
    window.setTimeout(() => containerEl.append("late row"), 20);
    await runScript({ leaves: [leaf] });
    expect(containerEl.textContent).toBe("late row");
  });

  it.each([
    ["the plugin is not loaded", { loaded: false }, /not loaded/],
    ["no Dashboard opens", {}, /did not open/],
    [
      "the Dashboard stays hidden",
      { leaves: () => [dashboardLeaf().leaf] },
      /still hidden/,
    ],
    [
      "the first render never finishes",
      { leaves: () => [dashboardLeaf({ ready: false, visible: true }).leaf] },
      /never set data-rss-ready/,
    ],
  ])("names the cause when %s", async (_case, setup, message) => {
    const { leaves, ...rest } = setup as {
      leaves?: () => unknown[];
      loaded?: boolean;
    };
    const result = await runScript({ ...rest, leaves: leaves?.() ?? [] });
    expect(result).toMatchObject({ error: expect.stringMatching(message) });
  });

  it("names the cause when the Dashboard never stops re-rendering", async () => {
    const { leaf, containerEl } = dashboardLeaf({ visible: true });
    const timer = window.setInterval(() => containerEl.append("x"), 5);
    try {
      expect(await runScript({ leaves: [leaf] })).toMatchObject({
        error: expect.stringMatching(/kept re-rendering/),
      });
    } finally {
      window.clearInterval(timer);
    }
  });

  it("awaits the script at the top level, which repl mode requires", async () => {
    const expressions: unknown[] = [];
    await openDashboard({
      send: async (_method: string, params?: Record<string, unknown>) => {
        expressions.push(params?.expression);
        return { result: { type: "object", value: { ok: true } } };
      },
    });
    expect(expressions).toEqual([expect.stringMatching(/^await \(async/)]);
  });

  it("fails the step with the cause the window reports", async () => {
    const connection = {
      send: async () => ({
        result: { type: "object", value: { error: "still hidden" } },
      }),
    };
    await expect(openDashboard(connection)).rejects.toThrow(
      "@dashboard: still hidden",
    );
  });
});

describe("obsidian-cdp parseKeySpec", () => {
  it("reads named keys without text", () => {
    expect(parseKeySpec("Tab")).toEqual({
      key: "Tab",
      code: "Tab",
      windowsVirtualKeyCode: 9,
      modifiers: 0,
    });
    expect(parseKeySpec("Esc")).toMatchObject({
      key: "Escape",
      windowsVirtualKeyCode: 27,
    });
    expect(parseKeySpec("ArrowDown")).toMatchObject({
      code: "ArrowDown",
      windowsVirtualKeyCode: 40,
    });
  });

  it("gives Enter and Space the text that activates native controls", () => {
    expect(parseKeySpec("Enter")).toMatchObject({ text: "\r" });
    expect(parseKeySpec("Space")).toMatchObject({ key: " ", text: " " });
  });

  it("sets modifier bits and reads function keys", () => {
    expect(parseKeySpec("Shift+F10")).toEqual({
      key: "F10",
      code: "F10",
      windowsVirtualKeyCode: 121,
      modifiers: 8,
    });
    expect(parseKeySpec("Ctrl+Alt+Delete").modifiers).toBe(3);
    expect(parseKeySpec("Meta+k").modifiers).toBe(4);
  });

  it("types a letter, upper-casing it under Shift", () => {
    expect(parseKeySpec("t")).toEqual({
      key: "t",
      code: "KeyT",
      windowsVirtualKeyCode: 84,
      modifiers: 0,
      text: "t",
    });
    expect(parseKeySpec("Shift+s")).toMatchObject({
      key: "S",
      code: "KeyS",
      modifiers: 8,
      text: "S",
    });
  });

  it("sends no text for a shortcut held with Ctrl, Alt or Meta", () => {
    expect(parseKeySpec("Ctrl+p")).not.toHaveProperty("text");
  });

  it("types digits, ? and the backquote", () => {
    expect(parseKeySpec("1")).toMatchObject({ code: "Digit1", text: "1" });
    expect(parseKeySpec("?")).toMatchObject({ key: "?", text: "?" });
    // The dashboard's select-first key (#1465); a real key press is the only
    // way to prove the listener claims it.
    expect(parseKeySpec("`")).toEqual({
      key: "`",
      code: "Backquote",
      windowsVirtualKeyCode: 192,
      modifiers: 0,
      text: "`",
    });
  });

  it("rejects empty specs, unknown keys and unknown modifiers", () => {
    expect(() => parseKeySpec("")).toThrow(CdpError);
    expect(() => parseKeySpec("Shift+")).toThrow(CdpError);
    expect(() => parseKeySpec("Banana")).toThrow(CdpError);
    expect(() => parseKeySpec("Hyper+a")).toThrow(CdpError);
  });
});

describe("obsidian-cdp accessibility summaries", () => {
  it("summarizes a node's role, name, ignored flag and properties", () => {
    expect(
      summarizeAxNode({
        nodeId: "7",
        ignored: false,
        role: { type: "role", value: "heading" },
        name: { type: "computedString", value: "Article one" },
        properties: [
          { name: "level", value: { type: "integer", value: 3 } },
          {
            name: "focusable",
            value: { type: "booleanOrUndefined", value: true },
          },
        ],
      }),
    ).toEqual({
      role: "heading",
      name: "Article one",
      ignored: false,
      properties: { level: 3, focusable: true },
    });
  });

  it("reports an ignored node with an empty name", () => {
    expect(
      summarizeAxNode({
        ignored: true,
        role: { type: "role", value: "none" },
      }),
    ).toEqual({ role: "none", name: "", ignored: true, properties: {} });
  });

  it("counts query matches and leaves ignored nodes out", () => {
    expect(
      summarizeAxQuery([
        {
          ignored: false,
          role: { value: "dialog" },
          name: { value: "Add feed" },
        },
        { ignored: true, role: { value: "dialog" } },
        { ignored: false, role: { value: "dialog" } },
      ]),
    ).toEqual({
      count: 2,
      nodes: [
        { role: "dialog", name: "Add feed" },
        { role: "dialog", name: "" },
      ],
    });
  });

  it("returns an empty result for no matches", () => {
    expect(summarizeAxQuery([])).toEqual({ count: 0, nodes: [] });
    expect(summarizeAxQuery(undefined)).toEqual({ count: 0, nodes: [] });
  });
});

describe("obsidian-cdp assertWebSocket", () => {
  it("accepts a runtime that provides WebSocket", () => {
    expect(() => assertWebSocket(true)).not.toThrow();
  });

  it("explains the Node requirement when WebSocket is missing", () => {
    expect(() => assertWebSocket(false)).toThrow(/Node 22/);
  });
});

describe("obsidian-cdp connect", () => {
  it("rejects a pending call when the socket closes", async () => {
    const { connection, socket } = connectWithFakeSocket(10_000);
    socket.emit("open");
    const pending = connection.send("Runtime.evaluate", { expression: "1" });
    socket.emit("close");
    await expect(pending).rejects.toThrow(/closed/);
  });

  it("rejects a call that is never answered", async () => {
    const { connection, socket } = connectWithFakeSocket(20);
    socket.emit("open");
    await expect(connection.send("Runtime.evaluate")).rejects.toThrow(
      /Timed out/,
    );
  });

  it("resolves a call when the matching reply arrives", async () => {
    const { connection, socket } = connectWithFakeSocket(10_000);
    socket.emit("open");
    const pending = connection.send("Runtime.evaluate", { expression: "1" });
    socket.emit("message", {
      data: JSON.stringify({
        id: socket.sent[0].id,
        result: { type: "number", value: 1 },
      }),
    });
    await expect(pending).resolves.toEqual({ type: "number", value: 1 });
  });
});

describe("obsidian-cdp viewport canvas", () => {
  it("resolves a named canvas and an explicit size", () => {
    expect(parseCanvasSpec("desktop")).toMatchObject({
      name: "desktop",
      width: 1440,
      height: 900,
    });
    expect(parseCanvasSpec("PHONE")).toMatchObject({
      name: "phone",
      width: 390,
      height: 844,
    });
    expect(parseCanvasSpec("1280x800")).toMatchObject({
      width: 1280,
      height: 800,
    });
  });

  it("refuses a size it cannot use, naming the shapes it accepts", () => {
    expect(() => parseCanvasSpec("huge")).toThrow(/Unknown viewport/);
    expect(() => parseCanvasSpec("1440")).toThrow(/WIDTHxHEIGHT/);
  });

  it("puts the default desktop canvas inside a band, not on a breakpoint", () => {
    const viewport = describeViewport({
      width: 1440,
      height: 900,
      devicePixelRatio: 2,
    });

    expect(viewport.band).toBe("1400-1600");
    expect(viewport.onEdge).toBe(false);
    expect(LAYOUT_BREAKPOINTS).toContain(1024);
  });

  it("names the band a narrow desktop capture actually fell into", () => {
    // #732 captured a "desktop" row at 1023 CSS px, one pixel inside the
    // <=1024 group, while another row ran at 1499 px.
    expect(
      describeViewport({ width: 1023, height: 800, devicePixelRatio: 2 }),
    ).toMatchObject({
      band: "920-1024",
      onEdge: false,
    });
    expect(
      describeViewport({ width: 1024, height: 800, devicePixelRatio: 2 }),
    ).toMatchObject({
      band: "1024",
      onEdge: true,
    });
    expect(
      describeViewport({ width: 1499, height: 1000, devicePixelRatio: 2 }).band,
    ).toBe("1400-1600");
  });

  it("reads back the hover and pointer media features a capture had", () => {
    // A phone reports hover: none / pointer: coarse; setEmulatedMedia alone
    // cannot fake them, so the viewport line has to report what was measured.
    const viewport = describeViewport({
      width: 390,
      height: 844,
      devicePixelRatio: 1,
      hover: "none",
      pointer: "coarse",
    });

    expect(viewport).toMatchObject({ hover: "none", pointer: "coarse" });
    expect(touchQuerySummary(viewport)).toBe(", hover none, pointer coarse");
    expect(
      touchQuerySummary({ width: 1440, height: 900, devicePixelRatio: 1 }),
    ).toBe("");
  });

  it("keeps the phone canvas in phone territory", () => {
    expect(CANVASES.phone.width).toBe(390);
    expect(
      describeViewport({ width: 390, height: 844, devicePixelRatio: 2 }).band,
    ).toBe("380-400");
  });
});

describe("obsidian-cdp running version", () => {
  it("prefers a version the app exposes over the window title", () => {
    expect(
      runningVersionFromProbe({
        title: ".fixture-vault - Obsidian v1.14.4",
        version: "1.15.0",
      }),
    ).toMatchObject({ version: "1.15.0", source: "version" });
  });

  it("falls back to the window title, which Obsidian versions", () => {
    expect(
      runningVersionFromProbe({ title: ".fixture-vault - Obsidian v1.15.0" }),
    ).toMatchObject({ version: "1.15.0", source: "title" });
    expect(
      runningVersionFromProbe({
        title: "Settings - .fixture-vault - Obsidian 1.15.0",
      }),
    ).toMatchObject({ version: "1.15.0", source: "title" });
  });

  it("reports no version rather than inventing one", () => {
    expect(runningVersionFromProbe({ title: "Obsidian" })).toMatchObject({
      version: undefined,
      source: undefined,
    });
    expect(runningVersionFromProbe({})).toMatchObject({ version: undefined });
  });
});

describe("obsidian-cdp viewport and version commands", () => {
  it("reads a viewport command and its size", () => {
    expect(parseArgs(["viewport", "desktop"], noEnv)).toMatchObject({
      command: "viewport",
      args: ["desktop"],
    });
    expect(parseArgs(["viewport"], noEnv).args).toEqual([]);
    expect(parseArgs(["version"], noEnv).command).toBe("version");
  });

  it("rejects an unknown size and a version argument", () => {
    expect(() => parseArgs(["viewport", "wide"], noEnv)).toThrow(
      /Unknown viewport/,
    );
    expect(() => parseArgs(["viewport", "1.15.0"], noEnv)).toThrow(
      /Unknown viewport/,
    );
    expect(() => parseArgs(["version", "extra"], noEnv)).toThrow(
      /takes no argument/,
    );
  });

  it("rejects --settings where it cannot apply", () => {
    expect(() =>
      parseArgs(["--settings", "viewport", "desktop"], noEnv),
    ).toThrow(/does not apply to viewport/);
  });
});

describe("obsidian-cdp @viewport step", () => {
  it("reads an emulated canvas and a real-window canvas", () => {
    const steps = parseBatch("@viewport desktop\n@viewport window 1280x800");

    expect(steps[0]).toMatchObject({
      kind: "viewport",
      mechanism: "emulate",
      canvas: { width: 1440, height: 900 },
    });
    expect(steps[1]).toMatchObject({
      kind: "viewport",
      mechanism: "window",
      canvas: { width: 1280, height: 800 },
    });
  });

  it("refuses a step with no size", () => {
    expect(() => parseBatch("@viewport")).toThrow(/needs a size/);
    expect(() => parseBatch("@viewport window")).toThrow(/needs a size/);
  });
});

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(TEST_DIR, "..", "..");
const SCRIPT_PATH = join(ROOT_DIR, "scripts", "obsidian-cdp.mjs");

const temporaryProfiles: string[] = [];

afterEach(() => {
  for (const directory of temporaryProfiles.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function makeProfile(): string {
  const directory = mkdtempSync(join(tmpdir(), "rss-dashboard-cdp-profile-"));
  temporaryProfiles.push(directory);
  return directory;
}

type CliResult = { status: number | null; stdout: string; stderr: string };

function runCli(args: string[], env?: NodeJS.ProcessEnv): Promise<CliResult> {
  return new Promise((done, reject) => {
    const child = spawn(execPath, [SCRIPT_PATH, ...args], {
      stdio: ["ignore", "pipe", "pipe"],
      env: env ? { ...process.env, ...env } : process.env,
    });
    let stdout = "";
    let stderr = "";
    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr?.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (status) => done({ status, stdout, stderr }));
  });
}

describe("convergeWindowSize", () => {
  it("asks again for the pixel a short resize did not deliver", async () => {
    const requests: { width: number; height: number }[] = [];

    const viewport = await convergeWindowSize(
      { width: 1440, height: 900 },
      async (request) => {
        requests.push(request);
        // Electron's resizeTo set the viewport, but returned one CSS pixel
        // less horizontally at devicePixelRatio 2.
        return { width: request.width - 1, height: request.height };
      },
    );

    expect(viewport).toEqual({ width: 1440, height: 900 });
    expect(requests).toEqual([
      { width: 1440, height: 900 },
      { width: 1441, height: 900 },
    ]);
  });

  it("stops after one attempt when the requested size lands", async () => {
    const apply = vi.fn(async (request: { width: number; height: number }) => ({
      ...request,
    }));

    const viewport = await convergeWindowSize(
      { width: 1440, height: 900 },
      apply,
    );

    expect(viewport).toEqual({ width: 1440, height: 900 });
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it("returns what it measured instead of looping when the window will not resize", async () => {
    const apply = vi.fn(async () => ({ width: 799, height: 651 }));

    const viewport = await convergeWindowSize(
      { width: 1440, height: 900 },
      apply,
    );

    expect(viewport).toEqual({ width: 799, height: 651 });
    expect(apply).toHaveBeenCalledTimes(3);
  });
});

/**
 * Runs `enable-plugin` (no --wait) against a fake CDP target. The vault
 * window reports no vault path for `lateVaultMs`, like a window that is still
 * opening right after vault-open.
 */
async function runEnablePluginCli({ lateVaultMs }: { lateVaultMs: number }) {
  const profile = makeProfile();
  const expectedVault = join(profile, "vault");
  const statePath = join(profile, "fake-cdp-state.json");
  const preloadPath = join(profile, "fake-websocket.mjs");
  writeFileSync(
    preloadPath,
    `import { writeFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
const state = { enableCalls: 0 };
const readyAt = Date.now() + Number(process.env.RSS_CDP_TEST_LATE_MS ?? 0);
const persist = () => writeFileSync(
  process.env.RSS_CDP_TEST_STATE_PATH,
  JSON.stringify(state),
);
persist();
const plugins = {
  plugins: {},
  setEnable() { return Promise.resolve(); },
  loadManifests() { return Promise.resolve(); },
  enablePluginAndSave(id) {
    state.enableCalls += 1;
    persist();
    return new Promise((resolve) => setTimeout(() => {
      this.plugins[id] = {};
      persist();
      resolve();
    }, 25));
  },
};
const context = {
  app: {
    plugins,
    vault: { adapter: { getBasePath: () => Date.now() < readyAt ? undefined : process.env.RSS_CDP_TEST_VAULT_PATH } },
  },
  document: { querySelectorAll: () => [] },
  window: {},
  setTimeout,
};
globalThis.WebSocket = class FakeWebSocket {
  listeners = new Map();
  constructor() { queueMicrotask(() => this.emit("open")); }
  addEventListener(type, listener) {
    const listeners = this.listeners.get(type) ?? [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }
  emit(type, event = {}) {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
  send(payload) {
    const request = JSON.parse(payload);
    const expression = request.params.expression;
    const value = runInNewContext(expression, context);
    persist();
    const type = value === null ? "object" : typeof value;
    queueMicrotask(() => this.emit("message", {
      data: JSON.stringify({
        id: request.id,
        result: { result: { type, value } },
      }),
    }));
  }
  close() { this.emit("close"); }
};
`,
  );
  const server = createServer((_request, response) => {
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(
      JSON.stringify([
        page({
          title: "vault - Obsidian 1.15.1",
          webSocketDebuggerUrl: "ws://127.0.0.1:1/devtools/page/page-1",
        }),
      ]),
    );
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  writeFileSync(
    join(profile, "DevToolsActivePort"),
    `${port}\n/devtools/browser/fake-cdp\n`,
  );

  try {
    const nodeOptions = [
      process.env.NODE_OPTIONS,
      `--import=${pathToFileURL(preloadPath).href}`,
    ]
      .filter(Boolean)
      .join(" ");
    const result = await runCli(
      [
        "--host",
        "127.0.0.1",
        "--profile",
        profile,
        "--expect-vault",
        expectedVault,
        "enable-plugin",
      ],
      {
        NODE_OPTIONS: nodeOptions,
        RSS_CDP_TEST_STATE_PATH: statePath,
        RSS_CDP_TEST_VAULT_PATH: expectedVault,
        RSS_CDP_TEST_LATE_MS: String(lateVaultMs),
      },
    );
    return {
      result,
      state: JSON.parse(readFileSync(statePath, "utf8")) as {
        enableCalls: number;
      },
    };
  } finally {
    await new Promise<void>((done, reject) =>
      server.close((error) => (error ? reject(error) : done())),
    );
  }
}

describe("obsidian-cdp enable-plugin command", () => {
  it("enables the plugin with one side effect over the command boundary", async () => {
    const { result, state } = await runEnablePluginCli({ lateVaultMs: 0 });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("rss-dashboard is enabled");
    expect(state.enableCalls).toBe(1);
  });

  it("waits for a vault window that is still opening when no --wait is given", async () => {
    const { result, state } = await runEnablePluginCli({ lateVaultMs: 1500 });

    expect(result.stderr).not.toContain("no vault path");
    expect(result.status).toBe(0);
    expect(state.enableCalls).toBe(1);
  });
});

describe("obsidian-cdp targets follows --profile", () => {
  it("lists the target on the port the profile recorded", async () => {
    const profile = makeProfile();
    const server = createServer((_request, response) => {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(
        JSON.stringify([
          {
            id: "page-1",
            type: "page",
            title: "Obsidian",
            url: "app://obsidian.md/index.html",
            webSocketDebuggerUrl: "ws://localhost:1/devtools/page/page-1",
          },
        ]),
      );
    });
    await new Promise<void>((ready) => server.listen(0, ready));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    writeFileSync(
      join(profile, "DevToolsActivePort"),
      `${port}\n/devtools/browser/test\n`,
    );

    try {
      const result = await runCli(["--profile", profile, "targets"]);

      expect(result.status).toBe(0);
      expect(result.stdout).toContain(String(port));
      expect(result.stdout).toContain("Obsidian");
    } finally {
      server.close();
    }
  });

  it("names the profile's missing port instead of probing the default ports", async () => {
    const profile = makeProfile();

    const result = await runCli(["--profile", profile, "targets"]);

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("DevToolsActivePort");
    expect(result.stderr).not.toContain(String(DEFAULT_PORTS[0]));
  });
});

describe("obsidian-cdp wrong-vault diagnostics", () => {
  it.each([
    { pinned: true, label: "pinned refusal" },
    { pinned: false, label: "unpinned timeout" },
  ])("preserves target context through a $label", async ({ pinned }) => {
    const profile = makeProfile();
    const expectedVault = join(profile, "expected-vault");
    const actualVault = join(profile, "actual-vault");
    const preloadPath = join(profile, "fake-websocket.mjs");
    writeFileSync(
      preloadPath,
      `globalThis.WebSocket = class FakeWebSocket {
  listeners = new Map();
  constructor() { queueMicrotask(() => this.emit("open")); }
  addEventListener(type, listener) {
    const listeners = this.listeners.get(type) ?? [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }
  emit(type, event = {}) {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
  send(payload) {
    const request = JSON.parse(payload);
    queueMicrotask(() => this.emit("message", {
      data: JSON.stringify({
        id: request.id,
        result: { result: { type: "string", value: process.env.RSS_CDP_TEST_VAULT_PATH } },
      }),
    }));
  }
  close() { this.emit("close"); }
};
`,
    );

    const server = createServer((_request, response) => {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(
        JSON.stringify([
          page({
            title: "actual-vault - Obsidian 1.14.0",
            webSocketDebuggerUrl: "ws://127.0.0.1:1/devtools/page/page-1",
          }),
          page({
            id: "settings",
            title: "Settings - actual-vault - Obsidian 1.14.0",
            url: "about:blank",
          }),
        ]),
      );
    });
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    writeFileSync(
      join(profile, "DevToolsActivePort"),
      `${port}\n/devtools/browser/fake\n`,
    );
    const probePath = join(profile, "probe.js");
    writeFileSync(probePath, "1 + 1");

    try {
      const nodeOptions = [
        process.env.NODE_OPTIONS,
        `--import=${pathToFileURL(preloadPath).href}`,
      ]
        .filter(Boolean)
        .join(" ");
      const args = ["--host", "127.0.0.1"];
      if (pinned) {
        args.push("--profile", profile, "--wait", "1000");
      } else {
        args.push("--port", String(port), "--wait", "5");
      }
      args.push("--expect-vault", expectedVault, "eval", probePath);
      const result = await runCli(args, {
        NODE_OPTIONS: nodeOptions,
        RSS_CDP_TEST_VAULT_PATH: actualVault,
      });

      expect(result.status).not.toBe(0);
      const output = `${result.stdout}\n${result.stderr}`;
      expect(output).toContain(expectedVault);
      expect(output).toContain(actualVault);
      expect(output).toContain(`CDP port probed: ${port}`);
      expect(output).toContain("actual-vault - Obsidian 1.14.0");
      expect(output).toContain("node scripts/obsidian-cdp.mjs targets");
      expect(output).toContain("--profile <dir>");
      if (!pinned) expect(output).toContain("Timed out after");
      else expect(output).not.toContain("Timed out after");
    } finally {
      await new Promise<void>((done, reject) =>
        server.close((error) => (error ? reject(error) : done())),
      );
    }
  });
});

describe("obsidian-cdp waits for a ready vault on a pinned profile", () => {
  it("retries a missing vault path and attaches once the expected vault is ready", async () => {
    const profile = makeProfile();
    const expectedVault = join(profile, "vault");
    const preloadPath = join(profile, "fake-websocket.mjs");
    writeFileSync(
      preloadPath,
      `globalThis.WebSocket = class FakeWebSocket {
  listeners = new Map();
  constructor() { queueMicrotask(() => this.emit("open")); }
  addEventListener(type, listener) {
    const listeners = this.listeners.get(type) ?? [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }
  emit(type, event = {}) {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
  send(payload) {
    const request = JSON.parse(payload);
    const readsVaultPath = request.params.expression.includes("getBasePath");
    if (readsVaultPath) {
      globalThis.vaultPathReads = (globalThis.vaultPathReads ?? 0) + 1;
    }
    const value = readsVaultPath
      ? globalThis.vaultPathReads === 1
        ? ""
        : process.env.RSS_CDP_TEST_VAULT_PATH
      : 2;
    queueMicrotask(() => this.emit("message", {
      data: JSON.stringify({
        id: request.id,
        result: { result: { type: typeof value, value } },
      }),
    }));
  }
  close() { this.emit("close"); }
};
`,
    );

    const server = createServer((_request, response) => {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(
        JSON.stringify([
          page({
            title: "vault - Obsidian 1.15.1",
            webSocketDebuggerUrl: "ws://127.0.0.1:1/devtools/page/page-1",
          }),
        ]),
      );
    });
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    writeFileSync(
      join(profile, "DevToolsActivePort"),
      `${port}\n/devtools/browser/fake\n`,
    );
    const probePath = join(profile, "probe.js");
    writeFileSync(probePath, "1 + 1");

    try {
      const nodeOptions = [
        process.env.NODE_OPTIONS,
        `--import=${pathToFileURL(preloadPath).href}`,
      ]
        .filter(Boolean)
        .join(" ");
      const result = await runCli(
        [
          "--host",
          "127.0.0.1",
          "--profile",
          profile,
          "--expect-vault",
          expectedVault,
          "--wait",
          "1000",
          "eval",
          probePath,
        ],
        {
          NODE_OPTIONS: nodeOptions,
          RSS_CDP_TEST_VAULT_PATH: expectedVault,
        },
      );

      expect(result.status).toBe(0);
      expect(result.stdout.trim()).toBe("2");
      expect(result.stderr).not.toContain("Refusing to attach");
    } finally {
      await new Promise<void>((done, reject) =>
        server.close((error) => (error ? reject(error) : done())),
      );
    }
  });
});

describe("obsidian-cdp enablePlugin control flow", () => {
  type Fake = {
    connection: {
      send: (
        method: string,
        params: { expression: string },
      ) => Promise<unknown>;
    };
    app: {
      plugins: {
        plugins: Record<string, unknown>;
        setEnable: ReturnType<typeof vi.fn>;
        loadManifests: ReturnType<typeof vi.fn>;
        enablePluginAndSave: ReturnType<typeof vi.fn>;
      };
    };
    failProbes: { until: number };
  };

  /**
   * A vault window the real page scripts run in. `onTrust` decides what the
   * Trust button does; `trustPrompt` says whether one is showing.
   */
  function fakeVault(options: {
    trustPrompt: boolean;
    onTrust?: (app: Fake["app"]) => void;
    enable?: (app: Fake["app"]) => Promise<void>;
  }): Fake {
    const app: Fake["app"] = {
      plugins: {
        plugins: {},
        setEnable: vi.fn(),
        loadManifests: vi.fn(),
        enablePluginAndSave: vi.fn(async () => {
          await options.enable?.(app);
        }),
      },
    };
    const trust = {
      textContent: "Trust author and enable plugins",
      click: () => options.onTrust?.(app),
    };
    const context = createContext({
      app,
      window: {},
      document: {
        querySelectorAll: () => (options.trustPrompt ? [trust] : []),
      },
    });
    const failProbes = { until: 0 };
    return {
      app,
      failProbes,
      connection: {
        send: async (_method, { expression }) => {
          if (
            expression.includes("const ready") &&
            Date.now() < failProbes.until
          ) {
            throw new Error("window is reloading");
          }
          return { result: { value: runInContext(expression, context) } };
        },
      },
    };
  }

  const quiet = () => vi.spyOn(console, "log").mockImplementation(() => {});
  const fast = { graceMs: 60, intervalMs: 10 };
  const options = { waitMs: 1000, expectVault: "vault" };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("leaves a trust click that loads the plugin alone", async () => {
    quiet();
    const vault = fakeVault({
      trustPrompt: true,
      onTrust: (app) => {
        setTimeout(() => {
          app.plugins.plugins["rss-dashboard"] = {};
        }, 20);
      },
    });

    await enablePlugin(options, vault.connection, fast);

    expect(vault.app.plugins.setEnable).not.toHaveBeenCalled();
    expect(vault.app.plugins.enablePluginAndSave).not.toHaveBeenCalled();
  });

  it("enables the plugin itself when a trust click does not load it", async () => {
    quiet();
    const vault = fakeVault({
      trustPrompt: true,
      enable: async (app) => {
        app.plugins.plugins["rss-dashboard"] = {};
      },
    });

    await enablePlugin(options, vault.connection, fast);

    expect(vault.app.plugins.enablePluginAndSave).toHaveBeenCalledTimes(1);
  });

  it("does not act on a probe that failed while the window was reloading", async () => {
    quiet();
    const holder: { vault?: Fake } = {};
    holder.vault = fakeVault({
      trustPrompt: true,
      onTrust: (app) => {
        // Probes fail across the end of the grace period; the load lands later.
        holder.vault!.failProbes.until = Date.now() + 100;
        setTimeout(() => {
          app.plugins.plugins["rss-dashboard"] = {};
        }, 110);
      },
    });

    await enablePlugin(options, holder.vault.connection, fast);

    expect(holder.vault.app.plugins.enablePluginAndSave).not.toHaveBeenCalled();
  });

  it("enables the plugin directly when no trust prompt is showing", async () => {
    quiet();
    const vault = fakeVault({
      trustPrompt: false,
      enable: async (app) => {
        app.plugins.plugins["rss-dashboard"] = {};
      },
    });

    await enablePlugin(options, vault.connection, fast);

    expect(vault.app.plugins.setEnable).toHaveBeenCalledWith(true);
    expect(vault.app.plugins.enablePluginAndSave).toHaveBeenCalledTimes(1);
  });

  it("fails at once, naming the error, when the enable sequence rejects", async () => {
    quiet();
    const vault = fakeVault({
      trustPrompt: false,
      enable: async () => {
        throw new Error("manifest boom");
      },
    });

    await expect(enablePlugin(options, vault.connection, fast)).rejects.toThrow(
      /manifest boom/,
    );
  });
});
