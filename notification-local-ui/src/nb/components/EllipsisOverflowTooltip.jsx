import { forwardRef, useCallback, useRef, useState } from "react";
import { createPortal } from "react-dom";

export const isTextOverflowingEl = (el) =>
  el instanceof HTMLElement && Math.ceil(el.scrollWidth) > Math.floor(el.clientWidth);

/** Переполнение однострочного input или textarea по ширине; для textarea — ещё и по высоте (скролл). */
export const isFieldTextOverflowingEl = (el, multiline = false) => {
  if (!(el instanceof HTMLElement)) {
    return false;
  }
  if (multiline && el instanceof HTMLTextAreaElement) {
    return (
      Math.ceil(el.scrollWidth) > Math.floor(el.clientWidth) ||
      Math.ceil(el.scrollHeight) > Math.floor(el.clientHeight)
    );
  }
  return isTextOverflowingEl(el);
};

/**
 * Однострочный текст с ellipsis: портальный тултип (.custom-cell-tooltip) только при обрезке по ширине.
 */
export default function EllipsisOverflowTooltip({ text, className = "" }) {
  const ref = useRef(null);
  const display = text == null ? "" : String(text);
  const [tip, setTip] = useState({ visible: false, x: 0, y: 0, text: "" });

  const onEnter = useCallback(
    (event) => {
      const el = ref.current;
      if (!(el instanceof HTMLElement) || !display) {
        setTip((p) => ({ ...p, visible: false, text: "" }));
        return;
      }
      if (!isTextOverflowingEl(el)) {
        setTip((p) => ({ ...p, visible: false, text: "" }));
        return;
      }
      setTip({
        visible: true,
        x: event.clientX + 12,
        y: event.clientY + 12,
        text: display
      });
    },
    [display]
  );

  const onMove = useCallback((event) => {
    setTip((p) =>
      p.visible ? { ...p, x: event.clientX + 12, y: event.clientY + 12 } : p
    );
  }, []);

  const onLeave = useCallback(() => {
    setTip((p) => ({ ...p, visible: false, text: "" }));
  }, []);

  return (
    <>
      <span
        ref={ref}
        className={className}
        onMouseEnter={onEnter}
        onMouseMove={onMove}
        onMouseLeave={onLeave}
      >
        {display}
      </span>
      {tip.visible &&
        tip.text &&
        createPortal(
          <div
            className="custom-cell-tooltip"
            role="tooltip"
            style={{ left: `${tip.x}px`, top: `${tip.y}px` }}
          >
            {tip.text}
          </div>,
          document.body
        )}
    </>
  );
}

/**
 * DS SimpleSelect / NbSimpleSelect: тултип по видимому значению в триггере при обрезке (в т.ч. disabled).
 */
export const SimpleSelectOverflowTooltipWrap = forwardRef(function SimpleSelectOverflowTooltipWrap(
  { disabled = false, className = "", children },
  forwardedRef
) {
  const hostRef = useRef(null);

  const setRefs = useCallback(
    (el) => {
      hostRef.current = el;
      if (typeof forwardedRef === "function") {
        forwardedRef(el);
      } else if (forwardedRef && typeof forwardedRef === "object") {
        forwardedRef.current = el;
      }
    },
    [forwardedRef]
  );

  const [triggerTip, setTriggerTip] = useState({ visible: false, x: 0, y: 0, text: "" });

  const syncTriggerOverflowTooltip = useCallback((event) => {
    const root = hostRef.current;
    if (!root) {
      return;
    }
    const input = root.querySelector("input[data-ui-textfield]");
    if (!(input instanceof HTMLInputElement)) {
      setTriggerTip((p) => ({ ...p, visible: false, text: "" }));
      return;
    }
    const live = input.value ?? "";
    if (!live.trim()) {
      setTriggerTip((p) => ({ ...p, visible: false, text: "" }));
      return;
    }
    if (!isTextOverflowingEl(input)) {
      setTriggerTip((p) => ({ ...p, visible: false, text: "" }));
      return;
    }
    setTriggerTip({
      visible: true,
      x: event.clientX + 12,
      y: event.clientY + 12,
      text: live
    });
  }, []);

  const onTriggerMove = useCallback((event) => {
    setTriggerTip((p) =>
      p.visible ? { ...p, x: event.clientX + 12, y: event.clientY + 12 } : p
    );
  }, []);

  const onTriggerLeave = useCallback(() => {
    setTriggerTip((p) => ({ ...p, visible: false, text: "" }));
  }, []);

  const triggerHoverHandlers = disabled
    ? {}
    : {
        onMouseEnter: syncTriggerOverflowTooltip,
        onMouseMove: onTriggerMove,
        onMouseLeave: onTriggerLeave
      };

  const triggerCaptureHandlers = disabled
    ? {
        onMouseEnter: syncTriggerOverflowTooltip,
        onMouseMove: onTriggerMove,
        onMouseLeave: onTriggerLeave
      }
    : {};

  const rootClass = ["nb-ds-select-overflow-wrap", className].filter(Boolean).join(" ");

  return (
    <div ref={setRefs} className={rootClass} {...triggerHoverHandlers}>
      {children}
      {disabled ? (
        <div
          className="notification-aqg-incoming-select-hover-capture"
          aria-hidden
          {...triggerCaptureHandlers}
        />
      ) : null}
      {triggerTip.visible &&
        triggerTip.text &&
        createPortal(
          <div
            className="custom-cell-tooltip"
            role="tooltip"
            style={{ left: `${triggerTip.x}px`, top: `${triggerTip.y}px` }}
          >
            {triggerTip.text}
          </div>,
          document.body
        )}
    </div>
  );
});

/**
 * Обёртка над полем DS Input: тултип с полным значением, если текст в input/textarea обрезан.
 * @param {boolean} [useHoverCapture] — прозрачный слой поверх поля (readOnly/disabled): hover доходит до обёртки.
 * @param {boolean} [multiline] — для textarea: учитывать переполнение по высоте и ширине.
 */
export function InputFieldOverflowTooltipWrap({
  children,
  enabled = true,
  useHoverCapture = false,
  multiline = false
}) {
  const wrapRef = useRef(null);
  const [tip, setTip] = useState({ visible: false, x: 0, y: 0, text: "" });

  const bind = useCallback(
    (event) => {
      if (!enabled) {
        setTip((p) => ({ ...p, visible: false, text: "" }));
        return;
      }
      const wrap = wrapRef.current;
      if (!wrap) {
        return;
      }
      const input = wrap.querySelector("input[data-ui-textfield], textarea[data-ui-textfield]");
      if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) {
        setTip((p) => ({ ...p, visible: false, text: "" }));
        return;
      }
      const liveText = input.value ?? "";
      if (!liveText) {
        setTip((p) => ({ ...p, visible: false, text: "" }));
        return;
      }
      if (!isFieldTextOverflowingEl(input, multiline)) {
        setTip((p) => ({ ...p, visible: false, text: "" }));
        return;
      }
      setTip({
        visible: true,
        x: event.clientX + 12,
        y: event.clientY + 12,
        text: liveText
      });
    },
    [enabled, multiline]
  );

  const onMove = useCallback((event) => {
    setTip((p) =>
      p.visible ? { ...p, x: event.clientX + 12, y: event.clientY + 12 } : p
    );
  }, []);

  const onLeave = useCallback(() => {
    setTip((p) => ({ ...p, visible: false, text: "" }));
  }, []);

  const hoverHandlers = useHoverCapture
    ? {}
    : { onMouseEnter: bind, onMouseMove: onMove, onMouseLeave: onLeave };

  const captureHandlers = useHoverCapture
    ? { onMouseEnter: bind, onMouseMove: onMove, onMouseLeave: onLeave }
    : {};

  return (
    <>
      <div
        ref={wrapRef}
        className="notification-aqg-input-overflow-wrap"
        {...hoverHandlers}
      >
        {children}
        {useHoverCapture ? (
          <div
            className="notification-aqg-field-overflow-hover-capture"
            aria-hidden
            {...captureHandlers}
          />
        ) : null}
      </div>
      {tip.visible &&
        tip.text &&
        createPortal(
          <div
            className="custom-cell-tooltip"
            role="tooltip"
            style={{ left: `${tip.x}px`, top: `${tip.y}px` }}
          >
            {tip.text}
          </div>,
          document.body
        )}
    </>
  );
}
