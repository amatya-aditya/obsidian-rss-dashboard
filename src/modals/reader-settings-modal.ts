import { Setting } from "obsidian";
import type { SettingDefinition, SettingDefinitionRender } from "obsidian";
import {
  createReaderGroup,
  readDisplaySettingValue,
  writeDisplaySettingValue,
  type DisplaySettingsPagePlugin,
} from "../settings/display-search-definitions";
import { AccessibleModal } from "../utils/accessible-modal";

/** The native Display page's Reader rows, reachable without opening Settings. */
export class ReaderSettingsModal extends AccessibleModal {
  constructor(private readonly plugin: DisplaySettingsPagePlugin) {
    super(plugin.app);
  }

  onOpen(): void {
    this.setTitle("Reader settings");
    this.render();
  }

  onClose(): void {
    this.contentEl.empty();
  }

  private render(): void {
    const focused = this.focusedRowIndex();
    this.contentEl.empty();
    const group = createReaderGroup(this.plugin, () => this.render());
    for (const item of group.items ?? []) {
      this.addRow(item as SettingDefinition);
    }
    if (focused !== -1) this.focusRow(focused);
  }

  private focusedRowIndex(): number {
    const active = this.contentEl.ownerDocument.activeElement;
    return Array.from(this.contentEl.children).findIndex((row) =>
      row.contains(active),
    );
  }

  /** A redraw replaces the focused control; keep focus inside the modal. */
  private focusRow(index: number): void {
    const row = this.contentEl.children[index];
    const control = row?.classList.contains("is-disabled")
      ? null
      : row?.querySelector<HTMLElement>(
          "select, button, input, .checkbox-container",
        );
    if (control && !control.matches(":disabled")) {
      control.focus();
    } else {
      this.containerEl.focus({ preventScroll: true });
    }
  }

  private addRow(item: SettingDefinition): void {
    const setting = new Setting(this.contentEl).setName(item.name);
    if (typeof item.desc === "string") setting.setDesc(item.desc);
    if ("render" in item && item.render) {
      const { render } = item;
      render(setting, {} as Parameters<SettingDefinitionRender["render"]>[1]);
      return;
    }
    if (!("control" in item) || !item.control) return;

    const control = item.control;
    const disabled = control.disabled === true;
    const change = async (value: unknown): Promise<void> => {
      await writeDisplaySettingValue(this.plugin, control.key, value);
      // Storage became blocked while the modal was open: show what is stored.
      if (this.plugin.isStorageWriteBlocked) this.render();
    };
    const value = readDisplaySettingValue(this.plugin, control.key);
    if (control.type === "toggle") {
      setting.addToggle((toggle) =>
        toggle
          .setValue(value as boolean)
          .setDisabled(disabled)
          .onChange(change),
      );
    } else if (control.type === "dropdown") {
      setting.addDropdown((dropdown) => {
        for (const [option, label] of Object.entries(control.options)) {
          dropdown.addOption(option, label);
        }
        dropdown
          .setValue(value as string)
          .setDisabled(disabled)
          .onChange(change);
      });
    }
    // Obsidian greys out the whole row along with its control.
    if (disabled) setting.setDisabled(true);
  }
}
