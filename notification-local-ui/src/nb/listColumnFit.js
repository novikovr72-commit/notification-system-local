/** Как в списке сотрудников (App.jsx): масштабирование ширин колонок под ширину контейнера. */

export const MIN_COLUMN_WIDTH = 90;

/** Совпадает с padding-left/right у .notification-list-table-scroll (16+16). */
export const LIST_TABLE_COLUMN_ALIGN_OUTER_INSET_PX = 32;

/**
 * Суммарная ширина колонок под «Выравнивание» / fit под wrapper.
 * @param {number} wrapperClientWidth
 * @param {number} [reservedTrailingPx=0] — уже зарезервировано справа (например колонка действий)
 * @param {number} [scrollbarReservePx=2] — прежний малый запас (полоса/бордер)
 */
export function getListTableColumnAlignTargetWidth(
  wrapperClientWidth,
  reservedTrailingPx = 0,
  scrollbarReservePx = 2
) {
  const w = Number(wrapperClientWidth);
  if (!Number.isFinite(w)) {
    return 0;
  }
  const scrollReserve = Number(scrollbarReservePx);
  return Math.max(
    0,
    w -
      LIST_TABLE_COLUMN_ALIGN_OUTER_INSET_PX -
      Number(reservedTrailingPx || 0) -
      (Number.isFinite(scrollReserve) ? scrollReserve : 2)
  );
}

/**
 * @param {{ key: string, width?: number }[]} renderedColumns
 * @param {number} targetTotalWidth
 * @param {number} [minColumnWidth=MIN_COLUMN_WIDTH] — для экрана данных справочника можно передать меньший минимум (56)
 * @returns {{ key: string, width: number }[] | null}
 */
export function fitListColumnsToTargetWidth(renderedColumns, targetTotalWidth, minColumnWidth = MIN_COLUMN_WIDTH) {
  if (!Array.isArray(renderedColumns) || renderedColumns.length === 0 || targetTotalWidth <= 0) {
    return null;
  }
  const currentTotalWidth = renderedColumns.reduce((sum, column) => sum + Number(column.width || 0), 0);
  if (currentTotalWidth <= 0) {
    return null;
  }

  const scale = targetTotalWidth / currentTotalWidth;
  const m = minColumnWidth;
  const scaledWidths = renderedColumns.map((column) => ({
    key: column.key,
    width: Math.max(m, Math.round(Number(column.width || 0) * scale))
  }));

  let diff = targetTotalWidth - scaledWidths.reduce((sum, column) => sum + column.width, 0);
  if (diff < 0) {
    let deficit = -diff;
    for (let index = scaledWidths.length - 1; index >= 0 && deficit > 0; index -= 1) {
      const shrinkCapacity = Math.max(0, scaledWidths[index].width - m);
      if (shrinkCapacity <= 0) {
        continue;
      }
      const shrinkBy = Math.min(shrinkCapacity, deficit);
      scaledWidths[index].width -= shrinkBy;
      deficit -= shrinkBy;
    }
    diff = deficit > 0 ? -deficit : 0;
  }

  if (diff > 0 && scaledWidths.length > 0) {
    scaledWidths[scaledWidths.length - 1].width += diff;
  }

  return scaledWidths;
}
