import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { App } from "obsidian";
import {
  __resetObsidianVersion,
  __setObsidianVersion,
} from "../../stubs/obsidian";
import {
  confirmTagDeletion,
  TagDeletionConfirmationModal,
} from "../../../src/modals/tag-deletion-confirmation";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

describe("confirmTagDeletion", () => {
  beforeEach(() => {
    installObsidianDomPolyfills();
    document.body.empty();
  });

  afterEach(() => {
    __resetObsidianVersion();
  });

  it("shows a warning Delete button on the oldest supported Obsidian", async () => {
    __setObsidianVersion("1.8.7");
    const result = confirmTagDeletion(App.createMock(), "Research");
    const deleteButton = Array.from(
      document.querySelectorAll<HTMLButtonElement>(".modal-container button"),
    ).find((button) => button.textContent?.trim() === "Delete");

    expect(deleteButton?.classList.contains("mod-warning")).toBe(true);
    expect(deleteButton?.classList.contains("mod-destructive")).toBe(false);
    deleteButton?.click();

    await expect(result).resolves.toBe(true);
  });

  it("explains the global effect and waits for an explicit Delete", async () => {
    const result = confirmTagDeletion(App.createMock(), "Research");
    const dialog = document.querySelector<HTMLElement>(".modal-container");

    expect(dialog?.textContent).toContain("Delete tag?");
    expect(dialog?.textContent).toContain('"Research"');
    expect(dialog?.textContent).toContain("every article using it");
    expect(dialog?.textContent).toContain("folder and feed auto-tag rules");
    expect(dialog?.textContent).toContain("media defaults");
    expect(dialog?.textContent).toContain("saved tag filters");

    const deleteButton = Array.from(
      dialog?.querySelectorAll<HTMLButtonElement>("button") ?? [],
    ).find((button) => button.textContent?.trim() === "Delete");
    expect(deleteButton?.classList.contains("mod-destructive")).toBe(true);
    deleteButton?.click();

    await expect(result).resolves.toBe(true);
  });

  it("resolves false when the user cancels", async () => {
    const result = confirmTagDeletion(App.createMock(), "Research");
    const cancelButton = Array.from(
      document.querySelectorAll<HTMLButtonElement>(".modal-container button"),
    ).find((button) => button.textContent?.trim() === "Cancel");
    cancelButton?.click();

    await expect(result).resolves.toBe(false);
  });

  it("treats closing the dialog as cancel", async () => {
    const modal = new TagDeletionConfirmationModal(
      App.createMock(),
      "Research",
    );
    const result = modal.waitForClose();
    modal.open();
    modal.close();

    await expect(result).resolves.toBe(false);
  });
});
