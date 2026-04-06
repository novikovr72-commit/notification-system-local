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
import { IconCheck, IconClose, IconMinus, IconPencil, IconPlus, IconTrash } from "./AppIcons";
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
import EllipsisOverflowTooltip, {
  InputFieldOverflowTooltipWrap,
  SimpleSelectOverflowTooltipWrap
} from "./EllipsisOverflowTooltip.jsx";
import {
  REPORT_SQL_BASE_FONT_SIZE_PX,
  REPORT_SQL_EDITOR_LINE_HEIGHT_PX,
  REPORT_SQL_EDITOR_PADDING_PX
} from "../reportCardConstants";
import { loadPrismSqlModule } from "../reportBuilderChunkPrefetch";
import { escapeHtmlForSqlHighlight } from "../reportSqlHighlightUtils";
import { NB_CONSTRUCTOR_LIST_PATHS } from "../constructorListPaths.js";
import { MIN_COLUMN_WIDTH, fitListColumnsToTargetWidth, getListTableColumnAlignTargetWidth } from "../listColumnFit";
import { ncGet, ncSend } from "../notificationConstructorApi";
import { useNbListCardUrl } from "../useNbListCardUrl.js";

const LIST_COLUMNS = [
  { key: "attributeCode", title: "Код атрибута", sortField: "attributeCode" },
  { key: "description", title: "Описание", sortField: "description" },
  { key: "queryGroupCode", title: "Группа SQL", sortField: "queryGroupCode" },
  { key: "valueKind", title: "Вид значения", sortField: "valueKind" },
  { key: "resultType", title: "Тип результата", sortField: "resultType" },
  { key: "isActive", title: "Активен", sortField: "isActive" }
];

const COLUMN_KEYS_ORDER = LIST_COLUMNS.map((c) => c.key);
const COLUMN_KEYS_SET = new Set(COLUMN_KEYS_ORDER);
const RA_SORT_FIELDS = new Set(LIST_COLUMNS.map((c) => c.sortField).filter(Boolean));

const RA_FILTERS_STORAGE_KEY = "notification-ra-list.filters.v1";
const RA_WIDTHS_STORAGE_KEY = "notification-ra-list.column-widths.v1";
const RA_COLUMN_SETTINGS_KEY = "notification-ra-list.column-settings.v1";
const RA_SORT_STORAGE_KEY = "notification-ra-list.sort-rules.v1";
const RA_PAGE_SIZE_STORAGE_KEY = "notification-ra-list.page-size.v1";
const RA_CURRENT_PAGE_STORAGE_KEY = "notification-ra-list.current-page.v1";
const RA_INACTIVE_ROW_HIGHLIGHT_STORAGE_KEY = "notification-ra-list.inactive-row-highlight.v1";
/** Как у карточки «Группа SQL»: стек колонок на узкой ширине карточки */
const RA_DEPS_SQL_SPLIT_STACK_MEDIA = "(max-width: 900px)";
const RA_DEPS_SQL_SPLIT_STORAGE_KEY = "notification-ra-card.deps-sql-split-ratio.v1";
const RA_DEPS_SQL_SPLIT_MIN = 0.26;
const RA_DEPS_SQL_SPLIT_MAX = 0.74;
const RA_DEPS_SQL_SPLIT_DEFAULT = 0.45;

const ALLOWED_RA_PAGE_SIZES = new Set([20, 30, 50, 100]);

const DEFAULT_WIDTHS = {
  attributeCode: 200,
  description: 260,
  queryGroupCode: 180,
  valueKind: 140,
  resultType: 140,
  isActive: 100
};

const INITIAL_FILTERS = {
  attributeCode: "",
  description: "",
  queryGroupCode: [],
  valueKind: [],
  resultType: [],
  isActive: ""
};

/** См. adminka/docs/notification-subsystem-design.md — value_kind */
const RESOLVED_ATTR_VALUE_KIND_OPTIONS = [
  { value: "SCALAR", label: "SCALAR — одно значение" },
  { value: "ROW", label: "ROW — одна строка (структура)" },
  { value: "TABLE", label: "TABLE — множество строк" }
];

const RESOLVED_ATTR_RESULT_TYPE_OPTIONS = [
  { value: "STRING", label: "STRING" },
  { value: "NUMBER", label: "NUMBER" },
  { value: "BOOLEAN", label: "BOOLEAN" },
  { value: "JSON", label: "JSON" }
];

const RESOLVED_ATTR_VALUE_KIND_SET = new Set(RESOLVED_ATTR_VALUE_KIND_OPTIONS.map((o) => o.value));
const RESOLVED_ATTR_RESULT_TYPE_SET = new Set(RESOLVED_ATTR_RESULT_TYPE_OPTIONS.map((o) => o.value));

function parseStoredRaMultiEnum(raw, allowedSet) {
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

function parseStoredRaQueryGroupCodes(raw) {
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
  const s = String(raw ?? "").trim();
  return s ? [s] : [];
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

function defaultRaInactiveRowHighlight() {
  return { enabled: false, color: "#ebecef" };
}

function normalizeRaInactiveRowHighlight(raw) {
  const base = defaultRaInactiveRowHighlight();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return base;
  }
  const enabled = Boolean(raw.enabled);
  const c = String(raw.color ?? "").trim();
  const color = /^#[0-9A-Fa-f]{6}$/.test(c) ? c : base.color;
  return { enabled, color };
}

function parseStoredRaInactiveRowHighlight() {
  return normalizeRaInactiveRowHighlight(parseStoredJson(RA_INACTIVE_ROW_HIGHLIGHT_STORAGE_KEY, null));
}

function isRaListRowInactive(row) {
  const v = row?.isActive ?? row?.is_active;
  if (v === false) {
    return true;
  }
  if (v === true) {
    return false;
  }
  return String(v).toLowerCase() === "false";
}

function parseStoredRaDepsSqlSplitRatio() {
  if (typeof window === "undefined") {
    return RA_DEPS_SQL_SPLIT_DEFAULT;
  }
  try {
    const raw = window.localStorage.getItem(RA_DEPS_SQL_SPLIT_STORAGE_KEY);
    const n = Number.parseFloat(String(raw ?? ""));
    if (
      Number.isFinite(n) &&
      n >= RA_DEPS_SQL_SPLIT_MIN &&
      n <= RA_DEPS_SQL_SPLIT_MAX
    ) {
      return n;
    }
  } catch {
    //
  }
  return RA_DEPS_SQL_SPLIT_DEFAULT;
}

function parseStoredRaFilters() {
  const raw = parseStoredJson(RA_FILTERS_STORAGE_KEY, null);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...INITIAL_FILTERS };
  }
  const isActiveRaw = String(raw.isActive ?? "").trim();
  const isActive =
    isActiveRaw === "true" || isActiveRaw === "false"
      ? isActiveRaw
      : "";
  return {
    attributeCode: String(raw.attributeCode ?? ""),
    description: String(raw.description ?? ""),
    queryGroupCode: parseStoredRaQueryGroupCodes(raw.queryGroupCode),
    valueKind: parseStoredRaMultiEnum(raw.valueKind, RESOLVED_ATTR_VALUE_KIND_SET),
    resultType: parseStoredRaMultiEnum(raw.resultType, RESOLVED_ATTR_RESULT_TYPE_SET),
    isActive
  };
}

function parseStoredRaPageSize() {
  if (typeof window === "undefined") {
    return 30;
  }
  const n = Number.parseInt(String(window.localStorage.getItem(RA_PAGE_SIZE_STORAGE_KEY) ?? ""), 10);
  return ALLOWED_RA_PAGE_SIZES.has(n) ? n : 30;
}

function parseStoredRaCurrentPage() {
  if (typeof window === "undefined") {
    return 1;
  }
  const n = Number.parseInt(String(window.localStorage.getItem(RA_CURRENT_PAGE_STORAGE_KEY) ?? ""), 10);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
}

function parseStoredRaSortRules() {
  if (typeof window === "undefined") {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(RA_SORT_STORAGE_KEY);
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
      if (!RA_SORT_FIELDS.has(field) || (direction !== "ASC" && direction !== "DESC") || seen.has(field)) {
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
  const queryGroupCodes = Array.isArray(debounced.queryGroupCode) ? debounced.queryGroupCode : [];
  const valueKinds = Array.isArray(debounced.valueKind) ? debounced.valueKind : [];
  const resultTypes = Array.isArray(debounced.resultType) ? debounced.resultType : [];
  const isActive = String(debounced.isActive ?? "").trim();
  if (attributeCode) {
    p.set("attributeCode", attributeCode);
  }
  if (description) {
    p.set("description", description);
  }
  for (const c of queryGroupCodes) {
    const v = String(c ?? "").trim();
    if (v) {
      p.append("queryGroupCode", v);
    }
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
  if (isActive === "true" || isActive === "false") {
    p.set("isActive", isActive);
  }
  if (Array.isArray(sortRules) && sortRules.length > 0) {
    p.set("sort", JSON.stringify(sortRules));
  }
  return `/resolved-attributes?${p.toString()}`;
}

const IS_ACTIVE_OPTIONS = [
  { value: "true", label: "ДА" },
  { value: "false", label: "НЕТ" }
];

const normalizeValueKind = (value) => {
  const v = String(value ?? "").trim().toUpperCase();
  return RESOLVED_ATTR_VALUE_KIND_SET.has(v) ? v : "SCALAR";
};

const normalizeResultType = (value) => {
  const v = String(value ?? "").trim().toUpperCase();
  return RESOLVED_ATTR_RESULT_TYPE_SET.has(v) ? v : "STRING";
};

/** CamelCase / snake_case / нижний регистр имён колонок (PostgreSQL без кавычек в алиасах). */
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

/** Многострочный JSON в редакторе (из API jsonb часто приходит одной строкой). */
function formatParametersJsonForEditor(raw) {
  if (raw != null && typeof raw === "object") {
    try {
      return JSON.stringify(raw, null, 2);
    } catch {
      return "[]";
    }
  }
  const s = String(raw ?? "").trim();
  if (s === "") {
    return "[]";
  }
  try {
    return JSON.stringify(JSON.parse(s), null, 2);
  } catch {
    return s;
  }
}

/** Многострочный JSON массива кодов атрибутов. */
function formatDependsJsonForEditor(raw) {
  return formatParametersJsonForEditor(raw);
}

function parseDependsJsonToRows(text) {
  try {
    const raw = text?.trim() ? JSON.parse(text) : [];
    if (!Array.isArray(raw)) {
      return { ok: false, error: "Ожидается JSON-массив строк (кодов атрибутов).", codes: [] };
    }
    const codes = raw.map((x) => String(x ?? "").trim());
    return { ok: true, error: "", codes };
  } catch {
    return { ok: false, error: "Некорректный JSON. Исправьте на вкладке «JSON».", codes: [] };
  }
}

function stringifyDependsCodes(codes) {
  const cleaned = codes.map((c) => String(c ?? "").trim()).filter((c) => c.length > 0);
  return cleaned.length === 0 ? "[]" : JSON.stringify(cleaned, null, 2);
}

/** Совпадает с бэкендом: уникальные from_attribute из parameters_json группы (порядок как в JSON). */
function deriveDependsCodesFromParametersJsonText(raw) {
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw.trim() || "[]") : Array.isArray(raw) ? raw : [];
    if (!Array.isArray(parsed)) {
      return "[]";
    }
    const seen = new Set();
    const out = [];
    for (const el of parsed) {
      if (el && typeof el === "object") {
        const from = String(el.from_attribute ?? "").trim();
        if (from && !seen.has(from)) {
          seen.add(from);
          out.push(from);
        }
      }
    }
    return out.length === 0 ? "[]" : JSON.stringify(out, null, 2);
  } catch {
    return "[]";
  }
}

const emptyDraft = () => ({
  id: "",
  attributeCode: "",
  description: "",
  valueKind: "SCALAR",
  resultType: "STRING",
  dependsOnCodes: "[]",
  queryGroupId: "",
  resultColumnAlias: "",
  isActive: true
});

const NotificationResolvedAttributesPage = forwardRef(function NotificationResolvedAttributesPage(
  { apiBaseUrl, isDarkThemeEnabled = false, showSystemErrorToast = () => {}, showSystemSuccessToast = () => {} },
  ref
) {
  const tableWrapperRef = useRef(null);
  const mainBlockRef = useRef(null);
  const bottomControlsRef = useRef(null);
  const columnResizeRef = useRef(null);
  const columnWidthsRef = useRef({});

  const [filters, setFilters] = useState(() => parseStoredRaFilters());
  const [debouncedFilters, setDebouncedFilters] = useState(() => parseStoredRaFilters());
  const [sortRules, setSortRules] = useState(() => parseStoredRaSortRules());
  const [columnWidths, setColumnWidths] = useState(() => {
    const stored = parseStoredJson(RA_WIDTHS_STORAGE_KEY, null);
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
    normalizeColumnSettingsOrder(parseStoredJson(RA_COLUMN_SETTINGS_KEY, null))
  );
  const [isColumnSettingsOpen, setIsColumnSettingsOpen] = useState(false);
  const [raInactiveRowHighlight, setRaInactiveRowHighlight] = useState(() =>
    parseStoredRaInactiveRowHighlight()
  );
  const [raInactiveRowHighlightDraft, setRaInactiveRowHighlightDraft] = useState(() =>
    parseStoredRaInactiveRowHighlight()
  );

  const [currentPage, setCurrentPage] = useState(() => parseStoredRaCurrentPage());
  const [pageSize, setPageSize] = useState(() => parseStoredRaPageSize());
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [listLayoutTransitionsOn, setListLayoutTransitionsOn] = useState(false);

  const [selectedListRowId, setSelectedListRowId] = useState(null);
  const [cardOpen, setCardOpen] = useState(false);
  const [cardEditMode, setCardEditMode] = useState(false);
  const [draft, setDraft] = useState(emptyDraft);

  const [saving, setSaving] = useState(false);
  const [groupOptions, setGroupOptions] = useState([]);
  const [linkedGroup, setLinkedGroup] = useState(null);
  const [linkedGroupLoading, setLinkedGroupLoading] = useState(false);
  const [sqlZoom, setSqlZoom] = useState(1);
  const [sqlChecking, setSqlChecking] = useState(false);
  const [notificationSqlPrism, setNotificationSqlPrism] = useState(null);
  const [sqlActiveLine, setSqlActiveLine] = useState(1);
  const [sqlEditorScrollTop, setSqlEditorScrollTop] = useState(0);
  const [sqlErrorLine, setSqlErrorLine] = useState(null);
  const notificationSqlGutterRef = useRef(null);
  const notificationSqlHighlightRef = useRef(null);
  const notificationSqlEditorRef = useRef(null);

  const raDepsSqlSplitTrackRef = useRef(null);
  const raDepsSqlSplitDragActiveRef = useRef(false);
  const raDepsSqlSplitRatioRef = useRef(parseStoredRaDepsSqlSplitRatio());
  const [raDepsSqlSplitRatio, setRaDepsSqlSplitRatio] = useState(
    () => raDepsSqlSplitRatioRef.current
  );
  const [raDepsSqlSplitStacked, setRaDepsSqlSplitStacked] = useState(() => {
    if (typeof window === "undefined") {
      return false;
    }
    return window.matchMedia(RA_DEPS_SQL_SPLIT_STACK_MEDIA).matches;
  });

  raDepsSqlSplitRatioRef.current = raDepsSqlSplitRatio;

  useEffect(() => {
    columnWidthsRef.current = columnWidths;
  }, [columnWidths]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedFilters((prev) => {
        if (JSON.stringify(prev) === JSON.stringify(filters)) {
          return prev;
        }
        return filters;
      });
    }, 320);
    return () => window.clearTimeout(t);
  }, [filters]);

  useEffect(() => {
    safeLocalStorageSetItem(RA_FILTERS_STORAGE_KEY, JSON.stringify(filters));
  }, [filters]);

  useEffect(() => {
    safeLocalStorageSetItem(RA_WIDTHS_STORAGE_KEY, JSON.stringify(columnWidths));
  }, [columnWidths]);

  useEffect(() => {
    safeLocalStorageSetItem(RA_COLUMN_SETTINGS_KEY, JSON.stringify(columnSettings));
  }, [columnSettings]);

  useEffect(() => {
    safeLocalStorageSetItem(
      RA_INACTIVE_ROW_HIGHLIGHT_STORAGE_KEY,
      JSON.stringify(raInactiveRowHighlight)
    );
  }, [raInactiveRowHighlight]);

  useEffect(() => {
    safeLocalStorageSetItem(RA_SORT_STORAGE_KEY, JSON.stringify(sortRules));
  }, [sortRules]);

  useEffect(() => {
    safeLocalStorageSetItem(RA_PAGE_SIZE_STORAGE_KEY, String(pageSize));
  }, [pageSize]);

  useEffect(() => {
    safeLocalStorageSetItem(RA_CURRENT_PAGE_STORAGE_KEY, String(currentPage));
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

  const loadGroupOptions = useCallback(async () => {
    try {
      const data = await ncGet(apiBaseUrl, "/options/query-groups");
      setGroupOptions(Array.isArray(data.items) ? data.items : []);
    } catch {
      setGroupOptions([]);
    }
  }, [apiBaseUrl]);

  useEffect(() => {
    void loadGroupOptions();
  }, [loadGroupOptions]);

  const queryGroupFilterOptions = useMemo(
    () =>
      groupOptions
        .map((g) => {
          const code = String(g.code ?? "").trim();
          if (!code) {
            return null;
          }
          const name = String(g.name ?? "").trim();
          return { value: code, label: name ? `${code} — ${name}` : code };
        })
        .filter(Boolean),
    [groupOptions]
  );

  const loadLinkedQueryGroup = useCallback(
    async (groupId) => {
      const gid = String(groupId ?? "").trim();
      if (!gid) {
        setLinkedGroup(null);
        setLinkedGroupLoading(false);
        return;
      }
      setLinkedGroupLoading(true);
      setLinkedGroup(null);
      setSqlErrorLine(null);
      try {
        const data = await ncGet(apiBaseUrl, `/attribute-query-groups/${gid}`);
        const item = data.item || {};
        const sqlText = String(pickApiField(item, ["sqlText", "sql_text", "sqltext"], ""));
        const parametersJson = formatParametersJsonForEditor(
          pickApiField(item, ["parametersJson", "parameters_json", "parametersjson"], "[]")
        );
        setLinkedGroup({ sqlText, parametersJson });
      } catch (e) {
        setLinkedGroup(null);
        showSystemErrorToast(String(e.message || e));
      } finally {
        setLinkedGroupLoading(false);
      }
    },
    [apiBaseUrl, showSystemErrorToast]
  );

  useEffect(() => {
    if (!cardOpen) {
      return;
    }
    const qid = String(draft.queryGroupId ?? "").trim();
    if (!qid) {
      setLinkedGroup(null);
      setLinkedGroupLoading(false);
      return;
    }
    void loadLinkedQueryGroup(qid);
  }, [cardOpen, draft.queryGroupId, loadLinkedQueryGroup]);

  useEffect(() => {
    if (!cardOpen) {
      return;
    }
    const gid = String(draft.queryGroupId ?? "").trim();
    if (!gid) {
      setDraft((d) => (d.dependsOnCodes === "[]" ? d : { ...d, dependsOnCodes: "[]" }));
      return;
    }
    if (linkedGroupLoading) {
      return;
    }
    if (linkedGroup == null) {
      return;
    }
    const pj = linkedGroup.parametersJson;
    const raw = pj == null ? "[]" : typeof pj === "string" ? pj : JSON.stringify(pj);
    const derived = deriveDependsCodesFromParametersJsonText(raw);
    setDraft((d) => (d.dependsOnCodes === derived ? d : { ...d, dependsOnCodes: derived }));
  }, [cardOpen, draft.queryGroupId, linkedGroup, linkedGroupLoading]);

  useEffect(() => {
    if (!cardOpen || !cardEditMode || draft.id) {
      return;
    }
    if (String(draft.queryGroupId ?? "").trim()) {
      return;
    }
    const firstId = groupOptions[0]?.id;
    if (!firstId) {
      return;
    }
    setDraft((d) => ({ ...d, queryGroupId: String(firstId) }));
  }, [cardOpen, cardEditMode, draft.id, draft.queryGroupId, groupOptions]);

  useEffect(() => {
    let cancelled = false;
    void loadPrismSqlModule().then((prism) => {
      if (!cancelled) {
        setNotificationSqlPrism(prism);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const mq = window.matchMedia(RA_DEPS_SQL_SPLIT_STACK_MEDIA);
    const sync = () => setRaDepsSqlSplitStacked(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    const onMove = (e) => {
      if (!raDepsSqlSplitDragActiveRef.current || !raDepsSqlSplitTrackRef.current) {
        return;
      }
      const rect = raDepsSqlSplitTrackRef.current.getBoundingClientRect();
      const w = rect.width;
      if (w <= 0) {
        return;
      }
      const ratio = (e.clientX - rect.left) / w;
      const clamped = Math.min(
        RA_DEPS_SQL_SPLIT_MAX,
        Math.max(RA_DEPS_SQL_SPLIT_MIN, ratio)
      );
      raDepsSqlSplitRatioRef.current = clamped;
      setRaDepsSqlSplitRatio(clamped);
    };
    const onEnd = () => {
      if (!raDepsSqlSplitDragActiveRef.current) {
        return;
      }
      raDepsSqlSplitDragActiveRef.current = false;
      document.body.style.removeProperty("cursor");
      document.body.style.removeProperty("user-select");
      safeLocalStorageSetItem(
        RA_DEPS_SQL_SPLIT_STORAGE_KEY,
        String(raDepsSqlSplitRatioRef.current)
      );
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
    };
  }, []);

  const onRaDepsSqlSplitPointerDown = useCallback((e) => {
    e.preventDefault();
    raDepsSqlSplitDragActiveRef.current = true;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      //
    }
  }, []);

  const handleOpenColumnSettings = useCallback(() => {
    setRaInactiveRowHighlightDraft({ ...raInactiveRowHighlight });
    setIsColumnSettingsOpen(true);
  }, [raInactiveRowHighlight]);

  const handleApplyColumnSettings = useCallback(
    (draftSettings) => {
      setColumnSettings(draftSettings.map((item) => ({ ...item })));
      setRaInactiveRowHighlight(normalizeRaInactiveRowHighlight(raInactiveRowHighlightDraft));
      setIsColumnSettingsOpen(false);
    },
    [raInactiveRowHighlightDraft]
  );

  const tableWidthPx = useMemo(() => {
    return visibleDataColumns.reduce(
      (sum, col) => sum + (columnWidths[col.key] ?? DEFAULT_WIDTHS[col.key] ?? MIN_COLUMN_WIDTH),
      0
    );
  }, [columnWidths, visibleDataColumns]);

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

  const handleAlignColumns = useCallback(() => {
    const wrapper = tableWrapperRef.current;
    if (!wrapper) {
      return;
    }
    const cols = visibleDataColumnsRef.current;
    const renderedColumns = cols.map((column) => ({
      key: column.key,
      width: Number(columnWidths[column.key]) || DEFAULT_WIDTHS[column.key]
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
    wrapper.scrollLeft = 0;
  }, [columnWidths]);

  const applyDraftFromItem = useCallback((item) => {
    const dependsRaw = pickApiField(item, ["dependsOnCodes", "depends_on_codes", "dependsoncodes"], "[]");
    const dependsOnCodes = formatDependsJsonForEditor(dependsRaw);
    const valueKindRaw = pickApiField(item, ["valueKind", "value_kind", "valuekind"], "");
    const resultTypeRaw = pickApiField(item, ["resultType", "result_type", "resulttype"], "");
    const queryGroupIdRaw = pickApiField(item, ["queryGroupId", "query_group_id", "querygroupid"], "");
    const resultColumnAliasRaw = pickApiField(item, ["resultColumnAlias", "result_column_alias", "resultcolumnalias"], "");
    const isActiveRaw = item.isActive ?? item.is_active ?? item.isactive;
    setDraft({
      id: String(item.id || ""),
      attributeCode: String(pickApiField(item, ["attributeCode", "attribute_code", "attributecode"], "")),
      description: String(item.description ?? ""),
      valueKind: normalizeValueKind(valueKindRaw),
      resultType: normalizeResultType(resultTypeRaw),
      dependsOnCodes,
      queryGroupId: queryGroupIdRaw ? String(queryGroupIdRaw) : "",
      resultColumnAlias: String(resultColumnAliasRaw ?? ""),
      isActive: Boolean(isActiveRaw !== false)
    });
    setSqlActiveLine(1);
    setSqlEditorScrollTop(0);
    setSqlErrorLine(null);
    queueMicrotask(() => {
      const ed = notificationSqlEditorRef.current;
      const hi = notificationSqlHighlightRef.current;
      const gu = notificationSqlGutterRef.current;
      if (ed) {
        ed.scrollTop = 0;
        ed.scrollLeft = 0;
      }
      if (hi) {
        hi.scrollTop = 0;
        hi.scrollLeft = 0;
      }
      if (gu) {
        gu.scrollTop = 0;
      }
    });
  }, []);

  const fetchAndOpenCard = useCallback(
    async (row) => {
      if (!row?.id) {
        return;
      }
      try {
        const data = await ncGet(apiBaseUrl, `/resolved-attributes/${row.id}`);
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
    setLinkedGroup(null);
    setSqlZoom(1);
    setCardEditMode(true);
    setCardOpen(true);
    setSqlErrorLine(null);
    queueMicrotask(() => {
      const ed = notificationSqlEditorRef.current;
      const hi = notificationSqlHighlightRef.current;
      const gu = notificationSqlGutterRef.current;
      if (ed) {
        ed.scrollTop = 0;
        ed.scrollLeft = 0;
      }
      if (hi) {
        hi.scrollTop = 0;
        hi.scrollLeft = 0;
      }
      if (gu) {
        gu.scrollTop = 0;
      }
    });
  }, []);

  const { navigateToList, navigateToNew, navigateToId, replaceWithId } = useNbListCardUrl({
    listPath: NB_CONSTRUCTOR_LIST_PATHS.resolvedAttributes,
    fetchAndOpenCardById,
    onOpenNew,
    onUrlCleared
  });

  const openNewCard = useCallback(() => {
    navigateToNew();
  }, [navigateToNew]);

  const closeCard = navigateToList;

  useImperativeHandle(
    ref,
    () => ({
      openNewCard,
      clearFilters,
      alignColumns: handleAlignColumns,
      openColumnSettings: handleOpenColumnSettings
    }),
    [openNewCard, clearFilters, handleAlignColumns, handleOpenColumnSettings]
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

  const sqlFontSizePx = REPORT_SQL_BASE_FONT_SIZE_PX * sqlZoom;
  const sqlLineHeightPx = REPORT_SQL_EDITOR_LINE_HEIGHT_PX * sqlZoom;

  const sqlDisplaySource = useMemo(() => {
    if (!String(draft.queryGroupId ?? "").trim()) {
      return "--";
    }
    if (linkedGroupLoading) {
      return "--";
    }
    const t = linkedGroup?.sqlText;
    return t != null && String(t).length > 0 ? String(t) : "--";
  }, [draft.queryGroupId, linkedGroup, linkedGroupLoading]);

  const notificationSqlLineNumbers = useMemo(() => {
    const lineCount = Math.max(1, String(sqlDisplaySource ?? "").split("\n").length);
    return Array.from({ length: lineCount }, (_, index) => String(index + 1)).join("\n");
  }, [sqlDisplaySource]);

  const notificationSqlActiveLineTopPx =
    REPORT_SQL_EDITOR_PADDING_PX +
    (Math.max(1, sqlActiveLine) - 1) * sqlLineHeightPx -
    sqlEditorScrollTop;

  const sqlLineCount = Math.max(1, String(sqlDisplaySource ?? "").split("\n").length);
  const notificationSqlErrorLineTopPx =
    sqlErrorLine == null || sqlErrorLine < 1
      ? null
      : REPORT_SQL_EDITOR_PADDING_PX +
        (Math.min(sqlErrorLine, sqlLineCount) - 1) * sqlLineHeightPx -
        sqlEditorScrollTop;

  const highlightedNotificationSql = useMemo(() => {
    const normalizedSql = sqlDisplaySource || "--";
    if (!notificationSqlPrism) {
      return escapeHtmlForSqlHighlight(normalizedSql);
    }
    try {
      return notificationSqlPrism.highlight(normalizedSql, notificationSqlPrism.languages.sql, "sql");
    } catch {
      return escapeHtmlForSqlHighlight(normalizedSql);
    }
  }, [sqlDisplaySource, notificationSqlPrism]);

  const resolveNotificationSqlCaretLine = useCallback((value, selectionStart) => {
    const sqlText = String(value ?? "");
    const safeSelection = Number.isFinite(selectionStart)
      ? Math.max(0, Math.min(Number(selectionStart), sqlText.length))
      : sqlText.length;
    let lineNumber = 1;
    for (let index = 0; index < safeSelection; index += 1) {
      if (sqlText[index] === "\n") {
        lineNumber += 1;
      }
    }
    return lineNumber;
  }, []);

  const getNotificationSqlLineStartIndex = useCallback((value, lineNumber) => {
    const sqlText = String(value ?? "");
    const targetLine = Math.max(1, Number(lineNumber) || 1);
    if (targetLine <= 1) {
      return 0;
    }
    let currentLine = 1;
    for (let index = 0; index < sqlText.length; index += 1) {
      if (sqlText[index] !== "\n") {
        continue;
      }
      currentLine += 1;
      if (currentLine === targetLine) {
        return index + 1;
      }
    }
    return sqlText.length;
  }, []);

  const updateNotificationSqlActiveLineFromTarget = useCallback(
    (target) => {
      if (!target) {
        return;
      }
      setSqlActiveLine(resolveNotificationSqlCaretLine(target.value, target.selectionStart));
    },
    [resolveNotificationSqlCaretLine]
  );

  const handleNotificationSqlEditorScroll = useCallback(() => {
    if (!notificationSqlEditorRef.current || !notificationSqlHighlightRef.current) {
      return;
    }
    const nextScrollTop = notificationSqlEditorRef.current.scrollTop;
    notificationSqlHighlightRef.current.scrollTop = nextScrollTop;
    notificationSqlHighlightRef.current.scrollLeft = notificationSqlEditorRef.current.scrollLeft;
    if (notificationSqlGutterRef.current) {
      notificationSqlGutterRef.current.scrollTop = nextScrollTop;
    }
    setSqlEditorScrollTop(nextScrollTop);
  }, []);

  const handleNotificationSqlGutterClick = useCallback(
    (event) => {
      if (!notificationSqlEditorRef.current) {
        return;
      }
      const editor = notificationSqlEditorRef.current;
      const rect = event.currentTarget.getBoundingClientRect();
      const clickOffsetY = event.clientY - rect.top;
      const rawLine =
        Math.floor(
          (clickOffsetY + editor.scrollTop - REPORT_SQL_EDITOR_PADDING_PX) / sqlLineHeightPx
        ) + 1;
      const totalLines = Math.max(1, String(sqlDisplaySource ?? "").split("\n").length);
      const targetLine = Math.max(1, Math.min(rawLine, totalLines));
      const caretPosition = getNotificationSqlLineStartIndex(sqlDisplaySource, targetLine);
      editor.focus();
      editor.setSelectionRange(caretPosition, caretPosition);
      updateNotificationSqlActiveLineFromTarget(editor);
    },
    [sqlDisplaySource, getNotificationSqlLineStartIndex, sqlLineHeightPx, updateNotificationSqlActiveLineFromTarget]
  );

  const handleDecreaseNotificationSqlZoom = useCallback(() => {
    setSqlZoom((prev) => Math.max(0.7, Number((prev - 0.1).toFixed(2))));
  }, []);

  const handleIncreaseNotificationSqlZoom = useCallback(() => {
    setSqlZoom((prev) => Math.min(1.6, Number((prev + 0.1).toFixed(2))));
  }, []);

  const validateCardSqlOnServer = useCallback(
    (sqlText, parametersJson) =>
      ncSend(apiBaseUrl, "/attribute-query-groups/validate-sql", "POST", {
        sqlText,
        parametersJson
      }),
    [apiBaseUrl]
  );

  const onValidateSql = useCallback(async () => {
    const gid = String(draft.queryGroupId ?? "").trim();
    if (!gid) {
      showSystemErrorToast("Выберите группу SQL в свойствах записи");
      return;
    }
    if (linkedGroupLoading || !linkedGroup) {
      showSystemErrorToast("Дождитесь загрузки SQL выбранной группы");
      return;
    }
    setSqlChecking(true);
    try {
      await validateCardSqlOnServer(linkedGroup.sqlText, linkedGroup.parametersJson);
      setSqlErrorLine(null);
      showSystemSuccessToast("SQL группы проверен");
    } catch (e) {
      const line = typeof e.sqlErrorLine === "number" && e.sqlErrorLine >= 1 ? e.sqlErrorLine : null;
      setSqlErrorLine(line);
      showSystemErrorToast(String(e.message || e));
    } finally {
      setSqlChecking(false);
    }
  }, [
    draft.queryGroupId,
    linkedGroup,
    linkedGroupLoading,
    showSystemErrorToast,
    showSystemSuccessToast,
    validateCardSqlOnServer
  ]);

  const parsedDepends = useMemo(() => parseDependsJsonToRows(draft.dependsOnCodes), [draft.dependsOnCodes]);

  const onSave = async () => {
    setSaving(true);
    try {
      const gid = String(draft.queryGroupId ?? "").trim();
      if (!gid) {
        showSystemErrorToast("Выберите группу SQL");
        return;
      }
      if (linkedGroupLoading) {
        showSystemErrorToast("Дождитесь загрузки SQL группы");
        return;
      }
      if (!linkedGroup) {
        showSystemErrorToast("Не удалось получить SQL выбранной группы");
        return;
      }
      await validateCardSqlOnServer(linkedGroup.sqlText, linkedGroup.parametersJson);
      const payload = {
        attributeCode: draft.attributeCode.trim(),
        description: draft.description.trim() || null,
        valueKind: normalizeValueKind(draft.valueKind),
        resultType: normalizeResultType(draft.resultType),
        queryGroupId: gid,
        resultColumnAlias: draft.resultColumnAlias.trim() || null,
        isActive: draft.isActive
      };
      if (draft.id) {
        await ncSend(apiBaseUrl, `/resolved-attributes/${draft.id}`, "PUT", payload);
        showSystemSuccessToast("Сохранено");
        setCardEditMode(false);
      } else {
        const out = await ncSend(apiBaseUrl, "/resolved-attributes", "POST", payload);
        const newId = out.id ? String(out.id) : "";
        if (newId) {
          replaceWithId(newId);
        }
        showSystemSuccessToast("Создано");
      }
      setSqlErrorLine(null);
      void load();
    } catch (e) {
      const line = typeof e.sqlErrorLine === "number" && e.sqlErrorLine >= 1 ? e.sqlErrorLine : null;
      setSqlErrorLine(line);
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
      await ncSend(apiBaseUrl, `/resolved-attributes/${id}`, "DELETE");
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

  const renderRaDependsSqlBlock = (readOnly) => {
    const raDepsSplitClass = `notification-constructor-params-sql-split${
      raDepsSqlSplitStacked
        ? " notification-constructor-params-sql-split--stacked"
        : " notification-constructor-params-sql-split--with-gutter notification-constructor-params-sql-split--ra-grid"
    }`;
    const raDepsSplitStyle = raDepsSqlSplitStacked
      ? undefined
      : {
          gridTemplateColumns: `minmax(0,${raDepsSqlSplitRatio}fr) 20px minmax(0,${1 - raDepsSqlSplitRatio}fr)`
        };

    const raDepsHeader = (
      <div className="notification-constructor-sql-header">
        <h3 className="notification-constructor-sql-section-heading">Зависимости</h3>
        <div className="notification-constructor-sql-header-actions" aria-hidden="true" />
      </div>
    );

    const raSqlHeader = (
      <div className="notification-constructor-sql-header">
        <h3 className="notification-constructor-sql-section-heading">
          SQL выбранной группы (только просмотр)
        </h3>
        <div className="notification-constructor-sql-header-actions">
          {!readOnly ? (
            <Button
              type="button"
              variant="secondary"
              color="brand"
              size="s"
              onClick={() => void onValidateSql()}
              disabled={sqlChecking || saving}
            >
              {sqlChecking ? "Проверка…" : "Проверить"}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="secondary"
            color="brand"
            size="s"
            className="report-card-sql-zoom-button"
            onClick={handleDecreaseNotificationSqlZoom}
            aria-label="Отдалить текст SQL"
            disabled={sqlZoom <= 0.7}
            data-tooltip="Отдалить"
            iconButton={<IconMinus aria-hidden />}
          />
          <Button
            type="button"
            variant="secondary"
            color="brand"
            size="s"
            className="report-card-sql-zoom-button"
            onClick={handleIncreaseNotificationSqlZoom}
            aria-label="Приблизить текст SQL"
            disabled={sqlZoom >= 1.6}
            data-tooltip="Приблизить"
            iconButton={<IconPlus aria-hidden />}
          />
        </div>
      </div>
    );

    const raSqlShell = (
      <div
        className={`notification-constructor-sql-editor-shell notification-constructor-sql-editor-shell--readonly${readOnly ? " notification-constructor-sql-editor-shell--card-view" : ""}`}
        style={{
          "--sql-font-size-px": `${sqlFontSizePx}px`,
          "--sql-line-height-px": `${sqlLineHeightPx}px`
        }}
      >
        <div className="notification-constructor-sql-editor-wrapper">
          <div
            className="notification-constructor-sql-active-line"
            style={{ top: `${notificationSqlActiveLineTopPx}px` }}
            aria-hidden="true"
          />
          {notificationSqlErrorLineTopPx != null ? (
            <div
              className="notification-constructor-sql-error-line"
              style={{ top: `${notificationSqlErrorLineTopPx}px` }}
              aria-hidden="true"
            />
          ) : null}
          <pre
            ref={notificationSqlGutterRef}
            className="notification-constructor-sql-gutter"
            aria-hidden="true"
            onMouseDown={(event) => event.preventDefault()}
            onClick={handleNotificationSqlGutterClick}
          >
            {notificationSqlLineNumbers}
          </pre>
          <pre ref={notificationSqlHighlightRef} className="notification-constructor-sql-highlight" aria-hidden="true">
            <code
              className="language-sql"
              dangerouslySetInnerHTML={{ __html: highlightedNotificationSql }}
            />
          </pre>
          <textarea
            ref={notificationSqlEditorRef}
            className="notification-constructor-sql-editor"
            readOnly
            value={sqlDisplaySource}
            spellCheck={false}
            aria-label="SQL группы атрибутов (только просмотр)"
            onScroll={handleNotificationSqlEditorScroll}
            onSelect={(event) => updateNotificationSqlActiveLineFromTarget(event.target)}
            onKeyUp={(event) => updateNotificationSqlActiveLineFromTarget(event.target)}
            onClick={(event) => updateNotificationSqlActiveLineFromTarget(event.target)}
          />
        </div>
      </div>
    );

    const raDepsTabInner = (
      <>
        {!String(draft.queryGroupId ?? "").trim() ? (
          <div className="notification-constructor-params-fields-scroll">
            <div className="notification-constructor-params-row notification-constructor-params-row--readonly">
              <div className="employee-card-param employee-card-param-span-full-row">
                <InputFieldOverflowTooltipWrap useHoverCapture>
                  <Input
                    label="Входящий параметр"
                    readOnly={readOnly}
                    disabled={!readOnly}
                    value={!readOnly ? "—" : ""}
                    placeholder={readOnly ? "—" : undefined}
                    aria-label="Зависимость, группа SQL не выбрана"
                    size="m"
                    autoComplete="off"
                  />
                </InputFieldOverflowTooltipWrap>
              </div>
            </div>
          </div>
        ) : linkedGroupLoading ? (
          <p className="notification-constructor-hint">Загрузка параметров группы…</p>
        ) : !parsedDepends.ok ? (
          <p className="notification-constructor-params-parse-error">{parsedDepends.error}</p>
        ) : (
          <div className="notification-constructor-params-fields-scroll">
            {parsedDepends.codes.length === 0 ? (
              <div className="notification-constructor-params-row notification-constructor-params-row--readonly">
                <div className="employee-card-param employee-card-param-span-full-row">
                  <InputFieldOverflowTooltipWrap useHoverCapture>
                    <Input
                      label="Входящий параметр"
                      readOnly={readOnly}
                      disabled={!readOnly}
                      value="—"
                      size="m"
                      autoComplete="off"
                      aria-label="Входящий параметр"
                    />
                  </InputFieldOverflowTooltipWrap>
                </div>
              </div>
            ) : (
              parsedDepends.codes.map((code, index) => (
                <div
                  key={`${code}-${index}`}
                  className="notification-constructor-params-row notification-constructor-params-row--readonly"
                >
                  <div className="employee-card-param employee-card-param-span-full-row">
                    <InputFieldOverflowTooltipWrap useHoverCapture>
                      <Input
                        label="Входящий параметр"
                        readOnly={readOnly}
                        disabled={!readOnly}
                        value={String(code ?? "").trim() || "—"}
                        aria-label={`Входящий параметр: ${code || "код атрибута"}`}
                        size="m"
                        autoComplete="off"
                      />
                    </InputFieldOverflowTooltipWrap>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </>
    );

    const raDepsFieldBlock = (
      <div className="notification-constructor-field notification-constructor-params-tabs notification-constructor-deps-under-header">
        <div className="notification-constructor-params-tab-panel notification-constructor-params-tab-panel--flex">
          {raDepsTabInner}
        </div>
      </div>
    );

    const raDepsCol = (
      <div className="notification-constructor-params-sql-col notification-constructor-params-sql-col--ra-deps">
        <div className="notification-constructor-sql-section">
          {raDepsHeader}
          {raDepsFieldBlock}
        </div>
      </div>
    );

    const raSqlCol = (
      <div className="notification-constructor-params-sql-col notification-constructor-params-sql-col--sql">
        <div className="notification-constructor-sql-section">
          {raSqlHeader}
          {raSqlShell}
        </div>
      </div>
    );

    return (
      <div className="notification-constructor-params-sql-scroll notification-constructor-params-sql-scroll--resolved-deps-sql">
        <div ref={raDepsSqlSplitTrackRef} className={raDepsSplitClass} style={raDepsSplitStyle}>
          {raDepsSqlSplitStacked ? (
            <>
              {raDepsCol}
              {raSqlCol}
            </>
          ) : (
            <>
              <div className="notification-constructor-ra-grid-header-deps">{raDepsHeader}</div>
              <button
                type="button"
                className="notification-constructor-params-sql-splitter"
                aria-orientation="vertical"
                aria-label="Ширина колонок: зависимости и SQL"
                title="Перетащите, чтобы изменить ширину колонок"
                onPointerDown={onRaDepsSqlSplitPointerDown}
              />
              <div className="notification-constructor-ra-grid-header-sql">{raSqlHeader}</div>
              <div className="notification-constructor-ra-grid-body-deps notification-constructor-params-sql-col notification-constructor-params-sql-col--ra-deps">
                {raDepsFieldBlock}
              </div>
              <div className="notification-constructor-ra-grid-body-sql notification-constructor-params-sql-col notification-constructor-params-sql-col--sql">
                {raSqlShell}
              </div>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      <div
        ref={mainBlockRef}
        className={`list-content-layout report-settings-layout notification-aqg-page${cardOpen ? " split-view" : ""}${themeClass}`}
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
            <div className="notification-list-table-scroll">
            <table
              className="employee-grid"
              style={{
                width: `${tableWidthPx}px`,
                minWidth: `${tableWidthPx}px`,
                maxWidth: `${tableWidthPx}px`
              }}
            >
              <colgroup>
                {visibleDataColumns.map((column) => (
                  <col
                    key={`ra-col-${column.key}`}
                    style={{
                      width: `${columnWidths[column.key] ?? DEFAULT_WIDTHS[column.key]}px`,
                      minWidth: `${columnWidths[column.key] ?? DEFAULT_WIDTHS[column.key]}px`,
                      maxWidth: `${columnWidths[column.key] ?? DEFAULT_WIDTHS[column.key]}px`
                    }}
                  />
                ))}
              </colgroup>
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
                    <th key={`ra-f-${column.key}`} className={CLAIMS_ISSUES_TABLE_HEAD_TH_CLASSNAME}>
                      {column.key === "isActive" ? (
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
                                value={filters.isActive}
                                onChange={(v) => handleFilterChange("isActive", v)}
                                options={NB_IS_ACTIVE_TRISTATE_OPTIONS}
                                aria-label="Фильтр: активен"
                              />
                            </div>
                          </div>
                        </div>
                      ) : column.key === "queryGroupCode" ? (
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
                                options={queryGroupFilterOptions}
                                value={
                                  Array.isArray(filters.queryGroupCode) ? filters.queryGroupCode : []
                                }
                                onChange={(next) => handleFilterChange("queryGroupCode", next)}
                                placeholder="Все"
                                searchable={queryGroupFilterOptions.length > 12}
                                ariaLabel="Фильтр: группа SQL"
                                menuMinWidthPx={320}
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
                                options={RESOLVED_ATTR_VALUE_KIND_OPTIONS}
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
                                options={RESOLVED_ATTR_RESULT_TYPE_OPTIONS}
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
                      raInactiveRowHighlight.enabled &&
                      !isSelected &&
                      isRaListRowInactive(row)
                        ? raInactiveRowHighlight.color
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
                          } else if (column.key === "queryGroupCode") {
                            display = row.queryGroupCode ?? "—";
                          } else if (column.key === "valueKind") {
                            display = row.valueKind ?? "—";
                          } else if (column.key === "resultType") {
                            display = row.resultType ?? "—";
                          } else if (column.key === "isActive") {
                            display = cellYesNo(row.isActive);
                          }
                          return (
                            <td key={column.key}>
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
            <h2>{!draft.id ? "Новый косвенный атрибут" : "Косвенный атрибут"}</h2>
            <div className="employee-card-full-name employee-card-full-name-header notification-aqg-card-header-code">
              {draft.id ? (
                <EllipsisOverflowTooltip
                  text={String(draft.attributeCode ?? "").trim() || "—"}
                  className="notification-aqg-card-header-code-trunc"
                />
              ) : (
                "\u00a0"
              )}
            </div>
            <NbFilterLikeResetIconButton
              onClick={closeCard}
              aria-label="Закрыть карточку"
              data-tooltip="Закрыть"
            />
          </div>
          <div className="employee-card-panel-body notification-aqg-card-body notification-dep-card-panel-body notification-dep-card-panel-body--ra-resolved-attrs">
            <NbCardFieldGridWidthProvider
              storageKey={NB_CARD_FIELD_GRID_STORAGE_KEYS.resolvedAttributes}
              columns={3}
            >
              <div className="notification-dep-card-stack">
            {!cardEditMode && draft.id ? (
              <>
                <section className="employee-card-section notification-aqg-top-section notification-aqg-sql-group-readonly notification-dep-card-fields notification-dep-card-fields--readonly">
                  <div className="employee-card-section-header">
                    <h3>Свойства атрибута</h3>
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
                        <InputFieldOverflowTooltipWrap useHoverCapture>
                          <Input
                            label="Код атрибута"
                            value={draft.attributeCode || ""}
                            readOnly
                            size="m"
                            autoComplete="off"
                          />
                        </InputFieldOverflowTooltipWrap>
                      </div>
                      <div className="employee-card-param employee-card-param-span-two">
                        <InputFieldOverflowTooltipWrap useHoverCapture>
                          <Input
                            label="Описание"
                            value={draft.description || ""}
                            readOnly
                            size="m"
                            autoComplete="off"
                          />
                        </InputFieldOverflowTooltipWrap>
                      </div>
                    </div>
                    <div className="employee-card-params-row">
                      <div className="employee-card-param employee-card-param-span-two">
                        <SimpleSelectOverflowTooltipWrap disabled>
                          <NbSimpleSelect
                            label="Группа SQL"
                            className="nb-simple-select--form-field"
                            value={draft.queryGroupId || ""}
                            disabled
                            onChange={() => {}}
                            options={
                              groupOptions.length === 0
                                ? [{ value: "", label: "Нет доступных групп" }]
                                : groupOptions.map((g) => ({
                                    value: g.id,
                                    label: `${g.code} — ${g.name}`
                                  }))
                            }
                            aria-label="Группа SQL"
                          />
                        </SimpleSelectOverflowTooltipWrap>
                      </div>
                      <div className="employee-card-param">
                        <InputFieldOverflowTooltipWrap useHoverCapture>
                          <Input
                            label="Псевдоним колонки результата"
                            value={draft.resultColumnAlias || ""}
                            readOnly
                            size="m"
                            autoComplete="off"
                          />
                        </InputFieldOverflowTooltipWrap>
                      </div>
                    </div>
                    <div className="employee-card-params-row">
                      <div className="employee-card-param">
                        <SimpleSelectOverflowTooltipWrap disabled>
                          <NbSimpleSelect
                            label="Вид значения"
                            className="nb-simple-select--form-field"
                            value={normalizeValueKind(draft.valueKind)}
                            disabled
                            onChange={() => {}}
                            options={RESOLVED_ATTR_VALUE_KIND_OPTIONS}
                            aria-label="Вид значения"
                          />
                        </SimpleSelectOverflowTooltipWrap>
                      </div>
                      <div className="employee-card-param">
                        <SimpleSelectOverflowTooltipWrap disabled>
                          <NbSimpleSelect
                            label="Тип результата"
                            className="nb-simple-select--form-field"
                            value={normalizeResultType(draft.resultType)}
                            disabled
                            onChange={() => {}}
                            options={RESOLVED_ATTR_RESULT_TYPE_OPTIONS}
                            aria-label="Тип результата"
                          />
                        </SimpleSelectOverflowTooltipWrap>
                      </div>
                      <div className="employee-card-param">
                        <SimpleSelectOverflowTooltipWrap disabled>
                          <NbSimpleSelect
                            label="Активен"
                            className="nb-simple-select--form-field"
                            value={draft.isActive ? "true" : "false"}
                            disabled
                            onChange={() => {}}
                            options={IS_ACTIVE_OPTIONS}
                            aria-label="Активен"
                          />
                        </SimpleSelectOverflowTooltipWrap>
                      </div>
                    </div>
                  </div>
                </section>
                {renderRaDependsSqlBlock(true)}
              </>
            ) : (
              <div className="employee-card-main-tab-content-edit-mode notification-aqg-card-edit-wrap notification-dep-card-edit-root">
                <section className="employee-card-section notification-aqg-top-section">
                  <div className="employee-card-section-header">
                    <h3>Свойства атрибута</h3>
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
                        <InputFieldOverflowTooltipWrap>
                          <Input
                            label="Код атрибута"
                            value={draft.attributeCode}
                            disabled={Boolean(draft.id)}
                            onChange={(e) => setDraft((d) => ({ ...d, attributeCode: e.target.value }))}
                            size="m"
                            autoComplete="off"
                          />
                        </InputFieldOverflowTooltipWrap>
                      </div>
                      <div className="employee-card-param employee-card-param-span-two">
                        <InputFieldOverflowTooltipWrap>
                          <Input
                            label="Описание"
                            value={draft.description}
                            onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
                            size="m"
                            autoComplete="off"
                          />
                        </InputFieldOverflowTooltipWrap>
                      </div>
                    </div>
                    <div className="employee-card-params-row">
                      <div className="employee-card-param employee-card-param-span-two">
                        <SimpleSelectOverflowTooltipWrap>
                          <NbSimpleSelect
                            label="Группа SQL"
                            className="nb-simple-select--form-field"
                            value={draft.queryGroupId}
                            onChange={(v) => {
                              setSqlErrorLine(null);
                              setDraft((d) => ({ ...d, queryGroupId: v }));
                            }}
                            options={
                              groupOptions.length === 0
                                ? [{ value: "", label: "Нет доступных групп" }]
                                : groupOptions.map((g) => ({
                                    value: g.id,
                                    label: `${g.code} — ${g.name}`
                                  }))
                            }
                            disabled={groupOptions.length === 0}
                            aria-label="Группа SQL"
                          />
                        </SimpleSelectOverflowTooltipWrap>
                      </div>
                      <div className="employee-card-param">
                        <InputFieldOverflowTooltipWrap>
                          <Input
                            label="Псевдоним колонки результата"
                            value={draft.resultColumnAlias}
                            onChange={(e) => setDraft((d) => ({ ...d, resultColumnAlias: e.target.value }))}
                            size="m"
                            autoComplete="off"
                          />
                        </InputFieldOverflowTooltipWrap>
                      </div>
                    </div>
                    <div className="employee-card-params-row">
                      <div className="employee-card-param">
                        <SimpleSelectOverflowTooltipWrap>
                          <NbSimpleSelect
                            label="Вид значения"
                            className="nb-simple-select--form-field"
                            value={normalizeValueKind(draft.valueKind)}
                            onChange={(v) => setDraft((d) => ({ ...d, valueKind: v }))}
                            options={RESOLVED_ATTR_VALUE_KIND_OPTIONS}
                            aria-label="Вид значения"
                          />
                        </SimpleSelectOverflowTooltipWrap>
                      </div>
                      <div className="employee-card-param">
                        <SimpleSelectOverflowTooltipWrap>
                          <NbSimpleSelect
                            label="Тип результата"
                            className="nb-simple-select--form-field"
                            value={normalizeResultType(draft.resultType)}
                            onChange={(v) => setDraft((d) => ({ ...d, resultType: v }))}
                            options={RESOLVED_ATTR_RESULT_TYPE_OPTIONS}
                            aria-label="Тип результата"
                          />
                        </SimpleSelectOverflowTooltipWrap>
                      </div>
                      <div className="employee-card-param">
                        <SimpleSelectOverflowTooltipWrap>
                          <NbSimpleSelect
                            label="Активен"
                            className="nb-simple-select--form-field"
                            value={draft.isActive ? "true" : "false"}
                            onChange={(v) =>
                              setDraft((d) => ({ ...d, isActive: v === "true" }))
                            }
                            options={IS_ACTIVE_OPTIONS}
                            aria-label="Активен"
                          />
                        </SimpleSelectOverflowTooltipWrap>
                      </div>
                    </div>
                  </div>
                </section>

                {renderRaDependsSqlBlock(false)}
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
            aria-label="Удаление косвенного атрибута"
          >
            <p className="result-message">
              Удалить косвенный атрибут «{String(draft.attributeCode ?? "").trim() || "—"}»?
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
          const cleared = defaultRaInactiveRowHighlight();
          setRaInactiveRowHighlight(cleared);
          setRaInactiveRowHighlightDraft(cleared);
        }}
        betweenListAndFooter={
          <div className="column-settings-status-colors">
            <h3 className="column-settings-status-colors__title">Цветовая дифференциация</h3>
            <div className="column-settings-status-colors__scroll">
              <div className="column-settings-status-colors__row">
                <div className="column-settings-status-colors__checkbox">
                  <Checkbox
                    id="nb-ra-inactive-row-highlight"
                    checked={Boolean(raInactiveRowHighlightDraft?.enabled)}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setRaInactiveRowHighlightDraft((prev) => ({
                        ...defaultRaInactiveRowHighlight(),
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
                    /^#[0-9A-Fa-f]{6}$/.test(String(raInactiveRowHighlightDraft?.color ?? "").trim())
                      ? String(raInactiveRowHighlightDraft.color).trim()
                      : defaultRaInactiveRowHighlight().color
                  }
                  onChange={(e) => {
                    const v = e.target.value;
                    setRaInactiveRowHighlightDraft((prev) => ({
                      ...defaultRaInactiveRowHighlight(),
                      ...prev,
                      color: v
                    }));
                  }}
                  disabled={!raInactiveRowHighlightDraft?.enabled}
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

export default NotificationResolvedAttributesPage;
