import { Box, Button, Checkbox, DatePicker, Input, Pagination, Tabs, Typography } from "@nlmk/ds-2.0";
import Icon from "@nlmk/ds-2.0/Icon";
import FilterInput from "@nlmk/ds-2.0/FilterInput";
import {
  Fragment,
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from "react";
import { IconCheck, IconClose, IconDragHandle, IconPencil, IconPlus, IconTrash } from "./AppIcons";
import { NB_IS_ACTIVE_TRISTATE_OPTIONS } from "../listFilterOptions.js";
import {
  CLAIMS_ISSUES_TABLE_HEAD_TH_CLASSNAME,
  NB_TABLE_HEAD_CONTENT_CLASSNAME
} from "../claimsTableHeadClassName";
import NbSimpleSelect from "./NbSimpleSelect.jsx";
import NbFilterCheckboxMultiSelect from "./NbFilterCheckboxMultiSelect.jsx";
import FormListLoadingCell from "./FormListLoadingCell";
import NotificationTemplateChannelHtmlEditor from "./NotificationTemplateChannelHtmlEditor";
import TemplateRecipientParamPicker from "./TemplateRecipientParamPicker";
import GridTruncatedCell from "./GridTruncatedCell";
import NbCardFieldGridWidthProvider, { NB_CARD_FIELD_GRID_STORAGE_KEYS } from "./NbCardFieldGridWidthProvider.jsx";
import NbFilterLikeResetIconButton from "./NbFilterLikeResetIconButton.jsx";
import TableColumnSettingsPanel from "./TableColumnSettingsPanel";
import {
  InputFieldOverflowTooltipWrap,
  SimpleSelectOverflowTooltipWrap
} from "./EllipsisOverflowTooltip.jsx";
import {
  MIN_COLUMN_WIDTH,
  fitListColumnsToTargetWidth,
  getListTableColumnAlignTargetWidth
} from "../listColumnFit";
import { NB_CONSTRUCTOR_LIST_PATHS } from "../constructorListPaths.js";
import {
  apiTimestampToFormStorage,
  dateToFormTimestampString,
  formatTimestampForDisplay,
  formTimestampStringToDate,
  TEMPLATE_VALID_TO_UNLIMITED
} from "../datetimeLocalTimestamp";
import { ncGet, ncSend } from "../notificationConstructorApi";
import { useNbListCardUrl } from "../useNbListCardUrl.js";
import {
  fetchAllResolvedAttributeToolbarRows,
  fetchInactiveDirectAndResolvedAttributeCodesUpper
} from "../notificationResolvedAttributeCodes";
import { buildTemplateParamDescriptionMap } from "../notificationTemplateParamDescriptionMap";
import {
  NB_PLACEHOLDER_HORIZ_ALIGN_OPTIONS,
  NB_PLACEHOLDER_VALUE_TYPE_OPTIONS,
  NB_PLACEHOLDER_VERT_ALIGN_OPTIONS,
  nbPlaceholderFormatOptionsForType
} from "../notificationPlaceholderFormatConstants.js";

const LIST_COLUMNS = [
  { key: "code", title: "Код", sortField: "code" },
  { key: "name", title: "Наименование", sortField: "name" },
  { key: "eventTypeCode", title: "Тип события (правила)", sortField: "eventTypeCode" },
  { key: "version", title: "Версия", sortField: "version" },
  { key: "isActive", title: "Активен", sortField: "isActive" }
];

const COLUMN_KEYS_ORDER = LIST_COLUMNS.map((c) => c.key);
const COLUMN_KEYS_SET = new Set(COLUMN_KEYS_ORDER);
const TPL_SORT_FIELDS = new Set(LIST_COLUMNS.map((c) => c.sortField).filter(Boolean));

const TPL_FILTERS_STORAGE_KEY = "notification-tpl-list.filters.v1";
const TPL_WIDTHS_STORAGE_KEY = "notification-tpl-list.column-widths.v1";
const TPL_COLUMN_SETTINGS_KEY = "notification-tpl-list.column-settings.v1";
const TPL_SORT_STORAGE_KEY = "notification-tpl-list.sort-rules.v1";
const TPL_PAGE_SIZE_STORAGE_KEY = "notification-tpl-list.page-size.v1";
const TPL_CURRENT_PAGE_STORAGE_KEY = "notification-tpl-list.current-page.v1";
const TPL_INACTIVE_ROW_HIGHLIGHT_STORAGE_KEY = "notification-tpl-list.inactive-row-highlight.v1";
/** Ширины колонок таблицы «Получатели» в карточке шаблона (без столбца действий). */
const TPL_RECIPIENT_TABLE_WIDTHS_KEY = "notification-tpl-card.recipient-column-widths.v1";
const RECIPIENT_TABLE_ACTIONS_COL_WIDTH = 48;
const RECIPIENT_TABLE_COLUMNS = [
  { key: "channelName", title: "Наименование канала" },
  { key: "channelCode", title: "Канал" },
  { key: "locale", title: "Локализация" },
  { key: "recipient", title: "Получатель" }
];
const RECIPIENT_TABLE_COL_KEYS = RECIPIENT_TABLE_COLUMNS.map((c) => c.key);

/** Таблица «Каналы» в карточке шаблона: 4 данных колонки + фиксированный столбец действий (88px). */
const TPL_CHANNEL_TABLE_WIDTHS_KEY = "notification-tpl-card.channel-column-widths.v1";
const CHANNEL_TABLE_ACTIONS_COL_WIDTH = 88;
const CHANNEL_TABLE_COLUMNS = [
  { key: "channelName", title: "Наименование" },
  { key: "channelCode", title: "Канал" },
  { key: "locale", title: "Локализация" },
  { key: "isActive", title: "Активен" }
];
const CHANNEL_TABLE_COL_KEYS = CHANNEL_TABLE_COLUMNS.map((c) => c.key);
/** data + колонка действий — для строки раскрытия «Настройка шаблона» */
const CHANNEL_TABLE_BODY_COL_SPAN = CHANNEL_TABLE_COL_KEYS.length + 1;

const TPL_PLACEHOLDER_TABLE_WIDTHS_KEY = "notification-tpl-card.placeholder-column-widths.v1";
/** Ключ ширины столбца «Действия» в том же объекте, что и колонки данных (как независимая ширина в Report Builder). */
const PLACEHOLDER_COL_ACTIONS_KEY = "actions";
const DEFAULT_PLACEHOLDER_ACTIONS_COL_WIDTH = 88;
const PLACEHOLDER_TABLE_COLUMNS = [
  { key: "orderNum", title: "Порядок" },
  { key: "placeholderName", title: "Имя в шаблоне" },
  { key: "attributeCode", title: "Код атрибута" },
  { key: "isTable", title: "Таблица" },
  { key: "columnAutoWidth", title: "Автоширина" },
  { key: "columnWidthPx", title: "Ширина столбца" },
  { key: "lineWrap", title: "Перенос" },
  { key: "valueType", title: "Тип данных" },
  { key: "displayFormat", title: "Формат" },
  { key: "horizAlign", title: "Выр. гор." },
  { key: "vertAlign", title: "Выр. верт." }
];
const PLACEHOLDER_TABLE_COL_KEYS = PLACEHOLDER_TABLE_COLUMNS.map((c) => c.key);

const ALLOWED_TPL_PAGE_SIZES = new Set([20, 30, 50, 100]);

const DEFAULT_WIDTHS = {
  code: 160,
  name: 260,
  eventTypeCode: 200,
  version: 90,
  isActive: 100
};

const DEFAULT_RECIPIENT_COL_WIDTHS = {
  channelName: 160,
  channelCode: 100,
  locale: 88,
  recipient: 180
};

const DEFAULT_CHANNEL_COL_WIDTHS = {
  channelName: 200,
  channelCode: 100,
  locale: 90,
  isActive: 92
};

const DEFAULT_PLACEHOLDER_COL_WIDTHS = {
  orderNum: 120,
  placeholderName: 152,
  attributeCode: 200,
  isTable: 90,
  columnAutoWidth: 100,
  columnWidthPx: 116,
  lineWrap: 90,
  valueType: 128,
  displayFormat: 168,
  horizAlign: 108,
  vertAlign: 108
};

const INITIAL_FILTERS = { code: "", name: "", eventTypeCode: [], version: "", isActive: "" };

function normalizeStoredEventTypeFilter(rawEtc) {
  if (Array.isArray(rawEtc)) {
    const out = [];
    const seen = new Set();
    for (const x of rawEtc) {
      const c = String(x ?? "").trim();
      if (c && !seen.has(c)) {
        seen.add(c);
        out.push(c);
      }
    }
    return out;
  }
  const s = String(rawEtc ?? "").trim();
  return s ? [s] : [];
}

const IS_ACTIVE_OPTIONS = [
  { value: "true", label: "ДА" },
  { value: "false", label: "НЕТ" }
];

/** Значения для API: null при пустой строке; ru/en в нижнем регистре. */
const CHANNEL_LOCALE_OPTIONS = [
  { value: "", label: "—" },
  { value: "ru", label: "RU" },
  { value: "en", label: "EN" }
];

const CHANNEL_CODE_OPTIONS = [
  { value: "EMAIL", label: "EMAIL" },
  { value: "PUSH", label: "PUSH" }
];

function normalizeChannelLocaleForForm(raw) {
  const t = String(raw ?? "").trim().toLowerCase();
  if (t === "ru") {
    return "ru";
  }
  if (t === "en") {
    return "en";
  }
  return "";
}

function formatChannelLocaleCell(raw) {
  const n = normalizeChannelLocaleForForm(raw);
  if (n === "ru") {
    return "RU";
  }
  if (n === "en") {
    return "EN";
  }
  const s = String(raw ?? "").trim();
  return s || "—";
}

/** Подпись строки канала в селекте «Получатели»: наименование, код и локализация. */
function channelRowPickerLabel(ch) {
  const name = String(ch?.channelName ?? ch?.channel_name ?? "").trim();
  const code = String(ch?.channelCode ?? "").trim() || "—";
  const loc = formatChannelLocaleCell(ch?.locale);
  if (name) {
    return `${name} — ${code} — ${loc}`;
  }
  return `${code} — ${loc}`;
}


const TEMPLATE_CARD_TAB = {
  MAIN: "main",
  CHANNELS: "channels",
  RECIPIENTS: "recipients"
};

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

function parseStoredRecipientColWidths() {
  const raw = parseStoredJson(TPL_RECIPIENT_TABLE_WIDTHS_KEY, null);
  const next = { ...DEFAULT_RECIPIENT_COL_WIDTHS };
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const k of RECIPIENT_TABLE_COL_KEYS) {
      const n = Number(raw[k]);
      if (Number.isFinite(n) && n >= MIN_COLUMN_WIDTH) {
        next[k] = Math.round(n);
      }
    }
  }
  return next;
}

function parseStoredChannelColWidths() {
  const raw = parseStoredJson(TPL_CHANNEL_TABLE_WIDTHS_KEY, null);
  const next = { ...DEFAULT_CHANNEL_COL_WIDTHS };
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const k of CHANNEL_TABLE_COL_KEYS) {
      const n = Number(raw[k]);
      if (Number.isFinite(n) && n >= MIN_COLUMN_WIDTH) {
        next[k] = Math.round(n);
      }
    }
  }
  return next;
}

function parseStoredPlaceholderColWidths() {
  const raw = parseStoredJson(TPL_PLACEHOLDER_TABLE_WIDTHS_KEY, null);
  const next = {
    ...DEFAULT_PLACEHOLDER_COL_WIDTHS,
    [PLACEHOLDER_COL_ACTIONS_KEY]: DEFAULT_PLACEHOLDER_ACTIONS_COL_WIDTH
  };
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const k of PLACEHOLDER_TABLE_COL_KEYS) {
      const n = Number(raw[k]);
      if (Number.isFinite(n) && n >= MIN_COLUMN_WIDTH) {
        next[k] = Math.round(n);
      }
    }
    const a = Number(raw[PLACEHOLDER_COL_ACTIONS_KEY]);
    if (Number.isFinite(a) && a >= MIN_COLUMN_WIDTH) {
      next[PLACEHOLDER_COL_ACTIONS_KEY] = Math.round(a);
    }
  }
  return next;
}

function safeLocalStorageSetItem(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    //
  }
}

function defaultTplInactiveRowHighlight() {
  return { enabled: false, color: "#ebecef" };
}

function normalizeTplInactiveRowHighlight(raw) {
  const base = defaultTplInactiveRowHighlight();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return base;
  }
  const enabled = Boolean(raw.enabled);
  const c = String(raw.color ?? "").trim();
  const color = /^#[0-9A-Fa-f]{6}$/.test(c) ? c : base.color;
  return { enabled, color };
}

function parseStoredTplInactiveRowHighlight() {
  return normalizeTplInactiveRowHighlight(parseStoredJson(TPL_INACTIVE_ROW_HIGHLIGHT_STORAGE_KEY, null));
}

function isTplListRowInactive(row) {
  const v = row?.isActive ?? row?.is_active;
  if (v === false) {
    return true;
  }
  if (v === true) {
    return false;
  }
  return String(v).toLowerCase() === "false";
}

function parseStoredTplFilters() {
  const raw = parseStoredJson(TPL_FILTERS_STORAGE_KEY, null);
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
    eventTypeCode: normalizeStoredEventTypeFilter(raw.eventTypeCode),
    version: String(raw.version ?? ""),
    isActive
  };
}

function parseStoredTplPageSize() {
  if (typeof window === "undefined") {
    return 30;
  }
  const n = Number.parseInt(String(window.localStorage.getItem(TPL_PAGE_SIZE_STORAGE_KEY) ?? ""), 10);
  return ALLOWED_TPL_PAGE_SIZES.has(n) ? n : 30;
}

function parseStoredTplCurrentPage() {
  if (typeof window === "undefined") {
    return 1;
  }
  const n = Number.parseInt(String(window.localStorage.getItem(TPL_CURRENT_PAGE_STORAGE_KEY) ?? ""), 10);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
}

function parseStoredTplSortRules() {
  if (typeof window === "undefined") {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(TPL_SORT_STORAGE_KEY);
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
      if (!TPL_SORT_FIELDS.has(field) || (direction !== "ASC" && direction !== "DESC") || seen.has(field)) {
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
  const eventTypeCodes = Array.isArray(debounced.eventTypeCode) ? debounced.eventTypeCode : [];
  const version = String(debounced.version ?? "").trim();
  const isActive = String(debounced.isActive ?? "").trim();
  if (code) {
    p.set("code", code);
  }
  if (name) {
    p.set("name", name);
  }
  for (const c of eventTypeCodes) {
    const t = String(c ?? "").trim();
    if (t) {
      p.append("eventTypeCode", t);
    }
  }
  if (version) {
    p.set("version", version);
  }
  if (isActive === "true" || isActive === "false") {
    p.set("isActive", isActive);
  }
  if (Array.isArray(sortRules) && sortRules.length > 0) {
    p.set("sort", JSON.stringify(sortRules));
  }
  return `/templates?${p.toString()}`;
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

function placeholderSizingFromRecord(record) {
  const columnAutoWidth = pickApiField(record, ["columnAutoWidth", "table_column_auto_width"], true) !== false;
  let columnWidthPx = null;
  if (!columnAutoWidth) {
    const raw = pickApiField(record, ["columnWidthPx", "table_column_width_px"], null);
    if (raw != null && raw !== "") {
      const n = Number(raw);
      if (Number.isFinite(n)) {
        columnWidthPx = Math.round(n);
      }
    }
  }
  return { columnAutoWidth, columnWidthPx };
}

function buildPlaceholderPutPayload(record, displayOrder) {
  const sizing = placeholderSizingFromRecord(record);
  return {
    placeholderName: String(pickApiField(record, ["placeholderName", "placeholder_name"], "") ?? "").trim(),
    attributeCode: String(pickApiField(record, ["attributeCode", "attribute_code"], "") ?? "").trim(),
    isTable: Boolean(pickApiField(record, ["isTable", "is_table"], false)),
    displayOrder,
    columnAutoWidth: sizing.columnAutoWidth,
    columnWidthPx: sizing.columnWidthPx,
    lineWrap: pickApiField(record, ["lineWrap", "line_wrap"], true) !== false,
    valueType:
      String(pickApiField(record, ["valueType", "value_type"], "text") ?? "text")
        .trim()
        .toLowerCase() || "text",
    displayFormat: String(pickApiField(record, ["displayFormat", "display_format"], "") ?? "").trim(),
    horizAlign: String(pickApiField(record, ["horizAlign", "horiz_align"], "СЛЕВА") ?? "СЛЕВА").trim(),
    vertAlign: String(pickApiField(record, ["vertAlign", "vert_align"], "ВЕРХ") ?? "ВЕРХ").trim()
  };
}

function reorderPlaceholderRowsByIndex(list, fromIndex, toIndex) {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= list.length ||
    toIndex >= list.length
  ) {
    return list;
  }
  const item = list[fromIndex];
  const without = list.filter((_, i) => i !== fromIndex);
  without.splice(toIndex, 0, item);
  return without;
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
    const code = String(row?.code ?? "").trim();
    if (!code) {
      continue;
    }
    const name = String(row?.name ?? "").trim() || code;
    out.push({ code, name });
  }
  return out;
}

/** Коды типов события в списке шаблонов (из правил): строка «a, b» или «—». */
function eventTypeListCodesDisplay(aggRaw) {
  const s = String(aggRaw ?? "").trim();
  return s || "—";
}

/** Тултип: подписи из справочника для каждого кода (через « · »). */
function eventTypeCodesAggTooltip(metaByCode, aggRaw) {
  const parts = String(aggRaw ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  if (parts.length === 0) {
    return undefined;
  }
  const labels = parts.map((c) => {
    const o = metaByCode.get(c);
    const n = o ? String(o.name ?? "").trim() : "";
    return n ? `${c}: ${n}` : c;
  });
  const t = labels.join(" · ");
  return t || undefined;
}

/** Строки таблицы «типы событий» по агрегату кодов из правил; сортировка по наименованию (ru). */
function eventTypeRowsSortedByName(metaByCode, aggRaw) {
  const parts = String(aggRaw ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  const rows = parts.map((code) => {
    const o = metaByCode.get(code);
    const name = o ? String(o.name ?? "").trim() : "";
    return { code, name: name || "—" };
  });
  rows.sort((a, b) => {
    const byName = a.name.localeCompare(b.name, "ru", { sensitivity: "base" });
    if (byName !== 0) {
      return byName;
    }
    return a.code.localeCompare(b.code, "ru");
  });
  return rows;
}

/** Только просмотр: типы событий из правил регистрации (без редактирования). */
function NotificationTemplateMainEventTypesTable({ metaByCode, aggRaw }) {
  const rows = eventTypeRowsSortedByName(metaByCode, aggRaw);
  return (
    <div className="employee-card-params-row">
      <div className="employee-card-param employee-card-param-span-full-row notification-template-main-event-types-row">
        <div
          className="notification-template-main-event-types-scroll"
          role="region"
          aria-label="Типы события по правилам регистрации"
        >
          <table
            className="employee-grid notification-template-main-event-types-grid"
            style={{ width: "100%", tableLayout: "fixed" }}
          >
            <thead>
              <tr>
                <th scope="col" className="notification-template-main-event-types-col-code">
                  <div className="employee-grid-header-cell-inner">
                    <div className="column-sort-button">
                      <Typography variant="Body2-Medium" color="inherit">
                        Код типа события
                      </Typography>
                    </div>
                  </div>
                </th>
                <th scope="col" className="notification-template-main-event-types-col-name">
                  <div className="employee-grid-header-cell-inner">
                    <div className="column-sort-button">
                      <Typography variant="Body2-Medium" color="inherit">
                        Наименование типа события
                      </Typography>
                    </div>
                  </div>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={2}>
                    <Typography
                      variant="Body1-Medium"
                      color="inherit"
                      className="notification-constructor-grid-cell-text"
                    >
                      —
                    </Typography>
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.code}>
                    <td title={row.code}>
                      <Typography
                        variant="Body1-Medium"
                        color="inherit"
                        className="notification-constructor-grid-cell-text"
                      >
                        {row.code}
                      </Typography>
                    </td>
                    <td title={row.name}>
                      <Typography
                        variant="Body1-Medium"
                        color="inherit"
                        className="notification-constructor-grid-cell-text"
                      >
                        {row.name}
                      </Typography>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

const emptyDraft = () => ({
  id: "",
  code: "",
  name: "",
  /** Только отображение: агрегат кодов из GET /templates (правила регистрации). Не редактируется и не уходит в POST/PUT. */
  eventTypeFromRules: "",
  version: 1,
  isActive: true,
  validFrom: "",
  validTo: ""
});

const emptyChannelForm = () => ({
  id: "",
  channelName: "",
  channelCode: "EMAIL",
  subjectTemplate: "",
  bodyHtml: "",
  locale: "",
  isActive: true
});

const emptyChannelPlaceholderNew = () => ({
  placeholderName: "",
  attributeCode: "",
  isTable: false,
  columnAutoWidth: true,
  columnWidthPx: "",
  lineWrap: true,
  valueType: "text",
  displayFormat: "",
  horizAlign: "СЛЕВА",
  vertAlign: "ВЕРХ"
});

function newPlaceholderDraftKey() {
  return `ph-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

function channelPlaceholderApiToDraft(p) {
  const id = String(pickApiField(p, ["id"], "") ?? "").trim();
  const valueTypeRaw = String(pickApiField(p, ["valueType", "value_type"], "text") ?? "text")
    .trim()
    .toLowerCase();
  const valueType = valueTypeRaw || "text";
  const columnAutoWidth = pickApiField(p, ["columnAutoWidth", "table_column_auto_width"], true) !== false;
  const widthRaw = pickApiField(p, ["columnWidthPx", "table_column_width_px"], null);
  let columnWidthPx = "";
  if (!columnAutoWidth && widthRaw != null && widthRaw !== "") {
    const n = Number(widthRaw);
    columnWidthPx = Number.isFinite(n) ? String(Math.round(n)) : "";
  }
  return {
    draftKey: id ? `id-${id}` : newPlaceholderDraftKey(),
    serverId: id || null,
    placeholderName: String(pickApiField(p, ["placeholderName", "placeholder_name"], "") ?? ""),
    attributeCode: String(pickApiField(p, ["attributeCode", "attribute_code"], "") ?? ""),
    isTable: Boolean(pickApiField(p, ["isTable", "is_table"], false)),
    columnAutoWidth,
    columnWidthPx,
    lineWrap: pickApiField(p, ["lineWrap", "line_wrap"], true) !== false,
    valueType,
    displayFormat: String(pickApiField(p, ["displayFormat", "display_format"], "") ?? ""),
    horizAlign: String(pickApiField(p, ["horizAlign", "horiz_align"], "СЛЕВА") ?? "СЛЕВА"),
    vertAlign: String(pickApiField(p, ["vertAlign", "vert_align"], "ВЕРХ") ?? "ВЕРХ")
  };
}

function buildPayloadFromPlaceholderDraft(draft, displayOrder) {
  const columnAutoWidth = draft.columnAutoWidth !== false;
  let columnWidthPx = null;
  if (!columnAutoWidth) {
    const n = parseInt(String(draft.columnWidthPx ?? "").trim(), 10);
    if (Number.isFinite(n) && n >= 1) {
      columnWidthPx = n;
    }
  }
  return {
    placeholderName: String(draft.placeholderName ?? "").trim(),
    attributeCode: String(draft.attributeCode ?? "").trim(),
    isTable: Boolean(draft.isTable),
    displayOrder,
    columnAutoWidth,
    columnWidthPx,
    lineWrap: draft.lineWrap !== false,
    valueType: String(draft.valueType ?? "text").trim().toLowerCase() || "text",
    displayFormat: String(draft.displayFormat ?? "").trim(),
    horizAlign: String(draft.horizAlign ?? "СЛЕВА").trim() || "СЛЕВА",
    vertAlign: String(draft.vertAlign ?? "ВЕРХ").trim() || "ВЕРХ"
  };
}

const NotificationTemplatesPage = forwardRef(function NotificationTemplatesPage(
  { apiBaseUrl, isDarkThemeEnabled = false, showSystemErrorToast = () => {}, showSystemSuccessToast = () => {} },
  ref
) {
  const tableWrapperRef = useRef(null);
  const mainBlockRef = useRef(null);
  const bottomControlsRef = useRef(null);
  const columnResizeRef = useRef(null);
  const columnWidthsRef = useRef({});
  const recipientTableWrapperRef = useRef(null);
  const recipientResizeRef = useRef(null);
  const recipientColWidthsRef = useRef({});
  const channelTableWrapperRef = useRef(null);
  const channelResizeRef = useRef(null);
  const channelColWidthsRef = useRef({});
  const channelHtmlEditorRef = useRef(null);
  const placeholderTableWrapperRef = useRef(null);
  const placeholderResizeRef = useRef(null);
  const placeholderColWidthsRef = useRef({});

  const [filters, setFilters] = useState(() => parseStoredTplFilters());
  const [debouncedFilters, setDebouncedFilters] = useState(() => parseStoredTplFilters());
  const [sortRules, setSortRules] = useState(() => parseStoredTplSortRules());
  const [columnWidths, setColumnWidths] = useState(() => {
    const stored = parseStoredJson(TPL_WIDTHS_STORAGE_KEY, null);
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
    normalizeColumnSettingsOrder(parseStoredJson(TPL_COLUMN_SETTINGS_KEY, null))
  );
  const [isColumnSettingsOpen, setIsColumnSettingsOpen] = useState(false);
  const [tplInactiveRowHighlight, setTplInactiveRowHighlight] = useState(() =>
    parseStoredTplInactiveRowHighlight()
  );
  const [tplInactiveRowHighlightDraft, setTplInactiveRowHighlightDraft] = useState(() =>
    parseStoredTplInactiveRowHighlight()
  );

  const [currentPage, setCurrentPage] = useState(() => parseStoredTplCurrentPage());
  const [pageSize, setPageSize] = useState(() => parseStoredTplPageSize());
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [listLayoutTransitionsOn, setListLayoutTransitionsOn] = useState(false);

  const [selectedListRowId, setSelectedListRowId] = useState(null);
  const [cardOpen, setCardOpen] = useState(false);
  const [cardEditMode, setCardEditMode] = useState(false);
  const [draft, setDraft] = useState(emptyDraft);
  const [saving, setSaving] = useState(false);

  const [channels, setChannels] = useState([]);
  const [selectedChannelId, setSelectedChannelId] = useState("");
  /** null | 'new' | id — встроенный редактор под строкой таблицы */
  const [channelInlineEditor, setChannelInlineEditor] = useState(null);
  /** Вкладки раскрытия канала: плейсхолдеры / настройка шаблона (DS Tabs). */
  const [channelExpandTab, setChannelExpandTab] = useState("template");
  const [channelForm, setChannelForm] = useState(emptyChannelForm);
  const [savingChannel, setSavingChannel] = useState(false);
  const [resolvedToolbarAttributes, setResolvedToolbarAttributes] = useState([]);
  /** Верхний регистр: неактивные прямые и косвенные параметры (подсветка {{…}} в редакторе канала). */
  const [inactiveTemplateParamCodesUpper, setInactiveTemplateParamCodesUpper] = useState([]);
  const [resolvedAttrListLoading, setResolvedAttrListLoading] = useState(false);
  const [templateRecipientBindings, setTemplateRecipientBindings] = useState([]);
  const [templateRecipientBindingsLoading, setTemplateRecipientBindingsLoading] = useState(false);
  const [bindNew, setBindNew] = useState({
    templateChannelId: "",
    sourceAttributeCode: ""
  });
  const [recipientParamError, setRecipientParamError] = useState(false);
  const [recipientAddFormOpen, setRecipientAddFormOpen] = useState(false);
  const [recipientColWidths, setRecipientColWidths] = useState(() => parseStoredRecipientColWidths());
  const [channelColWidths, setChannelColWidths] = useState(() => parseStoredChannelColWidths());
  const [placeholderColWidths, setPlaceholderColWidths] = useState(() => parseStoredPlaceholderColWidths());
  const [channelPlaceholders, setChannelPlaceholders] = useState([]);
  const [channelPlaceholdersLoading, setChannelPlaceholdersLoading] = useState(false);
  /** Режим массового редактирования плейсхолдеров канала (вкладка «Плейсхолдеры»). */
  const [placeholderBulkEditMode, setPlaceholderBulkEditMode] = useState(false);
  /** Черновики строк: { draftKey, serverId|null, …поля emptyChannelPlaceholderNew }. */
  const [placeholderDraftList, setPlaceholderDraftList] = useState([]);
  /** id плейсхолдеров на сервере на момент входа в режим «Изменить» — для DELETE при «Сохранить». */
  const [placeholderBulkEditBaselineServerIds, setPlaceholderBulkEditBaselineServerIds] = useState([]);
  /** Подтверждение удаления строки из черновика (modal-overlay NB). */
  const [placeholderDeletePending, setPlaceholderDeletePending] = useState(null);
  const [savingChannelPlaceholder, setSavingChannelPlaceholder] = useState(false);
  const [reorderingPlaceholders, setReorderingPlaceholders] = useState(false);
  const [placeholderDragOverRowId, setPlaceholderDragOverRowId] = useState(null);

  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [recipientBindingDeleteId, setRecipientBindingDeleteId] = useState(null);
  const [deletingRecipientBindingId, setDeletingRecipientBindingId] = useState(null);
  const [eventTypeOptions, setEventTypeOptions] = useState([]);
  const [templateCardTab, setTemplateCardTab] = useState(TEMPLATE_CARD_TAB.MAIN);

  const eventTypeMetaByCode = useMemo(() => {
    const m = new Map();
    for (const o of eventTypeOptions) {
      m.set(o.code, o);
    }
    return m;
  }, [eventTypeOptions]);

  /** Опции множественного фильтра «Тип события» (справочник + выбранные «сироты»). */
  const eventTypeMultiFilterOptions = useMemo(() => {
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

  const placeholderTableTotalWidthPx = useMemo(() => {
    const dataSum = PLACEHOLDER_TABLE_COL_KEYS.reduce(
      (sum, key) => sum + (placeholderColWidths[key] ?? DEFAULT_PLACEHOLDER_COL_WIDTHS[key]),
      0
    );
    const actionsW =
      placeholderColWidths[PLACEHOLDER_COL_ACTIONS_KEY] ?? DEFAULT_PLACEHOLDER_ACTIONS_COL_WIDTH;
    return dataSum + actionsW;
  }, [placeholderColWidths]);

  const placeholderActionsColWidthPx =
    placeholderColWidths[PLACEHOLDER_COL_ACTIONS_KEY] ?? DEFAULT_PLACEHOLDER_ACTIONS_COL_WIDTH;

  /** Доли ширины колонок (сумма 100%) — таблица каналов на всю ширину вкладки. */
  const channelTableColPercents = useMemo(() => {
    const dataSum = CHANNEL_TABLE_COL_KEYS.reduce(
      (sum, key) => sum + (channelColWidths[key] ?? DEFAULT_CHANNEL_COL_WIDTHS[key]),
      0
    );
    const total = dataSum + CHANNEL_TABLE_ACTIONS_COL_WIDTH;
    const percents = { actions: (CHANNEL_TABLE_ACTIONS_COL_WIDTH / total) * 100 };
    CHANNEL_TABLE_COL_KEYS.forEach((key) => {
      percents[key] = ((channelColWidths[key] ?? DEFAULT_CHANNEL_COL_WIDTHS[key]) / total) * 100;
    });
    return percents;
  }, [channelColWidths]);

  /** Доли ширины колонок (сумма 100%) — таблица получателей на всю ширину вкладки. */
  const recipientTableColPercents = useMemo(() => {
    const dataSum = RECIPIENT_TABLE_COL_KEYS.reduce(
      (sum, key) => sum + (recipientColWidths[key] ?? DEFAULT_RECIPIENT_COL_WIDTHS[key]),
      0
    );
    const total = dataSum + RECIPIENT_TABLE_ACTIONS_COL_WIDTH;
    const percents = { actions: (RECIPIENT_TABLE_ACTIONS_COL_WIDTH / total) * 100 };
    RECIPIENT_TABLE_COL_KEYS.forEach((key) => {
      percents[key] = ((recipientColWidths[key] ?? DEFAULT_RECIPIENT_COL_WIDTHS[key]) / total) * 100;
    });
    return percents;
  }, [recipientColWidths]);

  const recipientParamDescriptionByCode = useMemo(
    () => buildTemplateParamDescriptionMap(resolvedToolbarAttributes),
    [resolvedToolbarAttributes]
  );

  const channelPlaceholdersSorted = useMemo(() => {
    return [...channelPlaceholders].sort((a, b) => {
      const ao = Number(pickApiField(a, ["displayOrder", "display_order"], 0)) || 0;
      const bo = Number(pickApiField(b, ["displayOrder", "display_order"], 0)) || 0;
      if (ao !== bo) {
        return ao - bo;
      }
      const an = String(pickApiField(a, ["placeholderName", "placeholder_name"], ""));
      const bn = String(pickApiField(b, ["placeholderName", "placeholder_name"], ""));
      return an.localeCompare(bn);
    });
  }, [channelPlaceholders]);

  useEffect(() => {
    columnWidthsRef.current = columnWidths;
  }, [columnWidths]);

  useEffect(() => {
    recipientColWidthsRef.current = recipientColWidths;
  }, [recipientColWidths]);

  useEffect(() => {
    channelColWidthsRef.current = channelColWidths;
  }, [channelColWidths]);

  useEffect(() => {
    placeholderColWidthsRef.current = placeholderColWidths;
  }, [placeholderColWidths]);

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
    safeLocalStorageSetItem(TPL_FILTERS_STORAGE_KEY, JSON.stringify(filters));
  }, [filters]);

  useEffect(() => {
    safeLocalStorageSetItem(TPL_WIDTHS_STORAGE_KEY, JSON.stringify(columnWidths));
  }, [columnWidths]);

  useEffect(() => {
    safeLocalStorageSetItem(TPL_RECIPIENT_TABLE_WIDTHS_KEY, JSON.stringify(recipientColWidths));
  }, [recipientColWidths]);

  useEffect(() => {
    safeLocalStorageSetItem(TPL_CHANNEL_TABLE_WIDTHS_KEY, JSON.stringify(channelColWidths));
  }, [channelColWidths]);

  useEffect(() => {
    safeLocalStorageSetItem(TPL_PLACEHOLDER_TABLE_WIDTHS_KEY, JSON.stringify(placeholderColWidths));
  }, [placeholderColWidths]);

  useEffect(() => {
    safeLocalStorageSetItem(TPL_COLUMN_SETTINGS_KEY, JSON.stringify(columnSettings));
  }, [columnSettings]);

  useEffect(() => {
    safeLocalStorageSetItem(
      TPL_INACTIVE_ROW_HIGHLIGHT_STORAGE_KEY,
      JSON.stringify(tplInactiveRowHighlight)
    );
  }, [tplInactiveRowHighlight]);

  useEffect(() => {
    safeLocalStorageSetItem(TPL_SORT_STORAGE_KEY, JSON.stringify(sortRules));
  }, [sortRules]);

  useEffect(() => {
    safeLocalStorageSetItem(TPL_PAGE_SIZE_STORAGE_KEY, String(pageSize));
  }, [pageSize]);

  useEffect(() => {
    safeLocalStorageSetItem(TPL_CURRENT_PAGE_STORAGE_KEY, String(currentPage));
  }, [currentPage]);

  useEffect(() => {
    setColumnSettings((prev) => normalizeColumnSettingsOrder(prev));
  }, []);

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
    setTplInactiveRowHighlightDraft({ ...tplInactiveRowHighlight });
    setIsColumnSettingsOpen(true);
  }, [tplInactiveRowHighlight]);

  const handleApplyColumnSettings = useCallback(
    (draftSettings) => {
      setColumnSettings(draftSettings.map((item) => ({ ...item })));
      setTplInactiveRowHighlight(normalizeTplInactiveRowHighlight(tplInactiveRowHighlightDraft));
      setIsColumnSettingsOpen(false);
    },
    [tplInactiveRowHighlightDraft]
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

  const fitRecipientTableToWrapper = useCallback(() => {
    const wrapper = recipientTableWrapperRef.current;
    if (!wrapper) {
      return;
    }
    const target = getListTableColumnAlignTargetWidth(wrapper.clientWidth, RECIPIENT_TABLE_ACTIONS_COL_WIDTH);
    if (target < MIN_COLUMN_WIDTH * RECIPIENT_TABLE_COL_KEYS.length) {
      return;
    }
    const rendered = RECIPIENT_TABLE_COL_KEYS.map((key) => ({
      key,
      width: Number(recipientColWidthsRef.current[key]) || DEFAULT_RECIPIENT_COL_WIDTHS[key]
    }));
    const scaled = fitListColumnsToTargetWidth(rendered, target);
    if (!scaled) {
      return;
    }
    setRecipientColWidths((prev) => {
      const next = { ...prev };
      for (const column of scaled) {
        next[column.key] = column.width;
      }
      const unchanged = RECIPIENT_TABLE_COL_KEYS.every((key) => next[key] === prev[key]);
      return unchanged ? prev : next;
    });
  }, []);

  useLayoutEffect(() => {
    if (templateCardTab !== TEMPLATE_CARD_TAB.RECIPIENTS) {
      return undefined;
    }
    const wrapper = recipientTableWrapperRef.current;
    if (!wrapper) {
      return undefined;
    }
    const run = () => {
      fitRecipientTableToWrapper();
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
  }, [templateCardTab, draft.id, channels.length, fitRecipientTableToWrapper]);

  const handleRecipientPairResizeStart = useCallback((pairLeftIndex, event) => {
    event.preventDefault();
    event.stopPropagation();
    const keys = RECIPIENT_TABLE_COL_KEYS;
    const i = Number(pairLeftIndex);
    if (!Number.isInteger(i) || i < 0 || i >= keys.length - 1) {
      return;
    }
    const leftKey = keys[i];
    const rightKey = keys[i + 1];
    const startLeft =
      Number(recipientColWidthsRef.current[leftKey] ?? DEFAULT_RECIPIENT_COL_WIDTHS[leftKey]) ||
      DEFAULT_RECIPIENT_COL_WIDTHS[leftKey];
    const startRight =
      Number(recipientColWidthsRef.current[rightKey] ?? DEFAULT_RECIPIENT_COL_WIDTHS[rightKey]) ||
      DEFAULT_RECIPIENT_COL_WIDTHS[rightKey];
    recipientResizeRef.current = {
      leftKey,
      rightKey,
      startX: event.clientX,
      startLeft,
      startRight
    };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    const handleMouseMove = (moveEvent) => {
      if (!recipientResizeRef.current) {
        return;
      }
      const { leftKey: lk, rightKey: rk, startX: sx, startLeft: sl, startRight: sr } =
        recipientResizeRef.current;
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
      setRecipientColWidths((prev) => ({
        ...prev,
        [lk]: wL,
        [rk]: wR
      }));
    };
    const handleMouseUp = () => {
      recipientResizeRef.current = null;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  }, []);

  const fitChannelTableToWrapper = useCallback(() => {
    const wrapper = channelTableWrapperRef.current;
    if (!wrapper) {
      return;
    }
    const target = getListTableColumnAlignTargetWidth(wrapper.clientWidth, CHANNEL_TABLE_ACTIONS_COL_WIDTH);
    if (target < MIN_COLUMN_WIDTH * CHANNEL_TABLE_COL_KEYS.length) {
      return;
    }
    const rendered = CHANNEL_TABLE_COL_KEYS.map((key) => ({
      key,
      width: Number(channelColWidthsRef.current[key]) || DEFAULT_CHANNEL_COL_WIDTHS[key]
    }));
    const scaled = fitListColumnsToTargetWidth(rendered, target);
    if (!scaled) {
      return;
    }
    setChannelColWidths((prev) => {
      const next = { ...prev };
      for (const column of scaled) {
        next[column.key] = column.width;
      }
      const unchanged = CHANNEL_TABLE_COL_KEYS.every((key) => next[key] === prev[key]);
      return unchanged ? prev : next;
    });
  }, []);

  useLayoutEffect(() => {
    if (templateCardTab !== TEMPLATE_CARD_TAB.CHANNELS) {
      return undefined;
    }
    if (!String(draft?.id ?? "").trim()) {
      return undefined;
    }
    const wrapper = channelTableWrapperRef.current;
    if (!wrapper) {
      return undefined;
    }
    const run = () => {
      fitChannelTableToWrapper();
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
  }, [templateCardTab, draft.id, fitChannelTableToWrapper]);

  const handleChannelPairResizeStart = useCallback((pairLeftIndex, event) => {
    event.preventDefault();
    event.stopPropagation();
    const keys = CHANNEL_TABLE_COL_KEYS;
    const i = Number(pairLeftIndex);
    if (!Number.isInteger(i) || i < 0 || i >= keys.length - 1) {
      return;
    }
    const leftKey = keys[i];
    const rightKey = keys[i + 1];
    const startLeft =
      Number(channelColWidthsRef.current[leftKey] ?? DEFAULT_CHANNEL_COL_WIDTHS[leftKey]) ||
      DEFAULT_CHANNEL_COL_WIDTHS[leftKey];
    const startRight =
      Number(channelColWidthsRef.current[rightKey] ?? DEFAULT_CHANNEL_COL_WIDTHS[rightKey]) ||
      DEFAULT_CHANNEL_COL_WIDTHS[rightKey];
    channelResizeRef.current = {
      leftKey,
      rightKey,
      startX: event.clientX,
      startLeft,
      startRight
    };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    const handleMouseMove = (moveEvent) => {
      if (!channelResizeRef.current) {
        return;
      }
      const { leftKey: lk, rightKey: rk, startX: sx, startLeft: sl, startRight: sr } =
        channelResizeRef.current;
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
      setChannelColWidths((prev) => ({
        ...prev,
        [lk]: wL,
        [rk]: wR
      }));
    };
    const handleMouseUp = () => {
      channelResizeRef.current = null;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  }, []);

  /** Независимое изменение ширины столбца (суммарная ширина таблицы растёт/съёживается) — как в Report Builder. */
  const handlePlaceholderColumnResizeStart = useCallback((fieldKey, event) => {
    event.preventDefault();
    event.stopPropagation();
    const refMap = placeholderColWidthsRef.current;
    const defaultW =
      fieldKey === PLACEHOLDER_COL_ACTIONS_KEY
        ? DEFAULT_PLACEHOLDER_ACTIONS_COL_WIDTH
        : DEFAULT_PLACEHOLDER_COL_WIDTHS[fieldKey];
    const startWidth = Math.round(Number(refMap[fieldKey]) || defaultW);
    placeholderResizeRef.current = {
      fieldKey,
      startX: event.clientX,
      startWidth
    };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    const handleMouseMove = (moveEvent) => {
      const st = placeholderResizeRef.current;
      if (!st || st.fieldKey !== fieldKey) {
        return;
      }
      const delta = moveEvent.clientX - st.startX;
      const nextWidth = Math.max(MIN_COLUMN_WIDTH, Math.round(st.startWidth + delta));
      setPlaceholderColWidths((prev) => ({
        ...prev,
        [fieldKey]: nextWidth
      }));
    };
    const handleMouseUp = () => {
      placeholderResizeRef.current = null;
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

  const loadChannels = useCallback(
    async (templateId) => {
      if (!templateId) {
        setChannels([]);
        return;
      }
      try {
        const data = await ncGet(apiBaseUrl, `/templates/${templateId}/channels`);
        setChannels(Array.isArray(data.items) ? data.items : []);
      } catch (e) {
        showSystemErrorToast(String(e.message || e));
        setChannels([]);
      }
    },
    [apiBaseUrl, showSystemErrorToast]
  );

  const loadTemplateRecipientBindings = useCallback(async () => {
    const tid = String(draft?.id ?? "").trim();
    if (!tid) {
      setTemplateRecipientBindings([]);
      return;
    }
    try {
      setTemplateRecipientBindingsLoading(true);
      const data = await ncGet(apiBaseUrl, `/templates/${tid}/recipient-bindings`);
      setTemplateRecipientBindings(Array.isArray(data.items) ? data.items : []);
    } catch (e) {
      showSystemErrorToast(String(e.message || e));
      setTemplateRecipientBindings([]);
    } finally {
      setTemplateRecipientBindingsLoading(false);
    }
  }, [apiBaseUrl, draft.id, showSystemErrorToast]);

  const loadChannelPlaceholders = useCallback(
    async (channelId) => {
      const id = String(channelId ?? "").trim();
      if (!id || id === "new") {
        setChannelPlaceholders([]);
        return;
      }
      setChannelPlaceholdersLoading(true);
      try {
        const data = await ncGet(apiBaseUrl, `/template-channels/${id}/placeholders`);
        setChannelPlaceholders(Array.isArray(data.items) ? data.items : []);
      } catch (e) {
        showSystemErrorToast(String(e.message || e));
        setChannelPlaceholders([]);
      } finally {
        setChannelPlaceholdersLoading(false);
      }
    },
    [apiBaseUrl, showSystemErrorToast]
  );

  const applyPlaceholderReorder = useCallback(
    async (fromIndex, toIndex) => {
      if (placeholderBulkEditMode) {
        setPlaceholderDragOverRowId(null);
        return;
      }
      const channelId =
        channelInlineEditor && channelInlineEditor !== "new" ? String(channelInlineEditor).trim() : "";
      if (!channelId || fromIndex === toIndex) {
        setPlaceholderDragOverRowId(null);
        return;
      }
      const newList = reorderPlaceholderRowsByIndex(channelPlaceholdersSorted, fromIndex, toIndex);
      if (newList === channelPlaceholdersSorted) {
        setPlaceholderDragOverRowId(null);
        return;
      }
      setReorderingPlaceholders(true);
      setPlaceholderDragOverRowId(null);
      try {
        await Promise.all(
          newList.map((p, i) => {
            const id = String(pickApiField(p, ["id"], "") ?? "").trim();
            if (!id) {
              return Promise.resolve();
            }
            return ncSend(
              apiBaseUrl,
              `/template-placeholders/${id}`,
              "PUT",
              buildPlaceholderPutPayload(p, i)
            );
          })
        );
        setChannelPlaceholders(
          newList.map((p, i) => ({
            ...p,
            displayOrder: i,
            display_order: i
          }))
        );
      } catch (e) {
        showSystemErrorToast(String(e.message || e));
        void loadChannelPlaceholders(channelId);
      } finally {
        setReorderingPlaceholders(false);
      }
    },
    [
      apiBaseUrl,
      channelInlineEditor,
      channelPlaceholdersSorted,
      loadChannelPlaceholders,
      placeholderBulkEditMode,
      showSystemErrorToast
    ]
  );

  useEffect(() => {
    const mode = channelInlineEditor;
    setPlaceholderBulkEditMode(false);
    setPlaceholderDraftList([]);
    setPlaceholderBulkEditBaselineServerIds([]);
    setPlaceholderDeletePending(null);
    if (!mode || mode === "new") {
      setChannelPlaceholders([]);
      setChannelPlaceholdersLoading(false);
      return;
    }
    void loadChannelPlaceholders(mode);
  }, [channelInlineEditor, loadChannelPlaceholders]);

  useEffect(() => {
    if (channelInlineEditor) {
      setChannelExpandTab("template");
    }
  }, [channelInlineEditor]);

  useEffect(() => {
    void loadChannels(draft.id);
    setSelectedChannelId("");
    setChannelInlineEditor(null);
    setChannelForm(emptyChannelForm());
  }, [draft.id, loadChannels]);

  useEffect(() => {
    setRecipientAddFormOpen(false);
    setBindNew({ templateChannelId: "", sourceAttributeCode: "" });
    setRecipientParamError(false);
  }, [draft.id]);

  useEffect(() => {
    if (templateCardTab !== TEMPLATE_CARD_TAB.RECIPIENTS) {
      setRecipientAddFormOpen(false);
      setRecipientParamError(false);
      setBindNew({ templateChannelId: "", sourceAttributeCode: "" });
    }
  }, [templateCardTab]);

  useEffect(() => {
    if (templateCardTab !== TEMPLATE_CARD_TAB.RECIPIENTS || !String(draft?.id ?? "").trim()) {
      return;
    }
    void loadTemplateRecipientBindings();
  }, [templateCardTab, draft.id, channels, loadTemplateRecipientBindings]);

  useEffect(() => {
    if (!channelInlineEditor && templateCardTab !== TEMPLATE_CARD_TAB.RECIPIENTS) {
      return undefined;
    }
    let alive = true;
    setResolvedAttrListLoading(true);
    void Promise.all([
      fetchAllResolvedAttributeToolbarRows(apiBaseUrl),
      fetchInactiveDirectAndResolvedAttributeCodesUpper(apiBaseUrl)
    ])
      .then(([rows, { directUpper, resolvedUpper }]) => {
        if (alive) {
          setResolvedToolbarAttributes(rows);
          const fromApi = [...directUpper, ...resolvedUpper];
          const fromResolvedRows = (Array.isArray(rows) ? rows : [])
            .filter((r) => r && r.isActive === false)
            .map((r) => String(r.code ?? "").trim().toUpperCase())
            .filter(Boolean);
          setInactiveTemplateParamCodesUpper([...new Set([...fromApi, ...fromResolvedRows])]);
        }
      })
      .catch((e) => {
        showSystemErrorToast(String(e.message || e));
        if (alive) {
          setResolvedToolbarAttributes([]);
          setInactiveTemplateParamCodesUpper([]);
        }
      })
      .finally(() => {
        if (alive) {
          setResolvedAttrListLoading(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [apiBaseUrl, channelInlineEditor, templateCardTab, showSystemErrorToast]);

  const applyDraftFromItem = useCallback((item) => {
    const validFromRaw = pickApiField(item, ["validFrom", "valid_from", "validfrom"], "");
    const validToRaw = pickApiField(item, ["validTo", "valid_to", "validto"], "");
    setDraft({
      id: String(item.id || ""),
      code: String(item.code ?? ""),
      name: String(item.name ?? ""),
      eventTypeFromRules: String(
        pickApiField(item, ["eventTypeCode", "event_type_code", "eventtypecode"], "")
      ).trim(),
      version: Number(item.version) || 1,
      isActive: (item.isActive ?? item.is_active) !== false,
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
        const data = await ncGet(apiBaseUrl, `/templates/${row.id}`);
        const item = data.item || {};
        applyDraftFromItem(item);
        setSelectedListRowId(String(row.id));
        setCardEditMode(false);
        setTemplateCardTab(TEMPLATE_CARD_TAB.MAIN);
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
    setTemplateCardTab(TEMPLATE_CARD_TAB.MAIN);
    setCardOpen(true);
  }, []);

  const { navigateToList, navigateToNew, navigateToId, replaceWithId } = useNbListCardUrl({
    listPath: NB_CONSTRUCTOR_LIST_PATHS.templates,
    fetchAndOpenCardById,
    onOpenNew,
    onUrlCleared
  });

  const openNewCard = useCallback(() => {
    navigateToNew();
  }, [navigateToNew]);

  const closeCard = navigateToList;

  const templateSecondaryTabsLocked = !String(draft?.id ?? "").trim();

  useEffect(() => {
    if (templateSecondaryTabsLocked && templateCardTab !== TEMPLATE_CARD_TAB.MAIN) {
      setTemplateCardTab(TEMPLATE_CARD_TAB.MAIN);
    }
  }, [templateCardTab, templateSecondaryTabsLocked]);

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

  const openChannelEditor = useCallback((ch, event) => {
    event?.stopPropagation?.();
    const id = String(ch.id);
    setSelectedChannelId(id);
    setChannelForm({
      id,
      channelName: pickApiField(ch, ["channelName", "channel_name"], ""),
      channelCode: String(ch.channelCode ?? "EMAIL"),
      subjectTemplate: String(ch.subjectTemplate ?? ""),
      bodyHtml: String(ch.bodyHtml ?? ""),
      locale: normalizeChannelLocaleForForm(ch.locale),
      isActive: Boolean(ch.isActive !== false)
    });
    setChannelInlineEditor(id);
  }, []);

  const cancelChannelInline = useCallback(() => {
    const mode = channelInlineEditor;
    setChannelInlineEditor(null);
    if (mode === "new") {
      setChannelForm(emptyChannelForm());
      return;
    }
    if (mode) {
      const ch = channels.find((c) => String(c.id) === mode);
      if (ch) {
        setChannelForm({
          id: String(ch.id),
          channelName: pickApiField(ch, ["channelName", "channel_name"], ""),
          channelCode: String(ch.channelCode ?? "EMAIL"),
          subjectTemplate: String(ch.subjectTemplate ?? ""),
          bodyHtml: String(ch.bodyHtml ?? ""),
          locale: normalizeChannelLocaleForForm(ch.locale),
          isActive: Boolean(ch.isActive !== false)
        });
        return;
      }
    }
    setChannelForm(emptyChannelForm());
  }, [channelInlineEditor, channels]);

  const onNewChannel = useCallback(() => {
    if (!draft.id) {
      showSystemErrorToast("Сначала сохраните шаблон");
      return;
    }
    setSelectedChannelId("");
    setChannelInlineEditor("new");
    setChannelForm({ ...emptyChannelForm(), id: "" });
  }, [draft.id, showSystemErrorToast]);

  const deleteChannelById = useCallback(
    async (channelId, event) => {
      event?.stopPropagation?.();
      const id = String(channelId ?? "").trim();
      if (!id || !window.confirm("Удалить канал шаблона?")) {
        return;
      }
      try {
        await ncSend(apiBaseUrl, `/template-channels/${id}`, "DELETE");
        showSystemSuccessToast("Канал удалён");
        if (selectedChannelId === id) {
          setSelectedChannelId("");
        }
        if (channelInlineEditor === id) {
          setChannelInlineEditor(null);
          setChannelForm(emptyChannelForm());
        }
        void loadChannels(draft.id);
      } catch (e) {
        showSystemErrorToast(String(e.message || e));
      }
    },
    [
      apiBaseUrl,
      channelInlineEditor,
      draft.id,
      loadChannels,
      selectedChannelId,
      showSystemErrorToast,
      showSystemSuccessToast
    ]
  );

  const onSaveTemplate = useCallback(async () => {
    const code = String(draft.code ?? "").trim();
    if (!code) {
      showSystemErrorToast("Укажите код");
      return;
    }
    const name = String(draft.name ?? "").trim();
    if (!name) {
      showSystemErrorToast("Укажите наименование");
      return;
    }
    const versionRaw = draft.version;
    const versionNum =
      typeof versionRaw === "number" && Number.isFinite(versionRaw)
        ? versionRaw
        : Number.parseInt(String(versionRaw ?? "").trim(), 10);
    if (!Number.isFinite(versionNum) || versionNum < 1 || !Number.isInteger(versionNum)) {
      showSystemErrorToast("Укажите версию (целое число не меньше 1)");
      return;
    }
    if (draft.isActive !== true && draft.isActive !== false) {
      showSystemErrorToast("Укажите признак «Активен»");
      return;
    }
    const validFromTrim = String(draft.validFrom ?? "").trim();
    if (!validFromTrim) {
      showSystemErrorToast("Укажите дату начала периода («Действует с»)");
      return;
    }
    const dFrom = formTimestampStringToDate(validFromTrim);
    if (!dFrom) {
      showSystemErrorToast("Некорректная дата «Действует с»");
      return;
    }
    const validToTrim = String(draft.validTo ?? "").trim();
    if (validToTrim) {
      const dTo = formTimestampStringToDate(validToTrim);
      if (!dTo) {
        showSystemErrorToast("Некорректная дата «Действует по»");
        return;
      }
      if (dTo.getTime() < dFrom.getTime()) {
        showSystemErrorToast("Конечная дата периода не может быть раньше начальной");
        return;
      }
    }

    setSaving(true);
    try {
      const payload = {
        code,
        name,
        version: versionNum,
        isActive: draft.isActive,
        validFrom: validFromTrim || null,
        validTo: validToTrim || null
      };
      if (draft.id) {
        await ncSend(apiBaseUrl, `/templates/${draft.id}`, "PUT", payload);
        showSystemSuccessToast("Сохранено");
        setCardEditMode(false);
      } else {
        const out = await ncSend(apiBaseUrl, "/templates", "POST", payload);
        const newId = out.id ? String(out.id) : "";
        if (!newId) {
          showSystemErrorToast("Создано без идентификатора");
        } else {
          replaceWithId(newId);
          showSystemSuccessToast("Создано");
        }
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

  const confirmDeleteTemplate = useCallback(async () => {
    const id = draft.id ? String(draft.id).trim() : "";
    setDeleteConfirmOpen(false);
    if (!id) {
      return;
    }
    setSaving(true);
    try {
      await ncSend(apiBaseUrl, `/templates/${id}`, "DELETE");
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

  const onSaveChannel = useCallback(async () => {
    if (!draft.id) {
      showSystemErrorToast("Сохраните шаблон на вкладке «Основные параметры»");
      return;
    }
    const channelNameTrim = String(channelForm.channelName ?? "").trim();
    if (!channelNameTrim) {
      showSystemErrorToast("Укажите наименование канала");
      return;
    }
    setSavingChannel(true);
    try {
      let bodyHtml = channelForm.bodyHtml;
      const editorApi = channelHtmlEditorRef.current;
      if (editorApi && typeof editorApi.getHtml === "function") {
        try {
          bodyHtml = editorApi.getHtml();
        } catch {
          bodyHtml = channelForm.bodyHtml;
        }
      }
      const localeTrim = String(channelForm.locale ?? "").trim();
      const payload = {
        channelName: channelNameTrim,
        channelCode: String(channelForm.channelCode ?? "").trim(),
        subjectTemplate: String(channelForm.subjectTemplate ?? ""),
        bodyHtml: String(bodyHtml ?? ""),
        locale: localeTrim.length ? localeTrim : null,
        isActive: Boolean(channelForm.isActive)
      };
      if (channelForm.id) {
        const out = await ncSend(apiBaseUrl, `/template-channels/${channelForm.id}`, "PUT", payload);
        const msg =
          typeof out?.message === "string" && out.message.trim() ? out.message.trim() : "Канал сохранён";
        showSystemSuccessToast(msg);
      } else {
        const out = await ncSend(apiBaseUrl, `/templates/${draft.id}/channels`, "POST", payload);
        if (out.id) {
          const nid = String(out.id);
          setSelectedChannelId(nid);
        }
        const msg =
          typeof out?.message === "string" && out.message.trim() ? out.message.trim() : "Канал добавлен";
        showSystemSuccessToast(msg);
      }
      setChannelInlineEditor(null);
      setChannelForm(emptyChannelForm());
      void loadChannels(draft.id);
    } catch (e) {
      showSystemErrorToast(String(e.message || e));
    } finally {
      setSavingChannel(false);
    }
  }, [
    apiBaseUrl,
    channelForm,
    draft.id,
    loadChannels,
    showSystemErrorToast,
    showSystemSuccessToast
  ]);

  const updatePlaceholderDraft = useCallback((draftKey, patch) => {
    setPlaceholderDraftList((list) =>
      list.map((r) => (r.draftKey === draftKey ? { ...r, ...patch } : r))
    );
  }, []);

  const appendPlaceholderDraftRow = useCallback(() => {
    setPlaceholderDraftList((list) => [
      ...list,
      { draftKey: newPlaceholderDraftKey(), serverId: null, ...emptyChannelPlaceholderNew() }
    ]);
  }, []);

  const openPlaceholdersBulkEdit = useCallback(() => {
    const baseline = channelPlaceholdersSorted
      .map((p) => String(pickApiField(p, ["id"], "") ?? "").trim())
      .filter(Boolean);
    setPlaceholderBulkEditBaselineServerIds(baseline);
    setPlaceholderDraftList(channelPlaceholdersSorted.map(channelPlaceholderApiToDraft));
    setPlaceholderBulkEditMode(true);
  }, [channelPlaceholdersSorted]);

  const cancelPlaceholdersBulkEdit = useCallback(() => {
    setPlaceholderBulkEditMode(false);
    setPlaceholderDraftList([]);
    setPlaceholderBulkEditBaselineServerIds([]);
    setPlaceholderDeletePending(null);
    const channelId =
      channelInlineEditor && channelInlineEditor !== "new" ? String(channelInlineEditor).trim() : "";
    if (channelId) {
      void loadChannelPlaceholders(channelId);
    }
  }, [channelInlineEditor, loadChannelPlaceholders]);

  const openPlaceholderDeleteConfirm = useCallback((draft) => {
    if (!draft?.draftKey) {
      return;
    }
    const name = String(draft.placeholderName ?? "").trim();
    const code = String(draft.attributeCode ?? "").trim();
    const label =
      name ||
      code ||
      (draft.serverId ? `запись ${String(draft.serverId).slice(0, 8)}…` : "новая строка");
    setPlaceholderDeletePending({ draftKey: draft.draftKey, label });
  }, []);

  const closePlaceholderDeleteConfirm = useCallback(() => {
    setPlaceholderDeletePending(null);
  }, []);

  const saveAllPlaceholders = useCallback(async () => {
    const channelId =
      channelInlineEditor && channelInlineEditor !== "new" ? String(channelInlineEditor).trim() : "";
    if (!channelId) {
      return;
    }
    for (let i = 0; i < placeholderDraftList.length; i++) {
      const d = placeholderDraftList[i];
      const name = String(d.placeholderName ?? "").trim();
      const code = String(d.attributeCode ?? "").trim();
      if (!name || !code) {
        showSystemErrorToast(`Строка ${i + 1}: укажите имя плейсхолдера и параметр (атрибут)`);
        return;
      }
    }
    setSavingChannelPlaceholder(true);
    try {
      const currentServerIds = new Set(
        placeholderDraftList
          .map((d) => d.serverId)
          .filter(Boolean)
          .map((x) => String(x).trim())
      );
      for (const bid of placeholderBulkEditBaselineServerIds) {
        const id = String(bid ?? "").trim();
        if (!id || currentServerIds.has(id)) {
          continue;
        }
        await ncSend(apiBaseUrl, `/template-placeholders/${id}`, "DELETE");
      }
      for (let i = 0; i < placeholderDraftList.length; i++) {
        const draft = placeholderDraftList[i];
        const payload = buildPayloadFromPlaceholderDraft(draft, i);
        if (draft.serverId) {
          await ncSend(apiBaseUrl, `/template-placeholders/${draft.serverId}`, "PUT", payload);
        } else {
          await ncSend(apiBaseUrl, `/template-channels/${channelId}/placeholders`, "POST", payload);
        }
      }
      showSystemSuccessToast(
        placeholderDraftList.length > 0 ? "Плейсхолдеры сохранены" : "Список плейсхолдеров обновлён"
      );
      setPlaceholderBulkEditMode(false);
      setPlaceholderDraftList([]);
      setPlaceholderBulkEditBaselineServerIds([]);
      setPlaceholderDeletePending(null);
      void loadChannelPlaceholders(channelId);
    } catch (e) {
      showSystemErrorToast(String(e.message || e));
    } finally {
      setSavingChannelPlaceholder(false);
    }
  }, [
    apiBaseUrl,
    channelInlineEditor,
    loadChannelPlaceholders,
    placeholderBulkEditBaselineServerIds,
    placeholderDraftList,
    showSystemErrorToast,
    showSystemSuccessToast
  ]);

  const onAddBinding = useCallback(async () => {
    const channelId = String(bindNew.templateChannelId ?? "").trim();
    const paramCode = String(bindNew.sourceAttributeCode ?? "").trim();
    setRecipientParamError(false);
    if (!channelId) {
      showSystemErrorToast("Выберите канал");
      return;
    }
    if (!paramCode) {
      setRecipientParamError(true);
      showSystemErrorToast("Выберите параметр получателя");
      return;
    }
    const selCh = channels.find((c) => String(c.id) === channelId);
    if (!selCh) {
      showSystemErrorToast("Канал не найден в списке вкладки «Каналы»");
      return;
    }
    try {
      await ncSend(apiBaseUrl, `/template-channels/${channelId}/recipient-bindings`, "POST", {
        channelCode: String(selCh.channelCode ?? "").trim() || "EMAIL",
        recipientRole: "TO",
        sourceAttributeCode: paramCode,
        isRequired: false,
        multiplicity: "SINGLE"
      });
      showSystemSuccessToast("Получатель добавлен");
      setRecipientAddFormOpen(false);
      setBindNew({ templateChannelId: "", sourceAttributeCode: "" });
      void loadTemplateRecipientBindings();
    } catch (e) {
      showSystemErrorToast(String(e.message || e));
    }
  }, [
    apiBaseUrl,
    bindNew.sourceAttributeCode,
    bindNew.templateChannelId,
    channels,
    loadTemplateRecipientBindings,
    showSystemErrorToast,
    showSystemSuccessToast
  ]);

  const openRecipientAddForm = useCallback(() => {
    setRecipientParamError(false);
    setRecipientAddFormOpen(true);
  }, []);

  const cancelRecipientAddForm = useCallback(() => {
    setRecipientAddFormOpen(false);
    setRecipientParamError(false);
    setBindNew({ templateChannelId: "", sourceAttributeCode: "" });
  }, []);

  const openRecipientBindingDeleteConfirm = useCallback((bid) => {
    const id = String(bid ?? "").trim();
    if (!id) {
      return;
    }
    setRecipientBindingDeleteId(id);
  }, []);

  const closeRecipientBindingDeleteConfirm = useCallback(() => {
    if (!deletingRecipientBindingId) {
      setRecipientBindingDeleteId(null);
    }
  }, [deletingRecipientBindingId]);

  const confirmDeleteRecipientBinding = useCallback(async () => {
    const bid = recipientBindingDeleteId ? String(recipientBindingDeleteId).trim() : "";
    setRecipientBindingDeleteId(null);
    if (!bid) {
      return;
    }
    setDeletingRecipientBindingId(bid);
    try {
      await ncSend(apiBaseUrl, `/template-recipient-bindings/${bid}`, "DELETE");
      showSystemSuccessToast("Получатель удалён");
      void loadTemplateRecipientBindings();
    } catch (e) {
      showSystemErrorToast(String(e.message || e));
    } finally {
      setDeletingRecipientBindingId(null);
    }
  }, [
    apiBaseUrl,
    loadTemplateRecipientBindings,
    recipientBindingDeleteId,
    showSystemErrorToast,
    showSystemSuccessToast
  ]);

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

  const renderPlaceholderBulkEditRow = (draft, rowIndex) => {
    const draftDisabled = savingChannel || savingChannelPlaceholder || reorderingPlaceholders;
    const phParamPickerId = `nb-channel-ph-${draft.draftKey}`;
    const orderNum = rowIndex + 1;
    const autoColW = draft.columnAutoWidth !== false;
    return (
      <tr key={draft.draftKey} className="notification-templates-placeholder-draft-row">
        <td className="notification-templates-recipient-table-cell notification-templates-placeholder-order-cell">
          <Input
            readOnly
            label=""
            className="notification-template-channel-cell-control notification-templates-placeholder-order-readonly"
            value={String(orderNum)}
            size="m"
            disabled={draftDisabled}
            aria-label="Порядок"
          />
        </td>
        <td className="notification-templates-recipient-table-cell">
          <Input
            label=""
            className="notification-template-channel-cell-control"
            value={draft.placeholderName}
            onChange={(e) => updatePlaceholderDraft(draft.draftKey, { placeholderName: e.target.value })}
            disabled={draftDisabled}
            placeholder="Напр. EMP_LIST"
            autoComplete="off"
            size="m"
            aria-label="Имя в шаблоне"
          />
        </td>
        <td className="notification-templates-recipient-table-cell">
          <TemplateRecipientParamPicker
            id={phParamPickerId}
            value={draft.attributeCode}
            onChange={(code) => updatePlaceholderDraft(draft.draftKey, { attributeCode: code })}
            resolvedRows={resolvedToolbarAttributes}
            loading={resolvedAttrListLoading}
            disabled={draftDisabled}
            variant="dsCombo"
            portalDarkTheme={isDarkThemeEnabled}
          />
        </td>
        <td className="notification-templates-recipient-table-cell notification-templates-placeholder-table-cell--check">
          <Checkbox
            checked={Boolean(draft.isTable)}
            disabled={draftDisabled}
            onChange={(e) => updatePlaceholderDraft(draft.draftKey, { isTable: e.target.checked })}
            aria-label="Таблица"
          />
        </td>
        <td className="notification-templates-recipient-table-cell notification-templates-placeholder-table-cell--check">
          <Checkbox
            checked={autoColW}
            disabled={draftDisabled}
            onChange={(e) =>
              updatePlaceholderDraft(draft.draftKey, {
                columnAutoWidth: e.target.checked,
                ...(e.target.checked ? { columnWidthPx: "" } : {})
              })
            }
            aria-label="Автоширина столбца"
          />
        </td>
        <td className="notification-templates-recipient-table-cell">
          <Input
            label=""
            className="notification-template-channel-cell-control"
            value={autoColW ? "" : String(draft.columnWidthPx ?? "").trim()}
            onChange={(e) => updatePlaceholderDraft(draft.draftKey, { columnWidthPx: e.target.value })}
            disabled={draftDisabled || autoColW}
            type="number"
            min={1}
            max={4096}
            inputMode="numeric"
            autoComplete="off"
            size="m"
            aria-label="Ширина столбца, px"
          />
        </td>
        <td className="notification-templates-recipient-table-cell notification-templates-placeholder-table-cell--check">
          <Checkbox
            checked={Boolean(draft.lineWrap !== false)}
            disabled={draftDisabled}
            onChange={(e) => updatePlaceholderDraft(draft.draftKey, { lineWrap: e.target.checked })}
            aria-label="Перенос строк"
          />
        </td>
        <td className="notification-templates-recipient-table-cell">
          <NbSimpleSelect
            label=""
            size="m"
            className="nb-simple-select--channel-cell notification-template-channel-cell-control"
            value={draft.valueType ?? "text"}
            onChange={(v) => {
              const nextType = String(v || "text").toLowerCase() || "text";
              const opts = nbPlaceholderFormatOptionsForType(nextType);
              updatePlaceholderDraft(draft.draftKey, {
                valueType: nextType,
                displayFormat: opts[0]?.value ?? ""
              });
            }}
            options={NB_PLACEHOLDER_VALUE_TYPE_OPTIONS}
            disabled={draftDisabled}
            aria-label="Тип данных"
          />
        </td>
        <td className="notification-templates-recipient-table-cell">
          <NbSimpleSelect
            label=""
            size="m"
            className="nb-simple-select--channel-cell notification-template-channel-cell-control"
            value={draft.displayFormat ?? ""}
            onChange={(v) => updatePlaceholderDraft(draft.draftKey, { displayFormat: v ?? "" })}
            options={nbPlaceholderFormatOptionsForType(draft.valueType)}
            disabled={draftDisabled}
            aria-label="Формат отображения"
          />
        </td>
        <td className="notification-templates-recipient-table-cell">
          <NbSimpleSelect
            label=""
            size="m"
            className="nb-simple-select--channel-cell notification-template-channel-cell-control"
            value={draft.horizAlign ?? "СЛЕВА"}
            onChange={(v) => updatePlaceholderDraft(draft.draftKey, { horizAlign: v || "СЛЕВА" })}
            options={NB_PLACEHOLDER_HORIZ_ALIGN_OPTIONS}
            disabled={draftDisabled}
            aria-label="Выравнивание горизонтальное"
          />
        </td>
        <td className="notification-templates-recipient-table-cell">
          <NbSimpleSelect
            label=""
            size="m"
            className="nb-simple-select--channel-cell notification-template-channel-cell-control"
            value={draft.vertAlign ?? "ВЕРХ"}
            onChange={(v) => updatePlaceholderDraft(draft.draftKey, { vertAlign: v || "ВЕРХ" })}
            options={NB_PLACEHOLDER_VERT_ALIGN_OPTIONS}
            disabled={draftDisabled}
            aria-label="Выравнивание вертикальное"
          />
        </td>
        <td className="notification-template-channel-actions-cell">
          <div className="notification-template-channel-actions notification-templates-placeholder-inline-actions">
            <Button
              type="button"
              variant="secondary"
              color="error"
              size="s"
              className="row-action-button"
              onClick={() => openPlaceholderDeleteConfirm(draft)}
              disabled={draftDisabled || channelPlaceholdersLoading}
              aria-label="Удалить плейсхолдер"
              iconButton={<IconTrash aria-hidden />}
            />
          </div>
        </td>
      </tr>
    );
  };

  const renderChannelExpandPanel = () => (
    <div className="notification-template-channel-expand-outside">
      <div className="notification-template-channel-expand-panel notification-template-channel-expand-panel--flex">
          <div className="notification-template-channel-expand-tabs-shell">
            <div className="notification-template-channel-expand-tabs-row">
              <Tabs className="notification-template-channel-expand-tabs">
                <Tabs.Tab
                  label="Плейсхолдеры"
                  active={channelExpandTab === "placeholders"}
                  onClick={() => setChannelExpandTab("placeholders")}
                />
                <Tabs.Tab
                  label="Настройка шаблона"
                  active={channelExpandTab === "template"}
                  onClick={() => setChannelExpandTab("template")}
                />
              </Tabs>
              {channelExpandTab === "placeholders" &&
              channelInlineEditor &&
              channelInlineEditor !== "new" ? (
                <div className="notification-template-channel-expand-tabs-actions">
                  <div className="notification-template-channel-expand-tabs-actions-inner">
                    {placeholderBulkEditMode ? (
                      <>
                        <Button
                          type="button"
                          variant="secondary"
                          color="brand"
                          size="s"
                          onClick={() => void saveAllPlaceholders()}
                          disabled={
                            savingChannel ||
                            savingChannelPlaceholder ||
                            channelPlaceholdersLoading ||
                            reorderingPlaceholders
                          }
                          aria-label="Сохранить плейсхолдеры"
                        >
                          Сохранить
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          color="grey"
                          size="s"
                          onClick={cancelPlaceholdersBulkEdit}
                          disabled={
                            savingChannel ||
                            savingChannelPlaceholder ||
                            channelPlaceholdersLoading ||
                            reorderingPlaceholders
                          }
                          aria-label="Отменить изменения плейсхолдеров"
                        >
                          Отменить
                        </Button>
                      </>
                    ) : (
                      <Button
                        type="button"
                        variant="secondary"
                        color="brand"
                        size="s"
                        onClick={openPlaceholdersBulkEdit}
                        disabled={
                          savingChannel ||
                          savingChannelPlaceholder ||
                          channelPlaceholdersLoading ||
                          reorderingPlaceholders
                        }
                        aria-label="Изменить плейсхолдеры"
                      >
                        Изменить
                      </Button>
                    )}
                  </div>
                </div>
              ) : null}
            </div>
            <div className="notification-template-channel-expand-tab-panel">
              {channelExpandTab === "template" ? (
                <div className="notification-template-channel-expand-template-tab">
                  <div className="notification-template-channel-expand-field notification-template-channel-subject-field">
                    <Input
                      label="Заголовок шаблона"
                      className="notification-template-channel-subject-input"
                      value={channelForm.subjectTemplate}
                      onChange={(e) => setChannelForm((c) => ({ ...c, subjectTemplate: e.target.value }))}
                      disabled={savingChannel}
                      aria-label="Заголовок шаблона"
                      autoComplete="off"
                      size="m"
                    />
                  </div>
                  <div className="notification-template-channel-expand-field notification-template-channel-editor-field">
                    <NotificationTemplateChannelHtmlEditor
                      ref={channelHtmlEditorRef}
                      isDarkTheme={isDarkThemeEnabled}
                      htmlRootId="nb-channel-template-quill-root"
                      ariaLabel="Текст шаблона канала"
                      fillParentHeight
                      editorKey={channelInlineEditor || "off"}
                      value={channelForm.bodyHtml}
                      onChange={(html) => setChannelForm((c) => ({ ...c, bodyHtml: html }))}
                      readOnly={savingChannel}
                      resolvedAttributes={resolvedToolbarAttributes}
                      channelPlaceholders={channelPlaceholders}
                      inactiveAttributeCodesUpper={inactiveTemplateParamCodesUpper}
                      attributeListLoading={resolvedAttrListLoading}
                    />
                  </div>
                </div>
              ) : (
                <div className="notification-template-channel-expand-field notification-template-channel-expand-placeholders-tab">
                  {channelInlineEditor === "new" ? (
                    <Typography variant="Body2-Regular" color="secondary">
                      Сохраните канал, затем откройте его снова — чтобы привязать плейсхолдеры к параметрам события.
                    </Typography>
                  ) : channelPlaceholdersLoading ? (
                    <Typography variant="Body2-Regular" color="secondary">
                      Загрузка…
                    </Typography>
                  ) : (
                    <>
                      <div
                        ref={placeholderTableWrapperRef}
                        className="table-wrapper notification-templates-placeholder-table-wrap"
                      >
                        <table
                          className="employee-grid"
                          style={{
                            width: `${placeholderTableTotalWidthPx}px`,
                            minWidth: `${placeholderTableTotalWidthPx}px`,
                            maxWidth: `${placeholderTableTotalWidthPx}px`,
                            tableLayout: "fixed"
                          }}
                        >
                          <colgroup>
                            {PLACEHOLDER_TABLE_COL_KEYS.map((key) => {
                              const w = placeholderColWidths[key] ?? DEFAULT_PLACEHOLDER_COL_WIDTHS[key];
                              return (
                                <col
                                  key={key}
                                  style={{
                                    width: `${w}px`,
                                    minWidth: `${w}px`,
                                    maxWidth: `${w}px`
                                  }}
                                />
                              );
                            })}
                            <col
                              style={{
                                width: `${placeholderActionsColWidthPx}px`,
                                minWidth: `${placeholderActionsColWidthPx}px`,
                                maxWidth: `${placeholderActionsColWidthPx}px`
                              }}
                            />
                          </colgroup>
                          <thead>
                            <tr>
                              {PLACEHOLDER_TABLE_COLUMNS.map((col) => (
                                <th key={col.key} className={CLAIMS_ISSUES_TABLE_HEAD_TH_CLASSNAME}>
                                  <div className="employee-grid-header-cell-inner">
                                    <div className="column-sort-button">
                                      <Typography variant="Body2-Medium" color="inherit">
                                        {col.title}
                                      </Typography>
                                    </div>
                                    <span
                                      className="column-resize-handle"
                                      onMouseDown={(event) =>
                                        handlePlaceholderColumnResizeStart(col.key, event)
                                      }
                                      role="presentation"
                                    />
                                  </div>
                                </th>
                              ))}
                              <th
                                className={CLAIMS_ISSUES_TABLE_HEAD_TH_CLASSNAME}
                                style={{ width: placeholderActionsColWidthPx }}
                                aria-label="Действия"
                                scope="col"
                              >
                                <div className="employee-grid-header-cell-inner">
                                  <div className="column-sort-button">
                                    <span aria-hidden>{"\u00a0"}</span>
                                  </div>
                                  <span
                                    className="column-resize-handle"
                                    onMouseDown={(event) =>
                                      handlePlaceholderColumnResizeStart(PLACEHOLDER_COL_ACTIONS_KEY, event)
                                    }
                                    role="presentation"
                                  />
                                </div>
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {placeholderBulkEditMode ? (
                              <>
                                {placeholderDraftList.length === 0 ? (
                                  <tr>
                                    <td colSpan={PLACEHOLDER_TABLE_COL_KEYS.length + 1}>
                                      <Typography variant="Body2-Regular" color="secondary">
                                        Нет строк. Нажмите «Добавить» ниже, чтобы добавить плейсхолдер.
                                      </Typography>
                                    </td>
                                  </tr>
                                ) : null}
                                {placeholderDraftList.map((d, i) => renderPlaceholderBulkEditRow(d, i))}
                                <tr className="notification-templates-placeholder-add-row">
                                  <td colSpan={PLACEHOLDER_TABLE_COL_KEYS.length + 1}>
                                    <Button
                                      type="button"
                                      variant="secondary"
                                      color="brand"
                                      size="s"
                                      onClick={appendPlaceholderDraftRow}
                                      disabled={
                                        savingChannel ||
                                        savingChannelPlaceholder ||
                                        channelPlaceholdersLoading ||
                                        reorderingPlaceholders
                                      }
                                      aria-label="Добавить плейсхолдер"
                                      startIcon={<IconPlus aria-hidden />}
                                    >
                                      Добавить
                                    </Button>
                                  </td>
                                </tr>
                              </>
                            ) : null}
                            {!placeholderBulkEditMode && channelPlaceholdersSorted.length === 0 ? (
                              <tr>
                                <td colSpan={PLACEHOLDER_TABLE_COL_KEYS.length + 1}>
                                  <Typography variant="Body2-Regular" color="secondary">
                                    Нет записей. Нажмите «Изменить», если в HTML нужна подстановка из параметра (в
                                    т.ч. табличная).
                                  </Typography>
                                </td>
                              </tr>
                            ) : null}
                            {!placeholderBulkEditMode
                              ? channelPlaceholdersSorted.map((p, rowIndex) => {
                              const rowId = pickApiField(p, ["id"], "");
                              const phName = String(
                                pickApiField(p, ["placeholderName", "placeholder_name"], "") ?? ""
                              );
                              const attrCode = String(
                                pickApiField(p, ["attributeCode", "attribute_code"], "") ?? ""
                              );
                              const isTable = Boolean(pickApiField(p, ["isTable", "is_table"], false));
                              const columnAutoWidthPh =
                                pickApiField(p, ["columnAutoWidth", "table_column_auto_width"], true) !== false;
                              const colWidthRaw = pickApiField(p, ["columnWidthPx", "table_column_width_px"], null);
                              const colWidthLabel =
                                !columnAutoWidthPh && colWidthRaw != null && colWidthRaw !== ""
                                  ? String(colWidthRaw)
                                  : "—";
                              const lineWrapPh = pickApiField(p, ["lineWrap", "line_wrap"], true);
                              const lineWrap = lineWrapPh !== false;
                              const valueType = String(
                                pickApiField(p, ["valueType", "value_type"], "text") ?? "text"
                              );
                              const displayFormat = String(
                                pickApiField(p, ["displayFormat", "display_format"], "") ?? ""
                              );
                              const horizAlign = String(
                                pickApiField(p, ["horizAlign", "horiz_align"], "СЛЕВА") ?? ""
                              );
                              const vertAlign = String(
                                pickApiField(p, ["vertAlign", "vert_align"], "ВЕРХ") ?? ""
                              );
                              const typeLabel =
                                NB_PLACEHOLDER_VALUE_TYPE_OPTIONS.find((o) => o.value === valueType)?.label ??
                                valueType;
                              const formatOpt = nbPlaceholderFormatOptionsForType(valueType).find(
                                (o) => o.value === displayFormat
                              );
                              const formatLabel = formatOpt?.label ?? (displayFormat || "—");
                              const attrDescTip = String(
                                attrCode ? recipientParamDescriptionByCode.get(attrCode) ?? "" : ""
                              ).trim();
                              const rowKey = rowId || `${phName}-${attrCode}`;
                              const rowActionsLocked =
                                savingChannel ||
                                savingChannelPlaceholder ||
                                !rowId ||
                                placeholderBulkEditMode ||
                                reorderingPlaceholders;
                              const rowIdStr = String(rowId ?? "").trim();
                              const canDragPlaceholderRow = Boolean(rowIdStr) && !rowActionsLocked;
                              return (
                                <tr
                                  key={rowKey}
                                  className={
                                    placeholderDragOverRowId === rowIdStr
                                      ? "notification-templates-placeholder-row--drag-over"
                                      : undefined
                                  }
                                  onDragOver={(e) => {
                                    if (placeholderBulkEditMode || reorderingPlaceholders) {
                                      return;
                                    }
                                    e.preventDefault();
                                    e.dataTransfer.dropEffect = "move";
                                  }}
                                  onDragEnter={() => {
                                    if (!placeholderBulkEditMode && !reorderingPlaceholders) {
                                      setPlaceholderDragOverRowId(rowIdStr);
                                    }
                                  }}
                                  onDragLeave={(e) => {
                                    if (!e.currentTarget.contains(e.relatedTarget)) {
                                      setPlaceholderDragOverRowId((prev) =>
                                        prev === rowIdStr ? null : prev
                                      );
                                    }
                                  }}
                                  onDrop={(e) => {
                                    e.preventDefault();
                                    setPlaceholderDragOverRowId(null);
                                    if (placeholderBulkEditMode || reorderingPlaceholders) {
                                      return;
                                    }
                                    const draggedId = e.dataTransfer.getData("text/plain").trim();
                                    if (!draggedId || draggedId === rowIdStr) {
                                      return;
                                    }
                                    const fromIdx = channelPlaceholdersSorted.findIndex(
                                      (row) =>
                                        String(pickApiField(row, ["id"], "")).trim() === draggedId
                                    );
                                    if (fromIdx < 0) {
                                      return;
                                    }
                                    void applyPlaceholderReorder(fromIdx, rowIndex);
                                  }}
                                >
                                  <td
                                    className="notification-templates-recipient-table-cell notification-templates-placeholder-order-cell"
                                    draggable={canDragPlaceholderRow}
                                    aria-label={
                                      canDragPlaceholderRow
                                        ? `Перетащить строку ${rowIndex + 1}`
                                        : undefined
                                    }
                                    onDragStart={(e) => {
                                      if (!canDragPlaceholderRow) {
                                        return;
                                      }
                                      e.dataTransfer.setData("text/plain", rowIdStr);
                                      e.dataTransfer.effectAllowed = "move";
                                    }}
                                    onDragEnd={() => {
                                      setPlaceholderDragOverRowId(null);
                                    }}
                                  >
                                    <Typography
                                      variant="Body1-Medium"
                                      color="inherit"
                                      component="span"
                                      className="notification-templates-placeholder-order-num"
                                    >
                                      {rowIndex + 1}
                                    </Typography>
                                    <span
                                      className={
                                        canDragPlaceholderRow
                                          ? "notification-templates-placeholder-drag-grip"
                                          : "notification-templates-placeholder-drag-grip notification-templates-placeholder-drag-grip--disabled"
                                      }
                                      aria-hidden={!canDragPlaceholderRow}
                                    >
                                      <IconDragHandle />
                                    </span>
                                  </td>
                                  <td className="notification-templates-recipient-table-cell">
                                    <Typography
                                      variant="Body1-Medium"
                                      color="inherit"
                                      className="notification-constructor-grid-cell-text"
                                    >
                                      {phName || "—"}
                                    </Typography>
                                  </td>
                                  <td className="notification-templates-recipient-table-cell">
                                    <Typography
                                      variant="Body1-Medium"
                                      color="inherit"
                                      className="notification-constructor-grid-cell-text"
                                      {...(attrDescTip ? { "data-tooltip": attrDescTip } : {})}
                                    >
                                      {attrCode || "—"}
                                    </Typography>
                                  </td>
                                  <td className="notification-templates-recipient-table-cell">
                                    <Typography
                                      variant="Body1-Medium"
                                      color="inherit"
                                      className="notification-constructor-grid-cell-text"
                                    >
                                      {cellYesNo(isTable)}
                                    </Typography>
                                  </td>
                                  <td className="notification-templates-recipient-table-cell">
                                    <Typography
                                      variant="Body1-Medium"
                                      color="inherit"
                                      className="notification-constructor-grid-cell-text"
                                    >
                                      {cellYesNo(columnAutoWidthPh)}
                                    </Typography>
                                  </td>
                                  <td className="notification-templates-recipient-table-cell">
                                    <Typography
                                      variant="Body1-Medium"
                                      color="inherit"
                                      className="notification-constructor-grid-cell-text"
                                    >
                                      {colWidthLabel}
                                    </Typography>
                                  </td>
                                  <td className="notification-templates-recipient-table-cell">
                                    <Typography
                                      variant="Body1-Medium"
                                      color="inherit"
                                      className="notification-constructor-grid-cell-text"
                                    >
                                      {cellYesNo(lineWrap)}
                                    </Typography>
                                  </td>
                                  <td className="notification-templates-recipient-table-cell">
                                    <Typography
                                      variant="Body1-Medium"
                                      color="inherit"
                                      className="notification-constructor-grid-cell-text"
                                    >
                                      {typeLabel}
                                    </Typography>
                                  </td>
                                  <td className="notification-templates-recipient-table-cell">
                                    <Typography
                                      variant="Body1-Medium"
                                      color="inherit"
                                      className="notification-constructor-grid-cell-text"
                                    >
                                      {formatLabel}
                                    </Typography>
                                  </td>
                                  <td className="notification-templates-recipient-table-cell">
                                    <Typography
                                      variant="Body1-Medium"
                                      color="inherit"
                                      className="notification-constructor-grid-cell-text"
                                    >
                                      {horizAlign || "—"}
                                    </Typography>
                                  </td>
                                  <td className="notification-templates-recipient-table-cell">
                                    <Typography
                                      variant="Body1-Medium"
                                      color="inherit"
                                      className="notification-constructor-grid-cell-text"
                                    >
                                      {vertAlign || "—"}
                                    </Typography>
                                  </td>
                                  <td
                                    className="notification-template-channel-actions-cell"
                                    aria-hidden
                                  />
                                </tr>
                              );
                            })
                              : null}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
    </div>
  );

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
                    key={`tpl-col-${column.key}`}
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
                    <th key={`tpl-f-${column.key}`} className={CLAIMS_ISSUES_TABLE_HEAD_TH_CLASSNAME}>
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
                                className="nb-tpl-filter-checkbox-multi"
                                options={eventTypeMultiFilterOptions}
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
                      tplInactiveRowHighlight.enabled &&
                      !isSelected &&
                      isTplListRowInactive(row)
                        ? tplInactiveRowHighlight.color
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
                          } else if (column.key === "version") {
                            display = row.version != null && row.version !== "" ? String(row.version) : "—";
                          } else if (column.key === "isActive") {
                            display = cellYesNo(row.isActive);
                          }
                          if (column.key === "eventTypeCode") {
                            const codesRaw = row.eventTypeCode;
                            const disp = eventTypeListCodesDisplay(codesRaw);
                            const tip = eventTypeCodesAggTooltip(eventTypeMetaByCode, codesRaw);
                            return (
                              <td key={column.key}>
                                <Typography
                                  variant="Body1-Medium"
                                  color="inherit"
                                  className="notification-constructor-grid-cell-text"
                                  {...(tip ? { "data-tooltip": tip } : {})}
                                >
                                  {disp}
                                </Typography>
                              </td>
                            );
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
            <h2>{!draft.id ? "Новый шаблон" : "Шаблон уведомления"}</h2>
            <div className="employee-card-full-name employee-card-full-name-header notification-aqg-card-header-code">
              {draft.id ? String(draft.code ?? "").trim() || "—" : "\u00a0"}
            </div>
            <NbFilterLikeResetIconButton
              onClick={closeCard}
              aria-label="Закрыть карточку"
              data-tooltip="Закрыть"
            />
          </div>
          <div className="employee-card-panel-body notification-aqg-card-body">
            <NbCardFieldGridWidthProvider
              storageKey={NB_CARD_FIELD_GRID_STORAGE_KEYS.templates}
              columns={3}
            >
            <div
              className="employee-card-tabs employee-card-tabs-report-style notification-constructor-inner-tabs"
              role="tablist"
              aria-label="Вкладки шаблона уведомления"
            >
              <Button
                type="button"
                role="tab"
                aria-selected={templateCardTab === TEMPLATE_CARD_TAB.MAIN}
                variant={templateCardTab === TEMPLATE_CARD_TAB.MAIN ? "primary" : "secondary"}
                color="brand"
                size="s"
                className={`employee-card-tab${templateCardTab === TEMPLATE_CARD_TAB.MAIN ? " active" : ""}`}
                onClick={() => setTemplateCardTab(TEMPLATE_CARD_TAB.MAIN)}
              >
                Основные параметры
              </Button>
              <Button
                type="button"
                role="tab"
                aria-selected={templateCardTab === TEMPLATE_CARD_TAB.CHANNELS}
                variant={templateCardTab === TEMPLATE_CARD_TAB.CHANNELS ? "primary" : "secondary"}
                color="brand"
                size="s"
                className={`employee-card-tab${templateCardTab === TEMPLATE_CARD_TAB.CHANNELS ? " active" : ""}`}
                disabled={templateSecondaryTabsLocked}
                onClick={() => setTemplateCardTab(TEMPLATE_CARD_TAB.CHANNELS)}
              >
                Каналы
              </Button>
              <Button
                type="button"
                role="tab"
                aria-selected={templateCardTab === TEMPLATE_CARD_TAB.RECIPIENTS}
                variant={templateCardTab === TEMPLATE_CARD_TAB.RECIPIENTS ? "primary" : "secondary"}
                color="brand"
                size="s"
                className={`employee-card-tab${templateCardTab === TEMPLATE_CARD_TAB.RECIPIENTS ? " active" : ""}`}
                disabled={templateSecondaryTabsLocked}
                onClick={() => setTemplateCardTab(TEMPLATE_CARD_TAB.RECIPIENTS)}
              >
                Получатели
              </Button>
            </div>

            <div
              className={`notification-templates-card-tab-panel${
                templateCardTab === TEMPLATE_CARD_TAB.CHANNELS
                  ? " notification-templates-card-tab-panel--channels-layout"
                  : ""
              }`}
            >
              {templateCardTab === TEMPLATE_CARD_TAB.MAIN ? (
                !cardEditMode && draft.id ? (
                  <section className="employee-card-section notification-aqg-top-section notification-aqg-sql-group-readonly notification-dep-card-fields notification-dep-card-fields--readonly">
                    <div className="employee-card-section-header">
                      <h3>Свойства</h3>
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
                          <InputFieldOverflowTooltipWrap useHoverCapture>
                            <Input
                              label="Версия"
                              value={draft.version != null ? String(draft.version) : ""}
                              readOnly
                              size="m"
                              autoComplete="off"
                            />
                          </InputFieldOverflowTooltipWrap>
                        </div>
                        <div className="employee-card-param employee-card-param-span-two">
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
                      <NotificationTemplateMainEventTypesTable
                        metaByCode={eventTypeMetaByCode}
                        aggRaw={draft.eventTypeFromRules}
                      />
                    </div>
                  </section>
                ) : (
                  <div className="employee-card-main-tab-content-edit-mode notification-aqg-card-edit-wrap">
                    <section className="employee-card-section notification-aqg-top-section">
                      <div className="employee-card-section-header">
                        <h3>Свойства</h3>
                        <div className="employee-card-section-actions">
                          <Button
                            type="button"
                            variant="primary"
                            color="brand"
                            size="s"
                            onClick={() => void onSaveTemplate()}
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
                              label="Код"
                              value={draft.code}
                              onChange={(e) => setDraft((d) => ({ ...d, code: e.target.value }))}
                              disabled={Boolean(draft.id)}
                              size="m"
                              autoComplete="off"
                            />
                          </div>
                          <div className="employee-card-param employee-card-param-span-two">
                            <Input
                              label="Наименование"
                              value={draft.name}
                              onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                              size="m"
                              autoComplete="off"
                            />
                          </div>
                        </div>
                        <div className="employee-card-params-row">
                          <div className="employee-card-param">
                            <Input
                              label="Версия"
                              type="number"
                              value={draft.version}
                              onChange={(e) =>
                                setDraft((d) => ({ ...d, version: Number.parseInt(e.target.value, 10) || 0 }))
                              }
                              size="m"
                            />
                          </div>
                          <div className="employee-card-param employee-card-param-span-two">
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
                        <NotificationTemplateMainEventTypesTable
                          metaByCode={eventTypeMetaByCode}
                          aggRaw={draft.eventTypeFromRules}
                        />
                      </div>
                    </section>
                  </div>
                )
              ) : null}

              {templateCardTab === TEMPLATE_CARD_TAB.CHANNELS ? (
                <section className="employee-card-section notification-templates-card-channels-section notification-templates-card-channels-section--fill">
                  <div className="employee-card-section-header">
                    <h3>Каналы</h3>
                    <div className="employee-card-section-actions">
                      <Button
                        type="button"
                        variant="secondary"
                        color="brand"
                        size="s"
                        onClick={onNewChannel}
                        disabled={!draft.id || channelInlineEditor === "new"}
                        startIcon={<IconPlus aria-hidden />}
                      >
                        Новый канал
                      </Button>
                    </div>
                  </div>
              {!draft.id ? (
                <p className="notification-constructor-hint">Сохраните шаблон, чтобы добавить каналы.</p>
              ) : (
                <div className="notification-templates-channels-stack">
                  <div
                    ref={channelTableWrapperRef}
                    className="table-wrapper notification-templates-channel-table-wrap notification-templates-channel-table-scroll-host"
                    tabIndex={0}
                  >
                    <table
                      className="employee-grid notification-templates-channel-grid"
                      style={{
                        width: "100%",
                        tableLayout: "fixed"
                      }}
                    >
                      <colgroup>
                        {CHANNEL_TABLE_COL_KEYS.map((key) => (
                          <col
                            key={key}
                            style={{
                              width: `${channelTableColPercents[key] ?? 0}%`
                            }}
                          />
                        ))}
                        <col style={{ width: `${channelTableColPercents.actions ?? 0}%` }} />
                      </colgroup>
                      <thead>
                        <tr>
                          {CHANNEL_TABLE_COLUMNS.map((col, idx) => (
                            <th key={col.key}>
                              <div className="employee-grid-header-cell-inner">
                                <div className="column-sort-button">
                                  <span>{col.title}</span>
                                </div>
                                {idx < CHANNEL_TABLE_COL_KEYS.length - 1 ? (
                                  <span
                                    className="column-resize-handle"
                                    onMouseDown={(event) => handleChannelPairResizeStart(idx, event)}
                                    role="presentation"
                                  />
                                ) : null}
                              </div>
                            </th>
                          ))}
                          <th
                            className="notification-template-channel-actions-header"
                            style={{ width: CHANNEL_TABLE_ACTIONS_COL_WIDTH }}
                            aria-label="Действия"
                            scope="col"
                          >
                            <div className="employee-grid-header-cell-inner">
                              <div className="column-sort-button">
                                <span aria-hidden>{"\u00a0"}</span>
                              </div>
                            </div>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {channels.map((ch) => {
                          const chId = String(ch.id);
                          const isEditingChannel = channelInlineEditor === chId;
                          const rowClassNames = [
                            selectedChannelId === chId || isEditingChannel ? "selected-row" : "",
                            isEditingChannel ? "notification-template-channel-editing-row" : ""
                          ]
                            .join(" ")
                            .trim();
                          return (
                            <Fragment key={ch.id}>
                              <tr
                                className={rowClassNames}
                                tabIndex={isEditingChannel ? -1 : 0}
                                role={isEditingChannel ? undefined : "button"}
                                onClick={isEditingChannel ? undefined : () => openChannelEditor(ch)}
                                onKeyDown={
                                  isEditingChannel
                                    ? undefined
                                    : (e) => {
                                        if (e.key === "Enter" || e.key === " ") {
                                          e.preventDefault();
                                          openChannelEditor(ch);
                                        }
                                      }
                                }
                              >
                                {isEditingChannel ? (
                                  <>
                                    <td
                                      className="notification-templates-channel-data-cell"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <Input
                                        type="text"
                                        className="notification-template-channel-cell-control"
                                        value={channelForm.channelName}
                                        onChange={(e) =>
                                          setChannelForm((c) => ({ ...c, channelName: e.target.value }))
                                        }
                                        disabled={savingChannel}
                                        placeholder="Описание канала"
                                        aria-label="Наименование канала"
                                        autoComplete="off"
                                        size="m"
                                      />
                                    </td>
                                    <td
                                      className="notification-templates-channel-data-cell"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <NbSimpleSelect
                                        label=""
                                        size="m"
                                        className="nb-simple-select--channel-cell notification-template-channel-cell-control"
                                        value={channelForm.channelCode}
                                        onChange={(v) =>
                                          setChannelForm((c) => ({ ...c, channelCode: v }))
                                        }
                                        disabled={savingChannel}
                                        options={CHANNEL_CODE_OPTIONS}
                                        aria-label="Канал"
                                      />
                                    </td>
                                    <td
                                      className="notification-templates-channel-data-cell"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <NbSimpleSelect
                                        label=""
                                        size="m"
                                        className="nb-simple-select--channel-cell notification-template-channel-cell-control"
                                        value={channelForm.locale}
                                        onChange={(v) =>
                                          setChannelForm((c) => ({ ...c, locale: v }))
                                        }
                                        disabled={savingChannel}
                                        options={CHANNEL_LOCALE_OPTIONS}
                                        aria-label="Локализация"
                                      />
                                    </td>
                                    <td
                                      className="notification-templates-channel-data-cell"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <NbSimpleSelect
                                        label=""
                                        size="m"
                                        className="nb-simple-select--channel-cell notification-template-channel-cell-control"
                                        value={channelForm.isActive ? "true" : "false"}
                                        onChange={(v) =>
                                          setChannelForm((c) => ({
                                            ...c,
                                            isActive: v === "true"
                                          }))
                                        }
                                        disabled={savingChannel}
                                        options={IS_ACTIVE_OPTIONS}
                                        aria-label="Активен"
                                      />
                                    </td>
                                    <td
                                      className="notification-template-channel-actions-cell"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <div className="notification-template-channel-actions">
                                        <Button
                                          type="button"
                                          variant="secondary"
                                          color="brand"
                                          size="s"
                                          className="row-action-button"
                                          onClick={() => void onSaveChannel()}
                                          disabled={savingChannel || !draft.id}
                                          aria-label="Сохранить канал"
                                          iconButton={<IconCheck aria-hidden />}
                                        />
                                        <Button
                                          type="button"
                                          variant="secondary"
                                          color="grey"
                                          size="s"
                                          className="row-action-button"
                                          onClick={cancelChannelInline}
                                          disabled={savingChannel}
                                          aria-label="Отменить редактирование канала"
                                          iconButton={<IconClose aria-hidden />}
                                        />
                                      </div>
                                    </td>
                                  </>
                                ) : (
                                  <>
                                    <td className="notification-templates-channel-data-cell">
                                      <Typography
                                        variant="Body1-Medium"
                                        color="inherit"
                                        className="notification-constructor-grid-cell-text"
                                      >
                                        {String(
                                          pickApiField(ch, ["channelName", "channel_name"], "") ?? ""
                                        ).trim() || "—"}
                                      </Typography>
                                    </td>
                                    <td className="notification-templates-channel-data-cell">
                                      <Typography
                                        variant="Body1-Medium"
                                        color="inherit"
                                        className="notification-constructor-grid-cell-text"
                                      >
                                        {String(ch.channelCode ?? "").trim() || "—"}
                                      </Typography>
                                    </td>
                                    <td className="notification-templates-channel-data-cell">
                                      <Typography
                                        variant="Body1-Medium"
                                        color="inherit"
                                        className="notification-constructor-grid-cell-text"
                                      >
                                        {formatChannelLocaleCell(ch.locale)}
                                      </Typography>
                                    </td>
                                    <td className="notification-templates-channel-data-cell">
                                      <Typography
                                        variant="Body1-Medium"
                                        color="inherit"
                                        className="notification-constructor-grid-cell-text"
                                      >
                                        {isActiveLabel(ch.isActive)}
                                      </Typography>
                                    </td>
                                    <td
                                      className="notification-template-channel-actions-cell"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <div className="notification-template-channel-actions">
                                        <Button
                                          type="button"
                                          variant="secondary"
                                          color="brand"
                                          size="s"
                                          className="row-action-button"
                                          onClick={(e) => openChannelEditor(ch, e)}
                                          aria-label="Изменить канал"
                                          iconButton={<IconPencil aria-hidden />}
                                        />
                                        <Button
                                          type="button"
                                          variant="secondary"
                                          color="error"
                                          size="s"
                                          className="row-action-button"
                                          onClick={(e) => void deleteChannelById(ch.id, e)}
                                          aria-label="Удалить канал"
                                          iconButton={<IconTrash aria-hidden />}
                                        />
                                      </div>
                                    </td>
                                  </>
                                )}
                              </tr>
                              {isEditingChannel && channelInlineEditor !== "new" ? (
                                <tr className="notification-template-channel-expand-row">
                                  <td colSpan={CHANNEL_TABLE_BODY_COL_SPAN}>
                                    <div className="notification-template-channel-expand-in-table">
                                      {renderChannelExpandPanel()}
                                    </div>
                                  </td>
                                </tr>
                              ) : null}
                            </Fragment>
                          );
                        })}
                        {channelInlineEditor === "new" ? (
                          <>
                            <tr className="notification-template-channel-new-row notification-template-channel-editing-row selected-row">
                              <td className="notification-templates-channel-data-cell">
                                <Input
                                  type="text"
                                  className="notification-template-channel-cell-control"
                                  value={channelForm.channelName}
                                  onChange={(e) => setChannelForm((c) => ({ ...c, channelName: e.target.value }))}
                                  placeholder="Описание канала"
                                  aria-label="Наименование канала"
                                  autoComplete="off"
                                  size="m"
                                />
                              </td>
                              <td className="notification-templates-channel-data-cell">
                                <NbSimpleSelect
                                  label=""
                                  size="m"
                                  className="nb-simple-select--channel-cell notification-template-channel-cell-control"
                                  value={channelForm.channelCode}
                                  onChange={(v) => setChannelForm((c) => ({ ...c, channelCode: v }))}
                                  options={CHANNEL_CODE_OPTIONS}
                                  aria-label="Канал"
                                />
                              </td>
                              <td className="notification-templates-channel-data-cell">
                                <NbSimpleSelect
                                  label=""
                                  size="m"
                                  className="nb-simple-select--channel-cell notification-template-channel-cell-control"
                                  value={channelForm.locale}
                                  onChange={(v) => setChannelForm((c) => ({ ...c, locale: v }))}
                                  options={CHANNEL_LOCALE_OPTIONS}
                                  aria-label="Локализация"
                                />
                              </td>
                              <td className="notification-templates-channel-data-cell">
                                <NbSimpleSelect
                                  label=""
                                  size="m"
                                  className="nb-simple-select--channel-cell notification-template-channel-cell-control"
                                  value={channelForm.isActive ? "true" : "false"}
                                  onChange={(v) =>
                                    setChannelForm((c) => ({ ...c, isActive: v === "true" }))
                                  }
                                  options={IS_ACTIVE_OPTIONS}
                                  aria-label="Активен"
                                />
                              </td>
                              <td
                                className="notification-template-channel-actions-cell"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="notification-template-channel-actions">
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    color="brand"
                                    size="s"
                                    className="row-action-button"
                                    onClick={() => void onSaveChannel()}
                                    disabled={savingChannel || !draft.id}
                                    aria-label="Сохранить канал"
                                    iconButton={<IconCheck aria-hidden />}
                                  />
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    color="grey"
                                    size="s"
                                    className="row-action-button"
                                    onClick={() => cancelChannelInline()}
                                    disabled={savingChannel}
                                    aria-label="Отменить создание канала"
                                    iconButton={<IconClose aria-hidden />}
                                  />
                                </div>
                              </td>
                            </tr>
                            <tr className="notification-template-channel-expand-row">
                              <td colSpan={CHANNEL_TABLE_BODY_COL_SPAN}>
                                <div className="notification-template-channel-expand-in-table">
                                  {renderChannelExpandPanel()}
                                </div>
                              </td>
                            </tr>
                          </>
                        ) : null}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </section>
              ) : null}

              {templateCardTab === TEMPLATE_CARD_TAB.RECIPIENTS ? (
                <section className="employee-card-section notification-templates-card-recipients-section">
                  <div className="employee-card-section-header">
                    <h3>Получатели</h3>
                    {draft.id && channels.length > 0 ? (
                      <div className="employee-card-section-actions">
                        <Button
                          type="button"
                          variant="secondary"
                          color="brand"
                          size="s"
                          onClick={openRecipientAddForm}
                          disabled={
                            recipientAddFormOpen ||
                            templateRecipientBindingsLoading ||
                            Boolean(deletingRecipientBindingId)
                          }
                          aria-label="Добавить получателя"
                          startIcon={<IconPlus aria-hidden />}
                        >
                          Добавить
                        </Button>
                      </div>
                    ) : null}
                  </div>
                  {!draft.id ? (
                    <p className="notification-constructor-hint">
                      Сохраните шаблон на вкладке «Основные параметры».
                    </p>
                  ) : channels.length === 0 ? (
                    <p className="notification-constructor-hint">
                      Добавьте хотя бы один канал на вкладке «Каналы».
                    </p>
                  ) : (
                    <div className="notification-templates-recipients-inner">
                      <div
                        ref={recipientTableWrapperRef}
                        className="table-wrapper notification-templates-recipient-table-wrap"
                        style={{ maxHeight: 240, overflowX: "hidden", overflowY: "auto" }}
                      >
                        <table
                          className="employee-grid"
                          style={{
                            width: "100%",
                            tableLayout: "fixed"
                          }}
                        >
                          <colgroup>
                            {RECIPIENT_TABLE_COL_KEYS.map((key) => (
                              <col
                                key={key}
                                style={{
                                  width: `${recipientTableColPercents[key] ?? 0}%`
                                }}
                              />
                            ))}
                            <col style={{ width: `${recipientTableColPercents.actions ?? 0}%` }} />
                          </colgroup>
                          <thead>
                            <tr>
                              {RECIPIENT_TABLE_COLUMNS.map((col, idx) => (
                                <th key={col.key}>
                                  <div className="employee-grid-header-cell-inner">
                                    <div className="column-sort-button">
                                      <span>{col.title}</span>
                                    </div>
                                    {idx < RECIPIENT_TABLE_COL_KEYS.length - 1 ? (
                                      <span
                                        className="column-resize-handle"
                                        onMouseDown={(event) => handleRecipientPairResizeStart(idx, event)}
                                        role="presentation"
                                      />
                                    ) : null}
                                  </div>
                                </th>
                              ))}
                              <th
                                style={{ width: RECIPIENT_TABLE_ACTIONS_COL_WIDTH }}
                                aria-label="Действия"
                                scope="col"
                              >
                                <div className="employee-grid-header-cell-inner">
                                  <div className="column-sort-button">
                                    <span aria-hidden>{"\u00a0"}</span>
                                  </div>
                                </div>
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {templateRecipientBindingsLoading ? (
                              <tr className="notification-templates-recipient-loading-row">
                                <td
                                  colSpan={RECIPIENT_TABLE_COL_KEYS.length + 1}
                                  className="notification-templates-recipient-table-cell notification-templates-recipient-loading-cell"
                                >
                                  Загрузка списка…
                                </td>
                              </tr>
                            ) : (
                              templateRecipientBindings.map((b) => {
                              const paramCode = String(b.sourceAttributeCode ?? "").trim();
                              const paramDescTip = String(
                                paramCode ? recipientParamDescriptionByCode.get(paramCode) ?? "" : ""
                              ).trim();
                              return (
                                <tr key={b.id}>
                                  {RECIPIENT_TABLE_COL_KEYS.map((colKey) => (
                                    <td key={colKey} className="notification-templates-recipient-table-cell">
                                      {colKey === "channelName" ? (
                                        <Typography
                                          variant="Body1-Medium"
                                          color="inherit"
                                          className="notification-constructor-grid-cell-text"
                                        >
                                          {String(
                                            pickApiField(b, ["channelName", "channel_name"], "") ?? ""
                                          ).trim() || "—"}
                                        </Typography>
                                      ) : colKey === "channelCode" ? (
                                        <Typography
                                          variant="Body1-Medium"
                                          color="inherit"
                                          className="notification-constructor-grid-cell-text"
                                        >
                                          {String(b.channelCode ?? "").trim() || "—"}
                                        </Typography>
                                      ) : colKey === "locale" ? (
                                        <Typography
                                          variant="Body1-Medium"
                                          color="inherit"
                                          className="notification-constructor-grid-cell-text"
                                        >
                                          {formatChannelLocaleCell(b.locale)}
                                        </Typography>
                                      ) : (
                                        <Typography
                                          variant="Body1-Medium"
                                          color="inherit"
                                          className="notification-constructor-grid-cell-text"
                                          {...(paramDescTip ? { "data-tooltip": paramDescTip } : {})}
                                        >
                                          {paramCode || "—"}
                                        </Typography>
                                      )}
                                    </td>
                                  ))}
                                  <td className="notification-templates-recipient-table-actions-cell">
                                    <Button
                                      type="button"
                                      variant="secondary"
                                      color="error"
                                      size="s"
                                      className="row-action-button"
                                      onClick={() => openRecipientBindingDeleteConfirm(b.id)}
                                      disabled={Boolean(deletingRecipientBindingId)}
                                      aria-label="Удалить получателя"
                                      iconButton={<IconTrash aria-hidden />}
                                    />
                                  </td>
                                </tr>
                              );
                              })
                            )}
                          </tbody>
                        </table>
                      </div>
                      {recipientAddFormOpen ? (
                        <div className="notification-templates-inline-form notification-recipients-add-form">
                          <div className="employee-card-param notification-recipients-add-form__channel-cell">
                            <NbSimpleSelect
                              label="Канал / локализация"
                              className="nb-simple-select--form-field"
                              value={bindNew.templateChannelId}
                              onChange={(v) =>
                                setBindNew((x) => ({ ...x, templateChannelId: v }))
                              }
                              placeholder="Выберите…"
                              options={channels.map((ch) => ({
                                value: String(ch.id),
                                label: channelRowPickerLabel(ch)
                              }))}
                              aria-label="Канал и локализация из вкладки «Каналы»"
                            />
                          </div>
                          <div className="notification-recipients-add-form__param-with-actions">
                            <div className="employee-card-param notification-recipients-add-form__param-cell">
                              <TemplateRecipientParamPicker
                                id="nb-template-recipient-add-source-param"
                                label="Получатель (параметр)"
                                value={bindNew.sourceAttributeCode}
                                onChange={(code) => {
                                  setRecipientParamError(false);
                                  setBindNew((x) => ({ ...x, sourceAttributeCode: code }));
                                }}
                                resolvedRows={resolvedToolbarAttributes}
                                loading={resolvedAttrListLoading}
                                invalid={recipientParamError}
                                variant="dsCombo"
                                portalDarkTheme={isDarkThemeEnabled}
                              />
                            </div>
                            <div className="notification-template-channel-actions notification-recipients-add-form__param-actions">
                              <Button
                                type="button"
                                variant="secondary"
                                color="brand"
                                size="s"
                                className="row-action-button"
                                onClick={() => void onAddBinding()}
                                aria-label="Сохранить получателя"
                                data-tooltip="Сохранить"
                                iconButton={<IconCheck aria-hidden />}
                              />
                              <Button
                                type="button"
                                variant="secondary"
                                color="grey"
                                size="s"
                                className="row-action-button"
                                onClick={cancelRecipientAddForm}
                                disabled={Boolean(deletingRecipientBindingId)}
                                aria-label="Отменить добавление получателя"
                                data-tooltip="Отменить"
                                iconButton={<IconClose aria-hidden />}
                              />
                            </div>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  )}
                </section>
              ) : null}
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
          <div className="modal" role="dialog" aria-modal="true" aria-label="Удаление шаблона">
            <p className="result-message">
              Удалить шаблон «{String(draft.code ?? "").trim() || "—"}»?
            </p>
            <p className="result-message">Операция необратима.</p>
            <div className="confirm-actions" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <Button
                type="button"
                variant="primary"
                color="error"
                size="m"
                onClick={() => void confirmDeleteTemplate()}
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

      {placeholderDeletePending ? (
        <div
          className={`modal-overlay${isDarkThemeEnabled ? " modal-theme-dark" : ""}`}
          role="presentation"
        >
          <div className="modal" role="dialog" aria-modal="true" aria-label="Удаление плейсхолдера">
            <p className="result-message">
              Удалить плейсхолдер «{placeholderDeletePending.label}» из списка?
            </p>
            <p className="result-message">
              Изменения попадут на сервер только после «Сохранить». Отменить весь черновик списка — кнопка «Отменить»
              рядом с вкладками.
            </p>
            <div className="confirm-actions" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <Button
                type="button"
                variant="primary"
                color="error"
                size="m"
                onClick={() => {
                  const key = placeholderDeletePending?.draftKey;
                  setPlaceholderDeletePending(null);
                  if (key) {
                    setPlaceholderDraftList((list) => list.filter((r) => r.draftKey !== key));
                  }
                }}
                disabled={savingChannelPlaceholder}
                startIcon={<IconCheck aria-hidden />}
              >
                Да
              </Button>
              <Button
                type="button"
                variant="secondary"
                color="grey"
                size="m"
                onClick={closePlaceholderDeleteConfirm}
                disabled={savingChannelPlaceholder}
                startIcon={<IconClose aria-hidden />}
              >
                Нет
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {recipientBindingDeleteId ? (
        <div
          className={`modal-overlay${isDarkThemeEnabled ? " modal-theme-dark" : ""}`}
          role="presentation"
        >
          <div className="modal" role="dialog" aria-modal="true" aria-label="Удаление получателя">
            <p className="result-message">
              Удалить получателя «
              {String(
                templateRecipientBindings.find((x) => String(x.id) === recipientBindingDeleteId)
                  ?.sourceAttributeCode ?? ""
              ).trim() || "—"}
              » из шаблона?
            </p>
            <p className="result-message">Операция необратима.</p>
            <div className="confirm-actions" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <Button
                type="button"
                variant="primary"
                color="error"
                size="m"
                onClick={() => void confirmDeleteRecipientBinding()}
                disabled={Boolean(deletingRecipientBindingId)}
                startIcon={<IconCheck aria-hidden />}
              >
                Да
              </Button>
              <Button
                type="button"
                variant="secondary"
                color="grey"
                size="m"
                onClick={closeRecipientBindingDeleteConfirm}
                disabled={Boolean(deletingRecipientBindingId)}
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
          const cleared = defaultTplInactiveRowHighlight();
          setTplInactiveRowHighlight(cleared);
          setTplInactiveRowHighlightDraft(cleared);
        }}
        betweenListAndFooter={
          <div className="column-settings-status-colors">
            <h3 className="column-settings-status-colors__title">Цветовая дифференциация</h3>
            <div className="column-settings-status-colors__scroll">
              <div className="column-settings-status-colors__row">
                <div className="column-settings-status-colors__checkbox">
                  <Checkbox
                    id="nb-tpl-inactive-row-highlight"
                    checked={Boolean(tplInactiveRowHighlightDraft?.enabled)}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setTplInactiveRowHighlightDraft((prev) => ({
                        ...defaultTplInactiveRowHighlight(),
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
                    /^#[0-9A-Fa-f]{6}$/.test(String(tplInactiveRowHighlightDraft?.color ?? "").trim())
                      ? String(tplInactiveRowHighlightDraft.color).trim()
                      : defaultTplInactiveRowHighlight().color
                  }
                  onChange={(e) => {
                    const v = e.target.value;
                    setTplInactiveRowHighlightDraft((prev) => ({
                      ...defaultTplInactiveRowHighlight(),
                      ...prev,
                      color: v
                    }));
                  }}
                  disabled={!tplInactiveRowHighlightDraft?.enabled}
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

export default NotificationTemplatesPage;
