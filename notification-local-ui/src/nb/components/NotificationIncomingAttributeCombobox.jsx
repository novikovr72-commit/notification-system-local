import { OptionItem, SimpleSelect } from "@nlmk/ds-2.0";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import EllipsisOverflowTooltip, { SimpleSelectOverflowTooltipWrap } from "./EllipsisOverflowTooltip.jsx";

/** Обёртка под OptionItem: DS клонирует child с `isSelected`, не пробрасываем в DOM. */
function IncomingOptionLabel({
  tooltipText,
  children,
  isSelected: _is,
  isFocused: _f,
  onSelect: _o,
  size: _s
}) {
  const text =
    tooltipText != null && String(tooltipText).length > 0
      ? String(tooltipText)
      : children == null
        ? ""
        : String(children);
  return <EllipsisOverflowTooltip text={text} className="notification-aqg-incoming-option-text" />;
}

/** Выбор кода входящего атрибута: DS SimpleSelect как «Режим строк», поиск по опциям, шире триггера. */
export default function NotificationIncomingAttributeCombobox({
  fieldLabel = "Входящий параметр",
  value,
  onChange,
  directOptions = [],
  indirectOptions = [],
  disabled = false,
  allowEmpty = true,
  emptyLabel = "Не выбрано",
  id: idProp,
  ariaLabel = "Входящий параметр"
}) {
  const rootRef = useRef(null);
  const [menuWidth, setMenuWidth] = useState(undefined);

  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) {
      return;
    }
    const update = () => {
      const w = el.offsetWidth;
      setMenuWidth(w > 0 ? Math.max(420, Math.round(w * 1.22)) : undefined);
    };
    update();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    if (ro) {
      ro.observe(el);
    }
    return () => {
      if (ro) {
        ro.disconnect();
      }
    };
  }, []);

  const code = String(value ?? "").trim();

  const directCodes = useMemo(() => {
    const s = new Set();
    for (const row of Array.isArray(directOptions) ? directOptions : []) {
      const c = String(row?.code ?? "").trim();
      if (c) {
        s.add(c);
      }
    }
    return s;
  }, [directOptions]);

  const indirectOnlyOptions = useMemo(
    () =>
      (Array.isArray(indirectOptions) ? indirectOptions : []).filter(
        (r) => !directCodes.has(String(r?.code ?? "").trim())
      ),
    [indirectOptions, directCodes]
  );

  const optionRows = useMemo(() => {
    const rows = [];
    const push = (row, kind) => {
      const c = String(row?.code ?? "").trim();
      if (!c) {
        return;
      }
      const desc = String(row?.description ?? "").trim();
      const kindRu = kind === "direct" ? "прямой" : "расчётный";
      const labelForSearch = `${c} ${desc} ${kindRu}`.trim();
      const line = desc ? `${c} — ${desc}` : c;
      rows.push({ value: c, label: labelForSearch, line, kindRu });
    };
    for (const r of Array.isArray(directOptions) ? directOptions : []) {
      push(r, "direct");
    }
    for (const r of indirectOnlyOptions) {
      push(r, "indirect");
    }
    return rows;
  }, [directOptions, indirectOnlyOptions]);

  const knownValues = useMemo(() => new Set(optionRows.map((r) => r.value)), [optionRows]);
  const isOrphan = Boolean(code && !knownValues.has(code));

  const displayValue = isOrphan ? `${code} (нет в справочнике)` : undefined;

  return (
    <SimpleSelectOverflowTooltipWrap
      ref={rootRef}
      disabled={disabled}
      className="nb-simple-select--form-field notification-aqg-incoming-select-root"
    >
      <SimpleSelect
        id={idProp}
        label={fieldLabel}
        value={code}
        onChange={(v) => onChange(v === undefined || v === null ? "" : String(v))}
        disabled={disabled}
        size="m"
        searchable
        withPortal
        portalContainerId="root"
        menuWidth={menuWidth}
        displayValue={displayValue}
        className="notification-aqg-incoming-simple-select"
        aria-label={ariaLabel}
        clearSearchOnSelect
        placeholder=""
      >
        {allowEmpty ? (
          <OptionItem value="" label={String(emptyLabel)} className="notification-aqg-incoming-option-item">
            <IncomingOptionLabel tooltipText={String(emptyLabel)}>{emptyLabel}</IncomingOptionLabel>
          </OptionItem>
        ) : null}
        {optionRows.map((r) => (
          <OptionItem key={r.value} value={r.value} label={r.label} className="notification-aqg-incoming-option-item">
            <IncomingOptionLabel tooltipText={`${r.line} · ${r.kindRu}`}>
              {`${r.line} · ${r.kindRu}`}
            </IncomingOptionLabel>
          </OptionItem>
        ))}
        {isOrphan ? (
          <OptionItem value={code} label={`${code} нет в справочнике`} className="notification-aqg-incoming-option-item">
            <IncomingOptionLabel tooltipText={`${code} (нет в справочнике)`}>
              {`${code} (нет в справочнике)`}
            </IncomingOptionLabel>
          </OptionItem>
        ) : null}
      </SimpleSelect>
    </SimpleSelectOverflowTooltipWrap>
  );
}
