import { afterEach, describe, expect, it } from "vitest";
import {
  auditSqueezedNames,
  auditSettingsClearButtons,
  planSettingsPages,
  waitForMobileSettingsReadiness,
} from "../../scripts/check-settings-layout.mjs";

function clearButtonRow(inputBox: DOMRect, buttonBox: DOMRect, value = "RSS") {
  const pane = createDiv();
  const row = createDiv();
  const label = createDiv();
  const wrap = createDiv();
  const input = createEl("input");
  const button = createEl("button");
  row.className = "setting-item";
  label.className = "setting-item-name";
  label.textContent = "Default RSS folder";
  wrap.className = "rss-input-clear-fill rss-input-clear";
  button.className = "search-input-clear-button rss-input-clear-button";
  input.value = value;
  // jsdom has no layout, and the stylesheet hides the button of an empty input.
  const none = new DOMRect(0, 0, 0, 0);
  input.getBoundingClientRect = () => inputBox;
  button.getBoundingClientRect = () => (input.value ? buttonBox : none);
  wrap.append(input, button);
  row.append(label, wrap);
  pane.append(row);
  return { pane, wrap, input };
}

describe("clear button layout audit", () => {
  afterEach(() => document.body.replaceChildren());

  const inputBox = new DOMRect(100, 0, 300, 32);
  const pinned = new DOMRect(372, 2, 28, 28);
  const stretched = new DOMRect(100, 2, 300, 28);
  const stretchedIssue =
    "Default RSS folder: clear button is 300px wide with 0px end offset (expected at most 32px wide and 2px offset)";

  it("accepts a compact clear button pinned to the input end", () => {
    const { pane } = clearButtonRow(inputBox, pinned);

    expect(auditSettingsClearButtons(pane, true)).toEqual([]);
  });

  it("reports a clear button stretched over the input", () => {
    const { pane } = clearButtonRow(inputBox, stretched);

    expect(auditSettingsClearButtons(pane, true)).toEqual([stretchedIssue]);
  });

  it("measures the left end of a right-to-left input", () => {
    const { pane, wrap } = clearButtonRow(
      inputBox,
      new DOMRect(100, 2, 28, 28),
    );
    expect(auditSettingsClearButtons(pane, true)).toHaveLength(1);

    // jsdom computes styles only for connected elements.
    document.body.append(pane);
    wrap.style.direction = "rtl";

    expect(auditSettingsClearButtons(pane, true)).toEqual([]);
  });

  it("fills an empty input to measure it, then restores it silently", () => {
    const { pane, input } = clearButtonRow(inputBox, stretched, "");
    const events: string[] = [];
    for (const type of ["input", "change"])
      input.addEventListener(type, () => events.push(type));

    expect(auditSettingsClearButtons(pane, true)).toEqual([stretchedIssue]);
    expect(input.value).toBe("");
    expect(events).toEqual([]);
  });

  it("skips disabled and read-only inputs", () => {
    const disabled = clearButtonRow(inputBox, stretched);
    disabled.input.disabled = true;
    const readOnly = clearButtonRow(inputBox, stretched);
    readOnly.input.readOnly = true;

    expect(auditSettingsClearButtons(disabled.pane, false)).toEqual([]);
    expect(auditSettingsClearButtons(readOnly.pane, false)).toEqual([]);
  });

  it("requires a visible button only where the caller asks for one", () => {
    const pane = createDiv();

    expect(auditSettingsClearButtons(pane, false)).toEqual([]);
    expect(auditSettingsClearButtons(pane, true)).toEqual([
      "expected a visible clear button",
    ]);
  });
});

describe("squeezed name layout audit", () => {
  function row(infoWidth: number, controlTop: number): HTMLElement {
    const pane = document.body.appendChild(document.createElement("div"));
    const item = pane.createDiv("setting-item");
    item
      .createDiv("setting-item-info")
      .createDiv({ cls: "setting-item-name", text: "Cards per row" });
    item.createDiv("setting-item-control");
    const place = (selector: string, box: DOMRect) => {
      const element = pane.querySelector(selector) as HTMLElement;
      element.getBoundingClientRect = () => box;
    };
    place(".setting-item-info", new DOMRect(0, 0, infoWidth, 40));
    place(".setting-item-control", new DOMRect(0, controlTop, 280, 40));
    // jsdom does no layout: the name needs 95px on one line.
    Object.defineProperty(
      pane.querySelector(".setting-item-name"),
      "scrollWidth",
      { value: 95 },
    );
    return pane;
  }

  it("reports a name that its control leaves no room", () => {
    expect(auditSqueezedNames(row(0, 0))).toEqual([
      "Cards per row: the name has 0px beside its control (expected at least 150px)",
    ]);
  });

  it("accepts a control beside a readable name, or under a narrow one", () => {
    expect(auditSqueezedNames(row(210, 0))).toEqual([]);
    expect(auditSqueezedNames(row(60, 52))).toEqual([]);
  });

  it("accepts a short name that fits a narrow column", () => {
    expect(auditSqueezedNames(row(100, 0))).toEqual([]);
  });
});

describe("settings page discovery", () => {
  it("audits every page found, including one the script does not know", () => {
    const plan = planSettingsPages(["Storage", "Brand new"], {
      required: ["Storage"],
      excluded: new Map(),
    });

    expect(plan).toEqual({ audited: ["Storage", "Brand new"], missing: [] });
  });

  it("names a required page that is missing", () => {
    const plan = planSettingsPages(["Storage"], {
      required: ["Storage", "FreshRSS"],
      excluded: new Map(),
    });

    expect(plan.missing).toEqual(["FreshRSS"]);
  });

  it("leaves out an excluded page but still requires it to exist", () => {
    const options = {
      required: ["Storage", "Media"],
      excluded: new Map([["Media", 1]]),
    };

    expect(planSettingsPages(["Storage", "Media"], options)).toEqual({
      audited: ["Storage"],
      missing: [],
    });
    expect(planSettingsPages(["Storage"], options).missing).toEqual(["Media"]);
  });
});

describe("mobile settings readiness", () => {
  it("waits until fixture setup becomes ready", async () => {
    let now = 0;
    let attempts = 0;
    const ready = await waitForMobileSettingsReadiness({
      phase: "settings tab registration",
      attempt: async () => {
        attempts += 1;
        return attempts === 3;
      },
      budgetMs: 500,
      intervalMs: 100,
      now: () => now,
      sleep: async (ms: number) => {
        now += ms;
      },
    });

    expect(ready).toBe(true);
    expect(attempts).toBe(3);
  });

  it("reports fixture setup timeout separately from layout failures", async () => {
    let now = 0;
    await expect(
      waitForMobileSettingsReadiness({
        phase: "plugin settings pane and tab controls",
        attempt: async () => false,
        budgetMs: 200,
        intervalMs: 100,
        now: () => now,
        sleep: async (ms: number) => {
          now += ms;
        },
      }),
    ).rejects.toThrow(
      "Mobile settings fixture setup did not become ready: plugin settings pane and tab controls (timed out after 200ms).",
    );
  });
});
