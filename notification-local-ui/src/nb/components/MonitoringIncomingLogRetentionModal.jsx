import { Button, Drawer, Input, Typography } from "@nlmk/ds-2.0";
import { useCallback, useEffect, useState } from "react";
import { ncGet, ncSend } from "../notificationConstructorApi";
import { IconCheck, IconClose } from "./AppIcons";

function parsePolicyFromItem(item) {
  const pol = item?.incomingLogPolicy ?? item?.incoming_log_policy ?? {};
  if (!pol || typeof pol !== "object") {
    return {
      archiveEnabled: false,
      archiveAfterDays: 365,
      deleteEnabled: false,
      deleteAfterDays: 90
    };
  }
  return {
    archiveEnabled: pol.archiveEnabled === true || String(pol.archive_enabled).toLowerCase() === "true",
    archiveAfterDays: Math.max(1, Number(pol.archiveAfterDays ?? pol.archive_after_days) || 365),
    deleteEnabled: pol.deleteEnabled === true || String(pol.delete_enabled).toLowerCase() === "true",
    deleteAfterDays: Math.max(1, Number(pol.deleteAfterDays ?? pol.delete_after_days) || 90)
  };
}

export default function MonitoringIncomingLogRetentionModal({
  apiBaseUrl,
  isOpen,
  onClose,
  isDarkThemeEnabled = false,
  showSystemErrorToast = () => {},
  showSystemSuccessToast = () => {}
}) {
  const base = String(apiBaseUrl ?? "").replace(/\/$/, "");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [userAuditEnabled, setUserAuditEnabled] = useState(false);
  const [draft, setDraft] = useState(parsePolicyFromItem({}));

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await ncGet(base, "/app-settings");
      const item = data.item || {};
      const on =
        item.userAuditEnabled === true ||
        item.user_audit_enabled === true ||
        String(item.userAuditEnabled ?? item.user_audit_enabled ?? "")
          .trim()
          .toLowerCase() === "true";
      setUserAuditEnabled(on);
      setDraft(parsePolicyFromItem(item));
    } catch (e) {
      showSystemErrorToast(String(e.message || e));
    } finally {
      setLoading(false);
    }
  }, [base, showSystemErrorToast]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    void load();
  }, [isOpen, load]);

  const save = useCallback(async () => {
    setSaving(true);
    try {
      await ncSend(base, "/app-settings", "PUT", {
        userAuditEnabled,
        incomingLogPolicy: {
          archiveEnabled: draft.archiveEnabled,
          archiveAfterDays: Math.min(99999, Math.max(1, Math.floor(Number(draft.archiveAfterDays) || 1))),
          deleteEnabled: draft.deleteEnabled,
          deleteAfterDays: Math.min(99999, Math.max(1, Math.floor(Number(draft.deleteAfterDays) || 1)))
        }
      });
      showSystemSuccessToast("Политика хранения сохранена");
      onClose();
    } catch (e) {
      showSystemErrorToast(String(e.message || e));
    } finally {
      setSaving(false);
    }
  }, [base, draft, userAuditEnabled, onClose, showSystemErrorToast, showSystemSuccessToast]);

  const themeClass = isDarkThemeEnabled ? " column-settings-panel--dark" : "";

  return (
    <Drawer isOpen={isOpen} onClose={onClose} position="right" width="460px" overlay isViewCloseButton>
      <div
        className={`column-settings-panel column-settings-panel--drawer${themeClass}`}
        style={{ color: "var(--steel-90)" }}
      >
        <div className="column-settings-header">
          <h3>Политика хранения журнала приёма</h3>
        </div>
        <div className="column-settings-list" style={{ display: "flex", flexDirection: "column", gap: 16, padding: "8px 0" }}>
          {loading ? (
            <Typography variant="Body2-Medium" color="inherit">
              Загрузка…
            </Typography>
          ) : (
            <>
              <Typography variant="Body2-Medium" color="var(--steel-70)">
                Параметры сохраняются в настройках приложения (таблица настроек). Фактическое архивирование и удаление записей
                выполняет внешний регламент по этим значениям.
              </Typography>
              <Input
                label="Архивировать записи старше, дней"
                type="number"
                min={1}
                max={99999}
                value={String(draft.archiveAfterDays)}
                disabled={!draft.archiveEnabled}
                onChange={(e) => {
                  const n = Number.parseInt(String(e.target.value ?? ""), 10);
                  setDraft((p) => ({
                    ...p,
                    archiveAfterDays: Number.isFinite(n) && n >= 1 ? n : p.archiveAfterDays
                  }));
                }}
                size="m"
              />
              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={draft.archiveEnabled}
                  onChange={(e) => setDraft((p) => ({ ...p, archiveEnabled: e.target.checked }))}
                />
                <Typography variant="Body2-Medium" color="inherit">
                  Включить правило архивации по давности
                </Typography>
              </label>
              <Input
                label="Удалять записи старше, дней"
                type="number"
                min={1}
                max={99999}
                value={String(draft.deleteAfterDays)}
                disabled={!draft.deleteEnabled}
                onChange={(e) => {
                  const n = Number.parseInt(String(e.target.value ?? ""), 10);
                  setDraft((p) => ({
                    ...p,
                    deleteAfterDays: Number.isFinite(n) && n >= 1 ? n : p.deleteAfterDays
                  }));
                }}
                size="m"
              />
              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={draft.deleteEnabled}
                  onChange={(e) => setDraft((p) => ({ ...p, deleteEnabled: e.target.checked }))}
                />
                <Typography variant="Body2-Medium" color="inherit">
                  Включить правило удаления по давности
                </Typography>
              </label>
            </>
          )}
        </div>
        <div className="column-settings-footer">
          <button type="button" className="settings-footer-button primary" disabled={loading || saving} onClick={() => void save()}>
            <IconCheck aria-hidden />
            <span>Сохранить</span>
          </button>
          <button type="button" className="settings-footer-button" disabled={saving} onClick={onClose}>
            <IconClose aria-hidden />
            <span>Закрыть</span>
          </button>
        </div>
      </div>
    </Drawer>
  );
}
