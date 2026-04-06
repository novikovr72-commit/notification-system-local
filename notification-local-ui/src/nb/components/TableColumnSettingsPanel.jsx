import { useEffect, useMemo, useState } from "react";
import {
  Drawer,
  IconDragIndicatorDotsFilled24,
  IconEyeFilled24,
  IconEyeOffFilled24,
  IconPushPinFilled24,
  IconPushPinOutlined24,
  IconRightColumnArrowFilled24,
  IconRightColumnArrowOutlined24,
  Input
} from "@nlmk/ds-2.0";
import { IconCheck, IconClose, IconRefresh } from "./AppIcons";

export default function TableColumnSettingsPanel({
  isOpen,
  title = "Настройка столбцов",
  isDarkTheme = false,
  columns,
  settings,
  onApply,
  onClose,
  onReset,
  /** Блок под списком столбцов, над кнопками «Применить» / «Отменить» (например, журнал приёма — цвета статусов). */
  betweenListAndFooter = null
}) {
  const [draft, setDraft] = useState(settings);
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    setDraft(settings.map((item) => ({ ...item })));
    setSearch("");
  }, [isOpen, settings]);

  const filteredDraft = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) {
      return draft;
    }

    return draft.filter((item) => {
      const column = columns.find((entry) => entry.key === item.key);
      const text = `${column?.title ?? item.key} ${item.key}`.toLowerCase();
      return text.includes(needle);
    });
  }, [columns, draft, search]);

  const moveDraftColumn = (fromKey, toKey) => {
    if (!fromKey || !toKey || fromKey === toKey) {
      return;
    }

    setDraft((prev) => {
      const next = [...prev];
      const fromIndex = next.findIndex((item) => item.key === fromKey);
      const toIndex = next.findIndex((item) => item.key === toKey);
      if (fromIndex === -1 || toIndex === -1) {
        return prev;
      }

      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  };

  const toggleDraftVisibility = (key) => {
    setDraft((prev) => {
      const target = prev.find((item) => item.key === key);
      if (!target) {
        return prev;
      }

      if (target.visible) {
        const visibleCount = prev.filter((item) => item.visible).length;
        if (visibleCount <= 1) {
          return prev;
        }
      }

      return prev.map((item) =>
        item.key === key
          ? {
              ...item,
              visible: !item.visible
            }
          : item
      );
    });
  };

  const toggleDraftPin = (key, side) => {
    setDraft((prev) =>
      prev.map((item) =>
        item.key === key
          ? {
              ...item,
              pin: item.pin === side ? "none" : side
            }
          : item
      )
    );
  };

  const panelText = isDarkTheme ? "#f2f3f4" : undefined;

  /* Цвета полей/разделителей внутри оболочки DS Drawer (steel-10 + padding из .drawer / скролл из .drawerContent) */
  const themeCssVars = isDarkTheme
    ? {
        "--main-bg": "#3c4854",
        "--main-text": "#f2f3f4",
        "--modal-bg": "transparent",
        "--modal-text": "#f2f3f4",
        "--modal-border": "#788696ff",
        "--link-color": "#93ccffff"
      }
    : {
        "--main-bg": "var(--default-white, #ffffff)",
        "--main-text": "var(--steel-90)",
        "--modal-bg": "transparent",
        "--modal-text": "var(--steel-90)",
        "--modal-border": "var(--unique-divider, #c1c6c8)",
        "--link-color": "#2a8cff"
      };

  return (
    <Drawer isOpen={isOpen} onClose={onClose} position="right" width="460px" overlay isViewCloseButton>
      <div
        className={`column-settings-panel column-settings-panel--drawer${
          isDarkTheme ? " column-settings-panel--dark" : ""
        }`}
        style={{
          ...(panelText ? { color: panelText } : { color: "var(--steel-90)" }),
          ...themeCssVars
        }}
      >
        <div className="column-settings-header">
          <h3>{title}</h3>
        </div>
        <div className="column-settings-list">
          <div className="column-settings-search">
            <Input
              placeholder="Поиск"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              size="m"
              autoComplete="off"
              aria-label="Поиск столбцов"
              style={{ width: "100%", boxSizing: "border-box" }}
            />
          </div>
          {filteredDraft.map((item) => {
            const column = columns.find((entry) => entry.key === item.key);
            return (
              <div
                key={`settings-${item.key}`}
                className="column-settings-item"
                draggable
                onDragStart={(event) => {
                  event.dataTransfer.setData("text/plain", item.key);
                }}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  moveDraftColumn(event.dataTransfer.getData("text/plain"), item.key);
                }}
              >
                <span className="drag-handle" aria-hidden="true">
                  <IconDragIndicatorDotsFilled24 htmlColor="var(--steel-70)" />
                </span>
                <span className="column-settings-title">{column?.title ?? item.key}</span>
                <button
                  type="button"
                  className="settings-icon-button"
                  onClick={() => toggleDraftVisibility(item.key)}
                  data-tooltip="Видимость"
                  aria-label={item.visible ? "Скрыть колонку" : "Показать колонку"}
                >
                  {item.visible ? (
                    <IconEyeFilled24 htmlColor="var(--brand-sapphire-60)" />
                  ) : (
                    <IconEyeOffFilled24 htmlColor="var(--steel-70)" />
                  )}
                </button>
                <button
                  type="button"
                  className="settings-icon-button"
                  onClick={() => toggleDraftPin(item.key, "left")}
                  data-tooltip="Закрепить слева"
                  aria-label={item.pin === "left" ? "Открепить слева" : "Закрепить слева"}
                >
                  {item.pin === "left" ? (
                    <IconPushPinFilled24 htmlColor="var(--brand-sapphire-60)" />
                  ) : (
                    <IconPushPinOutlined24 htmlColor="var(--steel-70)" />
                  )}
                </button>
                <button
                  type="button"
                  className="settings-icon-button"
                  onClick={() => toggleDraftPin(item.key, "right")}
                  data-tooltip="Закрепить справа"
                  aria-label={item.pin === "right" ? "Открепить справа" : "Закрепить справа"}
                >
                  {item.pin === "right" ? (
                    <IconRightColumnArrowFilled24 htmlColor="var(--brand-sapphire-60)" />
                  ) : (
                    <IconRightColumnArrowOutlined24 htmlColor="var(--steel-70)" />
                  )}
                </button>
              </div>
            );
          })}
        </div>
        {betweenListAndFooter}
        <div className="column-settings-footer">
          <button type="button" className="settings-footer-button primary" onClick={() => onApply(draft)}>
            <IconCheck aria-hidden />
            <span>Применить</span>
          </button>
          <button type="button" className="settings-footer-button" onClick={onClose}>
            <IconClose aria-hidden />
            <span>Отменить</span>
          </button>
          <button type="button" className="settings-footer-button" onClick={onReset}>
            <IconRefresh aria-hidden />
            <span>Сброс</span>
          </button>
        </div>
      </div>
    </Drawer>
  );
}
