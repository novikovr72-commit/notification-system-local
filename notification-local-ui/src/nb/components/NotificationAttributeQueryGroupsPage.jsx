import { Box, Button, Checkbox, Input, Pagination, Typography } from "@nlmk/ds-2.0";
import Icon from "@nlmk/ds-2.0/Icon";
import FilterInput from "@nlmk/ds-2.0/FilterInput";
import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState
} from "react";
import {
  IconCheck,
  IconClose,
  IconMinus,
  IconPencil,
  IconPlus,
  IconTrash
} from "./AppIcons";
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
  REPORT_SQL_BASE_FONT_SIZE_PX,
  REPORT_SQL_EDITOR_LINE_HEIGHT_PX,
  REPORT_SQL_EDITOR_PADDING_PX
} from "../reportCardConstants";
import { loadPrismSqlModule } from "../reportBuilderChunkPrefetch";
import { highlightNotificationAqgSql } from "../reportSqlHighlightUtils";
import { NB_CONSTRUCTOR_LIST_PATHS } from "../constructorListPaths.js";
import { MIN_COLUMN_WIDTH, fitListColumnsToTargetWidth, getListTableColumnAlignTargetWidth } from "../listColumnFit";
import { useNbListCardUrl } from "../useNbListCardUrl.js";
import {
  fetchAllDirectEventParameterRows,
  fetchAllResolvedAttributeToolbarRows,
  fetchInactiveDirectAndResolvedAttributeCodesUpper
} from "../notificationResolvedAttributeCodes.js";
import { ncGet, ncSend } from "../notificationConstructorApi";
import NotificationIncomingAttributeCombobox from "./NotificationIncomingAttributeCombobox.jsx";
import EllipsisOverflowTooltip, {
  InputFieldOverflowTooltipWrap,
  SimpleSelectOverflowTooltipWrap
} from "./EllipsisOverflowTooltip.jsx";

const LIST_COLUMNS = [
  { key: "code", title: "Код", sortField: "code" },
  { key: "name", title: "Наименование", sortField: "name" },
  { key: "rowMode", title: "Режим строк", sortField: "rowMode" },
  { key: "isActive", title: "Активна", sortField: "isActive" }
];

const COLUMN_KEYS_ORDER = LIST_COLUMNS.map((c) => c.key);
const COLUMN_KEYS_SET = new Set(COLUMN_KEYS_ORDER);
const AQG_SORT_FIELDS = new Set(LIST_COLUMNS.map((c) => c.sortField).filter(Boolean));

const AQG_FILTERS_STORAGE_KEY = "notification-aqg-list.filters.v1";
const AQG_WIDTHS_STORAGE_KEY = "notification-aqg-list.column-widths.v1";
const AQG_COLUMN_SETTINGS_KEY = "notification-aqg-list.column-settings.v1";
const AQG_SORT_STORAGE_KEY = "notification-aqg-list.sort-rules.v1";
const AQG_PAGE_SIZE_STORAGE_KEY = "notification-aqg-list.page-size.v1";
const AQG_CURRENT_PAGE_STORAGE_KEY = "notification-aqg-list.current-page.v1";
const AQG_INACTIVE_ROW_HIGHLIGHT_STORAGE_KEY = "notification-aqg-list.inactive-row-highlight.v1";
/** Соответствует `max-width` в constructor-surface для стека колонок параметров/SQL */
const AQG_PARAMS_SQL_SPLIT_STACK_MEDIA = "(max-width: 900px)";
const AQG_PARAMS_SQL_SPLIT_STORAGE_KEY = "notification-aqg-card.params-sql-split-ratio.v1";
const AQG_PARAMS_SQL_SPLIT_MIN = 0.26;
const AQG_PARAMS_SQL_SPLIT_MAX = 0.74;
const AQG_PARAMS_SQL_SPLIT_DEFAULT = 0.45;

const AQG_JSON_BLOCK_HEIGHT_STORAGE_KEY = "notification-aqg-card.json-block-height.v1";
const AQG_JSON_BLOCK_HEIGHT_MIN = 120;
const AQG_JSON_BLOCK_HEIGHT_DEFAULT = 240;
const AQG_JSON_BLOCK_SPLITTER_PX = 10;

const ALLOWED_AQG_PAGE_SIZES = new Set([20, 30, 50, 100]);

const DEFAULT_WIDTHS = {
  code: 160,
  name: 280,
  rowMode: 220,
  isActive: 100
};

const ROW_MODE_OPTIONS = [
  { value: "SINGLE_ROW", label: "Одна строка (SINGLE_ROW)" },
  { value: "MANY_ROWS", label: "Несколько строк / таблица (MANY_ROWS)" }
];

const ROW_MODE_FILTER_VALUE_SET = new Set(ROW_MODE_OPTIONS.map((o) => o.value));

const INITIAL_FILTERS = { code: "", name: "", rowMode: [], isActive: "" };

function parseStoredAqgMultiEnum(raw, allowedSet) {
  if (Array.isArray(raw)) {
    return raw
      .map((x) => String(x ?? "").trim())
      .filter((x) => allowedSet.has(x));
  }
  const s = String(raw ?? "").trim();
  if (s && allowedSet.has(s)) {
    return [s];
  }
  return [];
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

function defaultAqgInactiveRowHighlight() {
  return { enabled: false, color: "#ebecef" };
}

function normalizeAqgInactiveRowHighlight(raw) {
  const base = defaultAqgInactiveRowHighlight();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return base;
  }
  const enabled = Boolean(raw.enabled);
  const c = String(raw.color ?? "").trim();
  const color = /^#[0-9A-Fa-f]{6}$/.test(c) ? c : base.color;
  return { enabled, color };
}

function parseStoredAqgInactiveRowHighlight() {
  return normalizeAqgInactiveRowHighlight(parseStoredJson(AQG_INACTIVE_ROW_HIGHLIGHT_STORAGE_KEY, null));
}

function isAqgListRowInactive(row) {
  const v = row?.isActive ?? row?.is_active;
  if (v === false) {
    return true;
  }
  if (v === true) {
    return false;
  }
  return String(v).toLowerCase() === "false";
}

function parseStoredParamsSqlSplitRatio() {
  if (typeof window === "undefined") {
    return AQG_PARAMS_SQL_SPLIT_DEFAULT;
  }
  try {
    const raw = window.localStorage.getItem(AQG_PARAMS_SQL_SPLIT_STORAGE_KEY);
    const n = Number.parseFloat(String(raw ?? ""));
    if (
      Number.isFinite(n) &&
      n >= AQG_PARAMS_SQL_SPLIT_MIN &&
      n <= AQG_PARAMS_SQL_SPLIT_MAX
    ) {
      return n;
    }
  } catch {
    //
  }
  return AQG_PARAMS_SQL_SPLIT_DEFAULT;
}

function parseStoredJsonBlockHeight() {
  if (typeof window === "undefined") {
    return AQG_JSON_BLOCK_HEIGHT_DEFAULT;
  }
  try {
    const n = Number.parseInt(String(window.localStorage.getItem(AQG_JSON_BLOCK_HEIGHT_STORAGE_KEY) ?? ""), 10);
    if (Number.isFinite(n) && n >= AQG_JSON_BLOCK_HEIGHT_MIN) {
      return n;
    }
  } catch {
    //
  }
  return AQG_JSON_BLOCK_HEIGHT_DEFAULT;
}

function parseStoredAqgFilters() {
  const raw = parseStoredJson(AQG_FILTERS_STORAGE_KEY, null);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...INITIAL_FILTERS };
  }
  const isActiveRaw = String(raw.isActive ?? "").trim();
  const isActive =
    isActiveRaw === "true" || isActiveRaw === "false"
      ? isActiveRaw
      : "";
  return {
    code: String(raw.code ?? ""),
    name: String(raw.name ?? ""),
    rowMode: parseStoredAqgMultiEnum(raw.rowMode, ROW_MODE_FILTER_VALUE_SET),
    isActive
  };
}

function parseStoredAqgPageSize() {
  if (typeof window === "undefined") {
    return 30;
  }
  const n = Number.parseInt(String(window.localStorage.getItem(AQG_PAGE_SIZE_STORAGE_KEY) ?? ""), 10);
  return ALLOWED_AQG_PAGE_SIZES.has(n) ? n : 30;
}

function parseStoredAqgCurrentPage() {
  if (typeof window === "undefined") {
    return 1;
  }
  const n = Number.parseInt(String(window.localStorage.getItem(AQG_CURRENT_PAGE_STORAGE_KEY) ?? ""), 10);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
}

function parseStoredAqgSortRules() {
  if (typeof window === "undefined") {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(AQG_SORT_STORAGE_KEY);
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
      if (!AQG_SORT_FIELDS.has(field) || (direction !== "ASC" && direction !== "DESC") || seen.has(field)) {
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
  const code = String(debounced.code ?? "").trim();
  const name = String(debounced.name ?? "").trim();
  const rowModes = Array.isArray(debounced.rowMode) ? debounced.rowMode : [];
  const isActive = String(debounced.isActive ?? "").trim();
  if (code) {
    p.set("code", code);
  }
  if (name) {
    p.set("name", name);
  }
  for (const rm of rowModes) {
    const v = String(rm ?? "").trim();
    if (v) {
      p.append("rowMode", v);
    }
  }
  if (isActive === "true" || isActive === "false") {
    p.set("isActive", isActive);
  }
  if (Array.isArray(sortRules) && sortRules.length > 0) {
    p.set("sort", JSON.stringify(sortRules));
  }
  return `/attribute-query-groups?${p.toString()}`;
}

const IS_ACTIVE_OPTIONS = [
  { value: "true", label: "ДА" },
  { value: "false", label: "НЕТ" }
];

/** Значение активности из API (boolean / строка из JDBC-границы). */
function normalizeItemIsActive(raw) {
  if (raw === false || raw === "false" || raw === "FALSE" || raw === 0 || raw === "0") {
    return false;
  }
  if (raw === true || raw === "true" || raw === "TRUE" || raw === 1 || raw === "1") {
    return true;
  }
  return raw != null ? Boolean(raw) : true;
}

const normalizeRowMode = (value) => {
  const v = String(value ?? "").trim();
  return ROW_MODE_OPTIONS.some((o) => o.value === v) ? v : "SINGLE_ROW";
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

function pickNonactiveReasonFromItem(item) {
  const r = pickApiField(item, ["nonactiveReason", "nonactive_reason", "nonactivereason"], "");
  return String(r ?? "").trim();
}

/**
 * Текст успешного сохранения: если итог неактивный, а до сохранения запись была активной
 * или в запросе просили активность — добавляем причину из {@code nonactive_reason}.
 */
function buildAqgSaveSuccessToast(wasActiveBeforeSave, requestedActive, savedItem, isCreate) {
  if (!savedItem || typeof savedItem !== "object") {
    return isCreate ? "Создано" : "Сохранено";
  }
  const actualActive = normalizeItemIsActive(
    savedItem.isActive ?? savedItem.is_active ?? savedItem.isactive
  );
  const becameOrForcedInactive = !actualActive && (Boolean(requestedActive) || Boolean(wasActiveBeforeSave));
  if (!becameOrForcedInactive) {
    return isCreate ? "Создано" : "Сохранено";
  }
  const reason = pickNonactiveReasonFromItem(savedItem);
  const base = isCreate ? "Создано" : "Сохранено";
  if (reason) {
    return `${base}. Запись переведена в неактивное состояние: ${reason}`;
  }
  return `${base}. Запись переведена в неактивное состояние.`;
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

function rowModeLabel(value) {
  const o = ROW_MODE_OPTIONS.find((x) => x.value === value);
  return o ? o.label : String(value ?? "—");
}

function toUpperSnakeSqlParam(raw) {
  let s = String(raw ?? "").trim();
  if (!s) {
    return "";
  }
  s = s.replace(/([a-z\d])([A-Z])/g, "$1_$2");
  s = s.replace(/[^A-Za-z0-9]+/g, "_");
  s = s.replace(/_+/g, "_");
  s = s.replace(/^_+|_+$/g, "");
  return s.toUpperCase();
}

const PARAM_UPPER_SNAKE_RE = /^[A-Z0-9]+(_[A-Z0-9]+)*$/;

function validateParametersForSave(text) {
  const parsed = parseParametersJsonToRows(text);
  if (!parsed.ok) {
    return { ok: false, error: parsed.error };
  }
  const kept = [];
  for (const r of parsed.rows) {
    const param = toUpperSnakeSqlParam(r.param);
    const from_attribute = String(r.from_attribute ?? "").trim();
    const hasP = param.length > 0;
    const hasF = from_attribute.length > 0;
    if (!hasP && !hasF) {
      continue;
    }
    if (!hasP || !hasF) {
      return {
        ok: false,
        error:
          "В каждой строке входящих параметров должны быть заполнены оба поля (имя в SQL и входящий параметр), либо удалите неполную строку."
      };
    }
    if (!PARAM_UPPER_SNAKE_RE.test(param)) {
      return {
        ok: false,
        error: `Имя параметра SQL должно быть в формате UPPER_SNAKE (латиница, цифры, подчёркивание). Сейчас: «${param}».`
      };
    }
    kept.push({ param, from_attribute });
  }
  const parametersJson = kept.length === 0 ? "[]" : JSON.stringify(kept, null, 2);
  return { ok: true, parametersJson };
}

function parseParametersJsonToRows(text) {
  try {
    const raw = text?.trim() ? JSON.parse(text) : [];
    if (!Array.isArray(raw)) {
      return { ok: false, error: "Ожидается JSON-массив объектов.", rows: [] };
    }
    const rows = raw.map((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        return { param: "", from_attribute: "" };
      }
      return {
        param: String(item.param ?? ""),
        from_attribute: String(item.from_attribute ?? "")
      };
    });
    return { ok: true, error: "", rows };
  } catch {
    return { ok: false, error: "Некорректный JSON. Исправьте на вкладке «JSON».", rows: [] };
  }
}

function stringifyParameterRows(rows) {
  const cleaned = rows.map((r) => ({
    param: String(r.param ?? "").trim(),
    from_attribute: String(r.from_attribute ?? "").trim()
  }));
  return cleaned.length === 0 ? "[]" : JSON.stringify(cleaned, null, 2);
}

const emptyDraft = () => ({
  id: "",
  code: "",
  name: "",
  sqlText: "",
  parametersJson: "[]",
  rowMode: "SINGLE_ROW",
  isActive: true
});

const NotificationAttributeQueryGroupsPage = forwardRef(function NotificationAttributeQueryGroupsPage(
  { apiBaseUrl, isDarkThemeEnabled = false, showSystemErrorToast = () => {}, showSystemSuccessToast = () => {} },
  ref
) {
  const tableWrapperRef = useRef(null);
  const mainBlockRef = useRef(null);
  const bottomControlsRef = useRef(null);
  const columnResizeRef = useRef(null);
  const columnWidthsRef = useRef({});

  const [filters, setFilters] = useState(() => parseStoredAqgFilters());
  const [debouncedFilters, setDebouncedFilters] = useState(() => parseStoredAqgFilters());
  const [sortRules, setSortRules] = useState(() => parseStoredAqgSortRules());
  const [columnWidths, setColumnWidths] = useState(() => {
    const stored = parseStoredJson(AQG_WIDTHS_STORAGE_KEY, null);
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
    normalizeColumnSettingsOrder(parseStoredJson(AQG_COLUMN_SETTINGS_KEY, null))
  );
  const [isColumnSettingsOpen, setIsColumnSettingsOpen] = useState(false);
  const [aqgInactiveRowHighlight, setAqgInactiveRowHighlight] = useState(() =>
    parseStoredAqgInactiveRowHighlight()
  );
  const [aqgInactiveRowHighlightDraft, setAqgInactiveRowHighlightDraft] = useState(() =>
    parseStoredAqgInactiveRowHighlight()
  );

  const [currentPage, setCurrentPage] = useState(() => parseStoredAqgCurrentPage());
  const [pageSize, setPageSize] = useState(() => parseStoredAqgPageSize());
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [listLayoutTransitionsOn, setListLayoutTransitionsOn] = useState(false);

  const [selectedListRowId, setSelectedListRowId] = useState(null);
  const [cardOpen, setCardOpen] = useState(false);
  const [cardEditMode, setCardEditMode] = useState(false);
  const [draft, setDraft] = useState(emptyDraft);

  const [saving, setSaving] = useState(false);
  const [parametersTab, setParametersTab] = useState("fields");
  const [sqlZoom, setSqlZoom] = useState(1);
  const [sqlChecking, setSqlChecking] = useState(false);
  const [notificationSqlPrism, setNotificationSqlPrism] = useState(null);
  const [sqlActiveLine, setSqlActiveLine] = useState(1);
  const [sqlEditorScrollTop, setSqlEditorScrollTop] = useState(0);
  const [sqlErrorLine, setSqlErrorLine] = useState(null);
  const aqgParamRowBaseId = useId();
  const [incomingAttrDirectRows, setIncomingAttrDirectRows] = useState([]);
  const [incomingAttrIndirectRows, setIncomingAttrIndirectRows] = useState([]);
  const [inactiveIncomingCodesUpper, setInactiveIncomingCodesUpper] = useState({ direct: [], resolved: [] });
  const notificationSqlGutterRef = useRef(null);
  const notificationSqlHighlightRef = useRef(null);
  const notificationSqlEditorRef = useRef(null);

  const paramsSqlSplitTrackRef = useRef(null);
  const paramsSqlSplitDragActiveRef = useRef(false);
  const paramsSqlSplitRatioRef = useRef(parseStoredParamsSqlSplitRatio());
  const [paramsSqlSplitRatio, setParamsSqlSplitRatio] = useState(
    () => paramsSqlSplitRatioRef.current
  );
  const [paramsSqlSplitStacked, setParamsSqlSplitStacked] = useState(() => {
    if (typeof window === "undefined") {
      return false;
    }
    return window.matchMedia(AQG_PARAMS_SQL_SPLIT_STACK_MEDIA).matches;
  });

  const aqgJsonTabPanelRef = useRef(null);
  const aqgJsonBlockHeightRef = useRef(parseStoredJsonBlockHeight());
  const [aqgJsonBlockHeightPx, setAqgJsonBlockHeightPx] = useState(() => aqgJsonBlockHeightRef.current);
  const [aqgJsonBlockMaxPx, setAqgJsonBlockMaxPx] = useState(null);
  const aqgJsonResizeDragActiveRef = useRef(false);
  const aqgJsonResizeDragRef = useRef({ startY: 0, startH: AQG_JSON_BLOCK_HEIGHT_DEFAULT });

  paramsSqlSplitRatioRef.current = paramsSqlSplitRatio;

  useEffect(() => {
    aqgJsonBlockHeightRef.current = aqgJsonBlockHeightPx;
  }, [aqgJsonBlockHeightPx]);

  useEffect(() => {
    if (parametersTab !== "json" || !cardOpen) {
      setAqgJsonBlockMaxPx(null);
      return;
    }
    const el = aqgJsonTabPanelRef.current;
    if (!el) {
      return;
    }
    const measure = () => {
      if (!el.isConnected) {
        return;
      }
      const h = el.getBoundingClientRect().height - AQG_JSON_BLOCK_SPLITTER_PX;
      const next = Math.max(AQG_JSON_BLOCK_HEIGHT_MIN, Math.floor(h));
      setAqgJsonBlockMaxPx((prev) => (prev != null && prev === next ? prev : next));
    };
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (ro) {
      ro.observe(el);
    }
    return () => {
      if (ro) {
        ro.disconnect();
      }
    };
  }, [parametersTab, cardOpen]);

  useEffect(() => {
    if (!cardOpen || !apiBaseUrl) {
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const [d, ind] = await Promise.all([
          fetchAllDirectEventParameterRows(apiBaseUrl),
          fetchAllResolvedAttributeToolbarRows(apiBaseUrl)
        ]);
        if (!cancelled) {
          setIncomingAttrDirectRows(d);
          setIncomingAttrIndirectRows(ind);
        }
      } catch (e) {
        if (!cancelled) {
          showSystemErrorToast(String(e?.message || e));
        }
      }
      try {
        const inactive = await fetchInactiveDirectAndResolvedAttributeCodesUpper(apiBaseUrl);
        if (!cancelled) {
          setInactiveIncomingCodesUpper({
            direct: [...inactive.directUpper],
            resolved: [...inactive.resolvedUpper]
          });
        }
      } catch {
        if (!cancelled) {
          setInactiveIncomingCodesUpper({ direct: [], resolved: [] });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [cardOpen, apiBaseUrl, showSystemErrorToast]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const mq = window.matchMedia(AQG_PARAMS_SQL_SPLIT_STACK_MEDIA);
    const sync = () => setParamsSqlSplitStacked(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    const onMove = (e) => {
      if (!paramsSqlSplitDragActiveRef.current || !paramsSqlSplitTrackRef.current) {
        return;
      }
      const rect = paramsSqlSplitTrackRef.current.getBoundingClientRect();
      const w = rect.width;
      if (w <= 0) {
        return;
      }
      const ratio = (e.clientX - rect.left) / w;
      const clamped = Math.min(
        AQG_PARAMS_SQL_SPLIT_MAX,
        Math.max(AQG_PARAMS_SQL_SPLIT_MIN, ratio)
      );
      paramsSqlSplitRatioRef.current = clamped;
      setParamsSqlSplitRatio(clamped);
    };
    const onEnd = () => {
      if (!paramsSqlSplitDragActiveRef.current) {
        return;
      }
      paramsSqlSplitDragActiveRef.current = false;
      document.body.style.removeProperty("cursor");
      document.body.style.removeProperty("user-select");
      safeLocalStorageSetItem(
        AQG_PARAMS_SQL_SPLIT_STORAGE_KEY,
        String(paramsSqlSplitRatioRef.current)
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

  const onParamsSqlSplitPointerDown = useCallback((e) => {
    e.preventDefault();
    paramsSqlSplitDragActiveRef.current = true;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      //
    }
  }, []);

  useEffect(() => {
    const onMove = (e) => {
      if (!aqgJsonResizeDragActiveRef.current) {
        return;
      }
      const panel = aqgJsonTabPanelRef.current;
      const maxH = panel
        ? Math.max(
            AQG_JSON_BLOCK_HEIGHT_MIN,
            Math.floor(panel.getBoundingClientRect().height) - AQG_JSON_BLOCK_SPLITTER_PX
          )
        : Number.MAX_SAFE_INTEGER;
      const { startY, startH } = aqgJsonResizeDragRef.current;
      const dy = e.clientY - startY;
      const next = Math.min(maxH, Math.max(AQG_JSON_BLOCK_HEIGHT_MIN, Math.round(startH + dy)));
      aqgJsonBlockHeightRef.current = next;
      setAqgJsonBlockHeightPx(next);
    };
    const onEnd = () => {
      if (!aqgJsonResizeDragActiveRef.current) {
        return;
      }
      aqgJsonResizeDragActiveRef.current = false;
      document.body.style.removeProperty("cursor");
      document.body.style.removeProperty("user-select");
      safeLocalStorageSetItem(AQG_JSON_BLOCK_HEIGHT_STORAGE_KEY, String(aqgJsonBlockHeightRef.current));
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

  const onAqgJsonBlockResizePointerDown = useCallback((e) => {
    e.preventDefault();
    aqgJsonResizeDragRef.current = { startY: e.clientY, startH: aqgJsonBlockHeightRef.current };
    aqgJsonResizeDragActiveRef.current = true;
    document.body.style.cursor = "ns-resize";
    document.body.style.userSelect = "none";
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      //
    }
  }, []);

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
    safeLocalStorageSetItem(AQG_FILTERS_STORAGE_KEY, JSON.stringify(filters));
  }, [filters]);

  useEffect(() => {
    safeLocalStorageSetItem(AQG_WIDTHS_STORAGE_KEY, JSON.stringify(columnWidths));
  }, [columnWidths]);

  useEffect(() => {
    safeLocalStorageSetItem(AQG_COLUMN_SETTINGS_KEY, JSON.stringify(columnSettings));
  }, [columnSettings]);

  useEffect(() => {
    safeLocalStorageSetItem(
      AQG_INACTIVE_ROW_HIGHLIGHT_STORAGE_KEY,
      JSON.stringify(aqgInactiveRowHighlight)
    );
  }, [aqgInactiveRowHighlight]);

  useEffect(() => {
    safeLocalStorageSetItem(AQG_SORT_STORAGE_KEY, JSON.stringify(sortRules));
  }, [sortRules]);

  useEffect(() => {
    safeLocalStorageSetItem(AQG_PAGE_SIZE_STORAGE_KEY, String(pageSize));
  }, [pageSize]);

  useEffect(() => {
    safeLocalStorageSetItem(AQG_CURRENT_PAGE_STORAGE_KEY, String(currentPage));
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

  const handleOpenColumnSettings = useCallback(() => {
    setAqgInactiveRowHighlightDraft({ ...aqgInactiveRowHighlight });
    setIsColumnSettingsOpen(true);
  }, [aqgInactiveRowHighlight]);

  const handleApplyColumnSettings = useCallback(
    (draftSettings) => {
      setColumnSettings(draftSettings.map((item) => ({ ...item })));
      setAqgInactiveRowHighlight(normalizeAqgInactiveRowHighlight(aqgInactiveRowHighlightDraft));
      setIsColumnSettingsOpen(false);
    },
    [aqgInactiveRowHighlightDraft]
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
    const sqlText = String(pickApiField(item, ["sqlText", "sql_text", "sqltext"], ""));
    const parametersJson = formatParametersJsonForEditor(
      pickApiField(item, ["parametersJson", "parameters_json", "parametersjson"], "[]")
    );
    const rowModeRaw = pickApiField(item, ["rowMode", "row_mode", "rowmode"], "");
    const isActiveRaw = item.isActive ?? item.is_active ?? item.isactive;
    setDraft({
      id: String(item.id || ""),
      code: String(item.code ?? ""),
      name: String(item.name ?? ""),
      sqlText,
      parametersJson,
      rowMode: normalizeRowMode(rowModeRaw),
      isActive: normalizeItemIsActive(isActiveRaw)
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
        const data = await ncGet(apiBaseUrl, `/attribute-query-groups/${row.id}`);
        const item = data.item || {};
        applyDraftFromItem(item);
        setSelectedListRowId(String(row.id));
        setCardEditMode(false);
        setCardOpen(true);
        setParametersTab("fields");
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
    setParametersTab("fields");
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
    listPath: NB_CONSTRUCTOR_LIST_PATHS.attributeQueryGroups,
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

  const notificationSqlLineNumbers = useMemo(() => {
    const lineCount = Math.max(1, String(draft.sqlText ?? "").split("\n").length);
    return Array.from({ length: lineCount }, (_, index) => String(index + 1)).join("\n");
  }, [draft.sqlText]);

  const notificationSqlActiveLineTopPx =
    REPORT_SQL_EDITOR_PADDING_PX +
    (Math.max(1, sqlActiveLine) - 1) * sqlLineHeightPx -
    sqlEditorScrollTop;

  const sqlLineCount = Math.max(1, String(draft.sqlText ?? "").split("\n").length);
  const notificationSqlErrorLineTopPx =
    sqlErrorLine == null || sqlErrorLine < 1
      ? null
      : REPORT_SQL_EDITOR_PADDING_PX +
        (Math.min(sqlErrorLine, sqlLineCount) - 1) * sqlLineHeightPx -
        sqlEditorScrollTop;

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
      const totalLines = Math.max(1, String(draft.sqlText ?? "").split("\n").length);
      const targetLine = Math.max(1, Math.min(rawLine, totalLines));
      const caretPosition = getNotificationSqlLineStartIndex(draft.sqlText, targetLine);
      editor.focus();
      editor.setSelectionRange(caretPosition, caretPosition);
      updateNotificationSqlActiveLineFromTarget(editor);
    },
    [draft.sqlText, getNotificationSqlLineStartIndex, sqlLineHeightPx, updateNotificationSqlActiveLineFromTarget]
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
    const paramsResult = validateParametersForSave(draft.parametersJson);
    if (!paramsResult.ok) {
      showSystemErrorToast(paramsResult.error);
      return;
    }
    setSqlChecking(true);
    try {
      await validateCardSqlOnServer(draft.sqlText, paramsResult.parametersJson);
      setDraft((d) => ({ ...d, parametersJson: paramsResult.parametersJson }));
      setSqlErrorLine(null);
      showSystemSuccessToast("SQL проверен");
    } catch (e) {
      const line = typeof e.sqlErrorLine === "number" && e.sqlErrorLine >= 1 ? e.sqlErrorLine : null;
      setSqlErrorLine(line);
      showSystemErrorToast(String(e.message || e));
    } finally {
      setSqlChecking(false);
    }
  }, [
    draft.parametersJson,
    draft.sqlText,
    showSystemErrorToast,
    showSystemSuccessToast,
    validateCardSqlOnServer
  ]);

  const parsedParameters = useMemo(() => parseParametersJsonToRows(draft.parametersJson), [draft.parametersJson]);

  const inactiveSqlParamNamesUpper = useMemo(() => {
    const out = new Set();
    if (!parsedParameters.ok) {
      return out;
    }
    const d = new Set(inactiveIncomingCodesUpper.direct.map((x) => String(x).toUpperCase()));
    const r = new Set(inactiveIncomingCodesUpper.resolved.map((x) => String(x).toUpperCase()));
    for (const row of parsedParameters.rows) {
      const code = String(row.from_attribute ?? "").trim().toUpperCase();
      if (!code) {
        continue;
      }
      if (d.has(code) || r.has(code)) {
        const p = toUpperSnakeSqlParam(row.param);
        if (p) {
          out.add(p);
        }
      }
    }
    return out;
  }, [
    parsedParameters.ok,
    parsedParameters.rows,
    inactiveIncomingCodesUpper.direct,
    inactiveIncomingCodesUpper.resolved
  ]);

  const highlightedNotificationSql = useMemo(
    () =>
      highlightNotificationAqgSql(draft.sqlText, notificationSqlPrism, {
        applyInactiveParamBackground: !cardEditMode,
        inactiveNamedParamNamesUpper: inactiveSqlParamNamesUpper
      }),
    [draft.sqlText, notificationSqlPrism, cardEditMode, inactiveSqlParamNamesUpper]
  );

  const setParameterRowsAndJson = useCallback((rows) => {
    setDraft((d) => ({ ...d, parametersJson: stringifyParameterRows(rows) }));
  }, []);

  const updateParameterRow = useCallback(
    (index, patch) => {
      if (!parsedParameters.ok) {
        return;
      }
      const next = parsedParameters.rows.map((row, i) => {
        if (i !== index) {
          return row;
        }
        const merged = { ...row, ...patch };
        if (
          Object.prototype.hasOwnProperty.call(patch, "from_attribute") &&
          !Object.prototype.hasOwnProperty.call(patch, "param")
        ) {
          const from = String(merged.from_attribute ?? "").trim();
          const paramWasEmpty = !String(row.param ?? "").trim();
          if (paramWasEmpty && from) {
            merged.param = toUpperSnakeSqlParam(from);
          }
        }
        return merged;
      });
      setParameterRowsAndJson(next);
    },
    [parsedParameters.ok, parsedParameters.rows, setParameterRowsAndJson]
  );

  const addParameterRow = useCallback(() => {
    if (!parsedParameters.ok) {
      return;
    }
    setParameterRowsAndJson([...parsedParameters.rows, { param: "", from_attribute: "" }]);
  }, [parsedParameters.ok, parsedParameters.rows, setParameterRowsAndJson]);

  const removeParameterRow = useCallback(
    (index) => {
      if (!parsedParameters.ok) {
        return;
      }
      setParameterRowsAndJson(parsedParameters.rows.filter((_, i) => i !== index));
    },
    [parsedParameters.ok, parsedParameters.rows, setParameterRowsAndJson]
  );

  const onSave = async () => {
    const wasActiveBeforeSave = draft.isActive;
    setSaving(true);
    try {
      const sqlTextForSave =
        notificationSqlEditorRef.current != null ? notificationSqlEditorRef.current.value : draft.sqlText;
      const parametersJsonForValidation =
        parsedParameters.ok ? stringifyParameterRows(parsedParameters.rows) : draft.parametersJson;
      const paramsResult = validateParametersForSave(parametersJsonForValidation);
      if (!paramsResult.ok) {
        showSystemErrorToast(paramsResult.error);
        return;
      }
      await validateCardSqlOnServer(sqlTextForSave, paramsResult.parametersJson);
      const payload = {
        code: draft.code.trim(),
        name: draft.name.trim(),
        sqlText: sqlTextForSave,
        parametersJson: paramsResult.parametersJson,
        rowMode: normalizeRowMode(draft.rowMode),
        dataSourceHint: null,
        isActive: draft.isActive
      };
      setDraft((d) => ({
        ...d,
        parametersJson: paramsResult.parametersJson,
        sqlText: sqlTextForSave
      }));
      if (draft.id) {
        const saved = await ncSend(apiBaseUrl, `/attribute-query-groups/${draft.id}`, "PUT", payload);
        let itemForToast = null;
        if (saved && saved.item && typeof saved.item === "object") {
          applyDraftFromItem(saved.item);
          itemForToast = saved.item;
        }
        showSystemSuccessToast(
          buildAqgSaveSuccessToast(wasActiveBeforeSave, payload.isActive, itemForToast, false)
        );
        setCardEditMode(false);
      } else {
        const out = await ncSend(apiBaseUrl, "/attribute-query-groups", "POST", payload);
        const newId = out.id ? String(out.id) : "";
        const createdItem = out.item && typeof out.item === "object" ? out.item : null;
        if (newId) {
          replaceWithId(newId);
        }
        showSystemSuccessToast(
          buildAqgSaveSuccessToast(wasActiveBeforeSave, payload.isActive, createdItem, true)
        );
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
      await ncSend(apiBaseUrl, `/attribute-query-groups/${id}`, "DELETE");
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

  const renderAqgParamsSqlBlock = (readOnly) => {
    const aqgJsonBodyDisplayHeightPx =
      aqgJsonBlockMaxPx != null ? Math.min(aqgJsonBlockHeightPx, aqgJsonBlockMaxPx) : aqgJsonBlockHeightPx;

    const splitClass = `notification-constructor-params-sql-split${
      paramsSqlSplitStacked
        ? " notification-constructor-params-sql-split--stacked"
        : " notification-constructor-params-sql-split--with-gutter"
    }`;
    const splitStyle = paramsSqlSplitStacked
      ? undefined
      : {
          gridTemplateColumns: `minmax(0,${paramsSqlSplitRatio}fr) 20px minmax(0,${1 - paramsSqlSplitRatio}fr)`
        };

    const aqgParamsCol = (
      <div className="notification-constructor-params-sql-col">
        <div className="notification-constructor-field notification-constructor-params-tabs">
            <div
              className="employee-card-tabs employee-card-tabs-report-style notification-constructor-inner-tabs"
              role="tablist"
              aria-label="Вкладки параметров группы"
            >
              <Button
                type="button"
                role="tab"
                aria-selected={parametersTab === "fields"}
                variant={parametersTab === "fields" ? "primary" : "secondary"}
                color="brand"
                size="s"
                className={`employee-card-tab${parametersTab === "fields" ? " active" : ""}`}
                onClick={() => setParametersTab("fields")}
              >
                Настройка параметров
              </Button>
              <Button
                type="button"
                role="tab"
                aria-selected={parametersTab === "json"}
                variant={parametersTab === "json" ? "primary" : "secondary"}
                color="brand"
                size="s"
                className={`employee-card-tab${parametersTab === "json" ? " active" : ""}`}
                onClick={() => setParametersTab("json")}
              >
                JSON
              </Button>
            </div>
            {parametersTab === "fields" ? (
              <div className="notification-constructor-params-tab-panel notification-constructor-params-tab-panel--flex">
                {!parsedParameters.ok ? (
                  <p className="notification-constructor-params-parse-error">{parsedParameters.error}</p>
                ) : (
                  <div className="notification-constructor-params-fields-scroll">
                    {parsedParameters.rows.map((row, index) => (
                      <div
                        key={index}
                        className={`notification-constructor-params-row${readOnly ? " notification-constructor-params-row--readonly" : ""}`}
                      >
                        <div className="notification-constructor-field notification-constructor-field-inline notification-aqg-incoming-param-cell">
                          <NotificationIncomingAttributeCombobox
                            id={`${aqgParamRowBaseId}-in-${index}`}
                            fieldLabel="Входящий параметр"
                            value={row.from_attribute}
                            onChange={(v) => updateParameterRow(index, { from_attribute: v })}
                            directOptions={incomingAttrDirectRows}
                            indirectOptions={incomingAttrIndirectRows}
                            disabled={readOnly}
                            allowEmpty={!readOnly}
                            emptyLabel={readOnly ? "—" : "Не выбрано"}
                          />
                        </div>
                        <div className="notification-constructor-field notification-constructor-field-inline notification-aqg-sql-param-cell">
                          <InputFieldOverflowTooltipWrap useHoverCapture={readOnly}>
                            <Input
                              id={`${aqgParamRowBaseId}-sql-${index}`}
                              label="Имя параметра в SQL-запросе"
                              readOnly={readOnly}
                              value={row.param}
                              onChange={readOnly ? undefined : (e) => updateParameterRow(index, { param: e.target.value })}
                              onBlur={
                                readOnly
                                  ? undefined
                                  : () => {
                                      const next = toUpperSnakeSqlParam(row.param);
                                      if (next !== row.param) {
                                        updateParameterRow(index, { param: next });
                                      }
                                    }
                              }
                              title="Имя параметра в SQL: формат UPPER_SNAKE (например CLAIM_ID)"
                              size="m"
                              autoComplete="off"
                              aria-label="Имя параметра в SQL-запросе"
                            />
                          </InputFieldOverflowTooltipWrap>
                        </div>
                        {!readOnly ? (
                          <div className="notification-constructor-params-remove-cell">
                            <Button
                              type="button"
                              variant="secondary"
                              color="error"
                              size="s"
                              className="notification-constructor-params-remove"
                              onClick={() => removeParameterRow(index)}
                              title="Удалить строку"
                              aria-label="Удалить строку параметра"
                              iconButton={<IconTrash aria-hidden />}
                            />
                          </div>
                        ) : null}
                      </div>
                    ))}
                    {!readOnly ? (
                      <Button
                        type="button"
                        variant="secondary"
                        color="brand"
                        size="s"
                        onClick={addParameterRow}
                        startIcon={<IconPlus aria-hidden />}
                      >
                        Добавить параметр
                      </Button>
                    ) : null}
                  </div>
                )}
              </div>
            ) : (
              <div
                ref={aqgJsonTabPanelRef}
                className="notification-constructor-params-tab-panel notification-constructor-params-tab-panel--flex notification-constructor-params-tab-panel--json"
              >
                <div
                  className="notification-constructor-params-json-body"
                  style={{
                    height: aqgJsonBodyDisplayHeightPx,
                    minHeight: AQG_JSON_BLOCK_HEIGHT_MIN,
                    maxHeight: aqgJsonBlockMaxPx != null ? aqgJsonBlockMaxPx : "100%"
                  }}
                >
                  <div className="notification-constructor-params-json-resize-host">
                    <InputFieldOverflowTooltipWrap useHoverCapture={readOnly} multiline>
                      <Input
                        multiline
                        rows={4}
                        className="notification-constructor-params-json-input-root"
                        readOnly={readOnly}
                        value={draft.parametersJson}
                        onChange={
                          readOnly ? undefined : (e) => setDraft((d) => ({ ...d, parametersJson: e.target.value }))
                        }
                        spellCheck={false}
                        aria-label="parameters_json вручную"
                        size="m"
                      />
                    </InputFieldOverflowTooltipWrap>
                  </div>
                </div>
                <button
                  type="button"
                  className="notification-constructor-params-json-splitter"
                  aria-label="Изменить высоту блока JSON"
                  title="Перетащите, чтобы изменить высоту блока"
                  onPointerDown={onAqgJsonBlockResizePointerDown}
                />
              </div>
            )}
          </div>
        </div>
    );

    const aqgSqlCol = (
      <div className="notification-constructor-params-sql-col notification-constructor-params-sql-col--sql">
        <div className="notification-constructor-sql-section">
          <div className="notification-constructor-sql-header">
            <h3 className="notification-constructor-sql-section-heading">
              Расчитанные параметры (SQL-запрос)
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
          <div
            className={`notification-constructor-sql-editor-shell${readOnly ? " notification-constructor-sql-editor-shell--readonly" : ""}`}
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
                {!readOnly && notificationSqlErrorLineTopPx != null ? (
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
                  readOnly={readOnly}
                  value={draft.sqlText}
                  spellCheck={false}
                  aria-label="SQL-запрос расчёта параметров"
                  onScroll={handleNotificationSqlEditorScroll}
                  onSelect={(event) => updateNotificationSqlActiveLineFromTarget(event.target)}
                  onKeyUp={(event) => updateNotificationSqlActiveLineFromTarget(event.target)}
                  onClick={(event) => updateNotificationSqlActiveLineFromTarget(event.target)}
                  onChange={
                    readOnly
                      ? undefined
                      : (event) => {
                          setSqlErrorLine(null);
                          setDraft((d) => ({ ...d, sqlText: event.target.value }));
                          updateNotificationSqlActiveLineFromTarget(event.target);
                        }
                  }
                />
              </div>
            </div>
          </div>
        </div>
    );

    return (
      <div className="notification-constructor-params-sql-scroll">
        <div ref={paramsSqlSplitTrackRef} className={splitClass} style={splitStyle}>
          {paramsSqlSplitStacked ? (
            <>
              {aqgParamsCol}
              {aqgSqlCol}
            </>
          ) : (
            <>
              {aqgParamsCol}
              <button
                type="button"
                className="notification-constructor-params-sql-splitter"
                aria-orientation="vertical"
                aria-label="Ширина колонок: параметры и SQL"
                title="Перетащите, чтобы изменить ширину колонок"
                onPointerDown={onParamsSqlSplitPointerDown}
              />
              {aqgSqlCol}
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
                    key={`aqg-col-${column.key}`}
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
                      <th
                        key={column.key}
                        className={[
                          CLAIMS_ISSUES_TABLE_HEAD_TH_CLASSNAME,
                          column.key === "isActive" ? "notification-aqg-list-col-is-active" : ""
                        ]
                          .filter(Boolean)
                          .join(" ")}
                      >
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
                    <th
                      key={`aqg-f-${column.key}`}
                      className={[
                        CLAIMS_ISSUES_TABLE_HEAD_TH_CLASSNAME,
                        column.key === "isActive" ? "notification-aqg-list-col-is-active" : ""
                      ]
                        .filter(Boolean)
                        .join(" ")}
                    >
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
                                    aria-label="Фильтр: активна"
                                  />
                                </div>
                          </div>
                        </div>
                      ) : column.key === "rowMode" ? (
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
                                options={ROW_MODE_OPTIONS}
                                value={Array.isArray(filters.rowMode) ? filters.rowMode : []}
                                onChange={(next) => handleFilterChange("rowMode", next)}
                                placeholder="Все"
                                searchable={false}
                                ariaLabel="Фильтр: режим строк"
                                menuMinWidthPx={360}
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
                      aqgInactiveRowHighlight.enabled &&
                      !isSelected &&
                      isAqgListRowInactive(row)
                        ? aqgInactiveRowHighlight.color
                        : undefined;
                    return (
                      <tr
                        key={rid || row.code}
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
                          if (column.key === "code") {
                            display = row.code ?? "—";
                          } else if (column.key === "name") {
                            display = row.name ?? "—";
                          } else if (column.key === "rowMode") {
                            display = rowModeLabel(row.rowMode);
                          } else if (column.key === "isActive") {
                            display = cellYesNo(row.isActive);
                          }
                          return (
                            <td
                              key={column.key}
                              className={column.key === "isActive" ? "notification-aqg-list-col-is-active" : undefined}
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
            <h2>{!draft.id ? "Новая группа" : "Группа SQL атрибутов"}</h2>
            <div className="employee-card-full-name employee-card-full-name-header notification-aqg-card-header-code">
              {draft.id ? (
                <EllipsisOverflowTooltip
                  text={String(draft.code ?? "").trim() || "—"}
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
          <div className="employee-card-panel-body notification-aqg-card-body notification-dep-card-panel-body">
            <NbCardFieldGridWidthProvider
              storageKey={NB_CARD_FIELD_GRID_STORAGE_KEYS.attributeQueryGroups}
              columns={3}
            >
              <div className="notification-dep-card-stack">
            {!cardEditMode && draft.id ? (
              <>
                <section className="employee-card-section notification-aqg-top-section notification-aqg-sql-group-readonly notification-dep-card-fields notification-dep-card-fields--readonly">
                  <div className="employee-card-section-header">
                    <h3>Свойства группы</h3>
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
                            label="Код"
                            value={draft.code || ""}
                            readOnly
                            size="m"
                            autoComplete="off"
                          />
                        </InputFieldOverflowTooltipWrap>
                      </div>
                      <div className="employee-card-param employee-card-param-span-two">
                        <InputFieldOverflowTooltipWrap useHoverCapture>
                          <Input
                            label="Наименование"
                            value={draft.name || ""}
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
                            label="Режим строк"
                            className="nb-simple-select--form-field"
                            value={normalizeRowMode(draft.rowMode)}
                            disabled
                            onChange={() => {}}
                            options={ROW_MODE_OPTIONS}
                            aria-label="Режим строк"
                          />
                        </SimpleSelectOverflowTooltipWrap>
                      </div>
                      <div className="employee-card-param">
                        <SimpleSelectOverflowTooltipWrap disabled>
                          <NbSimpleSelect
                            label="Активна"
                            className="nb-simple-select--form-field"
                            value={draft.isActive ? "true" : "false"}
                            disabled
                            onChange={() => {}}
                            options={IS_ACTIVE_OPTIONS}
                            aria-label="Активна"
                          />
                        </SimpleSelectOverflowTooltipWrap>
                      </div>
                    </div>
                  </div>
                </section>
                {renderAqgParamsSqlBlock(true)}
              </>
            ) : (
              <div className="employee-card-main-tab-content-edit-mode notification-aqg-card-edit-wrap notification-dep-card-edit-root">
                <section className="employee-card-section notification-aqg-top-section">
                  <div className="employee-card-section-header">
                    <h3>Свойства группы</h3>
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
                            label="Код"
                            value={draft.code}
                            onChange={(e) => setDraft((d) => ({ ...d, code: e.target.value }))}
                            size="m"
                            autoComplete="off"
                          />
                        </InputFieldOverflowTooltipWrap>
                      </div>
                      <div className="employee-card-param employee-card-param-span-two">
                        <InputFieldOverflowTooltipWrap>
                          <Input
                            label="Наименование"
                            value={draft.name}
                            onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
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
                            label="Режим строк"
                            className="nb-simple-select--form-field"
                            value={draft.rowMode}
                            onChange={(v) => setDraft((d) => ({ ...d, rowMode: v }))}
                            options={ROW_MODE_OPTIONS}
                          />
                        </SimpleSelectOverflowTooltipWrap>
                      </div>
                      <div className="employee-card-param">
                        <SimpleSelectOverflowTooltipWrap>
                          <NbSimpleSelect
                            label="Активна"
                            className="nb-simple-select--form-field"
                            value={draft.isActive ? "true" : "false"}
                            onChange={(v) =>
                              setDraft((d) => ({ ...d, isActive: v === "true" }))
                            }
                            options={IS_ACTIVE_OPTIONS}
                            aria-label="Активна"
                          />
                        </SimpleSelectOverflowTooltipWrap>
                      </div>
                    </div>
                  </div>
                </section>

                {renderAqgParamsSqlBlock(false)}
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
          <div className="modal" role="dialog" aria-modal="true" aria-label="Удаление группы SQL">
            <p className="result-message">
              Удалить группу SQL «{String(draft.code ?? "").trim() || "—"}»?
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
          const cleared = defaultAqgInactiveRowHighlight();
          setAqgInactiveRowHighlight(cleared);
          setAqgInactiveRowHighlightDraft(cleared);
        }}
        betweenListAndFooter={
          <div className="column-settings-status-colors">
            <h3 className="column-settings-status-colors__title">Цветовая дифференциация</h3>
            <div className="column-settings-status-colors__scroll">
              <div className="column-settings-status-colors__row">
                <div className="column-settings-status-colors__checkbox">
                  <Checkbox
                    id="nb-aqg-inactive-row-highlight"
                    checked={Boolean(aqgInactiveRowHighlightDraft?.enabled)}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setAqgInactiveRowHighlightDraft((prev) => ({
                        ...defaultAqgInactiveRowHighlight(),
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
                    /^#[0-9A-Fa-f]{6}$/.test(String(aqgInactiveRowHighlightDraft?.color ?? "").trim())
                      ? String(aqgInactiveRowHighlightDraft.color).trim()
                      : defaultAqgInactiveRowHighlight().color
                  }
                  onChange={(e) => {
                    const v = e.target.value;
                    setAqgInactiveRowHighlightDraft((prev) => ({
                      ...defaultAqgInactiveRowHighlight(),
                      ...prev,
                      color: v
                    }));
                  }}
                  disabled={!aqgInactiveRowHighlightDraft?.enabled}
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

export default NotificationAttributeQueryGroupsPage;
