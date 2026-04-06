import { useCallback, useState } from "react";
import { Box, Snackbar, Spinner, Typography } from "@nlmk/ds-2.0";
import { HashRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import ConnectionSettingsPage from "./nb/components/ConnectionSettingsPage.jsx";
import { UserAuditSessionLogger } from "./nb/components/UserAuditSessionLogger.jsx";
import KafkaEventProducerPage from "./nb/components/KafkaEventProducerPage.jsx";
import NotificationAttributeQueryGroupsPage from "./nb/components/NotificationAttributeQueryGroupsPage.jsx";
import NotificationEventTypesPage from "./nb/components/NotificationEventTypesPage.jsx";
import NotificationTermsPage from "./nb/components/NotificationTermsPage.jsx";
import NotificationDirectEventParametersPage from "./nb/components/NotificationDirectEventParametersPage.jsx";
import NotificationResolvedAttributesPage from "./nb/components/NotificationResolvedAttributesPage.jsx";
import NotificationTemplatesPage from "./nb/components/NotificationTemplatesPage.jsx";
import NotificationRegistrationRulesPage from "./nb/components/NotificationRegistrationRulesPage.jsx";
import { DatabaseUiProvider, useDatabaseUi } from "./nb/contexts/DatabaseUiContext.jsx";
import { ConstructorPageRoute } from "./NotificationConstructorToolbar.jsx";
import EventTypesCatalogGate from "./EventTypesCatalogGate.jsx";
import { getAdminApiBaseUrl } from "./adminApiBase.js";
import NbAppSidebar from "./NbAppSidebar.jsx";
import NbPageHeader from "./NbPageHeader.jsx";
import NbGlobalDataTooltip from "./nb/components/NbGlobalDataTooltip.jsx";
import { NbSidebarSectionsMenuProvider } from "./nb/contexts/NbSidebarSectionsMenuContext.jsx";

/** Страницы с таблицами: margin у `.nb-page-main`, padding:0 у content-area */
const NB_LIST_PAGE_PATHS = new Set([
  "/monitoring/events",
  "/constructor/attribute-query-groups",
  "/constructor/notification-terms",
  "/constructor/event-types",
  "/constructor/resolved-attributes",
  "/constructor/direct-event-parameters",
  "/constructor/templates",
  "/constructor/registration-rules"
]);

function isNbTableListPage(pathname) {
  if (pathname === "/monitoring/events") {
    return NB_LIST_PAGE_PATHS.has(pathname);
  }
  for (const p of NB_LIST_PAGE_PATHS) {
    if (p === "/monitoring/events") {
      continue;
    }
    if (pathname === p || pathname.startsWith(`${p}/`)) {
      return true;
    }
  }
  return false;
}

function FeatureGate({ children }) {
  const { bootstrapLoaded, constructorEnabled } = useDatabaseUi();
  if (!bootstrapLoaded) {
    return (
      <Box style={{ padding: 24, display: "flex", alignItems: "center", gap: 12 }}>
        <Spinner />
        <Typography variant="Body1">Проверка подключения к БД…</Typography>
      </Box>
    );
  }
  if (!constructorEnabled) {
    return <Navigate to="/settings" replace />;
  }
  return children;
}

function AppShellInner() {
  const { pathname } = useLocation();
  const apiBaseUrl = getAdminApiBaseUrl();
  const { bootstrapLoaded, constructorEnabled } = useDatabaseUi();
  const featuresUnlocked = bootstrapLoaded && constructorEnabled;
  const isTableListPage = isNbTableListPage(pathname);
  const isSettingsPage = pathname === "/settings";
  const pageMainClassName = [
    "nb-page-main",
    isTableListPage ? "nb-page-main--table" : "",
    isSettingsPage ? "nb-page-main--settings-scroll" : ""
  ]
    .filter(Boolean)
    .join(" ");
  const pageContentClassName = isTableListPage
    ? "nb-page-content nb-page-content--flush"
    : "nb-page-content";

  const [nbToast, setNbToast] = useState(null);
  const dismissNbToast = useCallback(() => setNbToast(null), []);
  const showSystemErrorToast = useCallback((msg) => {
    setNbToast({ text: String(msg ?? "").trim() || "Ошибка", variant: "error" });
  }, []);
  const showSystemSuccessToast = useCallback((msg) => {
    setNbToast({ text: String(msg ?? "").trim() || "Готово", variant: "success" });
  }, []);

  return (
    <div className="nb-shell nb-shell--with-sidebar">
      <NbGlobalDataTooltip />
      <NbAppSidebar featuresUnlocked={featuresUnlocked} />
      <div className="nb-main-column">
        <div className="nb-page-layout">
          <NbPageHeader />
          <div className={pageMainClassName}>
            <Box className={pageContentClassName} style={{ color: "var(--steel-90)" }}>
              <main
                className={isSettingsPage ? "nb-main nb-main--full-bleed" : "nb-main"}
                style={{
                  maxWidth: isSettingsPage ? "none" : "100%",
                  padding: 0,
                  flex: 1,
                  minHeight: 0,
                  width: isSettingsPage ? "100%" : undefined
                }}
              >
                <UserAuditSessionLogger adminApiBaseUrl={apiBaseUrl} />
                <Routes>
                  <Route path="/" element={<Navigate to="/settings" replace />} />
                  <Route
                    path="/settings"
                    element={
                      <ConnectionSettingsPage
                        apiBaseUrl={apiBaseUrl}
                        isDarkThemeEnabled={false}
                        showSystemErrorToast={showSystemErrorToast}
                        showSystemSuccessToast={showSystemSuccessToast}
                      />
                    }
                  />
                  <Route
                    path="/monitoring/events"
                    element={
                      <FeatureGate>
                        <div className="nb-monitoring-events-route">
                          <KafkaEventProducerPage
                            apiBaseUrl={apiBaseUrl}
                            isDarkThemeEnabled={false}
                            showSystemErrorToast={showSystemErrorToast}
                            showSystemSuccessToast={showSystemSuccessToast}
                          />
                        </div>
                      </FeatureGate>
                    }
                  />
                  <Route
                    path="/constructor/attribute-query-groups/:cardId?"
                    element={
                      <FeatureGate>
                        <ConstructorPageRoute
                          variant="aqg"
                          Page={NotificationAttributeQueryGroupsPage}
                          apiBaseUrl={apiBaseUrl}
                          isDarkThemeEnabled={false}
                          showSystemErrorToast={showSystemErrorToast}
                          showSystemSuccessToast={showSystemSuccessToast}
                        />
                      </FeatureGate>
                    }
                  />
                  <Route
                    path="/constructor/notification-terms"
                    element={
                      <FeatureGate>
                        <ConstructorPageRoute
                          variant="notification-terms"
                          Page={NotificationTermsPage}
                          apiBaseUrl={apiBaseUrl}
                          isDarkThemeEnabled={false}
                          showSystemErrorToast={showSystemErrorToast}
                          showSystemSuccessToast={showSystemSuccessToast}
                        />
                      </FeatureGate>
                    }
                  />
                  <Route
                    path="/constructor/event-types"
                    element={
                      <FeatureGate>
                        <EventTypesCatalogGate>
                          <ConstructorPageRoute
                            variant="event-types"
                            Page={NotificationEventTypesPage}
                            apiBaseUrl={apiBaseUrl}
                            isDarkThemeEnabled={false}
                            showSystemErrorToast={showSystemErrorToast}
                            showSystemSuccessToast={showSystemSuccessToast}
                          />
                        </EventTypesCatalogGate>
                      </FeatureGate>
                    }
                  />
                  <Route
                    path="/constructor/resolved-attributes/:cardId?"
                    element={
                      <FeatureGate>
                        <ConstructorPageRoute
                          variant="ra"
                          Page={NotificationResolvedAttributesPage}
                          apiBaseUrl={apiBaseUrl}
                          isDarkThemeEnabled={false}
                          showSystemErrorToast={showSystemErrorToast}
                          showSystemSuccessToast={showSystemSuccessToast}
                        />
                      </FeatureGate>
                    }
                  />
                  <Route
                    path="/constructor/direct-event-parameters/:cardId?"
                    element={
                      <FeatureGate>
                        <ConstructorPageRoute
                          variant="dep"
                          Page={NotificationDirectEventParametersPage}
                          apiBaseUrl={apiBaseUrl}
                          isDarkThemeEnabled={false}
                          showSystemErrorToast={showSystemErrorToast}
                          showSystemSuccessToast={showSystemSuccessToast}
                        />
                      </FeatureGate>
                    }
                  />
                  <Route
                    path="/constructor/templates/:cardId?"
                    element={
                      <FeatureGate>
                        <ConstructorPageRoute
                          variant="templates"
                          Page={NotificationTemplatesPage}
                          apiBaseUrl={apiBaseUrl}
                          isDarkThemeEnabled={false}
                          showSystemErrorToast={showSystemErrorToast}
                          showSystemSuccessToast={showSystemSuccessToast}
                        />
                      </FeatureGate>
                    }
                  />
                  <Route
                    path="/constructor/registration-rules/:cardId?"
                    element={
                      <FeatureGate>
                        <ConstructorPageRoute
                          variant="rr"
                          Page={NotificationRegistrationRulesPage}
                          apiBaseUrl={apiBaseUrl}
                          isDarkThemeEnabled={false}
                          showSystemErrorToast={showSystemErrorToast}
                          showSystemSuccessToast={showSystemSuccessToast}
                        />
                      </FeatureGate>
                    }
                  />
                  <Route path="*" element={<Navigate to="/settings" replace />} />
                </Routes>
              </main>
            </Box>
          </div>
        </div>
        {nbToast ? (
          <div className="nb-snackbar-anchor" role="status" aria-live="polite">
            <Snackbar
              color={nbToast.variant === "success" ? "light-green" : "light-red"}
              type="indication"
              startIcon
              autoHideDuration={6000}
              onClose={dismissNbToast}
            >
              {nbToast.text}
            </Snackbar>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function AppShell() {
  return (
    <HashRouter>
      <AppShellInner />
    </HashRouter>
  );
}

export default function App() {
  const apiBaseUrl = getAdminApiBaseUrl();

  return (
    <DatabaseUiProvider adminApiBaseUrl={apiBaseUrl}>
      <NbSidebarSectionsMenuProvider>
        <AppShell />
      </NbSidebarSectionsMenuProvider>
    </DatabaseUiProvider>
  );
}
