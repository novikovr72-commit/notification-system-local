/**
 * Ленивая предзагрузка чанков, нужных экрану «Настройка отчётов» (вкладки SQL / Шаблон).
 * Вынесено из App.jsx для поэтапного отделения report-builder.
 */

let prismSqlModulePromise = null;

export function loadPrismSqlModule() {
  if (!prismSqlModulePromise) {
    prismSqlModulePromise = import("prismjs").then((prismMod) =>
      import("prismjs/components/prism-sql").then(() => prismMod.default ?? prismMod)
    );
  }
  return prismSqlModulePromise;
}

/** Предзагрузка Prism + грамматики SQL при переходе на вкладку — меньше паузы при первом рендере подсветки. */
export function prefetchPrismSqlHighlighter() {
  void loadPrismSqlModule();
}

/** В notification-local-ui чанк report-builder не подключается. */
export function prefetchReportTemplateJsonEditorPanel() {
  /* no-op */
}
