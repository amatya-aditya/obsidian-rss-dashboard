import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { buildWiki, stripFrontMatter } from "../../scripts/build-wiki.mjs";

const REPO = "https://github.com/amatya-aditya/obsidian-rss-dashboard";

describe("build-wiki", () => {
  let root: string;
  let out: string;

  function write(rel: string, content: string | Uint8Array): void {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }

  function build(): string[] {
    return buildWiki({
      sourceDir: path.join(root, "docs/wiki"),
      outDir: out,
      repoRoot: root,
    });
  }

  function read(name: string): string {
    return fs.readFileSync(path.join(out, name), "utf8");
  }

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "build-wiki-"));
    out = path.join(root, ".wiki-build");
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("strips YAML front matter and leaves other rules alone", () => {
    expect(stripFrontMatter("---\ntype: x\nsince: 1\n---\n\n# Title\n")).toBe(
      "# Title\n",
    );
    expect(stripFrontMatter("# No front matter\n\n---\n\ntext")).toBe(
      "# No front matter\n\n---\n\ntext",
    );
    write("docs/wiki/a/Page.md", "---\ntype: ref\n---\n# Page\n");
    build();
    expect(read("Page.md")).not.toContain("type: ref");
    expect(read("Page.md")).toContain("# Page");
  });

  it("flattens pages to their base names", () => {
    write("docs/wiki/a/First.md", "# First\n");
    write("docs/wiki/b/c/Second.md", "# Second\n");

    expect(build().sort()).toEqual(["First", "Second"]);
    expect(fs.existsSync(path.join(out, "First.md"))).toBe(true);
    expect(fs.existsSync(path.join(out, "Second.md"))).toBe(true);
  });

  it("fails on duplicate page base names", () => {
    write("docs/wiki/a/Same.md", "# A\n");
    write("docs/wiki/b/Same.md", "# B\n");

    expect(() => build()).toThrow(/Duplicate page name "Same"/);
  });

  it("rewrites links between pages and keeps anchors", () => {
    write("docs/wiki/a/First.md", "[go](../b/Second.md#part)\n");
    write("docs/wiki/b/Second.md", "# Second\n");
    build();

    expect(read("First.md")).toContain("[go](Second#part)");
  });

  it("rewrites links to repo files outside the source folder", () => {
    write("CHANGELOG.md", "# log\n");
    write("docs/wiki/a/First.md", "[log](../../../CHANGELOG.md#x)\n");
    build();

    expect(read("First.md")).toContain(
      `[log](${REPO}/blob/master/CHANGELOG.md#x)`,
    );
  });

  it("fails on links that point at nothing", () => {
    write("docs/wiki/a/First.md", "[gone](Missing.md)\n");
    expect(() => build()).toThrow(/Broken link/);

    write("docs/wiki/a/First.md", "[gone](../../../NOPE.md)\n");
    expect(() => build()).toThrow(/does not exist/);
  });

  it("leaves URLs, anchors and links inside code alone", () => {
    write(
      "docs/wiki/a/First.md",
      "[web](https://example.com/a.md) [top](#top)\n\n`[x](nope.md)`\n\n```\n[y](nope.md)\n```\n",
    );
    build();

    const page = read("First.md");
    expect(page).toContain("[web](https://example.com/a.md)");
    expect(page).toContain("[top](#top)");
    expect(page).toContain("`[x](nope.md)`");
    expect(page).toContain("[y](nope.md)");
  });

  it("copies images to a flat images folder and rewrites their paths", () => {
    write("docs/wiki/img/logo.png", new Uint8Array([1, 2, 3]));
    write("docs/wiki/a/First.md", "![logo](../img/logo.png)\n");
    build();

    expect(read("First.md")).toContain("![logo](images/logo.png)");
    expect(fs.existsSync(path.join(out, "images", "logo.png"))).toBe(true);
  });

  it("fails on image name clashes", () => {
    write("docs/wiki/a/logo.png", new Uint8Array([1]));
    write("docs/wiki/b/logo.png", new Uint8Array([2]));

    expect(() => build()).toThrow(/Duplicate image name "logo.png"/);
  });

  it("appends a per-page Edit link but not to the sidebar or footer", () => {
    write("docs/wiki/a/First.md", "# First\n");
    write("docs/wiki/_Sidebar.md", "[First](a/First.md)\n");
    write("docs/wiki/_Footer.md", "[Report](https://example.com)\n");
    build();

    expect(read("First.md")).toContain(
      `[Edit this page](${REPO}/edit/dev/docs/wiki/a/First.md)`,
    );
    expect(read("_Sidebar.md")).not.toContain("Edit this page");
    expect(read("_Footer.md")).not.toContain("Edit this page");
  });

  it("copies the sidebar and footer with their links rewritten", () => {
    write("docs/wiki/a/First.md", "# First\n");
    write("docs/wiki/_Sidebar.md", "- [First](a/First.md)\n");
    write("docs/wiki/_Footer.md", "[First](a/First.md)\n");
    build();

    expect(read("_Sidebar.md")).toContain("[First](First)");
    expect(read("_Footer.md")).toContain("[First](First)");
  });

  it("treats page names that differ only in case as duplicates", () => {
    write("docs/wiki/a/Tags.md", "# A\n");
    write("docs/wiki/b/tags.md", "# B\n");

    expect(() => build()).toThrow(/Duplicate page name "tags"/);
  });

  it("does not publish pointer pages from the top of the source folder", () => {
    write("docs/wiki/tags.md", "Moved to [Tags](a/Tags.md).\n");
    write("docs/wiki/a/Tags.md", "# Tags\n");

    expect(build()).toEqual(["Tags"]);
    expect(read("Tags.md")).toContain("# Tags");
  });

  it("refuses an output folder that would erase the repository or the pages", () => {
    write("docs/wiki/a/First.md", "# First\n");

    for (const bad of [
      root,
      path.join(root, "docs"),
      path.join(root, "docs/wiki/a"),
    ]) {
      out = bad;
      expect(() => build()).toThrow(/would overwrite/);
    }
    expect(fs.existsSync(path.join(root, "docs/wiki/a/First.md"))).toBe(true);
  });

  it("deletes only an empty folder or an earlier build", () => {
    write("docs/wiki/a/First.md", "# First\n");
    write("src/main.ts", "code");
    out = path.join(root, "src");
    expect(() => build()).toThrow(/did not write/);
    expect(fs.existsSync(path.join(root, "src/main.ts"))).toBe(true);

    out = path.join(root, ".wiki-build");
    build();
    fs.rmSync(path.join(root, "docs/wiki/a/First.md"));
    write("docs/wiki/a/Second.md", "# Second\n");
    build();
    expect(fs.existsSync(path.join(out, "First.md"))).toBe(false);

    write("docs/wiki/a/Second.md", "[gone](Missing.md)\n");
    expect(() => build()).toThrow(/Broken link/);
    expect(read("Second.md")).toContain("# Second");
  });

  it("fails when a required page is missing", () => {
    write("docs/wiki/a/First.md", "# First\n");
    expect(() =>
      buildWiki({
        sourceDir: path.join(root, "docs/wiki"),
        outDir: out,
        repoRoot: root,
        requiredPages: ["Home", "First"],
      }),
    ).toThrow("Missing required page(s): Home");
  });

  it.each([
    "[t](B.md (title))",
    "[t](<B.md>)",
    "[a [x] b](B.md)",
    "[![i](https://example.com/i.png)](B.md)",
    "> [r]: B.md",
    '<a href="B.md">b</a>',
    '<img src="i.png">',
  ])("fails on a relative link it cannot rewrite: %s", (link) => {
    write("docs/wiki/a/B.md", "# B\n");
    write("docs/wiki/a/First.md", `${link}\n`);
    expect(() => build()).toThrow(/Unsupported link form|Broken link/);
  });

  it("rewrites reference links and keeps link titles", () => {
    write("docs/wiki/a/B.md", "# B\n");
    write("docs/wiki/a/First.md", '[t](B.md "it\'s") [r]\n\n[r]: B.md\n');
    build();
    expect(read("First.md")).toContain('[t](B "it\'s") [r]\n\n[r]: B\n');
  });

  it("handles encoded names and repo images", () => {
    write("docs/wiki/a/my pic.png", new Uint8Array([1]));
    write("images/logo.png", new Uint8Array([1]));
    write(
      "docs/wiki/a/First.md",
      "![p](my%20pic.png) ![l](../../../images/logo.png)\n",
    );
    build();
    expect(read("First.md")).toContain("![p](images/my%20pic.png)");
    expect(read("First.md")).toContain(`(${REPO}/raw/master/images/logo.png)`);

    write("docs/wiki/a/First.md", "[x](100%.md)\n");
    expect(() => build()).toThrow(/First\.md: invalid % encoding/);
  });

  it("checks the case of links to repo files", () => {
    write("README.md", "# readme\n");
    write("docs/wiki/a/First.md", "[r](../../../readme.md)\n");
    expect(() => build()).toThrow(/does not exist/);
  });

  it.each([
    "~~~\n[y](nope.md)\n~~~",
    "````md\n```\n[y](nope.md)\n```\n[z](nope.md)\n````",
    "`` a ` [y](nope.md) ``",
    "<!-- [y](nope.md) -->",
  ])("leaves links in code and comments alone: %s", (code) => {
    write("docs/wiki/a/B.md", "# B\n");
    write("docs/wiki/a/First.md", `${code}\n\n[b](B.md)\n`);
    build();
    expect(read("First.md")).toContain(`${code}\n\n[b](B)\n`);
  });

  it("removes a BOM and keeps text after an opening rule", () => {
    expect(stripFrontMatter("\uFEFF---\na: 1\n---\n# T\n")).toBe("# T\n");
    expect(stripFrontMatter("---\n\nText\n\n---\n")).toContain("Text");
  });

  it("treats image names that differ only in case as duplicates", () => {
    write("docs/wiki/a/Logo.png", new Uint8Array([1]));
    write("docs/wiki/b/logo.png", new Uint8Array([2]));
    expect(() => build()).toThrow(/Duplicate image name/);
  });

  it("exits with an error code when the build fails", () => {
    write("docs/wiki/a/First.md", "# First\n");
    const result = spawnSync(
      process.execPath,
      [path.resolve("scripts/build-wiki.mjs"), "docs/wiki"],
      { cwd: root, encoding: "utf8" },
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Missing required page(s)");
  });

  it("builds the user guides of this repository", () => {
    const pages = buildWiki({
      sourceDir: "docs/user",
      outDir: out,
      repoRoot: process.cwd(),
    });

    expect(pages).toEqual(
      expect.arrayContaining(["Home", "_Sidebar", "_Footer", "Tags"]),
    );
    expect(pages).not.toContain("tags-primer");
    for (const page of pages) {
      expect(read(`${page}.md`)).not.toMatch(/^---\n|\]\(\.\.?\//);
    }
  });
});
