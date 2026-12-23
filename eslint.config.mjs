// eslint.config.mjs
import tsparser from "@typescript-eslint/parser";
import { defineConfig } from "eslint/config";
import obsidianmd from "eslint-plugin-obsidianmd";
import globals from "globals";

const TITLE_TOOLTIP_MESSAGE =
  "Use setTooltip(el, text) from 'obsidian' instead of a title attribute. Obsidian draws its tooltip from aria-label, so title adds a second, browser-drawn popup beside it, or an unthemed one on its own.";

const ATTR_INLINE_MESSAGE =
  "Write the attr object inline (no variable or spread of one) so lint can check that it sets no title attribute. Use setTooltip(el, text) for tooltips.";

// Casing in the plugin's copy that is data rather than prose, shared by the
// source and the test block: this plugin's own views, the platforms it reads,
// the backup file's name, and the embed host's domain. A test that pins this
// copy through a text option is held to the same list as the source.
const SENTENCE_CASE_PRESERVED = {
  brands: ["RSS Dashboard", "RSS Discover", "Mastodon", "Kagi Smallweb"],
  ignoreRegex: [
    // The embed host's domain in the Media description: a domain's casing is
    // data, and the brand list would capitalize "Obsidian" inside it.
    "\\breleases\\.obsidian\\.md\\b",
    // The backup file's name is the name the plugin writes, not prose.
    "rss-dashboard-user-preferences\\.json\\.backup",
  ],
};

// Acronyms kept uppercase in sentence-case checks of the plugin's own copy.
const SENTENCE_CASE_ACRONYMS = [
  "OPML",
  "XML",
  "API",
  "CORS",
  "URI",
  "URL",
  "RSS",
  "JSON",
];

// An `attr` value reaches its object literal directly or through a conditional,
// logical, or type-assertion wrapper (`attr: cond ? { title } : undefined`).
// Walking only those wrappers keeps `title` keys inside unrelated nested
// objects (`attr: { "data-x": JSON.stringify({ title }) }`) from matching.
const ATTR_VALUE_WRAPPER =
  ":matches(ConditionalExpression, LogicalExpression, TSAsExpression, TSSatisfiesExpression, TSNonNullExpression)";
const ATTR_TITLE_SELECTORS = [0, 1, 2].map(
  (depth) =>
    `Property[key.name='attr'] > ${`${ATTR_VALUE_WRAPPER} > `.repeat(depth)}ObjectExpression > Property:matches([key.name='title'], [key.value='title'])`,
);

const RESTRICTED_SYNTAX = [
  {
    selector:
      "CallExpression[callee.property.name='createElement'][arguments.0.value='script']",
    message:
      "Dynamic <script> element creation is prohibited per Obsidian compliance standards.",
  },
  {
    selector: "TSAsExpression > TSAnyKeyword",
    message:
      "Avoid 'as any' casts. Use a specific type, 'as unknown as T', or '@ts-expect-error' with a comment.",
  },
  // Tooltips: Obsidian draws its tooltip from aria-label (which is all
  // setTooltip() sets), so a title attribute adds a second popup.
  {
    selector:
      "CallExpression[callee.property.name=/^(setAttr|setAttribute)$/][arguments.0.value='title']",
    message: TITLE_TOOLTIP_MESSAGE,
  },
  ...ATTR_TITLE_SELECTORS.map((selector) => ({
    selector,
    message: TITLE_TOOLTIP_MESSAGE,
  })),
  // A variable or a spread of one hides the keys from lint, so require
  // the attr object to be written inline where its keys can be checked.
  {
    selector:
      "Property[key.name='attr'][value.type='Identifier'], Property[key.name='attr'] > ObjectExpression > SpreadElement[argument.type='Identifier']",
    message: ATTR_INLINE_MESSAGE,
  },
  {
    selector:
      "CallExpression[callee.property.name=/^create(El|Div|Span)$/] > ObjectExpression > Property[key.name='title']",
    message: TITLE_TOOLTIP_MESSAGE,
  },
  {
    selector:
      "AssignmentExpression[left.property.name='title']:matches([left.object.name=/(El|Button|Btn|Icon|Badge|Chip|Tag|Toggle)$/], [left.object.property.name=/(El|Button|Btn|Icon|Badge|Chip|Tag|Toggle)$/])",
    message: TITLE_TOOLTIP_MESSAGE,
  },
  {
    selector:
      "ObjectExpression:has(> Property[key.value='aria-label']):has(> Property[key.name='title'])",
    message: TITLE_TOOLTIP_MESSAGE,
  },
];

// The folder a storage setting falls back to when empty. Resolve it through
// src/services/storage-defaults.ts, so "is this folder in use?" and "where does
// the data live?" agree.
const DEFAULT_FOLDER_SYNTAX = {
  selector:
    "Literal[value='.rss-dashboard-data'], Literal[value='.rss-dashboard-data/feeds']",
  message:
    "Import DEFAULT_METADATA_FOLDER, DEFAULT_FEED_STORAGE_FOLDER or the resolve* helpers from src/services/storage-defaults.ts instead of repeating the default storage folder.",
};

export default defineConfig([
  {
    ignores: [
      "node_modules/**",
      "coverage/**",
      "main.js",
      "*.mjs",
      "scripts/**/*.js",
      ".agents/**",
      ".kilo/**",
      ".claude/**",
      ".worktrees/**",
      ".tmp-*",
      // Agent harness workspace: scratch scripts, reports and renders. It carries
      // its own .gitignore, which ESLint does not read, so its files would
      // otherwise be linted as plugin sources.
      ".thinkrail/**",
      // Working copy of the fixture vault, holding a copied build (main.js).
      ".fixture-vault/**",
    ],
  },
  ...obsidianmd.configs.recommended,
  {
    // Disable dependency ban for package.json - builtin-modules is part of standard Obsidian template
    files: ["package.json"],
    rules: {
      "depend/ban-dependencies": "off",
    },
  },
  {
    // These scripts run only in Node during repository maintenance and are
    // never bundled into the mobile plugin runtime.
    files: ["scripts/**/*.mjs"],
    languageOptions: {
      globals: {
        ...globals.node,
        console: "readonly",
        process: "readonly",
      },
    },
    rules: {
      "obsidianmd/no-nodejs-modules": "off",
      "obsidianmd/rule-custom-message": "off",
      // Maintenance scripts read the checked-in fixture vault on disk. Its
      // config folder is always `.obsidian`; the user-configurable concern this
      // rule protects applies to the plugin runtime, not to these tools.
      "obsidianmd/hardcoded-config-path": "off",
    },
  },
  {
    files: ["src/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "fs",
              message:
                "Direct fs module usage is prohibited. Use vault.read/vault.modify or browser File APIs.",
            },
            {
              name: "path",
              message:
                "Direct path module usage is prohibited. Use Obsidian adapter paths or TFile/TFolder APIs.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["**/*.ts"],
    rules: {
      "no-restricted-syntax": ["error", ...RESTRICTED_SYNTAX],
      // Obsidian 1.16 types deprecate instanceOf for instanceof, which is only
      // said to work across windows from 1.16. Remove this entry when the
      // minimum Obsidian version reaches 1.16.
      "@typescript-eslint/no-deprecated": [
        "warn",
        {
          allow: [{ from: "lib", name: "caretRangeFromPoint" }, "instanceOf"],
        },
      ],
    },
  },
  {
    files: ["src/**/*.ts"],
    ignores: ["src/services/storage-defaults.ts", "src/types/types.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...RESTRICTED_SYNTAX,
        DEFAULT_FOLDER_SYNTAX,
      ],
    },
  },
  {
    files: ["test_files/**/*.ts"],
    languageOptions: {
      parser: tsparser,
      parserOptions: { project: "./test_files/tsconfig.json" },
      globals: {
        ...globals.browser,
        activeWindow: "readonly",
        activeDocument: "readonly",
      },
    },
    rules: {
      "obsidianmd/ui/sentence-case": [
        "warn",
        {
          acronyms: ["OPML", "XML", "API", "CORS", "URI", "URL", "RSS"],
          brands: [
            "Obsidian",
            "Inoreader",
            "Twitch",
            ...SENTENCE_CASE_PRESERVED.brands,
          ],
          ignoreRegex: [...SENTENCE_CASE_PRESERVED.ignoreRegex],
          allowAutoFix: true,
        },
      ],
      // Tests intentionally use jsdom/native DOM, Node fixtures, and same-window
      // assertions. Production code remains covered by these Obsidian rules.
      "obsidianmd/no-nodejs-modules": "off",
      // A test fixture vault has a fixed `.obsidian` folder; there is no
      // Vault#configDir to read from inside a Node-side test.
      "obsidianmd/hardcoded-config-path": "off",
      "obsidianmd/prefer-instanceof": "off",
      "obsidianmd/prefer-window-timers": "off",
      "@typescript-eslint/unbound-method": "off",
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-unsafe-member-access": "off",
      "@typescript-eslint/no-unsafe-call": "off",
      "@typescript-eslint/no-unsafe-argument": "off",
      "@typescript-eslint/no-unsafe-return": "off",
    },
  },
  {
    files: ["**/*.ts"],
    ignores: ["test_files/**/*.ts"],
    languageOptions: {
      parser: tsparser,
      parserOptions: { project: "./tsconfig.json" },
      globals: {
        ...globals.browser,
        activeWindow: "readonly",
        activeDocument: "readonly",
      },
    },

    rules: {
      "no-restricted-globals": [
        "error",
        {
          name: "document",
          message:
            "Use 'activeDocument' instead of 'document' for popout window compatibility.",
        },
      ],
      "obsidianmd/ui/sentence-case": [
        "error",
        {
          acronyms: SENTENCE_CASE_ACRONYMS,
          // A `brands` list replaces the plugin's built-in one (61 names such as
          // Google, VS Code and iCloud Drive), so every name this repository
          // relies on has to be listed here.
          brands: [
            "Obsidian",
            "Inoreader",
            "Twitch",
            ...SENTENCE_CASE_PRESERVED.brands,
          ],
          ignoreRegex: [
            "^\\d+(?:\\.\\d+)?x$",
            "^\\d+ (?:day|days|week|weeks|month|months|year|years|item|items|minute|minutes|hour|hours)$",
            "^https?://",
            ...SENTENCE_CASE_PRESERVED.ignoreRegex,
          ],
          allowAutoFix: true,
        },
      ],

      "@typescript-eslint/ban-ts-comment": "off",
      "@typescript-eslint/no-explicit-any": "error",
      "no-prototype-builtins": "off",
      "@typescript-eslint/no-empty-function": "off",
      "@typescript-eslint/no-floating-promises": "warn",
      "@typescript-eslint/no-misused-promises": "warn",
      "@typescript-eslint/no-unsafe-assignment": "warn",
      "@typescript-eslint/no-unsafe-member-access": "warn",
      "@typescript-eslint/no-unsafe-call": "warn",
      "@typescript-eslint/no-unsafe-argument": "warn",
      "@typescript-eslint/no-unsafe-return": "warn",
      "@typescript-eslint/no-unnecessary-type-assertion": "error",
      "@typescript-eslint/restrict-template-expressions": "warn",
      "@typescript-eslint/await-thenable": "warn",
      "@typescript-eslint/unbound-method": "warn",
      "@typescript-eslint/no-base-to-string": "warn",
      "@typescript-eslint/no-unused-expressions": "warn",
      "no-case-declarations": "warn",
      "no-useless-escape": "warn",
      "obsidianmd/settings-tab/no-manual-html-headings": "warn",
      "obsidianmd/no-static-styles-assignment": "error",
      "obsidianmd/platform": "error",
      "obsidianmd/prefer-create-el": "error",
      "obsidianmd/prefer-file-manager-trash-file": "error",
      "@typescript-eslint/no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
    },
  },
  {
    // Strings wrapped in t() are no longer visible to ui/sentence-case, so the
    // English source catalog is checked instead (#1895). Other locale files
    // hold translations and are not subject to English sentence case.
    files: ["src/i18n/locales/en.ts"],
    rules: {
      "obsidianmd/ui/sentence-case-locale-module": [
        "error",
        {
          acronyms: SENTENCE_CASE_ACRONYMS,
          brands: [
            "Obsidian",
            "Inoreader",
            "Twitch",
            ...SENTENCE_CASE_PRESERVED.brands,
          ],
          ignoreRegex: [...SENTENCE_CASE_PRESERVED.ignoreRegex],
          allowAutoFix: true,
        },
      ],
    },
  },
  {
    // Architecture guardrails (#253, #436, #1094). The suppression ledger,
    // scripts/eslint-suppressions.json, is empty: every violation is cleared,
    // so a new one fails the build. The file stays out of the repo root so the
    // community directory scanner never loads it, and it must exist because
    // lint passes it with --suppressions-location.
    files: ["main.ts", "src/**/*.ts"],
    rules: {
      "max-lines-per-function": [
        "error",
        { max: 150, skipBlankLines: true, skipComments: true },
      ],
      complexity: ["error", 20],
    },
  },
  {
    files: ["src/settings/settings-tab.ts"],
    rules: {
      // This imperative renderer and its display() refresh bridge stay until
      // the native Settings search migration (#1982). The rule assumes a
      // declarative tab, where update() refreshes the definitions; this class
      // overrides display() and rebuilds the settings DOM, so update() would
      // not refresh it. Keep deprecation checking enabled outside this file.
      "@typescript-eslint/no-deprecated": "off",
      "obsidianmd/settings-tab/prefer-setting-definitions": "off",
      "obsidianmd/settings-tab/prefer-update-over-display": "off",
    },
  },
]);
