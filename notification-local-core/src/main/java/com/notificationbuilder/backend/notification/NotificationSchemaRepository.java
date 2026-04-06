package com.notificationbuilder.backend.notification;

import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.SQLException;
import java.sql.Types;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import org.springframework.lang.Nullable;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.jdbc.core.DataClassRowMapper;
import org.springframework.jdbc.core.ResultSetExtractor;
import org.springframework.jdbc.core.SqlParameterValue;
import org.springframework.jdbc.core.namedparam.BeanPropertySqlParameterSource;
import org.springframework.jdbc.core.namedparam.EmptySqlParameterSource;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class NotificationSchemaRepository {

    private static final ObjectMapper RUNTIME_JSON = new ObjectMapper();

    /** Поле {@code field} — как во фронте (camelCase), только из белого списка. */
    public record AttributeQueryGroupSort(String field, String direction) {}

    /** Сортировка списка косвенных атрибутов. */
    public record ResolvedAttributeSort(String field, String direction) {}

    /** Сортировка списка прямых параметров события. */
    public record DirectEventParameterSort(String field, String direction) {}

    private static final Map<String, String> AQG_SORT_COLUMN_SQL =
        Map.of(
            "code", "code collate \"C\"",
            "name", "name collate \"C\"",
            "rowMode", "row_mode",
            "isActive", "is_active");

    private final NamedParameterJdbcTemplate jdbc;
    private final String tblAttributeQueryGroup;
    private final String tblResolvedAttributeDefinition;
    private final String tblDirectEventParameter;
    private final String tblTemplate;
    private final String tblTemplateChannel;
    private final String tblTemplatePlaceholder;
    private final String tblTemplateChannelRecipientBinding;
    private final String tblRegistrationRule;
    private final String tblIncomingEventLog;
    private final String tblPreparedNotification;
    private final String tblPreparedNotificationRecipient;
    private final String tblDirectEventParameterSource;
    private final String tblDirectEventParameterFieldExclusion;
    private final String tblDirectEventParameterEventType;
    private final String tblEventTypes;
    /** Справочник терминов NB: код и описание ({@code sp_notification.notification_term}). */
    private final String tblNotificationTerm;
    private final String tblChannel;
    private final String notificationDataSchema;

    private volatile boolean eventTypesTableEnsured;

    private volatile boolean notificationTermsTableEnsured;

    /** Колонка {@code comment_text} в {@link #tblIncomingEventLog} (добавляется идемпотентно). */
    private volatile boolean incomingEventLogCommentColumnEnsured;

    /** Колонка {@code record_url} в {@link #tblIncomingEventLog} (добавляется идемпотентно). */
    private volatile boolean incomingEventLogRecordUrlColumnEnsured;

    /** Колонка {@code platform_context_code} в {@link #tblIncomingEventLog} (идемпотентно). */
    private volatile boolean incomingEventLogPlatformContextColumnEnsured;

    /** Колонка {@code record_url} в {@link #tblPreparedNotification} (добавляется идемпотентно). */
    private volatile boolean preparedNotificationRecordUrlColumnEnsured;

    /** Схема прямых параметров + связей с типами (если миграцию ещё не накатывали). */
    private volatile boolean directEventParameterListInfrastructureEnsured;

    /** Колонка {@code use_kafka_json_paths} в {@link #tblDirectEventParameterSource} (добавляется идемпотентно). */
    private volatile boolean directEventParameterSourceUseKafkaJsonPathsEnsured;

    /** Колонка {@code nonactive_reason} в {@link #tblAttributeQueryGroup} (добавляется идемпотентно). */
    private volatile boolean attributeQueryGroupNonactiveReasonColumnEnsured;

    private final Map<String, String> templateSortColumnSql;

    private static final Map<String, String> EVENT_TYPE_SORT_COLUMN_SQL =
        Map.of("code", "code collate \"C\"", "name", "name collate \"C\"");

    private static final Map<String, String> NOTIFICATION_TERM_SORT_COLUMN_SQL =
        Map.of("code", "code collate \"C\"", "description", "description collate \"C\"");

    /** Без {@code queryForList}/{@code ColumnMapRowMapper}: устойчиво к метаданным PG и коллизиям имён колонок. */
    private static Map<String, Object> eventTypeIdCodeNameRow(ResultSet rs) throws SQLException {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("id", rs.getString("id"));
        row.put("code", rs.getString("code"));
        row.put("name", rs.getString("name"));
        return row;
    }

    private static Map<String, Object> notificationTermIdCodeDescriptionRow(ResultSet rs) throws SQLException {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("id", rs.getString("id"));
        row.put("code", rs.getString("code"));
        row.put("description", rs.getString("description"));
        return row;
    }

    /**
     * Явные ключи для {@link NotificationIncomingEventRuntimeService}: иначе {@code queryForList} под PG может
     * отдавать метки колонок в нижнем регистре ({@code matchmode}), и {@code getOrDefault("matchMode", "ALWAYS")}
     * отключает проверку {@code conditions_json}.
     */
    private static Map<String, Object> registrationRuleRuntimeRow(ResultSet rs) throws SQLException {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("id", rs.getString("id"));
        row.put("code", rs.getString("code"));
        row.put("eventTypeCode", rs.getString("event_type_code"));
        row.put("priority", rs.getObject("priority"));
        row.put("matchMode", rs.getString("match_mode"));
        row.put("conditionsJson", rs.getString("conditions_json"));
        row.put("templateId", rs.getString("template_id"));
        return row;
    }

    private final String sqlTemplateEventTypeCodesAgg;

    private final String sqlTemplateEventTypeCodesAggTpl;

    public NotificationSchemaRepository(
        NamedParameterJdbcTemplate namedParameterJdbcTemplate,
        NotificationDataSchemaProperties notificationDataSchemaProperties
    ) {
        this.jdbc = namedParameterJdbcTemplate;
        this.tblAttributeQueryGroup = notificationDataSchemaProperties.qualify("attribute_query_group");
        this.tblResolvedAttributeDefinition = notificationDataSchemaProperties.qualify("resolved_attribute_definition");
        this.tblDirectEventParameter = notificationDataSchemaProperties.qualify("direct_event_parameter");
        this.tblTemplate = notificationDataSchemaProperties.qualify("template");
        this.tblTemplateChannel = notificationDataSchemaProperties.qualify("template_channel");
        this.tblTemplatePlaceholder = notificationDataSchemaProperties.qualify("template_placeholder");
        this.tblTemplateChannelRecipientBinding =
            notificationDataSchemaProperties.qualify("template_channel_recipient_binding");
        this.tblRegistrationRule = notificationDataSchemaProperties.qualify("registration_rule");
        this.tblIncomingEventLog = notificationDataSchemaProperties.qualify("incoming_event_log");
        this.tblPreparedNotification = notificationDataSchemaProperties.qualify("prepared_notification");
        this.tblPreparedNotificationRecipient =
            notificationDataSchemaProperties.qualify("prepared_notification_recipient");
        this.tblDirectEventParameterSource = notificationDataSchemaProperties.qualify("direct_event_parameter_source");
        this.tblDirectEventParameterFieldExclusion =
            notificationDataSchemaProperties.qualify("direct_event_parameter_field_exclusion");
        this.tblDirectEventParameterEventType =
            notificationDataSchemaProperties.qualify("direct_event_parameter_event_type");
        this.tblEventTypes = notificationDataSchemaProperties.qualify("event_types");
        this.tblNotificationTerm = notificationDataSchemaProperties.qualify("notification_term");
        this.tblChannel = notificationDataSchemaProperties.qualify("channel");
        this.notificationDataSchema = notificationDataSchemaProperties.getSchema();
        this.templateSortColumnSql =
            Map.of(
                "code", "t.code collate \"C\"",
                "name", "coalesce(t.name,'') collate \"C\"",
                "eventTypeCode",
                "(select coalesce(min(sub.v) collate \"C\", '') from (select distinct btrim(cast(r.event_type_code as text)) as v"
                    + " from " + tblRegistrationRule + " r where r.template_id = t.id"
                    + " and btrim(coalesce(cast(r.event_type_code as text), '')) <> '') sub)",
                "version", "t.version",
                "isActive", "t.is_active");
        this.sqlTemplateEventTypeCodesAgg =
            "coalesce((\n"
                + "  select string_agg(sub.v, ', ' order by sub.v collate \"C\")\n"
                + "  from (\n"
                + "    select distinct btrim(cast(r.event_type_code as text)) as v\n"
                + "    from "
                + tblRegistrationRule
                + " r\n"
                + "    where r.template_id = t.id\n"
                + "      and btrim(coalesce(cast(r.event_type_code as text), '')) <> ''\n"
                + "  ) sub\n"
                + "), '')";
        this.sqlTemplateEventTypeCodesAggTpl =
            "coalesce((\n"
                + "  select string_agg(sub.v, ', ' order by sub.v collate \"C\")\n"
                + "  from (\n"
                + "    select distinct btrim(cast(r.event_type_code as text)) as v\n"
                + "    from "
                + tblRegistrationRule
                + " r\n"
                + "    where r.template_id = tpl.id\n"
                + "      and btrim(coalesce(cast(r.event_type_code as text), '')) <> ''\n"
                + "  ) sub\n"
                + "), '')";
    }

    private static MapSqlParameterSource p(Map<String, ?> m) {
        return new MapSqlParameterSource(m);
    }

    // --- attribute query groups ---

    private record AqgListWhere(String whereClause, Map<String, Object> params) {}

    private static final Set<String> AQG_ROW_MODE_FILTER_CODES = Set.of("SINGLE_ROW", "MANY_ROWS");

    private static List<String> normalizeAqgRowModeFilters(@Nullable Collection<String> raw) {
        if (raw == null || raw.isEmpty()) {
            return List.of();
        }
        LinkedHashSet<String> out = new LinkedHashSet<>();
        for (String s : raw) {
            if (s == null) {
                continue;
            }
            String u = s.trim().toUpperCase(Locale.ROOT);
            if (AQG_ROW_MODE_FILTER_CODES.contains(u)) {
                out.add(u);
            }
        }
        return new ArrayList<>(out);
    }

    /** Идемпотентно добавляет {@code nonactive_reason} в таблицу групп SQL. */
    private void ensureAttributeQueryGroupNonactiveReasonColumnExists() {
        if (attributeQueryGroupNonactiveReasonColumnEnsured) {
            return;
        }
        synchronized (this) {
            if (attributeQueryGroupNonactiveReasonColumnEnsured) {
                return;
            }
            jdbc.getJdbcTemplate()
                .execute(
                    "alter table "
                        + tblAttributeQueryGroup
                        + " add column if not exists nonactive_reason text");
            attributeQueryGroupNonactiveReasonColumnEnsured = true;
        }
    }

    private AqgListWhere buildAttributeQueryGroupListWhere(
        String codeRaw,
        String nameRaw,
        String qLegacy,
        @Nullable Collection<String> rowModesRaw,
        Boolean isActive
    ) {
        Map<String, Object> pm = new HashMap<>();
        List<String> cond = new ArrayList<>();
        String code = normalizeSearch(codeRaw);
        String name = normalizeSearch(nameRaw);
        String legacyQ = normalizeSearch(qLegacy);
        List<String> rmList = normalizeAqgRowModeFilters(rowModesRaw);
        if (!code.isEmpty()) {
            cond.add("code ilike :aqgFCode");
            pm.put("aqgFCode", "%" + code + "%");
        }
        if (!name.isEmpty()) {
            cond.add("name ilike :aqgFName");
            pm.put("aqgFName", "%" + name + "%");
        }
        if (code.isEmpty() && name.isEmpty() && !legacyQ.isEmpty()) {
            cond.add("(code ilike :aqgFQ or name ilike :aqgFQ)");
            pm.put("aqgFQ", "%" + legacyQ + "%");
        }
        if (!rmList.isEmpty()) {
            cond.add("coalesce(row_mode, 'SINGLE_ROW') in (:aqgFRmList)");
            pm.put("aqgFRmList", rmList);
        }
        if (isActive != null) {
            cond.add("is_active = :aqgFActive");
            pm.put("aqgFActive", isActive);
        }
        String where = cond.isEmpty() ? "" : "where " + String.join(" and ", cond);
        return new AqgListWhere(where, pm);
    }

    private String buildAttributeQueryGroupOrderBy(List<AttributeQueryGroupSort> sortRules) {
        if (sortRules == null || sortRules.isEmpty()) {
            return "order by code collate \"C\"";
        }
        List<String> chunks = new ArrayList<>();
        for (AttributeQueryGroupSort rule : sortRules) {
            String expr = AQG_SORT_COLUMN_SQL.get(rule.field());
            if (expr == null) {
                continue;
            }
            String dir = "DESC".equalsIgnoreCase(rule.direction()) ? "desc" : "asc";
            chunks.add(expr + " " + dir + " nulls last");
        }
        if (chunks.isEmpty()) {
            return "order by code collate \"C\"";
        }
        return "order by " + String.join(", ", chunks);
    }

    public int countAttributeQueryGroups(
        String code, String name, String q, @Nullable List<String> rowModes, Boolean isActive
    ) {
        ensureAttributeQueryGroupNonactiveReasonColumnExists();
        AqgListWhere w = buildAttributeQueryGroupListWhere(code, name, q, rowModes, isActive);
        Integer n =
            jdbc.queryForObject(
                "select count(*)::int from " + tblAttributeQueryGroup + " " + w.whereClause,
                p(w.params),
                Integer.class
            );
        return n == null ? 0 : n;
    }

    public List<Map<String, Object>> listAttributeQueryGroups(
        String code,
        String name,
        String q,
        @Nullable List<String> rowModes,
        Boolean isActive,
        List<AttributeQueryGroupSort> sortRules,
        int limit,
        int offset
    ) {
        ensureAttributeQueryGroupNonactiveReasonColumnExists();
        AqgListWhere w = buildAttributeQueryGroupListWhere(code, name, q, rowModes, isActive);
        Map<String, Object> m = new HashMap<>(w.params);
        m.put("limit", limit);
        m.put("offset", offset);
        String orderBy = buildAttributeQueryGroupOrderBy(sortRules);
        return jdbc.queryForList(
            """
            select id::text as id, code, name, name_eng, sql_text as "sqlText",
              parameters_json::text as "parametersJson", row_mode as "rowMode",
              data_source_hint as "dataSourceHint", is_active as "isActive",
              coalesce(nonactive_reason, '') as "nonactiveReason",
              created_at as "createdAt", updated_at as "updatedAt"
            from """
                + " "
                + tblAttributeQueryGroup
                + " "
                + """
            %s
            %s
            limit :limit offset :offset
            """.formatted(w.whereClause, orderBy),
            p(m)
        );
    }

    public Map<String, Object> getAttributeQueryGroupById(UUID id) {
        ensureAttributeQueryGroupNonactiveReasonColumnExists();
        List<Map<String, Object>> rows = jdbc.queryForList(
            """
            select id::text as id, code, name, name_eng, sql_text as "sqlText",
              parameters_json::text as "parametersJson", row_mode as "rowMode",
              data_source_hint as "dataSourceHint", is_active as "isActive",
              coalesce(nonactive_reason, '') as "nonactiveReason",
              created_at as "createdAt", updated_at as "updatedAt"
            from """
                + " "
                + tblAttributeQueryGroup
                + " "
                + """
            where id = :id
            """,
            p(Map.of("id", id))
        );
        return rows.isEmpty() ? null : rows.get(0);
    }

    /**
     * Косвенные атрибуты, привязанные к группе и помеченные неактивными (для политики сохранения группы).
     */
    public List<String> listInactiveResolvedAttributeCodesLinkedToQueryGroup(UUID groupId) {
        if (groupId == null) {
            return List.of();
        }
        return jdbc.queryForList(
            """
            select attribute_code from """
                + " "
                + tblResolvedAttributeDefinition
                + """
             where query_group_id = :id and is_active = false
             order by attribute_code collate "C"
            """,
            p(Map.of("id", groupId)),
            String.class
        );
    }

    /**
     * Прямые параметры из каталога, перечисленные в {@code from_attribute} параметров группы и неактивные.
     */
    public List<String> listInactiveDirectAttributeCodesFromParametersJson(String parametersJson) {
        ensureDirectEventParameterListInfrastructureExists();
        LinkedHashSet<String> codes = new LinkedHashSet<>();
        String raw = parametersJson == null || parametersJson.isBlank() ? "[]" : parametersJson.trim();
        try {
            JsonNode arr = RUNTIME_JSON.readTree(raw);
            if (arr != null && arr.isArray()) {
                for (JsonNode el : arr) {
                    if (el != null && el.isObject()) {
                        String from = el.path("from_attribute").asText("").trim();
                        if (!from.isEmpty()) {
                            codes.add(from);
                        }
                    }
                }
            }
        } catch (Exception e) {
            return List.of();
        }
        if (codes.isEmpty()) {
            return List.of();
        }
        return jdbc.queryForList(
            """
            select attribute_code from """
                + " "
                + tblDirectEventParameter
                + """
             where is_active = false and attribute_code in (:codes)
             order by attribute_code collate "C"
            """,
            p(Map.of("codes", new ArrayList<>(codes))),
            String.class
        );
    }

    public String insertAttributeQueryGroup(AttributeQueryGroupWrite row) {
        ensureAttributeQueryGroupNonactiveReasonColumnExists();
        Map<String, Object> m = new HashMap<>();
        m.put("code", row.code());
        m.put("name", row.name());
        m.put("sqlText", row.sqlText());
        m.put("parametersJson", row.parametersJson());
        m.put("rowMode", row.rowMode());
        m.put("dataSourceHint", row.dataSourceHint());
        m.put("isActive", row.isActive());
        m.put("nonactiveReason", emptyToNull(row.nonactiveReason()));
        return jdbc.queryForObject(
            """
            insert into """ + " " + tblAttributeQueryGroup + """
              (code, name, name_eng, sql_text, parameters_json, row_mode, data_source_hint, is_active, nonactive_reason)
            values
              (:code, :name, :name, :sqlText, cast(:parametersJson as jsonb), :rowMode, :dataSourceHint, :isActive, :nonactiveReason)
            returning id::text
            """,
            p(m),
            String.class
        );
    }

    public int updateAttributeQueryGroup(UUID id, AttributeQueryGroupWrite row) {
        ensureAttributeQueryGroupNonactiveReasonColumnExists();
        Map<String, Object> m = new HashMap<>();
        m.put("id", id);
        m.put("code", row.code());
        m.put("name", row.name());
        m.put("sqlText", row.sqlText());
        m.put("parametersJson", row.parametersJson());
        m.put("rowMode", row.rowMode());
        m.put("dataSourceHint", row.dataSourceHint());
        m.put("isActive", row.isActive());
        m.put("nonactiveReason", emptyToNull(row.nonactiveReason()));
        return jdbc.update(
            """
            update """
                + " "
                + tblAttributeQueryGroup
                + " "
                + """
            set
              code = :code,
              name = :name,
              sql_text = :sqlText,
              parameters_json = cast(:parametersJson as jsonb),
              row_mode = :rowMode,
              data_source_hint = :dataSourceHint,
              is_active = :isActive,
              nonactive_reason = :nonactiveReason,
              updated_at = CURRENT_TIMESTAMP
            where id = :id
            """,
            p(m)
        );
    }

    public int deleteAttributeQueryGroup(UUID id) {
        return jdbc.update("delete from " + tblAttributeQueryGroup + " where id = :id", p(Map.of("id", id)));
    }

    /** Проверка синтаксиса через EXPLAIN (без выполнения). */
    public void explainNotificationAttributeQuerySql(String sql) {
        jdbc.queryForList("EXPLAIN (FORMAT TEXT) " + sql, EmptySqlParameterSource.INSTANCE);
    }

    public void explainNotificationAttributeQuerySql(String sql, MapSqlParameterSource bindParams) {
        jdbc.queryForList("EXPLAIN (FORMAT TEXT) " + sql, bindParams);
    }

    /**
     * Лейблы колонок результата верхнего SELECT (метаданные JDBC, строк данных нет).
     * Параметры (:name) подставляются с {@code null} — как при EXPLAIN.
     */
    public List<String> listNotificationAttributeQueryOutputColumnLabels(String normalizedSql) {
        String trimmed = normalizedSql == null ? "" : normalizedSql.trim();
        if (trimmed.isEmpty()) {
            return List.of();
        }
        String wrapped = "select * from (\n" + trimmed + "\n) as __nb_ra_colcheck limit 0";
        Map<String, Object> bindMap = NotificationAttributeQuerySqlSupport.buildNamedParameterBindMap(trimmed);
        MapSqlParameterSource mps = new MapSqlParameterSource();
        for (String key : bindMap.keySet()) {
            mps.addValue(key, new SqlParameterValue(Types.OTHER, null));
        }
        return jdbc.query(
            wrapped,
            mps,
            (ResultSetExtractor<List<String>>) rs -> {
                ResultSetMetaData md = rs.getMetaData();
                int n = md.getColumnCount();
                List<String> out = new ArrayList<>(n);
                for (int i = 1; i <= n; i += 1) {
                    out.add(md.getColumnLabel(i));
                }
                return out;
            }
        );
    }

    public List<Map<String, Object>> listQueryGroupOptions() {
        ensureAttributeQueryGroupNonactiveReasonColumnExists();
        return jdbc.queryForList(
            """
            select id::text as id, code, name
            from """
                + " "
                + tblAttributeQueryGroup
                + " "
                + """
            where is_active = true
            order by code collate "C"
            """,
            EmptySqlParameterSource.INSTANCE
        );
    }

    // --- resolved attributes ---

    private record RaListWhere(String whereClause, Map<String, Object> params) {}

    private static final Map<String, String> RA_SORT_COLUMN_SQL =
        Map.of(
            "attributeCode", "d.attribute_code collate \"C\"",
            "description", "coalesce(d.description,'') collate \"C\"",
            "queryGroupCode", "coalesce(g.code,'') collate \"C\"",
            "valueKind", "d.value_kind collate \"C\"",
            "resultType", "d.result_type collate \"C\"",
            "isActive", "d.is_active");

    private static final Set<String> RA_VALUE_KIND_FILTER_CODES = Set.of("SCALAR", "ROW", "TABLE");

    private static final Set<String> RA_RESULT_TYPE_FILTER_CODES =
        Set.of("STRING", "NUMBER", "BOOLEAN", "JSON");

    private static List<String> normalizeRaQueryGroupCodeFilters(@Nullable Collection<String> raw) {
        if (raw == null || raw.isEmpty()) {
            return List.of();
        }
        LinkedHashSet<String> out = new LinkedHashSet<>();
        for (String s : raw) {
            if (s == null) {
                continue;
            }
            String t = s.trim();
            if (!t.isEmpty()) {
                out.add(t);
            }
        }
        return new ArrayList<>(out);
    }

    private static List<String> normalizeRaValueKindFilters(@Nullable Collection<String> raw) {
        if (raw == null || raw.isEmpty()) {
            return List.of();
        }
        LinkedHashSet<String> out = new LinkedHashSet<>();
        for (String s : raw) {
            if (s == null) {
                continue;
            }
            String u = s.trim().toUpperCase(Locale.ROOT);
            if (RA_VALUE_KIND_FILTER_CODES.contains(u)) {
                out.add(u);
            }
        }
        return new ArrayList<>(out);
    }

    private static List<String> normalizeRaResultTypeFilters(@Nullable Collection<String> raw) {
        if (raw == null || raw.isEmpty()) {
            return List.of();
        }
        LinkedHashSet<String> out = new LinkedHashSet<>();
        for (String s : raw) {
            if (s == null) {
                continue;
            }
            String u = s.trim().toUpperCase(Locale.ROOT);
            if (RA_RESULT_TYPE_FILTER_CODES.contains(u)) {
                out.add(u);
            }
        }
        return new ArrayList<>(out);
    }

    private RaListWhere buildResolvedAttributeListWhere(
        String attributeCodeRaw,
        String descriptionRaw,
        @Nullable Collection<String> queryGroupCodesRaw,
        @Nullable Collection<String> valueKindsRaw,
        @Nullable Collection<String> resultTypesRaw,
        String qLegacy,
        Boolean isActive
    ) {
        Map<String, Object> pm = new HashMap<>();
        List<String> cond = new ArrayList<>();
        String ac = normalizeSearch(attributeCodeRaw);
        String desc = normalizeSearch(descriptionRaw);
        String legacyQ = normalizeSearch(qLegacy);
        List<String> qgList = normalizeRaQueryGroupCodeFilters(queryGroupCodesRaw);
        List<String> vkList = normalizeRaValueKindFilters(valueKindsRaw);
        List<String> rtList = normalizeRaResultTypeFilters(resultTypesRaw);
        if (!ac.isEmpty()) {
            cond.add("d.attribute_code ilike :raFAttrCode");
            pm.put("raFAttrCode", "%" + ac + "%");
        }
        if (!desc.isEmpty()) {
            cond.add("coalesce(d.description,'') ilike :raFDesc");
            pm.put("raFDesc", "%" + desc + "%");
        }
        if (!qgList.isEmpty()) {
            cond.add("g.code in (:raFQgCodes)");
            pm.put("raFQgCodes", qgList);
        }
        if (!vkList.isEmpty()) {
            cond.add("d.value_kind in (:raFVkList)");
            pm.put("raFVkList", vkList);
        }
        if (!rtList.isEmpty()) {
            cond.add("d.result_type in (:raFRtList)");
            pm.put("raFRtList", rtList);
        }
        if (ac.isEmpty()
            && desc.isEmpty()
            && qgList.isEmpty()
            && vkList.isEmpty()
            && rtList.isEmpty()
            && !legacyQ.isEmpty()) {
            cond.add("(d.attribute_code ilike :raFQ or coalesce(d.description,'') ilike :raFQ)");
            pm.put("raFQ", "%" + legacyQ + "%");
        }
        if (isActive != null) {
            cond.add("d.is_active = :raFActive");
            pm.put("raFActive", isActive);
        }
        String where = cond.isEmpty() ? "" : "where " + String.join(" and ", cond);
        return new RaListWhere(where, pm);
    }

    private String buildResolvedAttributeOrderBy(List<ResolvedAttributeSort> sortRules) {
        if (sortRules == null || sortRules.isEmpty()) {
            return "order by d.attribute_code collate \"C\"";
        }
        List<String> chunks = new ArrayList<>();
        for (ResolvedAttributeSort rule : sortRules) {
            String expr = RA_SORT_COLUMN_SQL.get(rule.field());
            if (expr == null) {
                continue;
            }
            String dir = "DESC".equalsIgnoreCase(rule.direction()) ? "desc" : "asc";
            chunks.add(expr + " " + dir + " nulls last");
        }
        if (chunks.isEmpty()) {
            return "order by d.attribute_code collate \"C\"";
        }
        return "order by " + String.join(", ", chunks);
    }

    public int countResolvedAttributes(
        String attributeCode,
        String description,
        @Nullable List<String> queryGroupCode,
        @Nullable List<String> valueKind,
        @Nullable List<String> resultType,
        String q,
        Boolean isActive
    ) {
        RaListWhere w =
            buildResolvedAttributeListWhere(
                attributeCode,
                description,
                queryGroupCode,
                valueKind,
                resultType,
                q,
                isActive);
        Integer n =
            jdbc.queryForObject(
                """
                select count(*)::int from """
                    + " "
                    + tblResolvedAttributeDefinition
                    + " "
                    + """
                d
                left join """
                    + " "
                    + tblAttributeQueryGroup
                    + " "
                    + """
                g on g.id = d.query_group_id
                """
                    + w.whereClause,
                p(w.params),
                Integer.class
            );
        return n == null ? 0 : n;
    }

    public List<Map<String, Object>> listResolvedAttributes(
        String attributeCode,
        String description,
        @Nullable List<String> queryGroupCode,
        @Nullable List<String> valueKind,
        @Nullable List<String> resultType,
        String q,
        Boolean isActive,
        List<ResolvedAttributeSort> sortRules,
        int limit,
        int offset
    ) {
        RaListWhere w =
            buildResolvedAttributeListWhere(
                attributeCode,
                description,
                queryGroupCode,
                valueKind,
                resultType,
                q,
                isActive);
        Map<String, Object> m = new HashMap<>(w.params);
        m.put("limit", limit);
        m.put("offset", offset);
        String orderBy = buildResolvedAttributeOrderBy(sortRules);
        return jdbc.queryForList(
            """
            select d.id::text as "id", d.attribute_code as "attributeCode", d.description,
              d.value_kind as "valueKind", d.result_type as "resultType",
              d.depends_on_codes::text as "dependsOnCodes",
              d.query_group_id::text as "queryGroupId",
              coalesce(g.code, '') as "queryGroupCode",
              g.parameters_json::text as "groupParametersJson",
              d.result_column_alias as "resultColumnAlias",
              d.is_active as "isActive", d.created_at as "createdAt", d.updated_at as "updatedAt"
            from """
                + " "
                + tblResolvedAttributeDefinition
                + " "
                + """
            d
            left join """
                + " "
                + tblAttributeQueryGroup
                + " "
                + """
            g on g.id = d.query_group_id
            %s
            %s
            limit :limit offset :offset
            """.formatted(w.whereClause, orderBy),
            p(m)
        );
    }

    public Map<String, Object> getResolvedAttributeById(UUID id) {
        List<Map<String, Object>> rows = jdbc.queryForList(
            """
            select d.id::text as "id", d.attribute_code as "attributeCode", d.description,
              d.value_kind as "valueKind", d.result_type as "resultType",
              d.depends_on_codes::text as "dependsOnCodes",
              d.query_group_id::text as "queryGroupId",
              coalesce(g.code, '') as "queryGroupCode",
              g.parameters_json::text as "groupParametersJson",
              d.result_column_alias as "resultColumnAlias",
              d.is_active as "isActive", d.created_at as "createdAt", d.updated_at as "updatedAt"
            from """
                + " "
                + tblResolvedAttributeDefinition
                + " "
                + """
            d
            left join """
                + " "
                + tblAttributeQueryGroup
                + " "
                + """
            g on g.id = d.query_group_id
            where d.id = :id
            """,
            p(Map.of("id", id))
        );
        return rows.isEmpty() ? null : rows.get(0);
    }

    public String insertResolvedAttribute(ResolvedAttributeWrite row) {
        Map<String, Object> m = new HashMap<>();
        m.put("attributeCode", row.attributeCode());
        m.put("description", row.description());
        m.put("valueKind", row.valueKind());
        m.put("resultType", row.resultType());
        m.put("dependsOnCodes", row.dependsOnCodes());
        m.put("queryGroupId", row.queryGroupId() == null || row.queryGroupId().isBlank() ? null : row.queryGroupId());
        m.put("resultColumnAlias", row.resultColumnAlias());
        m.put("isActive", row.isActive());
        return jdbc.queryForObject(
            """
            insert into """ + " " + tblResolvedAttributeDefinition + """
              (attribute_code, description, value_kind, result_type, depends_on_codes,
               query_group_id, result_column_alias, is_active)
            values
              (:attributeCode, :description, :valueKind, :resultType, cast(:dependsOnCodes as jsonb),
               cast(nullif(:queryGroupId, '') as uuid), :resultColumnAlias, :isActive)
            returning id::text
            """,
            p(m),
            String.class
        );
    }

    public int updateResolvedAttribute(UUID id, ResolvedAttributeWrite row) {
        Map<String, Object> m = new HashMap<>();
        m.put("id", id);
        m.put("attributeCode", row.attributeCode());
        m.put("description", row.description());
        m.put("valueKind", row.valueKind());
        m.put("resultType", row.resultType());
        m.put("dependsOnCodes", row.dependsOnCodes());
        m.put("queryGroupId", row.queryGroupId() == null || row.queryGroupId().isBlank() ? null : row.queryGroupId());
        m.put("resultColumnAlias", row.resultColumnAlias());
        m.put("isActive", row.isActive());
        return jdbc.update(
            """
            update """
                + " "
                + tblResolvedAttributeDefinition
                + " "
                + """
            set
              attribute_code = :attributeCode,
              description = :description,
              value_kind = :valueKind,
              result_type = :resultType,
              depends_on_codes = cast(:dependsOnCodes as jsonb),
              query_group_id = cast(:queryGroupId as uuid),
              result_column_alias = :resultColumnAlias,
              is_active = :isActive,
              updated_at = CURRENT_TIMESTAMP
            where id = :id
            """,
            p(m)
        );
    }

    public int deleteResolvedAttribute(UUID id) {
        return jdbc.update("delete from " + tblResolvedAttributeDefinition + " where id = :id", p(Map.of("id", id)));
    }

    /** Коды активных расчётных (косвенных) атрибутов — допустимы в {@code {{параметр}}} шаблона канала. */
    public List<String> listActiveResolvedAttributeCodes() {
        return jdbc.queryForList(
            """
            select attribute_code
            from """
                + " "
                + tblResolvedAttributeDefinition
                + " "
                + """
            where is_active = true
            order by attribute_code collate "C"
            """,
            EmptySqlParameterSource.INSTANCE,
            String.class
        );
    }

    /** Все коды расчётных атрибутов (включая неактивные) — для валидации маркеров канала шаблона. */
    public List<String> listAllResolvedAttributeCodes() {
        return jdbc.queryForList(
            """
            select attribute_code
            from """
                + " "
                + tblResolvedAttributeDefinition
                + " order by attribute_code collate \"C\"",
            EmptySqlParameterSource.INSTANCE,
            String.class
        );
    }

    public List<String> listInactiveResolvedAttributeCodes() {
        return jdbc.queryForList(
            """
            select attribute_code
            from """
                + " "
                + tblResolvedAttributeDefinition
                + """
             where is_active = false
            order by attribute_code collate "C"
            """,
            EmptySqlParameterSource.INSTANCE,
            String.class
        );
    }

    // --- direct event parameters (payload JSON metadata) ---

    private record DepListWhere(String whereClause, Map<String, Object> params) {}

    /** Значения {@code record_source}, по которым фильтр списка совпадает по равенству (остальной ввод — по-прежнему ilike). */
    private static final Set<String> DEP_RECORD_SOURCE_EXACT_FILTER_CODES =
        Set.of("MANUAL", "DB_TABLE", "KAFKA_TOPIC");

    private static final Map<String, String> DEP_SORT_COLUMN_SQL =
        Map.of(
            "attributeCode", "d.attribute_code collate \"C\"",
            "description", "coalesce(d.description,'') collate \"C\"",
            "jsonPath", "coalesce(d.json_path,'') collate \"C\"",
            "recordSource", "coalesce(d.record_source,'') collate \"C\"",
            "valueKind", "d.value_kind collate \"C\"",
            "resultType", "d.result_type collate \"C\"",
            "isActive", "d.is_active",
            "isUniversal", "d.is_universal");

    private static final Set<String> DEP_VALUE_KIND_FILTER_CODES = Set.of("SCALAR", "ROW", "TABLE");

    private static final Set<String> DEP_RESULT_TYPE_FILTER_CODES =
        Set.of("STRING", "NUMBER", "BOOLEAN", "JSON");

    private static List<String> normalizeDepValueKindFilters(@Nullable Collection<String> raw) {
        if (raw == null || raw.isEmpty()) {
            return List.of();
        }
        LinkedHashSet<String> out = new LinkedHashSet<>();
        for (String s : raw) {
            if (s == null) {
                continue;
            }
            String u = s.trim().toUpperCase(Locale.ROOT);
            if (DEP_VALUE_KIND_FILTER_CODES.contains(u)) {
                out.add(u);
            }
        }
        return new ArrayList<>(out);
    }

    private static List<String> normalizeDepResultTypeFilters(@Nullable Collection<String> raw) {
        if (raw == null || raw.isEmpty()) {
            return List.of();
        }
        LinkedHashSet<String> out = new LinkedHashSet<>();
        for (String s : raw) {
            if (s == null) {
                continue;
            }
            String u = s.trim().toUpperCase(Locale.ROOT);
            if (DEP_RESULT_TYPE_FILTER_CODES.contains(u)) {
                out.add(u);
            }
        }
        return new ArrayList<>(out);
    }

    private DepListWhere buildDirectEventParameterListWhere(
        String attributeCodeRaw,
        String descriptionRaw,
        String jsonPathRaw,
        @Nullable List<String> valueKindsRaw,
        @Nullable List<String> resultTypesRaw,
        String recordSourceRaw,
        String qLegacy,
        Boolean isActive,
        Boolean isUniversal
    ) {
        Map<String, Object> pm = new HashMap<>();
        List<String> cond = new ArrayList<>();
        String ac = normalizeSearch(attributeCodeRaw);
        String desc = normalizeSearch(descriptionRaw);
        String jp = normalizeSearch(jsonPathRaw);
        List<String> vkList = normalizeDepValueKindFilters(valueKindsRaw);
        List<String> rtList = normalizeDepResultTypeFilters(resultTypesRaw);
        String rs = normalizeSearch(recordSourceRaw);
        String legacyQ = normalizeSearch(qLegacy);
        if (!ac.isEmpty()) {
            cond.add("d.attribute_code ilike :depFAttrCode");
            pm.put("depFAttrCode", "%" + ac + "%");
        }
        if (!desc.isEmpty()) {
            cond.add("coalesce(d.description,'') ilike :depFDesc");
            pm.put("depFDesc", "%" + desc + "%");
        }
        if (!jp.isEmpty()) {
            cond.add("coalesce(d.json_path,'') ilike :depFJp");
            pm.put("depFJp", "%" + jp + "%");
        }
        if (!vkList.isEmpty()) {
            cond.add("d.value_kind in (:depFVkList)");
            pm.put("depFVkList", vkList);
        }
        if (!rtList.isEmpty()) {
            cond.add("d.result_type in (:depFRtList)");
            pm.put("depFRtList", rtList);
        }
        if (!rs.isEmpty()) {
            if (DEP_RECORD_SOURCE_EXACT_FILTER_CODES.contains(rs)) {
                cond.add("d.record_source = :depFRecSrcEq");
                pm.put("depFRecSrcEq", rs);
            } else {
                cond.add("coalesce(cast(d.record_source as text), '') ilike :depFRecSrc");
                pm.put("depFRecSrc", "%" + rs + "%");
            }
        }
        if (ac.isEmpty() && desc.isEmpty() && jp.isEmpty() && vkList.isEmpty() && rtList.isEmpty() && rs.isEmpty() && !legacyQ.isEmpty()) {
            cond.add(
                "(d.attribute_code ilike :depFQ or coalesce(d.description,'') ilike :depFQ"
                    + " or coalesce(d.json_path,'') ilike :depFQ"
                    + " or coalesce(cast(d.record_source as text), '') ilike :depFQ)");
            pm.put("depFQ", "%" + legacyQ + "%");
        }
        if (isActive != null) {
            cond.add("d.is_active = :depFActive");
            pm.put("depFActive", isActive);
        }
        if (isUniversal != null) {
            cond.add("d.is_universal = :depFUniversal");
            pm.put("depFUniversal", isUniversal);
        }
        String where = cond.isEmpty() ? "" : "where " + String.join(" and ", cond);
        return new DepListWhere(where, pm);
    }

    private String buildDirectEventParameterOrderBy(List<DirectEventParameterSort> sortRules) {
        if (sortRules == null || sortRules.isEmpty()) {
            return "order by d.attribute_code collate \"C\"";
        }
        List<String> chunks = new ArrayList<>();
        for (DirectEventParameterSort rule : sortRules) {
            String expr = DEP_SORT_COLUMN_SQL.get(rule.field());
            if (expr == null) {
                continue;
            }
            String dir = "DESC".equalsIgnoreCase(rule.direction()) ? "desc" : "asc";
            chunks.add(expr + " " + dir + " nulls last");
        }
        if (chunks.isEmpty()) {
            return "order by d.attribute_code collate \"C\"";
        }
        return "order by " + String.join(", ", chunks);
    }

    public int countDirectEventParameters(
        String attributeCode,
        String description,
        String jsonPath,
        @Nullable List<String> valueKinds,
        @Nullable List<String> resultTypes,
        String recordSource,
        String q,
        Boolean isActive,
        Boolean isUniversal
    ) {
        ensureDirectEventParameterListInfrastructureExists();
        DepListWhere w =
            buildDirectEventParameterListWhere(
                attributeCode,
                description,
                jsonPath,
                valueKinds,
                resultTypes,
                recordSource,
                q,
                isActive,
                isUniversal);
        Integer n =
            jdbc.queryForObject(
                "select count(*)::int from " + tblDirectEventParameter + " d " + w.whereClause,
                p(w.params),
                Integer.class
            );
        return n == null ? 0 : n;
    }

    public List<Map<String, Object>> listDirectEventParameters(
        String attributeCode,
        String description,
        String jsonPath,
        @Nullable List<String> valueKinds,
        @Nullable List<String> resultTypes,
        String recordSource,
        String q,
        Boolean isActive,
        Boolean isUniversal,
        List<DirectEventParameterSort> sortRules,
        int limit,
        int offset
    ) {
        ensureDirectEventParameterListInfrastructureExists();
        DepListWhere w =
            buildDirectEventParameterListWhere(
                attributeCode,
                description,
                jsonPath,
                valueKinds,
                resultTypes,
                recordSource,
                q,
                isActive,
                isUniversal);
        Map<String, Object> m = new HashMap<>(w.params);
        m.put("limit", limit);
        m.put("offset", offset);
        String orderBy = buildDirectEventParameterOrderBy(sortRules);
        return jdbc.queryForList(
            """
            select d.id::text as "id", d.attribute_code as "attributeCode", d.description,
              d.json_path as "jsonPath",
              d.record_source as "recordSource",
              d.value_kind as "valueKind", d.result_type as "resultType",
              d.is_active as "isActive", d.is_universal as "isUniversal",
              d.created_at as "createdAt", d.updated_at as "updatedAt",
              coalesce((
                select jsonb_agg(
                  jsonb_build_object(
                    'eventTypeId', cast(m.event_type_id as text),
                    'eventTypeCode', coalesce(btrim(cast(et.code as text)), ''),
                    'isActive', m.is_active
                  )
                  order by coalesce(btrim(cast(et.code as text)), '') collate "C")
                """
                + " from "
                + tblDirectEventParameterEventType
                + " m inner join "
                + tblEventTypes
                + " et on et.id = m.event_type_id where m.direct_event_parameter_id = d.id"
                + """
              )
              , '[]'::jsonb)::text as "eventTypeBindings"
            from """
                + " "
                + tblDirectEventParameter
                + " d "
                + w.whereClause
                + " "
                + orderBy
                + """
             limit :limit offset :offset
            """,
            p(m)
        );
    }

    public Map<String, Object> getDirectEventParameterById(UUID id) {
        ensureDirectEventParameterListInfrastructureExists();
        List<Map<String, Object>> rows =
            jdbc.queryForList(
                """
                select d.id::text as "id", d.attribute_code as "attributeCode", d.description,
                  d.json_path as "jsonPath",
                  d.record_source as "recordSource",
                  d.value_kind as "valueKind", d.result_type as "resultType",
                  d.is_active as "isActive", d.is_universal as "isUniversal",
                  d.created_at as "createdAt", d.updated_at as "updatedAt",
                  coalesce((
                    select jsonb_agg(
                      jsonb_build_object(
                        'eventTypeId', cast(m.event_type_id as text),
                        'eventTypeCode', coalesce(btrim(cast(et.code as text)), ''),
                        'isActive', m.is_active
                      )
                      order by coalesce(btrim(cast(et.code as text)), '') collate "C")
                    """
                    + " from "
                    + tblDirectEventParameterEventType
                    + " m inner join "
                    + tblEventTypes
                    + " et on et.id = m.event_type_id where m.direct_event_parameter_id = d.id"
                    + """
                  )
                  , '[]'::jsonb)::text as "eventTypeBindings"
                from """
                    + " "
                    + tblDirectEventParameter
                    + " d where d.id = :id",
                p(Map.of("id", id))
            );
        return rows.isEmpty() ? null : rows.get(0);
    }

    public String insertDirectEventParameter(DirectEventParameterWrite row) {
        Map<String, Object> m = new HashMap<>();
        m.put("attributeCode", row.attributeCode());
        m.put("description", row.description());
        m.put("jsonPath", row.jsonPath());
        m.put("valueKind", row.valueKind());
        m.put("resultType", row.resultType());
        m.put("isActive", row.isActive());
        m.put("isUniversal", row.isUniversal());
        m.put("recordSource", row.recordSource());
        return jdbc.queryForObject(
            """
            insert into """ + " " + tblDirectEventParameter + """
              (attribute_code, description, json_path, value_kind, result_type, is_active, is_universal, record_source)
            values
              (:attributeCode, :description, :jsonPath, :valueKind, :resultType, :isActive, :isUniversal, :recordSource)
            returning id::text
            """,
            p(m),
            String.class
        );
    }

    public int updateDirectEventParameter(UUID id, DirectEventParameterWrite row) {
        Map<String, Object> m = new HashMap<>();
        m.put("id", id);
        m.put("attributeCode", row.attributeCode());
        m.put("description", row.description());
        m.put("jsonPath", row.jsonPath());
        m.put("valueKind", row.valueKind());
        m.put("resultType", row.resultType());
        m.put("isActive", row.isActive());
        m.put("isUniversal", row.isUniversal());
        m.put("recordSource", row.recordSource());
        return jdbc.update(
            """
            update """
                + " "
                + tblDirectEventParameter
                + """
             set
              attribute_code = :attributeCode,
              description = :description,
              json_path = :jsonPath,
              value_kind = :valueKind,
              result_type = :resultType,
              is_active = :isActive,
              is_universal = :isUniversal,
              record_source = :recordSource,
              updated_at = CURRENT_TIMESTAMP
            where id = :id
            """,
            p(m)
        );
    }

    public int setDirectEventParameterUniversal(UUID id, boolean universal) {
        ensureDirectEventParameterListInfrastructureExists();
        return jdbc.update(
            "update "
                + tblDirectEventParameter
                + " set is_universal = :u, updated_at = CURRENT_TIMESTAMP where id = :id",
            p(Map.of("id", id, "u", universal))
        );
    }

    public int updateDirectEventParameterRecordSource(UUID id, String recordSource) {
        ensureDirectEventParameterListInfrastructureExists();
        Map<String, Object> m = new HashMap<>();
        m.put("id", id);
        m.put("recordSource", recordSource);
        return jdbc.update(
            "update "
                + tblDirectEventParameter
                + " set record_source = :recordSource, updated_at = CURRENT_TIMESTAMP where id = :id",
            p(m)
        );
    }

    public int deleteDirectEventParameter(UUID id) {
        return jdbc.update("delete from " + tblDirectEventParameter + " where id = :id", p(Map.of("id", id)));
    }

    public int deleteAllDirectEventParameterEventTypeLinks() {
        ensureDirectEventParameterListInfrastructureExists();
        return jdbc.update(
            "delete from " + tblDirectEventParameterEventType,
            EmptySqlParameterSource.INSTANCE
        );
    }

    public int deleteAllDirectEventParameters() {
        ensureDirectEventParameterListInfrastructureExists();
        return jdbc.update("delete from " + tblDirectEventParameter, EmptySqlParameterSource.INSTANCE);
    }

    /** Источники записи, которые пересобираются синхронизацией из таблицы или Kafka (ручные строки не трогаем). */
    public static final List<String> AUTO_SYNC_DIRECT_PARAMETER_RECORD_SOURCES = List.of("DB_TABLE", "KAFKA_TOPIC");

    /**
     * Удаляет связи типов событий для параметров с указанными {@code record_source} (перед удалением самих параметров).
     */
    public int deleteDirectEventParameterEventTypeLinksByRecordSources(List<String> recordSources) {
        ensureDirectEventParameterListInfrastructureExists();
        if (recordSources == null || recordSources.isEmpty()) {
            return 0;
        }
        return jdbc.update(
            "delete from "
                + tblDirectEventParameterEventType
                + " where direct_event_parameter_id in (select id from "
                + tblDirectEventParameter
                + " where record_source in (:sources))",
            p(Map.of("sources", recordSources))
        );
    }

    /** Удаляет прямые параметры с указанными {@code record_source} (только авто-синхронизация). */
    public int deleteDirectEventParametersByRecordSources(List<String> recordSources) {
        ensureDirectEventParameterListInfrastructureExists();
        if (recordSources == null || recordSources.isEmpty()) {
            return 0;
        }
        return jdbc.update(
            "delete from " + tblDirectEventParameter + " where record_source in (:sources)",
            p(Map.of("sources", recordSources))
        );
    }

    /**
     * Результат выборочного удаления авто-синхронизируемых параметров: сколько строк удалено и сколько кандидатов
     * к удалению оставлено из‑за ссылок в конфигурации уведомлений.
     */
    public record AutoDepPurgeResult(int deletedCount, int skippedReferencedCount) {}

    /**
     * Удаляет авто-синхронизируемые параметры ({@link #AUTO_SYNC_DIRECT_PARAMETER_RECORD_SOURCES}), чей код показателя
     * не входит в {@code keepAttributeCodes}, **кроме** тех, на которые есть ссылки (группы SQL, косвенные атрибуты,
     * шаблоны, плейсхолдеры, получатели). Связи с типами событий удаляются каскадно вместе с удалённой строкой.
     *
     * <p>Пустой {@code keepAttributeCodes} — кандидаты на удаление: все параметры с указанными {@code record_source};
     * среди них неудаляемые отфильтровываются по ссылкам.
     */
    public AutoDepPurgeResult deleteAutoDirectEventParametersNotInAttributeCodes(Set<String> keepAttributeCodes) {
        ensureDirectEventParameterListInfrastructureExists();
        List<String> sources = AUTO_SYNC_DIRECT_PARAMETER_RECORD_SOURCES;
        List<String> candidateCodes;
        Map<String, Object> qParams = new HashMap<>();
        qParams.put("sources", sources);
        if (keepAttributeCodes == null || keepAttributeCodes.isEmpty()) {
            candidateCodes =
                jdbc.queryForList(
                    "select btrim(cast(attribute_code as text)) as c from "
                        + tblDirectEventParameter
                        + " where record_source in (:sources)",
                    p(qParams),
                    String.class
                );
        } else {
            List<String> keep = new ArrayList<>();
            for (String c : keepAttributeCodes) {
                if (c != null && !c.isBlank()) {
                    keep.add(c.trim());
                }
            }
            if (keep.isEmpty()) {
                candidateCodes =
                    jdbc.queryForList(
                        "select btrim(cast(attribute_code as text)) as c from "
                            + tblDirectEventParameter
                            + " where record_source in (:sources)",
                        p(qParams),
                        String.class
                    );
            } else {
                qParams.put("keep", keep);
                candidateCodes =
                    jdbc.queryForList(
                        "select btrim(cast(attribute_code as text)) as c from "
                            + tblDirectEventParameter
                            + " where record_source in (:sources) and btrim(cast(attribute_code as text)) not in (:keep)",
                        p(qParams),
                        String.class
                    );
            }
        }
        LinkedHashSet<String> candidates = new LinkedHashSet<>();
        for (String c : candidateCodes) {
            if (c != null && !c.isBlank()) {
                candidates.add(c.trim());
            }
        }
        if (candidates.isEmpty()) {
            return new AutoDepPurgeResult(0, 0);
        }
        Set<String> blocked = filterAttributeCodesThatHaveInboundReferences(candidates);
        LinkedHashSet<String> toRemove = new LinkedHashSet<>(candidates);
        toRemove.removeAll(blocked);
        if (toRemove.isEmpty()) {
            return new AutoDepPurgeResult(0, blocked.size());
        }
        Map<String, Object> delParams = new HashMap<>();
        delParams.put("sources", sources);
        delParams.put("codes", new ArrayList<>(toRemove));
        int deleted =
            jdbc.update(
                "delete from "
                    + tblDirectEventParameter
                    + " where record_source in (:sources) and btrim(cast(attribute_code as text)) in (:codes)",
                p(delParams));
        return new AutoDepPurgeResult(deleted, blocked.size());
    }

    /**
     * Подмножество {@code candidates}: коды, которые фигурируют в группах SQL, косвенных атрибутах, шаблонах каналов
     * (включая {@code {{код}}}), плейсхолдерах и привязках получателей.
     */
    public Set<String> filterAttributeCodesThatHaveInboundReferences(Collection<String> candidates) {
        ensureDirectEventParameterListInfrastructureExists();
        LinkedHashSet<String> codes = new LinkedHashSet<>();
        if (candidates != null) {
            for (String c : candidates) {
                if (c != null && !c.isBlank()) {
                    codes.add(c.trim());
                }
            }
        }
        if (codes.isEmpty()) {
            return Set.of();
        }
        List<String> codeList = new ArrayList<>(codes);
        MapSqlParameterSource src = new MapSqlParameterSource("codes", codeList);
        LinkedHashSet<String> blocked = new LinkedHashSet<>();

        blocked.addAll(
            jdbc.queryForList(
                "select distinct btrim(el->>'from_attribute') from "
                    + tblAttributeQueryGroup
                    + " g cross join lateral jsonb_array_elements(coalesce(g.parameters_json, cast('[]' as jsonb))) el "
                    + "where jsonb_typeof(coalesce(g.parameters_json, cast('[]' as jsonb))) = 'array' "
                    + "and jsonb_exists(el, 'from_attribute') "
                    + "and btrim(el->>'from_attribute') in (:codes)",
                src,
                String.class
            )
        );

        blocked.addAll(
            jdbc.queryForList(
                "select distinct btrim(cast(d.attribute_code as text)) from "
                    + tblResolvedAttributeDefinition
                    + " d where btrim(cast(d.attribute_code as text)) in (:codes)",
                src,
                String.class
            )
        );

        blocked.addAll(
            jdbc.queryForList(
                "select distinct btrim(cast(dep_codes.elem as text)) from "
                    + tblResolvedAttributeDefinition
                    + " d cross join lateral jsonb_array_elements_text( "
                    + "case when jsonb_typeof(coalesce(d.depends_on_codes, cast('[]' as jsonb))) = 'array' "
                    + "then d.depends_on_codes else cast('[]' as jsonb) end "
                    + ") as dep_codes(elem) "
                    + "where btrim(cast(dep_codes.elem as text)) in (:codes)",
                src,
                String.class
            )
        );

        blocked.addAll(
            jdbc.queryForList(
                "select distinct btrim(cast(ph.attribute_code as text)) from "
                    + tblTemplatePlaceholder
                    + " ph where btrim(cast(ph.attribute_code as text)) in (:codes)",
                src,
                String.class
            )
        );

        blocked.addAll(
            jdbc.queryForList(
                "select distinct btrim(cast(b.source_attribute_code as text)) from "
                    + tblTemplateChannelRecipientBinding
                    + " b where btrim(cast(b.source_attribute_code as text)) in (:codes)",
                src,
                String.class
            )
        );

        LinkedHashSet<String> remaining = new LinkedHashSet<>(codes);
        remaining.removeAll(blocked);
        if (!remaining.isEmpty()) {
            List<Map<String, Object>> channelTexts =
                jdbc.queryForList(
                    "select coalesce(c.subject_template, '') as st, coalesce(c.body_html, '') as bh from "
                        + tblTemplateChannel
                        + " c",
                    EmptySqlParameterSource.INSTANCE
                );
            for (String code : remaining) {
                for (Map<String, Object> row : channelTexts) {
                    String st = Objects.toString(row.get("st"), "");
                    String bh = Objects.toString(row.get("bh"), "");
                    if (templateTextMentionsAttributeCode(st, bh, code)) {
                        blocked.add(code);
                        break;
                    }
                }
            }
        }

        blocked.retainAll(codes);
        return blocked;
    }

    /** Человекочитаемые вхождения кода (до нескольких строк) — для ответа 409 при удалении одного параметра. */
    public List<String> summarizeInboundReferencesForAttributeCode(String attributeCode) {
        if (attributeCode == null || attributeCode.isBlank()) {
            return List.of();
        }
        String c = attributeCode.trim();
        MapSqlParameterSource one = new MapSqlParameterSource("code", c);
        List<String> lines = new ArrayList<>();

        lines.addAll(
            jdbc.queryForList(
                "select 'группа SQL «' || btrim(cast(g.code as text)) || '»' from "
                    + tblAttributeQueryGroup
                    + " g, jsonb_array_elements(coalesce(g.parameters_json, cast('[]' as jsonb))) el "
                    + "where jsonb_typeof(coalesce(g.parameters_json, cast('[]' as jsonb))) = 'array' "
                    + "and jsonb_exists(el, 'from_attribute') "
                    + "and btrim(el->>'from_attribute') = :code "
                    + "order by g.code collate \"C\" "
                    + "limit 5",
                one,
                String.class
            )
        );

        lines.addAll(
            jdbc.queryForList(
                "select 'косвенный атрибут «' || btrim(cast(d.attribute_code as text)) || '» (код совпадает с прямым параметром)' from "
                    + tblResolvedAttributeDefinition
                    + " d where btrim(cast(d.attribute_code as text)) = :code "
                    + "order by d.attribute_code collate \"C\" limit 3",
                one,
                String.class
            )
        );

        lines.addAll(
            jdbc.queryForList(
                "select 'косвенный атрибут «' || btrim(cast(d.attribute_code as text)) || '» (в зависимостях)' from "
                    + tblResolvedAttributeDefinition
                    + " d cross join lateral jsonb_array_elements_text( "
                    + "case when jsonb_typeof(coalesce(d.depends_on_codes, cast('[]' as jsonb))) = 'array' "
                    + "then d.depends_on_codes else cast('[]' as jsonb) end "
                    + ") as dep_codes(elem) "
                    + "where btrim(cast(dep_codes.elem as text)) = :code "
                    + "order by d.attribute_code collate \"C\" limit 5",
                one,
                String.class
            )
        );

        lines.addAll(
            jdbc.queryForList(
                "select 'плейсхолдер канала «' || btrim(coalesce(ch.channel_name, '')) || '», шаблон «' "
                    + "|| btrim(cast(t.code as text)) || '»' from "
                    + tblTemplatePlaceholder
                    + " ph inner join "
                    + tblTemplateChannel
                    + " ch on ch.id = ph.template_channel_id inner join "
                    + tblTemplate
                    + " t on t.id = ch.template_id "
                    + "where btrim(cast(ph.attribute_code as text)) = :code "
                    + "order by t.code collate \"C\", ch.channel_name collate \"C\" limit 5",
                one,
                String.class
            )
        );

        lines.addAll(
            jdbc.queryForList(
                "select 'получатель: канал «' || btrim(coalesce(ch.channel_name, '')) || '», шаблон «' "
                    + "|| btrim(cast(t.code as text)) || '»' from "
                    + tblTemplateChannelRecipientBinding
                    + " b inner join "
                    + tblTemplateChannel
                    + " ch on ch.id = b.template_channel_id inner join "
                    + tblTemplate
                    + " t on t.id = ch.template_id "
                    + "where btrim(cast(b.source_attribute_code as text)) = :code "
                    + "order by t.code collate \"C\", ch.channel_name collate \"C\" limit 5",
                one,
                String.class
            )
        );

        List<Map<String, Object>> channels =
            jdbc.queryForList(
                "select t.code as tc, coalesce(ch.channel_name, '') as chn, "
                    + "coalesce(ch.subject_template, '') as st, coalesce(ch.body_html, '') as bh from "
                    + tblTemplateChannel
                    + " ch inner join "
                    + tblTemplate
                    + " t on t.id = ch.template_id",
                EmptySqlParameterSource.INSTANCE
            );
        int tplHits = 0;
        for (Map<String, Object> row : channels) {
            String st = Objects.toString(row.get("st"), "");
            String bh = Objects.toString(row.get("bh"), "");
            if (templateTextMentionsAttributeCode(st, bh, c)) {
                lines.add(
                    "текст шаблона: «"
                        + Objects.toString(row.get("tc"), "")
                        + "», канал «"
                        + Objects.toString(row.get("chn"), "")
                        + "» (плейсхолдер {{…}})"
                );
                if (++tplHits >= 3) {
                    break;
                }
            }
        }

        return lines;
    }

    private static boolean templateTextMentionsAttributeCode(String subjectTemplate, String bodyHtml, String code) {
        if (code == null || code.isBlank()) {
            return false;
        }
        String combined = Objects.toString(subjectTemplate, "") + "\n" + Objects.toString(bodyHtml, "");
        Pattern p =
            Pattern.compile("\\{\\{\\s*" + Pattern.quote(code.trim()) + "\\s*\\}}", Pattern.CASE_INSENSITIVE);
        return p.matcher(combined).find();
    }

    /**
     * Удаляет прямые параметры с перечисленными кодами (для очистки без трогания остальных). Связи событий — каскадно.
     */
    public int deleteDirectEventParametersWithAttributeCodes(Collection<String> attributeCodes) {
        ensureDirectEventParameterListInfrastructureExists();
        if (attributeCodes == null || attributeCodes.isEmpty()) {
            return 0;
        }
        List<String> list = new ArrayList<>();
        for (String c : attributeCodes) {
            if (c != null && !c.isBlank()) {
                list.add(c.trim());
            }
        }
        if (list.isEmpty()) {
            return 0;
        }
        return jdbc.update(
            "delete from "
                + tblDirectEventParameter
                + " where btrim(cast(attribute_code as text)) in (:codes)",
            p(Map.of("codes", list))
        );
    }

    public List<String> listAllDirectEventParameterAttributeCodes() {
        ensureDirectEventParameterListInfrastructureExists();
        /*
         * Только JdbcTemplate: NamedParameterJdbcTemplate разбирает SQL и может ломать конструкции с «:»
         * (исторически ::text превращался в «параметр :text»). Параметров в запросе нет.
         * Маркер nb-dep-all-codes-v2 — в стеке ошибки БД видно, что поднята актуальная версия.
         */
        String sql =
            "select /* nb-dep-all-codes-v2 */ trim(both from cast(attribute_code as text)) as c from "
                + tblDirectEventParameter
                + " order by 1";
        return jdbc.getJdbcTemplate().queryForList(sql, String.class);
    }

    /**
     * Параметр задан вручную (или иной неавтосинхронизируемый источник): не перезаписывать при синке из БД/Kafka.
     */
    public boolean isDirectEventParameterManualSource(UUID id) {
        ensureDirectEventParameterListInfrastructureExists();
        List<String> rows =
            jdbc.queryForList(
                "select coalesce(btrim(cast(record_source as text)), '') as rs from "
                    + tblDirectEventParameter
                    + " where id = :id",
                p(Map.of("id", id)),
                String.class
            );
        if (rows.isEmpty()) {
            return true;
        }
        String u = rows.get(0).trim().toUpperCase(Locale.ROOT);
        return !"DB_TABLE".equals(u) && !"KAFKA_TOPIC".equals(u);
    }

    public void replaceDirectEventParameterEventTypes(
        UUID directEventParameterId, List<DirectEventParameterEventTypeBinding> bindings
    ) {
        jdbc.update(
            "delete from " + tblDirectEventParameterEventType + " where direct_event_parameter_id = :depId",
            p(Map.of("depId", directEventParameterId))
        );
        if (bindings == null || bindings.isEmpty()) {
            return;
        }
        for (DirectEventParameterEventTypeBinding b : bindings) {
            if (b == null || b.eventTypeId() == null) {
                continue;
            }
            jdbc.update(
                """
                insert into """
                    + " "
                    + tblDirectEventParameterEventType
                    + """
                 (direct_event_parameter_id, event_type_id, is_active)
                values (:directEventParameterId, :eventTypeId, :active)
                """,
                new BeanPropertySqlParameterSource(
                    new DirectEventParameterEventTypeRow(directEventParameterId, b.eventTypeId(), b.isActive())
                )
            );
        }
    }

    public Optional<UUID> findDirectEventParameterIdByAttributeCode(String attributeCode) {
        if (attributeCode == null || attributeCode.isBlank()) {
            return Optional.empty();
        }
        List<UUID> ids =
            jdbc.queryForList(
                "select id from " + tblDirectEventParameter + " where attribute_code = :code limit 1",
                p(Map.of("code", attributeCode.trim())),
                UUID.class
            );
        return ids.isEmpty() ? Optional.empty() : Optional.of(ids.get(0));
    }

    /** Признак универсального показателя (все типы событий без явных строк связей). */
    public boolean isDirectEventParameterUniversal(UUID id) {
        ensureDirectEventParameterListInfrastructureExists();
        Boolean b =
            jdbc.queryForObject(
                "select coalesce(is_universal, false) from "
                    + tblDirectEventParameter
                    + " where id = :id",
                p(Map.of("id", id)),
                Boolean.class
            );
        return Boolean.TRUE.equals(b);
    }

    /** Код типа события → id (внутренний справочник NB). */
    public Map<String, UUID> loadInternalEventTypeCodesToIds() {
        ensureEventTypesTableExists();
        List<Map<String, Object>> rows =
            jdbc.queryForList(
                """
                select id, btrim(coalesce(cast(code as text), '')) as code
                from """
                    + " "
                    + tblEventTypes
                    + """
                 where btrim(coalesce(cast(code as text), '')) <> ''
                """,
                EmptySqlParameterSource.INSTANCE
            );
        Map<String, UUID> out = new LinkedHashMap<>();
        for (Map<String, Object> row : rows) {
            Object idRaw = row.get("id");
            if (idRaw == null) {
                continue;
            }
            UUID id = idRaw instanceof UUID u ? u : UUID.fromString(String.valueOf(idRaw));
            Object codeRaw = row.get("code");
            String code = codeRaw == null ? "" : String.valueOf(codeRaw).trim();
            if (!code.isEmpty()) {
                out.putIfAbsent(code, id);
            }
        }
        return out;
    }

    public int upsertDirectEventParameterEventTypeLink(
        UUID directEventParameterId, UUID eventTypeId, boolean isActive
    ) {
        return jdbc.update(
            """
            insert into """
                + " "
                + tblDirectEventParameterEventType
                + """
             (direct_event_parameter_id, event_type_id, is_active)
            values (:directEventParameterId, :eventTypeId, :active)
            on conflict (direct_event_parameter_id, event_type_id)
            do update set is_active = excluded.is_active
            """,
            new BeanPropertySqlParameterSource(
                new DirectEventParameterEventTypeUpsertRow(directEventParameterId, eventTypeId, isActive))
        );
    }

    public int deactivateDirectEventParameterEventTypeLinksExcept(
        UUID directEventParameterId, List<UUID> keepActiveEventTypeIds
    ) {
        if (keepActiveEventTypeIds == null || keepActiveEventTypeIds.isEmpty()) {
            return jdbc.update(
                "update "
                    + tblDirectEventParameterEventType
                    + " set is_active = false where direct_event_parameter_id = :depId",
                p(Map.of("depId", directEventParameterId))
            );
        }
        MapSqlParameterSource src = new MapSqlParameterSource();
        src.addValue("depId", directEventParameterId);
        src.addValue("keepIds", keepActiveEventTypeIds);
        return jdbc.update(
            "update "
                + tblDirectEventParameterEventType
                + " set is_active = false where direct_event_parameter_id = :depId and event_type_id not in (:keepIds)",
            src
        );
    }

    /** id строки {@link #tblEventTypes} по коду (внутренний справочник NB). */
    public Optional<UUID> findInternalEventTypeIdByCode(String code) {
        ensureEventTypesTableExists();
        if (code == null || code.isBlank()) {
            return Optional.empty();
        }
        List<UUID> ids =
            jdbc.queryForList(
                """
                select id from """
                    + " "
                    + tblEventTypes
                    + """
                 where btrim(coalesce(cast(code as text), '')) = btrim(:code)
                 limit 1
                """,
                p(Map.of("code", code.trim())),
                UUID.class
            );
        return ids.isEmpty() ? Optional.empty() : Optional.of(ids.get(0));
    }

    /** Коды активных прямых параметров — допустимы в {@code {{параметр}}} вместе с каталогом из classpath. */
    public List<String> listActiveDirectEventParameterCodes() {
        return jdbc.queryForList(
            """
            select attribute_code
            from """
                + " "
                + tblDirectEventParameter
                + """
             where is_active = true
            order by attribute_code collate "C"
            """,
            EmptySqlParameterSource.INSTANCE,
            String.class
        );
    }

    /** Все коды прямых параметров (включая неактивные) — для валидации маркеров канала шаблона. */
    public List<String> listAllDirectEventParameterCodes() {
        return jdbc.queryForList(
            """
            select attribute_code
            from """
                + " "
                + tblDirectEventParameter
                + " order by attribute_code collate \"C\"",
            EmptySqlParameterSource.INSTANCE,
            String.class
        );
    }

    public List<String> listInactiveDirectEventParameterCodes() {
        return jdbc.queryForList(
            """
            select attribute_code
            from """
                + " "
                + tblDirectEventParameter
                + """
             where is_active = false
            order by attribute_code collate "C"
            """,
            EmptySqlParameterSource.INSTANCE,
            String.class
        );
    }

    public void ensureDirectEventParameterSourceRowExists() {
        Integer c =
            jdbc.queryForObject(
                "select count(*)::int from " + tblDirectEventParameterSource,
                EmptySqlParameterSource.INSTANCE,
                Integer.class
            );
        if (c == null || c == 0) {
            jdbc.update(
                "insert into " + tblDirectEventParameterSource + " default values",
                EmptySqlParameterSource.INSTANCE
            );
        }
        ensureDirectEventParameterSourceUseKafkaJsonPathsColumn();
    }

    private void ensureDirectEventParameterSourceUseKafkaJsonPathsColumn() {
        if (directEventParameterSourceUseKafkaJsonPathsEnsured) {
            return;
        }
        synchronized (this) {
            if (directEventParameterSourceUseKafkaJsonPathsEnsured) {
                return;
            }
            jdbc.getJdbcTemplate()
                .execute(
                    "alter table "
                        + tblDirectEventParameterSource
                        + " add column if not exists use_kafka_json_paths boolean not null default false");
            directEventParameterSourceUseKafkaJsonPathsEnsured = true;
        }
    }

    public Map<String, Object> getDirectEventParameterSourceRow() {
        ensureDirectEventParameterSourceRowExists();
        List<DirectEventParameterSourceRow> rows =
            jdbc.query(
                """
                select s.id::text as id,
                  s.parameter_source,
                  s.source_table_qualified,
                  s.event_type_field_name,
                  s.event_types_catalog_ref,
                  coalesce(s.use_kafka_json_paths, false) as use_kafka_json_paths,
                  coalesce(
                    (select json_agg(e.field_name order by e.field_name collate "C")
                     from """
                    + " "
                    + tblDirectEventParameterFieldExclusion
                    + """
                     e
                     where e.source_id = s.id),
                    '[]'::json
                  )::text as excluded_field_names_json
                from """
                    + " "
                    + tblDirectEventParameterSource
                    + " s limit 1",
                EmptySqlParameterSource.INSTANCE,
                DataClassRowMapper.newInstance(DirectEventParameterSourceRow.class)
            );
        if (rows.isEmpty()) {
            return Map.of();
        }
        DirectEventParameterSourceRow r = rows.get(0);
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("id", r.id());
        row.put("parameter_source", r.parameterSource());
        row.put("source_table_qualified", r.sourceTableQualified());
        row.put("event_type_field_name", r.eventTypeFieldName());
        row.put("event_types_catalog_ref", r.eventTypesCatalogRef());
        row.put("use_kafka_json_paths", r.useKafkaJsonPaths());
        row.put("excluded_field_names_json", r.excludedFieldNamesJson());
        return row;
    }

    public int updateDirectEventParameterSource(UUID sourceId, DirectEventParameterSourceWrite row) {
        ensureDirectEventParameterSourceRowExists();
        DirectEventParameterSourceUpdate bind =
            new DirectEventParameterSourceUpdate(
                sourceId,
                row.parameterSource(),
                row.sourceTableQualified(),
                row.eventTypeFieldName(),
                row.eventTypesCatalogRef(),
                row.useKafkaJsonPaths());
        return jdbc.update(
            """
            update """
                + " "
                + tblDirectEventParameterSource
                + """
             set
              parameter_source = :parameterSource,
              source_table_qualified = :sourceTableQualified,
              event_type_field_name = :eventTypeFieldName,
              event_types_catalog_ref = :eventTypesCatalogRef,
              use_kafka_json_paths = :useKafkaJsonPaths,
              updated_at = CURRENT_TIMESTAMP
            where id = :sourceId""",
            new BeanPropertySqlParameterSource(bind)
        );
    }

    public void replaceDirectEventParameterFieldExclusions(UUID sourceId, List<String> fieldNames) {
        jdbc.update(
            "delete from " + tblDirectEventParameterFieldExclusion + " where source_id = :sourceId",
            p(Map.of("sourceId", sourceId))
        );
        if (fieldNames == null || fieldNames.isEmpty()) {
            return;
        }
        for (String raw : fieldNames) {
            if (raw == null || raw.isBlank()) {
                continue;
            }
            String fn = raw.trim();
            jdbc.update(
                "insert into "
                    + tblDirectEventParameterFieldExclusion
                    + " (source_id, field_name) values (:sourceId, :fieldName)",
                p(Map.of("sourceId", sourceId, "fieldName", fn))
            );
        }
    }

    // --- templates ---

    public record TemplateSort(String field, String direction) {}

    private record TemplateListWhere(String whereClause, Map<String, Object> params) {}

    private TemplateListWhere buildTemplateListWhere(
        String codeRaw,
        String nameRaw,
        List<String> eventTypeCodes,
        String versionRaw,
        String qLegacy,
        Boolean isActive
    ) {
        Map<String, Object> pm = new HashMap<>();
        List<String> cond = new ArrayList<>();
        String code = normalizeSearch(codeRaw);
        String name = normalizeSearch(nameRaw);
        List<String> etcList = eventTypeCodes == null ? List.of() : eventTypeCodes;
        String legacyQ = normalizeSearch(qLegacy);
        String verTrim = versionRaw == null ? "" : versionRaw.trim();
        if (!code.isEmpty()) {
            cond.add("t.code ilike :tplFCode");
            pm.put("tplFCode", "%" + code + "%");
        }
        if (!name.isEmpty()) {
            cond.add("t.name ilike :tplFName");
            pm.put("tplFName", "%" + name + "%");
        }
        if (!etcList.isEmpty()) {
            cond.add(
                "exists (select 1 from " + tblRegistrationRule + " r_filt"
                    + " where r_filt.template_id = t.id and r_filt.event_type_code in (:tplFEtcList))"
            );
            pm.put("tplFEtcList", etcList);
        }
        if (!verTrim.isEmpty()) {
            try {
                int v = Integer.parseInt(verTrim);
                cond.add("t.version = :tplFVersion");
                pm.put("tplFVersion", v);
            } catch (NumberFormatException ignored) {
                // пропускаем некорректный фильтр версии
            }
        }
        if (code.isEmpty() && name.isEmpty() && etcList.isEmpty() && verTrim.isEmpty() && !legacyQ.isEmpty()) {
            cond.add(
                "(t.code ilike :tplFQ or t.name ilike :tplFQ or exists (select 1 from " + tblRegistrationRule + " r_q"
                    + " where r_q.template_id = t.id and r_q.event_type_code ilike :tplFQ))"
            );
            pm.put("tplFQ", "%" + legacyQ + "%");
        }
        if (isActive != null) {
            cond.add("t.is_active = :tplFActive");
            pm.put("tplFActive", isActive);
        }
        String where = cond.isEmpty() ? "" : "where " + String.join(" and ", cond);
        return new TemplateListWhere(where, pm);
    }

    private String buildTemplateOrderBy(List<TemplateSort> sortRules) {
        if (sortRules == null || sortRules.isEmpty()) {
            return "order by t.code collate \"C\"";
        }
        List<String> chunks = new ArrayList<>();
        for (TemplateSort rule : sortRules) {
            String expr = templateSortColumnSql.get(rule.field());
            if (expr == null) {
                continue;
            }
            String dir = "DESC".equalsIgnoreCase(rule.direction()) ? "desc" : "asc";
            chunks.add(expr + " " + dir + " nulls last");
        }
        if (chunks.isEmpty()) {
            return "order by t.code collate \"C\"";
        }
        return "order by " + String.join(", ", chunks);
    }

    public int countTemplates(
        String code, String name, List<String> eventTypeCode, String version, String q, Boolean isActive
    ) {
        TemplateListWhere w = buildTemplateListWhere(code, name, eventTypeCode, version, q, isActive);
        Integer n =
            jdbc.queryForObject(
                "select count(*)::int from " + tblTemplate + " t " + w.whereClause,
                p(w.params),
                Integer.class
            );
        return n == null ? 0 : n;
    }

    public List<Map<String, Object>> listTemplates(
        String code,
        String name,
        List<String> eventTypeCode,
        String version,
        String q,
        Boolean isActive,
        List<TemplateSort> sortRules,
        int limit,
        int offset
    ) {
        TemplateListWhere w = buildTemplateListWhere(code, name, eventTypeCode, version, q, isActive);
        Map<String, Object> m = new HashMap<>(w.params);
        m.put("limit", limit);
        m.put("offset", offset);
        String orderBy = buildTemplateOrderBy(sortRules);
        String listTemplatesSql =
            """
            select t.id::text as "id", t.code, t.name, t.name_eng as "nameEng",
              %s as "eventTypeCode",
              t.version, t.is_active as "isActive",
              t.valid_from as "validFrom", t.valid_to as "validTo",
              t.created_at as "createdAt", t.updated_at as "updatedAt"
            from """
                + " "
                + tblTemplate
                + " "
                + """
            t
            %s
            %s
            limit :limit offset :offset
            """;
        return jdbc.queryForList(
            listTemplatesSql.formatted(sqlTemplateEventTypeCodesAgg.strip(), w.whereClause, orderBy),
            p(m)
        );
    }

    public Map<String, Object> getTemplateById(UUID id) {
        String getTemplateSql =
            """
            select tpl.id::text as "id", tpl.code, tpl.name, tpl.name_eng as "nameEng",
              %s as "eventTypeCode",
              tpl.version, tpl.is_active as "isActive",
              tpl.valid_from as "validFrom", tpl.valid_to as "validTo",
              tpl.created_at as "createdAt", tpl.updated_at as "updatedAt"
            from """
                + " "
                + tblTemplate
                + " "
                + """
            tpl
            where tpl.id = :id
            """;
        List<Map<String, Object>> rows = jdbc.queryForList(
            getTemplateSql.formatted(sqlTemplateEventTypeCodesAggTpl.strip()),
            p(Map.of("id", id))
        );
        return rows.isEmpty() ? null : rows.get(0);
    }

    public String insertTemplate(TemplateWrite row) {
        Map<String, Object> m = new HashMap<>();
        m.put("code", row.code());
        m.put("name", row.name());
        m.put("version", row.version());
        m.put("isActive", row.isActive());
        m.put("validFrom", emptyToNull(row.validFrom()));
        m.put("validTo", emptyToNull(row.validTo()));
        return jdbc.queryForObject(
            """
            insert into """ + " " + tblTemplate + """
              (code, name, name_eng, event_type_code, version, is_active, valid_from, valid_to)
            values
              (:code, :name, :name, null, :version, :isActive, cast(:validFrom as timestamptz), cast(:validTo as timestamptz))
            returning id::text
            """,
            p(m),
            String.class
        );
    }

    public int updateTemplate(UUID id, TemplateWrite row) {
        Map<String, Object> m = new HashMap<>();
        m.put("id", id);
        m.put("code", row.code());
        m.put("name", row.name());
        m.put("version", row.version());
        m.put("isActive", row.isActive());
        m.put("validFrom", emptyToNull(row.validFrom()));
        m.put("validTo", emptyToNull(row.validTo()));
        return jdbc.update(
            """
            update """
                + " "
                + tblTemplate
                + " "
                + """
            set
              code = :code,
              name = :name,
              event_type_code = null,
              version = :version,
              is_active = :isActive,
              valid_from = cast(:validFrom as timestamptz),
              valid_to = cast(:validTo as timestamptz),
              updated_at = CURRENT_TIMESTAMP
            where id = :id
            """,
            p(m)
        );
    }

    public int deleteTemplate(UUID id) {
        return jdbc.update("delete from " + tblTemplate + " where id = :id", p(Map.of("id", id)));
    }

    public List<Map<String, Object>> listTemplateOptions() {
        String listTemplateOptionsSql =
            """
            select t.id::text as "id", t.code, t.name,
              %s as "eventTypeCode"
            from """
                + " "
                + tblTemplate
                + " "
                + """
            t
            where t.is_active = true
            order by t.code collate "C"
            """;
        return jdbc.queryForList(
            listTemplateOptionsSql.formatted(sqlTemplateEventTypeCodesAgg.strip()),
            EmptySqlParameterSource.INSTANCE
        );
    }

    /**
     * Опции для UI: внутренний справочник NB ({@link #tblEventTypes}), не {@code public.event_types}
     * (в standalone чаще нет public-таблицы → 500). Поля {@code id}, {@code code}, {@code name}.
     */
    public List<Map<String, Object>> listEventTypeOptions() {
        ensureEventTypesTableExists();
        return jdbc.query(
            """
            select id::text as id,
              btrim(coalesce(cast(code as text), '')) as code,
              btrim(coalesce(nullif(btrim(coalesce(cast(name as text), '')), ''), btrim(coalesce(cast(code as text), '')))) as name
            from """
                + " "
                + tblEventTypes
                + """
             where btrim(coalesce(cast(code as text), '')) <> ''
            order by code collate "C"
            """,
            EmptySqlParameterSource.INSTANCE,
            (rs, rowNum) -> eventTypeIdCodeNameRow(rs)
        );
    }

    // --- внутренний справочник типов событий (qualified tblEventTypes из app.notification.data) ---

    public record EventTypeSort(String field, String direction) {}

    public record EventTypeWrite(String code, String name) {}

    private record EventTypeListWhere(String whereClause, Map<String, Object> params) {}

    private record EventTypeBind(UUID id, String code, String name) {}

    private EventTypeListWhere buildEventTypeListWhere(String codeRaw, String nameRaw) {
        Map<String, Object> pm = new HashMap<>();
        List<String> cond = new ArrayList<>();
        String code = normalizeSearch(codeRaw);
        String name = normalizeSearch(nameRaw);
        if (!code.isEmpty()) {
            cond.add("cast(code as text) ilike :etFCode");
            pm.put("etFCode", "%" + code + "%");
        }
        if (!name.isEmpty()) {
            cond.add("cast(name as text) ilike :etFName");
            pm.put("etFName", "%" + name + "%");
        }
        String where = cond.isEmpty() ? "" : "where " + String.join(" and ", cond);
        return new EventTypeListWhere(where, pm);
    }

    private String buildEventTypeOrderBy(List<EventTypeSort> sortRules) {
        if (sortRules == null || sortRules.isEmpty()) {
            return "order by code collate \"C\" nulls last";
        }
        List<String> chunks = new ArrayList<>();
        for (EventTypeSort rule : sortRules) {
            String expr = EVENT_TYPE_SORT_COLUMN_SQL.get(rule.field());
            if (expr == null) {
                continue;
            }
            String dir = "DESC".equalsIgnoreCase(rule.direction()) ? "desc" : "asc";
            chunks.add(expr + " " + dir + " nulls last");
        }
        if (chunks.isEmpty()) {
            return "order by code collate \"C\" nulls last";
        }
        return "order by " + String.join(", ", chunks);
    }

    /**
     * Идемпотентно создаёт схему и таблицу справочника типов событий, чтобы GET/CRUD не падали 500,
     * если миграцию ещё не применяли (standalone NB / свежая БД).
     */
    private void ensureEventTypesTableExists() {
        if (eventTypesTableEnsured) {
            return;
        }
        synchronized (this) {
            if (eventTypesTableEnsured) {
                return;
            }
            jdbc.getJdbcTemplate().execute("create schema if not exists " + notificationDataSchema);
            jdbc.getJdbcTemplate()
                .execute(
                    "create table if not exists "
                        + tblEventTypes
                        + " ("
                        + "id uuid not null primary key, "
                        + "code text not null, "
                        + "name text not null, "
                        + "unique (code)"
                        + ")");
            eventTypesTableEnsured = true;
        }
    }

    /** Идемпотентно добавляет {@code comment_text} в журнал приёма (карточка мониторинга). */
    private void ensureIncomingEventLogCommentColumnExists() {
        if (incomingEventLogCommentColumnEnsured) {
            return;
        }
        synchronized (this) {
            if (incomingEventLogCommentColumnEnsured) {
                return;
            }
            jdbc.getJdbcTemplate()
                .execute(
                    "alter table "
                        + tblIncomingEventLog
                        + " add column if not exists comment_text text");
            incomingEventLogCommentColumnEnsured = true;
        }
    }

    /** Идемпотентно добавляет {@code record_url} в журнал приёма (публичная ссылка на запись). */
    private void ensureIncomingEventLogRecordUrlColumnExists() {
        if (incomingEventLogRecordUrlColumnEnsured) {
            return;
        }
        synchronized (this) {
            if (incomingEventLogRecordUrlColumnEnsured) {
                return;
            }
            jdbc.getJdbcTemplate()
                .execute(
                    "alter table "
                        + tblIncomingEventLog
                        + " add column if not exists record_url text");
            incomingEventLogRecordUrlColumnEnsured = true;
        }
    }

    private void ensureIncomingEventLogPlatformContextColumnExists() {
        if (incomingEventLogPlatformContextColumnEnsured) {
            return;
        }
        synchronized (this) {
            if (incomingEventLogPlatformContextColumnEnsured) {
                return;
            }
            jdbc.getJdbcTemplate()
                .execute(
                    "alter table "
                        + tblIncomingEventLog
                        + " add column if not exists platform_context_code varchar(128)");
            incomingEventLogPlatformContextColumnEnsured = true;
        }
    }

    /**
     * Подставляет {@code record_url} для строки журнала, если колонка пуста (шаблон URL с настроек).
     */
    public int updateIncomingEventLogRecordUrlIfBlank(java.util.UUID logId, String recordUrl) {
        if (logId == null || recordUrl == null || recordUrl.isBlank()) {
            return 0;
        }
        ensureIncomingEventLogRecordUrlColumnExists();
        String url = recordUrl.strip();
        return jdbc.update(
            "update "
                + tblIncomingEventLog
                + " set record_url = :url, updated_at = CURRENT_TIMESTAMP "
                + "where id = cast(:id as uuid) and (record_url is null or btrim(record_url) = '')",
            p(Map.of("id", logId.toString(), "url", url)));
    }

    private void ensurePreparedNotificationRecordUrlColumnExists() {
        if (preparedNotificationRecordUrlColumnEnsured) {
            return;
        }
        synchronized (this) {
            if (preparedNotificationRecordUrlColumnEnsured) {
                return;
            }
            jdbc.getJdbcTemplate()
                .execute(
                    "alter table "
                        + tblPreparedNotification
                        + " add column if not exists record_url text");
            preparedNotificationRecordUrlColumnEnsured = true;
        }
    }

    /**
     * Подставляет {@code record_url} для подготовленного уведомления, если колонка пуста.
     */
    public int updatePreparedNotificationRecordUrlIfBlank(java.util.UUID preparedNotificationId, String recordUrl) {
        if (preparedNotificationId == null || recordUrl == null || recordUrl.isBlank()) {
            return 0;
        }
        ensurePreparedNotificationRecordUrlColumnExists();
        String url = recordUrl.strip();
        return jdbc.update(
            "update "
                + tblPreparedNotification
                + " set record_url = :url, updated_at = CURRENT_TIMESTAMP "
                + "where id = cast(:id as uuid) and (record_url is null or btrim(record_url) = '')",
            p(Map.of("id", preparedNotificationId.toString(), "url", url)));
    }

    /**
     * Идемпотентно создаёт {@link #tblDirectEventParameter}, {@link #tblDirectEventParameterEventType} и индексы,
     * плюс {@link #ensureEventTypesTableExists()}, чтобы GET списка прямых параметров не отдавал 500 без миграций.
     */
    private void ensureDirectEventParameterListInfrastructureExists() {
        if (directEventParameterListInfrastructureEnsured) {
            return;
        }
        synchronized (this) {
            if (directEventParameterListInfrastructureEnsured) {
                return;
            }
            jdbc.getJdbcTemplate().execute("create schema if not exists " + notificationDataSchema);
            ensureEventTypesTableExists();

            jdbc.getJdbcTemplate()
                .execute(
                    "create table if not exists "
                        + tblDirectEventParameter
                        + """
                         (
                          id uuid not null default gen_random_uuid(),
                          attribute_code varchar(256) not null,
                          description text,
                          json_path text not null default '',
                          value_kind varchar(32) not null default 'SCALAR',
                          result_type varchar(32) not null default 'STRING',
                          is_active boolean not null default true,
                          is_universal boolean not null default false,
                          record_source varchar(32) not null default 'MANUAL',
                          created_at timestamptz not null default CURRENT_TIMESTAMP,
                          updated_at timestamptz not null default CURRENT_TIMESTAMP,
                          primary key (id)
                        )
                        """);

            jdbc.getJdbcTemplate()
                .execute(
                    "alter table "
                        + tblDirectEventParameter
                        + " add column if not exists record_source varchar(32) not null default 'MANUAL'");

            jdbc.getJdbcTemplate()
                .execute(
                    "alter table "
                        + tblDirectEventParameter
                        + " add column if not exists is_universal boolean not null default false");

            jdbc.getJdbcTemplate()
                .execute(
                    "create unique index if not exists nb_uq_direct_event_parameter_attr_code on "
                        + tblDirectEventParameter
                        + " ((attribute_code collate \"C\"))");

            jdbc.getJdbcTemplate()
                .execute(
                    "create table if not exists "
                        + tblDirectEventParameterEventType
                        + " ("
                        + " id uuid not null default gen_random_uuid(),"
                        + " direct_event_parameter_id uuid not null references "
                        + tblDirectEventParameter
                        + " (id) on delete cascade,"
                        + " event_type_id uuid not null references "
                        + tblEventTypes
                        + " (id) on delete cascade,"
                        + " is_active boolean not null default true,"
                        + " created_at timestamptz not null default CURRENT_TIMESTAMP,"
                        + " primary key (id)"
                        + ")");

            jdbc.getJdbcTemplate()
                .execute(
                    "create unique index if not exists nb_uq_direct_event_parameter_event_type_pair on "
                        + tblDirectEventParameterEventType
                        + " (direct_event_parameter_id, event_type_id)");

            directEventParameterListInfrastructureEnsured = true;
        }
    }

    public int countEventTypes(String code, String name) {
        ensureEventTypesTableExists();
        EventTypeListWhere w = buildEventTypeListWhere(code, name);
        Integer n =
            jdbc.queryForObject(
                "select count(*)::int from " + tblEventTypes + " " + w.whereClause(),
                p(w.params()),
                Integer.class
            );
        return n == null ? 0 : n;
    }

    public List<Map<String, Object>> listEventTypes(
        String code, String name, List<EventTypeSort> sortRules, int limit, int offset
    ) {
        ensureEventTypesTableExists();
        EventTypeListWhere w = buildEventTypeListWhere(code, name);
        Map<String, Object> m = new HashMap<>(w.params());
        m.put("limit", limit);
        m.put("offset", offset);
        String orderBy = buildEventTypeOrderBy(sortRules);
        return jdbc.query(
            """
            select id::text as id, code, name
            from """
                + " "
                + tblEventTypes
                + " "
                + w.whereClause()
                + " "
                + orderBy
                + """
             limit :limit offset :offset
            """,
            p(m),
            (rs, rowNum) -> eventTypeIdCodeNameRow(rs)
        );
    }

    public Map<String, Object> getEventTypeById(UUID id) {
        ensureEventTypesTableExists();
        List<Map<String, Object>> rows =
            jdbc.query(
                """
                select id::text as id, code, name
                from """
                    + " "
                    + tblEventTypes
                    + " where id = :id",
                p(Map.of("id", id)),
                (rs, rowNum) -> eventTypeIdCodeNameRow(rs)
            );
        return rows.isEmpty() ? null : rows.get(0);
    }

    public String insertEventType(UUID id, EventTypeWrite row) {
        ensureEventTypesTableExists();
        return jdbc.queryForObject(
            """
            insert into """
                + " "
                + tblEventTypes
                + """
             (id, code, name)
            values (:id, :code, :name)
            returning id::text
            """,
            new BeanPropertySqlParameterSource(new EventTypeBind(id, row.code(), row.name())),
            String.class
        );
    }

    public int updateEventType(UUID id, EventTypeWrite row) {
        ensureEventTypesTableExists();
        return jdbc.update(
            """
            update """
                + " "
                + tblEventTypes
                + """
             set code = :code,
                 name = :name
            where id = :id
            """,
            new BeanPropertySqlParameterSource(new EventTypeBind(id, row.code(), row.name()))
        );
    }

    public int deleteEventType(UUID id) {
        ensureEventTypesTableExists();
        return jdbc.update("delete from " + tblEventTypes + " where id = :id", p(Map.of("id", id)));
    }

    // --- справочник терминов (notification_term) ---

    public record NotificationTermSort(String field, String direction) {}

    public record NotificationTermWrite(String code, String description) {}

    private record NotificationTermListWhere(String whereClause, Map<String, Object> params) {}

    private void ensureNotificationTermsTableExists() {
        if (notificationTermsTableEnsured) {
            return;
        }
        synchronized (this) {
            if (notificationTermsTableEnsured) {
                return;
            }
            jdbc.getJdbcTemplate().execute("create schema if not exists " + notificationDataSchema);
            jdbc.getJdbcTemplate()
                .execute(
                    "create table if not exists "
                        + tblNotificationTerm
                        + " ("
                        + "id uuid not null primary key, "
                        + "code text not null, "
                        + "description text not null, "
                        + "unique (code)"
                        + ")");
            notificationTermsTableEnsured = true;
        }
    }

    private NotificationTermListWhere buildNotificationTermListWhere(String codeRaw, String descriptionRaw) {
        Map<String, Object> pm = new HashMap<>();
        List<String> cond = new ArrayList<>();
        String code = normalizeSearch(codeRaw);
        String description = normalizeSearch(descriptionRaw);
        if (!code.isEmpty()) {
            cond.add("cast(code as text) ilike :ntFCode");
            pm.put("ntFCode", "%" + code + "%");
        }
        if (!description.isEmpty()) {
            cond.add("cast(description as text) ilike :ntFDesc");
            pm.put("ntFDesc", "%" + description + "%");
        }
        String where = cond.isEmpty() ? "" : "where " + String.join(" and ", cond);
        return new NotificationTermListWhere(where, pm);
    }

    private String buildNotificationTermOrderBy(List<NotificationTermSort> sortRules) {
        if (sortRules == null || sortRules.isEmpty()) {
            return "order by code collate \"C\" nulls last";
        }
        List<String> chunks = new ArrayList<>();
        for (NotificationTermSort rule : sortRules) {
            String expr = NOTIFICATION_TERM_SORT_COLUMN_SQL.get(rule.field());
            if (expr == null) {
                continue;
            }
            String dir = "DESC".equalsIgnoreCase(rule.direction()) ? "desc" : "asc";
            chunks.add(expr + " " + dir + " nulls last");
        }
        if (chunks.isEmpty()) {
            return "order by code collate \"C\" nulls last";
        }
        return "order by " + String.join(", ", chunks);
    }

    public int countNotificationTerms(String code, String description) {
        ensureNotificationTermsTableExists();
        NotificationTermListWhere w = buildNotificationTermListWhere(code, description);
        Integer n =
            jdbc.queryForObject(
                "select count(*)::int from " + tblNotificationTerm + " " + w.whereClause(),
                p(w.params()),
                Integer.class
            );
        return n == null ? 0 : n;
    }

    public List<Map<String, Object>> listNotificationTerms(
        String code, String description, List<NotificationTermSort> sortRules, int limit, int offset
    ) {
        ensureNotificationTermsTableExists();
        NotificationTermListWhere w = buildNotificationTermListWhere(code, description);
        Map<String, Object> m = new HashMap<>(w.params());
        m.put("limit", limit);
        m.put("offset", offset);
        String orderBy = buildNotificationTermOrderBy(sortRules);
        return jdbc.query(
            """
            select id::text as id, code, description
            from """
                + " "
                + tblNotificationTerm
                + " "
                + w.whereClause()
                + " "
                + orderBy
                + """
             limit :limit offset :offset
            """,
            p(m),
            (rs, rowNum) -> notificationTermIdCodeDescriptionRow(rs)
        );
    }

    public Map<String, Object> getNotificationTermById(UUID id) {
        ensureNotificationTermsTableExists();
        List<Map<String, Object>> rows =
            jdbc.query(
                """
                select id::text as id, code, description
                from """
                    + " "
                    + tblNotificationTerm
                    + " where id = :id",
                p(Map.of("id", id)),
                (rs, rowNum) -> notificationTermIdCodeDescriptionRow(rs)
            );
        return rows.isEmpty() ? null : rows.get(0);
    }

    public String insertNotificationTerm(UUID id, NotificationTermWrite row) {
        ensureNotificationTermsTableExists();
        return jdbc.queryForObject(
            """
            insert into """
                + " "
                + tblNotificationTerm
                + """
             (id, code, description)
            values (:id, :code, :description)
            returning id::text
            """,
            p(Map.of(
                "id", id,
                "code", row.code(),
                "description", row.description())),
            String.class
        );
    }

    public int updateNotificationTerm(UUID id, NotificationTermWrite row) {
        ensureNotificationTermsTableExists();
        return jdbc.update(
            """
            update """
                + " "
                + tblNotificationTerm
                + """
             set code = :code,
                 description = :description
            where id = :id
            """,
            p(Map.of(
                "id", id,
                "code", row.code(),
                "description", row.description()))
        );
    }

    public int deleteNotificationTerm(UUID id) {
        ensureNotificationTermsTableExists();
        return jdbc.update("delete from " + tblNotificationTerm + " where id = :id", p(Map.of("id", id)));
    }

    // --- template channels ---

    public List<Map<String, Object>> listChannelsByTemplate(UUID templateId) {
        return jdbc.queryForList(
            """
            select id::text as "id", template_id::text as "templateId",
              channel_name as "channelName", channel_code as "channelCode",
              subject_template as "subjectTemplate", body_html as "bodyHtml", locale,
              is_active as "isActive", created_at as "createdAt", updated_at as "updatedAt"
            from """
                + " "
                + tblTemplateChannel
                + " "
                + """
            where template_id = :templateId
            order by created_at asc nulls first, id asc
            """,
            p(Map.of("templateId", templateId))
        );
    }

    public Map<String, Object> getTemplateChannelById(UUID channelId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
            """
            select id::text as "id", template_id::text as "templateId",
              channel_name as "channelName", channel_code as "channelCode",
              subject_template as "subjectTemplate", body_html as "bodyHtml", locale,
              is_active as "isActive", created_at as "createdAt", updated_at as "updatedAt"
            from """
                + " "
                + tblTemplateChannel
                + " "
                + """
            where id = :id
            """,
            p(Map.of("id", channelId))
        );
        return rows.isEmpty() ? null : rows.get(0);
    }

    public String insertTemplateChannel(UUID templateId, TemplateChannelWrite row) {
        return jdbc.queryForObject(
            """
            insert into """ + " " + tblTemplateChannel + """
              (template_id, channel_name, channel_code, subject_template, body_html, locale, is_active)
            values
              (:templateId, :channelName, :channelCode, :subjectTemplate, :bodyHtml, :locale, :isActive)
            returning id::text
            """,
            p(Map.of(
                "templateId", templateId,
                "channelName", row.channelName() == null ? "" : row.channelName(),
                "channelCode", row.channelCode(),
                "subjectTemplate", row.subjectTemplate(),
                "bodyHtml", row.bodyHtml(),
                "locale", row.locale() == null ? "" : row.locale(),
                "isActive", row.isActive()
            )),
            String.class
        );
    }

    public int updateTemplateChannel(UUID channelId, TemplateChannelWrite row) {
        return jdbc.update(
            """
            update """
                + " "
                + tblTemplateChannel
                + " "
                + """
            set
              channel_name = :channelName,
              channel_code = :channelCode,
              subject_template = :subjectTemplate,
              body_html = :bodyHtml,
              locale = nullif(:locale, ''),
              is_active = :isActive,
              updated_at = CURRENT_TIMESTAMP
            where id = :id
            """,
            p(Map.of(
                "id", channelId,
                "channelName", row.channelName() == null ? "" : row.channelName(),
                "channelCode", row.channelCode(),
                "subjectTemplate", row.subjectTemplate(),
                "bodyHtml", row.bodyHtml(),
                "locale", row.locale() == null ? "" : row.locale(),
                "isActive", row.isActive()
            ))
        );
    }

    public int deleteTemplateChannel(UUID channelId) {
        return jdbc.update("delete from " + tblTemplateChannel + " where id = :id", p(Map.of("id", channelId)));
    }

    public UUID getTemplateIdForChannel(UUID channelId) {
        List<String> rows = jdbc.queryForList(
            "select template_id::text from " + tblTemplateChannel + " where id = :id",
            p(Map.of("id", channelId)),
            String.class
        );
        if (rows.isEmpty()) {
            return null;
        }
        return UUID.fromString(rows.get(0));
    }

    // --- placeholders ---

    public List<Map<String, Object>> listPlaceholdersByChannel(UUID channelId) {
        return jdbc.queryForList(
            """
            select id::text as "id", template_channel_id::text as "templateChannelId",
              placeholder_name as "placeholderName", attribute_code as "attributeCode",
              is_table as "isTable", display_order as "displayOrder",
              coalesce(table_column_auto_width, true) as "columnAutoWidth",
              table_column_width_px as "columnWidthPx",
              line_wrap as "lineWrap", value_type as "valueType",
              coalesce(display_format, '') as "displayFormat",
              horiz_align as "horizAlign", vert_align as "vertAlign"
            from """
                + " "
                + tblTemplatePlaceholder
                + " "
                + """
            where template_channel_id = :channelId
            order by display_order, placeholder_name collate "C"
            """,
            p(Map.of("channelId", channelId))
        );
    }

    public String insertPlaceholder(UUID channelId, PlaceholderWrite row) {
        return jdbc.queryForObject(
            """
            insert into """ + " " + tblTemplatePlaceholder + """
              (template_channel_id, placeholder_name, attribute_code, is_table, display_order,
               table_column_auto_width, table_column_width_px,
               line_wrap, value_type, display_format, horiz_align, vert_align)
            values
              (:channelId, :placeholderName, :attributeCode, :isTable, :displayOrder,
               :columnAutoWidth, :columnWidthPx,
               :lineWrap, :valueType, :displayFormat, :horizAlign, :vertAlign)
            returning id::text
            """,
            placeholderInsertParams(channelId, row),
            String.class
        );
    }

    public int updatePlaceholder(UUID placeholderId, PlaceholderWrite row) {
        return jdbc.update(
            """
            update """
                + " "
                + tblTemplatePlaceholder
                + " "
                + """
            set
              placeholder_name = :placeholderName,
              attribute_code = :attributeCode,
              is_table = :isTable,
              display_order = :displayOrder,
              table_column_auto_width = :columnAutoWidth,
              table_column_width_px = :columnWidthPx,
              line_wrap = :lineWrap,
              value_type = :valueType,
              display_format = :displayFormat,
              horiz_align = :horizAlign,
              vert_align = :vertAlign
            where id = :id
            """,
            placeholderUpdateParams(placeholderId, row));
    }

    private static MapSqlParameterSource placeholderInsertParams(UUID channelId, PlaceholderWrite row) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("channelId", channelId);
        putPlaceholderWriteFields(m, row);
        return new MapSqlParameterSource(m);
    }

    private static MapSqlParameterSource placeholderUpdateParams(UUID placeholderId, PlaceholderWrite row) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", placeholderId);
        putPlaceholderWriteFields(m, row);
        return new MapSqlParameterSource(m);
    }

    private static void putPlaceholderWriteFields(Map<String, Object> m, PlaceholderWrite row) {
        m.put("placeholderName", row.placeholderName());
        m.put("attributeCode", row.attributeCode());
        m.put("isTable", row.isTable());
        m.put("displayOrder", row.displayOrder());
        m.put("columnAutoWidth", row.columnAutoWidth());
        m.put("columnWidthPx", row.columnWidthPx());
        m.put("lineWrap", row.lineWrap());
        m.put("valueType", row.valueType());
        m.put("displayFormat", row.displayFormat());
        m.put("horizAlign", row.horizAlign());
        m.put("vertAlign", row.vertAlign());
    }

    public int deletePlaceholder(UUID placeholderId) {
        return jdbc.update("delete from " + tblTemplatePlaceholder + " where id = :id", p(Map.of("id", placeholderId)));
    }

    // --- recipient bindings ---

    public List<Map<String, Object>> listRecipientBindingsByChannel(UUID channelId) {
        return jdbc.queryForList(
            """
            select b.id::text as "id", b.template_channel_id::text as "templateChannelId",
              coalesce(c.channel_name, '') as "channelName",
              b.channel_code as "channelCode", coalesce(c.locale, '') as "locale",
              b.recipient_role as "recipientRole",
              b.source_attribute_code as "sourceAttributeCode",
              b.is_required as "isRequired", b.multiplicity
            from """
                + " "
                + tblTemplateChannelRecipientBinding
                + " "
                + """
            b
            inner join """
                + " "
                + tblTemplateChannel
                + " "
                + """
            c on c.id = b.template_channel_id
            where b.template_channel_id = :channelId
            order by b.channel_code collate "C", b.source_attribute_code collate "C"
            """,
            p(Map.of("channelId", channelId))
        );
    }

    /** Все привязки получателей по шаблону (для вкладки «Получатели») с локалью строки канала. */
    public List<Map<String, Object>> listRecipientBindingsByTemplate(UUID templateId) {
        return jdbc.queryForList(
            """
            select b.id::text as "id", b.template_channel_id::text as "templateChannelId",
              coalesce(c.channel_name, '') as "channelName",
              b.channel_code as "channelCode", coalesce(c.locale, '') as "locale",
              b.recipient_role as "recipientRole",
              b.source_attribute_code as "sourceAttributeCode",
              b.is_required as "isRequired", b.multiplicity
            from """
                + " "
                + tblTemplateChannelRecipientBinding
                + " "
                + """
            b
            inner join """
                + " "
                + tblTemplateChannel
                + " "
                + """
            c on c.id = b.template_channel_id
            where c.template_id = :templateId
            order by c.channel_name collate "C", b.channel_code collate "C", c.locale nulls first,
              b.source_attribute_code collate "C"
            """,
            p(Map.of("templateId", templateId))
        );
    }

    public String insertRecipientBinding(UUID channelId, RecipientBindingWrite row) {
        return jdbc.queryForObject(
            """
            insert into """ + " " + tblTemplateChannelRecipientBinding + """
              (template_channel_id, channel_code, recipient_role, source_attribute_code, is_required, multiplicity)
            values
              (:channelId, :channelCode, :recipientRole, :sourceAttributeCode, :isRequired, :multiplicity)
            returning id::text
            """,
            p(Map.of(
                "channelId", channelId,
                "channelCode", row.channelCode(),
                "recipientRole", row.recipientRole() == null || row.recipientRole().isBlank() ? "TO" : row.recipientRole(),
                "sourceAttributeCode", row.sourceAttributeCode(),
                "isRequired", row.isRequired(),
                "multiplicity", row.multiplicity() == null || row.multiplicity().isBlank() ? "SINGLE" : row.multiplicity()
            )),
            String.class
        );
    }

    public int updateRecipientBinding(UUID bindingId, RecipientBindingWrite row) {
        return jdbc.update(
            """
            update """
                + " "
                + tblTemplateChannelRecipientBinding
                + " "
                + """
            set
              channel_code = :channelCode,
              recipient_role = :recipientRole,
              source_attribute_code = :sourceAttributeCode,
              is_required = :isRequired,
              multiplicity = :multiplicity
            where id = :id
            """,
            p(Map.of(
                "id", bindingId,
                "channelCode", row.channelCode(),
                "recipientRole", row.recipientRole() == null || row.recipientRole().isBlank() ? "TO" : row.recipientRole(),
                "sourceAttributeCode", row.sourceAttributeCode(),
                "isRequired", row.isRequired(),
                "multiplicity", row.multiplicity() == null || row.multiplicity().isBlank() ? "SINGLE" : row.multiplicity()
            ))
        );
    }

    public int deleteRecipientBinding(UUID bindingId) {
        return jdbc.update(
            "delete from " + tblTemplateChannelRecipientBinding + " where id = :id",
            p(Map.of("id", bindingId))
        );
    }

    // --- registration rules ---

    public record RegistrationRuleSort(String field, String direction) {}

    private record RegistrationRuleListWhere(String whereClause, Map<String, Object> params) {}

    private static final Map<String, String> REG_RULE_SORT_COLUMN_SQL =
        Map.of(
            "code", "code collate \"C\"",
            "eventTypeCode", "coalesce(event_type_code,'') collate \"C\"",
            "priority", "priority",
            "matchMode", "coalesce(match_mode,'') collate \"C\"",
            "isActive", "is_active",
            "templateId", "template_id");

    private RegistrationRuleListWhere buildRegistrationRuleListWhere(
        String codeRaw,
        List<String> eventTypeCodes,
        List<String> matchModes,
        String priorityRaw,
        List<UUID> templateIds,
        String qLegacy,
        Boolean isActive
    ) {
        Map<String, Object> pm = new HashMap<>();
        List<String> cond = new ArrayList<>();
        String code = normalizeSearch(codeRaw);
        List<String> etcList = eventTypeCodes == null ? List.of() : eventTypeCodes;
        List<String> mmList = matchModes == null ? List.of() : matchModes;
        List<UUID> tidList = templateIds == null ? List.of() : templateIds;
        String legacyQ = normalizeSearch(qLegacy);
        String pTrim = priorityRaw == null ? "" : priorityRaw.trim();
        if (!code.isEmpty()) {
            cond.add("code ilike :rrFCode");
            pm.put("rrFCode", "%" + code + "%");
        }
        if (!etcList.isEmpty()) {
            cond.add("event_type_code in (:rrFEtcList)");
            pm.put("rrFEtcList", etcList);
        }
        if (!mmList.isEmpty()) {
            cond.add("match_mode in (:rrFMatchList)");
            pm.put("rrFMatchList", mmList);
        }
        if (!pTrim.isEmpty()) {
            try {
                int pr = Integer.parseInt(pTrim);
                cond.add("priority = :rrFPriority");
                pm.put("rrFPriority", pr);
            } catch (NumberFormatException ignored) {
                // пропускаем некорректный фильтр приоритета
            }
        }
        if (!tidList.isEmpty()) {
            cond.add("template_id in (:rrFTemplateList)");
            pm.put("rrFTemplateList", tidList);
        }
        if (code.isEmpty() && etcList.isEmpty() && mmList.isEmpty() && pTrim.isEmpty() && tidList.isEmpty()
            && !legacyQ.isEmpty()) {
            cond.add("(code ilike :rrFQ or event_type_code ilike :rrFQ)");
            pm.put("rrFQ", "%" + legacyQ + "%");
        }
        if (isActive != null) {
            cond.add("is_active = :rrFActive");
            pm.put("rrFActive", isActive);
        }
        String where = cond.isEmpty() ? "" : "where " + String.join(" and ", cond);
        return new RegistrationRuleListWhere(where, pm);
    }

    private String buildRegistrationRuleOrderBy(List<RegistrationRuleSort> sortRules) {
        if (sortRules == null || sortRules.isEmpty()) {
            return "order by priority, code collate \"C\"";
        }
        List<String> chunks = new ArrayList<>();
        for (RegistrationRuleSort rule : sortRules) {
            String expr = REG_RULE_SORT_COLUMN_SQL.get(rule.field());
            if (expr == null) {
                continue;
            }
            String dir = "DESC".equalsIgnoreCase(rule.direction()) ? "desc" : "asc";
            chunks.add(expr + " " + dir + " nulls last");
        }
        if (chunks.isEmpty()) {
            return "order by priority, code collate \"C\"";
        }
        return "order by " + String.join(", ", chunks);
    }

    public int countRegistrationRules(
        String code,
        List<String> eventTypeCode,
        List<String> matchMode,
        String priorityRaw,
        List<UUID> templateId,
        String q,
        Boolean isActive
    ) {
        RegistrationRuleListWhere w =
            buildRegistrationRuleListWhere(code, eventTypeCode, matchMode, priorityRaw, templateId, q, isActive);
        Integer n =
            jdbc.queryForObject(
                "select count(*)::int from " + tblRegistrationRule + " " + w.whereClause,
                p(w.params),
                Integer.class
            );
        return n == null ? 0 : n;
    }

    public List<Map<String, Object>> listRegistrationRules(
        String code,
        List<String> eventTypeCode,
        List<String> matchMode,
        String priorityRaw,
        List<UUID> templateId,
        String q,
        Boolean isActive,
        List<RegistrationRuleSort> sortRules,
        int limit,
        int offset
    ) {
        RegistrationRuleListWhere w =
            buildRegistrationRuleListWhere(code, eventTypeCode, matchMode, priorityRaw, templateId, q, isActive);
        Map<String, Object> m = new HashMap<>(w.params);
        m.put("limit", limit);
        m.put("offset", offset);
        String orderBy = buildRegistrationRuleOrderBy(sortRules);
        return jdbc.queryForList(
            """
            select id::text as "id", code, event_type_code as "eventTypeCode", priority, is_active as "isActive",
              match_mode as "matchMode", conditions_json::text as "conditionsJson",
              template_id::text as "templateId",
              valid_from as "validFrom", valid_to as "validTo",
              coalesce(platform_context_code, '') as "platformContextCode",
              created_at as "createdAt", updated_at as "updatedAt"
            from """
                + " "
                + tblRegistrationRule
                + " "
                + """
            %s
            %s
            limit :limit offset :offset
            """.formatted(w.whereClause, orderBy),
            p(m)
        );
    }

    public Map<String, Object> getRegistrationRuleById(UUID id) {
        List<Map<String, Object>> rows = jdbc.queryForList(
            """
            select id::text as "id", code, event_type_code as "eventTypeCode", priority, is_active as "isActive",
              match_mode as "matchMode", conditions_json::text as "conditionsJson",
              template_id::text as "templateId",
              valid_from as "validFrom", valid_to as "validTo",
              coalesce(platform_context_code, '') as "platformContextCode",
              created_at as "createdAt", updated_at as "updatedAt"
            from """
                + " "
                + tblRegistrationRule
                + " "
                + """
            where id = :id
            """,
            p(Map.of("id", id))
        );
        return rows.isEmpty() ? null : rows.get(0);
    }

    public String insertRegistrationRule(RegistrationRuleWrite row) {
        return jdbc.queryForObject(
            """
            insert into """ + " " + tblRegistrationRule + """
              (code, event_type_code, priority, is_active, match_mode, conditions_json, template_id,
               valid_from, valid_to, platform_context_code)
            values
              (:code, :eventTypeCode, :priority, :active, :matchMode, cast(:conditionsJson as jsonb),
               cast(:templateId as uuid),
               cast(:validFrom as timestamptz), cast(:validTo as timestamptz), :platformContextCode)
            returning id::text
            """,
            new BeanPropertySqlParameterSource(row),
            String.class
        );
    }

    public int updateRegistrationRule(UUID id, RegistrationRuleWrite row) {
        Map<String, Object> m = new HashMap<>();
        m.put("id", id);
        m.put("code", row.code());
        m.put("eventTypeCode", row.eventTypeCode());
        m.put("priority", row.priority());
        m.put("isActive", row.active());
        m.put("matchMode", row.matchMode());
        m.put("conditionsJson", row.conditionsJson());
        m.put("templateId", row.templateId());
        m.put("validFrom", emptyToNull(row.validFrom()));
        m.put("validTo", emptyToNull(row.validTo()));
        m.put("platformContextCode", emptyToNull(row.platformContextCode()));
        return jdbc.update(
            """
            update """
                + " "
                + tblRegistrationRule
                + " "
                + """
            set
              code = :code,
              event_type_code = :eventTypeCode,
              priority = :priority,
              is_active = :isActive,
              match_mode = :matchMode,
              conditions_json = cast(:conditionsJson as jsonb),
              template_id = cast(:templateId as uuid),
              valid_from = cast(:validFrom as timestamptz),
              valid_to = cast(:validTo as timestamptz),
              platform_context_code = :platformContextCode,
              updated_at = CURRENT_TIMESTAMP
            where id = :id
            """,
            p(m)
        );
    }

    public int deleteRegistrationRule(UUID id) {
        return jdbc.update("delete from " + tblRegistrationRule + " where id = :id", p(Map.of("id", id)));
    }

    private static String normalizeSearch(String q) {
        return q == null ? "" : q.trim();
    }

    private static String emptyToNull(String s) {
        if (s == null || s.isBlank()) {
            return null;
        }
        return s;
    }

    public record AttributeQueryGroupWrite(
        String code,
        String name,
        String sqlText,
        String parametersJson,
        String rowMode,
        String dataSourceHint,
        boolean isActive,
        @Nullable String nonactiveReason
    ) {}

    public record ResolvedAttributeWrite(
        String attributeCode,
        String description,
        String valueKind,
        String resultType,
        String dependsOnCodes,
        String queryGroupId,
        String resultColumnAlias,
        boolean isActive
    ) {}

    public record DirectEventParameterWrite(
        String attributeCode,
        String description,
        String jsonPath,
        String valueKind,
        String resultType,
        boolean isActive,
        boolean isUniversal,
        String recordSource
    ) {}

    /** Связь прямого параметра с типом события ({@code event_types.id} + флаг активности строки). */
    public record DirectEventParameterEventTypeBinding(UUID eventTypeId, boolean isActive) {}

    private record DirectEventParameterEventTypeRow(UUID directEventParameterId, UUID eventTypeId, boolean active) {}

    private record DirectEventParameterEventTypeUpsertRow(
        UUID directEventParameterId,
        UUID eventTypeId,
        boolean active
    ) {}

    /** Строка выборки для {@link #getDirectEventParameterSourceRow()}: имена колонок → поля через {@link DataClassRowMapper}. */
    public record DirectEventParameterSourceRow(
        String id,
        String parameterSource,
        String sourceTableQualified,
        String eventTypeFieldName,
        String eventTypesCatalogRef,
        boolean useKafkaJsonPaths,
        String excludedFieldNamesJson
    ) {}

    private record DirectEventParameterSourceUpdate(
        UUID sourceId,
        String parameterSource,
        String sourceTableQualified,
        String eventTypeFieldName,
        String eventTypesCatalogRef,
        boolean useKafkaJsonPaths
    ) {}

    public record DirectEventParameterSourceWrite(
        String parameterSource,
        String sourceTableQualified,
        String eventTypeFieldName,
        String eventTypesCatalogRef,
        boolean useKafkaJsonPaths
    ) {}

    public record TemplateWrite(
        String code,
        String name,
        int version,
        boolean isActive,
        String validFrom,
        String validTo
    ) {}

    public record TemplateChannelWrite(
        String channelName,
        String channelCode,
        String subjectTemplate,
        String bodyHtml,
        String locale,
        boolean isActive
    ) {}

    public record PlaceholderWrite(
        String placeholderName,
        String attributeCode,
        boolean isTable,
        int displayOrder,
        boolean columnAutoWidth,
        Integer columnWidthPx,
        boolean lineWrap,
        String valueType,
        String displayFormat,
        String horizAlign,
        String vertAlign
    ) {}

    public record RecipientBindingWrite(
        String channelCode,
        String recipientRole,
        String sourceAttributeCode,
        boolean isRequired,
        String multiplicity
    ) {}

    /** {@code active} — не {@code isActive}: иначе {@link BeanPropertySqlParameterSource} видит свойство как {@code active}. */
    public record RegistrationRuleWrite(
        String code,
        String eventTypeCode,
        int priority,
        boolean active,
        String matchMode,
        String conditionsJson,
        String templateId,
        String validFrom,
        String validTo,
        String platformContextCode
    ) {}

    public record IncomingEventLogRow(
        String kafkaTopic,
        int kafkaPartition,
        long kafkaOffset,
        String eventId,
        String messageKey,
        String eventTypeCode,
        String payloadJson,
        String processingStatus,
        String errorText,
        String platformContextCode
    ) {}

    /**
     * Результат вставки в журнал входа: {@code newlyInserted=false} — строка уже была (тот же topic/partition/offset);
     * повторно гонять пайплайн подготовки не нужно.
     */
    public record IncomingEventLogInsertResult(String id, boolean newlyInserted) {}

    /** Поля журнала для повторного запуска {@link com.notificationbuilder.backend.notification.runtime.NotificationIncomingEventRuntimeService}. */
    public record IncomingEventLogRuntimeFields(
        String eventTypeCode,
        String payloadJson,
        String processingStatus,
        String platformContextCode
    ) {}

    public Optional<IncomingEventLogRuntimeFields> findIncomingEventLogRuntimeFields(UUID id) {
        if (id == null) {
            return Optional.empty();
        }
        ensureIncomingEventLogPlatformContextColumnExists();
        List<Map<String, Object>> rows =
            jdbc.queryForList(
                """
                select btrim(coalesce(event_type_code, '')) as "eventTypeCode",
                  coalesce(payload_json::text, '{}') as "payloadJson",
                  regexp_replace(
                    coalesce(processing_status, ''),
                    '^[[:space:]]+|[[:space:]]+$',
                    '',
                    'g'
                  ) as "processingStatus",
                  nullif(btrim(coalesce(platform_context_code, '')), '') as "platformContextCode"
                from """
                    + " "
                    + tblIncomingEventLog
                    + " where id = cast(:id as uuid)",
                p(Map.of("id", id.toString())));
        if (rows.isEmpty()) {
            return Optional.empty();
        }
        Map<String, Object> r = rows.get(0);
        return Optional.of(
            new IncomingEventLogRuntimeFields(
                Objects.toString(r.get("eventTypeCode"), ""),
                Objects.toString(r.get("payloadJson"), "{}"),
                Objects.toString(r.get("processingStatus"), ""),
                r.get("platformContextCode") == null ? null : Objects.toString(r.get("platformContextCode"), "")));
    }

    /**
     * Идемпотентная вставка входящего события: при конфликте по (topic, partition, offset) возвращает id существующей строки
     * с {@code newlyInserted=false}. Дополнительно обрабатывается уникальный индекс по {@code event_id}: при повторной
     * доставке с тем же {@code id} в JSON, но другом offset, без этого Kafka-цикл падал с DuplicateKey и рантайм не вызывался.
     */
    public IncomingEventLogInsertResult insertIncomingEventLogIfAbsent(IncomingEventLogRow row) {
        ensureIncomingEventLogPlatformContextColumnExists();
        Map<String, Object> m = new HashMap<>();
        m.put("kafkaTopic", row.kafkaTopic());
        m.put("kafkaPartition", row.kafkaPartition());
        m.put("kafkaOffset", row.kafkaOffset());
        m.put("eventId", emptyToNull(row.eventId()));
        m.put("messageKey", emptyToNull(row.messageKey()));
        m.put("eventTypeCode", row.eventTypeCode());
        String pj = row.payloadJson() == null ? "{}" : row.payloadJson();
        m.put("payloadJson", pj);
        m.put("processingStatus", row.processingStatus() == null || row.processingStatus().isBlank()
            ? "RECEIVED"
            : row.processingStatus());
        m.put("errorText", emptyToNull(row.errorText()));
        m.put("platformContextCode", emptyToNull(row.platformContextCode()));
        List<String> inserted;
        try {
            inserted =
                jdbc.query(
                    """
                    insert into """
                        + " "
                        + tblIncomingEventLog
                        + """
                    (kafka_topic, kafka_partition, kafka_offset, event_id, message_key, event_type_code, payload_json,
                     processing_status, error_text, platform_context_code)
                    values
                    (:kafkaTopic, :kafkaPartition, :kafkaOffset, :eventId, :messageKey,
                     :eventTypeCode, cast(:payloadJson as jsonb), :processingStatus, :errorText, :platformContextCode)
                    on conflict (kafka_topic, kafka_partition, kafka_offset) do nothing
                    returning id::text
                    """,
                    p(m),
                    (rs, i) -> rs.getString(1));
        } catch (DataIntegrityViolationException e) {
            IncomingEventLogInsertResult resolved = resolveIncomingEventLogIdAfterDuplicate(row, m);
            if (resolved != null) {
                return resolved;
            }
            throw e;
        }
        if (!inserted.isEmpty()) {
            return new IncomingEventLogInsertResult(inserted.get(0), true);
        }
        List<String> existing =
            jdbc.query(
                "select id::text from "
                    + tblIncomingEventLog
                    + " where kafka_topic = :kafkaTopic and kafka_partition = :kafkaPartition and kafka_offset = :kafkaOffset",
                p(m),
                (rs, i) -> rs.getString(1));
        return existing.isEmpty()
            ? new IncomingEventLogInsertResult(null, false)
            : new IncomingEventLogInsertResult(existing.get(0), false);
    }

    /**
     * При нарушении уникальности (часто {@code event_id}) ищем уже существующую строку — см. {@link #insertIncomingEventLogIfAbsent}.
     */
    private IncomingEventLogInsertResult resolveIncomingEventLogIdAfterDuplicate(IncomingEventLogRow row, Map<String, Object> bind) {
        List<String> byKafka =
            jdbc.query(
                "select id::text from "
                    + tblIncomingEventLog
                    + " where kafka_topic = :kafkaTopic and kafka_partition = :kafkaPartition and kafka_offset = :kafkaOffset",
                p(bind),
                (rs, i) -> rs.getString(1));
        if (!byKafka.isEmpty()) {
            return new IncomingEventLogInsertResult(byKafka.get(0), false);
        }
        String eid = row.eventId() == null ? "" : row.eventId().trim();
        if (eid.isEmpty()) {
            return null;
        }
        List<String> byEventId =
            jdbc.query(
                "select id::text from " + tblIncomingEventLog + " where event_id = :eventId",
                p(Map.of("eventId", eid)),
                (rs, i) -> rs.getString(1));
        if (byEventId.isEmpty()) {
            return null;
        }
        return new IncomingEventLogInsertResult(byEventId.get(0), false);
    }

    /** Текущий {@code processing_status} или пусто, если строки с таким {@code id} нет. */
    public Optional<String> findIncomingEventLogProcessingStatus(UUID logId) {
        if (logId == null) {
            return Optional.empty();
        }
        List<String> rows =
            jdbc.query(
                """
                select processing_status from """
                    + " "
                    + tblIncomingEventLog
                    + " where id = cast(:id as uuid)",
                p(Map.of("id", logId.toString())),
                (rs, i) -> rs.getString(1));
        if (rows.isEmpty()) {
            return Optional.empty();
        }
        String s = rows.get(0);
        return Optional.ofNullable(s == null ? "" : s.strip());
    }

    /** Число строк в журнале входящих (для пагинации в мониторинге). */
    public long countIncomingEventLogs() {
        return countIncomingEventLogsInCreatedAtRange(null, null, List.of(), List.of());
    }

    /**
     * Число строк с учётом фильтра по {@code created_at} (инклюзивно) и опционально нескольких статусов
     * {@code processing_status} и кодов {@code event_type_code} (без учёта регистра и крайних пробелов), как в UI мониторинга.
     */
    public long countIncomingEventLogsInCreatedAtRange(
        @Nullable Instant createdAtFromInclusive,
        @Nullable Instant createdAtToInclusive,
        @Nullable List<String> processingStatuses,
        @Nullable List<String> eventTypeCodes
    ) {
        Map<String, Object> pm = new HashMap<>();
        String where =
            buildIncomingEventLogRecentListWhere(
                createdAtFromInclusive, createdAtToInclusive, processingStatuses, eventTypeCodes, pm);
        Long n =
            jdbc.queryForObject(
                "select count(*) from " + tblIncomingEventLog + where,
                p(pm),
                Long.class);
        return n == null ? 0L : n;
    }

    private static void addIncomingEventLogNormalizedInClause(
        List<String> cond,
        Map<String, Object> outParams,
        String lowerTrimColumnSql,
        String paramName,
        @Nullable List<String> values
    ) {
        if (values == null || values.isEmpty()) {
            return;
        }
        List<String> lowered = new ArrayList<>();
        for (String s : values) {
            if (s == null || s.isBlank()) {
                continue;
            }
            lowered.add(s.strip().toLowerCase(Locale.ROOT));
        }
        if (lowered.isEmpty()) {
            return;
        }
        cond.add(lowerTrimColumnSql + " in (:" + paramName + ")");
        outParams.put(paramName, lowered);
    }

    private static String buildIncomingEventLogRecentListWhere(
        @Nullable Instant createdAtFromInclusive,
        @Nullable Instant createdAtToInclusive,
        @Nullable List<String> processingStatuses,
        @Nullable List<String> eventTypeCodes,
        Map<String, Object> outParams
    ) {
        List<String> cond = new ArrayList<>(4);
        if (createdAtFromInclusive != null) {
            cond.add("created_at >= :boundFrom");
            outParams.put("boundFrom", OffsetDateTime.ofInstant(createdAtFromInclusive, ZoneOffset.UTC));
        }
        if (createdAtToInclusive != null) {
            cond.add("created_at <= :boundTo");
            outParams.put("boundTo", OffsetDateTime.ofInstant(createdAtToInclusive, ZoneOffset.UTC));
        }
        addIncomingEventLogNormalizedInClause(
            cond, outParams, "lower(trim(processing_status))", "pstats", processingStatuses);
        addIncomingEventLogNormalizedInClause(
            cond, outParams, "lower(trim(event_type_code))", "petypes", eventTypeCodes);
        if (cond.isEmpty()) {
            return "";
        }
        return " where " + String.join(" and ", cond);
    }

    /**
     * JDBC может класть в map {@code org.postgresql.util.PGTimestamp} — Jackson в REST так не сериализует.
     * Приводим к ISO-8601 строке (как после {@code Instant}).
     */
    private static void normalizeIncomingEventLogRowTimestampsForJson(Map<String, Object> row) {
        if (row == null || row.isEmpty()) {
            return;
        }
        for (String key : List.of("createdAt", "updatedAt")) {
            Object v = row.get(key);
            if (v == null) {
                continue;
            }
            if (v instanceof OffsetDateTime odt) {
                row.put(key, odt.toInstant().toString());
            } else if (v instanceof java.sql.Timestamp ts) {
                row.put(key, ts.toInstant().toString());
            } else if (v instanceof java.util.Date d) {
                row.put(key, Instant.ofEpochMilli(d.getTime()).toString());
            }
        }
    }

    /**
     * Страница журнала по дате создания; лимит на страницу не более 100.
     *
     * @param createdAtAscending {@code true} — от старых к новым, {@code false} — от новых к старым.
     */
    public List<Map<String, Object>> listRecentIncomingEventLogs(int limitRaw, int offsetRaw, boolean createdAtAscending) {
        return listRecentIncomingEventLogs(
            limitRaw, offsetRaw, createdAtAscending, null, null, List.of(), List.of());
    }

    /**
     * То же с опциональным фильтром по {@code created_at} (инклюзивно), см. {@link #countIncomingEventLogsInCreatedAtRange}.
     */
    public List<Map<String, Object>> listRecentIncomingEventLogs(
        int limitRaw,
        int offsetRaw,
        boolean createdAtAscending,
        @Nullable Instant createdAtFromInclusive,
        @Nullable Instant createdAtToInclusive
    ) {
        return listRecentIncomingEventLogs(
            limitRaw, offsetRaw, createdAtAscending, createdAtFromInclusive, createdAtToInclusive, List.of(), List.of());
    }

    /**
     * Список с фильтрами даты, опционально нескольких статусов и кодов типа события {@code event_type_code}.
     */
    public List<Map<String, Object>> listRecentIncomingEventLogs(
        int limitRaw,
        int offsetRaw,
        boolean createdAtAscending,
        @Nullable Instant createdAtFromInclusive,
        @Nullable Instant createdAtToInclusive,
        @Nullable List<String> processingStatuses,
        @Nullable List<String> eventTypeCodes
    ) {
        int limit = Math.min(100, Math.max(1, limitRaw));
        int offset = Math.max(0, offsetRaw);
        String order = createdAtAscending ? "asc" : "desc";
        String idOrder = createdAtAscending ? "asc" : "desc";
        Map<String, Object> pm = new HashMap<>();
        pm.put("lim", limit);
        pm.put("off", offset);
        ensureIncomingEventLogRecordUrlColumnExists();
        ensureIncomingEventLogPlatformContextColumnExists();
        String where =
            buildIncomingEventLogRecentListWhere(
                createdAtFromInclusive, createdAtToInclusive, processingStatuses, eventTypeCodes, pm);
        List<Map<String, Object>> rows =
            jdbc.queryForList(
                """
                select id::text as id, processing_status as "processingStatus", error_text as "errorText",
                       event_id as "eventId", event_type_code as "eventTypeCode",
                       kafka_topic as "kafkaTopic", kafka_partition as "kafkaPartition", kafka_offset as "kafkaOffset",
                       message_key as "messageKey",
                       coalesce(record_url, '') as "recordUrl",
                       coalesce(platform_context_code, '') as "platformContextCode",
                       created_at as "createdAt", updated_at as "updatedAt"
                from """
                    + " "
                    + tblIncomingEventLog
                    + where
                    + " order by created_at "
                    + order
                    + ", id "
                    + idOrder
                    + " limit :lim offset :off",
                p(pm));
        for (Map<String, Object> row : rows) {
            normalizeIncomingEventLogRowTimestampsForJson(row);
        }
        return rows;
    }

    /** Одна строка журнала (карточка в UI мониторинга): в т.ч. тело события и ключ сообщения. */
    public Optional<Map<String, Object>> findIncomingEventLogDetailById(UUID id) {
        if (id == null) {
            return Optional.empty();
        }
        ensureEventTypesTableExists();
        ensureIncomingEventLogCommentColumnExists();
        ensureIncomingEventLogRecordUrlColumnExists();
        ensureIncomingEventLogPlatformContextColumnExists();
        List<Map<String, Object>> rows =
            jdbc.queryForList(
                """
                select l.id::text as id, l.processing_status as "processingStatus",
                       l.error_text as "errorText",
                       l.event_id as "eventId", l.event_type_code as "eventTypeCode",
                       coalesce(et.name, '') as "eventTypeName",
                       l.kafka_topic as "kafkaTopic", l.kafka_partition as "kafkaPartition", l.kafka_offset as "kafkaOffset",
                       l.message_key as "messageKey",
                       coalesce(l.record_url, '') as "recordUrl",
                       coalesce(l.platform_context_code, '') as "platformContextCode",
                       coalesce(l.payload_json::text, '') as "payloadJson",
                       coalesce(l.comment_text, '') as "commentText",
                       (
                         select p.id::text from """
                    + " "
                    + tblPreparedNotification
                    + """
                     p
                         where p.incoming_event_log_id = l.id
                         order by p.created_at desc nulls last
                         limit 1
                       ) as "preparedNotificationId",
                       l.created_at as "createdAt", l.updated_at as "updatedAt"
                from """
                    + " "
                    + tblIncomingEventLog
                    + " l\n"
                    + "left join "
                    + tblEventTypes
                    + " et on et.code = l.event_type_code\n"
                    + "where l.id = cast(:id as uuid)",
                p(Map.of("id", id.toString())));
        if (rows.isEmpty()) {
            return Optional.empty();
        }
        Map<String, Object> row = rows.get(0);
        normalizeIncomingEventLogRowTimestampsForJson(row);
        return Optional.of(row);
    }

    public int updateIncomingEventLogStatus(UUID logId, String processingStatus, String errorText) {
        Map<String, Object> m = new HashMap<>();
        m.put("id", logId == null ? "" : logId.toString());
        m.put("status", processingStatus == null || processingStatus.isBlank() ? "RECEIVED" : processingStatus.trim());
        m.put("errorText", emptyToNull(errorText));
        return jdbc.update(
            "update "
                + tblIncomingEventLog
                + " set processing_status = :status, error_text = :errorText, updated_at = CURRENT_TIMESTAMP "
                + "where id = cast(:id as uuid)",
            p(m));
    }

    public int updateIncomingEventLogComment(UUID logId, String commentText) {
        if (logId == null) {
            return 0;
        }
        ensureIncomingEventLogCommentColumnExists();
        Map<String, Object> m = new HashMap<>();
        m.put("id", logId.toString());
        m.put("commentText", commentText == null ? "" : commentText);
        return jdbc.update(
            "update "
                + tblIncomingEventLog
                + " set comment_text = :commentText, updated_at = CURRENT_TIMESTAMP "
                + "where id = cast(:id as uuid)",
            p(m));
    }

    /**
     * Сброс в {@code RECEIVED} для повторного прогона пайплайна после {@code FAILED} или {@code NO_MATCHING_RULE}.
     */
    public int resetIncomingEventLogToReceivedForRetryAfterFailure(UUID logId) {
        if (logId == null) {
            return 0;
        }
        Map<String, Object> m = new HashMap<>();
        m.put("id", logId.toString());
        return jdbc.update(
            "update "
                + tblIncomingEventLog
                + " set processing_status = 'RECEIVED', error_text = null, updated_at = CURRENT_TIMESTAMP "
                + "where id = cast(:id as uuid) "
                + "and upper(trim(coalesce(processing_status, ''))) in ('FAILED', 'NO_MATCHING_RULE')",
            p(m));
    }

    /**
     * Атомарный захват строки журнала для пайплайна: только из {@code RECEIVED} в {@code PROCESSING}.
     * Идемпотентность при повторной доставке Kafka: если уже {@code PREPARED}/{@code FAILED}/… — вернёт {@code 0}.
     */
    public int claimIncomingEventLogForProcessing(UUID logId) {
        if (logId == null) {
            return 0;
        }
        Map<String, Object> m = new HashMap<>();
        m.put("id", logId.toString());
        return jdbc.update(
            "update "
                + tblIncomingEventLog
                + " set processing_status = 'PROCESSING', error_text = null, updated_at = CURRENT_TIMESTAMP "
                + "where id = cast(:id as uuid) "
                + "and coalesce(processing_status, '') ~* '^[[:space:]]*RECEIVED[[:space:]]*$'",
            p(m));
    }

    /**
     * Полная очистка журнала приёма; связанные {@code prepared_notification} и {@code prepared_notification_recipient}
     * удаляются каскадом (FK {@code ON DELETE CASCADE}).
     *
     * @return число удалённых строк журнала (строк дочерних таблиц в счёт не входит)
     */
    public int deleteAllIncomingEventLogCascadePrepared() {
        return jdbc.update("delete from " + tblIncomingEventLog, EmptySqlParameterSource.INSTANCE);
    }

    /**
     * Правила регистрации для рантайма: активные, окно valid_from/valid_to, порядок как в списке UI (priority, code).
     */
    public List<Map<String, Object>> listActiveRegistrationRulesForEventRuntime(
        String eventTypeCode,
        @Nullable String eventPlatformContextCode
    ) {
        Map<String, Object> m = new HashMap<>();
        m.put("eventTypeCode", eventTypeCode == null ? "" : eventTypeCode.trim());
        m.put(
            "eventPlatformContext",
            eventPlatformContextCode == null || eventPlatformContextCode.isBlank()
                ? ""
                : eventPlatformContextCode.trim());
        return jdbc.query(
            """
            select r.id::text, r.code, r.event_type_code, r.priority,
              r.match_mode, r.conditions_json::text, r.template_id::text
            from """
                + " "
                + tblRegistrationRule
                + " r "
                + """
            where r.is_active = true
              and btrim(coalesce(r.event_type_code, '')) = btrim(coalesce(:eventTypeCode, ''))
              and (r.valid_from is null or r.valid_from <= CURRENT_TIMESTAMP)
              and (r.valid_to is null or r.valid_to >= CURRENT_TIMESTAMP)
              and (
                r.platform_context_code is null
                or btrim(r.platform_context_code) = ''
                or (
                  btrim(coalesce(:eventPlatformContext, '')) <> ''
                  and btrim(r.platform_context_code) = btrim(:eventPlatformContext)
                )
              )
            order by r.priority asc, r.code collate "C"
            """,
            p(m),
            (rs, rowNum) -> registrationRuleRuntimeRow(rs));
    }

    /**
     * Прямые параметры, применимые к типу события ({@code is_universal}, без связей в event_type, или есть связь с кодом типа).
     */
    public List<Map<String, Object>> listDirectEventParametersForRuntime(String eventTypeCode) {
        ensureDirectEventParameterListInfrastructureExists();
        ensureEventTypesTableExists();
        Map<String, Object> m = new HashMap<>();
        m.put("eventTypeCode", eventTypeCode == null ? "" : eventTypeCode.trim());
        return jdbc.queryForList(
            """
            select d.attribute_code as "attributeCode", d.json_path as "jsonPath", d.value_kind as "valueKind"
            from """
                + " "
                + tblDirectEventParameter
                + " d "
                + """
            where d.is_active = true
              and (
                d.is_universal = true
                or not exists (
                  select 1 from """
                + " "
                + tblDirectEventParameterEventType
                + " e0 where e0.direct_event_parameter_id = d.id"
                + """
                )
                or exists (
                  select 1 from """
                + " "
                + tblDirectEventParameterEventType
                + " e "
                + """
            inner join """
                + " "
                + tblEventTypes
                + " t on t.id = e.event_type_id "
                + """
            where e.direct_event_parameter_id = d.id
              and e.is_active = true
              and btrim(coalesce(t.code, '')) = btrim(coalesce(:eventTypeCode, ''))
                  )
              )
            order by d.attribute_code collate "C"
            """,
            p(m)
        );
    }

    public String insertPreparedNotification(
        UUID incomingEventLogId,
        UUID registrationRuleId,
        UUID templateId,
        UUID templateChannelId,
        String channelCode,
        String subjectRendered,
        String bodyRendered,
        String attributesSnapshotJson
    ) {
        Map<String, Object> m = new HashMap<>();
        m.put("incomingEventLogId", incomingEventLogId);
        m.put("registrationRuleId", registrationRuleId);
        m.put("templateId", templateId);
        m.put("templateChannelId", templateChannelId);
        m.put("channelCode", channelCode);
        m.put("subjectRendered", subjectRendered == null ? "" : subjectRendered);
        m.put("bodyRendered", bodyRendered == null ? "" : bodyRendered);
        m.put(
            "snap",
            attributesSnapshotJson == null || attributesSnapshotJson.isBlank() ? "{}" : attributesSnapshotJson);
        return jdbc.queryForObject(
            """
            insert into """
                + " "
                + tblPreparedNotification
                + """
            (incoming_event_log_id, registration_rule_id, template_id, template_channel_id, channel_code,
             subject_rendered, body_rendered, attributes_snapshot_json, status)
            values
            (:incomingEventLogId, :registrationRuleId, :templateId, :templateChannelId, :channelCode,
             :subjectRendered, :bodyRendered, cast(:snap as jsonb), 'PREPARED')
            returning id::text
            """,
            p(m),
            String.class
        );
    }

    public void insertPreparedNotificationRecipient(
        UUID preparedNotificationId,
        String channelCode,
        String address,
        int sortOrder
    ) {
        jdbc.update(
            """
            insert into """
                + " "
                + tblPreparedNotificationRecipient
                + """
            (prepared_notification_id, channel_code, address, sort_order, status)
            values (:preparedNotificationId, :channelCode, :address, :sortOrder, 'PENDING')
            """,
            p(Map.of(
                "preparedNotificationId", preparedNotificationId,
                "channelCode", channelCode,
                "address", address == null ? "" : address,
                "sortOrder", sortOrder
            ))
        );
    }

    /** Последние записи {@code sp_prepared_notification} — мониторинг в NB (коды шаблона/правила/типа события из join). */
    public List<Map<String, Object>> listRecentPreparedNotifications(int limitRaw) {
        int limit = Math.min(200, Math.max(1, limitRaw));
        ensurePreparedNotificationRecordUrlColumnExists();
        return jdbc.queryForList(
            """
            select p.id::text as id, p.status as "status", p.channel_code as "channelCode",
                   coalesce(p.subject_rendered, '') as "subjectRendered",
                   coalesce(p.record_url, '') as "recordUrl",
                   p.incoming_event_log_id::text as "incomingEventLogId",
                   p.registration_rule_id::text as "registrationRuleId",
                   p.template_id::text as "templateId",
                   p.template_channel_id::text as "templateChannelId",
                   coalesce(reg.code, '') as "registrationRuleCode",
                   coalesce(reg.event_type_code, '') as "registrationRuleEventTypeCode",
                   coalesce(et.name, '') as "registrationRuleEventTypeName",
                   coalesce(tpl.code, '') as "templateCode",
                   coalesce(tpl.name, '') as "templateName",
                   p.created_at as "createdAt", p.updated_at as "updatedAt"
            from """
                + " "
                + tblPreparedNotification
                + " p\nleft join "
                + tblRegistrationRule
                + " reg on reg.id = p.registration_rule_id\nleft join "
                + tblEventTypes
                + " et on et.code = reg.event_type_code\nleft join "
                + tblTemplate
                + " tpl on tpl.id = p.template_id\n"
                + "order by p.created_at desc limit :lim",
            p(Map.of("lim", limit)));
    }

    public Optional<Map<String, Object>> findPreparedNotificationDetailById(UUID id) {
        if (id == null) {
            return Optional.empty();
        }
        ensurePreparedNotificationRecordUrlColumnExists();
        List<Map<String, Object>> rows =
            jdbc.queryForList(
                """
                select p.id::text as id, p.status as "status", p.channel_code as "channelCode",
                       coalesce(p.subject_rendered, '') as "subjectRendered",
                       coalesce(p.record_url, '') as "recordUrl",
                       coalesce(p.body_rendered, '') as "bodyRendered",
                       coalesce(p.attributes_snapshot_json::text, '{}') as "attributesSnapshotJson",
                       p.incoming_event_log_id::text as "incomingEventLogId",
                       p.registration_rule_id::text as "registrationRuleId",
                       p.template_id::text as "templateId",
                       p.template_channel_id::text as "templateChannelId",
                       p.created_at as "createdAt", p.updated_at as "updatedAt",
                       coalesce(reg.code, '') as "registrationRuleCode",
                       coalesce(reg.event_type_code, '') as "registrationRuleEventTypeCode",
                       coalesce(et.name, '') as "registrationRuleEventTypeName",
                       coalesce(tpl.code, '') as "templateCode",
                       coalesce(tpl.name, '') as "templateName",
                       coalesce(tc.channel_name, '') as "templateChannelRecordName",
                       coalesce(tc.channel_code, '') as "templateChannelTypeCode",
                       coalesce(ch.name, '') as "transportChannelName",
                       coalesce(ch.code, '') as "transportChannelCode"
                from """
                    + " "
                    + tblPreparedNotification
                    + " p\n"
                    + "left join "
                    + tblRegistrationRule
                    + " reg on reg.id = p.registration_rule_id\n"
                    + "left join "
                    + tblEventTypes
                    + " et on et.code = reg.event_type_code\n"
                    + "left join "
                    + tblTemplate
                    + " tpl on tpl.id = p.template_id\n"
                    + "left join "
                    + tblTemplateChannel
                    + " tc on tc.id = p.template_channel_id\n"
                    + "left join "
                    + tblChannel
                    + " ch on ch.code = p.channel_code\n"
                    + "where p.id = cast(:id as uuid)",
                p(Map.of("id", id.toString())));
        if (rows.isEmpty()) {
            return Optional.empty();
        }
        return Optional.of(rows.get(0));
    }

    public List<Map<String, Object>> listPreparedNotificationRecipients(UUID preparedNotificationId) {
        if (preparedNotificationId == null) {
            return List.of();
        }
        return jdbc.queryForList(
            """
            select r.id::text as id, r.channel_code as "channelCode",
                   coalesce(r.address, '') as "address", r.sort_order as "sortOrder", r.status as "status"
            from """
                + " "
                + tblPreparedNotificationRecipient
                + """
             r where r.prepared_notification_id = cast(:id as uuid)
            order by r.sort_order asc nulls last, r.id
            """,
            p(Map.of("id", preparedNotificationId.toString())));
    }

    /** Активные определения косвенных атрибутов с текстом SQL и параметрами группы — для рантайма. */
    public List<Map<String, Object>> listActiveResolvedAttributeDefinitionsForRuntime() {
        return jdbc.queryForList(
            """
            select d.attribute_code as "attributeCode", d.value_kind as "valueKind",
              d.result_column_alias as "resultColumnAlias",
              d.depends_on_codes::text as "dependsOnCodes",
              d.query_group_id::text as "queryGroupId",
              coalesce(g.sql_text, '') as "sqlText",
              g.parameters_json::text as "parametersJson",
              coalesce(g.row_mode, 'SINGLE_ROW') as "rowMode"
            from """
                + " "
                + tblResolvedAttributeDefinition
                + " d inner join "
                + tblAttributeQueryGroup
                + """
             g on g.id = d.query_group_id
            where d.is_active = true and g.is_active = true
              and btrim(coalesce(g.sql_text, '')) <> ''
            order by g.code collate "C", d.attribute_code collate "C"
            """,
            EmptySqlParameterSource.INSTANCE
        );
    }

    /**
     * Бинды для SELECT группы; {@code null}, если не хватает значения для любого {@code from_attribute}.
     */
    public MapSqlParameterSource buildAttributeQueryRuntimeBindOrNull(
        String parametersJson,
        Map<String, String> attributeBagUpperCase
    ) {
        String raw = parametersJson == null || parametersJson.isBlank() ? "[]" : parametersJson;
        JsonNode arr;
        try {
            arr = RUNTIME_JSON.readTree(raw);
        } catch (Exception e) {
            return null;
        }
        if (!arr.isArray()) {
            return null;
        }
        Map<String, Object> m = new HashMap<>();
        for (JsonNode el : arr) {
            if (el == null || !el.isObject()) {
                continue;
            }
            String pnorm =
                NotificationAttributeQuerySqlSupport.normalizeSqlParamName(el.path("param").asText());
            String from = el.path("from_attribute").asText("").trim();
            if (pnorm.isEmpty() || from.isEmpty()) {
                continue;
            }
            String fromU = from.toUpperCase(Locale.ROOT);
            String val = attributeBagUpperCase.getOrDefault(fromU, "").trim();
            if (val.isEmpty()) {
                return null;
            }
            m.put(pnorm, coerceRuntimeNamedSqlBindValue(val));
        }
        if (arr.isEmpty()) {
            return new MapSqlParameterSource();
        }
        return m.isEmpty() ? null : new MapSqlParameterSource(m);
    }

    /**
     * Параметры NamedParameterJdbcTemplate с {@link String} для UUID-колонок в PostgreSQL дают
     * {@code uuid = varchar} без неявного приведения; литерал в psql типизируется иначе.
     */
    private static Object coerceRuntimeNamedSqlBindValue(String raw) {
        if (raw == null) {
            return null;
        }
        String v = raw.trim();
        if (v.length() == 36 && v.charAt(8) == '-' && v.charAt(13) == '-' && v.charAt(18) == '-'
            && v.charAt(23) == '-') {
            try {
                return UUID.fromString(v);
            } catch (IllegalArgumentException ignored) {
                return raw;
            }
        }
        return raw;
    }

    /** Выполнение SELECT для рантайма косвенных атрибутов (только безопасный SELECT). */
    public List<Map<String, Object>> executeNotificationAttributeRuntimeSelect(
        String sqlText,
        MapSqlParameterSource bind
    ) {
        String normalized = NotificationAttributeQuerySqlSupport.normalizeSingleSqlStatement(sqlText);
        String pol = NotificationAttributeQuerySqlSupport.validateSelectOnlyPolicy(normalized);
        if (pol != null) {
            throw new IllegalArgumentException(pol);
        }
        MapSqlParameterSource b = bind == null ? new MapSqlParameterSource() : bind;
        return jdbc.query(normalized, b, NotificationAttributeQuerySqlSupport.runtimeAttributeSelectRowMapper());
    }
}
