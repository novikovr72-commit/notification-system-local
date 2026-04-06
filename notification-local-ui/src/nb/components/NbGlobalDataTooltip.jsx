import { createPortal } from "react-dom";
import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Глобальные подсказки по [data-tooltip] (как в legacy App): портал .custom-button-tooltip на document.body.
 */
export default function NbGlobalDataTooltip() {
  const [tip, setTip] = useState({ visible: false, text: "", x: 0, y: 0 });
  const elRef = useRef(null);
  const visibleRef = useRef(false);
  const rafRef = useRef(0);
  const pendingRef = useRef({ x: 0, y: 0 });

  const schedulePos = useCallback((clientX, clientY) => {
    if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) {
      return;
    }
    pendingRef.current = { x: clientX + 12, y: clientY + 12 };
    if (rafRef.current) {
      return;
    }
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      const n = elRef.current;
      if (n instanceof HTMLElement) {
        const { x, y } = pendingRef.current;
        n.style.left = `${x}px`;
        n.style.top = `${y}px`;
      }
    });
  }, []);

  useEffect(() => {
    visibleRef.current = Boolean(tip.visible && String(tip.text ?? "").trim());
  }, [tip.visible, tip.text]);

  useEffect(() => {
    const closestTip = (target) => {
      if (!(target instanceof Element)) {
        return null;
      }
      const el = target.closest("[data-tooltip]");
      if (!(el instanceof Element)) {
        return null;
      }
      if (!String(el.getAttribute("data-tooltip") ?? "").trim()) {
        return null;
      }
      return el;
    };

    const onOver = (event) => {
      const tooltipTarget = closestTip(event.target);
      if (!tooltipTarget) {
        return;
      }
      const tooltipText = String(tooltipTarget.getAttribute("data-tooltip") ?? "").trim();
      if (!tooltipText) {
        return;
      }
      schedulePos(event.clientX, event.clientY);
      setTip({
        visible: true,
        text: tooltipText,
        x: event.clientX + 12,
        y: event.clientY + 12
      });
    };

    const onMove = (event) => {
      if (!visibleRef.current) {
        return;
      }
      schedulePos(event.clientX, event.clientY);
    };

    const onOut = (event) => {
      const cur = closestTip(event.target);
      if (!cur) {
        return;
      }
      const next = closestTip(event.relatedTarget);
      if (cur === next) {
        return;
      }
      setTip((p) => ({ ...p, visible: false, text: "" }));
    };

    const hide = () => setTip((p) => ({ ...p, visible: false, text: "" }));

    document.addEventListener("mouseover", onOver);
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseout", onOut);
    document.addEventListener("pointerdown", hide, true);
    document.addEventListener("scroll", hide, true);
    window.addEventListener("blur", hide);
    return () => {
      document.removeEventListener("mouseover", onOver);
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseout", onOut);
      document.removeEventListener("pointerdown", hide, true);
      document.removeEventListener("scroll", hide, true);
      window.removeEventListener("blur", hide);
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
    };
  }, [schedulePos]);

  if (!tip.visible || !String(tip.text ?? "").trim()) {
    return null;
  }

  return createPortal(
    <div ref={elRef} className="custom-button-tooltip" style={{ left: tip.x, top: tip.y }}>
      {tip.text}
    </div>,
    document.body
  );
}
