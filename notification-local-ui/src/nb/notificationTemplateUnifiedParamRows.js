import { NOTIFICATION_EVENT_PAYLOAD_ATTRIBUTE_ENTRIES } from "./notificationEventAttributeCodes";

/**
 * Объединённые строки для выбора параметра (как в панели «Параметры» визуального редактора).
 * @param {Array<{ code: string, description?: string }>} resolvedRows
 * @returns {Array<{ code: string, kind: 'event'|'resolved', searchHaystack: string, detailLine?: string }>}
 */
export function buildUnifiedTemplateParamRowsForPicker(resolvedRows) {
  const out = [];
  for (const e of NOTIFICATION_EVENT_PAYLOAD_ATTRIBUTE_ENTRIES) {
    const code = String(e.code ?? "").trim();
    if (!code) {
      continue;
    }
    const nameRu = String(e.nameRu ?? "").trim();
    out.push({
      code,
      kind: "event",
      searchHaystack: `${code} ${nameRu}`.toLowerCase(),
      detailLine: nameRu || undefined
    });
  }
  const eventCodes = new Set(out.map((x) => x.code));
  for (const r of Array.isArray(resolvedRows) ? resolvedRows : []) {
    const code = String(r.code ?? "").trim();
    if (!code || eventCodes.has(code)) {
      continue;
    }
    const desc = String(r.description ?? "").trim();
    out.push({
      code,
      kind: "resolved",
      searchHaystack: `${code} ${desc}`.toLowerCase(),
      detailLine: desc || undefined
    });
  }
  out.sort((a, b) => a.code.localeCompare(b.code, "ru"));
  return out;
}
