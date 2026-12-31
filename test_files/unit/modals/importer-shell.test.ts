import { beforeEach, describe, expect, it, vi } from "vitest";
import { ImporterShell } from "../../../src/modals/importer-shell";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

type FakePreviewModel = { value: string; getStats: () => { selected: number } };

beforeEach(() => {
  installObsidianDomPolyfills();
  document.body.empty();
});

describe("ImporterShell", () => {
  it("runs a format-agnostic validation, preview, and execution lifecycle", async () => {
    const validate = vi.fn((content: string) =>
      content === "valid"
        ? { valid: true as const }
        : { valid: false as const, error: "Invalid file" },
    );
    const parse = vi.fn((content: string) => ({ value: content }));
    const execute = vi.fn(async () => {});
    const render = vi.fn();
    const shell = new ImporterShell<{ value: string }, FakePreviewModel>({
      acceptedFileTypes: ".fake",
      validate,
      parse,
      createPreviewModel: (parsed) => ({
        ...parsed,
        getStats: () => ({ selected: 1 }),
      }),
      renderer: { render },
      execute,
      getActionState: (model) => ({
        text: model ? "Import item" : "Import items",
        disabled: !model,
      }),
    });
    const buttons = document.body.createDiv();
    shell.mount(document.body, buttons);

    await shell.handleFileSelection(new File(["invalid"], "bad.fake"));

    expect(shell.state).toBe("error");
    expect(parse).not.toHaveBeenCalled();
    expect(document.querySelector(".import-error-message")?.textContent).toBe(
      "Invalid file",
    );

    await shell.handleFileSelection(new File(["valid"], "good.fake"));

    expect(shell.state).toBe("preview");
    expect(parse).toHaveBeenCalledWith("valid");
    expect(render).toHaveBeenCalledTimes(1);
    expect(buttons.querySelector("button")?.textContent).toBe("Import item");

    await shell.execute();

    expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({ value: "valid" }),
    );
    expect(shell.state).toBe("done");
  });

  it("keeps focus on the file picker and associates it with a loaded preview", async () => {
    const shell = new ImporterShell<{ value: string }, FakePreviewModel>({
      acceptedFileTypes: ".fake",
      validate: () => ({ valid: true }),
      parse: (content) => ({ value: content }),
      createPreviewModel: (parsed) => ({
        ...parsed,
        getStats: () => ({ selected: 1 }),
      }),
      renderer: {
        render: (container) => {
          container.createEl("h2", { text: "Preview" });
        },
      },
      execute: vi.fn(async () => {}),
      getActionState: (model) => ({ text: "Import item", disabled: !model }),
    });
    shell.mount(document.body, document.body.createDiv());
    const picker = document.querySelector<HTMLButtonElement>(
      ".import-file-button",
    )!;
    picker.focus();

    await shell.handleFileSelection(new File(["valid"], "feeds.opml"));

    const preview = document.querySelector<HTMLElement>(
      ".import-preview-container",
    )!;
    expect(document.activeElement).toBe(picker);
    expect(picker.getAttribute("aria-controls")).toBe(preview.id);
    expect(preview.getAttribute("aria-labelledby")).toBe(
      preview.querySelector("h2")?.id,
    );
    expect(document.querySelector('[role="status"]')?.textContent).toContain(
      "feeds.opml",
    );
  });

  it("moves focus to the validation error summary when a file is rejected", async () => {
    const shell = new ImporterShell<{ value: string }, FakePreviewModel>({
      acceptedFileTypes: ".fake",
      validate: () => ({ valid: false, error: "Invalid file" }),
      parse: (content) => ({ value: content }),
      createPreviewModel: (parsed) => ({
        ...parsed,
        getStats: () => ({ selected: 1 }),
      }),
      renderer: { render: vi.fn() },
      execute: vi.fn(async () => {}),
      getActionState: () => ({ text: "Import item", disabled: true }),
    });
    shell.mount(document.body, document.body.createDiv());
    document.querySelector<HTMLButtonElement>(".import-file-button")!.focus();

    await shell.handleFileSelection(new File(["invalid"], "bad.fake"));

    const error = document.querySelector<HTMLElement>(
      ".import-error-container",
    )!;
    expect(error.getAttribute("tabindex")).toBe("-1");
    expect(error.getAttribute("role")).toBe("group");
    expect(error.getAttribute("aria-label")).toBe("File validation error");
    expect(document.activeElement).toBe(error);
  });
});
