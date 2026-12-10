import { TFolder, type App } from "obsidian";
import { AccessibleModal } from "../../utils/accessible-modal";

/** Lets the user pick an existing vault folder for future podcast downloads. */
export class PodcastFolderPickerModal extends AccessibleModal {
  constructor(
    app: App,
    private readonly onChoose: (folder: TFolder) => void,
  ) {
    super(app);
    this.containerEl.addClass("rss-podcast-folder-picker");
  }

  onOpen(): void {
    this.contentEl.empty();
    this.contentEl.createEl("h2", { text: "Choose podcast audio folder" });
    const search = this.contentEl.createEl("input", {
      type: "search",
      placeholder: "Search folders in this vault",
      attr: { "aria-label": "Search folders in this vault" },
    });
    const results = this.contentEl.createDiv({
      cls: "rss-podcast-folder-choices",
      attr: { role: "list" },
    });
    const folders = this.collectFolders(this.app.vault.getRoot());
    const updateChoices = () => {
      results.empty();
      const query = search.value.trim().toLocaleLowerCase();
      const matchingFolders = folders.filter((folder) =>
        folder.path.toLocaleLowerCase().includes(query),
      );
      matchingFolders.slice(0, 100).forEach((folder) => {
        const button = results.createEl("button", {
          cls: "rss-podcast-folder-choice",
          text: folder.path,
          attr: { type: "button", role: "listitem" },
        });
        button.addEventListener("click", () => {
          this.onChoose(folder);
          this.close();
        });
      });
      if (matchingFolders.length === 0) {
        results.createDiv({ text: "No matching folders found" });
      } else if (matchingFolders.length > 100) {
        results.createDiv({
          text: "Type to narrow the list of folders",
          cls: "rss-podcast-folder-choice-limit",
        });
      }
    };
    search.addEventListener("input", updateChoices);
    updateChoices();
    // The host focuses the modal itself. Land the caret in the search field so
    // a reader with a large vault starts by typing instead of scanning.
    window.setTimeout(() => search.focus(), 0);
  }

  private collectFolders(parent: TFolder): TFolder[] {
    const folders: TFolder[] = [];
    for (const child of parent.children) {
      if (!(child instanceof TFolder)) continue;
      folders.push(child, ...this.collectFolders(child));
    }
    return folders.sort((left, right) => left.path.localeCompare(right.path));
  }
}
