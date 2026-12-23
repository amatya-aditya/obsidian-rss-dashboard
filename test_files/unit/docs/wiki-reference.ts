/** Builds the tables of the wiki reference pages from the plugin's own definitions. */
import { App, Setting } from "obsidian";
import type {
  SettingDefinition,
  SettingDefinitionItem,
  SettingDefinitionRender,
} from "obsidian";
import RssDashboardPlugin from "../../../main";
import { RssDashboardSettingTab } from "../../../src/settings/settings-tab";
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

/** Rows whose text depends on the running app, with the text for the wiki. */
const LIVE_DESCRIPTIONS: Record<string, string> = {
  "Clear image cache":
    "Delete the stored preview images. The row shows how much space they use.",
  "RSS Dashboard": "The installed version and build.",
};

interface SettingNode {
  name: string;
  row?: SettingDefinition;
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

/** The settings pages, their groups and their rows, as Settings shows them. */
export function readSettingsTree(
  tab: RssDashboardSettingTab = new RssDashboardSettingTab(
    App.createMock(),
    createPlugin(),
  ),
): SettingNode[] {
  return tab.getSettingDefinitions().map(toNode);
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

function escapeCell(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/([\\|*_<>])/g, "\\$1")
    .replace(/{{[^}]*}}/g, (variable) => `\`${variable}\``);
}

function textOf(desc: string | DocumentFragment): string {
  return typeof desc === "string" ? desc : (desc.textContent ?? "");
}

function describeRow(row: SettingDefinition): string {
  const text = textOf(LIVE_DESCRIPTIONS[row.name] ?? row.desc ?? "")
    .trim()
    // Why the row is unavailable just now, not what the setting does.
    .replace(/ [A-Z][^.]* is off\.$/, "");
  const control = row.control;
  if (control?.type !== "dropdown") return text;
  const options = Object.values(control.options);
  return `${text.replace(/([^.!?])$/, "$1.")} Options: ${options.join(", ")}.`.trim();
}

function formatValue(value: unknown, control?: SettingControl): string {
  if (typeof value === "boolean") return value ? "On" : "Off";
  if (control?.type === "dropdown") {
    const options = control.options;
    return options[String(value)] ?? String(value);
  }
  return typeof value === "string" || typeof value === "number"
    ? String(value)
    : "";
}

/** The value a custom row shows on a new installation, if it has just one. */
function renderedDefault(row: SettingDefinitionRender): string {
  const container = activeDocument.body.appendChild(createDiv());
  row.render(
    new Setting(container),
    {} as Parameters<SettingDefinitionRender["render"]>[1],
  );
  const fields = [
    ...container.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
      "input:not([type=checkbox]):not([type=color]), select",
    ),
  ];
  const values = new Set(
    fields.map((field) =>
      field instanceof HTMLSelectElement
        ? (field.selectedOptions[0]?.textContent ?? "")
        : field.value,
    ),
  );
  container.remove();
  return values.size === 1 ? [...values][0] : "";
}

export function renderSettingsReference(): string {
  const tab = new RssDashboardSettingTab(App.createMock(), createPlugin());
  const lines: string[] = [];

  const table = (rows: SettingDefinition[]) => {
    lines.push("| Setting | What it does | Default |", "| --- | --- | --- |");
    for (const row of rows) {
      const control = row.control;
      const value = control
        ? formatValue(tab.getControlValue(control.key), control)
        : "render" in row && row.render
          ? renderedDefault(row)
          : "";
      lines.push(
        `| ${[row.name, describeRow(row), value].map(escapeCell).join(" | ")} |`,
      );
    }
    lines.push("");
  };

  for (const page of readSettingsTree(tab)) {
    lines.push(`## ${page.name}`, "");
    const rows = page.children.flatMap((child) => child.row ?? []);
    if (rows.length > 0) table(rows);
    for (const group of page.children.filter((child) => !child.row)) {
      if (group.name) lines.push(`### ${group.name}`, "");
      table(group.children.flatMap((child) => child.row ?? []));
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
