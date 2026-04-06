import Quill from "quill";
import Inline from "quill/blots/inline.js";

const SEP = "\u001e";

export function encodeNcParamHighlightValue(valid, description) {
  if (!valid) {
    return "0";
  }
  const d = String(description ?? "")
    .split(SEP)
    .join(" ");
  return `1${SEP}${d}`;
}

/** Параметр известен, но неактивен на бэкенде — жёлтая подсветка. */
export function encodeNcParamHighlightInactive(description) {
  const d = String(description ?? "")
    .split(SEP)
    .join(" ");
  return `2${SEP}${d}`;
}

function placeholderInnerFromDomText(text) {
  const m = String(text ?? "").match(/\{\{([^}]*)\}\}/);
  return m ? String(m[1] ?? "").trim() : "";
}

class NcParamHighlightBlot extends Inline {
  static blotName = "ncParam";
  static tagName = "SPAN";
  static className = "nc-param-highlight";

  static create(value) {
    const node = super.create();
    const raw = String(value ?? "0");
    node.classList.remove(
      "nc-param-highlight--valid",
      "nc-param-highlight--invalid",
      "nc-param-highlight--inactive"
    );
    node.removeAttribute("data-nc-param-invalid-code");
    node.removeAttribute("data-nc-param-desc");

    if (raw.startsWith(`2${SEP}`)) {
      node.setAttribute("data-nc-param-valid", "2");
      node.classList.add("nc-param-highlight--inactive");
      const desc = raw.slice(2);
      node.setAttribute("data-nc-param-desc", desc);
      const t = desc.trim();
      const codeHint = placeholderInnerFromDomText(node.textContent);
      const baseTip = t || (codeHint ? `«${codeHint}»` : "");
      node.setAttribute(
        "data-tooltip",
        baseTip ? `${baseTip}. Неактивный параметр` : "Неактивный параметр"
      );
      return node;
    }

    if (raw.startsWith(`0${SEP}`) && raw.length > 2) {
      const code = raw.slice(2).trim();
      node.setAttribute("data-nc-param-valid", "0");
      node.classList.add("nc-param-highlight--invalid");
      if (code) {
        node.setAttribute("data-nc-param-invalid-code", code);
        node.setAttribute("data-tooltip", `«${code}»`);
      } else {
        node.setAttribute("data-tooltip", "Неизвестный параметр");
      }
      return node;
    }

    if (!raw || raw === "0") {
      node.setAttribute("data-nc-param-valid", "0");
      node.removeAttribute("data-tooltip");
      node.classList.add("nc-param-highlight--invalid");
      return node;
    }

    if (raw.startsWith(`1${SEP}`)) {
      node.setAttribute("data-nc-param-valid", "1");
      node.classList.add("nc-param-highlight--valid");
      const desc = raw.slice(2);
      node.setAttribute("data-nc-param-desc", desc);
      const t = desc.trim();
      const codeHint = placeholderInnerFromDomText(node.textContent);
      const tip = t || (codeHint ? `«${codeHint}»` : "");
      if (tip) {
        node.setAttribute("data-tooltip", tip);
      } else {
        node.removeAttribute("data-tooltip");
      }
      return node;
    }

    node.setAttribute("data-nc-param-valid", "0");
    node.removeAttribute("data-tooltip");
    node.classList.add("nc-param-highlight--invalid");
    return node;
  }

  static formats(domNode) {
    if (!(domNode instanceof HTMLElement)) {
      return "0";
    }
    if (domNode.getAttribute("data-nc-param-valid") === "2") {
      const canon = domNode.getAttribute("data-nc-param-desc") ?? "";
      return encodeNcParamHighlightInactive(canon);
    }
    if (domNode.getAttribute("data-nc-param-valid") === "1") {
      const canon =
        domNode.getAttribute("data-nc-param-desc") ?? domNode.getAttribute("data-tooltip") ?? "";
      return encodeNcParamHighlightValue(true, canon);
    }
    const ic = domNode.getAttribute("data-nc-param-invalid-code");
    if (ic != null && String(ic).trim() !== "") {
      return `0${SEP}${String(ic).trim()}`;
    }
    return "0";
  }
}

let blotRegistered = false;

export function ensureNcParamHighlightBlotRegistered() {
  if (!blotRegistered) {
    Quill.register(NcParamHighlightBlot);
    blotRegistered = true;
  }
}

const PLACEHOLDER_RE = /\{\{([^}]*)\}\}/g;

/**
 * Контекст подсветки {{…}}: карта подсказок + неактивные коды прямых/косвенных параметров (верхний регистр).
 * @typedef {{ map: Map<string, string>, inactiveAttributeCodesUpper?: Set<string>|null, placeholderNameToAttributeCode?: Map<string, string>|null }} NcParamHighlightContext
 */

function tokenMatchesInactive(innerTrim, inactiveUpper, phNameToAttr) {
  if (!(inactiveUpper instanceof Set) || inactiveUpper.size === 0) {
    return false;
  }
  const u = innerTrim.toUpperCase();
  if (inactiveUpper.has(u)) {
    return true;
  }
  const linked = phNameToAttr instanceof Map ? phNameToAttr.get(innerTrim) : null;
  if (linked && inactiveUpper.has(String(linked).trim().toUpperCase())) {
    return true;
  }
  return false;
}

/**
 * Подсветка завершённых плейсхолдеров {{код}} и привязка data-tooltip (наименование из каталога или «код»).
 * @param {import("quill").default} quill
 * @param {Map<string, string> | NcParamHighlightContext} descriptionByCodeOrCtx — карта (старое API) или полный контекст
 */
export function rebuildNcParamHighlights(quill, descriptionByCodeOrCtx) {
  if (!quill) {
    return;
  }
  const legacy = descriptionByCodeOrCtx instanceof Map;
  const map = legacy ? descriptionByCodeOrCtx : (descriptionByCodeOrCtx?.map ?? new Map());
  const inactiveUpper = legacy ? null : (descriptionByCodeOrCtx?.inactiveAttributeCodesUpper ?? null);
  const phNameToAttr = legacy ? null : (descriptionByCodeOrCtx?.placeholderNameToAttributeCode ?? null);
  const contentLen = Math.max(0, quill.getLength() - 1);
  const selection = quill.getSelection();

  if (contentLen <= 0) {
    return;
  }

  const text = quill.getText(0, contentLen);
  quill.formatText(0, contentLen, "ncParam", false, Quill.sources.SILENT);

  let m;
  PLACEHOLDER_RE.lastIndex = 0;
  while ((m = PLACEHOLDER_RE.exec(text)) !== null) {
    const start = m.index;
    const full = m[0];
    const inner = String(m[1] ?? "").trim();
    const len = full.length;
    let val = "0";
    if (inner && map.has(inner)) {
      const desc = map.get(inner);
      if (tokenMatchesInactive(inner, inactiveUpper, phNameToAttr)) {
        val = encodeNcParamHighlightInactive(desc);
      } else {
        val = encodeNcParamHighlightValue(true, desc);
      }
    } else if (inner) {
      val = `0${SEP}${inner}`;
    }
    quill.formatText(start, len, "ncParam", val, Quill.sources.SILENT);
  }

  if (selection && typeof selection.index === "number") {
    try {
      quill.setSelection(selection, Quill.sources.SILENT);
    } catch {
      //
    }
  }
}
