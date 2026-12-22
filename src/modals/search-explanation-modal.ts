import { App } from "obsidian";
import { AccessibleModal } from "../utils/accessible-modal";
import {
  SearchExplanationService,
  type SearchExplanationDescription,
  type SearchExplanationRequest,
  type SearchExplanationResult,
} from "../services/search-explanation-service";
import type { SearchWorkerFactory } from "../utils/article-regex-search-worker";
import { createIconButton } from "../utils/icon-button";
import { removeNativeModalCloseButton } from "../utils/modal-close-button";

export class SearchExplanationModal extends AccessibleModal {
  private readonly request: SearchExplanationRequest;
  private readonly workerFactory?: SearchWorkerFactory;
  private service: SearchExplanationService | null = null;
  private closed = false;

  constructor(
    app: App,
    request: SearchExplanationRequest,
    workerFactory?: SearchWorkerFactory,
  ) {
    super(app);
    this.request = {
      ...request,
      targets: request.targets.map((target) => ({ ...target })),
    };
    this.workerFactory = workerFactory;
  }

  onOpen(): void {
    this.closed = false;
    this.contentEl.empty();
    this.modalEl.addClass("rss-dashboard-modal");
    this.modalEl.addClass("rss-dashboard-modal-container");
    this.modalEl.addClass("rss-search-explanation-modal");
    removeNativeModalCloseButton(this.modalEl);
    this.containerEl.addEventListener("keydown", this.handleEscape);

    const header = this.contentEl.createDiv({ cls: "rss-dashboard-header" });
    header.createDiv({
      cls: "rss-dashboard-header-title",
      text: "Explain search",
      attr: { role: "heading", "aria-level": "2" },
    });
    createIconButton({
      parent: header,
      cls: "rss-dashboard-header-close-button clickable-icon",
      label: "Close",
      icon: "x",
      onClick: (event) => {
        event.preventDefault();
        this.close();
      },
    });

    const body = this.contentEl.createDiv({
      cls: "rss-dashboard-modal-content rss-search-explanation-content",
    });
    const description = this.getService().describe(this.request);
    this.renderDescription(body, description);
    const status = body.createDiv({
      cls: "rss-search-explanation-status",
      attr: {
        role: "status",
        "aria-live": "polite",
        "aria-atomic": "true",
      },
    });

    if (description.state === "empty" || description.state === "invalid") {
      status.setText(description.message ?? "The query cannot be counted.");
      return;
    }

    status.setText("Counting matches…");
    const results = body.createDiv({ cls: "rss-search-explanation-results" });
    void this.getService()
      .explain(this.request)
      .then((result) => {
        if (this.closed || !results.isConnected) return;
        this.renderResult(results, status, result);
      });
  }

  onClose(): void {
    this.containerEl.removeEventListener("keydown", this.handleEscape);
    this.closed = true;
    this.service?.cancel();
    this.service = null;
    this.contentEl.empty();
  }

  private readonly handleEscape = (event: KeyboardEvent): void => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    this.close();
  };

  private getService(): SearchExplanationService {
    if (this.service) return this.service;
    const view = this.containerEl.ownerDocument.defaultView;
    if (!view) throw new Error("Search explanation needs a browser window.");
    this.service = new SearchExplanationService(
      view,
      undefined,
      this.workerFactory,
    );
    return this.service;
  }

  private renderDescription(
    body: HTMLElement,
    description: SearchExplanationDescription,
  ): void {
    const query = body.createDiv({ cls: "rss-search-explanation-query" });
    query.createEl("strong", { text: "Query" });
    query.createEl("pre", { text: description.query || "(empty)" });

    if (description.mode) {
      this.renderDetail(
        body,
        "Search type",
        description.mode === "plain"
          ? "Plain text"
          : "JavaScript regular expression",
      );
    }
    if (description.pattern !== undefined) {
      this.renderDetail(body, "Pattern", description.pattern);
      this.renderDetail(body, "Flags", description.flags || "None");
    }
    if (description.scopeLabel) {
      this.renderDetail(body, "Dashboard scope", description.scopeLabel);
    }
    if (description.qualifier) {
      this.renderDetail(body, "Sidebar qualifier", description.qualifier);
    }
    this.renderDetail(body, "Searches", description.targetDomain);
    if (description.mode === "plain") {
      this.renderDetail(
        body,
        "How plain search works",
        description.surface === "dashboard"
          ? "The whole query must appear in the article title, as typed apart from case."
          : "The Sidebar's name, path, and tag matching rules are applied to the values listed below.",
      );
    }
  }

  private renderDetail(
    parent: HTMLElement,
    label: string,
    value: string,
  ): void {
    const row = parent.createDiv({ cls: "rss-search-explanation-detail" });
    row.createEl("strong", { text: label });
    row.createSpan({ text: value });
  }

  private renderResult(
    parent: HTMLElement,
    status: HTMLElement,
    result: SearchExplanationResult,
  ): void {
    if (result.state === "complete" && result.counts) {
      const labels =
        result.surface === "dashboard"
          ? [["Articles", result.counts.articles ?? 0]]
          : [
              ["Feed values", result.counts.feeds ?? 0],
              ["Folder/path values", result.counts.folders ?? 0],
              ["Tag values", result.counts.tags ?? 0],
            ];
      status.setText(
        `Count complete. ${labels
          .map(([label, count]) => `${label}: ${count}`)
          .join(". ")}.`,
      );
      const list = parent.createEl("ul", {
        cls: "rss-search-explanation-counts",
      });
      for (const [label, count] of labels) {
        list.createEl("li", { text: `${label}: ${count}` });
      }
      if (result.surface === "sidebar") {
        parent.createEl("p", {
          text: "Counts are searchable values in the local snapshot. One feed can contribute more than one value.",
        });
      }
      return;
    }
    if (result.state === "cancelled") return;
    status.setText(result.message ?? "No count is available.");
  }
}
