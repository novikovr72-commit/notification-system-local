import { Button } from "@nlmk/ds-2.0";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from "react";
import { createPortal } from "react-dom";
import { IconClose } from "./AppIcons";
import { NOTIFICATION_EVENT_PAYLOAD_ATTRIBUTE_ENTRIES } from "../notificationEventAttributeCodes";
import {
  buildChannelToolbarButtonHandlers,
  createChannelQuillToolbarDom,
  createMenuActionHandlers,
  ensureQlbtOperationMenuClampObserver,
  mergeBetterTableKeyboardBindings,
  NC_CHANNEL_QUILL_FONT_WHITELIST,
  NC_CHANNEL_QUILL_SIZE_WHITELIST,
  syncNcChannelQuillPickerTooltips
} from "../notificationChannelQuillToolbar";
import {
  ensureNcParamHighlightBlotRegistered,
  rebuildNcParamHighlights
} from "../notificationQuillNcParamHighlight";
import { buildTemplateParamHighlightMap } from "../notificationTemplateParamDescriptionMap";
import Quill from "quill";
import QuillBetterTable from "quill-better-table";
import "quill-better-table/dist/quill-better-table.css";
import QuillResize from "quill-resize-module";
import "quill/dist/quill.snow.css";
import "quill-resize-module/dist/resize.css";

const Block = Quill.import("blots/block");
const BlockEmbed = Quill.import("blots/block/embed");

/** Блок div для шаблона (меню «Форматы» → Div). */
class NcChannelDivBlock extends Block {
  static blotName = "channelDiv";
  static tagName = "DIV";
  static className = "nc-channel-template-div";
}

/** Горизонтальная линия (встроенного blot для hr в Quill нет). */
class NcDividerBlot extends BlockEmbed {
  static blotName = "ncDivider";
  static tagName = "HR";
}

Quill.register(NcChannelDivBlock);
Quill.register(NcDividerBlot);
Quill.register({ "modules/better-table": QuillBetterTable }, true);

const BaseImage = Quill.import("formats/image");

/** Image с пробросом style в Delta — стандартный Image сохраняет только alt/width/height, выравнивание после paste теряется. */
class NcImage extends BaseImage {
  static formats(domNode) {
    const formats = { ...super.formats(domNode) };
    const st = domNode.getAttribute("style");
    if (st != null && String(st).trim() !== "") {
      formats.style = st;
    }
    return formats;
  }

  format(name, value) {
    if (name === "style") {
      if (value) {
        this.domNode.setAttribute("style", value);
      } else {
        this.domNode.removeAttribute("style");
      }
    } else {
      super.format(name, value);
    }
  }
}

Quill.register(NcImage, true);
Quill.register("modules/resize", QuillResize);

const FontStyle = Quill.import("attributors/style/font");
const SizeStyle = Quill.import("attributors/style/size");
FontStyle.whitelist = NC_CHANNEL_QUILL_FONT_WHITELIST;
SizeStyle.whitelist = NC_CHANNEL_QUILL_SIZE_WHITELIST;
Quill.register(FontStyle, true);
Quill.register(SizeStyle, true);

const Delta = Quill.import("delta");

/** Совпадает с quill-resize-module resize.scss — инлайним на img, чтобы пережить clipboard.convertHTML. */
const RESIZE_LAYOUT_BY_CLASS = [
  ["ql-resize-style-left", "float:left;margin:0 1em 1em 0"],
  ["ql-resize-style-center", "display:block;margin:auto"],
  ["ql-resize-style-right", "float:right;margin:0 0 1em 1em"],
  ["ql-resize-style-full", "width:100%;max-width:100%;height:auto"]
];

function mergeStyleStrings(base, extra) {
  const map = new Map();
  const ingest = (str) => {
    for (const part of String(str).split(";")) {
      const i = part.indexOf(":");
      if (i === -1) {
        continue;
      }
      const k = part.slice(0, i).trim().toLowerCase();
      const v = part.slice(i + 1).trim();
      if (k && v) {
        map.set(k, v);
      }
    }
  };
  ingest(base);
  ingest(extra);
  return [...map.entries()].map(([k, v]) => `${k}:${v}`).join(";");
}

function flattenResizeLayoutForStorage(html) {
  const s = String(html ?? "").trim();
  if (!s) {
    return "";
  }
  try {
    const doc = new DOMParser().parseFromString(`<div class="nc-quill-flat">${s}</div>`, "text/html");
    const root = doc.querySelector(".nc-quill-flat");
    if (!root) {
      return html;
    }
    const imgs = [...root.querySelectorAll("img")];
    for (const img of imgs) {
      let el = img.parentElement;
      let layout = "";
      while (el && el !== root) {
        const cl = el.getAttribute("class") || "";
        const tokens = cl.split(/\s+/).filter(Boolean);
        for (const [cls, style] of RESIZE_LAYOUT_BY_CLASS) {
          if (tokens.includes(cls)) {
            layout = style;
            break;
          }
        }
        if (layout) {
          break;
        }
        el = el.parentElement;
      }
      if (!layout) {
        continue;
      }
      const wrap = el;
      img.setAttribute("style", mergeStyleStrings(img.getAttribute("style") || "", layout));
      if (wrap && wrap !== root && wrap.parentNode) {
        wrap.parentNode.insertBefore(img, wrap);
        wrap.remove();
      }
    }
    return root.innerHTML;
  } catch {
    return html;
  }
}

/** Декодируем %7B/%257B только в значении href — без DOMParser, чтобы не менять текст письма (токены {{…}} в абзацах). */
function decodePctBracesInHrefValue(href) {
  let n = String(href);
  for (let i = 0; i < 10; i += 1) {
    const prev = n;
    n = n
      .replace(/%257B%257B/gi, "{{")
      .replace(/%257D%257D/gi, "}}")
      .replace(/%7B%7B/gi, "{{")
      .replace(/%7D%7D/gi, "}}");
    if (n === prev) {
      break;
    }
  }
  return n;
}

function decodeInlineTokenBracesInAnchorHrefs(html) {
  const s = String(html ?? "");
  if (!s.includes("%7B") && !s.includes("%257B")) {
    return s;
  }
  let out = s.replace(/href\s*=\s*"([^"]*)"/gi, (m, h) => {
    if (!h.includes("%7B") && !h.includes("%257B")) {
      return m;
    }
    return `href="${decodePctBracesInHrefValue(h)}"`;
  });
  out = out.replace(/href\s*=\s*'([^']*)'/gi, (m, h) => {
    if (!h.includes("%7B") && !h.includes("%257B")) {
      return m;
    }
    return `href='${decodePctBracesInHrefValue(h)}'`;
  });
  return out;
}

function normalizeQuillHtmlForRoundTrip(html) {
  const s = String(html ?? "");
  if (!s.includes("img") && !s.includes("ql-resize-style")) {
    return s;
  }
  return flattenResizeLayoutForStorage(s);
}

const EDITOR_MODE = {
  VISUAL: "visual",
  MARKUP: "markup"
};

/** Минимальная высота области Quill (ручка растягивания только у HTML-редактора). */
const VISUAL_QUILL_EDITOR_MIN_HEIGHT_PX = 200;

/** Отступы `.modal-overlay` (padding) — граница модалки не выходит за вьюпорт. */
const FULL_MODAL_VIEWPORT_PAD = 16;
const FULL_MODAL_MIN_W = 400;
const FULL_MODAL_MIN_H = 260;

function getFullModalMaxSizePx() {
  const gutter = FULL_MODAL_VIEWPORT_PAD * 2;
  return {
    maxW: Math.max(FULL_MODAL_MIN_W, window.innerWidth - gutter),
    maxH: Math.max(FULL_MODAL_MIN_H, window.innerHeight - gutter)
  };
}

/**
 * Для сохранения и onChange: getSemanticHTML() выкидывает классы quill-resize (центрирование и т.д.)
 * и иногда упрощает разметку img — для такого контента сохраняем DOM ql-editor.
 * Перед отдачей нормализуем img+ql-resize-style в инлайн-стиль, чтобы повторный paste не терял выравнивание.
 */
function quillHtmlForStorage(q) {
  if (!q) {
    return "";
  }
  const root = q.root;
  const rootHtml = root?.innerHTML ?? "";
  const rootS = String(rootHtml).trim();
  const needsDomPreservation =
    root != null &&
    (root.querySelector("img") != null ||
      root.querySelector("table.quill-better-table") != null ||
      root.querySelector("hr") != null ||
      root.querySelector("[class*='ql-resize-style']") != null ||
      root.querySelector("[class*='ql-align']") != null ||
      root.querySelector(".nc-param-highlight") != null);
  let out;
  if (needsDomPreservation) {
    if (!rootS || rootS === "<p><br></p>") {
      return "";
    }
    out = rootHtml;
  } else {
    try {
      const sem = q.getSemanticHTML();
      const semS = String(sem ?? "").trim();
      if (!rootS || rootS === "<p><br></p>") {
        out = semS === "<p><br></p>" ? "" : sem;
      } else if (!semS || semS === "<p><br></p>") {
        out = rootHtml;
      } else {
        out = sem;
      }
    } catch {
      out = rootHtml;
    }
  }
  if (typeof out !== "string" || out === "") {
    return "";
  }
  return normalizeQuillHtmlForRoundTrip(decodeInlineTokenBracesInAnchorHrefs(out));
}

function applyHtmlToQuill(quill, html) {
  quill.setContents(new Delta(), Quill.sources.SILENT);
  const raw = String(html ?? "").trim();
  if (raw) {
    quill.clipboard.dangerouslyPasteHTML(0, normalizeQuillHtmlForRoundTrip(raw), Quill.sources.SILENT);
  }
}

/** Растянуть .ql-container по высоте .ql-editor — иначе длинный контент обрезается фиксированной высотой Quill. */
function stretchQuillContainerToEditor(quill, minHeightPx) {
  const c = quill?.container;
  const root = quill?.root;
  if (!c || !root) {
    return;
  }
  const floor = Math.max(160, typeof minHeightPx === "number" && minHeightPx > 0 ? minHeightPx : 200);
  c.style.height = "auto";
  const next = Math.max(floor, Math.ceil(root.scrollHeight));
  c.style.height = `${next}px`;
}

function insertParamTokenIntoQuill(quill, code) {
  if (!quill?.isEnabled()) {
    return;
  }
  const v = String(code ?? "").trim();
  if (!v) {
    return;
  }
  quill.focus();
  const range = quill.getSelection(true);
  let idx = range ? range.index : quill.getLength();
  if (typeof idx !== "number" || Number.isNaN(idx) || idx < 0) {
    idx = 0;
  }
  const token = `{{${v}}}`;
  quill.insertText(idx, token, Quill.sources.USER);
  quill.setSelection(idx + token.length, Quill.sources.USER);
}

/**
 * Внутренний редактор (хром + Quill). Слот справа от переключателя режимов — например кнопка «Открыть».
 * ref: isReady(), getHtml()
 */
const NotificationTemplateChannelHtmlEditorInner = forwardRef(function NotificationTemplateChannelHtmlEditorInner(
  {
    editorKey,
    value,
    onChange,
    readOnly,
    fillParentHeight = false,
    htmlRootId,
    ariaLabel,
    ariaLabelledBy,
    resolvedAttributes = [],
    channelPlaceholders = [],
    /** Коды неактивных прямых/косвенных параметров (как от API, предпочтительно верхний регистр). */
    inactiveAttributeCodesUpper = [],
    attributeListLoading = false,
    headerRightSlot = null
  },
  ref
) {
  const [editorMode, setEditorMode] = useState(EDITOR_MODE.VISUAL);
  const [markupDraft, setMarkupDraft] = useState("");
  /** Минимальная высота HTML-textarea (ручка только в режиме разметки); контент может быть выше. */
  const [editorBodyMinHeightPx, setEditorBodyMinHeightPx] = useState(240);

  const channelRootRef = useRef(null);
  const hostRef = useRef(null);
  const quillRef = useRef(null);
  const onChangeRef = useRef(onChange);
  const modeRef = useRef(EDITOR_MODE.VISUAL);
  const markupDraftRef = useRef("");
  const sourceTextareaRef = useRef(null);
  const paramDescByCode = useMemo(
    () => buildTemplateParamHighlightMap(resolvedAttributes, channelPlaceholders),
    [resolvedAttributes, channelPlaceholders]
  );
  const inactiveUpperSet = useMemo(() => {
    const s = new Set();
    for (const c of Array.isArray(inactiveAttributeCodesUpper) ? inactiveAttributeCodesUpper : []) {
      const u = String(c ?? "").trim().toUpperCase();
      if (u) {
        s.add(u);
      }
    }
    return s;
  }, [inactiveAttributeCodesUpper]);
  const placeholderNameToAttributeCode = useMemo(() => {
    const m = new Map();
    for (const row of Array.isArray(channelPlaceholders) ? channelPlaceholders : []) {
      const name = String(row?.placeholderName ?? row?.placeholder_name ?? "").trim();
      const ac = String(row?.attributeCode ?? row?.attribute_code ?? "").trim();
      if (name && ac) {
        m.set(name, ac);
      }
    }
    return m;
  }, [channelPlaceholders]);
  const ncParamHighlightCtx = useMemo(
    () => ({
      map: paramDescByCode,
      inactiveAttributeCodesUpper: inactiveUpperSet,
      placeholderNameToAttributeCode: placeholderNameToAttributeCode
    }),
    [paramDescByCode, inactiveUpperSet, placeholderNameToAttributeCode]
  );
  const ncParamHighlightCtxRef = useRef(ncParamHighlightCtx);
  ncParamHighlightCtxRef.current = ncParamHighlightCtx;

  onChangeRef.current = onChange;
  modeRef.current = editorMode;
  markupDraftRef.current = markupDraft;

  const applyQuillContainerHeight = useCallback(
    (quill) => {
      if (fillParentHeight) {
        const c = quill?.container;
        if (c) {
          c.style.height = "100%";
        }
        return;
      }
      stretchQuillContainerToEditor(quill, VISUAL_QUILL_EDITOR_MIN_HEIGHT_PX);
    },
    [fillParentHeight]
  );

  useImperativeHandle(
    ref,
    () => ({
      isReady: () => Boolean(quillRef.current),
      getHtml: () => {
        if (modeRef.current === EDITOR_MODE.MARKUP) {
          const live = sourceTextareaRef.current?.value;
          if (typeof live === "string") {
            return live;
          }
          return markupDraftRef.current ?? "";
        }
        const q = quillRef.current;
        if (!q) {
          return markupDraftRef.current ?? "";
        }
        return quillHtmlForStorage(q);
      }
    }),
    []
  );

  useEffect(() => {
    setEditorMode(EDITOR_MODE.VISUAL);
    setMarkupDraft("");
    markupDraftRef.current = "";
    setEditorBodyMinHeightPx(240);
  }, [editorKey]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) {
      return undefined;
    }

    const rootForCleanup = channelRootRef.current;
    if (rootForCleanup) {
      rootForCleanup.querySelectorAll(":scope > .ql-toolbar").forEach((el) => el.remove());
    }
    host.innerHTML = "";

    const wrapperQuillRef = { current: null };
    let ncHighlightRaf = 0;
    const flushNcParamHighlightAndEmit = () => {
      const q = wrapperQuillRef.current;
      if (!q) {
        return;
      }
      rebuildNcParamHighlights(q, ncParamHighlightCtxRef.current);
      onChangeRef.current(quillHtmlForStorage(q));
      window.requestAnimationFrame(() => applyQuillContainerHeight(q));
    };
    const scheduleNcParamHighlightPass = () => {
      if (ncHighlightRaf) {
        cancelAnimationFrame(ncHighlightRaf);
      }
      ncHighlightRaf = requestAnimationFrame(() => {
        ncHighlightRaf = 0;
        flushNcParamHighlightAndEmit();
      });
    };

    const emitEditorChange = () => {
      const q = wrapperQuillRef.current;
      if (q) {
        onChangeRef.current(quillHtmlForStorage(q));
      }
    };

    ensureNcParamHighlightBlotRegistered();

    const { root: toolbarRoot, syncChannelToolbarParams } = createChannelQuillToolbarDom(
      () => {
        const q = wrapperQuillRef.current;
        return q ? createMenuActionHandlers(q, { onBodyChange: emitEditorChange }) : null;
      },
      (code) => insertParamTokenIntoQuill(wrapperQuillRef.current, code)
    );

    const channelRoot = channelRootRef.current;
    const hostWrap = host.parentElement;
    if (channelRoot && hostWrap?.classList?.contains("nc-channel-visual-editor-wrap")) {
      channelRoot.insertBefore(toolbarRoot, hostWrap);
    } else if (hostWrap) {
      hostWrap.insertBefore(toolbarRoot, host);
    }

    const quill = new Quill(host, {
      theme: "snow",
      bounds: channelRoot ?? hostWrap ?? undefined,
      modules: {
        toolbar: {
          container: toolbarRoot,
          handlers: buildChannelToolbarButtonHandlers(wrapperQuillRef, emitEditorChange)
        },
        keyboard: {
          bindings: mergeBetterTableKeyboardBindings(QuillBetterTable)
        },
        "better-table": {
          operationMenu: {
            items: {
              insertColumnRight: { text: "Вставить столбец справа" },
              insertColumnLeft: { text: "Вставить столбец слева" },
              insertRowUp: { text: "Вставить строку сверху" },
              insertRowDown: { text: "Вставить строку снизу" },
              mergeCells: { text: "Объединить ячейки" },
              unmergeCells: { text: "Разбить ячейки" },
              deleteColumn: { text: "Удалить столбец" },
              deleteRow: { text: "Удалить строку" },
              deleteTable: { text: "Удалить таблицу" }
            }
          }
        },
        resize: {
          parchment: {
            image: {
              attribute: ["width"],
              limit: {
                minWidth: 40,
                maxWidth: 1600
              }
            }
          },
          onChangeSize: () => {
            onChangeRef.current(quillHtmlForStorage(quill));
            window.requestAnimationFrame(() => applyQuillContainerHeight(quill));
          }
        }
      },
      readOnly: Boolean(readOnly)
    });
    wrapperQuillRef.current = quill;
    quillRef.current = quill;
    ensureQlbtOperationMenuClampObserver();
    window.requestAnimationFrame(() => {
      syncNcChannelQuillPickerTooltips(toolbarRoot);
    });

    quill.clipboard.addMatcher("HR", () => new Delta().insert({ ncDivider: true }));

    quill.__ncToolbarSyncFns = { syncChannelToolbarParams };
    syncChannelToolbarParams({
      eventEntries: NOTIFICATION_EVENT_PAYLOAD_ATTRIBUTE_ENTRIES,
      resolvedRows: resolvedAttributes,
      loading: attributeListLoading,
      channelPlaceholders
    });

    const htmlIn = String(value ?? "").trim();
    if (htmlIn) {
      quill.clipboard.dangerouslyPasteHTML(normalizeQuillHtmlForRoundTrip(htmlIn));
    }
    applyQuillContainerHeight(quill);

    let silent = true;
    const tick = window.requestAnimationFrame(() => {
      silent = false;
      flushNcParamHighlightAndEmit();
    });

    const onTextChange = (_delta, _oldDelta, source) => {
      if (silent) {
        return;
      }
      if (source !== Quill.sources.SILENT) {
        scheduleNcParamHighlightPass();
        return;
      }
      onChangeRef.current(quillHtmlForStorage(quill));
      window.requestAnimationFrame(() => applyQuillContainerHeight(quill));
    };

    quill.on("text-change", onTextChange);

    /** quill-resize-module держит document keydown capture пока выбран img; клик по полю темы не доходит до quill.root — activeEle не сбрасывается, Backspace/Delete глобально блокируются. */
    const releaseResizeIfFocusOutside = (ev) => {
      const t = ev.target;
      if (!(t instanceof Node)) {
        return;
      }
      if (!quill.container.contains(t)) {
        quill.resizer?.hide?.();
      }
    };
    document.addEventListener("focusin", releaseResizeIfFocusOutside, true);
    document.addEventListener("mousedown", releaseResizeIfFocusOutside, true);

    return () => {
      document.removeEventListener("focusin", releaseResizeIfFocusOutside, true);
      document.removeEventListener("mousedown", releaseResizeIfFocusOutside, true);
      if (ncHighlightRaf) {
        cancelAnimationFrame(ncHighlightRaf);
      }
      window.cancelAnimationFrame(tick);
      quill.off("text-change", onTextChange);
      delete quill.__ncToolbarSyncFns;
      quillRef.current = null;
      const portalTid = toolbarRoot.dataset?.ncToolbarInstance;
      if (portalTid) {
        document
          .querySelectorAll(`.nc-quill-toolbar-scroll-combo-list[data-nc-toolbar-portal-instance="${portalTid}"]`)
          .forEach((el) => {
            if (!toolbarRoot.contains(el)) {
              el.remove();
            }
          });
      }
      toolbarRoot.remove();
      host.innerHTML = "";
      const rootEl = channelRootRef.current;
      if (rootEl) {
        rootEl.querySelectorAll(":scope > .ql-toolbar").forEach((el) => el.remove());
      }
    };
  }, [editorKey, applyQuillContainerHeight, readOnly]);

  useEffect(() => {
    const f = quillRef.current?.__ncToolbarSyncFns;
    if (!f) {
      return;
    }
    f.syncChannelToolbarParams({
      eventEntries: NOTIFICATION_EVENT_PAYLOAD_ATTRIBUTE_ENTRIES,
      resolvedRows: resolvedAttributes,
      loading: attributeListLoading,
      channelPlaceholders
    });
  }, [resolvedAttributes, attributeListLoading, channelPlaceholders, editorKey]);

  useEffect(() => {
    const q = quillRef.current;
    if (!q || editorMode !== EDITOR_MODE.VISUAL) {
      return undefined;
    }
    const id = window.requestAnimationFrame(() => {
      rebuildNcParamHighlights(q, ncParamHighlightCtx);
      onChangeRef.current(quillHtmlForStorage(q));
    });
    return () => window.cancelAnimationFrame(id);
  }, [ncParamHighlightCtx, editorMode, editorKey]);

  useEffect(() => {
    const quill = quillRef.current;
    if (!quill) {
      return;
    }
    if (readOnly) {
      quill.enable(false);
      return;
    }
    quill.enable(editorMode === EDITOR_MODE.VISUAL);
  }, [readOnly, editorMode, editorKey]);

  useLayoutEffect(() => {
    if (editorMode !== EDITOR_MODE.VISUAL) {
      return;
    }
    const q = quillRef.current;
    if (!q) {
      return;
    }
    applyQuillContainerHeight(q);
  }, [editorMode, editorKey, applyQuillContainerHeight]);

  const switchToVisual = useCallback(() => {
    if (modeRef.current !== EDITOR_MODE.MARKUP) {
      return;
    }
    const htmlLive =
      typeof sourceTextareaRef.current?.value === "string"
        ? sourceTextareaRef.current.value
        : markupDraftRef.current;
    markupDraftRef.current = htmlLive;
    setMarkupDraft(htmlLive);
    onChangeRef.current(htmlLive);
    const quill = quillRef.current;
    if (quill && !readOnly) {
      applyHtmlToQuill(quill, htmlLive);
      rebuildNcParamHighlights(quill, ncParamHighlightCtxRef.current);
      onChangeRef.current(quillHtmlForStorage(quill));
      window.requestAnimationFrame(() => applyQuillContainerHeight(quill));
    }
    setEditorMode(EDITOR_MODE.VISUAL);
  }, [readOnly, applyQuillContainerHeight]);

  const switchToMarkup = useCallback(() => {
    if (modeRef.current === EDITOR_MODE.MARKUP) {
      return;
    }
    const quill = quillRef.current;
    if (quill) {
      const html = quillHtmlForStorage(quill);
      setMarkupDraft(html);
      markupDraftRef.current = html;
      onChangeRef.current(html);
    }
    setEditorMode(EDITOR_MODE.MARKUP);
  }, []);

  const onMarkupChange = useCallback(
    (e) => {
      const v = e.target.value;
      setMarkupDraft(v);
      markupDraftRef.current = v;
      onChangeRef.current(v);
    },
    []
  );

  const syncMarkupTextareaHeight = useCallback(() => {
    const el = sourceTextareaRef.current;
    if (!el) {
      return;
    }
    el.style.minHeight = `${editorBodyMinHeightPx}px`;
    el.style.height = "0px";
    el.style.height = `${Math.max(editorBodyMinHeightPx, el.scrollHeight)}px`;
  }, [editorBodyMinHeightPx]);

  useLayoutEffect(() => {
    if (fillParentHeight || editorMode !== EDITOR_MODE.MARKUP) {
      return;
    }
    syncMarkupTextareaHeight();
  }, [fillParentHeight, editorMode, markupDraft, editorBodyMinHeightPx, syncMarkupTextareaHeight]);

  const onEditorBodyResizePointerDown = useCallback(
    (e) => {
      if (readOnly || e.button !== 0) {
        return;
      }
      e.preventDefault();
      const startY = e.clientY;
      const startMin = editorBodyMinHeightPx;
      const onMove = (ev) => {
        const dy = ev.clientY - startY;
        setEditorBodyMinHeightPx(Math.max(160, startMin + dy));
      };
      const onUp = () => {
        document.removeEventListener("pointermove", onMove);
        document.removeEventListener("pointerup", onUp);
      };
      document.addEventListener("pointermove", onMove);
      document.addEventListener("pointerup", onUp);
    },
    [readOnly, editorBodyMinHeightPx]
  );

  const rootA11y =
    ariaLabel != null && String(ariaLabel).trim() !== ""
      ? { "aria-label": String(ariaLabel).trim() }
      : ariaLabelledBy != null && String(ariaLabelledBy).trim() !== ""
        ? { "aria-labelledby": String(ariaLabelledBy).trim() }
        : {};

  return (
    <div
      ref={channelRootRef}
      id={htmlRootId}
      {...rootA11y}
      className={`notification-template-channel-quill-root${
        fillParentHeight ? " notification-template-channel-quill-root--fill" : ""
      } ${editorMode === EDITOR_MODE.MARKUP ? "nc-channel-editor-markup" : "nc-channel-editor-visual"}`}
    >
      <div className="nc-channel-editor-chrome">
        <div className="nc-channel-editor-chrome-row">
          <div className="nc-channel-editor-mode-toggle" role="group" aria-label="Режим редактора">
            <button
              type="button"
              className={`nc-channel-mode-btn ${editorMode === EDITOR_MODE.VISUAL ? "nc-channel-mode-btn-active" : ""}`}
              onClick={switchToVisual}
              disabled={readOnly}
            >
              Визуальный редактор
            </button>
            <button
              type="button"
              className={`nc-channel-mode-btn ${editorMode === EDITOR_MODE.MARKUP ? "nc-channel-mode-btn-active" : ""}`}
              onClick={switchToMarkup}
              disabled={readOnly}
            >
              HTML - редактор
            </button>
          </div>
          {headerRightSlot ? <div className="nc-channel-editor-chrome-actions">{headerRightSlot}</div> : null}
        </div>
      </div>

      <div className="nc-channel-visual-editor-wrap">
        <div ref={hostRef} className="notification-template-channel-quill-mount" />
      </div>

      {editorMode === EDITOR_MODE.MARKUP ? (
        <div
          className={`nc-channel-markup-editor-wrap${
            fillParentHeight ? " nc-channel-markup-editor-wrap--fill" : ""
          }`}
        >
          <textarea
            ref={sourceTextareaRef}
            className="nc-channel-source-textarea"
            value={markupDraft}
            onChange={onMarkupChange}
            readOnly={readOnly}
            spellCheck={false}
            aria-label="HTML разметка шаблона"
          />
          {fillParentHeight ? null : (
            <button
              type="button"
              className="nc-channel-markup-resize-grip"
              aria-label="Потянуть вниз или вверх, чтобы изменить высоту редактора"
              disabled={readOnly}
              onPointerDown={onEditorBodyResizePointerDown}
            >
              <span className="nc-channel-markup-resize-grip-hatch" aria-hidden />
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
});

/**
 * Обёртка: кнопка «Открыть» в одной строке с режимами; полноэкранное модальное окно с тем же редактором.
 * ref: isReady(), getHtml() — при открытой модалке читается экземпляр из окна.
 */
const NotificationTemplateChannelHtmlEditor = forwardRef(function NotificationTemplateChannelHtmlEditor(
  { isDarkTheme = false, ...innerProps },
  ref
) {
  const { editorKey, readOnly, htmlRootId, ariaLabel } = innerProps;

  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const embedRef = useRef(null);
  const modalRef = useRef(null);
  const fullModalShellRef = useRef(null);
  /** Заданные пользователем размеры модалки редактора; null — дефолт из CSS. */
  const [fullModalPx, setFullModalPx] = useState(null);
  const [embedRemount, setEmbedRemount] = useState(0);

  useImperativeHandle(
    ref,
    () => ({
      isReady: () => {
        if (fullscreenOpen) {
          return Boolean(modalRef.current?.isReady?.());
        }
        return Boolean(embedRef.current?.isReady?.());
      },
      getHtml: () => {
        if (fullscreenOpen) {
          return modalRef.current?.getHtml?.() ?? "";
        }
        return embedRef.current?.getHtml?.() ?? "";
      }
    }),
    [fullscreenOpen]
  );

  const closeFullscreen = useCallback(() => {
    setFullscreenOpen(false);
    setEmbedRemount((n) => n + 1);
  }, []);

  const onFullModalResizePointerDown = useCallback(
    (e) => {
      if (e.button !== 0) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const shell = fullModalShellRef.current;
      if (!shell) {
        return;
      }
      const rect = shell.getBoundingClientRect();
      const startW = fullModalPx?.w ?? Math.round(rect.width);
      const startH = fullModalPx?.h ?? Math.round(rect.height);
      const startX = e.clientX;
      const startY = e.clientY;
      const onMove = (ev) => {
        const { maxW: capW, maxH: capH } = getFullModalMaxSizePx();
        const dw = ev.clientX - startX;
        const dh = ev.clientY - startY;
        let w = Math.round(startW + dw);
        let h = Math.round(startH + dh);
        w = Math.min(capW, Math.max(FULL_MODAL_MIN_W, w));
        h = Math.min(capH, Math.max(FULL_MODAL_MIN_H, h));
        setFullModalPx({ w, h });
      };
      const onUp = () => {
        document.removeEventListener("pointermove", onMove);
        document.removeEventListener("pointerup", onUp);
        document.removeEventListener("pointercancel", onUp);
      };
      document.addEventListener("pointermove", onMove);
      document.addEventListener("pointerup", onUp);
      document.addEventListener("pointercancel", onUp);
    },
    [fullModalPx]
  );

  useEffect(() => {
    if (!fullscreenOpen) {
      return undefined;
    }
    const onResize = () => {
      setFullModalPx((s) => {
        if (!s) {
          return s;
        }
        const { maxW, maxH } = getFullModalMaxSizePx();
        return {
          w: Math.min(maxW, Math.max(FULL_MODAL_MIN_W, s.w)),
          h: Math.min(maxH, Math.max(FULL_MODAL_MIN_H, s.h))
        };
      });
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [fullscreenOpen]);

  useEffect(() => {
    if (!fullscreenOpen) {
      return undefined;
    }
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closeFullscreen();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [fullscreenOpen, closeFullscreen]);

  const openButton =
    readOnly === true ? null : (
      <Button type="button" variant="secondary" color="grey" size="m" onClick={() => setFullscreenOpen(true)}>
        Открыть
      </Button>
    );

  const modalRootId =
    htmlRootId != null && String(htmlRootId).trim() !== ""
      ? `${String(htmlRootId).trim()}-full`
      : "nb-channel-template-quill-full";

  return (
    <>
      {!fullscreenOpen ? (
        <NotificationTemplateChannelHtmlEditorInner
          ref={embedRef}
          key={`${editorKey}-emb-${embedRemount}`}
          {...innerProps}
          headerRightSlot={openButton}
        />
      ) : (
        <div className="nc-channel-editor-embed-placeholder">
          <span className="nc-channel-editor-embed-placeholder-text">Редактор открыт в модальном окне</span>
        </div>
      )}
      {fullscreenOpen
        ? createPortal(
            <div
              className={`modal-overlay${isDarkTheme ? " modal-theme-dark" : ""}`}
              role="presentation"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) {
                  closeFullscreen();
                }
              }}
            >
              <div
                ref={fullModalShellRef}
                className="modal nc-channel-template-body-full-modal"
                role="dialog"
                aria-modal="true"
                aria-label="Редактор текста шаблона"
                onMouseDown={(e) => e.stopPropagation()}
                style={
                  fullModalPx
                    ? {
                        width: fullModalPx.w,
                        height: fullModalPx.h,
                        maxWidth: fullModalPx.w,
                        maxHeight: fullModalPx.h
                      }
                    : undefined
                }
              >
                <div className="nc-channel-template-body-full-modal-toolbar">
                  <Button
                    type="button"
                    variant="secondary"
                    color="grey"
                    size="m"
                    onClick={closeFullscreen}
                    startIcon={<IconClose aria-hidden />}
                  >
                    Закрыть
                  </Button>
                </div>
                <div className="nc-channel-template-body-full-modal-body">
                  <NotificationTemplateChannelHtmlEditorInner
                    ref={modalRef}
                    {...innerProps}
                    editorKey={`${editorKey}-full`}
                    fillParentHeight
                    htmlRootId={modalRootId}
                    ariaLabel={ariaLabel ?? "Редактор текста шаблона"}
                    ariaLabelledBy={undefined}
                    headerRightSlot={null}
                  />
                </div>
                <button
                  type="button"
                  className="nc-channel-template-body-full-modal-resize-grip"
                  aria-label="Изменить ширину и высоту окна редактора"
                  onPointerDown={onFullModalResizePointerDown}
                >
                  <span className="nc-channel-template-body-full-modal-resize-grip-hatch" aria-hidden />
                </button>
              </div>
            </div>,
            document.body
          )
        : null}
    </>
  );
});

export default NotificationTemplateChannelHtmlEditor;
