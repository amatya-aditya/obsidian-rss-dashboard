import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderStorageHealthSection } from "../../../src/settings/tabs/storage-health-section";
import type { StorageHealthResult } from "../../../src/services/storage-health-check";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

const REPORT: StorageHealthResult = {
  kind: "report",
  checkedAt: 0,
  folder: "RSS/feeds",
  folderMissing: false,
  matched: ["RSS/feeds/a.json"],
  missing: [{ feedName: "News", path: "RSS/feeds/b.json" }],
  orphans: ["RSS/feeds/c.json"],
  other: [],
};

function render(result: StorageHealthResult) {
  const plugin = { checkStorageHealth: vi.fn(async () => result) };
  renderStorageHealthSection(document.body, plugin);
  return plugin;
}

function button(text: string): HTMLButtonElement {
  return Array.from(document.body.querySelectorAll("button")).find(
    (el) => el.textContent === text,
  ) as HTMLButtonElement;
}

const settled = () => new Promise((resolve) => window.setTimeout(resolve, 0));

beforeEach(() => {
  installObsidianDomPolyfills();
  document.body.empty();
  vi.restoreAllMocks();
});

afterEach(() => {
  Reflect.deleteProperty(navigator, "clipboard");
});

describe("renderStorageHealthSection()", () => {
  it("shows the summary and one collapsed section per non-empty group", async () => {
    render(REPORT);
    await settled();

    expect(document.body.textContent).toContain(
      "1 matched, 1 missing, 1 possible orphan, 0 other files.",
    );
    const groups = Array.from(document.body.querySelectorAll("details"));
    expect(
      groups.map((el) => el.querySelector("summary")?.textContent),
    ).toEqual([
      "Matched (1)",
      "Missing shards (1)",
      "Possible orphan shards (1)",
    ]);
    expect(groups.some((el) => el.open)).toBe(false);
    expect(groups[1].textContent).toContain("News: RSS/feeds/b.json");
    expect(groups[1].textContent).toContain("Repair");
    expect(groups[2].textContent).toContain("Don't delete them");
  });

  it("copies a report that says it includes feed names and paths", async () => {
    const writeText = vi.fn(async (_text: string) => {});
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    render(REPORT);
    await settled();

    button("Copy report").click();

    const text = writeText.mock.calls[0][0];
    expect(text).toContain("includes feed names and file paths");
    expect(text).toContain("News: RSS/feeds/b.json");
  });

  it("shows why the check is unavailable and runs again on Check now", async () => {
    const plugin = render({ kind: "unavailable", reason: "Because." });
    await settled();

    expect(document.body.textContent).toContain("Check unavailable: Because.");
    expect(button("Copy report").disabled).toBe(true);

    button("Check now").click();
    expect(plugin.checkStorageHealth).toHaveBeenCalledTimes(2);
  });
});
