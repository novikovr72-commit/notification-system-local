/**
 * Экранирование для подсветки SQL в DOM (карточка отчёта).
 */

export function escapeHtmlForSqlHighlight(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function escapeRegExpForSqlHighlightReplacement(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Подсветка SQL в карточке группы атрибутов NB: Prism + в режиме просмотра красный фон у :param
 * с неактивным входящим атрибутом ({@code from_attribute} + каталог неактивных кодов).
 */
export function highlightNotificationAqgSql(
  sqlText,
  prism,
  { applyInactiveParamBackground, inactiveNamedParamNamesUpper }
) {
  const raw = String(sqlText ?? "");
  const normalizedSql = raw.trim() === "" ? "--" : raw;
  if (!prism) {
    return escapeHtmlForSqlHighlight(normalizedSql);
  }
  let sqlForPrism = normalizedSql;
  const markers = [];
  if (
    applyInactiveParamBackground &&
    inactiveNamedParamNamesUpper &&
    inactiveNamedParamNamesUpper.size > 0
  ) {
    let mid = 0;
    sqlForPrism = normalizedSql.replace(/(^|[^:]):([A-Za-z_][A-Za-z0-9_]*)/gm, (full, pre, name) => {
      if (!inactiveNamedParamNamesUpper.has(String(name).toUpperCase())) {
        return full;
      }
      const marker = `/*__NBINACT_${mid}__*/`;
      markers.push({ marker, display: `${pre}:${name}` });
      mid += 1;
      return `${pre}${marker}`;
    });
  }
  let html;
  try {
    html = prism.highlight(sqlForPrism, prism.languages.sql, "sql");
  } catch {
    return escapeHtmlForSqlHighlight(normalizedSql);
  }
  if (markers.length === 0) {
    return html;
  }
  for (const { marker, display } of markers) {
    const wrapped = `<span class="nb-aqg-sql-param-inactive">${escapeHtmlForSqlHighlight(display)}</span>`;
    const idx = html.indexOf(marker);
    if (idx >= 0) {
      html = html.slice(0, idx) + wrapped + html.slice(idx + marker.length);
      continue;
    }
    const esc = escapeHtmlForSqlHighlight(marker);
    const idx2 = html.indexOf(esc);
    if (idx2 >= 0) {
      html = html.slice(0, idx2) + wrapped + html.slice(idx2 + esc.length);
      continue;
    }
    const reComment = new RegExp(
      `<span class="token comment">\\s*${escapeRegExpForSqlHighlightReplacement(marker)}\\s*</span>`
    );
    const afterComment = html.replace(reComment, wrapped);
    if (afterComment !== html) {
      html = afterComment;
      continue;
    }
    const reBare = new RegExp(escapeRegExpForSqlHighlightReplacement(marker), "g");
    html = html.replace(reBare, wrapped);
  }
  return html;
}
