import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { findNpmAuditIssues } from "../../scripts/check-npm-audit.mjs";

const exception = {
  id: "GHSA-fc5q-39xc-vjpf",
  package: "picomatch",
  expires: "2026-12-02",
  reason: "No patched npm release is available yet.",
};

const activeDate = new Date("2026-11-18T12:00:00.000Z");
const AUDIT_SCRIPT = join(process.cwd(), "scripts", "check-npm-audit.mjs");

function report(vulnerabilities = {}, counts = {}) {
  return {
    auditReportVersion: 2,
    vulnerabilities,
    metadata: {
      vulnerabilities: {
        total: Object.keys(vulnerabilities).length,
        moderate: 0,
        high: 0,
        critical: 0,
        ...counts,
      },
    },
  };
}

function runAuditWithFakeNpm(auditOutput: string, exitCode: number) {
  const tempDir = mkdtempSync(join(tmpdir(), "rss-dashboard-audit-test-"));
  const fakeNpmCli = join(tempDir, "npm.mjs");
  writeFileSync(
    fakeNpmCli,
    "if (!process.argv.includes('--offline=false')) {\n" +
      "  console.error('missing --offline=false');\n" +
      "  process.exitCode = 99;\n" +
      "} else {\n" +
      "  process.stdout.write(process.env.NPM_AUDIT_FIXTURE ?? '');\n" +
      "  process.exitCode = Number(process.env.NPM_AUDIT_EXIT ?? 0);\n" +
      "}\n",
  );

  try {
    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        ([key]) => key.toLowerCase() !== "npm_execpath",
      ),
    );
    env.npm_execpath = fakeNpmCli;
    env.NPM_AUDIT_FIXTURE = auditOutput;
    env.NPM_AUDIT_EXIT = String(exitCode);
    return spawnSync(process.execPath, [AUDIT_SCRIPT], {
      encoding: "utf8",
      env,
    });
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

describe("findNpmAuditIssues", () => {
  it("accepts a high advisory only through its active exact exception", () => {
    const audit = {
      vulnerabilities: {
        picomatch: {
          severity: "high",
          via: [
            {
              name: "picomatch",
              severity: "high",
              url: "https://github.com/advisories/GHSA-fc5q-39xc-vjpf",
            },
          ],
        },
        vite: { severity: "high", via: ["picomatch"] },
      },
    };

    expect(findNpmAuditIssues(audit, [exception], activeDate)).toEqual([]);
  });

  it("fails any unrelated high advisory even when the exception is active", () => {
    const audit = {
      vulnerabilities: {
        picomatch: {
          severity: "high",
          via: [
            {
              name: "picomatch",
              severity: "high",
              url: "https://github.com/advisories/GHSA-fc5q-39xc-vjpf",
            },
          ],
        },
        vite: { severity: "high", via: ["picomatch"] },
        other: {
          severity: "high",
          via: [
            {
              name: "other",
              severity: "high",
              url: "https://github.com/advisories/GHSA-aaaa-bbbb-cccc",
            },
          ],
        },
      },
    };

    expect(findNpmAuditIssues(audit, [exception], activeDate)).toEqual([
      "other: GHSA-AAAA-BBBB-CCCC",
    ]);
  });

  it("fails an expired exception", () => {
    expect(
      findNpmAuditIssues(
        { vulnerabilities: {} },
        [exception],
        new Date("2026-12-03"),
      ),
    ).toEqual([
      "Expired npm audit exception GHSA-FC5Q-39XC-VJPF (expired 2026-12-02)",
    ]);
  });

  it("fails if the exception no longer matches a present advisory", () => {
    expect(
      findNpmAuditIssues({ vulnerabilities: {} }, [exception], activeDate),
    ).toEqual([
      "Stale npm audit exception GHSA-FC5Q-39XC-VJPF; remove it after the advisory is resolved",
    ]);
  });
});

describe("npm audit report validation", () => {
  it("fails through the command entry point when npm returns an error envelope", () => {
    const result = runAuditWithFakeNpm(
      JSON.stringify({ error: { code: "ECONNREFUSED" } }),
      1,
    );

    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(1);
    expect(result.stderr).toContain("malformed or unrecognized JSON");
    expect(result.stdout).not.toContain("vulnerabilities (0 moderate");
  });

  it("rejects incomplete counts and handles clean and vulnerable reports", () => {
    const incomplete = runAuditWithFakeNpm(
      JSON.stringify({
        auditReportVersion: 2,
        vulnerabilities: {},
        metadata: { vulnerabilities: {} },
      }),
      0,
    );
    expect(incomplete.status).toBe(1);

    const clean = runAuditWithFakeNpm(JSON.stringify(report()), 0);
    expect(clean.status).toBe(0);
    expect(clean.stdout).toContain(
      "0 vulnerabilities (0 moderate, 0 high, 0 critical)",
    );

    const vulnerable = report(
      {
        other: {
          severity: "high",
          via: [
            {
              name: "other",
              severity: "high",
              url: "https://github.com/advisories/GHSA-aaaa-bbbb-cccc",
            },
          ],
        },
      },
      { total: 1, high: 1 },
    );
    const result = runAuditWithFakeNpm(JSON.stringify(vulnerable), 1);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("- other: GHSA-AAAA-BBBB-CCCC");
  });
});
