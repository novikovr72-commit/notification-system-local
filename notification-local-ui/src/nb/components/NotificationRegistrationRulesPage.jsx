import { Box, Button, Checkbox, DatePicker, Input, Pagination, Typography } from "@nlmk/ds-2.0";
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
import NbSimpleSelect from "./NbSimpleSelect.jsx";
import NbFilterCheckboxMultiSelect from "./NbFilterCheckboxMultiSelect.jsx";
import FormListLoadingCell from "./FormListLoadingCell";
import GridTruncatedCell from "./GridTruncatedCell";
import NbCardFieldGridWidthProvider, { NB_CARD_FIELD_GRID_STORAGE_KEYS } from "./NbCardFieldGridWidthProvider.jsx";
import NbFilterLikeResetIconButton from "./NbFilterLikeResetIconButton.jsx";
import TableColumnSettingsPanel from "./TableColumnSettingsPanel";
import EllipsisOverflowTooltip, {
  InputFieldOverflowTooltipWrap,
  SimpleSelectOverflowTooltipWrap
} from "./EllipsisOverflowTooltip.jsx";
import RegistrationRuleConditionsPanel from "./RegistrationRuleConditionsPanel.jsx";
import { NB_CONSTRUCTOR_LIST_PATHS } from "../constructorListPaths.js";
import { MIN_COLUMN_WIDTH, fitListColumnsToTargetWidth, getListTableColumnAlignTargetWidth } from "../listColumnFit";
import { useNbListCardUrl } from "../useNbListCardUrl.js";
import {
  apiTimestampToFormStorage,
  dateToFormTimestampString,
  formatTimestampForDisplay,
  formTimestampStringToDate,
  TEMPLATE_VALID_TO_UNLIMITED
} from "../datetimeLocalTimestamp";
import { ncGet, ncSend } from "../notificationConstructorApi";

const LIST_COLUMNS = [
  { key: "code", title: "Код", sortField: "code" },
  { key: "eventTypeCode", title: "Тип события", sortField: "eventTypeCode" },
  { key: "priority", title: "Приоритет", sortField: "priority" },
  { key: "matchMode", title: "Режим", sortField: "matchMode" },
  { key: "templateId", title: "Шаблон", sortField: "templateId" },
  { key: "isActive", title: "Активно", sortField: "isActive" }
];

const COLUMN_KEYS_ORDER = LIST_COLUMNS.map((c) => c.key);
const COLUMN_KEYS_SET = new Set(COLUMN_KEYS_ORDER);
const RR_SORT_FIELDS = new Set(LIST_COLUMNS.map((c) => c.sortField).filter(Boolean));

const RR_FILTERS_STORAGE_KEY = "notification-rr-list.filters.v1";
const RR_WIDTHS_STORAGE_KEY = "notification-rr-list.column-widths.v1";
const RR_COLUMN_SETTINGS_KEY = "notification-rr-list.column-settings.v1";
const RR_SORT_STORAGE_KEY = "notification-rr-list.sort-rules.v1";
const RR_PAGE_SIZE_STORAGE_KEY = "notification-rr-list.page-size.v1";
const RR_CURRENT_PAGE_STORAGE_KEY = "notification-rr-list.current-page.v1";
const RR_INACTIVE_ROW_HIGHLIGHT_STORAGE_KEY = "notification-rr-list.inactive-row-highlight.v1";

const ALLOWED_RR_PAGE_SIZES = new Set([20, 30, 50, 100]);

const DEFAULT_WIDTHS = {
  code: 140,
  eventTypeCode: 180,
  priority: 96,
  matchMode: 120,
  templateId: 200,
  isActive: 100
};

const INITIAL_FILTERS = {
  code: "",
  eventTypeCode: [],
  priority: "",
  matchMode: [],
  templateId: [],
  isActive: ""
};

function normalizeStoredMultiFilter(raw) {
  if (Array.isArray(raw)) {
    const out = [];
    const seen = new Set();
    for (const x of raw) {
      const c = String(x ?? "").trim();
      if (c && !seen.has(c)) {
        seen.add(c);
        out.push(c);
      }
    }
    return out;
  }
  const s = String(raw ?? "").trim();
  return s ? [s] : [];
}

const IS_ACTIVE_OPTIONS = [
  { value: "true", label: "ДА" },
  { value: "false", label: "НЕТ" }
];

/** См. {@code NotificationRegistrationRuleConditionEvaluator}. */
const REGISTRATION_RULE_MATCH_MODE_OPTIONS = [
  { value: "ALWAYS", label: "ALWAYS — без проверки условий" },
  { value: "ALL_CONDITIONS", label: "ALL_CONDITIONS — по условиям (все, И)" },
  { value: "ANY_CONDITION", label: "ANY_CONDITION — по условиям (хотя бы одно, ИЛИ)" }
];

const REGISTRATION_RULE_MATCH_MODE_VALUES = new Set(
  REGISTRATION_RULE_MATCH_MODE_OPTIONS.map((o) => o.value)
);

function registrationRuleMatchModeSelectOptions(currentRaw) {
  const cur = String(currentRaw ?? "").trim();
  const out = [...REGISTRATION_RULE_MATCH_MODE_OPTIONS];
  if (cur && !REGISTRATION_RULE_MATCH_MODE_VALUES.has(cur)) {
    out.push({ value: cur, label: `${cur} (значение из БД)` });
  }
  return out;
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

function defaultRrInactiveRowHighlight() {
  return { enabled: false, color: "#ebecef" };
}

function normalizeRrInactiveRowHighlight(raw) {
  const base = defaultRrInactiveRowHighlight();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return base;
  }
  const enabled = Boolean(raw.enabled);
  const c = String(raw.color ?? "").trim();
  const color = /^#[0-9A-Fa-f]{6}$/.test(c) ? c : base.color;
  return { enabled, color };
}

function parseStoredRrInactiveRowHighlight() {
  return normalizeRrInactiveRowHighlight(parseStoredJson(RR_INACTIVE_ROW_HIGHLIGHT_STORAGE_KEY, null));
}

function isRrListRowInactive(row) {
  const v = row?.isActive ?? row?.is_active;
  if (v === false) {
    return true;
  }
  if (v === true) {
    return false;
  }
  return String(v).toLowerCase() === "false";
}

function parseStoredRrFilters() {
  const raw = parseStoredJson(RR_FILTERS_STORAGE_KEY, null);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...INITIAL_FILTERS };
  }
  const isActiveRaw = String(raw.isActive ?? "").trim();
  const isActive =
    isActiveRaw === "true" || isActiveRaw === "false" ? isActiveRaw : "";
  return {
    code: String(raw.code ?? ""),
    eventTypeCode: normalizeStoredMultiFilter(raw.eventTypeCode),
    priority: String(raw.priority ?? ""),
    matchMode: normalizeStoredMultiFilter(raw.matchMode),
    templateId: normalizeStoredMultiFilter(raw.templateId),
    isActive
  };
}

function parseStoredRrPageSize() {
  if (typeof window === "undefined") {
    return 30;
  }
  const n = Number.parseInt(String(window.localStorage.getItem(RR_PAGE_SIZE_STORAGE_KEY) ?? ""), 10);
  return ALLOWED_RR_PAGE_SIZES.has(n) ? n : 30;
}

function parseStoredRrCurrentPage() {
  if (typeof window === "undefined") {
    return 1;
  }
  const n = Number.parseInt(String(window.localStorage.getItem(RR_CURRENT_PAGE_STORAGE_KEY) ?? ""), 10);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
}

function parseStoredRrSortRules() {
  if (typeof window === "undefined") {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(RR_SORT_STORAGE_KEY);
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
      if (!RR_SORT_FIELDS.has(field) || (direction !== "ASC" && direction !== "DESC") || seen.has(field)) {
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
  const eventTypeCodes = Array.isArray(debounced.eventTypeCode) ? debounced.eventTypeCode : [];
  const priority = String(debounced.priority ?? "").trim();
  const matchModes = Array.isArray(debounced.matchMode) ? debounced.matchMode : [];
  const templateIds = Array.isArray(debounced.templateId) ? debounced.templateId : [];
  const isActive = String(debounced.isActive ?? "").trim();
  if (code) {
    p.set("code", code);
  }
  for (const c of eventTypeCodes) {
    const t = String(c ?? "").trim();
    if (t) {
      p.append("eventTypeCode", t);
    }
  }
  if (priority) {
    p.set("priority", priority);
  }
  for (const m of matchModes) {
    const t = String(m ?? "").trim();
    if (t) {
      p.append("matchMode", t);
    }
  }
  for (const tid of templateIds) {
    const t = String(tid ?? "").trim();
    if (t) {
      p.append("templateId", t);
    }
  }
  if (isActive === "true" || isActive === "false") {
    p.set("isActive", isActive);
  }
  if (Array.isArray(sortRules) && sortRules.length > 0) {
    p.set("sort", JSON.stringify(sortRules));
  }
  return `/registration-rules?${p.toString()}`;
}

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

function normalizeEventTypeOptions(rawItems) {
  if (!Array.isArray(rawItems)) {
    return [];
  }
  const out = [];
  for (const row of rawItems) {
    const code = String(row?.code ?? "").trim();
    if (!code) {
      continue;
    }
    const name = String(row?.name ?? "").trim() || code;
    out.push({ code, name });
  }
  return out;
}

const emptyDraft = () => ({
  id: "",
  code: "",
  eventTypeCode: "",
  priority: 0,
  isActive: true,
  matchMode: "ALWAYS",
  conditionsJson: "[]",
  templateId: "",
  validFrom: "",
  validTo: ""
});

const NotificationRegistrationRulesPage = forwardRef(function NotificationRegistrationRulesPage(
  { apiBaseUrl, isDarkThemeEnabled = false, showSystemErrorToast = () => {}, showSystemSuccessToast = () => {} },
  ref
) {
  const tableWrapperRef = useRef(null);
  const mainBlockRef = useRef(null);
  const bottomControlsRef = useRef(null);
  const columnResizeRef = useRef(null);
  const columnWidthsRef = useRef({});

  const [filters, setFilters] = useState(() => parseStoredRrFilters());
  const [debouncedFilters, setDebouncedFilters] = useState(() => parseStoredRrFilters());
  const [sortRules, setSortRules] = useState(() => parseStoredRrSortRules());
  const [columnWidths, setColumnWidths] = useState(() => {
    const stored = parseStoredJson(RR_WIDTHS_STORAGE_KEY, null);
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
    normalizeColumnSettingsOrder(parseStoredJson(RR_COLUMN_SETTINGS_KEY, null))
  );
  const [isColumnSettingsOpen, setIsColumnSettingsOpen] = useState(false);
  const [rrInactiveRowHighlight, setRrInactiveRowHighlight] = useState(() =>
    parseStoredRrInactiveRowHighlight()
  );
  const [rrInactiveRowHighlightDraft, setRrInactiveRowHighlightDraft] = useState(() =>
    parseStoredRrInactiveRowHighlight()
  );

  const [currentPage, setCurrentPage] = useState(() => parseStoredRrCurrentPage());
  const [pageSize, setPageSize] = useState(() => parseStoredRrPageSize());
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [listLayoutTransitionsOn, setListLayoutTransitionsOn] = useState(false);

  const [selectedListRowId, setSelectedListRowId] = useState(null);
  const [cardOpen, setCardOpen] = useState(false);
  const [cardEditMode, setCardEditMode] = useState(false);
  const [draft, setDraft] = useState(emptyDraft);
  const [saving, setSaving] = useState(false);
  const [templateOptions, setTemplateOptions] = useState([]);
  const [eventTypeOptions, setEventTypeOptions] = useState([]);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

  const templateLabelById = useMemo(() => {
    const m = new Map();
    for (const t of templateOptions) {
      if (t?.id) {
        m.set(String(t.id), `${t.code ?? ""} (${t.eventTypeCode ?? ""})`.trim() || String(t.id));
      }
    }
    return m;
  }, [templateOptions]);

  const eventTypeMetaByCode = useMemo(() => {
    const m = new Map();
    for (const o of eventTypeOptions) {
      const c = String(o?.code ?? "").trim();
      if (c) {
        m.set(c, o);
      }
    }
    return m;
  }, [eventTypeOptions]);

  const eventTypeReadonlyDisplay = useMemo(() => {
    const c = String(draft.eventTypeCode ?? "").trim();
    if (!c) {
      return "";
    }
    const o = eventTypeMetaByCode.get(c);
    const n = o ? String(o.name ?? "").trim() : "";
    return n ? `${c} — ${n}` : c;
  }, [draft.eventTypeCode, eventTypeMetaByCode]);

  const eventTypeSelectOptions = useMemo(() => {
    const opts = eventTypeOptions.map((o) => {
      const code = String(o.code ?? "").trim();
      const name = String(o.name ?? "").trim();
      const label = name && name !== code ? `${code} (${name})` : code;
      return { value: code, label };
    });
    const cur = String(draft.eventTypeCode ?? "").trim();
    if (cur && !opts.some((x) => x.value === cur)) {
      return [{ value: cur, label: `${cur} (нет в справочнике)` }, ...opts];
    }
    return opts;
  }, [eventTypeOptions, draft.eventTypeCode]);

  const rrEventTypeMultiFilterOptions = useMemo(() => {
    const rows = eventTypeOptions.map((o) => {
      const code = String(o.code ?? "").trim();
      const name = String(o.name ?? "").trim() || code;
      return { value: code, label: `${name} — ${code}` };
    });
    const seen = new Set(rows.map((r) => r.value));
    const sel = Array.isArray(filters.eventTypeCode) ? filters.eventTypeCode : [];
    for (const c of sel) {
      const code = String(c ?? "").trim();
      if (code && !seen.has(code)) {
        seen.add(code);
        rows.push({ value: code, label: `${code} (нет в справочнике)` });
      }
    }
    return rows;
  }, [eventTypeOptions, filters.eventTypeCode]);

  const rrMatchModeMultiFilterOptions = useMemo(() => {
    const rows = REGISTRATION_RULE_MATCH_MODE_OPTIONS.map((o) => ({
      value: o.value,
      label: o.label
    }));
    const seen = new Set(rows.map((r) => r.value));
    const sel = Array.isArray(filters.matchMode) ? filters.matchMode : [];
    for (const c of sel) {
      const v = String(c ?? "").trim();
      if (v && !seen.has(v)) {
        seen.add(v);
        rows.push({ value: v, label: `${v} (значение из БД)` });
      }
    }
    return rows;
  }, [filters.matchMode]);

  const rrTemplateMultiFilterOptions = useMemo(() => {
    const rows = [];
    const seen = new Set();
    for (const t of templateOptions) {
      const id = String(t?.id ?? "").trim();
      if (!id || seen.has(id)) {
        continue;
      }
      seen.add(id);
      const code = String(t?.code ?? "").trim();
      const etc = String(t?.eventTypeCode ?? t?.event_type_code ?? "").trim();
      const name = String(t?.name ?? "").trim();
      const label =
        code && name
          ? `${code} — ${name}${etc ? ` (${etc})` : ""}`
          : code || name || id;
      rows.push({ value: id, label });
    }
    const sel = Array.isArray(filters.templateId) ? filters.templateId : [];
    for (const raw of sel) {
      const id = String(raw ?? "").trim();
      if (id && !seen.has(id)) {
        seen.add(id);
        rows.push({ value: id, label: `${id} (нет в списке)` });
      }
    }
    return rows;
  }, [templateOptions, filters.templateId]);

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
    safeLocalStorageSetItem(RR_FILTERS_STORAGE_KEY, JSON.stringify(filters));
  }, [filters]);

  useEffect(() => {
    safeLocalStorageSetItem(RR_WIDTHS_STORAGE_KEY, JSON.stringify(columnWidths));
  }, [columnWidths]);

  useEffect(() => {
    safeLocalStorageSetItem(RR_COLUMN_SETTINGS_KEY, JSON.stringify(columnSettings));
  }, [columnSettings]);

  useEffect(() => {
    safeLocalStorageSetItem(
      RR_INACTIVE_ROW_HIGHLIGHT_STORAGE_KEY,
      JSON.stringify(rrInactiveRowHighlight)
    );
  }, [rrInactiveRowHighlight]);

  useEffect(() => {
    safeLocalStorageSetItem(RR_SORT_STORAGE_KEY, JSON.stringify(sortRules));
  }, [sortRules]);

  useEffect(() => {
    safeLocalStorageSetItem(RR_PAGE_SIZE_STORAGE_KEY, String(pageSize));
  }, [pageSize]);

  useEffect(() => {
    safeLocalStorageSetItem(RR_CURRENT_PAGE_STORAGE_KEY, String(currentPage));
  }, [currentPage]);

  useEffect(() => {
    setColumnSettings((prev) => normalizeColumnSettingsOrder(prev));
  }, []);

  const loadOptions = useCallback(async () => {
    try {
      const data = await ncGet(apiBaseUrl, "/options/templates");
      setTemplateOptions(Array.isArray(data.items) ? data.items : []);
    } catch {
      setTemplateOptions([]);
    }
  }, [apiBaseUrl]);

  const loadEventTypeOptions = useCallback(async () => {
    try {
      const data = await ncGet(apiBaseUrl, "/options/event-types");
      setEventTypeOptions(normalizeEventTypeOptions(data.items));
    } catch {
      setEventTypeOptions([]);
    }
  }, [apiBaseUrl]);

  useEffect(() => {
    void loadOptions();
  }, [loadOptions]);

  useEffect(() => {
    void loadEventTypeOptions();
  }, [loadEventTypeOptions]);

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

  const handleOpenColumnSettings = useCallback(() => {
    setRrInactiveRowHighlightDraft({ ...rrInactiveRowHighlight });
    setIsColumnSettingsOpen(true);
  }, [rrInactiveRowHighlight]);

  const handleApplyColumnSettings = useCallback(
    (draftSettings) => {
      setColumnSettings(draftSettings.map((item) => ({ ...item })));
      setRrInactiveRowHighlight(normalizeRrInactiveRowHighlight(rrInactiveRowHighlightDraft));
      setIsColumnSettingsOpen(false);
    },
    [rrInactiveRowHighlightDraft]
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
    const validFromRaw = pickApiField(item, ["validFrom", "valid_from"], "");
    const validToRaw = pickApiField(item, ["validTo", "valid_to"], "");
    setDraft({
      id: String(item.id || ""),
      code: String(item.code ?? ""),
      eventTypeCode: String(pickApiField(item, ["eventTypeCode", "event_type_code"], "")),
      priority: Number(item.priority) || 0,
      isActive: (item.isActive ?? item.is_active) !== false,
      matchMode: String(item.matchMode ?? item.match_mode ?? "ALWAYS"),
      conditionsJson: String(item.conditionsJson ?? item.conditions_json ?? "[]"),
      templateId: String(pickApiField(item, ["templateId", "template_id"], "")),
      validFrom: apiTimestampToFormStorage(validFromRaw),
      validTo: apiTimestampToFormStorage(validToRaw)
    });
  }, []);

  const fetchAndOpenCard = useCallback(
    async (row) => {
      if (!row?.id) {
        return;
      }
      try {
        const data = await ncGet(apiBaseUrl, `/registration-rules/${row.id}`);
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
    listPath: NB_CONSTRUCTOR_LIST_PATHS.registrationRules,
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

  const onSave = useCallback(async () => {
    setSaving(true);
    try {
      const payload = {
        code: draft.code.trim(),
        eventTypeCode: draft.eventTypeCode.trim(),
        priority: Number(draft.priority) || 0,
        isActive: draft.isActive,
        matchMode: draft.matchMode.trim() || "ALWAYS",
        conditionsJson: draft.conditionsJson.trim() || "[]",
        templateId: draft.templateId.trim(),
        validFrom: draft.validFrom.trim() || null,
        validTo: draft.validTo.trim() || null
      };
      if (draft.id) {
        await ncSend(apiBaseUrl, `/registration-rules/${draft.id}`, "PUT", payload);
        showSystemSuccessToast("Сохранено");
        setCardEditMode(false);
      } else {
        const out = await ncSend(apiBaseUrl, "/registration-rules", "POST", payload);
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
  }, [apiBaseUrl, draft, load, replaceWithId, showSystemErrorToast, showSystemSuccessToast]);

  const openDeleteConfirm = useCallback(() => {
    if (!draft.id) {
      return;
    }
    setDeleteConfirmOpen(true);
  }, [draft.id]);

  const closeDeleteConfirm = useCallback(() => {
    setDeleteConfirmOpen(false);
  }, []);

  const confirmDeleteRule = useCallback(async () => {
    const id = draft.id ? String(draft.id).trim() : "";
    setDeleteConfirmOpen(false);
    if (!id) {
      return;
    }
    setSaving(true);
    try {
      await ncSend(apiBaseUrl, `/registration-rules/${id}`, "DELETE");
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
                    key={`rr-col-${column.key}`}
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
                    <th key={`rr-f-${column.key}`} className={CLAIMS_ISSUES_TABLE_HEAD_TH_CLASSNAME}>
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
                                aria-label="Фильтр: активно"
                              />
                            </div>
                          </div>
                        </div>
                      ) : column.key === "eventTypeCode" ? (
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
                                className="nb-rr-filter-checkbox-multi"
                                options={rrEventTypeMultiFilterOptions}
                                value={Array.isArray(filters.eventTypeCode) ? filters.eventTypeCode : []}
                                onChange={(next) => handleFilterChange("eventTypeCode", next)}
                                placeholder="Все"
                                searchable
                                ariaLabel="Фильтр: тип события"
                                menuMinWidthPx={320}
                              />
                            </div>
                          </div>
                        </div>
                      ) : column.key === "matchMode" ? (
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
                                className="nb-rr-filter-checkbox-multi"
                                options={rrMatchModeMultiFilterOptions}
                                value={Array.isArray(filters.matchMode) ? filters.matchMode : []}
                                onChange={(next) => handleFilterChange("matchMode", next)}
                                placeholder="Все"
                                searchable
                                ariaLabel="Фильтр: режим"
                                menuMinWidthPx={360}
                              />
                            </div>
                          </div>
                        </div>
                      ) : column.key === "templateId" ? (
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
                                className="nb-rr-filter-checkbox-multi"
                                options={rrTemplateMultiFilterOptions}
                                value={Array.isArray(filters.templateId) ? filters.templateId : []}
                                onChange={(next) => handleFilterChange("templateId", next)}
                                placeholder="Все"
                                searchable
                                ariaLabel="Фильтр: шаблон"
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
                      rrInactiveRowHighlight.enabled &&
                      !isSelected &&
                      isRrListRowInactive(row)
                        ? rrInactiveRowHighlight.color
                        : undefined;
                    const tid = String(row.templateId ?? "").trim();
                    const tplLabel = tid ? templateLabelById.get(tid) || tid : "—";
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
                          } else if (column.key === "eventTypeCode") {
                            display = row.eventTypeCode ?? "—";
                          } else if (column.key === "priority") {
                            display = row.priority != null && row.priority !== "" ? String(row.priority) : "—";
                          } else if (column.key === "matchMode") {
                            display = String(row.matchMode ?? "").trim() || "—";
                          } else if (column.key === "templateId") {
                            display = tplLabel;
                          } else if (column.key === "isActive") {
                            display = cellYesNo(row.isActive);
                          }
                          return (
                            <td key={column.key}>
                              {column.key === "isActive" ? (
                                <div
                                  style={{
                                    display: "flex",
                                    justifyContent: "center",
                                    alignItems: "center",
                                    width: "100%"
                                  }}
                                >
                                  <GridTruncatedCell displayText={display} />
                                </div>
                              ) : (
                                <GridTruncatedCell displayText={display} />
                              )}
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
            <h2>{!draft.id ? "Новое правило" : "Правило регистрации"}</h2>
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
          <div className="employee-card-panel-body notification-aqg-card-body notification-dep-card-panel-body notification-dep-card-panel-body--constructor-float-labels">
            <NbCardFieldGridWidthProvider
              storageKey={NB_CARD_FIELD_GRID_STORAGE_KEYS.registrationRules}
              columns={3}
            >
              <div className="notification-dep-card-stack notification-rr-registration-card-stack">
            {!cardEditMode && draft.id ? (
              <>
                <section className="employee-card-section notification-aqg-top-section notification-aqg-sql-group-readonly notification-dep-card-fields notification-dep-card-fields--readonly">
                  <div className="employee-card-section-header">
                    <h3>Свойства правила</h3>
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
                            label="Тип события"
                            value={eventTypeReadonlyDisplay || "—"}
                            readOnly
                            size="m"
                            autoComplete="off"
                          />
                        </InputFieldOverflowTooltipWrap>
                      </div>
                    </div>
                    <div className="employee-card-params-row">
                      <div className="employee-card-param employee-card-param-span-two">
                        <InputFieldOverflowTooltipWrap useHoverCapture>
                          <Input
                            label="Шаблон"
                            value={
                              draft.templateId
                                ? templateLabelById.get(String(draft.templateId).trim()) ||
                                  String(draft.templateId)
                                : ""
                            }
                            readOnly
                            size="m"
                            autoComplete="off"
                          />
                        </InputFieldOverflowTooltipWrap>
                      </div>
                    </div>
                    <div className="employee-card-params-row">
                      <div className="employee-card-param">
                        <InputFieldOverflowTooltipWrap useHoverCapture>
                          <Input
                            label="Приоритет"
                            value={
                              draft.priority != null && draft.priority !== ""
                                ? String(draft.priority)
                                : ""
                            }
                            readOnly
                            size="m"
                            autoComplete="off"
                          />
                        </InputFieldOverflowTooltipWrap>
                      </div>
                      <div className="employee-card-param">
                        <SimpleSelectOverflowTooltipWrap disabled>
                          <NbSimpleSelect
                            label="Режим сопоставления"
                            className="nb-simple-select--form-field"
                            value={String(draft.matchMode ?? "ALWAYS").trim() || "ALWAYS"}
                            disabled
                            onChange={() => {}}
                            options={registrationRuleMatchModeSelectOptions(draft.matchMode)}
                            aria-label="Режим сопоставления"
                          />
                        </SimpleSelectOverflowTooltipWrap>
                      </div>
                      <div className="employee-card-param">
                        <SimpleSelectOverflowTooltipWrap disabled>
                          <NbSimpleSelect
                            label="Активно"
                            className="nb-simple-select--form-field"
                            value={draft.isActive ? "true" : "false"}
                            disabled
                            onChange={() => {}}
                            options={IS_ACTIVE_OPTIONS}
                            aria-label="Активно"
                          />
                        </SimpleSelectOverflowTooltipWrap>
                      </div>
                    </div>
                    <div className="employee-card-params-row">
                      <div className="employee-card-param">
                        <InputFieldOverflowTooltipWrap useHoverCapture>
                          <Input
                            label="Действует с"
                            value={
                              draft.validFrom ? formatTimestampForDisplay(draft.validFrom) : "—"
                            }
                            readOnly
                            size="m"
                            autoComplete="off"
                          />
                        </InputFieldOverflowTooltipWrap>
                      </div>
                      <div className="employee-card-param">
                        <InputFieldOverflowTooltipWrap useHoverCapture>
                          <Input
                            label="Действует по"
                            value={
                              draft.validTo?.trim()
                                ? formatTimestampForDisplay(draft.validTo)
                                : TEMPLATE_VALID_TO_UNLIMITED
                            }
                            readOnly
                            size="m"
                            autoComplete="off"
                          />
                        </InputFieldOverflowTooltipWrap>
                      </div>
                    </div>
                    <div className="employee-card-params-row">
                      <div className="employee-card-param employee-card-param-span-full-row notification-rr-conditions-cell">
                        <RegistrationRuleConditionsPanel
                          value={draft.conditionsJson || "[]"}
                          onChange={() => {}}
                          readOnly
                          isDarkThemeEnabled={isDarkThemeEnabled}
                          apiBaseUrl={apiBaseUrl}
                          showSystemErrorToast={showSystemErrorToast}
                        />
                      </div>
                    </div>
                  </div>
                </section>
              </>
            ) : (
              <div className="employee-card-main-tab-content-edit-mode notification-aqg-card-edit-wrap notification-dep-card-edit-root">
                <section className="employee-card-section notification-aqg-top-section">
                  <div className="employee-card-section-header">
                    <h3>Свойства правила</h3>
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
                            disabled={Boolean(draft.id)}
                            size="m"
                            autoComplete="off"
                          />
                        </InputFieldOverflowTooltipWrap>
                      </div>
                      <div className="employee-card-param employee-card-param-span-two">
                        <SimpleSelectOverflowTooltipWrap>
                          <NbSimpleSelect
                            label="Тип события"
                            className="nb-simple-select--form-field"
                            value={draft.eventTypeCode}
                            onChange={(v) => setDraft((d) => ({ ...d, eventTypeCode: v }))}
                            placeholder="Выберите тип"
                            options={eventTypeSelectOptions}
                            aria-label="Тип события"
                          />
                        </SimpleSelectOverflowTooltipWrap>
                      </div>
                    </div>
                    <div className="employee-card-params-row">
                      <div className="employee-card-param employee-card-param-span-two">
                        <SimpleSelectOverflowTooltipWrap>
                          <NbSimpleSelect
                            label="Шаблон"
                            className="nb-simple-select--form-field"
                            value={draft.templateId}
                            onChange={(v) => setDraft((d) => ({ ...d, templateId: v }))}
                            placeholder="Выберите шаблон"
                            options={templateOptions.map((t) => ({
                              value: t.id,
                              label: `${t.code} (${t.eventTypeCode})`
                            }))}
                            aria-label="Шаблон"
                          />
                        </SimpleSelectOverflowTooltipWrap>
                      </div>
                    </div>
                    <div className="employee-card-params-row">
                      <div className="employee-card-param">
                        <InputFieldOverflowTooltipWrap>
                          <Input
                            label="Приоритет"
                            type="number"
                            value={draft.priority}
                            onChange={(e) => setDraft((d) => ({ ...d, priority: e.target.value }))}
                            size="m"
                          />
                        </InputFieldOverflowTooltipWrap>
                      </div>
                      <div className="employee-card-param">
                        <SimpleSelectOverflowTooltipWrap>
                          <NbSimpleSelect
                            label="Режим сопоставления"
                            className="nb-simple-select--form-field"
                            value={String(draft.matchMode ?? "ALWAYS").trim() || "ALWAYS"}
                            onChange={(v) =>
                              setDraft((d) => ({ ...d, matchMode: v || "ALWAYS" }))
                            }
                            options={registrationRuleMatchModeSelectOptions(draft.matchMode)}
                            aria-label="Режим сопоставления"
                          />
                        </SimpleSelectOverflowTooltipWrap>
                      </div>
                      <div className="employee-card-param">
                        <SimpleSelectOverflowTooltipWrap>
                          <NbSimpleSelect
                            label="Активно"
                            className="nb-simple-select--form-field"
                            value={draft.isActive ? "true" : "false"}
                            onChange={(v) => setDraft((d) => ({ ...d, isActive: v === "true" }))}
                            options={IS_ACTIVE_OPTIONS}
                            aria-label="Активно"
                          />
                        </SimpleSelectOverflowTooltipWrap>
                      </div>
                    </div>
                    <div className="employee-card-params-row">
                      <div className="employee-card-param notification-template-datetime-field">
                        <DatePicker
                          className="notification-template-datetime-picker"
                          type="seconds"
                          level="day"
                          locale="ru"
                          size="m"
                          label="Действует с"
                          value={formTimestampStringToDate(draft.validFrom)}
                          onChange={(d) =>
                            setDraft((prev) => ({
                              ...prev,
                              validFrom: d ? dateToFormTimestampString(d) : ""
                            }))
                          }
                          withPortal
                          portalContainerId="root"
                          aria-label="Действует с"
                        />
                      </div>
                      <div className="employee-card-param notification-template-datetime-field">
                        <DatePicker
                          className="notification-template-datetime-picker"
                          type="seconds"
                          level="day"
                          locale="ru"
                          size="m"
                          label="Действует по"
                          value={formTimestampStringToDate(draft.validTo)}
                          onChange={(d) =>
                            setDraft((prev) => ({
                              ...prev,
                              validTo: d ? dateToFormTimestampString(d) : ""
                            }))
                          }
                          reset={Boolean(String(draft.validTo ?? "").trim())}
                          onReset={() => setDraft((prev) => ({ ...prev, validTo: "" }))}
                          withPortal
                          portalContainerId="root"
                          aria-label="Действует по"
                        />
                      </div>
                    </div>
                    <div className="employee-card-params-row">
                      <div className="employee-card-param employee-card-param-span-full-row notification-rr-conditions-cell">
                        <RegistrationRuleConditionsPanel
                          value={draft.conditionsJson || "[]"}
                          onChange={(next) => setDraft((d) => ({ ...d, conditionsJson: next }))}
                          readOnly={false}
                          isDarkThemeEnabled={isDarkThemeEnabled}
                          apiBaseUrl={apiBaseUrl}
                          showSystemErrorToast={showSystemErrorToast}
                        />
                      </div>
                    </div>
                  </div>
                </section>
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
          <div className="modal" role="dialog" aria-modal="true" aria-label="Удаление правила">
            <p className="result-message">
              Удалить правило «{String(draft.code ?? "").trim() || "—"}»?
            </p>
            <p className="result-message">Операция необратима.</p>
            <div className="confirm-actions" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <Button
                type="button"
                variant="primary"
                color="error"
                size="m"
                onClick={() => void confirmDeleteRule()}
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
          const cleared = defaultRrInactiveRowHighlight();
          setRrInactiveRowHighlight(cleared);
          setRrInactiveRowHighlightDraft(cleared);
        }}
        betweenListAndFooter={
          <div className="column-settings-status-colors">
            <h3 className="column-settings-status-colors__title">Цветовая дифференциация</h3>
            <div className="column-settings-status-colors__scroll">
              <div className="column-settings-status-colors__row">
                <div className="column-settings-status-colors__checkbox">
                  <Checkbox
                    id="nb-rr-inactive-row-highlight"
                    checked={Boolean(rrInactiveRowHighlightDraft?.enabled)}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setRrInactiveRowHighlightDraft((prev) => ({
                        ...defaultRrInactiveRowHighlight(),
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
                    /^#[0-9A-Fa-f]{6}$/.test(String(rrInactiveRowHighlightDraft?.color ?? "").trim())
                      ? String(rrInactiveRowHighlightDraft.color).trim()
                      : defaultRrInactiveRowHighlight().color
                  }
                  onChange={(e) => {
                    const v = e.target.value;
                    setRrInactiveRowHighlightDraft((prev) => ({
                      ...defaultRrInactiveRowHighlight(),
                      ...prev,
                      color: v
                    }));
                  }}
                  disabled={!rrInactiveRowHighlightDraft?.enabled}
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

export default NotificationRegistrationRulesPage;
