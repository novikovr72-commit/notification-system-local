import { Button, Checkbox, Input, Typography } from "@nlmk/ds-2.0";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDatabaseUi } from "../contexts/DatabaseUiContext.jsx";
import { ncGet, ncSend } from "../notificationConstructorApi";
import { IconCheck, IconClose } from "./AppIcons";
import GridTruncatedCell from "./GridTruncatedCell";
import NbSimpleSelect from "./NbSimpleSelect.jsx";

export const EVENT_SOURCE_CATALOG_INTERNAL = "INTERNAL_EVENT_TYPES";

/** Поле типа события для MANUAL при автопереходе с KAFKA_TOPIC, если Kafka в NB отключён. */
const DEFAULT_MANUAL_EVENT_TYPE_FIELD_WHEN_KAFKA_OFF = "eventType";

const SOURCE_OPTIONS = [
  { value: "MANUAL", label: "Ручная настройка" },
  { value: "DB_TABLE", label: "Таблица БД" },
  { value: "KAFKA_TOPIC", label: "Топик Kafka" }
];

/** Как у поля «Профиль подключения» в блоках БД/Kafka на /settings */
const NB_EVENT_SOURCE_FIELD_PARAM_STYLE = { flex: 1, minWidth: "min(100%, 320px)" };

function applyLoadedItemToState(item, setSavedItem, setDraft, setExcludedFields) {
  setSavedItem(item);
  const namesRaw = item.excludedFieldNames ?? item.excluded_field_names;
  const names = Array.isArray(namesRaw)
    ? namesRaw.map((x) => String(x ?? "").trim()).filter(Boolean)
    : [];
  const src =
    String(item.parameterSource ?? item.parameter_source ?? "MANUAL")
      .trim()
      .toUpperCase() || "MANUAL";
  const tableQ = String(item.sourceTableQualified ?? item.source_table_qualified ?? "").trim();
  const etf = String(item.eventTypeFieldName ?? item.event_type_field_name ?? "").trim();
  const ctr = String(item.eventTypesCatalogRef ?? item.event_types_catalog_ref ?? "").trim();
  const ukj =
    item.useKafkaJsonPaths === true ||
    item.use_kafka_json_paths === true ||
    String(item.useKafkaJsonPaths ?? item.use_kafka_json_paths ?? "")
      .trim()
      .toLowerCase() === "true";
  setDraft({
    parameterSource: ["MANUAL", "DB_TABLE", "KAFKA_TOPIC"].includes(src) ? src : "MANUAL",
    sourceTableQualified: tableQ,
    eventTypeFieldName: etf,
    eventTypesCatalogRef: ctr || EVENT_SOURCE_CATALOG_INTERNAL,
    useKafkaJsonPaths: src === "DB_TABLE" && ukj
  });
  if (src === "MANUAL") {
    setExcludedFields([]);
  } else {
    setExcludedFields(names);
  }
}

/**
 * Настройка источника «прямых» параметров событий: /settings, колонки 50/50.
 */
export function NotificationEventParameterSourceSettingsBlock({
  apiBaseUrl,
  /** false — получение через брокер выключено в настройках Kafka NB (см. ConnectionSettingsPage). */
  kafkaEventsViaBrokerEnabled = true,
  kafkaTopicDisplay = "",
  kafkaProfileReadyForJsonPaths = false,
  kafkaTestProfileId = "",
  kafkaConnectionTestPayload = null,
  showSystemErrorToast = () => {},
  showSystemSuccessToast = () => {}
}) {
  const base = String(apiBaseUrl ?? "").replace(/\/$/, "");
  const { refreshDatabaseHostUi } = useDatabaseUi();

  const [savedItem, setSavedItem] = useState(null);
  const [draft, setDraft] = useState({
    parameterSource: "MANUAL",
    sourceTableQualified: "",
    eventTypeFieldName: "",
    eventTypesCatalogRef: EVENT_SOURCE_CATALOG_INTERNAL,
    useKafkaJsonPaths: false
  });
  const [excludedFields, setExcludedFields] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dbTableOptions, setDbTableOptions] = useState([]);
  const [fieldOptions, setFieldOptions] = useState([]);
  const kafkaOffKafkaSourceSaveRef = useRef(false);

  const parameterSourceSelectOptions = useMemo(
    () =>
      kafkaEventsViaBrokerEnabled
        ? SOURCE_OPTIONS
        : SOURCE_OPTIONS.filter((o) => o.value !== "KAFKA_TOPIC"),
    [kafkaEventsViaBrokerEnabled]
  );

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const data = await ncGet(base, `/direct-event-parameters/source-settings`);
      const item = data.item || {};
      applyLoadedItemToState(item, setSavedItem, setDraft, setExcludedFields);
    } catch (e) {
      showSystemErrorToast(String(e.message || e));
    } finally {
      setLoading(false);
    }
  }, [base, showSystemErrorToast]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    if (draft.parameterSource !== "KAFKA_TOPIC") {
      kafkaOffKafkaSourceSaveRef.current = false;
    }
  }, [draft.parameterSource]);

  useEffect(() => {
    if (kafkaEventsViaBrokerEnabled !== false) {
      kafkaOffKafkaSourceSaveRef.current = false;
    }
  }, [kafkaEventsViaBrokerEnabled]);

  useEffect(() => {
    if (loading || saving) {
      return;
    }
    if (kafkaEventsViaBrokerEnabled !== false) {
      return;
    }
    if (draft.parameterSource !== "KAFKA_TOPIC") {
      return;
    }
    if (kafkaOffKafkaSourceSaveRef.current) {
      return;
    }
    kafkaOffKafkaSourceSaveRef.current = true;
    const catalogRef = String(draft.eventTypesCatalogRef ?? EVENT_SOURCE_CATALOG_INTERNAL).trim();
    (async () => {
      setSaving(true);
      try {
        await ncSend(base, `/direct-event-parameters/source-settings`, "PUT", {
          parameterSource: "MANUAL",
          sourceTableQualified: "",
          eventTypeFieldName: DEFAULT_MANUAL_EVENT_TYPE_FIELD_WHEN_KAFKA_OFF,
          eventTypesCatalogRef: catalogRef || EVENT_SOURCE_CATALOG_INTERNAL,
          useKafkaJsonPaths: false,
          excludedFieldNames: []
        });
        showSystemSuccessToast(
          "Тип источника — «Ручная настройка» (поле типа события: eventType): подключение к Kafka отключено, настройки сохранены."
        );
        await loadSettings();
        void refreshDatabaseHostUi();
      } catch (e) {
        kafkaOffKafkaSourceSaveRef.current = false;
        showSystemErrorToast(String(e.message || e));
      } finally {
        setSaving(false);
      }
    })();
  }, [
    base,
    draft.parameterSource,
    draft.eventTypesCatalogRef,
    kafkaEventsViaBrokerEnabled,
    loading,
    refreshDatabaseHostUi,
    saving,
    loadSettings,
    showSystemErrorToast,
    showSystemSuccessToast
  ]);

  useEffect(() => {
    if (draft.parameterSource !== "DB_TABLE" || !draft.useKafkaJsonPaths) {
      return;
    }
    if (!kafkaProfileReadyForJsonPaths) {
      setDraft((d) => ({ ...d, useKafkaJsonPaths: false }));
    }
  }, [draft.parameterSource, draft.useKafkaJsonPaths, kafkaProfileReadyForJsonPaths]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await ncGet(base, `/direct-event-parameters/source-settings/db-tables`);
        if (!cancelled) {
          setDbTableOptions(Array.isArray(data.items) ? data.items : []);
        }
      } catch {
        if (!cancelled) {
          setDbTableOptions([]);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [base]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (draft.parameterSource === "DB_TABLE") {
        const q = String(draft.sourceTableQualified ?? "").trim();
        if (!q) {
          setFieldOptions([]);
          return;
        }
        try {
          const data = await ncGet(
            base,
            `/direct-event-parameters/source-settings/db-columns?qualifiedName=${encodeURIComponent(q)}`
          );
          if (!cancelled) {
            setFieldOptions(Array.isArray(data.items) ? data.items : []);
          }
        } catch (e) {
          if (!cancelled) {
            setFieldOptions([]);
            showSystemErrorToast(String(e.message || e));
          }
        }
      } else if (draft.parameterSource === "KAFKA_TOPIC") {
        try {
          const data = await ncGet(base, `/direct-event-parameters/source-settings/kafka-value-keys`);
          if (!cancelled) {
            setFieldOptions(Array.isArray(data.items) ? data.items : []);
          }
        } catch (e) {
          if (!cancelled) {
            setFieldOptions([]);
            showSystemErrorToast(String(e.message || e));
          }
        }
      } else {
        setFieldOptions([]);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [base, draft.parameterSource, draft.sourceTableQualified, showSystemErrorToast]);

  useEffect(() => {
    if (draft.parameterSource === "DB_TABLE" && !String(draft.sourceTableQualified ?? "").trim()) {
      setExcludedFields([]);
      return;
    }
    const valid = new Set(fieldOptions.map((o) => String(o.value ?? "").trim()).filter(Boolean));
    if (valid.size === 0) {
      return;
    }
    setExcludedFields((prev) => prev.filter((f) => valid.has(f)));
  }, [fieldOptions, draft.parameterSource, draft.sourceTableQualified]);

  useEffect(() => {
    const etf = String(draft.eventTypeFieldName ?? "").trim();
    if (!etf) {
      return;
    }
    setExcludedFields((prev) => prev.filter((f) => f !== etf));
  }, [draft.eventTypeFieldName]);

  const exclusionsEditable =
    draft.parameterSource === "DB_TABLE" || draft.parameterSource === "KAFKA_TOPIC";

  const exclusionListFields = useMemo(() => {
    const etf = String(draft.eventTypeFieldName ?? "").trim();
    return fieldOptions.filter((o) => {
      const v = String(o.value ?? "").trim();
      if (!v) {
        return false;
      }
      if (etf && v === etf) {
        return false;
      }
      return true;
    });
  }, [fieldOptions, draft.eventTypeFieldName]);

  const tableSelectOptions = useMemo(() => {
    const empty = { value: "", label: "— выберите таблицу —" };
    const fromDb = dbTableOptions.map((o) => ({
      value: String(o.value ?? ""),
      label: String(o.label ?? o.value ?? "")
    }));
    const q = String(draft.sourceTableQualified ?? "").trim();
    const inList = q !== "" && fromDb.some((o) => o.value === q);
    const fallback = q && !inList ? [{ value: q, label: q }] : [];
    return [empty, ...fallback, ...fromDb];
  }, [dbTableOptions, draft.sourceTableQualified]);

  const catalogSelectOptions = useMemo(() => {
    const internal = {
      value: EVENT_SOURCE_CATALOG_INTERNAL,
      label: "Внутренний справочник"
    };
    const fromDb = dbTableOptions.map((o) => ({
      value: String(o.value ?? ""),
      label: String(o.label ?? o.value ?? "")
    }));
    const ref = String(draft.eventTypesCatalogRef ?? "").trim();
    const isInternal = ref === EVENT_SOURCE_CATALOG_INTERNAL;
    const inDb = fromDb.some((o) => o.value === ref);
    const fallback = ref && !isInternal && !inDb ? [{ value: ref, label: ref }] : [];
    return [internal, ...fallback, ...fromDb];
  }, [dbTableOptions, draft.eventTypesCatalogRef]);

  const eventTypeSelectOptions = useMemo(() => {
    const prefix = [{ value: "", label: "— выберите —" }];
    const fromFields = fieldOptions.map((o) => ({
      value: String(o.value ?? ""),
      label: String(o.label ?? o.value ?? "")
    }));
    const etf = String(draft.eventTypeFieldName ?? "").trim();
    const inList = etf !== "" && fromFields.some((o) => o.value === etf);
    const fallback = etf && !inList ? [{ value: etf, label: etf }] : [];
    return [...prefix, ...fallback, ...fromFields];
  }, [fieldOptions, draft.eventTypeFieldName]);

  const qualifiedTableSet = useMemo(
    () => new Set(dbTableOptions.map((o) => String(o.value ?? "").trim()).filter(Boolean)),
    [dbTableOptions]
  );

  const fieldNameSet = useMemo(
    () => new Set(fieldOptions.map((o) => String(o.value ?? "").trim()).filter(Boolean)),
    [fieldOptions]
  );

  /** Доступность «Сохранить»: MANUAL — всегда (кроме сохранения); DB/Kafka — по ТЗ + согласованность исключений с колонками/ключами. */
  const canSave = useMemo(() => {
    if (saving) {
      return false;
    }
    const ps = draft.parameterSource;
    if (ps === "MANUAL") {
      return Boolean(String(draft.eventTypeFieldName ?? "").trim());
    }
    const tableQ = String(draft.sourceTableQualified ?? "").trim();
    const etf = String(draft.eventTypeFieldName ?? "").trim();

    if (ps === "DB_TABLE") {
      if (!tableQ || !etf) {
        return false;
      }
      if (!qualifiedTableSet.has(tableQ) || !fieldNameSet.has(etf)) {
        return false;
      }
      for (const fn of excludedFields) {
        if (!fieldNameSet.has(fn) || fn === etf) {
          return false;
        }
      }
      return true;
    }

    if (ps === "KAFKA_TOPIC") {
      if (!etf || !fieldNameSet.has(etf)) {
        return false;
      }
      for (const fn of excludedFields) {
        if (!fieldNameSet.has(fn) || fn === etf) {
          return false;
        }
      }
      return true;
    }

    return false;
  }, [
    draft.eventTypeFieldName,
    draft.parameterSource,
    draft.sourceTableQualified,
    excludedFields,
    fieldNameSet,
    qualifiedTableSet,
    saving
  ]);

  const toggleExcluded = useCallback((fieldName, checked) => {
    const fn = String(fieldName ?? "").trim();
    if (!fn) {
      return;
    }
    setExcludedFields((prev) => {
      if (checked) {
        return prev.includes(fn) ? prev : [...prev, fn];
      }
      return prev.filter((x) => x !== fn);
    });
  }, []);

  const cancelEdit = useCallback(() => {
    const item = savedItem || {};
    applyLoadedItemToState(item, setSavedItem, setDraft, setExcludedFields);
  }, [savedItem]);

  const validateClient = useCallback(() => {
    const ps = draft.parameterSource;
    const tableQ = String(draft.sourceTableQualified ?? "").trim();
    const etf = String(draft.eventTypeFieldName ?? "").trim();
    const ctr = String(draft.eventTypesCatalogRef ?? "").trim();

    if (!["MANUAL", "DB_TABLE", "KAFKA_TOPIC"].includes(ps)) {
      return "Укажите тип источника параметров";
    }
    if (!ctr) {
      return "Укажите справочник типов событий";
    }
    if (ctr !== EVENT_SOURCE_CATALOG_INTERNAL) {
      if (!qualifiedTableSet.has(ctr)) {
        return "Справочник типов: выберите внутренний справочник или таблицу из списка БД";
      }
    }

    if (ps === "MANUAL") {
      if (!etf) {
        return "Укажите поле «Тип события»";
      }
      return null;
    }

    if (ps === "DB_TABLE") {
      if (!tableQ) {
        return "Укажите таблицу БД";
      }
      if (!qualifiedTableSet.has(tableQ)) {
        return "Таблица БД должна быть из списка подключённой базы";
      }
      if (!etf) {
        return "Укажите поле «Тип события»";
      }
      if (!fieldNameSet.has(etf)) {
        return "Поле «Тип события» должно быть колонкой выбранной таблицы";
      }
      for (const fn of excludedFields) {
        if (!fieldNameSet.has(fn)) {
          return `Поле-исключение «${fn}» отсутствует в выбранной таблице`;
        }
        if (fn === etf) {
          return "Поле-исключение не может совпадать с полем «Тип события»";
        }
      }
      return null;
    }

    if (ps === "KAFKA_TOPIC") {
      if (!etf) {
        return "Укажите поле «Тип события»";
      }
      if (!fieldNameSet.has(etf)) {
        return "Поле «Тип события» должно быть среди ключей сообщений топика";
      }
      for (const fn of excludedFields) {
        if (!fieldNameSet.has(fn)) {
          return `Поле-исключение «${fn}» отсутствует в сообщениях топика`;
        }
        if (fn === etf) {
          return "Поле-исключение не может совпадать с полем «Тип события»";
        }
      }
    }
    return null;
  }, [
    draft.eventTypesCatalogRef,
    draft.parameterSource,
    draft.sourceTableQualified,
    draft.eventTypeFieldName,
    excludedFields,
    fieldNameSet,
    qualifiedTableSet
  ]);

  const saveSettings = useCallback(async () => {
    const err = validateClient();
    if (err) {
      showSystemErrorToast(err);
      return;
    }
    setSaving(true);
    try {
      let useKafkaPaths =
        draft.parameterSource === "DB_TABLE" &&
        Boolean(draft.useKafkaJsonPaths) &&
        kafkaProfileReadyForJsonPaths;

      if (
        draft.parameterSource === "DB_TABLE" &&
        Boolean(draft.useKafkaJsonPaths) &&
        kafkaProfileReadyForJsonPaths
      ) {
        const pid = String(kafkaTestProfileId ?? "").trim();
        const payload = kafkaConnectionTestPayload;
        if (!pid || payload == null) {
          useKafkaPaths = false;
          setDraft((d) => ({ ...d, useKafkaJsonPaths: false }));
        } else {
          try {
            const res = await fetch(`${base}/kafka-connection-settings/test`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ ...payload, profileId: pid })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || data.ok === false) {
              throw new Error(
                typeof data.error === "string" && data.error.trim()
                  ? data.error
                  : typeof data.message === "string" && data.message.trim()
                    ? data.message.trim()
                    : `Ошибка ${res.status}`
              );
            }
          } catch (e) {
            showSystemErrorToast(
              "Связь с топиком Kafka отсутствует или недоступна. Опция подстановки путей из JSON по структуре топика снята и настройки сохранены без неё."
            );
            useKafkaPaths = false;
            setDraft((d) => ({ ...d, useKafkaJsonPaths: false }));
          }
        }
      }

      await ncSend(base, `/direct-event-parameters/source-settings`, "PUT", {
        parameterSource: draft.parameterSource,
        sourceTableQualified:
          draft.parameterSource === "DB_TABLE" ? String(draft.sourceTableQualified ?? "").trim() : "",
        eventTypeFieldName: String(draft.eventTypeFieldName ?? "").trim(),
        eventTypesCatalogRef: String(draft.eventTypesCatalogRef ?? "").trim(),
        useKafkaJsonPaths: useKafkaPaths,
        excludedFieldNames: [...excludedFields]
      });
      showSystemSuccessToast("Настройки источника сохранены");
      await loadSettings();
      void refreshDatabaseHostUi();
    } catch (e) {
      showSystemErrorToast(String(e.message || e));
    } finally {
      setSaving(false);
    }
  }, [
    base,
    draft.eventTypeFieldName,
    draft.eventTypesCatalogRef,
    draft.parameterSource,
    draft.sourceTableQualified,
    draft.useKafkaJsonPaths,
    excludedFields,
    kafkaConnectionTestPayload,
    kafkaProfileReadyForJsonPaths,
    kafkaTestProfileId,
    loadSettings,
    refreshDatabaseHostUi,
    showSystemErrorToast,
    showSystemSuccessToast,
    validateClient
  ]);

  const topicLabel = String(kafkaTopicDisplay ?? "").trim();

  const kafkaTopicSelectOptions = useMemo(() => {
    if (!topicLabel) {
      return [{ value: "", label: "— задайте топик в «Подключение к Kafka» —" }];
    }
    return [{ value: topicLabel, label: topicLabel }];
  }, [topicLabel]);

  return (
    <div className="notification-event-source-settings-embed">
      {loading ? (
        <Typography variant="Body2" style={{ marginTop: 12 }}>
          Загрузка…
        </Typography>
      ) : (
        <>
          <div
            className="notification-event-source-fixed-fields employee-card-params kafka-producer-settings-params"
            style={{ marginTop: 0 }}
          >
            <div className="employee-card-params-row">
              <div
                className="employee-card-param employee-card-param-span-two"
                style={NB_EVENT_SOURCE_FIELD_PARAM_STYLE}
              >
                <NbSimpleSelect
                  label="Тип источника параметров"
                  className="nb-simple-select--form-field"
                  size="m"
                  value={draft.parameterSource}
                  onChange={(v) => {
                    setDraft((d) => {
                      const etfNow = String(d.eventTypeFieldName ?? "").trim();
                      const eventTypeFieldName =
                        v === "MANUAL" && !etfNow
                          ? DEFAULT_MANUAL_EVENT_TYPE_FIELD_WHEN_KAFKA_OFF
                          : d.eventTypeFieldName;
                      return {
                        ...d,
                        parameterSource: v,
                        sourceTableQualified: v === "DB_TABLE" ? d.sourceTableQualified : "",
                        eventTypeFieldName,
                        useKafkaJsonPaths:
                          v === "DB_TABLE" && kafkaProfileReadyForJsonPaths ? d.useKafkaJsonPaths : false
                      };
                    });
                    if (v === "MANUAL") {
                      setExcludedFields([]);
                    }
                  }}
                  options={parameterSourceSelectOptions}
                  aria-label="Тип источника параметров"
                />
              </div>
            </div>

            {draft.parameterSource === "DB_TABLE" ? (
              <div className="employee-card-params-row">
                <div
                  className="employee-card-param employee-card-param-span-two"
                  style={NB_EVENT_SOURCE_FIELD_PARAM_STYLE}
                >
                  <NbSimpleSelect
                    label="Таблица БД"
                    className="nb-simple-select--form-field"
                    size="m"
                    value={draft.sourceTableQualified}
                    onChange={(v) => setDraft((d) => ({ ...d, sourceTableQualified: v }))}
                    options={tableSelectOptions}
                    disabled={saving}
                    aria-label="Таблица БД"
                  />
                </div>
              </div>
            ) : null}

            {draft.parameterSource === "DB_TABLE" ? (
              <div className="employee-card-params-row">
                <div
                  className="employee-card-param employee-card-param-span-two"
                  style={NB_EVENT_SOURCE_FIELD_PARAM_STYLE}
                >
                  <div className="notification-event-source-kafka-path-as-field-m">
                    <div className="notification-event-source-kafka-path-as-field-m__control">
                      <Checkbox
                        checked={
                          Boolean(draft.useKafkaJsonPaths) && kafkaProfileReadyForJsonPaths
                        }
                        disabled={
                          saving ||
                          draft.parameterSource !== "DB_TABLE" ||
                          !kafkaProfileReadyForJsonPaths
                        }
                        onChange={(e) =>
                          setDraft((d) => ({ ...d, useKafkaJsonPaths: e.target.checked }))
                        }
                        className="notification-event-source-kafka-path-as-field-m__checkbox"
                        aria-label="Подставлять json_path по структуре топика Kafka"
                      />
                      <Typography variant="Body2" component="span" className="notification-event-source-kafka-path-as-field-m__text">
                        Подставлять путь в JSON (json_path) по структуре топика Kafka при совпадении кода атрибута
                      </Typography>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}

            {draft.parameterSource === "KAFKA_TOPIC" ? (
              <div className="employee-card-params-row">
                <div
                  className="employee-card-param employee-card-param-span-two"
                  style={NB_EVENT_SOURCE_FIELD_PARAM_STYLE}
                >
                  <NbSimpleSelect
                    label="Топик Kafka (из настроек подключения)"
                    className="nb-simple-select--form-field"
                    size="m"
                    value={topicLabel}
                    onChange={() => {}}
                    options={kafkaTopicSelectOptions}
                    disabled
                    aria-label="Топик Kafka из настроек подключения"
                  />
                </div>
              </div>
            ) : null}

            {draft.parameterSource === "MANUAL" ? (
              <div className="employee-card-params-row">
                <div
                  className="employee-card-param employee-card-param-span-two"
                  style={NB_EVENT_SOURCE_FIELD_PARAM_STYLE}
                >
                  <Input
                    label="Поле — Тип события"
                    value={draft.eventTypeFieldName ?? ""}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, eventTypeFieldName: e.target.value }))
                    }
                    disabled={saving}
                    size="m"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="имя поля или путь в полезной нагрузке"
                    aria-label="Поле типа события"
                  />
                </div>
              </div>
            ) : draft.parameterSource === "DB_TABLE" || draft.parameterSource === "KAFKA_TOPIC" ? (
              <div className="employee-card-params-row">
                <div
                  className="employee-card-param employee-card-param-span-two"
                  style={NB_EVENT_SOURCE_FIELD_PARAM_STYLE}
                >
                  <NbSimpleSelect
                    label="Поле — Тип события"
                    className="nb-simple-select--form-field"
                    size="m"
                    value={draft.eventTypeFieldName}
                    onChange={(v) => setDraft((d) => ({ ...d, eventTypeFieldName: v }))}
                    options={eventTypeSelectOptions}
                    disabled={saving || fieldOptions.length === 0}
                    aria-label="Поле типа события"
                  />
                </div>
              </div>
            ) : null}

            <div className="employee-card-params-row">
              <div
                className="employee-card-param employee-card-param-span-two"
                style={NB_EVENT_SOURCE_FIELD_PARAM_STYLE}
              >
                <NbSimpleSelect
                  label="Справочник типов событий"
                  className="nb-simple-select--form-field"
                  size="m"
                  value={draft.eventTypesCatalogRef}
                  onChange={(v) => setDraft((d) => ({ ...d, eventTypesCatalogRef: v }))}
                  options={catalogSelectOptions}
                  disabled={saving}
                  aria-label="Справочник типов событий"
                />
              </div>
            </div>

            {exclusionsEditable ? (
              <div className="notification-event-source-exclusions-intro-below-fields">
                <div className="notification-dep-exclusions-intro">
                  <Typography variant="Body2-Medium" color="inherit" className="notification-dep-exclusions-intro-title">
                    Поля — исключения
                  </Typography>
                  <Typography variant="Body2" color="inherit" className="notification-dep-exclusions-intro-text">
                    Поле-исключение не может использоваться как прямой параметр события: его нельзя подставить в текст
                    шаблона в виде <code style={{ fontSize: "0.95em" }}>{"{{код}}"}</code>. Список отмеченных полей
                    хранится в отдельной таблице БД, связанной с этими настройками.
                  </Typography>
                </div>
              </div>
            ) : null}
          </div>

          {exclusionsEditable ? (
            <div className="notification-event-source-exclusions-scroll">
              <table className="employee-grid notification-dep-exclusions-grid">
                <tbody>
                  {exclusionListFields.length === 0 ? (
                    <tr>
                      <td colSpan={2}>
                        <GridTruncatedCell
                          displayText={
                            draft.parameterSource === "DB_TABLE"
                              ? "Укажите таблицу БД или дождитесь загрузки колонок."
                              : "Нет ключей из сообщений топика (проверьте топик и JSON в value)."
                          }
                        />
                      </td>
                    </tr>
                  ) : (
                    exclusionListFields.map((o) => {
                      const v = String(o.value ?? "").trim();
                      const checked = excludedFields.includes(v);
                      return (
                        <tr key={v}>
                          <td className="notification-dep-exclusions-checkbox-cell">
                            <Checkbox
                              checked={checked}
                              disabled={saving}
                              onChange={(e) => toggleExcluded(v, e.target.checked)}
                              aria-label={`Исключить поле ${v}`}
                            />
                          </td>
                          <td>
                            <GridTruncatedCell displayText={String(o.label ?? o.value ?? v)} />
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          ) : null}

          <div className="notification-event-source-footer-actions kafka-producer-actions">
            <Button
              type="button"
              variant="secondary"
              color="brand"
              size="m"
              onClick={() => void saveSettings()}
              disabled={saving || !canSave}
              startIcon={<IconCheck aria-hidden />}
            >
              {saving ? "Сохранение…" : "Сохранить"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              color="error"
              size="m"
              onClick={cancelEdit}
              disabled={saving}
              startIcon={<IconClose aria-hidden />}
            >
              Отменить
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
