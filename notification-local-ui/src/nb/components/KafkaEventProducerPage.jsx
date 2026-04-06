import {
  Box,
  Button,
  Checkbox,
  DatePicker,
  Drawer,
  Input,
  Modal,
  Pagination,
  Tabs,
  Typography
} from "@nlmk/ds-2.0";
import FilterInput from "@nlmk/ds-2.0/FilterInput";
import Icon from "@nlmk/ds-2.0/Icon";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CLAIMS_ISSUES_TABLE_HEAD_TH_CLASSNAME, NB_TABLE_HEAD_CONTENT_CLASSNAME } from "../claimsTableHeadClassName";
import {
  defaultIncomingLogStatusRowColors,
  exportIncomingLogToXlsx,
  fetchAllIncomingLogRowsForExport,
  formatIncomingLogKafkaTopicForDisplay,
  incomingLogCreatedAtFilterEpochBounds,
  incomingLogProcessingStatusTitle,
  incomingLogRowStatusBackground,
  INCOMING_LOG_PROCESSING_STATUS_COLOR_KEYS,
  incomingLogRecentApiEventTypeCodeParam,
  incomingLogRecentApiProcessingStatusParam,
  incomingLogRowMatchesFilters,
  INCOMING_LOG_COLUMN_KEYS_ORDER,
  INCOMING_LOG_DEFAULT_WIDTHS,
  INCOMING_LOG_LIST_COLUMNS,
  INCOMING_LOG_PROCESSING_STATUS_FILTER_OPTIONS,
  INCOMING_LOG_SORT_FIELDS,
  makeIncomingLogStorageKeys,
  normalizeIncomingLogColumnSettingsOrder,
  normalizeIncomingLogStatusRowColors,
  normalizeIncomingLogMultiStringFilter,
  parseIncomingLogInitialFilters,
  parseStoredIncomingLogCurrentPage,
  parseStoredIncomingLogFilters,
  parseStoredIncomingLogPageSize,
  parseStoredIncomingLogSortRules,
  parseStoredJson,
  pickIncomingLogCellString,
  getIncomingLogRowCreatedAtMs,
  safeLocalStorageSetItem,
  sortIncomingLogRows
} from "../incomingLogMonitoringList.js";
import {
  defaultPreparedNotifHighlightNewRows,
  exportPreparedNotifToXlsx,
  makePreparedNotifStorageKeys,
  normalizePreparedNotifColumnSettingsOrder,
  normalizePreparedNotifHighlightNewRows,
  parsePreparedNotifInitialFilters,
  parseStoredPreparedNotifCurrentPage,
  parseStoredPreparedNotifFilters,
  parseStoredPreparedNotifPageSize,
  parseStoredPreparedNotifSortRules,
  pickPreparedNotifCellString,
  preparedNotifRowMatchesFilters,
  PREPARED_NOTIF_COLUMN_KEYS_ORDER,
  PREPARED_NOTIF_DEFAULT_WIDTHS,
  PREPARED_NOTIF_LIST_COLUMNS,
  PREPARED_NOTIF_SORT_FIELDS,
  PREPARED_NOTIF_STATUS_FILTER_OPTIONS,
  sortPreparedNotifRows
} from "../preparedNotificationsMonitoringList.js";
import {
  fitListColumnsToTargetWidth,
  getListTableColumnAlignTargetWidth,
  LIST_TABLE_COLUMN_ALIGN_OUTER_INSET_PX,
  MIN_COLUMN_WIDTH
} from "../listColumnFit";
import { ncGet, ncSend } from "../notificationConstructorApi";
import {
  IconAlignColumns,
  IconCheck,
  IconClearFilter,
  IconClose,
  IconDownload,
  IconRefresh,
  IconSettings,
  IconSliders,
  IconTrash
} from "./AppIcons";
import FormListLoadingCell from "./FormListLoadingCell.jsx";
import GridTruncatedCell from "./GridTruncatedCell.jsx";
import MonitoringIncomingLogRetentionModal from "./MonitoringIncomingLogRetentionModal.jsx";
import NbFilterCheckboxMultiSelect from "./NbFilterCheckboxMultiSelect.jsx";
import NbFilterLikeResetIconButton from "./NbFilterLikeResetIconButton.jsx";
import NbSimpleSelect from "./NbSimpleSelect.jsx";
import TableColumnSettingsPanel from "./TableColumnSettingsPanel.jsx";

const MONITORING_TAB = {
  TOPIC: "topic",
  INCOMING_LOG: "incomingLog",
  NOTIFICATIONS: "notifications"
};

/** Совпадает с max limit (на страницу) в NotificationSchemaRepository.listRecentIncomingEventLogs */
const INCOMING_LOG_PAGE_MAX = 100;
const INCOMING_LOG_PAGE_SIZES = [20, 30, 50, 100];
const INCOMING_LOG_POLL_MS = 5000;
const INCOMING_LOG_TABLE_MIN_LAYOUT_PX = 1020;
const INCOMING_LOG_DEFAULT_STATUS_ROW_COLORS = defaultIncomingLogStatusRowColors();

/** Совпадает с max limit в NotificationSchemaRepository.listRecentPreparedNotifications */
const PREPARED_NOTIFICATION_FETCH_LIMIT = 200;
const PREPARED_NOTIFICATION_PAGE_SIZES = [20, 30, 50, 100];
const PREPARED_NOTIFICATION_POLL_MS = 5000;
const PREPARED_NOTIFICATION_TABLE_MIN_LAYOUT_PX = 1020;

const PREPARED_NOTIF_CARD_TAB = {
  REGISTRATION: "registration",
  CONTENT: "content",
  ATTRIBUTES: "attributes"
};

const INCOMING_LOG_DETAIL_TAB = {
  REGISTRATION: "registration",
  DESCRIPTION: "description",
  NOTIFICATION: "notification"
};

/** GET-параметры HashRouter: открытие карточки по прямой ссылке. */
const MONITORING_URL_INCOMING_LOG_ID = "incomingEventLogId";
const MONITORING_URL_PREPARED_NOTIF_ID = "preparedNotificationId";

/** Таблица «Получатели» на вкладке «Уведомление» карточки журнала приёма: ширины колонок в localStorage. */
const INCOMING_LOG_PREPARED_RECIPIENTS_WIDTHS_STORAGE_KEY =
  "nb.monitoring.incomingLogPreparedRecipients.columnWidths.v1";
const INCOMING_LOG_PREPARED_RECIPIENTS_COLUMNS = [
  { key: "channel", title: "Канал" },
  { key: "address", title: "Адрес" },
  { key: "sortOrder", title: "Порядок" },
  { key: "status", title: "Статус" }
];
const INCOMING_LOG_PREPARED_RECIPIENTS_COL_KEYS = INCOMING_LOG_PREPARED_RECIPIENTS_COLUMNS.map((c) => c.key);
const INCOMING_LOG_PREPARED_RECIPIENTS_DEFAULT_WIDTHS = {
  channel: 148,
  address: 360,
  sortOrder: 100,
  status: 132
};

function parseIncomingLogPreparedRecipientsColWidths() {
  const base = { ...INCOMING_LOG_PREPARED_RECIPIENTS_DEFAULT_WIDTHS };
  try {
    const raw = window.localStorage.getItem(INCOMING_LOG_PREPARED_RECIPIENTS_WIDTHS_STORAGE_KEY);
    if (raw == null || raw === "") {
      return base;
    }
    const p = JSON.parse(raw);
    if (!p || typeof p !== "object") {
      return base;
    }
    const out = { ...base };
    for (const key of INCOMING_LOG_PREPARED_RECIPIENTS_COL_KEYS) {
      const n = Number(p[key]);
      if (Number.isFinite(n) && n >= MIN_COLUMN_WIDTH) {
        out[key] = Math.round(n);
      }
    }
    return out;
  } catch {
    return base;
  }
}

/** Совпадает с лимитом backend peek (max 200). */
const TOPIC_FETCH_LIMIT = 200;

const TOPIC_POLL_MS = 2800;

/** Доли ширины таблицы (сумма 100). Порядок: партиция, offset, время, тип события, ключ, значение. */
const DEFAULT_TOPIC_COL_PCT = [8, 9, 11, 14, 14, 44];

const TOPIC_TABLE_PAGE_SIZES = [20, 30, 50, 100];

/** Минимальная ширина раскладки таблицы сообщений (согласована с CSS). При открытой карточке ширина фиксируется в px и не сжимается. */
const KAFKA_TOPIC_TABLE_MIN_LAYOUT_PX = 1120;

/** Как `transition` у split-view / `.report-card-panel` (см. --report-card-slide-duration на `.nb-monitoring-topic-split`). */
const KAFKA_TOPIC_DETAIL_CLOSE_TRANSITION_MS = 320;

const KAFKA_TOPIC_TABLE_LS_PREFIX = "nb.monitoring.kafkaTopicTable.v1.";

function topicTableStorageKey(apiBaseUrl) {
  return `${KAFKA_TOPIC_TABLE_LS_PREFIX}${String(apiBaseUrl ?? "")
    .replace(/\/$/, "")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .slice(-100)}`;
}

function normalizeStoredTopicColPct(raw) {
  if (!Array.isArray(raw) || raw.length !== 6) {
    return null;
  }
  const nums = raw.map((x) => Number(x));
  if (nums.some((n) => !Number.isFinite(n) || n < 3)) {
    return null;
  }
  const sum = nums.reduce((a, b) => a + b, 0);
  if (sum <= 0) {
    return null;
  }
  if (Math.abs(sum - 100) > 1.5) {
    return nums.map((n) => Number(((n / sum) * 100).toFixed(2)));
  }
  return nums;
}

function parsePersistedTopicTable(raw) {
  if (raw == null || raw === "") {
    return null;
  }
  try {
    const p = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!p || typeof p !== "object") {
      return null;
    }
    const out = {};
    const col = normalizeStoredTopicColPct(p.topicColPct);
    if (col) {
      out.topicColPct = col;
    }
    if (typeof p.filterMessageDateFrom === "string") {
      out.filterMessageDateFrom = p.filterMessageDateFrom;
    }
    if (typeof p.filterMessageDateTo === "string") {
      out.filterMessageDateTo = p.filterMessageDateTo;
    }
    if (typeof p.filterMessageDate === "string" && p.filterMessageDate.trim()) {
      const legacy = p.filterMessageDate.trim();
      if (out.filterMessageDateFrom === undefined && out.filterMessageDateTo === undefined) {
        out.filterMessageDateFrom = legacy;
        out.filterMessageDateTo = legacy;
      }
    }
    if (Array.isArray(p.filterEventTypeCodes)) {
      out.filterEventTypeCodes = p.filterEventTypeCodes.map((x) => String(x ?? "").trim()).filter(Boolean);
    } else if (typeof p.filterEventTypeCode === "string" && p.filterEventTypeCode.trim()) {
      out.filterEventTypeCodes = [p.filterEventTypeCode.trim()];
    }
    if (typeof p.pageSize === "number" && TOPIC_TABLE_PAGE_SIZES.includes(p.pageSize)) {
      out.pageSize = p.pageSize;
    }
    return Object.keys(out).length ? out : null;
  } catch {
    return null;
  }
}

function topicMessageRowKey(row) {
  return `${row.partition}:${row.offset}`;
}

/** Отдельный компонент на каждую таблицу: нельзя переиспользовать один JSX-элемент <colgroup> в двух <table> — колонки теряются. */
function KafkaTopicMessagesColgroup({ pctArr, layoutWidthPx }) {
  return (
    <colgroup>
      {pctArr.map((pct, i) => {
        const frozenW = layoutWidthPx;
        const cw = frozenW != null ? `${Math.round((pct / 100) * frozenW)}px` : null;
        return (
          <col
            key={i}
            style={
              cw != null ? { width: cw, minWidth: cw, maxWidth: cw } : { width: `${pct}%` }
            }
          />
        );
      })}
    </colgroup>
  );
}

/**
 * Рекурсивно: строки, похожие на JSON-объект/массив, заменяются распарсенным значением
 * (корень сообщения, вложенное поле `value`, и т.д.).
 */
function normalizeKafkaJsonForPretty(node, depth = 0, maxDepth = 12) {
  if (depth > maxDepth) {
    return node;
  }
  if (node === null || typeof node === "boolean" || typeof node === "number") {
    return node;
  }
  if (typeof node === "string") {
    const t = node.trim();
    if (!t) {
      return node;
    }
    const c = t.charCodeAt(0);
    if (c !== 0x7b && c !== 0x5b) {
      return node;
    }
    try {
      return normalizeKafkaJsonForPretty(JSON.parse(t), depth + 1, maxDepth);
    } catch {
      return node;
    }
  }
  if (Array.isArray(node)) {
    return node.map((item) => normalizeKafkaJsonForPretty(item, depth + 1, maxDepth));
  }
  const out = {};
  for (const [k, v] of Object.entries(node)) {
    out[k] = normalizeKafkaJsonForPretty(v, depth + 1, maxDepth);
  }
  return out;
}

/** Парсит значение сообщения и отдаёт многострочный JSON для модалки / грида. */
function formatKafkaValueForModal(raw) {
  const s = raw == null ? "" : String(raw);
  const trimmed = s.trim();
  if (!trimmed) {
    return { body: "(пусто)", isJson: false };
  }
  try {
    const parsed = JSON.parse(trimmed);
    const node = normalizeKafkaJsonForPretty(parsed, 0, 12);
    return { body: JSON.stringify(node, null, 2), isJson: true };
  } catch {
    return { body: s, isJson: false };
  }
}

function prettyKafkaValueForGrid(raw) {
  const s = raw == null ? "" : String(raw);
  const trimmed = s.trim();
  if (!trimmed) {
    return "";
  }
  try {
    const parsed = JSON.parse(trimmed);
    const node = normalizeKafkaJsonForPretty(parsed, 0, 12);
    return JSON.stringify(node, null, 2);
  } catch {
    return s;
  }
}

function looksLikeJsonText(t) {
  const s = String(t).trimStart();
  return s.startsWith("{") || s.startsWith("[");
}

/** Раскрытие JSON в строках — аналог drillStringJsonLayers на бэкенде Kafka. */
function drillStringJsonLayers(node) {
  let cur = node;
  while (cur != null && typeof cur === "string") {
    const t = cur.trim();
    if (!t || !looksLikeJsonText(t)) {
      break;
    }
    try {
      cur = JSON.parse(t);
    } catch {
      break;
    }
  }
  return cur;
}

function resolveKafkaSyncPathParts(cur, parts, idx) {
  if (idx >= parts.length) {
    return drillStringJsonLayers(cur);
  }
  cur = drillStringJsonLayers(cur);
  if (cur == null) {
    return undefined;
  }
  const key = parts[idx];
  if (typeof cur === "object" && cur !== null && !Array.isArray(cur)) {
    return resolveKafkaSyncPathParts(cur[key], parts, idx + 1);
  }
  if (Array.isArray(cur)) {
    for (const el of cur) {
      const hit = resolveKafkaSyncPathParts(el, parts, idx);
      if (hit !== undefined && hit !== null) {
        return hit;
      }
    }
    return undefined;
  }
  return undefined;
}

/** Dot-путь в теле сообщения Kafka — аналог resolveKafkaSyncPath на бэкенде. */
function resolveKafkaSyncPathFromMessageValue(rawMessageValue, dotPath) {
  if (rawMessageValue == null || !String(dotPath ?? "").trim()) {
    return undefined;
  }
  const parts = String(dotPath)
    .split(".")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!parts.length) {
    return undefined;
  }
  let root;
  try {
    const s = String(rawMessageValue).trim();
    if (!s) {
      return undefined;
    }
    root = JSON.parse(s);
  } catch {
    return undefined;
  }
  root = normalizeKafkaJsonForPretty(root, 0, 12);
  return resolveKafkaSyncPathParts(root, parts, 0);
}

/** Варианты имени поля: имя столбца БД и ключ в JSON топика могут различаться (snake_case / camelCase / и т.д.). */
function segmentKeyNamingVariants(seg) {
  const s = String(seg ?? "").trim();
  if (!s) {
    return [];
  }
  const out = [];
  const add = (x) => {
    const t = String(x ?? "").trim();
    if (t && !out.includes(t)) {
      out.push(t);
    }
  };
  add(s);
  if (s.includes("_")) {
    const camel = s.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
    add(camel);
    if (camel.length > 0) {
      add(camel.charAt(0).toUpperCase() + camel.slice(1));
    }
  }
  const snake = s
    .replace(/([a-z\d])([A-Z])/g, "$1_$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
    .toLowerCase();
  add(snake);
  add(s.toLowerCase());
  return out;
}

/** Список dot-путей: сначала как в настройках, затем с альтернативным последним сегментом. */
function eventTypeFieldDotPathCandidates(primaryDotPath) {
  const raw = String(primaryDotPath ?? "").trim();
  if (!raw) {
    return [];
  }
  const parts = raw.split(".").map((p) => p.trim()).filter(Boolean);
  if (!parts.length) {
    return [];
  }
  const lastSeg = parts[parts.length - 1];
  const prefix = parts.length > 1 ? `${parts.slice(0, -1).join(".")}.` : "";
  const ordered = [];
  const seen = new Set();
  const push = (path) => {
    const p = String(path).trim();
    if (!p || seen.has(p)) {
      return;
    }
    seen.add(p);
    ordered.push(p);
  };
  push(raw);
  for (const v of segmentKeyNamingVariants(lastSeg)) {
    if (v === lastSeg) {
      continue;
    }
    push(prefix + v);
  }
  return ordered;
}

function extractMessageEventTypeCodeAtPath(rawValue, dotPath) {
  const n = resolveKafkaSyncPathFromMessageValue(rawValue, dotPath);
  if (n == null) {
    return "";
  }
  if (typeof n === "string") {
    return n.trim();
  }
  if (typeof n === "number" || typeof n === "boolean") {
    return String(n);
  }
  return "";
}

/** Код типа события: перебор путей, если имя в топике не совпадает с полем из настроек (типично для источника «таблица БД»). */
function extractMessageEventTypeCode(rawValue, primaryDotPath) {
  for (const path of eventTypeFieldDotPathCandidates(primaryDotPath)) {
    const code = extractMessageEventTypeCodeAtPath(rawValue, path);
    if (code) {
      return code;
    }
  }
  return "";
}

function normalizeEventTypeOptionsLocal(rawItems) {
  if (!Array.isArray(rawItems)) {
    return [];
  }
  const out = [];
  for (const row of rawItems) {
    const id = String(row?.id ?? "").trim();
    const code = String(row?.code ?? "").trim();
    if (!id || !code) {
      continue;
    }
    const name = String(row?.name ?? "").trim() || code;
    out.push({ id, code, name });
  }
  out.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  return out;
}

function incomingLogLocalDateToYyyyMmDd(d) {
  if (d == null || !(d instanceof Date) || Number.isNaN(d.getTime())) {
    return "";
  }
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function incomingLogYyyyMmDdToLocalDate(s) {
  const t = String(s ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) {
    return undefined;
  }
  const [y, mo, d] = t.split("-").map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(mo) || !Number.isFinite(d)) {
    return undefined;
  }
  const dt = new Date(y, mo - 1, d);
  return Number.isNaN(dt.getTime()) ? undefined : dt;
}

function formatMonitoringDateTime(raw) {
  if (raw == null || raw === "") {
    return "—";
  }
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return new Date(raw).toLocaleString();
  }
  const s = String(raw).trim();
  if (!s) {
    return "—";
  }
  const ms = Date.parse(s);
  if (!Number.isNaN(ms)) {
    return new Date(ms).toLocaleString();
  }
  return s;
}

function IncomingLogListColgroup({ columns, columnWidths }) {
  return (
    <colgroup>
      {columns.map((column) => {
        const w =
          Number(columnWidths[column.key] ?? INCOMING_LOG_DEFAULT_WIDTHS[column.key]) || MIN_COLUMN_WIDTH;
        return (
          <col
            key={`il-cg-${column.key}`}
            style={{
              width: `${w}px`,
              minWidth: `${w}px`,
              maxWidth: `${w}px`
            }}
          />
        );
      })}
    </colgroup>
  );
}

function PreparedNotifListColgroup({ columns, columnWidths }) {
  return (
    <colgroup>
      {columns.map((column) => {
        const w =
          Number(columnWidths[column.key] ?? PREPARED_NOTIF_DEFAULT_WIDTHS[column.key]) || MIN_COLUMN_WIDTH;
        return (
          <col
            key={`pn-cg-${column.key}`}
            style={{
              width: `${w}px`,
              minWidth: `${w}px`,
              maxWidth: `${w}px`
            }}
          />
        );
      })}
    </colgroup>
  );
}

/** Мс времени сообщения Kafka (как у «Создано» в журнале: секунды → *1000). */
function messageTimestampMs(ts) {
  if (typeof ts !== "number" || !Number.isFinite(ts) || ts <= 0) {
    return null;
  }
  return ts < 1e12 ? ts * 1000 : ts;
}

function messageTimestampLocalDateKey(ts) {
  const ms = messageTimestampMs(ts);
  if (ms == null) {
    return "";
  }
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

const HTTP_ERROR_GENERIC = new Set(["Bad Request", "Unauthorized", "Forbidden", "Not Found"]);

async function readHttpErrorMessage(res) {
  const text = await res.text();
  try {
    const j = JSON.parse(text);
    if (j && typeof j === "object") {
      for (const key of ["message", "detail", "title", "error"]) {
        const v = j[key];
        if (typeof v === "string" && v.trim() && !HTTP_ERROR_GENERIC.has(v.trim())) {
          return v.trim();
        }
      }
    }
  } catch {
    //
  }
  return text.trim() || `HTTP ${res.status}`;
}

/** Хост из одного элемента bootstrap (учёт scheme, [ipv6]:port). */
function parseKafkaBootstrapHost(segment) {
  let s = String(segment ?? "").trim();
  if (!s) {
    return null;
  }
  const scheme = s.indexOf("://");
  if (scheme >= 0) {
    s = s.substring(scheme + 3).trim();
  }
  let host;
  if (s.startsWith("[")) {
    const close = s.indexOf("]");
    host = close > 1 ? s.slice(1, close).trim() : s;
  } else {
    const colon = s.lastIndexOf(":");
    host = colon > 0 ? s.slice(0, colon).trim() : s.trim();
  }
  return host || null;
}

/**
 * Кнопка «Запуск» у таблицы — только если все узлы bootstrap указывают на localhost или 127.0.0.1.
 */
function isStrictLoopbackKafkaBootstrap(bootstrapServers) {
  const raw = String(bootstrapServers ?? "").trim();
  if (!raw) {
    return false;
  }
  let any = false;
  for (const part of raw.split(",")) {
    const host = parseKafkaBootstrapHost(part);
    if (!host) {
      continue;
    }
    any = true;
    const h = host.toLowerCase();
    if (h !== "localhost" && h !== "127.0.0.1") {
      return false;
    }
  }
  return any;
}

export default function KafkaEventProducerPage({
  apiBaseUrl,
  isDarkThemeEnabled,
  showSystemErrorToast,
  showSystemSuccessToast = () => {}
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [intervalSeconds, setIntervalSeconds] = useState(10);
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(false);
  const [pollError, setPollError] = useState("");
  const [topicRows, setTopicRows] = useState([]);
  const [messagesError, setMessagesError] = useState("");
  const [topicLoading, setTopicLoading] = useState(true);
  const [pageSize, setPageSize] = useState(20);
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedMessageKey, setSelectedMessageKey] = useState(null);
  const [pendingTopicClear, setPendingTopicClear] = useState(false);
  const [clearingTopic, setClearingTopic] = useState(false);
  const [pendingKafkaProfileSwitch, setPendingKafkaProfileSwitch] = useState(null);
  const [valueModalRow, setValueModalRow] = useState(null);
  /** split-view + класс open у aside: отдельно от строки, чтобы при закрытии анимация шла с контентом в DOM (как cardOpen в DEP). */
  const [topicMessageDetailLayoutOpen, setTopicMessageDetailLayoutOpen] = useState(false);
  const [monitoringTab, setMonitoringTab] = useState(MONITORING_TAB.TOPIC);
  const goMonitoringTab = useCallback(
    (tab) => {
      setSearchParams(
        (prev) => {
          const n = new URLSearchParams(prev);
          if (tab !== MONITORING_TAB.INCOMING_LOG) {
            n.delete(MONITORING_URL_INCOMING_LOG_ID);
          }
          if (tab !== MONITORING_TAB.NOTIFICATIONS) {
            n.delete(MONITORING_URL_PREPARED_NOTIF_ID);
          }
          return n;
        },
        { replace: true }
      );
      setMonitoringTab(tab);
    },
    [setSearchParams]
  );
  const [topicProducerDrawerOpen, setTopicProducerDrawerOpen] = useState(false);
  const topicDetailCloseTimerRef = useRef(null);

  const [incomingLogRows, setIncomingLogRows] = useState([]);
  const [incomingLogTotalRowCount, setIncomingLogTotalRowCount] = useState(0);
  const [incomingLogLoading, setIncomingLogLoading] = useState(false);
  const [incomingLogError, setIncomingLogError] = useState("");
  const [incomingLogPageSize, setIncomingLogPageSize] = useState(20);
  const [incomingLogPage, setIncomingLogPage] = useState(1);
  const incomingLogPageRef = useRef(1);
  const incomingLogPageSizeRef = useRef(20);
  /** null — вкладка «Журнал приёма» не активна или ещё не заходили; не-null — сессия на вкладке (без мигания при смене страницы). */
  const incomingLogTabSessionRef = useRef(null);
  /** Сброс страницы при смене debounced-фильтров без ложного срабатывания при гидрации из LS / смене apiBaseUrl. */
  const incomingLogDebouncedFiltersJsonRef = useRef("");
  incomingLogPageRef.current = incomingLogPage;
  incomingLogPageSizeRef.current = incomingLogPageSize;
  const [selectedIncomingLogId, setSelectedIncomingLogId] = useState(null);
  const [incomingLogDetailOpen, setIncomingLogDetailOpen] = useState(false);
  const [incomingLogDetail, setIncomingLogDetail] = useState(null);
  const [incomingLogDetailLoading, setIncomingLogDetailLoading] = useState(false);
  const [incomingLogReprocessBusy, setIncomingLogReprocessBusy] = useState(false);
  const [incomingLogDetailTab, setIncomingLogDetailTab] = useState(INCOMING_LOG_DETAIL_TAB.REGISTRATION);
  const [incomingLogLinkedPrepared, setIncomingLogLinkedPrepared] = useState(null);
  const [incomingLogLinkedPreparedLoading, setIncomingLogLinkedPreparedLoading] = useState(false);
  const [incomingLogCommentDraft, setIncomingLogCommentDraft] = useState("");
  const [incomingLogCommentSaving, setIncomingLogCommentSaving] = useState(false);
  const [incomingLogPayloadErrorSplitPct, setIncomingLogPayloadErrorSplitPct] = useState(50);
  const incomingLogPayloadErrorSplitPctRef = useRef(50);
  const incomingLogPayloadErrorSplitHostRef = useRef(null);
  const [incomingLogPayloadErrorSplitDragging, setIncomingLogPayloadErrorSplitDragging] = useState(false);
  const [incomingLogNotifBodyModalOpen, setIncomingLogNotifBodyModalOpen] = useState(false);
  const [incomingLogExportBusy, setIncomingLogExportBusy] = useState(false);
  const [incomingLogTableLayoutWidthPx, setIncomingLogTableLayoutWidthPx] = useState(null);
  const [incomingLogPreparedRecipientsColWidths, setIncomingLogPreparedRecipientsColWidths] = useState(
    parseIncomingLogPreparedRecipientsColWidths
  );
  const incomingLogDetailCloseTimerRef = useRef(null);
  /** Счётчик запросов детализации журнала: отбрасывать ответы не для последнего выбранного id. */
  const incomingLogDetailFetchSeqRef = useRef(0);
  /** Пока true — не открывать карточку журнала из URL (иначе гонка: query ещё со старым id после закрытия). */
  const incomingLogSuppressUrlOpenRef = useRef(false);
  /**
   * После клика по строке {@code setSearchParams} обновляет query не в том же кадре, что state — эффект синхронизации
   * мог прочитать старый id и вызвать open со старой записью. Держим «целевой» id, пока query не совпадёт.
   */
  const incomingLogUrlPendingIdRef = useRef(null);
  const incomingLogTableRef = useRef(null);
  const incomingLogTableScrollRef = useRef(null);
  const incomingLogTableWrapperRef = useRef(null);
  const incomingLogListOuterXRef = useRef(null);
  const incomingLogListHeadTableRef = useRef(null);
  const incomingLogColumnResizeRef = useRef(null);
  const incomingLogColumnWidthsRef = useRef({ ...INCOMING_LOG_DEFAULT_WIDTHS });
  const incomingLogVisibleDataColumnsRef = useRef(INCOMING_LOG_LIST_COLUMNS);
  const incomingLogPreparedRecipientsColWidthsRef = useRef(incomingLogPreparedRecipientsColWidths);
  const incomingLogPreparedRecipientsPairResizeRef = useRef(null);
  const incomingLogPreparedRecipientsTableWrapRef = useRef(null);

  const incomingLogStorageKeys = useMemo(() => makeIncomingLogStorageKeys(apiBaseUrl), [apiBaseUrl]);

  const [incomingLogFilters, setIncomingLogFilters] = useState(() =>
    parseIncomingLogInitialFilters(INCOMING_LOG_COLUMN_KEYS_ORDER)
  );
  const [incomingLogDebouncedFilters, setIncomingLogDebouncedFilters] = useState(() =>
    parseIncomingLogInitialFilters(INCOMING_LOG_COLUMN_KEYS_ORDER)
  );
  const [incomingLogSortRules, setIncomingLogSortRules] = useState(() => []);
  const incomingLogSortRulesRef = useRef([]);
  incomingLogSortRulesRef.current = incomingLogSortRules;
  const [incomingLogColumnWidths, setIncomingLogColumnWidths] = useState(() => ({ ...INCOMING_LOG_DEFAULT_WIDTHS }));
  const [incomingLogColumnSettings, setIncomingLogColumnSettings] = useState(() =>
    normalizeIncomingLogColumnSettingsOrder(null)
  );
  const [isIncomingLogColumnSettingsOpen, setIsIncomingLogColumnSettingsOpen] = useState(false);
  const [incomingLogStatusRowColors, setIncomingLogStatusRowColors] = useState(() =>
    defaultIncomingLogStatusRowColors()
  );
  const [incomingLogStatusRowColorsDraft, setIncomingLogStatusRowColorsDraft] = useState(() =>
    defaultIncomingLogStatusRowColors()
  );
  const [isIncomingLogRetentionOpen, setIsIncomingLogRetentionOpen] = useState(false);

  const [preparedNotifRows, setPreparedNotifRows] = useState([]);
  const [preparedNotifLoading, setPreparedNotifLoading] = useState(false);
  const [preparedNotifError, setPreparedNotifError] = useState("");
  const [preparedNotifPageSize, setPreparedNotifPageSize] = useState(20);
  const [preparedNotifPage, setPreparedNotifPage] = useState(1);
  const [selectedPreparedNotifId, setSelectedPreparedNotifId] = useState(null);
  const [preparedNotifDetailOpen, setPreparedNotifDetailOpen] = useState(false);
  const [preparedNotifDetail, setPreparedNotifDetail] = useState(null);
  const [preparedNotifDetailLoading, setPreparedNotifDetailLoading] = useState(false);
  const [preparedNotifTableLayoutWidthPx, setPreparedNotifTableLayoutWidthPx] = useState(null);
  const preparedNotifDetailCloseTimerRef = useRef(null);
  /** Счётчик запросов карточки уведомления — то же, что для журнала (гонка при быстром переключении строк). */
  const preparedNotifDetailFetchSeqRef = useRef(0);
  /** Пока true — не открывать карточку уведомления из URL (гонка query после закрытия). */
  const preparedNotifSuppressUrlOpenRef = useRef(false);
  const preparedNotifUrlPendingIdRef = useRef(null);
  const preparedNotifTableRef = useRef(null);
  const preparedNotifTableScrollRef = useRef(null);
  const [preparedNotifCardTab, setPreparedNotifCardTab] = useState(PREPARED_NOTIF_CARD_TAB.REGISTRATION);
  const [preparedNotifNotifBodyModalOpen, setPreparedNotifNotifBodyModalOpen] = useState(false);
  const preparedNotifRecipientsTableWrapRef = useRef(null);

  const preparedNotifStorageKeys = useMemo(() => makePreparedNotifStorageKeys(apiBaseUrl), [apiBaseUrl]);
  const preparedNotifDebouncedFiltersJsonRef = useRef("");
  const [preparedNotifFilters, setPreparedNotifFilters] = useState(() => parsePreparedNotifInitialFilters());
  const [preparedNotifDebouncedFilters, setPreparedNotifDebouncedFilters] = useState(() =>
    parsePreparedNotifInitialFilters()
  );
  const [preparedNotifSortRules, setPreparedNotifSortRules] = useState(() => []);
  const preparedNotifSortRulesRef = useRef([]);
  preparedNotifSortRulesRef.current = preparedNotifSortRules;
  const [preparedNotifColumnWidths, setPreparedNotifColumnWidths] = useState(() => ({
    ...PREPARED_NOTIF_DEFAULT_WIDTHS
  }));
  const [preparedNotifColumnSettings, setPreparedNotifColumnSettings] = useState(() =>
    normalizePreparedNotifColumnSettingsOrder(null)
  );
  const [isPreparedNotifColumnSettingsOpen, setIsPreparedNotifColumnSettingsOpen] = useState(false);
  const [preparedNotifHighlightNewRows, setPreparedNotifHighlightNewRows] = useState(() =>
    defaultPreparedNotifHighlightNewRows()
  );
  const [preparedNotifHighlightNewRowsDraft, setPreparedNotifHighlightNewRowsDraft] = useState(() =>
    defaultPreparedNotifHighlightNewRows()
  );
  const [preparedNotifHighlightSyncMs, setPreparedNotifHighlightSyncMs] = useState(null);
  const preparedNotifHighlightInitRef = useRef(false);
  const [preparedNotifExportBusy, setPreparedNotifExportBusy] = useState(false);
  const preparedNotifListOuterXRef = useRef(null);
  const preparedNotifListHeadTableRef = useRef(null);
  const preparedNotifTableWrapperRef = useRef(null);
  const preparedNotifColumnResizeRef = useRef(null);
  const preparedNotifColumnWidthsRef = useRef({ ...PREPARED_NOTIF_DEFAULT_WIDTHS });
  const preparedNotifVisibleDataColumnsRef = useRef(PREPARED_NOTIF_LIST_COLUMNS);

  useEffect(() => {
    setPreparedNotifCardTab(PREPARED_NOTIF_CARD_TAB.REGISTRATION);
  }, [selectedPreparedNotifId]);

  useEffect(() => {
    incomingLogPayloadErrorSplitPctRef.current = incomingLogPayloadErrorSplitPct;
  }, [incomingLogPayloadErrorSplitPct]);

  const incomingLogDescriptionErrorTrimmed = useMemo(() => {
    if (!incomingLogDetail) {
      return "";
    }
    return String(
      incomingLogDetail.errorText ?? incomingLogDetail.error_text ?? ""
    ).trim();
  }, [incomingLogDetail]);

  const incomingLogDescriptionHasError = incomingLogDescriptionErrorTrimmed.length > 0;

  useEffect(() => {
    setIncomingLogDetailTab(INCOMING_LOG_DETAIL_TAB.REGISTRATION);
  }, [selectedIncomingLogId]);

  useEffect(() => {
    if (incomingLogDetailTab !== INCOMING_LOG_DETAIL_TAB.NOTIFICATION) {
      return;
    }
    const prepId = String(
      incomingLogDetail?.preparedNotificationId ?? incomingLogDetail?.prepared_notification_id ?? ""
    ).trim();
    if (!prepId) {
      setIncomingLogDetailTab(INCOMING_LOG_DETAIL_TAB.REGISTRATION);
    }
  }, [incomingLogDetail, incomingLogDetailTab]);

  useEffect(() => {
    const sk = incomingLogStorageKeys;
    incomingLogDebouncedFiltersJsonRef.current = "";
    setIncomingLogFilters(parseStoredIncomingLogFilters(sk.filters, INCOMING_LOG_COLUMN_KEYS_ORDER));
    setIncomingLogDebouncedFilters(parseStoredIncomingLogFilters(sk.filters, INCOMING_LOG_COLUMN_KEYS_ORDER));
    setIncomingLogSortRules(parseStoredIncomingLogSortRules(sk.sortRules));
    const stored = parseStoredJson(sk.widths, null);
    const merged = { ...INCOMING_LOG_DEFAULT_WIDTHS };
    if (stored && typeof stored === "object" && !Array.isArray(stored)) {
      for (const k of INCOMING_LOG_COLUMN_KEYS_ORDER) {
        const w = Number(stored[k]);
        if (Number.isFinite(w) && w >= MIN_COLUMN_WIDTH) {
          merged[k] = Math.round(w);
        }
      }
    }
    setIncomingLogColumnWidths(merged);
    setIncomingLogColumnSettings(normalizeIncomingLogColumnSettingsOrder(parseStoredJson(sk.columnSettings, null)));
    setIncomingLogStatusRowColors(normalizeIncomingLogStatusRowColors(parseStoredJson(sk.statusRowColors, null)));
    setIncomingLogPageSize(parseStoredIncomingLogPageSize(sk.pageSize));
    setIncomingLogPage(parseStoredIncomingLogCurrentPage(sk.currentPage));
  }, [incomingLogStorageKeys]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setIncomingLogDebouncedFilters((prev) => {
        if (JSON.stringify(prev) === JSON.stringify(incomingLogFilters)) {
          return prev;
        }
        return incomingLogFilters;
      });
    }, 320);
    return () => window.clearTimeout(t);
  }, [incomingLogFilters]);

  useEffect(() => {
    const json = JSON.stringify(incomingLogDebouncedFilters);
    if (incomingLogDebouncedFiltersJsonRef.current === "") {
      incomingLogDebouncedFiltersJsonRef.current = json;
      return;
    }
    if (incomingLogDebouncedFiltersJsonRef.current !== json) {
      incomingLogDebouncedFiltersJsonRef.current = json;
      setIncomingLogPage(1);
    }
  }, [incomingLogDebouncedFilters]);

  useEffect(() => {
    safeLocalStorageSetItem(incomingLogStorageKeys.filters, JSON.stringify(incomingLogFilters));
  }, [incomingLogStorageKeys.filters, incomingLogFilters]);

  useEffect(() => {
    safeLocalStorageSetItem(incomingLogStorageKeys.widths, JSON.stringify(incomingLogColumnWidths));
  }, [incomingLogStorageKeys.widths, incomingLogColumnWidths]);

  useEffect(() => {
    safeLocalStorageSetItem(incomingLogStorageKeys.columnSettings, JSON.stringify(incomingLogColumnSettings));
  }, [incomingLogStorageKeys.columnSettings, incomingLogColumnSettings]);

  useEffect(() => {
    safeLocalStorageSetItem(
      incomingLogStorageKeys.statusRowColors,
      JSON.stringify(incomingLogStatusRowColors)
    );
  }, [incomingLogStorageKeys.statusRowColors, incomingLogStatusRowColors]);

  useEffect(() => {
    if (!isIncomingLogColumnSettingsOpen) {
      return;
    }
    setIncomingLogStatusRowColorsDraft(normalizeIncomingLogStatusRowColors(incomingLogStatusRowColors));
  }, [isIncomingLogColumnSettingsOpen, incomingLogStatusRowColors]);

  useEffect(() => {
    safeLocalStorageSetItem(incomingLogStorageKeys.sortRules, JSON.stringify(incomingLogSortRules));
  }, [incomingLogStorageKeys.sortRules, incomingLogSortRules]);

  useEffect(() => {
    safeLocalStorageSetItem(incomingLogStorageKeys.pageSize, String(incomingLogPageSize));
  }, [incomingLogStorageKeys.pageSize, incomingLogPageSize]);

  useEffect(() => {
    safeLocalStorageSetItem(incomingLogStorageKeys.currentPage, String(incomingLogPage));
  }, [incomingLogStorageKeys.currentPage, incomingLogPage]);

  useEffect(() => {
    const sk = preparedNotifStorageKeys;
    preparedNotifDebouncedFiltersJsonRef.current = "";
    const filt = parseStoredPreparedNotifFilters(sk.filters);
    setPreparedNotifFilters(filt);
    setPreparedNotifDebouncedFilters(filt);
    setPreparedNotifSortRules(parseStoredPreparedNotifSortRules(sk.sortRules));
    const storedW = parseStoredJson(sk.widths, null);
    const mergedW = { ...PREPARED_NOTIF_DEFAULT_WIDTHS };
    if (storedW && typeof storedW === "object" && !Array.isArray(storedW)) {
      for (const k of PREPARED_NOTIF_COLUMN_KEYS_ORDER) {
        const w = Number(storedW[k]);
        if (Number.isFinite(w) && w >= MIN_COLUMN_WIDTH) {
          mergedW[k] = Math.round(w);
        }
      }
    }
    setPreparedNotifColumnWidths(mergedW);
    setPreparedNotifColumnSettings(normalizePreparedNotifColumnSettingsOrder(parseStoredJson(sk.columnSettings, null)));
    setPreparedNotifHighlightNewRows(normalizePreparedNotifHighlightNewRows(parseStoredJson(sk.highlightNewRows, null)));
    setPreparedNotifPageSize(parseStoredPreparedNotifPageSize(sk.pageSize));
    setPreparedNotifPage(parseStoredPreparedNotifCurrentPage(sk.currentPage));
  }, [preparedNotifStorageKeys]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setPreparedNotifDebouncedFilters((prev) => {
        if (JSON.stringify(prev) === JSON.stringify(preparedNotifFilters)) {
          return prev;
        }
        return preparedNotifFilters;
      });
    }, 320);
    return () => window.clearTimeout(t);
  }, [preparedNotifFilters]);

  useEffect(() => {
    const json = JSON.stringify(preparedNotifDebouncedFilters);
    if (preparedNotifDebouncedFiltersJsonRef.current === "") {
      preparedNotifDebouncedFiltersJsonRef.current = json;
      return;
    }
    if (preparedNotifDebouncedFiltersJsonRef.current !== json) {
      preparedNotifDebouncedFiltersJsonRef.current = json;
      setPreparedNotifPage(1);
    }
  }, [preparedNotifDebouncedFilters]);

  useEffect(() => {
    safeLocalStorageSetItem(preparedNotifStorageKeys.filters, JSON.stringify(preparedNotifFilters));
  }, [preparedNotifStorageKeys.filters, preparedNotifFilters]);

  useEffect(() => {
    safeLocalStorageSetItem(preparedNotifStorageKeys.widths, JSON.stringify(preparedNotifColumnWidths));
  }, [preparedNotifStorageKeys.widths, preparedNotifColumnWidths]);

  useEffect(() => {
    safeLocalStorageSetItem(preparedNotifStorageKeys.columnSettings, JSON.stringify(preparedNotifColumnSettings));
  }, [preparedNotifStorageKeys.columnSettings, preparedNotifColumnSettings]);

  useEffect(() => {
    safeLocalStorageSetItem(
      preparedNotifStorageKeys.highlightNewRows,
      JSON.stringify(preparedNotifHighlightNewRows)
    );
  }, [preparedNotifStorageKeys.highlightNewRows, preparedNotifHighlightNewRows]);

  useEffect(() => {
    if (!isPreparedNotifColumnSettingsOpen) {
      return;
    }
    setPreparedNotifHighlightNewRowsDraft(normalizePreparedNotifHighlightNewRows(preparedNotifHighlightNewRows));
  }, [isPreparedNotifColumnSettingsOpen, preparedNotifHighlightNewRows]);

  useEffect(() => {
    safeLocalStorageSetItem(preparedNotifStorageKeys.sortRules, JSON.stringify(preparedNotifSortRules));
  }, [preparedNotifStorageKeys.sortRules, preparedNotifSortRules]);

  useEffect(() => {
    safeLocalStorageSetItem(preparedNotifStorageKeys.pageSize, String(preparedNotifPageSize));
  }, [preparedNotifStorageKeys.pageSize, preparedNotifPageSize]);

  useEffect(() => {
    safeLocalStorageSetItem(preparedNotifStorageKeys.currentPage, String(preparedNotifPage));
  }, [preparedNotifStorageKeys.currentPage, preparedNotifPage]);

  useEffect(() => {
    incomingLogColumnWidthsRef.current = incomingLogColumnWidths;
  }, [incomingLogColumnWidths]);

  useEffect(() => {
    preparedNotifColumnWidthsRef.current = preparedNotifColumnWidths;
  }, [preparedNotifColumnWidths]);

  useEffect(() => {
    if (monitoringTab === "templates") {
      goMonitoringTab(MONITORING_TAB.TOPIC);
      return;
    }
    if (monitoringTab !== MONITORING_TAB.TOPIC) {
      if (topicDetailCloseTimerRef.current) {
        window.clearTimeout(topicDetailCloseTimerRef.current);
        topicDetailCloseTimerRef.current = null;
      }
      setTopicProducerDrawerOpen(false);
      setTopicMessageDetailLayoutOpen(false);
      setValueModalRow(null);
      setSelectedMessageKey(null);
      setTopicTableLayoutWidthPx(null);
    }
    const pendingIncomingFromUrl = Boolean(searchParams.get(MONITORING_URL_INCOMING_LOG_ID)?.trim());
    if (monitoringTab !== MONITORING_TAB.INCOMING_LOG && !pendingIncomingFromUrl) {
      if (incomingLogDetailCloseTimerRef.current) {
        window.clearTimeout(incomingLogDetailCloseTimerRef.current);
        incomingLogDetailCloseTimerRef.current = null;
      }
      setIncomingLogDetailOpen(false);
      setIncomingLogDetail(null);
      setSelectedIncomingLogId(null);
      setIncomingLogTableLayoutWidthPx(null);
      setIncomingLogDetailLoading(false);
      setIncomingLogDetailTab(INCOMING_LOG_DETAIL_TAB.REGISTRATION);
      setIncomingLogLinkedPrepared(null);
      setIncomingLogLinkedPreparedLoading(false);
      setIncomingLogCommentDraft("");
      setIncomingLogNotifBodyModalOpen(false);
      incomingLogUrlPendingIdRef.current = null;
    }
    const pendingPreparedFromUrl = Boolean(searchParams.get(MONITORING_URL_PREPARED_NOTIF_ID)?.trim());
    if (monitoringTab !== MONITORING_TAB.NOTIFICATIONS && !pendingPreparedFromUrl) {
      if (preparedNotifDetailCloseTimerRef.current) {
        window.clearTimeout(preparedNotifDetailCloseTimerRef.current);
        preparedNotifDetailCloseTimerRef.current = null;
      }
      setPreparedNotifDetailOpen(false);
      setPreparedNotifDetail(null);
      setSelectedPreparedNotifId(null);
      setPreparedNotifTableLayoutWidthPx(null);
      setPreparedNotifDetailLoading(false);
      preparedNotifUrlPendingIdRef.current = null;
    }
  }, [monitoringTab, searchParams, goMonitoringTab]);

  useEffect(
    () => () => {
      if (topicDetailCloseTimerRef.current) {
        window.clearTimeout(topicDetailCloseTimerRef.current);
      }
      if (incomingLogDetailCloseTimerRef.current) {
        window.clearTimeout(incomingLogDetailCloseTimerRef.current);
      }
      if (preparedNotifDetailCloseTimerRef.current) {
        window.clearTimeout(preparedNotifDetailCloseTimerRef.current);
      }
    },
    []
  );

  const [eventTypeFieldPath, setEventTypeFieldPath] = useState("");
  const [eventTypeOptions, setEventTypeOptions] = useState([]);
  const [filterMessageDateFrom, setFilterMessageDateFrom] = useState("");
  const [filterMessageDateTo, setFilterMessageDateTo] = useState("");
  const [filterTopicEventTypeCodes, setFilterTopicEventTypeCodes] = useState([]);
  const [topicColPct, setTopicColPct] = useState(() => [...DEFAULT_TOPIC_COL_PCT]);
  const [topicListLayoutTransitionsOn, setTopicListLayoutTransitionsOn] = useState(false);
  const configSyncedRef = useRef(false);
  const topicTableScrollRef = useRef(null);
  const topicTableRef = useRef(null);
  const topicColPctRef = useRef(topicColPct);
  topicColPctRef.current = topicColPct;
  const topicTablePersistReadyRef = useRef(false);
  /** null — ширина из CSS (% колонок); число — зафиксированная ширина таблицы (px) пока открыта карточка */
  const [topicTableLayoutWidthPx, setTopicTableLayoutWidthPx] = useState(null);

  const closeTopicMessageDetail = useCallback(() => {
    if (topicDetailCloseTimerRef.current) {
      window.clearTimeout(topicDetailCloseTimerRef.current);
      topicDetailCloseTimerRef.current = null;
    }
    setTopicMessageDetailLayoutOpen(false);
    /* Ширину в px снимаем после transition — иначе колонки дёргаются, пока колонка списка расширяется. */
    topicDetailCloseTimerRef.current = window.setTimeout(() => {
      topicDetailCloseTimerRef.current = null;
      setValueModalRow(null);
      setSelectedMessageKey(null);
      setTopicTableLayoutWidthPx(null);
    }, KAFKA_TOPIC_DETAIL_CLOSE_TRANSITION_MS);
  }, []);

  const openTopicMessageDetail = useCallback((row, rowKey) => {
    if (topicDetailCloseTimerRef.current) {
      window.clearTimeout(topicDetailCloseTimerRef.current);
      topicDetailCloseTimerRef.current = null;
    }
    const table = topicTableRef.current;
    let w = KAFKA_TOPIC_TABLE_MIN_LAYOUT_PX;
    if (table) {
      const rw = table.getBoundingClientRect().width;
      const ow = table.offsetWidth;
      const candidate = Number(rw) || Number(ow);
      if (candidate > 0) {
        w = Math.max(KAFKA_TOPIC_TABLE_MIN_LAYOUT_PX, Math.ceil(candidate));
      }
    }
    if (w <= KAFKA_TOPIC_TABLE_MIN_LAYOUT_PX) {
      const wrap = topicTableScrollRef.current;
      const sw = wrap ? wrap.scrollWidth : 0;
      if (sw > 0) {
        w = Math.max(w, Math.ceil(sw));
      }
    }
    setTopicTableLayoutWidthPx(w);
    setSelectedMessageKey(rowKey);
    setValueModalRow(row);
    setTopicMessageDetailLayoutOpen(true);
  }, []);

  const closeIncomingLogDetail = useCallback(() => {
    incomingLogSuppressUrlOpenRef.current = true;
    if (incomingLogDetailCloseTimerRef.current) {
      window.clearTimeout(incomingLogDetailCloseTimerRef.current);
      incomingLogDetailCloseTimerRef.current = null;
    }
    setSearchParams(
      (prev) => {
        const n = new URLSearchParams(prev);
        n.delete(MONITORING_URL_INCOMING_LOG_ID);
        return n;
      },
      { replace: true }
    );
    setIncomingLogDetailOpen(false);
    setIncomingLogDetailTab(INCOMING_LOG_DETAIL_TAB.REGISTRATION);
    setIncomingLogLinkedPrepared(null);
    setIncomingLogLinkedPreparedLoading(false);
    setIncomingLogCommentDraft("");
    setIncomingLogNotifBodyModalOpen(false);
    incomingLogDetailCloseTimerRef.current = window.setTimeout(() => {
      incomingLogDetailCloseTimerRef.current = null;
      setIncomingLogDetail(null);
      setSelectedIncomingLogId(null);
      setIncomingLogTableLayoutWidthPx(null);
      incomingLogUrlPendingIdRef.current = null;
    }, KAFKA_TOPIC_DETAIL_CLOSE_TRANSITION_MS);
  }, [setSearchParams]);

  const loadIncomingLogDetail = useCallback(
    async (id) => {
      if (!id) {
        return;
      }
      const seq = ++incomingLogDetailFetchSeqRef.current;
      setIncomingLogDetailLoading(true);
      setIncomingLogDetail(null);
      setIncomingLogLinkedPrepared(null);
      setIncomingLogLinkedPreparedLoading(false);
      try {
        const row = await ncGet(apiBaseUrl, `/incoming-event-log/by-id/${encodeURIComponent(id)}`);
        if (seq !== incomingLogDetailFetchSeqRef.current) {
          return;
        }
        setIncomingLogDetail(row);
        setIncomingLogCommentDraft(String(row?.commentText ?? row?.comment_text ?? ""));
        const prepId = String(row?.preparedNotificationId ?? row?.prepared_notification_id ?? "").trim();
        if (prepId) {
          setIncomingLogLinkedPreparedLoading(true);
          try {
            const pack = await ncGet(
              apiBaseUrl,
              `/prepared-notification/by-id/${encodeURIComponent(prepId)}`
            );
            if (seq !== incomingLogDetailFetchSeqRef.current) {
              return;
            }
            setIncomingLogLinkedPrepared({
              notification: pack?.notification ?? null,
              recipients: Array.isArray(pack?.recipients) ? pack.recipients : []
            });
          } catch (e2) {
            if (seq !== incomingLogDetailFetchSeqRef.current) {
              return;
            }
            showSystemErrorToast?.(e2 instanceof Error ? e2.message : String(e2));
            setIncomingLogLinkedPrepared(null);
          } finally {
            if (seq === incomingLogDetailFetchSeqRef.current) {
              setIncomingLogLinkedPreparedLoading(false);
            }
          }
        }
      } catch (e) {
        if (seq !== incomingLogDetailFetchSeqRef.current) {
          return;
        }
        showSystemErrorToast?.(e instanceof Error ? e.message : String(e));
        setIncomingLogDetail(null);
        setIncomingLogLinkedPrepared(null);
        setIncomingLogLinkedPreparedLoading(false);
      } finally {
        if (seq === incomingLogDetailFetchSeqRef.current) {
          setIncomingLogDetailLoading(false);
        }
      }
    },
    [apiBaseUrl, showSystemErrorToast]
  );

  const openIncomingLogDetail = useCallback(
    (row) => {
      const id = String(row?.id ?? "").trim();
      if (!id) {
        return;
      }
      incomingLogUrlPendingIdRef.current = id;
      incomingLogSuppressUrlOpenRef.current = false;
      if (incomingLogDetailCloseTimerRef.current) {
        window.clearTimeout(incomingLogDetailCloseTimerRef.current);
        incomingLogDetailCloseTimerRef.current = null;
      }
      const table = incomingLogListHeadTableRef.current || incomingLogTableRef.current;
      let w = INCOMING_LOG_TABLE_MIN_LAYOUT_PX;
      if (table) {
        const rw = table.getBoundingClientRect().width;
        const ow = table.offsetWidth;
        const candidate = Number(rw) || Number(ow);
        if (candidate > 0) {
          w = Math.max(INCOMING_LOG_TABLE_MIN_LAYOUT_PX, Math.ceil(candidate));
        }
      }
      if (w <= INCOMING_LOG_TABLE_MIN_LAYOUT_PX) {
        const wrap = incomingLogListOuterXRef.current || incomingLogTableScrollRef.current;
        const sw = wrap ? wrap.scrollWidth : 0;
        if (sw > 0) {
          w = Math.max(w, Math.ceil(sw));
        }
      }
      setIncomingLogTableLayoutWidthPx(w);
      setSelectedIncomingLogId(id);
      setIncomingLogDetailOpen(true);
      setSearchParams(
        (prev) => {
          const n = new URLSearchParams(prev);
          n.set(MONITORING_URL_INCOMING_LOG_ID, id);
          n.delete(MONITORING_URL_PREPARED_NOTIF_ID);
          return n;
        },
        { replace: true }
      );
      void loadIncomingLogDetail(id);
    },
    [loadIncomingLogDetail, setSearchParams]
  );

  const fetchIncomingLogList = useCallback(
    async (showSpinner) => {
      if (showSpinner) {
        setIncomingLogLoading(true);
        setIncomingLogError("");
      }
      try {
        const page = incomingLogPageRef.current;
        const pageSize = Math.min(INCOMING_LOG_PAGE_MAX, incomingLogPageSizeRef.current);
        const offset = (page - 1) * pageSize;
        const rulesHead = Array.isArray(incomingLogSortRulesRef.current)
          ? incomingLogSortRulesRef.current[0]
          : null;
        const createdAtOrder =
          rulesHead &&
          rulesHead.field === "createdAt" &&
          String(rulesHead.direction ?? "").toUpperCase() === "ASC"
            ? "asc"
            : "desc";
        const createdBounds = incomingLogCreatedAtFilterEpochBounds(incomingLogDebouncedFilters);
        let path = `/incoming-event-log/recent?limit=${pageSize}&offset=${offset}&createdAtOrder=${encodeURIComponent(createdAtOrder)}`;
        if (createdBounds.fromEpochMs != null) {
          path += `&createdAtFromEpochMs=${encodeURIComponent(String(createdBounds.fromEpochMs))}`;
        }
        if (createdBounds.toEpochMs != null) {
          path += `&createdAtToEpochMs=${encodeURIComponent(String(createdBounds.toEpochMs))}`;
        }
        const procStat = incomingLogRecentApiProcessingStatusParam(incomingLogDebouncedFilters);
        if (procStat != null) {
          for (const s of procStat) {
            path += `&processingStatus=${encodeURIComponent(s)}`;
          }
        }
        const evType = incomingLogRecentApiEventTypeCodeParam(incomingLogDebouncedFilters);
        if (evType != null) {
          for (const s of evType) {
            path += `&eventTypeCode=${encodeURIComponent(s)}`;
          }
        }
        const res = await ncGet(apiBaseUrl, path);
        let items = [];
        let total = 0;
        if (Array.isArray(res)) {
          items = res;
          total = res.length;
        } else if (res && typeof res === "object") {
          items = Array.isArray(res.items) ? res.items : [];
          const t = res.total;
          total = typeof t === "number" && Number.isFinite(t) ? Math.max(0, Math.floor(t)) : items.length;
        }
        setIncomingLogRows(items);
        setIncomingLogTotalRowCount(total);
        setIncomingLogError("");
      } catch (e) {
        if (showSpinner) {
          setIncomingLogRows([]);
          setIncomingLogTotalRowCount(0);
        }
        setIncomingLogError(e instanceof Error ? e.message : String(e));
      } finally {
        if (showSpinner) {
          setIncomingLogLoading(false);
        }
      }
    },
    [apiBaseUrl, incomingLogDebouncedFilters]
  );

  const closePreparedNotifDetail = useCallback(() => {
    preparedNotifSuppressUrlOpenRef.current = true;
    if (preparedNotifDetailCloseTimerRef.current) {
      window.clearTimeout(preparedNotifDetailCloseTimerRef.current);
      preparedNotifDetailCloseTimerRef.current = null;
    }
    setSearchParams(
      (prev) => {
        const n = new URLSearchParams(prev);
        n.delete(MONITORING_URL_PREPARED_NOTIF_ID);
        return n;
      },
      { replace: true }
    );
    setPreparedNotifDetailOpen(false);
    preparedNotifDetailCloseTimerRef.current = window.setTimeout(() => {
      preparedNotifDetailCloseTimerRef.current = null;
      setPreparedNotifDetail(null);
      setSelectedPreparedNotifId(null);
      setPreparedNotifTableLayoutWidthPx(null);
      preparedNotifUrlPendingIdRef.current = null;
    }, KAFKA_TOPIC_DETAIL_CLOSE_TRANSITION_MS);
  }, [setSearchParams]);

  const loadPreparedNotifDetail = useCallback(
    async (id) => {
      if (!id) {
        return;
      }
      const seq = ++preparedNotifDetailFetchSeqRef.current;
      setPreparedNotifDetailLoading(true);
      setPreparedNotifDetail(null);
      try {
        const data = await ncGet(
          apiBaseUrl,
          `/prepared-notification/by-id/${encodeURIComponent(id)}`
        );
        if (seq !== preparedNotifDetailFetchSeqRef.current) {
          return;
        }
        setPreparedNotifDetail(data && typeof data === "object" ? data : null);
      } catch (e) {
        if (seq !== preparedNotifDetailFetchSeqRef.current) {
          return;
        }
        showSystemErrorToast?.(e instanceof Error ? e.message : String(e));
        setPreparedNotifDetail(null);
      } finally {
        if (seq === preparedNotifDetailFetchSeqRef.current) {
          setPreparedNotifDetailLoading(false);
        }
      }
    },
    [apiBaseUrl, showSystemErrorToast]
  );

  const openPreparedNotifDetail = useCallback(
    (row) => {
      const id = String(row?.id ?? "").trim();
      if (!id) {
        return;
      }
      preparedNotifUrlPendingIdRef.current = id;
      preparedNotifSuppressUrlOpenRef.current = false;
      if (preparedNotifDetailCloseTimerRef.current) {
        window.clearTimeout(preparedNotifDetailCloseTimerRef.current);
        preparedNotifDetailCloseTimerRef.current = null;
      }
      const table = preparedNotifTableRef.current;
      let w = PREPARED_NOTIFICATION_TABLE_MIN_LAYOUT_PX;
      if (table) {
        const rw = table.getBoundingClientRect().width;
        const ow = table.offsetWidth;
        const candidate = Number(rw) || Number(ow);
        if (candidate > 0) {
          w = Math.max(PREPARED_NOTIFICATION_TABLE_MIN_LAYOUT_PX, Math.ceil(candidate));
        }
      }
      if (w <= PREPARED_NOTIFICATION_TABLE_MIN_LAYOUT_PX) {
        const wrap = preparedNotifTableScrollRef.current;
        const sw = wrap ? wrap.scrollWidth : 0;
        if (sw > 0) {
          w = Math.max(w, Math.ceil(sw));
        }
      }
      setPreparedNotifTableLayoutWidthPx(w);
      setSelectedPreparedNotifId(id);
      setPreparedNotifDetailOpen(true);
      setSearchParams(
        (prev) => {
          const n = new URLSearchParams(prev);
          n.set(MONITORING_URL_PREPARED_NOTIF_ID, id);
          n.delete(MONITORING_URL_INCOMING_LOG_ID);
          return n;
        },
        { replace: true }
      );
      void loadPreparedNotifDetail(id);
    },
    [loadPreparedNotifDetail, setSearchParams]
  );

  useEffect(() => {
    const inId = searchParams.get(MONITORING_URL_INCOMING_LOG_ID)?.trim() ?? "";
    const pnId = searchParams.get(MONITORING_URL_PREPARED_NOTIF_ID)?.trim() ?? "";
    if (inId) {
      setMonitoringTab(MONITORING_TAB.INCOMING_LOG);
      preparedNotifUrlPendingIdRef.current = null;
      const pendingIn = incomingLogUrlPendingIdRef.current;
      if (pendingIn && inId !== pendingIn) {
        return;
      }
      if (pendingIn && inId === pendingIn) {
        incomingLogUrlPendingIdRef.current = null;
      }
      if (
        !incomingLogSuppressUrlOpenRef.current &&
        (selectedIncomingLogId !== inId || !incomingLogDetailOpen)
      ) {
        openIncomingLogDetail({ id: inId });
      }
      return;
    }
    incomingLogSuppressUrlOpenRef.current = false;
    if (pnId) {
      incomingLogUrlPendingIdRef.current = null;
      setMonitoringTab(MONITORING_TAB.NOTIFICATIONS);
      const pendingPn = preparedNotifUrlPendingIdRef.current;
      if (pendingPn && pnId !== pendingPn) {
        return;
      }
      if (pendingPn && pnId === pendingPn) {
        preparedNotifUrlPendingIdRef.current = null;
      }
      if (
        !preparedNotifSuppressUrlOpenRef.current &&
        (selectedPreparedNotifId !== pnId || !preparedNotifDetailOpen)
      ) {
        openPreparedNotifDetail({ id: pnId });
      }
      return;
    }
    preparedNotifSuppressUrlOpenRef.current = false;
    incomingLogUrlPendingIdRef.current = null;
    preparedNotifUrlPendingIdRef.current = null;
  }, [
    searchParams,
    selectedIncomingLogId,
    incomingLogDetailOpen,
    selectedPreparedNotifId,
    preparedNotifDetailOpen,
    openIncomingLogDetail,
    openPreparedNotifDetail
  ]);

  const fetchPreparedNotifList = useCallback(
    async (showSpinner) => {
      if (showSpinner) {
        setPreparedNotifLoading(true);
        setPreparedNotifError("");
      }
      try {
        const rows = await ncGet(
          apiBaseUrl,
          `/prepared-notification/recent?limit=${PREPARED_NOTIFICATION_FETCH_LIMIT}`
        );
        const arr = Array.isArray(rows) ? rows : [];
        setPreparedNotifRows(arr);
        setPreparedNotifError("");
        let maxMs = null;
        for (const r of arr) {
          const ms = getIncomingLogRowCreatedAtMs(r);
          if (ms != null) {
            maxMs = maxMs == null ? ms : Math.max(maxMs, ms);
          }
        }
        const boundary = maxMs ?? Date.now();
        if (showSpinner) {
          setPreparedNotifHighlightSyncMs(boundary);
          preparedNotifHighlightInitRef.current = true;
        } else if (!preparedNotifHighlightInitRef.current) {
          setPreparedNotifHighlightSyncMs(boundary);
          preparedNotifHighlightInitRef.current = true;
        }
      } catch (e) {
        if (showSpinner) {
          setPreparedNotifRows([]);
        }
        setPreparedNotifError(e instanceof Error ? e.message : String(e));
      } finally {
        if (showSpinner) {
          setPreparedNotifLoading(false);
        }
      }
    },
    [apiBaseUrl]
  );

  const beginIncomingLogPayloadErrorSplitDrag = useCallback((ev) => {
    if (ev.pointerType === "mouse" && ev.button !== 0) {
      return;
    }
    ev.preventDefault();
    const dividerEl = ev.currentTarget;
    const host = incomingLogPayloadErrorSplitHostRef.current;
    if (!host || !(dividerEl instanceof Element)) {
      return;
    }
    const pointerId = ev.pointerId;
    const dividerH = 6;
    const r0 = host.getBoundingClientRect();
    const trackPx = Math.max(1, r0.height - dividerH);
    const startClientY = ev.clientY;
    const startPct = incomingLogPayloadErrorSplitPctRef.current;
    const minPct = 18;
    const maxPct = 82;

    let ended = false;
    const finish = () => {
      if (ended) {
        return;
      }
      ended = true;
      dividerEl.removeEventListener("pointermove", onMove);
      dividerEl.removeEventListener("pointerup", onFinish);
      dividerEl.removeEventListener("pointercancel", onFinish);
      dividerEl.removeEventListener("lostpointercapture", onLostCapture);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      setIncomingLogPayloadErrorSplitDragging(false);
      try {
        if (typeof dividerEl.hasPointerCapture === "function" && dividerEl.hasPointerCapture(pointerId)) {
          dividerEl.releasePointerCapture(pointerId);
        }
      } catch {
        //
      }
    };

    const onMove = (e) => {
      if (e.pointerId !== pointerId) {
        return;
      }
      e.preventDefault();
      const deltaPx = e.clientY - startClientY;
      const deltaPct = (deltaPx / trackPx) * 100;
      const pct = Math.min(maxPct, Math.max(minPct, startPct + deltaPct));
      setIncomingLogPayloadErrorSplitPct(pct);
    };

    const onFinish = (e) => {
      if (e.pointerId !== pointerId) {
        return;
      }
      finish();
    };

    const onLostCapture = () => {
      finish();
    };

    setIncomingLogPayloadErrorSplitDragging(true);
    document.body.style.cursor = "row-resize";
    document.body.style.userSelect = "none";

    dividerEl.addEventListener("pointermove", onMove);
    dividerEl.addEventListener("pointerup", onFinish);
    dividerEl.addEventListener("pointercancel", onFinish);
    dividerEl.addEventListener("lostpointercapture", onLostCapture);

    try {
      dividerEl.setPointerCapture(pointerId);
    } catch {
      finish();
    }
  }, []);

  const handleIncomingLogReprocess = async () => {
    const id = selectedIncomingLogId;
    if (!id) {
      return;
    }
    setIncomingLogReprocessBusy(true);
    try {
      const r = await ncSend(
        apiBaseUrl,
        `/incoming-event-log/${encodeURIComponent(id)}/reprocess`,
        "POST",
        {}
      );
      if (r && r.ok === false) {
        throw new Error(typeof r.message === "string" ? r.message : "Ошибка повторной обработки");
      }
      showSystemSuccessToast?.(
        typeof r.processingStatusAfter === "string"
          ? `Статус: ${r.processingStatusAfter}`
          : "Обработка запущена"
      );
      await fetchIncomingLogList(false);
      await loadIncomingLogDetail(id);
    } catch (e) {
      showSystemErrorToast?.(e instanceof Error ? e.message : String(e));
    } finally {
      setIncomingLogReprocessBusy(false);
    }
  };

  const handleIncomingLogReprocessOtherRules = async () => {
    const id = selectedIncomingLogId;
    if (!id) {
      return;
    }
    setIncomingLogReprocessBusy(true);
    try {
      const r = await ncSend(
        apiBaseUrl,
        `/incoming-event-log/${encodeURIComponent(id)}/reprocess-other-rules`,
        "POST",
        {}
      );
      if (r && r.ok === false) {
        throw new Error(typeof r.message === "string" ? r.message : "Ошибка повторной обработки");
      }
      showSystemSuccessToast?.(
        typeof r.processingStatusAfter === "string"
          ? `Статус: ${r.processingStatusAfter}`
          : "Обработка запущена"
      );
      await fetchIncomingLogList(false);
      await loadIncomingLogDetail(id);
    } catch (e) {
      showSystemErrorToast?.(e instanceof Error ? e.message : String(e));
    } finally {
      setIncomingLogReprocessBusy(false);
    }
  };

  const handleIncomingLogCommentSave = async () => {
    const id = selectedIncomingLogId;
    if (!id) {
      return;
    }
    setIncomingLogCommentSaving(true);
    try {
      await ncSend(apiBaseUrl, `/incoming-event-log/${encodeURIComponent(id)}/comment`, "PUT", {
        commentText: incomingLogCommentDraft
      });
      showSystemSuccessToast?.("Комментарий сохранён");
      await loadIncomingLogDetail(id);
    } catch (e) {
      showSystemErrorToast?.(e instanceof Error ? e.message : String(e));
    } finally {
      setIncomingLogCommentSaving(false);
    }
  };

  const handleIncomingLogCommentCancel = useCallback(() => {
    setIncomingLogCommentDraft(
      String(incomingLogDetail?.commentText ?? incomingLogDetail?.comment_text ?? "")
    );
  }, [incomingLogDetail]);

  const statusUrl = `${apiBaseUrl.replace(/\/$/, "")}/kafka-event-producer/status`;

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch(statusUrl);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      setStatus(data);
      setPollError("");
      if (!configSyncedRef.current) {
        configSyncedRef.current = true;
        setIntervalSeconds(Math.max(1, Number(data.intervalSeconds ?? 10) || 10));
      }
    } catch (e) {
      setPollError(e instanceof Error ? e.message : String(e));
    }
  }, [statusUrl]);

  const fetchTopicSnapshot = useCallback(
    async (showSpinner) => {
      if (showSpinner) {
        setTopicLoading(true);
        setMessagesError("");
      }
      try {
        const base = apiBaseUrl.replace(/\/$/, "");
        const primaryUrl = `${base}/kafka-event-producer/messages?limit=${TOPIC_FETCH_LIMIT}`;
        let res = await fetch(primaryUrl);
        if (res.status === 404) {
          const fallbackUrl = `${base}/kafka-event-producer/status?peekMessagesLimit=${TOPIC_FETCH_LIMIT}`;
          res = await fetch(fallbackUrl);
          if (!res.ok) {
            throw new Error(await readHttpErrorMessage(res));
          }
          const payload = await res.json();
          if (!Array.isArray(payload.topicMessages)) {
            throw new Error(
              "Нет ни /messages, ни peekMessagesLimit в /status — задеплойте актуальный backend adminka."
            );
          }
          if (payload.topicMessagesError) {
            if (showSpinner) {
              setTopicRows([]);
            }
            setMessagesError(String(payload.topicMessagesError));
            return;
          }
          setTopicRows(Array.isArray(payload.topicMessages) ? payload.topicMessages : []);
          setMessagesError("");
          return;
        }
        if (!res.ok) {
          throw new Error(await readHttpErrorMessage(res));
        }
        const data = await res.json();
        setTopicRows(Array.isArray(data) ? data : []);
        setMessagesError("");
      } catch (e) {
        if (showSpinner) {
          setTopicRows([]);
        }
        setMessagesError(e instanceof Error ? e.message : String(e));
      } finally {
        if (showSpinner) {
          setTopicLoading(false);
        }
      }
    },
    [apiBaseUrl]
  );

  useEffect(() => {
    void fetchStatus();
    const id = window.setInterval(() => void fetchStatus(), 2000);
    return () => window.clearInterval(id);
  }, [fetchStatus]);

  useEffect(() => {
    void fetchTopicSnapshot(true);
  }, [fetchTopicSnapshot]);

  useEffect(() => {
    let alive = true;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (alive) {
          setTopicListLayoutTransitionsOn(true);
        }
      });
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => void fetchTopicSnapshot(false), TOPIC_POLL_MS);
    return () => window.clearInterval(id);
  }, [fetchTopicSnapshot]);

  useEffect(() => {
    if (monitoringTab !== MONITORING_TAB.INCOMING_LOG) {
      incomingLogTabSessionRef.current = null;
      return undefined;
    }
    const firstEnter = incomingLogTabSessionRef.current == null;
    incomingLogTabSessionRef.current = "active";
    void fetchIncomingLogList(firstEnter);
    const id = window.setInterval(() => void fetchIncomingLogList(false), INCOMING_LOG_POLL_MS);
    return () => window.clearInterval(id);
  }, [
    monitoringTab,
    incomingLogPage,
    incomingLogPageSize,
    incomingLogSortRules,
    incomingLogDebouncedFilters,
    fetchIncomingLogList
  ]);

  useEffect(() => {
    if (monitoringTab !== MONITORING_TAB.NOTIFICATIONS) {
      preparedNotifHighlightInitRef.current = false;
      setPreparedNotifHighlightSyncMs(null);
      return undefined;
    }
    void fetchPreparedNotifList(true);
    const id = window.setInterval(() => void fetchPreparedNotifList(false), PREPARED_NOTIFICATION_POLL_MS);
    return () => window.clearInterval(id);
  }, [monitoringTab, fetchPreparedNotifList]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const base = apiBaseUrl.replace(/\/$/, "");
        const data = await ncGet(base, "/direct-event-parameters/source-settings");
        const item = data?.item ?? {};
        const etf = String(item.eventTypeFieldName ?? item.event_type_field_name ?? "").trim();
        if (alive) {
          setEventTypeFieldPath(etf);
        }
      } catch {
        if (alive) {
          setEventTypeFieldPath("");
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [apiBaseUrl]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const base = apiBaseUrl.replace(/\/$/, "");
        const data = await ncGet(base, "/options/event-types");
        if (alive) {
          setEventTypeOptions(normalizeEventTypeOptionsLocal(data.items));
        }
      } catch {
        if (alive) {
          setEventTypeOptions([]);
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [apiBaseUrl]);

  const eventTypeByCode = useMemo(() => {
    const m = new Map();
    for (const o of eventTypeOptions) {
      m.set(o.code, o.name);
    }
    return m;
  }, [eventTypeOptions]);

  const incomingLogProcessingStatusCheckboxOptions = useMemo(
    () =>
      INCOMING_LOG_PROCESSING_STATUS_FILTER_OPTIONS.filter((o) => String(o.value ?? "").trim() !== "").map((o) => ({
        value: String(o.value),
        label: o.label != null ? String(o.label) : String(o.value)
      })),
    []
  );

  const incomingLogEventTypeCheckboxOptions = useMemo(
    () =>
      eventTypeOptions.map((o) => ({
        value: String(o.code),
        label: `${o.name} (${o.code})`
      })),
    [eventTypeOptions]
  );

  const preparedNotifStatusCheckboxOptions = useMemo(
    () =>
      PREPARED_NOTIF_STATUS_FILTER_OPTIONS.filter((o) => String(o.value ?? "").trim() !== "").map((o) => ({
        value: String(o.value),
        label: o.label != null ? String(o.label) : String(o.value)
      })),
    []
  );

  const optionMapFromRowsAndSelection = useCallback((rows, pickValue, pickLabel, selectedVals) => {
    const m = new Map();
    for (const row of rows) {
      const v = String(pickValue(row) ?? "").trim();
      if (!v) {
        continue;
      }
      const lb = pickLabel(row);
      const label = lb != null && String(lb).trim() !== "" ? String(lb).trim() : v;
      m.set(v.toLowerCase(), { value: v, label });
    }
    for (const raw of normalizeIncomingLogMultiStringFilter(selectedVals)) {
      const v = String(raw ?? "").trim();
      if (!v) {
        continue;
      }
      const k = v.toLowerCase();
      if (!m.has(k)) {
        m.set(k, { value: v, label: v });
      }
    }
    return [...m.values()].sort((a, b) => a.label.localeCompare(b.label, "ru"));
  }, []);

  const preparedNotifChannelFilterOptions = useMemo(
    () =>
      optionMapFromRowsAndSelection(
        preparedNotifRows,
        (row) => pickPreparedNotifCellString(row, "channelCode"),
        (row) => pickPreparedNotifCellString(row, "channelCode"),
        preparedNotifFilters.channelCode
      ),
    [optionMapFromRowsAndSelection, preparedNotifRows, preparedNotifFilters.channelCode]
  );

  const preparedNotifTemplateFilterOptions = useMemo(
    () =>
      optionMapFromRowsAndSelection(
        preparedNotifRows,
        (row) => pickPreparedNotifCellString(row, "templateCode"),
        (row) => {
          const code = pickPreparedNotifCellString(row, "templateCode").trim();
          const name = pickPreparedNotifCellString(row, "templateName").trim();
          return code && name ? `${code} — ${name}` : code || name;
        },
        preparedNotifFilters.templateCode
      ),
    [optionMapFromRowsAndSelection, preparedNotifRows, preparedNotifFilters.templateCode]
  );

  const preparedNotifRuleCodeFilterOptions = useMemo(
    () =>
      optionMapFromRowsAndSelection(
        preparedNotifRows,
        (row) => pickPreparedNotifCellString(row, "registrationRuleCode"),
        (row) => pickPreparedNotifCellString(row, "registrationRuleCode"),
        preparedNotifFilters.registrationRuleCode
      ),
    [optionMapFromRowsAndSelection, preparedNotifRows, preparedNotifFilters.registrationRuleCode]
  );

  useEffect(() => {
    topicTablePersistReadyRef.current = false;
    let cancelled = false;
    const key = topicTableStorageKey(apiBaseUrl);
    const parsed = parsePersistedTopicTable(localStorage.getItem(key));
    if (!parsed) {
      setTopicColPct([...DEFAULT_TOPIC_COL_PCT]);
      setFilterMessageDateFrom("");
      setFilterMessageDateTo("");
      setFilterTopicEventTypeCodes([]);
      setPageSize(20);
    } else {
      if (parsed.topicColPct) {
        setTopicColPct(parsed.topicColPct);
      } else {
        setTopicColPct([...DEFAULT_TOPIC_COL_PCT]);
      }
      setFilterMessageDateFrom(String(parsed.filterMessageDateFrom ?? "").trim());
      setFilterMessageDateTo(String(parsed.filterMessageDateTo ?? "").trim());
      setFilterTopicEventTypeCodes(
        Array.isArray(parsed.filterEventTypeCodes)
          ? parsed.filterEventTypeCodes.map((x) => String(x ?? "").trim()).filter(Boolean)
          : []
      );
      if (parsed.pageSize !== undefined) {
        setPageSize(parsed.pageSize);
      }
    }
    queueMicrotask(() => {
      if (!cancelled) {
        topicTablePersistReadyRef.current = true;
      }
    });
    return () => {
      cancelled = true;
    };
  }, [apiBaseUrl]);

  useEffect(() => {
    if (!topicTablePersistReadyRef.current) {
      return;
    }
    try {
      localStorage.setItem(
        topicTableStorageKey(apiBaseUrl),
        JSON.stringify({
          topicColPct,
          filterMessageDateFrom,
          filterMessageDateTo,
          filterEventTypeCodes: filterTopicEventTypeCodes,
          pageSize
        })
      );
    } catch {
      //
    }
  }, [apiBaseUrl, topicColPct, filterMessageDateFrom, filterMessageDateTo, filterTopicEventTypeCodes, pageSize]);

  const topicMessageFilterFromDate = useMemo(
    () => incomingLogYyyyMmDdToLocalDate(filterMessageDateFrom),
    [filterMessageDateFrom]
  );
  const topicMessageFilterToDate = useMemo(
    () => incomingLogYyyyMmDdToLocalDate(filterMessageDateTo),
    [filterMessageDateTo]
  );

  const topicMessageOnPeriodChange = useCallback((from, to) => {
    setFilterMessageDateFrom(incomingLogLocalDateToYyyyMmDd(from));
    setFilterMessageDateTo(incomingLogLocalDateToYyyyMmDd(to));
    setCurrentPage(1);
  }, []);

  const topicMessageClearPeriod = useCallback(() => {
    setFilterMessageDateFrom("");
    setFilterMessageDateTo("");
    setCurrentPage(1);
  }, []);

  const handleTopicEventTypeFilterChange = useCallback((next) => {
    setFilterTopicEventTypeCodes(Array.isArray(next) ? next.map((x) => String(x ?? "").trim()).filter(Boolean) : []);
    setCurrentPage(1);
  }, []);

  const filteredTopicRows = useMemo(() => {
    let rows = topicRows;
    const path = eventTypeFieldPath.trim();
    const selectedEt = filterTopicEventTypeCodes.filter(Boolean);
    if (selectedEt.length > 0 && path) {
      const setLower = new Set(selectedEt.map((s) => s.toLowerCase()));
      rows = rows.filter((r) => {
        const code = extractMessageEventTypeCode(r.value, path);
        if (code == null || String(code).trim() === "") {
          return false;
        }
        return setLower.has(String(code).trim().toLowerCase());
      });
    }
    const fromD = filterMessageDateFrom.trim();
    const toD = filterMessageDateTo.trim();
    if (fromD || toD) {
      const { fromEpochMs, toEpochMs } = incomingLogCreatedAtFilterEpochBounds({
        createdAtFrom: fromD,
        createdAtTo: toD
      });
      rows = rows.filter((r) => {
        const rowMs = messageTimestampMs(r.timestamp);
        if (rowMs == null) {
          return false;
        }
        if (fromEpochMs != null && rowMs < fromEpochMs) {
          return false;
        }
        if (toEpochMs != null && rowMs > toEpochMs) {
          return false;
        }
        return true;
      });
    }
    return rows;
  }, [topicRows, eventTypeFieldPath, filterTopicEventTypeCodes, filterMessageDateFrom, filterMessageDateTo]);

  const totalCount = filteredTopicRows.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  useEffect(() => {
    setCurrentPage((p) => {
      const tp = Math.max(1, Math.ceil(filteredTopicRows.length / pageSize));
      return Math.min(Math.max(1, p), tp);
    });
  }, [filteredTopicRows.length, pageSize]);

  const pageRows = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredTopicRows.slice(start, start + pageSize);
  }, [filteredTopicRows, currentPage, pageSize]);

  const incomingLogVisibleDataColumns = useMemo(() => {
    const byKey = new Map(INCOMING_LOG_LIST_COLUMNS.map((c) => [c.key, c]));
    const out = [];
    for (const s of incomingLogColumnSettings) {
      if (s.visible === false) {
        continue;
      }
      const col = byKey.get(s.key);
      if (col) {
        out.push(col);
      }
    }
    return out;
  }, [incomingLogColumnSettings]);

  useEffect(() => {
    incomingLogVisibleDataColumnsRef.current = incomingLogVisibleDataColumns;
  }, [incomingLogVisibleDataColumns]);

  const incomingLogSettingsColumnsForPanel = useMemo(
    () =>
      incomingLogColumnSettings.map((s) => {
        const col = INCOMING_LOG_LIST_COLUMNS.find((c) => c.key === s.key);
        return { key: s.key, title: col?.title ?? s.key };
      }),
    [incomingLogColumnSettings]
  );

  const getIncomingLogSortDirectionForField = useCallback(
    (columnSortField) => {
      const match = incomingLogSortRules.find((rule) => rule.field === columnSortField);
      return match ? match.direction : null;
    },
    [incomingLogSortRules]
  );

  const getIncomingLogSortOrderForField = useCallback(
    (columnSortField) => {
      const sortIndex = incomingLogSortRules.findIndex((rule) => rule.field === columnSortField);
      return sortIndex >= 0 ? sortIndex + 1 : null;
    },
    [incomingLogSortRules]
  );

  const incomingLogHandleSortClick = useCallback((columnSortField) => {
    if (!columnSortField || !INCOMING_LOG_SORT_FIELDS.has(columnSortField)) {
      return;
    }
    setIncomingLogPage(1);
    setIncomingLogSortRules((prev) => {
      const currentRule = prev.find((rule) => rule.field === columnSortField);
      let nextRules;
      if (!currentRule) {
        nextRules = [...prev, { field: columnSortField, direction: "ASC" }];
      } else if (currentRule.direction === "ASC") {
        nextRules = prev.map((rule) =>
          rule.field === columnSortField ? { ...rule, direction: "DESC" } : rule
        );
      } else {
        nextRules = prev.filter((rule) => rule.field !== columnSortField);
      }
      return nextRules;
    });
  }, []);

  const incomingLogFilteredRows = useMemo(() => {
    return incomingLogRows.filter((r) => incomingLogRowMatchesFilters(r, incomingLogDebouncedFilters));
  }, [incomingLogRows, incomingLogDebouncedFilters]);

  const incomingLogSortedRows = useMemo(() => {
    return sortIncomingLogRows(incomingLogFilteredRows, incomingLogSortRules);
  }, [incomingLogFilteredRows, incomingLogSortRules]);

  const incomingLogTotalPages = useMemo(
    () => Math.max(1, Math.ceil(incomingLogTotalRowCount / incomingLogPageSize)),
    [incomingLogTotalRowCount, incomingLogPageSize]
  );

  useEffect(() => {
    setIncomingLogPage((p) => Math.min(Math.max(1, p), incomingLogTotalPages));
  }, [incomingLogTotalRowCount, incomingLogPageSize, incomingLogTotalPages]);

  const setIncomingLogPageSizeGuarded = useCallback(
    (updater) => {
      if (incomingLogLoading) {
        return;
      }
      setIncomingLogPage(1);
      setIncomingLogPageSize((prev) => (typeof updater === "function" ? updater(prev) : updater));
    },
    [incomingLogLoading]
  );

  const incomingLogTableWidthPx = useMemo(() => {
    return incomingLogVisibleDataColumns.reduce(
      (sum, col) =>
        sum +
        (incomingLogColumnWidths[col.key] ?? INCOMING_LOG_DEFAULT_WIDTHS[col.key] ?? MIN_COLUMN_WIDTH),
      0
    );
  }, [incomingLogColumnWidths, incomingLogVisibleDataColumns]);

  const incomingLogListSplitInnerStyle = useMemo(
    () => ({
      width: "100%",
      boxSizing: "border-box",
      minWidth: `max(100%, ${incomingLogTableWidthPx + LIST_TABLE_COLUMN_ALIGN_OUTER_INSET_PX}px)`
    }),
    [incomingLogTableWidthPx]
  );

  const incomingLogTableInlineStyle = useMemo(() => {
    if (incomingLogTableLayoutWidthPx != null) {
      return {
        width: incomingLogTableLayoutWidthPx,
        minWidth: incomingLogTableLayoutWidthPx,
        maxWidth: incomingLogTableLayoutWidthPx,
        tableLayout: "fixed",
        boxSizing: "border-box"
      };
    }
    return {
      width: `${incomingLogTableWidthPx}px`,
      minWidth: `${incomingLogTableWidthPx}px`,
      maxWidth: `${incomingLogTableWidthPx}px`,
      tableLayout: "fixed",
      boxSizing: "border-box"
    };
  }, [incomingLogTableLayoutWidthPx, incomingLogTableWidthPx]);

  const incomingLogHandleFilterChange = useCallback((key, value) => {
    setIncomingLogFilters((prev) => ({ ...prev, [key]: value }));
    setIncomingLogPage(1);
  }, []);

  const incomingLogClearCreatedAtPeriod = useCallback(() => {
    setIncomingLogFilters((prev) => ({ ...prev, createdAtFrom: "", createdAtTo: "" }));
    setIncomingLogPage(1);
  }, []);

  const incomingLogCreatedFilterFromDate = useMemo(
    () => incomingLogYyyyMmDdToLocalDate(incomingLogFilters.createdAtFrom),
    [incomingLogFilters.createdAtFrom]
  );
  const incomingLogCreatedFilterToDate = useMemo(
    () => incomingLogYyyyMmDdToLocalDate(incomingLogFilters.createdAtTo),
    [incomingLogFilters.createdAtTo]
  );

  const incomingLogOnCreatedPeriodChange = useCallback((from, to) => {
    setIncomingLogFilters((prev) => ({
      ...prev,
      createdAtFrom: incomingLogLocalDateToYyyyMmDd(from),
      createdAtTo: incomingLogLocalDateToYyyyMmDd(to)
    }));
    setIncomingLogPage(1);
  }, []);

  const clearIncomingLogFilters = useCallback(() => {
    setIncomingLogFilters(parseIncomingLogInitialFilters(INCOMING_LOG_COLUMN_KEYS_ORDER));
    setIncomingLogPage(1);
  }, []);

  const incomingLogHandleResizeStart = useCallback((field, event) => {
    event.preventDefault();
    event.stopPropagation();
    const startWidth =
      Number(incomingLogColumnWidthsRef.current[field] ?? INCOMING_LOG_DEFAULT_WIDTHS[field]) ||
      INCOMING_LOG_DEFAULT_WIDTHS[field];
    incomingLogColumnResizeRef.current = { field, startX: event.clientX, startWidth };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    const handleMouseMove = (moveEvent) => {
      if (!incomingLogColumnResizeRef.current) {
        return;
      }
      const delta = moveEvent.clientX - incomingLogColumnResizeRef.current.startX;
      const nextWidth = Math.max(MIN_COLUMN_WIDTH, incomingLogColumnResizeRef.current.startWidth + delta);
      const f = incomingLogColumnResizeRef.current.field;
      setIncomingLogColumnWidths((prev) => ({ ...prev, [f]: nextWidth }));
    };
    const handleMouseUp = () => {
      incomingLogColumnResizeRef.current = null;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  }, []);

  const handleIncomingLogAlignColumns = useCallback(() => {
    const wrapper = incomingLogTableWrapperRef.current;
    if (!wrapper) {
      return;
    }
    const cols = incomingLogVisibleDataColumnsRef.current;
    const renderedColumns = cols.map((column) => ({
      key: column.key,
      width:
        Number(incomingLogColumnWidthsRef.current[column.key]) || INCOMING_LOG_DEFAULT_WIDTHS[column.key]
    }));
    if (renderedColumns.length === 0) {
      return;
    }
    const targetTotalWidth = getListTableColumnAlignTargetWidth(wrapper.clientWidth);
    if (targetTotalWidth <= 0) {
      return;
    }
    const scaled = fitListColumnsToTargetWidth(renderedColumns, targetTotalWidth);
    if (!scaled) {
      return;
    }
    setIncomingLogColumnWidths((prev) => {
      const next = { ...prev };
      for (const column of scaled) {
        next[column.key] = column.width;
      }
      return next;
    });
    const outerX = incomingLogListOuterXRef.current;
    if (outerX) {
      outerX.scrollLeft = 0;
    }
    const scrollInner = incomingLogTableScrollRef.current;
    if (scrollInner) {
      scrollInner.scrollLeft = 0;
    }
    wrapper.scrollLeft = 0;
  }, []);

  const handleIncomingLogExportExcel = useCallback(async () => {
    if (incomingLogExportBusy || incomingLogLoading) {
      return;
    }
    if (incomingLogTotalRowCount <= 0) {
      showSystemErrorToast?.("Нет записей для выгрузки");
      return;
    }
    setIncomingLogExportBusy(true);
    try {
      const rulesHead = Array.isArray(incomingLogSortRules) ? incomingLogSortRules[0] : null;
      const createdAtOrder =
        rulesHead &&
        rulesHead.field === "createdAt" &&
        String(rulesHead.direction ?? "").toUpperCase() === "ASC"
          ? "asc"
          : "desc";
      const allRows = await fetchAllIncomingLogRowsForExport(apiBaseUrl, ncGet, createdAtOrder, incomingLogDebouncedFilters);
      const filtered = allRows.filter((r) => incomingLogRowMatchesFilters(r, incomingLogDebouncedFilters));
      const sorted = sortIncomingLogRows(filtered, incomingLogSortRules);
      if (sorted.length === 0) {
        showSystemErrorToast?.("Нет строк, подходящих под фильтры");
        return;
      }
      exportIncomingLogToXlsx(incomingLogVisibleDataColumns, sorted);
      showSystemSuccessToast?.("Файл Excel сформирован");
    } catch (e) {
      showSystemErrorToast?.(e instanceof Error ? e.message : String(e));
    } finally {
      setIncomingLogExportBusy(false);
    }
  }, [
    apiBaseUrl,
    incomingLogDebouncedFilters,
    incomingLogExportBusy,
    incomingLogLoading,
    incomingLogSortRules,
    incomingLogTotalRowCount,
    incomingLogVisibleDataColumns,
    showSystemErrorToast,
    showSystemSuccessToast
  ]);

  const handleIncomingLogApplyColumnSettings = useCallback(
    (draftSettings) => {
      setIncomingLogColumnSettings(draftSettings.map((item) => ({ ...item })));
      setIncomingLogStatusRowColors(normalizeIncomingLogStatusRowColors(incomingLogStatusRowColorsDraft));
      setIsIncomingLogColumnSettingsOpen(false);
    },
    [incomingLogStatusRowColorsDraft]
  );

  const handleIncomingLogResetColumnSettings = useCallback(() => {
    setIncomingLogColumnSettings(normalizeIncomingLogColumnSettingsOrder(null));
    setIncomingLogColumnWidths({ ...INCOMING_LOG_DEFAULT_WIDTHS });
    const z = defaultIncomingLogStatusRowColors();
    setIncomingLogStatusRowColors(z);
    setIncomingLogStatusRowColorsDraft(z);
  }, []);

  const preparedNotifHandleFilterChange = useCallback((key, value) => {
    setPreparedNotifFilters((prev) => ({ ...prev, [key]: value }));
  }, []);

  const preparedNotifClearCreatedAtPeriod = useCallback(() => {
    setPreparedNotifFilters((prev) => ({ ...prev, createdAtFrom: "", createdAtTo: "" }));
  }, []);

  const preparedNotifCreatedFilterFromDate = useMemo(
    () => incomingLogYyyyMmDdToLocalDate(preparedNotifFilters.createdAtFrom),
    [preparedNotifFilters.createdAtFrom]
  );
  const preparedNotifCreatedFilterToDate = useMemo(
    () => incomingLogYyyyMmDdToLocalDate(preparedNotifFilters.createdAtTo),
    [preparedNotifFilters.createdAtTo]
  );

  const preparedNotifOnCreatedPeriodChange = useCallback((from, to) => {
    setPreparedNotifFilters((prev) => ({
      ...prev,
      createdAtFrom: incomingLogLocalDateToYyyyMmDd(from),
      createdAtTo: incomingLogLocalDateToYyyyMmDd(to)
    }));
  }, []);

  const clearPreparedNotifFilters = useCallback(() => {
    setPreparedNotifFilters(parsePreparedNotifInitialFilters());
  }, []);

  const preparedNotifVisibleDataColumns = useMemo(() => {
    const byKey = new Map(PREPARED_NOTIF_LIST_COLUMNS.map((c) => [c.key, c]));
    const out = [];
    for (const s of preparedNotifColumnSettings) {
      if (s.visible === false) {
        continue;
      }
      const col = byKey.get(s.key);
      if (col) {
        out.push(col);
      }
    }
    return out;
  }, [preparedNotifColumnSettings]);

  useEffect(() => {
    preparedNotifVisibleDataColumnsRef.current = preparedNotifVisibleDataColumns;
  }, [preparedNotifVisibleDataColumns]);

  const preparedNotifSettingsColumnsForPanel = useMemo(
    () =>
      preparedNotifColumnSettings.map((s) => {
        const col = PREPARED_NOTIF_LIST_COLUMNS.find((c) => c.key === s.key);
        return { key: s.key, title: col?.title ?? s.key };
      }),
    [preparedNotifColumnSettings]
  );

  const getPreparedNotifSortDirectionForField = useCallback(
    (columnSortField) => {
      const match = preparedNotifSortRules.find((rule) => rule.field === columnSortField);
      return match ? match.direction : null;
    },
    [preparedNotifSortRules]
  );

  const getPreparedNotifSortOrderForField = useCallback(
    (columnSortField) => {
      const sortIndex = preparedNotifSortRules.findIndex((rule) => rule.field === columnSortField);
      return sortIndex >= 0 ? sortIndex + 1 : null;
    },
    [preparedNotifSortRules]
  );

  const preparedNotifHandleSortClick = useCallback((columnSortField) => {
    if (!columnSortField || !PREPARED_NOTIF_SORT_FIELDS.has(columnSortField)) {
      return;
    }
    setPreparedNotifPage(1);
    setPreparedNotifSortRules((prev) => {
      const currentRule = prev.find((rule) => rule.field === columnSortField);
      let nextRules;
      if (!currentRule) {
        nextRules = [...prev, { field: columnSortField, direction: "ASC" }];
      } else if (currentRule.direction === "ASC") {
        nextRules = prev.map((rule) =>
          rule.field === columnSortField ? { ...rule, direction: "DESC" } : rule
        );
      } else {
        nextRules = prev.filter((rule) => rule.field !== columnSortField);
      }
      return nextRules;
    });
  }, []);

  const preparedNotifFilteredRows = useMemo(() => {
    return preparedNotifRows.filter((r) => preparedNotifRowMatchesFilters(r, preparedNotifDebouncedFilters));
  }, [preparedNotifRows, preparedNotifDebouncedFilters]);

  const preparedNotifSortedRows = useMemo(() => {
    return sortPreparedNotifRows(preparedNotifFilteredRows, preparedNotifSortRules);
  }, [preparedNotifFilteredRows, preparedNotifSortRules]);

  const preparedNotifTotalPages = Math.max(
    1,
    Math.ceil(preparedNotifSortedRows.length / preparedNotifPageSize)
  );

  useEffect(() => {
    setPreparedNotifPage((p) => Math.min(Math.max(1, p), preparedNotifTotalPages));
  }, [preparedNotifSortedRows.length, preparedNotifPageSize, preparedNotifTotalPages]);

  const setPreparedNotifPageSizeGuarded = useCallback(
    (updater) => {
      if (preparedNotifLoading) {
        return;
      }
      setPreparedNotifPage(1);
      setPreparedNotifPageSize((prev) => (typeof updater === "function" ? updater(prev) : updater));
    },
    [preparedNotifLoading]
  );

  const preparedNotifPageRows = useMemo(() => {
    const start = (preparedNotifPage - 1) * preparedNotifPageSize;
    return preparedNotifSortedRows.slice(start, start + preparedNotifPageSize);
  }, [preparedNotifSortedRows, preparedNotifPage, preparedNotifPageSize]);

  const preparedNotifTableWidthPx = useMemo(() => {
    return preparedNotifVisibleDataColumns.reduce(
      (sum, col) =>
        sum +
        (preparedNotifColumnWidths[col.key] ?? PREPARED_NOTIF_DEFAULT_WIDTHS[col.key] ?? MIN_COLUMN_WIDTH),
      0
    );
  }, [preparedNotifColumnWidths, preparedNotifVisibleDataColumns]);

  const preparedNotifListSplitInnerStyle = useMemo(
    () => ({
      width: "100%",
      boxSizing: "border-box",
      minWidth: `max(100%, ${preparedNotifTableWidthPx + LIST_TABLE_COLUMN_ALIGN_OUTER_INSET_PX}px)`
    }),
    [preparedNotifTableWidthPx]
  );

  const preparedNotifTableInlineStyle = useMemo(() => {
    if (preparedNotifTableLayoutWidthPx != null) {
      return {
        width: preparedNotifTableLayoutWidthPx,
        minWidth: preparedNotifTableLayoutWidthPx,
        maxWidth: preparedNotifTableLayoutWidthPx,
        tableLayout: "fixed",
        boxSizing: "border-box"
      };
    }
    return {
      width: `${preparedNotifTableWidthPx}px`,
      minWidth: `${preparedNotifTableWidthPx}px`,
      maxWidth: `${preparedNotifTableWidthPx}px`,
      tableLayout: "fixed",
      boxSizing: "border-box"
    };
  }, [preparedNotifTableLayoutWidthPx, preparedNotifTableWidthPx]);

  const handlePreparedNotifResizeStart = useCallback((field, event) => {
    if (!field) {
      return;
    }
    const startWidth =
      Number(preparedNotifColumnWidthsRef.current[field] ?? PREPARED_NOTIF_DEFAULT_WIDTHS[field]) ||
      PREPARED_NOTIF_DEFAULT_WIDTHS[field];
    preparedNotifColumnResizeRef.current = { field, startX: event.clientX, startWidth };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    const handleMouseMove = (moveEvent) => {
      if (!preparedNotifColumnResizeRef.current) {
        return;
      }
      const delta = moveEvent.clientX - preparedNotifColumnResizeRef.current.startX;
      const nextWidth = Math.max(MIN_COLUMN_WIDTH, preparedNotifColumnResizeRef.current.startWidth + delta);
      const f = preparedNotifColumnResizeRef.current.field;
      setPreparedNotifColumnWidths((prev) => ({ ...prev, [f]: nextWidth }));
    };
    const handleMouseUp = () => {
      preparedNotifColumnResizeRef.current = null;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  }, []);

  const handlePreparedNotifAlignColumns = useCallback(() => {
    const wrapper = preparedNotifTableWrapperRef.current;
    if (!wrapper) {
      return;
    }
    const cols = preparedNotifVisibleDataColumnsRef.current;
    const renderedColumns = cols.map((column) => ({
      key: column.key,
      width:
        Number(preparedNotifColumnWidthsRef.current[column.key]) || PREPARED_NOTIF_DEFAULT_WIDTHS[column.key]
    }));
    if (renderedColumns.length === 0) {
      return;
    }
    const targetTotalWidth = getListTableColumnAlignTargetWidth(wrapper.clientWidth);
    if (targetTotalWidth <= 0) {
      return;
    }
    const scaled = fitListColumnsToTargetWidth(renderedColumns, targetTotalWidth);
    if (!scaled) {
      return;
    }
    setPreparedNotifColumnWidths((prev) => {
      const next = { ...prev };
      for (const column of scaled) {
        next[column.key] = column.width;
      }
      return next;
    });
    const outerX = preparedNotifListOuterXRef.current;
    if (outerX) {
      outerX.scrollLeft = 0;
    }
    const scrollInner = preparedNotifTableScrollRef.current;
    if (scrollInner) {
      scrollInner.scrollLeft = 0;
    }
    wrapper.scrollLeft = 0;
  }, []);

  const handlePreparedNotifExportExcel = useCallback(() => {
    if (preparedNotifExportBusy || preparedNotifLoading) {
      return;
    }
    if (preparedNotifSortedRows.length <= 0) {
      showSystemErrorToast?.("Нет строк для выгрузки");
      return;
    }
    setPreparedNotifExportBusy(true);
    try {
      exportPreparedNotifToXlsx(preparedNotifVisibleDataColumns, preparedNotifSortedRows);
      showSystemSuccessToast?.("Файл Excel сформирован");
    } catch (e) {
      showSystemErrorToast?.(e instanceof Error ? e.message : String(e));
    } finally {
      setPreparedNotifExportBusy(false);
    }
  }, [
    preparedNotifExportBusy,
    preparedNotifLoading,
    preparedNotifSortedRows,
    preparedNotifVisibleDataColumns,
    showSystemErrorToast,
    showSystemSuccessToast
  ]);

  const handlePreparedNotifApplyColumnSettings = useCallback(
    (draftSettings) => {
      setPreparedNotifColumnSettings(draftSettings.map((item) => ({ ...item })));
      setPreparedNotifHighlightNewRows(normalizePreparedNotifHighlightNewRows(preparedNotifHighlightNewRowsDraft));
      setIsPreparedNotifColumnSettingsOpen(false);
    },
    [preparedNotifHighlightNewRowsDraft]
  );

  const handlePreparedNotifResetColumnSettings = useCallback(() => {
    setPreparedNotifColumnSettings(normalizePreparedNotifColumnSettingsOrder(null));
    setPreparedNotifColumnWidths({ ...PREPARED_NOTIF_DEFAULT_WIDTHS });
    const z = defaultPreparedNotifHighlightNewRows();
    setPreparedNotifHighlightNewRows(z);
    setPreparedNotifHighlightNewRowsDraft(z);
  }, []);

  const preparedNotifNotification = preparedNotifDetail?.notification ?? null;
  const preparedNotifRecipients = Array.isArray(preparedNotifDetail?.recipients)
    ? preparedNotifDetail.recipients
    : [];

  const preparedNotifAttributesSnapshotFormatted = useMemo(() => {
    if (!preparedNotifNotification) {
      return null;
    }
    const raw =
      preparedNotifNotification.attributesSnapshotJson ??
      preparedNotifNotification.attributes_snapshot_json ??
      "";
    const s = raw == null ? "" : String(raw).trim();
    if (!s) {
      return { body: "(пусто)", isJson: false };
    }
    try {
      const parsed = JSON.parse(s);
      return { body: JSON.stringify(parsed, null, 2), isJson: true };
    } catch {
      return { body: s, isJson: false };
    }
  }, [preparedNotifNotification]);

  const preparedNotifBodyIframeSrcDoc = useMemo(() => {
    const body = preparedNotifNotification?.bodyRendered ?? preparedNotifNotification?.body_rendered ?? "";
    const html = String(body ?? "");
    const safe = html.replace(/<\/iframe/gi, "<\\/iframe");
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{margin:8px;font-family:system-ui,sans-serif;font-size:13px;word-break:break-word;}</style></head><body>${safe}</body></html>`;
  }, [preparedNotifNotification]);

  const incomingLogPayloadFormatted = useMemo(
    () =>
      incomingLogDetail
        ? formatKafkaValueForModal(
            incomingLogDetail.payloadJson ?? incomingLogDetail.payload_json ?? ""
          )
        : null,
    [incomingLogDetail]
  );

  const downloadIncomingLogPayloadJson = useCallback(() => {
    const id = selectedIncomingLogId;
    if (!id || !incomingLogPayloadFormatted) {
      return;
    }
    const blob = new Blob([incomingLogPayloadFormatted.body], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `incoming-event-log-${id}.json`;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, [selectedIncomingLogId, incomingLogPayloadFormatted]);

  const incomingLogLinkedPreparedNotif = incomingLogLinkedPrepared?.notification ?? null;
  const incomingLogLinkedPreparedRecipients = incomingLogLinkedPrepared?.recipients ?? [];

  const incomingLogLinkedPreparedBodyIframeSrcDoc = useMemo(() => {
    const body =
      incomingLogLinkedPreparedNotif?.bodyRendered ?? incomingLogLinkedPreparedNotif?.body_rendered ?? "";
    const html = String(body ?? "");
    const safe = html.replace(/<\/iframe/gi, "<\\/iframe");
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{margin:8px;font-family:system-ui,sans-serif;font-size:13px;word-break:break-word;}</style></head><body>${safe}</body></html>`;
  }, [incomingLogLinkedPreparedNotif]);

  useEffect(() => {
    if (!incomingLogLinkedPreparedNotif) {
      setIncomingLogNotifBodyModalOpen(false);
    }
  }, [incomingLogLinkedPreparedNotif]);

  useEffect(() => {
    if (!preparedNotifNotification) {
      setPreparedNotifNotifBodyModalOpen(false);
    }
  }, [preparedNotifNotification]);

  const incomingLogPreparedRecipientsTableWidthSum = useMemo(() => {
    return INCOMING_LOG_PREPARED_RECIPIENTS_COL_KEYS.reduce(
      (sum, key) =>
        sum +
        (incomingLogPreparedRecipientsColWidths[key] ?? INCOMING_LOG_PREPARED_RECIPIENTS_DEFAULT_WIDTHS[key]),
      0
    );
  }, [incomingLogPreparedRecipientsColWidths]);

  useEffect(() => {
    incomingLogPreparedRecipientsColWidthsRef.current = incomingLogPreparedRecipientsColWidths;
  }, [incomingLogPreparedRecipientsColWidths]);

  useEffect(() => {
    safeLocalStorageSetItem(
      INCOMING_LOG_PREPARED_RECIPIENTS_WIDTHS_STORAGE_KEY,
      JSON.stringify(incomingLogPreparedRecipientsColWidths)
    );
  }, [incomingLogPreparedRecipientsColWidths]);

  const fitPreparedRecipientsTableForWrapper = useCallback((wrapper) => {
    if (!wrapper) {
      return;
    }
    const cw = wrapper.clientWidth;
    const target = Number.isFinite(cw) && cw > 0 ? Math.max(0, cw - 8) : 0;
    if (target < MIN_COLUMN_WIDTH * INCOMING_LOG_PREPARED_RECIPIENTS_COL_KEYS.length) {
      return;
    }
    const rendered = INCOMING_LOG_PREPARED_RECIPIENTS_COL_KEYS.map((key) => ({
      key,
      width:
        Number(incomingLogPreparedRecipientsColWidthsRef.current[key]) ||
        INCOMING_LOG_PREPARED_RECIPIENTS_DEFAULT_WIDTHS[key]
    }));
    const scaled = fitListColumnsToTargetWidth(rendered, target);
    if (!scaled) {
      return;
    }
    setIncomingLogPreparedRecipientsColWidths((prev) => {
      const next = { ...prev };
      for (const column of scaled) {
        next[column.key] = column.width;
      }
      const unchanged = INCOMING_LOG_PREPARED_RECIPIENTS_COL_KEYS.every((key) => next[key] === prev[key]);
      return unchanged ? prev : next;
    });
  }, []);

  const fitIncomingLogPreparedRecipientsTable = useCallback(() => {
    fitPreparedRecipientsTableForWrapper(incomingLogPreparedRecipientsTableWrapRef.current);
  }, [fitPreparedRecipientsTableForWrapper]);

  const handleIncomingLogPreparedRecipientsPairResizeStart = useCallback((pairLeftIndex, event) => {
    event.preventDefault();
    event.stopPropagation();
    const keys = INCOMING_LOG_PREPARED_RECIPIENTS_COL_KEYS;
    const i = Number(pairLeftIndex);
    if (!Number.isInteger(i) || i < 0 || i >= keys.length - 1) {
      return;
    }
    const leftKey = keys[i];
    const rightKey = keys[i + 1];
    const startLeft =
      Number(incomingLogPreparedRecipientsColWidthsRef.current[leftKey] ?? INCOMING_LOG_PREPARED_RECIPIENTS_DEFAULT_WIDTHS[leftKey]) ||
      INCOMING_LOG_PREPARED_RECIPIENTS_DEFAULT_WIDTHS[leftKey];
    const startRight =
      Number(incomingLogPreparedRecipientsColWidthsRef.current[rightKey] ?? INCOMING_LOG_PREPARED_RECIPIENTS_DEFAULT_WIDTHS[rightKey]) ||
      INCOMING_LOG_PREPARED_RECIPIENTS_DEFAULT_WIDTHS[rightKey];
    incomingLogPreparedRecipientsPairResizeRef.current = {
      leftKey,
      rightKey,
      startX: event.clientX,
      startLeft,
      startRight
    };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    const handleMouseMove = (moveEvent) => {
      if (!incomingLogPreparedRecipientsPairResizeRef.current) {
        return;
      }
      const { leftKey: lk, rightKey: rk, startX: sx, startLeft: sl, startRight: sr } =
        incomingLogPreparedRecipientsPairResizeRef.current;
      const delta = moveEvent.clientX - sx;
      let wL = Math.round(sl + delta);
      let wR = Math.round(sr - delta);
      if (wL < MIN_COLUMN_WIDTH) {
        wR -= MIN_COLUMN_WIDTH - wL;
        wL = MIN_COLUMN_WIDTH;
      }
      if (wR < MIN_COLUMN_WIDTH) {
        wL -= MIN_COLUMN_WIDTH - wR;
        wR = MIN_COLUMN_WIDTH;
      }
      setIncomingLogPreparedRecipientsColWidths((prev) => ({
        ...prev,
        [lk]: wL,
        [rk]: wR
      }));
    };
    const handleMouseUp = () => {
      incomingLogPreparedRecipientsPairResizeRef.current = null;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  }, []);

  useLayoutEffect(() => {
    if (!incomingLogDetailOpen || incomingLogDetailTab !== INCOMING_LOG_DETAIL_TAB.NOTIFICATION) {
      return undefined;
    }
    const wrapper = incomingLogPreparedRecipientsTableWrapRef.current;
    if (!wrapper) {
      return undefined;
    }
    const run = () => {
      fitIncomingLogPreparedRecipientsTable();
    };
    run();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(run) : null;
    if (ro) {
      ro.observe(wrapper);
    }
    window.addEventListener("resize", run);
    return () => {
      window.removeEventListener("resize", run);
      if (ro) {
        ro.disconnect();
      }
    };
  }, [
    incomingLogDetailOpen,
    incomingLogDetailTab,
    incomingLogLinkedPreparedNotif,
    fitIncomingLogPreparedRecipientsTable
  ]);

  useLayoutEffect(() => {
    if (!preparedNotifDetailOpen || preparedNotifCardTab !== PREPARED_NOTIF_CARD_TAB.CONTENT) {
      return undefined;
    }
    const wrapper = preparedNotifRecipientsTableWrapRef.current;
    if (!wrapper) {
      return undefined;
    }
    const run = () => fitPreparedRecipientsTableForWrapper(wrapper);
    run();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(run) : null;
    if (ro) {
      ro.observe(wrapper);
    }
    window.addEventListener("resize", run);
    return () => {
      window.removeEventListener("resize", run);
      if (ro) {
        ro.disconnect();
      }
    };
  }, [
    preparedNotifDetailOpen,
    preparedNotifCardTab,
    preparedNotifRecipients,
    preparedNotifNotification,
    fitPreparedRecipientsTableForWrapper
  ]);

  const topicTableInlineStyle = useMemo(
    () =>
      topicTableLayoutWidthPx != null
        ? {
            width: topicTableLayoutWidthPx,
            minWidth: topicTableLayoutWidthPx,
            maxWidth: topicTableLayoutWidthPx,
            tableLayout: "fixed",
            boxSizing: "border-box"
          }
        : undefined,
    [topicTableLayoutWidthPx]
  );

  const beginTopicColResize = useCallback((e, leftIdx) => {
    e.preventDefault();
    e.stopPropagation();
    const wrap = topicTableScrollRef.current;
    if (!wrap) {
      return;
    }
    const table = wrap.querySelector('table[data-kafka-topic-table="body"]');
    if (!table) {
      return;
    }
    const w = table.getBoundingClientRect().width || table.clientWidth;
    if (w <= 0) {
      return;
    }
    const prev = topicColPctRef.current;
    const startPair = [prev[leftIdx], prev[leftIdx + 1]];
    const sum = startPair[0] + startPair[1];
    const minW = 4;
    const startX = e.clientX;

    const onMove = (ev) => {
      const deltaPct = ((ev.clientX - startX) / w) * 100;
      let nextL = startPair[0] + deltaPct;
      nextL = Math.min(Math.max(nextL, minW), sum - minW);
      const nextR = sum - nextL;
      setTopicColPct((cur) => {
        const next = [...cur];
        next[leftIdx] = Number(nextL.toFixed(2));
        next[leftIdx + 1] = Number(nextR.toFixed(2));
        return next;
      });
    };

    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }, []);

  const apiCall = async (path, method, body) => {
    const url = `${apiBaseUrl.replace(/\/$/, "")}/kafka-event-producer${path}`;
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body ?? {})
    });
    if (!res.ok) {
      const t = await res.text();
      throw new Error(t || `HTTP ${res.status}`);
    }
    return res.json();
  };

  const handleKafkaProfileChange = async (profileId) => {
    if (!profileId) {
      return;
    }
    setLoading(true);
    try {
      const b = apiBaseUrl.replace(/\/$/, "");
      const res = await fetch(`${b}/kafka-connection-settings/activate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profileId })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        throw new Error(data.error || `Ошибка ${res.status}`);
      }
      showSystemSuccessToast(typeof data.message === "string" ? data.message : "Профиль применён");
      setIntervalSeconds(Math.max(1, Number(data.intervalSeconds ?? 10) || 10));
      await fetchStatus();
    } catch (e) {
      showSystemErrorToast?.(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  const handleStart = async () => {
    setLoading(true);
    try {
      const data = await apiCall("/start", "POST", {
        intervalSeconds: Math.max(1, intervalSeconds)
      });
      setStatus(data);
      setIntervalSeconds(Math.max(1, Number(data.intervalSeconds ?? intervalSeconds) || intervalSeconds));
    } catch (e) {
      showSystemErrorToast?.(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  const handleStop = async () => {
    setLoading(true);
    try {
      const data = await apiCall("/stop", "POST", {});
      setStatus(data);
    } catch (e) {
      showSystemErrorToast?.(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  const handleSaveConfig = async () => {
    setLoading(true);
    try {
      const data = await apiCall("/config", "PUT", {
        intervalSeconds: Math.max(1, intervalSeconds)
      });
      setStatus(data);
      setIntervalSeconds(Math.max(1, Number(data.intervalSeconds ?? intervalSeconds) || intervalSeconds));
      showSystemSuccessToast?.("Интервал сохранён в профиле");
    } catch (e) {
      showSystemErrorToast?.(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  const running = Boolean(status?.running);

  const producerDrawerThemeCssVars = useMemo(
    () =>
      isDarkThemeEnabled
        ? {
            "--main-bg": "#3c4854",
            "--main-text": "#f2f3f4",
            "--modal-bg": "transparent",
            "--modal-text": "#f2f3f4",
            "--modal-border": "#788696ff",
            "--link-color": "#93ccffff"
          }
        : {
            "--main-bg": "var(--default-white, #ffffff)",
            "--main-text": "var(--steel-90)",
            "--modal-bg": "transparent",
            "--modal-text": "var(--steel-90)",
            "--modal-border": "var(--unique-divider, #c1c6c8)",
            "--link-color": "#2a8cff"
          },
    [isDarkThemeEnabled]
  );

  const topicLabelForClear = String(status?.topic ?? "").trim() || "—";
  const kafkaProfiles = Array.isArray(status?.kafkaProfiles) ? status.kafkaProfiles : [];
  const activeKafkaProfileId = String(status?.activeKafkaProfileId ?? "");
  const kafkaProfileSelectOptions = useMemo(
    () =>
      kafkaProfiles.map((p) => ({
        value: p.id,
        label: String(p.name ?? "").trim() || p.id
      })),
    [kafkaProfiles]
  );

  const showLaunchToolbarButton = useMemo(
    () => isStrictLoopbackKafkaBootstrap(status?.bootstrapServers),
    [status?.bootstrapServers]
  );

  const confirmClearTopic = async () => {
    setClearingTopic(true);
    try {
      const url = `${apiBaseUrl.replace(/\/$/, "")}/kafka-event-producer/topic/clear`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}"
      });
      if (!res.ok) {
        throw new Error(await readHttpErrorMessage(res));
      }
      setPendingTopicClear(false);
      if (topicDetailCloseTimerRef.current) {
        window.clearTimeout(topicDetailCloseTimerRef.current);
        topicDetailCloseTimerRef.current = null;
      }
      setTopicMessageDetailLayoutOpen(false);
      setSelectedMessageKey(null);
      setValueModalRow(null);
      setTopicTableLayoutWidthPx(null);
      showSystemSuccessToast("Топик очищен");
      await fetchTopicSnapshot(true);
    } catch (e) {
      showSystemErrorToast?.(e instanceof Error ? e.message : String(e));
    } finally {
      setClearingTopic(false);
    }
  };

  const topicBusy = topicLoading || clearingTopic;

  const setPageGuarded = useCallback(
    (updater) => {
      if (topicBusy) {
        return;
      }
      setCurrentPage((prev) => (typeof updater === "function" ? updater(prev) : updater));
    },
    [topicBusy]
  );

  const setPageSizeGuarded = useCallback(
    (updater) => {
      if (topicBusy) {
        return;
      }
      setPageSize((prev) => (typeof updater === "function" ? updater(prev) : updater));
    },
    [topicBusy]
  );

  const valueModalFormatted = useMemo(
    () => (valueModalRow ? formatKafkaValueForModal(valueModalRow.value) : null),
    [valueModalRow]
  );

  useEffect(() => {
    if (!valueModalRow) {
      return undefined;
    }
    const onKey = (e) => {
      if (e.key === "Escape") {
        closeTopicMessageDetail();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [valueModalRow, closeTopicMessageDetail]);

  useEffect(() => {
    if (!incomingLogDetailOpen) {
      return undefined;
    }
    const onKey = (e) => {
      if (e.key === "Escape") {
        closeIncomingLogDetail();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [incomingLogDetailOpen, closeIncomingLogDetail]);

  useEffect(() => {
    if (!preparedNotifDetailOpen) {
      return undefined;
    }
    const onKey = (e) => {
      if (e.key === "Escape") {
        closePreparedNotifDetail();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [preparedNotifDetailOpen, closePreparedNotifDetail]);

  useEffect(() => {
    if (!pendingKafkaProfileSwitch) {
      return undefined;
    }
    const onKey = (e) => {
      if (e.key === "Escape" && !loading) {
        setPendingKafkaProfileSwitch(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pendingKafkaProfileSwitch, loading]);

  return (
    <>
    {pendingKafkaProfileSwitch ? (
      <div
        className={`modal-overlay${isDarkThemeEnabled ? " modal-theme-dark" : ""}`}
        role="presentation"
        onClick={(e) => {
          if (e.target === e.currentTarget && !loading) {
            setPendingKafkaProfileSwitch(null);
          }
        }}
      >
        <div
          className="modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="kafka-producer-profile-switch-title"
          onClick={(e) => e.stopPropagation()}
        >
          <p className="result-message" id="kafka-producer-profile-switch-title">
            Подключить профиль «{pendingKafkaProfileSwitch.label}» к Kafka? Будет активировано выбранное подключение.
          </p>
          <div className="confirm-actions" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
            <Button
              type="button"
              variant="primary"
              color="brand"
              size="m"
              disabled={loading}
              onClick={() => {
                const { profileId } = pendingKafkaProfileSwitch;
                setPendingKafkaProfileSwitch(null);
                void handleKafkaProfileChange(profileId);
              }}
              startIcon={<IconCheck aria-hidden />}
            >
              Да
            </Button>
            <Button
              type="button"
              variant="secondary"
              color="grey"
              size="m"
              disabled={loading}
              onClick={() => setPendingKafkaProfileSwitch(null)}
              startIcon={<IconClose aria-hidden />}
            >
              Нет
            </Button>
          </div>
        </div>
      </div>
    ) : null}
    <div
      className={`kafka-event-producer-page list-content-layout report-settings-layout nb-monitoring-page${isDarkThemeEnabled ? " dark" : ""}`}
    >
      <div className="nb-monitoring-tabs-shell">
        <div className="nb-monitoring-tabs-header-row">
          <Tabs className="nb-monitoring-tabs" scrollable>
            <Tabs.Tab
              label="Сообщения топика"
              active={monitoringTab === MONITORING_TAB.TOPIC}
              onClick={() => goMonitoringTab(MONITORING_TAB.TOPIC)}
            />
            <Tabs.Tab
              label="Журнал приёма"
              active={monitoringTab === MONITORING_TAB.INCOMING_LOG}
              onClick={() => goMonitoringTab(MONITORING_TAB.INCOMING_LOG)}
            />
            <Tabs.Tab
              label="Уведомления"
              active={monitoringTab === MONITORING_TAB.NOTIFICATIONS}
              onClick={() => goMonitoringTab(MONITORING_TAB.NOTIFICATIONS)}
            />
          </Tabs>
          {monitoringTab === MONITORING_TAB.TOPIC ? (
            <div className="kafka-producer-topic-toolbar kafka-producer-topic-toolbar--tabs-row">
              <div className="kafka-producer-topic-toolbar-actions">
                <Button
                  type="button"
                  variant="secondary"
                  color="ghost"
                  size="m"
                  onClick={() => void fetchTopicSnapshot(true)}
                  disabled={topicBusy}
                  startIcon={<IconRefresh aria-hidden />}
                >
                  {topicLoading ? "Загрузка…" : "Обновить"}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  color="ghost"
                  size="m"
                  onClick={() => setTopicProducerDrawerOpen(true)}
                  disabled={topicBusy}
                >
                  {showLaunchToolbarButton ? "Запуск" : "Подключение"}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  color="error"
                  size="m"
                  onClick={() => setPendingTopicClear(true)}
                  disabled={topicBusy}
                  startIcon={<IconTrash aria-hidden />}
                >
                  Очистить
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  color="ghost"
                  size="m"
                  disabled={topicBusy}
                  onClick={() => {
                    setFilterTopicEventTypeCodes([]);
                    setFilterMessageDateFrom("");
                    setFilterMessageDateTo("");
                    setCurrentPage(1);
                  }}
                >
                  Удалить фильтр
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  color="ghost"
                  size="m"
                  disabled={topicBusy}
                  onClick={() => setTopicColPct([...DEFAULT_TOPIC_COL_PCT])}
                >
                  Выровнять
                </Button>
              </div>
            </div>
          ) : null}
          {monitoringTab === MONITORING_TAB.INCOMING_LOG ? (
            <div className="kafka-producer-topic-toolbar kafka-producer-topic-toolbar--tabs-row">
              <div className="kafka-producer-topic-toolbar-actions">
                <Button
                  type="button"
                  variant="secondary"
                  color="ghost"
                  size="m"
                  onClick={() => void fetchIncomingLogList(true)}
                  disabled={incomingLogLoading}
                  startIcon={<IconRefresh aria-hidden />}
                >
                  {incomingLogLoading ? "Загрузка…" : "Обновить"}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  color="ghost"
                  size="m"
                  onClick={() => void handleIncomingLogExportExcel()}
                  disabled={
                    incomingLogLoading ||
                    incomingLogExportBusy ||
                    incomingLogTotalRowCount <= 0
                  }
                  startIcon={<IconDownload aria-hidden />}
                >
                  {incomingLogExportBusy ? "Выгрузка…" : "Выгрузить в Excel"}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  color="ghost"
                  size="m"
                  onClick={() => setIsIncomingLogRetentionOpen(true)}
                  startIcon={<IconSliders aria-hidden />}
                >
                  Политика хранения
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  color="ghost"
                  size="m"
                  onClick={clearIncomingLogFilters}
                  disabled={incomingLogLoading}
                  startIcon={<IconClearFilter aria-hidden />}
                >
                  Удалить фильтр
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  color="ghost"
                  size="m"
                  onClick={handleIncomingLogAlignColumns}
                  disabled={incomingLogLoading}
                  startIcon={<IconAlignColumns aria-hidden />}
                >
                  Выровнять
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  color="ghost"
                  size="m"
                  onClick={() => setIsIncomingLogColumnSettingsOpen(true)}
                  disabled={incomingLogLoading}
                  startIcon={<IconSettings aria-hidden />}
                >
                  Настройка
                </Button>
              </div>
            </div>
          ) : null}
          {monitoringTab === MONITORING_TAB.NOTIFICATIONS ? (
            <div className="kafka-producer-topic-toolbar kafka-producer-topic-toolbar--tabs-row">
              <div className="kafka-producer-topic-toolbar-actions">
                <Button
                  type="button"
                  variant="secondary"
                  color="ghost"
                  size="m"
                  onClick={() => void fetchPreparedNotifList(true)}
                  disabled={preparedNotifLoading}
                  startIcon={<IconRefresh aria-hidden />}
                >
                  {preparedNotifLoading ? "Загрузка…" : "Обновить"}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  color="ghost"
                  size="m"
                  onClick={() => void handlePreparedNotifExportExcel()}
                  disabled={
                    preparedNotifLoading || preparedNotifExportBusy || preparedNotifSortedRows.length <= 0
                  }
                  startIcon={<IconDownload aria-hidden />}
                >
                  {preparedNotifExportBusy ? "Выгрузка…" : "Выгрузить в Excel"}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  color="ghost"
                  size="m"
                  onClick={clearPreparedNotifFilters}
                  disabled={preparedNotifLoading}
                  startIcon={<IconClearFilter aria-hidden />}
                >
                  Удалить фильтр
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  color="ghost"
                  size="m"
                  onClick={handlePreparedNotifAlignColumns}
                  disabled={preparedNotifLoading}
                  startIcon={<IconAlignColumns aria-hidden />}
                >
                  Выровнять
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  color="ghost"
                  size="m"
                  onClick={() => setIsPreparedNotifColumnSettingsOpen(true)}
                  disabled={preparedNotifLoading}
                  startIcon={<IconSettings aria-hidden />}
                >
                  Настройка
                </Button>
              </div>
            </div>
          ) : null}
        </div>

        {monitoringTab === MONITORING_TAB.INCOMING_LOG ? (
          <>
            <div
              className={`nb-monitoring-topic-split list-content-layout report-settings-layout notification-aqg-page${
                incomingLogDetailOpen ? " split-view" : ""
              }${isDarkThemeEnabled ? " dark" : ""}`}
            >
              <div
                className={`list-content-main nb-monitoring-kafka-topic-list-column kafka-producer-split-root kafka-producer-split-root--topic-messages-full nb-monitoring-tab-panel-incoming-log nb-monitoring-incoming-log-list-root${
                  topicListLayoutTransitionsOn ? " notification-list-layout-transitions-on" : ""
                }`}
                role="tabpanel"
                aria-label="Журнал приёма событий"
              >
                <div className="kafka-producer-split-right kafka-producer-split-right--topic-messages-only">
                  {incomingLogError ? (
                    <p className="kafka-event-producer-error kafka-producer-topic-error">{incomingLogError}</p>
                  ) : null}
                  <div
                    ref={incomingLogTableWrapperRef}
                    className="table-wrapper kafka-producer-topic-table-wrapper notification-list-table-host"
                    tabIndex={0}
                  >
                    <Box
                      display="block"
                      gap={0}
                      p={0}
                      color="inherit"
                      className="notification-aqg-table-ds-box notification-list-table-card kafka-producer-topic-table-card nb-monitoring-kafka-topic-table-box"
                      background={isDarkThemeEnabled ? "var(--modal-bg, #475363)" : "var(--unique-white, #fff)"}
                      border={
                        isDarkThemeEnabled
                          ? "1px solid var(--modal-border, #788696)"
                          : "1px solid var(--steel-30, #d7dade)"
                      }
                      borderRadius={8}
                      st={{ boxSizing: "border-box" }}
                    >
                      <div className="nb-dep-list-table-split">
                        <div className="nb-dep-list-table-outer-x" ref={incomingLogListOuterXRef}>
                          <div className="nb-dep-list-table-inner" style={incomingLogListSplitInnerStyle}>
                            <div className="notification-list-table-scroll nb-dep-list-table-head-wrap nb-dep-list-table-head-scroll">
                              <table
                                ref={incomingLogListHeadTableRef}
                                className="employee-grid nb-monitoring-kafka-topic-grid nb-monitoring-incoming-log-grid"
                                data-incoming-log-table="head"
                                style={incomingLogTableInlineStyle}
                              >
                                <IncomingLogListColgroup
                                  columns={incomingLogVisibleDataColumns}
                                  columnWidths={incomingLogColumnWidths}
                                />
                                <thead>
                                  <tr>
                                    {incomingLogVisibleDataColumns.map((column) => {
                                      const sortField = column.sortField;
                                      const columnSortDirection = sortField
                                        ? getIncomingLogSortDirectionForField(sortField)
                                        : null;
                                      const columnSortOrder = sortField
                                        ? getIncomingLogSortOrderForField(sortField)
                                        : null;
                                      const sortIcon =
                                        columnSortDirection === "ASC"
                                          ? "▲"
                                          : columnSortDirection === "DESC"
                                            ? "▼"
                                            : null;
                                      return (
                                        <th key={column.key} className={CLAIMS_ISSUES_TABLE_HEAD_TH_CLASSNAME}>
                                          <div className="employee-grid-header-cell-inner">
                                            <div className={NB_TABLE_HEAD_CONTENT_CLASSNAME}>
                                              {sortField ? (
                                                <Button
                                                  type="button"
                                                  variant="secondary"
                                                  color="ghost"
                                                  size="s"
                                                  className={`column-sort-button${columnSortDirection ? " active" : ""}`}
                                                  onClick={() => incomingLogHandleSortClick(sortField)}
                                                >
                                                  <Typography variant="Body2-Medium" color="inherit">
                                                    {column.title}
                                                  </Typography>
                                                  {sortIcon && (
                                                    <span className="sort-icon-group">
                                                      <span className="sort-icon">{sortIcon}</span>
                                                      {columnSortOrder && (
                                                        <span className="sort-order-index">{columnSortOrder}</span>
                                                      )}
                                                    </span>
                                                  )}
                                                </Button>
                                              ) : (
                                                <div className="column-sort-button">
                                                  <Typography variant="Body2-Medium" color="inherit">
                                                    {column.title}
                                                  </Typography>
                                                </div>
                                              )}
                                            </div>
                                            <span
                                              className="column-resize-handle"
                                              onMouseDown={(event) => incomingLogHandleResizeStart(column.key, event)}
                                              role="presentation"
                                            />
                                          </div>
                                        </th>
                                      );
                                    })}
                                  </tr>
                                  <tr className="filter-row">
                                    {incomingLogVisibleDataColumns.map((column) => (
                                      <th
                                        key={`il-f-${column.key}`}
                                        className={CLAIMS_ISSUES_TABLE_HEAD_TH_CLASSNAME}
                                      >
                                        {column.key === "createdAt" ? (
                                          <div className="nb-claims-filter nb-monitoring-incoming-log-created-filter">
                                            <div className="nb-incoming-log-created-filter-with-external-icon">
                                              <div
                                                className="nb-incoming-log-created-filter__icon-cell"
                                                aria-hidden
                                              >
                                                <div style={{ display: "flex", alignItems: "center" }}>
                                                  <Icon
                                                    name="IconColumnFilter24"
                                                    htmlColor="var(--steel-60)"
                                                    containerSize={24}
                                                  />
                                                </div>
                                              </div>
                                              <div className="nb-incoming-log-created-filter__field-wrap">
                                                <DatePicker
                                                  className="nb-incoming-log-created-datepicker"
                                                  type="period"
                                                  level="day"
                                                  size="m"
                                                  label=""
                                                  placeholder="Фильтр"
                                                  valueFrom={incomingLogCreatedFilterFromDate}
                                                  valueTo={incomingLogCreatedFilterToDate}
                                                  onPeriodChange={incomingLogOnCreatedPeriodChange}
                                                  reset={Boolean(
                                                    incomingLogFilters.createdAtFrom || incomingLogFilters.createdAtTo
                                                  )}
                                                  onReset={incomingLogClearCreatedAtPeriod}
                                                  withPortal
                                                  portalContainerId="root"
                                                  aria-label="Журнал приёма: фильтр «Создано», период дат"
                                                />
                                              </div>
                                            </div>
                                          </div>
                                        ) : column.key === "processingStatus" ? (
                                          <div className="nb-claims-filter">
                                            <div
                                              className="nb-claims-filter-select nb-claims-filter-select--kafka-event-type"
                                              data-ui-filter-select="true"
                                            >
                                              <div
                                                className="nb-claims-filter-select__icon"
                                                data-ui-select-custom-icon="true"
                                              >
                                                <div style={{ display: "flex", alignItems: "center" }}>
                                                  <Icon
                                                    name="IconFormatListOutlined24"
                                                    htmlColor="var(--steel-60)"
                                                    containerSize={24}
                                                  />
                                                </div>
                                              </div>
                                              <div className="nb-claims-filter-select__simpleselect-wrap">
                                                <NbFilterCheckboxMultiSelect
                                                  className="nb-simple-select--in-filter"
                                                  options={incomingLogProcessingStatusCheckboxOptions}
                                                  value={normalizeIncomingLogMultiStringFilter(
                                                    incomingLogFilters.processingStatus
                                                  )}
                                                  onChange={(next) =>
                                                    incomingLogHandleFilterChange("processingStatus", next)
                                                  }
                                                  disabled={incomingLogLoading}
                                                  placeholder="Все статусы"
                                                  ariaLabel="Фильтр: статус обработки"
                                                  menuMinWidthPx={520}
                                                  menuMaxHeightPx={320}
                                                  searchable
                                                />
                                              </div>
                                            </div>
                                          </div>
                                        ) : column.key === "eventTypeCode" ? (
                                          <div className="nb-claims-filter">
                                            <div
                                              className="nb-claims-filter-select nb-claims-filter-select--kafka-event-type"
                                              data-ui-filter-select="true"
                                            >
                                              <div
                                                className="nb-claims-filter-select__icon"
                                                data-ui-select-custom-icon="true"
                                              >
                                                <div style={{ display: "flex", alignItems: "center" }}>
                                                  <Icon
                                                    name="IconFormatListOutlined24"
                                                    htmlColor="var(--steel-60)"
                                                    containerSize={24}
                                                  />
                                                </div>
                                              </div>
                                              <div className="nb-claims-filter-select__simpleselect-wrap">
                                                <NbFilterCheckboxMultiSelect
                                                  className="nb-simple-select--in-filter"
                                                  options={incomingLogEventTypeCheckboxOptions}
                                                  value={normalizeIncomingLogMultiStringFilter(
                                                    incomingLogFilters.eventTypeCode
                                                  )}
                                                  onChange={(next) =>
                                                    incomingLogHandleFilterChange("eventTypeCode", next)
                                                  }
                                                  disabled={incomingLogLoading}
                                                  placeholder="Все типы"
                                                  ariaLabel="Фильтр по типу события"
                                                  menuMinWidthPx={800}
                                                  menuMaxHeightPx={360}
                                                  searchable
                                                />
                                              </div>
                                            </div>
                                          </div>
                                        ) : (
                                          <div className="nb-claims-filter">
                                            <FilterInput
                                              value={incomingLogFilters[column.key] ?? ""}
                                              onChange={(e) => incomingLogHandleFilterChange(column.key, e.target.value)}
                                              placeholder={
                                                column.key === "kafkaTopic"
                                                  ? "Пусто — все; API: http или __http_ingest__"
                                                  : "Фильтр"
                                              }
                                              aria-label={`Фильтр: ${column.title}`}
                                              reset
                                              onReset={() => incomingLogHandleFilterChange(column.key, "")}
                                              icon={
                                                <div style={{ display: "flex", alignItems: "center" }}>
                                                  <Icon
                                                    name="IconColumnFilter24"
                                                    htmlColor="var(--steel-60)"
                                                    containerSize={24}
                                                  />
                                                </div>
                                              }
                                            />
                                          </div>
                                        )}
                                      </th>
                                    ))}
                                  </tr>
                                </thead>
                              </table>
                            </div>
                            <div
                              ref={incomingLogTableScrollRef}
                              className="notification-list-table-scroll nb-dep-list-table-body-scroll"
                            >
                              <table
                                ref={incomingLogTableRef}
                                className="employee-grid nb-monitoring-kafka-topic-grid nb-monitoring-incoming-log-grid"
                                data-incoming-log-table="body"
                                style={incomingLogTableInlineStyle}
                              >
                                <IncomingLogListColgroup
                                  columns={incomingLogVisibleDataColumns}
                                  columnWidths={incomingLogColumnWidths}
                                />
                                <tbody>
                                  {incomingLogLoading && incomingLogRows.length === 0 ? (
                                    <tr>
                                      <FormListLoadingCell
                                        colSpan={Math.max(1, incomingLogVisibleDataColumns.length)}
                                        label="Загрузка…"
                                      />
                                    </tr>
                                  ) : null}
                                  {!incomingLogLoading &&
                                  incomingLogVisibleDataColumns.length === 0 &&
                                  !incomingLogError ? (
                                    <tr>
                                      <td colSpan={1}>Все столбцы скрыты — откройте «Настройка».</td>
                                    </tr>
                                  ) : null}
                                  {!incomingLogLoading &&
                                  incomingLogVisibleDataColumns.length > 0 &&
                                  incomingLogRows.length === 0 &&
                                  !incomingLogError ? (
                                    <tr>
                                      <td colSpan={incomingLogVisibleDataColumns.length}>
                                        Нет записей в журнале приёма.
                                      </td>
                                    </tr>
                                  ) : null}
                                  {!incomingLogLoading &&
                                  incomingLogVisibleDataColumns.length > 0 &&
                                  incomingLogSortedRows.length === 0 &&
                                  incomingLogRows.length > 0 &&
                                  !incomingLogError ? (
                                    <tr>
                                      <td colSpan={incomingLogVisibleDataColumns.length}>
                                        Нет строк по условию фильтра. Для событий по HTTP в данных топик{" "}
                                        <code style={{ fontSize: "0.95em" }}>__http_ingest__</code> (в таблице —
                                        «HTTP (API)»): очистите фильтр по колонке «Топик», если там осталось имя
                                        Kafka-топика.
                                      </td>
                                    </tr>
                                  ) : null}
                                  {incomingLogVisibleDataColumns.length > 0
                                    ? incomingLogSortedRows.map((row, i) => {
                                        const rid = String(row.id ?? "").trim();
                                        const isSelected = rid !== "" && selectedIncomingLogId === rid;
                                        const statusRowBg = incomingLogRowStatusBackground(row, incomingLogStatusRowColors);
                                        return (
                                          <tr
                                            key={`${rid || "row"}-${i}`}
                                            className={[
                                              "nb-monitoring-kafka-message-row",
                                              isSelected ? "selected-row" : ""
                                            ]
                                              .filter(Boolean)
                                              .join(" ")}
                                            style={statusRowBg ? { backgroundColor: statusRowBg } : undefined}
                                            tabIndex={0}
                                            role="button"
                                            aria-selected={isSelected}
                                            onClick={() => openIncomingLogDetail(row)}
                                            onKeyDown={(e) => {
                                              if (e.key === "Enter" || e.key === " ") {
                                                e.preventDefault();
                                                openIncomingLogDetail(row);
                                              }
                                            }}
                                          >
                                            {incomingLogVisibleDataColumns.map((column) => {
                                              return (
                                                <td key={column.key}>
                                                  <GridTruncatedCell
                                                    displayText={(() => {
                                                      if (column.key === "createdAt") {
                                                        return formatMonitoringDateTime(
                                                          row.createdAt ?? row.created_at
                                                        );
                                                      }
                                                      if (column.key === "eventTypeCode") {
                                                        const code = String(
                                                          pickIncomingLogCellString(row, "eventTypeCode") ?? ""
                                                        ).trim();
                                                        if (!code) {
                                                          return "—";
                                                        }
                                                        return eventTypeByCode.get(code) ?? code;
                                                      }
                                                      if (column.key === "kafkaTopic") {
                                                        const t = pickIncomingLogCellString(row, "kafkaTopic");
                                                        const d = formatIncomingLogKafkaTopicForDisplay(t);
                                                        return d || "—";
                                                      }
                                                      return pickIncomingLogCellString(row, column.key) || "—";
                                                    })()}
                                                  />
                                                </td>
                                              );
                                            })}
                                          </tr>
                                        );
                                      })
                                    : null}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        </div>
                      </div>
                      <div className="notification-list-table-card-footer notification-aqg-bottom kafka-producer-bottom-controls nb-monitoring-kafka-message-card-footer">
                        <div className="grid-controls notification-list-pagination-row">
                          <div className="notification-list-ds-pagination-wrap">
                            <Pagination
                              currentPage={incomingLogPage}
                              setCurrentPage={setIncomingLogPage}
                              maxPageCount={incomingLogTotalPages}
                              elementsPerPage={incomingLogPageSize}
                              setElementsPerPage={setIncomingLogPageSizeGuarded}
                              withSelect
                              pageSizes={INCOMING_LOG_PAGE_SIZES}
                              itemsLabel="записей"
                            />
                          </div>
                        </div>
                      </div>
                    </Box>
                  </div>
                </div>
              </div>

              <aside
                className={`employee-card-panel report-card-panel notification-aqg-card nb-monitoring-kafka-message-detail-card${
                  incomingLogDetailOpen ? " open" : ""
                }`}
                aria-hidden={!incomingLogDetailOpen}
                aria-label="Карточка записи журнала приёма"
              >
                {incomingLogDetailOpen && selectedIncomingLogId ? (
                  <>
                    <div className="employee-card-panel-header">
                      <h2 id="incoming-log-detail-title">Запись журнала приёма</h2>
                      <NbFilterLikeResetIconButton
                        type="button"
                        aria-label="Закрыть карточку"
                        data-tooltip="Закрыть"
                        onClick={closeIncomingLogDetail}
                        className="nb-monitoring-kafka-message-detail-close"
                      />
                    </div>
                    <div className="employee-card-panel-body notification-aqg-card-body nb-prepared-notif-card-body">
                      {incomingLogDetailLoading ? (
                        <Typography variant="Body1-Medium" color="inherit">
                          Загрузка…
                        </Typography>
                      ) : null}
                      {incomingLogDetail && incomingLogPayloadFormatted ? (
                        <div className="nb-prepared-notif-card-body-tabs-shell">
                          <Tabs className="nb-prepared-notif-card-tabs-row">
                            <Tabs.Tab
                              label="Регистрация"
                              active={incomingLogDetailTab === INCOMING_LOG_DETAIL_TAB.REGISTRATION}
                              onClick={() => setIncomingLogDetailTab(INCOMING_LOG_DETAIL_TAB.REGISTRATION)}
                            />
                            <Tabs.Tab
                              label="Описание"
                              active={incomingLogDetailTab === INCOMING_LOG_DETAIL_TAB.DESCRIPTION}
                              onClick={() => setIncomingLogDetailTab(INCOMING_LOG_DETAIL_TAB.DESCRIPTION)}
                            />
                            {String(
                              incomingLogDetail.preparedNotificationId ??
                                incomingLogDetail.prepared_notification_id ??
                                ""
                            ).trim() ? (
                              <Tabs.Tab
                                label="Уведомление"
                                active={incomingLogDetailTab === INCOMING_LOG_DETAIL_TAB.NOTIFICATION}
                                onClick={() => setIncomingLogDetailTab(INCOMING_LOG_DETAIL_TAB.NOTIFICATION)}
                              />
                            ) : null}
                          </Tabs>
                          <div className="nb-prepared-notif-card-tab-panels">
                            {incomingLogDetailTab === INCOMING_LOG_DETAIL_TAB.REGISTRATION ? (
                              <div className="nb-prepared-notif-tab-scroll nb-incoming-log-registration-tab">
                                <div className="nb-incoming-log-registration-top">
                                  <Box display="flex" flexDirection="column" gap={12}>
                                    <Input
                                      label="ID"
                                      value={String(incomingLogDetail.id ?? "—")}
                                      readOnly
                                      size="m"
                                      className="nb-monitoring-kafka-message-detail-field"
                                    />
                                  <Input
                                    label="Статус сообщения (код и наименование)"
                                    value={(() => {
                                      const code = String(
                                        incomingLogDetail.processingStatus ??
                                          incomingLogDetail.processing_status ??
                                          ""
                                      ).trim();
                                      if (!code) {
                                        return "—";
                                      }
                                      return incomingLogProcessingStatusTitle(code) || code;
                                    })()}
                                    readOnly
                                    size="m"
                                    className="nb-monitoring-kafka-message-detail-field"
                                  />
                                  <Input
                                    label="Тип и наименование события"
                                    value={(() => {
                                      const code = String(
                                        incomingLogDetail.eventTypeCode ??
                                          incomingLogDetail.event_type_code ??
                                          ""
                                      ).trim();
                                      const name = String(
                                        incomingLogDetail.eventTypeName ??
                                          incomingLogDetail.event_type_name ??
                                          ""
                                      ).trim();
                                      if (!code && !name) {
                                        return "—";
                                      }
                                      if (name) {
                                        return code ? `${code} — ${name}` : name;
                                      }
                                      return code;
                                    })()}
                                    readOnly
                                    size="m"
                                    className="nb-monitoring-kafka-message-detail-field"
                                  />
                                  <Input
                                    label="Event ID"
                                    value={String(incomingLogDetail.eventId ?? incomingLogDetail.event_id ?? "—")}
                                    readOnly
                                    size="m"
                                    className="nb-monitoring-kafka-message-detail-field"
                                  />
                                  <Input
                                    label="Топик"
                                    value={String(
                                      formatIncomingLogKafkaTopicForDisplay(
                                        incomingLogDetail.kafkaTopic ?? incomingLogDetail.kafka_topic ?? ""
                                      ) || "—"
                                    )}
                                    readOnly
                                    size="m"
                                    className="nb-monitoring-kafka-message-detail-field"
                                  />
                                  <Input
                                    label="Партиция"
                                    value={String(
                                      incomingLogDetail.kafkaPartition ?? incomingLogDetail.kafka_partition ?? "—"
                                    )}
                                    readOnly
                                    size="m"
                                    className="nb-monitoring-kafka-message-detail-field"
                                  />
                                  <Input
                                    label="Offset"
                                    value={String(
                                      incomingLogDetail.kafkaOffset ?? incomingLogDetail.kafka_offset ?? "—"
                                    )}
                                    readOnly
                                    size="m"
                                    className="nb-monitoring-kafka-message-detail-field"
                                  />
                                  <Input
                                    label="Ключ сообщения"
                                    value={String(
                                      incomingLogDetail.messageKey ?? incomingLogDetail.message_key ?? "—"
                                    )}
                                    readOnly
                                    size="m"
                                    className="nb-monitoring-kafka-message-detail-field"
                                  />
                                  <Input
                                    label="Дата создания"
                                    value={formatMonitoringDateTime(
                                      incomingLogDetail.createdAt ?? incomingLogDetail.created_at
                                    )}
                                    readOnly
                                    size="m"
                                    className="nb-monitoring-kafka-message-detail-field"
                                  />
                                  <Input
                                    label="Дата изменения"
                                    value={formatMonitoringDateTime(
                                      incomingLogDetail.updatedAt ?? incomingLogDetail.updated_at
                                    )}
                                    readOnly
                                    size="m"
                                    className="nb-monitoring-kafka-message-detail-field"
                                  />
                                  </Box>
                                  {String(
                                    incomingLogDetail.processingStatus ??
                                      incomingLogDetail.processing_status ??
                                      ""
                                  )
                                    .trim()
                                    .toUpperCase() === "RECEIVED" ? (
                                    <Box display="flex" flexWrap="wrap" gap={8} st={{ marginTop: 12 }}>
                                      <Button
                                        type="button"
                                        variant="secondary"
                                        color="brand"
                                        size="m"
                                        disabled={incomingLogReprocessBusy || incomingLogDetailLoading}
                                        onClick={() => void handleIncomingLogReprocess()}
                                      >
                                        {incomingLogReprocessBusy ? "Запуск…" : "Повтор обработки"}
                                      </Button>
                                    </Box>
                                  ) : null}
                                  {(() => {
                                    const st = String(
                                      incomingLogDetail.processingStatus ??
                                        incomingLogDetail.processing_status ??
                                        ""
                                    )
                                      .trim()
                                      .toUpperCase();
                                    return st === "FAILED" || st === "NO_MATCHING_RULE" ? (
                                      <Box display="flex" flexWrap="wrap" gap={8} st={{ marginTop: 8 }}>
                                        <Button
                                          type="button"
                                          variant="secondary"
                                          color="brand"
                                          size="m"
                                          disabled={incomingLogReprocessBusy || incomingLogDetailLoading}
                                          onClick={() => void handleIncomingLogReprocessOtherRules()}
                                        >
                                          {incomingLogReprocessBusy ? "Запуск…" : "Повтор для других правил"}
                                        </Button>
                                      </Box>
                                    ) : null;
                                  })()}
                                </div>
                                <div className="nb-incoming-log-comment-block">
                                  <div className="nb-incoming-log-comment-field-wrap">
                                    <Input
                                      multiline
                                      label="Комментарий"
                                      value={incomingLogCommentDraft}
                                      onChange={(e) => setIncomingLogCommentDraft(e.target.value)}
                                      size="m"
                                      className="nb-monitoring-kafka-message-detail-field nb-incoming-log-comment-field"
                                    />
                                  </div>
                                  <Box display="flex" flexWrap="wrap" gap={8} flexShrink={0}>
                                    <Button
                                      type="button"
                                      variant="primary"
                                      color="brand"
                                      size="m"
                                      disabled={
                                        incomingLogCommentSaving ||
                                        incomingLogDetailLoading ||
                                        !selectedIncomingLogId
                                      }
                                      onClick={() => void handleIncomingLogCommentSave()}
                                    >
                                      {incomingLogCommentSaving ? "Сохранение…" : "Сохранить"}
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="secondary"
                                      color="brand"
                                      size="m"
                                      disabled={incomingLogCommentSaving || incomingLogDetailLoading}
                                      onClick={handleIncomingLogCommentCancel}
                                    >
                                      Отменить
                                    </Button>
                                  </Box>
                                </div>
                              </div>
                            ) : null}
                            {incomingLogDetailTab === INCOMING_LOG_DETAIL_TAB.DESCRIPTION ? (
                              <div
                                ref={incomingLogPayloadErrorSplitHostRef}
                                className={`nb-prepared-notif-content-split-host nb-incoming-log-description-split${
                                  incomingLogDescriptionHasError
                                    ? ""
                                    : " nb-incoming-log-description-split--no-error"
                                }`}
                              >
                                <div
                                  className="nb-prepared-notif-split-pane-top"
                                  style={{
                                    flex: incomingLogDescriptionHasError
                                      ? `0 0 ${incomingLogPayloadErrorSplitPct}%`
                                      : "1 1 0",
                                    minHeight: 72,
                                    display: "flex",
                                    flexDirection: "column",
                                    gap: 10,
                                    overflow: "hidden",
                                    minWidth: 0
                                  }}
                                >
                                  <Box
                                    display="flex"
                                    flexWrap="wrap"
                                    alignItems="center"
                                    justifyContent="space-between"
                                    gap={8}
                                  >
                                    <Typography variant="Body2-Medium" color="var(--steel-70)">
                                      Тело события
                                    </Typography>
                                    <Button
                                      type="button"
                                      variant="secondary"
                                      color="brand"
                                      size="s"
                                      icon={<IconDownload />}
                                      disabled={incomingLogDetailLoading}
                                      onClick={downloadIncomingLogPayloadJson}
                                    >
                                      Скачать JSON
                                    </Button>
                                  </Box>
                                  <pre
                                    className="nb-monitoring-kafka-message-detail-pre"
                                    style={{
                                      flex: 1,
                                      minHeight: 0,
                                      overflow: "auto",
                                      margin: 0
                                    }}
                                  >
                                    {incomingLogPayloadFormatted.body}
                                  </pre>
                                  {!incomingLogPayloadFormatted.isJson &&
                                  incomingLogPayloadFormatted.body !== "(пусто)" ? (
                                    <Typography variant="Body2-Medium" color="var(--steel-70)">
                                      Payload не является валидным JSON — показан исходный текст.
                                    </Typography>
                                  ) : null}
                                </div>
                                {incomingLogDescriptionHasError ? (
                                  <>
                                    <div
                                      role="separator"
                                      aria-orientation="horizontal"
                                      aria-label="Изменить высоту блоков"
                                      className="nb-prepared-notif-split-divider"
                                      onPointerDown={beginIncomingLogPayloadErrorSplitDrag}
                                    />
                                    <div
                                      className="nb-prepared-notif-split-pane-bottom nb-incoming-log-description-error-pane"
                                      style={{
                                        flex: "1 1 0",
                                        minHeight: 0,
                                        overflow: "hidden",
                                        minWidth: 0,
                                        display: "flex",
                                        flexDirection: "column",
                                        gap: 8
                                      }}
                                    >
                                      <Typography variant="Body2-Medium" color="var(--steel-70)">
                                        Текст ошибки
                                      </Typography>
                                      <pre
                                        className="nb-monitoring-kafka-message-detail-pre nb-monitoring-incoming-log-error-pre"
                                        style={{
                                          flex: 1,
                                          minHeight: 0,
                                          overflow: "auto",
                                          margin: 0
                                        }}
                                      >
                                        {incomingLogDescriptionErrorTrimmed}
                                      </pre>
                                    </div>
                                  </>
                                ) : null}
                              </div>
                            ) : null}
                            {incomingLogDetailTab === INCOMING_LOG_DETAIL_TAB.NOTIFICATION ? (
                              <div
                                className="nb-prepared-notif-tab-scroll"
                                style={{
                                  display: "flex",
                                  flexDirection: "column",
                                  gap: 12,
                                  minHeight: 0,
                                  flex: "1 1 0"
                                }}
                              >
                                {incomingLogLinkedPreparedLoading ? (
                                  <Typography variant="Body1-Medium" color="inherit">
                                    Загрузка уведомления…
                                  </Typography>
                                ) : incomingLogLinkedPreparedNotif ? (
                                  <>
                                    <Box display="flex" flexDirection="column" gap={12} flexShrink={0}>
                                      <Box
                                        display="flex"
                                        flexDirection="row"
                                        flexWrap="wrap"
                                        gap={12}
                                        alignItems="flex-start"
                                      >
                                        <Box style={{ flex: "1 1 220px", minWidth: 0, maxWidth: "100%" }}>
                                          <Input
                                            label="Наименование канала"
                                            value={String(
                                              incomingLogLinkedPreparedNotif.templateChannelRecordName ??
                                                incomingLogLinkedPreparedNotif.template_channel_record_name ??
                                                "—"
                                            )}
                                            readOnly
                                            size="m"
                                            className="nb-monitoring-kafka-message-detail-field"
                                          />
                                        </Box>
                                        <Box style={{ flex: "1 1 220px", minWidth: 0, maxWidth: "100%" }}>
                                          <Input
                                            label="Канал доставки"
                                            value={(() => {
                                              const code = String(
                                                incomingLogLinkedPreparedNotif.transportChannelCode ??
                                                  incomingLogLinkedPreparedNotif.transport_channel_code ??
                                                  incomingLogLinkedPreparedNotif.templateChannelTypeCode ??
                                                  incomingLogLinkedPreparedNotif.template_channel_type_code ??
                                                  ""
                                              ).trim();
                                              const name = String(
                                                incomingLogLinkedPreparedNotif.transportChannelName ??
                                                  incomingLogLinkedPreparedNotif.transport_channel_name ??
                                                  ""
                                              ).trim();
                                              if (!code && !name) {
                                                return "—";
                                              }
                                              return name ? `${name} (${code || "—"})` : code || "—";
                                            })()}
                                            readOnly
                                            size="m"
                                            className="nb-monitoring-kafka-message-detail-field"
                                          />
                                        </Box>
                                      </Box>
                                      <Input
                                        label="Статус уведомления"
                                        value={String(incomingLogLinkedPreparedNotif.status ?? "—")}
                                        readOnly
                                        size="m"
                                        className="nb-monitoring-kafka-message-detail-field"
                                      />
                                      <Input
                                        label="Код и наименование шаблона"
                                        value={(() => {
                                          const code = String(
                                            incomingLogLinkedPreparedNotif.templateCode ??
                                              incomingLogLinkedPreparedNotif.template_code ??
                                              ""
                                          ).trim();
                                          const name = String(
                                            incomingLogLinkedPreparedNotif.templateName ??
                                              incomingLogLinkedPreparedNotif.template_name ??
                                              ""
                                          ).trim();
                                          if (!code && !name) {
                                            return "—";
                                          }
                                          return name ? `${code} — ${name}` : code;
                                        })()}
                                        readOnly
                                        size="m"
                                        className="nb-monitoring-kafka-message-detail-field"
                                      />
                                      <Input
                                        label="Тема уведомления"
                                        value={String(
                                          incomingLogLinkedPreparedNotif.subjectRendered ??
                                            incomingLogLinkedPreparedNotif.subject_rendered ??
                                            "—"
                                        )}
                                        readOnly
                                        size="m"
                                        className="nb-monitoring-kafka-message-detail-field"
                                      />
                                    </Box>
                                    <Box
                                      display="flex"
                                      flexDirection="row"
                                      justifyContent="space-between"
                                      alignItems="center"
                                      flexShrink={0}
                                      gap={8}
                                    >
                                      <Typography variant="Body2-Medium" color="var(--steel-70)" flexShrink={0}>
                                        Текст уведомления
                                      </Typography>
                                      {incomingLogLinkedPreparedNotif ? (
                                        <Button
                                          type="button"
                                          variant="secondary"
                                          size="s"
                                          onClick={() => setIncomingLogNotifBodyModalOpen(true)}
                                        >
                                          Открыть
                                        </Button>
                                      ) : null}
                                    </Box>
                                    <iframe
                                      title="Текст подготовленного уведомления"
                                      sandbox=""
                                      className="nb-monitoring-prepared-notif-body-iframe nb-prepared-notif-body-iframe--grow"
                                      srcDoc={incomingLogLinkedPreparedBodyIframeSrcDoc}
                                      style={{
                                        flex: 1,
                                        minHeight: 120,
                                        width: "100%",
                                        border: "1px solid var(--steel-30, #d7dade)",
                                        borderRadius: 6,
                                        background: "var(--unique-white, #fff)",
                                        pointerEvents: "auto"
                                      }}
                                    />
                                    <Box
                                      display="flex"
                                      flexDirection="column"
                                      gap={8}
                                      flex={1}
                                      minHeight={0}
                                      minWidth={0}
                                      mt={24}
                                    >
                                      <Typography variant="Body2-Medium" color="var(--steel-70)" flexShrink={0}>
                                        Получатели ({incomingLogLinkedPreparedRecipients.length})
                                      </Typography>
                                      <div
                                        ref={incomingLogPreparedRecipientsTableWrapRef}
                                        className="table-wrapper"
                                        style={{
                                          flex: 1,
                                          minHeight: 152,
                                          overflow: "auto",
                                          minWidth: 0,
                                          width: "100%",
                                          marginTop: 0
                                        }}
                                      >
                                        {incomingLogLinkedPreparedRecipients.length === 0 ? (
                                          <Typography variant="Body2-Medium" color="inherit">
                                            Нет записей получателей.
                                          </Typography>
                                        ) : (
                                          <table
                                            className="employee-grid nb-monitoring-prepared-notif-recipients-grid"
                                            style={{
                                              width: "100%",
                                              minWidth: "100%",
                                              tableLayout: "fixed",
                                              boxSizing: "border-box"
                                            }}
                                          >
                                            <colgroup>
                                              {INCOMING_LOG_PREPARED_RECIPIENTS_COL_KEYS.map((colKey) => {
                                                const w =
                                                  incomingLogPreparedRecipientsColWidths[colKey] ??
                                                  INCOMING_LOG_PREPARED_RECIPIENTS_DEFAULT_WIDTHS[colKey];
                                                const sum = incomingLogPreparedRecipientsTableWidthSum;
                                                const pct =
                                                  sum > 0
                                                    ? (w / sum) * 100
                                                    : 100 / INCOMING_LOG_PREPARED_RECIPIENTS_COL_KEYS.length;
                                                return <col key={colKey} style={{ width: `${pct}%` }} />;
                                              })}
                                            </colgroup>
                                            <thead>
                                              <tr>
                                                {INCOMING_LOG_PREPARED_RECIPIENTS_COLUMNS.map((col, idx) => (
                                                  <th
                                                    key={col.key}
                                                    className={CLAIMS_ISSUES_TABLE_HEAD_TH_CLASSNAME}
                                                  >
                                                    <div className="employee-grid-header-cell-inner">
                                                      <div className={NB_TABLE_HEAD_CONTENT_CLASSNAME}>
                                                        <div className="column-sort-button">
                                                          <Typography variant="Body2-Medium" color="inherit">
                                                            {col.title}
                                                          </Typography>
                                                        </div>
                                                      </div>
                                                      {idx < INCOMING_LOG_PREPARED_RECIPIENTS_COL_KEYS.length - 1 ? (
                                                        <span
                                                          className="column-resize-handle"
                                                          onMouseDown={(ev) =>
                                                            handleIncomingLogPreparedRecipientsPairResizeStart(
                                                              idx,
                                                              ev
                                                            )
                                                          }
                                                          role="presentation"
                                                        />
                                                      ) : null}
                                                    </div>
                                                  </th>
                                                ))}
                                              </tr>
                                            </thead>
                                            <tbody>
                                              {incomingLogLinkedPreparedRecipients.map((r, ri) => (
                                                <tr key={`${String(r.id ?? ri)}-${ri}`}>
                                                  <td>
                                                    <GridTruncatedCell
                                                      displayText={String(r.channelCode ?? r.channel_code ?? "—")}
                                                    />
                                                  </td>
                                                  <td>
                                                    <GridTruncatedCell displayText={String(r.address ?? "—")} />
                                                  </td>
                                                  <td>
                                                    <GridTruncatedCell
                                                      displayText={
                                                        r.sortOrder != null
                                                          ? String(r.sortOrder)
                                                          : r.sort_order != null
                                                            ? String(r.sort_order)
                                                            : "—"
                                                      }
                                                    />
                                                  </td>
                                                  <td>
                                                    <GridTruncatedCell
                                                      displayText={String(r.status ?? "—")}
                                                    />
                                                  </td>
                                                </tr>
                                              ))}
                                            </tbody>
                                          </table>
                                        )}
                                      </div>
                                    </Box>
                                  </>
                                ) : (
                                  <Typography variant="Body2-Medium" color="var(--steel-70)">
                                    Не удалось загрузить данные уведомления.
                                  </Typography>
                                )}
                              </div>
                            ) : null}
                          </div>
                        </div>
                      ) : null}
                      {!incomingLogDetailLoading && !incomingLogDetail ? (
                        <Typography variant="Body2-Medium" color="var(--steel-70)">
                          Не удалось загрузить запись.
                        </Typography>
                      ) : null}
                    </div>
                  </>
                ) : null}
              </aside>
            </div>
          </>
        ) : null}

        <TableColumnSettingsPanel
          isOpen={isIncomingLogColumnSettingsOpen}
          title="Настройка столбцов"
          isDarkTheme={isDarkThemeEnabled}
          columns={incomingLogSettingsColumnsForPanel}
          settings={incomingLogColumnSettings}
          onApply={handleIncomingLogApplyColumnSettings}
          onClose={() => setIsIncomingLogColumnSettingsOpen(false)}
          onReset={handleIncomingLogResetColumnSettings}
          betweenListAndFooter={
            <div className="column-settings-status-colors">
              <h3 className="column-settings-status-colors__title">Цветовая дифференциация</h3>
              <div className="column-settings-status-colors__scroll">
              {INCOMING_LOG_PROCESSING_STATUS_COLOR_KEYS.map((code) => {
                const cfg = incomingLogStatusRowColorsDraft[code] ?? INCOMING_LOG_DEFAULT_STATUS_ROW_COLORS[code];
                return (
                  <div className="column-settings-status-colors__row" key={code}>
                    <div className="column-settings-status-colors__checkbox">
                      <Checkbox
                        id={`nb-incoming-log-status-color-${code}`}
                        checked={Boolean(cfg?.enabled)}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setIncomingLogStatusRowColorsDraft((prev) => {
                            const base = prev[code] ?? INCOMING_LOG_DEFAULT_STATUS_ROW_COLORS[code];
                            return { ...prev, [code]: { ...base, enabled: checked } };
                          });
                        }}
                        label={incomingLogProcessingStatusTitle(code)}
                      />
                    </div>
                    <input
                      type="color"
                      className="column-settings-status-colors__picker"
                      value={
                        /^#[0-9A-Fa-f]{6}$/.test(String(cfg?.color ?? "").trim())
                          ? String(cfg.color).trim()
                          : "#e8f5ff"
                      }
                      onChange={(e) => {
                        const v = e.target.value;
                        setIncomingLogStatusRowColorsDraft((prev) => {
                          const base = prev[code] ?? INCOMING_LOG_DEFAULT_STATUS_ROW_COLORS[code];
                          return { ...prev, [code]: { ...base, color: v } };
                        });
                      }}
                      disabled={!cfg?.enabled}
                      aria-label={`Цвет фона строки: ${incomingLogProcessingStatusTitle(code)}`}
                    />
                  </div>
                );
              })}
              </div>
            </div>
          }
        />
        <TableColumnSettingsPanel
          isOpen={isPreparedNotifColumnSettingsOpen}
          title="Настройка столбцов"
          isDarkTheme={isDarkThemeEnabled}
          columns={preparedNotifSettingsColumnsForPanel}
          settings={preparedNotifColumnSettings}
          onApply={handlePreparedNotifApplyColumnSettings}
          onClose={() => setIsPreparedNotifColumnSettingsOpen(false)}
          onReset={handlePreparedNotifResetColumnSettings}
          betweenListAndFooter={
            <div className="column-settings-status-colors">
              <h3 className="column-settings-status-colors__title">Цветовая дифференциация</h3>
              <div className="column-settings-status-colors__scroll">
                <div className="column-settings-status-colors__row">
                  <div className="column-settings-status-colors__checkbox">
                    <Checkbox
                      id="nb-prepared-notif-highlight-new-rows"
                      checked={Boolean(preparedNotifHighlightNewRowsDraft?.enabled)}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setPreparedNotifHighlightNewRowsDraft((prev) => ({
                          ...defaultPreparedNotifHighlightNewRows(),
                          ...prev,
                          enabled: checked
                        }));
                      }}
                      label='Индикация «новых» записей'
                    />
                  </div>
                </div>
              </div>
            </div>
          }
        />
        <MonitoringIncomingLogRetentionModal
          apiBaseUrl={apiBaseUrl}
          isOpen={isIncomingLogRetentionOpen}
          onClose={() => setIsIncomingLogRetentionOpen(false)}
          isDarkThemeEnabled={isDarkThemeEnabled}
          showSystemErrorToast={showSystemErrorToast}
          showSystemSuccessToast={showSystemSuccessToast}
        />
        <Modal
          isOpen={incomingLogNotifBodyModalOpen && Boolean(incomingLogLinkedPreparedNotif)}
          onClose={() => setIncomingLogNotifBodyModalOpen(false)}
          disablePageScroll
          className="nb-incoming-log-notif-body-modal"
        >
          <Box
            display="flex"
            flexDirection="column"
            gap={12}
            style={{
              padding: "24px 32px 32px",
              minWidth: "min(920px, 92vw)",
              maxWidth: "min(920px, 92vw)",
              boxSizing: "border-box"
            }}
          >
            <Typography variant="Body1-Medium" color="var(--steel-90)">
              Текст уведомления
            </Typography>
            <iframe
              title="Текст подготовленного уведомления — модальное окно"
              sandbox=""
              srcDoc={incomingLogLinkedPreparedBodyIframeSrcDoc}
              style={{
                minHeight: "min(520px, 65vh)",
                width: "100%",
                border: "1px solid var(--steel-30, #d7dade)",
                borderRadius: 6,
                background: "var(--unique-white, #fff)",
                pointerEvents: "auto"
              }}
            />
          </Box>
        </Modal>
        <Modal
          isOpen={preparedNotifNotifBodyModalOpen && Boolean(preparedNotifNotification)}
          onClose={() => setPreparedNotifNotifBodyModalOpen(false)}
          disablePageScroll
          className="nb-incoming-log-notif-body-modal"
        >
          <Box
            display="flex"
            flexDirection="column"
            gap={12}
            style={{
              padding: "24px 32px 32px",
              minWidth: "min(920px, 92vw)",
              maxWidth: "min(920px, 92vw)",
              boxSizing: "border-box"
            }}
          >
            <Typography variant="Body1-Medium" color="var(--steel-90)">
              Текст уведомления
            </Typography>
            <iframe
              title="Текст подготовленного уведомления — модальное окно"
              sandbox=""
              srcDoc={preparedNotifBodyIframeSrcDoc}
              style={{
                minHeight: "min(520px, 65vh)",
                width: "100%",
                border: "1px solid var(--steel-30, #d7dade)",
                borderRadius: 6,
                background: "var(--unique-white, #fff)",
                pointerEvents: "auto"
              }}
            />
          </Box>
        </Modal>

        {monitoringTab === MONITORING_TAB.NOTIFICATIONS ? (
          <>
            <div
              className={`nb-monitoring-topic-split list-content-layout report-settings-layout notification-aqg-page${
                preparedNotifDetailOpen ? " split-view" : ""
              }${isDarkThemeEnabled ? " dark" : ""}`}
            >
              <div
                className={`list-content-main nb-monitoring-kafka-topic-list-column kafka-producer-split-root kafka-producer-split-root--topic-messages-full nb-monitoring-tab-panel-prepared-notification nb-monitoring-prepared-notif-list-root${
                  topicListLayoutTransitionsOn ? " notification-list-layout-transitions-on" : ""
                }`}
                role="tabpanel"
                aria-label="Подготовленные уведомления"
              >
                <div className="kafka-producer-split-right kafka-producer-split-right--topic-messages-only">
                  {preparedNotifError ? (
                    <p className="kafka-event-producer-error kafka-producer-topic-error">{preparedNotifError}</p>
                  ) : null}
                  <div
                    ref={preparedNotifTableWrapperRef}
                    className="table-wrapper kafka-producer-topic-table-wrapper notification-list-table-host"
                    tabIndex={0}
                  >
                    <Box
                      display="block"
                      gap={0}
                      p={0}
                      color="inherit"
                      className="notification-aqg-table-ds-box notification-list-table-card kafka-producer-topic-table-card nb-monitoring-kafka-topic-table-box"
                      background={isDarkThemeEnabled ? "var(--modal-bg, #475363)" : "var(--unique-white, #fff)"}
                      border={
                        isDarkThemeEnabled
                          ? "1px solid var(--modal-border, #788696)"
                          : "1px solid var(--steel-30, #d7dade)"
                      }
                      borderRadius={8}
                      st={{ boxSizing: "border-box" }}
                    >
                      <div className="nb-dep-list-table-split">
                        <div ref={preparedNotifListOuterXRef} className="nb-dep-list-table-outer-x">
                          <div className="nb-dep-list-table-inner" style={preparedNotifListSplitInnerStyle}>
                            <div className="notification-list-table-scroll nb-dep-list-table-head-wrap nb-dep-list-table-head-scroll">
                              <table
                                ref={preparedNotifListHeadTableRef}
                                className="employee-grid nb-monitoring-kafka-topic-grid nb-monitoring-prepared-notif-grid"
                                data-prepared-notif-table="head"
                                style={preparedNotifTableInlineStyle}
                              >
                                <PreparedNotifListColgroup
                                  columns={preparedNotifVisibleDataColumns}
                                  columnWidths={preparedNotifColumnWidths}
                                />
                                <thead>
                                  <tr>
                                    {preparedNotifVisibleDataColumns.map((column) => {
                                      const sortField = column.sortField;
                                      const columnSortDirection = sortField
                                        ? getPreparedNotifSortDirectionForField(sortField)
                                        : null;
                                      const columnSortOrder = sortField
                                        ? getPreparedNotifSortOrderForField(sortField)
                                        : null;
                                      const sortIcon =
                                        columnSortDirection === "ASC"
                                          ? "▲"
                                          : columnSortDirection === "DESC"
                                            ? "▼"
                                            : null;
                                      return (
                                        <th key={column.key} className={CLAIMS_ISSUES_TABLE_HEAD_TH_CLASSNAME}>
                                          <div className="employee-grid-header-cell-inner">
                                            <div className={NB_TABLE_HEAD_CONTENT_CLASSNAME}>
                                              {sortField ? (
                                                <Button
                                                  type="button"
                                                  variant="secondary"
                                                  color="ghost"
                                                  size="s"
                                                  className={`column-sort-button${columnSortDirection ? " active" : ""}`}
                                                  onClick={() => preparedNotifHandleSortClick(sortField)}
                                                >
                                                  <Typography variant="Body2-Medium" color="inherit">
                                                    {column.title}
                                                  </Typography>
                                                  {sortIcon && (
                                                    <span className="sort-icon-group">
                                                      <span className="sort-icon">{sortIcon}</span>
                                                      {columnSortOrder && (
                                                        <span className="sort-order-index">{columnSortOrder}</span>
                                                      )}
                                                    </span>
                                                  )}
                                                </Button>
                                              ) : (
                                                <div className="column-sort-button">
                                                  <Typography variant="Body2-Medium" color="inherit">
                                                    {column.title}
                                                  </Typography>
                                                </div>
                                              )}
                                            </div>
                                            <span
                                              className="column-resize-handle"
                                              onMouseDown={(event) => handlePreparedNotifResizeStart(column.key, event)}
                                              role="presentation"
                                            />
                                          </div>
                                        </th>
                                      );
                                    })}
                                  </tr>
                                  <tr className="filter-row">
                                    {preparedNotifVisibleDataColumns.map((column) => (
                                      <th
                                        key={`pn-f-${column.key}`}
                                        className={CLAIMS_ISSUES_TABLE_HEAD_TH_CLASSNAME}
                                      >
                                        {column.key === "createdAt" ? (
                                          <div className="nb-claims-filter nb-monitoring-incoming-log-created-filter">
                                            <div className="nb-incoming-log-created-filter-with-external-icon">
                                              <div
                                                className="nb-incoming-log-created-filter__icon-cell"
                                                aria-hidden
                                              >
                                                <div style={{ display: "flex", alignItems: "center" }}>
                                                  <Icon
                                                    name="IconColumnFilter24"
                                                    htmlColor="var(--steel-60)"
                                                    containerSize={24}
                                                  />
                                                </div>
                                              </div>
                                              <div className="nb-incoming-log-created-filter__field-wrap">
                                                <DatePicker
                                                  className="nb-incoming-log-created-datepicker"
                                                  type="period"
                                                  level="day"
                                                  size="m"
                                                  label=""
                                                  placeholder="Фильтр"
                                                  valueFrom={preparedNotifCreatedFilterFromDate}
                                                  valueTo={preparedNotifCreatedFilterToDate}
                                                  onPeriodChange={preparedNotifOnCreatedPeriodChange}
                                                  reset={Boolean(
                                                    preparedNotifFilters.createdAtFrom ||
                                                      preparedNotifFilters.createdAtTo
                                                  )}
                                                  onReset={preparedNotifClearCreatedAtPeriod}
                                                  withPortal
                                                  portalContainerId="root"
                                                  aria-label="Уведомления: фильтр «Создано», период дат"
                                                />
                                              </div>
                                            </div>
                                          </div>
                                        ) : column.key === "status" ? (
                                          <div className="nb-claims-filter">
                                            <div
                                              className="nb-claims-filter-select nb-claims-filter-select--kafka-event-type"
                                              data-ui-filter-select="true"
                                            >
                                              <div
                                                className="nb-claims-filter-select__icon"
                                                data-ui-select-custom-icon="true"
                                              >
                                                <div style={{ display: "flex", alignItems: "center" }}>
                                                  <Icon
                                                    name="IconFormatListOutlined24"
                                                    htmlColor="var(--steel-60)"
                                                    containerSize={24}
                                                  />
                                                </div>
                                              </div>
                                              <div className="nb-claims-filter-select__simpleselect-wrap">
                                                <NbFilterCheckboxMultiSelect
                                                  className="nb-simple-select--in-filter"
                                                  options={preparedNotifStatusCheckboxOptions}
                                                  value={normalizeIncomingLogMultiStringFilter(
                                                    preparedNotifFilters.status
                                                  )}
                                                  onChange={(next) => preparedNotifHandleFilterChange("status", next)}
                                                  disabled={preparedNotifLoading}
                                                  placeholder="Все статусы"
                                                  ariaLabel="Фильтр: статус уведомления"
                                                  menuMinWidthPx={400}
                                                  menuMaxHeightPx={320}
                                                  searchable
                                                />
                                              </div>
                                            </div>
                                          </div>
                                        ) : column.key === "channelCode" ? (
                                          <div className="nb-claims-filter">
                                            <div
                                              className="nb-claims-filter-select nb-claims-filter-select--kafka-event-type"
                                              data-ui-filter-select="true"
                                            >
                                              <div
                                                className="nb-claims-filter-select__icon"
                                                data-ui-select-custom-icon="true"
                                              >
                                                <div style={{ display: "flex", alignItems: "center" }}>
                                                  <Icon
                                                    name="IconFormatListOutlined24"
                                                    htmlColor="var(--steel-60)"
                                                    containerSize={24}
                                                  />
                                                </div>
                                              </div>
                                              <div className="nb-claims-filter-select__simpleselect-wrap">
                                                <NbFilterCheckboxMultiSelect
                                                  className="nb-simple-select--in-filter"
                                                  options={preparedNotifChannelFilterOptions}
                                                  value={normalizeIncomingLogMultiStringFilter(
                                                    preparedNotifFilters.channelCode
                                                  )}
                                                  onChange={(next) =>
                                                    preparedNotifHandleFilterChange("channelCode", next)
                                                  }
                                                  disabled={preparedNotifLoading}
                                                  placeholder="Все каналы"
                                                  ariaLabel="Фильтр: канал"
                                                  menuMinWidthPx={320}
                                                  menuMaxHeightPx={320}
                                                  searchable
                                                />
                                              </div>
                                            </div>
                                          </div>
                                        ) : column.key === "templateCode" ? (
                                          <div className="nb-claims-filter">
                                            <div
                                              className="nb-claims-filter-select nb-claims-filter-select--kafka-event-type"
                                              data-ui-filter-select="true"
                                            >
                                              <div
                                                className="nb-claims-filter-select__icon"
                                                data-ui-select-custom-icon="true"
                                              >
                                                <div style={{ display: "flex", alignItems: "center" }}>
                                                  <Icon
                                                    name="IconFormatListOutlined24"
                                                    htmlColor="var(--steel-60)"
                                                    containerSize={24}
                                                  />
                                                </div>
                                              </div>
                                              <div className="nb-claims-filter-select__simpleselect-wrap">
                                                <NbFilterCheckboxMultiSelect
                                                  className="nb-simple-select--in-filter"
                                                  options={preparedNotifTemplateFilterOptions}
                                                  value={normalizeIncomingLogMultiStringFilter(
                                                    preparedNotifFilters.templateCode
                                                  )}
                                                  onChange={(next) =>
                                                    preparedNotifHandleFilterChange("templateCode", next)
                                                  }
                                                  disabled={preparedNotifLoading}
                                                  placeholder="Все шаблоны"
                                                  ariaLabel="Фильтр: код шаблона"
                                                  menuMinWidthPx={520}
                                                  menuMaxHeightPx={360}
                                                  searchable
                                                />
                                              </div>
                                            </div>
                                          </div>
                                        ) : column.key === "registrationRuleCode" ? (
                                          <div className="nb-claims-filter">
                                            <div
                                              className="nb-claims-filter-select nb-claims-filter-select--kafka-event-type"
                                              data-ui-filter-select="true"
                                            >
                                              <div
                                                className="nb-claims-filter-select__icon"
                                                data-ui-select-custom-icon="true"
                                              >
                                                <div style={{ display: "flex", alignItems: "center" }}>
                                                  <Icon
                                                    name="IconFormatListOutlined24"
                                                    htmlColor="var(--steel-60)"
                                                    containerSize={24}
                                                  />
                                                </div>
                                              </div>
                                              <div className="nb-claims-filter-select__simpleselect-wrap">
                                                <NbFilterCheckboxMultiSelect
                                                  className="nb-simple-select--in-filter"
                                                  options={preparedNotifRuleCodeFilterOptions}
                                                  value={normalizeIncomingLogMultiStringFilter(
                                                    preparedNotifFilters.registrationRuleCode
                                                  )}
                                                  onChange={(next) =>
                                                    preparedNotifHandleFilterChange("registrationRuleCode", next)
                                                  }
                                                  disabled={preparedNotifLoading}
                                                  placeholder="Все правила"
                                                  ariaLabel="Фильтр: код правила регистрации"
                                                  menuMinWidthPx={400}
                                                  menuMaxHeightPx={320}
                                                  searchable
                                                />
                                              </div>
                                            </div>
                                          </div>
                                        ) : column.key === "registrationRuleEventTypeName" ? (
                                          <div className="nb-claims-filter">
                                            <div
                                              className="nb-claims-filter-select nb-claims-filter-select--kafka-event-type"
                                              data-ui-filter-select="true"
                                            >
                                              <div
                                                className="nb-claims-filter-select__icon"
                                                data-ui-select-custom-icon="true"
                                              >
                                                <div style={{ display: "flex", alignItems: "center" }}>
                                                  <Icon
                                                    name="IconFormatListOutlined24"
                                                    htmlColor="var(--steel-60)"
                                                    containerSize={24}
                                                  />
                                                </div>
                                              </div>
                                              <div className="nb-claims-filter-select__simpleselect-wrap">
                                                <NbFilterCheckboxMultiSelect
                                                  className="nb-simple-select--in-filter"
                                                  options={incomingLogEventTypeCheckboxOptions}
                                                  value={normalizeIncomingLogMultiStringFilter(
                                                    preparedNotifFilters.registrationRuleEventTypeCode
                                                  )}
                                                  onChange={(next) =>
                                                    preparedNotifHandleFilterChange(
                                                      "registrationRuleEventTypeCode",
                                                      next
                                                    )
                                                  }
                                                  disabled={preparedNotifLoading}
                                                  placeholder="Все типы"
                                                  ariaLabel="Фильтр по типу события"
                                                  menuMinWidthPx={800}
                                                  menuMaxHeightPx={360}
                                                  searchable
                                                />
                                              </div>
                                            </div>
                                          </div>
                                        ) : (
                                          <div className="nb-claims-filter">
                                            <FilterInput
                                              value={preparedNotifFilters[column.key] ?? ""}
                                              onChange={(e) =>
                                                preparedNotifHandleFilterChange(column.key, e.target.value)
                                              }
                                              placeholder="Фильтр"
                                              aria-label={`Фильтр: ${column.title}`}
                                              reset
                                              onReset={() => preparedNotifHandleFilterChange(column.key, "")}
                                              icon={
                                                <div style={{ display: "flex", alignItems: "center" }}>
                                                  <Icon
                                                    name="IconColumnFilter24"
                                                    htmlColor="var(--steel-60)"
                                                    containerSize={24}
                                                  />
                                                </div>
                                              }
                                            />
                                          </div>
                                        )}
                                      </th>
                                    ))}
                                  </tr>
                                </thead>
                              </table>
                            </div>
                            <div
                              ref={preparedNotifTableScrollRef}
                              className="notification-list-table-scroll nb-dep-list-table-body-scroll"
                            >
                              <table
                                ref={preparedNotifTableRef}
                                className="employee-grid nb-monitoring-kafka-topic-grid nb-monitoring-prepared-notif-grid"
                                data-prepared-notif-table="body"
                                style={preparedNotifTableInlineStyle}
                              >
                                <PreparedNotifListColgroup
                                  columns={preparedNotifVisibleDataColumns}
                                  columnWidths={preparedNotifColumnWidths}
                                />
                                <tbody>
                                  {preparedNotifLoading && preparedNotifRows.length === 0 ? (
                                    <tr>
                                      <FormListLoadingCell
                                        colSpan={Math.max(1, preparedNotifVisibleDataColumns.length)}
                                        label="Загрузка…"
                                      />
                                    </tr>
                                  ) : null}
                                  {!preparedNotifLoading &&
                                  preparedNotifVisibleDataColumns.length === 0 &&
                                  !preparedNotifError ? (
                                    <tr>
                                      <td colSpan={1}>Все столбцы скрыты — откройте «Настройка».</td>
                                    </tr>
                                  ) : null}
                                  {!preparedNotifLoading &&
                                  preparedNotifVisibleDataColumns.length > 0 &&
                                  preparedNotifRows.length === 0 &&
                                  !preparedNotifError ? (
                                    <tr>
                                      <td colSpan={preparedNotifVisibleDataColumns.length}>
                                        Нет подготовленных уведомлений.
                                      </td>
                                    </tr>
                                  ) : null}
                                  {!preparedNotifLoading &&
                                  preparedNotifVisibleDataColumns.length > 0 &&
                                  preparedNotifSortedRows.length === 0 &&
                                  preparedNotifRows.length > 0 &&
                                  !preparedNotifError ? (
                                    <tr>
                                      <td colSpan={preparedNotifVisibleDataColumns.length}>
                                        Нет строк по условию фильтра.
                                      </td>
                                    </tr>
                                  ) : null}
                                  {preparedNotifVisibleDataColumns.length > 0
                                    ? preparedNotifPageRows.map((row, i) => {
                                        const rid = String(row.id ?? "").trim();
                                        const isSelected = rid !== "" && selectedPreparedNotifId === rid;
                                        const rowMs = getIncomingLogRowCreatedAtMs(row);
                                        const highlightNew =
                                          !isSelected &&
                                          preparedNotifHighlightNewRows.enabled &&
                                          preparedNotifHighlightSyncMs != null &&
                                          rowMs != null &&
                                          rowMs > preparedNotifHighlightSyncMs;
                                        return (
                                          <tr
                                            key={`${rid || "row"}-${i}`}
                                            className={[
                                              "nb-monitoring-kafka-message-row",
                                              isSelected ? "selected-row" : ""
                                            ]
                                              .filter(Boolean)
                                              .join(" ")}
                                            style={
                                              highlightNew
                                                ? { backgroundColor: "rgba(255, 193, 7, 0.14)" }
                                                : undefined
                                            }
                                            tabIndex={0}
                                            role="button"
                                            aria-selected={isSelected}
                                            onClick={() => openPreparedNotifDetail(row)}
                                            onKeyDown={(e) => {
                                              if (e.key === "Enter" || e.key === " ") {
                                                e.preventDefault();
                                                openPreparedNotifDetail(row);
                                              }
                                            }}
                                          >
                                            {preparedNotifVisibleDataColumns.map((column) => {
                                              return (
                                                <td key={column.key}>
                                                  <GridTruncatedCell
                                                    displayText={(() => {
                                                      if (column.key === "createdAt") {
                                                        return formatMonitoringDateTime(
                                                          row.createdAt ?? row.created_at
                                                        );
                                                      }
                                                      if (column.key === "templateCode") {
                                                        const code = pickPreparedNotifCellString(
                                                          row,
                                                          "templateCode"
                                                        ).trim();
                                                        const name = pickPreparedNotifCellString(
                                                          row,
                                                          "templateName"
                                                        ).trim();
                                                        if (!code && !name) {
                                                          return "—";
                                                        }
                                                        return name ? `${code} — ${name}` : code;
                                                      }
                                                      if (column.key === "registrationRuleEventTypeName") {
                                                        const name = pickPreparedNotifCellString(
                                                          row,
                                                          "registrationRuleEventTypeName"
                                                        ).trim();
                                                        const code = pickPreparedNotifCellString(
                                                          row,
                                                          "registrationRuleEventTypeCode"
                                                        ).trim();
                                                        if (!name && !code) {
                                                          return "—";
                                                        }
                                                        return name || eventTypeByCode.get(code) || code || "—";
                                                      }
                                                      return (
                                                        pickPreparedNotifCellString(row, column.key) || "—"
                                                      );
                                                    })()}
                                                  />
                                                </td>
                                              );
                                            })}
                                          </tr>
                                        );
                                      })
                                    : null}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        </div>
                      </div>
                      <div className="notification-list-table-card-footer notification-aqg-bottom kafka-producer-bottom-controls nb-monitoring-kafka-message-card-footer">
                        <div className="grid-controls notification-list-pagination-row">
                          <div className="notification-list-ds-pagination-wrap">
                            <Pagination
                              currentPage={preparedNotifPage}
                              setCurrentPage={setPreparedNotifPage}
                              maxPageCount={preparedNotifTotalPages}
                              elementsPerPage={preparedNotifPageSize}
                              setElementsPerPage={setPreparedNotifPageSizeGuarded}
                              withSelect
                              pageSizes={PREPARED_NOTIFICATION_PAGE_SIZES}
                              itemsLabel="записей"
                            />
                          </div>
                        </div>
                      </div>
                    </Box>
                  </div>
                </div>
              </div>

              <aside
                className={`employee-card-panel report-card-panel notification-aqg-card nb-monitoring-kafka-message-detail-card${
                  preparedNotifDetailOpen ? " open" : ""
                }`}
                aria-hidden={!preparedNotifDetailOpen}
                aria-label="Карточка подготовленного уведомления"
              >
                {preparedNotifDetailOpen && selectedPreparedNotifId ? (
                  <>
                    <div className="employee-card-panel-header">
                      <h2 id="prepared-notif-detail-title">Подготовленное уведомление</h2>
                      <NbFilterLikeResetIconButton
                        type="button"
                        aria-label="Закрыть карточку"
                        data-tooltip="Закрыть"
                        onClick={closePreparedNotifDetail}
                        className="nb-monitoring-kafka-message-detail-close"
                      />
                    </div>
                    <div
                      className="employee-card-panel-body notification-aqg-card-body nb-prepared-notif-card-body"
                    >
                      {preparedNotifDetailLoading ? (
                        <Typography variant="Body1-Medium" color="inherit">
                          Загрузка…
                        </Typography>
                      ) : null}
                      {preparedNotifNotification && preparedNotifAttributesSnapshotFormatted ? (
                        <div className="nb-prepared-notif-card-body-tabs-shell">
                          <Tabs className="nb-prepared-notif-card-tabs-row">
                            <Tabs.Tab
                              label="Регистрация"
                              active={preparedNotifCardTab === PREPARED_NOTIF_CARD_TAB.REGISTRATION}
                              onClick={() => setPreparedNotifCardTab(PREPARED_NOTIF_CARD_TAB.REGISTRATION)}
                            />
                            <Tabs.Tab
                              label="Уведомление/Получатели"
                              active={preparedNotifCardTab === PREPARED_NOTIF_CARD_TAB.CONTENT}
                              onClick={() => setPreparedNotifCardTab(PREPARED_NOTIF_CARD_TAB.CONTENT)}
                            />
                            <Tabs.Tab
                              label="Атрибуты"
                              active={preparedNotifCardTab === PREPARED_NOTIF_CARD_TAB.ATTRIBUTES}
                              onClick={() => setPreparedNotifCardTab(PREPARED_NOTIF_CARD_TAB.ATTRIBUTES)}
                            />
                          </Tabs>
                          <div className="nb-prepared-notif-card-tab-panels">
                            {preparedNotifCardTab === PREPARED_NOTIF_CARD_TAB.REGISTRATION ? (
                              <div className="nb-prepared-notif-tab-scroll">
                                <Box display="flex" flexDirection="column" gap={12}>
                                  <Input
                                    label="ID (уведомления)"
                                    value={String(preparedNotifNotification.id ?? "—")}
                                    readOnly
                                    size="m"
                                    className="nb-monitoring-kafka-message-detail-field"
                                  />
                                  <Input
                                    label="ID журнала приёма"
                                    value={String(
                                      preparedNotifNotification.incomingEventLogId ??
                                        preparedNotifNotification.incoming_event_log_id ??
                                        "—"
                                    )}
                                    readOnly
                                    size="m"
                                    className="nb-monitoring-kafka-message-detail-field"
                                  />
                                  <Input
                                    label="Статус уведомления"
                                    value={String(preparedNotifNotification.status ?? "—")}
                                    readOnly
                                    size="m"
                                    className="nb-monitoring-kafka-message-detail-field"
                                  />
                                  <Input
                                    label="Тип события (наименование + код)"
                                    value={(() => {
                                      const c = String(
                                        preparedNotifNotification.registrationRuleEventTypeCode ??
                                          preparedNotifNotification.registration_rule_event_type_code ??
                                          ""
                                      ).trim();
                                      const n = String(
                                        preparedNotifNotification.registrationRuleEventTypeName ??
                                          preparedNotifNotification.registration_rule_event_type_name ??
                                          ""
                                      ).trim();
                                      if (!c && !n) {
                                        return "—";
                                      }
                                      return n ? `${n} (${c || "—"})` : c;
                                    })()}
                                    readOnly
                                    size="m"
                                    className="nb-monitoring-kafka-message-detail-field"
                                  />
                                  <Input
                                    label="Шаблон (наименование + код)"
                                    value={(() => {
                                      const code = String(
                                        preparedNotifNotification.templateCode ??
                                          preparedNotifNotification.template_code ??
                                          ""
                                      ).trim();
                                      const name = String(
                                        preparedNotifNotification.templateName ??
                                          preparedNotifNotification.template_name ??
                                          ""
                                      ).trim();
                                      if (!code && !name) {
                                        return "—";
                                      }
                                      if (name && code) {
                                        return `${name} (${code})`;
                                      }
                                      return name || code;
                                    })()}
                                    readOnly
                                    size="m"
                                    className="nb-monitoring-kafka-message-detail-field"
                                  />
                                  <Box
                                    display="flex"
                                    flexDirection="row"
                                    flexWrap="wrap"
                                    gap={12}
                                    alignItems="flex-start"
                                  >
                                    <Box style={{ flex: "1 1 220px", minWidth: 0, maxWidth: "100%" }}>
                                      <Input
                                        label="Наименование канала"
                                        value={String(
                                          preparedNotifNotification.templateChannelRecordName ??
                                            preparedNotifNotification.template_channel_record_name ??
                                            "—"
                                        )}
                                        readOnly
                                        size="m"
                                        className="nb-monitoring-kafka-message-detail-field"
                                      />
                                    </Box>
                                    <Box style={{ flex: "1 1 220px", minWidth: 0, maxWidth: "100%" }}>
                                      <Input
                                        label="Канал доставки"
                                        value={(() => {
                                          const code = String(
                                            preparedNotifNotification.transportChannelCode ??
                                              preparedNotifNotification.transport_channel_code ??
                                              preparedNotifNotification.templateChannelTypeCode ??
                                              preparedNotifNotification.template_channel_type_code ??
                                              ""
                                          ).trim();
                                          const name = String(
                                            preparedNotifNotification.transportChannelName ??
                                              preparedNotifNotification.transport_channel_name ??
                                              ""
                                          ).trim();
                                          if (!code && !name) {
                                            return "—";
                                          }
                                          return name ? `${name} (${code || "—"})` : code || "—";
                                        })()}
                                        readOnly
                                        size="m"
                                        className="nb-monitoring-kafka-message-detail-field"
                                      />
                                    </Box>
                                  </Box>
                                  <Input
                                    label="Код правила регистрации"
                                    value={String(
                                      preparedNotifNotification.registrationRuleCode ??
                                        preparedNotifNotification.registration_rule_code ??
                                        "—"
                                    )}
                                    readOnly
                                    size="m"
                                    className="nb-monitoring-kafka-message-detail-field"
                                  />
                                  <Input
                                    label="Дата создания"
                                    value={formatMonitoringDateTime(
                                      preparedNotifNotification.createdAt ??
                                        preparedNotifNotification.created_at
                                    )}
                                    readOnly
                                    size="m"
                                    className="nb-monitoring-kafka-message-detail-field"
                                  />
                                  <Input
                                    label="Дата изменения"
                                    value={formatMonitoringDateTime(
                                      preparedNotifNotification.updatedAt ??
                                        preparedNotifNotification.updated_at
                                    )}
                                    readOnly
                                    size="m"
                                    className="nb-monitoring-kafka-message-detail-field"
                                  />
                                </Box>
                              </div>
                            ) : null}
                            {preparedNotifCardTab === PREPARED_NOTIF_CARD_TAB.CONTENT ? (
                              <div
                                className="nb-prepared-notif-tab-scroll"
                                style={{
                                  display: "flex",
                                  flexDirection: "column",
                                  gap: 12,
                                  minHeight: 0,
                                  flex: "1 1 0"
                                }}
                              >
                                <Box display="flex" flexDirection="column" gap={12} flexShrink={0}>
                                  <Input
                                    label="Тема уведомления"
                                    value={String(
                                      preparedNotifNotification.subjectRendered ??
                                        preparedNotifNotification.subject_rendered ??
                                        "—"
                                    )}
                                    readOnly
                                    size="m"
                                    className="nb-monitoring-kafka-message-detail-field"
                                  />
                                </Box>
                                <Box
                                  display="flex"
                                  flexDirection="row"
                                  justifyContent="space-between"
                                  alignItems="center"
                                  flexShrink={0}
                                  gap={8}
                                >
                                  <Typography variant="Body2-Medium" color="var(--steel-70)" flexShrink={0}>
                                    Текст уведомления
                                  </Typography>
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    size="s"
                                    onClick={() => setPreparedNotifNotifBodyModalOpen(true)}
                                  >
                                    Открыть
                                  </Button>
                                </Box>
                                <iframe
                                  title="Текст подготовленного уведомления"
                                  sandbox=""
                                  className="nb-monitoring-prepared-notif-body-iframe nb-prepared-notif-body-iframe--grow"
                                  srcDoc={preparedNotifBodyIframeSrcDoc}
                                  style={{
                                    flex: 1,
                                    minHeight: 120,
                                    width: "100%",
                                    border: "1px solid var(--steel-30, #d7dade)",
                                    borderRadius: 6,
                                    background: "var(--unique-white, #fff)",
                                    pointerEvents: "auto"
                                  }}
                                />
                                <Box
                                  display="flex"
                                  flexDirection="column"
                                  gap={8}
                                  flex={1}
                                  minHeight={0}
                                  minWidth={0}
                                  mt={24}
                                >
                                  <Typography variant="Body2-Medium" color="var(--steel-70)" flexShrink={0}>
                                    Получатели ({preparedNotifRecipients.length})
                                  </Typography>
                                  <div
                                    ref={preparedNotifRecipientsTableWrapRef}
                                    className="table-wrapper"
                                    style={{
                                      flex: 1,
                                      minHeight: 152,
                                      overflow: "auto",
                                      minWidth: 0,
                                      width: "100%",
                                      marginTop: 0
                                    }}
                                  >
                                    {preparedNotifRecipients.length === 0 ? (
                                      <Typography variant="Body2-Medium" color="inherit">
                                        Нет записей получателей.
                                      </Typography>
                                    ) : (
                                      <table
                                        className="employee-grid nb-monitoring-prepared-notif-recipients-grid"
                                        style={{
                                          width: "100%",
                                          minWidth: "100%",
                                          tableLayout: "fixed",
                                          boxSizing: "border-box"
                                        }}
                                      >
                                        <colgroup>
                                          {INCOMING_LOG_PREPARED_RECIPIENTS_COL_KEYS.map((colKey) => {
                                            const w =
                                              incomingLogPreparedRecipientsColWidths[colKey] ??
                                              INCOMING_LOG_PREPARED_RECIPIENTS_DEFAULT_WIDTHS[colKey];
                                            const sum = incomingLogPreparedRecipientsTableWidthSum;
                                            const pct =
                                              sum > 0
                                                ? (w / sum) * 100
                                                : 100 / INCOMING_LOG_PREPARED_RECIPIENTS_COL_KEYS.length;
                                            return <col key={colKey} style={{ width: `${pct}%` }} />;
                                          })}
                                        </colgroup>
                                        <thead>
                                          <tr>
                                            {INCOMING_LOG_PREPARED_RECIPIENTS_COLUMNS.map((col, idx) => (
                                              <th
                                                key={col.key}
                                                className={CLAIMS_ISSUES_TABLE_HEAD_TH_CLASSNAME}
                                              >
                                                <div className="employee-grid-header-cell-inner">
                                                  <div className={NB_TABLE_HEAD_CONTENT_CLASSNAME}>
                                                    <div className="column-sort-button">
                                                      <Typography variant="Body2-Medium" color="inherit">
                                                        {col.title}
                                                      </Typography>
                                                    </div>
                                                  </div>
                                                  {idx < INCOMING_LOG_PREPARED_RECIPIENTS_COL_KEYS.length - 1 ? (
                                                    <span
                                                      className="column-resize-handle"
                                                      onMouseDown={(ev) =>
                                                        handleIncomingLogPreparedRecipientsPairResizeStart(idx, ev)
                                                      }
                                                      role="presentation"
                                                    />
                                                  ) : null}
                                                </div>
                                              </th>
                                            ))}
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {preparedNotifRecipients.map((r, ri) => (
                                            <tr key={`${String(r.id ?? ri)}-${ri}`}>
                                              <td>
                                                <GridTruncatedCell
                                                  displayText={String(r.channelCode ?? r.channel_code ?? "—")}
                                                />
                                              </td>
                                              <td>
                                                <GridTruncatedCell displayText={String(r.address ?? "—")} />
                                              </td>
                                              <td>
                                                <GridTruncatedCell
                                                  displayText={
                                                    r.sortOrder != null
                                                      ? String(r.sortOrder)
                                                      : r.sort_order != null
                                                        ? String(r.sort_order)
                                                        : "—"
                                                  }
                                                />
                                              </td>
                                              <td>
                                                <GridTruncatedCell displayText={String(r.status ?? "—")} />
                                              </td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    )}
                                  </div>
                                </Box>
                              </div>
                            ) : null}
                            {preparedNotifCardTab === PREPARED_NOTIF_CARD_TAB.ATTRIBUTES ? (
                              <div className="nb-prepared-notif-tab-attributes">
                                <div className="nb-monitoring-kafka-message-detail-value-wrap nb-prepared-notif-attributes-pre-wrap">
                                  <pre className="nb-monitoring-kafka-message-detail-pre">
                                    {preparedNotifAttributesSnapshotFormatted.body}
                                  </pre>
                                </div>
                                {!preparedNotifAttributesSnapshotFormatted.isJson &&
                                preparedNotifAttributesSnapshotFormatted.body !== "(пусто)" ? (
                                  <Typography variant="Body2-Medium" color="var(--steel-70)">
                                    Не валидный JSON — показан исходный текст.
                                  </Typography>
                                ) : null}
                              </div>
                            ) : null}
                          </div>
                        </div>
                      ) : null}
                      {!preparedNotifDetailLoading && !preparedNotifNotification ? (
                        <Typography variant="Body2-Medium" color="var(--steel-70)">
                          Не удалось загрузить карточку.
                        </Typography>
                      ) : null}
                    </div>
                  </>
                ) : null}
              </aside>
            </div>
          </>
        ) : null}

        {monitoringTab === MONITORING_TAB.TOPIC ? (
      <>
      <div
        className={`nb-monitoring-topic-split list-content-layout report-settings-layout notification-aqg-page${
          topicMessageDetailLayoutOpen ? " split-view" : ""
        }${isDarkThemeEnabled ? " dark" : ""}`}
      >
      <div
        className={`list-content-main nb-monitoring-kafka-topic-list-column kafka-producer-split-root kafka-producer-split-root--topic-messages-full nb-monitoring-tab-panel-topic${
          topicListLayoutTransitionsOn ? " notification-list-layout-transitions-on" : ""
        }`}
        role="tabpanel"
        aria-label="Сообщения топика"
      >
        <div className="kafka-producer-split-right kafka-producer-split-right--topic-messages-only">
          {messagesError ? <p className="kafka-event-producer-error kafka-producer-topic-error">{messagesError}</p> : null}
                <div className="table-wrapper kafka-producer-topic-table-wrapper notification-list-table-host">
                  <Box
                    display="block"
                    gap={0}
                    p={0}
                    color="inherit"
                    className="notification-aqg-table-ds-box notification-list-table-card kafka-producer-topic-table-card nb-monitoring-kafka-topic-table-box"
                    background={isDarkThemeEnabled ? "var(--modal-bg, #475363)" : "var(--unique-white, #fff)"}
                    border={
                      isDarkThemeEnabled
                        ? "1px solid var(--modal-border, #788696)"
                        : "1px solid var(--steel-30, #d7dade)"
                    }
                    borderRadius={8}
                    st={{ boxSizing: "border-box" }}
                  >
                    <div className="nb-monitoring-kafka-table-split">
                      <div className="nb-monitoring-kafka-table-outer-x">
                        <div className="nb-monitoring-kafka-table-inner">
                          <div className="notification-list-table-scroll nb-monitoring-kafka-table-head-wrap nb-monitoring-kafka-table-head-scroll">
                            <table
                              data-kafka-topic-table="head"
                              className="employee-grid nb-monitoring-kafka-topic-grid"
                              style={topicTableInlineStyle}
                            >
                              <KafkaTopicMessagesColgroup
                                pctArr={topicColPct}
                                layoutWidthPx={topicTableLayoutWidthPx}
                              />
                              <thead>
                          <tr>
                            <th className={CLAIMS_ISSUES_TABLE_HEAD_TH_CLASSNAME}>
                              <div className="employee-grid-header-cell-inner">
                                <div className={NB_TABLE_HEAD_CONTENT_CLASSNAME}>
                                  <div className="column-sort-button">
                                    <Typography variant="Body2-Medium" color="inherit">
                                      Партиция
                                    </Typography>
                                  </div>
                                </div>
                                <span
                                  className="column-resize-handle"
                                  onMouseDown={(ev) => beginTopicColResize(ev, 0)}
                                  role="presentation"
                                />
                              </div>
                            </th>
                            <th className={CLAIMS_ISSUES_TABLE_HEAD_TH_CLASSNAME}>
                              <div className="employee-grid-header-cell-inner">
                                <div className={NB_TABLE_HEAD_CONTENT_CLASSNAME}>
                                  <div className="column-sort-button">
                                    <Typography variant="Body2-Medium" color="inherit">
                                      Offset
                                    </Typography>
                                  </div>
                                </div>
                                <span
                                  className="column-resize-handle"
                                  onMouseDown={(ev) => beginTopicColResize(ev, 1)}
                                  role="presentation"
                                />
                              </div>
                            </th>
                            <th className={CLAIMS_ISSUES_TABLE_HEAD_TH_CLASSNAME}>
                              <div className="employee-grid-header-cell-inner">
                                <div className={NB_TABLE_HEAD_CONTENT_CLASSNAME}>
                                  <div className="column-sort-button">
                                    <Typography variant="Body2-Medium" color="inherit">
                                      Время
                                    </Typography>
                                  </div>
                                </div>
                                <span
                                  className="column-resize-handle"
                                  onMouseDown={(ev) => beginTopicColResize(ev, 2)}
                                  role="presentation"
                                />
                              </div>
                            </th>
                            <th className={CLAIMS_ISSUES_TABLE_HEAD_TH_CLASSNAME}>
                              <div className="employee-grid-header-cell-inner">
                                <div className={NB_TABLE_HEAD_CONTENT_CLASSNAME}>
                                  <div className="column-sort-button">
                                    <Typography variant="Body2-Medium" color="inherit">
                                      Тип события
                                    </Typography>
                                  </div>
                                </div>
                                <span
                                  className="column-resize-handle"
                                  onMouseDown={(ev) => beginTopicColResize(ev, 3)}
                                  role="presentation"
                                />
                              </div>
                            </th>
                            <th className={CLAIMS_ISSUES_TABLE_HEAD_TH_CLASSNAME}>
                              <div className="employee-grid-header-cell-inner">
                                <div className={NB_TABLE_HEAD_CONTENT_CLASSNAME}>
                                  <div className="column-sort-button">
                                    <Typography variant="Body2-Medium" color="inherit">
                                      Ключ
                                    </Typography>
                                  </div>
                                </div>
                                <span
                                  className="column-resize-handle"
                                  onMouseDown={(ev) => beginTopicColResize(ev, 4)}
                                  role="presentation"
                                />
                              </div>
                            </th>
                            <th className={CLAIMS_ISSUES_TABLE_HEAD_TH_CLASSNAME}>
                              <div className="employee-grid-header-cell-inner">
                                <div className={NB_TABLE_HEAD_CONTENT_CLASSNAME}>
                                  <div className="column-sort-button">
                                    <Typography variant="Body2-Medium" color="inherit">
                                      Значение
                                    </Typography>
                                  </div>
                                </div>
                              </div>
                            </th>
                          </tr>
                          <tr className="filter-row">
                            <th className={CLAIMS_ISSUES_TABLE_HEAD_TH_CLASSNAME} />
                            <th className={CLAIMS_ISSUES_TABLE_HEAD_TH_CLASSNAME} />
                            <th className={CLAIMS_ISSUES_TABLE_HEAD_TH_CLASSNAME}>
                              <div className="nb-claims-filter nb-monitoring-incoming-log-created-filter">
                                <div className="nb-incoming-log-created-filter-with-external-icon">
                                  <div className="nb-incoming-log-created-filter__icon-cell" aria-hidden>
                                    <div style={{ display: "flex", alignItems: "center" }}>
                                      <Icon
                                        name="IconColumnFilter24"
                                        htmlColor="var(--steel-60)"
                                        containerSize={24}
                                      />
                                    </div>
                                  </div>
                                  <div className="nb-incoming-log-created-filter__field-wrap">
                                    <DatePicker
                                      className="nb-incoming-log-created-datepicker"
                                      type="period"
                                      level="day"
                                      size="m"
                                      label=""
                                      placeholder="Фильтр"
                                      valueFrom={topicMessageFilterFromDate}
                                      valueTo={topicMessageFilterToDate}
                                      onPeriodChange={topicMessageOnPeriodChange}
                                      reset={Boolean(
                                        filterMessageDateFrom.trim() || filterMessageDateTo.trim()
                                      )}
                                      onReset={topicMessageClearPeriod}
                                      withPortal
                                      portalContainerId="root"
                                      disabled={topicBusy}
                                      aria-label="Сообщения топика: фильтр «Время», период дат"
                                    />
                                  </div>
                                </div>
                              </div>
                            </th>
                            <th className={CLAIMS_ISSUES_TABLE_HEAD_TH_CLASSNAME}>
                              <div className="nb-claims-filter">
                                <div
                                  className="nb-claims-filter-select nb-claims-filter-select--kafka-event-type"
                                  data-ui-filter-select="true"
                                >
                                  <div
                                    className="nb-claims-filter-select__icon"
                                    data-ui-select-custom-icon="true"
                                  >
                                    <div style={{ display: "flex", alignItems: "center" }}>
                                      <Icon
                                        name="IconFormatListOutlined24"
                                        htmlColor="var(--steel-60)"
                                        containerSize={24}
                                      />
                                    </div>
                                  </div>
                                  <div className="nb-claims-filter-select__simpleselect-wrap">
                                    <NbFilterCheckboxMultiSelect
                                      className="nb-simple-select--in-filter"
                                      options={incomingLogEventTypeCheckboxOptions}
                                      value={filterTopicEventTypeCodes}
                                      onChange={handleTopicEventTypeFilterChange}
                                      disabled={topicBusy || !eventTypeFieldPath.trim()}
                                      placeholder="Все типы"
                                      ariaLabel="Фильтр по типу события"
                                      menuMinWidthPx={800}
                                      menuMaxHeightPx={360}
                                      searchable
                                    />
                                  </div>
                                </div>
                              </div>
                            </th>
                            <th className={CLAIMS_ISSUES_TABLE_HEAD_TH_CLASSNAME} />
                            <th className={CLAIMS_ISSUES_TABLE_HEAD_TH_CLASSNAME} />
                          </tr>
                              </thead>
                            </table>
                          </div>
                          <div
                            ref={topicTableScrollRef}
                            className="notification-list-table-scroll nb-monitoring-kafka-table-scroll nb-monitoring-kafka-table-body-scroll"
                          >
                            <table
                              ref={topicTableRef}
                              data-kafka-topic-table="body"
                              className="employee-grid nb-monitoring-kafka-topic-grid"
                              style={topicTableInlineStyle}
                            >
                              <KafkaTopicMessagesColgroup
                                pctArr={topicColPct}
                                layoutWidthPx={topicTableLayoutWidthPx}
                              />
                              <tbody>
                          {topicLoading && topicRows.length === 0 && !clearingTopic ? (
                            <tr>
                              <FormListLoadingCell colSpan={6} label="Загрузка…" />
                            </tr>
                          ) : null}
                          {!topicLoading && topicRows.length === 0 && !messagesError ? (
                            <tr>
                              <td colSpan={6}>Нет сообщений (топик пуст или снимок пустой).</td>
                            </tr>
                          ) : null}
                          {!topicLoading && topicRows.length > 0 && totalCount === 0 && !messagesError ? (
                            <tr>
                              <td colSpan={6}>Нет записей по выбранным фильтрам.</td>
                            </tr>
                          ) : null}
                          {pageRows.map((row, i) => {
                            const rowKey = topicMessageRowKey(row);
                            const isSelected = selectedMessageKey === rowKey;
                            const tsm = messageTimestampMs(row.timestamp);
                            const timeText = tsm != null ? new Date(tsm).toLocaleString() : "—";
                            const eventTypeCode = extractMessageEventTypeCode(row.value, eventTypeFieldPath);
                            const eventTypeLabel =
                              !eventTypeFieldPath.trim()
                                ? "—"
                                : eventTypeCode
                                  ? (eventTypeByCode.get(eventTypeCode) ?? eventTypeCode)
                                  : "—";
                            return (
                              <tr
                                key={`${row.partition}-${row.offset}-${i}`}
                                className={[
                                  "nb-monitoring-kafka-message-row",
                                  isSelected ? "selected-row" : ""
                                ]
                                  .filter(Boolean)
                                  .join(" ")}
                                tabIndex={0}
                                role="button"
                                aria-selected={isSelected}
                                onClick={() => {
                                  openTopicMessageDetail(row, rowKey);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    openTopicMessageDetail(row, rowKey);
                                  }
                                }}
                              >
                                <td>
                                  <GridTruncatedCell displayText={String(row.partition ?? "—")} />
                                </td>
                                <td>
                                  <GridTruncatedCell
                                    displayText={
                                      row.offset != null && row.offset !== "" ? String(row.offset) : "—"
                                    }
                                  />
                                </td>
                                <td>
                                  <GridTruncatedCell displayText={timeText} />
                                </td>
                                <td>
                                  <GridTruncatedCell displayText={eventTypeLabel} />
                                </td>
                                <td>
                                  <GridTruncatedCell
                                    displayText={
                                      row.key != null && row.key !== "" ? String(row.key) : "—"
                                    }
                                  />
                                </td>
                                <td>
                                  <GridTruncatedCell displayText={prettyKafkaValueForGrid(row.value)} />
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                            </table>
                          </div>
                        </div>
                      </div>
                    </div>
              <div className="notification-list-table-card-footer notification-aqg-bottom kafka-producer-bottom-controls nb-monitoring-kafka-message-card-footer">
                <div className="grid-controls notification-list-pagination-row">
                  <div
                    className="notification-list-ds-pagination-wrap"
                    style={{
                      opacity: topicBusy ? 0.65 : 1,
                      pointerEvents: topicBusy ? "none" : undefined
                    }}
                  >
                    <Pagination
                      currentPage={currentPage}
                      setCurrentPage={setPageGuarded}
                      maxPageCount={totalPages}
                      elementsPerPage={pageSize}
                      setElementsPerPage={setPageSizeGuarded}
                      withSelect
                      pageSizes={TOPIC_TABLE_PAGE_SIZES}
                      itemsLabel="записей"
                    />
                  </div>
                </div>
              </div>
                  </Box>
                </div>
        </div>
      </div>

            <aside
              className={`employee-card-panel report-card-panel notification-aqg-card nb-monitoring-kafka-message-detail-card${
                topicMessageDetailLayoutOpen ? " open" : ""
              }`}
              aria-hidden={!topicMessageDetailLayoutOpen}
              aria-label="Детали сообщения Kafka"
            >
              {valueModalRow && valueModalFormatted ? (
                <>
                  <div className="employee-card-panel-header">
                    <h2 id="kafka-message-detail-title">Значение сообщения</h2>
                    <NbFilterLikeResetIconButton
                      type="button"
                      aria-label="Закрыть карточку"
                      data-tooltip="Закрыть"
                      onClick={closeTopicMessageDetail}
                      className="nb-monitoring-kafka-message-detail-close"
                    />
                  </div>
                  <div className="employee-card-panel-body notification-aqg-card-body nb-monitoring-kafka-message-detail-body">
                    <Box display="flex" flexDirection="column" gap={12}>
                      <Input
                        label="Партиция"
                        value={String(valueModalRow.partition ?? "—")}
                        readOnly
                        size="m"
                        className="nb-monitoring-kafka-message-detail-field"
                      />
                      <Input
                        label="Offset"
                        value={String(valueModalRow.offset ?? "—")}
                        readOnly
                        size="m"
                        className="nb-monitoring-kafka-message-detail-field"
                      />
                      <Input
                        label="Время"
                        value={
                          typeof valueModalRow.timestamp === "number" && valueModalRow.timestamp > 0
                            ? new Date(valueModalRow.timestamp).toLocaleString()
                            : "—"
                        }
                        readOnly
                        size="m"
                        className="nb-monitoring-kafka-message-detail-field"
                      />
                      <Input
                        label="Ключ"
                        value={
                          valueModalRow.key != null && valueModalRow.key !== ""
                            ? String(valueModalRow.key)
                            : "—"
                        }
                        readOnly
                        size="m"
                        className="nb-monitoring-kafka-message-detail-field"
                      />
                    </Box>
                    <div className="nb-monitoring-kafka-message-detail-value-wrap">
                      <Typography variant="Body2-Medium" color="var(--steel-70)">
                        Тело сообщения
                      </Typography>
                      <pre className="nb-monitoring-kafka-message-detail-pre">{valueModalFormatted.body}</pre>
                    </div>
                    {!valueModalFormatted.isJson && valueModalFormatted.body !== "(пусто)" ? (
                      <Typography variant="Body2-Medium" color="var(--steel-70)">
                        Сообщение не является валидным JSON — показан исходный текст.
                      </Typography>
                    ) : null}
                  </div>
                </>
              ) : null}
            </aside>
      </div>

      <Drawer
        isOpen={topicProducerDrawerOpen}
        onClose={() => setTopicProducerDrawerOpen(false)}
        position="right"
        width="560px"
        overlay
        isViewCloseButton
        overlayClassName={`kafka-producer-monitoring-drawer-overlay${
          isDarkThemeEnabled ? " kafka-producer-drawer-overlay-dark" : ""
        }`}
      >
        <div
          className={`column-settings-panel column-settings-panel--drawer kafka-producer-topic-producer-drawer${
            isDarkThemeEnabled ? " column-settings-panel--dark" : ""
          }`}
          style={{
            color: isDarkThemeEnabled ? "#f2f3f4" : "var(--steel-90)",
            ...producerDrawerThemeCssVars
          }}
        >
          <div className="column-settings-header">
            <h3>Подключение, запуск и состояние</h3>
          </div>
          <div className="column-settings-list kafka-producer-topic-producer-drawer-body">
            <section className="kafka-producer-drawer-section kafka-producer-drawer-ds-section">
              <Typography variant="Heading3" style={{ marginTop: 0, marginBottom: "0.75rem" }}>
                Подключение
              </Typography>
              <Box
                display="flex"
                flexDirection="column"
                gap={14}
                st={{ width: "100%", boxSizing: "border-box" }}
              >
                <NbSimpleSelect
                  label="Профиль подключения"
                  className="nb-simple-select--form-field kafka-producer-topic-view-select"
                  value={activeKafkaProfileId}
                  disabled={loading || running || kafkaProfiles.length === 0}
                  options={kafkaProfileSelectOptions}
                  onChange={(newId) => {
                    if (!newId || newId === activeKafkaProfileId) {
                      return;
                    }
                    const p = kafkaProfiles.find((x) => x.id === newId);
                    const label = p ? String(p.name ?? "").trim() || newId : newId;
                    setPendingKafkaProfileSwitch({ profileId: newId, label });
                  }}
                />
                <Input
                  label="Bootstrap-серверы Kafka"
                  value={String(status?.bootstrapServers ?? "").trim() || "—"}
                  readOnly
                  pseudo
                  size="m"
                />
                <Input
                  label="Топик"
                  value={String(status?.topic ?? "").trim() || "—"}
                  readOnly
                  pseudo
                  size="m"
                />
              </Box>
            </section>
            <section className="kafka-producer-drawer-section kafka-producer-drawer-ds-section">
              <Typography variant="Heading3" style={{ marginTop: 0, marginBottom: "0.75rem" }}>
                Запуск продюсера
              </Typography>
              <Box
                display="flex"
                flexDirection="column"
                gap={14}
                st={{ width: "100%", boxSizing: "border-box" }}
              >
                <Input
                  label="Интервал публикации, сек"
                  type="number"
                  min={1}
                  className="kafka-producer-topic-interval-editable"
                  value={String(intervalSeconds)}
                  disabled={running}
                  onChange={(e) => setIntervalSeconds(Math.max(1, Number(e.target.value) || 1))}
                  size="m"
                />
                <Box display="flex" flexWrap="wrap" gap={8} st={{ width: "100%" }}>
                  <Button type="button" variant="primary" color="brand" size="m" onClick={handleStart} disabled={loading || running}>
                    Запустить
                  </Button>
                  <Button type="button" variant="secondary" color="brand" size="m" onClick={handleStop} disabled={loading || !running}>
                    Остановить
                  </Button>
                  <Button type="button" variant="secondary" color="brand" size="m" onClick={handleSaveConfig} disabled={loading || running}>
                    Сохранить
                  </Button>
                </Box>
              </Box>
            </section>
            <section className="kafka-producer-drawer-section kafka-producer-drawer-ds-section kafka-producer-drawer-state-section">
              <Typography variant="Heading3" style={{ marginTop: 0, marginBottom: "0.75rem" }}>
                Состояние
              </Typography>
              <Box
                display="flex"
                flexDirection="column"
                gap={12}
                st={{ width: "100%", boxSizing: "border-box" }}
                className="kafka-producer-drawer-state-list"
              >
                {pollError ? (
                  <Typography variant="Body2-Medium" className="kafka-event-producer-error">
                    Опрос API: {pollError}
                  </Typography>
                ) : null}
                <Box display="flex" flexDirection="column" gap={4}>
                  <Typography variant="Body2-Medium" color="var(--steel-70)">
                    Продюсер
                  </Typography>
                  <Typography variant="Body1-Medium" color="inherit">
                    {running ? "запущен" : "остановлен"}
                  </Typography>
                </Box>
                <Box display="flex" flexDirection="column" gap={4}>
                  <Typography variant="Body2-Medium" color="var(--steel-70)">
                    Монитор-консьюмер
                  </Typography>
                  <Typography variant="Body1-Medium" color="inherit">
                    {status?.monitorRunning ? "активен" : "нет"}
                  </Typography>
                </Box>
                <Box display="flex" flexDirection="column" gap={4}>
                  <Typography variant="Body2-Medium" color="var(--steel-70)">
                    Отправлено (сессия бэкенда)
                  </Typography>
                  <Typography variant="Body1-Medium" color="inherit">
                    {status?.producedTotal ?? "—"}
                  </Typography>
                </Box>
                <Box display="flex" flexDirection="column" gap={4}>
                  <Typography variant="Body2-Medium" color="var(--steel-70)">
                    Получено монитором (poll, сессия)
                  </Typography>
                  <Typography variant="Body1-Medium" color="inherit">
                    {status?.consumedByMonitor ?? "—"}
                  </Typography>
                </Box>
                <Box display="flex" flexDirection="column" gap={4}>
                  <Typography variant="Body2-Medium" color="var(--steel-70)">
                    Сумма latest offset по топику
                  </Typography>
                  <Typography variant="Body1-Medium" color="inherit">
                    {status?.topicEndOffsetTotal ?? "—"}
                  </Typography>
                </Box>
                <Box display="flex" flexDirection="column" gap={4}>
                  <Typography variant="Body2-Medium" color="var(--steel-70)">
                    Committed offset группы монитора по топику
                  </Typography>
                  <Typography variant="Body1-Medium" color="inherit">
                    {status?.monitorGroupCommittedTotal ?? "—"}
                  </Typography>
                </Box>
                <Box display="flex" flexDirection="column" gap={4}>
                  <Typography variant="Body2-Medium" color="var(--steel-70)">
                    Последняя ошибка
                  </Typography>
                  <Typography
                    variant="Body1-Medium"
                    color="inherit"
                    className={status?.lastError ? "kafka-event-producer-error" : undefined}
                  >
                    {status?.lastError || "—"}
                  </Typography>
                </Box>
                {status?.kafkaStatsError ? (
                  <Box display="flex" flexDirection="column" gap={4}>
                    <Typography variant="Body2-Medium" color="var(--steel-70)">
                      Ошибка метрик Kafka
                    </Typography>
                    <Typography variant="Body1-Medium" className="kafka-event-producer-error">
                      {status.kafkaStatsError}
                    </Typography>
                  </Box>
                ) : null}
              </Box>
            </section>
          </div>
        </div>
      </Drawer>
      </>
        ) : null}
      </div>
    </div>

    {pendingTopicClear ? (
      <div className="modal-overlay" role="presentation">
        <div className="modal" role="dialog" aria-modal="true" aria-label="Очистка топика Kafka">
          <p className="result-message">
            Удалить все записи в топике «{topicLabelForClear}» по текущей конфигурации сервера?
          </p>
          <p className="result-message">
            Операция выполняется через Kafka Admin API (deleteRecords). Топик остаётся, сообщения удаляются на
            брокере. Committed offset групп консьюмеров не сбрасываются.
          </p>
          <div className="confirm-actions" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
            <Button
              type="button"
              variant="primary"
              color="error"
              size="m"
              onClick={() => void confirmClearTopic()}
              disabled={clearingTopic}
              startIcon={<IconCheck aria-hidden />}
            >
              {clearingTopic ? "Очистка…" : "Да, очистить"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              color="grey"
              size="m"
              onClick={() => setPendingTopicClear(false)}
              disabled={clearingTopic}
              startIcon={<IconClose aria-hidden />}
            >
              Отмена
            </Button>
          </div>
        </div>
      </div>
    ) : null}
    </>
  );
}
