/**
 * База API до суффиксов `/notification`, `/database-settings`, `/kafka-event-producer` и т.д.
 * - Сборка монолита (`vite build --mode monolith`): только `/api` — без префикса adminka.
 * - Режим разработки / внешняя оболочка: `/api/admin` или `VITE_API_ADMIN_BASE`.
 */
export function getAdminApiBaseUrl() {
  const env = import.meta.env.VITE_API_ADMIN_BASE;
  if (env != null && String(env).trim() !== "") {
    return String(env).replace(/\/+$/, "");
  }
  if (import.meta.env.MODE === "monolith") {
    if (typeof window !== "undefined" && window.location?.origin) {
      return `${window.location.origin}/api`;
    }
    return "/api";
  }
  if (typeof window !== "undefined" && window.location?.origin) {
    return `${window.location.origin}/api/admin`;
  }
  return "/api/admin";
}
