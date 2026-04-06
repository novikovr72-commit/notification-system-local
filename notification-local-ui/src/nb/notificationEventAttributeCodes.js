import attributesJson from "../../docs/notification-attributes-parsed.json";

/**
 * Прямые показатели в спецификации: без собственного SQL-алгоритма в той же записи
 * (в т.ч. RESPONSIBLE_FIRST_NAME и др.; раньше отфильтровывались по фразе в nameRu).
 */
function isEventPayloadAttribute(entry) {
  if (!entry || typeof entry.code !== "string") {
    return false;
  }
  const algo = String(entry.algorithm ?? "").trim();
  return algo.length === 0;
}

/** Прямые поля нормализованного события: код и наименование из спецификации (для тулбара и {{CODE}}). */
export const NOTIFICATION_EVENT_PAYLOAD_ATTRIBUTE_ENTRIES = (() => {
  const byCode = new Map();
  for (const e of Array.isArray(attributesJson) ? attributesJson : []) {
    if (!isEventPayloadAttribute(e) || typeof e.code !== "string") {
      continue;
    }
    const code = String(e.code).trim();
    if (!code || byCode.has(code)) {
      continue;
    }
    byCode.set(code, {
      code,
      nameRu: String(e.nameRu ?? "").trim()
    });
  }
  return [...byCode.values()].sort((a, b) => a.code.localeCompare(b.code, "ru"));
})();

/** Коды для вставки {{CODE}} (совпадают с {@link NOTIFICATION_EVENT_PAYLOAD_ATTRIBUTE_ENTRIES}). */
export const NOTIFICATION_EVENT_PAYLOAD_ATTRIBUTE_CODES = NOTIFICATION_EVENT_PAYLOAD_ATTRIBUTE_ENTRIES.map((e) => e.code);
