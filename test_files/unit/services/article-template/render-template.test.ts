import { describe, expect, it } from "vitest";
import {
  renderArticleTemplate,
  type TemplateStep,
} from "../../../../src/services/article-template/render-template";
import type { ArticleTemplateValues } from "../../../../src/services/article-template/template-values";

const ARTICLE_DATE = new Date("2024-04-21T12:00:00Z");

function createValues(
  overrides: Partial<ArticleTemplateValues> = {},
): ArticleTemplateValues {
  return {
    title: "Title",
    link: "https://example.com/a",
    audioUrl: "https://cdn.example/episode.mp3",
    author: "Ann",
    source: "Feed",
    feedTitle: "Feed",
    folder: "",
    folderPath: "",
    feedUrl: "",
    summary: "Sum",
    description: "Desc",
    excerpt: "Exc",
    language: "en-GB",
    contentSource: "RSS content",
    tags: "News",
    guid: "g-1",
    image: "https://img.example/a.png",
    date: "April 21, 2024",
    dateShort: "2024-04-21",
    isoDate: "2024-04-21T12:00:00.000Z",
    isoDateTime: "2024-04-21T12:00:00.000Z",
    firstSeen: "April 20, 2024",
    firstSeenISO: "2024-04-20",
    saveDate: "2026-03-31",
    saveTime12: "08:30 PM",
    saveTime24: "20:30",
    saveDateLong: "March 31, 2026",
    articleDate: ARTICLE_DATE,
    ...overrides,
  };
}

describe("renderArticleTemplate", () => {
  it("fills each step's variable and leaves every other placeholder", () => {
    const steps: TemplateStep[] = [
      { kind: "variable", name: "title" },
      { kind: "variable", name: "link" },
    ];

    const text = renderArticleTemplate(
      "{{title}} {{link}} {{title}} {{author}} {{unknown}}",
      steps,
      createValues(),
    );

    expect(text).toBe(
      "Title https://example.com/a Title {{author}} {{unknown}}",
    );
  });

  it("fills a placeholder inside a value only when a later step substitutes it", () => {
    const values = createValues({ title: "A {{link}} B" });
    const titleFirst: TemplateStep[] = [
      { kind: "variable", name: "title" },
      { kind: "variable", name: "link" },
    ];
    const linkFirst: TemplateStep[] = [
      { kind: "variable", name: "link" },
      { kind: "variable", name: "title" },
    ];

    expect(renderArticleTemplate("{{title}}", titleFirst, values)).toBe(
      "A https://example.com/a B",
    );
    expect(renderArticleTemplate("{{title}}", linkFirst, values)).toBe(
      "A {{link}} B",
    );
  });

  it("writes an empty value in place, keeping its line", () => {
    const text = renderArticleTemplate(
      'a: "{{author}}"\nt: "{{title}}"',
      [
        { kind: "variable", name: "author" },
        { kind: "variable", name: "title" },
      ],
      createValues({ author: "" }),
    );

    expect(text).toBe('a: ""\nt: "Title"');
  });

  it("uses the step's default when the value is empty", () => {
    const steps: TemplateStep[] = [
      { kind: "variable", name: "source", defaultValue: "Web viewer" },
    ];

    expect(
      renderArticleTemplate("{{source}}", steps, createValues({ source: "" })),
    ).toBe("Web viewer");
    expect(renderArticleTemplate("{{source}}", steps, createValues())).toBe(
      "Feed",
    );
  });

  it("escapes the value for a double-quoted YAML scalar, default included, when the step asks", () => {
    const steps: TemplateStep[] = [
      { kind: "variable", name: "title", yamlEscape: true },
      {
        kind: "variable",
        name: "feedTitle",
        defaultValue: 'Web "viewer"',
        yamlEscape: true,
      },
    ];

    const text = renderArticleTemplate(
      't: "{{title}}"\nf: "{{feedTitle}}"',
      steps,
      createValues({ title: 'T "t"\nx', feedTitle: "" }),
    );

    expect(text).toBe('t: "T \\"t\\"\\nx"\nf: "Web \\"viewer\\""');
  });

  it("escapes note-template values inside quoted frontmatter while leaving body occurrences raw", () => {
    const steps: TemplateStep[] = [
      { kind: "variable", name: "title", yamlEscapeQuoted: true },
      { kind: "variable", name: "summary", yamlEscapeQuoted: true },
    ];

    const text = renderArticleTemplate(
      '---\ntitle: "{{title}}"\nsummary: "{{summary}}"\n---\n# {{title}}',
      steps,
      createValues({ title: 'He said "hi"', summary: "Line\nBreak" }),
    );

    expect(text).toBe(
      '---\ntitle: "He said \\"hi\\""\nsummary: "Line\\nBreak"\n---\n# He said "hi"',
    );
  });

  it("escapes only occurrences inside double-quoted leading frontmatter properties", () => {
    const steps: TemplateStep[] = [
      { kind: "variable", name: "title", yamlEscapeQuoted: true },
    ];
    const values = createValues({ title: 'He said "hi"' });

    expect(
      renderArticleTemplate(
        "---\ntitle: {{title}}\n---\n{{title}}",
        steps,
        values,
      ),
    ).toBe('---\ntitle: He said "hi"\n---\nHe said "hi"');
    expect(renderArticleTemplate('title: "{{title}}"', steps, values)).toBe(
      'title: "He said "hi""',
    );
    expect(
      renderArticleTemplate('---\ntitle: "{{title}}"', steps, values),
    ).toBe('---\ntitle: "He said "hi""');
  });

  it("escapes any placeholder inside a quoted scalar, honoring escapes and comments", () => {
    const steps: TemplateStep[] = [
      { kind: "variable", name: "title", yamlEscapeQuoted: true },
      { kind: "variable", name: "author", yamlEscapeQuoted: true },
      { kind: "variable", name: "feedTitle", yamlEscapeQuoted: true },
    ];

    const text = renderArticleTemplate(
      '---\r\ntitle: "A \\"{{title}}\\"" # "not a property {{author}}"\r\nauthor: "{{author}} — {{feedTitle}}"\r\n---\r\n{{author}}',
      steps,
      createValues({
        title: 'T "t"',
        author: 'Ann "A"',
        feedTitle: "Feed\\Name",
      }),
    );

    expect(text).toBe(
      '---\r\ntitle: "A \\"T \\"t\\"\\"" # "not a property Ann "A""\r\nauthor: "Ann \\"A\\" — Feed\\\\Name"\r\n---\r\nAnn "A"',
    );
  });

  it("leaves quoted text inside frontmatter comments raw", () => {
    const text = renderArticleTemplate(
      '---\n# note: "quoted {{title}}"\ntitle: "{{title}}"\n---',
      [{ kind: "variable", name: "title", yamlEscapeQuoted: true }],
      createValues({ title: 'He said "hi"' }),
    );

    expect(text).toBe(
      '---\n# note: "quoted He said "hi""\ntitle: "He said \\"hi\\""\n---',
    );
  });

  it("does not escape placeholders in block scalars or plain multiline continuations", () => {
    const steps: TemplateStep[] = [
      { kind: "variable", name: "summary", yamlEscapeQuoted: true },
      { kind: "variable", name: "title", yamlEscapeQuoted: true },
      { kind: "variable", name: "author", yamlEscapeQuoted: true },
      { kind: "variable", name: "feedTitle", yamlEscapeQuoted: true },
    ];

    const text = renderArticleTemplate(
      '---\nsummary: >-\n  "{{summary}}"\ntitle: |-\n  "{{title}}"\nplain: first\n  "{{author}}"\nafter: "{{feedTitle}}"\n---\nbody',
      steps,
      createValues({
        summary: 'Sum "s"',
        title: 'T "t"',
        author: 'Ann "A"',
        feedTitle: 'Feed "F"',
      }),
    );

    expect(text).toBe(
      '---\nsummary: >-\n  "Sum "s""\ntitle: |-\n  "T "t""\nplain: first\n  "Ann "A""\nafter: "Feed \\"F\\""\n---\nbody',
    );
  });

  it("escapes every quoted item of a block list", () => {
    const text = renderArticleTemplate(
      '---\nrelated:\n  - "{{title}}"\n  - "{{title}}"\n---',
      [{ kind: "variable", name: "title", yamlEscapeQuoted: true }],
      createValues({ title: 'T "t"' }),
    );

    expect(text).toBe('---\nrelated:\n  - "T \\"t\\""\n  - "T \\"t\\""\n---');
  });

  it("escapes every quoted key of a list item's mapping", () => {
    const text = renderArticleTemplate(
      '---\nrelated:\n  - name: feed\n    title: "{{title}}"\n  - summary: >\n      folded "{{title}}"\n    title: "{{title}}"\n  - plain\n    more "{{title}}"\n---',
      [{ kind: "variable", name: "title", yamlEscapeQuoted: true }],
      createValues({ title: 'T "t"' }),
    );

    expect(text).toBe(
      '---\nrelated:\n  - name: feed\n    title: "T \\"t\\""\n  - summary: >\n      folded "T "t""\n    title: "T \\"t\\""\n  - plain\n    more "T "t""\n---',
    );
  });

  it("escapes double-quoted scalars with tags or anchors at the value start", () => {
    const steps: TemplateStep[] = [
      { kind: "variable", name: "title", yamlEscapeQuoted: true },
      { kind: "variable", name: "author", yamlEscapeQuoted: true },
      { kind: "variable", name: "feedTitle", yamlEscapeQuoted: true },
    ];

    const text = renderArticleTemplate(
      '---\ntitle: !!str "{{title}}"\nauthor: &a "{{author}}"\nfeedTitle: &b !!str "{{feedTitle}}"\n---',
      steps,
      createValues({
        title: 'T "t"',
        author: 'Ann "A"',
        feedTitle: 'Feed "F"',
      }),
    );

    expect(text).toBe(
      '---\ntitle: !!str "T \\"t\\""\nauthor: &a "Ann \\"A\\""\nfeedTitle: &b !!str "Feed \\"F\\""\n---',
    );
  });

  it("escapes {{content}} and {{date:FORMAT}} inside a quoted frontmatter scalar", () => {
    const steps: TemplateStep[] = [
      { kind: "content", yamlEscapeQuoted: true },
      { kind: "dateFormat", yamlEscapeQuoted: true },
    ];
    const articleDate = new Date(2024, 3, 21, 12, 0, 0);

    const text = renderArticleTemplate(
      '---\nexcerpt: "{{content}}"\ndate: "{{date:[Say "]YYYY}}"\n---\n{{content}}',
      steps,
      createValues({ articleDate }),
      'Line "quote"\nNext',
    );

    expect(text).toBe(
      '---\nexcerpt: "Line \\"quote\\"\\nNext"\ndate: "Say \\"2024"\n---\nLine "quote"\nNext',
    );
  });

  it("leaves quoted frontmatter raw for steps without the quoted-escape opt-in", () => {
    const text = renderArticleTemplate(
      '---\ntitle: "{{title}}"\n---',
      [{ kind: "variable", name: "title" }],
      createValues({ title: 'He said "hi"' }),
    );

    expect(text).toBe('---\ntitle: "He said "hi""\n---');
  });

  it("leaves single-quoted frontmatter values raw", () => {
    const text = renderArticleTemplate(
      `---\ntitle: 'Note: "{{title}}"'\nsummary: "{{summary}}"\n---`,
      [
        { kind: "variable", name: "title", yamlEscapeQuoted: true },
        { kind: "variable", name: "summary", yamlEscapeQuoted: true },
      ],
      createValues({ title: 'He said "hi"', summary: 'Sum "s"' }),
    );

    expect(text).toBe(
      `---\ntitle: 'Note: "He said "hi""'\nsummary: "Sum \\"s\\""\n---`,
    );
  });

  it("reads another value for the variable when the step names one", () => {
    const text = renderArticleTemplate(
      "{{date}}",
      [{ kind: "variable", name: "date", value: "saveDateLong" }],
      createValues(),
    );

    expect(text).toBe("March 31, 2026");
  });

  it("formats {{date:FORMAT}} placeholders from the article date with moment", () => {
    // Built from local components, so the expected strings hold in any
    // machine time zone.
    const articleDate = new Date(2024, 3, 21, 12, 0, 0);
    const text = renderArticleTemplate(
      "Custom: {{date:YYYY/MM/DD}} Time: {{date:HH:mm}} Long: {{date:dddd, MMMM Do YYYY}}",
      [{ kind: "dateFormat" }],
      createValues({ articleDate }),
    );

    expect(text).toBe(
      "Custom: 2024/04/21 Time: 12:00 Long: Sunday, April 21st 2024",
    );
  });

  it("renders bracket literals and localized formats in {{date:FORMAT}}", () => {
    const articleDate = new Date(2024, 3, 21, 12, 0, 0);
    const text = renderArticleTemplate(
      "{{date:[Saved] YYYY-MM-DD}}|{{date:L}}|{{date:Mo}}",
      [{ kind: "dateFormat" }],
      createValues({ articleDate }),
    );

    expect(text).toBe("Saved 2024-04-21|04/21/2024|4th");
  });

  it("keeps $ sequences in {{content}} as they are", () => {
    const text = renderArticleTemplate(
      "{{content}}|{{content}}",
      [{ kind: "content" }],
      createValues(),
      "$$x^2$$ and $& and $'",
    );

    expect(text).toBe("$$x^2$$ and $& and $'|$$x^2$$ and $& and $'");
  });

  it("leaves the template as it is when there are no steps", () => {
    expect(renderArticleTemplate("{{title}}", [], createValues())).toBe(
      "{{title}}",
    );
  });
});
