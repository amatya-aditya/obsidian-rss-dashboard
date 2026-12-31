---
type: how-to
since: 2.2.0
verified: 9bb49ab4
covers:
  - src/components/keyword-filter-editor.ts
  - src/components/keyword-filter-rule-row.ts
  - src/services/keyword-auto-read-service.ts
  - src/services/keyword-filter-service.ts
  - src/settings/rules-search-definitions.ts
---

# Filter articles by keyword

Use keyword rules to show only the articles you want, or to hide the ones you do not want. Rules hide articles from the article list. They do not delete them.

## Add a rule for all feeds

1. Open **Settings → RSS Dashboard → Rules**.
2. Select **Add new rule...**. A new rule is on, and starts as an **Include** rule with **Partial** matching in **Title**, **Preview** and **Content**.
3. Set **Rule type**:
   - **Include** keeps matching articles and hides the others.
   - **Exclude** hides matching articles.
4. Set **Match mode**:
   - **Partial** finds the keyword anywhere, also inside a longer word.
   - **Exact** finds it only as a whole word.
5. Type a **Keyword or phrase**, then press `Enter` or leave the box.
6. Select where to look: **Title**, **Preview**, **Content**, **URL**.
7. If you have more than one include rule, set **Show articles that match**. With **All include rules**, an article must match every include rule. With **Any include rule**, one match is enough.

Each change saves and applies immediately.

<!-- screenshot: keyword-rules-editor | The Rules settings page with one include rule and one exclude rule | desktop, dark theme -->

> **Screenshot placeholder:** The Rules settings page with one include rule and one exclude rule.

> [!WARNING]
> **Show articles that match** starts as **All include rules**. If you add the include rules `climate` and `energy`, you see only articles that contain both words. Select **Any include rule** to see articles with either word.

> [!NOTE]
> Type plain text. Keyword rules do not support regular expressions or wildcards, so `/climate|energy/` and `climat*` match only those exact characters. Regular expressions work in search only.

## Add a rule for one feed

1. Right-click the feed in the sidebar and select **Edit feed**.
2. Select the **Rules** tab.
3. Add rules in the same way.
4. To make this feed ignore the rules in settings, select **Override global rules**. When it is off, an article must pass both sets of rules.
5. Select **Save**. Rules for one feed apply only after you save the window.

You can also set these rules in the **Add feed** window.

## Common tasks

| Goal                                    | Rule                                                                     |
| --------------------------------------- | ------------------------------------------------------------------------ |
| Hide sponsored posts                    | **Exclude**, **Partial**, `sponsored`, **Title** and **Preview**         |
| Hide YouTube Shorts                     | **Exclude**, **Partial**, `/shorts/`, **URL**                            |
| Hide `AI` but not `rain` or `said`      | **Exclude**, **Exact**, `AI`                                             |
| See two topics from a busy feed         | Two **Include** rules in the feed, set to **Any include rule**           |
| Show everything from one feed           | In that feed, select **Override global rules** and leave the rules empty |
| Turn a rule off for a while but keep it | Select **Enabled** in the rule, so that the check mark goes away         |

## Mark hidden articles as read

_Added in 2.9.0._

Hidden articles still count as unread in the sidebar. An **Exclude** rule can mark them as read.

1. In an **Exclude** rule, select **When this rule hides an item, mark it as read.**
2. If the rule already hides unread articles, choose **Apply to current and future items** or **Only future items**.

The rule marks each article once. If you later mark the article as unread, it stays unread. Articles hidden because they do not match an **Include** rule are not marked as read. In the **Add feed** window there is no question: the option covers current and future articles.

## Check or bypass your rules

- When rules are active, the status bar under the dashboard title shows how many articles they hide, and how many rules are on in total, such as "120 hidden by 6 rules". Select the arrow at the start of the bar to see how many the global rules and the feed rules hide. On a computer, hover over that line or its icon to see the active rules and how many articles each one hides. A rule that hides 0 articles does nothing in the current view.
- To see everything again, select **Filters**, select **Bypass keyword rules**, then select **Apply**. This turns off global and feed rules until you clear the option.

If a rule does not do what you expect, read [How rules are applied](../concepts/How-rules-are-applied.md). It gives the exact text that each field matches.

## Related pages

- [How rules are applied](../concepts/How-rules-are-applied.md)
- [Give a feed its own rules](Give-a-feed-its-own-rules.md)
- [Highlight words](Highlight-words.md)
- [Search the sidebar](Search-the-sidebar.md)
