import { useEffect, useId, useMemo, useRef, useState } from "react";

/**
 * Выбор кода типа события: в списке виден code, подсказка с name — кастомный data-tooltip (как в App).
 */
export default function EventTypeCodeCombobox({
  value,
  onChange,
  options,
  allowEmpty = false,
  emptyLabel = "Все",
  ariaLabel,
  disabled = false
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const listId = useId();

  const metaByCode = useMemo(() => {
    const m = new Map();
    for (const o of Array.isArray(options) ? options : []) {
      if (o && String(o.code ?? "").trim()) {
        m.set(String(o.code).trim(), o);
      }
    }
    return m;
  }, [options]);

  const code = String(value ?? "").trim();

  useEffect(() => {
    if (!open) {
      return;
    }
    const onDown = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    const onKey = (event) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const selectedMeta = code ? metaByCode.get(code) : null;
  const selectedName = selectedMeta ? String(selectedMeta.name ?? "").trim() : "";
  const triggerTooltip = code && selectedName ? selectedName : undefined;

  let triggerText;
  if (!code) {
    triggerText = emptyLabel;
  } else if (selectedMeta) {
    triggerText = code;
  } else {
    triggerText = `${code} (нет в справочнике)`;
  }

  const orphanSelected = Boolean(code && !selectedMeta);

  return (
    <div
      ref={rootRef}
      className={`organization-structure-parent-combobox notification-event-type-combobox${
        open ? " notification-event-type-combobox-open" : ""
      }`}
    >
      <button
        type="button"
        className="organization-structure-parent-combobox-trigger"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        {...(triggerTooltip ? { "data-tooltip": triggerTooltip } : {})}
        onClick={() => {
          if (!disabled) {
            setOpen((o) => !o);
          }
        }}
      >
        <span className="organization-structure-parent-combobox-trigger-text">{triggerText}</span>
        <span className="organization-structure-parent-combobox-chevron" aria-hidden>
          ▼
        </span>
      </button>
      {open && !disabled ? (
        <div
          id={listId}
          className="organization-structure-parent-combobox-panel"
          role="listbox"
          aria-label={ariaLabel}
        >
          {allowEmpty ? (
            <button
              type="button"
              role="option"
              aria-selected={!code}
              className={`organization-structure-parent-combobox-option${!code ? " is-selected" : ""}`}
              onClick={() => {
                onChange("");
                setOpen(false);
              }}
            >
              {emptyLabel}
            </button>
          ) : null}
          {(Array.isArray(options) ? options : []).map((o) => {
            const c = String(o.code ?? "").trim();
            const n = String(o.name ?? "").trim();
            const tip = n || undefined;
            return (
              <button
                key={c}
                type="button"
                role="option"
                aria-selected={c === code}
                className={`organization-structure-parent-combobox-option${c === code ? " is-selected" : ""}`}
                {...(tip ? { "data-tooltip": tip } : {})}
                onClick={() => {
                  onChange(c);
                  setOpen(false);
                }}
              >
                {c}
              </button>
            );
          })}
          {orphanSelected ? (
            <button
              type="button"
              role="option"
              aria-selected
              className="organization-structure-parent-combobox-option is-selected"
              onClick={() => setOpen(false)}
            >
              {code} (нет в справочнике)
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
