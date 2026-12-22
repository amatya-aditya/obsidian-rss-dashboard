/** The Proxy URL and proxy check rows of the native General page. */
import { Notice } from "obsidian";
import type { Setting } from "obsidian";
import type {
  ButtonComponent,
  DropdownComponent,
  TextComponent,
} from "obsidian";
import { robustFetchDetailed, setCssProps } from "../../utils/platform-utils";
import { addInputClearButton } from "../../utils/input-clear-button";
import { isValidUrl } from "../../utils/validation";
import { pageRequestHeaders } from "../../utils/request-headers";
import { renderProxyCheckControls } from "../proxy-check-controls";
import { CUSTOM_PROXY_OPTION } from "../../utils/proxy-check";
import { AUTO_PROXY_URL, PREDEFINED_PROXIES } from "../../utils/proxy-utils";
import { refuseWhileBlocked } from "../setting-rows";
import type { GeneralPagePlugin } from "./general-settings-sections";

type GeneralSettingsPlugin = GeneralPagePlugin;

/** The Proxy URL row's controls and the URL state they share. */
export interface ProxyRowState {
  textComponent: TextComponent | null;
  saveButton: ButtonComponent | null;
  dropdownComponent: DropdownComponent | null;
  lastSavedProxyUrl: string;
  pendingProxyUrl: string;
  // The dropdown's current value, which the check's availability follows:
  // its empty option means nothing is selected, even though choosing it
  // leaves the configured proxy in place.
  selectedProxyOption: string;
  // The check controls are built below the dropdown and URL field they read,
  // so the handlers above them only reach them through this callback.
  refreshProxyCheckSelection: () => void;
  /** Redraws the page after a write that changes which rows show. */
  refreshPage: () => void;
}

/**
 * Whether the saved setting names an option the dropdown itself offers:
 * auto, or a built-in proxy. Anything else is a custom URL, which the
 * dropdown shows as the "add new proxy URL" option.
 */
function isDropdownProxyOption(url: string): boolean {
  return (
    url === AUTO_PROXY_URL ||
    PREDEFINED_PROXIES.some((proxy) => proxy.url === url)
  );
}

/** Shows the save button only for the custom URL field. */
function setSaveButtonVisible(state: ProxyRowState, visible: boolean): void {
  if (!state.saveButton) return;
  setCssProps(state.saveButton.buttonEl, { display: visible ? "" : "none" });
}

/**
 * Brings the dropdown and the save button back in line with the saved
 * setting, for the paths that change it without the dropdown: the URL
 * field's commit and Clear. Choosing an option in the dropdown keeps the
 * setting and the control in step on its own.
 */
function syncProxyRowToSetting(
  plugin: GeneralSettingsPlugin,
  state: ProxyRowState,
): void {
  const currentUrl = (plugin.settings.corsProxyUrl || "").trim();
  const isOption = isDropdownProxyOption(currentUrl);
  state.selectedProxyOption = isOption
    ? currentUrl
    : currentUrl
      ? CUSTOM_PROXY_OPTION
      : "";
  state.dropdownComponent?.setValue(state.selectedProxyOption);
  setSaveButtonVisible(state, !isOption && currentUrl !== "");
  state.refreshProxyCheckSelection();
}

async function commitProxyUrl(
  plugin: GeneralSettingsPlugin,
  state: ProxyRowState,
  rawValue: string,
): Promise<void> {
  if (refuseWhileBlocked(plugin, state.refreshPage)) return;
  const value = rawValue.trim();
  if (value === state.lastSavedProxyUrl) return;

  if (value === "") {
    plugin.settings.corsProxyUrl = "";
    state.lastSavedProxyUrl = "";
    state.pendingProxyUrl = "";
    await plugin.saveSettings();
    syncProxyRowToSetting(plugin, state);
    return;
  }

  const validation = isValidUrl(value);
  if (!validation.valid) {
    state.pendingProxyUrl = state.lastSavedProxyUrl;
    state.textComponent?.setValue(state.lastSavedProxyUrl);
    new Notice(validation.error || "Invalid URL");
    state.refreshProxyCheckSelection();
    return;
  }

  plugin.settings.corsProxyUrl = value;
  state.lastSavedProxyUrl = value;
  state.pendingProxyUrl = value;
  await plugin.saveSettings();
  syncProxyRowToSetting(plugin, state);
}

function configureProxyDropdown(
  plugin: GeneralSettingsPlugin,
  state: ProxyRowState,
  dropdown: DropdownComponent,
): void {
  state.dropdownComponent = dropdown;
  dropdown.addOption("", "Select a proxy...");
  dropdown.addOption(AUTO_PROXY_URL, "Auto-cycle (try all proxies on failure)");
  PREDEFINED_PROXIES.forEach((proxy) => {
    dropdown.addOption(proxy.url, proxy.label);
  });
  dropdown.addOption(CUSTOM_PROXY_OPTION, "Add new proxy URL...");

  const currentUrl = (plugin.settings.corsProxyUrl || "").trim();
  if (isDropdownProxyOption(currentUrl)) {
    state.selectedProxyOption = currentUrl;
  } else if (currentUrl) {
    state.selectedProxyOption = CUSTOM_PROXY_OPTION;
  } else {
    state.selectedProxyOption = "";
  }
  dropdown.setValue(state.selectedProxyOption);

  dropdown.onChange((value: string) => {
    if (refuseWhileBlocked(plugin, state.refreshPage)) return;
    state.selectedProxyOption = value;
    setSaveButtonVisible(state, value === CUSTOM_PROXY_OPTION);
    if (value !== CUSTOM_PROXY_OPTION && value !== "") {
      state.textComponent?.setValue(value);
      void (async () => {
        plugin.settings.corsProxyUrl = value;
        state.lastSavedProxyUrl = value;
        state.pendingProxyUrl = value;
        await plugin.saveSettings();
      })();
    }
    state.refreshProxyCheckSelection();
  });
}

function configureProxyText(
  plugin: GeneralSettingsPlugin,
  state: ProxyRowState,
  text: TextComponent,
): void {
  state.textComponent = text;
  text
    .setPlaceholder("https://proxy.com/?url=")
    .setValue(plugin.settings.corsProxyUrl || "")
    .onChange((value) => {
      state.pendingProxyUrl = value;
      state.refreshProxyCheckSelection();
    });

  text.inputEl.addEventListener("blur", () => {
    void commitProxyUrl(plugin, state, state.pendingProxyUrl);
  });
  text.inputEl.addEventListener("keydown", (evt: KeyboardEvent) => {
    if (evt.key !== "Enter") return;
    void commitProxyUrl(plugin, state, text.getValue());
    text.inputEl.blur();
  });

  addInputClearButton(text.inputEl, {
    label: "Clear proxy URL",
    onClear: () => {
      if (refuseWhileBlocked(plugin, state.refreshPage)) return;
      plugin.settings.corsProxyUrl = "";
      state.lastSavedProxyUrl = "";
      state.pendingProxyUrl = "";
      void plugin.saveSettings();
      syncProxyRowToSetting(plugin, state);
    },
  });
  if (text.inputEl.parentElement) {
    setCssProps(text.inputEl.parentElement, {
      flex: "1 1 auto",
      minWidth: "150px",
    });
  }
  setCssProps(text.inputEl, { width: "100%" });
}

function configureProxySaveButton(
  plugin: GeneralSettingsPlugin,
  state: ProxyRowState,
  btn: ButtonComponent,
): void {
  state.saveButton = btn;
  btn
    .setIcon("save")
    .setTooltip("Save proxy URL")
    .onClick(async () => {
      if (refuseWhileBlocked(plugin, state.refreshPage)) return;
      const customUrl = (state.textComponent?.getValue() ?? "").trim();
      const validation = isValidUrl(customUrl);
      if (validation.valid) {
        plugin.settings.corsProxyUrl = customUrl;
        state.lastSavedProxyUrl = customUrl;
        state.pendingProxyUrl = customUrl;
        await plugin.saveSettings();
        new Notice("Proxy URL saved");
        syncProxyRowToSetting(plugin, state);
        state.refreshPage();
      } else {
        new Notice(validation.error || "Invalid URL");
      }
    });

  const currentUrl = (plugin.settings.corsProxyUrl || "").trim();
  setSaveButtonVisible(
    state,
    !isDropdownProxyOption(currentUrl) && currentUrl !== "",
  );
}

/** The state the Proxy URL row and the check row below it share. */
export function createProxyRowState(
  plugin: GeneralSettingsPlugin,
  refreshPage: () => void,
): ProxyRowState {
  const initialUrl = (plugin.settings.corsProxyUrl || "").trim();
  return {
    textComponent: null,
    saveButton: null,
    dropdownComponent: null,
    lastSavedProxyUrl: initialUrl,
    pendingProxyUrl: initialUrl,
    selectedProxyOption: "",
    refreshProxyCheckSelection: () => {},
    refreshPage,
  };
}

/** Mounts the proxy dropdown, URL field and save button on the Proxy URL row. */
export function mountProxyUrlRow(
  setting: Setting,
  plugin: GeneralSettingsPlugin,
  state: ProxyRowState,
  disabled: boolean,
): void {
  setting.settingEl.addClass("rss-proxy-setting-item");
  setting
    .addDropdown((dropdown) => {
      configureProxyDropdown(plugin, state, dropdown);
      dropdown.setDisabled(disabled);
    })
    .addText((text) => {
      configureProxyText(plugin, state, text);
      text.setDisabled(disabled);
    })
    .addButton((btn) => {
      configureProxySaveButton(plugin, state, btn);
      btn.setDisabled(disabled);
    });
}

/** Mounts the proxy check controls in place of a row; returns their disposer. */
export function mountProxyCheckRow(
  setting: Setting,
  plugin: GeneralSettingsPlugin,
  state: ProxyRowState,
): () => void {
  // The controls build their own row, so this one gives up its row styling.
  setting.settingEl.empty();
  setting.settingEl.removeClass("setting-item");
  const proxyCheckControls = renderProxyCheckControls(setting.settingEl, {
    readSelectedProxyOption: () => state.selectedProxyOption,
    readSavedProxyUrl: () => plugin.settings.corsProxyUrl,
    readPendingProxyUrl: () => state.pendingProxyUrl,
    store: plugin.proxyCheckStore,
    fetchText: (url) =>
      robustFetchDetailed(url, { headers: pageRequestHeaders() }),
  });
  state.refreshProxyCheckSelection = proxyCheckControls.refreshSelection;
  return proxyCheckControls.dispose;
}
