import type { App } from "obsidian";
import { closeOnAndroidBack } from "./android-back-guard";
import type { ReaderFormatSettings } from "../types/types";
import { createIconButton } from "./icon-button";
import { isNarrowViewport } from "./platform-utils";
import { READER_TEXT_WIDTHS } from "./reader-text-width";

export type ReaderFormatPortalOptions = {
  app?: App;
  anchor: HTMLElement;
  format: ReaderFormatSettings;
  defaults: ReaderFormatSettings;
  applyFormat: () => void;
  scheduleSave: () => void;
  flushSave: () => Promise<void> | void;
  openReaderDisplaySettings: () => void;
  onClosed?: () => void;
};

type ReaderFormatPortalClose = (flushSave: boolean) => void;
type IconButtonOptions = { cls: string; label: string; icon: string };
type StepperSettingKey = "fontScalePct" | "lineHeightPct" | "paragraphWidth";
type ChoiceSettingKey =
  "fontFamily" | "textAlign" | "paragraphSpacing" | "colors";
type ChoiceRowOptions<K extends ChoiceSettingKey> = {
  controlsContainer: HTMLElement;
  format: ReaderFormatSettings;
  settingKey: K;
  label: string;
  choices: Array<{ value: ReaderFormatSettings[K]; label: string }>;
  onFormatMutated: () => void;
};
type StepperRowOptions = {
  controlsContainer: HTMLElement;
  format: ReaderFormatSettings;
  settingKey: StepperSettingKey;
  label: string;
  values: number[];
  onFormatMutated: () => void;
};
type DesktopDropdownOptions = {
  anchor: HTMLElement;
  portalDropdown: HTMLElement;
  targetDocument: Document;
  targetBody: HTMLElement;
  targetWindow: Window;
  close: ReaderFormatPortalClose;
  isClosed: () => boolean;
  setOutsideHandler: (handler: ((event: MouseEvent) => void) | null) => void;
};

type ReaderFormatPortalControlOptions = Pick<
  ReaderFormatPortalOptions,
  | "anchor"
  | "format"
  | "defaults"
  | "applyFormat"
  | "scheduleSave"
  | "openReaderDisplaySettings"
> & {
  controlsContainer: HTMLElement;
  isMobile: boolean;
  close: ReaderFormatPortalClose;
};

function runButtonAction(event: MouseEvent, action: () => void): void {
  event.preventDefault();
  event.stopPropagation();
  action();
}

function createFormatIconButton(
  parent: HTMLElement,
  options: IconButtonOptions,
  action: () => void,
): HTMLButtonElement {
  return createIconButton({
    parent,
    cls: `clickable-icon rss-reader-format-icon-button ${options.cls}`,
    label: options.label,
    icon: options.icon,
    onClick: (event) => {
      runButtonAction(event, action);
    },
  });
}

function createStepperRow(options: StepperRowOptions): { sync: () => void } {
  const {
    controlsContainer,
    format,
    settingKey,
    label,
    values,
    onFormatMutated,
  } = options;
  const row = controlsContainer.createDiv({
    cls: "rss-reader-format-row",
    attr: { "data-setting": settingKey },
  });
  row.createDiv({
    cls: "rss-reader-format-label",
    text: label,
  });

  const controls = row.createDiv({
    cls: "rss-reader-format-stepper",
  });

  const valueEl = controls.createDiv({
    cls: "rss-reader-format-value",
  });

  const updateValue = () => {
    valueEl.setText(`${format[settingKey]}%`);
  };

  const stepValue = (direction: -1 | 1) => {
    // The stored value can lie between two presets.
    const current = format[settingKey];
    const nextValue =
      direction === 1
        ? values.find((value) => value > current)
        : values.filter((value) => value < current).pop();
    if (nextValue === undefined) return;
    format[settingKey] = nextValue;
    updateValue();
    onFormatMutated();
  };

  createFormatIconButton(
    controls,
    {
      cls: "rss-reader-format-stepper-button rss-reader-format-stepper-decrease",
      label: `Decrease ${label.toLowerCase()}`,
      icon: "minus",
    },
    () => stepValue(-1),
  );

  controls.appendChild(valueEl);

  createFormatIconButton(
    controls,
    {
      cls: "rss-reader-format-stepper-button rss-reader-format-stepper-increase",
      label: `Increase ${label.toLowerCase()}`,
      icon: "plus",
    },
    () => stepValue(1),
  );

  updateValue();
  return { sync: updateValue };
}

function createChoiceRow<K extends ChoiceSettingKey>(
  options: ChoiceRowOptions<K>,
): { sync: () => void } {
  const { controlsContainer, format, settingKey, label, choices } = options;
  const row = controlsContainer.createDiv({
    cls: "rss-reader-format-row",
    attr: { "data-setting": settingKey },
  });
  row.createDiv({ cls: "rss-reader-format-label", text: label });
  const group = row.createDiv({
    cls: "rss-reader-format-choices",
    attr: { role: "group", "aria-label": label },
  });

  const buttons = choices.map((choice) => {
    const button = group.createEl("button", {
      cls: `rss-reader-format-choice rss-reader-format-choice--${settingKey}-${choice.value}`,
      text: choice.label,
      attr: { type: "button", "data-value": choice.value },
    });
    button.addEventListener("click", (event) => {
      runButtonAction(event, () => {
        if (format[settingKey] === choice.value) return;
        format[settingKey] = choice.value;
        sync();
        options.onFormatMutated();
      });
    });
    return { button, value: choice.value };
  });

  const sync = () => {
    buttons.forEach(({ button, value }) => {
      const active = format[settingKey] === value;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    });
  };
  sync();
  return { sync };
}

function createFormatHeader(
  controlsContainer: HTMLElement,
  actions: { reset: () => void; openSettings: () => void; close: () => void },
): void {
  const header = controlsContainer.createDiv({
    cls: "rss-reader-format-header",
  });
  header.createDiv({ cls: "rss-reader-format-title", text: "Text" });
  createFormatIconButton(
    header,
    {
      cls: "rss-reader-format-reset-button",
      label: "Reset reader format",
      icon: "rotate-ccw",
    },
    actions.reset,
  );
  createFormatIconButton(
    header,
    {
      cls: "rss-reader-format-settings-button",
      label: "Open reader display settings",
      icon: "settings-2",
    },
    actions.openSettings,
  );
  createFormatIconButton(
    header,
    {
      cls: "rss-reader-format-close-button",
      label: "Close text settings",
      icon: "x",
    },
    actions.close,
  );
}

function createReaderFormatControls(
  options: ReaderFormatPortalControlOptions,
): void {
  const { anchor, controlsContainer, format, defaults, close } = options;
  const onFormatMutated = () => {
    options.applyFormat();
    options.scheduleSave();
  };
  const shared = { controlsContainer, format, onFormatMutated };

  createFormatHeader(controlsContainer, {
    reset: () => {
      Object.assign(format, defaults);
      rows.forEach((row) => row.sync());
      onFormatMutated();
    },
    openSettings: () => {
      // Close first: the modal returns focus to whatever holds it on opening,
      // and this button is about to be removed.
      close(true);
      options.openReaderDisplaySettings();
    },
    close: () => {
      close(true);
      anchor.focus();
    },
  });

  const rows = [
    createChoiceRow({
      ...shared,
      settingKey: "colors",
      label: "Colors",
      choices: [
        { value: "default", label: "Theme" },
        { value: "light", label: "Light" },
        { value: "sepia", label: "Sepia" },
        { value: "dark", label: "Dark" },
      ],
    }),
    createChoiceRow({
      ...shared,
      settingKey: "fontFamily",
      label: "Font",
      choices: [
        { value: "default", label: "Theme" },
        { value: "serif", label: "Serif" },
        { value: "sans", label: "Sans" },
        { value: "mono", label: "Mono" },
      ],
    }),
    createStepperRow({
      ...shared,
      settingKey: "fontScalePct",
      label: "Font size",
      values: [80, 90, 100, 110, 120, 130, 150, 175, 200],
    }),
    createStepperRow({
      ...shared,
      settingKey: "lineHeightPct",
      label: "Line height",
      values: [100, 110, 120, 130, 140, 150, 160, 180, 200],
    }),
    createChoiceRow({
      ...shared,
      settingKey: "textAlign",
      label: "Alignment",
      choices: [
        { value: "justify", label: "Justify" },
        { value: "left", label: "Left" },
      ],
    }),
    createChoiceRow({
      ...shared,
      settingKey: "paragraphSpacing",
      label: "Paragraphs",
      choices: [
        { value: "default", label: "Theme" },
        { value: "tight", label: "Tight" },
        { value: "normal", label: "Normal" },
        { value: "loose", label: "Loose" },
      ],
    }),
  ];
  // A phone always uses the full width, see readerMaxWidth().
  if (!options.isMobile) {
    rows.push(
      createStepperRow({
        ...shared,
        settingKey: "paragraphWidth",
        label: "Text width",
        values: READER_TEXT_WIDTHS,
      }),
    );
  }
}

/** Keeps the sheet above Obsidian's floating bottom buttons on phones. */
function keepAboveNavbar(sheet: HTMLElement, viewportHeight: number): void {
  const navbar = sheet.ownerDocument
    .querySelector<HTMLElement>(".mobile-navbar")
    ?.getBoundingClientRect();
  if (!navbar || navbar.height <= 0) return;
  const offset = Math.round(viewportHeight - navbar.top);
  sheet.style.setProperty("bottom", `${Math.max(0, offset) + 8}px`);
}

function configureMobileViewport(
  portalDropdown: HTMLElement,
  targetWindow: Window,
): () => void {
  const syncMobileViewportHeight = () => {
    const visualViewport = targetWindow.visualViewport;
    const viewportHeight = visualViewport?.height ?? targetWindow.innerHeight;
    keepAboveNavbar(portalDropdown, targetWindow.innerHeight);
    const computed = targetWindow.getComputedStyle(portalDropdown);
    const bottomOffset = Number.parseFloat(computed.bottom || "0") || 0;
    const maxHeight = Math.min(
      Math.floor(viewportHeight * 0.8),
      Math.max(220, Math.floor(viewportHeight - bottomOffset - 8)),
    );
    portalDropdown.style.setProperty(
      "max-height",
      `${maxHeight}px`,
      "important",
    );
  };

  syncMobileViewportHeight();
  const visualViewport = targetWindow.visualViewport;
  if (visualViewport) {
    visualViewport.addEventListener("resize", syncMobileViewportHeight);
    visualViewport.addEventListener("scroll", syncMobileViewportHeight);
    return () => {
      visualViewport.removeEventListener("resize", syncMobileViewportHeight);
      visualViewport.removeEventListener("scroll", syncMobileViewportHeight);
    };
  }

  targetWindow.addEventListener("resize", syncMobileViewportHeight);
  return () => {
    targetWindow.removeEventListener("resize", syncMobileViewportHeight);
  };
}

function positionDesktopDropdown(options: DesktopDropdownOptions): void {
  const {
    anchor,
    portalDropdown,
    targetDocument,
    targetBody,
    targetWindow,
    close,
    isClosed,
    setOutsideHandler,
  } = options;
  const rect = anchor.getBoundingClientRect();
  const dropdownRect = portalDropdown.getBoundingClientRect();
  const appContainer = anchor.closest(".workspace-leaf-content") || targetBody;
  const appContainerRect = (
    appContainer as HTMLElement
  ).getBoundingClientRect();

  let left = rect.right;
  let top = rect.top;
  if (left + dropdownRect.width > appContainerRect.right) {
    left = rect.left - dropdownRect.width;
  }
  if (left < appContainerRect.left) {
    left = appContainerRect.left;
  }
  if (top + dropdownRect.height > targetWindow.innerHeight) {
    top = targetWindow.innerHeight - dropdownRect.height - 5;
  }

  portalDropdown.style.left = `${left}px`;
  portalDropdown.style.top = `${top}px`;
  targetWindow.setTimeout(() => {
    if (isClosed()) return;

    const outsideHandler = (event: MouseEvent) => {
      if (isClosed()) return;
      if (
        !portalDropdown.contains(event.target as Node) &&
        !anchor.contains(event.target as Node)
      ) {
        close(true);
      }
    };
    setOutsideHandler(outsideHandler);
    targetDocument.addEventListener("mousedown", outsideHandler);
  }, 0);
}

export function createReaderFormatPortal(options: ReaderFormatPortalOptions): {
  close: (flushSave: boolean) => void;
} {
  const {
    anchor,
    format,
    defaults,
    applyFormat,
    scheduleSave,
    flushSave,
    openReaderDisplaySettings,
    onClosed,
    app,
  } = options;
  const targetDocument = anchor.ownerDocument;
  const targetBody = targetDocument.body;
  const targetWindow = targetDocument.defaultView || activeWindow;
  const isMobile = isNarrowViewport(targetWindow);

  targetDocument
    .querySelectorAll(
      ".rss-reader-format-dropdown-portal, .rss-reader-format-sheet-backdrop",
    )
    .forEach((element) => {
      (element as HTMLElement).parentNode?.removeChild(element);
    });

  let backdrop: HTMLElement | null = null;
  if (isMobile) {
    backdrop = targetBody.createDiv({
      cls: "rss-reader-format-sheet-backdrop",
    });
  }
  const portalDropdown = targetBody.createDiv({
    cls: "rss-dashboard-tags-dropdown-content-portal rss-reader-format-dropdown-portal",
  });
  if (isMobile) {
    portalDropdown.addClass("rss-reader-format-mobile-sheet");
  }
  const controlsContainer = portalDropdown.createDiv({
    cls: "rss-reader-format-controls",
  });

  let closed = false;
  let outsideHandler: ((event: MouseEvent) => void) | null = null;
  let viewportCleanup: (() => void) | null = null;
  let releaseBack: (() => void) | null = null;
  const close = (shouldFlushSave: boolean) => {
    if (closed) return;
    closed = true;
    backdrop?.remove();
    portalDropdown.remove();
    if (outsideHandler) {
      targetDocument.removeEventListener("mousedown", outsideHandler);
      outsideHandler = null;
    }
    if (viewportCleanup) {
      viewportCleanup();
      viewportCleanup = null;
    }
    releaseBack?.();
    releaseBack = null;
    if (shouldFlushSave) {
      const result = flushSave();
      if (result instanceof Promise) {
        void result;
      }
    }
    onClosed?.();
  };

  createReaderFormatControls({
    anchor,
    controlsContainer,
    format,
    defaults,
    applyFormat,
    scheduleSave,
    openReaderDisplaySettings,
    isMobile,
    close,
  });
  if (isMobile) {
    viewportCleanup = configureMobileViewport(portalDropdown, targetWindow);
    backdrop?.addEventListener("click", () => close(true));
    if (app) releaseBack = closeOnAndroidBack(app, () => close(true));
    return { close };
  }

  positionDesktopDropdown({
    anchor,
    portalDropdown,
    targetDocument,
    targetBody,
    targetWindow,
    close,
    isClosed: () => closed,
    setOutsideHandler: (handler) => {
      outsideHandler = handler;
    },
  });
  return { close };
}
