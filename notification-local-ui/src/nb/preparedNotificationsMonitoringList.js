import * as XLSX from "xlsx";
import {
  getIncomingLogRowCreatedAtMs,
  normalizeIncomingLogMultiStringFilter,
  normalizeIncomingLogStoredCreatedAtDateValue
} from "./incomingLogMonitoringList.js";

/** Колонки списка подготовленных уведомлений (мониторинг NB). */
export const PREPARED_NOTIF_LIST_COLUMNS = [
  { key: "createdAt", title: "Создано", sortField: "createdAt" },
  { key: "status", title: "Статус", sortField: "status" },
  { key: "channelCode", title: "Канал", sortField: "channelCode" },
  { key: "subjectRendered", title: "Тема", sortField: "subjectRendered" },
  { key: "incomingEventLogId", title: "Журнал приёма", sortField: "incomingEventLogId" },
  { key: "templateCode", title: "Код шаблона", sortField: "templateCode" },
  { key: "registrationRuleCode", title: "Код правила регистрации", sortField: "registrationRuleCode" },
  {
    key: "registrationRuleEventTypeName",
    title: "Тип события (наименование)",
    sortField: "registrationRuleEventTypeName"
  }
];

export const PREPARED_NOTIF_COLUMN_KEYS_ORDER = PREPARED_NOTIF_LIST_COLUMNS.map((c) => c.key);
export const PREPARED_NOTIF_COLUMN_KEYS_SET = new Set(PREPARED_NOTIF_COLUMN_KEYS_ORDER);
export const PREPARED_NOTIF_SORT_FIELDS = new Set(
  PREPARED_NOTIF_LIST_COLUMNS.map((c) => c.sortField).filter(Boolean)
);

const ALLOWED_PAGE_SIZES = new Set([20, 30, 50, 100]);

const MULTI_FILTER_KEYS = new Set(["status", "channelCode", "templateCode", "registrationRuleCode"]);

/** Фильтр по статусу prepared_notification (расширяйте при появлении новых значений в БД). */
export const PREPARED_NOTIF_STATUS_FILTER_OPTIONS = [
  { value: "", label: "Все статусы" },
  { value: "PREPARED", label: "PREPARED — Подготовлено" }
];

export const PREPARED_NOTIF_DEFAULT_WIDTHS = {
  createdAt: 168,
  status: 120,
  channelCode: 120,
  subjectRendered: 220,
  incomingEventLogId: 200,
  templateCode: 160,
  registrationRuleCode: 180,
  registrationRuleEventTypeName: 220
};

export function defaultPreparedNotifHighlightNewRows() {
  return { enabled: false };
}

export function normalizePreparedNotifHighlightNewRows(raw) {
  const d = defaultPreparedNotifHighlightNewRows();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...d };
  }
  return { ...d, enabled: Boolean(raw.enabled) };
}

export function makePreparedNotifStorageKeys(apiBaseUrl) {
  const h = String(apiBaseUrl ?? "")
    .replace(/\/$/, "")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .slice(-100);
  const p = `nb.monitoring.preparedNotif.v1.${h}`;
  return {
    filters: `${p}.filters`,
    widths: `${p}.column-widths`,
    columnSettings: `${p}.column-settings`,
    sortRules: `${p}.sort-rules`,
    pageSize: `${p}.page-size`,
    currentPage: `${p}.current-page`,
    highlightNewRows: `${p}.highlight-new-rows`
  };
}

export function defaultPreparedNotifColumnSetting(key) {
  return { key, visible: true, pin: "none" };
}

export function normalizePreparedNotifColumnSettingsOrder(storedOrPrev) {
  const raw = Array.isArray(storedOrPrev) ? storedOrPrev : [];
  const prevByKey = new Map(
    raw.filter((p) => p && typeof p.key === "string" && PREPARED_NOTIF_COLUMN_KEYS_SET.has(p.key)).map((p) => [p.key, p])
  );
  const result = [];
  const seen = new Set();
  for (const p of raw) {
    if (!p || !PREPARED_NOTIF_COLUMN_KEYS_SET.has(p.key) || seen.has(p.key)) {
      continue;
    }
    seen.add(p.key);
    result.push({ ...defaultPreparedNotifColumnSetting(p.key), ...p, key: p.key });
  }
  for (const k of PREPARED_NOTIF_COLUMN_KEYS_ORDER) {
    if (!seen.has(k)) {
      const old = prevByKey.get(k);
      result.push(old ? { ...defaultPreparedNotifColumnSetting(k), ...old, key: k } : defaultPreparedNotifColumnSetting(k));
    }
  }
  return result;
}

export function parsePreparedNotifInitialFilters() {
  const base = { createdAtFrom: "", createdAtTo: "" };
  for (const k of PREPARED_NOTIF_COLUMN_KEYS_ORDER) {
    if (k === "createdAt" || k === "registrationRuleEventTypeName") {
      continue;
    }
    if (MULTI_FILTER_KEYS.has(k)) {
      base[k] = [];
    } else {
      base[k] = "";
    }
  }
  base.registrationRuleEventTypeCode = [];
  return base;
}

export function parseStoredPreparedNotifFilters(storageKey) {
  const raw = (() => {
    try {
      const s = window.localStorage.getItem(storageKey);
      if (!s) {
        return null;
      }
      return JSON.parse(s);
    } catch {
      return null;
    }
  })();
  const base = parsePreparedNotifInitialFilters();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return base;
  }
  const out = { ...base };
  for (const k of PREPARED_NOTIF_COLUMN_KEYS_ORDER) {
    if (k === "createdAt" || k === "registrationRuleEventTypeName") {
      continue;
    }
    if (MULTI_FILTER_KEYS.has(k)) {
      out[k] = normalizeIncomingLogMultiStringFilter(raw[k]);
    } else {
      out[k] = String(raw[k] ?? "");
    }
  }
  out.registrationRuleEventTypeCode = normalizeIncomingLogMultiStringFilter(raw.registrationRuleEventTypeCode);
  out.createdAtFrom = normalizeIncomingLogStoredCreatedAtDateValue(raw.createdAtFrom);
  out.createdAtTo = normalizeIncomingLogStoredCreatedAtDateValue(raw.createdAtTo);
  return out;
}

export function parseStoredPreparedNotifPageSize(storageKey) {
  if (typeof window === "undefined") {
    return 20;
  }
  const n = Number.parseInt(String(window.localStorage.getItem(storageKey) ?? ""), 10);
  return ALLOWED_PAGE_SIZES.has(n) ? n : 20;
}

export function parseStoredPreparedNotifCurrentPage(storageKey) {
  if (typeof window === "undefined") {
    return 1;
  }
  const n = Number.parseInt(String(window.localStorage.getItem(storageKey) ?? ""), 10);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
}

export function parseStoredPreparedNotifSortRules(storageKey) {
  if (typeof window === "undefined") {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const out = [];
    const seen = new Set();
    for (const item of parsed) {
      const field = String(item?.field ?? "").trim();
      const direction = String(item?.direction ?? "").trim().toUpperCase();
      if (!PREPARED_NOTIF_SORT_FIELDS.has(field) || (direction !== "ASC" && direction !== "DESC") || seen.has(field)) {
        continue;
      }
      seen.add(field);
      out.push({ field, direction });
    }
    return out;
  } catch {
    return [];
  }
}

const SNAKE = {
  createdAt: ["created_at"],
  status: ["status"],
  channelCode: ["channel_code"],
  subjectRendered: ["subject_rendered"],
  incomingEventLogId: ["incoming_event_log_id"],
  templateCode: ["template_code"],
  templateName: ["template_name"],
  registrationRuleCode: ["registration_rule_code"],
  registrationRuleEventTypeCode: ["registration_rule_event_type_code"],
  registrationRuleEventTypeName: ["registration_rule_event_type_name"]
};

export function pickPreparedNotifCellString(row, columnKey) {
  if (row == null || typeof row !== "object") {
    return "";
  }
  const snake = SNAKE[columnKey];
  const v = row[columnKey];
  if (v != null && v !== "") {
    return String(v);
  }
  if (snake) {
    for (const k of snake) {
      if (row[k] != null && row[k] !== "") {
        return String(row[k]);
      }
    }
  }
  return "";
}

/** Границы периода «Создано» — те же правила, что у журнала приёма (00:00:01.000 / 23:59:59.999 локально). */
function parseCreatedAtFilterBoundMs(value, bound) {
  const t = String(value ?? "").trim();
  if (!t) {
    return null;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) {
    const [y, mo, d] = t.split("-").map(Number);
    if (!Number.isFinite(y) || !Number.isFinite(mo) || !Number.isFinite(d)) {
      return null;
    }
    if (bound === "from") {
      const ms = new Date(y, mo - 1, d, 0, 0, 1, 0).getTime();
      return Number.isFinite(ms) ? ms : null;
    }
    const ms = new Date(y, mo - 1, d, 23, 59, 59, 999).getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  const normalized = t.length === 16 && t.charAt(13) === ":" ? `${t}:00` : t;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : null;
}

export function preparedNotifRowMatchesFilters(row, filters) {
  const fromRaw = String(filters.createdAtFrom ?? "").trim();
  const toRaw = String(filters.createdAtTo ?? "").trim();
  if (fromRaw || toRaw) {
    let fromMs = fromRaw ? parseCreatedAtFilterBoundMs(fromRaw, "from") : null;
    let toMs = toRaw ? parseCreatedAtFilterBoundMs(toRaw, "to") : null;
    if ((fromRaw && fromMs == null) || (toRaw && toMs == null)) {
      return false;
    }
    if (fromMs != null && toMs != null && fromMs > toMs) {
      const swap = fromMs;
      fromMs = toMs;
      toMs = swap;
    }
    const rowMs = getIncomingLogRowCreatedAtMs(row);
    if (rowMs == null) {
      return false;
    }
    if (fromMs != null && rowMs < fromMs) {
      return false;
    }
    if (toMs != null && rowMs > toMs) {
      return false;
    }
  }
  for (const key of PREPARED_NOTIF_COLUMN_KEYS_ORDER) {
    if (key === "createdAt") {
      continue;
    }
    if (key === "status" || key === "channelCode" || key === "templateCode" || key === "registrationRuleCode") {
      const selected = normalizeIncomingLogMultiStringFilter(filters[key]);
      if (!selected.length) {
        continue;
      }
      const cellRaw = pickPreparedNotifCellString(row, key).trim();
      const cellLower = cellRaw.toLowerCase();
      if (!selected.some((s) => String(s).trim().toLowerCase() === cellLower)) {
        return false;
      }
      continue;
    }
    if (key === "registrationRuleEventTypeName") {
      const selected = normalizeIncomingLogMultiStringFilter(filters.registrationRuleEventTypeCode);
      if (!selected.length) {
        continue;
      }
      const cellRaw = pickPreparedNotifCellString(row, "registrationRuleEventTypeCode").trim();
      const cellLower = cellRaw.toLowerCase();
      if (!selected.some((s) => String(s).trim().toLowerCase() === cellLower)) {
        return false;
      }
      continue;
    }
    const rawQ = String(filters[key] ?? "").trim();
    if (!rawQ) {
      continue;
    }
    const cellRaw = pickPreparedNotifCellString(row, key).trim();
    const q = rawQ.toLowerCase();
    const cell = cellRaw.toLowerCase();
    if (!cell.includes(q)) {
      return false;
    }
  }
  return true;
}

function preparedNotifSortableValue(row, sortField) {
  switch (sortField) {
    case "createdAt":
      return getIncomingLogRowCreatedAtMs(row);
    default:
      return pickPreparedNotifCellString(row, sortField).toLowerCase();
  }
}

function compareValues(a, b) {
  if (a == null && b == null) {
    return 0;
  }
  if (a == null) {
    return 1;
  }
  if (b == null) {
    return -1;
  }
  if (typeof a === "number" && typeof b === "number") {
    return a === b ? 0 : a < b ? -1 : 1;
  }
  const sa = String(a);
  const sb = String(b);
  return sa === sb ? 0 : sa < sb ? -1 : 1;
}

export function sortPreparedNotifRows(rows, sortRules) {
  if (!Array.isArray(rows) || rows.length <= 1 || !sortRules || sortRules.length === 0) {
    return Array.isArray(rows) ? [...rows] : [];
  }
  const rules = [...sortRules];
  return [...rows].sort((ra, rb) => {
    for (const rule of rules) {
      const va = preparedNotifSortableValue(ra, rule.field);
      const vb = preparedNotifSortableValue(rb, rule.field);
      const c = compareValues(va, vb);
      if (c !== 0) {
        return rule.direction === "DESC" ? -c : c;
      }
    }
    return 0;
  });
}

export function exportPreparedNotifToXlsx(visibleColumns, sortedFilteredRows) {
  const headers = visibleColumns.map((c) => c.title);
  const keys = visibleColumns.map((c) => c.key);
  const dataRows = sortedFilteredRows.map((row) =>
    keys.map((k) => {
      if (k === "createdAt") {
        const s = pickPreparedNotifCellString(row, "createdAt");
        if (!s) {
          return "";
        }
        const t = Date.parse(s);
        if (Number.isFinite(t)) {
          try {
            return new Date(t).toLocaleString("ru-RU", { hour12: false });
          } catch {
            return s;
          }
        }
        return s;
      }
      return pickPreparedNotifCellString(row, k);
    })
  );
  const aoa = [headers, ...dataRows];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Уведомления");
  const pad = (n) => String(n).padStart(2, "0");
  const d = new Date();
  const fname = `Уведомления_${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}.xlsx`;
  XLSX.writeFile(wb, fname);
}
