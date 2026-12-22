/** Native About settings page: version, links and credits. Nothing here saves. */
import { Notice, setIcon, setTooltip } from "obsidian";
import type {
  App,
  Setting,
  SettingDefinition,
  SettingDefinitionGroup,
  SettingDefinitionPage,
} from "obsidian";
import { t } from "../i18n";
import { WhatsNewModal } from "../modals/whats-new-modal";
import { getReleaseNoteForVersion } from "../release-notes";
import { formatBuildLabel, getBuildInfo } from "../utils/build-info";
import { copyTextToClipboard } from "../utils/export-utils";

export interface AboutPagePlugin {
  app: App;
  manifest: { name: string; version: string };
}

interface TemplateLink {
  text: string;
  href: string;
}

const REPOSITORY = "https://github.com/amatya-aditya/obsidian-rss-dashboard";
const SUPPORT_ALIASES = ["donate", "sponsor"];

function createExternalLink(
  parent: HTMLElement,
  { text, href }: TemplateLink,
  cls: string,
): void {
  const link = parent.createEl("a", { text, href, cls });
  link.target = "_blank";
  link.rel = "noopener noreferrer";
}

// Writes a translated sentence that has links inside it. The sentence is one
// string with {name} slots, so a language can put the links wherever its word
// order needs them. Text between slots goes in spans, each slot becomes a link.
function appendTemplateWithLinks(
  parent: HTMLElement,
  template: string,
  links: Readonly<Record<string, TemplateLink>>,
): void {
  for (const part of template.split(/(\{\w+\})/)) {
    if (part === "") continue;
    const slot = /^\{(\w+)\}$/.exec(part)?.[1];
    const link = slot === undefined ? undefined : links[slot];
    if (link) createExternalLink(parent, link, "rss-dashboard-about-link");
    else parent.createSpan({ text: part });
  }
}

/** A row that is one link: its name is the link text. */
function linkRow(
  name: string,
  href: string,
  aliases?: string[],
): SettingDefinition {
  return {
    name,
    ...(aliases ? { aliases } : {}),
    render: (setting) => {
      setting.setClass("rss-dashboard-about-link-row");
      setting.nameEl.empty();
      createExternalLink(
        setting.nameEl,
        { text: name, href },
        "rss-dashboard-about-row-link",
      );
      setIcon(
        setting.controlEl.createSpan({ attr: { "aria-hidden": "true" } }),
        "external-link",
      );
    },
  };
}

function versionRow(plugin: AboutPagePlugin): SettingDefinition {
  const { name, version } = plugin.manifest;
  const buildLabel = formatBuildLabel(version, getBuildInfo());
  return {
    name,
    desc: buildLabel,
    render: (setting) => {
      setting.setName(name).setDesc(buildLabel);
      const copyButton = setting.controlEl.createEl("button", {
        cls: "clickable-icon",
        attr: { type: "button" },
      });
      setIcon(copyButton, "copy");
      setTooltip(copyButton, t("Copy build details"));
      copyButton.onclick = () => {
        // Settings can be its own window, and only a focused window may copy.
        const { clipboard } = copyButton.win.navigator;
        void copyTextToClipboard(buildLabel, clipboard).then((result) => {
          new Notice(
            result === "copied"
              ? t("Build details copied")
              : t("Could not copy build details"),
          );
        });
      };
    },
  };
}

function whatsNewRows(plugin: AboutPagePlugin): SettingDefinition[] {
  const { version } = plugin.manifest;
  const releaseNote = getReleaseNoteForVersion(version);
  if (!releaseNote) return [];
  const name = t("What's new in v{version}?", { version });
  return [
    {
      name,
      aliases: ["changelog", "release notes"],
      // Not an `action` row: Obsidian 1.15.1 leaves those out of the Tab order.
      render: (setting) => {
        setting.setClass("rss-dashboard-about-link-row");
        setting.nameEl.empty();
        const button = setting.nameEl.createEl("button", {
          text: name,
          cls: "rss-dashboard-about-row-link",
          attr: { type: "button" },
        });
        button.onclick = () =>
          new WhatsNewModal(plugin.app, version, releaseNote).open();
      },
    },
  ];
}

function renderDescription(setting: Setting): void {
  // Stays a setting row: Obsidian's Tab key only stops at links inside one.
  const el = setting.setClass("rss-dashboard-about-description").settingEl;
  el.empty();
  el.createEl("p", {
    text: t(
      "RSS Dashboard is a free, open-source community plugin for Obsidian that makes it easy to manage your RSS feeds, YouTube subscriptions, and podcasts in one place.",
    ),
  });
  const features = el.createEl("ul");
  features.createEl("li", { text: t("Data is stored locally.") });
  features.createEl("li", {
    text: t("Content can be saved directly to your vault."),
  });
  features.createEl("li", {
    text: t(
      "No ads, no tracking, no paywalls. The CORS proxy fallback and favicon requests can send feed URLs to third-party services; the security policy lists them.",
    ),
  });
  appendTemplateWithLinks(
    el.createEl("p"),
    t(
      "RSS Dashboard was originally created by {creator}, with active development and support since version 2.2.0 from {maintainer}, alongside many contributions from the community.",
    ),
    {
      creator: {
        text: "Amatya-aditya",
        href: "https://github.com/amatya-aditya/",
      },
      maintainer: { text: "Marcd35", href: "https://github.com/marcd35" },
    },
  );
}

function createGroups(plugin: AboutPagePlugin): SettingDefinitionGroup[] {
  return [
    { type: "group", items: [versionRow(plugin), ...whatsNewRows(plugin)] },
    {
      type: "group",
      heading: t("About"),
      items: [
        {
          name: "Description",
          searchable: false,
          render: renderDescription,
        },
      ],
    },
    {
      type: "group",
      heading: t("Links"),
      items: [
        linkRow("GitHub", REPOSITORY),
        linkRow(t("Report issue"), `${REPOSITORY}/issues`, ["bug"]),
        linkRow("Discord", "https://discord.gg/9bu7V9BBbs"),
        linkRow(
          t("Security policy"),
          `${REPOSITORY}/blob/master/docs/SECURITY.md`,
        ),
      ],
    },
    {
      type: "group",
      heading: t("Support development"),
      items: [
        linkRow(
          "Buy me a coffee",
          "https://www.buymeacoffee.com/amatya_aditya",
          SUPPORT_ALIASES,
        ),
        linkRow("Ko-fi", "https://ko-fi.com/Y8Y41FV4WI", SUPPORT_ALIASES),
      ],
    },
    {
      type: "group",
      heading: t("Other plugins by the author"),
      items: [
        linkRow(
          "Advanced Multi Column",
          "https://github.com/amatya-aditya/advanced-multi-column",
        ),
        linkRow(
          "Media Slider",
          "https://github.com/amatya-aditya/obsidian-media-slider",
        ),
        linkRow(
          "Zen Space",
          "https://github.com/amatya-aditya/obsidian-zen-space",
        ),
      ],
    },
  ];
}

export function createAboutSettingsPage(
  plugin: AboutPagePlugin,
): SettingDefinitionPage {
  return { type: "page", name: "About", items: createGroups(plugin) };
}
