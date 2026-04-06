import { Box, Button, Input, Pagination, Typography } from "@nlmk/ds-2.0";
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
import {
  CLAIMS_ISSUES_TABLE_HEAD_TH_CLASSNAME,
  NB_TABLE_HEAD_CONTENT_CLASSNAME
} from "../claimsTableHeadClassName";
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
import { ncGet, ncSend } from "../notificationConstructorApi";

const LIST_COLUMNS = [
  { key: "code", title: "Код термина", sortField: "code" },
  { key: "description", title: "Описание термина", sortField: "description" }
];

const COLUMN_KEYS_ORDER = LIST_COLUMNS.map((c) => c.key);
const COLUMN_KEYS_SET = new Set(COLUMN_KEYS_ORDER);
const NT_SORT_FIELDS = new Set(LIST_COLUMNS.map((c) => c.sortField).filter(Boolean));

const NT_FILTERS_STORAGE_KEY = "notification-terms-list.filters.v1";
const NT_WIDTHS_STORAGE_KEY = "notification-terms-list.column-widths.v1";
const NT_COLUMN_SETTINGS_KEY = "notification-terms-list.column-settings.v1";
const NT_SORT_STORAGE_KEY = "notification-terms-list.sort-rules.v1";
const NT_PAGE_SIZE_STORAGE_KEY = "notification-terms-list.page-size.v1";
const NT_CURRENT_PAGE_STORAGE_KEY = "notification-terms-list.current-page.v1";

const ALLOWED_PAGE_SIZES = new Set([20, 30, 50, 100]);

const DEFAULT_WIDTHS = { code: 200, description: 400 };

const INITIAL_FILTERS = { code: "", description: "" };

/** Две таблицы: отдельный colgroup на каждую. */
function TermsListColgroup({ columns, columnWidths }) {
  return (
    <colgroup>
      {columns.map((column) => {
        const w = Number(columnWidths[column.key] ?? DEFAULT_WIDTHS[column.key]) || MIN_COLUMN_WIDTH;
        return (
          <col
            key={`nt-cg-${column.key}`}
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

function parseStoredFilters() {
    const raw = parseStoredJson(NT_FILTERS_STORAGE_KEY, null);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...INITIAL_FILTERS };
  }
  return {
    code: String(raw.code ?? ""),
    description: String(raw.description ?? "")
  };
}

function parseStoredPageSize() {
  if (typeof window === "undefined") {
    return 30;
  }
  const n = Number.parseInt(String(window.localStorage.getItem(NT_PAGE_SIZE_STORAGE_KEY) ?? ""), 10);
  return ALLOWED_PAGE_SIZES.has(n) ? n : 30;
}

function parseStoredCurrentPage() {
  if (typeof window === "undefined") {
    return 1;
  }
  const n = Number.parseInt(String(window.localStorage.getItem(NT_CURRENT_PAGE_STORAGE_KEY) ?? ""), 10);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
}

function parseStoredSortRules() {
  if (typeof window === "undefined") {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(NT_SORT_STORAGE_KEY);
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
      if (!NT_SORT_FIELDS.has(field) || (direction !== "ASC" && direction !== "DESC") || seen.has(field)) {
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
  const description = String(debounced.description ?? "").trim();
  if (code) {
    p.set("code", code);
  }
  if (description) {
    p.set("description", description);
  }
  if (Array.isArray(sortRules) && sortRules.length > 0) {
    p.set("sort", JSON.stringify(sortRules));
  }
  return `/notification-terms?${p.toString()}`;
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

const emptyDraft = () => ({ id: "", code: "", description: "" });

const NotificationTermsPage = forwardRef(function NotificationTermsPage(
  { apiBaseUrl, isDarkThemeEnabled = false, showSystemErrorToast = () => {}, showSystemSuccessToast = () => {} },
  ref
) {
  const tableWrapperRef = useRef(null);
  /** Вертикальный скролл тела списка (split). */
  const tableScrollRef = useRef(null);
  /** Горизонтальный скролл head+body при узкой колонке. */
  const etListTableOuterXRef = useRef(null);
  const mainBlockRef = useRef(null);
  const bottomControlsRef = useRef(null);
  const columnResizeRef = useRef(null);
  const columnWidthsRef = useRef({});

  const [filters, setFilters] = useState(() => parseStoredFilters());
  const [debouncedFilters, setDebouncedFilters] = useState(() => parseStoredFilters());
  const [sortRules, setSortRules] = useState(() => parseStoredSortRules());
  const [columnWidths, setColumnWidths] = useState(() => {
    const stored = parseStoredJson(NT_WIDTHS_STORAGE_KEY, null);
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
    normalizeColumnSettingsOrder(parseStoredJson(NT_COLUMN_SETTINGS_KEY, null))
  );
  const [isColumnSettingsOpen, setIsColumnSettingsOpen] = useState(false);

  const [currentPage, setCurrentPage] = useState(() => parseStoredCurrentPage());
  const [pageSize, setPageSize] = useState(() => parseStoredPageSize());
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [listLayoutTransitionsOn, setListLayoutTransitionsOn] = useState(false);

  const [selectedListRowId, setSelectedListRowId] = useState(null);
  const [cardOpen, setCardOpen] = useState(false);
  const [cardEditMode, setCardEditMode] = useState(false);
  const [draft, setDraft] = useState(emptyDraft);
  const [saving, setSaving] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

  const themeClass = isDarkThemeEnabled ? " dark" : "";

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
    safeLocalStorageSetItem(NT_FILTERS_STORAGE_KEY, JSON.stringify(filters));
  }, [filters]);

  useEffect(() => {
    safeLocalStorageSetItem(NT_WIDTHS_STORAGE_KEY, JSON.stringify(columnWidths));
  }, [columnWidths]);

  useEffect(() => {
    safeLocalStorageSetItem(NT_COLUMN_SETTINGS_KEY, JSON.stringify(columnSettings));
  }, [columnSettings]);

  useEffect(() => {
    safeLocalStorageSetItem(NT_SORT_STORAGE_KEY, JSON.stringify(sortRules));
  }, [sortRules]);

  useEffect(() => {
    safeLocalStorageSetItem(NT_PAGE_SIZE_STORAGE_KEY, String(pageSize));
  }, [pageSize]);

  useEffect(() => {
    safeLocalStorageSetItem(NT_CURRENT_PAGE_STORAGE_KEY, String(currentPage));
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
    const totalPages = Math.max(1, Math.ceil(totalCount / Math.max(1, pageSize)));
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

  const totalPages = useMemo(
    () => Math.max(1, Math.ceil(totalCount / Math.max(1, pageSize))),
    [totalCount, pageSize]
  );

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
      const rawTotal = pickApiField(data, ["totalCount", "total_count"], 0);
      setTotalCount(Number(rawTotal) || 0);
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
    setIsColumnSettingsOpen(true);
  }, []);

  const handleApplyColumnSettings = (draftSettings) => {
    setColumnSettings(draftSettings.map((item) => ({ ...item })));
    setIsColumnSettingsOpen(false);
  };

  const tableWidthPx = useMemo(() => {
    return visibleDataColumns.reduce(
      (sum, col) => sum + (columnWidths[col.key] ?? DEFAULT_WIDTHS[col.key] ?? MIN_COLUMN_WIDTH),
      0
    );
  }, [columnWidths, visibleDataColumns]);

  const etTableInlineStyle = useMemo(
    () => ({
      width: `${tableWidthPx}px`,
      minWidth: `${tableWidthPx}px`,
      maxWidth: `${tableWidthPx}px`
    }),
    [tableWidthPx]
  );

  const etListSplitInnerStyle = useMemo(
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

  const handleAlignColumns = useCallback(() => {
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
    const outerX = etListTableOuterXRef.current;
    if (outerX) {
      outerX.scrollLeft = 0;
    }
    const scrollInner = tableScrollRef.current;
    if (scrollInner) {
      scrollInner.scrollLeft = 0;
    }
    wrapper.scrollLeft = 0;
  }, []);

  const applyDraftFromItem = useCallback((item) => {
    setDraft({
      id: String(item.id || ""),
      code: String(pickApiField(item, ["code"], "") ?? ""),
      description: String(pickApiField(item, ["description"], "") ?? "")
    });
  }, []);

  const fetchAndOpenCard = useCallback(
    async (row) => {
      if (!row?.id) {
        return;
      }
      try {
        const data = await ncGet(apiBaseUrl, `/notification-terms/${row.id}`);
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

  const openNewCard = useCallback(() => {
    setSelectedListRowId(null);
    setDraft(emptyDraft());
    setCardEditMode(true);
    setCardOpen(true);
  }, []);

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

  const closeCard = useCallback(() => {
    setCardOpen(false);
    setCardEditMode(false);
  }, []);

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

  const validateClient = useCallback(() => {
    const code = String(draft.code ?? "").trim();
    if (!code) {
      return "Укажите код термина";
    }
    const description = String(draft.description ?? "").trim();
    if (!description) {
      return "Укажите описание термина";
    }
    const draftId = String(draft.id ?? "").trim();
    const dup = items.find((row) => {
      const rid = String(row.id ?? "").trim();
      const rcode = String(row.code ?? "").trim();
      return rcode === code && rid !== draftId;
    });
    if (dup) {
      return "Код термина уже используется в справочнике";
    }
    return null;
  }, [draft.code, draft.id, draft.description, items]);

  const onSave = useCallback(async () => {
    const err = validateClient();
    if (err) {
      showSystemErrorToast(err);
      return;
    }
    setSaving(true);
    try {
      const codeTrim = String(draft.code ?? "").trim();
      const descriptionTrim = String(draft.description ?? "").trim();
      const payload = {
        code: codeTrim,
        description: descriptionTrim
      };
      if (!draft.id) {
        const data = await ncSend(apiBaseUrl, `/notification-terms`, "POST", payload);
        const newId = String(data.id ?? "").trim();
        if (newId) {
          showSystemSuccessToast("Термин создан");
          await load();
          await fetchAndOpenCard({ id: newId });
          setCardEditMode(false);
        }
      } else {
        await ncSend(apiBaseUrl, `/notification-terms/${encodeURIComponent(draft.id)}`, "PUT", payload);
        showSystemSuccessToast("Сохранено");
        await load();
        await fetchAndOpenCard({ id: draft.id });
        setCardEditMode(false);
      }
    } catch (e) {
      showSystemErrorToast(String(e.message || e));
    } finally {
      setSaving(false);
    }
  }, [
    apiBaseUrl,
    draft.id,
    draft.code,
    draft.description,
    fetchAndOpenCard,
    load,
    showSystemErrorToast,
    showSystemSuccessToast,
    validateClient
  ]);

  const openDeleteConfirm = useCallback(() => {
    setDeleteConfirmOpen(true);
  }, []);

  const closeDeleteConfirm = useCallback(() => {
    setDeleteConfirmOpen(false);
  }, []);

  const confirmDelete = useCallback(async () => {
    if (!draft.id) {
      closeDeleteConfirm();
      return;
    }
    setSaving(true);
    try {
      await ncSend(apiBaseUrl, `/notification-terms/${encodeURIComponent(draft.id)}`, "DELETE");
      showSystemSuccessToast("Удалено");
      closeDeleteConfirm();
      closeCard();
      setSelectedListRowId(null);
      await load();
    } catch (e) {
      showSystemErrorToast(String(e.message || e));
    } finally {
      setSaving(false);
    }
  }, [apiBaseUrl, closeCard, closeDeleteConfirm, draft.id, load, showSystemErrorToast, showSystemSuccessToast]);

  const dataColSpan = visibleDataColumns.length;
  const termFieldsReadOnly = Boolean(draft.id) && !cardEditMode;

  return (
    <>
      <div
        ref={mainBlockRef}
        className={`list-content-layout report-settings-layout notification-aqg-page notification-terms-list-root${cardOpen ? " split-view" : ""}${themeClass}`}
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
                <div className="nb-dep-list-table-outer-x" ref={etListTableOuterXRef}>
                  <div className="nb-dep-list-table-inner" style={etListSplitInnerStyle}>
                    <div className="notification-list-table-scroll nb-dep-list-table-head-wrap nb-dep-list-table-head-scroll">
                      <table
                        className="employee-grid"
                        data-notification-terms-table="head"
                        style={etTableInlineStyle}
                      >
                        <TermsListColgroup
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
                          columnSortDirection === "ASC" ? "▲" : columnSortDirection === "DESC" ? "▼" : null;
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
                        <th key={`nt-f-${column.key}`} className={CLAIMS_ISSUES_TABLE_HEAD_TH_CLASSNAME}>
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
                        data-notification-terms-table="body"
                        style={etTableInlineStyle}
                      >
                        <TermsListColgroup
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
                        return (
                          <tr
                            key={rid || String(row.code ?? Math.random())}
                            className={isSelected ? "selected-row" : ""}
                            tabIndex={0}
                            role="button"
                            onClick={() => void fetchAndOpenCard(row)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                void fetchAndOpenCard(row);
                              }
                            }}
                          >
                            {visibleDataColumns.map((column) => {
                              let display = "—";
                              if (column.key === "code") {
                                display = row.code != null && String(row.code).trim() !== "" ? String(row.code) : "—";
                              } else if (column.key === "description") {
                                display = row.description ?? "—";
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
                      display: "flex",
                      justifyContent: "flex-end",
                      width: "100%",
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
          className={`employee-card-panel report-card-panel notification-aqg-card notification-terms-card${
            cardOpen ? " open" : ""
          }`}
          aria-hidden={!cardOpen}
        >
          <div className="employee-card-panel-header">
            <h2>{!draft.id ? "Новый термин" : "Термин"}</h2>
            <div className="employee-card-full-name employee-card-full-name-header notification-aqg-card-header-code">
              {draft.id ? String(draft.code ?? "").trim() || "—" : "\u00a0"}
            </div>
            <NbFilterLikeResetIconButton
              className="notification-terms-card-close"
              onClick={closeCard}
              aria-label="Закрыть карточку"
              data-tooltip="Закрыть"
            />
          </div>
          <div className="employee-card-panel-body notification-aqg-card-body">
            <NbCardFieldGridWidthProvider
              storageKey={NB_CARD_FIELD_GRID_STORAGE_KEYS.notificationTerms}
              columns={2}
            >
            <div
              className="notification-terms-card-toolbar kafka-producer-actions"
              style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "flex-end" }}
            >
              {termFieldsReadOnly ? (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    color="brand"
                    size="m"
                    onClick={startEdit}
                    startIcon={<IconPencil aria-hidden />}
                  >
                    Изменить
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    color="error"
                    size="m"
                    onClick={openDeleteConfirm}
                    startIcon={<IconTrash aria-hidden />}
                  >
                    Удалить
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    color="brand"
                    size="m"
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
                    size="m"
                    onClick={cancelEdit}
                    disabled={saving}
                    startIcon={<IconClose aria-hidden />}
                  >
                    Отменить
                  </Button>
                </>
              )}
            </div>
            <div className="employee-card-main-tab-content-edit-mode notification-aqg-card-edit-wrap">
              <div className="employee-card-params kafka-producer-settings-params" style={{ marginTop: 0 }}>
                <div className="employee-card-params-row kafka-producer-settings-row notification-terms-card-field-row">
                  <div className="employee-card-param">
                    <Input
                      label="Код термина"
                      value={draft.code}
                      readOnly={termFieldsReadOnly}
                      onChange={
                        termFieldsReadOnly
                          ? undefined
                          : (e) => setDraft((d) => ({ ...d, code: e.target.value }))
                      }
                      size="m"
                      autoComplete="off"
                      hintText={termFieldsReadOnly ? undefined : "Обязательно; уникален в справочнике"}
                    />
                  </div>
                  <div className="employee-card-param">
                    <Input
                      label="Описание термина"
                      value={draft.description}
                      readOnly={termFieldsReadOnly}
                      onChange={
                        termFieldsReadOnly
                          ? undefined
                          : (e) => setDraft((d) => ({ ...d, description: e.target.value }))
                      }
                      size="m"
                      autoComplete="off"
                    />
                  </div>
                </div>
              </div>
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
          <div className="modal" role="dialog" aria-modal="true" aria-label="Удаление термина">
            <p className="result-message">
              Удалить термин «{String(draft.description ?? "").trim() || draft.code || "—"}»?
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
        }}
      />
    </>
  );
});

export default NotificationTermsPage;
