import { Button, Input, Tabs, Typography } from "@nlmk/ds-2.0";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { IconPlus, IconTrash } from "./AppIcons";
import NbSimpleSelect from "./NbSimpleSelect.jsx";
import TemplateRecipientParamPicker from "./TemplateRecipientParamPicker.jsx";
import { fetchAllResolvedAttributeToolbarRows } from "../notificationResolvedAttributeCodes.js";

const SOURCE_OPTIONS = [
  { value: "path", label: "Путь в JSON события" },
  { value: "attribute", label: "Код атрибута" }
];

/** Соответствует {@link NotificationRegistrationRuleConditionEvaluator} (поле {@code op}). */
const OPERATOR_OPTIONS = [
  { value: "EQ", label: "= (EQ)" },
  { value: "NE", label: "<> (NE)" },
  { value: "IS_NULL", label: "IS NULL" },
  { value: "IS_NOT_NULL", label: "IS NOT NULL" },
  { value: "LIKE", label: "LIKE" },
  { value: "NOT_LIKE", label: "NOT LIKE" },
  { value: "GT", label: ">" },
  { value: "LT", label: "<" },
  { value: "BETWEEN", label: "BETWEEN" },
  { value: "IN", label: "IN" },
  { value: "NOT_IN", label: "NOT IN" },
  /** Устаревшее в JSON как {@code contains}; в UI отдельно от LIKE. */
  { value: "CONTAINS_SUBSTR", label: "Содержит подстроку (legacy)" }
];

function newRowId() {
  return `rrc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

function emptyRow() {
  return {
    _id: newRowId(),
    source: "attribute",
    path: "",
    attributeCode: "",
    op: "EQ",
    value: "",
    value2: "",
    inList: ""
  };
}

function parseConditionsArray(raw) {
  const s = String(raw ?? "").trim();
  if (!s || s === "null") {
    return { ok: true, rows: [] };
  }
  try {
    const j = JSON.parse(s);
    if (!Array.isArray(j)) {
      return { ok: false, rows: [] };
    }
    const rows = [];
    for (const cond of j) {
      if (!cond || typeof cond !== "object" || Array.isArray(cond)) {
        continue;
      }
      const r = conditionObjectToRow(cond);
      if (r) {
        rows.push(r);
      }
    }
    return { ok: true, rows };
  } catch {
    return { ok: false, rows: [] };
  }
}

/** Отображение вкладки JSON: массив с отступами; при невалидном тексте — как есть, чтобы можно было править. */
function formatConditionsJsonDisplay(raw) {
  const s = String(raw ?? "").trim();
  if (!s || s === "null") {
    return "[]";
  }
  try {
    return JSON.stringify(JSON.parse(s), null, 2);
  } catch {
    return String(raw ?? "");
  }
}

function conditionObjectToRow(cond) {
  const hasPath = cond.path != null && String(cond.path ?? "").trim() !== "";
  const acRaw = cond.attributeCode != null ? String(cond.attributeCode ?? "").trim() : "";
  const source = hasPath ? "path" : acRaw ? "attribute" : null;
  if (!source) {
    return null;
  }

  const base = {
    _id: newRowId(),
    source,
    path: hasPath ? String(cond.path).trim() : "",
    attributeCode: acRaw ? acRaw.toUpperCase() : "",
    op: "EQ",
    value: "",
    value2: "",
    inList: ""
  };

  const opRaw = cond.op != null ? String(cond.op).trim() : "";
  if (opRaw) {
    const u = opRaw.toUpperCase().replace(/\s+/g, "_");
    const mapLegacy = {
      "=": "EQ",
      "==": "EQ",
      "<>": "NE",
      "!=": "NE",
      ">": "GT",
      "<": "LT"
    };
    base.op = mapLegacy[u] ?? u;
    if (cond.value !== undefined && cond.value !== null) {
      base.value = typeof cond.value === "object" ? JSON.stringify(cond.value) : String(cond.value);
    }
    if (Array.isArray(cond.between) && cond.between.length >= 2) {
      base.value = String(cond.between[0] ?? "");
      base.value2 = String(cond.between[1] ?? "");
    }
    if (Array.isArray(cond.in)) {
      base.inList = cond.in.map((x) => String(x ?? "").trim()).filter(Boolean).join(", ");
    }
    return base;
  }

  if (cond.isNull === true) {
    base.op = "IS_NULL";
    return base;
  }
  if (cond.isEmpty === true) {
    base.op = "IS_NULL";
    return base;
  }
  if (cond.equals != null) {
    base.op = "EQ";
    base.value = String(cond.equals);
    return base;
  }
  if (cond.contains != null) {
    base.op = "CONTAINS_SUBSTR";
    base.value = String(cond.contains);
    return base;
  }
  base.op = "IS_NOT_NULL";
  return base;
}

function rowToCondition(row) {
  const op = String(row.op ?? "EQ").trim();
  if (row.source === "path") {
    const p = String(row.path ?? "").trim();
    if (!p) {
      return null;
    }
    const pathNorm = p.startsWith("$") ? p : `$.${p}`;
    const o = { path: pathNorm };
    if (op === "CONTAINS_SUBSTR") {
      o.contains = String(row.value ?? "");
      return o;
    }
    if (
      op === "IS_NULL" ||
      op === "IS_NOT_NULL" ||
      op === "EQ" ||
      op === "NE" ||
      op === "LIKE" ||
      op === "NOT_LIKE" ||
      op === "GT" ||
      op === "LT"
    ) {
      o.op = op;
      if (op === "EQ" || op === "NE" || op === "LIKE" || op === "NOT_LIKE" || op === "GT" || op === "LT") {
        o.value = String(row.value ?? "");
      }
      return o;
    }
    if (op === "BETWEEN") {
      o.op = "BETWEEN";
      o.between = [String(row.value ?? ""), String(row.value2 ?? "")];
      return o;
    }
    if (op === "IN" || op === "NOT_IN") {
      const arr = String(row.inList ?? "")
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
      if (arr.length === 0) {
        return null;
      }
      o.op = op;
      o.in = arr;
      return o;
    }
    return null;
  }

  const ac = String(row.attributeCode ?? "").trim().toUpperCase();
  if (!ac) {
    return null;
  }
  const o = { attributeCode: ac };
  if (op === "CONTAINS_SUBSTR") {
    o.contains = String(row.value ?? "");
    return o;
  }
  if (
    op === "IS_NULL" ||
    op === "IS_NOT_NULL" ||
    op === "EQ" ||
    op === "NE" ||
    op === "LIKE" ||
    op === "NOT_LIKE" ||
    op === "GT" ||
    op === "LT"
  ) {
    o.op = op;
    if (op === "EQ" || op === "NE" || op === "LIKE" || op === "NOT_LIKE" || op === "GT" || op === "LT") {
      o.value = String(row.value ?? "");
    }
    return o;
  }
  if (op === "BETWEEN") {
    o.op = "BETWEEN";
    o.between = [String(row.value ?? ""), String(row.value2 ?? "")];
    return o;
  }
  if (op === "IN" || op === "NOT_IN") {
    const arr = String(row.inList ?? "")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
    if (arr.length === 0) {
      return null;
    }
    o.op = op;
    o.in = arr;
    return o;
  }
  return null;
}

function serializeRows(rows) {
  const arr = [];
  for (const row of rows) {
    const c = rowToCondition(row);
    if (c) {
      arr.push(c);
    }
  }
  return JSON.stringify(arr, null, 2);
}

function needsValue(op) {
  return (
    op === "EQ" ||
    op === "NE" ||
    op === "LIKE" ||
    op === "NOT_LIKE" ||
    op === "GT" ||
    op === "LT" ||
    op === "CONTAINS_SUBSTR"
  );
}

function needsBetween(op) {
  return op === "BETWEEN";
}

function needsInList(op) {
  return op === "IN" || op === "NOT_IN";
}

/**
 * Редактор {@code conditions_json} правила регистрации: вкладки «визуально» и «JSON»
 * (см. {@code NotificationRegistrationRuleConditionEvaluator} в core).
 */
export default function RegistrationRuleConditionsPanel({
  value,
  onChange,
  readOnly = false,
  isDarkThemeEnabled = false,
  apiBaseUrl = "",
  showSystemErrorToast = () => {}
}) {
  const [tab, setTab] = useState("visual");
  const [rows, setRows] = useState([]);
  const skipNextValueSyncRef = useRef(false);
  const [resolvedToolbarRows, setResolvedToolbarRows] = useState([]);
  const [resolvedAttrsLoading, setResolvedAttrsLoading] = useState(false);

  useEffect(() => {
    if (skipNextValueSyncRef.current) {
      skipNextValueSyncRef.current = false;
      return;
    }
    if (tab !== "visual") {
      return;
    }
    const p = parseConditionsArray(value);
    if (!p.ok) {
      return;
    }
    setRows(p.rows.map((r) => ({ ...r, _id: r._id || newRowId() })));
  }, [value, tab]);

  useEffect(() => {
    const base = String(apiBaseUrl ?? "").trim();
    if (!base) {
      setResolvedToolbarRows([]);
      return undefined;
    }
    let alive = true;
    setResolvedAttrsLoading(true);
    void fetchAllResolvedAttributeToolbarRows(base)
      .then((rows) => {
        if (alive) {
          setResolvedToolbarRows(Array.isArray(rows) ? rows : []);
        }
      })
      .catch((e) => {
        showSystemErrorToast(String(e?.message ?? e));
        if (alive) {
          setResolvedToolbarRows([]);
        }
      })
      .finally(() => {
        if (alive) {
          setResolvedAttrsLoading(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [apiBaseUrl, showSystemErrorToast]);

  const pushVisualChange = useCallback(
    (nextRows) => {
      skipNextValueSyncRef.current = true;
      setRows(nextRows);
      onChange(serializeRows(nextRows));
    },
    [onChange]
  );

  const addRow = useCallback(() => {
    pushVisualChange([...rows, emptyRow()]);
  }, [rows, pushVisualChange]);

  const removeRow = useCallback(
    (id) => {
      pushVisualChange(rows.filter((r) => r._id !== id));
    },
    [rows, pushVisualChange]
  );

  const updateRow = useCallback(
    (id, patch) => {
      pushVisualChange(rows.map((r) => (r._id === id ? { ...r, ...patch } : r)));
    },
    [rows, pushVisualChange]
  );

  const condParse = parseConditionsArray(value);
  const jsonError =
    tab === "visual" &&
    !condParse.ok &&
    String(value ?? "").trim() !== "" &&
    String(value ?? "").trim() !== "[]";

  const jsonTextareaValue = useMemo(() => formatConditionsJsonDisplay(value), [value]);

  return (
    <div
      className={`notification-rr-conditions-panel${isDarkThemeEnabled ? " notification-rr-conditions-panel--dark" : ""}`}
    >
      <Typography variant="Body2-Medium" color="inherit" className="notification-rr-conditions-title">
        Условия срабатывания
      </Typography>
      <Tabs className="notification-rr-conditions-tabs">
        <Tabs.Tab label="Визуально" active={tab === "visual"} onClick={() => setTab("visual")} />
        <Tabs.Tab label="JSON" active={tab === "json"} onClick={() => setTab("json")} />
      </Tabs>

      <div className="notification-rr-conditions-tab-panels">
        {tab === "visual" ? (
          <div className="notification-rr-conditions-visual">
            {jsonError ? (
              <Typography
                variant="Body2-Medium"
                color="inherit"
                className="notification-rr-conditions-parse-error"
              >
                Некорректный JSON. Исправьте текст на вкладке «JSON».
              </Typography>
            ) : null}
            <div className="notification-rr-conditions-rows">
              {rows.map((row) => (
                <div key={row._id} className="notification-rr-conditions-row">
                  <div className="notification-rr-conditions-row__source">
                    <NbSimpleSelect
                      label="Источник"
                      className="nb-simple-select--form-field"
                      value={row.source}
                      disabled={readOnly}
                      onChange={(v) =>
                        updateRow(row._id, { source: v, path: "", attributeCode: "", op: "EQ", value: "" })
                      }
                      options={SOURCE_OPTIONS}
                      aria-label="Источник условия"
                      menuWidth="min(280px, calc(0.7 * (100vw - 32px)))"
                    />
                  </div>
                  <div className="notification-rr-conditions-row__field">
                    {row.source === "path" ? (
                      <Input
                        label="JSON Path"
                        value={row.path}
                        readOnly={readOnly}
                        onChange={(e) => updateRow(row._id, { path: e.target.value })}
                        size="m"
                        placeholder="напр. $.claimId или claim.id"
                        autoComplete="off"
                        spellCheck={false}
                      />
                    ) : (
                      <div className="notification-rr-conditions-attribute-picker">
                        <TemplateRecipientParamPicker
                          id={`nb-rr-rule-cond-attr-${row._id}`}
                          label="Код атрибута"
                          value={row.attributeCode}
                          onChange={(code) =>
                            updateRow(row._id, {
                              attributeCode: String(code ?? "")
                                .trim()
                                .toUpperCase()
                            })
                          }
                          resolvedRows={resolvedToolbarRows}
                          loading={resolvedAttrsLoading}
                          disabled={readOnly}
                          variant="dsCombo"
                          portalDarkTheme={isDarkThemeEnabled}
                        />
                      </div>
                    )}
                  </div>
                  <div className="notification-rr-conditions-row__pred">
                    <NbSimpleSelect
                      label="Оператор"
                      className="nb-simple-select--form-field"
                      value={row.op}
                      disabled={readOnly}
                      onChange={(v) =>
                        updateRow(row._id, {
                          op: v,
                          value: "",
                          value2: "",
                          inList: ""
                        })
                      }
                      options={OPERATOR_OPTIONS}
                      aria-label="Оператор сравнения"
                      optionItemClassName="notification-rr-operator-option"
                    />
                  </div>
                  <div className="notification-rr-conditions-row__operands">
                    {needsValue(row.op) ? (
                      <Input
                        label={
                          row.op === "CONTAINS_SUBSTR"
                            ? "Подстрока"
                            : row.op === "NOT_LIKE"
                              ? "Шаблон NOT LIKE (% — любые символы)"
                              : "Значение"
                        }
                        value={row.value}
                        readOnly={readOnly}
                        onChange={(e) => updateRow(row._id, { value: e.target.value })}
                        size="m"
                        autoComplete="off"
                        spellCheck={false}
                      />
                    ) : null}
                    {needsBetween(row.op) ? (
                      <div className="notification-rr-conditions-between">
                        <Input
                          label="BETWEEN от"
                          value={row.value}
                          readOnly={readOnly}
                          onChange={(e) => updateRow(row._id, { value: e.target.value })}
                          size="m"
                          autoComplete="off"
                        />
                        <Input
                          label="BETWEEN до"
                          value={row.value2}
                          readOnly={readOnly}
                          onChange={(e) => updateRow(row._id, { value2: e.target.value })}
                          size="m"
                          autoComplete="off"
                        />
                      </div>
                    ) : null}
                    {needsInList(row.op) ? (
                      <Input
                        label={row.op === "NOT_IN" ? "NOT IN (через запятую)" : "IN (через запятую)"}
                        value={row.inList}
                        readOnly={readOnly}
                        onChange={(e) => updateRow(row._id, { inList: e.target.value })}
                        size="m"
                        placeholder="a, b, c"
                        autoComplete="off"
                        spellCheck={false}
                      />
                    ) : null}
                    {row.op === "IS_NULL" || row.op === "IS_NOT_NULL" ? (
                      <div className="notification-rr-conditions-value-placeholder" aria-hidden>
                        &nbsp;
                      </div>
                    ) : null}
                  </div>
                  {!readOnly ? (
                    <div className="notification-rr-conditions-row__actions">
                      <Button
                        type="button"
                        variant="secondary"
                        color="error"
                        size="s"
                        onClick={() => removeRow(row._id)}
                        iconButton={<IconTrash aria-hidden />}
                        aria-label="Удалить условие"
                      />
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
            {!readOnly ? (
              <div className="notification-rr-conditions-add">
                <Button
                  type="button"
                  variant="secondary"
                  color="brand"
                  size="s"
                  onClick={addRow}
                  startIcon={<IconPlus aria-hidden />}
                >
                  Добавить условие
                </Button>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="notification-rr-conditions-json">
            <div className="notification-rr-conditions-json-field">
              <label className="notification-rr-conditions-json-label" htmlFor="notification-rr-conditions-json-ta">
                conditions_json
              </label>
              <textarea
                id="notification-rr-conditions-json-ta"
                className="notification-rr-conditions-json-textarea"
                value={jsonTextareaValue}
                readOnly={readOnly}
                onChange={(e) => onChange(e.target.value)}
                spellCheck={false}
                aria-label="conditions_json"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
