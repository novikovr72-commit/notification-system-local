import { useDatabaseUi } from "../contexts/DatabaseUiContext";

/**
 * Ячейка «идёт загрузка списка»: при нелокальной БД — спиннер вместо голого текста (см. GET /health → databaseHostIsLocal).
 */
export default function FormListLoadingCell({ colSpan, className = "", label = "Загрузка данных..." }) {
  const { useRemoteListLoaderUi } = useDatabaseUi();

  if (useRemoteListLoaderUi) {
    const tdClass = ["form-list-loading-cell", "form-list-loading-cell--spinner", className].filter(Boolean).join(" ");
    return (
      <td colSpan={colSpan} className={tdClass}>
        <div className="form-list-loading-cell-inner" role="status" aria-live="polite">
          <div className="form-list-loading-spinner" aria-hidden />
          <span className="form-list-loading-sr-only">{label}</span>
        </div>
      </td>
    );
  }

  return <td colSpan={colSpan} className={className.trim() || undefined}>{label}</td>;
}
