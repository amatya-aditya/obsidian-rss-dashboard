/** Native About settings page (#2089): rows, links, search terms and languages. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetObsidianLanguage,
  __setObsidianLanguage,
  App,
  Setting,
} from "obsidian";
import type {
  SettingDefinition,
  SettingDefinitionGroup,
  SettingDefinitionRender,
} from "obsidian";
import { createAboutSettingsPage } from "../../../src/settings/about-search-definitions";
import { WhatsNewModal } from "../../../src/modals/whats-new-modal";
import { ru } from "../../../src/i18n/locales/ru";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

const releaseNote = vi.hoisted(() => ({
  value: "A release note" as string | null,
}));
vi.mock("../../../src/release-notes", () => ({
  getReleaseNoteForVersion: () => releaseNote.value,
}));

const BUILD_LABEL = "Version 9.9.9 · build unknown";
const REPO = "https://github.com/amatya-aditya/obsidian-rss-dashboard";

/** Every link row: visible name and address. */
const LINKS = [
  ["GitHub", REPO],
  ["Report issue", `${REPO}/issues`],
  ["Discord", "https://discord.gg/9bu7V9BBbs"],
  ["Security policy", `${REPO}/blob/master/docs/SECURITY.md`],
  ["Buy me a coffee", "https://www.buymeacoffee.com/amatya_aditya"],
  ["Ko-fi", "https://ko-fi.com/Y8Y41FV4WI"],
  [
    "Advanced Multi Column",
    "https://github.com/amatya-aditya/advanced-multi-column",
  ],
  ["Media Slider", "https://github.com/amatya-aditya/obsidian-media-slider"],
  ["Zen Space", "https://github.com/amatya-aditya/obsidian-zen-space"],
] as const;

type RenderGroup = Parameters<SettingDefinitionRender["render"]>[1];

function groups(): SettingDefinitionGroup[] {
  const page = createAboutSettingsPage({
    app: App.createMock(),
    manifest: { name: "RSS Dashboard", version: "9.9.9" },
  });
  return (page.items ?? []) as SettingDefinitionGroup[];
}

function rows(): SettingDefinition[] {
  return groups().flatMap(
    (group) => (group.items ?? []) as SettingDefinition[],
  );
}

function row(name: string): SettingDefinition {
  const found = rows().find((item) => item.name === name);
  if (!found) throw new Error(`Missing row: ${name}`);
  return found;
}

function render(definition: SettingDefinition): HTMLElement {
  const setting = new Setting(document.body.appendChild(createDiv()));
  (definition as SettingDefinitionRender).render(setting, {} as RenderGroup);
  return setting.settingEl;
}

const originalClipboard = Object.getOwnPropertyDescriptor(
  navigator,
  "clipboard",
);

function stubClipboard(write: () => Promise<void> = async () => {}) {
  const writeText = vi.fn(write);
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
  return writeText;
}

beforeEach(() => {
  installObsidianDomPolyfills();
  document.body.empty();
  vi.restoreAllMocks();
  releaseNote.value = "A release note";
});

afterEach(() => {
  __resetObsidianLanguage();
  if (originalClipboard) {
    Object.defineProperty(navigator, "clipboard", originalClipboard);
  } else {
    Reflect.deleteProperty(navigator, "clipboard");
  }
});

describe("About page", () => {
  it("groups its rows, with the version first", () => {
    expect(
      groups().map((group) => [
        group.heading,
        (group.items ?? []).map((item) => (item as SettingDefinition).name),
      ]),
    ).toEqual([
      [undefined, ["RSS Dashboard", "What's new in v9.9.9?"]],
      ["About", ["Description"]],
      ["Links", ["GitHub", "Report issue", "Discord", "Security policy"]],
      ["Support development", ["Buy me a coffee", "Ko-fi"]],
      [
        "Other plugins by the author",
        ["Advanced Multi Column", "Media Slider", "Zen Space"],
      ],
    ]);
  });

  it("puts every row except the description in Settings search", () => {
    expect(
      rows()
        .filter((item) => item.searchable === false)
        .map((item) => item.name),
    ).toEqual(["Description"]);
  });

  it.each([
    ["What's new in v9.9.9?", ["changelog", "release notes"]],
    ["Report issue", ["bug"]],
    ["Buy me a coffee", ["donate", "sponsor"]],
    ["Ko-fi", ["donate", "sponsor"]],
  ])("finds %s by its extra terms", (name, aliases) => {
    expect(row(name).aliases).toEqual(aliases);
  });

  it("shows the build details, which Settings search can match", () => {
    expect(row("RSS Dashboard").desc).toBe(BUILD_LABEL);
    const el = render(row("RSS Dashboard"));
    expect(el.querySelector(".setting-item-name")?.textContent).toBe(
      "RSS Dashboard",
    );
    expect(el.querySelector(".setting-item-description")?.textContent).toBe(
      BUILD_LABEL,
    );
  });

  it("copies the build details from a labelled button", async () => {
    const writeText = stubClipboard();
    const button = render(row("RSS Dashboard")).querySelector("button");

    expect(button?.getAttribute("aria-label")).toBe("Copy build details");
    button?.click();
    await Promise.resolve();

    expect(writeText).toHaveBeenCalledWith(BUILD_LABEL);
  });

  it.each([
    ["copied", async () => {}, "Build details copied"],
    [
      "refused",
      () => Promise.reject(new Error("refused")),
      "Could not copy build details",
    ],
  ])("says so when the copy is %s", async (_result, write, message) => {
    const notice = vi.spyOn(console, "debug").mockImplementation(() => {});
    stubClipboard(write);

    render(row("RSS Dashboard")).querySelector("button")?.click();

    await vi.waitFor(() =>
      expect(notice).toHaveBeenCalledWith("[Stub Notice]", message),
    );
  });

  it("opens the release note for this version", () => {
    const open = vi
      .spyOn(WhatsNewModal.prototype, "open")
      .mockImplementation(() => {});

    const button = render(row("What's new in v9.9.9?")).querySelector("button");
    expect(button?.textContent).toBe("What's new in v9.9.9?");
    button?.click();

    expect(open).toHaveBeenCalledOnce();
  });

  it("leaves out What's new when this version has no note", () => {
    releaseNote.value = null;

    expect(rows().map((item) => item.name)).not.toContain(
      "What's new in v9.9.9?",
    );
  });

  it.each(LINKS)("links %s safely to its page", (name, href) => {
    const link = render(row(name)).querySelector("a");

    expect(link?.textContent).toBe(name);
    expect(link?.getAttribute("href")).toBe(href);
    expect(link?.getAttribute("target")).toBe("_blank");
    expect(link?.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("describes the plugin and credits its authors", () => {
    const el = render(row("Description"));

    // Obsidian's Tab key only stops at links inside a setting row.
    expect(el.classList.contains("setting-item")).toBe(true);
    expect(
      Array.from(el.querySelectorAll("p")).map((p) => p.textContent),
    ).toEqual([
      "RSS Dashboard is a free, open-source community plugin for Obsidian that makes it easy to manage your RSS feeds, YouTube subscriptions, and podcasts in one place.",
      "RSS Dashboard was originally created by Amatya-aditya, with active development and support since version 2.2.0 from Marcd35, alongside many contributions from the community.",
    ]);
    expect(
      Array.from(el.querySelectorAll("li")).map((li) => li.textContent),
    ).toEqual([
      "Data is stored locally.",
      "Content can be saved directly to your vault.",
      "No ads, no tracking, no paywalls. The CORS proxy fallback and favicon requests can send feed URLs to third-party services; the security policy lists them.",
    ]);
    expect(
      Array.from(el.querySelectorAll("a")).map((a) => a.getAttribute("href")),
    ).toEqual([
      "https://github.com/amatya-aditya/",
      "https://github.com/marcd35",
    ]);
  });
});

describe("About page in Russian", () => {
  beforeEach(() => {
    __setObsidianLanguage("ru");
  });

  it("translates headings and labels but not brand or plugin names", () => {
    expect(groups().map((group) => group.heading)).toEqual([
      undefined,
      ru["About"],
      ru["Links"],
      ru["Support development"],
      ru["Other plugins by the author"],
    ]);
    expect(rows().map((item) => item.name)).toEqual([
      "RSS Dashboard",
      "Что нового в v9.9.9?",
      "Description",
      "GitHub",
      ru["Report issue"],
      "Discord",
      ru["Security policy"],
      "Buy me a coffee",
      "Ko-fi",
      "Advanced Multi Column",
      "Media Slider",
      "Zen Space",
    ]);
  });

  it("puts the two author links into the Russian sentence", () => {
    const paragraph = render(row("Description")).querySelectorAll("p")[1];

    expect(paragraph.textContent).toBe(
      "RSS Dashboard изначально создал Amatya-aditya, а с версии 2.2.0 его активно развивает и поддерживает Marcd35 при многочисленном вкладе сообщества.",
    );
    expect(
      Array.from(paragraph.querySelectorAll("a")).map((a) => a.textContent),
    ).toEqual(["Amatya-aditya", "Marcd35"]);
  });

  it("keeps the build details in English but confirms the copy in Russian", async () => {
    const writeText = stubClipboard();
    const notice = vi.spyOn(console, "debug").mockImplementation(() => {});

    const button = render(row("RSS Dashboard")).querySelector("button");
    expect(button?.getAttribute("aria-label")).toBe(ru["Copy build details"]);
    button?.click();

    await vi.waitFor(() => {
      expect(notice).toHaveBeenCalledWith(
        "[Stub Notice]",
        ru["Build details copied"],
      );
    });
    expect(writeText).toHaveBeenCalledWith(BUILD_LABEL);
  });
});
