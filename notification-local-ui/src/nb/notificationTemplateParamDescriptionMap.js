import { NOTIFICATION_EVENT_PAYLOAD_ATTRIBUTE_ENTRIES } from "./notificationEventAttributeCodes";

/**
 * Код параметра шаблона → описание (как в пикере: событие — nameRu, расчётный из RA — description).
 * @param {Array<{ code?: string, description?: string }>} resolvedRows
 * @returns {Map<string, string>}
 */
export function buildTemplateParamDescriptionMap(resolvedRows) {
  const m = new Map();
  const eventCodes = new Set();
  for (const e of NOTIFICATION_EVENT_PAYLOAD_ATTRIBUTE_ENTRIES) {
    const code = String(e.code ?? "").trim();
    if (!code) {
      continue;
    }
    eventCodes.add(code);
    const nameRu = String(e.nameRu ?? "").trim();
    if (nameRu) {
      m.set(code, nameRu);
    }
  }
  for (const r of Array.isArray(resolvedRows) ? resolvedRows : []) {
    const code = String(r.code ?? "").trim();
    if (!code || eventCodes.has(code)) {
      continue;
    }
    const desc = String(r.description ?? "").trim();
    if (desc) {
      m.set(code, desc);
    }
  }
  return m;
}

/**
 * Карта для подсветки {{…}} в Quill: коды атрибутов + имена плейсхолдеров канала (когда имя ≠ коду).
 * @param {Array<{ code?: string, description?: string }>} resolvedRows
 * @param {Array<Record<string, unknown>>} channelPlaceholders raw items API
 * @returns {Map<string, string>}
 */
export function buildTemplateParamHighlightMap(resolvedRows, channelPlaceholders) {
  const m = buildTemplateParamDescriptionMap(resolvedRows);
  const list = Array.isArray(channelPlaceholders) ? channelPlaceholders : [];
  for (const row of list) {
    const nameRaw = row?.placeholderName ?? row?.placeholder_name;
    const acRaw = row?.attributeCode ?? row?.attribute_code;
    const name = String(nameRaw ?? "").trim();
    const ac = String(acRaw ?? "").trim();
    if (!name) {
      continue;
    }
    if (m.has(name)) {
      continue;
    }
    const acKey = ac || "";
    const attrLine = acKey ? m.get(acKey) ?? m.get(acKey.toUpperCase()) ?? "" : "";
    const tip = acKey
      ? attrLine
        ? `Плейсхолдер → ${acKey}: ${attrLine}`
        : `Плейсхолдер → ${acKey}`
      : "Плейсхолдер";
    m.set(name, tip);
  }
  return m;
}
