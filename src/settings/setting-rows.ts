/** Row factories, value bindings and read-only handling for native settings pages. */
import type { Setting, SettingDefinition } from "obsidian";

export const READ_ONLY_REASON = "Unavailable while vault storage is read-only.";
export const FILES_ARRIVING_REASON =
  "Unavailable while synced files are arriving.";

export interface SettingsWriteState {
  isStorageWriteBlocked: boolean;
  isReadOnlyStorage: boolean;
}

export interface Binding<P> {
  read(plugin: P): unknown;
  write(plugin: P, value: unknown): Promise<void>;
  /** Other rows' disabled state depends on this value. */
  updatesRows?: boolean;
}

export function blockedWriteReason(plugin: SettingsWriteState): string {
  return plugin.isReadOnlyStorage ? READ_ONLY_REASON : FILES_ARRIVING_REASON;
}

/** Writes one bound value unless storage is blocked. True: redraw other rows. */
export async function writeBoundValue<P extends SettingsWriteState>(
  bindings: Record<string, Binding<P>>,
  plugin: P,
  key: string,
  value: unknown,
): Promise<boolean> {
  const binding = bindings[key];
  if (!binding) throw new Error(`Unknown settings path: ${key}`);
  if (plugin.isStorageWriteBlocked) return false;
  await binding.write(plugin, value);
  return binding.updatesRows ?? false;
}

/** A page drawn before storage became blocked snaps back instead of saving. */
export function refuseWhileBlocked(
  plugin: SettingsWriteState,
  refresh: () => void,
): boolean {
  if (!plugin.isStorageWriteBlocked) return false;
  refresh();
  return true;
}

/** Empties a row so it can hold other content without row styling. */
export function asContainer(setting: Setting): HTMLElement {
  setting.settingEl.empty();
  setting.settingEl.removeClass("setting-item");
  return setting.settingEl;
}

export type RowBuilders = ReturnType<typeof createRowBuilders>;

/** Row factories that share the page's read-only state. */
export function createRowBuilders(plugin: SettingsWriteState) {
  const blocked = plugin.isStorageWriteBlocked;
  const blockedReason = blockedWriteReason(plugin);
  const describe = (desc: string, reason?: string): string => {
    const why = blocked ? blockedReason : reason;
    if (!why) return desc;
    return desc ? `${desc.replace(/\.?$/, ".")} ${why}` : why;
  };

  const toggle = (
    name: string,
    desc: string,
    key: string,
    reason?: string,
  ): SettingDefinition => ({
    name,
    desc: describe(desc, reason),
    control: {
      type: "toggle",
      key,
      disabled: blocked || reason !== undefined,
    },
  });
  const dropdown = (
    name: string,
    desc: string,
    key: string,
    options: Record<string, string>,
  ): SettingDefinition => ({
    name,
    desc: describe(desc),
    control: { type: "dropdown", key, options, disabled: blocked },
  });
  const custom = (
    name: string,
    desc: string,
    add: (setting: Setting, disabled: boolean) => void | (() => void),
    reason?: string,
  ): SettingDefinition => ({
    name,
    desc: describe(desc, reason),
    render: (setting) => {
      // Named first: the slider labels its inputs from the row name.
      setting.setName(name).setDesc(describe(desc, reason));
      return add(setting, blocked || reason !== undefined);
    },
  });

  return { toggle, dropdown, custom };
}
