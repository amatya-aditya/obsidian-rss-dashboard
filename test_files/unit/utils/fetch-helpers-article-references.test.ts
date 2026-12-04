import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../src/utils/platform-utils", () => ({
  robustFetch: vi.fn(),
  robustFetchDetailed: vi.fn(),
  ensureUtf8Meta: (html: string) => html,
}));

import { robustFetchDetailed } from "../../../src/utils/platform-utils";
import { fetchWithProxyFallbackDetailed } from "../../../src/utils/fetch-helpers";
import { extractArticleReferencesAndCredits } from "../../../src/utils/article-reference-sections";

const detailedMock = vi.mocked(robustFetchDetailed);
const PAGE_URL = "https://news.example.com/posts/mars-ice";
const ARTICLE_TEXT = "Research found cleaner ice on Mars. ".repeat(30);
const PAGE = `<!doctype html><html><body>
  <main>
    <article>
      <div id="story-text">
        <h1>Ice at Mars' north pole is far cleaner than scientists thought</h1>
        <p>${ARTICLE_TEXT}</p>
        <p>The researchers plan to study other regions of Mars.</p>
      </div>
    </article>
  </main>
    <hr />
    <div id="story_source">
      <p><strong>Story Source:</strong></p>
      <p>Materials provided by <a href="https://uw.edu/">University of Washington</a>.</p>
    </div>
    <hr />
    <div id="journal_references">
      <p><strong>Journal References:</strong></p>
      <ol><li><a href="https://doi.org/10.1038/example">Mohan et al. (2026)</a></li></ol>
    </div>
    <div id="cite_this_page">
      <p><strong>Cite This Page:</strong></p>
      <p><a href="https://www.sciencedaily.com/releases/2026/11/example.htm">University of Washington. (2026). ScienceDaily.</a></p>
    </div>
    <div id="appendix">
      <p><strong>Appendix</strong></p><p>Appendix details belonging to the article.</p>
    </div>
    <div id="article-notes">
      <p><strong>Notes</strong></p><p>Notes belonging to the article.</p>
    </div>
    <div id="related-stories">
      <h2>Related Stories</h2><p>Another article about Mars.</p>
    </div>
  <footer><h2>Notes</h2><p>Subscribe to the newsletter and follow us on social media.</p></footer>
</body></html>`;

describe("article references and credits in fetched pages (#1839)", () => {
  beforeEach(() => {
    detailedMock.mockReset();
    detailedMock.mockResolvedValue({ text: PAGE, status: 200 });
  });

  it("keeps the existing body-only result when references are not requested", async () => {
    const result = await fetchWithProxyFallbackDetailed(PAGE_URL);

    expect(result.content).toContain(ARTICLE_TEXT.slice(0, 60));
    expect(result.articleReferencesAndCredits).toBeUndefined();
  });

  it("returns post-article reference sections separately and excludes site modules", async () => {
    const bodyOnly = await fetchWithProxyFallbackDetailed(PAGE_URL);
    const result = await fetchWithProxyFallbackDetailed(
      PAGE_URL,
      undefined,
      undefined,
      { includeArticleReferencesAndCredits: true },
    );
    const saveContent = [result.content, result.articleReferencesAndCredits]
      .filter(Boolean)
      .join("\n");

    expect(result.content).toBe(bodyOnly.content);
    expect(result.content).toContain(ARTICLE_TEXT.slice(0, 60));
    expect(saveContent).toContain("Story Source:");
    expect(result.articleReferencesAndCredits).toContain("Journal References:");
    expect(saveContent).toContain("Cite This Page:");
    expect(result.articleReferencesAndCredits).toContain("Appendix details");
    expect(saveContent).toContain("Notes belonging");
    expect(result.articleReferencesAndCredits).toContain(
      'href="https://doi.org/10.1038/example"',
    );
    expect(result.articleReferencesAndCredits).not.toContain("Related Stories");
    expect(result.articleReferencesAndCredits).not.toContain("newsletter");
  });

  it("does not mistake article text for references when both share a wrapper", () => {
    const page = new DOMParser().parseFromString(
      `<div class="page-content"><article><p>${ARTICLE_TEXT}</p></article><h2>References</h2><ol><li>Article source</li></ol></div>`,
      "text/html",
    );

    const references = extractArticleReferencesAndCredits(
      page,
      `<p>${ARTICLE_TEXT}</p>`,
    );

    expect(references).toContain("References");
    expect(references).toContain("Article source");
  });
});
