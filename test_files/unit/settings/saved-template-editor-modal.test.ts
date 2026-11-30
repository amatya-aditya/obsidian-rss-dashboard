// @vitest-environment jsdom

import { readFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import postcss from "postcss";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "obsidian";
import { SavedTemplateEditorModal } from "../../../src/settings/modals/settings-modals";
import type { SaveVersion } from "../../../src/types/types";
import { lucideIconId } from "../test-icon-helpers";

const folderSuggestInputs = vi.hoisted(() => [] as HTMLInputElement[]);
vi.mock("../../../src/components/folder-suggest", () => ({
  VaultFolderSuggest: class {
    constructor(_app: unknown, input: HTMLInputElement) {
      folderSuggestInputs.push(input);
    }
  },
}));

const testDir = path.dirname(fileURLToPath(import.meta.url));
const stylesheet = postcss.parse(
  readFileSync(path.resolve(testDir, "../../../src/styles/modals.css"), "utf8"),
);

function declarationsFor(selector: string): Map<string, string> {
  const declarations = new Map<string, string>();
  stylesheet.walkRules((rule) => {
    const selectors = rule.selectors.map((s) => s.replace(/\s+/g, " "));
    if (!selectors.includes(selector)) return;
    rule.walkDecls((declaration) => {
      declarations.set(declaration.prop, declaration.value);
    });
  });
  return declarations;
}

function topLevelDeclarationsFor(selector: string): Map<string, string> {
  const declarations = new Map<string, string>();
  const rule = stylesheet.nodes.find(
    (node) =>
      node.type === "rule" &&
      node.selector.replace(/\s+/g, " ").trim() === selector,
  );
  if (rule?.type !== "rule") return declarations;
  rule.walkDecls((declaration) => {
    declarations.set(declaration.prop, declaration.value);
  });
  return declarations;
}

function openEditor(editingId?: string): HTMLElement {
  const modal = new SavedTemplateEditorModal(
    new App(),
    {
      name: "Beta",
      template: "BETA: {{title}}",
      defaultFolder: "saved-articles/beta",
      filenamePattern: "",
      makeGlobalDefault: false,
    },
    [],
    editingId,
  );
  modal.open();
  return modal.contentEl;
}

afterEach(() => {
  activeDocument.body.replaceChildren();
  folderSuggestInputs.length = 0;
});

describe.each([
  ["Create saved template", undefined],
  ["Edit saved template", "template-1"],
])("%s dialog layout", (_title, editingId) => {
  it("wraps each field as a label above its control inside one form container", () => {
    const content = openEditor(editingId);
    const form = content.querySelector(".rss-template-form");
    expect(form).not.toBeNull();

    for (const id of [
      "rss-saved-template-name",
      "rss-saved-template-body",
      "rss-saved-template-folder",
      "rss-saved-template-filename",
    ]) {
      const control = content.querySelector(`#${id}`);
      const field = control?.closest(".rss-template-field");
      expect(field, id).not.toBeNull();
      expect(form?.contains(field ?? null), id).toBe(true);
      const label = field?.querySelector(`label[for="${id}"]`);
      expect(label, id).not.toBeNull();
      expect(
        label &&
          control &&
          label.compareDocumentPosition(control) &
            Node.DOCUMENT_POSITION_FOLLOWING,
        id,
      ).toBeTruthy();
    }
  });

  it("puts the folder and filename pattern in one path row, with the filename help inside its own field", () => {
    const content = openEditor(editingId);
    const row = content.querySelector(".rss-template-path-fields");
    expect(row?.querySelector("#rss-saved-template-folder")).not.toBeNull();
    expect(row?.querySelector("#rss-saved-template-filename")).not.toBeNull();

    const filenameField = content
      .querySelector("#rss-saved-template-filename")
      ?.closest(".rss-template-field");
    const help = filenameField?.querySelector(
      "#rss-saved-template-filename-help",
    );
    expect(help?.classList.contains("rss-template-field-description")).toBe(
      true,
    );
    expect(
      content
        .querySelector("#rss-saved-template-filename")
        ?.getAttribute("aria-describedby"),
    ).toBe("rss-saved-template-filename-help");
  });

  it("offers vault folder suggestions on the custom folder field, as the Save article dialog does", () => {
    const content = openEditor(editingId);
    const folder = content.querySelector("#rss-saved-template-folder");
    expect(folderSuggestInputs).toEqual([folder]);
  });

  it("shows an icon and a label on Cancel and Save, as the Save article dialog does", () => {
    const content = openEditor(editingId);
    const buttons = [...content.querySelectorAll("button")].filter((button) =>
      ["Cancel", "Save"].includes(button.textContent?.trim() ?? ""),
    );
    expect(
      buttons.map((button) => {
        const icon = button.querySelector<HTMLElement>(
          ".rss-dashboard-custom-save-button-icon",
        );
        return [
          button.textContent?.trim(),
          lucideIconId(icon),
          icon?.getAttribute("aria-hidden"),
        ];
      }),
    ).toEqual([
      ["Cancel", "x", "true"],
      ["Save", "save", "true"],
    ]);
  });

  it("groups each template option's name and description with a settings toggle", () => {
    const content = openEditor(editingId);
    const options = content.querySelector(".rss-template-options");
    expect(
      options?.querySelectorAll(".rss-template-option-setting"),
    ).toHaveLength(2);

    const expected = [
      [
        "rss-saved-template-article-references",
        "Include article references and credits",
        "Add article attribution and reference details after the template body.",
      ],
      [
        "rss-saved-template-global-default",
        "Make global default",
        "Used when no feed-specific template is assigned.",
      ],
    ];
    for (const [id, name, description] of expected) {
      const toggle = content.querySelector<HTMLElement>(`#${id}`);
      const row = toggle?.closest(".rss-template-option-setting");
      expect(row).not.toBeNull();
      expect(row?.querySelector(".setting-item-info")).not.toBeNull();
      expect(row?.querySelector(".setting-item-name")?.textContent).toBe(name);
      expect(row?.querySelector(".setting-item-description")?.textContent).toBe(
        description,
      );
      expect(toggle?.getAttribute("aria-labelledby")).toBe(`${id}-name`);
      expect(toggle?.getAttribute("aria-describedby")).toBe(`${id}-help`);
      expect(row?.querySelector(".checkbox-container")).toBe(toggle);
      expect(row?.closest(".rss-template-path-fields")).toBeNull();
    }
  });
});

describe("saved template editor styles", () => {
  it("stacks the fields in a vertical form with consistent spacing", () => {
    const form = declarationsFor(
      ".rss-dashboard-template-editor-dialog .rss-template-form",
    );
    expect(form.get("display")).toBe("flex");
    expect(form.get("flex-direction")).toBe("column");
    expect(form.get("gap")).toBeTruthy();

    const field = declarationsFor(
      ".rss-dashboard-template-editor-dialog .rss-template-field",
    );
    expect(field.get("display")).toBe("flex");
    expect(field.get("flex-direction")).toBe("column");
    expect(field.get("min-width")).toBe("0");
  });

  it("makes the inputs and the body textarea fill the field without overflowing", () => {
    const controls = declarationsFor(
      '.rss-dashboard-template-editor-dialog .rss-template-field input[type="text"]',
    );
    expect(controls.get("width")).toBe("100%");
    expect(controls.get("box-sizing")).toBe("border-box");

    const body = declarationsFor(
      ".rss-dashboard-template-editor-dialog .rss-template-field textarea",
    );
    expect(body.get("width")).toBe("100%");
    expect(body.get("box-sizing")).toBe("border-box");
    expect(body.get("min-height")).toBe("160px");
    expect(body.get("resize")).toBe("vertical");

    const version = declarationsFor(
      ".rss-dashboard-template-editor-dialog .rss-template-field select",
    );
    expect(version.get("width")).toBe("100%");
    expect(version.get("box-sizing")).toBe("border-box");
  });

  it("lays the path fields out as a grid that collapses to one column", () => {
    const row = declarationsFor(
      ".rss-dashboard-template-editor-dialog .rss-template-path-fields",
    );
    expect(row.get("display")).toBe("grid");
    expect(row.get("grid-template-columns")).toContain("auto-fit");
    expect(row.get("grid-template-columns")).toContain("minmax(");
    expect(row.get("align-items")).toBe("start");
  });

  it("aligns template option copy and Settings toggles in one row", () => {
    const row = topLevelDeclarationsFor(
      ".modal.rss-dashboard-template-editor-dialog .rss-template-options > .setting-item.rss-template-option-setting",
    );
    expect(row.get("display")).toBe("flex");
    expect(row.get("align-items")).toBe("center");
    expect(row.get("padding")).toBe("var(--size-4-3, 12px) 2px");
    expect(
      declarationsFor(
        ".rss-dashboard-template-editor-dialog .rss-template-options .rss-template-option-setting > .setting-item-control",
      ).get("margin-inline-start"),
    ).toBe("auto");
  });

  it("keeps the narrow-screen option alignment override in the cascade", () => {
    const selector =
      ".modal.rss-dashboard-template-editor-dialog .rss-template-options > .setting-item.rss-template-option-setting";
    const mobile = stylesheet.nodes.find(
      (node) => node.type === "atrule" && node.params === "(max-width: 520px)",
    );
    const rule =
      mobile?.type === "atrule"
        ? mobile.nodes?.find(
            (node) =>
              node.type === "rule" &&
              node.selector.replace(/\s+/g, " ").trim() === selector,
          )
        : undefined;

    expect(rule?.type).toBe("rule");
    if (rule?.type !== "rule") return;
    const declarations = new Map(
      rule.nodes
        ?.filter((node) => node.type === "decl")
        .map((node) => [node.prop, node.value]),
    );
    expect(declarations.get("align-items")).toBe("start");
    expect(declarations.get("gap")).toBe("var(--size-4-3, 12px)");
  });

  it("lines up each button's icon and label", () => {
    const button = declarationsFor(
      ".rss-dashboard-template-editor-dialog .setting-item-control button",
    );
    expect(button.get("display")).toBe("inline-flex");
    expect(button.get("align-items")).toBe("center");
    expect(button.get("gap")).toBeTruthy();
    expect(
      declarationsFor(
        ".rss-dashboard-template-editor-dialog .rss-dashboard-custom-save-button-icon",
      ).get("display"),
    ).toBe("inline-flex");
  });

  it("limits the dialog width and never scrolls sideways", () => {
    const modal = declarationsFor(
      "body .modal.rss-dashboard-template-editor-dialog",
    );
    expect(modal.get("width")).toContain("min(");
    expect(modal.get("max-width")).toBeTruthy();
    expect(
      declarationsFor(
        ".rss-dashboard-template-editor-dialog .rss-template-field-description",
      ).get("overflow-wrap"),
    ).toBe("anywhere");
  });
});

describe("Save version on a saved template (#1185)", () => {
  function open(
    initialSaveVersion: SaveVersion | undefined,
    defaultVersion: SaveVersion,
  ) {
    const modal = new SavedTemplateEditorModal(
      new App(),
      {
        name: "Gamma",
        template: "{{content}}",
        defaultFolder: "",
        filenamePattern: "",
        makeGlobalDefault: false,
        saveVersion: initialSaveVersion,
      },
      [],
      undefined,
      defaultVersion,
    );
    const closed = vi.fn();
    void modal.waitForClose().then(closed);
    modal.open();
    const select = modal.contentEl.querySelector(
      "#rss-saved-template-save-version",
    ) as HTMLSelectElement;
    return { modal, select, closed };
  }

  function clickSave(modal: SavedTemplateEditorModal): void {
    const save = Array.from(modal.contentEl.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === "Save",
    );
    if (!save) throw new Error("Save button was not rendered");
    save.click();
  }

  it("offers Use Default save version first, naming the current default", () => {
    const { select } = open(undefined, "rss");
    expect(
      Array.from(select.options).map((option) => [
        option.value,
        option.textContent,
      ]),
    ).toEqual([
      ["", "Use Default save version (RSS content)"],
      ["rss", "RSS content"],
      ["fetched", "Fetched content"],
    ]);
  });

  it("names the other current default value in the first option", () => {
    const { select } = open(undefined, "fetched");
    expect(select.options[0]?.textContent).toBe(
      "Use Default save version (Fetched content)",
    );
  });

  it("opens an existing template on the first option when it sets no version", () => {
    expect(open(undefined, "rss").select.value).toBe("");
  });

  it("opens on the version an existing template sets", () => {
    expect(open("fetched", "rss").select.value).toBe("fetched");
  });

  it("wraps the dropdown in a label-above-control field like the other fields", () => {
    const { modal, select } = open(undefined, "rss");
    const field = select.closest(".rss-template-field");
    expect(field).not.toBeNull();
    expect(
      modal.contentEl.querySelector(".rss-template-form")?.contains(field),
    ).toBe(true);
    expect(
      field?.querySelector('label[for="rss-saved-template-save-version"]')
        ?.textContent,
    ).toBe("Save version");
  });

  it("saves the chosen version", async () => {
    const { modal, select, closed } = open(undefined, "rss");
    select.value = "rss";
    clickSave(modal);
    await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());
    expect(closed.mock.calls[0]?.[0]).toMatchObject({ saveVersion: "rss" });
  });

  it("stores the first option as an absent field", async () => {
    const { modal, select, closed } = open("fetched", "rss");
    select.value = "";
    clickSave(modal);
    await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());
    expect(
      (closed.mock.calls[0]?.[0] as { saveVersion?: SaveVersion })?.saveVersion,
    ).toBeUndefined();
  });

  it("defaults article references and credits to off", () => {
    const { modal } = open(undefined, "rss");
    const toggle = modal.contentEl.querySelector<HTMLElement>(
      "#rss-saved-template-article-references",
    );

    expect(toggle).not.toBeNull();
    expect(toggle?.classList.contains("is-enabled")).toBe(false);
    expect(modal.contentEl.textContent).toContain(
      "Include article references and credits",
    );
  });

  it("saves the article references and credits option per template", async () => {
    const { modal, closed } = open(undefined, "rss");
    const toggleInput = modal.contentEl
      .querySelector<HTMLElement>("#rss-saved-template-article-references")
      ?.querySelector<HTMLInputElement>("input");
    if (toggleInput) toggleInput.checked = true;
    toggleInput?.dispatchEvent(new Event("change", { bubbles: true }));
    clickSave(modal);
    await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());

    expect(
      (
        closed.mock.calls[0]?.[0] as {
          includeArticleReferencesAndCredits?: boolean;
        } | null
      )?.includeArticleReferencesAndCredits,
    ).toBe(true);
  });

  it("saves the article references and credits option as off by default", async () => {
    const { modal, closed } = open(undefined, "rss");
    clickSave(modal);
    await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());

    expect(
      (
        closed.mock.calls[0]?.[0] as {
          includeArticleReferencesAndCredits?: boolean;
        } | null
      )?.includeArticleReferencesAndCredits,
    ).toBe(false);
  });

  it("reopens an enabled references and credits option for editing", () => {
    const modal = new SavedTemplateEditorModal(
      new App(),
      {
        name: "With citations",
        template: "{{content}}",
        defaultFolder: "",
        filenamePattern: "",
        makeGlobalDefault: false,
        includeArticleReferencesAndCredits: true,
      },
      [],
      "template-1",
    );
    modal.open();

    const toggle = modal.contentEl.querySelector<HTMLElement>(
      "#rss-saved-template-article-references",
    );
    expect(toggle?.classList.contains("is-enabled")).toBe(true);
  });
});

describe("Saved template name uniqueness", () => {
  const existing = [
    { id: "alpha", name: "Alpha", template: "A: {{title}}" },
    { id: "beta", name: "Beta", template: "B: {{title}}" },
  ];

  function openNamed(name: string, editingId?: string) {
    const modal = new SavedTemplateEditorModal(
      new App(),
      {
        name,
        template: "Body",
        defaultFolder: "",
        filenamePattern: "",
        makeGlobalDefault: false,
      },
      existing,
      editingId,
    );
    const closed = vi.fn();
    void modal.waitForClose().then(closed);
    modal.open();
    return { modal, closed };
  }

  function clickSave(modal: SavedTemplateEditorModal): void {
    const save = Array.from(modal.contentEl.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === "Save",
    );
    if (!save) throw new Error("Save button was not rendered");
    save.click();
  }

  it("rejects a name another template already has, ignoring case and surrounding spaces", async () => {
    const notice = vi.spyOn(console, "debug").mockImplementation(() => {});
    const { modal, closed } = openNamed("  aLPha  ");

    clickSave(modal);
    await Promise.resolve();

    expect(notice).toHaveBeenCalledWith(
      "[Stub Notice]",
      "Template names must be unique.",
    );
    expect(closed).not.toHaveBeenCalled();
    expect(modal.contentEl.querySelector(".rss-template-form")).not.toBeNull();
    notice.mockRestore();
  });

  it("lets a template keep its own name when it is edited", async () => {
    const { modal, closed } = openNamed("Alpha", "alpha");

    clickSave(modal);
    await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());

    expect(closed.mock.calls[0]?.[0]).toMatchObject({ name: "Alpha" });
  });

  it("trims the saved name when it is unique", async () => {
    const { modal, closed } = openNamed("  Gamma  ");

    clickSave(modal);
    await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());

    expect(closed.mock.calls[0]?.[0]).toMatchObject({ name: "Gamma" });
  });
});
