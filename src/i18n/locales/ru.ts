/**
 * Russian catalog. Keys are the English source strings from `./en.ts`.
 * Terms that name controls still shown in English (title, preview, content,
 * URL, Partial, Exact) stay in English until those controls are translated.
 */
import type { LocaleCatalog } from "../types";

export const ru: LocaleCatalog = {
  "Keyword rules": "Правила ключевых слов",
  "Create global include/exclude keyword rules. Rules are case-insensitive, and per-feed settings can optionally override these global rules.":
    "Создавайте глобальные правила ключевых слов для включения и исключения. Правила не учитывают регистр, а настройки отдельной ленты при желании могут переопределять эти глобальные правила.",
  "Each rule can search four fields: title (the article title), preview (the preview text the feed supplied, shown on cards and in the feed view, even when summaries are hidden), content (the article body, or the feed description when there is none), and URL (the article link). Partial matches the keyword anywhere in a field. Exact matches it only as a whole word.":
    "Каждое правило может искать в четырёх полях: title (заголовок статьи), preview (текст предпросмотра, который предоставила лента; он показывается на карточках и в виде ленты, даже когда краткие содержания скрыты), content (текст статьи или описание ленты, если текста нет) и URL (ссылка на статью). Режим Partial находит ключевое слово в любом месте поля. Режим Exact находит его только как отдельное слово.",
  "The bypass keyword rules option in the dashboard filter menu turns off all keyword rules at once, including per-feed rules, so it also passes every article.":
    "Параметр Bypass keyword rules в меню фильтров панели сразу отключает все правила ключевых слов, включая правила отдельных лент, поэтому пропускает и все статьи.",
  "Opening an article can fetch a page description, which changes the preview text shown on its card. Keyword rules ignore that fetched description: the preview scope matches only the text the feed supplied. Opening an article therefore never changes whether a rule includes or excludes it. Rules are re-checked every time the article list is drawn, and immediately after a rule is edited.":
    "При открытии статьи может загружаться описание страницы, из-за чего меняется текст предпросмотра на её карточке. Правила ключевых слов игнорируют это загруженное описание: область preview сопоставляется только с текстом, который предоставила лента. Поэтому открытие статьи никогда не меняет того, включает правило статью или исключает. Правила перепроверяются при каждой отрисовке списка статей и сразу после изменения правила.",
  "Copy build details": "Скопировать сведения о сборке",
  "Build details copied": "Сведения о сборке скопированы",
  "What's new in v{version}?": "Что нового в v{version}?",
  "RSS Dashboard is a free, open-source community plugin for Obsidian that makes it easy to manage your RSS feeds, YouTube subscriptions, and podcasts in one place.":
    "RSS Dashboard — бесплатный плагин сообщества для Obsidian с открытым исходным кодом, который позволяет удобно управлять RSS-лентами, подписками на YouTube и подкастами в одном месте.",
  "Data is stored locally.": "Данные хранятся локально.",
  "Content can be saved directly to your vault.":
    "Контент можно сохранять прямо в ваше хранилище.",
  "No ads, no tracking, no paywalls. The CORS proxy fallback and favicon requests can send feed URLs to third-party services; the security policy lists them.":
    "Без рекламы, без отслеживания, без платного доступа. Резервный CORS-прокси и запросы значков сайтов могут отправлять URL лент сторонним сервисам; их перечень приведён в политике безопасности.",
  "RSS Dashboard was originally created by {creator}, with active development and support since version 2.2.0 from {maintainer}, alongside many contributions from the community.":
    "RSS Dashboard изначально создал {creator}, а с версии 2.2.0 его активно развивает и поддерживает {maintainer} при многочисленном вкладе сообщества.",
  "Report issue": "Сообщить о проблеме",
  "Security policy": "Политика безопасности",
  "Support development": "Поддержать разработку",
  "Other plugins by the author": "Другие плагины автора",
  "The built-in template. It is used when neither the feed nor the global default saved template sets one.":
    "Встроенный шаблон. Он используется, если шаблон не задан ни для ленты, ни глобальным сохранённым шаблоном по умолчанию.",
  "Your custom template. It is used when neither the feed nor the global default saved template sets one. Frontmatter properties can start at the beginning of each line.":
    "Ваш собственный шаблон. Он используется, если шаблон не задан ни для ленты, ни глобальным сохранённым шаблоном по умолчанию. Свойства frontmatter могут начинаться с начала каждой строки.",
  "RSS content": "RSS-контент",
  "Fetched content": "Загруженное",
  "Save path": "Путь сохранения",
  "Default folder to save articles. Leave it blank to save to the vault root.":
    "Папка по умолчанию для сохранения статей. Оставьте поле пустым, чтобы сохранять в корень хранилища.",
  "Clear folder": "Очистить путь",
  "Add saved tag": "Добавлять тег сохранения",
  "Automatically add the saved tag to saved articles":
    "Автоматически добавлять тег сохранения к сохранённым статьям",
  "Default save version": "Версия сохранения по умолчанию",
  "Choose what {{content}} saves. RSS content is the feed item's content, falling back to the feed description, then the summary. Fetched content is the article page; if fetching fails, the RSS content is saved and marked as a fallback. {{content}} controls placement in the template; {{summary}} keeps its existing output.":
    "Выберите, что сохраняет {{content}}. «RSS-контент» — это контент элемента ленты; если его нет, используется описание ленты, затем краткое содержание. «Загруженное» — это страница статьи; если загрузка не удалась, сохраняется RSS-контент с пометкой о запасном варианте. {{content}} определяет место в шаблоне; {{summary}} выводится как и раньше.",
  "Fetch timeout": "Тайм-аут загрузки",
  "Timeout in seconds for fetching full article content (prevents hanging)":
    "Тайм-аут в секундах для загрузки полного текста статьи (предотвращает зависание)",
  "{value} seconds": "{value} с",
  "Default template": "Шаблон по умолчанию",
  "Article saves use a feed-assigned template first, then the global default saved template, then the standalone fallback below. The saved tag remains a global option; a saved template can set its own save version.":
    "При сохранении статьи сначала используется шаблон, назначенный ленте, затем глобальный сохранённый шаблон по умолчанию, затем отдельный запасной шаблон ниже. Тег сохранения остаётся глобальной настройкой; у сохранённого шаблона может быть своя версия сохранения.",
  "Default article template": "Шаблон статьи по умолчанию",
  "Use as default": "Использовать по умолчанию",
  "Save as template": "Сохранить как шаблон",
  Reset: "Сбросить",
  Clear: "Очистить",
  "Default saves use: the template above":
    "По умолчанию сохранение использует шаблон выше",
  "Default saves use: {name}": "По умолчанию сохранение использует: {name}",
  "Reset template?": "Сбросить шаблон?",
  "This replaces the default article template with the built-in template. Saved templates are not changed.":
    "Шаблон статьи по умолчанию будет заменён встроенным шаблоном. Сохранённые шаблоны не изменятся.",
  "Template reset to default": "Шаблон сброшен до значения по умолчанию",
  "Clear template?": "Очистить шаблон?",
  "This replaces the default article template with a minimal {{content}} template. Saved templates are not changed.":
    "Шаблон статьи по умолчанию будет заменён минимальным шаблоном {{content}}. Сохранённые шаблоны не изменятся.",
  "Template cleared": "Шаблон очищен",
  "Template variables": "Переменные шаблона",
  'Template "{name}" saved': "Шаблон «{name}» сохранён",
  "Saved templates": "Сохранённые шаблоны",
  "No saved templates yet. Save the current template using the button above.":
    "Сохранённых шаблонов пока нет. Сохраните текущий шаблон кнопкой выше.",
  "Global default": "Глобальный по умолчанию",
  Edit: "Изменить",
  'Template "{name}" updated': "Шаблон «{name}» обновлён",
  "Delete this template": "Удалить этот шаблон",
  "Delete this template?": "Удалить этот шаблон?",
  '"{name}" will be removed. Feeds using it fall back to the global default.':
    "Шаблон «{name}» будет удалён. Ленты, которые его используют, перейдут на глобальный шаблон по умолчанию.",
  Delete: "Удалить",
  'Template "{name}" deleted': "Шаблон «{name}» удалён",
  "Enable word highlighting": "Включить подсветку слов",
  "Highlight specified words in article titles, summaries, and content":
    "Подсвечивать заданные слова в заголовках, кратких содержаниях и тексте статей",
  "Highlight locations": "Где подсвечивать",
  "Choose where to apply highlights:": "Выберите, где применять подсветку:",
  "Highlight in titles": "Подсвечивать в заголовках",
  "Apply highlights to article titles in the list/card view":
    "Применять подсветку к заголовкам статей в виде списка и карточек",
  "Highlight in summaries": "Подсвечивать в кратких содержаниях",
  "Apply highlights to article summaries in card view and feed view":
    "Применять подсветку к кратким содержаниям статей в виде карточек и в виде ленты",
  "Highlight in content": "Подсвечивать в тексте",
  "Apply highlights to article content in reader view":
    "Применять подсветку к тексту статей в режиме чтения",
  "Please enter a word to highlight": "Введите слово для подсветки",
  "This word is already in the list": "Это слово уже есть в списке",
  'Deleted highlight word "{word}". Refresh the dashboard to apply highlight changes.':
    "Слово подсветки «{word}» удалено. Обновите панель, чтобы изменения подсветки вступили в силу.",
  "Whole word": "Целое слово",
  "Partial match": "Частичное совпадение",
  Enabled: "Включено",
  Disabled: "Отключено",
  "Case sensitive": "С учётом регистра",
  Partial: "Частично",
  "Toggle whole-word matching": "Переключить поиск целых слов",
  "Case: on": "Регистр: вкл.",
  "Case: off": "Регистр: выкл.",
  "Toggle case sensitivity": "Переключить учёт регистра",
  'Edit "{word}"': "Изменить «{word}»",
  'Delete "{word}"': "Удалить «{word}»",
  "Highlight words": "Подсвечиваемые слова",
  "Words and phrases to highlight in articles:":
    "Слова и фразы для подсветки в статьях:",
  "No highlight words configured. Add words below to highlight them in articles.":
    "Слова для подсветки не заданы. Добавьте слова ниже, чтобы подсвечивать их в статьях.",
  "Add new word": "Добавить новое слово",
  "Word or phrase": "Слово или фраза",
  "Enter word to highlight": "Введите слово для подсветки",
  "Whole word only": "Только целые слова",
  "Only highlight complete words (not partial matches)":
    "Подсвечивать только целые слова (не частичные совпадения)",
  "Only match this word/phrase with exact letter case":
    "Искать это слово или фразу только с точным регистром букв",
  "Highlight color": "Цвет подсветки",
  "Add word": "Добавить слово",
};
