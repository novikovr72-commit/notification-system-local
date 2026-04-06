import { Button } from "@nlmk/ds-2.0";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  IconAlignColumns,
  IconClose,
  IconPlus,
  IconRefresh,
  IconSettings,
  IconTrash
} from "./nb/components/AppIcons";
import { ncGet } from "./nb/notificationConstructorApi.js";

/** Кнопки над списком конструктора (через ref страницы). */
export default function NotificationConstructorToolbar({ gridRef, variant, apiBaseUrl }) {
  const modeClass =
    variant === "ra" || variant === "dep" ? "mode-notification-ra" : "mode-notification-aqg";

  const [depParameterSource, setDepParameterSource] = useState(null);
  const [syncBusy, setSyncBusy] = useState(false);
  const [clearDepBusy, setClearDepBusy] = useState(false);

  useEffect(() => {
    if (variant !== "dep" || !apiBaseUrl) {
      setDepParameterSource(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const data = await ncGet(apiBaseUrl, "/direct-event-parameters/source-settings");
        const ps = String(data?.item?.parameterSource ?? "MANUAL").trim() || "MANUAL";
        if (!cancelled) setDepParameterSource(ps);
      } catch {
        if (!cancelled) setDepParameterSource("MANUAL");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [variant, apiBaseUrl]);

  const handleSyncFromSource = useCallback(async () => {
    if (!gridRef.current?.syncFromSource) return;
    setSyncBusy(true);
    try {
      await gridRef.current.syncFromSource();
    } finally {
      setSyncBusy(false);
    }
  }, [gridRef]);

  const handleClearDepTable = useCallback(async () => {
    if (!gridRef.current?.clearDirectEventParametersTable) return;
    setClearDepBusy(true);
    try {
      await gridRef.current.clearDirectEventParametersTable();
    } finally {
      setClearDepBusy(false);
    }
  }, [gridRef]);

  const showSync = variant === "dep" && depParameterSource && depParameterSource !== "MANUAL";

  const actions = (
    <div className="notification-aqg-toolbar-actions" style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
      {showSync ? (
        <Button
          type="button"
          variant="secondary"
          color="ghost"
          size="m"
          disabled={syncBusy}
          startIcon={<IconRefresh aria-hidden />}
          onClick={() => void handleSyncFromSource()}
        >
          Обновить
        </Button>
      ) : null}
      {variant === "dep" ? (
        <Button
          type="button"
          variant="secondary"
          color="ghost"
          size="m"
          disabled={clearDepBusy}
          startIcon={<IconTrash aria-hidden />}
          onClick={() => void handleClearDepTable()}
        >
          Очистить
        </Button>
      ) : null}
      <Button
        type="button"
        variant="secondary"
        color="ghost"
        size="m"
        startIcon={<IconPlus aria-hidden />}
        onClick={() => gridRef.current?.openNewCard?.()}
      >
        Добавить
      </Button>
      <Button
        type="button"
        variant="secondary"
        color="ghost"
        size="m"
        startIcon={<IconClose aria-hidden />}
        onClick={() => gridRef.current?.clearFilters?.()}
      >
        Удалить фильтр
      </Button>
      <Button
        type="button"
        variant="secondary"
        color="ghost"
        size="m"
        startIcon={<IconAlignColumns aria-hidden />}
        onClick={() => gridRef.current?.alignColumns?.()}
      >
        Выровнять
      </Button>
      <Button
        type="button"
        variant="secondary"
        color="ghost"
        size="m"
        startIcon={<IconSettings aria-hidden />}
        onClick={() => gridRef.current?.openColumnSettings?.()}
      >
        Настройка
      </Button>
    </div>
  );

  return (
    <div className={`page-header-actions-row report-list-header-actions ${modeClass}`}>
      {actions}
    </div>
  );
}

/**
 * Обёртка маршрута конструктора: общий chrome + ref на грид (кнопки панели вызывают методы страницы).
 */
export function ConstructorPageRoute({ Page, variant, apiBaseUrl, isDarkThemeEnabled, showSystemErrorToast, showSystemSuccessToast }) {
  const gridRef = useRef(null);
  return (
    <div
      className="app-layout app-layout--standalone-report-builder"
      style={{ flex: 1, minHeight: 0 }}
    >
      <div className={`content-area${isDarkThemeEnabled ? " dark" : ""}`} style={{ flex: 1, minHeight: 0 }}>
        <div className="main-panel report-settings-main-panel" style={{ flex: 1, minHeight: 0, minWidth: 0 }}>
          <NotificationConstructorToolbar gridRef={gridRef} variant={variant} apiBaseUrl={apiBaseUrl} />
          <Page
            ref={gridRef}
            apiBaseUrl={apiBaseUrl}
            isDarkThemeEnabled={isDarkThemeEnabled}
            showSystemErrorToast={showSystemErrorToast}
            showSystemSuccessToast={showSystemSuccessToast}
          />
        </div>
      </div>
    </div>
  );
}
