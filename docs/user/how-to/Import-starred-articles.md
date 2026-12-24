---
type: how-to
since: 2.7.0
verified: 9bb49ab4
covers:
  - src/modals/import-starred-modal.ts
  - src/services/starred-import-mapper.ts
  - src/services/starred-import-merge.ts
  - src/services/starred-import-preview-model.ts
---

# Import starred articles

Bring starred articles from another reader into RSS Dashboard with a `starred.json` file. You review every article and its tags before anything is added.

_Added in 2.7.0._

Exports from Inoreader and FreshRSS are tested. For what "tested" covers, and how other files are read, see [Starred import compatibility](../reference/Starred-import-compatibility.md).

## Before you start

- Get the `.json` file from your old reader. [Move from Inoreader](Move-from-Inoreader.md) and [Move from FreshRSS](Move-from-FreshRSS.md) give the export steps.
- If you also want your feeds, import them from OPML first. Starred articles can then join the feeds you already have.

## Import the file

1. Open the import window in one of these ways:
   - Select **Manage feeds** in the sidebar, then **Import starred articles**.
   - Run the command **Import starred articles**.
   - Go to **Settings → RSS Dashboard → Import/Export** and select **Import starred articles**.
2. Select **Import file...** and choose the `.json` file.
3. Set the [options](#options).
4. Under **Preview**, clear the checkbox of any article or feed you do not want. Everything is selected at first.
5. Check **Unable to import (N)** and **New tags (N)** if they appear.
6. Select the import button. It shows the number of articles, for example **Import 12 articles**.

<!-- screenshot: starred-import-preview | The Import starred articles window with the Options panel, two feed groups, one marked with an asterisk, and the New tags section | desktop, dark theme -->

> **Screenshot placeholder:** The Import starred articles window with the Options panel, two feed groups, one marked with an asterisk, and the New tags section.

Every imported article is starred. An article that the file marks as read is imported as read.

## Options

| Option                        | Default           | What it does                                                                                                                        |
| ----------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| **New-feed folder**           | `Starred imports` | The folder for every feed this import creates. If you empty the field, the default returns.                                         |
| **New-feed metadata refresh** | Off               | Fetches the site address, icon and current articles of each new feed right after the import. The feed keeps its name from the file. |
| **Import labels as tags**     | On                | Turns the labels in the file into tags. Off leaves out label tags, but keeps tags you add by hand in the preview.                   |

### New feeds

The preview groups articles by feed. A feed you do not follow yet has a `*` after its name. RSS Dashboard creates that feed if you import at least one of its articles, whichever options you choose.

With **New-feed metadata refresh** off, a new feed starts with only the name and site address from the file, and the import makes no network request. The feed gets its current articles the next time it refreshes. The option is off because a starred library often contains feeds you no longer want to follow, and each one would bring in its current articles.

### Tags

- A label uses your existing tag if the names match. Capital letters do not matter.
- **New tags (N)** lists each tag that the import will add to your tag list. It updates as you select articles or edit tags. If **Import labels as tags** is off, a new tag you add by hand goes on the article but not into your tag list. Select a tag to edit it, or use the buttons beside the heading to set one color for all, randomize the colors or reset them.
- To change the tags of one article, select the tags at the end of its row. You can add, remove or create tags.

## Entries that cannot be imported

**Unable to import (N)** lists these entries with a reason:

- **No source feed identified**: the entry has no usable address for its feed or site.
- **No article link found**: the entry has no link to the article.

The rest of the file still imports.

## Import the same file again

You can import the same file, or a newer export from the same reader, more than once. An article from an earlier import is updated, not added again: it gets any new tags and is starred again. Its read state, saved state and other tags stay as they are.

> [!NOTE]
> An article the feed fetched itself is updated only if the link, title and publish time are the same and no other article in the feed has that link. Otherwise you get a second, starred copy.

If you import an article before its feed fetches it, the feed does not add it again. The link, title and publish time must be the same, and no other article may share all three. Your import keeps its star, tags, read state and text.

## Read the full article

An imported article shows the text that came with the file, which can be a full article or a short summary. RSS Dashboard does not fetch the web page when you open it. The reader shows a banner instead:

- **This is a cached preview from the starred.json import**: the page has not been fetched yet.
- **The last attempt to fetch article content failed. Showing the cached preview from the starred.json import**: a fetch was tried and did not work. You can try again.

The banner also shows the date and time of the import. Select **Fetch now** to get the full article, or **Open in browser** to read it on its website.

RSS Dashboard stores the fetched text only if the article is starred or saved when you fetch it.

## Related pages

- [Move from Inoreader](Move-from-Inoreader.md)
- [Move from FreshRSS](Move-from-FreshRSS.md)
- [Starred import compatibility](../reference/Starred-import-compatibility.md)
- [Tags](../concepts/Tags.md)
