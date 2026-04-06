import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Input } from "@nlmk/ds-2.0";
import Icon from "@nlmk/ds-2.0/Icon";
import { buildUnifiedTemplateParamRowsForPicker } from "../notificationTemplateUnifiedParamRows";

const DETAIL_MAX = 200;

/**
 * Выбор параметра получателя: тот же набор, что в панели «Параметры» визуального редактора (поиск, расчётные с бейджем).
 */
export default function TemplateRecipientParamPicker({
  value,
  onChange,
  resolvedRows = [],
  loading = false,
  disabled = false,
  id,
  invalid = false,
  /** Как у {@link SimpleSelect} / поля канала в форме — лейбл DS над инпутом. */
  label,
  /** «Код атрибута» в плейсхолдерах: триггер и список в типографике DS (как SimpleSelect). */
  variant = "default",
  /** Панель в document.body: задать токены фона (иначе прозрачность вне .content-area). */
  portalDarkTheme = false
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const wrapRef = useRef(null);
  /** Для dsCombo: узкий замер поля ввода; wrapRef на 100% ширины ячейки и раздувал бы панель */
  const triggerOuterRef = useRef(null);
  const panelRef = useRef(null);
  const [panelBox, setPanelBox] = useState(null);
  const merged = useMemo(() => buildUnifiedTemplateParamRowsForPicker(resolvedRows), [resolvedRows]);
  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) {
      return merged;
    }
    return merged.filter((x) => x.searchHaystack.includes(t));
  }, [merged, q]);

  const syncPanelPosition = useCallback(() => {
    const el = wrapRef.current;
    if (!el) {
      setPanelBox(null);
      return;
    }
    const measureEl =
      variant === "dsCombo" && triggerOuterRef.current ? triggerOuterRef.current : el;
    const r = measureEl.getBoundingClientRect();
    const margin = 8;
    const edgePad = 12;
    /** Вкладка «Плейсхолдеры» / панель канала / карточка — не вылезать за контейнер */
    const tabHost =
      el.closest(".notification-template-channel-expand-placeholders-tab") ||
      el.closest(".notification-template-channel-expand-tab-panel") ||
      el.closest(".notification-template-channel-expand-panel") ||
      el.closest(".notification-aqg-card") ||
      null;
    const b = tabHost ? tabHost.getBoundingClientRect() : null;
    const clipLeft = b ? b.left + edgePad : margin;
    const clipRight = b ? b.right - edgePad : window.innerWidth - margin;

    const est = Math.min(320, window.innerHeight * 0.55);
    const spaceBelow = window.innerHeight - r.bottom - margin;
    const openUp = spaceBelow < 160 && r.top > est;
    let top = openUp ? r.top - est - 4 : r.bottom + 4;
    top = Math.max(margin, Math.min(top, window.innerHeight - margin - 120));
    const maxListH = Math.max(
      120,
      Math.min(280, (openUp ? r.top - top - 52 : window.innerHeight - top - margin) - 8)
    );

    const maxW = Math.max(160, clipRight - clipLeft);
    let width = Math.max(r.width, 200);
    width = Math.min(width, maxW);
    /** Плейсхолдер «Код атрибута»: 50% ширины области вкладки (было 20% × 2,5) */
    if (variant === "dsCombo") {
      width = Math.round(maxW * 0.5);
      width = Math.min(Math.max(width, 300), maxW);
    }

    let left = r.left;
    left = Math.min(left, clipRight - width);
    left = Math.max(left, clipLeft);
    if (left + width > clipRight) {
      width = Math.max(variant === "dsCombo" ? 120 : 160, clipRight - left);
    }
    setPanelBox({
      left,
      top,
      width,
      maxListHeight: maxListH
    });
  }, [variant]);

  useLayoutEffect(() => {
    if (!open) {
      setPanelBox(null);
      return undefined;
    }
    syncPanelPosition();
    const onScroll = () => syncPanelPosition();
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    };
  }, [open, syncPanelPosition, q, filtered.length, loading]);

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const onDoc = (e) => {
      const wrap = wrapRef.current;
      const panel = panelRef.current;
      const t = e.target;
      if (!(t instanceof Node)) {
        return;
      }
      if (wrap?.contains(t)) {
        return;
      }
      if (panel?.contains(t)) {
        return;
      }
      setOpen(false);
    };
    document.addEventListener("mousedown", onDoc, true);
    return () => document.removeEventListener("mousedown", onDoc, true);
  }, [open]);

  const pick = useCallback(
    (code) => {
      onChange(code);
      setOpen(false);
      setQ("");
    },
    [onChange]
  );

  const isDsCombo = variant === "dsCombo";

  const triggerInput = (
    <Input
      readOnly
      label={label != null && String(label).length ? label : undefined}
      className={[
        "notification-recipient-param-picker-trigger",
        isDsCombo ? "notification-recipient-param-picker-trigger--ds" : ""
      ]
        .filter(Boolean)
        .join(" ")}
      color={invalid ? "error" : "default"}
      value={value ? String(value) : ""}
      placeholder="Выберите параметр…"
      disabled={disabled}
      aria-expanded={open}
      aria-haspopup="listbox"
      id={id}
      onClick={() => !disabled && setOpen((o) => !o)}
      onKeyDown={(e) => {
        if (disabled) {
          return;
        }
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          setOpen((o) => !o);
        }
      }}
      size="m"
    />
  );

  return (
    <div
      className={[
        "notification-recipient-param-picker",
        invalid ? "notification-recipient-param-picker--invalid" : "",
        isDsCombo ? "notification-recipient-param-picker--ds-combo" : "",
        open && isDsCombo ? "notification-recipient-param-picker--open" : ""
      ]
        .filter(Boolean)
        .join(" ")}
      ref={wrapRef}
    >
      {isDsCombo ? (
        <div ref={triggerOuterRef} className="notification-recipient-param-picker-trigger-outer">
          {triggerInput}
          <span className="notification-recipient-param-picker-ds-chevron" aria-hidden>
            <Icon name="IconChevronArrowDownOutlined24" htmlColor="var(--steel-60)" containerSize={24} />
          </span>
        </div>
      ) : (
        triggerInput
      )}
      {open && panelBox
        ? createPortal(
            <div
              ref={panelRef}
              className={[
                "notification-recipient-param-picker-panel",
                "notification-recipient-param-picker-panel--portal",
                portalDarkTheme
                  ? "notification-recipient-param-picker-panel--portal-theme-dark"
                  : "notification-recipient-param-picker-panel--portal-theme-light",
                isDsCombo ? "notification-recipient-param-picker-panel--ds-combo" : ""
              ]
                .filter(Boolean)
                .join(" ")}
              role="listbox"
              style={{
                position: "fixed",
                left: panelBox.left,
                top: panelBox.top,
                width: panelBox.width,
                maxWidth: panelBox.width,
                zIndex: 12000,
                boxSizing: "border-box",
                overflowX: "hidden"
              }}
            >
              <div className="notification-recipient-param-picker-search">
                <Input
                  type="search"
                  placeholder="Поиск по коду или наименованию"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.stopPropagation();
                      setOpen(false);
                    }
                  }}
                  autoComplete="off"
                  aria-label="Поиск параметра получателя"
                  size="m"
                  style={{ width: "100%", boxSizing: "border-box" }}
                />
              </div>
              <div
                className="notification-recipient-param-picker-list"
                style={{ maxHeight: panelBox.maxListHeight }}
              >
                {loading ? (
                  <div className="notification-recipient-param-picker-empty">Загрузка…</div>
                ) : filtered.length === 0 ? (
                  <div className="notification-recipient-param-picker-empty">
                    {q.trim() ? "Ничего не найдено" : "Нет параметров"}
                  </div>
                ) : (
                  filtered.map((item) => (
                    <button
                      key={`${item.kind}-${item.code}`}
                      type="button"
                      role="option"
                      className="notification-recipient-param-picker-row"
                      onClick={() => pick(item.code)}
                    >
                      <div className="notification-recipient-param-picker-row-top">
                        <span className="notification-recipient-param-picker-code">{item.code}</span>
                        {item.kind === "resolved" ? (
                          <span className="notification-recipient-param-picker-badge">Расчётный</span>
                        ) : null}
                      </div>
                      {item.detailLine ? (
                        <div className="notification-recipient-param-picker-detail">
                          {item.detailLine.length > DETAIL_MAX
                            ? `${item.detailLine.slice(0, DETAIL_MAX - 1)}…`
                            : item.detailLine}
                        </div>
                      ) : null}
                    </button>
                  ))
                )}
              </div>
            </div>,
            document.body
          )
        : null}
    </div>
  );
}
