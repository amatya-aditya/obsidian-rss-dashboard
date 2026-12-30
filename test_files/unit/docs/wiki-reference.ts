/** Builds the tables of the wiki reference pages from the plugin's own definitions. */
import { App, Platform, Setting } from "obsidian";
import type {
  SettingDefinition,
  SettingDefinitionItem,
  SettingDefinitionRender,
} from "obsidian";
import RssDashboardPlugin from "../../../main";
import { RssDashboardSettingTab } from "../../../src/settings/settings-tab";
import { getAutoTagSettings } from "../../../src/settings/tabs/tags-settings-tab";
import { TEMPLATE_VARIABLE_HELP_GROUPS } from "../../../src/settings/template-variable-help";
import { VersionStatusBarFeature } from "../../../src/settings/version-status-bar";
import { DEFAULT_SETTINGS } from "../../../src/types/types";
import { RSS_DASHBOARD_VIEW_TYPE } from "../../../src/views/dashboard-view";

type Command = Parameters<RssDashboardPlugin["addCommand"]>[0];
type SettingControl = NonNullable<SettingDefinition["control"]>;

/** Stands in for a hand-written cell that nobody has written yet. */
export const MISSING_TEXT = "TODO: describe";

const OPEN_SETTINGS_PREFIX = "Open settings: ";

export function createPlugin(): RssDashboardPlugin {
  const plugin = new RssDashboardPlugin(App.createMock(), {
    id: "rss-dashboard",
    name: "RSS Dashboard",
    version: "1.0.0",
    dir: ".",
    author: "",
    description: "",
    minAppVersion: "1.13.4",
  });
  plugin.settings = structuredClone(DEFAULT_SETTINGS);
  return plugin;
}

// ── Settings ──────────────────────────────────────────────────────────────────

/** Rows without a fixed text of their own, with the text for the wiki. */
const WIKI_DESCRIPTIONS: Record<string, string> = {
  "Clear image cache":
    "Delete the stored preview images. The row shows how much space they use.",
  "Downloaded podcasts":
    "The podcast audio on this device, by show. See [Listen to podcasts](../how-to/Listen-to-podcasts.md).",
  "Choose where to apply highlights": "The heading of the settings below.",
  "Template actions":
    "Use the default template for new saves, save it as a named template, reset it, or clear it.",
  "Template variables":
    "The placeholders you can use in a template. See [Template variables](Template-variables.md).",
  "Saved templates": "Your saved templates.",
  "Reset icon order & visibility":
    "Show all toolbar icons again, in the original order.",
  Mastodon: "Tags for articles from Mastodon feeds.",
  YouTube: "Tags for videos from YouTube feeds.",
  Podcasts: "Tags for podcast episodes.",
  RSS: "Tags for articles from all other feeds.",
  Smallweb: "Tags for articles from smallweb feeds.",
  Background: "The background color and opacity of new tags.",
  Text: "The text color and opacity of new tags.",
  "Storage status":
    "The current storage mode, folders, number of feeds and last repair.",
  "Storage health check":
    "Compare the storage files with your feeds, and copy a report.",
  "Leftover article state file":
    "Shown when an article state file remains in a folder that is no longer used.",
  "Import and export actions":
    "Import or export your data. See [Back up and restore](../how-to/Back-up-and-restore.md).",
  "RSS Dashboard": "The installed version and build.",
  Description: "A short description of the plugin.",
  GitHub: "Open the repository.",
  "Report issue": "Open a new issue on GitHub.",
  Discord: "Open the Discord server.",
  "Security policy": "Open the security policy.",
  "Buy me a coffee": "Support the author.",
  "Ko-fi": "Support the author.",
  "Advanced Multi Column": "Open the page of the plugin.",
  "Media Slider": "Open the page of the plugin.",
  "Zen Space": "Open the page of the plugin.",
};

type Settings = RssDashboardPlugin["settings"];

/** Defaults of rows with several controls. Empty: the row holds no setting. */
const COMPOUND_DEFAULTS: Record<string, (settings: Settings) => string> = {
  "Proxy URL": (settings) => settings.corsProxyUrl,
  Background: (settings) => settings.defaultTagColor ?? "",
  Text: (settings) => settings.defaultTagTextColor ?? "",
  "New word": () => "",
  "Tags editor": () => "",
};

const MOBILE_ONLY = "Phones and tablets only.";

export interface SettingNode {
  name: string;
  row?: SettingDefinition;
  /** Shown only on phones and tablets. */
  mobileOnly?: boolean;
  /** What the row offers on phones and tablets, when that differs. */
  mobileOptions?: string[];
  children: SettingNode[];
}

function toNode(item: SettingDefinitionItem): SettingNode {
  if ("type" in item && item.type !== undefined) {
    return {
      name: item.type === "page" ? item.name : (item.heading ?? ""),
      children: ((item.items ?? []) as SettingDefinitionItem[]).map(toNode),
    };
  }
  const row = item as SettingDefinition;
  return { name: row.name, row, children: [] };
}

function optionsOf(row?: SettingDefinition): string[] {
  const control = row?.control;
  return control?.type === "dropdown" ? Object.values(control.options) : [];
}

/** Adds what only phones and tablets show to the desktop tree. */
function mergeMobile(
  desktop: SettingNode[],
  mobile: SettingNode[],
): SettingNode[] {
  const merged = [...desktop];
  let position = 0;
  for (const node of mobile) {
    const index = merged.findIndex((other) => other.name === node.name);
    if (index === -1) {
      merged.splice(position, 0, markMobileOnly(node));
      position += 1;
      continue;
    }
    const match = merged[index];
    const options = optionsOf(node.row);
    merged[index] = {
      ...match,
      children: mergeMobile(match.children, node.children),
      mobileOptions:
        options.join() === optionsOf(match.row).join() ? undefined : options,
    };
    position = index + 1;
  }
  return merged;
}

function markMobileOnly(node: SettingNode): SettingNode {
  return {
    ...node,
    mobileOnly: true,
    children: node.children.map(markMobileOnly),
  };
}

function readDefinitions(tab: RssDashboardSettingTab, isMobile: boolean) {
  const before = Platform.isMobile;
  Platform.isMobile = isMobile;
  try {
    return tab.getSettingDefinitions().map(toNode);
  } finally {
    Platform.isMobile = before;
  }
}

/** The settings pages, their groups and their rows, as Settings shows them. */
export function readSettingsTree(
  tab: RssDashboardSettingTab = new RssDashboardSettingTab(
    App.createMock(),
    createPlugin(),
  ),
): SettingNode[] {
  return mergeMobile(readDefinitions(tab, false), readDefinitions(tab, true));
}

/** Whether `Page → Group → Setting` names nested items, with levels left out. */
export function settingsPathExists(
  nodes: SettingNode[],
  path: readonly string[],
): boolean {
  if (path.length === 0) return true;
  const [page, ...rest] = path;
  const start = nodes.find((node) => node.name === page);
  return start !== undefined && hasDescendants(start.children, rest);
}

function hasDescendants(
  nodes: SettingNode[],
  path: readonly string[],
): boolean {
  if (path.length === 0) return true;
  return nodes.some(
    (node) =>
      (node.name === path[0] && hasDescendants(node.children, path.slice(1))) ||
      hasDescendants(node.children, path),
  );
}

/** Every `Settings → RSS Dashboard → …` path in a page, split into names. */
export function findSettingsPaths(page: string): string[][] {
  return [
    ...page
      .replace(/\s+/g, " ")
      .matchAll(/Settings → RSS Dashboard((?: ?→ [^→*\]]+)+)/g),
  ].map((match) =>
    match[1]
      .split("→")
      .slice(1)
      .map((name) => name.trim()),
  );
}

function escapeCell(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/([\\|*_<>])/g, "\\$1")
    .replace(/{{[^}]*}}/g, (variable) => `\`${variable}\``);
}

const textOf = (desc: string | DocumentFragment): string =>
  typeof desc === "string" ? desc : (desc.textContent ?? "");

const BLOCK_ELEMENTS = "div, p, ul, ol, li, br, label";

/** The visible text of a custom row, without its name and controls. */
function readNote(container: HTMLElement): string {
  const copy = container.cloneNode(true) as HTMLElement;
  copy
    .querySelectorAll(".setting-item-name, button, select, input, textarea")
    .forEach((el) => el.remove());
  copy.querySelectorAll(BLOCK_ELEMENTS).forEach((el) => {
    el.before(" ");
    el.after(" ");
  });
  return (copy.textContent ?? "").replace(/\s+/g, " ").trim();
}

function describeRow(node: SettingNode, note: string): string {
  const row = node.row as SettingDefinition;
  let text = WIKI_DESCRIPTIONS[row.name] ?? (textOf(row.desc ?? "") || note);
  if (!text) throw new Error(`No description for the setting "${row.name}"`);
  // Why the row is unavailable just now, not what the setting does.
  text = text.trim().replace(/ [A-Z][^.]* is off\.$/, "");
  const sentences = [text.replace(/([^.!?:])$/, "$1.")];
  const options = optionsOf(row);
  if (options.length > 0) sentences.push(`Options: ${options.join(", ")}.`);
  if (node.mobileOptions) {
    sentences.push(
      `Options on phones and tablets: ${node.mobileOptions.join(", ")}.`,
    );
  }
  if (node.mobileOnly) sentences.unshift(MOBILE_ONLY);
  return sentences.join(" ");
}

function formatValue(value: unknown, control: SettingControl): string {
  if (typeof value === "boolean") return value ? "On" : "Off";
  if (control.type === "dropdown") {
    const options = control.options;
    return options[String(value)] ?? String(value);
  }
  return typeof value === "string" || typeof value === "number"
    ? String(value)
    : "";
}

/** What the controls of a custom row show on a new installation. */
function readRenderedDefault(
  row: SettingDefinition,
  container: HTMLElement,
  plugin: RssDashboardPlugin,
): string {
  const compound = COMPOUND_DEFAULTS[row.name];
  if (compound) return compound(plugin.settings);
  const autoTag = getAutoTagSettings(plugin).find(
    ({ name }) => name === row.name,
  );
  if (autoTag) return autoTag.getSelectedTagNames().join(", ") || "None";

  const choice = container.querySelector(
    ".rss-dashboard-startup-filters-button, .rss-dashboard-tag-shape-option.is-selected",
  );
  if (choice) return (choice.textContent ?? "").replace("✓", "");

  const toggles = [...container.querySelectorAll(".checkbox-container")].map(
    (toggle) => (toggle.classList.contains("is-enabled") ? "On" : "Off"),
  );
  const fields = [
    ...container.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
      "input:not([type=checkbox]):not([type=color]), select",
    ),
  ].map((field) =>
    field instanceof HTMLSelectElement
      ? (field.selectedOptions[0]?.textContent ?? "")
      : field.value || "Empty",
  );
  const values = [...toggles, ...new Set(fields)];
  if (toggles.length > 1 || new Set(fields).size > 1) {
    throw new Error(
      `"${row.name}" has several controls; add it to COMPOUND_DEFAULTS`,
    );
  }
  return values.join(", ");
}

export function renderSettingsReference(): string {
  const plugin = createPlugin();
  const tab = new RssDashboardSettingTab(App.createMock(), plugin);
  const lines: string[] = [];

  const cellsOf = (node: SettingNode): string[] => {
    const row = node.row as SettingDefinition;
    const control = row.control;
    if (control) {
      const value = formatValue(tab.getControlValue(control.key), control);
      return [row.name, describeRow(node, ""), value];
    }
    if (!("render" in row) || !row.render) {
      return [row.name, describeRow(node, ""), ""];
    }
    const container = activeDocument.body.appendChild(createDiv());
    row.render(
      new Setting(container),
      {} as Parameters<SettingDefinitionRender["render"]>[1],
    );
    const cells = [
      row.name,
      describeRow(node, readNote(container)),
      readRenderedDefault(row, container, plugin),
    ];
    container.remove();
    return cells;
  };

  const table = (rows: SettingNode[]) => {
    lines.push("| Setting | What it does | Default |", "| --- | --- | --- |");
    for (const node of rows) {
      lines.push(`| ${cellsOf(node).map(escapeCell).join(" | ")} |`);
    }
    lines.push("");
  };

  for (const page of readSettingsTree(tab)) {
    lines.push(`## ${page.name}`, "");
    const rows = page.children.filter((child) => child.row);
    if (rows.length > 0) table(rows);
    for (const group of page.children.filter((child) => !child.row)) {
      if (group.name) lines.push(`### ${group.name}`, "");
      table(group.children.filter((child) => child.row));
    }
  }
  return lines.join("\n");
}

// ── Commands ──────────────────────────────────────────────────────────────────

export type CommandContext = "always" | "dashboard" | "reader";

/** Command names, grouped by what must be open before Obsidian lists them. */
export function readCommands(): Record<CommandContext, string[]> {
  const plugin = createPlugin();
  const commands: Command[] = [];
  const addCommand = (command: Command) => {
    commands.push(command);
    return command;
  };
  plugin.addCommand = addCommand;
  plugin["versionStatusBar"] = new VersionStatusBarFeature({
    version: "1.0.0",
    enabled: false,
    openDashboard: async () => {},
    saveEnabled: async () => {},
    addCommand,
  });
  plugin["registerCommands"]();

  let openViews: string[] = [];
  plugin.app.workspace.getLeavesOfType = (type: string) =>
    (openViews.includes(type) ? [{ view: {} }] : []) as never;
  const isListed = (command: Command, views: string[]) => {
    openViews = views;
    return !command.checkCallback || command.checkCallback(true) === true;
  };

  const groups: Record<CommandContext, string[]> = {
    always: [],
    dashboard: [],
    reader: [],
  };
  for (const command of commands) {
    const context = isListed(command, [])
      ? "always"
      : isListed(command, [RSS_DASHBOARD_VIEW_TYPE])
        ? "dashboard"
        : "reader";
    groups[context].push(command.name);
  }
  return groups;
}

/** Folds the per-page settings commands into one row that lists the pages. */
export function renderCommandTable(names: string[], current: string): string {
  const pages = names
    .filter((name) => name.startsWith(OPEN_SETTINGS_PREFIX))
    .map((name) => name.slice(OPEN_SETTINGS_PREFIX.length));
  const table = mergeTable(
    current,
    names.filter((name) => !name.startsWith(OPEN_SETTINGS_PREFIX)),
    ["Command", "Action"],
  );
  if (pages.length === 0) return table;
  return `${table}\n| ${OPEN_SETTINGS_PREFIX}(page name) | Open one settings page. There is a command for each of these pages: ${pages.join(", ")}. |`;
}

// ── Template variables ────────────────────────────────────────────────────────

/** Variables by group heading, written as in a template. */
export function readTemplateVariables(): Map<string, string[]> {
  return new Map(
    TEMPLATE_VARIABLE_HELP_GROUPS.map((group) => [
      group.heading,
      group.variables.map(({ name }) =>
        name.startsWith("date:") ? "`{{date:FORMAT}}`" : `\`{{${name}}}\``,
      ),
    ]),
  );
}

// ── Page blocks ───────────────────────────────────────────────────────────────

function parseRow(line: string): string[] {
  const cells = line.trim().replace(/^\||\|$/g, "");
  return (cells.match(/(?:\\.|[^\\|])+/g) ?? []).map((cell) => cell.trim());
}

/**
 * A table whose first column comes from the code. The other columns are written
 * by hand, so they are kept for each known key and marked for a new one.
 */
export function mergeTable(
  current: string,
  keys: string[],
  defaultHeader: string[],
): string {
  const rows = current
    .split("\n")
    .filter((line) => line.startsWith("|"))
    .map(parseRow);
  const header = rows[0] ?? defaultHeader;
  const known = new Map(rows.slice(2).map(([key, ...rest]) => [key, rest]));
  const missing = header.slice(1).map((_, i) => (i === 0 ? MISSING_TEXT : ""));
  return [
    header,
    header.map(() => "---"),
    ...keys.map((key) => [key, ...(known.get(key) ?? missing)]),
  ]
    .map((cells) => `| ${cells.join(" | ")} |`)
    .join("\n");
}

const BLOCK_PATTERN =
  /(<!-- generated: ([^\n]*?) -->\n)([\s\S]*?)(<!-- end generated -->)/g;

/** Names of a page's generated blocks, in order. */
export function listBlocks(page: string): string[] {
  return [...page.matchAll(BLOCK_PATTERN)].map((match) => match[2]);
}

/** Replaces each `<!-- generated: name -->` block of a page. */
export function fillBlocks(
  page: string,
  render: (name: string, current: string) => string,
): string {
  return page.replace(
    BLOCK_PATTERN,
    (_match, open: string, name: string, current: string, close: string) =>
      `${open}\n${render(name, current)}\n\n${close}`,
  );
}
