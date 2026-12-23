---
type: how-to
since: 2.1.8
verified: a39ca281
covers:
  - src/modals/custom-save-modal.ts
  - src/services/article-saver.ts
  - src/services/article-template/
  - src/settings/modals/settings-modals.ts
  - src/settings/tabs/article-saving-templates-section.ts
  - src/utils/save-version.ts
  - src/utils/saved-template-utils.ts
---

# Save articles with a custom template

A saved template sets the text, folder and file name of the notes that RSS Dashboard creates. This guide shows how to create one, use it for every save or for one feed, and change it for a single save.

## Create a saved template

1. Go to **Settings → RSS Dashboard → Article saving**.
2. In **Default article template**, write the note you want. Use placeholders such as `{{title}}` and `{{content}}`. Select a placeholder under **Template variables** to copy it.
3. Select **Save as template**. The **Create saved template** window opens with your text in **Template body**.
4. Enter a **Template name**. Two templates cannot have the same name, even with different capital letters.
5. Fill in the options you need. All of them can stay as they are.

   | Option                                     | Effect                                                                                                                                                      |
   | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | **Custom folder**                          | The vault folder for notes that use this template. If it is blank, notes go to **Save path**, and if that is blank too, to the vault root.                  |
   | **Filename pattern**                       | The note's file name, for example `{{dateShort}} {{title}}`. If it is blank, the article title is used.                                                     |
   | **Save version**                           | Which text `{{content}}` holds for this template: **RSS content** or **Fetched content**. The first option follows the **Default save version** setting.    |
   | **Include article references and credits** | Adds references and credits from the article page after the template text. It works only when the note holds fetched content. Off by default. New in 2.9.0. |
   | **Make global default**                    | Uses this template for every feed that has no template of its own.                                                                                          |

6. Select **Save**.

<!-- screenshot: saved-template-editor | The Create saved template window with a name, a template body, a folder and a filename pattern filled in | desktop, dark theme -->

> **Screenshot placeholder:** The Create saved template window with a name, a template body, a folder and a filename pattern filled in.

The template appears under **Saved templates**, where you can select **Edit** or the trash icon.

> [!NOTE]
> Editing **Default article template** also changes the notes of feeds that use neither a saved template nor a global default. To put the built-in text back, select **Reset**.

### Example: a short reading note

Use this as the **Template body**:

```text
---
title: "{{title}}"
source: "{{feedTitle}}"
published: {{dateShort}}
link: "{{link}}"
tags: [{{tags}}]
---

{{content}}
```

Use this as the **Filename pattern**:

```text
{{dateShort}} {{title}}
```

> [!WARNING]
> Put double quotes around properties that hold free text, such as `title: "{{title}}"`. RSS Dashboard then escapes the characters that would break the note's properties. Without the quotes, or with single quotes, the text is filled in as it is, and a title with a colon or a quote can stop Obsidian from reading the properties.

## Use a template for every save

1. Go to **Settings → RSS Dashboard → Article saving**.
2. Under **Saved templates**, select **Edit** next to the template.
3. Turn on **Make global default**, then select **Save**.

The line **Default saves use:** names the template in use. To go back to the text in **Default article template**, select **Use as default**.

## Use a template for one feed

1. Right-click the feed in the sidebar and select **Edit feed**.
2. Open **Feed options**.
3. In **Article template**, select the template.
4. Select **Save**.

A feed's own template wins over the global default. The full order is in [Template variables](../reference/Template-variables.md).

## Change the template for one save

1. Select the save button of an article, then select **Save to custom folder...**.
2. Check **Save to folder:**. The folder you leave here is used as it is. A blank field saves to the vault root.
3. Choose a **Saved template:**, or edit the text in **Use template:**. An edit applies to this save only, unless you select **Save as new template**. A template you create here keeps the **Include article references and credits** option.
4. To use another file name once, enter a **Filename pattern override (optional):**. **Filename preview:** shows the result.
5. Select **Save**.

The save button of an article that is already saved opens its note. Podcast episodes are the exception: in article lists and in the reader tab, their save button opens a menu with **Save a copy with a custom template…**, which creates a second note and leaves the first one as it is.

> [!WARNING]
> The choice in **Saved template:** can also change the feed. If you select a template and the feed has none, the feed uses that template from then on. If the feed has another one, you are asked first. If you save with **Current template**, the feed loses its template and follows the global default again. Saving a copy never changes the feed.

The `s` key saves with the default settings and does not open this window.

## Know when properties are added for you

RSS Dashboard can add its own block of properties above your text. It depends on the template:

- **A saved template** is used exactly as written. Nothing is added.
- **Default article template** gets the block only if your text does not start with `---`. The built-in text already starts with its own properties.
- **Default article template** that holds only `{{content}}` gets no block. **Clear** sets this text.

The block that is added has these properties: `title`, `date`, `tags`, `source`, `contentSource`, `link`, `author`, `feedTitle`, `summary` and `guid`. You cannot change it in the settings. In a video or podcast note, it also has `mediaType` and the video ID or audio address.

## Delete a template

1. Under **Saved templates**, select the trash icon next to the template.
2. Select **Delete** to confirm.

Feeds that used the template go back to the global default. Notes you already saved do not change.

## Related pages

- [Template variables](../reference/Template-variables.md)
- [Give a feed its own rules](Give-a-feed-its-own-rules.md)
- [Read and save articles](../get-started/Read-and-save-articles.md)
- [Tags](../concepts/Tags.md)
