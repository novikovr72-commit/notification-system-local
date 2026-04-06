package com.notificationbuilder.backend.notification;

import com.notificationbuilder.backend.AdminkaDatabaseProfilesService;
import com.notificationbuilder.backend.AdminkaDatabaseProfilesService.ActiveDatabaseJdbc;
import com.notificationbuilder.backend.kafka.KafkaEventProducerService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Comparator;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.StringJoiner;
import java.util.TreeSet;
import java.util.UUID;
import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class NotificationDirectEventParameterSourceService {

    /**
     * Маркер сборки логики нейминга при синхронизации из Kafka (для проверки актуального JAR в {@code /bootstrap}).
     */
    public static final String KAFKA_SYNC_NAMING_BUILD_MARK = "kafka-sync-parent-codes-v1";

    public static final String CATALOG_INTERNAL = "INTERNAL_EVENT_TYPES";

    /** Схема {@code sp_notification} на той же БД, что и monolith с {@code notification} — скрыть из выбора таблицы-источника. */
    private static final String STANDALONE_BUILDER_SCHEMA_FALLBACK = "sp_notification";

    /** Сколько строк таблицы читать на колонку json/jsonb для сбора dot-путей в списке исключений. */
    private static final int DB_JSONB_PATH_SAMPLE_SCAN_ROWS = 5000;

    /**
     * Сколько строк смотреть для distinct верхнеуровневых ключей json/jsonb ({@link #appendTopLevelJsonbKeysFromColumn}) —
     * чтобы пути вроде {@code event_attributes.updatedPositions} не пропадали, если в «первых» строках нет этого ключа.
     */
    private static final int DB_JSON_TOP_LEVEL_KEYS_SCAN_ROWS = 10000;

    /** Строк таблицы при синхронизации прямых параметров из БД (раньше 2000 — часто не попадали события вроде CLAIM_SAP_ASYNC). */
    private static final int DB_TABLE_SYNC_ROW_SCAN_LIMIT = 10000;

    private static final Set<String> SOURCE_KINDS = Set.of("MANUAL", "DB_TABLE", "KAFKA_TOPIC");

    private final NotificationSchemaRepository repo;
    private final AdminkaDatabaseProfilesService databaseProfilesService;
    private final KafkaEventProducerService kafkaEventProducerService;
    private final ObjectMapper objectMapper;
    private final NotificationDataSchemaProperties notificationDataSchema;

    public NotificationDirectEventParameterSourceService(
        NotificationSchemaRepository repo,
        AdminkaDatabaseProfilesService databaseProfilesService,
        KafkaEventProducerService kafkaEventProducerService,
        ObjectMapper objectMapper,
        NotificationDataSchemaProperties notificationDataSchema
    ) {
        this.repo = repo;
        this.databaseProfilesService = databaseProfilesService;
        this.kafkaEventProducerService = kafkaEventProducerService;
        this.objectMapper = objectMapper;
        this.notificationDataSchema = notificationDataSchema;
    }

    public Map<String, Object> getSettings() {
        try {
            Map<String, Object> row = repo.getDirectEventParameterSourceRow();
            Map<String, Object> item = mapRowToApiItem(row);
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("ok", true);
            out.put("notificationSchemaReady", true);
            out.put("item", item);
            return out;
        } catch (DataAccessException ex) {
            if (isLikelyMissingNbTable(ex)) {
                Map<String, Object> out = new LinkedHashMap<>();
                out.put("ok", true);
                out.put("notificationSchemaReady", false);
                out.put("item", mapRowToApiItem(null));
                return out;
            }
            throw ex;
        }
    }

    /**
     * Отсутствие таблицы/объекта схемы NB: Spring часто заворачивает как {@code BadSqlGrammarException}.
     */
    private static boolean isLikelyMissingNbTable(DataAccessException ex) {
        for (Throwable t = ex; t != null; t = t.getCause()) {
            if (t instanceof SQLException sqlEx) {
                String state = sqlEx.getSQLState();
                if ("42P01".equals(state)) {
                    return true;
                }
            }
            String m = t.getMessage();
            if (m == null) {
                continue;
            }
            String lower = m.toLowerCase(Locale.ROOT);
            if (lower.contains("does not exist")
                || lower.contains("не существует")
                || lower.contains("undefined_table")) {
                return true;
            }
        }
        return false;
    }

    /**
     * «Справочник типов событий» = внутренний ({@link #CATALOG_INTERNAL}) — иначе UI/API страницы типов событий недоступны.
     */
    public boolean isEventTypesCatalogInternal() {
        Map<String, Object> settings = getSettings();
        if (Boolean.FALSE.equals(settings.get("notificationSchemaReady"))) {
            return false;
        }
        Object itemObj = settings.get("item");
        if (!(itemObj instanceof Map<?, ?> item)) {
            return false;
        }
        Object ref = item.get("eventTypesCatalogRef");
        return ref != null && CATALOG_INTERNAL.equals(String.valueOf(ref));
    }

    /** CRUD и список типов событий разрешены только при внутреннем справочнике. */
    public void requireEventTypesCatalogInternalForPageApi() {
        if (!isEventTypesCatalogInternal()) {
            throw new ResponseStatusException(
                HttpStatus.FORBIDDEN,
                "Для просмотра страницы «Типы событий» в разделе «Настройка сервиса» установите параметр "
                    + "«Справочник типов событий» в значение «Внутренний справочник»."
            );
        }
    }

    @Transactional
    public Map<String, Object> updateSettings(Map<String, Object> body) {
        String parameterSource =
            normalizeSource(str(firstBody(body, "parameterSource", "parameter_source"), "MANUAL"));
        String sourceTableQualified = str(firstBody(body, "sourceTableQualified", "source_table_qualified"), "");
        String eventTypeFieldName = str(firstBody(body, "eventTypeFieldName", "event_type_field_name"), "");
        String eventTypesCatalogRef =
            normalizeCatalogRef(str(firstBody(body, "eventTypesCatalogRef", "event_types_catalog_ref"), ""));
        List<String> excluded = parseExcludedFieldNames(firstBody(body, "excludedFieldNames", "excluded_field_names"));
        boolean useKafkaJsonPaths =
            "DB_TABLE".equals(parameterSource)
                && parseSettingsBoolean(firstBody(body, "useKafkaJsonPaths", "use_kafka_json_paths"));

        if (!"DB_TABLE".equals(parameterSource)) {
            sourceTableQualified = "";
        }
        if ("MANUAL".equals(parameterSource)) {
            excluded = List.of();
        }

        List<String> excludedNorm =
            excluded.stream()
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .toList();

        validateBeforeSave(parameterSource, sourceTableQualified, eventTypeFieldName, eventTypesCatalogRef, excludedNorm);

        Map<String, Object> row = repo.getDirectEventParameterSourceRow();
        if (row == null || row.isEmpty()) {
            throw new ResponseStatusException(
                HttpStatus.INTERNAL_SERVER_ERROR,
                "Не найдена строка настроек источника параметров"
            );
        }
        UUID sourceId;
        try {
            sourceId = UUID.fromString(String.valueOf(row.get("id")));
        } catch (Exception e) {
            throw new ResponseStatusException(
                HttpStatus.INTERNAL_SERVER_ERROR,
                "Некорректный идентификатор настроек источника"
            );
        }

        int updated =
            repo.updateDirectEventParameterSource(
                sourceId,
                new NotificationSchemaRepository.DirectEventParameterSourceWrite(
                    parameterSource,
                    sourceTableQualified.trim(),
                    eventTypeFieldName.trim(),
                    eventTypesCatalogRef,
                    useKafkaJsonPaths
                )
            );
        if (updated != 1) {
            throw new ResponseStatusException(
                HttpStatus.INTERNAL_SERVER_ERROR,
                String.format(
                    "Не удалось сохранить настройки источника (строк в БД по id: ожидалось 1, обновлено %d). "
                        + "Проверьте таблицу %s и пересоберите backend (notification-builder подтягивает employees-backend из ~/.m2).",
                    updated,
                    notificationDataSchema.qualify("direct_event_parameter_source")
                )
            );
        }
        repo.replaceDirectEventParameterFieldExclusions(sourceId, excludedNorm);
        return getSettings();
    }

    /**
     * Синхронизация прямых параметров и связей с типами событий по данным источника (таблица БД или Kafka).
     * Для MANUAL не вызывается (400).
     */
    /**
     * Настройки источника для сканирования (не {@code MANUAL}): общая часть полного синка и превью/обновления связей
     * одного показателя.
     */
    private record SyncScanContext(
        String parameterSource,
        String sourceTableQualified,
        String eventTypeFieldName,
        List<String> excludedNorm,
        Set<String> excludedForScan,
        boolean useKafkaJsonPathsForDbTable,
        Map<String, UUID> catalogCodeToId
    ) {}

    private SyncScanContext loadSyncScanContextForNonManualOrThrow() {
        Map<String, Object> settings = getSettings();
        Object itemObj = settings.get("item");
        if (!(itemObj instanceof Map<?, ?> itemMapRaw)) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Нет настроек источника параметров");
        }
        @SuppressWarnings("unchecked")
        Map<String, Object> item = (Map<String, Object>) itemMapRaw;

        String parameterSource = normalizeSource(str(item.get("parameterSource"), "MANUAL"));
        if ("MANUAL".equals(parameterSource)) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST, "Синхронизация недоступна при типе источника «Ручная настройка»");
        }

        String sourceTableQualified = str(item.get("sourceTableQualified"), "");
        String eventTypeFieldName = str(item.get("eventTypeFieldName"), "").trim();
        String eventTypesCatalogRef = normalizeCatalogRef(str(item.get("eventTypesCatalogRef"), CATALOG_INTERNAL));
        List<String> excludedNorm = parseExcludedFieldNames(item.get("excludedFieldNames"));

        validateBeforeSave(parameterSource, sourceTableQualified, eventTypeFieldName, eventTypesCatalogRef, excludedNorm);

        Set<String> excludedForScan = new HashSet<>();
        for (String s : excludedNorm) {
            if (s != null && !s.isBlank()) {
                excludedForScan.add(s.trim());
            }
        }
        if (!eventTypeFieldName.isEmpty()) {
            excludedForScan.add(eventTypeFieldName);
        }

        boolean useKafkaJsonPathsForDbTable =
            "DB_TABLE".equals(parameterSource) && parseSettingsBoolean(item.get("useKafkaJsonPaths"));

        Map<String, UUID> catalogCodeToId = new LinkedHashMap<>(loadCatalogCodeToId(eventTypesCatalogRef));
        if (catalogCodeToId.isEmpty()) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST, "В справочнике типов событий нет записей с непустым кодом");
        }

        return new SyncScanContext(
            parameterSource,
            sourceTableQualified,
            eventTypeFieldName,
            List.copyOf(excludedNorm),
            excludedForScan,
            useKafkaJsonPathsForDbTable,
            catalogCodeToId);
    }

    private DiscoverBundle buildDiscoverBundleForSyncContext(SyncScanContext ctx) throws Exception {
        if ("KAFKA_TOPIC".equals(ctx.parameterSource())) {
            return buildKafkaDiscoverBundle(ctx.eventTypeFieldName(), ctx.excludedForScan(), ctx.catalogCodeToId());
        }
        return buildDatabaseTableDiscoverBundle(
            ctx.sourceTableQualified(),
            ctx.eventTypeFieldName(),
            ctx.excludedForScan(),
            ctx.catalogCodeToId(),
            ctx.useKafkaJsonPathsForDbTable());
    }

    /**
     * Какие типы событий в данных источника (таблица / Kafka из настроек) связаны с кодом показателя — без записи в БД.
     */
    @Transactional(readOnly = true)
    public Map<String, Object> previewEventTypeLinksForAttribute(String attributeCodeRaw) {
        String code = attributeCodeRaw == null ? "" : attributeCodeRaw.trim();
        if (code.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Укажите код показателя (attributeCode)");
        }
        SyncScanContext ctx = loadSyncScanContextForNonManualOrThrow();
        try {
            DiscoverBundle bundle = buildDiscoverBundleForSyncContext(ctx);
            List<UUID> etIds = resolveOrderedEventTypeIds(bundle, code);
            List<Map<String, Object>> items = toApiEventTypeLinkItems(etIds, ctx.catalogCodeToId());
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("ok", true);
            out.put("attributeCode", code);
            out.put("parameterSource", ctx.parameterSource());
            out.put("items", items);
            return out;
        } catch (ResponseStatusException e) {
            throw e;
        } catch (Exception e) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST,
                e.getMessage() != null ? e.getMessage() : "Не удалось определить связи из источника",
                e);
        }
    }

    /**
     * Актуализация связей одного параметра с типами событий по данным источника (настройки списка параметров).
     * <ol>
     *   <li>Полное удаление текущих строк связей для этого параметра.</li>
     *   <li>Запись набора типов событий, найденных в таблице БД / Kafka для кода показателя.</li>
     *   <li>Для не-ручных записей: то же правило {@code is_active}, что при {@link #applyDiscoveries}
     *       (при БД + {@code useKafkaJsonPaths} активны только показатели, сопоставленные с топиком).</li>
     * </ol>
     */
    @Transactional
    public Map<String, Object> refreshDirectEventParameterEventTypeLinksFromSource(String idRaw) {
        UUID depId;
        try {
            depId = UUID.fromString(String.valueOf(idRaw).trim());
        } catch (Exception e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Некорректный идентификатор");
        }
        Map<String, Object> row = repo.getDirectEventParameterById(depId);
        if (row == null || row.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Запись не найдена");
        }
        if (repo.isDirectEventParameterUniversal(depId)) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST,
                "Для универсального показателя отдельные связи с типами событий не используются");
        }
        String attr = str(row.get("attributeCode"), "");
        if (attr.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "У записи не задан код показателя");
        }
        SyncScanContext ctx = loadSyncScanContextForNonManualOrThrow();
        DiscoverBundle bundle;
        try {
            bundle = buildDiscoverBundleForSyncContext(ctx);
        } catch (ResponseStatusException e) {
            throw e;
        } catch (Exception e) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST,
                e.getMessage() != null ? e.getMessage() : "Не удалось прочитать источник",
                e);
        }
        List<UUID> etIds = resolveOrderedEventTypeIds(bundle, attr);

        Set<String> dbTableKafkaResolved = bundle.dbTableKafkaJsonPathResolvedAttributeCodes();
        boolean parameterActive =
            dbTableKafkaResolved == null
                || dbTableKafkaResolved.isEmpty()
                || dbTableKafkaResolved.contains(attr);

        repo.replaceDirectEventParameterEventTypes(depId, List.of());
        for (UUID et : etIds) {
            if (et != null) {
                repo.upsertDirectEventParameterEventTypeLink(depId, et, true);
            }
        }

        if (!repo.isDirectEventParameterManualSource(depId)) {
            String attributeCode = str(row.get("attributeCode"), attr);
            String description = str(row.get("description"), "");
            String jsonPath = str(row.get("jsonPath"), "");
            String valueKind = str(row.get("valueKind"), "SCALAR");
            String resultType = str(row.get("resultType"), "STRING");
            boolean isUniversal = Boolean.TRUE.equals(row.get("isUniversal"));
            String recordSource = str(row.get("recordSource"), "DB_TABLE");
            repo.updateDirectEventParameter(
                depId,
                new NotificationSchemaRepository.DirectEventParameterWrite(
                    attributeCode,
                    description,
                    jsonPath,
                    valueKind,
                    resultType,
                    parameterActive,
                    isUniversal,
                    recordSource));
        }

        List<Map<String, Object>> items = toApiEventTypeLinkItems(etIds, ctx.catalogCodeToId());
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        out.put("attributeCode", attr);
        out.put("parameterSource", ctx.parameterSource());
        out.put("isActive", parameterActive);
        out.put("items", items);
        out.put("replacedCount", etIds.size());
        return out;
    }

    private static List<UUID> resolveOrderedEventTypeIds(DiscoverBundle bundle, String attributeCode) {
        String code = attributeCode == null ? "" : attributeCode.trim();
        if (code.isEmpty()) {
            return List.of();
        }
        Map<String, Set<UUID>> disc = bundle.discovered();
        Set<UUID> found = disc.get(code);
        if (found == null || found.isEmpty()) {
            for (Map.Entry<String, Set<UUID>> e : disc.entrySet()) {
                String k = e.getKey();
                if (k != null && k.equalsIgnoreCase(code) && e.getValue() != null && !e.getValue().isEmpty()) {
                    found = e.getValue();
                    break;
                }
            }
        }
        if (found == null || found.isEmpty()) {
            return List.of();
        }
        List<UUID> list = new ArrayList<>(found);
        list.sort(Comparator.comparing(UUID::toString));
        return list;
    }

    private static List<Map<String, Object>> toApiEventTypeLinkItems(
        List<UUID> eventTypeIds, Map<String, UUID> catalogCodeToId
    ) {
        Map<UUID, String> idToCode = new LinkedHashMap<>();
        for (Map.Entry<String, UUID> e : catalogCodeToId.entrySet()) {
            if (e.getValue() != null && e.getKey() != null && !e.getKey().isBlank()) {
                idToCode.putIfAbsent(e.getValue(), e.getKey().trim());
            }
        }
        List<Map<String, Object>> items = new ArrayList<>();
        for (UUID id : eventTypeIds) {
            if (id == null) {
                continue;
            }
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("eventTypeId", id.toString());
            m.put("eventTypeCode", str(idToCode.get(id), ""));
            m.put("isActive", true);
            items.add(m);
        }
        return items;
    }

    @Transactional
    public Map<String, Object> syncDirectEventParametersFromSource() {
        SyncScanContext ctx = loadSyncScanContextForNonManualOrThrow();

        try {
            if ("KAFKA_TOPIC".equals(ctx.parameterSource())) {
                return syncFromKafkaTopic(ctx.eventTypeFieldName(), ctx.excludedForScan(), ctx.catalogCodeToId());
            }
            return syncFromDatabaseTable(
                ctx.sourceTableQualified(),
                ctx.eventTypeFieldName(),
                ctx.excludedForScan(),
                ctx.catalogCodeToId(),
                ctx.useKafkaJsonPathsForDbTable());
        } catch (ResponseStatusException e) {
            throw e;
        } catch (Exception e) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST, e.getMessage() != null ? e.getMessage() : "Синхронизация не удалась", e);
        }
    }

    public Map<String, Object> listDbTables() {
        ActiveDatabaseJdbc c = databaseProfilesService.getActiveDatabaseJdbc();
        String dataSchema = notificationDataSchema.getSchema();
        String secondExcludedSchema =
            STANDALONE_BUILDER_SCHEMA_FALLBACK.equalsIgnoreCase(dataSchema)
                ? dataSchema
                : STANDALONE_BUILDER_SCHEMA_FALLBACK;
        try (Connection conn = DriverManager.getConnection(c.jdbcUrl(), c.username(), c.password())) {
            try (
                PreparedStatement ps =
                    conn.prepareStatement(
                        """
                        select table_schema || '.' || table_name as qn
                        from information_schema.tables
                        where table_schema not in ('pg_catalog', 'information_schema')
                          and table_schema <> ?
                          and table_schema <> ?
                          and table_type = 'BASE TABLE'
                        order by table_schema, table_name
                        """
                    )
            ) {
                ps.setString(1, dataSchema);
                ps.setString(2, secondExcludedSchema);
                List<Map<String, String>> items = new ArrayList<>();
                try (ResultSet rs = ps.executeQuery()) {
                    while (rs.next()) {
                        String qn = rs.getString("qn");
                        if (qn != null && !qn.isBlank()) {
                            String v = qn.trim();
                            Map<String, String> row = new LinkedHashMap<>();
                            row.put("value", v);
                            row.put("label", v);
                            items.add(row);
                        }
                    }
                }
                return Map.of("ok", true, "items", items);
            }
        } catch (Exception e) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST,
                e.getMessage() != null ? e.getMessage() : "Не удалось прочитать список таблиц"
            );
        }
    }

    public Map<String, Object> listDbColumns(String qualifiedNameRaw) {
        String[] st = splitQualifiedTable(qualifiedNameRaw);
        ActiveDatabaseJdbc c = databaseProfilesService.getActiveDatabaseJdbc();
        try (Connection conn = DriverManager.getConnection(c.jdbcUrl(), c.username(), c.password())) {
            List<Map<String, String>> items = buildDbSourceSettingsFieldItems(conn, st[0], st[1]);
            return Map.of("ok", true, "items", items);
        } catch (ResponseStatusException e) {
            throw e;
        } catch (Exception e) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST,
                e.getMessage() != null ? e.getMessage() : "Не удалось прочитать столбцы таблицы"
            );
        }
    }

    /**
     * Те же value, что в {@link #listDbColumns} — колонки и dot-пути внутри json/jsonb (и json в text).
     * Нужен для проверки полей-исключений при сохранении: иначе пути вида {@code a.b.c} отвергались как «не колонка».
     */
    private Set<String> loadDbTableSelectableFieldValueSet(String qualifiedNameRaw) {
        String[] st = splitQualifiedTable(qualifiedNameRaw);
        ActiveDatabaseJdbc c = databaseProfilesService.getActiveDatabaseJdbc();
        try (Connection conn = DriverManager.getConnection(c.jdbcUrl(), c.username(), c.password())) {
            List<Map<String, String>> items = buildDbSourceSettingsFieldItems(conn, st[0], st[1]);
            Set<String> out = new HashSet<>();
            for (Map<String, String> row : items) {
                String v = row.get("value");
                if (v != null && !v.isBlank()) {
                    out.add(v.trim());
                }
            }
            return out;
        } catch (ResponseStatusException e) {
            throw e;
        } catch (Exception e) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST,
                e.getMessage() != null ? e.getMessage() : "Не удалось прочитать поля таблицы для проверки исключений");
        }
    }

    private List<Map<String, String>> buildDbSourceSettingsFieldItems(
        Connection conn, String schema, String table) throws SQLException {
        List<Map<String, String>> items = new ArrayList<>();
        LinkedHashSet<String> seen = new LinkedHashSet<>();
        List<String> jsonLikeColumnNames = new ArrayList<>();
        List<String> textColumnNamesForNestedProbe = new ArrayList<>();
        try (
            PreparedStatement ps =
                conn.prepareStatement(
                    """
                    select column_name, udt_name, data_type
                    from information_schema.columns
                    where table_schema = ? and table_name = ?
                    order by ordinal_position
                    """
                )
        ) {
            ps.setString(1, schema);
            ps.setString(2, table);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    String cn = rs.getString("column_name");
                    if (cn == null || cn.isBlank()) {
                        continue;
                    }
                    String v = cn.trim();
                    Map<String, String> row = new LinkedHashMap<>();
                    row.put("value", v);
                    row.put("label", v);
                    items.add(row);
                    seen.add(v);
                    String udt = rs.getString("udt_name");
                    String dt = rs.getString("data_type");
                    if (isJsonLike(udt, dt)) {
                        jsonLikeColumnNames.add(v);
                    } else if (isTextLikeDataType(dt)) {
                        /* JSON внутри text/varchar (часто event_attributes) — иначе нет путей вроде …updatedPositions */
                        textColumnNamesForNestedProbe.add(v);
                    }
                }
            }
        }
        for (String colName : jsonLikeColumnNames) {
            TreeSet<String> nested = new TreeSet<>();
            appendTopLevelJsonbKeysFromColumn(conn, schema, table, colName, nested);
            appendJsonbDotPathsFromColumnSample(conn, schema, table, colName, nested, false);
            for (String p : nested) {
                if (p == null || p.isBlank() || seen.contains(p)) {
                    continue;
                }
                seen.add(p);
                Map<String, String> row = new LinkedHashMap<>();
                row.put("value", p);
                row.put("label", p);
                items.add(row);
            }
        }
        for (String colName : textColumnNamesForNestedProbe) {
            TreeSet<String> nested = new TreeSet<>();
            appendJsonbDotPathsFromColumnSample(conn, schema, table, colName, nested, true);
            for (String p : nested) {
                if (p == null || p.isBlank() || seen.contains(p)) {
                    continue;
                }
                seen.add(p);
                Map<String, String> row = new LinkedHashMap<>();
                row.put("value", p);
                row.put("label", p);
                items.add(row);
            }
        }
        return items;
    }

    /**
     * Distinct имена ключей верхнего уровня jsonb-объекта по выборке строк — гарантирует пути
     * {@code колонка.ключ} (например {@code event_attributes.updatedPositions}), даже если глубокий обход по выборке
     * их не встретил.
     */
    private void appendTopLevelJsonbKeysFromColumn(
        Connection conn, String schema, String table, String columnName, TreeSet<String> outPaths) {
        String from = pgQuoteIdent(schema) + "." + pgQuoteIdent(table);
        String col = pgQuoteIdent(columnName);
        String sql =
            "select distinct t.k "
                + "from ("
                + "select "
                + col
                + "::jsonb as j from "
                + from
                + " where "
                + col
                + " is not null and jsonb_typeof("
                + col
                + "::jsonb) = 'object' limit "
                + DB_JSON_TOP_LEVEL_KEYS_SCAN_ROWS
                + ") sub "
                + "cross join lateral jsonb_object_keys(sub.j) as t(k)";
        try (PreparedStatement ps = conn.prepareStatement(sql); ResultSet rs = ps.executeQuery()) {
            while (rs.next()) {
                String k = rs.getString(1);
                if (k == null || k.isBlank()) {
                    continue;
                }
                outPaths.add(columnName + "." + k.trim());
            }
        } catch (SQLException ignored) {
            //
        }
    }

    /**
     * Дополняет синк из таблицы БД путями {@code колонка.верхний_ключ} по выборке строк: если в лимите
     * {@link #DB_TABLE_SYNC_ROW_SCAN_LIMIT} не попали строки с нужным типом события, родительские узлы вроде
     * {@code event_attributes.updatedPositions} всё равно появляются, когда ключ есть в других строках той же таблицы.
     */
    private void mergeTopLevelJsonbKeysIntoSyncDiscoveries(
        Connection conn,
        String schema,
        String table,
        String eventTypeFieldName,
        List<DirectEventParameterSourceTableColumn> columns,
        Set<String> excludedForScan,
        Map<String, UUID> catalogCodeToId,
        Map<String, Set<UUID>> jsonPathToEventTypeIds
    ) {
        if (eventTypeFieldName == null || eventTypeFieldName.isBlank()) {
            return;
        }
        String qEvt = pgQuoteIdent(eventTypeFieldName.trim());
        String from = pgQuoteIdent(schema) + "." + pgQuoteIdent(table);
        for (DirectEventParameterSourceTableColumn col : columns) {
            if (!col.jsonLike() || excludedForScan.contains(col.name())) {
                continue;
            }
            String ccol = pgQuoteIdent(col.name());
            String sql =
                "select x.ev_code::text as ev_code, x.jkey::text as jkey from ("
                    + "select distinct "
                    + qEvt
                    + " as ev_code, "
                    + "t.k as jkey "
                    + "from ("
                    + "select "
                    + qEvt
                    + " as ev0, "
                    + ccol
                    + "::jsonb as jb from "
                    + from
                    + " where "
                    + ccol
                    + " is not null and jsonb_typeof("
                    + ccol
                    + "::jsonb) = 'object' "
                    + "limit "
                    + DB_JSON_TOP_LEVEL_KEYS_SCAN_ROWS
                    + ") s "
                    + "cross join lateral jsonb_object_keys(s.jb) as t(k)) as x";
            try (PreparedStatement ps = conn.prepareStatement(sql); ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    String ev = rs.getString("ev_code");
                    String jk = rs.getString("jkey");
                    if (ev == null || jk == null || jk.isBlank()) {
                        continue;
                    }
                    UUID etId = resolveEventTypeId(catalogCodeToId, ev.trim());
                    if (etId == null) {
                        continue;
                    }
                    String path = col.name() + "." + jk.trim();
                    if (isUnderExcludedKafkaPath(path, excludedForScan)) {
                        continue;
                    }
                    jsonPathToEventTypeIds.computeIfAbsent(path, k -> new LinkedHashSet<>()).add(etId);
                }
            } catch (SQLException ignored) {
                //
            }
        }
    }

    /**
     * По выборке непустых значений json/jsonb собирает dot-пути (как в Kafka-синке) с префиксом имени колонки —
     * для списка полей-исключений на /settings.
     *
     * @param requireLooksLikeJsonText для text/varchar: обрабатывать только строки, похожие на JSON (остальные строки
     *     колонки пропускаются); для json/jsonb — {@code false}.
     */
    private void appendJsonbDotPathsFromColumnSample(
        Connection conn,
        String schema,
        String table,
        String columnName,
        TreeSet<String> outPaths,
        boolean requireLooksLikeJsonText) {
        String from = pgQuoteIdent(schema) + "." + pgQuoteIdent(table);
        String col = pgQuoteIdent(columnName);
        String sql =
            "select "
                + col
                + " as j from "
                + from
                + " where "
                + col
                + " is not null limit "
                + DB_JSONB_PATH_SAMPLE_SCAN_ROWS;
        try (PreparedStatement ps = conn.prepareStatement(sql); ResultSet rs = ps.executeQuery()) {
            while (rs.next()) {
                String js = jdbcJsonCellToText(rs.getObject(1));
                if (js.isEmpty()) {
                    continue;
                }
                if (requireLooksLikeJsonText && !KafkaEventProducerService.looksLikeJsonText(js)) {
                    continue;
                }
                JsonNode node;
                try {
                    node = objectMapper.readTree(js);
                } catch (Exception e) {
                    continue;
                }
                node = KafkaEventProducerService.drillStringJsonLayers(node, objectMapper);
                if (node == null || (!node.isObject() && !node.isArray())) {
                    continue;
                }
                KafkaEventProducerService.collectKafkaSyncDotPaths(node, columnName, outPaths, 0, objectMapper);
            }
        } catch (SQLException ignored) {
            // колонка недоступна для чтения — остаётся только имя колонки в списке
        }
    }

    private static String jdbcJsonCellToText(Object cell) {
        if (cell == null) {
            return "";
        }
        if (cell instanceof String s) {
            return s.trim();
        }
        if ("org.postgresql.util.PGobject".equals(cell.getClass().getName())) {
            try {
                Object v = cell.getClass().getMethod("getValue").invoke(cell);
                return v == null ? "" : String.valueOf(v).trim();
            } catch (ReflectiveOperationException e) {
                return String.valueOf(cell).trim();
            }
        }
        return String.valueOf(cell).trim();
    }

    public Map<String, Object> listKafkaValueKeys() {
        try {
            List<String> keys =
                kafkaEventProducerService.collectAllKafkaDotPathsFromRecentMessagesUnfiltered(120);
            List<Map<String, String>> items = new ArrayList<>();
            for (String k : keys) {
                if (k == null || k.isBlank()) {
                    continue;
                }
                Map<String, String> row = new LinkedHashMap<>();
                row.put("value", k);
                row.put("label", k);
                items.add(row);
            }
            items.sort(Comparator.comparing((Map<String, String> m) -> m.getOrDefault("value", "")));
            return Map.of("ok", true, "items", items);
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage());
        } catch (Exception e) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST,
                e.getMessage() != null ? e.getMessage() : "Не удалось прочитать сообщения Kafka"
            );
        }
    }

    private void validateBeforeSave(
        String parameterSource,
        String sourceTableQualified,
        String eventTypeFieldName,
        String eventTypesCatalogRef,
        List<String> excludedNorm
    ) {
        if (!SOURCE_KINDS.contains(parameterSource)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Укажите тип источника параметров");
        }
        if (eventTypesCatalogRef.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Укажите справочник типов событий");
        }
        // Внешняя таблица справочника (не INTERNAL) для DB_TABLE/KAFKA проверяем в БД профиля;
        // INTERNAL_EVENT_TYPES не проверяем на существование — таблица в служебной схеме может быть создана позже миграцией.
        validateCatalogRef(eventTypesCatalogRef, !"MANUAL".equals(parameterSource));

        if ("MANUAL".equals(parameterSource)) {
            if (eventTypeFieldName == null || eventTypeFieldName.isBlank()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Укажите поле «Тип события»");
            }
            if (!sourceTableQualified.isEmpty()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Для ручной настройки таблица не задаётся");
            }
            return;
        }

        if ("DB_TABLE".equals(parameterSource)) {
            if (sourceTableQualified.isEmpty()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Укажите таблицу БД");
            }
            if (!qualifiedTableExists(sourceTableQualified)) {
                throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Таблица не найдена в базе, заданной в профиле подключения"
                );
            }
            if (eventTypeFieldName.isEmpty()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Укажите поле «Тип события»");
            }
            Set<String> columns = loadColumnNamesNormalized(sourceTableQualified);
            if (!columns.contains(eventTypeFieldName.trim())) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Поле «Тип события» отсутствует в выбранной таблице");
            }
            Set<String> selectablePaths = loadDbTableSelectableFieldValueSet(sourceTableQualified);
            for (String ex : excludedNorm) {
                if (!selectablePaths.contains(ex)) {
                    throw new ResponseStatusException(
                        HttpStatus.BAD_REQUEST,
                        "Поле-исключение «" + ex + "» отсутствует в выбранной таблице"
                    );
                }
                if (ex.equals(eventTypeFieldName.trim())) {
                    throw new ResponseStatusException(
                        HttpStatus.BAD_REQUEST,
                        "Поле-исключение не может совпадать с полем «Тип события»"
                    );
                }
            }
            return;
        }

        if ("KAFKA_TOPIC".equals(parameterSource)) {
            if (eventTypeFieldName.isEmpty()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Укажите поле «Тип события»");
            }
            Set<String> keys = loadKafkaKeyNameSet();
            if (!keys.contains(eventTypeFieldName.trim())) {
                throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Поле «Тип события» отсутствует в сообщениях топика Kafka"
                );
            }
            for (String ex : excludedNorm) {
                if (!kafkaExclusionMatchesAnyPath(ex, keys)) {
                    throw new ResponseStatusException(
                        HttpStatus.BAD_REQUEST,
                        "Поле-исключение «" + ex + "» не совпадает с путём в топике и не является префиксом вложенного пути"
                    );
                }
                if (ex.equals(eventTypeFieldName.trim())) {
                    throw new ResponseStatusException(
                        HttpStatus.BAD_REQUEST,
                        "Поле-исключение не может совпадать с полем «Тип события»"
                    );
                }
            }
        }
    }

    /** Все пути из топика (включая узлы) — валидация поля типа события и префиксных исключений. */
    private Set<String> loadKafkaKeyNameSet() {
        try {
            Set<String> keys = new HashSet<>();
            for (String k : kafkaEventProducerService.collectAllKafkaDotPathsFromRecentMessagesUnfiltered(120)) {
                keys.add(k.trim());
            }
            return keys;
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage());
        } catch (Exception e) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST,
                e.getMessage() != null ? e.getMessage() : "Не удалось прочитать сообщения Kafka"
            );
        }
    }

    /**
     * @param verifyTableExists если true — для внешней таблицы ({@code schema.table}) проверяем наличие в БД профиля;
     *     для {@link #CATALOG_INTERNAL} наличие таблицы не проверяем (сохранение настроек не должно зависеть от миграции).
     */
    private void validateCatalogRef(String eventTypesCatalogRef, boolean verifyTableExists) {
        if (CATALOG_INTERNAL.equals(eventTypesCatalogRef)) {
            return;
        }
        try {
            splitQualifiedTable(eventTypesCatalogRef);
        } catch (ResponseStatusException e) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST,
                "Справочник типов событий: укажите «" + CATALOG_INTERNAL + "» или таблицу вида schema.table"
            );
        }
        if (verifyTableExists && !qualifiedTableExists(eventTypesCatalogRef)) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST,
                "Таблица справочника типов событий не найдена в базе, заданной в профиле подключения"
            );
        }
    }

    private boolean qualifiedTableExists(String qualifiedNameRaw) {
        String[] st = splitQualifiedTable(qualifiedNameRaw);
        ActiveDatabaseJdbc c = databaseProfilesService.getActiveDatabaseJdbc();
        try (Connection conn = DriverManager.getConnection(c.jdbcUrl(), c.username(), c.password())) {
            try (
                PreparedStatement ps =
                    conn.prepareStatement(
                        """
                        select 1
                        from information_schema.tables
                        where table_schema = ? and table_name = ? and table_type = 'BASE TABLE'
                        limit 1
                        """
                    )
            ) {
                ps.setString(1, st[0]);
                ps.setString(2, st[1]);
                try (ResultSet rs = ps.executeQuery()) {
                    return rs.next();
                }
            }
        } catch (ResponseStatusException e) {
            throw e;
        } catch (Exception e) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST,
                e.getMessage() != null ? e.getMessage() : "Не удалось проверить таблицу в БД"
            );
        }
    }

    private Set<String> loadColumnNamesNormalized(String qualifiedNameRaw) {
        String[] st = splitQualifiedTable(qualifiedNameRaw);
        ActiveDatabaseJdbc c = databaseProfilesService.getActiveDatabaseJdbc();
        try (Connection conn = DriverManager.getConnection(c.jdbcUrl(), c.username(), c.password())) {
            try (
                PreparedStatement ps =
                    conn.prepareStatement(
                        """
                        select column_name
                        from information_schema.columns
                        where table_schema = ? and table_name = ?
                        """
                    )
            ) {
                ps.setString(1, st[0]);
                ps.setString(2, st[1]);
                Set<String> out = new HashSet<>();
                try (ResultSet rs = ps.executeQuery()) {
                    while (rs.next()) {
                        String cn = rs.getString(1);
                        if (cn != null && !cn.isBlank()) {
                            out.add(cn.trim());
                        }
                    }
                }
                return out;
            }
        } catch (ResponseStatusException e) {
            throw e;
        } catch (Exception e) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST,
                e.getMessage() != null ? e.getMessage() : "Не удалось прочитать столбцы таблицы"
            );
        }
    }

    private Map<String, Object> mapRowToApiItem(Map<String, Object> row) {
        Map<String, Object> item = new LinkedHashMap<>();
        if (row == null || row.isEmpty()) {
            item.put("id", "");
            item.put("parameterSource", "MANUAL");
            item.put("sourceTableQualified", "");
            item.put("eventTypeFieldName", "");
            item.put("eventTypesCatalogRef", CATALOG_INTERNAL);
            item.put("useKafkaJsonPaths", false);
            item.put("excludedFieldNames", List.of());
            return item;
        }
        item.put("id", row.get("id") == null ? "" : String.valueOf(row.get("id")));
        String ps = str(firstRow(row, "parameter_source", "parameterSource"), "MANUAL");
        item.put("parameterSource", normalizeSource(ps));
        item.put("sourceTableQualified", str(firstRow(row, "source_table_qualified", "sourceTableQualified"), ""));
        item.put("eventTypeFieldName", str(firstRow(row, "event_type_field_name", "eventTypeFieldName"), ""));
        item.put(
            "eventTypesCatalogRef",
            normalizeCatalogRef(str(firstRow(row, "event_types_catalog_ref", "eventTypesCatalogRef"), CATALOG_INTERNAL))
        );
        item.put(
            "excludedFieldNames",
            parseExcludedFromJsonString(firstRow(row, "excluded_field_names_json", "excludedFieldNamesJson"))
        );
        item.put(
            "useKafkaJsonPaths",
            parseSettingsBoolean(firstRow(row, "use_kafka_json_paths", "useKafkaJsonPaths")));
        return item;
    }

    private static boolean parseSettingsBoolean(Object raw) {
        if (raw == null) {
            return false;
        }
        if (raw instanceof Boolean b) {
            return b;
        }
        String s = String.valueOf(raw).trim().toLowerCase(Locale.ROOT);
        return "true".equals(s) || "1".equals(s) || "yes".equals(s);
    }

    /** JDBC map keys для строки source-settings: предпочитаем snake_case из SQL, fallback на camelCase. */
    private static Object firstRow(Map<String, Object> row, String snake, String camel) {
        if (row == null || row.isEmpty()) {
            return null;
        }
        if (row.containsKey(snake)) {
            return row.get(snake);
        }
        if (row.containsKey(camel)) {
            return row.get(camel);
        }
        for (Map.Entry<String, Object> e : row.entrySet()) {
            String k = e.getKey();
            if (k != null && (snake.equalsIgnoreCase(k) || camel.equalsIgnoreCase(k))) {
                return e.getValue();
            }
        }
        return null;
    }

    private static Object firstBody(Map<String, Object> body, String camel, String snake) {
        if (body == null || body.isEmpty()) {
            return null;
        }
        if (body.containsKey(camel)) {
            return body.get(camel);
        }
        if (body.containsKey(snake)) {
            return body.get(snake);
        }
        for (Map.Entry<String, Object> e : body.entrySet()) {
            String k = e.getKey();
            if (k != null && (camel.equalsIgnoreCase(k) || snake.equalsIgnoreCase(k))) {
                return e.getValue();
            }
        }
        return null;
    }

    private List<String> parseExcludedFromJsonString(Object raw) {
        if (raw == null) {
            return List.of();
        }
        String text = String.valueOf(raw).trim();
        if (text.isEmpty() || "null".equalsIgnoreCase(text)) {
            return List.of();
        }
        try {
            JsonNode n = objectMapper.readTree(text);
            if (!n.isArray()) {
                return List.of();
            }
            List<String> out = new ArrayList<>();
            for (JsonNode el : n) {
                if (el != null && el.isTextual()) {
                    String s = el.asText().trim();
                    if (!s.isEmpty()) {
                        out.add(s);
                    }
                }
            }
            return out;
        } catch (Exception e) {
            return List.of();
        }
    }

    private List<String> parseExcludedFieldNames(Object raw) {
        if (raw == null) {
            return List.of();
        }
        if (raw instanceof List<?> list) {
            List<String> out = new ArrayList<>();
            for (Object o : list) {
                if (o == null) {
                    continue;
                }
                String s = String.valueOf(o).trim();
                if (!s.isEmpty()) {
                    out.add(s);
                }
            }
            return out;
        }
        if (raw instanceof String s) {
            return parseExcludedFromJsonString(s);
        }
        return List.of();
    }

    private static String str(Object v, String defaultValue) {
        if (v == null) {
            return defaultValue;
        }
        String s = String.valueOf(v).trim();
        return s.isEmpty() ? defaultValue : s;
    }

    private static String normalizeSource(String raw) {
        String u = raw == null ? "" : raw.trim().toUpperCase();
        if (!SOURCE_KINDS.contains(u)) {
            return "MANUAL";
        }
        return u;
    }

    private static String normalizeCatalogRef(String raw) {
        if (raw == null || raw.isBlank()) {
            return "";
        }
        String t = raw.trim();
        if (CATALOG_INTERNAL.equalsIgnoreCase(t)) {
            return CATALOG_INTERNAL;
        }
        return t;
    }

    private Map<String, UUID> loadCatalogCodeToId(String eventTypesCatalogRef) {
        if (CATALOG_INTERNAL.equals(eventTypesCatalogRef)) {
            return repo.loadInternalEventTypeCodesToIds();
        }
        ActiveDatabaseJdbc c = databaseProfilesService.getActiveDatabaseJdbc();
        try (Connection conn = DriverManager.getConnection(c.jdbcUrl(), c.username(), c.password())) {
            return loadExternalCatalogCodeToId(eventTypesCatalogRef, conn);
        } catch (SQLException e) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST,
                e.getMessage() != null ? e.getMessage() : "Не удалось прочитать справочник типов событий");
        }
    }

    private Map<String, UUID> loadExternalCatalogCodeToId(String qualified, Connection conn) throws SQLException {
        String[] st = splitQualifiedTable(qualified);
        String sql =
            "select id, btrim(coalesce(code::text, '')) as code from "
                + pgQuoteIdent(st[0])
                + "."
                + pgQuoteIdent(st[1])
                + " where btrim(coalesce(code::text, '')) <> ''";
        Map<String, UUID> m = new LinkedHashMap<>();
        try (PreparedStatement ps = conn.prepareStatement(sql); ResultSet rs = ps.executeQuery()) {
            while (rs.next()) {
                Object idRaw = rs.getObject("id");
                UUID id = null;
                if (idRaw instanceof UUID u) {
                    id = u;
                } else if (idRaw != null) {
                    try {
                        id = UUID.fromString(String.valueOf(idRaw));
                    } catch (IllegalArgumentException ignored) {
                        continue;
                    }
                }
                String code = rs.getString("code");
                if (id != null && code != null && !code.isBlank()) {
                    m.putIfAbsent(code.trim(), id);
                }
            }
        }
        return m;
    }

    private Map<String, Object> syncFromDatabaseTable(
        String sourceTableQualified,
        String eventTypeFieldName,
        Set<String> excludedForScan,
        Map<String, UUID> catalogCodeToId,
        boolean useKafkaJsonPaths
    ) throws Exception {
        DiscoverBundle b =
            buildDatabaseTableDiscoverBundle(
                sourceTableQualified, eventTypeFieldName, excludedForScan, catalogCodeToId, useKafkaJsonPaths);
        return applyDiscoveries(
            b.discovered(),
            b.pathByAttr(),
            "Авто (таблица БД)",
            "DB_TABLE",
            b.dbTableAutoUniversal(),
            b.kafkaValueShapeByDotPath(),
            b.dbTableKafkaJsonPathResolvedAttributeCodes());
    }

    private DiscoverBundle buildDatabaseTableDiscoverBundle(
        String sourceTableQualified,
        String eventTypeFieldName,
        Set<String> excludedForScan,
        Map<String, UUID> catalogCodeToId,
        boolean useKafkaJsonPaths
    ) throws Exception {
        String[] st = splitQualifiedTable(sourceTableQualified);
        List<DirectEventParameterSourceTableColumn> columns = loadTableColumnsWithJsonFlag(sourceTableQualified);
        Map<String, Set<UUID>> discovered = new LinkedHashMap<>();
        Map<String, String> pathByAttr = new LinkedHashMap<>();
        Map<String, Boolean> attrTouchedAsTableColumn = new LinkedHashMap<>();
        Map<String, Boolean> attrTouchedInsideJsonColumn = new LinkedHashMap<>();
        /* Пути внутри JSON колонок накапливаем и один раз прогоняем через resolveKafkaAttributeCodesFromFullPaths — иначе коды вида FIELD вместо UPDATED_POSITIONS_FIELD и слияние с Kafka не срабатывает. */
        Map<String, Set<UUID>> jsonPathToEventTypeIds = new LinkedHashMap<>();

        ActiveDatabaseJdbc c = databaseProfilesService.getActiveDatabaseJdbc();
        String fromClause = pgQuoteIdent(st[0]) + "." + pgQuoteIdent(st[1]);
        String sql = "select * from %s limit %d".formatted(fromClause, DB_TABLE_SYNC_ROW_SCAN_LIMIT);

        try (Connection conn = DriverManager.getConnection(c.jdbcUrl(), c.username(), c.password())) {
            try (PreparedStatement ps = conn.prepareStatement(sql); ResultSet rs = ps.executeQuery()) {
            while (rs.next()) {
                Object evObj = getResultSetValueIgnoreCase(rs, eventTypeFieldName);
                if (evObj == null) {
                    continue;
                }
                String evStr = String.valueOf(evObj).trim();
                if (evStr.isEmpty()) {
                    continue;
                }
                UUID etId = resolveEventTypeId(catalogCodeToId, evStr);
                if (etId == null) {
                    continue;
                }

                for (DirectEventParameterSourceTableColumn col : columns) {
                    if (excludedForScan.contains(col.name())) {
                        continue;
                    }
                    if (col.jsonLike()) {
                        Integer idx = findColumnIndex(rs, col.name());
                        if (idx == null) {
                            continue;
                        }
                        Object jo = rs.getObject(idx);
                        if (jo == null) {
                            continue;
                        }
                        String js = jo.toString();
                        if (js.isBlank()) {
                            continue;
                        }
                        JsonNode node;
                        try {
                            node = objectMapper.readTree(js);
                        } catch (Exception e) {
                            continue;
                        }
                        node = KafkaEventProducerService.drillStringJsonLayers(node, objectMapper);
                        if (node == null || (!node.isObject() && !node.isArray())) {
                            continue;
                        }
                        TreeSet<String> paths = new TreeSet<>();
                        KafkaEventProducerService.collectKafkaSyncDotPaths(
                            node, col.name(), paths, 0, objectMapper);
                        for (String path : paths) {
                            if (isUnderExcludedKafkaPath(path, excludedForScan)) {
                                continue;
                            }
                            if (!jsonPathPresentInColumnJsonForDirectSync(node, path, col.name(), objectMapper)) {
                                continue;
                            }
                            jsonPathToEventTypeIds.computeIfAbsent(path, k -> new LinkedHashSet<>()).add(etId);
                        }
                    } else {
                        Integer idx = findColumnIndex(rs, col.name());
                        if (idx == null) {
                            continue;
                        }
                        Object v = rs.getObject(idx);
                        if (v == null || rs.wasNull()) {
                            continue;
                        }
                        String asText = String.valueOf(v).trim();
                        if (asText.isEmpty()) {
                            continue;
                        }
                        /* Колонки text/varchar с вложенным JSON (как eventAttributes у CLAIM_SAP_ASYNC): иначе jsonLike=false и updatedPositions не сканируются. */
                        if (KafkaEventProducerService.looksLikeJsonText(asText)) {
                            try {
                                JsonNode embedded = objectMapper.readTree(asText);
                                if (embedded != null
                                    && !embedded.isNull()
                                    && (embedded.isObject() || embedded.isArray())) {
                                    JsonNode em = KafkaEventProducerService.drillStringJsonLayers(embedded, objectMapper);
                                    if (em == null || (!em.isObject() && !em.isArray())) {
                                        continue;
                                    }
                                    TreeSet<String> paths = new TreeSet<>();
                                    KafkaEventProducerService.collectKafkaSyncDotPaths(
                                        em, col.name(), paths, 0, objectMapper);
                                    for (String path : paths) {
                                        if (isUnderExcludedKafkaPath(path, excludedForScan)) {
                                            continue;
                                        }
                                        if (!jsonPathPresentInColumnJsonForDirectSync(
                                            em, path, col.name(), objectMapper)) {
                                            continue;
                                        }
                                        jsonPathToEventTypeIds.computeIfAbsent(path, k -> new LinkedHashSet<>()).add(etId);
                                    }
                                    continue;
                                }
                            } catch (Exception ignored) {
                                // не JSON — ниже как скаляр
                            }
                        }
                        String a = discoverFromTablePath(discovered, pathByAttr, col.name(), etId);
                        attrTouchedAsTableColumn.put(a, true);
                    }
                }
            }
            }
            mergeTopLevelJsonbKeysIntoSyncDiscoveries(
                conn,
                st[0],
                st[1],
                eventTypeFieldName,
                columns,
                excludedForScan,
                catalogCodeToId,
                jsonPathToEventTypeIds);
        }
        if (!jsonPathToEventTypeIds.isEmpty()) {
            Map<String, String> attrByFullPath =
                resolveKafkaAttributeCodesFromFullPaths(new ArrayList<>(jsonPathToEventTypeIds.keySet()));
            for (Map.Entry<String, Set<UUID>> pe : jsonPathToEventTypeIds.entrySet()) {
                String path = pe.getKey();
                String attr = attrByFullPath.get(path);
                if (attr == null || attr.isBlank()) {
                    attr = pathToAttributeCodeLastSegment(path);
                }
                for (UUID id : pe.getValue()) {
                    putDiscoveryWithAttrCode(discovered, pathByAttr, path, id, attr);
                    attrTouchedInsideJsonColumn.put(attr, true);
                }
            }
        }
        LinkedHashSet<String> autoUniversal = new LinkedHashSet<>();
        for (String attrKey : discovered.keySet()) {
            if (Boolean.TRUE.equals(attrTouchedAsTableColumn.get(attrKey))
                && !Boolean.TRUE.equals(attrTouchedInsideJsonColumn.get(attrKey))) {
                autoUniversal.add(attrKey);
            }
        }
        Map<String, KafkaPathValueShape> kafkaShapes = null;
        Set<String> dbTableKafkaJsonPathResolvedAttrs = null;
        if (useKafkaJsonPaths) {
            try {
                KafkaMergeForDbTableResult merged =
                    mergeKafkaJsonPathsIntoTablePathByAttr(pathByAttr, excludedForScan);
                if (merged != null && !merged.attributeCodesResolvedViaKafka().isEmpty()) {
                    kafkaShapes = merged.valueShapesByDotPath();
                    dbTableKafkaJsonPathResolvedAttrs = merged.attributeCodesResolvedViaKafka();
                } else if (merged != null) {
                    kafkaShapes = merged.valueShapesByDotPath();
                    dbTableKafkaJsonPathResolvedAttrs = null;
                } else {
                    dbTableKafkaJsonPathResolvedAttrs = null;
                }
            } catch (Exception ignored) {
                kafkaShapes = null;
                dbTableKafkaJsonPathResolvedAttrs = null;
            }
        }
        return new DiscoverBundle(
            discovered, pathByAttr, autoUniversal, kafkaShapes, dbTableKafkaJsonPathResolvedAttrs);
    }

    /**
     * Результат слияния путей таблицы с топиком: формы значений только для подставленных Kafka-путей и множество кодов
     * атрибутов, для которых путь взят из Kafka.
     */
    private record KafkaMergeForDbTableResult(
        Map<String, KafkaPathValueShape> valueShapesByDotPath,
        Set<String> attributeCodesResolvedViaKafka
    ) {}

    /**
     * Результат сканирования источника без записи в БД — для предпросмотра / точечного обновления связей одного параметра.
     */
    private record DiscoverBundle(
        Map<String, Set<UUID>> discovered,
        Map<String, String> pathByAttr,
        Set<String> dbTableAutoUniversal,
        Map<String, KafkaPathValueShape> kafkaValueShapeByDotPath,
        Set<String> dbTableKafkaJsonPathResolvedAttributeCodes
    ) {}

    /**
     * Для атрибутов, найденных по таблице, подставляет dot-путь как в топике Kafka (если код совпал с разметкой Kafka),
     * и возвращает формы по подставленным путям и множество кодов с успешным сопоставлением; иначе {@code null}.
     */
    private KafkaMergeForDbTableResult mergeKafkaJsonPathsIntoTablePathByAttr(
        Map<String, String> pathByAttr,
        Set<String> excludedForScan
    ) throws Exception {
        List<Map<String, Object>> msgs = kafkaEventProducerService.peekRecentMessages(200);
        TreeSet<String> unionEligible = new TreeSet<>();
        for (Map<String, Object> m : msgs) {
            JsonNode root = parseKafkaPeekMessageJsonRoot(m);
            if (root == null) {
                continue;
            }
            unionEligible.addAll(kafkaEligiblePathsForSync(root, excludedForScan));
        }
        if (unionEligible.isEmpty()) {
            return null;
        }
        Map<String, String> pathToAttr = resolveKafkaAttributeCodesFromFullPaths(new ArrayList<>(unionEligible));
        Map<String, String> attrToPreferredKafkaPath = new LinkedHashMap<>();
        for (String path : unionEligible) {
            String attr = pathToAttr.get(path);
            if (attr != null && !attr.isBlank()) {
                attrToPreferredKafkaPath.putIfAbsent(attr, path);
            }
        }
        if (attrToPreferredKafkaPath.isEmpty()) {
            return null;
        }
        LinkedHashSet<String> kafkaPathsForShapes = new LinkedHashSet<>();
        LinkedHashSet<String> attrsMergedFromKafka = new LinkedHashSet<>();
        for (Map.Entry<String, String> e : new ArrayList<>(pathByAttr.entrySet())) {
            String attr = e.getKey();
            String kafkaPath = attrToPreferredKafkaPath.get(attr);
            if (kafkaPath != null && !kafkaPath.isBlank()) {
                pathByAttr.put(attr, kafkaPath);
                kafkaPathsForShapes.add(kafkaPath);
                attrsMergedFromKafka.add(attr);
            }
        }
        if (kafkaPathsForShapes.isEmpty()) {
            return null;
        }
        return new KafkaMergeForDbTableResult(
            buildKafkaPathValueShapesByDotPath(msgs, kafkaPathsForShapes), Set.copyOf(attrsMergedFromKafka));
    }

    private Map<String, Object> syncFromKafkaTopic(
        String eventTypeFieldName,
        Set<String> excludedForScan,
        Map<String, UUID> catalogCodeToId
    ) throws Exception {
        DiscoverBundle b = buildKafkaDiscoverBundle(eventTypeFieldName, excludedForScan, catalogCodeToId);
        return applyDiscoveries(
            b.discovered(),
            b.pathByAttr(),
            "Авто (Kafka)",
            "KAFKA_TOPIC",
            null,
            b.kafkaValueShapeByDotPath(),
            null);
    }

    private DiscoverBundle buildKafkaDiscoverBundle(
        String eventTypeFieldName,
        Set<String> excludedForScan,
        Map<String, UUID> catalogCodeToId
    ) throws Exception {
        Map<String, Set<UUID>> discovered = new LinkedHashMap<>();
        Map<String, String> pathByAttr = new LinkedHashMap<>();
        List<Map<String, Object>> msgs = kafkaEventProducerService.peekRecentMessages(200);
        TreeSet<String> unionEligible = new TreeSet<>();
        Set<UUID> eventTypesSeenInTopic = new LinkedHashSet<>();
        List<List<String>> eligiblePerMessage = new ArrayList<>();

        for (Map<String, Object> m : msgs) {
            JsonNode root = parseKafkaPeekMessageJsonRoot(m);
            if (root == null) {
                eligiblePerMessage.add(List.of());
                continue;
            }
            List<String> eligible = kafkaEligiblePathsForSync(root, excludedForScan);
            eligiblePerMessage.add(eligible);
            unionEligible.addAll(eligible);
            UUID etId = resolveKafkaMessageEventTypeId(root, eventTypeFieldName, catalogCodeToId);
            if (etId != null) {
                eventTypesSeenInTopic.add(etId);
            }
        }

        Map<String, String> attrByPathFull =
            resolveKafkaAttributeCodesFromFullPaths(new ArrayList<>(unionEligible));

        for (int i = 0; i < msgs.size(); i++) {
            JsonNode root = parseKafkaPeekMessageJsonRoot(msgs.get(i));
            if (root == null) {
                continue;
            }
            UUID etId = resolveKafkaMessageEventTypeId(root, eventTypeFieldName, catalogCodeToId);
            if (etId == null) {
                continue;
            }
            for (String path : eligiblePerMessage.get(i)) {
                String attr = attrByPathFull.get(path);
                if (attr != null && !attr.isBlank()) {
                    putDiscoveryWithAttrCode(discovered, pathByAttr, path, etId, attr);
                }
            }
        }

        Set<UUID> fallbackEventTypes =
            eventTypesSeenInTopic.isEmpty()
                ? new LinkedHashSet<>(catalogCodeToId.values())
                : eventTypesSeenInTopic;

        for (String path : unionEligible) {
            String attr = attrByPathFull.get(path);
            if (attr == null || attr.isBlank()) {
                continue;
            }
            pathByAttr.putIfAbsent(attr, path);
            Set<UUID> bag = discovered.computeIfAbsent(attr, k -> new LinkedHashSet<>());
            if (bag.isEmpty()) {
                bag.addAll(fallbackEventTypes);
            }
        }

        Map<String, KafkaPathValueShape> kafkaShapesByPath =
            buildKafkaPathValueShapesByDotPath(msgs, unionEligible);
        return new DiscoverBundle(discovered, pathByAttr, null, kafkaShapesByPath, null);
    }

    private JsonNode parseKafkaPeekMessageJsonRoot(Map<String, Object> m) {
        if (m == null) {
            return null;
        }
        Object val = m.get("value");
        if (val == null) {
            return null;
        }
        String text = String.valueOf(val).trim();
        if (text.isEmpty()) {
            return null;
        }
        try {
            return objectMapper.readTree(text);
        } catch (Exception e) {
            return null;
        }
    }

    /**
     * Все dot-пути из сообщения, подходящие под синк: и родители ({@code updatedPositions}), и листья
     * ({@code updatedPositions.field}), без отбрасывания внутренних узлов.
     * Поля со значением JSON {@code null} тоже учитываются, если ключ присутствует в структуре.
     */
    private List<String> kafkaEligiblePathsForSync(JsonNode root, Set<String> excludedForScan) {
        TreeSet<String> paths = new TreeSet<>();
        KafkaEventProducerService.collectKafkaSyncDotPaths(root, "", paths, 0, objectMapper);
        List<String> eligible = new ArrayList<>();
        for (String path : paths) {
            if (isUnderExcludedKafkaPath(path, excludedForScan)) {
                continue;
            }
            if (!KafkaEventProducerService.kafkaSyncPathPresentForParameterSync(root, path, objectMapper)) {
                continue;
            }
            eligible.add(path);
        }
        return eligible;
    }

    private UUID resolveKafkaMessageEventTypeId(
        JsonNode root,
        String eventTypeFieldName,
        Map<String, UUID> catalogCodeToId
    ) {
        if (root == null || eventTypeFieldName == null || eventTypeFieldName.isBlank()) {
            return null;
        }
        JsonNode evNode =
            KafkaEventProducerService.resolveKafkaSyncPath(
                root, eventTypeFieldName.trim(), objectMapper);
        if (evNode == null || evNode.isNull()) {
            return null;
        }
        if (!evNode.isTextual()) {
            return null;
        }
        String evStr = evNode.asText().trim();
        if (evStr.isEmpty()) {
            return null;
        }
        return resolveEventTypeId(catalogCodeToId, evStr);
    }

    /**
     * Вид значения и тип результата для синхронизации из Kafka по фактическому JSON-узлу пути (массив → TABLE/JSON).
     */
    private record KafkaPathValueShape(String valueKind, String resultType) {}

    private static KafkaPathValueShape classifyKafkaJsonNodeForDirectParameter(JsonNode n) {
        if (n == null || n.isNull()) {
            return new KafkaPathValueShape("SCALAR", "STRING");
        }
        if (n.isArray()) {
            return new KafkaPathValueShape("TABLE", "JSON");
        }
        if (n.isObject()) {
            return new KafkaPathValueShape("ROW", "JSON");
        }
        if (n.isBoolean()) {
            return new KafkaPathValueShape("SCALAR", "BOOLEAN");
        }
        if (n.isNumber()) {
            return new KafkaPathValueShape("SCALAR", "NUMBER");
        }
        return new KafkaPathValueShape("SCALAR", "STRING");
    }

    private Map<String, KafkaPathValueShape> buildKafkaPathValueShapesByDotPath(
        List<Map<String, Object>> msgs, Collection<String> dotPaths
    ) {
        Map<String, KafkaPathValueShape> out = new LinkedHashMap<>();
        if (dotPaths == null || dotPaths.isEmpty()) {
            return out;
        }
        for (String path : dotPaths) {
            if (path == null || path.isBlank()) {
                continue;
            }
            KafkaPathValueShape shape = null;
            for (Map<String, Object> m : msgs) {
                JsonNode root = parseKafkaPeekMessageJsonRoot(m);
                if (root == null) {
                    continue;
                }
                JsonNode n = KafkaEventProducerService.resolveKafkaSyncPath(root, path, objectMapper);
                if (n != null && !n.isNull()) {
                    shape = classifyKafkaJsonNodeForDirectParameter(n);
                    break;
                }
            }
            out.put(path, shape != null ? shape : new KafkaPathValueShape("SCALAR", "STRING"));
        }
        return out;
    }

    /**
     * @param dbTableAutoUniversalAttrs коды параметра ({@link #pathToAttributeCodeLastSegment}), которые при синхронизации
     *     из таблицы БД встречаются только как явные колонки исходной таблицы (не путь внутри json-колонки); {@code null}
     *     для Kafka.
     * @param kafkaValueShapeByDotPath вид значения по dot-пути для Kafka-синка; {@code null} для таблицы БД.
     * @param dbTableKafkaJsonPathResolvedAttributeCodes при синхронизации из таблицы БД с опцией путей Kafka: не {@code null}
     *     — признак «активен» только у атрибутов из этого множества (остальные неактивны для ручной правки); {@code null}
     *     — прежнее поведение (все создаются активными).
     */
    private Map<String, Object> applyDiscoveries(
        Map<String, Set<UUID>> discovered,
        Map<String, String> pathByAttr,
        String descriptionPrefix,
        String recordSource,
        Set<String> dbTableAutoUniversalAttrs,
        Map<String, KafkaPathValueShape> kafkaValueShapeByDotPath,
        Set<String> dbTableKafkaJsonPathResolvedAttributeCodes
    ) {
        int created = 0;
        int updated = 0;
        int linksUpserted = 0;
        int deactivated = 0;
        LinkedHashSet<String> syncedAttributeCodes = new LinkedHashSet<>();

        for (Map.Entry<String, Set<UUID>> e : discovered.entrySet()) {
            String attr = e.getKey();
            if (attr == null || attr.isBlank()) {
                continue;
            }
            Set<UUID> found = e.getValue();
            if (found == null || found.isEmpty()) {
                continue;
            }
            String dotPath = pathByAttr.get(attr);
            if (dotPath == null || dotPath.isBlank()) {
                continue;
            }
            String jsonPath = toJsonPath(dotPath);
            boolean universal =
                dbTableAutoUniversalAttrs != null && dbTableAutoUniversalAttrs.contains(attr);

            KafkaPathValueShape shape =
                kafkaValueShapeByDotPath == null ? null : kafkaValueShapeByDotPath.get(dotPath);
            String valueKind = shape == null ? "SCALAR" : shape.valueKind();
            String resultType = shape == null ? "STRING" : shape.resultType();

            boolean parameterActive =
                dbTableKafkaJsonPathResolvedAttributeCodes == null
                    || dbTableKafkaJsonPathResolvedAttributeCodes.isEmpty()
                    || dbTableKafkaJsonPathResolvedAttributeCodes.contains(attr);

            UUID depId =
                repo.findDirectEventParameterIdByAttributeCode(attr)
                    .orElse(null);
            if (depId != null && repo.isDirectEventParameterManualSource(depId)) {
                continue;
            }

            syncedAttributeCodes.add(attr.trim());

            if (depId == null) {
                String newId =
                    repo.insertDirectEventParameter(
                        new NotificationSchemaRepository.DirectEventParameterWrite(
                            attr,
                            descriptionPrefix,
                            jsonPath,
                            valueKind,
                            resultType,
                            parameterActive,
                            universal,
                            recordSource));
                depId = UUID.fromString(newId);
                created++;
                if (universal) {
                    repo.replaceDirectEventParameterEventTypes(depId, List.of());
                } else {
                    deactivated += repo.deactivateDirectEventParameterEventTypeLinksExcept(depId, new ArrayList<>(found));
                    for (UUID et : found) {
                        repo.upsertDirectEventParameterEventTypeLink(depId, et, true);
                        linksUpserted++;
                    }
                }
            } else {
                Map<String, Object> erow = repo.getDirectEventParameterById(depId);
                String description = erow == null ? "" : str(erow.get("description"), "");
                if (description.isBlank()) {
                    description = descriptionPrefix;
                }
                repo.updateDirectEventParameter(
                    depId,
                    new NotificationSchemaRepository.DirectEventParameterWrite(
                        attr,
                        description,
                        jsonPath,
                        valueKind,
                        resultType,
                        parameterActive,
                        universal,
                        recordSource));
                updated++;
                if (universal) {
                    repo.replaceDirectEventParameterEventTypes(depId, List.of());
                } else {
                    deactivated += repo.deactivateDirectEventParameterEventTypeLinksExcept(depId, new ArrayList<>(found));
                    for (UUID et : found) {
                        repo.upsertDirectEventParameterEventTypeLink(depId, et, true);
                        linksUpserted++;
                    }
                }
            }
        }

        NotificationSchemaRepository.AutoDepPurgeResult purge =
            repo.deleteAutoDirectEventParametersNotInAttributeCodes(syncedAttributeCodes);

        LinkedHashMap<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        out.put("createdParameters", created);
        out.put("updatedParameters", updated);
        out.put("deletedParameters", purge.deletedCount());
        out.put("skippedDeletesDueToReferences", purge.skippedReferencedCount());
        out.put("upsertedLinks", linksUpserted);
        out.put("deactivatedLinks", deactivated);
        out.put("distinctAttributes", discovered.size());
        return out;
    }

    private static String discoverFromTablePath(
        Map<String, Set<UUID>> discovered,
        Map<String, String> pathByAttr,
        String dotPath,
        UUID eventTypeId
    ) {
        String attr = pathToAttributeCodeLastSegment(dotPath);
        putDiscoveryWithAttrCode(discovered, pathByAttr, dotPath, eventTypeId, attr);
        return attr;
    }

    private static void putDiscovery(
        Map<String, Set<UUID>> discovered,
        Map<String, String> pathByAttr,
        String dotPath,
        UUID eventTypeId
    ) {
        discoverFromTablePath(discovered, pathByAttr, dotPath, eventTypeId);
    }

    private static void putDiscoveryWithAttrCode(
        Map<String, Set<UUID>> discovered,
        Map<String, String> pathByAttr,
        String dotPath,
        UUID eventTypeId,
        String attributeCode
    ) {
        if (eventTypeId == null || dotPath == null || dotPath.isBlank()) {
            return;
        }
        if (attributeCode == null || attributeCode.isBlank()) {
            return;
        }
        pathByAttr.putIfAbsent(attributeCode, dotPath);
        discovered.computeIfAbsent(attributeCode, k -> new LinkedHashSet<>()).add(eventTypeId);
    }

    /**
     * Код параметра для одного сообщения Kafka: по умолчанию последний сегмент пути; при коллизии имён
     * расширяем суффикс (родительский узел, …), пока коды не разойдутся.
     */
    private static Map<String, String> resolveKafkaAttributeCodes(List<String> paths) {
        List<String> distinct = paths.stream().distinct().toList();
        if (distinct.isEmpty()) {
            return Map.of();
        }
        Map<String, Integer> suffixLen = new LinkedHashMap<>();
        for (String p : distinct) {
            int n = pathPartCount(p);
            suffixLen.put(p, n > 0 ? 1 : 0);
        }
        final int maxIter = distinct.size() * 32 + 16;
        for (int iter = 0; iter < maxIter; iter++) {
            Map<String, List<String>> codeToPaths = new LinkedHashMap<>();
            for (String p : distinct) {
                int k = suffixLen.get(p);
                if (k <= 0) {
                    continue;
                }
                int n = pathPartCount(p);
                int kk = Math.max(1, Math.min(k, n));
                String code = suffixSegmentsToCode(p, kk);
                if (!code.isEmpty()) {
                    codeToPaths.computeIfAbsent(code, x -> new ArrayList<>()).add(p);
                }
            }
            boolean bumped = false;
            for (List<String> group : codeToPaths.values()) {
                if (group.size() <= 1) {
                    continue;
                }
                for (String p : group) {
                    int n = pathPartCount(p);
                    int k = suffixLen.get(p);
                    if (k < n) {
                        suffixLen.put(p, k + 1);
                        bumped = true;
                    }
                }
            }
            if (!bumped) {
                break;
            }
        }
        Map<String, String> out = new LinkedHashMap<>();
        for (String p : distinct) {
            int k = suffixLen.get(p);
            int n = pathPartCount(p);
            if (n == 0 || k <= 0) {
                continue;
            }
            int kk = Math.max(1, Math.min(k, n));
            String code = suffixSegmentsToCode(p, kk);
            if (!code.isEmpty()) {
                out.put(p, code);
            }
        }
        return out;
    }

    /**
     * Код параметра по полному пути в Kafka: после снятия верхнего сегмента конверта — все оставшиеся сегменты пути
     * (родитель и потомок), в UPPER_SNAKE через «_». Если одинаковый относительный путь приходит из разных full-путей
     * или итоговые коды совпали — разведение через {@link #resolveKafkaAttributeCodes} по полным путям.
     */
    private static Map<String, String> resolveKafkaAttributeCodesFromFullPaths(List<String> fullPaths) {
        List<String> distinctFull =
            fullPaths.stream().map(String::trim).filter(s -> !s.isEmpty()).distinct().toList();
        if (distinctFull.isEmpty()) {
            return Map.of();
        }
        Map<String, String> relByFull = new LinkedHashMap<>();
        for (String f : distinctFull) {
            relByFull.put(f, kafkaStripTopLevelSegmentForCode(f));
        }
        Map<String, List<String>> fullPathsByRel = new LinkedHashMap<>();
        for (String f : distinctFull) {
            fullPathsByRel.computeIfAbsent(relByFull.get(f), x -> new ArrayList<>()).add(f);
        }
        Map<String, String> out = new LinkedHashMap<>();
        for (List<String> group : fullPathsByRel.values()) {
            if (group.size() == 1) {
                String f = group.get(0);
                String rel = relByFull.get(f);
                int n = pathPartCount(rel);
                if (n <= 0) {
                    continue;
                }
                String code = suffixSegmentsToCode(rel, n);
                if (!code.isEmpty()) {
                    out.put(f, code);
                }
            } else {
                out.putAll(resolveKafkaAttributeCodes(group));
            }
        }
        return disambiguateGlobalKafkaCodeCollisions(out);
    }

    /** Сводит случайные совпадения кодов у разных путей после построения по относительному пути. */
    private static Map<String, String> disambiguateGlobalKafkaCodeCollisions(Map<String, String> pathToCode) {
        Map<String, List<String>> codeToPaths = new LinkedHashMap<>();
        for (Map.Entry<String, String> e : pathToCode.entrySet()) {
            if (e.getValue() == null || e.getValue().isBlank()) {
                continue;
            }
            codeToPaths.computeIfAbsent(e.getValue(), x -> new ArrayList<>()).add(e.getKey());
        }
        Map<String, String> result = new LinkedHashMap<>(pathToCode);
        for (List<String> paths : codeToPaths.values()) {
            if (paths.size() <= 1) {
                continue;
            }
            result.putAll(resolveKafkaAttributeCodes(paths));
        }
        return result;
    }

    private static String kafkaStripTopLevelSegmentForCode(String fullPath) {
        List<String> parts = pathParts(fullPath);
        if (parts.size() <= 1) {
            return fullPath;
        }
        return String.join(".", parts.subList(1, parts.size()));
    }

    private static List<String> pathParts(String dotPath) {
        if (dotPath == null || dotPath.isBlank()) {
            return List.of();
        }
        List<String> out = new ArrayList<>();
        for (String raw : dotPath.split("\\.")) {
            if (raw == null) {
                continue;
            }
            String t = raw.trim();
            if (!t.isEmpty()) {
                out.add(t);
            }
        }
        return out;
    }

    private static int pathPartCount(String dotPath) {
        return pathParts(dotPath).size();
    }

    private static String suffixSegmentsToCode(String dotPath, int suffixLen) {
        List<String> parts = pathParts(dotPath);
        if (parts.isEmpty() || suffixLen < 1) {
            return "";
        }
        int n = parts.size();
        int k = Math.min(suffixLen, n);
        int start = n - k;
        StringJoiner j = new StringJoiner("_");
        for (int i = start; i < n; i++) {
            String seg = segmentToUpperSnake(parts.get(i));
            if (!seg.isEmpty()) {
                j.add(seg);
            }
        }
        return j.toString();
    }

    /** Последний сегмент пути (колонка или конечный ключ в JSON), в UPPER_SNAKE — для синхронизации из таблицы БД. */
    private static String pathToAttributeCodeLastSegment(String dotPath) {
        if (dotPath == null || dotPath.isBlank()) {
            return "";
        }
        List<String> parts = pathParts(dotPath);
        for (int i = parts.size() - 1; i >= 0; i--) {
            String seg = segmentToUpperSnake(parts.get(i));
            if (!seg.isEmpty()) {
                return seg;
            }
        }
        return "";
    }

    private static String segmentToUpperSnake(String seg) {
        if (seg == null || seg.isBlank()) {
            return "";
        }
        String s = seg.trim().replace('-', '_');
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '_') {
                if (!sb.isEmpty() && sb.charAt(sb.length() - 1) != '_') {
                    sb.append('_');
                }
                continue;
            }
            if (Character.isUpperCase(c)
                && i > 0
                && !sb.isEmpty()
                && sb.charAt(sb.length() - 1) != '_'
                && Character.isLowerCase(s.charAt(i - 1))) {
                sb.append('_');
            }
            sb.append(Character.toUpperCase(c));
        }
        return sb.toString();
    }

    private static String toJsonPath(String dotPath) {
        if (dotPath == null || dotPath.isBlank()) {
            return "$";
        }
        return "$." + dotPath;
    }

    private static UUID resolveEventTypeId(Map<String, UUID> catalogCodeToId, String eventCodeRaw) {
        if (eventCodeRaw == null) {
            return null;
        }
        String t = eventCodeRaw.trim();
        if (t.isEmpty()) {
            return null;
        }
        UUID id = catalogCodeToId.get(t);
        if (id != null) {
            return id;
        }
        for (Map.Entry<String, UUID> e : catalogCodeToId.entrySet()) {
            if (t.equalsIgnoreCase(e.getKey())) {
                return e.getValue();
            }
        }
        return null;
    }

    /**
     * Путь внутри JSON колонки существует (в т.ч. значение JSON {@code null}), в том же смысле, что и при сканировании Kafka.
     */
    private static boolean jsonPathPresentInColumnJsonForDirectSync(
        JsonNode root, String fullPath, String columnName, ObjectMapper objectMapper) {
        if (root == null || fullPath == null || columnName == null || objectMapper == null) {
            return false;
        }
        if (!fullPath.startsWith(columnName + ".")) {
            return false;
        }
        String rel = fullPath.substring(columnName.length() + 1);
        if (rel.isEmpty()) {
            return root != null;
        }
        return KafkaEventProducerService.kafkaSyncPathPresentForParameterSync(root, rel, objectMapper);
    }

    /** Исключение из настроек допустимо, если совпадает с путём или является префиксом (отсечь поддерево). */
    private static boolean kafkaExclusionMatchesAnyPath(String exRaw, Set<String> allPaths) {
        if (exRaw == null || allPaths == null) {
            return false;
        }
        String ex = exRaw.trim();
        if (ex.isEmpty()) {
            return false;
        }
        for (String p : allPaths) {
            if (p == null) {
                continue;
            }
            String t = p.trim();
            if (t.equals(ex) || t.startsWith(ex + ".")) {
                return true;
            }
        }
        return false;
    }

    /**
     * Исключение: точное совпадение dot-пути или вложенность под исключённым префиксом (как колонка JSON целиком).
     */
    private static boolean isUnderExcludedKafkaPath(String path, Set<String> excludedForScan) {
        if (path == null || path.isBlank()) {
            return true;
        }
        for (String ex : excludedForScan) {
            if (ex == null || ex.isBlank()) {
                continue;
            }
            if (path.equals(ex) || path.startsWith(ex + ".")) {
                return true;
            }
        }
        return false;
    }

    private List<DirectEventParameterSourceTableColumn> loadTableColumnsWithJsonFlag(String qualifiedNameRaw) {
        String[] st = splitQualifiedTable(qualifiedNameRaw);
        ActiveDatabaseJdbc c = databaseProfilesService.getActiveDatabaseJdbc();
        try (Connection conn = DriverManager.getConnection(c.jdbcUrl(), c.username(), c.password())) {
            try (
                PreparedStatement ps =
                    conn.prepareStatement(
                        """
                        select column_name, udt_name, data_type
                        from information_schema.columns
                        where table_schema = ? and table_name = ?
                        order by ordinal_position
                        """
                    )) {
                ps.setString(1, st[0]);
                ps.setString(2, st[1]);
                List<DirectEventParameterSourceTableColumn> out = new ArrayList<>();
                try (ResultSet rs = ps.executeQuery()) {
                    while (rs.next()) {
                        String name = rs.getString("column_name");
                        if (name == null || name.isBlank()) {
                            continue;
                        }
                        String udt = rs.getString("udt_name");
                        String dt = rs.getString("data_type");
                        out.add(new DirectEventParameterSourceTableColumn(name.trim(), isJsonLike(udt, dt)));
                    }
                }
                return out;
            }
        } catch (ResponseStatusException e) {
            throw e;
        } catch (Exception e) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST, e.getMessage() != null ? e.getMessage() : "Не удалось прочитать столбцы таблицы");
        }
    }

    private static boolean isJsonLike(String udtName, String dataType) {
        if (udtName != null && ("json".equalsIgnoreCase(udtName) || "jsonb".equalsIgnoreCase(udtName))) {
            return true;
        }
        return dataType != null && ("json".equalsIgnoreCase(dataType) || "jsonb".equalsIgnoreCase(dataType));
    }

    /** text / varchar / character — возможный JSON в строке (см. {@link #listDbColumns}). */
    private static boolean isTextLikeDataType(String dataType) {
        if (dataType == null) {
            return false;
        }
        String u = dataType.toLowerCase(Locale.ROOT);
        return "text".equals(u) || u.contains("char");
    }

    private static Object getResultSetValueIgnoreCase(ResultSet rs, String wanted) throws SQLException {
        Integer idx = findColumnIndex(rs, wanted);
        return idx == null ? null : rs.getObject(idx);
    }

    private static Integer findColumnIndex(ResultSet rs, String wanted) throws SQLException {
        ResultSetMetaData md = rs.getMetaData();
        String w = wanted.toLowerCase(Locale.ROOT);
        for (int i = 1; i <= md.getColumnCount(); i++) {
            if (md.getColumnLabel(i).toLowerCase(Locale.ROOT).equals(w)) {
                return i;
            }
        }
        return null;
    }

    private static String pgQuoteIdent(String ident) {
        if (ident == null) {
            return "\"\"";
        }
        return "\"" + ident.replace("\"", "\"\"") + "\"";
    }

    private static String[] splitQualifiedTable(String qualifiedNameRaw) {
        String q = qualifiedNameRaw == null ? "" : qualifiedNameRaw.trim();
        int dot = q.indexOf('.');
        if (dot <= 0 || dot == q.length() - 1) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Укажите таблицу в виде schema.table");
        }
        return new String[] { q.substring(0, dot), q.substring(dot + 1) };
    }
}
