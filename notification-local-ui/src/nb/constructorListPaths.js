/** Базовые пути списков конструктора (карточка: `${path}/${id}` или `${path}/new`). */
export const NB_CONSTRUCTOR_LIST_PATHS = {
  directEventParameters: "/constructor/direct-event-parameters",
  attributeQueryGroups: "/constructor/attribute-query-groups",
  resolvedAttributes: "/constructor/resolved-attributes",
  templates: "/constructor/templates",
  registrationRules: "/constructor/registration-rules"
};

/** Для подсветки пункта сайдбара и подменю «Консультация» при URL вида `…/uuid` или `…/new`. */
export function nbConstructorPathForSidebar(pathname) {
  const p = String(pathname ?? "");
  for (const base of Object.values(NB_CONSTRUCTOR_LIST_PATHS)) {
    if (p === base || p.startsWith(`${base}/`)) {
      return base;
    }
  }
  return p;
}
