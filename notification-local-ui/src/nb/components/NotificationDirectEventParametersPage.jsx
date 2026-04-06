import { Box, Button, Checkbox, Input, Pagination, Typography } from "@nlmk/ds-2.0";
import Icon from "@nlmk/ds-2.0/Icon";
import FilterInput from "@nlmk/ds-2.0/FilterInput";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState
} from "react";
import { IconCheck, IconClose, IconPencil, IconTrash } from "./AppIcons";
import { NB_IS_ACTIVE_TRISTATE_OPTIONS } from "../listFilterOptions.js";
import {
  CLAIMS_ISSUES_TABLE_HEAD_TH_CLASSNAME,
  NB_TABLE_HEAD_CONTENT_CLASSNAME
} from "../claimsTableHeadClassName";
import NbFilterCheckboxMultiSelect from "./NbFilterCheckboxMultiSelect.jsx";
import NbSimpleSelect from "./NbSimpleSelect.jsx";
import FormListLoadingCell from "./FormListLoadingCell";
import GridTruncatedCell from "./GridTruncatedCell";
import NbCardFieldGridWidthProvider, { NB_CARD_FIELD_GRID_STORAGE_KEYS } from "./NbCardFieldGridWidthProvider.jsx";
import NbFilterLikeResetIconButton from "./NbFilterLikeResetIconButton.jsx";
import TableColumnSettingsPanel from "./TableColumnSettingsPanel";
import {
  LIST_TABLE_COLUMN_ALIGN_OUTER_INSET_PX,
  MIN_COLUMN_WIDTH,
  fitListColumnsToTargetWidth,
  getListTableColumnAlignTargetWidth
} from "../listColumnFit";
import { NB_CONSTRUCTOR_LIST_PATHS } from "../constructorListPaths.js";
import { ncGet, ncSend } from "../notificationConstructorApi";
import { useNbListCardUrl } from "../useNbListCardUrl.js";

const LIST_COLUMNS = [
  { key: "attributeCode", title: "Код параметра", sortField: "attributeCode" },
  { key: "description", title: "Описание", sortField: "description" },
  { key: "jsonPath", title: "Путь в JSON", sortField: "jsonPath" },
  { key: "recordSource", title: "Источник записи", sortField: "recordSource" },
  { key: "valueKind", title: "Вид значения", sortField: "valueKind" },
  { key: "resultType", title: "Тип результата", sortField: "resultType" },
  { key: "isUniversal", title: "Универсальный показатель", sortField: "isUniversal" },
  { key: "isActive", title: "Активен", sortField: "isActive" }
];

const COLUMN_KEYS_ORDER = LIST_COLUMNS.map((c) => c.key);
const COLUMN_KEYS_SET = new Set(COLUMN_KEYS_ORDER);
const DEP_SORT_FIELDS = new Set(LIST_COLUMNS.map((c) => c.sortField).filter(Boolean));

const DEP_FILTERS_STORAGE_KEY = "notification-dep-list.filters.v1";
const DEP_WIDTHS_STORAGE_KEY = "notification-dep-list.column-widths.v1";
const DEP_COLUMN_SETTINGS_KEY = "notification-dep-list.column-settings.v1";
const DEP_SORT_STORAGE_KEY = "notification-dep-list.sort-rules.v1";
const DEP_PAGE_SIZE_STORAGE_KEY = "notification-dep-list.page-size.v1";
const DEP_CURRENT_PAGE_STORAGE_KEY = "notification-dep-list.current-page.v1";
const DEP_INACTIVE_ROW_HIGHLIGHT_STORAGE_KEY = "notification-dep-list.inactive-row-highlight.v1";

const ALLOWED_DEP_PAGE_SIZES = new Set([20, 30, 50, 100]);

const DEFAULT_WIDTHS = {
  attributeCode: 200,
  description: 220,
  jsonPath: 220,
  recordSource: 168,
  valueKind: 140,
  resultType: 140,
  isUniversal: 140,
  isActive: 100
};

const INITIAL_FILTERS = {
  attributeCode: "",
  description: "",
  jsonPath: "",
  valueKind: [],
  resultType: [],
  recordSource: "",
  isUniversal: "",
  isActive: ""
};

/** Две таблицы: нельзя один <colgroup> монтировать в два <table>. */
function DepParametersListColgroup({ columns, columnWidths }) {
  return (
    <colgroup>
      {columns.map((column) => {
        const w = Number(columnWidths[column.key] ?? DEFAULT_WIDTHS[column.key]) || MIN_COLUMN_WIDTH;
        return (
          <col
            key={`dep-cg-${column.key}`}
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

function defaultColumnSetting(key) {
  return { key, visible: true, pin: "none" };
}

function normalizeColumnSettingsOrder(storedOrPrev) {
  const raw = Array.isArray(storedOrPrev) ? storedOrPrev : [];
  const prevByKey = new Map(
    raw.filter((p) => p && typeof p.key === "string" && COLUMN_KEYS_SET.has(p.key)).map((p) => [p.key, p])
  );
  const result = [];
  const seen = new Set();
  for (const p of raw) {
    if (!p || !COLUMN_KEYS_SET.has(p.key) || seen.has(p.key)) {
      continue;
    }
    seen.add(p.key);
    result.push({ ...defaultColumnSetting(p.key), ...p, key: p.key });
  }
  for (const k of COLUMN_KEYS_ORDER) {
    if (!seen.has(k)) {
      const old = prevByKey.get(k);
      result.push(old ? { ...defaultColumnSetting(k), ...old, key: k } : defaultColumnSetting(k));
    }
  }
  return result;
}

function parseStoredJson(key, fallback) {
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

function safeLocalStorageSetItem(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    //
  }
}

function defaultDepInactiveRowHighlight() {
  return { enabled: false, color: "#ebecef" };
}

function normalizeDepInactiveRowHighlight(raw) {
  const base = defaultDepInactiveRowHighlight();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return base;
  }
  const enabled = Boolean(raw.enabled);
  const c = String(raw.color ?? "").trim();
  const color = /^#[0-9A-Fa-f]{6}$/.test(c) ? c : base.color;
  return { enabled, color };
}

function parseStoredDepInactiveRowHighlight() {
  return normalizeDepInactiveRowHighlight(parseStoredJson(DEP_INACTIVE_ROW_HIGHLIGHT_STORAGE_KEY, null));
}

function isDepListRowInactive(row) {
  const v = row?.isActive ?? row?.is_active;
  if (v === false) {
    return true;
  }
  if (v === true) {
    return false;
  }
  return String(v).toLowerCase() === "false";
}

function parseStoredDepMultiEnum(raw, allowedSet) {
  if (Array.isArray(raw)) {
    return raw
      .map((x) => String(x ?? "").trim().toUpperCase())
      .filter((x) => allowedSet.has(x));
  }
  const s = String(raw ?? "").trim().toUpperCase();
  if (s && allowedSet.has(s)) {
    return [s];
  }
  return [];
}

function parseStoredDepFilters() {
  const raw = parseStoredJson(DEP_FILTERS_STORAGE_KEY, null);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...INITIAL_FILTERS };
  }
  const isUniversalRaw = String(raw.isUniversal ?? "").trim();
  const isUniversal =
    isUniversalRaw === "true" || isUniversalRaw === "false"
      ? isUniversalRaw
      : "";
  const isActiveRaw = String(raw.isActive ?? "").trim();
  const isActive =
    isActiveRaw === "true" || isActiveRaw === "false"
      ? isActiveRaw
      : "";
  const recordSourceRaw = String(raw.recordSource ?? "").trim();
  const recordSource = DEP_RECORD_SOURCE_FILTER_VALUE_SET.has(recordSourceRaw)
    ? recordSourceRaw
    : "";
  return {
    attributeCode: String(raw.attributeCode ?? ""),
    description: String(raw.description ?? ""),
    jsonPath: String(raw.jsonPath ?? ""),
    valueKind: parseStoredDepMultiEnum(raw.valueKind, DEP_VALUE_KIND_SET),
    resultType: parseStoredDepMultiEnum(raw.resultType, DEP_RESULT_TYPE_SET),
    recordSource,
    isUniversal,
    isActive
  };
}

function parseStoredDepPageSize() {
  if (typeof window === "undefined") {
    return 30;
  }
  const n = Number.parseInt(String(window.localStorage.getItem(DEP_PAGE_SIZE_STORAGE_KEY) ?? ""), 10);
  return ALLOWED_DEP_PAGE_SIZES.has(n) ? n : 30;
}

function parseStoredDepCurrentPage() {
  if (typeof window === "undefined") {
    return 1;
  }
  const n = Number.parseInt(String(window.localStorage.getItem(DEP_CURRENT_PAGE_STORAGE_KEY) ?? ""), 10);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
}

function parseStoredDepSortRules() {
  if (typeof window === "undefined") {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(DEP_SORT_STORAGE_KEY);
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
      const direction = String(item?.direction ?? "")
        .trim()
        .toUpperCase();
      if (!DEP_SORT_FIELDS.has(field) || (direction !== "ASC" && direction !== "DESC") || seen.has(field)) {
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

function buildListPath(debounced, limit, offset, sortRules) {
  const p = new URLSearchParams();
  p.set("limit", String(limit));
  p.set("offset", String(offset));
  const attributeCode = String(debounced.attributeCode ?? "").trim();
  const description = String(debounced.description ?? "").trim();
  const jsonPath = String(debounced.jsonPath ?? "").trim();
  const valueKinds = Array.isArray(debounced.valueKind) ? debounced.valueKind : [];
  const resultTypes = Array.isArray(debounced.resultType) ? debounced.resultType : [];
  const recordSource = String(debounced.recordSource ?? "").trim();
  const isUniversal = String(debounced.isUniversal ?? "").trim();
  const isActive = String(debounced.isActive ?? "").trim();
  if (attributeCode) {
    p.set("attributeCode", attributeCode);
  }
  if (description) {
    p.set("description", description);
  }
  if (jsonPath) {
    p.set("jsonPath", jsonPath);
  }
  for (const vk of valueKinds) {
    const v = String(vk ?? "").trim();
    if (v) {
      p.append("valueKind", v);
    }
  }
  for (const rt of resultTypes) {
    const v = String(rt ?? "").trim();
    if (v) {
      p.append("resultType", v);
    }
  }
  if (recordSource) {
    p.set("recordSource", recordSource);
  }
  if (isUniversal === "true" || isUniversal === "false") {
    p.set("isUniversal", isUniversal);
  }
  if (isActive === "true" || isActive === "false") {
    p.set("isActive", isActive);
  }
  if (Array.isArray(sortRules) && sortRules.length > 0) {
    p.set("sort", JSON.stringify(sortRules));
  }
  return `/direct-event-parameters?${p.toString()}`;
}

const IS_ACTIVE_OPTIONS = [
  { value: "true", label: "ДА" },
  { value: "false", label: "НЕТ" }
];

const DEP_VALUE_KIND_OPTIONS = [
  { value: "SCALAR", label: "SCALAR — одно значение" },
  { value: "ROW", label: "ROW — одна строка (структура)" },
  { value: "TABLE", label: "TABLE — множество строк" }
];

const DEP_RESULT_TYPE_OPTIONS = [
  { value: "STRING", label: "STRING" },
  { value: "NUMBER", label: "NUMBER" },
  { value: "BOOLEAN", label: "BOOLEAN" },
  { value: "JSON", label: "JSON" }
];

/** Фильтр колонки «Источник записи» — те же коды, что в API/БД. */
const DEP_RECORD_SOURCE_FILTER_OPTIONS = [
  { value: "", label: "Все" },
  { value: "MANUAL", label: "Ручной ввод" },
  { value: "DB_TABLE", label: "Таблица БД" },
  { value: "KAFKA_TOPIC", label: "Топик Kafka" }
];

const DEP_RECORD_SOURCE_FILTER_VALUE_SET = new Set(
  DEP_RECORD_SOURCE_FILTER_OPTIONS.map((o) => o.value).filter(Boolean)
);

/** Ручной ввод / таблица / Kafka — для формы карточки (без пункта «Все»). */
const DEP_RECORD_SOURCE_FORM_OPTIONS = DEP_RECORD_SOURCE_FILTER_OPTIONS.filter((o) => o.value);

const DEP_RECORD_SOURCE_FORM_VALUE_SET = new Set(DEP_RECORD_SOURCE_FORM_OPTIONS.map((o) => o.value));

const DEP_VALUE_KIND_SET = new Set(DEP_VALUE_KIND_OPTIONS.map((o) => o.value));
const DEP_RESULT_TYPE_SET = new Set(DEP_RESULT_TYPE_OPTIONS.map((o) => o.value));

/** Колонки списка DEP: текст по центру ячейки (как перечислимые поля). */
const DEP_LIST_CENTER_ALIGN_KEYS = new Set([
  "isActive",
  "recordSource",
  "isUniversal",
  "valueKind",
  "resultType"
]);

function depValueKindDisplay(raw) {
  const v = String(raw ?? "").trim().toUpperCase();
  if (!DEP_VALUE_KIND_SET.has(v)) {
    return raw == null || String(raw).trim() === "" ? "—" : String(raw);
  }
  const o = DEP_VALUE_KIND_OPTIONS.find((x) => x.value === v);
  return o ? o.label : v;
}

function depResultTypeDisplay(raw) {
  const v = String(raw ?? "").trim().toUpperCase();
  if (!DEP_RESULT_TYPE_SET.has(v)) {
    return raw == null || String(raw).trim() === "" ? "—" : String(raw);
  }
  const o = DEP_RESULT_TYPE_OPTIONS.find((x) => x.value === v);
  return o ? o.label : v;
}

const normalizeValueKind = (value) => {
  const v = String(value ?? "").trim().toUpperCase();
  return DEP_VALUE_KIND_SET.has(v) ? v : "SCALAR";
};

const normalizeResultType = (value) => {
  const v = String(value ?? "").trim().toUpperCase();
  return DEP_RESULT_TYPE_SET.has(v) ? v : "STRING";
};

const normalizeRecordSource = (value) => {
  const v = String(value ?? "").trim().toUpperCase();
  return DEP_RECORD_SOURCE_FORM_VALUE_SET.has(v) ? v : "MANUAL";
};

function pickApiField(obj, keys, fallback) {
  if (obj == null || typeof obj !== "object") {
    return fallback;
  }
  for (const k of keys) {
    if (Object.prototype.hasOwnProperty.call(obj, k) && obj[k] !== undefined) {
      const v = obj[k];
      return v == null ? fallback : v;
    }
  }
  return fallback;
}

function isActiveLabel(isActive) {
  return isActive === false ? "НЕТ" : "ДА";
}

function normalizeEventTypeOptions(rawItems) {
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

function parseEventTypeBindingsFromItem(item) {
  const raw = item?.eventTypeBindings ?? item?.event_type_bindings;
  if (Array.isArray(raw)) {
    const byKey = new Map();
    for (const el of raw) {
      if (el && typeof el === "object" && !Array.isArray(el)) {
        const eventTypeId = String(el.eventTypeId ?? el.event_type_id ?? "").trim();
        const eventTypeCode = String(el.eventTypeCode ?? el.event_type_code ?? "").trim();
        const isActive = el.isActive !== false && el.is_active !== false;
        const key = eventTypeId || (eventTypeCode ? `code:${eventTypeCode}` : "");
        if (!key) {
          continue;
        }
        byKey.set(key, {
          eventTypeId: eventTypeId || undefined,
          eventTypeCode,
          isActive
        });
      } else if (typeof el === "string" && String(el).trim()) {
        const code = String(el).trim();
        byKey.set(`code:${code}`, { eventTypeCode: code, isActive: true });
      }
    }
    return Array.from(byKey.values());
  }
  if (typeof raw === "string") {
    try {
      const p = JSON.parse(raw);
      return parseEventTypeBindingsFromItem({ eventTypeBindings: p });
    } catch {
      return [];
    }
  }
  const legacyCodes = item?.eventTypeCodes ?? item?.event_type_codes;
  if (Array.isArray(legacyCodes)) {
    return legacyCodes
      .map((x) => String(x ?? "").trim())
      .filter(Boolean)
      .map((code) => ({ eventTypeCode: code, isActive: true }));
  }
  return [];
}

function mapApiLinkItemsToBindings(items) {
  if (!Array.isArray(items)) {
    return [];
  }
  const out = [];
  for (const x of items) {
    if (!x || typeof x !== "object" || Array.isArray(x)) {
      continue;
    }
    const eventTypeId = String(x.eventTypeId ?? x.event_type_id ?? "").trim();
    const eventTypeCode = String(x.eventTypeCode ?? x.event_type_code ?? "").trim();
    const isActive = x.isActive !== false && x.is_active !== false;
    if (!eventTypeId && !eventTypeCode) {
      continue;
    }
    out.push({
      eventTypeId: eventTypeId || undefined,
      eventTypeCode,
      isActive
    });
  }
  return out;
}

function findBindingForOption(bindings, option) {
  if (!Array.isArray(bindings) || !option) {
    return null;
  }
  const id = String(option.id ?? "").trim();
  const code = String(option.code ?? "").trim();
  return (
    bindings.find(
      (x) =>
        (id && String(x.eventTypeId ?? "").trim() === id) ||
        (code && String(x.eventTypeCode ?? "").trim() === code)
    ) ?? null
  );
}

function recordSourceDisplay(code) {
  const c = String(code ?? "").trim().toUpperCase();
  if (c === "DB_TABLE") {
    return "Таблица БД";
  }
  if (c === "KAFKA_TOPIC") {
    return "Топик Kafka";
  }
  return "Ручной ввод";
}

const emptyDraft = () => ({
  id: "",
  attributeCode: "",
  description: "",
  jsonPath: "",
  eventTypeBindings: [],
  valueKind: "SCALAR",
  resultType: "STRING",
  isActive: true,
  isUniversal: false,
  recordSource: "MANUAL"
});

const NotificationDirectEventParametersPage = forwardRef(function NotificationDirectEventParametersPage(
  { apiBaseUrl, isDarkThemeEnabled = false, showSystemErrorToast = () => {}, showSystemSuccessToast = () => {} },
  ref
) {
  const tableWrapperRef = useRef(null);
  /** Вертикальный скролл тела списка (split: шапка вне скролла тела). */
  const tableScrollRef = useRef(null);
  /** Горизонтальный скролл всего блока head+body при узкой колонке. */
  const depListTableOuterXRef = useRef(null);
  const mainBlockRef = useRef(null);
  const bottomControlsRef = useRef(null);
  const columnResizeRef = useRef(null);
  const columnWidthsRef = useRef({});

  const [filters, setFilters] = useState(() => parseStoredDepFilters());
  const [debouncedFilters, setDebouncedFilters] = useState(filters);
  const [sortRules, setSortRules] = useState(() => parseStoredDepSortRules());
  const [columnWidths, setColumnWidths] = useState(() => {
    const stored = parseStoredJson(DEP_WIDTHS_STORAGE_KEY, null);
    const merged = { ...DEFAULT_WIDTHS };
    if (stored && typeof stored === "object" && !Array.isArray(stored)) {
      for (const k of COLUMN_KEYS_ORDER) {
        const w = Number(stored[k]);
        if (Number.isFinite(w) && w >= MIN_COLUMN_WIDTH) {
          merged[k] = Math.round(w);
        }
      }
    }
    return merged;
  });
  const [columnSettings, setColumnSettings] = useState(() =>
    normalizeColumnSettingsOrder(parseStoredJson(DEP_COLUMN_SETTINGS_KEY, null))
  );
  const [isColumnSettingsOpen, setIsColumnSettingsOpen] = useState(false);
  const [depInactiveRowHighlight, setDepInactiveRowHighlight] = useState(() =>
    parseStoredDepInactiveRowHighlight()
  );
  const [depInactiveRowHighlightDraft, setDepInactiveRowHighlightDraft] = useState(() =>
    parseStoredDepInactiveRowHighlight()
  );

  const [items, setItems] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [pageSize, setPageSize] = useState(() => parseStoredDepPageSize());
  const [currentPage, setCurrentPage] = useState(() => parseStoredDepCurrentPage());
  const [listLayoutTransitionsOn, setListLayoutTransitionsOn] = useState(false);

  const [cardOpen, setCardOpen] = useState(false);
  const [cardEditMode, setCardEditMode] = useState(false);
  const [draft, setDraft] = useState(emptyDraft);
  const [selectedListRowId, setSelectedListRowId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [linksRefreshBusy, setLinksRefreshBusy] = useState(false);
  const [eventTypeOptions, setEventTypeOptions] = useState([]);
  const [clearAllConfirmOpen, setClearAllConfirmOpen] = useState(false);
  const [clearTableBusy, setClearTableBusy] = useState(false);

  const eventTypeMetaByCode = useMemo(() => {
    const m = new Map();
    for (const o of eventTypeOptions) {
      if (o && String(o.code ?? "").trim()) {
        m.set(String(o.code).trim(), o);
      }
    }
    return m;
  }, [eventTypeOptions]);

  const sortedBindingsForView = useMemo(() => {
    const arr = Array.isArray(draft.eventTypeBindings)
      ? draft.eventTypeBindings.map((b) => ({ ...b }))
      : [];
    const label = (codeRaw) => {
      const code = String(codeRaw ?? "").trim();
      if (!code) {
        return "\uFFFF";
      }
      const meta = eventTypeMetaByCode.get(code);
      const n = String(meta?.name ?? "").trim();
      return n || code;
    };
    return arr.sort((a, b) =>
      label(a.eventTypeCode).localeCompare(label(b.eventTypeCode), undefined, {
        sensitivity: "base"
      })
    );
  }, [draft.eventTypeBindings, eventTypeMetaByCode]);

  useEffect(() => {
    columnWidthsRef.current = columnWidths;
  }, [columnWidths]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      setDebouncedFilters((prev) => (prev === filters ? prev : filters));
    }, 320);
    return () => window.clearTimeout(id);
  }, [filters]);

  useEffect(() => {
    safeLocalStorageSetItem(DEP_FILTERS_STORAGE_KEY, JSON.stringify(filters));
  }, [filters]);

  useEffect(() => {
    safeLocalStorageSetItem(DEP_WIDTHS_STORAGE_KEY, JSON.stringify(columnWidths));
  }, [columnWidths]);

  useEffect(() => {
    safeLocalStorageSetItem(DEP_COLUMN_SETTINGS_KEY, JSON.stringify(columnSettings));
  }, [columnSettings]);

  useEffect(() => {
    safeLocalStorageSetItem(
      DEP_INACTIVE_ROW_HIGHLIGHT_STORAGE_KEY,
      JSON.stringify(depInactiveRowHighlight)
    );
  }, [depInactiveRowHighlight]);

  useEffect(() => {
    safeLocalStorageSetItem(DEP_SORT_STORAGE_KEY, JSON.stringify(sortRules));
  }, [sortRules]);

  useEffect(() => {
    safeLocalStorageSetItem(DEP_PAGE_SIZE_STORAGE_KEY, String(pageSize));
  }, [pageSize]);

  useEffect(() => {
    safeLocalStorageSetItem(DEP_CURRENT_PAGE_STORAGE_KEY, String(currentPage));
  }, [currentPage]);

  useEffect(() => {
    setColumnSettings((prev) => normalizeColumnSettingsOrder(prev));
  }, []);

  const visibleDataColumns = useMemo(() => {
    const byKey = new Map(LIST_COLUMNS.map((c) => [c.key, c]));
    const out = [];
    for (const s of columnSettings) {
      if (s.visible === false) {
        continue;
      }
      const col = byKey.get(s.key);
      if (col) {
        out.push(col);
      }
    }
    return out;
  }, [columnSettings]);

  const settingsColumnsForPanel = useMemo(
    () =>
      columnSettings.map((s) => {
        const col = LIST_COLUMNS.find((c) => c.key === s.key);
        return { key: s.key, title: col?.title ?? s.key };
      }),
    [columnSettings]
  );

  const offset = (currentPage - 1) * pageSize;

  useEffect(() => {
    if (totalCount <= 0) {
      return;
    }
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    setCurrentPage((prev) => (prev > totalPages ? totalPages : prev));
  }, [totalCount, pageSize]);

  const getSortDirectionForField = useCallback(
    (columnSortField) => {
      const match = sortRules.find((rule) => rule.field === columnSortField);
      return match ? match.direction : null;
    },
    [sortRules]
  );

  const getSortOrderForField = useCallback(
    (columnSortField) => {
      const sortIndex = sortRules.findIndex((rule) => rule.field === columnSortField);
      return sortIndex >= 0 ? sortIndex + 1 : null;
    },
    [sortRules]
  );

  const handleSortClick = useCallback((columnSortField) => {
    setCurrentPage(1);
    setSortRules((prev) => {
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

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const path = buildListPath(debouncedFilters, pageSize, offset, sortRules);
      const data = await ncGet(apiBaseUrl, path);
      setItems(Array.isArray(data.items) ? data.items : []);
      setTotalCount(Number(data.totalCount) || 0);
    } catch (e) {
      showSystemErrorToast(String(e.message || e));
      setItems([]);
      setTotalCount(0);
    } finally {
      setLoading(false);
    }
  }, [apiBaseUrl, debouncedFilters, offset, pageSize, showSystemErrorToast, sortRules]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadEventTypeOptions = useCallback(async () => {
    try {
      const data = await ncGet(apiBaseUrl, "/options/event-types");
      setEventTypeOptions(normalizeEventTypeOptions(data.items));
    } catch (e) {
      showSystemErrorToast(String(e.message || e));
      setEventTypeOptions([]);
    }
  }, [apiBaseUrl, showSystemErrorToast]);

  useEffect(() => {
    void loadEventTypeOptions();
  }, [loadEventTypeOptions]);

  useEffect(() => {
    let alive = true;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (alive) {
          setListLayoutTransitionsOn(true);
        }
      });
    });
    return () => {
      alive = false;
    };
  }, []);

  const handleOpenColumnSettings = useCallback(() => {
    setDepInactiveRowHighlightDraft({ ...depInactiveRowHighlight });
    setIsColumnSettingsOpen(true);
  }, [depInactiveRowHighlight]);

  const handleApplyColumnSettings = useCallback(
    (draftSettings) => {
      setColumnSettings(draftSettings.map((item) => ({ ...item })));
      setDepInactiveRowHighlight(normalizeDepInactiveRowHighlight(depInactiveRowHighlightDraft));
      setIsColumnSettingsOpen(false);
    },
    [depInactiveRowHighlightDraft]
  );

  const tableWidthPx = useMemo(() => {
    return visibleDataColumns.reduce(
      (sum, col) => sum + (columnWidths[col.key] ?? DEFAULT_WIDTHS[col.key] ?? MIN_COLUMN_WIDTH),
      0
    );
  }, [columnWidths, visibleDataColumns]);

  const depTableInlineStyle = useMemo(
    () => ({
      width: `${tableWidthPx}px`,
      minWidth: `${tableWidthPx}px`,
      maxWidth: `${tableWidthPx}px`
    }),
    [tableWidthPx]
  );

  /** Как min-width у Kafka split: не max-content в CSS — иначе лишний горизонтальный скролл при «Выравнивании». */
  const depListSplitInnerStyle = useMemo(
    () => ({
      width: "100%",
      boxSizing: "border-box",
      minWidth: `max(100%, ${tableWidthPx + LIST_TABLE_COLUMN_ALIGN_OUTER_INSET_PX}px)`
    }),
    [tableWidthPx]
  );

  const handleFilterChange = (key, value) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
    setCurrentPage(1);
  };

  const clearFilters = useCallback(() => {
    setFilters({ ...INITIAL_FILTERS });
    setCurrentPage(1);
  }, []);

  const handleResizeStart = useCallback((field, event) => {
    event.preventDefault();
    event.stopPropagation();
    const startWidth =
      Number(columnWidthsRef.current[field] ?? DEFAULT_WIDTHS[field]) || DEFAULT_WIDTHS[field];
    columnResizeRef.current = { field, startX: event.clientX, startWidth };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    const handleMouseMove = (moveEvent) => {
      if (!columnResizeRef.current) {
        return;
      }
      const delta = moveEvent.clientX - columnResizeRef.current.startX;
      const nextWidth = Math.max(MIN_COLUMN_WIDTH, columnResizeRef.current.startWidth + delta);
      const f = columnResizeRef.current.field;
      setColumnWidths((prev) => ({ ...prev, [f]: nextWidth }));
    };
    const handleMouseUp = () => {
      columnResizeRef.current = null;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  }, []);

  const visibleDataColumnsRef = useRef(visibleDataColumns);
  useEffect(() => {
    visibleDataColumnsRef.current = visibleDataColumns;
  }, [visibleDataColumns]);

  const fitColumnsToTableScrollArea = useCallback(() => {
    const wrapper = tableWrapperRef.current;
    if (!wrapper) {
      return;
    }
    const cols = visibleDataColumnsRef.current;
    const renderedColumns = cols.map((column) => ({
      key: column.key,
      width: Number(columnWidthsRef.current[column.key]) || DEFAULT_WIDTHS[column.key]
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
    setColumnWidths((prev) => {
      const next = { ...prev };
      for (const column of scaled) {
        next[column.key] = column.width;
      }
      return next;
    });
    const outerX = depListTableOuterXRef.current;
    if (outerX) {
      outerX.scrollLeft = 0;
    }
    const scrollInner = tableScrollRef.current;
    if (scrollInner) {
      scrollInner.scrollLeft = 0;
    }
    wrapper.scrollLeft = 0;
  }, []);

  const handleAlignColumns = useCallback(() => {
    fitColumnsToTableScrollArea();
  }, [fitColumnsToTableScrollArea]);

  const applyDraftFromItem = useCallback((item) => {
    const valueKindRaw = pickApiField(item, ["valueKind", "value_kind", "valuekind"], "");
    const resultTypeRaw = pickApiField(item, ["resultType", "result_type", "resulttype"], "");
    const jsonPathRaw = pickApiField(item, ["jsonPath", "json_path", "jsonpath"], "");
    const isActiveRaw = item.isActive ?? item.is_active ?? item.isactive;
    const iuRaw = item.isUniversal ?? item.is_universal;
    const isUniversalVal =
      iuRaw === true || String(iuRaw ?? "").trim().toLowerCase() === "true";
    const rsRaw = pickApiField(item, ["recordSource", "record_source", "recordsource"], "MANUAL");
    setDraft({
      id: String(item.id || ""),
      attributeCode: String(pickApiField(item, ["attributeCode", "attribute_code", "attributecode"], "")),
      description: String(item.description ?? ""),
      jsonPath: String(jsonPathRaw ?? ""),
      eventTypeBindings: parseEventTypeBindingsFromItem(item),
      valueKind: normalizeValueKind(valueKindRaw),
      resultType: normalizeResultType(resultTypeRaw),
      isActive: Boolean(isActiveRaw !== false),
      isUniversal: isUniversalVal,
      recordSource: normalizeRecordSource(rsRaw)
    });
  }, []);

  const toggleDraftEventTypeLink = useCallback((option, checked) => {
    const id = String(option?.id ?? "").trim();
    const code = String(option?.code ?? "").trim();
    if (!id || !code) {
      return;
    }
    setDraft((d) => {
      const cur = Array.isArray(d.eventTypeBindings) ? d.eventTypeBindings.map((x) => ({ ...x })) : [];
      const i = cur.findIndex(
        (x) =>
          (id && String(x.eventTypeId ?? "").trim() === id) ||
          (code && String(x.eventTypeCode ?? "").trim() === code)
      );
      if (checked) {
        if (i < 0) {
          cur.push({ eventTypeId: id, eventTypeCode: code, isActive: true });
        } else {
          cur[i] = {
            ...cur[i],
            eventTypeId: id,
            eventTypeCode: code,
            isActive: cur[i].isActive !== false
          };
        }
      } else if (i >= 0) {
        cur.splice(i, 1);
      }
      return { ...d, eventTypeBindings: cur };
    });
  }, []);

  const setDraftEventTypeLinkActive = useCallback((option, isActive) => {
    const id = String(option?.id ?? "").trim();
    const code = String(option?.code ?? "").trim();
    if (!id && !code) {
      return;
    }
    setDraft((d) => {
      const cur = Array.isArray(d.eventTypeBindings) ? d.eventTypeBindings.map((x) => ({ ...x })) : [];
      const i = cur.findIndex(
        (x) =>
          (id && String(x.eventTypeId ?? "").trim() === id) ||
          (code && String(x.eventTypeCode ?? "").trim() === code)
      );
      if (i >= 0) {
        cur[i] = { ...cur[i], isActive };
      }
      return { ...d, eventTypeBindings: cur };
    });
  }, []);

  const fetchAndOpenCard = useCallback(
    async (row) => {
      if (!row?.id) {
        return;
      }
      try {
        const data = await ncGet(apiBaseUrl, `/direct-event-parameters/${row.id}`);
        const item = data.item || {};
        applyDraftFromItem(item);
        setSelectedListRowId(String(row.id));
        setCardEditMode(false);
        setCardOpen(true);
      } catch (e) {
        showSystemErrorToast(String(e.message || e));
      }
    },
    [apiBaseUrl, applyDraftFromItem, showSystemErrorToast]
  );

  const fetchAndOpenCardById = useCallback(
    async (id) => {
      const s = String(id ?? "").trim();
      if (!s) {
        return;
      }
      await fetchAndOpenCard({ id: s });
    },
    [fetchAndOpenCard]
  );

  const onUrlCleared = useCallback(() => {
    setCardOpen(false);
    setCardEditMode(false);
    setSelectedListRowId(null);
  }, []);

  const onOpenNew = useCallback(() => {
    setSelectedListRowId(null);
    setDraft(emptyDraft());
    setCardEditMode(true);
    setCardOpen(true);
  }, []);

  const { navigateToList, navigateToNew, navigateToId, replaceWithId } = useNbListCardUrl({
    listPath: NB_CONSTRUCTOR_LIST_PATHS.directEventParameters,
    fetchAndOpenCardById,
    onOpenNew,
    onUrlCleared
  });

  const openNewCard = useCallback(() => {
    navigateToNew();
  }, [navigateToNew]);

  const closeCard = navigateToList;

  const syncFromSource = useCallback(async () => {
    try {
      const data = await ncSend(apiBaseUrl, "/direct-event-parameters/sync-from-source", "POST", {});
      const c = Number(data.createdParameters) || 0;
      const up = Number(data.updatedParameters) || 0;
      const del = Number(data.deletedParameters) || 0;
      const skipped = Number(data.skippedDeletesDueToReferences) || 0;
      const u = Number(data.upsertedLinks) || 0;
      const d = Number(data.deactivatedLinks) || 0;
      showSystemSuccessToast(
        `Синхронизация: новых ${c}, обновлено ${up}, удалено ${del}${
          skipped > 0 ? `, не удалено (есть ссылки) ${skipped}` : ""
        }, связей ${u}, деактивировано связей ${d}`
      );
      await load();
    } catch (e) {
      showSystemErrorToast(String(e.message || e));
      throw e;
    }
  }, [apiBaseUrl, load, showSystemErrorToast, showSystemSuccessToast]);

  const refreshDepEventTypeLinksFromSource = useCallback(async () => {
    const id = draft.id ? String(draft.id).trim() : "";
    if (!id || draft.isUniversal) {
      return;
    }
    setLinksRefreshBusy(true);
    try {
      const data = await ncSend(
        apiBaseUrl,
        `/direct-event-parameters/${encodeURIComponent(id)}/refresh-event-type-links-from-source`,
        "POST",
        {}
      );
      const items = mapApiLinkItemsToBindings(data.items);
      setDraft((d) => ({
        ...d,
        eventTypeBindings: items,
        ...(typeof data.isActive === "boolean" ? { isActive: data.isActive } : {})
      }));
      const n = Number(data.replacedCount);
      showSystemSuccessToast(
        Number.isFinite(n) ? `Связи обновлены из источника (${n})` : "Связи обновлены из источника"
      );
      void load();
    } catch (e) {
      showSystemErrorToast(String(e.message || e));
    } finally {
      setLinksRefreshBusy(false);
    }
  }, [apiBaseUrl, draft.id, draft.isUniversal, load, showSystemErrorToast, showSystemSuccessToast]);

  const openClearAllConfirm = useCallback(() => {
    setClearAllConfirmOpen(true);
  }, []);

  const closeClearAllConfirm = useCallback(() => {
    if (!clearTableBusy) {
      setClearAllConfirmOpen(false);
    }
  }, [clearTableBusy]);

  const confirmClearAllTable = useCallback(async () => {
    setClearTableBusy(true);
    try {
      const data = await ncSend(apiBaseUrl, "/direct-event-parameters/clear", "POST", {});
      const nDep = Number(data.deletedParameters) || 0;
      const kept = Number(data.keptDueToReferences) || 0;
      const keptErr = Number(data.keptDueToDeleteError) || 0;
      const parts = [`удалено параметров ${nDep}`];
      if (kept > 0) {
        parts.push(`осталось из‑за ссылок: ${kept}`);
      }
      if (keptErr > 0) {
        parts.push(`не удалось стереть: ${keptErr}`);
      }
      showSystemSuccessToast(`Очищено: ${parts.join(", ")}`);
      setClearAllConfirmOpen(false);
      closeCard();
      setSelectedListRowId(null);
      setDraft(emptyDraft());
      await load();
    } catch (e) {
      showSystemErrorToast(String(e.message || e));
    } finally {
      setClearTableBusy(false);
    }
  }, [apiBaseUrl, closeCard, load, showSystemErrorToast, showSystemSuccessToast]);

  const clearDirectEventParametersTable = useCallback(() => {
    openClearAllConfirm();
  }, [openClearAllConfirm]);

  useImperativeHandle(
    ref,
    () => ({
      openNewCard,
      clearFilters,
      alignColumns: handleAlignColumns,
      openColumnSettings: handleOpenColumnSettings,
      syncFromSource,
      clearDirectEventParametersTable
    }),
    [
      openNewCard,
      clearFilters,
      handleAlignColumns,
      handleOpenColumnSettings,
      syncFromSource,
      clearDirectEventParametersTable
    ]
  );

  const startEdit = useCallback(() => {
    setCardEditMode(true);
  }, []);

  const cancelEdit = useCallback(() => {
    if (!draft.id) {
      closeCard();
      return;
    }
    void fetchAndOpenCard({ id: draft.id });
  }, [closeCard, draft.id, fetchAndOpenCard]);

  const onSave = async () => {
    setSaving(true);
    try {
      const jp = draft.jsonPath.trim();
      if (!jp) {
        showSystemErrorToast("Укажите путь в JSON (jsonPath)");
        return;
      }
      const payload = {
        attributeCode: draft.attributeCode.trim(),
        description: draft.description.trim() || null,
        jsonPath: jp,
        valueKind: normalizeValueKind(draft.valueKind),
        resultType: normalizeResultType(draft.resultType),
        isActive: draft.isActive,
        isUniversal: Boolean(draft.isUniversal),
        recordSource: normalizeRecordSource(draft.recordSource),
        eventTypeBindings: draft.isUniversal
          ? []
          : (Array.isArray(draft.eventTypeBindings) ? draft.eventTypeBindings : []).map((b) => ({
              eventTypeId: String(b?.eventTypeId ?? "").trim(),
              eventTypeCode: String(b?.eventTypeCode ?? "").trim(),
              isActive: b?.isActive !== false
            })).filter((b) => b.eventTypeId || b.eventTypeCode)
      };
      if (draft.id) {
        await ncSend(apiBaseUrl, `/direct-event-parameters/${draft.id}`, "PUT", payload);
        showSystemSuccessToast("Сохранено");
        setCardEditMode(false);
      } else {
        const out = await ncSend(apiBaseUrl, "/direct-event-parameters", "POST", payload);
        const newId = out.id ? String(out.id) : "";
        if (newId) {
          replaceWithId(newId);
        }
        showSystemSuccessToast("Создано");
      }
      void load();
    } catch (e) {
      showSystemErrorToast(String(e.message || e));
    } finally {
      setSaving(false);
    }
  };

  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

  const openDeleteConfirm = useCallback(() => {
    if (!draft.id) {
      return;
    }
    setDeleteConfirmOpen(true);
  }, [draft.id]);

  const closeDeleteConfirm = useCallback(() => {
    setDeleteConfirmOpen(false);
  }, []);

  const confirmDelete = useCallback(async () => {
    const id = draft.id ? String(draft.id).trim() : "";
    setDeleteConfirmOpen(false);
    if (!id) {
      return;
    }
    setSaving(true);
    try {
      await ncSend(apiBaseUrl, `/direct-event-parameters/${id}`, "DELETE");
      showSystemSuccessToast("Удалено");
      closeCard();
      setSelectedListRowId(null);
      void load();
    } catch (e) {
      showSystemErrorToast(String(e.message || e));
    } finally {
      setSaving(false);
    }
  }, [apiBaseUrl, closeCard, draft.id, load, showSystemErrorToast, showSystemSuccessToast]);

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const themeClass = isDarkThemeEnabled ? " dark" : "";
  const dataColSpan = visibleDataColumns.length;

  const setPageGuarded = useCallback(
    (updater) => {
      if (loading) {
        return;
      }
      setCurrentPage((prev) => (typeof updater === "function" ? updater(prev) : updater));
    },
    [loading, setCurrentPage]
  );

  const setPageSizeGuarded = useCallback(
    (updater) => {
      if (loading) {
        return;
      }
      setPageSize((prev) => (typeof updater === "function" ? updater(prev) : updater));
    },
    [loading, setPageSize]
  );

  const cellYesNo = (v) => (v === false ? "нет" : "да");

  return (
    <>
      <div
        ref={mainBlockRef}
        className={`list-content-layout report-settings-layout notification-aqg-page notification-dep-list-root${cardOpen ? " split-view" : ""}${themeClass}`}
      >
        <div
          className={`list-content-main notification-aqg-list-column${listLayoutTransitionsOn ? " notification-list-layout-transitions-on" : ""}`}
        >
          <div className="table-wrapper notification-list-table-host" ref={tableWrapperRef} tabIndex={0}>
            <Box
              display="block"
              gap={0}
              p={0}
              color="inherit"
              className="notification-aqg-table-ds-box notification-list-table-card"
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
                <div className="nb-dep-list-table-outer-x" ref={depListTableOuterXRef}>
                  <div className="nb-dep-list-table-inner" style={depListSplitInnerStyle}>
                    <div className="notification-list-table-scroll nb-dep-list-table-head-wrap nb-dep-list-table-head-scroll">
                      <table
                        className="employee-grid"
                        data-dep-parameters-table="head"
                        style={depTableInlineStyle}
                      >
                        <DepParametersListColgroup
                          columns={visibleDataColumns}
                          columnWidths={columnWidths}
                        />
                        <thead>
                    <tr>
                      {visibleDataColumns.map((column) => {
                        const sortField = column.sortField;
                        const columnSortDirection = sortField ? getSortDirectionForField(sortField) : null;
                        const columnSortOrder = sortField ? getSortOrderForField(sortField) : null;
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
                                    onClick={() => handleSortClick(sortField)}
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
                                onMouseDown={(event) => handleResizeStart(column.key, event)}
                                role="presentation"
                              />
                            </div>
                          </th>
                        );
                      })}
                    </tr>
                    <tr className="filter-row">
                      {visibleDataColumns.map((column) => (
                        <th key={`dep-f-${column.key}`} className={CLAIMS_ISSUES_TABLE_HEAD_TH_CLASSNAME}>
                          {column.key === "isActive" || column.key === "isUniversal" ? (
                            <div className="nb-claims-filter">
                              <div className="nb-claims-filter-select" data-ui-filter-select="true">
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
                                  <NbSimpleSelect
                                    label=""
                                    size="s"
                                    className="nb-simple-select--in-filter"
                                    value={filters[column.key] ?? ""}
                                    onChange={(v) => handleFilterChange(column.key, v)}
                                    options={NB_IS_ACTIVE_TRISTATE_OPTIONS}
                                    aria-label={
                                      column.key === "isUniversal"
                                        ? "Фильтр: универсальный показатель"
                                        : "Фильтр: активен"
                                    }
                                  />
                                </div>
                              </div>
                            </div>
                          ) : column.key === "recordSource" ? (
                            <div className="nb-claims-filter">
                              <div className="nb-claims-filter-select" data-ui-filter-select="true">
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
                                  <NbSimpleSelect
                                    label=""
                                    size="s"
                                    className="nb-simple-select--in-filter"
                                    value={filters.recordSource ?? ""}
                                    onChange={(v) => handleFilterChange("recordSource", v)}
                                    options={DEP_RECORD_SOURCE_FILTER_OPTIONS}
                                    aria-label="Фильтр: источник записи"
                                    menuWidth={280}
                                  />
                                </div>
                              </div>
                            </div>
                          ) : column.key === "valueKind" ? (
                            <div className="nb-claims-filter">
                              <div className="nb-claims-filter-select" data-ui-filter-select="true">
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
                                    className="nb-dep-filter-checkbox-multi"
                                    options={DEP_VALUE_KIND_OPTIONS}
                                    value={Array.isArray(filters.valueKind) ? filters.valueKind : []}
                                    onChange={(next) => handleFilterChange("valueKind", next)}
                                    placeholder="Все"
                                    searchable={false}
                                    ariaLabel="Фильтр: вид значения"
                                    menuMinWidthPx={320}
                                  />
                                </div>
                              </div>
                            </div>
                          ) : column.key === "resultType" ? (
                            <div className="nb-claims-filter">
                              <div className="nb-claims-filter-select" data-ui-filter-select="true">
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
                                    className="nb-dep-filter-checkbox-multi"
                                    options={DEP_RESULT_TYPE_OPTIONS}
                                    value={Array.isArray(filters.resultType) ? filters.resultType : []}
                                    onChange={(next) => handleFilterChange("resultType", next)}
                                    placeholder="Все"
                                    searchable={false}
                                    ariaLabel="Фильтр: тип результата"
                                    menuMinWidthPx={220}
                                  />
                                </div>
                              </div>
                            </div>
                          ) : (
                            <div className="nb-claims-filter">
                              <FilterInput
                                value={filters[column.key] ?? ""}
                                onChange={(e) => handleFilterChange(column.key, e.target.value)}
                                placeholder="Фильтр"
                                aria-label={`Фильтр: ${column.title}`}
                                reset
                                onReset={() => handleFilterChange(column.key, "")}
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
                      className="notification-list-table-scroll nb-dep-list-table-body-scroll"
                      ref={tableScrollRef}
                    >
                      <table
                        className="employee-grid"
                        data-dep-parameters-table="body"
                        style={depTableInlineStyle}
                      >
                        <DepParametersListColgroup
                          columns={visibleDataColumns}
                          columnWidths={columnWidths}
                        />
                        <tbody>
                    {loading && (
                      <tr>
                        <FormListLoadingCell colSpan={dataColSpan} label="Загрузка..." />
                      </tr>
                    )}
                    {!loading && visibleDataColumns.length === 0 && (
                      <tr>
                        <td colSpan={dataColSpan}>Все столбцы скрыты — откройте «Настройка».</td>
                      </tr>
                    )}
                    {!loading && visibleDataColumns.length > 0 && items.length === 0 && (
                      <tr>
                        <td colSpan={dataColSpan}>Нет записей</td>
                      </tr>
                    )}
                    {!loading &&
                      visibleDataColumns.length > 0 &&
                      items.map((row) => {
                        const rid = String(row.id ?? "");
                        const isSelected = rid !== "" && rid === selectedListRowId;
                        const inactiveHighlight =
                          depInactiveRowHighlight.enabled &&
                          !isSelected &&
                          isDepListRowInactive(row)
                            ? depInactiveRowHighlight.color
                            : undefined;
                        return (
                          <tr
                            key={rid || row.attributeCode}
                            className={isSelected ? "selected-row" : ""}
                            style={inactiveHighlight ? { backgroundColor: inactiveHighlight } : undefined}
                            tabIndex={0}
                            role="button"
                            onClick={() => navigateToId(rid)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                navigateToId(rid);
                              }
                            }}
                          >
                            {visibleDataColumns.map((column) => {
                              let display = "—";
                              if (column.key === "attributeCode") {
                                display = row.attributeCode ?? "—";
                              } else if (column.key === "description") {
                                display = row.description ?? "—";
                              } else if (column.key === "jsonPath") {
                                display = row.jsonPath ?? "—";
                              } else if (column.key === "recordSource") {
                                display = recordSourceDisplay(
                                  pickApiField(row, ["recordSource", "record_source", "recordsource"], "")
                                );
                              } else if (column.key === "valueKind") {
                                display = depValueKindDisplay(
                                  pickApiField(row, ["valueKind", "value_kind", "valuekind"], "")
                                );
                              } else if (column.key === "resultType") {
                                display = depResultTypeDisplay(
                                  pickApiField(row, ["resultType", "result_type", "resulttype"], "")
                                );
                              } else if (column.key === "isUniversal") {
                                const u = row.isUniversal ?? row.is_universal;
                                display = cellYesNo(u === true || String(u).toLowerCase() === "true");
                              } else if (column.key === "isActive") {
                                display = cellYesNo(row.isActive);
                              }
                              return (
                                <td
                                  key={column.key}
                                  className={
                                    DEP_LIST_CENTER_ALIGN_KEYS.has(column.key)
                                      ? "notification-dep-list-td-center"
                                      : undefined
                                  }
                                >
                                  <GridTruncatedCell displayText={display} />
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </div>
              <div
                ref={bottomControlsRef}
                className="notification-list-table-card-footer notification-aqg-bottom"
              >
                <div className="grid-controls notification-list-pagination-row">
                  <div
                    className="notification-list-ds-pagination-wrap"
                    style={{
                      opacity: loading ? 0.65 : 1,
                      pointerEvents: loading ? "none" : undefined
                    }}
                  >
                    <Pagination
                      currentPage={currentPage}
                      setCurrentPage={setPageGuarded}
                      maxPageCount={totalPages}
                      elementsPerPage={pageSize}
                      setElementsPerPage={setPageSizeGuarded}
                      withSelect
                      pageSizes={[20, 30, 50, 100]}
                      itemsLabel="записей"
                    />
                  </div>
                </div>
              </div>
            </Box>
          </div>
        </div>

        <aside
          className={`employee-card-panel report-card-panel notification-aqg-card${cardOpen ? " open" : ""}`}
          aria-hidden={!cardOpen}
        >
          <div className="employee-card-panel-header">
            <h2>{!draft.id ? "Новый параметр событий" : "Параметр событий"}</h2>
            <div className="employee-card-full-name employee-card-full-name-header notification-aqg-card-header-code">
              {draft.id ? String(draft.attributeCode ?? "").trim() || "—" : "\u00a0"}
            </div>
            <NbFilterLikeResetIconButton
              onClick={closeCard}
              aria-label="Закрыть карточку"
              data-tooltip="Закрыть"
            />
          </div>
          <div className="employee-card-panel-body notification-aqg-card-body notification-dep-card-panel-body">
            <NbCardFieldGridWidthProvider
              storageKey={NB_CARD_FIELD_GRID_STORAGE_KEYS.directEventParameters}
              columns={3}
            >
              <div className="notification-dep-card-stack">
                {!cardEditMode && draft.id ? (
                  <>
                    <section className="employee-card-section notification-aqg-top-section notification-dep-card-fields notification-dep-card-fields--readonly">
                      <div className="employee-card-section-header">
                        <div className="employee-card-section-actions">
                          <Button
                            type="button"
                            variant="secondary"
                            color="brand"
                            size="s"
                            onClick={startEdit}
                            startIcon={<IconPencil aria-hidden />}
                          >
                            Изменить
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            color="error"
                            size="s"
                            onClick={openDeleteConfirm}
                            startIcon={<IconTrash aria-hidden />}
                          >
                            Удалить
                          </Button>
                        </div>
                      </div>
                      <div className="employee-card-params">
                        <div className="employee-card-params-row">
                          <div className="employee-card-param">
                            <Input
                              label="Код параметра"
                              value={draft.attributeCode || ""}
                              readOnly
                              size="m"
                              autoComplete="off"
                            />
                          </div>
                          <div className="employee-card-param employee-card-param-span-two">
                            <Input
                              label="Описание"
                              value={draft.description || ""}
                              readOnly
                              size="m"
                              autoComplete="off"
                            />
                          </div>
                        </div>
                        <div className="employee-card-params-row">
                          <div className="employee-card-param employee-card-param-span-two">
                            <Input
                              label="Путь в JSON"
                              value={draft.jsonPath || ""}
                              readOnly
                              size="m"
                              autoComplete="off"
                            />
                          </div>
                          <div className="employee-card-param">
                            <NbSimpleSelect
                              label="Источник записи"
                              className="nb-simple-select--form-field"
                              value={normalizeRecordSource(draft.recordSource)}
                              disabled
                              onChange={() => {}}
                              options={DEP_RECORD_SOURCE_FORM_OPTIONS}
                              aria-label="Источник записи"
                            />
                          </div>
                        </div>
                        <div className="employee-card-params-row">
                          <div className="employee-card-param">
                            <NbSimpleSelect
                              label="Вид значения"
                              className="nb-simple-select--form-field"
                              value={normalizeValueKind(draft.valueKind)}
                              disabled
                              onChange={() => {}}
                              options={DEP_VALUE_KIND_OPTIONS}
                              aria-label="Вид значения"
                            />
                          </div>
                          <div className="employee-card-param">
                            <NbSimpleSelect
                              label="Тип результата"
                              className="nb-simple-select--form-field"
                              value={normalizeResultType(draft.resultType)}
                              disabled
                              onChange={() => {}}
                              options={DEP_RESULT_TYPE_OPTIONS}
                              aria-label="Тип результата"
                            />
                          </div>
                          <div className="employee-card-param">
                            <NbSimpleSelect
                              label="Активен"
                              className="nb-simple-select--form-field"
                              value={draft.isActive ? "true" : "false"}
                              disabled
                              onChange={() => {}}
                              options={IS_ACTIVE_OPTIONS}
                              aria-label="Активен"
                            />
                          </div>
                        </div>
                        <div className="employee-card-params-row">
                          <div className="employee-card-param" style={{ gridColumn: "1 / -1" }}>
                            <NbSimpleSelect
                              label="Универсальный показатель"
                              className="nb-simple-select--form-field"
                              value={draft.isUniversal ? "true" : "false"}
                              disabled
                              onChange={() => {}}
                              options={IS_ACTIVE_OPTIONS}
                              aria-label="Универсальный показатель"
                            />
                          </div>
                        </div>
                      </div>
                    </section>
                    {!draft.isUniversal ? (
                      <section className="notification-dep-event-types-section" aria-label="Связи с типами событий">
                        <Typography
                          variant="Body2-Medium"
                          color="inherit"
                          component="h4"
                          className="notification-dep-event-types-heading"
                        >
                          Связи с типами событий
                        </Typography>
                        <div className="notification-dep-event-types-scroll">
                          <table className="notification-dep-event-types-table">
                            <thead>
                              <tr>
                                <th scope="col">
                                  <Typography variant="Body2-Medium" color="inherit" component="span">
                                    Тип события
                                  </Typography>
                                </th>
                                <th scope="col" className="notification-dep-event-types-col-active">
                                  <Typography variant="Body2-Medium" color="inherit" component="span">
                                    Активен
                                  </Typography>
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {sortedBindingsForView.length === 0 ? (
                                <tr>
                                  <td colSpan={2}>
                                    <Typography variant="Body2-Regular" color="inherit">
                                      Нет сохранённых связей с типами событий.
                                    </Typography>
                                  </td>
                                </tr>
                              ) : (
                                sortedBindingsForView.map((b) => {
                                  const code = String(b.eventTypeCode ?? "").trim();
                                  const meta = code ? eventTypeMetaByCode.get(code) : null;
                                  const title = String(meta?.name ?? "").trim() || code || "—";
                                  const tip =
                                    code && title !== code ? `${title} (${code})` : code || undefined;
                                  return (
                                    <tr key={b.eventTypeId || code || title}>
                                      <td>
                                        <span className="notification-dep-et-name" data-tooltip={tip}>
                                          <Typography variant="Body2-Regular" color="inherit" component="span">
                                            {title}
                                          </Typography>
                                        </span>
                                      </td>
                                      <td className="notification-dep-event-types-col-active">
                                        <Typography variant="Body2-Regular" color="inherit" component="span">
                                          {isActiveLabel(b.isActive !== false)}
                                        </Typography>
                                      </td>
                                    </tr>
                                  );
                                })
                              )}
                            </tbody>
                          </table>
                        </div>
                      </section>
                    ) : null}
                  </>
                ) : (
                  <div className="employee-card-main-tab-content-edit-mode notification-aqg-card-edit-wrap notification-dep-card-edit-root">
                    <section className="employee-card-section notification-aqg-top-section notification-dep-card-fields">
                      <div className="employee-card-section-header">
                        <div className="employee-card-section-actions">
                          <Button
                            type="button"
                            variant="primary"
                            color="brand"
                            size="s"
                            onClick={() => void onSave()}
                            disabled={saving}
                            startIcon={<IconCheck aria-hidden />}
                          >
                            Сохранить
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            color="grey"
                            size="s"
                            onClick={cancelEdit}
                            disabled={saving}
                            startIcon={<IconClose aria-hidden />}
                          >
                            Отменить
                          </Button>
                        </div>
                      </div>
                      <div className="employee-card-params">
                        <div className="employee-card-params-row">
                          <div className="employee-card-param">
                            <Input
                              label="Код параметра"
                              value={draft.attributeCode}
                              disabled={Boolean(draft.id)}
                              onChange={(e) => setDraft((d) => ({ ...d, attributeCode: e.target.value }))}
                              size="m"
                              autoComplete="off"
                            />
                          </div>
                          <div className="employee-card-param employee-card-param-span-two">
                            <Input
                              label="Описание"
                              value={draft.description}
                              onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
                              size="m"
                              autoComplete="off"
                            />
                          </div>
                        </div>
                        <div className="employee-card-params-row">
                          <div className="employee-card-param employee-card-param-span-two">
                            <Input
                              label="Путь в JSON"
                              value={draft.jsonPath}
                              onChange={(e) => setDraft((d) => ({ ...d, jsonPath: e.target.value }))}
                              size="m"
                              autoComplete="off"
                              placeholder="например $.payload.orderId"
                            />
                          </div>
                          <div className="employee-card-param">
                            <NbSimpleSelect
                              label="Источник записи"
                              className="nb-simple-select--form-field"
                              value={normalizeRecordSource(draft.recordSource)}
                              onChange={(v) =>
                                setDraft((d) => ({ ...d, recordSource: normalizeRecordSource(v) }))
                              }
                              options={DEP_RECORD_SOURCE_FORM_OPTIONS}
                              aria-label="Источник записи"
                            />
                          </div>
                        </div>
                        <div className="employee-card-params-row">
                          <div className="employee-card-param">
                            <NbSimpleSelect
                              label="Вид значения"
                              className="nb-simple-select--form-field"
                              value={normalizeValueKind(draft.valueKind)}
                              onChange={(v) => setDraft((d) => ({ ...d, valueKind: v }))}
                              options={DEP_VALUE_KIND_OPTIONS}
                              aria-label="Вид значения"
                            />
                          </div>
                          <div className="employee-card-param">
                            <NbSimpleSelect
                              label="Тип результата"
                              className="nb-simple-select--form-field"
                              value={normalizeResultType(draft.resultType)}
                              onChange={(v) => setDraft((d) => ({ ...d, resultType: v }))}
                              options={DEP_RESULT_TYPE_OPTIONS}
                              aria-label="Тип результата"
                            />
                          </div>
                          <div className="employee-card-param">
                            <NbSimpleSelect
                              label="Активен"
                              className="nb-simple-select--form-field"
                              value={draft.isActive ? "true" : "false"}
                              onChange={(v) => setDraft((d) => ({ ...d, isActive: v === "true" }))}
                              options={IS_ACTIVE_OPTIONS}
                              aria-label="Активен"
                            />
                          </div>
                        </div>
                        <div
                          className="employee-card-params-row"
                          style={{ alignItems: "flex-end", flexWrap: "wrap", gap: "8px" }}
                        >
                          <div className="employee-card-param" style={{ flex: "1 1 220px", minWidth: 0 }}>
                            <NbSimpleSelect
                              label="Универсальный показатель"
                              className="nb-simple-select--form-field"
                              value={draft.isUniversal ? "true" : "false"}
                              onChange={(v) => {
                                const nextU = v === "true";
                                const wasU = Boolean(draft.isUniversal);
                                const code = String(draft.attributeCode ?? "").trim();
                                setDraft((d) => ({
                                  ...d,
                                  isUniversal: nextU,
                                  eventTypeBindings: nextU ? [] : wasU && !nextU ? [] : d.eventTypeBindings
                                }));
                                if (!nextU && wasU && code) {
                                  void (async () => {
                                    try {
                                      const data = await ncSend(
                                        apiBaseUrl,
                                        "/direct-event-parameters/preview-event-type-links",
                                        "POST",
                                        { attributeCode: code }
                                      );
                                      const items = mapApiLinkItemsToBindings(data.items);
                                      setDraft((d) => {
                                        if (String(d.attributeCode ?? "").trim() !== code || d.isUniversal) {
                                          return d;
                                        }
                                        return { ...d, eventTypeBindings: items };
                                      });
                                    } catch (e) {
                                      showSystemErrorToast(String(e.message || e));
                                    }
                                  })();
                                }
                              }}
                              options={IS_ACTIVE_OPTIONS}
                              aria-label="Универсальный показатель"
                            />
                          </div>
                          {!draft.isUniversal ? (
                            <div className="employee-card-param" style={{ flex: "0 0 auto" }}>
                              <Button
                                type="button"
                                variant="secondary"
                                color="grey"
                                size="s"
                                disabled={!draft.id || linksRefreshBusy || saving}
                                onClick={() => void refreshDepEventTypeLinksFromSource()}
                              >
                                Обновить
                              </Button>
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </section>
                    {!draft.isUniversal ? (
                      <section className="notification-dep-event-types-section" aria-label="Связи с типами событий">
                        <Typography
                          variant="Body2-Medium"
                          color="inherit"
                          component="h4"
                          className="notification-dep-event-types-heading"
                        >
                          Связи с типами событий
                        </Typography>
                        <div className="notification-dep-event-types-scroll">
                          <table className="notification-dep-event-types-table notification-dep-event-types-table--edit">
                            <thead>
                              <tr>
                                <th scope="col" className="notification-dep-event-types-col-check" aria-hidden />
                                <th scope="col">
                                  <Typography variant="Body2-Medium" color="inherit" component="span">
                                    Тип события
                                  </Typography>
                                </th>
                                <th scope="col" className="notification-dep-event-types-col-active">
                                  <Typography variant="Body2-Medium" color="inherit" component="span">
                                    Активен
                                  </Typography>
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {eventTypeOptions.length === 0 ? (
                                <tr>
                                  <td colSpan={3}>
                                    <Typography variant="Body2-Regular" color="inherit">
                                      Нет типов событий в справочнике.
                                    </Typography>
                                  </td>
                                </tr>
                              ) : (
                                eventTypeOptions.map((o) => {
                                  const b = findBindingForOption(draft.eventTypeBindings, o);
                                  const linked = Boolean(b);
                                  const displayName = String(o.name ?? "").trim() || o.code;
                                  return (
                                    <tr key={o.id || o.code}>
                                      <td className="notification-dep-event-types-col-check">
                                        <Checkbox
                                          checked={linked}
                                          disabled={saving || linksRefreshBusy}
                                          onChange={(e) => toggleDraftEventTypeLink(o, e.target.checked)}
                                          aria-label={`Связать параметр с типом «${displayName}»`}
                                        />
                                      </td>
                                      <td>
                                        <Typography variant="Body2-Regular" color="inherit" component="span">
                                          {displayName}
                                        </Typography>
                                      </td>
                                      <td className="notification-dep-event-types-col-active">
                                        <NbSimpleSelect
                                          label=""
                                          size="s"
                                          className="nb-simple-select--in-filter notification-dep-et-active-select"
                                          value={linked && b?.isActive !== false ? "true" : "false"}
                                          disabled={!linked || saving || linksRefreshBusy}
                                          onChange={(v) => setDraftEventTypeLinkActive(o, v === "true")}
                                          options={IS_ACTIVE_OPTIONS}
                                          aria-label={`Активна связь с типом «${displayName}»`}
                                          menuWidth={120}
                                        />
                                      </td>
                                    </tr>
                                  );
                                })
                              )}
                            </tbody>
                          </table>
                        </div>
                      </section>
                    ) : null}
                  </div>
                )}
              </div>
            </NbCardFieldGridWidthProvider>
          </div>
        </aside>
      </div>

      {deleteConfirmOpen ? (
        <div
          className={`modal-overlay${isDarkThemeEnabled ? " modal-theme-dark" : ""}`}
          role="presentation"
        >
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label="Удаление прямого параметра"
          >
            <p className="result-message">
              Удалить прямой параметр «{String(draft.attributeCode ?? "").trim() || "—"}»?
            </p>
            <p className="result-message">Операция необратима.</p>
            <div className="confirm-actions" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <Button
                type="button"
                variant="primary"
                color="error"
                size="m"
                onClick={() => void confirmDelete()}
                disabled={saving}
                startIcon={<IconCheck aria-hidden />}
              >
                Да
              </Button>
              <Button
                type="button"
                variant="secondary"
                color="grey"
                size="m"
                onClick={closeDeleteConfirm}
                disabled={saving}
                startIcon={<IconClose aria-hidden />}
              >
                Нет
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {clearAllConfirmOpen ? (
        <div
          className={`modal-overlay${isDarkThemeEnabled ? " modal-theme-dark" : ""}`}
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              closeClearAllConfirm();
            }
          }}
        >
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label="Очистка таблицы прямых параметров"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="result-message">
              Удалить все прямые параметры события и все связи с типами событий?
            </p>
            <p className="result-message">Операция необратима.</p>
            <div className="confirm-actions" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <Button
                type="button"
                variant="primary"
                color="error"
                size="m"
                onClick={() => void confirmClearAllTable()}
                disabled={clearTableBusy}
                startIcon={<IconCheck aria-hidden />}
              >
                Да, очистить
              </Button>
              <Button
                type="button"
                variant="secondary"
                color="grey"
                size="m"
                onClick={closeClearAllConfirm}
                disabled={clearTableBusy}
                startIcon={<IconClose aria-hidden />}
              >
                Отмена
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      <TableColumnSettingsPanel
        isOpen={isColumnSettingsOpen}
        title="Настройка столбцов"
        isDarkTheme={isDarkThemeEnabled}
        columns={settingsColumnsForPanel}
        settings={columnSettings}
        onApply={handleApplyColumnSettings}
        onClose={() => setIsColumnSettingsOpen(false)}
        onReset={() => {
          setColumnSettings(LIST_COLUMNS.map((c) => ({ key: c.key, visible: true, pin: "none" })));
          const cleared = defaultDepInactiveRowHighlight();
          setDepInactiveRowHighlight(cleared);
          setDepInactiveRowHighlightDraft(cleared);
        }}
        betweenListAndFooter={
          <div className="column-settings-status-colors">
            <h3 className="column-settings-status-colors__title">Цветовая дифференциация</h3>
            <div className="column-settings-status-colors__scroll">
              <div className="column-settings-status-colors__row">
                <div className="column-settings-status-colors__checkbox">
                  <Checkbox
                    id="nb-dep-inactive-row-highlight"
                    checked={Boolean(depInactiveRowHighlightDraft?.enabled)}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setDepInactiveRowHighlightDraft((prev) => ({
                        ...defaultDepInactiveRowHighlight(),
                        ...prev,
                        enabled: checked
                      }));
                    }}
                    label="Выделять неактивные записи"
                  />
                </div>
                <input
                  type="color"
                  className="column-settings-status-colors__picker"
                  value={
                    /^#[0-9A-Fa-f]{6}$/.test(String(depInactiveRowHighlightDraft?.color ?? "").trim())
                      ? String(depInactiveRowHighlightDraft.color).trim()
                      : defaultDepInactiveRowHighlight().color
                  }
                  onChange={(e) => {
                    const v = e.target.value;
                    setDepInactiveRowHighlightDraft((prev) => ({
                      ...defaultDepInactiveRowHighlight(),
                      ...prev,
                      color: v
                    }));
                  }}
                  disabled={!depInactiveRowHighlightDraft?.enabled}
                  aria-label="Цвет фона неактивных записей"
                />
              </div>
            </div>
          </div>
        }
      />
    </>
  );
});

export default NotificationDirectEventParametersPage;
