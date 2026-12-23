---
type: how-to
since: 1.0.0
verified: a39ca281
covers:
  - src/settings/about-search-definitions.ts
  - src/utils/build-info.ts
  - src/utils/github-issue-page.ts
---

# Report a bug

A report that somebody else can repeat gets fixed sooner. This page says what to check, what to include and where to send it.

## Before you report

1. Look for your problem in [Troubleshooting and FAQ](Troubleshooting-and-FAQ.md).
2. Update RSS Dashboard in **Settings → Community plugins**, and restart Obsidian.
3. Turn off your other community plugins and see whether the problem is still there.
4. Search the [existing issues](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues?q=is%3Aissue), including closed ones. If you find yours, add a comment there.

## Send the report

You need a free GitHub account.

1. Open the [bug report form](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/new?template=bug_report.md). In the app, **Settings → RSS Dashboard → About → Report issue** opens the list of issues.
2. Give the report a title that names the problem, such as "Saved tag is missing after sync".
3. Fill in the form. Include:
   - **Version:** the first line of **Settings → RSS Dashboard → About**, and your Obsidian version from **Settings → General**.
   - **Device:** the operating system, and whether it is a desktop, a phone or a tablet. Say so if you use a pop-out window.
   - **Steps:** what you selected, in order, starting from when you open the dashboard.
   - **Result:** what you expected, and what happened instead.
   - **Error message:** the exact text. For a feed that fails, select the error icon (an exclamation mark in a circle) beside it in the sidebar and copy the text from there.
   - **Feed address:** the address of a public feed that shows the problem.
4. Add a screenshot if it helps.

> [!CAUTION]
> Issues are public. Remove private feed addresses, access tokens, passwords and personal notes from text and screenshots before you send them.

### If the problem is about sync or storage

Also include the storage mode and both folder locations from **Settings → RSS Dashboard → Storage**, the sync service you use, and which device had the right data.

### If you test a beta

Name the exact beta version, and say whether the last stable release has the same problem.

## Copy the technical log

Developers sometimes ask for this. It works on desktop only.

1. Press `Ctrl+Shift+I` on Windows and Linux, or `Cmd+Option+I` on macOS.
2. Select the **Console** tab.
3. Repeat the steps that cause the problem.
4. Copy the red lines that mention RSS Dashboard into your report.

## Ask for a feature or get help

- Suggest an idea with the [feature request form](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/new?template=feature_request.md).
- Ask a question in the [Discord community](https://discord.gg/9bu7V9BBbs).
- Report a security problem in private, never in a public issue. On the [repository's Security tab](https://github.com/amatya-aditya/obsidian-rss-dashboard/security), select **Report a vulnerability**. The [security and privacy policy](../../SECURITY.md) has the details.

## Related pages

- [Troubleshooting and FAQ](Troubleshooting-and-FAQ.md)
- [Contributing](../contributing/Contributing.md)
