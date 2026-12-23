// Part 1 of the release gauntlet (#2138): cold start times with RSS Dashboard
// off, on with the dashboard tab closed, and on with it open, for the candidate
// and optionally the previous stable release.
// See docs/development/release-gauntlet.md.
import path from "node:path";
import {
  foreignProcesses,
  measureStartup,
  median,
  toolProcessCount,
} from "./benchmark-plugin-load.mjs";
import {
  countOtherObsidians,
  prepareProfile,
  stopAndWait,
} from "./gauntlet-session.mjs";
import { applySetup, setupGauntletVault } from "./gauntlet-vault.mjs";
import { PLUGIN_ID } from "./generate-fixture-vault.mjs";

/**
 * The measured setups. `build` names whose vault a setup starts: A has the
 * plugin off, so it needs no second copy for the previous release.
 */
export const SETUPS = [
  {
    id: "A",
    name: "Plugin off",
    build: "candidate",
    plugin: false,
    dashboard: false,
  },
  {
    id: "B-closed",
    name: "Plugin on, dashboard tab closed",
    build: "candidate",
    plugin: true,
    dashboard: false,
  },
  {
    id: "B-open",
    name: "Plugin on, dashboard tab open",
    build: "candidate",
    plugin: true,
    dashboard: true,
  },
  {
    id: "previous-closed",
    name: "Previous release, dashboard tab closed",
    build: "previous",
    plugin: true,
    dashboard: false,
  },
  {
    id: "previous-open",
    name: "Previous release, dashboard tab open",
    build: "previous",
    plugin: true,
    dashboard: true,
  },
];

export function setupsFor({ previous }) {
  return SETUPS.filter((setup) => setup.build === "candidate" || previous);
}

/**
 * The medians of one setup. Starts that shared the machine with lint, test or
 * build processes count only when no start had it alone.
 */
export function summarizeStarts(starts) {
  const done = starts.filter((start) => !start.error);
  const clean = done.filter((start) => start.foreignProcesses === 0);
  const pool = clean.length > 0 ? clean : done;
  const layout = pool.map((start) => start.layoutReadyMs);
  const dashboard = pool
    .map((start) => start.dashboardReadyMs)
    .filter((ms) => ms !== null);
  return {
    pass: starts.length > 0 && done.length === starts.length,
    layoutReadyMs: median(layout),
    fastestMs: layout.length > 0 ? Math.min(...layout) : null,
    slowestMs: layout.length > 0 ? Math.max(...layout) : null,
    dashboardReadyMs: median(dashboard),
    contaminated: done.length - clean.length,
    late: pool.filter((start) => start.observedLate).length,
    errors: starts.flatMap((start) => (start.error ? [start.error] : [])),
  };
}

function minus(a, b) {
  return a === null || b === null ? null : a - b;
}

/** A difference as `+120 ms (+8%)`, or a dash when a side is missing. */
export function describeChange(candidate, previous) {
  const difference = minus(candidate ?? null, previous ?? null);
  if (difference === null) return "-";
  const sign = difference > 0 ? "+" : "";
  const share =
    previous === 0
      ? ""
      : ` (${sign}${Math.round((difference / previous) * 100)}%)`;
  return `${sign}${difference} ms${share}`;
}

const ms = (value) => (value === null ? "-" : `${value} ms`);

/** The Markdown report for one load run. */
export function formatLoadReport(result) {
  const summary = Object.fromEntries(
    Object.entries(result.starts).map(([id, starts]) => [
      id,
      summarizeStarts(starts),
    ]),
  );
  const { candidate, previous } = result.builds;
  const m = result.machine;
  const lines = [
    "# Release gauntlet: load times",
    "",
    `- **Result:** ${loadPassed(result) ? "PASS" : "FAIL"} (every start completed in the setup it measures; times do not fail the run)`,
    `- **Candidate:** RSS Dashboard ${candidate.version}, \`main.js\` ${candidate.hash}${candidate.commit ? `, commit ${candidate.commit}` : ""}`,
    `- **Previous release:** ${previous ? `RSS Dashboard ${previous.version}, \`main.js\` ${previous.hash}` : "not measured"}`,
    `- **Obsidian:** ${result.obsidian ?? "unknown"}`,
    "- **Other plugins:** none",
    `- **Vault:** ${result.vault.feeds} feeds, ${result.vault.feeds * result.vault.articles} articles`,
    `- **Machine:** ${m.cpu} (${m.threads} threads, ${m.memoryGb} GB), ${m.os}`,
    `- **Date:** ${result.date}`,
    "",
    `Median of ${result.runs} cold starts, taken in turns, after one start that is not counted.`,
    "",
    "| Setup | Result | Workspace ready | Range | Dashboard shown |",
    "| --- | --- | --- | --- | --- |",
  ];
  const measured = SETUPS.filter((setup) => summary[setup.id]);
  for (const setup of measured) {
    const s = summary[setup.id];
    const range =
      s.fastestMs === null ? "-" : `${s.fastestMs} to ${s.slowestMs} ms`;
    lines.push(
      `| ${setup.name} | ${s.pass ? "PASS" : "FAIL"} | ${ms(s.layoutReadyMs)} | ${range} | ${ms(s.dashboardReadyMs)} |`,
    );
  }

  const off = summary.A?.layoutReadyMs ?? null;
  const cost = (id) => minus(summary[id]?.layoutReadyMs ?? null, off);
  lines.push(
    "",
    "**What RSS Dashboard adds to a start** (workspace ready, minus the start with the plugin off)",
    "",
    "| Dashboard tab | Previous release | Candidate | Change |",
    "| --- | --- | --- | --- |",
  );
  for (const tab of ["closed", "open"]) {
    const before = cost(`previous-${tab}`);
    const after = cost(`B-${tab}`);
    lines.push(
      `| ${tab === "open" ? "Open" : "Closed"} | ${ms(before)} | ${ms(after)} | ${describeChange(after, before)} |`,
    );
  }

  const notes = measured.flatMap((setup) => {
    const s = summary[setup.id];
    return [
      ...s.errors.map((error) => `${setup.name}: ${error}`),
      ...(s.contaminated > 0
        ? [
            `${setup.name}: ${s.contaminated} start(s) overlapped lint, test or build processes${s.contaminated === result.runs ? ", so the median includes them" : " and are left out"}.`,
          ]
        : []),
      ...(s.late > 0
        ? [
            `${setup.name}: in ${s.late} start(s) the workspace was ready before the script looked, so the time is an upper bound.`,
          ]
        : []),
    ];
  });
  if (result.otherObsidians > 0) {
    notes.push(
      `${result.otherObsidians} other Obsidian(s) were open. Do not compare these times with another run.`,
    );
  }
  if (notes.length > 0) {
    lines.push("", "**Notes**", "", ...notes.map((note) => `- ${note}`));
  }
  return `${lines.join("\n")}\n`;
}

/** Whether every measured start completed. A slow start is not a failure. */
export function loadPassed(result) {
  return Object.values(result.starts).every(
    (starts) => summarizeStarts(starts).pass,
  );
}

/**
 * Runs the part: one vault and one profile for each build, a first start of
 * each setup that is not counted, then `runs` rounds over the setups in turn,
 * so a machine that slows down does so for all of them.
 */
export async function runLoad({
  exe,
  port,
  runs,
  feeds,
  articles,
  workDir,
  builds,
  log = console.log,
}) {
  const sessions = {};
  const starts = {};
  const setups = setupsFor({ previous: Boolean(builds.previous) });
  const otherObsidians = countOtherObsidians();
  let obsidian = null;

  try {
    for (const [name, build] of Object.entries(builds)) {
      log(`Preparing the ${name} vault (RSS Dashboard ${build.version}).`);
      const vault = path.join(workDir, `${name}-vault`);
      const profile = path.join(workDir, `${name}-profile`);
      setupGauntletVault({
        target: vault,
        buildDir: build.dir,
        feeds,
        articles,
      });
      sessions[name] = { vault, profile };
      await prepareProfile({ exe, profile, vault, buildDir: build.dir });
    }

    const ambient = toolProcessCount();
    const start = async (setup) => {
      const { vault, profile } = sessions[setup.build];
      applySetup(vault, setup);
      const before = toolProcessCount();
      try {
        const measured = await measureStartup({
          exe,
          vault,
          port,
          userDataDir: profile,
          pluginId: PLUGIN_ID,
          plugin: setup.plugin,
          dashboard: setup.dashboard,
        });
        obsidian = measured.obsidian;
        return {
          ...measured,
          foreignProcesses: foreignProcesses(
            ambient,
            before,
            toolProcessCount(),
          ),
        };
      } catch (error) {
        return {
          error: error instanceof Error ? error.message : String(error),
        };
      } finally {
        await stopAndWait(profile);
      }
    };

    for (let round = 0; round <= runs; round += 1) {
      for (const setup of setups) {
        const measured = await start(setup);
        log(
          `${round === 0 ? "Warm-up" : `Run ${round}/${runs}`}, ${setup.name}: ${measured.error ?? `${measured.layoutReadyMs} ms`}`,
        );
        if (round > 0) (starts[setup.id] ??= []).push(measured);
      }
    }
  } finally {
    for (const { profile } of Object.values(sessions)) {
      await stopAndWait(profile);
    }
  }
  return { runs, starts, obsidian, otherObsidians, vault: { feeds, articles } };
}
