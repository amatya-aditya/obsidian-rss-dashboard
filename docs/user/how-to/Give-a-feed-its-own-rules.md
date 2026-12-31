---
type: how-to
since: 2.1.8
verified: 9bb49ab4
covers:
  - src/modals/feed-manager/edit-feed-modal.ts
  - src/modals/feed-manager/edit-feed-options-section.ts
  - src/modals/feed-manager/edit-feed-save.ts
  - src/modals/feed-manager/feed-tags-field.ts
  - src/modals/feed-manager/feed-window.ts
  - src/services/keyword-auto-read-service.ts
  - src/services/keyword-filter-service.ts
---

# Give a feed its own rules

Change how one feed refreshes, how long it keeps articles, how it is filtered and tagged, and how its articles are saved.

## Open the feed's options

1. Right-click the feed in the sidebar and select **Edit feed**.
2. Select a tab: **Feed** for the address, title, folder and tags, **Options** for refresh, limits and template, or **Rules** for keyword rules. The number next to **Rules** is how many rules the feed has.
3. Change the settings. To read what an option does, select the info icon next to its name.
4. Select **Save**. Nothing changes until you save.

The **Add feed** window has the same tabs, except that **Timeout**, **Auto-add to queue** and **Storage address** are available only after you add the feed.

<!-- screenshot: edit-feed-options | The Edit feed window with the Options tab open | desktop, dark theme -->

> **Screenshot placeholder:** The Edit feed window with the Options tab open.

## Which value wins

Some options follow the global setting. Others are copied into the feed when you add it, and then belong to the feed.

| Option                   | Value for a new feed                           | Which value applies                                                                                  |
| ------------------------ | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| **Rules**                | No rules, **Override global rules** off        | Global rules and feed rules together. With override on, feed rules only                              |
| **Auto-delete**          | A copy of the global default (30 days)         | Always the feed's value                                                                              |
| **Max items**            | A copy of the global default (50 articles)     | Always the feed's value                                                                              |
| **Interval**             | **Use global setting**                         | The feed's value, unless it is **Use global setting**                                                |
| **Timeout**              | **Use global timeout** (30 seconds by default) | The feed's value, unless it is **Use global timeout**                                                |
| **Exclude from refresh** | Off                                            | When on, it overrides **Interval**                                                                   |
| **Shown first**          | **Use global setting**                         | The feed's value, unless it is **Use global setting**                                                |
| **Template**             | **Use global default template**                | The feed's template, then the global default template, then the text in **Default article template** |
| **Auto-tags**            | No tags                                        | Added to the folder and feed-type tags. Nothing is replaced                                          |
| **Encoding**             | **Auto-detect**                                | The feed's value. There is no global setting                                                         |

> [!IMPORTANT]
> A new global **Default auto delete duration (new feeds)** does not change the feeds you already have, also when you select **Apply now**. A new global max items limit asks whether to apply it to all feeds. **Apply to all feeds** replaces every feed's own limit.

## Filter the feed

1. Select the **Rules** tab.
2. Select **Add new rule...** and set the rule.
3. Select **Override global rules** if this feed must ignore the rules in settings.

When override is off, an article must pass the global rules and the feed's rules. When override is on and the feed has no rules, all its articles are shown. For the steps to build a rule, see [Filter articles by keyword](Filter-articles-by-keyword.md).

## Limit how many articles are kept

- **Auto-delete** removes articles older than the time you choose, read or unread. **Disabled** keeps them. **Custom...** takes a number of days.
- **Max items** keeps the newest articles up to the number you choose. **Unlimited** turns the limit off. **Custom...** takes any number. An empty box or `0` also means no limit.

Articles covered by a retention protection in **Settings → RSS Dashboard → General** are kept, and do not count toward the limit. By default, that means starred and saved articles.

> [!WARNING]
> **Save** applies these limits without asking. A lower **Max items** removes the extra articles immediately. A changed **Auto-delete** refreshes the feed immediately and removes articles that are too old. See [How retention works](../concepts/How-retention-works.md) before you lower a limit.

## Change when the feed refreshes

- **Interval** sets the feed's own schedule. **Off** stops automatic refresh for this feed, but it still refreshes when you refresh all feeds. A feed with its own interval refreshes automatically even when the global interval is **Off**.
- **Exclude from refresh** _(added in 2.2.0)_ skips the feed in automatic refresh, in refresh of all feeds and in folder refresh. To refresh it, right-click it and select **Update feed**, or open the feed and refresh there.
- **Timeout** _(added in 2.9.0)_ sets how long one refresh may take. Select **Custom timeout** and type `5` to `120` seconds, or `0` for no limit. Other values are not accepted. **Update feed** in the feed's menu does not use this limit.

> [!NOTE]
> A feed that comes from FreshRSS always has **Exclude from refresh** on, because FreshRSS supplies its articles. If you turn it off, RSS Dashboard turns it on again at a later refresh.

For schedules and startup behavior, see [How refresh works](../concepts/How-refresh-works.md).

## Choose what the reader opens first

_Added in 3.0.0._

Set **Shown first** to **RSS content** or **Fetched content**. **Use global setting** follows **Settings → RSS Dashboard → Display → Show fetched content first**.

## Save with a different template

Set **Template** to one of your saved templates. The list shows only templates that you saved in **Settings → RSS Dashboard → Article saving**. If the feed already has a template, you must confirm the change to another one.

If you delete a saved template, the feeds that use it go back to the global default. See [Save articles with a custom template](Save-articles-with-a-custom-template.md).

## Tag every article in the feed

_Added in 2.4.0._

1. On the **Feed** tab, next to **Auto-tags**, select **Add tag** and select one or more tags. Tags without a remove button come from the feed's type. Tags from the folder are not listed there.
2. Select **Save**.
3. In **Update feed tags**, choose:
   - **Apply to existing** adds the new tags to the feed's articles now, and removes the tags that you deselected.
   - **Future only** changes no articles now.
   - **Cancel** goes back to the window without saving.

> [!WARNING]
> **Apply to existing** removes a deselected tag from every article in the feed, also where you added it yourself. **Future only** delays added tags only until the next refresh. Each refresh adds the feed's tags to all the articles that the feed keeps, not only to new ones.

[Tags](../concepts/Tags.md) explains how these tags combine with other tags.

## Fix unreadable text

_Added in 2.6.0._

If a feed shows wrong characters, set **Encoding** to **Windows-1251**. This is an older encoding for Cyrillic text. Keep **Auto-detect** for all other feeds. When you save a change, the feed refreshes immediately.

## Find where the feed is stored

On the **Options** tab, **Storage address** shows the feed's ID and where its articles are stored. Select the copy button to copy the location, for example for a bug report. You cannot change it here.

## Related pages

- [Filter articles by keyword](Filter-articles-by-keyword.md)
- [How refresh works](../concepts/How-refresh-works.md)
- [How retention works](../concepts/How-retention-works.md)
- [Tags](../concepts/Tags.md)
- [Save articles with a custom template](Save-articles-with-a-custom-template.md)
