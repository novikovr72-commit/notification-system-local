import * as XLSX from "xlsx";

/** Техническое значение {@code kafka_topic} для строк, принятых по HTTP API (см. NB {@code ApiIngestEventService}). */
export const INCOMING_LOG_HTTP_SYNTHETIC_KAFKA_TOPIC = "__http_ingest__";

/** Подпись топика в таблице: для HTTP-приёма — человекочитаемо, иначе как в БД. */
export function formatIncomingLogKafkaTopicForDisplay(raw) {
  const s = String(raw ?? "").trim();
  if (s === INCOMING_LOG_HTTP_SYNTHETIC_KAFKA_TOPIC) {
    return "HTTP (API)";
  }
  return s;
}

/** Колонки журнала приёма (мониторинг): ключ = поле в строке API (camelCase). */
export const INCOMING_LOG_LIST_COLUMNS = [
  { key: "createdAt", title: "Создано", sortField: "createdAt" },
  { key: "processingStatus", title: "Статус", sortField: "processingStatus" },
  { key: "eventTypeCode", title: "Тип события", sortField: "eventTypeCode" },
  { key: "kafkaTopic", title: "Топик", sortField: "kafkaTopic" },
  { key: "kafkaPartition", title: "Партиция", sortField: "kafkaPartition" },
  { key: "kafkaOffset", title: "Offset", sortField: "kafkaOffset" },
  { key: "eventId", title: "Event ID", sortField: "eventId" },
  { key: "messageKey", title: "Ключ сообщения", sortField: "messageKey" },
  { key: "errorText", title: "Текст ошибки", sortField: "errorText" }
];

export const INCOMING_LOG_COLUMN_KEYS_ORDER = INCOMING_LOG_LIST_COLUMNS.map((c) => c.key);
export const INCOMING_LOG_COLUMN_KEYS_SET = new Set(INCOMING_LOG_COLUMN_KEYS_ORDER);
export const INCOMING_LOG_SORT_FIELDS = new Set(
  INCOMING_LOG_LIST_COLUMNS.map((c) => c.sortField).filter(Boolean)
);

const ALLOWED_PAGE_SIZES = new Set([20, 30, 50, 100]);

/** Варианты фильтра по колонке «Статус» (код в API = value). */
export const INCOMING_LOG_PROCESSING_STATUS_FILTER_OPTIONS = [
  { value: "", label: "Все статусы" },
  { value: "RECEIVED", label: "RECEIVED — Принято (Kafka или HTTP API)" },
  { value: "PROCESSING", label: "PROCESSING — Захват перед выполнением pipeline" },
  { value: "PREPARED", label: "PREPARED — Создано уведомление" },
  {
    value: "NO_MATCHING_RULE",
    label: "NO_MATCHING_RULE — Нет доступного правила регистрации"
  },
  { value: "FAILED", label: "FAILED — Ошибка при обработке" }
];

/** Коды статусов для настройки цвета строк (без «Все статусы»). */
export const INCOMING_LOG_PROCESSING_STATUS_COLOR_KEYS = INCOMING_LOG_PROCESSING_STATUS_FILTER_OPTIONS.filter(
  (o) => o.value !== ""
).map((o) => o.value);

const HEX_COLOR = /^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/;

function expandHex3(h) {
  if (h.length === 4) {
    return `#${h[1]}${h[1]}${h[2]}${h[2]}${h[3]}${h[3]}`;
  }
  return h;
}

export function defaultIncomingLogStatusRowColors() {
  /** Нейтральная подложка по умолчанию (светлая тема); пользователь меняет в панели. */
  const defaultColor = "#e8f5ff";
  const out = {};
  for (const code of INCOMING_LOG_PROCESSING_STATUS_COLOR_KEYS) {
    out[code] = { enabled: false, color: defaultColor };
  }
  return out;
}

export function normalizeIncomingLogStatusRowColors(raw) {
  const defaults = defaultIncomingLogStatusRowColors();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...defaults };
  }
  const out = { ...defaults };
  for (const code of INCOMING_LOG_PROCESSING_STATUS_COLOR_KEYS) {
    const entry = raw[code];
    if (entry && typeof entry === "object") {
      let color = typeof entry.color === "string" ? entry.color.trim() : defaults[code].color;
      if (!HEX_COLOR.test(color)) {
        color = defaults[code].color;
      } else {
        color = expandHex3(color);
      }
      out[code] = {
        enabled: Boolean(entry.enabled),
        color
      };
    }
  }
  return out;
}

/** Фон строки по настройкам; если окрашивание выключено — undefined. */
export function incomingLogRowStatusBackground(row, statusRowColors) {
  if (row == null || typeof row !== "object" || !statusRowColors || typeof statusRowColors !== "object") {
    return undefined;
  }
  const code = pickIncomingLogCellString(row, "processingStatus").trim();
  if (!code) {
    return undefined;
  }
  const cfg = statusRowColors[code];
  if (!cfg || !cfg.enabled || typeof cfg.color !== "string") {
    return undefined;
  }
  const c = cfg.color.trim();
  return HEX_COLOR.test(c) ? expandHex3(c) : undefined;
}

export function incomingLogProcessingStatusTitle(code) {
  const o = INCOMING_LOG_PROCESSING_STATUS_FILTER_OPTIONS.find((x) => x.value === code);
  return o ? o.label : String(code ?? "");
}

export const INCOMING_LOG_DEFAULT_WIDTHS = {
  createdAt: 168,
  processingStatus: 200,
  eventTypeCode: 140,
  kafkaTopic: 160,
  kafkaPartition: 88,
  kafkaOffset: 108,
  eventId: 200,
  messageKey: 180,
  errorText: 220
};

export function makeIncomingLogStorageKeys(apiBaseUrl) {
  const h = String(apiBaseUrl ?? "")
    .replace(/\/$/, "")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .slice(-100);
  const p = `nb.monitoring.incomingLog.v1.${h}`;
  return {
    filters: `${p}.filters`,
    widths: `${p}.column-widths`,
    columnSettings: `${p}.column-settings`,
    statusRowColors: `${p}.status-row-colors`,
    sortRules: `${p}.sort-rules`,
    pageSize: `${p}.page-size`,
    currentPage: `${p}.current-page`
  };
}

export function defaultIncomingLogColumnSetting(key) {
  return { key, visible: true, pin: "none" };
}

export function normalizeIncomingLogColumnSettingsOrder(storedOrPrev) {
  const raw = Array.isArray(storedOrPrev) ? storedOrPrev : [];
  const prevByKey = new Map(
    raw.filter((p) => p && typeof p.key === "string" && INCOMING_LOG_COLUMN_KEYS_SET.has(p.key)).map((p) => [p.key, p])
  );
  const result = [];
  const seen = new Set();
  for (const p of raw) {
    if (!p || !INCOMING_LOG_COLUMN_KEYS_SET.has(p.key) || seen.has(p.key)) {
      continue;
    }
    seen.add(p.key);
    result.push({ ...defaultIncomingLogColumnSetting(p.key), ...p, key: p.key });
  }
  for (const k of INCOMING_LOG_COLUMN_KEYS_ORDER) {
    if (!seen.has(k)) {
      const old = prevByKey.get(k);
      result.push(old ? { ...defaultIncomingLogColumnSetting(k), ...old, key: k } : defaultIncomingLogColumnSetting(k));
    }
  }
  return result;
}

export function parseStoredJson(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) {
      return fallback;
    }
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function safeLocalStorageSetItem(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    //
  }
}

export function parseIncomingLogInitialFilters(keys) {
  const base = {};
  for (const k of keys) {
    base[k] = k === "processingStatus" || k === "eventTypeCode" ? [] : "";
  }
  base.createdAtFrom = "";
  base.createdAtTo = "";
  return base;
}

/** Массив уникальных строк (порядок первых вхождений); для фильтров статуса/типа события. */
export function normalizeIncomingLogMultiStringFilter(raw) {
  if (raw == null) {
    return [];
  }
  if (Array.isArray(raw)) {
    const byLower = new Map();
    for (const x of raw) {
      const s = String(x ?? "").trim();
      if (!s) {
        continue;
      }
      const k = s.toLowerCase();
      if (!byLower.has(k)) {
        byLower.set(k, s);
      }
    }
    return [...byLower.values()];
  }
  const s = String(raw).trim();
  return s ? [s] : [];
}

export function parseStoredIncomingLogFilters(storageKey, keys) {
  const raw = parseStoredJson(storageKey, null);
  const base = parseIncomingLogInitialFilters(keys);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return base;
  }
  const out = { ...base };
  for (const k of keys) {
    if (k === "processingStatus" || k === "eventTypeCode") {
      out[k] = normalizeIncomingLogMultiStringFilter(raw[k]);
    } else {
      out[k] = String(raw[k] ?? "");
    }
  }
  out.createdAtFrom = normalizeIncomingLogStoredCreatedAtDateValue(raw.createdAtFrom);
  out.createdAtTo = normalizeIncomingLogStoredCreatedAtDateValue(raw.createdAtTo);
  return out;
}

/** Из localStorage: только календарная дата; время из старого datetime-local отбрасываем. */
export function normalizeIncomingLogStoredCreatedAtDateValue(raw) {
  const s = String(raw ?? "").trim();
  if (!s) {
    return "";
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return s;
  }
  const head = s.slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(head)) {
    return head;
  }
  return s;
}

export function parseStoredIncomingLogPageSize(storageKey) {
  if (typeof window === "undefined") {
    return 20;
  }
  const n = Number.parseInt(String(window.localStorage.getItem(storageKey) ?? ""), 10);
  return ALLOWED_PAGE_SIZES.has(n) ? n : 20;
}

export function parseStoredIncomingLogCurrentPage(storageKey) {
  if (typeof window === "undefined") {
    return 1;
  }
  const n = Number.parseInt(String(window.localStorage.getItem(storageKey) ?? ""), 10);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
}

export function parseStoredIncomingLogSortRules(storageKey) {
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
      if (!INCOMING_LOG_SORT_FIELDS.has(field) || (direction !== "ASC" && direction !== "DESC") || seen.has(field)) {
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
  processingStatus: ["processing_status"],
  eventTypeCode: ["event_type_code"],
  kafkaTopic: ["kafka_topic"],
  kafkaPartition: ["kafka_partition"],
  kafkaOffset: ["kafka_offset"],
  eventId: ["event_id"],
  messageKey: ["message_key"],
  errorText: ["error_text"]
};

export function pickIncomingLogCellString(row, columnKey) {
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

/** Миллисекунды «Создано» (число, ISO/массив Jackson, секунды/мс). */
export function getIncomingLogRowCreatedAtMs(row) {
  if (row == null || typeof row !== "object") {
    return null;
  }
  const raw = row.createdAt ?? row.created_at ?? null;
  if (raw == null || raw === "") {
    return null;
  }
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return raw < 1e12 ? raw * 1000 : raw;
  }
  if (Array.isArray(raw) && raw.length >= 3) {
    const y = Number(raw[0]);
    const month1 = Number(raw[1]);
    const d = Number(raw[2]);
    const h = raw.length > 3 ? Number(raw[3]) : 0;
    const mi = raw.length > 4 ? Number(raw[4]) : 0;
    const sec = raw.length > 5 ? Number(raw[5]) : 0;
    const nano = raw.length > 6 ? Number(raw[6]) : 0;
    const msFrac = Number.isFinite(nano) ? Math.floor(nano / 1e6) : 0;
    if (!Number.isFinite(y) || !Number.isFinite(month1) || !Number.isFinite(d)) {
      return null;
    }
    const t = new Date(y, month1 - 1, d, h, mi, sec, msFrac).getTime();
    return Number.isFinite(t) ? t : null;
  }
  const s = String(raw).trim();
  if (!s) {
    return null;
  }
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : null;
}

/**
 * Граница периода «Создано» для YYYY-MM-DD (локальное время браузера):
 * - «с» → 00:00:01.000 первого дня интервала;
 * - «по» → 23:59:59.999 последнего дня (включительно).
 * Иначе — разбор как у datetime-local (совместимость со старыми значениями в LS).
 */
function parseIncomingLogFilterCreatedAtBoundMs(value, bound) {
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

/**
 * Границы периода для {@code GET /incoming-event-log/recent} (те же правила, что и {@link incomingLogRowMatchesFilters}).
 * @returns {{ fromEpochMs: number|null, toEpochMs: number|null }}
 */
export function incomingLogCreatedAtFilterEpochBounds(filters) {
  const fromRaw = String(filters.createdAtFrom ?? "").trim();
  const toRaw = String(filters.createdAtTo ?? "").trim();
  if (!fromRaw && !toRaw) {
    return { fromEpochMs: null, toEpochMs: null };
  }
  let fromMs = fromRaw ? parseIncomingLogFilterCreatedAtBoundMs(fromRaw, "from") : null;
  let toMs = toRaw ? parseIncomingLogFilterCreatedAtBoundMs(toRaw, "to") : null;
  if ((fromRaw && fromMs == null) || (toRaw && toMs == null)) {
    return { fromEpochMs: null, toEpochMs: null };
  }
  if (fromMs != null && toMs != null && fromMs > toMs) {
    const swap = fromMs;
    fromMs = toMs;
    toMs = swap;
  }
  return { fromEpochMs: fromMs, toEpochMs: toMs };
}

/** Список {@code processingStatus} для {@code GET /incoming-event-log/recent} (повторяющиеся query-параметры). */
export function incomingLogRecentApiProcessingStatusParam(filters) {
  const arr = normalizeIncomingLogMultiStringFilter(filters?.processingStatus).map((s) =>
    s.length > 80 ? s.slice(0, 80) : s
  );
  return arr.length ? arr : null;
}

/** Список {@code eventTypeCode} для {@code GET /incoming-event-log/recent}. */
export function incomingLogRecentApiEventTypeCodeParam(filters) {
  const arr = normalizeIncomingLogMultiStringFilter(filters?.eventTypeCode).map((s) =>
    s.length > 128 ? s.slice(0, 128) : s
  );
  return arr.length ? arr : null;
}

export function incomingLogRowMatchesFilters(row, filters) {
  const fromRaw = String(filters.createdAtFrom ?? "").trim();
  const toRaw = String(filters.createdAtTo ?? "").trim();
  if (fromRaw || toRaw) {
    let fromMs = parseIncomingLogFilterCreatedAtBoundMs(fromRaw, "from");
    let toMs = parseIncomingLogFilterCreatedAtBoundMs(toRaw, "to");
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
  for (const key of INCOMING_LOG_COLUMN_KEYS_ORDER) {
    if (key === "createdAt") {
      continue;
    }
    if (key === "processingStatus" || key === "eventTypeCode") {
      const selected = normalizeIncomingLogMultiStringFilter(filters[key]);
      if (!selected.length) {
        continue;
      }
      const cellRaw = pickIncomingLogCellString(row, key).trim();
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
    const cellRaw = pickIncomingLogCellString(row, key).trim();
    const q = rawQ.toLowerCase();
    let cell = cellRaw.toLowerCase();
    if (key === "kafkaTopic") {
      cell =
        `${cellRaw.toLowerCase()} ${formatIncomingLogKafkaTopicForDisplay(cellRaw).toLowerCase()}`.trim();
    }
    if (!cell.includes(q)) {
      return false;
    }
  }
  return true;
}

function incomingLogSortableValue(row, sortField) {
  switch (sortField) {
    case "kafkaPartition":
    case "kafkaOffset": {
      const s = pickIncomingLogCellString(
        row,
        sortField === "kafkaPartition" ? "kafkaPartition" : "kafkaOffset"
      ).trim();
      if (!s || s === "—") {
        return null;
      }
      const n = Number(s);
      return Number.isFinite(n) ? n : s;
    }
    case "createdAt":
      return getIncomingLogRowCreatedAtMs(row);
    default:
      return pickIncomingLogCellString(row, sortField).toLowerCase();
  }
}

function compareIncomingLogValues(a, b) {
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

const INCOMING_LOG_EXPORT_PAGE_SIZE = 100;
const INCOMING_LOG_EXPORT_MAX_OFFSET_GUARD = 2_000_000;

/**
 * Все строки журнала с теми же условиями, что у {@code GET /incoming-event-log/recent} (дата, статусы и типы событий на сервере).
 * Остальные фильтры по колонкам — на клиенте.
 */
export async function fetchAllIncomingLogRowsForExport(apiBaseUrl, ncGet, createdAtOrder, filters) {
  const order = createdAtOrder === "asc" ? "asc" : "desc";
  const merged = filters == null ? {} : filters;
  const bounds = incomingLogCreatedAtFilterEpochBounds(merged);
  const pStat = incomingLogRecentApiProcessingStatusParam(merged);
  const eType = incomingLogRecentApiEventTypeCodeParam(merged);
  const all = [];
  let offset = 0;
  while (offset <= INCOMING_LOG_EXPORT_MAX_OFFSET_GUARD) {
    let path = `/incoming-event-log/recent?limit=${INCOMING_LOG_EXPORT_PAGE_SIZE}&offset=${offset}&createdAtOrder=${encodeURIComponent(order)}`;
    if (bounds.fromEpochMs != null) {
      path += `&createdAtFromEpochMs=${encodeURIComponent(String(bounds.fromEpochMs))}`;
    }
    if (bounds.toEpochMs != null) {
      path += `&createdAtToEpochMs=${encodeURIComponent(String(bounds.toEpochMs))}`;
    }
    if (pStat != null) {
      for (const s of pStat) {
        path += `&processingStatus=${encodeURIComponent(s)}`;
      }
    }
    if (eType != null) {
      for (const s of eType) {
        path += `&eventTypeCode=${encodeURIComponent(s)}`;
      }
    }
    const res = await ncGet(apiBaseUrl, path);
    let items = [];
    if (Array.isArray(res)) {
      items = res;
    } else if (res && typeof res === "object" && Array.isArray(res.items)) {
      items = res.items;
    }
    if (!Array.isArray(items) || items.length === 0) {
      break;
    }
    all.push(...items);
    if (items.length < INCOMING_LOG_EXPORT_PAGE_SIZE) {
      break;
    }
    offset += INCOMING_LOG_EXPORT_PAGE_SIZE;
  }
  return all;
}

export function sortIncomingLogRows(rows, sortRules) {
  if (!Array.isArray(rows) || rows.length <= 1 || !sortRules || sortRules.length === 0) {
    return Array.isArray(rows) ? [...rows] : [];
  }
  const rules = [...sortRules];
  return [...rows].sort((ra, rb) => {
    for (const rule of rules) {
      const va = incomingLogSortableValue(ra, rule.field);
      const vb = incomingLogSortableValue(rb, rule.field);
      const c = compareIncomingLogValues(va, vb);
      if (c !== 0) {
        return rule.direction === "DESC" ? -c : c;
      }
    }
    return 0;
  });
}

export function exportIncomingLogToXlsx(visibleColumns, sortedFilteredRows) {
  const headers = visibleColumns.map((c) => c.title);
  const keys = visibleColumns.map((c) => c.key);
  const dataRows = sortedFilteredRows.map((row) =>
    keys.map((k) => {
      if (k === "createdAt") {
        const s = pickIncomingLogCellString(row, "createdAt");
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
      if (k === "kafkaTopic") {
        return formatIncomingLogKafkaTopicForDisplay(pickIncomingLogCellString(row, "kafkaTopic"));
      }
      return pickIncomingLogCellString(row, k);
    })
  );
  const aoa = [headers, ...dataRows];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Журнал приёма");
  const pad = (n) => String(n).padStart(2, "0");
  const d = new Date();
  const fname = `Журнал приема_${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}.xlsx`;
  XLSX.writeFile(wb, fname);
}
