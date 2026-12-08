import { describe, expect, it } from "vitest";
import {
  auditSettingsClearButtons,
  auditTagOpacity,
  waitForMobileSettingsReadiness,
} from "../../scripts/check-settings-layout.mjs";

function clearButtonRow(inputBox: DOMRect, buttonBox: DOMRect) {
  const pane = createDiv();
  const row = createDiv();
  const label = createDiv();
  const wrap = createDiv();
  const input = createEl("input");
  const button = createEl("button");
  row.className = "setting-item";
  label.className = "setting-item-name";
  label.textContent = "Default RSS folder";
  wrap.className = "rss-input-clear-wrap";
  button.className = "search-input-clear-button rss-input-clear-button";
  input.getBoundingClientRect = () => inputBox;
  button.getBoundingClientRect = () => buttonBox;
  wrap.append(input, button);
  row.append(label, wrap);
  pane.append(row);
  return pane;
}

describe("Storage clear button layout audit", () => {
  it("accepts a compact clear button pinned to the input end", () => {
    const pane = clearButtonRow(
      new DOMRect(100, 0, 300, 32),
      new DOMRect(372, 2, 28, 28),
    );

    expect(auditSettingsClearButtons(pane)).toEqual([]);
  });

  it("reports a full-width clear button centered inside the input", () => {
    const pane = clearButtonRow(
      new DOMRect(100, 0, 300, 32),
      new DOMRect(100, 2, 300, 28),
    );

    expect(auditSettingsClearButtons(pane)).toEqual([
      "Default RSS folder: clear button is 300px wide with 0px end offset (expected at most 32px wide and 2px offset)",
    ]);
  });
});

function opacityRow(sliderWidth: number, rowWidth: number) {
  const parent = createDiv();
  const disclosure = createEl("details");
  const row = createDiv();
  const slider = createEl("input");
  const number = createEl("input");
  const suffix = createSpan();
  disclosure.className = "rss-dashboard-tag-opacity";
  row.className = "rss-dashboard-tag-opacity-row";
  slider.type = "range";
  number.type = "number";
  suffix.className = "rss-dashboard-tag-opacity-percent";
  row.append(slider, number, suffix);
  disclosure.append(row);
  parent.append(disclosure);

  // jsdom supplies the DOM and styles but does not lay out the controls.
  Object.defineProperty(parent, "clientWidth", { value: 300 });
  Object.defineProperty(row, "clientWidth", { value: rowWidth });
  const setBox = (element: HTMLElement, left: number, width: number) => {
    element.getBoundingClientRect = () =>
      new DOMRect(left, 0, disclosure.open ? width : 0, 20);
  };
  setBox(row, 0, rowWidth);
  setBox(slider, 0, sliderWidth);
  setBox(number, sliderWidth, 50);
  setBox(suffix, sliderWidth + 50, 10);
  return { parent, disclosure, number };
}

describe("tag opacity layout audit", () => {
  it("opens disclosures to measure controls and restores their open state", () => {
    const pane = createDiv();
    const background = opacityRow(240, 300);
    const text = opacityRow(240, 300);
    text.disclosure.open = true;
    pane.append(background.parent, text.parent);

    expect(auditTagOpacity(pane)).toEqual([]);
    expect(background.disclosure.open).toBe(false);
    expect(text.disclosure.open).toBe(true);
  });

  it("reports a slider constrained by a narrow parent grid cell", () => {
    const pane = createDiv();
    const background = opacityRow(30, 90);
    pane.append(background.parent, opacityRow(240, 300).parent);

    expect(auditTagOpacity(pane)).toEqual([
      "Opacity: slider is 30px (expected 30px), row is 90px (expected 300px)",
    ]);
    expect(background.disclosure.open).toBe(false);
  });

  it("reports missing disclosures or controls", () => {
    const pane = createDiv();
    expect(auditTagOpacity(pane)).toEqual([
      "expected at least two opacity disclosures",
    ]);
    const background = opacityRow(240, 300);
    background.number.remove();
    pane.append(background.parent, opacityRow(240, 300).parent);
    expect(auditTagOpacity(pane)).toEqual([
      "Opacity: slider, number field, or percent suffix missing",
    ]);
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
