import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

const DatabaseUiContext = createContext({
  databaseHostIsLocal: true,
  useRemoteListLoaderUi: false,
  refreshDatabaseHostUi: () => {},
  bootstrapLoaded: false,
  constructorEnabled: false,
  databaseConnected: false,
  notificationSchemaReady: false,
  /** Страница «Типы событий» только при «Справочник типов событий» = внутренний. */
  eventTypesCatalogInternal: true,
  /** Запись действий в log-файлы (sp_settings.user_audit_enabled). */
  userAuditEnabled: false,
  /** Режим «Разделы» в сайдбаре (sp_settings.sidebar_sections_as_menu). */
  sidebarSectionsAsMenu: false
});

async function fetchDatabaseHostIsLocal(base) {
  const res = await fetch(`${base}/health`);
  const data = await res.json().catch(() => ({}));
  return typeof data.databaseHostIsLocal === "boolean" ? data.databaseHostIsLocal : null;
}

async function fetchBootstrap(base) {
  const res = await fetch(`${base}/notification-builder/bootstrap`);
  const data = await res.json().catch(() => ({}));
  if (data && typeof data.constructorEnabled === "boolean") {
    const internalRaw = data.eventTypesCatalogInternal;
    return {
      databaseConnected: data.databaseConnected === true,
      notificationSchemaReady: data.notificationSchemaReady === true,
      constructorEnabled: data.constructorEnabled === true,
      eventTypesCatalogInternal:
        typeof internalRaw === "boolean" ? internalRaw : true,
      userAuditEnabled: data.userAuditEnabled === true,
      sidebarSectionsAsMenu: data.sidebarSectionsAsMenu === true
    };
  }
  return null;
}

export function DatabaseUiProvider({ adminApiBaseUrl, children }) {
  const [databaseHostIsLocal, setDatabaseHostIsLocal] = useState(true);
  const [bootstrapLoaded, setBootstrapLoaded] = useState(false);
  const [constructorEnabled, setConstructorEnabled] = useState(false);
  const [databaseConnected, setDatabaseConnected] = useState(false);
  const [notificationSchemaReady, setNotificationSchemaReady] = useState(false);
  const [eventTypesCatalogInternal, setEventTypesCatalogInternal] = useState(true);
  const [userAuditEnabled, setUserAuditEnabled] = useState(false);
  const [sidebarSectionsAsMenu, setSidebarSectionsAsMenu] = useState(false);

  const refreshDatabaseHostUi = useCallback(async () => {
    const base = String(adminApiBaseUrl ?? "").replace(/\/$/, "");
    if (!base) {
      return;
    }
    try {
      const next = await fetchDatabaseHostIsLocal(base);
      if (next !== null) {
        setDatabaseHostIsLocal(next);
      }
    } catch {
      setDatabaseHostIsLocal(true);
    }
    try {
      const boot = await fetchBootstrap(base);
      if (boot != null) {
        setDatabaseConnected(boot.databaseConnected);
        setNotificationSchemaReady(boot.notificationSchemaReady);
        setConstructorEnabled(boot.constructorEnabled);
        setEventTypesCatalogInternal(boot.eventTypesCatalogInternal !== false);
        setUserAuditEnabled(boot.userAuditEnabled === true);
        setSidebarSectionsAsMenu(boot.sidebarSectionsAsMenu === true);
      }
    } catch {
      setConstructorEnabled(false);
      setDatabaseConnected(false);
      setNotificationSchemaReady(false);
      setEventTypesCatalogInternal(true);
      setUserAuditEnabled(false);
      setSidebarSectionsAsMenu(false);
    } finally {
      setBootstrapLoaded(true);
    }
  }, [adminApiBaseUrl]);

  useEffect(() => {
    const base = String(adminApiBaseUrl ?? "").replace(/\/$/, "");
    if (!base) {
      return undefined;
    }
    let cancelled = false;
    (async () => {
      try {
        const next = await fetchDatabaseHostIsLocal(base);
        if (!cancelled && next !== null) {
          setDatabaseHostIsLocal(next);
        }
      } catch {
        if (!cancelled) {
          setDatabaseHostIsLocal(true);
        }
      }
      try {
        const boot = await fetchBootstrap(base);
        if (!cancelled && boot != null) {
          setDatabaseConnected(boot.databaseConnected);
          setNotificationSchemaReady(boot.notificationSchemaReady);
          setConstructorEnabled(boot.constructorEnabled);
          setEventTypesCatalogInternal(boot.eventTypesCatalogInternal !== false);
          setUserAuditEnabled(boot.userAuditEnabled === true);
          setSidebarSectionsAsMenu(boot.sidebarSectionsAsMenu === true);
        }
      } catch {
        if (!cancelled) {
          setConstructorEnabled(false);
          setDatabaseConnected(false);
          setNotificationSchemaReady(false);
          setEventTypesCatalogInternal(true);
          setUserAuditEnabled(false);
          setSidebarSectionsAsMenu(false);
        }
      } finally {
        if (!cancelled) {
          setBootstrapLoaded(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [adminApiBaseUrl]);

  const value = useMemo(
    () => ({
      databaseHostIsLocal,
      useRemoteListLoaderUi: databaseHostIsLocal === false,
      refreshDatabaseHostUi,
      bootstrapLoaded,
      constructorEnabled,
      databaseConnected,
      notificationSchemaReady,
      eventTypesCatalogInternal,
      userAuditEnabled,
      sidebarSectionsAsMenu
    }),
    [
      databaseHostIsLocal,
      refreshDatabaseHostUi,
      bootstrapLoaded,
      constructorEnabled,
      databaseConnected,
      notificationSchemaReady,
      eventTypesCatalogInternal,
      userAuditEnabled,
      sidebarSectionsAsMenu
    ]
  );

  return <DatabaseUiContext.Provider value={value}>{children}</DatabaseUiContext.Provider>;
}

export function useDatabaseUi() {
  return useContext(DatabaseUiContext);
}
