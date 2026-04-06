import { Header } from "@nlmk/ds-2.0";
import { useLocation } from "react-router-dom";
import { nbConstructorPathForSidebar } from "./nb/constructorListPaths.js";

const TITLE_BY_PATH = new Map([
  ["/settings", "Настройка сервиса"],
  ["/constructor/notification-terms", "Термины"],
  ["/monitoring/events", "Мониторинг событий"],
  ["/constructor/attribute-query-groups", "Группы SQL"],
  ["/constructor/event-types", "Типы событий"],
  ["/constructor/resolved-attributes", "Расчетные атрибуты"],
  ["/constructor/direct-event-parameters", "Событийные атрибуты"],
  ["/constructor/templates", "Шаблоны"],
  ["/constructor/registration-rules", "Правила регистрации"]
]);

function titleForPathname(pathname) {
  return TITLE_BY_PATH.get(pathname) ?? "Notification Builder";
}

/**
 * Верхний блок как на корпоративных витринах: DS Header (Heading2 + DateTime справа).
 */
export default function NbPageHeader() {
  const { pathname } = useLocation();
  const titlePath = nbConstructorPathForSidebar(pathname);
  return (
    <div className="nb-page-header">
      <Header title={titleForPathname(titlePath)} showDate style={{ padding: "16px 24px 12px" }} />
    </div>
  );
}
