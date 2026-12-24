import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import {
  basename,
  dirname,
  extname,
  isAbsolute,
  join,
  relative,
  resolve,
} from "node:path";
import { pathToFileURL } from "node:url";

// Builds a flat staging folder for the GitHub Wiki from a source folder of
// Markdown pages (#922). The wiki serves pages flat by base name, so this
// script strips front matter, flattens pages, and rewrites links itself
// instead of relying on the publish Action's preprocessing.

const REPO_URL = "https://github.com/amatya-aditya/obsidian-rss-dashboard";
/** The wiki describes the released plugin, so repo links use its branch. */
const BRANCH = "master";
/** Pull requests target `dev`, so the Edit links open the page there. */
const EDIT_BRANCH = "dev";
/** Marks a folder as build output, which the next build may delete. */
const MARKER = ".wiki-build-output";
const IMAGE_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".svg",
  ".webp",
]);
/** Wiki frame files: every page shows them, and they get no Edit link. */
const SPECIAL_PAGES = new Set(["_Sidebar", "_Footer"]);
const SCHEME_PATTERN = /^[a-z][a-z0-9+.-]*:/i;
const INLINE_LINK =
  /(!?)\[([^\]]*)\]\(\s*([^)\s]+?)(\s+(?:"[^"]*"|'[^']*'))?\s*\)/g;
const REFERENCE_DEFINITION = /^(\s{0,3}\[[^\]]+\]:\s*)(\S+)/gm;
/** Link forms that the build does not rewrite. A relative one is an error. */
const UNSUPPORTED_LINKS = [
  /\]\(\s*<?([^)\s>]+)/g,
  /^[ \t>*+-]*\[[^\]]+\]:\s*<?([^\s>]+)/gm,
  /<(?:a|img)\b[^>]*?\b(?:href|src)\s*=\s*["']?([^"'\s>]+)/gi,
];
/** Comments, fenced blocks (closed by an equal or longer fence), code spans. */
const CODE =
  /<!--[\s\S]*?-->|(?:^|\n)[ \t>]*(`{3,}|~{3,})[^`\n]*(?=\n)[\s\S]*?(?:\n[ \t>]*\1[`~]*[ \t]*(?=\r?\n|$)|$)|(?<!`)(`+)(?!`)(?:(?!\n[ \t]*\r?\n)[\s\S])*?(?<!`)\2(?!`)/g;

/** Removes a leading YAML front matter block, if any. */
export function stripFrontMatter(markdown) {
  const text = String(markdown).replace(/^\uFEFF/, "");
  const match =
    /^---[ \t]*\r?\n(?=[A-Za-z_][\w-]*:)[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(
      text,
    );
  return match ? text.slice(match[0].length).replace(/^\s*\n/, "") : text;
}

function walk(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walk(full));
    } else {
      files.push(full);
    }
  }
  return files.sort();
}

function toPosix(path) {
  return path.split(String.fromCharCode(92)).join("/");
}

function encodePath(path) {
  return toPosix(path).split("/").map(encodeURIComponent).join("/");
}

/** Mask comments and code so link syntax in examples is kept. */
function maskCode(markdown) {
  const saved = [];
  const masked = markdown.replace(CODE, (chunk) => {
    saved.push(chunk);
    return `\uE000${saved.length - 1}\uE001`;
  });
  return { masked, saved };
}

function unmaskCode(masked, saved) {
  return masked.replace(/\uE000([0-9]+)\uE001/g, (_m, i) => saved[Number(i)]);
}

/** Like existsSync, but case-sensitive on every platform, as GitHub is. */
function existsExactly(root, path) {
  let dir = root;
  for (const part of relative(root, path).split(/[\\/]/).filter(Boolean)) {
    if (!existsSync(dir) || !readdirSync(dir).includes(part)) {
      return false;
    }
    dir = join(dir, part);
  }
  return true;
}

/** Whether `parent` is `child` or one of its ancestors. */
function contains(parent, child) {
  const path = relative(parent, child);
  return path === "" || (!path.startsWith("..") && !isAbsolute(path));
}

/**
 * @param {{ sourceDir: string, outDir: string, repoRoot: string, requiredPages?: string[] }} options
 *
 * Builds the wiki staging folder. Throws on duplicate page or image base
 * names, and on links that point at nothing. Names that differ only in case
 * count as duplicates, because the wiki ignores case in page addresses.
 *
 * Pages live in section folders. A page directly in the source folder is a
 * pointer from an old guide address (ADR 0058), so it is not published.
 * `requiredPages` guards the publish step, which deletes wiki pages that are
 * missing from the output. Nothing is deleted or written if any check fails.
 * Returns the list of page names written.
 */
export function buildWiki({ sourceDir, outDir, repoRoot, requiredPages = [] }) {
  const root = resolve(repoRoot);
  const source = resolve(sourceDir);
  const out = resolve(outDir);
  if (contains(out, root) || contains(source, out) || contains(out, source)) {
    throw new Error(
      `Output folder "${outDir}" would overwrite the repository or the source pages`,
    );
  }
  if (
    existsSync(out) &&
    readdirSync(out).length > 0 &&
    !existsSync(join(out, MARKER))
  ) {
    throw new Error(
      `Output folder "${outDir}" has files that this build did not write. Delete it or choose another folder`,
    );
  }
  const files = walk(source);

  const pages = new Map(); // absolute source path -> page name
  const images = new Map(); // absolute source path -> image file name
  const pageNames = new Map();
  const imageNames = new Map();

  for (const file of files) {
    const ext = extname(file).toLowerCase();
    const name = basename(file);
    if (ext === ".md") {
      const pageName = basename(file, extname(file));
      if (dirname(file) === source && !SPECIAL_PAGES.has(pageName)) {
        continue;
      }
      const pageKey = pageName.toLowerCase();
      if (pageNames.has(pageKey)) {
        throw new Error(
          `Duplicate page name "${pageName}": ${relative(root, pageNames.get(pageKey))} and ${relative(root, file)}`,
        );
      }
      pageNames.set(pageKey, file);
      pages.set(file, pageName);
    } else if (IMAGE_EXTENSIONS.has(ext)) {
      const imageKey = name.toLowerCase();
      if (imageNames.has(imageKey)) {
        throw new Error(
          `Duplicate image name "${name}": ${relative(root, imageNames.get(imageKey))} and ${relative(root, file)}`,
        );
      }
      imageNames.set(imageKey, file);
      images.set(file, name);
    }
  }

  const names = new Set(pages.values());
  const missing = requiredPages.filter((name) => !names.has(name));
  if (missing.length) {
    throw new Error(`Missing required page(s): ${missing.join(", ")}`);
  }

  function rewriteTarget(target, fromFile, isImage) {
    if (target.startsWith("#") || SCHEME_PATTERN.test(target)) {
      return target;
    }
    const [pathPart, ...anchorParts] = target.split("#");
    const anchor = anchorParts.length ? `#${anchorParts.join("#")}` : "";
    if (!pathPart) {
      return target;
    }
    let decoded;
    try {
      decoded = decodeURIComponent(pathPart);
    } catch {
      throw new Error(
        `Broken link "${target}" in ${relative(root, fromFile)}: invalid % encoding`,
      );
    }
    const resolved = resolve(dirname(fromFile), decoded);
    if (pages.has(resolved)) {
      return `${pages.get(resolved)}${anchor}`;
    }
    if (images.has(resolved)) {
      return `images/${encodeURIComponent(images.get(resolved))}${anchor}`;
    }
    const repoPath = toPosix(relative(root, resolved));
    const insideSource = !relative(source, resolved).startsWith("..");
    if (repoPath.startsWith("..") || insideSource) {
      throw new Error(
        `Broken link "${target}" in ${relative(root, fromFile)}: no such published page or image in the source folder`,
      );
    }
    if (!existsExactly(root, resolved)) {
      throw new Error(
        `Broken link "${target}" in ${relative(root, fromFile)}: ${repoPath} does not exist`,
      );
    }
    const kind = isImage ? "raw" : "blob";
    return `${REPO_URL}/${kind}/${BRANCH}/${encodePath(repoPath)}${anchor}`;
  }

  function rewriteLinks(markdown, fromFile) {
    const { masked, saved } = maskCode(markdown);
    const unread = masked
      .replace(INLINE_LINK, "")
      .replace(REFERENCE_DEFINITION, "");
    for (const pattern of UNSUPPORTED_LINKS) {
      for (const [, target] of unread.matchAll(pattern)) {
        if (!target.startsWith("#") && !SCHEME_PATTERN.test(target)) {
          throw new Error(
            `Unsupported link form for "${target}" in ${relative(root, fromFile)}: write it as [text](path)`,
          );
        }
      }
    }
    const inline = masked.replace(
      INLINE_LINK,
      (_m, bang, text, target, title = "") =>
        `${bang}[${text}](${rewriteTarget(target, fromFile, bang === "!")}${title})`,
    );
    const rewritten = inline.replace(
      REFERENCE_DEFINITION,
      (_m, head, target) => `${head}${rewriteTarget(target, fromFile, false)}`,
    );
    return unmaskCode(rewritten, saved);
  }

  const contents = new Map();
  for (const [file, pageName] of pages) {
    let content = rewriteLinks(
      stripFrontMatter(readFileSync(file, "utf8")),
      file,
    );
    if (!SPECIAL_PAGES.has(pageName)) {
      const editPath = encodePath(toPosix(relative(root, file)));
      content = `${content.replace(/\s+$/, "")}\n\n[Edit this page](${REPO_URL}/edit/${EDIT_BRANCH}/${editPath})\n`;
    }
    contents.set(pageName, content);
  }

  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, MARKER), "");
  for (const [pageName, content] of contents) {
    writeFileSync(join(out, `${pageName}.md`), content);
  }

  if (images.size) {
    mkdirSync(join(out, "images"), { recursive: true });
    for (const [file, name] of images) {
      copyFileSync(file, join(out, "images", name));
    }
  }

  return [...pages.values()];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [sourceDir, outDir = ".wiki-build"] = process.argv.slice(2);
  if (!sourceDir) {
    console.error("Usage: node scripts/build-wiki.mjs <source-folder> [out]");
    process.exit(2);
  }
  try {
    const written = buildWiki({
      sourceDir,
      outDir,
      repoRoot: process.cwd(),
      requiredPages: ["Home", "_Sidebar"],
    });
    console.log(`Built ${written.length} wiki page(s) into ${outDir}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
