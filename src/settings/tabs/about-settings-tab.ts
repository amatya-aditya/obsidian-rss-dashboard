/**
 * About Settings Tab renderer.
 *
 * Extracted from the monolithic settings-tab.ts.
 * Exports:
 *   - renderAboutTab(containerEl, plugin)
 */
import { Notice, setIcon, setTooltip } from "obsidian";
import RssDashboardPlugin from "../../../main";
import { formatBuildLabel, getBuildInfo } from "../../utils/build-info";
import { t } from "../../i18n";
import { WhatsNewModal } from "../../modals/whats-new-modal";
import { getReleaseNoteForVersion } from "../../release-notes";

function createLinkButton(
  parent: HTMLElement,
  label: string,
  href: string,
): void {
  const link = parent.createEl("a", {
    text: label,
    href,
    cls: "rss-dashboard-about-btn",
  });
  link.target = "_blank";
  link.rel = "noopener noreferrer";
}

interface TemplateLink {
  text: string;
  href: string;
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
    if (!link) {
      parent.createSpan({ text: part });
      continue;
    }
    const anchor = parent.createEl("a", {
      text: link.text,
      href: link.href,
      cls: "rss-dashboard-about-link",
    });
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
  }
}

export function renderAboutTab(
  containerEl: HTMLElement,
  plugin: RssDashboardPlugin,
): void {
  const aboutContainer = containerEl.createDiv({
    cls: "rss-dashboard-about-tab",
  });

  aboutContainer.createDiv({
    cls: "rss-dashboard-about-title",
    text: plugin.manifest.name,
  });
  aboutContainer.createDiv({
    cls: "rss-dashboard-about-version",
    text: `v${plugin.manifest.version}`,
  });

  const buildLabel = formatBuildLabel(plugin.manifest.version, getBuildInfo());
  const buildRow = aboutContainer.createDiv({
    cls: "rss-dashboard-about-build",
  });
  buildRow.createSpan({
    cls: "rss-dashboard-about-build-label",
    text: buildLabel,
  });
  const copyBuildButton = buildRow.createEl("button", {
    cls: "rss-dashboard-about-build-copy clickable-icon",
    attr: { type: "button" },
  });
  setIcon(copyBuildButton, "copy");
  setTooltip(copyBuildButton, t("Copy build details"));
  copyBuildButton.onclick = () => {
    void navigator.clipboard.writeText(buildLabel).then(() => {
      new Notice(t("Build details copied"));
    });
  };

  const releaseNote = getReleaseNoteForVersion(plugin.manifest.version);
  if (releaseNote) {
    const whatsNewRow = aboutContainer.createDiv({
      cls: "rss-dashboard-about-btn-row rss-dashboard-about-whats-new-row",
    });
    const whatsNewButton = whatsNewRow.createEl("button", {
      text: t("What's new in v{version}?", {
        version: plugin.manifest.version,
      }),
      cls: "rss-dashboard-about-btn",
    });
    whatsNewButton.onclick = () => {
      new WhatsNewModal(
        plugin.app,
        plugin.manifest.version,
        releaseNote,
      ).open();
    };
  }

  const descriptionContainer = aboutContainer.createDiv({
    cls: "rss-dashboard-about-description",
  });

  descriptionContainer.createEl("p", {
    text: t(
      "RSS Dashboard is a free, open-source community plugin for Obsidian that makes it easy to manage your RSS feeds, YouTube subscriptions, and podcasts in one place.",
    ),
  });

  const featuresList = descriptionContainer.createEl("ul", {
    cls: "rss-dashboard-about-features-list",
  });
  featuresList.createEl("li", { text: t("Data is stored locally.") });
  featuresList.createEl("li", {
    text: t("Content can be saved directly to your vault."),
  });
  featuresList.createEl("li", {
    text: t(
      "No ads, no tracking, no paywalls. The CORS proxy fallback and favicon requests can send feed URLs to third-party services; the security policy lists them.",
    ),
  });

  const attributionParagraph = descriptionContainer.createEl("p");
  appendTemplateWithLinks(
    attributionParagraph,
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

  const actionsRow = aboutContainer.createDiv({
    cls: "rss-dashboard-about-btn-row",
  });
  createLinkButton(
    actionsRow,
    "GitHub",
    "https://github.com/amatya-aditya/obsidian-rss-dashboard",
  );
  createLinkButton(
    actionsRow,
    t("Report issue"),
    "https://github.com/amatya-aditya/obsidian-rss-dashboard/issues",
  );
  createLinkButton(actionsRow, "Discord", "https://discord.gg/9bu7V9BBbs");
  createLinkButton(
    actionsRow,
    t("Security policy"),
    "https://github.com/amatya-aditya/obsidian-rss-dashboard/blob/master/docs/SECURITY.md",
  );

  aboutContainer.createDiv({
    cls: "rss-dashboard-about-section-title",
    text: t("Support development"),
  });
  const supportRow = aboutContainer.createDiv({
    cls: "rss-dashboard-about-btn-row",
  });
  createLinkButton(
    supportRow,
    "Buy me a coffee",
    "https://www.buymeacoffee.com/amatya_aditya",
  );
  createLinkButton(supportRow, "Ko-fi", "https://ko-fi.com/Y8Y41FV4WI");

  aboutContainer.createDiv({
    cls: "rss-dashboard-about-section-title",
    text: t("Other plugins by the author"),
  });
  const otherPluginsRow = aboutContainer.createDiv({
    cls: "rss-dashboard-about-btn-row",
  });
  createLinkButton(
    otherPluginsRow,
    "Advanced Multi Column",
    "https://github.com/amatya-aditya/advanced-multi-column",
  );
  createLinkButton(
    otherPluginsRow,
    "Media Slider",
    "https://github.com/amatya-aditya/obsidian-media-slider",
  );
  createLinkButton(
    otherPluginsRow,
    "Zen Space",
    "https://github.com/amatya-aditya/obsidian-zen-space",
  );
}
