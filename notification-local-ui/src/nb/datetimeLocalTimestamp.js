/**
 * Обмен значениями между API / ISO-текстом и input[type="datetime-local"] (локальное время, без таймзоны в значении контрола).
 */

/** Значение для input[type="datetime-local"] (YYYY-MM-DDTHH:mm или с секундами при step=1). */
export function toDatetimeLocalInputValue(raw) {
  if (raw == null) {
    return "";
  }
  const s0 = String(raw).trim();
  if (!s0) {
    return "";
  }
  const normalized = s0.includes("T") ? s0 : s0.replace(/^(\d{4}-\d{2}-\d{2})\s+/, "$1T");
  const d = new Date(normalized);
  if (!Number.isNaN(d.getTime())) {
    const y = d.getFullYear();
    const mo = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    const h = String(d.getHours()).padStart(2, "0");
    const mi = String(d.getMinutes()).padStart(2, "0");
    const sec = String(d.getSeconds()).padStart(2, "0");
    if (sec !== "00") {
      return `${y}-${mo}-${day}T${h}:${mi}:${sec}`;
    }
    return `${y}-${mo}-${day}T${h}:${mi}`;
  }
  const tIdx = normalized.indexOf("T");
  if (tIdx === -1) {
    return `${normalized.slice(0, 10)}T00:00`;
  }
  if (normalized.length >= 19 && normalized.charAt(16) === ":") {
    return normalized.slice(0, 19);
  }
  return normalized.slice(0, 16);
}

/**
 * Строка для хранения в форме и отправки в API: YYYY-MM-DDTHH:mm:ss или YYYY-MM-DDTHH:mm.
 */
export function fromDatetimeLocalInputValue(v) {
  const t = String(v ?? "").trim();
  if (!t) {
    return "";
  }
  if (t.length === 16 && t.charAt(13) === ":") {
    return `${t}:00`;
  }
  if (t.length === 19 && t.charAt(16) === ":") {
    return t;
  }
  return t;
}

/** Строка формы/API → Date для DS DatePicker; пустая / неразобранная → undefined. */
export function formTimestampStringToDate(raw) {
  if (raw == null) {
    return undefined;
  }
  const s0 = String(raw).trim();
  if (!s0) {
    return undefined;
  }
  const normalized = s0.includes("T") ? s0 : s0.replace(/^(\d{4}-\d{2}-\d{2})\s+/, "$1T");
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) {
    return undefined;
  }
  return d;
}

/** Date (локальное время) → строка формы YYYY-MM-DDTHH:mm:ss для state/API. */
export function dateToFormTimestampString(d) {
  if (!d || Number.isNaN(d.getTime())) {
    return "";
  }
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const h = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  const sec = String(d.getSeconds()).padStart(2, "0");
  return `${y}-${mo}-${day}T${h}:${mi}:${sec}`;
}

/** Нормализация ответа API в строку для state + сохранение. */
export function apiTimestampToFormStorage(raw) {
  if (raw == null) {
    return "";
  }
  const s = String(raw).trim();
  if (!s) {
    return "";
  }
  return fromDatetimeLocalInputValue(toDatetimeLocalInputValue(s));
}

/** Подпись для пустого validTo шаблона: «без даты окончания». */
export const TEMPLATE_VALID_TO_UNLIMITED = "Бессрочно";

export function formatTimestampForDisplay(raw) {
  if (raw == null) {
    return "";
  }
  const s0 = String(raw).trim();
  if (!s0) {
    return "";
  }
  const normalized = s0.includes("T") ? s0 : s0.replace(/^(\d{4}-\d{2}-\d{2})\s+/, "$1T");
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) {
    return s0;
  }
  try {
    return d.toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" });
  } catch {
    return s0;
  }
}
