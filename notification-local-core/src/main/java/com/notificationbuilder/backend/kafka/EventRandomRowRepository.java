package com.notificationbuilder.backend.kafka;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.ColumnMapRowMapper;
import org.springframework.jdbc.core.namedparam.EmptySqlParameterSource;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class EventRandomRowRepository {

    private static final Pattern IDENT = Pattern.compile("[a-zA-Z_][a-zA-Z0-9_]*");
    private static final DateTimeFormatter TS_FORMAT = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss");

    private final NamedParameterJdbcTemplate namedJdbc;
    private final ObjectMapper objectMapper;

    public EventRandomRowRepository(NamedParameterJdbcTemplate namedJdbc, ObjectMapper objectMapper) {
        this.namedJdbc = namedJdbc;
        this.objectMapper = objectMapper;
    }

    /**
     * Случайная строка из таблицы событий как JSON (для сообщения в Kafka).
     * Для таблиц с колонкой {@code event_attributes} / {@code eventAttributes} — формат как у spl-claim:
     * camelCase, {@code eventAttributes} — строка с JSON-объектом (после сериализации внешнего объекта
     * даёт те же экранирования, что и в целевом топике).
     */
    public Optional<String> loadRandomEventRowJson(String schema, String table) throws JsonProcessingException {
        return loadRandomEventRowJson(schema, table, null);
    }

    /**
     * @param eventTypeFilter непустой список кодов — только строки с {@code event_type} из списка;
     *        {@code null} или пустой список — без фильтра (все типы).
     */
    public Optional<String> loadRandomEventRowJson(String schema, String table, List<String> eventTypeFilter)
        throws JsonProcessingException {
        if (!IDENT.matcher(schema).matches() || !IDENT.matcher(table).matches()) {
            throw new IllegalArgumentException("Недопустимое имя схемы или таблицы");
        }
        List<String> types = normalizeEventTypeFilter(eventTypeFilter);
        String sql;
        MapSqlParameterSource params;
        if (types.isEmpty()) {
            sql = String.format("SELECT * FROM %s.%s ORDER BY random() LIMIT 1", schema, table);
            params = null;
        } else {
            sql = String.format(
                "SELECT * FROM %s.%s WHERE event_type IN (:eventTypes) ORDER BY random() LIMIT 1",
                schema,
                table
            );
            params = new MapSqlParameterSource("eventTypes", types);
        }
        var rows =
            params == null
                ? namedJdbc.query(sql, EmptySqlParameterSource.INSTANCE, new ColumnMapRowMapper())
                : namedJdbc.query(sql, params, new ColumnMapRowMapper());
        if (rows.isEmpty()) {
            return Optional.empty();
        }
        Map<String, Object> row = rows.get(0);
        if (isClaimEventsWireRow(row)) {
            return Optional.of(buildClaimEventWireJson(row));
        }
        LinkedHashMap<String, Object> payloadRow = new LinkedHashMap<>(row);
        if (payloadRow.containsKey("id")) {
            payloadRow.put("id", UUID.randomUUID());
        }
        return Optional.of(objectMapper.writeValueAsString(payloadRow));
    }

    /**
     * Уникальные непустые значения колонки {@code event_type} (таблица событий для продюсера).
     */
    public List<String> listDistinctEventTypes(String schema, String table) {
        if (!IDENT.matcher(schema).matches() || !IDENT.matcher(table).matches()) {
            throw new IllegalArgumentException("Недопустимое имя схемы или таблицы");
        }
        String sql =
            String.format(
                """
                SELECT DISTINCT event_type AS v
                FROM %s.%s
                WHERE event_type IS NOT NULL AND trim(event_type::text) <> ''
                ORDER BY 1
                """,
                schema,
                table
            );
        return namedJdbc.query(
            sql,
            EmptySqlParameterSource.INSTANCE,
            (rs, i) -> rs.getString("v"));
    }

    private static List<String> normalizeEventTypeFilter(List<String> raw) {
        if (raw == null || raw.isEmpty()) {
            return List.of();
        }
        List<String> out = new ArrayList<>();
        for (String s : raw) {
            if (s == null) {
                continue;
            }
            String t = s.trim();
            if (!t.isEmpty()) {
                out.add(t);
            }
        }
        return out;
    }

    private static boolean isClaimEventsWireRow(Map<String, Object> row) {
        return row.containsKey("event_attributes") || row.containsKey("eventAttributes");
    }

    private String buildClaimEventWireJson(Map<String, Object> row) throws JsonProcessingException {
        LinkedHashMap<String, Object> envelope = new LinkedHashMap<>();
        envelope.put("id", UUID.randomUUID().toString());
        envelope.put("createdAt", formatTs(getFirst(row, "created_at", "createdAt")));
        envelope.put("updatedAt", formatTs(getFirst(row, "updated_at", "updatedAt")));
        envelope.put("createdBy", uuidOrString(getFirst(row, "created_by", "createdBy")));
        envelope.put("updatedBy", uuidOrString(getFirst(row, "updated_by", "updatedBy")));
        envelope.put("deleted", boolOrFalse(getFirst(row, "deleted")));
        envelope.put("parentId", uuidOrString(getFirst(row, "parent_id", "parentId")));
        envelope.put("objectType", stringOrNull(getFirst(row, "object_type", "objectType")));
        envelope.put("objectId", uuidOrString(getFirst(row, "object_id", "objectId")));
        envelope.put("eventType", stringOrNull(getFirst(row, "event_type", "eventType")));
        envelope.put("statusId", uuidOrString(getFirst(row, "status_id", "statusId")));
        envelope.put("stageId", uuidOrString(getFirst(row, "stage_id", "stageId")));
        envelope.put("eventAttributes", normalizeEventAttributesPayload(getFirst(row, "event_attributes", "eventAttributes")));
        return objectMapper.writeValueAsString(envelope);
    }

    private static Object getFirst(Map<String, Object> row, String... keys) {
        for (String k : keys) {
            if (row.containsKey(k) && row.get(k) != null) {
                return row.get(k);
            }
        }
        return null;
    }

    private static String stringOrNull(Object v) {
        if (v == null) {
            return null;
        }
        return String.valueOf(v);
    }

    private static String uuidOrString(Object v) {
        if (v == null) {
            return null;
        }
        if (v instanceof UUID u) {
            return u.toString();
        }
        if (v instanceof String s) {
            return s.isEmpty() ? null : s;
        }
        return String.valueOf(v);
    }

    private static boolean boolOrFalse(Object v) {
        if (v == null) {
            return false;
        }
        if (v instanceof Boolean b) {
            return b;
        }
        if (v instanceof Number n) {
            return n.intValue() != 0;
        }
        return Boolean.parseBoolean(String.valueOf(v));
    }

    private static String formatTs(Object v) {
        if (v == null) {
            return null;
        }
        if (v instanceof Timestamp ts) {
            LocalDateTime ldt = ts.toLocalDateTime();
            return ldt.format(TS_FORMAT);
        }
        if (v instanceof LocalDateTime ldt) {
            return ldt.format(TS_FORMAT);
        }
        if (v instanceof java.util.Date d) {
            return new Timestamp(d.getTime()).toLocalDateTime().format(TS_FORMAT);
        }
        return String.valueOf(v);
    }

    /**
     * В сообщении Kafka {@code eventAttributes} — одна строка, внутри которой лежит JSON-объект.
     */
    private String normalizeEventAttributesPayload(Object raw) throws JsonProcessingException {
        if (raw == null) {
            return "{}";
        }
        if (raw instanceof String s) {
            if (s.isBlank()) {
                return "{}";
            }
            return objectMapper.writeValueAsString(objectMapper.readTree(s));
        }
        if (raw instanceof byte[] b) {
            return normalizeEventAttributesPayload(new String(b, StandardCharsets.UTF_8));
        }
        if (raw != null && "org.postgresql.util.PGobject".equals(raw.getClass().getName())) {
            try {
                Object v = raw.getClass().getMethod("getValue").invoke(raw);
                return normalizeEventAttributesPayload(v);
            } catch (ReflectiveOperationException e) {
                throw new IllegalStateException("PGobject.getValue", e);
            }
        }
        if (raw instanceof Map<?, ?> m) {
            return objectMapper.writeValueAsString(m);
        }
        return objectMapper.writeValueAsString(raw);
    }
}
