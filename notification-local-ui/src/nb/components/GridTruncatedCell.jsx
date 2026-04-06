import { Typography } from "@nlmk/ds-2.0";
import { useCallback, useState } from "react";
import { createPortal } from "react-dom";

const isOverflowing = (el) =>
  el instanceof HTMLElement && Math.ceil(el.scrollWidth) > Math.floor(el.clientWidth);

/**
 * Ячейка списка с ellipsis: кастомный тултип (portal .custom-cell-tooltip) только если текст обрезан.
 * @param {string} [tooltipText] — если задан, подсказка при обрезании; иначе используется текст ячейки.
 */
export default function GridTruncatedCell({ displayText, tooltipText: tooltipOverride, className }) {
  const display =
    displayText == null || String(displayText).trim() === "" ? "—" : String(displayText);
  const tooltipText =
    tooltipOverride != null && String(tooltipOverride).trim() !== ""
      ? String(tooltipOverride)
      : display === "—"
        ? ""
        : display;

  const [tip, setTip] = useState({ visible: false, x: 0, y: 0, text: "" });

  const onEnter = useCallback(
    (event) => {
      const el = event.currentTarget;
      if (!(el instanceof HTMLElement) || !tooltipText) {
        setTip((p) => ({ ...p, visible: false, text: "" }));
        return;
      }
      if (!isOverflowing(el)) {
        setTip((p) => ({ ...p, visible: false, text: "" }));
        return;
      }
      setTip({
        visible: true,
        x: event.clientX + 12,
        y: event.clientY + 12,
        text: tooltipText
      });
    },
    [tooltipText]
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
      <Typography
        variant="Body1-Medium"
        color="inherit"
        className={["notification-constructor-grid-cell-text", className].filter(Boolean).join(" ")}
        onMouseEnter={onEnter}
        onMouseMove={onMove}
        onMouseLeave={onLeave}
      >
        {display}
      </Typography>
      {tip.visible &&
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
