import { beforeEach, describe, expect, it, vi } from "vitest";
import * as obsidian from "obsidian";
import { readFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import postcss from "postcss";
import {
  type RssDashboardSettings,
  type Feed,
  type Folder,
  type Tag,
  DEFAULT_SETTINGS,
} from "../../../src/types/types";
import { renderTagsSettingsTab } from "./support/render-tags-page";
import { ConfirmActionModal } from "../../../src/settings/modals/settings-modals";
import { TagDeletionConfirmationModal } from "../../../src/modals/tag-deletion-confirmation";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import type RssDashboardPlugin from "../../../main";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const settingsStylesheet = postcss.parse(
  readFileSync(
    path.resolve(testDir, "../../../src/styles/settings.css"),
    "utf8",
  ),
);

/** Resolve the modal's accessible name from the heading it points at. */
function dialogName(dialog: Element | null): string | null {
  const container = dialog?.closest("[role='dialog']");
  const id = container?.getAttribute("aria-labelledby");
  if (!container || !id) return null;
  return container.querySelector(`#${id}`)?.textContent?.trim() ?? null;
}

function flushPromises(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** Resolve the shared confirmation dialog without a real interaction. */
function stubConfirm(result: boolean): void {
  vi.spyOn(ConfirmActionModal.prototype, "open").mockImplementation(() => {});
  vi.spyOn(ConfirmActionModal.prototype, "waitForClose").mockResolvedValue(
    result,
  );
}

function stubTagDeleteConfirm(result: boolean): void {
  vi.spyOn(TagDeletionConfirmationModal.prototype, "open").mockImplementation(
    () => {},
  );
  vi.spyOn(
    TagDeletionConfirmationModal.prototype,
    "waitForClose",
  ).mockResolvedValue(result);
}

function getSettingByName(containerEl: HTMLElement, name: string): HTMLElement {
  const settingEls = Array.from(containerEl.querySelectorAll(".setting-item"));
  const match = settingEls.find((el) => {
    const nameEl = el.querySelector(".setting-item-name");
    return nameEl?.textContent === name;
  });
  if (!match) {
    throw new Error(`Setting not found: ${name}`);
  }
  return match as HTMLElement;
}

function tagDialog(): HTMLElement | null {
  return document.querySelector<HTMLElement>(".rss-dashboard-tag-dialog");
}

function dialogButton(label: string): HTMLButtonElement | undefined {
  return Array.from(tagDialog()?.querySelectorAll("button") ?? []).find(
    (button) => button.textContent === label,
  );
}

function clickInDialog(label: string): void {
  const button = dialogButton(label);
  if (!button) throw new Error(`Dialog button not found: ${label}`);
  button.click();
}

function nameInput(): HTMLInputElement {
  return tagDialog()!.querySelector<HTMLInputElement>(
    ".rss-dashboard-tag-modal-name-input",
  )!;
}

function pickColor(name: "background" | "text", value: string): void {
  const input = tagDialog()!.querySelector<HTMLInputElement>(
    `.rss-dashboard-tag-modal-${name}-input`,
  )!;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function clickButton(container: ParentNode, label: string): void {
  const button = Array.from(container.querySelectorAll("button")).find(
    (candidate) => candidate.textContent === label,
  );
  if (!button) throw new Error(`Button not found: ${label}`);
  button.click();
}

function openTag(container: ParentNode, name: string): void {
  const item = Array.from(
    container.querySelectorAll<HTMLElement>(".rss-dashboard-tag-list-item"),
  ).find((candidate) => candidate.textContent === name);
  if (!item) throw new Error(`Tag not found: ${name}`);
  item.click();
}

function cloneSettings(): RssDashboardSettings {
  return JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as RssDashboardSettings;
}

function getOpenTagMenu(): HTMLElement {
  const menu = document.body.querySelector<HTMLElement>(
    ".rss-dashboard-auto-tag-dialog",
  );
  if (!menu) throw new Error("Auto-tag dialog not found");
  return menu;
}

function getTagOption(name: string): HTMLInputElement {
  const option = [
    ...getOpenTagMenu().querySelectorAll<HTMLInputElement>("input"),
  ].find((input) => input.closest("label")?.textContent === name);
  if (!option) throw new Error(`Tag option not found: ${name}`);
  return option;
}

function applyTagSelection(): void {
  const apply = [...getOpenTagMenu().querySelectorAll("button")].find(
    (button) => button.textContent === "Apply",
  );
  if (!apply) throw new Error("Apply button not found");
  apply.click();
}

function selectedChips(row: HTMLElement): HTMLElement[] {
  return [
    ...row.querySelectorAll<HTMLElement>(
      ".rss-dashboard-auto-tag-selected .rss-dashboard-settings-tag-chip",
    ),
  ];
}

const autoTagRows = [
  "Video articles",
  "Mastodon",
  "YouTube",
  "Podcasts",
  "RSS",
  "Smallweb",
] as const;

beforeEach(() => {
  installObsidianDomPolyfills();
  document.body.empty();
  vi.restoreAllMocks();
});
describe("Tags settings page", () => {
  const render = (
    overrides: (settings: RssDashboardSettings) => void = () => {},
  ) => {
    const containerEl = document.body.appendChild(createDiv());
    const settings = cloneSettings();
    overrides(settings);
    const trigger = vi.fn();
    const plugin = {
      app: { ...obsidian.App.createMock(), workspace: { trigger } },
      settings,
      saveSettings: vi.fn(async () => {}),
      refreshOpenTagColorViews: vi.fn(async () => {}),
    } as unknown as RssDashboardPlugin;
    const onRefresh = vi.fn();
    renderTagsSettingsTab(containerEl, plugin, onRefresh);
    return { containerEl, settings, plugin, onRefresh, trigger };
  };
  const autoTagButton = (containerEl: HTMLElement, name: string) =>
    getSettingByName(containerEl, name).querySelector<HTMLButtonElement>(
      ".rss-dashboard-auto-tag-button",
    )!;

  it("lists the tags first, then automatic tags, the look and the reset", () => {
    const { containerEl } = render();

    const names = Array.from(containerEl.querySelectorAll(".setting-item-name"))
      .map((el) => el.textContent?.trim())
      .filter(Boolean);

    expect(names).toEqual([
      "Your tags",
      "Tag each new article with",
      ...autoTagRows,
      "Tag look",
      "Tag shape",
      "Background",
      "Text",
      "Use this look on existing tags too",
      "Reset",
      "Reset automatic tags",
    ]);
  });

  describe("tag list", () => {
    it("shows every tag as one button drawn in its own colors", () => {
      const { containerEl } = render((s) => {
        s.availableTags = [
          { name: "Video", color: "#d04747" },
          { name: "News", textColor: "#abcdef" },
        ];
      });

      const items = Array.from(
        containerEl.querySelectorAll<HTMLElement>(
          ".rss-dashboard-tag-list-item",
        ),
      );
      expect(items.map((item) => item.textContent)).toEqual(["Video", "News"]);
      const [video, news] = items.map((item) =>
        item.querySelector<HTMLElement>(".rss-dashboard-tag-badge")!,
      );
      expect(video?.style.getPropertyValue("--tag-color")).toBe("#d04747");
      expect(news?.style.getPropertyValue("--tag-text-color")).toBe("#abcdef");
    });

    it("renames and recolors a tag everywhere it is stored", async () => {
      const { containerEl, settings, plugin, onRefresh, trigger } = render(
        (s) => {
          s.availableTags = [{ name: "tag1", color: "#000000" }];
          s.feeds = [
            {
              title: "Feed 1",
              url: "https://example.com/feed.xml",
              items: [
                { title: "A", tags: [{ name: "tag1", color: "#000000" }] },
              ],
            } as unknown as Feed,
          ];
          s.folders = [
            {
              name: "Tech",
              subfolders: [],
              autoTags: [{ name: "tag1", color: "#000000" }],
            } as Folder,
          ];
          s.media.defaultVideoTag = "tag1";
          s.media.defaultVideoTags = ["tag1"];
        },
      );

      openTag(containerEl, "tag1");
      expect(dialogName(tagDialog())).toBe("Edit tag");
      expect(nameInput().value).toBe("tag1");
      nameInput().value = "renamed";
      pickColor("background", "#ff0000");
      clickInDialog("Save changes");
      await flushPromises();

      const renamed = [{ name: "renamed", color: "#ff0000" }];
      expect(settings.availableTags).toEqual(renamed);
      expect(settings.feeds[0]?.items[0]?.tags).toEqual(renamed);
      expect(settings.folders[0]?.autoTags).toEqual(renamed);
      expect(settings.media.defaultVideoTag).toBe("renamed");
      expect(settings.media.defaultVideoTags).toEqual(["renamed"]);
      expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
      expect(plugin.refreshOpenTagColorViews).toHaveBeenCalledTimes(1);
      expect(trigger).toHaveBeenCalledWith("rss-dashboard:tags-mutated");
      expect(onRefresh).toHaveBeenCalledTimes(1);
      expect(tagDialog()).toBeNull();
    });

    it("leaves the tag unchanged when the dialog is cancelled", async () => {
      const { containerEl, settings, plugin } = render((s) => {
        s.availableTags = [{ name: "tag1", color: "#000000" }];
      });

      openTag(containerEl, "tag1");
      nameInput().value = "renamed";
      pickColor("background", "#ff0000");
      clickInDialog("Cancel");
      await flushPromises();

      expect(settings.availableTags).toEqual([
        { name: "tag1", color: "#000000" },
      ]);
      expect(plugin.saveSettings).not.toHaveBeenCalled();
    });

    it("opens the dialog for the tag that was selected", () => {
      const { containerEl } = render((s) => {
        s.availableTags = [{ name: "One" }, { name: "Two" }];
      });

      openTag(containerEl, "Two");

      expect(nameInput().value).toBe("Two");
    });

    it("returns focus to the renamed tag after saving", async () => {
      const { containerEl } = render((s) => {
        s.availableTags = [{ name: "One" }, { name: "Two" }];
      });

      openTag(containerEl, "Two");
      nameInput().value = "Three";
      clickInDialog("Save changes");
      await flushPromises();

      expect(document.activeElement?.textContent).toBe("Three");
    });

    it("adds a tag from the New tag button, with no colors of its own", async () => {
      const { containerEl, settings, plugin, onRefresh } = render((s) => {
        s.availableTags = [];
      });

      clickButton(containerEl, "New tag");
      expect(dialogName(tagDialog())).toBe("New tag");
      nameInput().value = "  Science ";
      clickInDialog("Add tag");
      await flushPromises();

      expect(settings.availableTags).toEqual([{ name: "Science" }]);
      expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
      expect(onRefresh).toHaveBeenCalledTimes(1);
      expect(
        containerEl.querySelector(".rss-dashboard-tag-list-item")?.textContent,
      ).toBe("Science");
    });

    it("offers Delete for an existing tag and not for a new one", () => {
      const { containerEl } = render((s) => {
        s.availableTags = [{ name: "One" }];
      });

      openTag(containerEl, "One");
      expect(dialogButton("Delete")).toBeDefined();
      clickInDialog("Cancel");
      clickButton(containerEl, "New tag");
      expect(dialogButton("Delete")).toBeUndefined();
    });
  });

  describe("automatic tags", () => {
    it("shows the chosen tags in their colors, or None", () => {
      const { containerEl } = render((s) => {
        s.availableTags = [{ name: "Video", color: "#d04747" }];
        s.media.defaultVideoTags = ["Video"];
        s.media.defaultRssTags = [];
      });

      const chips = selectedChips(
        getSettingByName(containerEl, "Video articles"),
      );
      expect(chips.map((chip) => chip.textContent)).toEqual(["Video"]);
      expect(chips[0]?.style.getPropertyValue("--tag-color")).toBe("#d04747");
      expect(autoTagButton(containerEl, "RSS").textContent).toBe("None");
      expect(autoTagButton(containerEl, "RSS").getAttribute("aria-label")).toBe(
        "Automatic tags for RSS: none",
      );
    });

    it("saves the tags picked in the dialog and shows them in the row", async () => {
      const { containerEl, settings, plugin } = render((s) => {
        s.availableTags = [{ name: "Video" }, { name: "News" }];
        s.media.defaultRssTags = ["Video"];
      });

      autoTagButton(containerEl, "RSS").click();
      expect(getTagOption("Video").checked).toBe(true);
      getTagOption("News").checked = true;
      applyTagSelection();
      await flushPromises();

      expect(settings.media.defaultRssTags).toEqual(["Video", "News"]);
      expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
      expect(
        selectedChips(getSettingByName(containerEl, "RSS")).map(
          (chip) => chip.textContent,
        ),
      ).toEqual(["Video", "News"]);
    });

    it("cannot be opened while there are no tags", () => {
      const { containerEl } = render((s) => {
        s.availableTags = [];
      });

      expect(autoTagButton(containerEl, "RSS").disabled).toBe(true);
    });

    it("restores the original tags on reset", async () => {
      const { containerEl, settings, plugin, onRefresh } = render((s) => {
        s.media.defaultVideoTags = ["Other"];
        s.media.defaultMastodonTags = ["Other"];
      });

      clickButton(containerEl, "Reset");
      await flushPromises();

      expect(settings.media.defaultVideoTags).toEqual(
        DEFAULT_SETTINGS.media.defaultVideoTags,
      );
      expect(settings.media.defaultMastodonTags).toEqual(
        DEFAULT_SETTINGS.media.defaultMastodonTags,
      );
      expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
      expect(onRefresh).toHaveBeenCalledTimes(1);
    });
  });

  describe("colors of new tags", () => {
    const openColor = (
      containerEl: HTMLElement,
      name: "Background" | "Text",
    ): void =>
      getSettingByName(containerEl, name).querySelector("button")!.click();
    const colorInput = (name: "Background" | "Text") =>
      tagDialog()!.querySelector<HTMLInputElement>(
        `input[type='color'][aria-label='${name} custom color']`,
      )!;
    const pick = (name: "Background" | "Text", value: string): void => {
      const input = colorInput(name);
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };

    it("names the current color in each row", () => {
      const { containerEl } = render((s) => {
        s.defaultTagColor = "#8a5cf5";
        s.defaultTagTextColor = "#123456";
      });

      expect(
        getSettingByName(containerEl, "Background").querySelector("button")
          ?.textContent,
      ).toContain("Purple");
      expect(
        getSettingByName(containerEl, "Text").querySelector("button")
          ?.textContent,
      ).toContain("#123456");
    });

    it("opens on the color of the row that was selected", () => {
      const { containerEl } = render();

      openColor(containerEl, "Text");

      expect(
        colorInput("Text").closest<HTMLElement>(
          ".rss-dashboard-tag-modal-section",
        )?.hidden,
      ).toBe(false);
      expect(
        colorInput("Background").closest<HTMLElement>(
          ".rss-dashboard-tag-modal-section",
        )?.hidden,
      ).toBe(true);
    });

    it("changes nothing on Cancel, or on Save with the same colors", async () => {
      const { containerEl, settings, plugin } = render();

      openColor(containerEl, "Background");
      pick("Background", "#123456");
      clickInDialog("Cancel");
      openColor(containerEl, "Background");
      clickInDialog("Save");
      await flushPromises();

      expect(settings.defaultTagColor).toBe(DEFAULT_SETTINGS.defaultTagColor);
      expect(plugin.saveSettings).not.toHaveBeenCalled();
    });

    it("keeps the look of every stored tag that used the old colors", async () => {
      const color = DEFAULT_SETTINGS.defaultTagColor;
      const textColor = DEFAULT_SETTINGS.defaultTagTextColor;
      const { containerEl, settings, plugin } = render((s) => {
        s.availableTags = [
          { name: "Plain" },
          { name: "Own", color: "#111111" },
          { name: "OwnText", textColor: "#222222" },
        ];
        s.feeds = [
          {
            title: "F",
            url: "https://f.test",
            items: [{ title: "A", tags: [{ name: "Plain" }] }],
          },
        ] as unknown as RssDashboardSettings["feeds"];
        s.folders = [
          {
            name: "Tech",
            subfolders: [
              { name: "Deep", subfolders: [], autoTags: [{ name: "Plain" }] },
            ],
            autoTags: [{ name: "Plain" }],
          },
        ] as unknown as RssDashboardSettings["folders"];
      });

      openColor(containerEl, "Background");
      pick("Background", "#123456");
      pick("Text", "#abcdef");
      clickInDialog("Save");
      await flushPromises();

      const pinned = [{ name: "Plain", color, textColor }];
      expect(settings.availableTags).toEqual([
        ...pinned,
        { name: "Own", color: "#111111", textColor },
        { name: "OwnText", color, textColor: "#222222" },
      ]);
      expect(settings.feeds[0]?.items[0]?.tags).toEqual(pinned);
      expect(settings.folders[0]?.autoTags).toEqual(pinned);
      expect(settings.folders[0]?.subfolders[0]?.autoTags).toEqual(pinned);
      expect(settings.defaultTagColor).toBe("#123456");
      expect(settings.defaultTagTextColor).toBe("#abcdef");
      expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
      expect(plugin.refreshOpenTagColorViews).toHaveBeenCalledTimes(1);
    });

    it("pins only the color that changed", async () => {
      const { containerEl, settings } = render((s) => {
        s.availableTags = [{ name: "Plain" }];
      });

      openColor(containerEl, "Text");
      pick("Text", "#abcdef");
      clickInDialog("Save");
      await flushPromises();

      expect(settings.availableTags).toEqual([
        { name: "Plain", textColor: DEFAULT_SETTINGS.defaultTagTextColor },
      ]);
    });
  });
});

describe("Tags settings page stored tags", () => {
  describe("deleting a tag definition", () => {
    function makeFeedWithTags(url: string, tagNames: string[][]): Feed {
      return {
        title: url,
        url,
        folder: "",
        lastUpdated: 0,
        items: tagNames.map((names, index) => ({
          title: `Item ${index}`,
          link: `${url}/${index}`,
          description: "",
          pubDate: "",
          guid: `${url}#${index}`,
          read: false,
          starred: false,
          tags: names.map((name) => ({ name, color: "#d04747" })),
          feedTitle: url,
          feedUrl: url,
          coverImage: "",
        })),
      } as Feed;
    }

    function renderWithTags() {
      const containerEl = document.body.appendChild(createDiv());
      const settings = cloneSettings();
      settings.availableTags = [
        { name: "Video", color: "#d04747" },
        { name: "News", color: "#3498db" },
      ];
      settings.feeds = [
        makeFeedWithTags("https://a.example/feed", [
          ["Video", "News"],
          ["News"],
        ]),
        makeFeedWithTags("https://b.example/feed", [["Video"], []]),
      ];
      settings.feeds[0].customTags = ["Video", "News"];
      settings.folders = [
        {
          name: "Tech",
          subfolders: [],
          autoTags: [{ name: "Video", color: "#d04747" }],
        } as Folder,
      ];
      settings.media.defaultVideoTag = "Video";
      settings.media.defaultVideoTags = ["Video", "News"];
      settings.dashboardMultiFilters.tagFilters = ["Video", "News"];
      const trigger = vi.fn();
      const plugin = {
        app: { ...obsidian.App.createMock(), workspace: { trigger } },
        settings,
        saveSettings: vi.fn(async () => {}),
        refreshOpenTagColorViews: vi.fn(async () => {}),
      } as unknown as RssDashboardPlugin;
      const onRefresh = vi.fn();
      stubTagDeleteConfirm(true);
      renderTagsSettingsTab(containerEl, plugin, onRefresh);
      return { containerEl, settings, plugin, onRefresh, trigger };
    }

    function clickDelete(containerEl: HTMLElement, tagName: string): void {
      openTag(containerEl, tagName);
      clickInDialog("Delete");
    }

    it("removes the definition and its assignments from every article", async () => {
      const { containerEl, settings, plugin, onRefresh } = renderWithTags();

      clickDelete(containerEl, "Video");
      await flushPromises();

      expect(settings.availableTags.map((t) => t.name)).toEqual(["News"]);
      const assigned = settings.feeds.flatMap((feed) =>
        feed.items.map((item) => (item.tags ?? []).map((t) => t.name)),
      );
      expect(assigned).toEqual([["News"], ["News"], [], []]);
      expect(settings.feeds[0].customTags).toEqual(["News"]);
      expect(settings.folders[0].autoTags).toEqual([]);
      expect(settings.media.defaultVideoTag).toBe("");
      expect(settings.media.defaultVideoTags).toEqual(["News"]);
      expect(settings.dashboardMultiFilters.tagFilters).toEqual(["News"]);
      expect(plugin.saveSettings).toHaveBeenCalled();
      expect(onRefresh).toHaveBeenCalled();
    });

    it("leaves every stored reference unchanged when deletion is cancelled", async () => {
      const { containerEl, settings, plugin } = renderWithTags();
      vi.spyOn(
        TagDeletionConfirmationModal.prototype,
        "waitForClose",
      ).mockResolvedValue(false);

      clickDelete(containerEl, "Video");
      await flushPromises();

      expect(settings.availableTags.map((tag) => tag.name)).toEqual([
        "Video",
        "News",
      ]);
      expect(settings.feeds[0].customTags).toEqual(["Video", "News"]);
      expect(settings.folders[0].autoTags).toEqual([
        { name: "Video", color: "#d04747" },
      ]);
      expect(settings.media.defaultVideoTag).toBe("Video");
      expect(settings.media.defaultVideoTags).toEqual(["Video", "News"]);
      expect(settings.dashboardMultiFilters.tagFilters).toEqual([
        "Video",
        "News",
      ]);
      expect(plugin.saveSettings).not.toHaveBeenCalled();
    });

    it("tells open views so an inline Reader drops the deleted chip", async () => {
      const { containerEl, plugin, trigger } = renderWithTags();

      clickDelete(containerEl, "News");
      await flushPromises();

      expect(plugin.refreshOpenTagColorViews).toHaveBeenCalled();
      expect(trigger).toHaveBeenCalledWith("rss-dashboard:tags-mutated");
    });

    it("strips the deleted tag from folder auto-tags", async () => {
      const containerEl = document.body.appendChild(createDiv());
      const settings = cloneSettings();
      settings.availableTags = [
        { name: "Video", color: "#d04747" },
        { name: "News", color: "#3498db" },
      ];
      settings.folders = [
        {
          name: "Tech",
          subfolders: [],
          autoTags: [{ name: "Video", color: "#d04747" }],
        } as Folder,
      ];

      const plugin = {
        app: obsidian.App.createMock(),
        settings,
        saveSettings: vi.fn(async () => {}),
        refreshOpenTagColorViews: vi.fn(async () => {}),
      } as unknown as RssDashboardPlugin;
      stubTagDeleteConfirm(true);
      renderTagsSettingsTab(containerEl, plugin, vi.fn());

      clickDelete(containerEl, "Video");
      await flushPromises();

      expect(settings.folders[0].autoTags).toEqual([]);
    });
  });
});

describe("renderTagsSettingsTab() tag shape control", () => {
  function render(
    radius?: string,
    tweak: (settings: RssDashboardSettings) => void = () => {},
  ) {
    const containerEl = document.body.appendChild(createDiv());
    const settings = cloneSettings();
    if (radius !== undefined) settings.display.tagChipRadius = radius;
    tweak(settings);
    const app = obsidian.App.createMock();
    const trigger = vi.spyOn(app.workspace, "trigger");
    const saveSettings = vi.fn(async () => {});
    const plugin = {
      app,
      settings,
      saveSettings,
      refreshOpenTagColorViews: vi.fn(async () => {}),
    } as unknown as RssDashboardPlugin;

    renderTagsSettingsTab(containerEl, plugin, vi.fn());
    return { containerEl, settings, trigger, saveSettings };
  }

  const radios = (containerEl: HTMLElement) =>
    Array.from(
      containerEl.querySelectorAll<HTMLButtonElement>("[role='radio']"),
    );
  const press = (el: HTMLElement, key: string) =>
    el.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
    );
  const CHANGED = "rss-dashboard:tag-chip-radius-changed";

  it("shows Rectangle, Squircle and Pill previews in one radiogroup with Pill checked by default", () => {
    const { containerEl } = render();

    const group = containerEl.querySelector("[role='radiogroup']");
    expect(group?.getAttribute("aria-label")).toBe("Tag shape");
    expect(
      radios(containerEl).map((el) =>
        el.querySelector(".rss-dashboard-tag-badge")?.textContent?.trim(),
      ),
    ).toEqual(["Rectangle", "Squircle", "Pill"]);
    expect(
      radios(containerEl).map((el) => el.getAttribute("aria-checked")),
    ).toEqual(["false", "false", "true"]);
    // Each preview chip carries its own radius through the shared variable.
    expect(
      radios(containerEl).map((el) =>
        el.style.getPropertyValue("--rss-dashboard-tag-chip-radius"),
      ),
    ).toEqual(["0px", "6px", "999px"]);
  });

  it("marks the selected preview with a check indicator in addition to its accent outline", () => {
    const { containerEl } = render("6px");

    const [rectangle, squircle] = radios(containerEl);
    expect(squircle?.getAttribute("aria-checked")).toBe("true");
    expect(squircle?.classList.contains("is-selected")).toBe(true);
    expect(rectangle?.classList.contains("is-selected")).toBe(false);
    expect(
      squircle?.querySelector(".rss-dashboard-tag-shape-check")?.textContent,
    ).toBe("✓");
  });

  it("applies a clicked preset immediately, saves it, and announces the change", () => {
    const { containerEl, settings, trigger, saveSettings } = render();

    radios(containerEl)[0]?.click();

    expect(settings.display.tagChipRadius).toBe("0px");
    expect(trigger).toHaveBeenCalledWith(CHANGED);
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(radios(containerEl)[0]?.getAttribute("aria-checked")).toBe("true");
    expect(radios(containerEl)[2]?.getAttribute("aria-checked")).toBe("false");
  });

  it("keeps one roving tab stop on the checked preset and moves selection with the arrow keys", () => {
    const { containerEl, settings } = render();
    const [rectangle, squircle, pill] = radios(containerEl) as unknown as [
      HTMLElement,
      HTMLElement,
      HTMLElement,
    ];
    expect([rectangle, squircle, pill].map((el) => el.tabIndex)).toEqual([
      -1, -1, 0,
    ]);

    press(pill, "ArrowRight");
    expect(settings.display.tagChipRadius).toBe("0px");
    expect(rectangle.tabIndex).toBe(0);
    expect(pill.tabIndex).toBe(-1);

    press(rectangle, "ArrowDown");
    expect(settings.display.tagChipRadius).toBe("6px");

    press(squircle, "ArrowLeft");
    expect(settings.display.tagChipRadius).toBe("0px");

    press(rectangle, "End");
    expect(settings.display.tagChipRadius).toBe("999px");

    press(pill, "Home");
    expect(settings.display.tagChipRadius).toBe("0px");
  });

  it.each(["Enter", " "])("selects the focused preset with %j", (key) => {
    const { containerEl, settings } = render();

    press(radios(containerEl)[1] as HTMLElement, key);

    expect(settings.display.tagChipRadius).toBe("6px");
  });

  it("has no custom radius field and no reset button", () => {
    const { containerEl } = render();

    expect(
      containerEl.querySelector(".rss-dashboard-tag-shape input"),
    ).toBeNull();
    expect(
      containerEl.querySelector(".rss-dashboard-tag-shape-custom"),
    ).toBeNull();
    expect(containerEl.textContent).not.toContain("Custom radius");
    expect(
      Array.from(containerEl.querySelectorAll("button")).some((el) =>
        el.textContent?.startsWith("Reset to"),
      ),
    ).toBe(false);
  });

  it("ships no styles for the removed custom radius field", () => {
    const css = settingsStylesheet.toString();

    for (const removed of [
      "tag-shape-custom",
      "tag-shape-input",
      "tag-shape-error",
      "tag-shape-reset",
    ]) {
      expect(css).not.toContain(removed);
    }
  });

  it("shows no preset checked for a stored custom radius, keeping the first reachable by Tab", () => {
    const { containerEl, settings } = render("12px 4px / 2px");

    expect(
      radios(containerEl).map((el) => el.getAttribute("aria-checked")),
    ).toEqual(["false", "false", "false"]);
    expect(radios(containerEl)[0]?.tabIndex).toBe(0);
    expect(settings.display.tagChipRadius).toBe("12px 4px / 2px");

    radios(containerEl)[2]?.click();
    expect(settings.display.tagChipRadius).toBe("999px");
    expect(radios(containerEl)[2]?.getAttribute("aria-checked")).toBe("true");
  });

  it("starts from Pill when the stored radius is unusable", () => {
    const { containerEl } = render("broken");

    expect(radios(containerEl)[2]?.getAttribute("aria-checked")).toBe("true");
  });

  it("draws every shape preview in the global default tag colors", () => {
    const { containerEl, settings } = render();

    const chips = Array.from(
      containerEl.querySelectorAll<HTMLElement>(
        ".rss-dashboard-tag-shape-chip",
      ),
    );
    expect(chips).toHaveLength(3);
    for (const chip of chips) {
      expect(chip.style.getPropertyValue("--tag-color")).toBe(
        settings.defaultTagColor,
      );
      expect(chip.style.getPropertyValue("--tag-text-color")).toBe(
        settings.defaultTagTextColor,
      );
    }
  });

  it("uses the stored default colors when they differ from the built-in ones", () => {
    const { containerEl } = render(undefined, (s) => {
      s.defaultTagColor = "#123456";
      s.defaultTagTextColor = "#abcdef";
    });

    const chip = containerEl.querySelector<HTMLElement>(
      ".rss-dashboard-tag-shape-chip",
    )!;
    expect(chip.style.getPropertyValue("--tag-color")).toBe("#123456");
    expect(chip.style.getPropertyValue("--tag-text-color")).toBe("#abcdef");
  });
});

describe("Use this look on existing tags too", () => {
  describe("reset confirmation preview", () => {
    const openReset = async (tags: Tag[], defaults = {}) => {
      const containerEl = document.body.appendChild(createDiv());
      const settings = cloneSettings();
      settings.availableTags = tags;
      Object.assign(settings, defaults);
      const plugin = {
        app: obsidian.App.createMock(),
        settings,
        saveSettings: vi.fn(async () => {}),
        refreshOpenTagColorViews: vi.fn(async () => {}),
      } as unknown as RssDashboardPlugin;
      let content: HTMLElement | null = null;
      vi.spyOn(ConfirmActionModal.prototype, "open").mockImplementation(
        function (this: ConfirmActionModal) {
          this.onOpen();
          content = this.contentEl;
        },
      );
      vi.spyOn(ConfirmActionModal.prototype, "waitForClose").mockResolvedValue(
        false,
      );
      renderTagsSettingsTab(containerEl, plugin, vi.fn());
      Array.from(containerEl.querySelectorAll("button"))
        .find((button) => button.textContent === "Change all tags")!
        .click();
      await flushPromises();
      return (content as HTMLElement | null)!.querySelector<HTMLElement>(
        ".rss-dashboard-confirm-preview",
      );
    };

    it("lists each overridden tag as it is now and as it will look after the reset", async () => {
      const preview = await openReset(
        [
          { name: "One", color: "#111111", textColor: "#aaaaaa" },
          { name: "Plain" },
        ],
        { defaultTagColor: "#123456", defaultTagTextColor: "#abcdef" },
      );

      const rows = preview!.querySelectorAll<HTMLElement>(
        ".rss-dashboard-confirm-preview-row",
      );
      expect(rows).toHaveLength(1);
      const [before, after] = Array.from(
        rows[0].querySelectorAll<HTMLElement>(".rss-dashboard-tag-badge"),
      );
      expect(before?.textContent).toBe("One");
      expect(before?.style.getPropertyValue("--tag-color")).toBe("#111111");
      expect(after?.textContent).toBe("One");
      expect(after?.style.getPropertyValue("--tag-color")).toBe("#123456");
      expect(after?.style.getPropertyValue("--tag-text-color")).toBe("#abcdef");
    });

    it("caps a long list and says how many are not shown", async () => {
      const tags = Array.from({ length: 11 }, (_, index) => ({
        name: `Tag ${index}`,
        color: "#111111",
      }));

      const preview = await openReset(tags);

      expect(
        preview!.querySelectorAll(".rss-dashboard-confirm-preview-row"),
      ).toHaveLength(8);
      expect(
        preview!.querySelector(".rss-dashboard-confirm-preview-more")
          ?.textContent,
      ).toBe("and 3 more");
    });

    it("says nothing will change when no tag has custom colors", async () => {
      const preview = await openReset([{ name: "Plain" }]);

      expect(
        preview!.querySelector(".rss-dashboard-confirm-preview-row"),
      ).toBeNull();
      expect(preview!.textContent).toContain("nothing will change");
    });
  });

  it("clears every override only when reset is confirmed", async () => {
    const containerEl = document.body.appendChild(createDiv());
    const settings = cloneSettings();
    settings.availableTags = [
      { name: "One", color: "#111111", textColor: "#aaaaaa" },
      { name: "Two", color: "#222222", textColor: "#bbbbbb" },
    ];
    const plugin = {
      app: obsidian.App.createMock(),
      settings,
      saveSettings: vi.fn(async () => {}),
      refreshOpenTagColorViews: vi.fn(async () => {}),
    } as unknown as RssDashboardPlugin;
    renderTagsSettingsTab(containerEl, plugin, vi.fn());

    const resetButton = Array.from(
      containerEl.querySelectorAll<HTMLButtonElement>("button"),
    ).find((button) => button.textContent === "Change all tags")!;
    stubConfirm(false);
    resetButton.click();
    await flushPromises();
    expect(settings.availableTags[0]).toEqual({
      name: "One",
      color: "#111111",
      textColor: "#aaaaaa",
    });
    expect(plugin.saveSettings).not.toHaveBeenCalled();

    vi.restoreAllMocks();
    stubConfirm(true);
    resetButton.click();
    await flushPromises();
    expect(settings.availableTags).toEqual([{ name: "One" }, { name: "Two" }]);
    expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
    expect(plugin.refreshOpenTagColorViews).toHaveBeenCalledTimes(1);
  });
});
