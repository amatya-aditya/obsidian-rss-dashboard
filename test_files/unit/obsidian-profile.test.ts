import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, posix, resolve, win32 } from "node:path";

import { createPackageWithOptions } from "@electron/asar";
import { afterEach, describe, expect, it } from "vitest";

import {
  DESKTOP_FLOOR,
  assessVersion,
  assessViewport,
  buildDoctorReport,
  compareFixtureBuild,
  compareRunningBuild,
  countLoadedAppLines,
  installerAsarPath,
  parseArgs,
  parseLoadedAppLog,
  pathFlavour,
  prepareProfileForLaunch,
  primeProfile,
  profileProcessIds,
  readPluginFloor,
  runCommand,
  selectExpectedVersion,
  stopProfile,
  waitForProfileLoad,
} from "../../scripts/obsidian-profile.mjs";

const temporaryDirectories: string[] = [];

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function makeTemporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), "rss-dashboard-profile-"));
  temporaryDirectories.push(directory);
  return directory;
}

async function buildAsar(
  directory: string,
  version: string,
  name = `obsidian-${version}.asar`,
): Promise<string> {
  const source = join(directory, `source-${version}-${name}`);
  mkdirSync(source, { recursive: true });
  writeFileSync(
    join(source, "package.json"),
    JSON.stringify({ name: "obsidian-dev", version }),
  );
  const asarPath = join(directory, name);
  await createPackageWithOptions(source, asarPath, {});
  return asarPath;
}

describe("parseArgs", () => {
  it("defaults to the installed app and the repo's fixture vault", () => {
    const options = parseArgs(["doctor"], {
      APPDATA: "C:\\Users\\me\\AppData\\Roaming",
    });

    expect(options).toMatchObject({
      command: "doctor",
      installer: "C:\\Program Files\\Obsidian\\Obsidian.exe",
      appData: join("C:\\Users\\me\\AppData\\Roaming", "obsidian"),
      refresh: false,
      fetch: false,
      verify: false,
    });
    expect(String(options.vault).endsWith(".fixture-vault")).toBe(true);
  });

  it("reads every flag, with and without an equals sign", () => {
    const options = parseArgs([
      "--profile=C:\\tmp\\p",
      "--installer",
      "D:\\Obsidian\\Obsidian.exe",
      "--repo",
      "C:\\repo",
      "--vault=C:\\repo\\.fixture-vault",
      "--expect-version",
      "1.15.0",
      "--refresh",
      "--json",
      "doctor",
    ]);

    expect(options).toMatchObject({
      command: "doctor",
      profile: "C:\\tmp\\p",
      installer: "D:\\Obsidian\\Obsidian.exe",
      repo: "C:\\repo",
      vault: "C:\\repo\\.fixture-vault",
      expectVersion: "1.15.0",
      refresh: true,
      json: true,
    });
  });

  it("makes a relative profile absolute, so stop finds what a launch opened", () => {
    expect(parseArgs(["--profile", "bench", "stop"], {}).profile).toBe(
      resolve("bench"),
    );
  });

  it("requires a profile for prime and refuses a malformed expected version", () => {
    expect(() => parseArgs(["prime"], {})).toThrow(/needs --profile/);
    expect(() => parseArgs(["--expect-version", "1.15", "doctor"], {})).toThrow(
      /version like 1\.15\.0/,
    );
    expect(() => parseArgs(["--allow-version-mismatch", "doctor"], {})).toThrow(
      /Unknown option/,
    );
    expect(() => parseArgs(["--nope"], {})).toThrow(/Unknown option/);
    expect(() => parseArgs(["frobnicate"], {})).toThrow(/Unknown command/);
  });

  it("recognises help without a command", () => {
    expect(parseArgs(["--help"], {}).help).toBe(true);
  });
});

describe("installerAsarPath", () => {
  it("points at the installer's app archive, not its bootstrapper", () => {
    expect(installerAsarPath("C:\\Program Files\\Obsidian\\Obsidian.exe")).toBe(
      "C:\\Program Files\\Obsidian\\resources\\obsidian.asar",
    );
  });

  it("reads a POSIX install path on any host, without turning it into a relative one", () => {
    expect(installerAsarPath("/opt/Obsidian/obsidian")).toBe(
      "/opt/Obsidian/resources/obsidian.asar",
    );
  });

  it("chooses the path flavour from the path, not the host", () => {
    expect(pathFlavour("C:\\Program Files\\Obsidian\\Obsidian.exe")).toBe(
      win32,
    );
    expect(pathFlavour("/opt/Obsidian/obsidian")).toBe(posix);
  });
});

describe("parseLoadedAppLog", () => {
  it("takes the last load line, because a relaunch appends another", () => {
    const text = [
      "2026-11-11 18:06:12 Loaded main app package C:\\Program Files\\Obsidian\\resources\\obsidian.asar",
      "2026-11-11 18:06:13 Checking for update using Github",
      "2026-11-11 18:06:15 Update complete.",
      "2026-11-11 18:10:02 Loaded updated app C:\\Users\\me\\AppData\\Roaming\\obsidian\\obsidian-1.15.0.asar",
    ].join("\n");

    const loaded = parseLoadedAppLog(text, (path) =>
      path.endsWith("obsidian-1.15.0.asar") ? "1.15.0" : "1.14.4",
    );

    expect(loaded).toEqual({
      path: "C:\\Users\\me\\AppData\\Roaming\\obsidian\\obsidian-1.15.0.asar",
      version: "1.15.0",
    });
  });

  it("reports nothing when the log has no load line yet", () => {
    expect(parseLoadedAppLog("", () => "1.15.0")).toBeUndefined();
    expect(
      parseLoadedAppLog("Checking for update using Github"),
    ).toBeUndefined();
  });
});

describe("waitForProfileLoad", () => {
  it("allows a slow first launch time to append its load line", async () => {
    const profile = makeTemporaryDirectory();
    const logPath = join(profile, "obsidian.log");
    const loadLine =
      "2026-11-11 18:10:02 Loaded updated app C:\\profile\\obsidian-1.15.0.asar";
    let elapsed = 0;

    const result = await waitForProfileLoad(profile, 0, {
      now: () => elapsed,
      delay: async (milliseconds) => {
        elapsed += milliseconds;
        if (elapsed >= 35_000) {
          writeFileSync(
            logPath,
            `${loadLine}\n2026-11-11 18:10:03 Checking for update using Github`,
          );
        }
      },
    });

    expect(result.observed).toBe(true);
    expect(result.loaded?.path).toBe("C:\\profile\\obsidian-1.15.0.asar");
    expect(countLoadedAppLines(readFileSync(logPath, "utf8"))).toBe(1);
  });
});

describe("selectExpectedVersion", () => {
  const profileAsar = {
    version: "1.15.0",
    path: "profile/obsidian-1.15.0.asar",
  };
  const newestLocal = {
    version: "1.15.0",
    path: "roaming/obsidian-1.15.0.asar",
  };

  it("prefers an explicit expectation over anything derived", () => {
    expect(
      selectExpectedVersion({
        expectVersion: "1.16.0",
        profileAsar,
        newestLocal,
        installerVersion: "1.14.4",
      }),
    ).toEqual({ version: "1.16.0", source: "expect-version" });
  });

  it("falls back from the profile to the machine to the installer", () => {
    expect(
      selectExpectedVersion({
        profileAsar,
        newestLocal,
        installerVersion: "1.14.4",
      }),
    ).toEqual({ version: "1.15.0", source: "profile" });
    expect(
      selectExpectedVersion({ newestLocal, installerVersion: "1.14.4" }),
    ).toEqual({ version: "1.15.0", source: "newest-local" });
    expect(selectExpectedVersion({ installerVersion: "1.14.4" })).toEqual({
      version: "1.14.4",
      source: "installer",
    });
    expect(selectExpectedVersion({})).toEqual({
      version: undefined,
      source: "unknown",
    });
  });
});

describe("assessVersion", () => {
  const expected = { version: "1.15.0", source: "profile" };

  it("passes when the loaded build is the expected one", () => {
    const verdict = assessVersion({
      expected,
      loaded: { version: "1.15.0", path: "x" },
      installerVersion: "1.14.4",
    });

    expect(verdict.status).toBe("ok");
  });

  it("warns when the run loaded an older build, and names both", () => {
    const verdict = assessVersion({
      expected,
      loaded: { version: "1.14.4", path: "resources/obsidian.asar" },
      installerVersion: "1.14.4",
    });

    expect(verdict.status).toBe("warn");
    expect(verdict.severity).toBe("older");
    expect(verdict.message).toContain("1.14.4");
    expect(verdict.message).toContain("1.15.0");
    expect(verdict.message).toContain("installer");
    expect(verdict.message).not.toContain("relaunch");
  });

  it("warns, and does not fail, when the run is newer than expected", () => {
    const verdict = assessVersion({
      expected,
      loaded: { version: "1.16.0", path: "x" },
      installerVersion: "1.14.4",
    });

    expect(verdict.status).toBe("warn");
    expect(verdict.severity).toBe("newer");
  });

  it("warns rather than fails when there is no log line or no archive", () => {
    expect(
      assessVersion({ expected, loaded: undefined, installerVersion: "1.14.4" })
        .severity,
    ).toBe("unloaded");
    expect(assessVersion({ expected: { source: "unknown" } }).severity).toBe(
      "unknown",
    );
  });
});

describe("primeProfile", () => {
  it("copies the newest archive the machine already has, offline", async () => {
    const directory = makeTemporaryDirectory();
    const appData = join(directory, "roaming");
    const profile = join(directory, "profile");
    mkdirSync(appData, { recursive: true });
    await buildAsar(appData, "1.15.0");
    writeFileSync(join(appData, "obsidian-1.13.7.asar.backup"), "");

    const result = await primeProfile({
      profile,
      appData,
      log: () => {},
      newestRelease: async () => {
        throw new Error("prime must not need the network");
      },
    });

    expect(result).toMatchObject({ version: "1.15.0", copied: true });
    expect(
      readFileSync(join(profile, "obsidian-1.15.0.asar")).length,
    ).toBeGreaterThan(0);
  });

  it("keeps a profile that already holds the newest archive", async () => {
    const directory = makeTemporaryDirectory();
    const appData = join(directory, "roaming");
    const profile = join(directory, "profile");
    mkdirSync(appData, { recursive: true });
    mkdirSync(profile, { recursive: true });
    await buildAsar(appData, "1.15.0");
    await buildAsar(profile, "1.15.0");

    const result = await primeProfile({ profile, appData, log: () => {} });

    expect(result).toMatchObject({ version: "1.15.0", copied: false });
  });

  it("replaces an older profile archive with the machine's newer one", async () => {
    const directory = makeTemporaryDirectory();
    const appData = join(directory, "roaming");
    const profile = join(directory, "profile");
    mkdirSync(appData, { recursive: true });
    mkdirSync(profile, { recursive: true });
    await buildAsar(appData, "1.15.0");
    await buildAsar(profile, "1.14.4");

    const result = await primeProfile({ profile, appData, log: () => {} });

    expect(result).toMatchObject({ version: "1.15.0", copied: true });
  });

  it("refuses to guess when no archive exists and download is not allowed", async () => {
    const directory = makeTemporaryDirectory();

    await expect(
      primeProfile({
        profile: join(directory, "profile"),
        appData: join(directory, "roaming"),
        log: () => {},
        newestRelease: async () => ({ version: "1.16.0" }),
      }),
    ).rejects.toThrow(/Pass --fetch/);
  });

  it("downloads only when --fetch is passed, and verifies what it wrote", async () => {
    const directory = makeTemporaryDirectory();
    const profile = join(directory, "profile");
    const bytes = readFileSync(await buildAsar(directory, "1.16.0"));

    const result = await primeProfile({
      profile,
      appData: join(directory, "roaming"),
      fetch: true,
      log: () => {},
      newestRelease: async () => ({ version: "1.16.0" }),
      downloadAsar: async () => bytes,
    });

    expect(result).toMatchObject({ version: "1.16.0", copied: true });
  });

  it("refuses a downloaded archive whose own version disagrees", async () => {
    const directory = makeTemporaryDirectory();
    const bytes = readFileSync(await buildAsar(directory, "9.9.9"));

    await expect(
      primeProfile({
        profile: join(directory, "profile"),
        appData: join(directory, "roaming"),
        fetch: true,
        log: () => {},
        newestRelease: async () => ({ version: "1.16.0" }),
        downloadAsar: async () => bytes,
      }),
    ).rejects.toThrow(/refusing to launch/i);
  });
});

describe("compareFixtureBuild and readPluginFloor", () => {
  it("reports a matching, stale and missing build", () => {
    const repo = makeTemporaryDirectory();
    const vault = join(repo, ".fixture-vault");
    const pluginDir = join(vault, ".obsidian", "plugins", "rss-dashboard");
    mkdirSync(pluginDir, { recursive: true });
    writeFileSync(join(repo, "main.js"), "same");
    writeFileSync(join(pluginDir, "main.js"), "same");
    writeFileSync(join(repo, "styles.css"), "new");
    writeFileSync(join(pluginDir, "styles.css"), "old");

    const rows = compareFixtureBuild({ repo, vault });

    expect(rows).toEqual([
      expect.objectContaining({ name: "main.js", state: "match" }),
      expect.objectContaining({ name: "styles.css", state: "stale" }),
    ]);
  });

  it("says so when the worktree has not been built yet", () => {
    const repo = makeTemporaryDirectory();

    expect(compareFixtureBuild({ repo }).map((row) => row.state)).toEqual([
      "no-repo-build",
      "no-repo-build",
    ]);
  });

  it("reads the plugin's declared floor from its manifest", () => {
    const repo = makeTemporaryDirectory();
    writeFileSync(
      join(repo, "manifest.json"),
      JSON.stringify({ version: "2.7.1", minAppVersion: "1.8.7" }),
    );

    expect(readPluginFloor(repo)).toEqual({
      version: "2.7.1",
      minAppVersion: "1.8.7",
    });
    expect(readPluginFloor(makeTemporaryDirectory())).toBeUndefined();
  });
});

describe("compareRunningBuild", () => {
  const matchingBuild = [
    { name: "main.js", state: "match" },
    { name: "styles.css", state: "match" },
  ];
  const source = "function onload(){ /* composition root */ }";

  it("proves the running source is the bytes on disk", () => {
    expect(
      compareRunningBuild({
        build: matchingBuild,
        probe: { instance: true, onloadSource: source },
        vaultMain: `banner\n${source}\nfooter`,
      }),
    ).toMatchObject({
      status: "ok",
      mainJs: "match",
      sourceLength: source.length,
    });
  });

  it("fails when the vault holds a different main.js", () => {
    const verdict = compareRunningBuild({
      build: [{ name: "main.js", state: "stale" }],
      probe: { instance: true, onloadSource: source },
      vaultMain: source,
    });

    expect(verdict.status).toBe("fail");
    expect(verdict.message).toContain("fixture:vault");
  });

  it("fails when the running onload is not in the vault's main.js", () => {
    const verdict = compareRunningBuild({
      build: matchingBuild,
      probe: { instance: true, onloadSource: "function other(){}" },
      vaultMain: source,
    });

    expect(verdict.status).toBe("fail");
    expect(verdict.message).toContain("onload");
  });

  it("is unverifiable without a loaded plugin instance", () => {
    expect(
      compareRunningBuild({
        build: matchingBuild,
        probe: { instance: false },
        vaultMain: source,
      }).status,
    ).toBe("unverifiable");
    expect(
      compareRunningBuild({ build: matchingBuild, vaultMain: source }).status,
    ).toBe("unverifiable");
  });

  it("is unverifiable when the source is native code", () => {
    const verdict = compareRunningBuild({
      build: matchingBuild,
      probe: {
        instance: true,
        onloadSource: "function onload() { [native code] }",
      },
      vaultMain: source,
    });

    expect(verdict.status).toBe("unverifiable");
  });

  it("says the probe could not run instead of blaming the instance", () => {
    const verdict = compareRunningBuild({
      build: matchingBuild,
      probe: {
        ok: false,
        reason:
          "Refusing plugin-build: pass --expect-vault so the probe reads the vault you meant.",
      },
      vaultMain: source,
    });

    expect(verdict.status).toBe("unverifiable");
    expect(verdict.message).toContain("could not be probed");
    expect(verdict.message).toContain("pass --expect-vault");
    expect(verdict.message).not.toContain("instance is not loaded");
  });

  it("does not call an unreadable onload native code", () => {
    const verdict = compareRunningBuild({
      build: matchingBuild,
      probe: { instance: true },
      vaultMain: source,
    });

    expect(verdict.status).toBe("unverifiable");
    expect(verdict.message).toContain("onload");
    expect(verdict.message).not.toContain("[native code]");
  });

  it("fails when the repo has no build or the vault never got one", () => {
    for (const state of ["no-repo-build", "not-copied"]) {
      expect(
        compareRunningBuild({
          build: [{ name: "main.js", state }],
          probe: { instance: true, onloadSource: source },
          vaultMain: undefined,
        }).status,
      ).toBe("fail");
    }
  });
});

describe("buildDoctorReport", () => {
  async function seedMachine(version: string): Promise<{
    repo: string;
    appData: string;
    installer: string;
  }> {
    const root = makeTemporaryDirectory();
    const repo = join(root, "repo");
    const appData = join(root, "roaming");
    const installerDir = join(root, "install");
    mkdirSync(repo, { recursive: true });
    mkdirSync(appData, { recursive: true });
    mkdirSync(join(installerDir, "resources"), { recursive: true });
    writeFileSync(
      join(repo, "manifest.json"),
      JSON.stringify({ version: "2.7.1", minAppVersion: "1.8.7" }),
    );
    await buildAsar(appData, version);
    const installer = join(installerDir, "Obsidian.exe");
    writeFileSync(installer, "");
    await buildAsar(installerDir, "1.14.4", join("resources", "obsidian.asar"));
    return { repo, appData, installer };
  }

  it("names the machine's newest archive when no profile is given", async () => {
    const { repo, appData, installer } = await seedMachine("1.15.0");

    const report = await buildDoctorReport({
      repo,
      appData,
      installer,
      vault: join(repo, ".fixture-vault"),
    });

    expect(report.expected).toEqual({
      version: "1.15.0",
      source: "newest-local",
    });
    expect(report.verdict.severity).toBe("no-profile");
  });

  it("warns when the log shows the installer build loaded", async () => {
    const { repo, appData, installer } = await seedMachine("1.15.0");
    const profile = join(repo, "profile");
    mkdirSync(profile, { recursive: true });
    await buildAsar(profile, "1.15.0");
    writeFileSync(
      join(profile, "obsidian.log"),
      `2026-11-11 18:06:12 Loaded main app package ${installerAsarPath(installer)}\n`,
    );

    const report = await buildDoctorReport({
      repo,
      appData,
      installer,
      profile,
      vault: join(repo, ".fixture-vault"),
    });

    expect(report.expected.source).toBe("profile");
    expect(report.loaded?.version).toBe("1.14.4");
    expect(report.verdict.status).toBe("warn");
  });

  it("passes when the profile holds and loads the newest archive", async () => {
    const { repo, appData, installer } = await seedMachine("1.15.0");
    const profile = join(repo, "profile");
    mkdirSync(profile, { recursive: true });
    const asarPath = await buildAsar(profile, "1.15.0");
    writeFileSync(
      join(profile, "obsidian.log"),
      `2026-11-11 18:10:02 Loaded updated app ${asarPath}\n`,
    );

    const report = await buildDoctorReport({
      repo,
      appData,
      installer,
      profile,
      vault: join(repo, ".fixture-vault"),
    });

    expect(report.verdict.status).toBe("ok");
    expect(report.floorVerdict.status).toBe("ok");
  });

  it("fails the support-floor check against the version that actually loaded", async () => {
    const { repo, appData, installer } = await seedMachine("1.15.0");
    const profile = join(repo, "profile");
    mkdirSync(profile, { recursive: true });
    await buildAsar(profile, "1.15.0");
    writeFileSync(
      join(profile, "obsidian.log"),
      `2026-11-11 18:06:12 Loaded main app package ${installerAsarPath(installer)}\n`,
    );
    await buildAsar(
      join(installer, ".."),
      "1.7.0",
      join("resources", "obsidian.asar"),
    );

    const report = await buildDoctorReport({
      repo,
      appData,
      installer,
      profile,
      expectVersion: "1.15.0",
      vault: join(repo, ".fixture-vault"),
    });

    expect(report.verdict.status).toBe("warn");
    expect(report.floorVerdict.status).toBe("fail");
    expect(report.floorVerdict.message).toContain("1.7.0");
    expect(report.floorVerdict.message).toContain("1.8.7");
  });
  it("fills the identity row under --verify", async () => {
    const { repo, appData, installer } = await seedMachine("1.15.0");
    const profile = join(repo, "profile");
    mkdirSync(profile, { recursive: true });
    await buildAsar(profile, "1.15.0");
    const vault = join(repo, ".fixture-vault");
    const pluginDir = join(vault, ".obsidian", "plugins", "rss-dashboard");
    mkdirSync(pluginDir, { recursive: true });
    const mainJs = "function onload(){ /* composition root */ }";
    writeFileSync(join(repo, "main.js"), mainJs);
    writeFileSync(join(pluginDir, "main.js"), mainJs);
    writeFileSync(join(repo, "styles.css"), "css");
    writeFileSync(join(pluginDir, "styles.css"), "css");

    const report = await buildDoctorReport(
      { repo, appData, installer, profile, vault, verify: true },
      {},
      { pluginBuild: () => ({ instance: true, onloadSource: mainJs }) },
    );

    expect(report.identity).toMatchObject({ status: "ok", mainJs: "match" });
  });

  it("fails the identity row when the running source is foreign", async () => {
    const { repo, appData, installer } = await seedMachine("1.15.0");
    const profile = join(repo, "profile");
    mkdirSync(profile, { recursive: true });
    await buildAsar(profile, "1.15.0");
    const vault = join(repo, ".fixture-vault");
    const pluginDir = join(vault, ".obsidian", "plugins", "rss-dashboard");
    mkdirSync(pluginDir, { recursive: true });
    const mainJs = "function onload(){ /* composition root */ }";
    writeFileSync(join(repo, "main.js"), mainJs);
    writeFileSync(join(pluginDir, "main.js"), mainJs);
    writeFileSync(join(repo, "styles.css"), "css");
    writeFileSync(join(pluginDir, "styles.css"), "css");

    const report = await buildDoctorReport(
      { repo, appData, installer, profile, vault, verify: true },
      {},
      {
        pluginBuild: () => ({
          instance: true,
          onloadSource: "function onload(){ /* old bundle */ }",
        }),
      },
    );

    expect(report.identity.status).toBe("fail");
  });

  it("says identity was not checked without --verify", async () => {
    const { repo, appData, installer } = await seedMachine("1.15.0");

    const report = await buildDoctorReport({
      repo,
      appData,
      installer,
      vault: join(repo, ".fixture-vault"),
    });

    expect(report.identity.status).toBe("unverifiable");
    expect(report.identity.message).toContain("--verify");
  });

  it("reports a probe failure without blaming the instance", async () => {
    const { repo, appData, installer } = await seedMachine("1.15.0");
    const profile = join(repo, "profile");
    mkdirSync(profile, { recursive: true });
    await buildAsar(profile, "1.15.0");
    const vault = join(repo, ".fixture-vault");
    const pluginDir = join(vault, ".obsidian", "plugins", "rss-dashboard");
    mkdirSync(pluginDir, { recursive: true });
    const mainJs = "function onload(){ /* composition root */ }";
    writeFileSync(join(repo, "main.js"), mainJs);
    writeFileSync(join(pluginDir, "main.js"), mainJs);
    writeFileSync(join(repo, "styles.css"), "css");
    writeFileSync(join(pluginDir, "styles.css"), "css");

    const report = await buildDoctorReport(
      { repo, appData, installer, profile, vault, verify: true },
      {},
      {
        pluginBuild: () => ({
          ok: false,
          reason:
            "Refusing plugin-build: pass --expect-vault so the probe reads the vault you meant.",
        }),
      },
    );

    expect(report.identity.status).toBe("unverifiable");
    expect(report.identity.message).toContain("could not be probed");
    expect(report.identity.message).not.toContain("instance is not loaded");
  });
});

describe("assessViewport", () => {
  it("passes a width inside a band, above the desktop floor", () => {
    expect(
      assessViewport({ width: 1440, band: "1400-1600", onEdge: false }),
    ).toMatchObject({ status: "ok" });
  });

  it("fails a row captured below the desktop floor, naming the remedy", () => {
    const verdict = assessViewport({
      width: 1023,
      band: "920-1024",
      onEdge: false,
    });

    expect(verdict.status).toBe("fail");
    expect(verdict.message).toContain("1023");
    expect(verdict.message).toContain(String(DESKTOP_FLOOR));
    expect(verdict.message).toContain("viewport desktop");
  });

  it("warns, without failing, when the width sits on a breakpoint", () => {
    expect(
      assessViewport({ width: 1400, band: "1400", onEdge: true }),
    ).toMatchObject({
      status: "warn",
    });
  });

  it("warns when no viewport could be read", () => {
    expect(assessViewport(undefined).status).toBe("warn");
  });
});

describe("primeProfile with a refresh and nothing new to copy", () => {
  it("keeps the archive the profile already holds", async () => {
    const directory = makeTemporaryDirectory();
    const profile = join(directory, "profile");
    mkdirSync(profile, { recursive: true });
    await buildAsar(profile, "1.15.0");

    const result = await primeProfile({
      profile,
      appData: join(directory, "roaming"),
      refresh: true,
      log: () => {},
    });

    expect(result).toMatchObject({ version: "1.15.0", copied: false });
  });
});

describe("prepareProfileForLaunch", () => {
  it("copies a cached updater archive into an older profile before launch", async () => {
    const directory = makeTemporaryDirectory();
    const appData = join(directory, "roaming");
    const profile = join(directory, "profile");
    const installer = join(directory, "install", "Obsidian.exe");
    mkdirSync(appData, { recursive: true });
    mkdirSync(profile, { recursive: true });
    await buildAsar(appData, "1.15.0");
    writeFileSync(join(appData, "obsidian-1.16.0.asar"), "truncated");
    await buildAsar(appData, "1.14.4", "obsidian-1.17.0.asar");
    await buildAsar(profile, "1.14.4");

    const result = await prepareProfileForLaunch({
      profile,
      appData,
      installer,
      log: () => {},
    });

    expect(result).toMatchObject({
      copied: true,
      source: "updater-cache",
      status: "refreshed",
      version: "1.15.0",
    });
    expect(result.message).toMatch(/obsidian-1\.16\.0\.asar.*unreadable/i);
    expect(result.message).toMatch(
      /obsidian-1\.17\.0\.asar.*declares 1\.14\.4/i,
    );
  });

  it("reports rejected updater archives when falling back to a valid profile archive", async () => {
    const directory = makeTemporaryDirectory();
    const appData = join(directory, "roaming");
    const profile = join(directory, "profile");
    mkdirSync(appData, { recursive: true });
    mkdirSync(profile, { recursive: true });
    writeFileSync(join(appData, "obsidian-1.16.0.asar"), "truncated");
    await buildAsar(profile, "1.14.4");

    const result = await prepareProfileForLaunch({
      profile,
      appData,
      log: () => {},
    });

    expect(result).toMatchObject({ source: "profile", status: "fallback" });
    expect(result.message).toMatch(/no valid updater-managed archive/i);
    expect(result.message).toMatch(/obsidian-1\.16\.0\.asar.*unreadable/i);
  });

  it("continues with the profile archive and reports when no updater archive exists", async () => {
    const directory = makeTemporaryDirectory();
    const profile = join(directory, "profile");
    const installer = join(directory, "install", "Obsidian.exe");
    mkdirSync(profile, { recursive: true });
    await buildAsar(profile, "1.14.4");
    mkdirSync(join(directory, "install", "resources"), { recursive: true });
    await buildAsar(
      join(directory, "install"),
      "1.14.4",
      join("resources", "obsidian.asar"),
    );

    const result = await prepareProfileForLaunch({
      profile,
      appData: join(directory, "roaming"),
      installer,
      log: () => {},
    });

    expect(result).toMatchObject({
      copied: false,
      source: "profile",
      status: "fallback",
      version: "1.14.4",
    });
    expect(result.message).toMatch(/no valid updater-managed archive/i);
  });

  it("continues with the installer when neither profile nor updater has an archive", async () => {
    const directory = makeTemporaryDirectory();
    const profile = join(directory, "profile");
    const installerDir = join(directory, "install");
    const installer = join(installerDir, "Obsidian.exe");
    mkdirSync(join(installerDir, "resources"), { recursive: true });
    writeFileSync(installer, "");
    await buildAsar(installerDir, "1.14.4", join("resources", "obsidian.asar"));

    const result = await prepareProfileForLaunch({
      profile,
      appData: join(directory, "roaming"),
      installer,
      log: () => {},
    });

    expect(result).toMatchObject({
      copied: false,
      source: "installer",
      status: "fallback",
      version: "1.14.4",
    });
    expect(result.message).toMatch(/no valid updater-managed archive/i);
  });
});

describe("runCommand", () => {
  it("prepares the profile, launches, then reports an older supported build as a warning", async () => {
    const order: string[] = [];
    const exitCode = await runCommand(
      { command: "doctor", launch: true, profile: "profile", json: true },
      {},
      {
        prepareProfileForLaunch: async () => {
          order.push("prepare");
          return { source: "updater-cache", status: "refreshed" };
        },
        launchObsidian: () => order.push("launch"),
        waitForProfileLoad: async () => {
          order.push("load");
          return { observed: true };
        },
        buildDoctorReport: async (
          _options: Record<string, unknown>,
          _env: NodeJS.ProcessEnv,
          probes: { profilePreparation?: { source?: string } },
        ) => {
          order.push("report");
          expect(probes.profilePreparation?.source).toBe("updater-cache");
          return {
            verdict: { status: "warn", message: "older app" },
            floorVerdict: { status: "ok", message: "supported" },
          };
        },
        log: () => order.push("print"),
      },
    );

    expect(order).toEqual(["prepare", "launch", "load", "report", "print"]);
    expect(exitCode).toBe(0);
  });

  it("leaves plain doctor passive", async () => {
    const order: string[] = [];
    await runCommand(
      { command: "doctor", launch: false, json: true },
      {},
      {
        prepareProfileForLaunch: async () => {
          order.push("prepare");
          return {};
        },
        launchObsidian: () => order.push("launch"),
        waitForProfileLoad: async () => {
          order.push("load");
          return { observed: false };
        },
        buildDoctorReport: async () => {
          order.push("report");
          return {
            verdict: { status: "ok", message: "expected app" },
            floorVerdict: { status: "ok", message: "supported" },
          };
        },
        log: () => order.push("print"),
      },
    );

    expect(order).toEqual(["report", "print"]);
  });
});

describe("profileProcessIds", () => {
  const profile = "C:\\Users\\me\\AppData\\Local\\Temp\\rss-td";
  const proc = (pid: number, commandLine: string) => ({ pid, commandLine });

  it("matches the exact --user-data-dir in both spellings", () => {
    const found = profileProcessIds(
      [
        proc(
          1,
          `"C:\\Obsidian.exe" --remote-debugging-port=0 --user-data-dir=${profile}`,
        ),
        proc(
          2,
          `"C:\\Obsidian.exe" --type=renderer --user-data-dir="${profile}" --lang=en`,
        ),
      ],
      profile,
    );

    expect(found).toEqual([1, 2]);
  });

  it("matches a profile path with a space, however the argument is quoted", () => {
    const spaced = "C:\\Users\\A User\\rss-td";
    const found = profileProcessIds(
      [
        // Node quotes the whole argument on Windows; Chromium quotes the value.
        proc(1, `Obsidian.exe "--user-data-dir=${spaced}"`),
        proc(2, `Obsidian.exe --type=gpu --user-data-dir="${spaced}"`),
        proc(3, `Obsidian.exe "--user-data-dir=${spaced}2"`),
      ],
      spaced,
    );

    expect(found).toEqual([1, 2]);
  });

  it("leaves a script that takes the profile as an option alone", () => {
    const found = profileProcessIds(
      [
        proc(
          1,
          `node scripts/benchmark-plugin-load.mjs run --user-data-dir ${profile}`,
        ),
      ],
      profile,
    );

    expect(found).toEqual([]);
  });

  it("does not match a profile whose path merely starts with this one", () => {
    const found = profileProcessIds(
      [
        proc(1, `Obsidian.exe --user-data-dir=${profile}2`),
        proc(2, `Obsidian.exe --user-data-dir=${profile}-b --other`),
        proc(3, `Obsidian.exe --user-data-dir=${profile}`),
      ],
      profile,
    );

    expect(found).toEqual([3]);
  });

  it("ignores case and slash direction on a Windows path", () => {
    const found = profileProcessIds(
      [
        proc(
          1,
          "Obsidian.exe --user-data-dir=c:/users/ME/appdata/local/temp/RSS-TD/",
        ),
      ],
      profile,
    );

    expect(found).toEqual([1]);
  });

  it("matches nothing for a process that only mentions the path elsewhere", () => {
    const found = profileProcessIds(
      [proc(1, `node scripts/obsidian-cdp.mjs --profile ${profile} eval x`)],
      profile,
    );

    expect(found).toEqual([]);
  });
});

describe("stopProfile", () => {
  it("stops only the processes on this profile and reports their ids", () => {
    const profile = "C:\\tmp\\rss-a";
    const killed: number[] = [];

    const result = stopProfile({
      profile,
      listProcesses: () => [
        { pid: 10, commandLine: `Obsidian.exe --user-data-dir=${profile}` },
        {
          pid: 11,
          commandLine: "Obsidian.exe --user-data-dir=C:\\tmp\\rss-ab",
        },
      ],
      kill: (pid: number) => killed.push(pid),
      log: () => {},
    });

    expect(killed).toEqual([10]);
    expect(result.stopped).toEqual([10]);
  });

  it("deletes a recognisable profile directory only after stopping, when asked", () => {
    const profile = makeTemporaryDirectory();
    writeFileSync(join(profile, "obsidian.log"), "x");
    const order: string[] = [];

    stopProfile({
      profile,
      remove: true,
      listProcesses: () => [
        { pid: 5, commandLine: `Obsidian.exe --user-data-dir=${profile}` },
      ],
      kill: () => order.push("kill"),
      removeDir: () => order.push("remove"),
      log: () => {},
    });

    expect(order).toEqual(["kill", "remove"]);
  });

  it("refuses to delete a directory that does not look like an Obsidian profile", () => {
    const profile = makeTemporaryDirectory();
    let removed = false;

    expect(() =>
      stopProfile({
        profile,
        remove: true,
        listProcesses: () => [],
        kill: () => {},
        removeDir: () => {
          removed = true;
        },
        log: () => {},
      }),
    ).toThrow(/does not look like an Obsidian profile/);
    expect(removed).toBe(false);
  });

  it("needs a profile", () => {
    expect(() => parseArgs(["stop"], {})).toThrow(/stop needs --profile/);
    expect(parseArgs(["--profile", "x", "--delete", "stop"], {})).toMatchObject(
      {
        command: "stop",
        delete: true,
      },
    );
  });
});
