import { Box, Button, Checkbox, Input, Tabs, Typography } from "@nlmk/ds-2.0";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDatabaseUi } from "../contexts/DatabaseUiContext.jsx";
import { IconCheck, IconClose, IconPlus, IconRefresh, IconTrash } from "./AppIcons";
import NbSimpleSelect from "./NbSimpleSelect.jsx";
import { NotificationAdditionalSettingsBlock } from "./NotificationAdditionalSettingsBlock.jsx";
import { NotificationEventParameterSourceSettingsBlock } from "./NotificationEventParameterSourceSettingsBlock.jsx";

const NEW_DB_PROFILE_TEMPLATE = {
  host: "localhost",
  port: 5432,
  database: "postgres",
  username: "",
  urlQuery: ""
};

const NEW_KAFKA_PROFILE_TEMPLATE = {
  bootstrapServers: "localhost:9092",
  topic: "events-topic",
  intervalSeconds: 10,
  eventsSchema: "public",
  eventsTable: "events",
  clientPropertiesText: ""
};

/**
 * Настройка сервиса: PostgreSQL, Kafka и приём событий по HTTP API (JSON на сервере).
 */
export default function ConnectionSettingsPage({
  apiBaseUrl,
  isDarkThemeEnabled = false,
  showSystemErrorToast = () => {},
  showSystemSuccessToast = () => {}
}) {
  const base = String(apiBaseUrl ?? "").replace(/\/$/, "");
  const { refreshDatabaseHostUi, databaseConnected, notificationSchemaReady } = useDatabaseUi();

  /* ——— БД ——— */
  const [dbLoading, setDbLoading] = useState(true);
  const [dbSaving, setDbSaving] = useState(false);
  const [dbTesting, setDbTesting] = useState(false);
  const [profiles, setProfiles] = useState([]);
  const [activeProfileId, setActiveProfileId] = useState("");
  const [profileName, setProfileName] = useState("");
  const [host, setHost] = useState("");
  const [port, setPort] = useState(5432);
  const [database, setDatabase] = useState("");
  const [urlQuery, setUrlQuery] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [passwordSet, setPasswordSet] = useState(false);
  const [jdbcUrlFallback, setJdbcUrlFallback] = useState("");
  const [standaloneDatasource, setStandaloneDatasource] = useState(false);
  const [schemaMigrating, setSchemaMigrating] = useState(false);
  const [localDsSaving, setLocalDsSaving] = useState(false);
  const [dbProfileNameModalMode, setDbProfileNameModalMode] = useState(null);
  const [dbProfileNameDraft, setDbProfileNameDraft] = useState("");
  const dbProfileNameInputRef = useRef(null);

  /* ——— Kafka ——— */
  const [kLoading, setKLoading] = useState(true);
  const [kSaving, setKSaving] = useState(false);
  const [kTesting, setKTesting] = useState(false);
  const [kProfiles, setKProfiles] = useState([]);
  const [kActiveId, setKActiveId] = useState("");
  const [kProfileName, setKProfileName] = useState("");
  const [kBootstrap, setKBootstrap] = useState("");
  const [kTopic, setKTopic] = useState("");
  const [kInterval, setKInterval] = useState(10);
  const [kSchema, setKSchema] = useState("public");
  const [kTable, setKTable] = useState("events");
  const [kClientPropsText, setKClientPropsText] = useState("");
  /** Мастер-переключатель вкладки Kafka: выкл — форма и «Сохранить» недоступны; смена флага — через подтверждение и автосохранение. */
  const [kEventsViaMessageBrokerEnabled, setKEventsViaMessageBrokerEnabled] = useState(true);
  /** Воркер событий (тот же JSON профилей Kafka; см. notification-event-worker). */
  const [kWorkerEnabled, setKWorkerEnabled] = useState(false);
  const [kWorkerGroup, setKWorkerGroup] = useState("");
  const [kWorkerEventPath, setKWorkerEventPath] = useState("");
  const [kProfileNameModalMode, setKProfileNameModalMode] = useState(null);
  const [kProfileNameDraft, setKProfileNameDraft] = useState("");
  const kProfileNameInputRef = useRef(null);
  /** Пусто = ок; иначе текст (например backend без эндпоинта Kafka). */
  const [kafkaLoadError, setKafkaLoadError] = useState("");
  const [pendingDbProfileActivate, setPendingDbProfileActivate] = useState(null);
  const [pendingKafkaProfileActivate, setPendingKafkaProfileActivate] = useState(null);
  const [pendingDbProfileDelete, setPendingDbProfileDelete] = useState(null);
  const [pendingKafkaProfileDelete, setPendingKafkaProfileDelete] = useState(null);
  /** Подтверждение смены «Получение событий через брокер» (до записи в JSON). */
  const [pendingKafkaBrokerToggle, setPendingKafkaBrokerToggle] = useState(null);
  /** ——— Приём по HTTP API ——— */
  const [apiLoading, setApiLoading] = useState(true);
  const [apiSaving, setApiSaving] = useState(false);
  const [apiLoadError, setApiLoadError] = useState("");
  const [apiIngestEnabled, setApiIngestEnabled] = useState(false);
  const [apiRelativePath, setApiRelativePath] = useState("/integration/incoming-events");
  const [apiKey, setApiKey] = useState("");
  const [apiKeySet, setApiKeySet] = useState(false);
  const [pendingApiIngestToggle, setPendingApiIngestToggle] = useState(null);
  /** Вкладки левой панели: БД / Kafka / API */
  const [connectionsTab, setConnectionsTab] = useState("db");
  /** Правая панель настроек (вкладки конструктора; пока одна) */
  const [settingsRightTab, setSettingsRightTab] = useState("eventParams");

  const applyDbResponse = useCallback((data) => {
    if (Array.isArray(data.profiles)) {
      setProfiles(data.profiles);
    }
    setActiveProfileId(String(data.activeProfileId ?? ""));
    setProfileName(String(data.profileName ?? ""));
    setHost(String(data.host ?? ""));
    const p = data.port;
    setPort(typeof p === "number" && Number.isFinite(p) ? p : Number.parseInt(String(p ?? "5432"), 10) || 5432);
    setDatabase(String(data.database ?? ""));
    setUrlQuery(String(data.urlQuery ?? ""));
    setUsername(String(data.username ?? ""));
    setPasswordSet(Boolean(data.passwordSet));
    setPassword("");
    setJdbcUrlFallback(typeof data.jdbcUrl === "string" ? data.jdbcUrl : "");
    setStandaloneDatasource(Boolean(data.standaloneDatasource));
  }, []);

  const applyKafkaResponse = useCallback((data) => {
    if (Array.isArray(data.profiles)) {
      setKProfiles(data.profiles);
    }
    setKActiveId(String(data.activeProfileId ?? ""));
    setKProfileName(String(data.profileName ?? ""));
    setKBootstrap(String(data.bootstrapServers ?? ""));
    setKTopic(String(data.topic ?? ""));
    const iv = data.intervalSeconds;
    setKInterval(typeof iv === "number" && Number.isFinite(iv) ? Math.max(1, iv) : Number.parseInt(String(iv ?? "10"), 10) || 10);
    setKSchema(String(data.eventsSchema ?? ""));
    setKTable(String(data.eventsTable ?? ""));
    setKClientPropsText(String(data.clientPropertiesText ?? ""));
    const evbRaw =
      data.eventsViaMessageBrokerEnabled ?? data.events_via_message_broker_enabled;
    setKEventsViaMessageBrokerEnabled(
      evbRaw === undefined || evbRaw === null
        ? true
        : evbRaw !== false &&
            evbRaw !== 0 &&
            String(evbRaw).trim().toLowerCase() !== "false" &&
            String(evbRaw).trim() !== "0"
    );
    const nw = data.notificationWorker;
    if (nw && typeof nw === "object") {
      setKWorkerEnabled(Boolean(nw.enabled));
      setKWorkerGroup(String(nw.consumerGroupId ?? ""));
      setKWorkerEventPath(String(nw.eventTypeJsonPath ?? ""));
    } else {
      setKWorkerEnabled(false);
      setKWorkerGroup("");
      setKWorkerEventPath("");
    }
  }, []);

  const applyApiIngestResponse = useCallback((data) => {
    const raw = data.apiIngestEnabled ?? data.api_ingest_enabled;
    setApiIngestEnabled(
      raw !== false &&
        raw !== 0 &&
        String(raw).trim().toLowerCase() !== "false" &&
        String(raw).trim() !== "0" &&
        Boolean(raw)
    );
    const rp = String(data.relativePath ?? data.relative_path ?? "").trim();
    setApiRelativePath(rp || "/integration/incoming-events");
    setApiKeySet(Boolean(data.apiKeySet ?? data.api_key_set));
    setApiKey("");
  }, []);

  const loadDb = useCallback(async () => {
    setDbLoading(true);
    try {
      const res = await fetch(`${base}/database-settings`, { method: "GET" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        throw new Error(data.error || `Ошибка ${res.status}`);
      }
      applyDbResponse(data);
      void refreshDatabaseHostUi();
    } catch (e) {
      showSystemErrorToast(e instanceof Error ? e.message : String(e));
    } finally {
      setDbLoading(false);
    }
  }, [base, showSystemErrorToast, applyDbResponse, refreshDatabaseHostUi]);

  const loadKafka = useCallback(async () => {
    setKLoading(true);
    setKafkaLoadError("");
    try {
      const res = await fetch(`${base}/kafka-connection-settings`, { method: "GET" });
      const data = await res.json().catch(() => ({}));
      if (res.status === 404) {
        setKafkaLoadError(
          "API профилей Kafka не найден (HTTP 404). Пересоберите и перезапустите backend (эндпоинт GET /api/kafka-connection-settings или /api/admin/kafka-connection-settings)."
        );
        return;
      }
      if (!res.ok || data.ok === false) {
        throw new Error(
          typeof data.error === "string" && data.error.trim()
            ? data.error
            : data.message || `Ошибка ${res.status}`
        );
      }
      applyKafkaResponse(data);
    } catch (e) {
      showSystemErrorToast(e instanceof Error ? e.message : String(e));
    } finally {
      setKLoading(false);
    }
  }, [base, showSystemErrorToast, applyKafkaResponse]);

  const loadApiIngest = useCallback(async () => {
    setApiLoading(true);
    setApiLoadError("");
    try {
      const res = await fetch(`${base}/api-ingest-settings`, { method: "GET" });
      const data = await res.json().catch(() => ({}));
      if (res.status === 404) {
        setApiLoadError(
          "API настроек приёма по HTTP не найден (HTTP 404). Пересоберите и перезапустите Notification Builder."
        );
        return;
      }
      if (!res.ok || data.ok === false) {
        throw new Error(
          typeof data.error === "string" && data.error.trim()
            ? data.error
            : data.message || `Ошибка ${res.status}`
        );
      }
      applyApiIngestResponse(data);
    } catch (e) {
      showSystemErrorToast(e instanceof Error ? e.message : String(e));
    } finally {
      setApiLoading(false);
    }
  }, [base, showSystemErrorToast, applyApiIngestResponse]);

  useEffect(() => {
    void loadDb();
    void loadKafka();
    void loadApiIngest();
  }, [loadDb, loadKafka, loadApiIngest]);

  const buildDbPayload = () => {
    const body = {
      profileName: profileName.trim(),
      host: host.trim(),
      port,
      database: database.trim(),
      username: username.trim()
    };
    const q = urlQuery.trim();
    if (q !== "") {
      body.urlQuery = q;
    }
    if (password.trim() !== "") {
      body.password = password;
    }
    return body;
  };

  const buildKafkaPayload = () => ({
    eventsViaMessageBrokerEnabled: kEventsViaMessageBrokerEnabled,
    profileName: kProfileName.trim(),
    bootstrapServers: kBootstrap.trim(),
    topic: kTopic.trim(),
    intervalSeconds: Math.max(1, kInterval),
    eventsSchema: kSchema.trim(),
    eventsTable: kTable.trim(),
    clientPropertiesText: kClientPropsText,
    notificationWorker: {
      enabled: kWorkerEnabled,
      consumerGroupId: kWorkerGroup.trim(),
      eventTypeJsonPath: kWorkerEventPath.trim()
    }
  });

  const buildApiIngestPayload = () => {
    const body = {
      apiIngestEnabled,
      relativePath: apiRelativePath.trim() || "/integration/incoming-events"
    };
    if (apiKey.trim() !== "") {
      body.apiKey = apiKey.trim();
    }
    return body;
  };

  const apiIngestPostUrlHint = useMemo(() => {
    const path = (apiRelativePath.trim() || "/integration/incoming-events").startsWith("/")
      ? apiRelativePath.trim() || "/integration/incoming-events"
      : `/${apiRelativePath.trim()}`;
    if (typeof window === "undefined" || !window.location?.origin) {
      return path;
    }
    return `${window.location.origin.replace(/\/$/, "")}${path}`;
  }, [apiRelativePath]);

  const kafkaConnectionTestPayload = useMemo(
    () => ({
      profileName: kProfileName.trim(),
      bootstrapServers: kBootstrap.trim(),
      topic: kTopic.trim(),
      intervalSeconds: Math.max(1, kInterval),
      eventsSchema: kSchema.trim(),
      eventsTable: kTable.trim(),
      clientPropertiesText: kClientPropsText
    }),
    [kProfileName, kBootstrap, kTopic, kInterval, kSchema, kTable, kClientPropsText]
  );

  /** Активный профиль Kafka загружен без фатальной ошибки API — для опции путей JSON из топика. */
  const kafkaProfileReadyForJsonPaths = useMemo(
    () =>
      kEventsViaMessageBrokerEnabled &&
      !kLoading &&
      !kafkaLoadError &&
      Boolean(String(kActiveId ?? "").trim()),
    [kEventsViaMessageBrokerEnabled, kLoading, kafkaLoadError, kActiveId]
  );

  const dbBusy = dbLoading || dbSaving || dbTesting;
  const kBusy = kLoading || kSaving || kTesting;
  const kFormDisabled = kBusy || Boolean(kafkaLoadError);
  /** Поля и кнопки Kafka, кроме мастер-чекбокса и сохранения профиля. */
  const kKafkaBrokerConfirmOpen = pendingKafkaBrokerToggle !== null;
  const kKafkaModuleLocked = kFormDisabled || !kEventsViaMessageBrokerEnabled;
  /** Во время диалога подтверждения брокера — все поля и кнопки Kafka, кроме действий в модалке. */
  const kKafkaFormInteractionsLocked = kKafkaModuleLocked || kKafkaBrokerConfirmOpen;
  const apiBusy = apiLoading || apiSaving;
  const apiFormDisabled = apiBusy || Boolean(apiLoadError);
  const apiIngestConfirmOpen = pendingApiIngestToggle !== null;
  const apiModuleLocked = apiFormDisabled || !apiIngestEnabled;
  const apiFormInteractionsLocked = apiModuleLocked || apiIngestConfirmOpen;
  const canDeleteDb = profiles.length > 1 && Boolean(activeProfileId);
  /** NB по умолчанию: один DataSource из spring.datasource / env; мутации профилей не поддерживаются. */
  const dbStandalone = standaloneDatasource;
  const canDeleteK = kProfiles.length > 1 && Boolean(kActiveId);

  const saveApiIngestConnectionBody = useCallback(
    async (body) => {
      setApiSaving(true);
      try {
        const res = await fetch(`${base}/api-ingest-settings`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body)
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.ok === false) {
          throw new Error(
            typeof data.error === "string" && data.error.trim()
              ? data.error
              : data.message || `Ошибка ${res.status}`
          );
        }
        showSystemSuccessToast(
          typeof data.message === "string" && data.message.trim() ? data.message : "Сохранено"
        );
        applyApiIngestResponse(data);
      } catch (e) {
        showSystemErrorToast(e instanceof Error ? e.message : String(e));
      } finally {
        setApiSaving(false);
      }
    },
    [base, applyApiIngestResponse, showSystemErrorToast, showSystemSuccessToast]
  );

  const handleApiIngestSave = async () => {
    await saveApiIngestConnectionBody(buildApiIngestPayload());
  };

  const confirmApiIngestToggle = async () => {
    const pending = pendingApiIngestToggle;
    if (!pending) {
      return;
    }
    setPendingApiIngestToggle(null);
    await saveApiIngestConnectionBody({
      ...buildApiIngestPayload(),
      apiIngestEnabled: pending.nextEnabled
    });
  };

  const handleDbActivate = async (profileId) => {
    if (!profileId) {
      return;
    }
    setDbSaving(true);
    try {
      const res = await fetch(`${base}/database-settings/activate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profileId })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        throw new Error(data.error || `Ошибка ${res.status}`);
      }
      showSystemSuccessToast(typeof data.message === "string" ? data.message : "Профиль применён");
      applyDbResponse(data);
      void refreshDatabaseHostUi();
    } catch (e) {
      showSystemErrorToast(e instanceof Error ? e.message : String(e));
    } finally {
      setDbSaving(false);
    }
  };

  const handleSchemaMigrate = async () => {
    setSchemaMigrating(true);
    try {
      const res = await fetch(`${base}/notification-builder/schema-migrate`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        throw new Error(
          typeof data.error === "string" && data.error.trim() ? data.error : `Ошибка ${res.status}`
        );
      }
      showSystemSuccessToast(typeof data.message === "string" ? data.message : "Схема обновлена");
      await refreshDatabaseHostUi();
    } catch (e) {
      showSystemErrorToast(e instanceof Error ? e.message : String(e));
    } finally {
      setSchemaMigrating(false);
    }
  };

  const handleSaveLocalDatasourceFile = async () => {
    setLocalDsSaving(true);
    try {
      const res = await fetch(`${base}/notification-builder/local-datasource-config`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildDbPayload())
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 501) {
        throw new Error(
          typeof data.error === "string" && data.error.trim()
            ? data.error
            : "Недоступно в текущем режиме процесса"
        );
      }
      if (!res.ok || data.ok === false) {
        throw new Error(
          typeof data.error === "string" && data.error.trim() ? data.error : `Ошибка ${res.status}`
        );
      }
      const msg =
        typeof data.message === "string" && data.message.trim()
          ? data.message
          : typeof data.path === "string"
            ? `Записано: ${data.path}`
            : "Файл сохранён";
      showSystemSuccessToast(msg);
    } catch (e) {
      showSystemErrorToast(e instanceof Error ? e.message : String(e));
    } finally {
      setLocalDsSaving(false);
    }
  };

  const handleDbTest = async () => {
    setDbTesting(true);
    try {
      const body = { ...buildDbPayload(), profileId: activeProfileId };
      const res = await fetch(`${base}/database-settings/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        throw new Error(data.error || `Ошибка ${res.status}`);
      }
      showSystemSuccessToast(typeof data.message === "string" ? data.message : "Подключение успешно");
    } catch (e) {
      showSystemErrorToast(e instanceof Error ? e.message : String(e));
    } finally {
      setDbTesting(false);
    }
  };

  const handleDbSave = async () => {
    setDbSaving(true);
    try {
      const res = await fetch(`${base}/database-settings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildDbPayload())
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        throw new Error(data.error || `Ошибка ${res.status}`);
      }
      showSystemSuccessToast(typeof data.message === "string" ? data.message : "Сохранено");
      applyDbResponse(data);
      void refreshDatabaseHostUi();
    } catch (e) {
      showSystemErrorToast(e instanceof Error ? e.message : String(e));
    } finally {
      setDbSaving(false);
    }
  };

  const closeDbModal = useCallback(() => {
    if (dbLoading || dbSaving) {
      return;
    }
    setDbProfileNameModalMode(null);
    setDbProfileNameDraft("");
  }, [dbLoading, dbSaving]);

  const submitDbModal = async () => {
    if (dbStandalone) {
      showSystemErrorToast(
        "Подключение к БД задаётся spring.datasource / переменными окружения процесса; смена профилей из UI недоступна."
      );
      return;
    }
    const trimmed = dbProfileNameDraft.trim();
    if (!trimmed) {
      showSystemErrorToast("Укажите наименование");
      return;
    }
    setDbSaving(true);
    try {
      const body =
        dbProfileNameModalMode === "new"
          ? { ...NEW_DB_PROFILE_TEMPLATE, profileName: trimmed }
          : { ...buildDbPayload(), profileName: trimmed };
      const res = await fetch(`${base}/database-settings/save-as`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        throw new Error(data.error || `Ошибка ${res.status}`);
      }
      showSystemSuccessToast(typeof data.message === "string" ? data.message : "Профиль создан");
      applyDbResponse(data);
      setDbProfileNameModalMode(null);
      setDbProfileNameDraft("");
      void refreshDatabaseHostUi();
    } catch (e) {
      showSystemErrorToast(e instanceof Error ? e.message : String(e));
    } finally {
      setDbSaving(false);
    }
  };

  const confirmDbProfileDelete = async () => {
    if (!activeProfileId || profiles.length <= 1 || !pendingDbProfileDelete) {
      setPendingDbProfileDelete(null);
      return;
    }
    const deletedLabel = pendingDbProfileDelete.label;
    setPendingDbProfileDelete(null);
    setDbSaving(true);
    try {
      const res = await fetch(
        `${base}/database-settings/profiles/${encodeURIComponent(activeProfileId)}`,
        { method: "DELETE" }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        throw new Error(data.error || `Ошибка ${res.status}`);
      }
      const serverMsg = typeof data.message === "string" ? data.message.trim() : "";
      showSystemSuccessToast(serverMsg || `Профиль «${deletedLabel}» удалён`);
      applyDbResponse(data);
      void refreshDatabaseHostUi();
    } catch (e) {
      showSystemErrorToast(e instanceof Error ? e.message : String(e));
    } finally {
      setDbSaving(false);
    }
  };

  const handleKActivate = async (profileId) => {
    if (!profileId) {
      return;
    }
    setKSaving(true);
    try {
      const res = await fetch(`${base}/kafka-connection-settings/activate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profileId })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        throw new Error(data.error || `Ошибка ${res.status}`);
      }
      showSystemSuccessToast(typeof data.message === "string" ? data.message : "Профиль применён");
      applyKafkaResponse(data);
    } catch (e) {
      showSystemErrorToast(e instanceof Error ? e.message : String(e));
    } finally {
      setKSaving(false);
    }
  };

  const handleKTest = async () => {
    setKTesting(true);
    try {
      const body = { ...buildKafkaPayload(), profileId: kActiveId };
      const res = await fetch(`${base}/kafka-connection-settings/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        throw new Error(data.error || `Ошибка ${res.status}`);
      }
      showSystemSuccessToast(typeof data.message === "string" ? data.message : "Доступ к топику подтверждён");
    } catch (e) {
      showSystemErrorToast(e instanceof Error ? e.message : String(e));
    } finally {
      setKTesting(false);
    }
  };

  const saveKafkaConnectionBody = useCallback(
    async (body) => {
      setKSaving(true);
      try {
        const res = await fetch(`${base}/kafka-connection-settings`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body)
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.ok === false) {
          throw new Error(data.error || `Ошибка ${res.status}`);
        }
        showSystemSuccessToast(typeof data.message === "string" ? data.message : "Сохранено");
        applyKafkaResponse(data);
      } catch (e) {
        showSystemErrorToast(e instanceof Error ? e.message : String(e));
      } finally {
        setKSaving(false);
      }
    },
    [base, applyKafkaResponse, showSystemErrorToast, showSystemSuccessToast]
  );

  const handleKSave = async () => {
    await saveKafkaConnectionBody(buildKafkaPayload());
  };

  const confirmKafkaBrokerToggle = async () => {
    const pending = pendingKafkaBrokerToggle;
    if (!pending) {
      return;
    }
    setPendingKafkaBrokerToggle(null);
    await saveKafkaConnectionBody({
      ...buildKafkaPayload(),
      eventsViaMessageBrokerEnabled: pending.nextEnabled
    });
  };

  const closeKModal = useCallback(() => {
    if (kLoading || kSaving) {
      return;
    }
    setKProfileNameModalMode(null);
    setKProfileNameDraft("");
  }, [kLoading, kSaving]);

  const submitKModal = async () => {
    const trimmed = kProfileNameDraft.trim();
    if (!trimmed) {
      showSystemErrorToast("Укажите наименование");
      return;
    }
    setKSaving(true);
    try {
      const body =
        kProfileNameModalMode === "new"
          ? { ...NEW_KAFKA_PROFILE_TEMPLATE, profileName: trimmed }
          : { ...buildKafkaPayload(), profileName: trimmed };
      const res = await fetch(`${base}/kafka-connection-settings/save-as`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        throw new Error(data.error || `Ошибка ${res.status}`);
      }
      showSystemSuccessToast(typeof data.message === "string" ? data.message : "Профиль создан");
      applyKafkaResponse(data);
      setKProfileNameModalMode(null);
      setKProfileNameDraft("");
    } catch (e) {
      showSystemErrorToast(e instanceof Error ? e.message : String(e));
    } finally {
      setKSaving(false);
    }
  };

  const confirmKafkaProfileDelete = async () => {
    if (!kActiveId || kProfiles.length <= 1 || !pendingKafkaProfileDelete) {
      setPendingKafkaProfileDelete(null);
      return;
    }
    const deletedLabel = pendingKafkaProfileDelete.label;
    setPendingKafkaProfileDelete(null);
    setKSaving(true);
    try {
      const res = await fetch(
        `${base}/kafka-connection-settings/profiles/${encodeURIComponent(kActiveId)}`,
        { method: "DELETE" }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        throw new Error(data.error || `Ошибка ${res.status}`);
      }
      const serverMsg = typeof data.message === "string" ? data.message.trim() : "";
      showSystemSuccessToast(serverMsg || `Профиль «${deletedLabel}» удалён`);
      applyKafkaResponse(data);
    } catch (e) {
      showSystemErrorToast(e instanceof Error ? e.message : String(e));
    } finally {
      setKSaving(false);
    }
  };

  useEffect(() => {
    if (!dbProfileNameModalMode) {
      return;
    }
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        closeDbModal();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [dbProfileNameModalMode, closeDbModal]);

  useEffect(() => {
    if (dbProfileNameModalMode && dbProfileNameInputRef.current) {
      dbProfileNameInputRef.current.focus();
    }
  }, [dbProfileNameModalMode]);

  useEffect(() => {
    if (!kProfileNameModalMode) {
      return;
    }
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        closeKModal();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [kProfileNameModalMode, closeKModal]);

  useEffect(() => {
    if (kProfileNameModalMode && kProfileNameInputRef.current) {
      kProfileNameInputRef.current.focus();
    }
  }, [kProfileNameModalMode]);

  const anyConfirmModalOpen =
    pendingDbProfileActivate !== null ||
    pendingKafkaProfileActivate !== null ||
    pendingDbProfileDelete !== null ||
    pendingKafkaProfileDelete !== null ||
    pendingKafkaBrokerToggle !== null ||
    pendingApiIngestToggle !== null;

  useEffect(() => {
    if (!anyConfirmModalOpen) {
      return undefined;
    }
    const onKeyDown = (event) => {
      if (event.key !== "Escape" || dbSaving || kSaving || apiSaving) {
        return;
      }
      setPendingDbProfileActivate(null);
      setPendingKafkaProfileActivate(null);
      setPendingDbProfileDelete(null);
      setPendingKafkaProfileDelete(null);
      setPendingKafkaBrokerToggle(null);
      setPendingApiIngestToggle(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [anyConfirmModalOpen, dbSaving, kSaving, apiSaving]);

  const dbModalBusy = dbSaving && dbProfileNameModalMode !== null;
  const kModalBusy = kSaving && kProfileNameModalMode !== null;

  const dbProfileOptions = useMemo(
    () =>
      profiles.map((p) => ({
        value: p.id,
        label: String(p.name ?? "").trim() || p.id
      })),
    [profiles]
  );

  const kafkaProfileOptions = useMemo(
    () =>
      kProfiles.map((p) => ({
        value: p.id,
        label: String(p.name ?? "").trim() || p.id
      })),
    [kProfiles]
  );

  const kafkaTopicDisplay = useMemo(() => {
    const t = String(kTopic ?? "").trim();
    return t || undefined;
  }, [kTopic]);

  const connectionModuleBoxProps = {
    display: "flex",
    flexDirection: "column",
    alignItems: "stretch",
    gap: 16,
    p: 24,
    width: "100%",
    borderRadius: 4,
    background: isDarkThemeEnabled ? "var(--steel-30)" : "var(--steel-10)",
    border: isDarkThemeEnabled ? "1px solid var(--modal-border)" : "1px solid var(--unique-divider)"
  };

  return (
    <div
      className={`kafka-event-producer-page list-content-layout report-settings-layout connection-settings-page-root${isDarkThemeEnabled ? " dark" : ""}`}
    >
      {dbProfileNameModalMode ? (
        <div
          className={`modal-overlay${isDarkThemeEnabled ? " modal-theme-dark" : ""}`}
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !dbModalBusy) {
              closeDbModal();
            }
          }}
        >
          <div
            className="modal organization-structure-editor-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="db-profile-name-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id="db-profile-name-modal-title" className="organization-structure-editor-modal-title">
              {dbProfileNameModalMode === "new" ? "Новый профиль БД" : "Новый профиль подключения БД"}
            </h3>
            <p className="result-message" style={{ margin: 0, fontSize: "13px", opacity: 0.9 }}>
              {dbStandalone
                ? "В режиме standalone новые профили БД не создаются — подключение задаётся конфигурацией процесса."
                : dbProfileNameModalMode === "new"
                  ? "Параметры шаблона: localhost, порт 5432, база postgres — после создания их можно изменить."
                  : "Копия текущих параметров подключения к БД."}
            </p>
            <form
              className="organization-structure-editor-modal-fields"
              style={{ marginBottom: 0 }}
              onSubmit={(e) => {
                e.preventDefault();
                void submitDbModal();
              }}
            >
              <Input
                inputRef={dbProfileNameInputRef}
                label="Наименование"
                value={dbProfileNameDraft}
                disabled={dbModalBusy}
                onChange={(e) => setDbProfileNameDraft(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                placeholder="например, Прод / Тест / Локально"
                size="m"
              />
              <div className="confirm-actions" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
                <Button
                  type="submit"
                  variant="primary"
                  color="brand"
                  size="m"
                  disabled={dbModalBusy || dbLoading || dbStandalone}
                  startIcon={<IconCheck aria-hidden />}
                >
                  {dbModalBusy ? "Сохранение…" : "Сохранить"}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  color="grey"
                  size="m"
                  disabled={dbModalBusy}
                  onClick={closeDbModal}
                  startIcon={<IconClose aria-hidden />}
                >
                  Отмена
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {kProfileNameModalMode ? (
        <div
          className={`modal-overlay${isDarkThemeEnabled ? " modal-theme-dark" : ""}`}
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !kModalBusy) {
              closeKModal();
            }
          }}
        >
          <div
            className="modal organization-structure-editor-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="kafka-profile-name-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id="kafka-profile-name-modal-title" className="organization-structure-editor-modal-title">
              {kProfileNameModalMode === "new" ? "Новый профиль Kafka" : "Новый профиль подключения Kafka"}
            </h3>
            <p className="result-message" style={{ margin: 0, fontSize: "13px", opacity: 0.9 }}>
              {kProfileNameModalMode === "new"
                ? "Шаблон: localhost:9092, топик events-topic."
                : "Копия текущих параметров Kafka."}
            </p>
            <form
              className="organization-structure-editor-modal-fields"
              style={{ marginBottom: 0 }}
              onSubmit={(e) => {
                e.preventDefault();
                void submitKModal();
              }}
            >
              <Input
                inputRef={kProfileNameInputRef}
                label="Наименование"
                value={kProfileNameDraft}
                disabled={kModalBusy}
                onChange={(e) => setKProfileNameDraft(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                size="m"
              />
              <div className="confirm-actions" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
                <Button
                  type="submit"
                  variant="primary"
                  color="brand"
                  size="m"
                  disabled={kModalBusy || kLoading}
                  startIcon={<IconCheck aria-hidden />}
                >
                  {kModalBusy ? "Сохранение…" : "Сохранить"}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  color="grey"
                  size="m"
                  disabled={kModalBusy}
                  onClick={closeKModal}
                  startIcon={<IconClose aria-hidden />}
                >
                  Отмена
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {pendingDbProfileActivate ? (
        <div
          className={`modal-overlay${isDarkThemeEnabled ? " modal-theme-dark" : ""}`}
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !dbSaving) {
              setPendingDbProfileActivate(null);
            }
          }}
        >
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="db-profile-activate-confirm-title"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="result-message" id="db-profile-activate-confirm-title">
              Подключить профиль «{pendingDbProfileActivate.label}» к базе данных?
            </p>
            <div className="confirm-actions" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
              <Button
                type="button"
                variant="primary"
                color="brand"
                size="m"
                disabled={dbSaving}
                onClick={() => {
                  const { profileId } = pendingDbProfileActivate;
                  setPendingDbProfileActivate(null);
                  void handleDbActivate(profileId);
                }}
                startIcon={<IconCheck aria-hidden />}
              >
                Да
              </Button>
              <Button
                type="button"
                variant="secondary"
                color="grey"
                size="m"
                disabled={dbSaving}
                onClick={() => setPendingDbProfileActivate(null)}
                startIcon={<IconClose aria-hidden />}
              >
                Нет
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {pendingKafkaProfileActivate ? (
        <div
          className={`modal-overlay${isDarkThemeEnabled ? " modal-theme-dark" : ""}`}
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !kSaving) {
              setPendingKafkaProfileActivate(null);
            }
          }}
        >
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="kafka-profile-activate-confirm-title"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="result-message" id="kafka-profile-activate-confirm-title">
              Подключить профиль «{pendingKafkaProfileActivate.label}» к Kafka?
            </p>
            <div className="confirm-actions" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
              <Button
                type="button"
                variant="primary"
                color="brand"
                size="m"
                disabled={kSaving}
                onClick={() => {
                  const { profileId } = pendingKafkaProfileActivate;
                  setPendingKafkaProfileActivate(null);
                  void handleKActivate(profileId);
                }}
                startIcon={<IconCheck aria-hidden />}
              >
                Да
              </Button>
              <Button
                type="button"
                variant="secondary"
                color="grey"
                size="m"
                disabled={kSaving}
                onClick={() => setPendingKafkaProfileActivate(null)}
                startIcon={<IconClose aria-hidden />}
              >
                Нет
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {pendingDbProfileDelete ? (
        <div
          className={`modal-overlay${isDarkThemeEnabled ? " modal-theme-dark" : ""}`}
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !dbSaving) {
              setPendingDbProfileDelete(null);
            }
          }}
        >
          <div className="modal" role="dialog" aria-modal="true" aria-label="Удаление профиля БД" onClick={(e) => e.stopPropagation()}>
            <p className="result-message">Удалить профиль «{pendingDbProfileDelete.label}»?</p>
            <p className="result-message">Подтвердите удаление профиля подключения к базе данных. Восстановить его будет нельзя.</p>
            <div className="confirm-actions" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
              <Button
                type="button"
                variant="primary"
                color="error"
                size="m"
                disabled={dbSaving}
                onClick={() => void confirmDbProfileDelete()}
                startIcon={<IconCheck aria-hidden />}
              >
                Да, удалить
              </Button>
              <Button
                type="button"
                variant="secondary"
                color="grey"
                size="m"
                disabled={dbSaving}
                onClick={() => setPendingDbProfileDelete(null)}
                startIcon={<IconClose aria-hidden />}
              >
                Нет
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {pendingKafkaProfileDelete ? (
        <div
          className={`modal-overlay${isDarkThemeEnabled ? " modal-theme-dark" : ""}`}
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !kSaving) {
              setPendingKafkaProfileDelete(null);
            }
          }}
        >
          <div className="modal" role="dialog" aria-modal="true" aria-label="Удаление профиля Kafka" onClick={(e) => e.stopPropagation()}>
            <p className="result-message">Удалить профиль «{pendingKafkaProfileDelete.label}»?</p>
            <p className="result-message">Подтвердите удаление профиля подключения к Kafka. Восстановить его будет нельзя.</p>
            <div className="confirm-actions" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
              <Button
                type="button"
                variant="primary"
                color="error"
                size="m"
                disabled={kSaving}
                onClick={() => void confirmKafkaProfileDelete()}
                startIcon={<IconCheck aria-hidden />}
              >
                Да, удалить
              </Button>
              <Button
                type="button"
                variant="secondary"
                color="grey"
                size="m"
                disabled={kSaving}
                onClick={() => setPendingKafkaProfileDelete(null)}
                startIcon={<IconClose aria-hidden />}
              >
                Нет
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {pendingKafkaBrokerToggle ? (
        <div
          className={`modal-overlay${isDarkThemeEnabled ? " modal-theme-dark" : ""}`}
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !kSaving) {
              setPendingKafkaBrokerToggle(null);
            }
          }}
        >
          <div
            className="modal connection-settings-kafka-broker-toggle-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="kafka-broker-toggle-confirm-title"
            onClick={(e) => e.stopPropagation()}
          >
            <Typography variant="Body2-Medium" id="kafka-broker-toggle-confirm-title" style={{ margin: 0 }}>
              {pendingKafkaBrokerToggle.nextEnabled
                ? "Включить получение событий через брокер сообщений?"
                : "Выключить получение событий через брокер сообщений?"}
            </Typography>
            <Typography variant="Body2" color="inherit" style={{ margin: "12px 0 0" }}>
              {pendingKafkaBrokerToggle.nextEnabled
                ? "После подтверждения настройка будет сразу записана в файл профилей Kafka. Поля формы станут доступны для изменения."
                : "После подтверждения настройка будет сразу записана в файл профилей Kafka. Если источник параметров был «Топик Kafka», он будет переведён на «Ручную настройку» и сохранён в БД."}
            </Typography>
            <div className="confirm-actions" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 16 }}>
              <Button
                type="button"
                variant="primary"
                color="brand"
                size="m"
                disabled={kSaving}
                onClick={() => void confirmKafkaBrokerToggle()}
                startIcon={<IconCheck aria-hidden />}
              >
                {kSaving ? "Сохранение…" : "Подтвердить"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                color="grey"
                size="m"
                disabled={kSaving}
                onClick={() => setPendingKafkaBrokerToggle(null)}
                startIcon={<IconClose aria-hidden />}
              >
                Отмена
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {pendingApiIngestToggle ? (
        <div
          className={`modal-overlay${isDarkThemeEnabled ? " modal-theme-dark" : ""}`}
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !apiSaving) {
              setPendingApiIngestToggle(null);
            }
          }}
        >
          <div
            className="modal connection-settings-api-ingest-toggle-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="api-ingest-toggle-confirm-title"
            onClick={(e) => e.stopPropagation()}
          >
            <Typography variant="Body2-Medium" id="api-ingest-toggle-confirm-title" style={{ margin: 0 }}>
              {pendingApiIngestToggle.nextEnabled
                ? "Включить приём событий по HTTP API?"
                : "Выключить приём событий по HTTP API?"}
            </Typography>
            <Typography variant="Body2" color="inherit" style={{ margin: "12px 0 0" }}>
              {pendingApiIngestToggle.nextEnabled
                ? "После подтверждения настройка будет записана в файл на диске. Убедитесь, что указан корректный путь URI и при необходимости секрет X-Api-Key."
                : "После подтверждения настройка будет записана в файл на диске. Форма параметров API станет недоступна до повторного включения."}
            </Typography>
            <div className="confirm-actions" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 16 }}>
              <Button
                type="button"
                variant="primary"
                color="brand"
                size="m"
                disabled={apiSaving}
                onClick={() => void confirmApiIngestToggle()}
                startIcon={<IconCheck aria-hidden />}
              >
                {apiSaving ? "Сохранение…" : "Подтвердить"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                color="grey"
                size="m"
                disabled={apiSaving}
                onClick={() => setPendingApiIngestToggle(null)}
                startIcon={<IconClose aria-hidden />}
              >
                Отмена
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      <div className="list-content-main connection-settings-main">
        <div className="connection-settings-two-panes">
          <div className="connection-settings-pane-connections">
            <div className="connection-settings-connections-tabs-shell">
              <Tabs className="connection-settings-connections-tabs">
                <Tabs.Tab
                  label="Подключение к БД"
                  active={connectionsTab === "db"}
                  onClick={() => setConnectionsTab("db")}
                />
                <Tabs.Tab
                  label="Подключение к Kafka"
                  active={connectionsTab === "kafka"}
                  onClick={() => setConnectionsTab("kafka")}
                />
                <Tabs.Tab
                  label="Подключение через API"
                  active={connectionsTab === "api"}
                  onClick={() => setConnectionsTab("api")}
                />
              </Tabs>
              <div className="connection-settings-tab-panel">
                {connectionsTab === "db" ? (
          <Box
            {...connectionModuleBoxProps}
            className="kafka-producer-settings-section connection-settings-column-section connection-settings-column-db connection-settings-ds-module"
            data-testid="connection-settings-db-module"
          >
            {databaseConnected && !notificationSchemaReady ? (
              <div className="connection-settings-schema-migrate-banner">
                <Typography variant="Body2" color="inherit" component="div" className="connection-settings-schema-migrate-banner-text">
                  Схема данных конструктора отсутствует или ниже ревизии этого приложения. Можно выполнить
                  идемпотентный скрипт создания таблиц в текущей БД.
                </Typography>
                <div className="connection-settings-schema-migrate-banner-actions">
                  <Button
                    type="button"
                    variant="primary"
                    color="brand"
                    size="m"
                    disabled={schemaMigrating}
                    onClick={() => void handleSchemaMigrate()}
                  >
                    {schemaMigrating ? "Выполняется…" : "Создать / актуализировать структуру"}
                  </Button>
                </div>
              </div>
            ) : null}
            <div className="connection-settings-module-body">
            {jdbcUrlFallback ? (
              <p className="result-message" style={{ margin: 0, color: "var(--warning-text, #a60)" }}>
                Не удалось разобрать JDBC URL. Укажите поля ниже. Исходная строка:{" "}
                <code style={{ wordBreak: "break-all" }}>{jdbcUrlFallback}</code>
              </p>
            ) : null}

            <div className="employee-card-params kafka-producer-settings-params" style={{ marginTop: 0 }}>
              <div className="employee-card-params-row kafka-producer-settings-row">
                <div className="employee-card-param" style={{ flex: 1, minWidth: "min(100%, 320px)" }}>
                  <NbSimpleSelect
                    label="Профиль подключения"
                    className="nb-simple-select--form-field"
                    value={activeProfileId}
                    disabled={dbBusy || profiles.length === 0 || dbStandalone}
                    options={dbProfileOptions}
                    onChange={(newId) => {
                      if (!newId || newId === activeProfileId) {
                        return;
                      }
                      const p = profiles.find((x) => x.id === newId);
                      const lbl = p ? String(p.name ?? "").trim() || newId : newId;
                      setPendingDbProfileActivate({ profileId: newId, label: lbl });
                    }}
                  />
                </div>
              </div>
              <div className="employee-card-params-row kafka-producer-settings-row">
                <div className="employee-card-param" style={{ flex: 1, minWidth: "min(100%, 420px)" }}>
                  <Input
                    label="Наименование подключения"
                    value={profileName}
                    disabled={dbBusy || dbStandalone}
                    onChange={(e) => setProfileName(e.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                    size="m"
                  />
                </div>
              </div>
              <div className="employee-card-params-row kafka-producer-settings-row">
                <div className="employee-card-param" style={{ flex: 1, minWidth: "min(100%, 240px)" }}>
                  <Input
                    label="Хост"
                    value={host}
                    disabled={dbBusy}
                    onChange={(e) => setHost(e.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="localhost"
                    size="m"
                  />
                </div>
                <div className="employee-card-param" style={{ flex: "0 0 120px", minWidth: "100px" }}>
                  <Input
                    label="Порт"
                    type="number"
                    min={1}
                    max={65535}
                    value={String(Number.isFinite(port) ? port : 5432)}
                    disabled={dbBusy}
                    onChange={(e) => {
                      const n = Number.parseInt(String(e.target.value ?? ""), 10);
                      setPort(Number.isFinite(n) ? n : 5432);
                    }}
                    size="m"
                  />
                </div>
              </div>
              <div className="employee-card-params-row kafka-producer-settings-row">
                <div className="employee-card-param" style={{ flex: 1, minWidth: "min(100%, 420px)" }}>
                  <Input
                    label="Имя базы данных"
                    value={database}
                    disabled={dbBusy}
                    onChange={(e) => setDatabase(e.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                    size="m"
                  />
                </div>
              </div>
              <div className="employee-card-params-row kafka-producer-settings-row">
                <div className="employee-card-param" style={{ flex: 1, minWidth: "min(100%, 420px)" }}>
                  <Input
                    label="Логин"
                    value={username}
                    disabled={dbBusy}
                    onChange={(e) => setUsername(e.target.value)}
                    autoComplete="username"
                    size="m"
                  />
                </div>
              </div>
              <div className="employee-card-params-row kafka-producer-settings-row">
                <div className="employee-card-param" style={{ flex: 1, minWidth: "min(100%, 420px)" }}>
                  <Input
                    label="Пароль"
                    type="password"
                    value={password}
                    disabled={dbBusy}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="new-password"
                    placeholder={passwordSet ? "оставьте пустым, чтобы не менять" : ""}
                    size="m"
                  />
                </div>
              </div>
              <div className="employee-card-params-row kafka-producer-settings-row">
                <div className="employee-card-param" style={{ flex: 1, minWidth: "min(100%, 420px)" }}>
                  <Input
                    label="Доп. параметры URL (query, без ?)"
                    value={urlQuery}
                    disabled={dbBusy}
                    onChange={(e) => setUrlQuery(e.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="например sslmode=require"
                    size="m"
                  />
                </div>
              </div>
            </div>
            </div>
            {dbStandalone ? (
              <div className="connection-settings-standalone-db-hint">
                <Typography variant="Body2-Medium" color="inherit" component="div">
                  Подключение к БД задаётся{" "}
                  <code className="connection-settings-standalone-db-hint-code">spring.datasource.*</code> и переменными
                  окружения процесса; переключение профилей из этого экрана недоступно. Ниже — текущие параметры
                  (можно «Проверить» другой хост или записать в{" "}
                  <code className="connection-settings-standalone-db-hint-code">nb-local.properties</code> для следующего
                  запуска).
                </Typography>
                {!databaseConnected ? (
                  <Typography variant="Body2" color="var(--steel-70)" component="div" style={{ marginTop: 12 }}>
                    Сейчас подключение к БД не отвечает — задайте поля и при необходимости сохраните файл, затем
                    перезапустите NB.
                  </Typography>
                ) : null}
              </div>
            ) : null}
            <div
              className="kafka-producer-actions connection-settings-module-actions"
              style={{ display: "flex", flexWrap: "wrap", gap: 8 }}
            >
              <Button
                type="button"
                variant="secondary"
                color="brand"
                size="m"
                disabled={dbBusy}
                onClick={() => void loadDb()}
                startIcon={<IconRefresh aria-hidden />}
              >
                {dbLoading ? "Загрузка…" : "Обновить"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                color="brand"
                size="m"
                disabled={dbBusy}
                onClick={() => void handleDbTest()}
                startIcon={<IconRefresh aria-hidden />}
              >
                {dbTesting ? "Проверка…" : "Проверить"}
              </Button>
              {dbStandalone ? (
                <Button
                  type="button"
                  variant="secondary"
                  color="grey"
                  size="m"
                  disabled={dbBusy || localDsSaving}
                  onClick={() => void handleSaveLocalDatasourceFile()}
                >
                  {localDsSaving ? "Запись…" : "Сохранить поля в nb-local.properties"}
                </Button>
              ) : (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    color="brand"
                    size="m"
                    disabled={dbBusy}
                    onClick={() => void handleDbSave()}
                    startIcon={<IconCheck aria-hidden />}
                  >
                    {dbSaving ? "Сохранение…" : "Сохранить"}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    color="brand"
                    size="m"
                    disabled={dbBusy}
                    onClick={() => {
                      setDbProfileNameDraft("");
                      setDbProfileNameModalMode("new");
                    }}
                    startIcon={<IconPlus aria-hidden />}
                  >
                    Новый
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    color="brand"
                    size="m"
                    disabled={dbBusy}
                    onClick={() => {
                      setDbProfileNameDraft("");
                      setDbProfileNameModalMode("saveAs");
                    }}
                    startIcon={<IconCheck aria-hidden />}
                  >
                    Сохранить как
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    color="error"
                    size="m"
                    disabled={dbBusy || !canDeleteDb}
                    onClick={() => {
                      if (!activeProfileId || profiles.length <= 1) {
                        return;
                      }
                      const p = profiles.find((x) => x.id === activeProfileId);
                      const label = p ? String(p.name ?? "").trim() || activeProfileId : activeProfileId;
                      setPendingDbProfileDelete({ label });
                    }}
                    title={!canDeleteDb ? "Нужно минимум два профиля" : "Удалить активный профиль"}
                    startIcon={<IconTrash aria-hidden />}
                  >
                    Удалить
                  </Button>
                </>
              )}
            </div>
          </Box>
                ) : connectionsTab === "kafka" ? (
            <Box
              {...connectionModuleBoxProps}
              className="kafka-producer-settings-section connection-settings-column-section connection-settings-ds-module connection-settings-kafka-module"
              data-testid="connection-settings-kafka-module"
            >
              <div className="connection-settings-module-body">
            {kafkaLoadError ? (
              <p className="result-message kafka-connection-settings-api-miss" style={{ margin: 0, color: "var(--warning-text, #a60)" }}>
                {kafkaLoadError}
              </p>
            ) : null}
            <div
              className="employee-card-params kafka-producer-settings-params connection-settings-kafka-params-fill"
              style={{ marginTop: 0 }}
            >
              <div className="employee-card-params-row kafka-producer-settings-row">
                <div className="employee-card-param connection-settings-kafka-broker-master-checkbox" style={{ flex: 1 }}>
                  <div className="notification-event-source-kafka-path-as-field-m">
                    <div className="notification-event-source-kafka-path-as-field-m__control">
                      <Checkbox
                        checked={kEventsViaMessageBrokerEnabled}
                        disabled={kFormDisabled || kKafkaBrokerConfirmOpen}
                        onChange={(e) => {
                          if (kFormDisabled || kKafkaBrokerConfirmOpen) {
                            return;
                          }
                          setPendingKafkaBrokerToggle({ nextEnabled: e.target.checked });
                        }}
                        className="notification-event-source-kafka-path-as-field-m__checkbox"
                        aria-label="Получение событий через брокер сообщений"
                      />
                      <Typography
                        variant="Body2"
                        component="span"
                        className="notification-event-source-kafka-path-as-field-m__text"
                      >
                        Получение событий через брокер сообщений
                      </Typography>
                    </div>
                  </div>
                </div>
              </div>
              <div className="employee-card-params-row kafka-producer-settings-row">
                <div className="employee-card-param" style={{ flex: 1, minWidth: "min(100%, 320px)" }}>
                  <NbSimpleSelect
                    label="Профиль подключения"
                    className="nb-simple-select--form-field"
                    value={kActiveId}
                    disabled={kKafkaFormInteractionsLocked || kProfiles.length === 0}
                    options={kafkaProfileOptions}
                    onChange={(newId) => {
                      if (!newId || newId === kActiveId) {
                        return;
                      }
                      const p = kProfiles.find((x) => x.id === newId);
                      const lbl = p ? String(p.name ?? "").trim() || newId : newId;
                      setPendingKafkaProfileActivate({ profileId: newId, label: lbl });
                    }}
                  />
                </div>
              </div>
              <div className="employee-card-params-row kafka-producer-settings-row">
                <div className="employee-card-param" style={{ flex: 1, minWidth: "min(100%, 420px)" }}>
                  <Input
                    label="Наименование профиля"
                    value={kProfileName}
                    disabled={kKafkaFormInteractionsLocked}
                    onChange={(e) => setKProfileName(e.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                    size="m"
                  />
                </div>
              </div>
              <div className="employee-card-params-row kafka-producer-settings-row">
                <div className="employee-card-param" style={{ flex: 1, minWidth: "min(100%, 420px)" }}>
                  <Input
                    label="Bootstrap-серверы Kafka"
                    value={kBootstrap}
                    disabled={kKafkaFormInteractionsLocked}
                    onChange={(e) => setKBootstrap(e.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="host:9092 или несколько через запятую"
                    size="m"
                  />
                </div>
              </div>
              <div className="employee-card-params-row kafka-producer-settings-row">
                <div className="employee-card-param" style={{ flex: 1, minWidth: "min(100%, 420px)" }}>
                  <Input
                    label="Топик"
                    value={kTopic}
                    disabled={kKafkaFormInteractionsLocked}
                    onChange={(e) => setKTopic(e.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                    size="m"
                  />
                </div>
              </div>
              <div className="employee-card-params-row kafka-producer-settings-row">
                <div className="employee-card-param" style={{ flex: 1, minWidth: "min(100%, 420px)" }}>
                  <NbSimpleSelect
                    label="Обработка событий (воркер → sp_incoming_event_log)"
                    className="nb-simple-select--form-field"
                    value={kWorkerEnabled ? "true" : "false"}
                    disabled={kKafkaFormInteractionsLocked}
                    onChange={(v) => setKWorkerEnabled(v === "true")}
                    options={[
                      { value: "false", label: "Выключено" },
                      { value: "true", label: "Включено в этом процессе NB" }
                    ]}
                    aria-label="Включить воркер событий"
                  />
                </div>
              </div>
              <div className="employee-card-params-row kafka-producer-settings-row">
                <div className="employee-card-param" style={{ flex: 1, minWidth: "min(100%, 420px)" }}>
                  <Input
                    label="Consumer group воркера"
                    value={kWorkerGroup}
                    disabled={kKafkaFormInteractionsLocked}
                    onChange={(e) => setKWorkerGroup(e.target.value)}
                    placeholder="пусто = notification-event-worker"
                    autoComplete="off"
                    spellCheck={false}
                    size="m"
                  />
                </div>
                <div className="employee-card-param" style={{ flex: 1, minWidth: "min(100%, 420px)" }}>
                  <Input
                    label="Путь к коду типа уведомления в JSON сообщения (dot notation)"
                    value={kWorkerEventPath}
                    disabled={kKafkaFormInteractionsLocked}
                    onChange={(e) => setKWorkerEventPath(e.target.value)}
                    placeholder="пусто — по умолчанию eventType"
                    autoComplete="off"
                    spellCheck={false}
                    size="m"
                  />
                </div>
              </div>
              <p className="notification-constructor-hint" style={{ margin: "0 0 12px" }}>
                После сохранения перезапустите JAR Notification Builder — флаг читается при старте. Отдельный процесс:
                java -jar notification-event-worker-1.0.0-exec.jar (тот же каталог с config и БД).
              </p>
              <div className="employee-card-params-row kafka-producer-settings-row connection-settings-kafka-client-props-row">
                <div className="employee-card-param connection-settings-kafka-client-props-param">
                  <Input
                    id="connection-settings-kafka-client-props"
                    multiline
                    rows={4}
                    label="Доп. свойства клиента (по строке key=value)"
                    value={kClientPropsText}
                    disabled={kKafkaFormInteractionsLocked}
                    onChange={(e) => setKClientPropsText(e.target.value)}
                    spellCheck={false}
                    placeholder={"security.protocol=SASL_SSL\nsasl.mechanism=PLAIN"}
                    size="m"
                    className="connection-settings-kafka-client-props-input"
                  />
                </div>
              </div>
            </div>
            </div>
            <div
              className="kafka-producer-actions connection-settings-module-actions"
              style={{ display: "flex", flexWrap: "wrap", gap: 8 }}
            >
              <Button
                type="button"
                variant="secondary"
                color="brand"
                size="m"
                disabled={kKafkaFormInteractionsLocked}
                onClick={() => void loadKafka()}
                startIcon={<IconRefresh aria-hidden />}
              >
                {kLoading ? "Загрузка…" : "Обновить"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                color="brand"
                size="m"
                disabled={kKafkaFormInteractionsLocked}
                onClick={() => void handleKTest()}
                startIcon={<IconRefresh aria-hidden />}
              >
                {kTesting ? "Проверка…" : "Проверить"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                color="brand"
                size="m"
                disabled={kKafkaFormInteractionsLocked}
                onClick={() => void handleKSave()}
                startIcon={<IconCheck aria-hidden />}
              >
                {kSaving ? "Сохранение…" : "Сохранить"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                color="brand"
                size="m"
                disabled={kKafkaFormInteractionsLocked}
                onClick={() => {
                  setKProfileNameDraft("");
                  setKProfileNameModalMode("new");
                }}
                startIcon={<IconPlus aria-hidden />}
              >
                Новый
              </Button>
              <Button
                type="button"
                variant="secondary"
                color="brand"
                size="m"
                disabled={kKafkaFormInteractionsLocked}
                onClick={() => {
                  setKProfileNameDraft("");
                  setKProfileNameModalMode("saveAs");
                }}
                startIcon={<IconCheck aria-hidden />}
              >
                Сохранить как
              </Button>
              <Button
                type="button"
                variant="secondary"
                color="error"
                size="m"
                disabled={kKafkaFormInteractionsLocked || !canDeleteK}
                onClick={() => {
                  if (!kActiveId || kProfiles.length <= 1) {
                    return;
                  }
                  const p = kProfiles.find((x) => x.id === kActiveId);
                  const label = p ? String(p.name ?? "").trim() || kActiveId : kActiveId;
                  setPendingKafkaProfileDelete({ label });
                }}
                title={!canDeleteK ? "Нужно минимум два профиля" : "Удалить активный профиль"}
                startIcon={<IconTrash aria-hidden />}
              >
                Удалить
              </Button>
            </div>
            </Box>
                ) : (
            <Box
              {...connectionModuleBoxProps}
              className="kafka-producer-settings-section connection-settings-column-section connection-settings-ds-module connection-settings-api-module"
              data-testid="connection-settings-api-module"
            >
              <div className="connection-settings-module-body">
                {apiLoadError ? (
                  <p
                    className="result-message kafka-connection-settings-api-miss"
                    style={{ margin: 0, color: "var(--warning-text, #a60)" }}
                  >
                    {apiLoadError}
                  </p>
                ) : null}
                <div
                  className="employee-card-params kafka-producer-settings-params connection-settings-kafka-params-fill"
                  style={{ marginTop: 0 }}
                >
                  <div className="employee-card-params-row kafka-producer-settings-row">
                    <div className="employee-card-param connection-settings-kafka-broker-master-checkbox" style={{ flex: 1 }}>
                      <div className="notification-event-source-kafka-path-as-field-m">
                        <div className="notification-event-source-kafka-path-as-field-m__control">
                          <Checkbox
                            checked={apiIngestEnabled}
                            disabled={apiFormDisabled || apiIngestConfirmOpen}
                            onChange={(e) => {
                              if (apiFormDisabled || apiIngestConfirmOpen) {
                                return;
                              }
                              setPendingApiIngestToggle({ nextEnabled: e.target.checked });
                            }}
                            className="notification-event-source-kafka-path-as-field-m__checkbox"
                            aria-label="Приём событий по HTTP API"
                          />
                          <Typography
                            variant="Body2"
                            component="span"
                            className="notification-event-source-kafka-path-as-field-m__text"
                          >
                            Приём событий по HTTP API
                          </Typography>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="employee-card-params-row kafka-producer-settings-row">
                    <div className="employee-card-param" style={{ flex: 1, minWidth: "min(100%, 420px)" }}>
                      <Input
                        label="Относительный путь URI"
                        value={apiRelativePath}
                        disabled={apiFormInteractionsLocked}
                        onChange={(e) => setApiRelativePath(e.target.value)}
                        placeholder="/integration/incoming-events"
                        autoComplete="off"
                        spellCheck={false}
                        size="m"
                      />
                    </div>
                  </div>
                  <div className="employee-card-params-row kafka-producer-settings-row">
                    <div className="employee-card-param" style={{ flex: 1, minWidth: "min(100%, 420px)" }}>
                      <Input
                        label={`Секрет X-Api-Key (${apiKeySet ? "задан" : "не задан"})`}
                        type="password"
                        value={apiKey}
                        disabled={apiFormInteractionsLocked}
                        onChange={(e) => setApiKey(e.target.value)}
                        placeholder={apiKeySet ? "введите новый ключ или оставьте пустым" : "опционально"}
                        autoComplete="new-password"
                        spellCheck={false}
                        size="m"
                      />
                    </div>
                  </div>
                  <p className="notification-constructor-hint" style={{ margin: "0 0 12px" }}>
                    <code style={{ fontSize: "0.95em" }}>POST {apiIngestPostUrlHint}</code>,{" "}
                    <code>Content-Type: application/json</code>
                    . В корне JSON обязателен строковый (или числовой) атрибут{" "}
                    <code>eventType</code> (допустим алиас <code>event_type</code>); остальные поля произвольны. При заданном
                    секрете — заголовок <code>X-Api-Key</code>. Успешный ответ содержит поля <code>ok</code>, <code>id</code>,{" "}
                    <code>newlyInserted</code>.
                    Путь к файлу настроек — в поле <code>settingsFile</code> ответа GET.
                  </p>
                </div>
              </div>
              <div
                className="kafka-producer-actions connection-settings-module-actions"
                style={{ display: "flex", flexWrap: "wrap", gap: 8 }}
              >
                <Button
                  type="button"
                  variant="secondary"
                  color="brand"
                  size="m"
                  disabled={apiFormInteractionsLocked}
                  onClick={() => void loadApiIngest()}
                  startIcon={<IconRefresh aria-hidden />}
                >
                  {apiLoading ? "Загрузка…" : "Обновить"}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  color="brand"
                  size="m"
                  disabled={apiFormInteractionsLocked}
                  onClick={() => void handleApiIngestSave()}
                  startIcon={<IconCheck aria-hidden />}
                >
                  {apiSaving ? "Сохранение…" : "Сохранить"}
                </Button>
              </div>
            </Box>
                )}
              </div>
            </div>
          </div>

          <div className="connection-settings-pane-event-source">
            <div className="connection-settings-connections-tabs-shell">
              <Tabs className="connection-settings-connections-tabs">
                <Tabs.Tab
                  label="Источник параметров"
                  active={settingsRightTab === "eventParams"}
                  onClick={() => setSettingsRightTab("eventParams")}
                />
                <Tabs.Tab
                  label="Дополнительно"
                  active={settingsRightTab === "additional"}
                  onClick={() => setSettingsRightTab("additional")}
                />
              </Tabs>
              <div className="connection-settings-tab-panel">
                {settingsRightTab === "eventParams" ? (
                  <Box
                    {...connectionModuleBoxProps}
                    className="kafka-producer-settings-section connection-settings-column-section connection-settings-column-event-params connection-settings-ds-module connection-settings-event-params-source-module"
                    data-testid="connection-settings-event-params-source-module"
                  >
                    <div className="connection-settings-module-body">
                      {databaseConnected && !notificationSchemaReady ? (
                        <Typography variant="Body2" style={{ margin: 0 }}>
                          В БД нет таблиц схемы конструктора (в том числе{" "}
                          <code>sp_direct_event_parameter_source</code>). Слева на вкладке «Подключение к БД» нажмите{" "}
                          «Создать / актуализировать структуру», затем при необходимости нажмите «Обновить» или перезагрузите
                          страницу.
                        </Typography>
                      ) : (
                        <NotificationEventParameterSourceSettingsBlock
                          apiBaseUrl={apiBaseUrl}
                          kafkaEventsViaBrokerEnabled={kEventsViaMessageBrokerEnabled}
                          kafkaTopicDisplay={kafkaTopicDisplay}
                          kafkaProfileReadyForJsonPaths={kafkaProfileReadyForJsonPaths}
                          kafkaTestProfileId={kActiveId}
                          kafkaConnectionTestPayload={kafkaConnectionTestPayload}
                          showSystemErrorToast={showSystemErrorToast}
                          showSystemSuccessToast={showSystemSuccessToast}
                        />
                      )}
                    </div>
                  </Box>
                ) : null}
                {settingsRightTab === "additional" ? (
                  <Box
                    {...connectionModuleBoxProps}
                    className="kafka-producer-settings-section connection-settings-column-section connection-settings-column-event-params connection-settings-ds-module connection-settings-event-params-source-module connection-settings-additional-module"
                    data-testid="connection-settings-additional-module"
                  >
                    {databaseConnected && !notificationSchemaReady ? (
                      <Typography variant="Body2" style={{ margin: 0, padding: "0 0 8px" }}>
                        Дополнительные настройки станут доступны после создания схемы NB (кнопка слева).
                      </Typography>
                    ) : (
                      <NotificationAdditionalSettingsBlock
                        apiBaseUrl={apiBaseUrl}
                        showSystemErrorToast={showSystemErrorToast}
                        showSystemSuccessToast={showSystemSuccessToast}
                      />
                    )}
                  </Box>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
