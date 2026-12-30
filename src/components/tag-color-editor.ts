import {
  findTagColorPreset,
  TAG_COLOR_PALETTES,
} from "../utils/tag-color-palettes";
import { colorRgb, sameTagColor } from "../utils/tag-colors";
import { addRandomizeColorButton } from "./tag-color-randomize-button";
import { addTagOpacityRow } from "./tag-opacity-control";

export interface TagColorEditorOptions {
  /** Names the color for screen readers, for example "Background". */
  label: string;
  color: string;
  inputClass?: string;
  /** Runs when the person changes the color or its opacity. */
  onEdit: () => void;
}

export interface TagColorEditor {
  value: () => string;
  /** Shows another color without counting as an edit. */
  setValue: (color: string) => void;
}

/** Swatches to pick from, grouped by palette, with a custom color and opacity. */
export function addTagColorEditor(
  container: HTMLElement,
  options: TagColorEditorOptions,
): TagColorEditor {
  const { label, onEdit } = options;
  let rgb = colorRgb(options.color);
  let paletteName = findTagColorPreset(rgb)?.palette ?? "System";

  const root = container.createDiv({ cls: "rss-dashboard-tag-color-editor" });
  const tabs = root.createDiv({
    cls: "rss-dashboard-tag-color-tabs",
    attr: { role: "group", "aria-label": `${label} palette` },
  });
  const swatches = root.createDiv({
    cls: "rss-dashboard-tag-color-swatches",
    attr: { role: "group", "aria-label": `${label} color` },
  });
  const customRow = root.createDiv({ cls: "rss-dashboard-tag-color-custom" });
  const readout = customRow.createSpan({
    cls: "rss-dashboard-tag-color-readout",
  });
  const customLabel = customRow.createEl("label", { text: "Custom" });
  const input = customLabel.createEl("input", {
    cls: `rss-dashboard-tag-modal-color-picker ${options.inputClass ?? ""}`,
    attr: { type: "color", "aria-label": `${label} custom color` },
  });
  const dice = addRandomizeColorButton({ input, parent: swatches });
  const opacityField = root.createDiv({
    cls: "rss-dashboard-tag-color-opacity",
  });
  opacityField.createSpan({ text: "Opacity" });
  const opacity = addTagOpacityRow(
    opacityField,
    options.color,
    `${label} opacity`,
    onEdit,
  );

  const syncColor = (): void => {
    input.value = rgb;
    const preset = findTagColorPreset(rgb);
    readout.setText(`${preset?.name ?? "Custom"} ${rgb.toUpperCase()}`);
    swatches
      .querySelectorAll<HTMLElement>(".rss-dashboard-tag-color-swatch")
      .forEach((swatch) => {
        swatch.setAttribute(
          "aria-pressed",
          String(sameTagColor(swatch.dataset.color ?? "", rgb)),
        );
      });
  };
  const pick = (color: string): void => {
    rgb = colorRgb(color).toLowerCase();
    opacity.setColor(rgb);
    syncColor();
    onEdit();
  };
  const drawPalette = (): void => {
    tabs.querySelectorAll("button").forEach((tab) => {
      tab.setAttribute("aria-pressed", String(tab.textContent === paletteName));
    });
    swatches
      .querySelectorAll(".rss-dashboard-tag-color-swatch")
      .forEach((swatch) => swatch.remove());
    const palette = TAG_COLOR_PALETTES.find(({ name }) => name === paletteName);
    for (const { name, hex } of palette?.colors ?? []) {
      const swatch = swatches.createEl("button", {
        cls: "rss-dashboard-tag-color-swatch",
        attr: { type: "button", "aria-label": name },
      });
      swatch.dataset.color = hex;
      swatch.setCssProps({ "--tag-color-swatch": hex });
      swatch.addEventListener("click", () => pick(hex));
      dice.before(swatch);
    }
    syncColor();
  };

  for (const { name } of TAG_COLOR_PALETTES) {
    tabs
      .createEl("button", { text: name, attr: { type: "button" } })
      .addEventListener("click", () => {
        paletteName = name;
        drawPalette();
      });
  }
  input.addEventListener("input", () => pick(input.value));
  input.addEventListener("change", () => pick(input.value));
  drawPalette();

  return {
    value: opacity.value,
    setValue: (color) => {
      rgb = colorRgb(color);
      opacity.setValue(color);
      paletteName = findTagColorPreset(rgb)?.palette ?? paletteName;
      drawPalette();
    },
  };
}

/** Two sections of one dialog, shown one at a time by the buttons above them. */
export function addTagColorTabs(
  container: HTMLElement,
  active: "Background" | "Text" = "Background",
): { background: HTMLElement; text: HTMLElement } {
  const tabs = container.createDiv({
    cls: "rss-dashboard-tag-color-tabs",
    attr: { role: "group", "aria-label": "Color to change" },
  });
  const addPart = (name: "Background" | "Text") => ({
    name,
    tab: tabs.createEl("button", { text: name, attr: { type: "button" } }),
    section: container.createDiv({
      cls: `rss-dashboard-tag-modal-section rss-dashboard-tag-modal-section-${name.toLowerCase()}`,
    }),
  });
  const background = addPart("Background");
  const text = addPart("Text");
  const parts = [background, text];
  const show = (shown: string): void => {
    for (const { name, tab, section } of parts) {
      tab.setAttribute("aria-pressed", String(name === shown));
      section.hidden = name !== shown;
    }
  };
  for (const { name, tab } of parts) {
    tab.addEventListener("click", () => show(name));
  }
  show(active);
  return { background: background.section, text: text.section };
}
