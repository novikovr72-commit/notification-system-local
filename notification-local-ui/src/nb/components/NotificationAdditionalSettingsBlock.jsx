import { Button, Checkbox, Typography } from "@nlmk/ds-2.0";
import { useCallback, useEffect, useState } from "react";
import { useDatabaseUi } from "../contexts/DatabaseUiContext.jsx";
import { useNbSidebarSectionsMenu } from "../contexts/NbSidebarSectionsMenuContext.jsx";
import { ncGet, ncSend } from "../notificationConstructorApi";
import { IconCheck, IconClose } from "./AppIcons";
import NbSimpleSelect from "./NbSimpleSelect.jsx";

const AUDIT_OPTIONS = [
  { value: "off", label: "Выключен" },
  { value: "on", label: "Включен" }
];

function parseSidebarSectionsAsMenuFromItem(item) {
  if (!item || typeof item !== "object") {
    return false;
  }
  if (item.sidebarSectionsAsMenu === true || item.sidebar_sections_as_menu === true) {
    return true;
  }
  const raw = item.sidebarSectionsAsMenu ?? item.sidebar_sections_as_menu;
  return (
    String(raw ?? "")
      .trim()
      .toLowerCase() === "true"
  );
}

export function NotificationAdditionalSettingsBlock({
  apiBaseUrl,
  showSystemErrorToast = () => {},
  showSystemSuccessToast = () => {}
}) {
  const base = String(apiBaseUrl ?? "").replace(/\/$/, "");
  const { refreshDatabaseHostUi } = useDatabaseUi();
  const { sectionsAsMenu, setSectionsAsMenu } = useNbSidebarSectionsMenu();

  const [savedAudit, setSavedAudit] = useState("off");
  const [draftAudit, setDraftAudit] = useState("off");
  const [savedSectionsAsMenu, setSavedSectionsAsMenu] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await ncGet(base, `/app-settings`);
      const item = data.item || {};
      const on =
        item.userAuditEnabled === true ||
        item.user_audit_enabled === true ||
        String(item.userAuditEnabled ?? item.user_audit_enabled ?? "")
          .trim()
          .toLowerCase() === "true";
      const v = on ? "on" : "off";
      setSavedAudit(v);
      setDraftAudit(v);
      const sm = parseSidebarSectionsAsMenuFromItem(item);
      setSavedSectionsAsMenu(sm);
      setSectionsAsMenu(sm);
    } catch (e) {
      showSystemErrorToast(String(e.message || e));
    } finally {
      setLoading(false);
    }
  }, [base, setSectionsAsMenu, showSystemErrorToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const cancelEdit = useCallback(() => {
    setDraftAudit(savedAudit);
    setSectionsAsMenu(savedSectionsAsMenu);
  }, [savedAudit, savedSectionsAsMenu, setSectionsAsMenu]);

  const save = useCallback(async () => {
    setSaving(true);
    try {
      await ncSend(base, `/app-settings`, "PUT", {
        userAuditEnabled: draftAudit === "on",
        sidebarSectionsAsMenu: sectionsAsMenu
      });
      showSystemSuccessToast("Дополнительные настройки сохранены");
      setSavedAudit(draftAudit);
      setSavedSectionsAsMenu(sectionsAsMenu);
      await load();
      void refreshDatabaseHostUi();
    } catch (e) {
      showSystemErrorToast(String(e.message || e));
    } finally {
      setSaving(false);
    }
  }, [
    base,
    draftAudit,
    load,
    refreshDatabaseHostUi,
    sectionsAsMenu,
    showSystemErrorToast,
    showSystemSuccessToast
  ]);

  return (
    <>
      <div className="connection-settings-module-body">
        <div className="notification-additional-settings-embed">
          <div
            className="notification-event-source-fixed-fields employee-card-params kafka-producer-settings-params"
            style={{ marginTop: 0 }}
          >
            <div className="employee-card-params-row">
              <div
                className="employee-card-param employee-card-param-span-two"
                style={{ flex: 1, minWidth: "min(100%, 360px)" }}
              >
                <Checkbox
                  label="Отображать разделы в виде меню"
                  checked={sectionsAsMenu}
                  onChange={(e) => setSectionsAsMenu(e.target.checked)}
                  disabled={saving}
                  color="brand"
                />
              </div>
            </div>
          </div>
          {loading ? (
            <Typography variant="Body2" style={{ marginTop: 12 }}>
              Загрузка дополнительных настроек…
            </Typography>
          ) : (
            <div
              className="notification-event-source-fixed-fields employee-card-params kafka-producer-settings-params"
              style={{ marginTop: 12 }}
            >
              <div className="employee-card-params-row">
                <div
                  className="employee-card-param employee-card-param-span-two"
                  style={{ flex: 1, minWidth: "min(100%, 320px)" }}
                >
                  <NbSimpleSelect
                    label="Аудит действий пользователя"
                    className="nb-simple-select--form-field"
                    size="m"
                    value={draftAudit}
                    onChange={(v) => setDraftAudit(v === "on" ? "on" : "off")}
                    options={AUDIT_OPTIONS}
                    disabled={saving}
                    aria-label="Аудит действий пользователя"
                  />
                </div>
              </div>
              <Typography variant="Body2" color="inherit" style={{ marginTop: 4, opacity: 0.85 }}>
                При включении навигация и действия в интерфейсе записываются в log-файлы на сервере (отдельный файл
                на каждые сутки).
              </Typography>
            </div>
          )}
        </div>
      </div>
      {!loading ? (
        <div
          className="kafka-producer-actions connection-settings-module-actions"
          style={{ display: "flex", flexWrap: "wrap", gap: 8 }}
        >
          <Button
            type="button"
            variant="secondary"
            color="brand"
            size="m"
            onClick={() => void save()}
            disabled={saving}
            startIcon={<IconCheck aria-hidden />}
          >
            {saving ? "Сохранение…" : "Сохранить"}
          </Button>
          <Button
            type="button"
            variant="secondary"
            color="error"
            size="m"
            onClick={cancelEdit}
            disabled={saving}
            startIcon={<IconClose aria-hidden />}
          >
            Отменить
          </Button>
        </div>
      ) : null}
    </>
  );
}
