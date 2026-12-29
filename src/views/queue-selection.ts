/** What is selected in the queue, and the bar above the list (#2324). */
export class QueueSelection {
  isOn = false;
  private readonly keys = new Set<string>();
  /** Where a range that Shift selects begins. */
  private anchor: string | null = null;
  private barEl: HTMLElement | null = null;
  private countEl!: HTMLElement;
  private allButton!: HTMLButtonElement;
  private removeButton!: HTMLButtonElement;

  constructor(
    private readonly host: {
      /** The keys of the rows on the page, in order. */
      shownKeys: () => string[];
      onChange: () => void;
      remove: (keys: ReadonlySet<string>) => void;
      cancel: () => void;
    },
  ) {}

  turn(isOn: boolean): void {
    this.isOn = isOn;
    this.keys.clear();
    this.anchor = null;
  }

  has(key: string): boolean {
    return this.keys.has(key);
  }

  toggle(key: string, extendsRange: boolean): void {
    const shown = this.host.shownKeys();
    const from = this.anchor === null ? -1 : shown.indexOf(this.anchor);
    const to = shown.indexOf(key);
    if (extendsRange && from >= 0 && to >= 0) {
      const range = shown.slice(Math.min(from, to), Math.max(from, to) + 1);
      for (const one of range) this.keys.add(one);
    } else if (!this.keys.delete(key)) this.keys.add(key);
    this.anchor = key;
    this.changed();
  }

  /** A hidden or removed row is no longer selected, so nothing goes unseen. */
  keepOnly(shown: ReadonlySet<string>): void {
    for (const key of [...this.keys])
      if (!shown.has(key)) this.keys.delete(key);
    this.updateBar();
  }

  renderBar(parent: HTMLElement): void {
    const bar = parent.createDiv({
      cls: "rss-dashboard-queue-selection-bar",
      attr: { role: "group", "aria-label": "Selected items" },
    });
    this.barEl = bar;
    this.countEl = bar.createSpan({ attr: { role: "status" } });
    const addButton = (text: string, onClick: () => void) => {
      const button = bar.createEl("button", { text, attr: { type: "button" } });
      button.addEventListener("click", onClick);
      return button;
    };
    this.allButton = addButton("Select all", () => this.toggleAll());
    this.removeButton = addButton("Remove", () => this.host.remove(this.keys));
    addButton("Cancel", () => this.host.cancel());
    this.updateBar();
  }

  private isAllSelected(): boolean {
    const shown = this.host.shownKeys();
    return shown.length > 0 && shown.every((key) => this.keys.has(key));
  }

  private toggleAll(): void {
    const selectsAll = !this.isAllSelected();
    this.keys.clear();
    this.anchor = null;
    if (selectsAll) for (const key of this.host.shownKeys()) this.keys.add(key);
    this.changed();
  }

  private changed(): void {
    this.updateBar();
    this.host.onChange();
  }

  private updateBar(): void {
    if (!this.barEl) return;
    this.barEl.hidden = !this.isOn;
    this.countEl.setText(`${this.keys.size} selected`);
    this.allButton.setText(
      this.isAllSelected() ? "Unselect all" : "Select all",
    );
    this.allButton.disabled = this.host.shownKeys().length === 0;
    this.removeButton.disabled = this.keys.size === 0;
  }
}
