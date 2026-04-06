import { useCallback, useEffect, useMemo, useRef, useState } from "react";

const STORAGE_PREFIX = "nb-constructor-card-field-grid:v1:";

/** Ключи localStorage по сущностям конструктора (общие для просмотра и редактирования). */
export const NB_CARD_FIELD_GRID_STORAGE_KEYS = {
  attributeQueryGroups: `${STORAGE_PREFIX}attribute-query-groups`,
  directEventParameters: `${STORAGE_PREFIX}direct-event-parameters`,
  resolvedAttributes: `${STORAGE_PREFIX}resolved-attributes`,
  registrationRules: `${STORAGE_PREFIX}registration-rules`,
  templates: `${STORAGE_PREFIX}templates`,
  eventTypes: `${STORAGE_PREFIX}event-types`,
  notificationTerms: `${STORAGE_PREFIX}notification-terms`
};

const MIN_FR = 0.18;

function clamp(n, a, b) {
  return Math.min(b, Math.max(a, n));
}

function loadWidths(storageKey, columns) {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) {
      return null;
    }
    const j = JSON.parse(raw);
    if (!j || typeof j !== "object" || j.columns !== columns) {
      return null;
    }
    if (columns === 2 && typeof j.p1 === "number" && j.p1 > MIN_FR && j.p1 < 1 - MIN_FR) {
      return { p1: j.p1 };
    }
    if (
      columns === 3
      && typeof j.p1 === "number"
      && typeof j.p2 === "number"
      && j.p1 >= MIN_FR
      && j.p2 <= 1 - MIN_FR
      && j.p1 + MIN_FR <= j.p2
    ) {
      return { p1: j.p1, p2: j.p2 };
    }
  } catch {
    //
  }
  return null;
}

function saveWidths(storageKey, columns, state) {
  try {
    localStorage.setItem(storageKey, JSON.stringify({ columns, ...state }));
  } catch {
    //
  }
}

function defaultState(columns) {
  if (columns === 2) {
    return { p1: 0.5 };
  }
  return { p1: 1 / 3, p2: 2 / 3 };
}

function toGridTemplate(columns, state) {
  if (columns === 2) {
    const { p1 } = state;
    const a = clamp(p1, MIN_FR, 1 - MIN_FR);
    return `${a}fr ${1 - a}fr`;
  }
  const { p1, p2 } = state;
  let a = clamp(p1, MIN_FR, 1 - MIN_FR);
  let b = clamp(p2, a + MIN_FR, 1 - MIN_FR);
  a = clamp(a, MIN_FR, b - MIN_FR);
  b = clamp(b, a + MIN_FR, 1 - MIN_FR);
  return `${a}fr ${b - a}fr ${1 - b}fr`;
}

/**
 * Задаёт пропорции колонок сетки полей карточки (employee-card-params-row), без горизонтального скролла панели.
 * Настройки хранятся в localStorage по storageKey.
 */
export default function NbCardFieldGridWidthProvider({ storageKey, columns = 3, children }) {
  const trackRef = useRef(null);
  const dragRef = useRef(null);
  const [state, setState] = useState(() => {
    const loaded = loadWidths(storageKey, columns);
    return loaded ?? defaultState(columns);
  });

  useEffect(() => {
    const loaded = loadWidths(storageKey, columns);
    setState(loaded ?? defaultState(columns));
  }, [storageKey, columns]);

  const gridTemplate = useMemo(() => toGridTemplate(columns, state), [columns, state]);

  const setFromPointer = useCallback(
    (clientX) => {
      const track = trackRef.current;
      if (!track) {
        return;
      }
      const rect = track.getBoundingClientRect();
      const w = rect.width;
      if (w <= 0) {
        return;
      }
      const ratio = clamp((clientX - rect.left) / w, 0, 1);
      const kind = dragRef.current;
      if (columns === 2 && kind === 0) {
        setState((prev) => {
          const next = { p1: clamp(ratio, MIN_FR, 1 - MIN_FR) };
          return next;
        });
        return;
      }
      if (columns === 3) {
        if (kind === 0) {
          setState((prev) => {
            const p2 = prev.p2 ?? 2 / 3;
            const nextP1 = clamp(ratio, MIN_FR, p2 - MIN_FR);
            return { p1: nextP1, p2 };
          });
        } else if (kind === 1) {
          setState((prev) => {
            const p1 = prev.p1 ?? 1 / 3;
            const nextP2 = clamp(ratio, p1 + MIN_FR, 1 - MIN_FR);
            return { p1, p2: nextP2 };
          });
        }
      }
    },
    [columns]
  );

  useEffect(() => {
    const onMove = (e) => {
      if (dragRef.current === null) {
        return;
      }
      setFromPointer(e.clientX);
    };
    const onUp = () => {
      if (dragRef.current === null) {
        return;
      }
      dragRef.current = null;
      document.body.style.removeProperty("cursor");
      document.body.style.removeProperty("user-select");
      setState((prev) => {
        saveWidths(storageKey, columns, prev);
        return prev;
      });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [columns, setFromPointer, storageKey]);

  const onSplitterDown = useCallback((index) => (e) => {
    e.preventDefault();
    dragRef.current = index;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    setFromPointer(e.clientX);
  }, [setFromPointer]);

  const p1 = state.p1;
  const p2 = columns === 3 ? state.p2 : null;

  return (
    <div
      className={`nb-card-field-grid-root nb-card-field-grid-root--cols-${columns}`}
      style={{ ["--nb-card-grid-cols"]: gridTemplate }}
    >
      <div className="nb-card-field-grid-splitters" title="Перетащите разделители, чтобы изменить ширину колонок полей">
        <div ref={trackRef} className="nb-card-field-grid-splitters-track">
          <div className="nb-card-field-grid-splitters-rail" />
          {columns === 3 ? (
            <>
              <button
                type="button"
                className="nb-card-field-grid-splitter"
                aria-label="Разделитель колонок 1 и 2"
                style={{ left: `${p1 * 100}%` }}
                onPointerDown={onSplitterDown(0)}
              />
              <button
                type="button"
                className="nb-card-field-grid-splitter"
                aria-label="Разделитель колонок 2 и 3"
                style={{ left: `${p2 * 100}%` }}
                onPointerDown={onSplitterDown(1)}
              />
            </>
          ) : (
            <button
              type="button"
              className="nb-card-field-grid-splitter"
              aria-label="Разделитель колонок полей"
              style={{ left: `${p1 * 100}%` }}
              onPointerDown={onSplitterDown(0)}
            />
          )}
        </div>
      </div>
      <div className="nb-card-field-grid-children">{children}</div>
    </div>
  );
}
