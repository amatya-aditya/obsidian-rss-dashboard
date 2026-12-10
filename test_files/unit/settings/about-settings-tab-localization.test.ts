import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __resetObsidianLanguage, __setObsidianLanguage } from "obsidian";
import { renderAboutTab } from "../../../src/settings/tabs/about-settings-tab";
import { ru } from "../../../src/i18n/locales/ru";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

// A release note for every version, so the "What's new" button renders.
vi.mock("../../../src/release-notes", () => ({
  getReleaseNoteForVersion: () => "A release note",
}));

const VERSION = "9.9.9";

function render(): HTMLElement {
  const containerEl = createDiv();
  document.body.appendChild(containerEl);
  renderAboutTab(containerEl, {
    manifest: { name: "RSS Dashboard", version: VERSION },
  } as unknown as import("../../../main").default);
  return containerEl;
}

function texts(containerEl: HTMLElement, selector: string): string[] {
  return Array.from(containerEl.querySelectorAll(selector)).map(
    (element) => element.textContent ?? "",
  );
}

beforeEach(() => {
  installObsidianDomPolyfills();
  document.body.empty();
  vi.restoreAllMocks();
});

afterEach(() => {
  __resetObsidianLanguage();
});

describe("renderAboutTab() under English", () => {
  it("shows every string exactly as before", () => {
    const containerEl = render();

    expect(
      containerEl
        .querySelector(".rss-dashboard-about-build-copy")
        ?.getAttribute("aria-label"),
    ).toBe("Copy build details");
    expect(
      containerEl.querySelector(".rss-dashboard-about-whats-new-row button")
        ?.textContent,
    ).toBe("What's new in v9.9.9?");
    expect(texts(containerEl, ".rss-dashboard-about-description > p")).toEqual([
      "RSS Dashboard is a free, open-source community plugin for Obsidian that makes it easy to manage your RSS feeds, YouTube subscriptions, and podcasts in one place.",
      "RSS Dashboard was originally created by Amatya-aditya, with active development and support since version 2.2.0 from Marcd35, alongside many contributions from the community.",
    ]);
    expect(texts(containerEl, ".rss-dashboard-about-features-list li")).toEqual(
      [
        "Data is stored locally.",
        "Content can be saved directly to your vault.",
        "No ads, no tracking, no paywalls. The CORS proxy fallback and favicon requests can send feed URLs to third-party services; the security policy lists them.",
      ],
    );
    expect(texts(containerEl, "a.rss-dashboard-about-btn")).toEqual([
      "GitHub",
      "Report issue",
      "Discord",
      "Security policy",
      "Buy me a coffee",
      "Ko-fi",
      "Advanced Multi Column",
      "Media Slider",
      "Zen Space",
    ]);
    expect(texts(containerEl, ".rss-dashboard-about-section-title")).toEqual([
      "Support development",
      "Other plugins by the author",
    ]);
  });

  it("keeps the author sentence as text and two links in order", () => {
    const paragraph = render().querySelectorAll(
      ".rss-dashboard-about-description > p",
    )[1] as HTMLElement;

    expect(
      Array.from(paragraph.children).map((child) => child.tagName),
    ).toEqual(["SPAN", "A", "SPAN", "A", "SPAN"]);
    const links = Array.from(paragraph.querySelectorAll("a"));
    expect(links.map((link) => link.textContent)).toEqual([
      "Amatya-aditya",
      "Marcd35",
    ]);
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "https://github.com/amatya-aditya/",
      "https://github.com/marcd35",
    ]);
    for (const link of links) {
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toBe("noopener noreferrer");
      expect(link.classList.contains("rss-dashboard-about-link")).toBe(true);
    }
  });
});

describe("renderAboutTab() under Russian", () => {
  beforeEach(() => {
    __setObsidianLanguage("ru");
  });

  it("translates the labels, text and section titles", () => {
    const containerEl = render();

    expect(
      containerEl
        .querySelector(".rss-dashboard-about-build-copy")
        ?.getAttribute("aria-label"),
    ).toBe(ru["Copy build details"]);
    expect(
      containerEl.querySelector(".rss-dashboard-about-whats-new-row button")
        ?.textContent,
    ).toBe("Что нового в v9.9.9?");
    expect(texts(containerEl, ".rss-dashboard-about-features-list li")).toEqual(
      [
        ru["Data is stored locally."],
        ru["Content can be saved directly to your vault."],
        ru[
          "No ads, no tracking, no paywalls. The CORS proxy fallback and favicon requests can send feed URLs to third-party services; the security policy lists them."
        ],
      ],
    );
    expect(texts(containerEl, ".rss-dashboard-about-section-title")).toEqual([
      ru["Support development"],
      ru["Other plugins by the author"],
    ]);
  });

  it("leaves brand and plugin names untranslated", () => {
    expect(texts(render(), "a.rss-dashboard-about-btn")).toEqual([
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

  it("puts the two links into the Russian author sentence", () => {
    const paragraph = render().querySelectorAll(
      ".rss-dashboard-about-description > p",
    )[1] as HTMLElement;

    expect(paragraph.textContent).toBe(
      "RSS Dashboard изначально создал Amatya-aditya, а с версии 2.2.0 его активно развивает и поддерживает Marcd35 при многочисленном вкладе сообщества.",
    );
    const links = Array.from(paragraph.querySelectorAll("a"));
    expect(links.map((link) => link.textContent)).toEqual([
      "Amatya-aditya",
      "Marcd35",
    ]);
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "https://github.com/amatya-aditya/",
      "https://github.com/marcd35",
    ]);
  });

  it("keeps the build details in English for bug reports", () => {
    expect(
      render().querySelector(".rss-dashboard-about-build-label")?.textContent,
    ).toBe("Version 9.9.9 · build unknown");
  });

  it("shows the copy confirmation in Russian", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    const notice = vi.spyOn(console, "debug").mockImplementation(() => {});

    render()
      .querySelector<HTMLElement>(".rss-dashboard-about-build-copy")
      ?.click();
    await vi.waitFor(() => {
      expect(notice).toHaveBeenCalledWith(
        "[Stub Notice]",
        ru["Build details copied"],
      );
    });
    expect(writeText).toHaveBeenCalledWith("Version 9.9.9 · build unknown");
  });
});
