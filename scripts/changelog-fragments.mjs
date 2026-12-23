import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

export const CHANGELOG_TYPES = Object.freeze({
  feature: "Features",
  fix: "Fixes",
  developer: "Developer",
});

const ISSUE_URL_PATTERN =
  /^https:\/\/github\.com\/amatya-aditya\/obsidian-rss-dashboard\/issues\/(\d+)$/;
const FRAGMENT_NAME_PATTERN = /^(\d+)-([a-z0-9]+(?:-[a-z0-9]+)*)\.md$/;
const ROOT_DIR = join(import.meta.dirname, "..");
const FRAGMENTS_DIR = join(ROOT_DIR, "changelog");
const WIKI_DIR = join(ROOT_DIR, "docs", "user");
const NO_DOCS_PATTERN = /^none\b/i;
const NO_DOCS_REASON_PATTERN = /^none\s+-\s+\S/;

function changelogBody(fragment) {
  return parseFragment(fragment.source, fragment.path).body.replace(
    /\]\(\.\.\/([^)]+)\)/g,
    "]($1)",
  );
}

/** The wiki's page names: the Markdown files in the section folders. */
export function listWikiPages(directory = WIKI_DIR) {
  if (!existsSync(directory)) return new Set();
  return new Set(
    readdirSync(directory, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .flatMap((section) => readdirSync(join(directory, section.name)))
      .filter((name) => name.endsWith(".md"))
      .map((name) => basename(name, ".md")),
  );
}

/** Problems with a `docs:` value: wiki page names, or `none - <reason>`. */
function findDocsFieldIssues(docs, filePath, wikiPages) {
  if (NO_DOCS_PATTERN.test(docs)) {
    return NO_DOCS_REASON_PATTERN.test(docs)
      ? []
      : [`${filePath}: docs: none needs a reason, as "none - <reason>"`];
  }
  return docs
    .split(",")
    .map((page) => page.trim())
    .filter((page) => !wikiPages.has(page))
    .map(
      (page) =>
        `${filePath}: docs names "${page}", which is not a wiki page; use a file name from docs/user/<section>/ without .md`,
    );
}

/**
 * Parses and validates one fragment. `docs` is checked whenever it is present;
 * `requireDocs` also makes it mandatory. Only the pull request check sets that,
 * so fragments written before the field existed stay valid until edited.
 */
export function parseFragment(
  source,
  filePath,
  { requireDocs = false, wikiPages = listWikiPages() } = {},
) {
  const issues = [];
  const lines = source.replace(/^\uFEFF/, "").split(/\r?\n/);
  if (lines[0] !== "---") {
    return {
      issue: null,
      type: null,
      body: "",
      issues: [`${filePath}: missing YAML frontmatter`],
    };
  }
  const closingIndex = lines.indexOf("---", 1);
  if (closingIndex < 0) {
    return {
      issue: null,
      type: null,
      body: "",
      issues: [`${filePath}: frontmatter is not closed`],
    };
  }
  const fields = new Map();
  for (const line of lines.slice(1, closingIndex)) {
    const match = /^(type|issue|docs):\s*(.*?)\s*$/.exec(line);
    if (!match) {
      issues.push(`${filePath}: unsupported frontmatter field: ${line}`);
      continue;
    }
    if (fields.has(match[1]))
      issues.push(`${filePath}: duplicate ${match[1]} field`);
    fields.set(match[1], match[2].replace(/^(["'])(.*)\1$/, "$2"));
  }
  const type = fields.get("type") ?? null;
  const issue = fields.get("issue") ?? null;
  if (!type) issues.push(`${filePath}: missing type`);
  else if (!Object.hasOwn(CHANGELOG_TYPES, type))
    issues.push(`${filePath}: unsupported type "${type}"`);
  if (!issue) issues.push(`${filePath}: missing issue URL`);
  else if (!ISSUE_URL_PATTERN.test(issue))
    issues.push(
      `${filePath}: issue must be a canonical RSS Dashboard issue URL`,
    );
  const docs = fields.get("docs");
  if (docs) issues.push(...findDocsFieldIssues(docs, filePath, wikiPages));
  else if (requireDocs || docs === "")
    issues.push(
      `${filePath}: missing docs; name the wiki pages this change updates, or write "docs: none - <reason>"`,
    );
  const name = filePath.replaceAll("\\", "/").split("/").at(-1);
  const filenameMatch = FRAGMENT_NAME_PATTERN.exec(name);
  if (!filenameMatch)
    issues.push(`${filePath}: filename must be <issue>-<slug>.md`);
  else if (issue && filenameMatch[1] !== ISSUE_URL_PATTERN.exec(issue)?.[1]) {
    issues.push(
      `${filePath}: filename issue number does not match its issue URL`,
    );
  }
  const body = lines
    .slice(closingIndex + 1)
    .join("\n")
    .trim();
  if (!body) issues.push(`${filePath}: release-note body is empty`);
  return { type, issue, body, issues };
}

export function validateFragments(fragmentFiles) {
  const issues = [];
  const seen = new Set();
  for (const file of fragmentFiles) {
    const parsed = parseFragment(file.source, file.path);
    issues.push(...parsed.issues);
    if (
      parsed.issue &&
      !parsed.issues.some((issue) => issue.includes("canonical"))
    ) {
      if (seen.has(parsed.issue))
        issues.push(`${file.path}: duplicate active issue URL ${parsed.issue}`);
      seen.add(parsed.issue);
    }
  }
  return issues;
}

export function compileFragments(version, date, fragments, changelogSource) {
  const validationIssues = validateFragments(fragments);
  if (validationIssues.length) throw new Error(validationIssues.join("\n"));
  const sectionOrder = ["feature", "fix", "developer"];
  const sections = sectionOrder
    .map((type) => {
      const entries = fragments
        .filter(
          (fragment) =>
            parseFragment(fragment.source, fragment.path).type === type,
        )
        .sort((a, b) => a.path.localeCompare(b.path, "en"))
        .map(changelogBody);
      return entries.length
        ? `### ${CHANGELOG_TYPES[type]}\n\n${entries.join("\n\n")}`
        : null;
    })
    .filter(Boolean);
  const newSection = `## ${version} - ${date}\n\nFor a user-facing overview, see the [RSS Dashboard ${version} release notes](docs/releases/${version}.md).\n\n${sections.join("\n\n")}\n\n`;
  const withoutUnreleased = changelogSource.replace(
    /^## Unreleased\s*\n[\s\S]*?(?=^##\s|\s*$)/m,
    "",
  );
  return `${newSection}${withoutUnreleased.replace(/^\s+/, "")}`;
}

function listActiveFragments(directory) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
    .map((entry) => ({
      path: join(directory, entry.name),
      source: readFileSync(join(directory, entry.name), "utf8"),
    }));
}

export function compileFiles({
  version,
  date,
  directory,
  changelogPath,
  dryRun = false,
}) {
  const fragments = listActiveFragments(directory);
  if (!fragments.length)
    throw new Error("No active changelog fragments to compile.");
  const output = compileFragments(
    version,
    date,
    fragments,
    readFileSync(changelogPath, "utf8"),
  );
  if (dryRun) return output;
  const archive = join(directory, "archive", version);
  mkdirSync(archive, { recursive: true });
  writeFileSync(changelogPath, output);
  for (const fragment of fragments)
    renameSync(
      fragment.path,
      join(archive, fragment.path.split(/[\\/]/).at(-1)),
    );
  return output;
}

function validateCommand() {
  const issues = validateFragments(listActiveFragments(FRAGMENTS_DIR));
  if (issues.length) {
    console.error(issues.map((issue) => `- ${issue}`).join("\n"));
    process.exitCode = 1;
    return;
  }
  console.log("Changelog fragments are valid.");
}

function compileCommand(args) {
  const version = args.find((arg) => !arg.startsWith("--"));
  const dryRun = args.includes("--dry-run");
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version ?? "")) {
    throw new Error(
      "Pass a release version, for example: npm run changelog:compile -- 2.9.0 [--dry-run]",
    );
  }
  const date = new Date().toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
  const changelogPath = join(ROOT_DIR, "CHANGELOG.md");
  const output = compileFiles({
    version,
    date,
    directory: FRAGMENTS_DIR,
    changelogPath,
    dryRun,
  });
  if (dryRun) {
    process.stdout.write(output);
    return;
  }
  console.log(
    `Compiled fragments into CHANGELOG.md and archived them under changelog/archive/${version}/.`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv[2] === "--validate") validateCommand();
    else if (process.argv[2] === "--compile")
      compileCommand(process.argv.slice(3));
    else throw new Error("Use --validate or --compile.");
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
