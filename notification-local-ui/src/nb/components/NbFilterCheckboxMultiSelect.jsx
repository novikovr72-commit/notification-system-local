import { ArrowButton, Checkbox } from "@nlmk/ds-2.0";
import FilterInput from "@nlmk/ds-2.0/FilterInput";
import Icon from "@nlmk/ds-2.0/Icon";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Множественный фильтр: панель с чекбоксами и порталом.
 * Обход проблемы DS MultiSelect (список сразу закрывается при непустом value из‑за цепочки focus / mouseup).
 */
export default function NbFilterCheckboxMultiSelect({
  options,
  value: valueProp,
  onChange,
  placeholder = "",
  disabled = false,
  ariaLabel = "",
  menuMinWidthPx = 280,
  menuMaxHeightPx = 360,
  searchable = true,
  className = ""
}) {
  const value = Array.isArray(valueProp) ? valueProp.map(String) : [];
  const rootRef = useRef(null);
  const panelRef = useRef(null);
  const arrowButtonRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [panelStyle, setPanelStyle] = useState(null);

  useEffect(() => {
    if (!open) {
      setSearch("");
    }
  }, [open]);

  const selectedSet = useMemo(() => new Set(value), [value]);

  const filteredOptions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) {
      return options;
    }
    return options.filter((o) => {
      const lb = String(o.label ?? "").toLowerCase();
      const v = String(o.value ?? "").toLowerCase();
      return lb.includes(q) || v.includes(q);
    });
  }, [options, search]);

  const summary = useMemo(() => {
    if (!value.length) {
      return "";
    }
    return value
      .map((v) => {
        const o = options.find((x) => String(x.value) === String(v));
        return o ? String(o.label ?? o.value) : v;
      })
      .join(", ");
  }, [value, options]);

  const updatePanelPosition = useCallback(() => {
    const el = rootRef.current;
    if (!el) {
      return;
    }
    const r = el.getBoundingClientRect();
    const margin = 8;
    const vw = typeof window !== "undefined" ? window.innerWidth : Math.ceil(r.right) + margin;
    let w = Math.max(menuMinWidthPx, Math.ceil(r.width));
    w = Math.min(w, Math.max(margin * 2, vw - margin * 2));
    let left = Math.floor(r.left);
    if (left + w > vw - margin) {
      left = vw - margin - w;
    }
    if (left < margin) {
      left = margin;
    }
    setPanelStyle({
      position: "fixed",
      left: `${left}px`,
      top: `${Math.ceil(r.bottom) + 4}px`,
      width: `${w}px`,
      maxHeight: `${menuMaxHeightPx}px`
    });
  }, [menuMinWidthPx, menuMaxHeightPx]);

  useLayoutEffect(() => {
    if (!open || disabled) {
      setPanelStyle(null);
      return;
    }
    updatePanelPosition();
  }, [open, disabled, updatePanelPosition, filteredOptions.length]);

  useEffect(() => {
    if (!open || disabled) {
      return;
    }
    const onScrollResize = () => updatePanelPosition();
    window.addEventListener("resize", onScrollResize);
    window.addEventListener("scroll", onScrollResize, true);
    return () => {
      window.removeEventListener("resize", onScrollResize);
      window.removeEventListener("scroll", onScrollResize, true);
    };
  }, [open, disabled, updatePanelPosition]);

  useEffect(() => {
    if (!open || disabled) {
      return;
    }
    const onDocPointerDown = (e) => {
      const t = e.target;
      if (rootRef.current?.contains(t) || panelRef.current?.contains(t)) {
        return;
      }
      setOpen(false);
    };
    document.addEventListener("mousedown", onDocPointerDown, true);
    return () => document.removeEventListener("mousedown", onDocPointerDown, true);
  }, [open, disabled]);

  useEffect(() => {
    if (!open || disabled) {
      return;
    }
    const onKey = (e) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, disabled]);

  const toggle = useCallback(
    (code, checked) => {
      const c = String(code);
      if (checked) {
        if (!selectedSet.has(c)) {
          onChange([...value, c]);
        }
      } else {
        onChange(value.filter((x) => String(x) !== c));
      }
    },
    [onChange, selectedSet, value]
  );

  const clearAll = useCallback(() => {
    onChange([]);
  }, [onChange]);

  const toggleOpen = useCallback(
    (e) => {
      e?.preventDefault?.();
      e?.stopPropagation?.();
      if (!disabled) {
        setOpen((x) => !x);
      }
    },
    [disabled]
  );

  const portalRoot =
    typeof document !== "undefined" ? document.getElementById("root") ?? document.body : null;

  const panel =
    open &&
    !disabled &&
    panelStyle &&
    portalRoot &&
    createPortal(
      <div
        ref={panelRef}
        className="nb-filter-checkbox-multi-panel"
        style={panelStyle}
        role="listbox"
        aria-label={ariaLabel}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {searchable ? (
          <div className="nb-filter-checkbox-multi-panel__search">
            <FilterInput
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск в списке"
              aria-label="Поиск по пунктам фильтра"
              reset={Boolean(search)}
              onReset={() => setSearch("")}
              icon={
                <div style={{ display: "flex", alignItems: "center" }}>
                  <Icon name="IconColumnFilter24" htmlColor="var(--steel-60)" containerSize={24} />
                </div>
              }
            />
          </div>
        ) : null}
        {value.length > 0 ? (
          <div className="nb-filter-checkbox-multi-panel__toolbar">
            <button type="button" className="nb-filter-checkbox-multi-panel__clear-all" onClick={clearAll}>
              Сбросить все
            </button>
          </div>
        ) : null}
        <div className="nb-filter-checkbox-multi-panel__list">
          {filteredOptions.length === 0 ? (
            <div className="nb-filter-checkbox-multi-panel__empty">Нет пунктов</div>
          ) : (
            filteredOptions.map((o) => {
              const v = String(o.value ?? "");
              const id = `nb-fcbms-${v.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
              return (
                <div key={v} className="nb-filter-checkbox-multi-panel__row" role="option" aria-selected={selectedSet.has(v)}>
                  <Checkbox
                    id={id}
                    checked={selectedSet.has(v)}
                    onChange={(e) => toggle(v, e.target.checked)}
                    disabled={disabled}
                    label={String(o.label ?? o.value ?? "")}
                    className="nb-filter-checkbox-multi-panel__checkbox"
                  />
                </div>
              );
            })
          )}
        </div>
      </div>,
      portalRoot
    );

  return (
    <div ref={rootRef} className={`nb-filter-checkbox-multi-root ${className}`.trim()}>
      <div className="nb-filter-checkbox-multi-trigger-row">
        <button
          type="button"
          className={[
            "nb-claims-filter-select__field",
            "nb-filter-checkbox-multi-trigger",
            summary ? "" : "nb-filter-checkbox-multi-trigger--placeholder"
          ]
            .filter(Boolean)
            .join(" ")}
          disabled={disabled}
          aria-label={ariaLabel}
          aria-expanded={open}
          aria-haspopup="listbox"
          onClick={() => !disabled && setOpen((x) => !x)}
        >
          <span className="nb-filter-checkbox-multi-trigger-label">{summary || placeholder}</span>
        </button>
        <ArrowButton isOpen={open} disabled={disabled} toggleDropdown={toggleOpen} buttonRef={arrowButtonRef} />
      </div>
      {panel}
    </div>
  );
}
