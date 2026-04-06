import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { postUserAuditLog } from "../notificationConstructorApi";
import { useDatabaseUi } from "../contexts/DatabaseUiContext.jsx";

/**
 * При включённом аудите в sp_settings отправляет на сервер события навигации и кликов по ключевым элементам UI.
 */
export function UserAuditSessionLogger({ adminApiBaseUrl }) {
  const location = useLocation();
  const { userAuditEnabled, bootstrapLoaded } = useDatabaseUi();
  const base = String(adminApiBaseUrl ?? "").replace(/\/$/, "");
  const prevPathRef = useRef("");

  useEffect(() => {
    if (!bootstrapLoaded || !userAuditEnabled || !base) {
      return;
    }
    const path = `${location.pathname}${location.search || ""}${location.hash || ""}`;
    if (path === prevPathRef.current) {
      return;
    }
    prevPathRef.current = path;
    void postUserAuditLog(base, {
      action: "NAVIGATION",
      path,
      hashRoute: location.pathname + (location.search || "")
    });
  }, [base, bootstrapLoaded, location.hash, location.pathname, location.search, userAuditEnabled]);

  useEffect(() => {
    if (!bootstrapLoaded || !userAuditEnabled || !base) {
      return undefined;
    }
    const onClick = (ev) => {
      const t = ev.target;
      if (!(t instanceof Element)) {
        return;
      }
      const el = t.closest(
        'button,a[href],[role="button"],input[type="submit"],input[type="button"]'
      );
      if (!el) {
        return;
      }
      const tag = el.tagName;
      const aria = el.getAttribute("aria-label");
      const text = (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 120);
      const href = el.getAttribute("href") || "";
      void postUserAuditLog(base, {
        action: "UI_CLICK",
        path: `${location.pathname}${location.search || ""}`,
        tag,
        ariaLabel: aria || "",
        text: text || "",
        href: href.slice(0, 200)
      });
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [base, bootstrapLoaded, location.pathname, location.search, userAuditEnabled]);

  return null;
}
