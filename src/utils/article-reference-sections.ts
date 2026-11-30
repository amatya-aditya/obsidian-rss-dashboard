const ARTICLE_REFERENCE_HEADING =
  /^(?:story\s+source|journal\s+references?|references?(?:\s+and\s+notes?)?|works\s+cited|citations?|footnotes?|notes?(?:\s+and\s+references?)?|cite\s+this\s+(?:page|article)|append(?:ix|ices?)|acknowledg(?:e)?ments?|source\s+credits?|credits?)\s*:?$/i;

const CONTENT_HEADINGS = "h1, h2, h3, h4, h5, h6, p";
const EXCLUDED_ANCESTORS = [
  "nav",
  "form",
  '[role="navigation"]',
  '[role="complementary"]',
  '[role="contentinfo"]',
  '[class*="recommend" i]',
  '[id*="recommend" i]',
  '[class*="related" i]',
  '[id*="related" i]',
  '[class*="newsletter" i]',
  '[id*="newsletter" i]',
  '[class*="social" i]',
  '[id*="social" i]',
].join(", ");

function normalizedText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function isArticleReferenceHeading(element: Element): boolean {
  return ARTICLE_REFERENCE_HEADING.test(
    normalizedText(element.textContent ?? ""),
  );
}

function belongsToArticleReferenceSection(block: Element): boolean {
  if (isArticleReferenceHeading(block)) return true;
  let container = block.parentElement;
  while (container && container.tagName !== "BODY") {
    const hasEarlierReferenceHeading = Array.from(
      container.querySelectorAll(CONTENT_HEADINGS),
    ).some(
      (heading) =>
        isArticleReferenceHeading(heading) &&
        (heading === block ||
          Boolean(
            heading.compareDocumentPosition(block) &
            Node.DOCUMENT_POSITION_FOLLOWING,
          )),
    );
    if (hasEarlierReferenceHeading) return true;
    container = container.parentElement;
  }
  return false;
}

function excludedFromArticleContent(element: Element): boolean {
  const footer = element.closest("footer");
  return (
    Boolean(element.closest(EXCLUDED_ANCESTORS)) ||
    Boolean(footer && !footer.closest("article"))
  );
}

function findLastArticleBlock(
  page: Document,
  articleContent: string,
): Element | undefined {
  const article = new DOMParser().parseFromString(articleContent, "text/html");
  const blocks = article.body.querySelectorAll("p, blockquote, li");
  let finalText = "";
  for (let index = blocks.length - 1; index >= 0; index -= 1) {
    const block = blocks[index];
    if (block && belongsToArticleReferenceSection(block)) continue;
    finalText = normalizedText(block?.textContent ?? "");
    if (finalText) break;
  }
  if (!finalText) return undefined;

  const match = finalText.slice(-Math.min(finalText.length, 80));
  const pageBlocks = page.body.querySelectorAll("p, blockquote, li");
  for (const block of pageBlocks) {
    if (normalizedText(block.textContent ?? "").endsWith(match)) return block;
  }
  return undefined;
}

function isAfterArticleBlock(
  block: Element | undefined,
  heading: Element,
): boolean {
  if (!block) return false;
  return Boolean(
    block.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING,
  );
}

function sectionMarkup(heading: Element): string {
  const section = heading.closest("section");
  if (section && section.querySelectorAll(CONTENT_HEADINGS).length === 1) {
    return section.outerHTML;
  }

  const identifiedContainer = heading.closest("[id], [class]");
  if (
    identifiedContainer &&
    identifiedContainer.tagName !== "BODY" &&
    identifiedContainer.querySelectorAll(CONTENT_HEADINGS).length === 1
  ) {
    return identifiedContainer.outerHTML;
  }

  const parent = heading.parentElement;
  if (!parent) return heading.outerHTML;
  const wrapper = parent.ownerDocument.win.createDiv();
  let current: ChildNode | null = heading;
  while (current) {
    if (
      current.instanceOf(Element) &&
      current !== heading &&
      /^H[1-6]$/.test(current.tagName) &&
      Number(current.tagName[1]) <= (Number(heading.tagName[1]) || 6)
    ) {
      break;
    }
    wrapper.append(current.cloneNode(true));
    current = current.nextSibling;
  }
  return wrapper.outerHTML;
}

/**
 * Keeps positively identified article reference sections that follow the
 * Readability body. Site navigation, recommendations, newsletter and social
 * modules are excluded before their headings are considered.
 */
export function extractArticleReferencesAndCredits(
  page: Document,
  articleContent: string,
): string | undefined {
  if (!articleContent.trim()) return undefined;
  const lastArticleBlock = findLastArticleBlock(page, articleContent);
  if (!lastArticleBlock) return undefined;

  const article = new DOMParser().parseFromString(articleContent, "text/html");
  const alreadyIncluded = new Set(
    Array.from(article.body.querySelectorAll(CONTENT_HEADINGS))
      .filter(isArticleReferenceHeading)
      .map((heading) =>
        normalizedText(heading.textContent ?? "").toLocaleLowerCase(),
      ),
  );
  const sections: string[] = [];
  for (const heading of page.body.querySelectorAll(CONTENT_HEADINGS)) {
    const label = normalizedText(heading.textContent ?? "");
    if (
      !isArticleReferenceHeading(heading) ||
      excludedFromArticleContent(heading) ||
      alreadyIncluded.has(label.toLocaleLowerCase()) ||
      !isAfterArticleBlock(lastArticleBlock, heading)
    ) {
      continue;
    }
    sections.push(sectionMarkup(heading));
  }

  return sections.length > 0 ? sections.join("\n") : undefined;
}
