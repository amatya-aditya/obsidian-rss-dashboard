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
  "Could not copy build details": "Не удалось скопировать сведения о сборке",
  "What's new in v{version}?": "Что нового в v{version}?",
  About: "О плагине",
  Links: "Ссылки",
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
};
