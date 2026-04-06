import Quill from "quill";
import quillIcons from "quill/ui/icons.js";

const Keyboard = Quill.import("modules/keyboard");

/** Варианты шрифта в визуальном редакторе канала (инлайн font-family). */
export const NC_CHANNEL_QUILL_FONT_OPTIONS = [
  { value: "PT Root UI, system-ui, sans-serif", label: "PT Root UI" },
  { value: "Arial, Helvetica, sans-serif", label: "Arial" },
  { value: "Times New Roman, Times, serif", label: "Times New Roman" },
  { value: "Georgia, serif", label: "Georgia" },
  { value: "Verdana, Geneva, sans-serif", label: "Verdana" },
  { value: "Courier New, Courier, monospace", label: "Courier New" },
  { value: "Tahoma, Geneva, sans-serif", label: "Tahoma" },
  { value: "Trebuchet MS, Helvetica, sans-serif", label: "Trebuchet MS" }
];

/** Кегль в px (инлайн font-size). */
export const NC_CHANNEL_QUILL_SIZE_OPTIONS = [
  { value: "10px", label: "10 px" },
  { value: "11px", label: "11 px" },
  { value: "12px", label: "12 px" },
  { value: "13px", label: "13 px" },
  { value: "14px", label: "14 px" },
  { value: "16px", label: "16 px" },
  { value: "18px", label: "18 px" },
  { value: "20px", label: "20 px" },
  { value: "22px", label: "22 px" },
  { value: "24px", label: "24 px" },
  { value: "28px", label: "28 px" },
  { value: "32px", label: "32 px" },
  { value: "36px", label: "36 px" }
];

export const NC_CHANNEL_QUILL_FONT_WHITELIST = NC_CHANNEL_QUILL_FONT_OPTIONS.map((o) => o.value);
export const NC_CHANNEL_QUILL_SIZE_WHITELIST = NC_CHANNEL_QUILL_SIZE_OPTIONS.map((o) => o.value);

function buildChannelToolbarFontSelect() {
  const sel = document.createElement("select");
  sel.className = "ql-font";
  sel.setAttribute("aria-label", "Шрифт");
  sel.setAttribute("data-tooltip", "Шрифт");
  const def = document.createElement("option");
  def.setAttribute("selected", "selected");
  def.textContent = "Шрифт";
  sel.appendChild(def);
  for (const { value, label } of NC_CHANNEL_QUILL_FONT_OPTIONS) {
    const o = document.createElement("option");
    o.value = value;
    o.textContent = label;
    sel.appendChild(o);
  }
  return sel;
}

function buildChannelToolbarSizeSelect() {
  const sel = document.createElement("select");
  sel.className = "ql-size";
  sel.setAttribute("aria-label", "Размер шрифта");
  sel.setAttribute("data-tooltip", "Размер шрифта");
  const def = document.createElement("option");
  def.setAttribute("selected", "selected");
  def.textContent = "Размер";
  sel.appendChild(def);
  for (const { value, label } of NC_CHANNEL_QUILL_SIZE_OPTIONS) {
    const o = document.createElement("option");
    o.value = value;
    o.textContent = label;
    sel.appendChild(o);
  }
  return sel;
}

/** Панель пагинации: единый блок с таблицей (NB) или отдельная полоса (legacy). */
function findListPaginationBar() {
  return (
    document.querySelector(".notification-list-table-card-footer") ??
    document.querySelector(".bottom-controls-panel")
  );
}

/**
 * Не даёт меню quill-better-table заходить под нижнюю панель (пагинация): сдвиг по top и при необходимости max-height.
 */
export function clampQlbtOperationMenuAboveBottomPanel(menu) {
  if (!(menu instanceof HTMLElement) || !menu.classList.contains("qlbt-operation-menu")) {
    return;
  }
  const bar = findListPaginationBar();
  if (!bar) {
    return;
  }
  const margin = 8;
  const barTop = bar.getBoundingClientRect().top;
  const minTopViewport = 4;

  for (let i = 0; i < 50; i += 1) {
    const menuRect = menu.getBoundingClientRect();
    const overflow = menuRect.bottom - (barTop - margin);
    if (overflow <= 0) {
      break;
    }
    const topVal = parseFloat(menu.style.top);
    if (Number.isNaN(topVal)) {
      break;
    }
    menu.style.top = `${topVal - overflow}px`;
  }

  let menuRect = menu.getBoundingClientRect();
  if (menuRect.top < minTopViewport) {
    const fix = minTopViewport - menuRect.top;
    const topVal = parseFloat(menu.style.top);
    if (!Number.isNaN(topVal)) {
      menu.style.top = `${topVal + fix}px`;
    }
    menuRect = menu.getBoundingClientRect();
  }

  const available = barTop - margin - menuRect.top;
  if (available > 0 && menuRect.height > available + 1) {
    menu.style.maxHeight = `${Math.max(120, Math.floor(available))}px`;
    menu.style.overflowY = "auto";
  }
}

export function scheduleClampQlbtOperationMenu() {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      const menu = document.querySelector(".qlbt-operation-menu");
      if (menu) {
        clampQlbtOperationMenuAboveBottomPanel(menu);
      }
    });
  });
}

let qlbtMenuClampObserver = null;

/** Вызвать при монтировании Quill с таблицами: срабатывает и для меню по ПКМ. */
export function ensureQlbtOperationMenuClampObserver() {
  if (qlbtMenuClampObserver != null || typeof MutationObserver === "undefined") {
    return;
  }
  qlbtMenuClampObserver = new MutationObserver((records) => {
    for (const rec of records) {
      for (const node of rec.addedNodes) {
        if (node.nodeType === Node.ELEMENT_NODE && node.classList?.contains("qlbt-operation-menu")) {
          scheduleClampQlbtOperationMenu();
          return;
        }
      }
    }
  });
  qlbtMenuClampObserver.observe(document.body, { childList: true });
}

export function mergeBetterTableKeyboardBindings(QuillBetterTable) {
  return {
    ...Keyboard.DEFAULTS.bindings,
    ...QuillBetterTable.keyboardBindings,
    /**
     * В Quill 2 при format.table и offset 0 срабатывает binding с пустым handler: только preventDefault,
     * handleBackspace не доезжает — у better-table у строк в ячейках есть format.table, Backspace «глухой»
     * в начале строки (в т.ч. при удержании до слияния со строкой выше).
     */
    "table backspace": {
      key: "Backspace",
      format: ["table"],
      collapsed: true,
      offset: 0,
      handler() {
        return true;
      }
    },
    /**
     * better-table для первой строки ячейки возвращал false — событие глоталось без слияния.
     * Отдаём стандартному handleBackspace (следующие bindings).
     */
    "table-cell-line backspace": {
      key: "Backspace",
      format: ["table-cell-line"],
      collapsed: true,
      offset: 0,
      handler() {
        return true;
      }
    }
  };
}

function emitBodyChange(onBodyChange) {
  if (typeof onBodyChange === "function") {
    onBodyChange();
  }
}

export function extendedCleanFormatting(quill, onBodyChange) {
  const range = quill.getSelection(true);
  if (!range) {
    return;
  }
  if (range.length > 0) {
    quill.removeFormat(range.index, range.length, Quill.sources.USER);
  } else {
    const fmt = quill.getFormat();
    Object.keys(fmt).forEach((k) => {
      try {
        quill.format(k, false, Quill.sources.USER);
      } catch {
        //
      }
    });
  }
  emitBodyChange(onBodyChange);
}

/**
 * Действия меню «Форматы» / «Вставить» (после mount quill).
 */
export function createMenuActionHandlers(quill, opts = {}) {
  const { onBodyChange } = opts;

  const formatLine = (formats) => {
    const range = quill.getSelection(true);
    if (!range) {
      return;
    }
    quill.formatLine(range.index, range.length || 1, formats, Quill.sources.USER);
    emitBodyChange(onBodyChange);
  };

  return {
    ncHeader(value) {
      quill.format("header", value === false ? false : value, Quill.sources.USER);
      emitBodyChange(onBodyChange);
    },
    ncBlockquote() {
      formatLine({ blockquote: true, header: false, "code-block": false, channelDiv: false });
    },
    ncCodeBlock() {
      quill.format("code-block", true, Quill.sources.USER);
      emitBodyChange(onBodyChange);
    },
    ncChannelDiv() {
      quill.format("channelDiv", true, Quill.sources.USER);
      emitBodyChange(onBodyChange);
    },
    ncParagraph() {
      formatLine({
        header: false,
        blockquote: false,
        "code-block": false,
        channelDiv: false,
        list: false
      });
    },
    ncAlign(value) {
      quill.format("align", value === false ? false : value, Quill.sources.USER);
      emitBodyChange(onBodyChange);
    },
    ncInsertHr() {
      const range = quill.getSelection(true);
      let idx = range ? range.index : quill.getLength();
      if (typeof idx !== "number" || Number.isNaN(idx)) {
        idx = quill.getLength();
      }
      quill.insertEmbed(idx, "ncDivider", true, Quill.sources.USER);
      quill.setSelection(idx + 1, 0, Quill.sources.USER);
      emitBodyChange(onBodyChange);
    },
    ncInsertDate() {
      const range = quill.getSelection(true);
      let idx = range ? range.index : quill.getLength();
      const text = new Date().toLocaleDateString("ru-RU", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric"
      });
      quill.insertText(idx, text, Quill.sources.USER);
      quill.setSelection(idx + text.length, Quill.sources.USER);
      emitBodyChange(onBodyChange);
    },
    ncInsertDateTime() {
      const range = quill.getSelection(true);
      let idx = range ? range.index : quill.getLength();
      const text = new Date().toLocaleString("ru-RU", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      });
      quill.insertText(idx, text, Quill.sources.USER);
      quill.setSelection(idx + text.length, Quill.sources.USER);
      emitBodyChange(onBodyChange);
    },
    menuBold() {
      quill.format("bold", true, Quill.sources.USER);
      emitBodyChange(onBodyChange);
    },
    menuItalic() {
      quill.format("italic", true, Quill.sources.USER);
      emitBodyChange(onBodyChange);
    },
    menuUnderline() {
      quill.format("underline", true, Quill.sources.USER);
      emitBodyChange(onBodyChange);
    },
    menuStrike() {
      quill.format("strike", true, Quill.sources.USER);
      emitBodyChange(onBodyChange);
    },
    menuScriptSuper() {
      quill.format("script", "super", Quill.sources.USER);
      emitBodyChange(onBodyChange);
    },
    menuScriptSub() {
      quill.format("script", "sub", Quill.sources.USER);
      emitBodyChange(onBodyChange);
    },
    menuCode() {
      quill.format("code", true, Quill.sources.USER);
      emitBodyChange(onBodyChange);
    }
  };
}

/**
 * Доп. handlers тулбара (слияние с Toolbar.DEFAULTS и темой Snow выполняет Quill).
 */
export function buildChannelToolbarButtonHandlers(quillRef, onBodyChange) {
  const emit = () => emitBodyChange(onBodyChange);

  return {
    undo() {
      quillRef.current?.history?.undo();
      emit();
    },
    redo() {
      quillRef.current?.history?.redo();
      emit();
    },
    clean() {
      const q = quillRef.current;
      if (q) {
        extendedCleanFormatting(q, onBodyChange);
      }
    },
    "insert-table"() {
      const q = quillRef.current;
      const mod = q?.getModule("better-table");
      if (mod && typeof mod.insertTable === "function") {
        mod.insertTable(3, 3);
        emit();
      }
    }
  };
}

function appendToolbarSeparator(row) {
  const sep = document.createElement("span");
  sep.className = "nc-channel-quill-toolbar-sep";
  sep.setAttribute("aria-hidden", "true");
  row.appendChild(sep);
}

function addFormatGroup(parent) {
  const g = document.createElement("span");
  g.className = "ql-formats nc-quill-channel-toolbar-group";
  parent.appendChild(g);
  return g;
}

function addBtn(group, format, value, label) {
  const b = document.createElement("button");
  b.type = "button";
  b.classList.add(`ql-${format}`);
  if (value != null && value !== "") {
    b.value = String(value);
  }
  if (label) {
    b.setAttribute("aria-label", label);
    b.setAttribute("data-tooltip", label);
  }
  group.appendChild(b);
  return b;
}

function makeToolbarInstanceId() {
  return `nct-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function attachCloseOnOutside(panel, isOpen, close) {
  const roots = Array.isArray(panel) ? panel : [panel];
  const onDoc = (e) => {
    if (!isOpen()) {
      return;
    }
    const t = e.target;
    if (!(t instanceof Node)) {
      return;
    }
    if (roots.some((r) => r && r.contains(t))) {
      return;
    }
    close();
  };
  document.addEventListener("mousedown", onDoc, true);
  return () => document.removeEventListener("mousedown", onDoc, true);
}

/** Портал вешается на body и не наследует токены с `.content-area` — без них `var(--modal-bg)` даёт прозрачный фон. */
const NC_PARAMS_PANEL_THEME_VARS = [
  '--modal-bg',
  '--modal-text',
  '--main-bg',
  '--main-text',
  '--modal-border',
  '--muted-text',
  '--link-color',
  '--steel-20',
  '--steel-50',
  '--steel-70',
  '--steel-90',
  '--primary-main',
  '--primary-light',
  '--secondary-main',
  '--secondary-light',
  '--background-light-blue',
  '--background-blue',
  '--background-paper',
  '--unique-white',
  '--font-families-pt-root-ui',
  '--body1-medium-16-fontSize',
  '--body1-medium-16-fontWeight',
  '--body1-medium-16-lineHeight',
  '--body1-medium-16-letterSpacing',
  '--body1-medium-16-textDecoration',
  '--body2-medium-14-fontSize',
  '--body2-medium-14-fontWeight',
  '--body2-medium-14-lineHeight',
  '--body2-medium-14-letterSpacing',
  '--caption-medium-12-fontSize',
  '--caption-medium-12-fontWeight',
  '--caption-medium-12-lineHeight',
  '--caption-medium-12-letterSpacing'
];

function syncNcParamsPickerTheme(panelEl) {
  if (!(panelEl instanceof HTMLElement)) {
    return;
  }
  const ca = document.querySelector(".content-area");
  const cs = ca ? getComputedStyle(ca) : null;
  for (const v of NC_PARAMS_PANEL_THEME_VARS) {
    const val = cs?.getPropertyValue(v)?.trim();
    if (val) {
      panelEl.style.setProperty(v, val);
    }
  }
  if (!cs) {
    panelEl.style.setProperty('--modal-bg', '#ffffff');
    panelEl.style.setProperty('--main-text', '#001729');
    panelEl.style.setProperty('--main-bg', '#ffffff');
    panelEl.style.setProperty('--modal-border', 'rgba(193, 198, 200, 0.35)');
  }
}

function clearNcParamsPickerTheme(panelEl) {
  if (!(panelEl instanceof HTMLElement)) {
    return;
  }
  for (const v of NC_PARAMS_PANEL_THEME_VARS) {
    panelEl.style.removeProperty(v);
  }
}

/**
 * Позиция панели «Параметры» в портале: как TemplateRecipientParamPicker (dsCombo) —
 * ширина 50% области вкладки/карточки (min 300px), горизонтально в границах контейнера.
 */
function syncNcParamsPickerPanelPosition(triggerEl, panelEl) {
  if (!(triggerEl instanceof HTMLElement) || !(panelEl instanceof HTMLElement)) {
    return;
  }
  const r = triggerEl.getBoundingClientRect();
  const margin = 8;
  const edgePad = 12;
  const tabHost =
    triggerEl.closest(".notification-template-channel-expand-template-tab") ||
    triggerEl.closest(".notification-template-channel-expand-placeholders-tab") ||
    triggerEl.closest(".notification-template-channel-expand-tab-panel") ||
    triggerEl.closest(".notification-template-channel-expand-panel") ||
    triggerEl.closest(".notification-aqg-card") ||
    null;
  const b = tabHost ? tabHost.getBoundingClientRect() : null;
  const clipLeft = b ? b.left + edgePad : margin;
  const clipRight = b ? b.right - edgePad : window.innerWidth - margin;
  const maxW = Math.max(160, clipRight - clipLeft);

  let panelW = Math.round(maxW * 0.5);
  panelW = Math.min(Math.max(panelW, 300), maxW);

  let left = r.left;
  left = Math.min(left, clipRight - panelW);
  left = Math.max(left, clipLeft);
  if (left + panelW > clipRight) {
    panelW = Math.max(120, clipRight - left);
  }

  const vh = window.innerHeight;
  const maxBottom = vh - margin;
  const maxPanelHCap = 480;
  const gap = 4;
  let top = r.bottom + gap;
  let maxPanelH = Math.min(maxPanelHCap, Math.max(0, maxBottom - top));

  const spaceAbove = r.top - margin - gap;
  if (maxPanelH < 160 && spaceAbove > maxPanelH + 40) {
    maxPanelH = Math.min(maxPanelHCap, spaceAbove);
    top = r.top - gap - maxPanelH;
  }

  maxPanelH = Math.max(80, Math.min(maxPanelHCap, maxBottom - top));
  if (top + maxPanelH > maxBottom) {
    top = maxBottom - maxPanelH;
  }
  if (top < margin) {
    top = margin;
    maxPanelH = Math.max(80, Math.min(maxPanelHCap, maxBottom - top));
  }
  if (top + maxPanelH > maxBottom) {
    maxPanelH = Math.max(80, maxBottom - top);
  }

  panelEl.style.left = `${Math.round(left)}px`;
  panelEl.style.top = `${Math.round(top)}px`;
  panelEl.style.width = `${Math.round(panelW)}px`;
  panelEl.style.maxWidth = `${Math.round(panelW)}px`;
  panelEl.style.maxHeight = `${Math.floor(maxPanelH)}px`;

  let searchBlockH = 52;
  const searchEl = panelEl.querySelector(".nc-quill-toolbar-params-search");
  if (searchEl instanceof HTMLElement) {
    const sh = searchEl.getBoundingClientRect().height;
    if (sh > 2) {
      searchBlockH = Math.ceil(sh) + 16;
    }
  }
  const listEl = panelEl.querySelector(".nc-quill-toolbar-params-unified-list");
  const innerPad = 28;
  const maxList = Math.max(56, Math.floor(maxPanelH - searchBlockH - innerPad));
  if (listEl instanceof HTMLElement) {
    listEl.style.maxHeight = `${maxList}px`;
  }
}

function makeMenuButton(text) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "nc-quill-toolbar-menu-btn";
  b.textContent = text;
  b.setAttribute("aria-label", text);
  b.setAttribute("data-tooltip", text);
  return b;
}

function menuItem(text, onPick) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "nc-quill-toolbar-submenu-item";
  b.textContent = text;
  b.setAttribute("aria-label", text);
  b.setAttribute("data-tooltip", text);
  b.addEventListener("click", (e) => {
    e.preventDefault();
    onPick();
  });
  return b;
}

/** Кнопка строки в левой колонке flyout «Форматы». */
function makeFlyoutCategoryButton(title) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "nc-quill-toolbar-formats-category";
  b.setAttribute("aria-label", title);
  b.setAttribute("data-tooltip", title);
  const text = document.createElement("span");
  text.className = "nc-quill-toolbar-formats-category-text";
  text.textContent = title;
  const chev = document.createElement("span");
  chev.className = "nc-quill-toolbar-formats-category-chevron";
  chev.setAttribute("aria-hidden", "true");
  chev.textContent = "▸";
  b.appendChild(text);
  b.appendChild(chev);
  return b;
}

const PARAM_UNIFIED_DETAIL_MAX = 220;

/**
 * Единый список параметров (прямые из события + расчётные) с поиском и меткой «Расчётный».
 */
function buildParamsDrilldown(insertParamCode, closePanel) {
  let eventEntries = [];
  let resolvedRows = [];
  let channelPlaceholderRows = [];
  let loading = false;

  const shell = document.createElement("div");
  shell.className = "nc-quill-toolbar-params-unified-root";

  const search = document.createElement("input");
  search.type = "search";
  search.className = "nc-quill-toolbar-params-search";
  search.placeholder = "Поиск по коду или наименованию";
  search.setAttribute("aria-label", "Поиск параметров");
  search.autocomplete = "off";
  search.spellcheck = false;

  const listWrap = document.createElement("div");
  listWrap.className = "nc-quill-toolbar-params-unified-list";
  listWrap.setAttribute("role", "listbox");

  shell.appendChild(search);
  shell.appendChild(listWrap);

  function buildMerged() {
    const out = [];
    const rawEvent = Array.isArray(eventEntries) ? eventEntries : [];
    for (const e of rawEvent) {
      const code = String(e.code ?? "").trim();
      if (!code) {
        continue;
      }
      const nameRu = String(e.nameRu ?? "").trim();
      const hay = `${code} ${nameRu}`.toLowerCase();
      out.push({
        code,
        kind: "event",
        searchHaystack: hay,
        detailLine: nameRu || undefined
      });
    }
    const eventCodes = new Set(out.map((x) => x.code));
    for (const r of Array.isArray(resolvedRows) ? resolvedRows : []) {
      const code = String(r.code ?? "").trim();
      if (!code || eventCodes.has(code)) {
        continue;
      }
      const desc = String(r.description ?? "").trim();
      const hay = `${code} ${desc}`.toLowerCase();
      out.push({
        code,
        kind: "resolved",
        searchHaystack: hay,
        detailLine: desc || undefined
      });
    }
    const rawPh = Array.isArray(channelPlaceholderRows) ? channelPlaceholderRows : [];
    for (const p of rawPh) {
      const phName = String(p?.placeholderName ?? p?.placeholder_name ?? "").trim();
      const ac = String(p?.attributeCode ?? p?.attribute_code ?? "").trim();
      if (!phName || !ac) {
        continue;
      }
      if (phName.toUpperCase() === ac.toUpperCase()) {
        continue;
      }
      const hay = `${phName} ${ac}`.toLowerCase();
      out.push({
        code: phName,
        kind: "placeholder",
        insertToken: phName,
        searchHaystack: hay,
        detailLine: `Параметр: ${ac}`
      });
    }
    out.sort((a, b) => a.code.localeCompare(b.code, "ru"));
    return out;
  }

  function renderList() {
    listWrap.replaceChildren();
    if (loading) {
      const hint = document.createElement("div");
      hint.className = "nc-quill-toolbar-scroll-combo-empty";
      hint.textContent = "Загрузка…";
      listWrap.appendChild(hint);
      return;
    }
    const merged = buildMerged();
    const q = search.value.trim().toLowerCase();
    const rows = q ? merged.filter((x) => x.searchHaystack.includes(q)) : merged;
    if (rows.length === 0) {
      const hint = document.createElement("div");
      hint.className = "nc-quill-toolbar-scroll-combo-empty";
      hint.textContent = q ? "Ничего не найдено" : "Нет параметров";
      listWrap.appendChild(hint);
      return;
    }
    for (const item of rows) {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "nc-quill-toolbar-params-unified-row";
      row.setAttribute("role", "option");
      const ariaPh =
        item.kind === "placeholder"
          ? `${item.code}, плейсхолдер канала`
          : item.kind === "resolved"
            ? `${item.code}, расчётный`
            : `${item.code}, из события`;
      row.setAttribute("aria-label", ariaPh);
      const tipText =
        item.detailLine && String(item.detailLine).trim()
          ? `${item.code} — ${String(item.detailLine).trim()}`
          : item.code;
      row.setAttribute("data-tooltip", tipText);

      const top = document.createElement("div");
      top.className = "nc-quill-toolbar-params-unified-row-top";

      const codeEl = document.createElement("span");
      codeEl.className = "nc-quill-toolbar-params-unified-code";
      codeEl.textContent = item.code;
      top.appendChild(codeEl);

      if (item.kind === "resolved") {
        const badge = document.createElement("span");
        badge.className = "nc-quill-toolbar-params-unified-badge";
        badge.textContent = "Расчётный";
        top.appendChild(badge);
      } else if (item.kind === "placeholder") {
        const badge = document.createElement("span");
        badge.className = "nc-quill-toolbar-params-unified-badge";
        badge.textContent = "Плейсхолдер";
        top.appendChild(badge);
      }

      row.appendChild(top);

      if (item.detailLine) {
        const det = document.createElement("div");
        det.className = "nc-quill-toolbar-params-unified-detail";
        const t = item.detailLine;
        det.textContent =
          t.length > PARAM_UNIFIED_DETAIL_MAX ? `${t.slice(0, PARAM_UNIFIED_DETAIL_MAX - 1)}…` : t;
        row.appendChild(det);
      }

      row.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const tok = item.insertToken ?? item.code;
        insertParamCode(tok);
        closePanel();
      });
      listWrap.appendChild(row);
    }
  }

  search.addEventListener("input", () => renderList());
  search.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      closePanel();
    }
  });

  const showRoot = () => {
    search.value = "";
    renderList();
  };

  function syncChannelToolbarParams({ eventEntries: ev, resolvedRows: rr, loading: ld, channelPlaceholders: ph }) {
    if (ev != null) {
      eventEntries = Array.isArray(ev) ? ev.map((x) => ({ ...x })) : [];
    }
    if (rr != null) {
      resolvedRows = Array.isArray(rr) ? rr.map((x) => ({ ...x })) : [];
    }
    if (ph != null) {
      channelPlaceholderRows = Array.isArray(ph) ? ph.map((x) => ({ ...x })) : [];
    }
    if (ld != null) {
      loading = Boolean(ld);
    }
    renderList();
  }

  function focusSearch() {
    search.focus();
    search.select?.();
  }

  return { shell, showRoot, syncChannelToolbarParams, focusSearch };
}

function menuHeadingPreviewItem(level, onPick) {
  const b = menuItem(`Заголовок ${level}`, onPick);
  b.classList.add("nc-quill-toolbar-formats-heading-item", `nc-quill-toolbar-formats-heading-item--${level}`);
  return b;
}

/**
 * Меню «Форматы» как в эталоне: слева 4 категории, справа всплывающая колонка по строке категории (hover / click).
 */
function buildFormatsDrilldown(runMenu) {
  const shell = document.createElement("div");
  shell.className = "nc-quill-toolbar-formats-flyout-root";

  const mainCol = document.createElement("div");
  mainCol.className = "nc-quill-toolbar-formats-main";

  const flyout = document.createElement("div");
  flyout.className = "nc-quill-toolbar-formats-flyout";
  flyout.hidden = true;
  flyout.setAttribute("role", "menu");

  const flyoutInner = document.createElement("div");
  flyoutInner.className = "nc-quill-toolbar-formats-flyout-inner";
  flyout.appendChild(flyoutInner);

  const categoryBtns = [];

  function hideFlyout() {
    flyout.hidden = true;
    flyoutInner.replaceChildren();
    for (const b of categoryBtns) {
      b.classList.remove("nc-quill-toolbar-formats-category--active");
    }
  }

  function openFlyout(btn, fillItems) {
    for (const b of categoryBtns) {
      b.classList.toggle("nc-quill-toolbar-formats-category--active", b === btn);
    }
    flyoutInner.replaceChildren();
    fillItems(flyoutInner);
    flyout.hidden = false;
    flyout.style.top = `${btn.offsetTop}px`;
  }

  function wireCategory(btn, fillItems) {
    categoryBtns.push(btn);
    btn.addEventListener("mouseenter", () => {
      openFlyout(btn, fillItems);
    });
    btn.addEventListener("focus", () => {
      openFlyout(btn, fillItems);
    });
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      openFlyout(btn, fillItems);
    });
  }

  mainCol.addEventListener("mouseleave", (e) => {
    const t = e.relatedTarget;
    if (t instanceof Node && mainCol.contains(t)) {
      return;
    }
    hideFlyout();
  });

  const headersCat = makeFlyoutCategoryButton("Заголовки");
  wireCategory(headersCat, (c) => {
    for (let n = 1; n <= 6; n += 1) {
      const k = n;
      c.appendChild(
        menuHeadingPreviewItem(k, () => {
          runMenu((h) => h.ncHeader(String(k)));
        })
      );
    }
  });

  const inlineCat = makeFlyoutCategoryButton("Встроенный");
  wireCategory(inlineCat, (c) => {
    c.appendChild(menuItem("Жирный", () => runMenu((h) => h.menuBold())));
    c.appendChild(menuItem("Курсив", () => runMenu((h) => h.menuItalic())));
    c.appendChild(menuItem("Подчёркивание", () => runMenu((h) => h.menuUnderline())));
    c.appendChild(menuItem("Зачёркивание", () => runMenu((h) => h.menuStrike())));
    c.appendChild(menuItem("Надстрочный", () => runMenu((h) => h.menuScriptSuper())));
    c.appendChild(menuItem("Подстрочный", () => runMenu((h) => h.menuScriptSub())));
    c.appendChild(menuItem("Код", () => runMenu((h) => h.menuCode())));
  });

  const blocksCat = makeFlyoutCategoryButton("Блоки");
  wireCategory(blocksCat, (c) => {
    c.appendChild(menuItem("Абзац", () => runMenu((h) => h.ncParagraph())));
    c.appendChild(menuItem("Блок цитирования", () => runMenu((h) => h.ncBlockquote())));
    c.appendChild(menuItem("Div", () => runMenu((h) => h.ncChannelDiv())));
    c.appendChild(menuItem("Pre", () => runMenu((h) => h.ncCodeBlock())));
  });

  const alignCat = makeFlyoutCategoryButton("Выравнивание");
  wireCategory(alignCat, (c) => {
    c.appendChild(menuItem("По левому краю", () => runMenu((h) => h.ncAlign(false))));
    c.appendChild(menuItem("По центру", () => runMenu((h) => h.ncAlign("center"))));
    c.appendChild(menuItem("По правому краю", () => runMenu((h) => h.ncAlign("right"))));
    c.appendChild(menuItem("По ширине", () => runMenu((h) => h.ncAlign("justify"))));
  });

  mainCol.appendChild(headersCat);
  mainCol.appendChild(inlineCat);
  mainCol.appendChild(blocksCat);
  mainCol.appendChild(alignCat);
  mainCol.appendChild(flyout);

  shell.appendChild(mainCol);

  const showRoot = () => {
    hideFlyout();
  };

  return { shell, showRoot };
}

/**
 * DOM тулбара + меню. getMenuHandlers вызывается при клике (quill уже есть).
 */
/** После `new Quill` / Snow: повесить data-tooltip на span.ql-picker (видимая зона), иначе подсказка только на скрытом select. */
export function syncNcChannelQuillPickerTooltips(toolbarRoot) {
  if (!(toolbarRoot instanceof HTMLElement)) {
    return;
  }
  toolbarRoot.querySelectorAll("select[data-tooltip]").forEach((sel) => {
    const tip = sel.getAttribute("data-tooltip");
    const picker = sel.previousElementSibling;
    if (picker instanceof HTMLElement && picker.classList.contains("ql-picker") && tip) {
      picker.setAttribute("data-tooltip", tip);
    }
  });
}

export function createChannelQuillToolbarDom(getMenuHandlers, insertParamCode) {
  const root = document.createElement("div");
  root.className = "ql-toolbar nc-channel-quill-toolbar-root";
  const toolbarInstanceId = makeToolbarInstanceId();
  root.dataset.ncToolbarInstance = toolbarInstanceId;

  const row1 = document.createElement("div");
  row1.className = "nc-channel-quill-toolbar-row nc-channel-quill-toolbar-row-1";

  const insertPanel = document.createElement("div");
  insertPanel.className = "nc-quill-toolbar-dropdown-panel nc-quill-toolbar-dropdown-panel--narrow";
  insertPanel.hidden = true;
  let insertOutside = null;
  const closeInsert = () => {
    insertPanel.hidden = true;
    if (insertOutside) {
      insertOutside();
      insertOutside = null;
    }
  };

  const formatsPanel = document.createElement("div");
  formatsPanel.className =
    "nc-quill-toolbar-dropdown-panel nc-quill-toolbar-dropdown-panel--formats-flyout";
  formatsPanel.hidden = true;
  let formatsOutside = null;
  let showFormatsRoot = () => {};

  const closeFormats = () => {
    showFormatsRoot();
    formatsPanel.hidden = true;
    if (formatsOutside) {
      formatsOutside();
      formatsOutside = null;
    }
  };

  const runMenu = (fn) => {
    const h = getMenuHandlers();
    if (h) {
      fn(h);
    }
    closeFormats();
  };

  const { shell: formatsDrilldownShell, showRoot } = buildFormatsDrilldown(runMenu);
  showFormatsRoot = showRoot;

  const paramsPanel = document.createElement("div");
  paramsPanel.className =
    "nc-quill-toolbar-dropdown-panel nc-quill-toolbar-dropdown-panel--params-picker";
  paramsPanel.hidden = true;
  paramsPanel.setAttribute("role", "listbox");
  paramsPanel.setAttribute("aria-label", "Параметры для вставки в шаблон");

  const paramsDropdown = document.createElement("span");
  paramsDropdown.className = "nc-quill-toolbar-dropdown ql-formats";
  const paramsBtn = makeMenuButton("Параметры");
  paramsBtn.classList.add("nc-quill-toolbar-dropdown-trigger");
  paramsBtn.setAttribute("aria-haspopup", "listbox");
  paramsBtn.setAttribute("aria-expanded", "false");

  let paramsOutside = null;
  let paramsPortalPositionCleanup = null;
  let paramsDrilldown;
  const closeParams = () => {
    if (paramsPortalPositionCleanup) {
      paramsPortalPositionCleanup();
      paramsPortalPositionCleanup = null;
    }
    paramsDrilldown?.showRoot();
    paramsPanel.hidden = true;
    paramsPanel.classList.remove("nc-quill-toolbar-dropdown-panel--portal");
    clearNcParamsPickerTheme(paramsPanel);
    paramsPanel.style.left = "";
    paramsPanel.style.top = "";
    paramsPanel.style.width = "";
    paramsPanel.style.maxWidth = "";
    paramsPanel.style.maxHeight = "";
    const listReset = paramsPanel.querySelector(".nc-quill-toolbar-params-unified-list");
    if (listReset instanceof HTMLElement) {
      listReset.style.maxHeight = "";
    }
    if (paramsPanel.parentNode !== paramsDropdown) {
      paramsDropdown.appendChild(paramsPanel);
    }
    paramsPanel.removeAttribute("data-nb-theme");
    paramsBtn.setAttribute("aria-expanded", "false");
    if (paramsOutside) {
      paramsOutside();
      paramsOutside = null;
    }
  };
  paramsDrilldown = buildParamsDrilldown(insertParamCode, closeParams);
  paramsPanel.appendChild(paramsDrilldown.shell);

  paramsBtn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    closeFormats();
    closeInsert();
    if (paramsPanel.hidden) {
      paramsDrilldown.showRoot();
      paramsPanel.hidden = false;
      paramsPanel.classList.add("nc-quill-toolbar-dropdown-panel--portal");
      syncNcParamsPickerTheme(paramsPanel);
      const contentArea = document.querySelector(".content-area");
      if (contentArea?.classList.contains("dark")) {
        paramsPanel.setAttribute("data-nb-theme", "dark");
      } else {
        paramsPanel.removeAttribute("data-nb-theme");
      }
      document.body.appendChild(paramsPanel);
      const sync = () => syncNcParamsPickerPanelPosition(paramsBtn, paramsPanel);
      sync();
      const onScrollOrResize = () => sync();
      window.addEventListener("scroll", onScrollOrResize, true);
      window.addEventListener("resize", onScrollOrResize);
      paramsPortalPositionCleanup = () => {
        window.removeEventListener("scroll", onScrollOrResize, true);
        window.removeEventListener("resize", onScrollOrResize);
      };
      paramsBtn.setAttribute("aria-expanded", "true");
      paramsOutside = attachCloseOnOutside([paramsDropdown, paramsPanel], () => !paramsPanel.hidden, closeParams);
      window.requestAnimationFrame(() => {
        sync();
        paramsDrilldown.focusSearch?.();
      });
    } else {
      closeParams();
    }
  });
  paramsDropdown.appendChild(paramsBtn);
  paramsDropdown.appendChild(paramsPanel);
  row1.appendChild(paramsDropdown);
  appendToolbarSeparator(row1);

  let g = addFormatGroup(row1);
  addBtn(g, "undo", null, "Отменить");
  addBtn(g, "redo", null, "Вернуть");
  appendToolbarSeparator(row1);

  const formatsDropdown = document.createElement("span");
  formatsDropdown.className = "nc-quill-toolbar-dropdown ql-formats";
  const formatsBtn = makeMenuButton("Форматы");
  formatsBtn.classList.add("nc-quill-toolbar-dropdown-trigger");

  formatsBtn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    closeParams();
    insertPanel.hidden = true;
    if (insertOutside) {
      insertOutside();
      insertOutside = null;
    }
    if (formatsPanel.hidden) {
      formatsPanel.hidden = false;
      showFormatsRoot();
      formatsOutside = attachCloseOnOutside(formatsDropdown, () => !formatsPanel.hidden, closeFormats);
    } else {
      closeFormats();
    }
  });

  formatsPanel.appendChild(formatsDrilldownShell);
  formatsDropdown.appendChild(formatsBtn);
  formatsDropdown.appendChild(formatsPanel);
  row1.appendChild(formatsDropdown);
  appendToolbarSeparator(row1);

  const insertDropdown = document.createElement("span");
  insertDropdown.className = "nc-quill-toolbar-dropdown ql-formats";
  const insertBtn = makeMenuButton("Вставить");
  insertBtn.classList.add("nc-quill-toolbar-dropdown-trigger");
  insertBtn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    closeFormats();
    closeParams();
    if (insertPanel.hidden) {
      insertPanel.hidden = false;
      insertOutside = attachCloseOnOutside(insertDropdown, () => !insertPanel.hidden, closeInsert);
    } else {
      closeInsert();
    }
  });

  const runInsert = (fn) => {
    const h = getMenuHandlers();
    if (h) {
      fn(h);
    }
    closeInsert();
  };

  insertPanel.appendChild(menuItem("Горизонтальная линия", () => runInsert((h) => h.ncInsertHr())));
  insertPanel.appendChild(menuItem("Дата", () => runInsert((h) => h.ncInsertDate())));
  insertPanel.appendChild(menuItem("Дата и время", () => runInsert((h) => h.ncInsertDateTime())));
  insertDropdown.appendChild(insertBtn);
  insertDropdown.appendChild(insertPanel);
  row1.appendChild(insertDropdown);
  appendToolbarSeparator(row1);

  g = addFormatGroup(row1);
  addBtn(g, "bold", null, "Жирный");
  addBtn(g, "italic", null, "Курсив");
  addBtn(g, "underline", null, "Подчёркнутый");
  appendToolbarSeparator(row1);

  g = addFormatGroup(row1);
  g.appendChild(buildChannelToolbarFontSelect());
  g.appendChild(buildChannelToolbarSizeSelect());
  appendToolbarSeparator(row1);

  g = addFormatGroup(row1);
  addBtn(g, "align", "", "Выровнять по левому краю");
  addBtn(g, "align", "center", "По центру");
  addBtn(g, "align", "right", "По правому краю");
  addBtn(g, "align", "justify", "По ширине");
  appendToolbarSeparator(row1);

  g = addFormatGroup(row1);
  addBtn(g, "list", "bullet", "Маркированный список");
  addBtn(g, "list", "ordered", "Нумерованный список");
  addBtn(g, "indent", "-1", "Уменьшить отступ");
  addBtn(g, "indent", "+1", "Увеличить отступ");
  appendToolbarSeparator(row1);

  g = addFormatGroup(row1);
  addBtn(g, "clean", null, "Удалить форматирование");
  addBtn(g, "image", null, "Загрузить изображение");
  addBtn(g, "link", null, "Вставить ссылку");
  const cs = document.createElement("select");
  cs.className = "ql-color";
  cs.setAttribute("aria-label", "Цвет текста");
  cs.setAttribute("data-tooltip", "Цвет текста");
  g.appendChild(cs);
  const bs = document.createElement("select");
  bs.className = "ql-background";
  bs.setAttribute("aria-label", "Цвет фона");
  bs.setAttribute("data-tooltip", "Цвет фона текста");
  g.appendChild(bs);
  const insertTableBtn = addBtn(g, "insert-table", null, "Вставить таблицу 3×3");
  insertTableBtn.innerHTML = quillIcons.table;

  root.appendChild(row1);

  const syncChannelToolbarParams = (payload) => {
    paramsDrilldown.syncChannelToolbarParams(payload);
  };

  return { root, syncChannelToolbarParams };
}
