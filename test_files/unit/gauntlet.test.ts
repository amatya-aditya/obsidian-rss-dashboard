import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { get } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  assertStartupSetup,
  evaluateInVaultPage,
  startupExpression,
} from "../../scripts/benchmark-plugin-load.mjs";
import { startFixtureServer } from "../../scripts/fixture-server.mjs";
import {
  checksPassed,
  formatChecksReport,
} from "../../scripts/gauntlet-checks.mjs";
import {
  gauntletArticles,
  gauntletFeeds,
  NEW_ARTICLES_PER_ROUND,
} from "../../scripts/gauntlet-feeds.mjs";
import {
  describeChange,
  formatLoadReport,
  loadPassed,
  setupsFor,
  summarizeStarts,
} from "../../scripts/gauntlet-load.mjs";
import { countOtherObsidians } from "../../scripts/gauntlet-session.mjs";
import {
  changedStates,
  snapshotDifferences,
} from "../../scripts/gauntlet-tasks.mjs";
import {
  markControl,
  markField,
  pluginError,
} from "../../scripts/gauntlet-ui.mjs";
import {
  applySetup,
  buildGauntletFiles,
} from "../../scripts/gauntlet-vault.mjs";
import {
  describeBuild,
  parseArgs,
  withoutUserFolders,
} from "../../scripts/gauntlet.mjs";

const tempDirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "gauntlet-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function fetchText(url: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    get(url, (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk: string) => {
        body += chunk;
      });
      response.on("end", () =>
        resolve({ status: response.statusCode ?? 0, body }),
      );
    }).on("error", reject);
  });
}

function start(layoutReadyMs: number, extra: Record<string, unknown> = {}) {
  return {
    layoutReadyMs,
    dashboardReadyMs: null,
    observedLate: false,
    foreignProcesses: 0,
    ...extra,
  };
}

function loadResult(extra: Record<string, unknown> = {}) {
  return {
    runs: 1,
    date: "2026-12-23T12:00:00.000Z",
    obsidian: "1.15.1",
    otherObsidians: 0,
    vault: { feeds: 205, articles: 40 },
    machine: { cpu: "Test CPU", threads: 8, memoryGb: 16, os: "Test 1" },
    builds: {
      candidate: { version: "2.9.0", hash: "aaaaaaaaaaaa" },
      previous: { version: "2.8.1", hash: "bbbbbbbbbbbb" },
    },
    starts: {
      A: [start(600)],
      "B-closed": [start(1100)],
      "B-open": [start(1400, { dashboardReadyMs: 1500 })],
      "previous-closed": [start(1000)],
      "previous-open": [start(1200, { dashboardReadyMs: 1300 })],
    },
    ...extra,
  };
}

describe("gauntlet options", () => {
  it("measures five runs of the reference vault unless told otherwise", () => {
    expect(parseArgs(["load"])).toMatchObject({
      part: "load",
      runs: 5,
      feeds: 205,
      articles: 40,
      previous: undefined,
    });
    expect(
      parseArgs(["load", "--runs", "3", "--previous", "old-build"]),
    ).toMatchObject({ runs: 3, previous: "old-build" });
  });

  it.each([
    [[]],
    [["other"]],
    [["load", "--runs", "0"]],
    [["load", "--runs", "many"]],
    [["load", "--previous"]],
    [["load", "--unknown", "1"]],
    [["tasks"]],
  ])("refuses %j", (argv: string[]) => {
    expect(() => parseArgs(argv)).toThrow();
  });

  it("names the files a build folder lacks", () => {
    const dir = tempDir();
    writeFileSync(join(dir, "main.js"), "");
    expect(() => describeBuild(dir)).toThrow("manifest.json, styles.css");
  });
});

describe("gauntlet vault", () => {
  it("stores every feed at an address of the fixture server", () => {
    const files = buildGauntletFiles({ feeds: 4, articles: 3 });
    const settings = JSON.parse(files["rss-dashboard-data/data.json"]) as {
      feeds: { url: string }[];
    };
    expect(settings.feeds).toHaveLength(4);
    for (const feed of settings.feeds) {
      expect(feed.url).toMatch(
        /^http:\/\/127\.0\.0\.1:8787\/gauntlet\/feeds\/\d+\.xml$/,
      );
    }
    const shard = JSON.parse(
      files["rss-dashboard-data/feeds/gauntlet-1.json"],
    ) as { items: unknown[] };
    expect(shard.items).toHaveLength(3);
  });

  it("starts each setup with its own plugin switch and open tab", () => {
    const vault = tempDir();
    mkdirSync(join(vault, ".obsidian"));
    const read = (name: string) =>
      readFileSync(join(vault, ".obsidian", name), "utf8");

    applySetup(vault, { plugin: false, dashboard: false });
    expect(JSON.parse(read("community-plugins.json"))).toEqual([]);
    expect(read("workspace.json")).not.toContain("rss-dashboard-view");

    applySetup(vault, { plugin: true, dashboard: true });
    expect(JSON.parse(read("community-plugins.json"))).toEqual([
      "rss-dashboard",
    ]);
    expect(read("workspace.json")).toContain("rss-dashboard-view");
  });
});

describe("gauntlet feeds", () => {
  it("adds newer articles in a later round and keeps the stored ones", () => {
    const stored = gauntletArticles(2, { articles: 3 });
    const refreshed = gauntletArticles(2, { articles: 3, round: 1 });
    expect(refreshed).toHaveLength(3 + NEW_ARTICLES_PER_ROUND);
    expect(refreshed.slice(NEW_ARTICLES_PER_ROUND)).toEqual(stored);
    const times = refreshed.map((entry) => Date.parse(entry.pubDate));
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });

  it("is served by the fixture server, which picks up a new round", async () => {
    const gauntlet = { articles: 2, round: 0 };
    const server = await startFixtureServer({
      port: 0,
      log: () => {},
      gauntlet,
    });
    try {
      const { port } = server.address() as AddressInfo;
      const origin = `http://127.0.0.1:${port}`;
      const [feed] = gauntletFeeds(1, origin);
      const countItems = async () => {
        const body = (await fetchText(feed.url)).body;
        const xml = new DOMParser().parseFromString(body, "text/xml");
        expect(xml.querySelector("parsererror")).toBeNull();
        return xml.querySelectorAll("item").length;
      };
      expect(await countItems()).toBe(2);
      gauntlet.round = 1;
      expect(await countItems()).toBe(2 + NEW_ARTICLES_PER_ROUND);

      const [article] = gauntletArticles(1, { origin });
      expect((await fetchText(article.link)).status).toBe(200);
      expect((await fetchText(`${origin}/gauntlet/feeds/0.xml`)).status).toBe(
        404,
      );
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

describe("gauntlet load times", () => {
  it("measures the previous release only when a build of it is given", () => {
    const ids = (previous: boolean) =>
      setupsFor({ previous }).map((setup) => setup.id);
    expect(ids(false)).toEqual(["A", "B-closed", "B-open"]);
    expect(ids(true)).toEqual([
      "A",
      "B-closed",
      "B-open",
      "previous-closed",
      "previous-open",
    ]);
  });

  it("leaves starts that shared the machine out of the median", () => {
    const summary = summarizeStarts([
      start(600),
      start(700),
      start(5000, { foreignProcesses: 2 }),
    ]);
    expect(summary.layoutReadyMs).toBe(650);
    expect(summary.contaminated).toBe(1);
    expect(summary.pass).toBe(true);
  });

  it("keeps shared starts when there is no other", () => {
    expect(
      summarizeStarts([start(900, { foreignProcesses: 1 })]).layoutReadyMs,
    ).toBe(900);
  });

  it("reports the cost of the plugin against the previous release", () => {
    const report = formatLoadReport(loadResult());
    expect(report).toContain("**Result:** PASS");
    expect(report).toContain("| Closed | 400 ms | 500 ms | +100 ms (+25%) |");
    expect(report).toContain("| Open | 600 ms | 800 ms | +200 ms (+33%) |");
    expect(report).toContain("RSS Dashboard 2.8.1");
    expect(report).toContain("**Obsidian:** 1.15.1");
  });

  it("fails on a start that did not complete, not on a slow one", () => {
    const slow = loadResult();
    slow.starts["B-open"] = [start(60_000)];
    expect(loadPassed(slow)).toBe(true);

    const broken = loadResult();
    const failed = { error: "The plugin did not load." };
    const result = {
      ...broken,
      starts: { ...broken.starts, "B-closed": [failed] },
    };
    expect(loadPassed(result)).toBe(false);
    const report = formatLoadReport(result);
    expect(report).toContain("**Result:** FAIL");
    expect(report).toContain("The plugin did not load.");
  });

  it("leaves the comparison empty without a previous release", () => {
    const { starts, builds } = loadResult();
    const report = formatLoadReport(
      loadResult({
        builds: { candidate: builds.candidate },
        starts: {
          A: starts.A,
          "B-closed": starts["B-closed"],
          "B-open": starts["B-open"],
        },
      }),
    );
    expect(report).toContain("**Previous release:** not measured");
    expect(report).toContain("| Closed | - | 500 ms | - |");
    expect(describeChange(500, null)).toBe("-");
  });

  it("warns when another Obsidian was open", () => {
    expect(formatLoadReport(loadResult({ otherObsidians: 1 }))).toContain(
      "1 other Obsidian(s) were open",
    );
  });
});

describe("startup measurement", () => {
  const vaultPage = "app://obsidian.md/index.html";
  /** A page that answers each call with the next reply. */
  const pageThatAnswers = (replies: (string | Error)[]) => {
    const asked: string[] = [];
    return {
      asked,
      send: (_method: string, params?: object) => {
        asked.push((params as { expression: string }).expression);
        const reply = replies.shift();
        return reply instanceof Error
          ? Promise.reject(reply)
          : Promise.resolve({ result: { value: reply } });
      },
    };
  };

  it("waits until the blank page is replaced by the vault", async () => {
    const page = pageThatAnswers(["about:blank", vaultPage, "measured"]);
    await expect(evaluateInVaultPage(page, "measure()")).resolves.toBe(
      "measured",
    );
    expect(page.asked).toEqual(["location.href", "location.href", "measure()"]);
  });

  it("measures again when the page is replaced during the measurement", async () => {
    const page = pageThatAnswers([
      vaultPage,
      new Error("Execution context was destroyed."),
      vaultPage,
      "measured",
    ]);
    await expect(evaluateInVaultPage(page, "measure()")).resolves.toBe(
      "measured",
    );
  });

  it("reports any other failure, and a vault that never loads", async () => {
    await expect(
      evaluateInVaultPage(
        pageThatAnswers([
          vaultPage,
          new Error("The dashboard never finished."),
        ]),
        "measure()",
      ),
    ).rejects.toThrow("never finished");
    await expect(
      evaluateInVaultPage(pageThatAnswers(["about:blank"]), "measure()", 1),
    ).rejects.toThrow("did not load in time");
  });

  it("does not wait for the plugin, so a start with it off can be measured", async () => {
    const state: unknown = await vm.runInNewContext(
      startupExpression("rss-dashboard", { dashboard: false, timeoutMs: 1000 }),
      {
        performance,
        setTimeout: () => 0,
        app: {
          workspace: {
            layoutReady: false,
            onLayoutReady: (callback: () => void) => callback(),
            getLeavesOfType: () => [],
          },
          plugins: { plugins: {}, manifests: {} },
        },
      },
    );
    expect(state).toMatchObject({
      pluginLoaded: false,
      dashboardOpen: false,
      dashboardReadyMs: null,
      observedLate: false,
    });
  });

  it.each([
    [{ pluginLoaded: true, dashboardOpen: false }, false, false],
    [{ pluginLoaded: false, dashboardOpen: false }, true, false],
    [{ pluginLoaded: true, dashboardOpen: false }, true, true],
    [{ pluginLoaded: true, dashboardOpen: true }, true, false],
  ])(
    "refuses %j when plugin is %s and dashboard is %s",
    (state, plugin, dashboard) => {
      expect(() => assertStartupSetup(state, { plugin, dashboard })).toThrow();
    },
  );

  it("counts each open Obsidian once", () => {
    const line = (commandLine: string) => ({ pid: 1, commandLine });
    expect(
      countOtherObsidians([
        line('"C:\\Program Files\\Obsidian\\Obsidian.exe" "C:\\notes"'),
        line('"C:\\Program Files\\Obsidian\\Obsidian.exe" --type=renderer'),
        line("/opt/obsidian/obsidian --remote-debugging-port=0"),
        line("node C:\\Coding\\obsidian-rss-dashboard\\scripts\\x.mjs"),
      ]),
    ).toBe(2);
  });
});

describe("gauntlet feed that answers late", () => {
  it("holds a refresh open and counts the answers still due", async () => {
    const gauntlet = { articles: 1, round: 0, delayMs: 60_000, pending: 0 };
    const server = await startFixtureServer({
      port: 0,
      log: () => {},
      gauntlet,
    });
    try {
      const { port } = server.address() as AddressInfo;
      const [feed] = gauntletFeeds(1, `http://127.0.0.1:${port}`);
      const request = get(feed.url);
      request.on("error", () => {});
      await vi.waitFor(() => expect(gauntlet.pending).toBe(1));
      request.destroy();
      await vi.waitFor(() => expect(gauntlet.pending).toBe(0));
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

describe("gauntlet clicks", () => {
  const attribute = "data-target";
  const marked = () => document.querySelector(`[${attribute}]`)?.id;

  beforeEach(() => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
      function (this: Element) {
        const size = this.closest("[data-hidden]") ? 0 : 20;
        return new DOMRect(0, 0, size, size);
      },
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  const show = (html: string) => {
    const page = new DOMParser().parseFromString(html, "text/html");
    document.body.replaceChildren(...page.body.children);
  };
  const click = (name: string, options = {}) =>
    markControl(document, {
      name,
      selector: "button, [role]",
      attribute,
      ...options,
    });

  it("finds a visible control by its label, without the shortcut", () => {
    show(
      '<button data-hidden aria-label="Mark as read"></button><button id="read" aria-label="Mark as read (m)"></button>',
    );
    expect(click("Mark as read")).toEqual({ ok: true });
    expect(marked()).toBe("read");
  });

  it("refuses to choose between two controls with one name", () => {
    show('<button id="a">Save</button><button id="b">Save</button>');
    expect(click("Save")).toHaveProperty("error");
    expect(click("Save", { last: true })).toEqual({ ok: true });
    expect(marked()).toBe("b");
  });

  it("clicks the button, not a wider wrapper with the same text", () => {
    show(
      '<div role="group" id="row"><button id="import">Import</button></div>',
    );
    expect(click("Import")).toEqual({ ok: true });
    expect(marked()).toBe("import");
  });

  it("reports a control that is not there", () => {
    show("<button>Other</button>");
    expect(click("Save")).toEqual({
      error: 'No visible control is named "Save".',
    });
  });

  it("finds the field that follows a label", () => {
    show(
      '<div><span>Name</span><input id="name"><span>Folder</span><input id="folder"></div>',
    );
    markField(document, { name: "Folder", attribute });
    expect(marked()).toBe("folder");
  });
});

describe("gauntlet console errors", () => {
  const logged = (
    type: string,
    value: string,
    url = "app://obsidian.md/app.js",
  ) => ({
    type,
    args: [{ value }],
    stackTrace: { callFrames: [{ url }] },
  });

  it("counts errors that name the plugin or come from its code", () => {
    const method = "Runtime.consoleAPICalled";
    expect(pluginError(method, logged("error", "[RSS dashboard] Failed"))).toBe(
      "[RSS dashboard] Failed",
    );
    expect(
      pluginError(method, logged("error", "Failed", "plugin:rss-dashboard")),
    ).toBe("Failed");
    expect(pluginError(method, logged("error", "Another plugin"))).toBeNull();
    expect(
      pluginError(method, logged("warning", "[RSS dashboard] Slow")),
    ).toBeNull();
  });

  it("counts an uncaught exception from the plugin", () => {
    expect(
      pluginError("Runtime.exceptionThrown", {
        exceptionDetails: {
          text: "Uncaught",
          exception: { description: "TypeError: x\n  at y" },
          stackTrace: { callFrames: [{ url: "plugin:rss-dashboard" }] },
        },
      }),
    ).toBe("TypeError: x");
  });
});

describe("gauntlet task checks", () => {
  it.each([
    ["Could not read C:\\Users\\Jo Doe\\AppData\\profile\\port."],
    ["Could not read c:/Users/Jo Doe/AppData/profile/port."],
    ["at file:///C:/Users/Jo%20Doe/scripts/x.mjs:1"],
    ["Could not read /home/jo/profile/port."],
    ["Could not read /Users/jo/profile/port."],
  ])("keeps the user's name out of a shared report: %s", (error) => {
    const { rows, runs } = withoutUserFolders({ rows: [{ error }], runs: 5 });
    expect(rows[0].error).toContain("<user folder>");
    expect(rows[0].error).not.toMatch(/jo/i);
    expect(rows[0].error).toMatch(/port|x\.mjs/);
    expect(runs).toBe(5);
  });

  it("names the articles and settings that did not come back", () => {
    expect(
      changedStates(
        { a: { read: true }, b: { starred: true } },
        { a: { read: true }, b: {}, c: {} },
      ),
    ).toEqual(["b"]);
    expect(
      snapshotDifferences(
        { tags: ["x"], feeds: [1] },
        { tags: [], feeds: [1] },
      ),
    ).toEqual(["tags"]);
  });

  it("reports each check and links the screenshots of a failure", () => {
    const passed = { name: "Add a feed", pass: true };
    const failed = {
      name: "Add a feed",
      phase: "after a restart",
      pass: false,
      error: "It is gone.",
      shots: ["1-add.png"],
    };
    const result = {
      builds: { candidate: { version: "3.0.0", hash: "abc" } },
      obsidian: "1.16.2",
      date: "2026-12-23",
      rows: [passed, failed],
    };
    expect(checksPassed(result)).toBe(false);
    expect(checksPassed({ ...result, rows: [passed] })).toBe(true);
    expect(checksPassed({ ...result, rows: [] })).toBe(false);
    const report = formatChecksReport("user tasks", result);
    expect(report).toContain("FAIL (1 of 2 passed)");
    expect(report).toContain("| Add a feed (after a restart) | FAIL |");
    expect(report).toContain("It is gone. [1-add.png](screenshots/1-add.png)");
  });
});
