---
type: reference
since: 2.7.0
verified: 9bb49ab4
covers:
  - src/services/starred-import-mapper.ts
  - src/services/starred-import-merge.ts
---

# Starred import compatibility

Which `starred.json` files RSS Dashboard can import, and how it reads each part of them. For the steps, see [Import starred articles](../how-to/Import-starred-articles.md).

_Added in 2.7.0._

## Tested services

| Source                                  | Status                 | What was tested                                                                                                                                 |
| --------------------------------------- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Inoreader                               | Tested                 | The `starred.json` file from the account archive. This is the oldest and most thoroughly tested source.                                         |
| FreshRSS                                | Tested, one file shape | One observed export shape, with a numeric feed ID, a label, a read mark and a plain category. Other versions and configurations are not tested. |
| Google Reader                           | Cannot be tested       | The service closed in 2013. It is only the origin of the format.                                                                                |
| Other services with a compatible export | Not tested             | A file may import correctly, but nobody has confirmed it.                                                                                       |

"Google Reader-compatible" is not a published standard. It means that a service copied the format that Google Reader used, and services differ in the details. Treat only the tested rows as confirmed.

## File requirements

- The file name ends in `.json`.
- The file is valid JSON with a list named `items` at the top level.
- A `.zip` archive is not accepted. Unzip it first.

If a check fails, the import window shows one of these messages:

| Message                                                                | Meaning                                     |
| ---------------------------------------------------------------------- | ------------------------------------------- |
| Please select a valid starred.json file (.json extension required)     | The file has a different extension.         |
| This is not a valid starred.json file. The file contains invalid JSON. | The file is damaged or incomplete.          |
| This is not a valid starred.json file. Missing an items array.         | The file is JSON, but not a starred export. |
| No importable starred articles were found in this file.                | The list is empty.                          |

## How each article is read

| Part           | Where it comes from, in order                                                                                          | If nothing is found                                      |
| -------------- | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Feed address   | `origin.feedUrl`; then `origin.streamId` without its `feed/` prefix; then `origin.htmlUrl`. Each must be a web address | Listed as **No source feed identified** and not imported |
| Article link   | `canonical`, then `alternate`                                                                                          | Listed as **No article link found** and not imported     |
| Article text   | `summary.content`, then `content.content`                                                                              | Imported with no text                                    |
| Published date | `published`                                                                                                            | The time of the import                                   |
| Feed name      | The name of the feed you already have, or `origin.title`                                                               | The feed address                                         |

An article joins a feed you already have only if the feed address matches exactly. Otherwise the import creates a feed.

> [!IMPORTANT]
> FreshRSS files hold a number instead of a feed address in `origin.streamId`, and the feed address in `origin.feedUrl`, which RSS Dashboard uses. See [Move from FreshRSS](../how-to/Move-from-FreshRSS.md).

## Labels, stars and read marks

Each entry in an article's `categories` list is read by its form:

| Entry                            | Result                                                                                  |
| -------------------------------- | --------------------------------------------------------------------------------------- |
| Contains `/label/` and a name    | A tag with that name                                                                    |
| Ends in `/state/com.google/read` | The article is imported as read                                                         |
| `/state/com.google/starred`      | No effect. Every article in the file is imported as starred, with or without this entry |
| `/state/com.google/reading-list` | Ignored                                                                                 |
| Anything else, such as `Product` | Ignored. It does not become a tag and does not stop the import                          |

## Folders from older versions

Early versions put new feeds in a folder named `Inoreader starred imports`. The default is now `Starred imports`. RSS Dashboard does not rename or move the older folder.

## Related pages

- [Import starred articles](../how-to/Import-starred-articles.md)
- [Move from Inoreader](../how-to/Move-from-Inoreader.md)
- [Move from FreshRSS](../how-to/Move-from-FreshRSS.md)
- [Report a bug](../help/Report-a-bug.md)
