// Runs the click-through parts of the release gauntlet (#2138) and writes their
// report: part 2, the user tasks, with a restart and an upgrade after them.
// See docs/development/release-gauntlet.md.
import { mkdirSync } from "node:fs";
import path from "node:path";
import { App } from "./gauntlet-app.mjs";
import { addCoreFiles, CORE_CHECKS, keepRefreshing } from "./gauntlet-core.mjs";
import { startFixtureServer } from "./fixture-server.mjs";
import { FIXTURE_SERVER_HOST } from "./generate-fixture-vault.mjs";
import {
  closeSession,
  openSession,
  relaunch,
  stopAndWait,
} from "./gauntlet-session.mjs";
import {
  SNAPSHOT_EXPRESSION,
  snapshotDifferences,
  TASKS,
} from "./gauntlet-tasks.mjs";
import { setupGauntletVault } from "./gauntlet-vault.mjs";
import { copyBuild } from "./setup-fixture-vault.mjs";

/** Few feeds, so every article a task needs is on the dashboard's first page. */
const TASK_FEEDS = 6;
const TASK_ARTICLES = 10;
const RESTARTED = "after a restart";
const UPGRADE = "Upgrade from the previous stable release";

const message = (error) =>
  error instanceof Error ? error.message : String(error);

/**
 * Runs `step` and records it as one row. A failure takes a screenshot of each
 * open window and closes what the step left open, so the next step still runs.
 */
async function record(rows, { name, phase, app, shots, log }, step) {
  const row = { name, phase, pass: true };
  try {
    await step();
  } catch (error) {
    row.pass = false;
    row.error = message(error);
    row.shots = [];
    const slug = `${rows.length + 1}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
    for (const [suffix, page] of [
      ["", app.window],
      ["-settings", app.settings],
    ]) {
      if (!page) continue;
      const file = `${slug}${suffix}.png`;
      try {
        await page.shot(path.join(shots, file));
        row.shots.push(file);
      } catch {
        // The window that failed can be gone; the error is still reported.
      }
    }
    await app.reset().catch(() => {});
  }
  rows.push(row);
  log(
    `${row.pass ? "PASS" : "FAIL"} ${name}${phase ? ` (${phase})` : ""}${row.error ? `: ${row.error}` : ""}`,
  );
  return row;
}

async function restart(app, { exe }) {
  app.detach();
  await closeSession(app.profile);
  relaunch({ exe, profile: app.profile });
  await app.attach();
  await app.openDashboard();
}

/** Runs the user tasks, then checks each one again after a restart. */
async function runTasks({ app, rows, context, options }) {
  const { shots, log, exe } = options;
  const done = [];
  for (const task of TASKS) {
    const row = await record(
      rows,
      { name: task.name, app, shots, log },
      async () => {
        await task.run(context);
      },
    );
    if (row.pass) done.push(task);
  }
  await record(
    rows,
    { name: "Restart Obsidian", app, shots, log },
    async () => {
      await restart(app, { exe });
    },
  );
  for (const task of done) {
    await record(
      rows,
      { name: task.name, phase: RESTARTED, app, shots, log },
      async () => {
        await task.kept(context);
      },
    );
  }
}

/** Runs the core Obsidian checks, each while a refresh of all feeds waits. */
async function runCore({ app, rows, context, options }) {
  const { shots, log } = options;
  for (const { name, refreshing = true, run } of CORE_CHECKS) {
    await record(rows, { name, app, shots, log }, async () => {
      if (refreshing) await keepRefreshing(context);
      await run(context);
    });
  }
}

/** Opens a vault with the previous release, then again with the candidate. */
async function runUpgrade({ rows, options, builds, origin }) {
  const { exe, workDir, shots, log } = options;
  const vault = path.join(workDir, "upgrade-vault");
  const profile = path.join(workDir, "upgrade-profile");
  const app = new App({
    profile,
    vault,
    downloads: path.join(workDir, "upgrade-downloads"),
  });
  try {
    await record(rows, { name: UPGRADE, app, shots, log }, async () => {
      setupGauntletVault({
        target: vault,
        buildDir: builds.previous.dir,
        feeds: TASK_FEEDS,
        articles: TASK_ARTICLES,
        origin,
      });
      openSession({ exe, profile, vault, buildDir: builds.previous.dir });
      await app.attach();
      const read = async () =>
        JSON.parse(await app.window.run(SNAPSHOT_EXPRESSION));
      const version = () =>
        app.window.run("app.plugins.plugins['rss-dashboard'].manifest.version");
      if ((await version()) !== builds.previous.version) {
        throw new Error("The previous release did not run.");
      }
      const before = await read();
      app.detach();
      await closeSession(profile);

      copyBuild(builds.candidate.dir, vault);
      await restart(app, { exe });
      if ((await version()) !== builds.candidate.version) {
        throw new Error("The candidate did not run after the upgrade.");
      }
      const lost = snapshotDifferences(before, await read());
      if (lost.length > 0) {
        throw new Error(`The upgrade changed: ${lost.join(", ")}.`);
      }
    });
  } finally {
    app.detach();
    await stopAndWait(profile);
  }
}

/** Runs one click-through part and returns its rows. */
export async function runChecks({
  part,
  exe,
  workDir,
  out,
  builds,
  log = console.log,
}) {
  const shots = path.join(out, "screenshots");
  mkdirSync(shots, { recursive: true });
  const options = { exe, workDir, shots, log };
  const gauntlet = {
    articles: TASK_ARTICLES,
    round: 0,
    delayMs: 0,
    pending: 0,
  };
  const server = await startFixtureServer({ port: 0, gauntlet, log: () => {} });
  const origin = `http://${FIXTURE_SERVER_HOST}:${server.address().port}`;
  const vault = path.join(workDir, "vault");
  const profile = path.join(workDir, "profile");
  const app = new App({
    profile,
    vault,
    downloads: path.join(workDir, "downloads"),
  });
  const rows = [];
  let obsidian = null;
  try {
    setupGauntletVault({
      target: vault,
      buildDir: builds.candidate.dir,
      feeds: TASK_FEEDS,
      articles: TASK_ARTICLES,
      origin,
    });
    if (part === "core") addCoreFiles(app);
    openSession({ exe, profile, vault, buildDir: builds.candidate.dir });
    await app.attach();
    obsidian = await app.window.version();
    await app.openDashboard();
    const context = { app, origin, gauntlet, workDir };
    if (part === "core") {
      await runCore({ app, rows, context, options });
    } else {
      await runTasks({ app, rows, context, options });
      app.detach();
      await stopAndWait(profile);
      await runUpgrade({ rows, options, builds, origin });
    }
  } finally {
    app.detach();
    await stopAndWait(profile);
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  return { rows, obsidian };
}

export function checksPassed(result) {
  return result.rows.length > 0 && result.rows.every((row) => row.pass);
}

/** The Markdown report of a click-through part. */
export function formatChecksReport(title, result) {
  const { candidate, previous } = result.builds;
  const failed = result.rows.filter((row) => !row.pass);
  const lines = [
    `# Release gauntlet: ${title}`,
    "",
    `- **Result:** ${checksPassed(result) ? "PASS" : "FAIL"} (${result.rows.length - failed.length} of ${result.rows.length} passed)`,
    `- **Candidate:** RSS Dashboard ${candidate.version}, \`main.js\` ${candidate.hash}${candidate.commit ? `, commit ${candidate.commit}` : ""}`,
    ...(previous
      ? [
          `- **Previous release:** RSS Dashboard ${previous.version}, \`main.js\` ${previous.hash}`,
        ]
      : []),
    `- **Obsidian:** ${result.obsidian ?? "unknown"}`,
    "- **Other plugins:** none",
    `- **Date:** ${result.date}`,
    "",
    "| Check | Result |",
    "| --- | --- |",
    ...result.rows.map(
      (row) =>
        `| ${row.name}${row.phase ? ` (${row.phase})` : ""} | ${row.pass ? "PASS" : "FAIL"} |`,
    ),
  ];
  if (failed.length > 0) {
    lines.push("", "**Failures**", "");
    for (const row of failed) {
      const links = row.shots.map((file) => `[${file}](screenshots/${file})`);
      lines.push(
        `- **${row.name}${row.phase ? ` (${row.phase})` : ""}:** ${row.error}${links.length > 0 ? ` ${links.join(", ")}` : ""}`,
      );
    }
  }
  return `${lines.join("\n")}\n`;
}
