/**
 * Основные разделы NB (верх сайдбара без «Консультация» и переключателя темы).
 * Одна правда для Sidebar и выезжающего подменю.
 */
export function buildNbMainNavSections({ featuresUnlocked, eventTypesCatalogInternal }) {
  return [
    { label: "Настройка сервиса", path: "/settings", icon: "IconSettingsAltOutlined32", disabled: false },
    {
      label: "Термины",
      path: "/constructor/notification-terms",
      icon: "IconArticleOutlined32",
      disabled: !featuresUnlocked
    },
    {
      label: "Типы событий",
      path: "/constructor/event-types",
      icon: "IconTopicOutlined32",
      disabled: !featuresUnlocked || !eventTypesCatalogInternal
    },
    {
      label: "Событийные атрибуты",
      path: "/constructor/direct-event-parameters",
      icon: "IconSourceDataOutlined32",
      disabled: !featuresUnlocked
    },
    {
      label: "Группы SQL",
      path: "/constructor/attribute-query-groups",
      icon: "IconDatabase32",
      disabled: !featuresUnlocked
    },
    {
      label: "Расчетные атрибуты",
      path: "/constructor/resolved-attributes",
      icon: "IconListAltOutlined32",
      disabled: !featuresUnlocked
    },
    {
      label: "Шаблоны",
      path: "/constructor/templates",
      icon: "IconInsertDriveFileFilled32",
      disabled: !featuresUnlocked
    },
    {
      label: "Правила регистрации",
      path: "/constructor/registration-rules",
      icon: "IconFormatListNumberedOutlined32",
      disabled: !featuresUnlocked
    },
    {
      label: "Мониторинг событий",
      path: "/monitoring/events",
      icon: "IconAnalyticsOutlined32",
      disabled: !featuresUnlocked
    }
  ];
}
