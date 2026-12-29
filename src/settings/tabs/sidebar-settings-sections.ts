/** Row mounters and helpers for the Sidebar settings page. */
import { setIcon } from "obsidian";
import type { Setting, TextComponent } from "obsidian";
import { isDomNode } from "../../utils/dom-node";
import {
  SIDEBAR_ICON_IDS,
  SIDEBAR_ICONS,
} from "../../utils/sidebar-icon-registry";
import {
  DEFAULT_SETTINGS,
  type DisplaySettings,
  type SidebarIconConfig,
} from "../../types/types";
import { addSettingsSlider } from "../settings-slider";
import { addInputClearButton } from "../../utils/input-clear-button";
import type { SettingsWriteState } from "../setting-rows";
import type { SidebarSettingsPlugin } from "./sidebar-settings-plugin";

export type SidebarRowPlugin = SidebarSettingsPlugin & SettingsWriteState;

// ── Pure helpers (exported for unit tests) ────────────────────────────────────

/**
 * Reorders `currentOrder` by moving the item identified by `fromId`
 * either before or after the item identified by `toId`.
 *
 * Returns a new array — does NOT mutate the input.
 * Returns the original array unchanged if either ID is missing or equal.
 */
export function moveIconOrder(
  currentOrder: string[],
  fromId: string,
  toId: string,
  insertAfter: boolean,
): string[] {
  const fromIndex = currentOrder.indexOf(fromId);
  const toIndex = currentOrder.indexOf(toId);
  if (fromIndex === -1 || toIndex === -1 || fromId === toId)
    return currentOrder;

  const nextOrder = [...currentOrder];
  nextOrder.splice(fromIndex, 1);

  let insertIndex = toIndex;
  if (fromIndex < toIndex) insertIndex -= 1;
  if (insertAfter) insertIndex += 1;

  nextOrder.splice(insertIndex, 0, fromId);
  return nextOrder;
}

/**
 * Validates and normalises a hex color string.
 * Accepts '#rgb', '#rrggbb', 'rgb', or 'rrggbb' (with or without leading '#').
 * Returns the lowercase, hash-prefixed value, or null if invalid.
 */
export function normalizeHexColor(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  const withHash = trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
  if (!/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(withHash)) {
    return null;
  }

  return withHash.toLowerCase();
}

/** Redraws the open dashboard's sidebar; `reveal` also brings its leaf forward. */
export async function refreshSidebar(
  plugin: SidebarSettingsPlugin,
  reveal = true,
): Promise<void> {
  const view = await plugin.getActiveDashboardView();
  if (!view) return;
  if (reveal) await plugin.app.workspace.revealLeaf(view.leaf);
  view.refreshSidebarOnly();
}

/** A page drawn before storage became blocked snaps back instead of saving. */
function refuseWhileBlocked(
  plugin: SettingsWriteState,
  refresh: () => void,
): boolean {
  if (!plugin.isStorageWriteBlocked) return false;
  refresh();
  return true;
}

// ── Unread badges ─────────────────────────────────────────────────────────────

export interface BadgeRow {
  label: string;
  enabledKey: keyof DisplaySettings;
  colorKey: keyof DisplaySettings;
  styleKey:
    | "allFeedsUnreadBadgeStyle"
    | "folderUnreadBadgeStyle"
    | "feedUnreadBadgeStyle";
  placeholder: string;
  rowsDesc: string;
}

export const BADGE_ROWS: BadgeRow[] = [
  {
    label: "All feeds badge",
    enabledKey: "showAllFeedsUnreadBadges",
    colorKey: "allFeedsUnreadBadgeColor",
    styleKey: "allFeedsUnreadBadgeStyle",
    placeholder: "#8e44ad",
    rowsDesc: "the All feeds row",
  },
  {
    label: "Folders badge",
    enabledKey: "showFolderUnreadBadges",
    colorKey: "folderUnreadBadgeColor",
    styleKey: "folderUnreadBadgeStyle",
    placeholder: "#d85b9f",
    rowsDesc: "folder rows",
  },
  {
    label: "Feeds badge",
    enabledKey: "showFeedUnreadBadges",
    colorKey: "feedUnreadBadgeColor",
    styleKey: "feedUnreadBadgeStyle",
    placeholder: "#8e44ad",
    rowsDesc: "feed rows",
  },
];

export function badgeDescription(row: BadgeRow): string {
  return `Show the unread count badge on ${row.rowsDesc}. Use the switch to turn it on or off, then pick its color or type a hex value. The buttons set the colored background, bold, italic and underline.`;
}

const BADGE_STYLE_BUTTONS = [
  { key: "background", text: "Background", name: "colored background" },
  { key: "bold", text: "B", name: "bold" },
  { key: "italic", text: "I", name: "italic" },
  { key: "underline", text: "U", name: "underline" },
] as const;

/** Adds the on/off buttons for how a badge row's number is drawn. */
function mountBadgeStyleButtons(
  setting: Setting,
  plugin: SidebarRowPlugin,
  { label, styleKey }: BadgeRow,
  refresh: () => void,
): void {
  const group = setting.controlEl.createDiv({
    cls: "rss-dashboard-badge-style-buttons",
  });
  for (const { key, text, name } of BADGE_STYLE_BUTTONS) {
    // Only the background is on until someone turns it off.
    const isOn = (): boolean =>
      plugin.settings.display[styleKey]?.[key] ?? key === "background";
    const button = group.createEl("button", {
      text,
      cls: `rss-dashboard-badge-style-${key}`,
      attr: {
        type: "button",
        "aria-label": `${label} ${name}`,
        "aria-pressed": String(isOn()),
      },
    });
    button.addEventListener("click", () => {
      if (refuseWhileBlocked(plugin, refresh)) return;
      plugin.settings.display[styleKey] = {
        ...plugin.settings.display[styleKey],
        [key]: !isOn(),
      };
      button.setAttribute("aria-pressed", String(isOn()));
      void plugin.saveSettings().then(() => refreshSidebar(plugin));
    });
  }
}

/** Adds a badge row's toggle, color picker and hex box to its named row. */
export function mountBadgeSetting(
  setting: Setting,
  plugin: SidebarRowPlugin,
  row: BadgeRow,
  refresh: () => void,
  disabled: boolean,
): void {
  const { label, enabledKey, colorKey, placeholder } = row;
  let isSyncingBadgeColor = false;
  let badgeColorPicker: { setValue: (value: string) => void } | null = null;
  let badgeColorInput: TextComponent | null = null;

  const applyBadgeColor = async (value: string): Promise<void> => {
    (plugin.settings.display[colorKey] as string) = value;
    await plugin.saveSettings();
    await refreshSidebar(plugin);
  };

  setting
    .setClass("rss-dashboard-settings-two-row")
    .setClass("rss-dashboard-sidebar-badge-setting")
    .addToggle((toggle) => {
      toggle.toggleEl.setAttribute("aria-label", `Show ${label}`);
      toggle
        .setValue((plugin.settings.display[enabledKey] as boolean) ?? true)
        .onChange(async (value) => {
          if (refuseWhileBlocked(plugin, refresh)) return;
          (plugin.settings.display[enabledKey] as boolean) = value;
          await plugin.saveSettings();
          await refreshSidebar(plugin);
        });
    })
    .addColorPicker((colorPicker) => {
      badgeColorPicker = colorPicker;
      colorPicker
        .setValue(plugin.settings.display[colorKey] as string)
        .onChange(async (value) => {
          if (isSyncingBadgeColor) return;
          if (refuseWhileBlocked(plugin, refresh)) return;
          isSyncingBadgeColor = true;
          badgeColorInput?.setValue(value);
          isSyncingBadgeColor = false;
          await applyBadgeColor(value);
        });
    })
    .addText((text) => {
      badgeColorInput = text;
      text
        .setPlaceholder(placeholder)
        .setValue(plugin.settings.display[colorKey] as string)
        .onChange(async (value) => {
          if (isSyncingBadgeColor) return;
          const normalized = normalizeHexColor(value);
          if (!normalized) return;
          if (refuseWhileBlocked(plugin, refresh)) return;
          isSyncingBadgeColor = true;
          badgeColorPicker?.setValue(normalized);
          isSyncingBadgeColor = false;
          await applyBadgeColor(normalized);
        });
      text.inputEl.addClass("rss-dashboard-color-hex-input");
      addInputClearButton(text.inputEl, { label: "Clear color" });
      text.inputEl.setAttribute("aria-label", `${label} hex color`);
    });
  const badgeControls = setting.controlEl;
  const toggle = badgeControls.querySelector(".checkbox-container");
  if (toggle) badgeControls.before(toggle);
  const colorControls = badgeControls.createDiv({
    cls: "rss-dashboard-badge-colors",
  });
  for (const child of Array.from(badgeControls.children)) {
    if (child !== colorControls) colorControls.append(child);
  }

  mountBadgeStyleButtons(setting, plugin, row, refresh);

  // The color picker component exposes no element, so name its input here.
  setting.controlEl
    .querySelector('input[type="color"]')
    ?.setAttribute("aria-label", `${label} color`);
  // After the components exist: Setting.setDisabled only reaches those.
  if (disabled) {
    setting.setDisabled(true);
    setting.controlEl
      .querySelectorAll<HTMLButtonElement>(
        ".rss-dashboard-badge-style-buttons button",
      )
      .forEach((button) => (button.disabled = true));
  }
}

// ── Icon visibility & order ───────────────────────────────────────────────────

/** State the icon rows share while one page is drawn. */
export interface IconRowsContext {
  plugin: SidebarRowPlugin;
  refresh: () => void;
  draggedIconId: string | null;
}

export function iconDescription(icon: SidebarIconConfig): string {
  return `Show the ${icon.label} icon in the sidebar header`;
}

/** Whether the toolbar is hidden, which disables the icon rows. */
export function isToolbarHidden(plugin: SidebarSettingsPlugin): boolean {
  return plugin.settings.display.hideToolbarEntirely ?? false;
}

/** The icon ids in their stored order. */
export function currentIconOrder(plugin: SidebarSettingsPlugin): string[] {
  return plugin.settings.display.iconOrder?.length
    ? plugin.settings.display.iconOrder
    : [...SIDEBAR_ICON_IDS];
}

function clearIconRowDragState(
  context: IconRowsContext,
  rowsEl: ParentNode | null,
): void {
  context.draggedIconId = null;
  rowsEl
    ?.querySelectorAll(
      ".rss-dashboard-icon-row-dragging, .rss-dashboard-icon-drop-before, .rss-dashboard-icon-drop-after",
    )
    .forEach((el) => {
      el.classList.remove(
        "rss-dashboard-icon-row-dragging",
        "rss-dashboard-icon-drop-before",
        "rss-dashboard-icon-drop-after",
      );
    });
}

/** Stores a new order, redraws the page, then saves and redraws the sidebar. */
function applyIconOrder(context: IconRowsContext, newOrder: string[]): void {
  const { plugin } = context;
  if (refuseWhileBlocked(plugin, context.refresh)) return;
  plugin.settings.display.iconOrder = newOrder;
  context.refresh();
  void (async () => {
    await plugin.saveSettings();
    await refreshSidebar(plugin, false);
  })();
}

/** Adds an icon's toggle, order arrows and drag handle to its named row. */
export function mountIconRow(
  setting: Setting,
  context: IconRowsContext,
  icon: SidebarIconConfig,
  position: { index: number; count: number },
  disabled: boolean,
): void {
  const { plugin } = context;
  const { index, count } = position;
  const hideKey = icon.settingKey;
  const id = icon.id;

  setting.addToggle((toggle) =>
    toggle
      .setValue(!(plugin.settings.display[hideKey] as boolean))
      .onChange((value) => {
        void (async () => {
          if (refuseWhileBlocked(plugin, context.refresh)) return;
          (plugin.settings.display[hideKey] as boolean) = !value;
          await plugin.saveSettings();
          await refreshSidebar(plugin);
        })();
      }),
  );

  setting.settingEl.addClass("rss-dashboard-icon-visibility-row");
  setting.settingEl.setAttribute("data-icon-id", id);

  const iconPreview = setting.settingEl.win.createSpan();
  iconPreview.addClass("rss-settings-icon-preview");
  setIcon(iconPreview, icon.lucideIcon);
  setting.nameEl.prepend(iconPreview);

  const dragHandle = setting.settingEl.win.createEl("button");
  dragHandle.type = "button";
  dragHandle.addClass("rss-dashboard-icon-drag-handle");
  dragHandle.setAttribute("draggable", "true");
  dragHandle.setAttribute("aria-label", `Drag to reorder ${icon.label}`);
  setIcon(dragHandle, "grip-vertical");
  setting.nameEl.prepend(dragHandle);

  const upBtn = createMoveButton(setting.settingEl, context, icon, id, "up");
  const downBtn = createMoveButton(
    setting.settingEl,
    context,
    icon,
    id,
    "down",
  );
  setting.controlEl.prepend(downBtn);
  setting.controlEl.prepend(upBtn);

  dragHandle.disabled = disabled;
  dragHandle.setAttribute("draggable", disabled ? "false" : "true");
  upBtn.disabled = disabled || index === 0;
  downBtn.disabled = disabled || index === count - 1;

  attachIconRowDragHandlers(context, setting, dragHandle, id);
  // After the toggle exists: Setting.setDisabled only reaches existing components.
  if (disabled) setting.setDisabled(true);
}

function createMoveButton(
  host: HTMLElement,
  context: IconRowsContext,
  icon: SidebarIconConfig,
  id: string,
  direction: "up" | "down",
): HTMLButtonElement {
  const { plugin } = context;
  const button = host.win.createEl("button");
  button.addClass("rss-dashboard-icon-order-btn");
  button.setAttribute("aria-label", `Move ${icon.label} ${direction}`);
  button.textContent = direction === "up" ? "↑" : "↓";
  button.addEventListener("click", () => {
    if (isToolbarHidden(context.plugin)) return;
    const currentOrder = currentIconOrder(plugin);
    const idx = currentOrder.indexOf(id);
    const swapIdx = direction === "up" ? idx - 1 : idx + 1;
    if (idx < 0 || swapIdx < 0 || swapIdx >= currentOrder.length) return;
    const newOrder = [...currentOrder];
    const currentId = newOrder[idx];
    const otherId = newOrder[swapIdx];
    if (currentId === undefined || otherId === undefined) return;
    newOrder[idx] = otherId;
    newOrder[swapIdx] = currentId;
    applyIconOrder(context, newOrder);
  });
  return button;
}

function attachIconRowDragHandlers(
  context: IconRowsContext,
  iconSetting: Setting,
  dragHandle: HTMLButtonElement,
  id: string,
): void {
  const { plugin } = context;
  const rowEl = iconSetting.settingEl;
  const rowsEl = (): ParentNode | null => rowEl.parentElement;

  dragHandle.addEventListener("dragstart", (e: DragEvent) => {
    if (isToolbarHidden(context.plugin)) {
      e.preventDefault();
      return;
    }
    clearIconRowDragState(context, rowsEl());
    context.draggedIconId = id;
    rowEl.classList.add("rss-dashboard-icon-row-dragging");
    if (e.dataTransfer) {
      e.dataTransfer.setData("rss-dashboard-icon-id", id);
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setDragImage(rowEl, 0, 0);
    }
  });

  rowEl.addEventListener("dragover", (e: DragEvent) => {
    if (
      isToolbarHidden(context.plugin) ||
      !context.draggedIconId ||
      context.draggedIconId === id
    )
      return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "move";

    rowsEl()
      ?.querySelectorAll(
        ".rss-dashboard-icon-drop-before, .rss-dashboard-icon-drop-after",
      )
      .forEach((el) => {
        el.classList.remove(
          "rss-dashboard-icon-drop-before",
          "rss-dashboard-icon-drop-after",
        );
      });

    const rect = rowEl.getBoundingClientRect();
    const insertAfter = e.clientY > rect.top + rect.height / 2;
    rowEl.classList.toggle("rss-dashboard-icon-drop-after", insertAfter);
    rowEl.classList.toggle("rss-dashboard-icon-drop-before", !insertAfter);
  });

  rowEl.addEventListener("dragleave", (e: DragEvent) => {
    const relatedTarget = e.relatedTarget;
    const related =
      isDomNode(relatedTarget) && relatedTarget.instanceOf(HTMLElement)
        ? relatedTarget
        : null;
    if (related && rowEl.contains(related)) return;
    rowEl.classList.remove(
      "rss-dashboard-icon-drop-before",
      "rss-dashboard-icon-drop-after",
    );
  });

  rowEl.addEventListener("drop", (e: DragEvent) => {
    e.preventDefault();
    if (isToolbarHidden(context.plugin)) {
      clearIconRowDragState(context, rowsEl());
      return;
    }
    const fromId =
      context.draggedIconId ?? e.dataTransfer?.getData("rss-dashboard-icon-id");
    clearIconRowDragState(context, rowsEl());
    if (!fromId || fromId === id) return;

    const rect = rowEl.getBoundingClientRect();
    const insertAfter = e.clientY > rect.top + rect.height / 2;
    applyIconOrder(
      context,
      moveIconOrder(currentIconOrder(plugin), fromId, id, insertAfter),
    );
  });

  dragHandle.addEventListener("dragend", () => {
    clearIconRowDragState(context, rowsEl());
  });
}

/** Adds the reset button to its named row. */
export function mountResetIconsButton(
  setting: Setting,
  plugin: SidebarRowPlugin,
  refresh: () => void,
  disabled: boolean,
): void {
  setting.addButton((btn) =>
    btn
      .setButtonText("Reset")
      .setDisabled(disabled)
      .onClick(() => {
        void (async () => {
          if (refuseWhileBlocked(plugin, refresh)) return;
          plugin.settings.display.iconOrder = [...SIDEBAR_ICON_IDS];
          plugin.settings.display.hideToolbarEntirely = false;
          SIDEBAR_ICONS.forEach((icon) => {
            (plugin.settings.display[icon.settingKey] as boolean) =
              DEFAULT_SETTINGS.display[icon.settingKey] as boolean;
          });

          await plugin.saveSettings();
          refresh();
          await refreshSidebar(plugin, false);
        })();
      }),
  );
}

// ── Padding and row spacing ───────────────────────────────────────────────────

export type SpacingKey =
  | "sidebarRowSpacing"
  | "sidebarRowIndentation"
  | "sidebarItemPaddingLeft"
  | "sidebarItemPaddingRight";

/** Adds a pixel slider to its named row. */
export function mountSpacingSetting(
  setting: Setting,
  plugin: SidebarRowPlugin,
  refresh: () => void,
  options: { key: SpacingKey; min: number; max: number; defaultValue: number },
  disabled: boolean,
): void {
  const { key, min, max, defaultValue } = options;
  addSettingsSlider(setting, {
    value: plugin.settings.display[key] ?? defaultValue,
    defaultValue,
    min,
    max,
    disabled,
    exactInput: "clamp",
    format: (value) => `${value}px`,
    apply: async (value) => {
      if (refuseWhileBlocked(plugin, refresh)) return;
      plugin.settings.display[key] = value;
      await plugin.saveSettings();
      await refreshSidebar(plugin, false);
    },
  });
}
