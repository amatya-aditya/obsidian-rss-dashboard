import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { App } from "obsidian";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import { AutoReadRuleConfirmModal } from "../../../src/modals/auto-read-rule-confirm-modal";

describe("AutoReadRuleConfirmModal", () => {
  beforeEach(() => {
    installObsidianDomPolyfills();
    document.body.empty();
  });

  afterEach(() => {
    document.body.empty();
  });

  function createMockApp(): App {
    return {} as unknown as App;
  }

  function findButton(
    modal: AutoReadRuleConfirmModal,
    label: string,
  ): HTMLButtonElement {
    const button = Array.from(
      modal.contentEl.querySelectorAll<HTMLButtonElement>("button"),
    ).find((candidate) => candidate.textContent?.trim() === label);
    if (!button) throw new Error(`Expected a "${label}" button`);
    return button;
  }

  it("shows the three choices with the unread item count", async () => {
    const modal = new AutoReadRuleConfirmModal(createMockApp(), 3);
    const choice = modal.choose();

    expect(
      modal.modalEl.classList.contains("rss-dashboard-confirm-modal"),
    ).toBe(true);
    expect(modal.contentEl.textContent).toContain("Mark hidden items as read?");
    expect(modal.contentEl.textContent).toContain(
      "currently hides 3 unread items",
    );
    const labels = Array.from(
      modal.contentEl.querySelectorAll<HTMLButtonElement>("button"),
    ).map((button) => button.textContent?.trim());
    expect(labels).toEqual([
      "Cancel",
      "Apply to current and future items",
      "Only future items",
    ]);

    findButton(modal, "Cancel").click();
    await expect(choice).resolves.toBe("cancel");
  });

  it("uses the singular noun for one hidden unread item", async () => {
    const modal = new AutoReadRuleConfirmModal(createMockApp(), 1);
    const choice = modal.choose();

    expect(modal.contentEl.textContent).toContain(
      "currently hides 1 unread item.",
    );

    findButton(modal, "Cancel").click();
    await expect(choice).resolves.toBe("cancel");
  });

  it("resolves 'cancel' when Cancel is clicked and closes the prompt", async () => {
    const modal = new AutoReadRuleConfirmModal(createMockApp(), 2);
    const choice = modal.choose();

    findButton(modal, "Cancel").click();

    await expect(choice).resolves.toBe("cancel");
    expect(modal.containerEl.isConnected).toBe(false);
  });

  it("resolves 'current-and-future' when applying to current and future items", async () => {
    const modal = new AutoReadRuleConfirmModal(createMockApp(), 2);
    const choice = modal.choose();

    findButton(modal, "Apply to current and future items").click();

    await expect(choice).resolves.toBe("current-and-future");
    expect(modal.containerEl.isConnected).toBe(false);
  });

  it("resolves 'future-only' when applying only to future items", async () => {
    const modal = new AutoReadRuleConfirmModal(createMockApp(), 2);
    const choice = modal.choose();

    findButton(modal, "Only future items").click();

    await expect(choice).resolves.toBe("future-only");
    expect(modal.containerEl.isConnected).toBe(false);
  });

  it("resolves 'cancel' when the prompt is dismissed without a choice", async () => {
    const modal = new AutoReadRuleConfirmModal(createMockApp(), 2);
    const choice = modal.choose();

    modal.close();

    await expect(choice).resolves.toBe("cancel");
  });

  it("keeps Cancel as the outcome even if another choice fires afterwards", async () => {
    const modal = new AutoReadRuleConfirmModal(createMockApp(), 2);
    const choice = modal.choose();
    const apply = findButton(modal, "Apply to current and future items");

    findButton(modal, "Cancel").click();
    apply.click();

    await expect(choice).resolves.toBe("cancel");
  });
});
