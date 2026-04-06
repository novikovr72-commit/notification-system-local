package com.notificationbuilder.backend.notification;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.namedparam.EmptySqlParameterSource;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/**
 * SELECT группы AVAILABLE_REGISTRAR_* и устойчивость RowMapper к дублирующимся алиасам в PostgreSQL.
 */
class RegistrarSelectReproTest {

    @Test
    void namedParamSelectRuns() {
        DriverManagerDataSource ds = new DriverManagerDataSource();
        ds.setUrl("jdbc:postgresql://localhost:5432/nlmk_test");
        ds.setUsername("roman");
        ds.setPassword("");
        NamedParameterJdbcTemplate jdbc = new NamedParameterJdbcTemplate(ds);
        String sql =
            """
            SELECT  e.email AS AVAILABLE_REGISTRAR_EMAIL,
                    e.phone_number AS AVAILABLE_REGISTRAR_PHONE,
                    usr.id AS AVAILABLE_REGISTRAR_USERID
            FROM party.employee e
            JOIN party.relation rl ON e.id = rl.employee_id
                      AND rl.organ_unit_id = :SALES_ORGAN_UNIT_ID
            JOIN party.relation_type rt ON rl.relation_type_id = rt.id
                      AND rt.code = '131'
            LEFT JOIN users usr ON e.id = usr.employee_id
            WHERE e.status = 'ACTIVE'
            """;
        String normalized = NotificationAttributeQuerySqlSupport.normalizeSingleSqlStatement(sql);
        String pol = NotificationAttributeQuerySqlSupport.validateSelectOnlyPolicy(normalized);
        if (pol != null) {
            throw new IllegalStateException(pol);
        }
        MapSqlParameterSource bind =
            new MapSqlParameterSource(
                "SALES_ORGAN_UNIT_ID",
                UUID.fromString("e9f04107-1767-4a11-91ec-9aa686d9036d"));
        List<Map<String, Object>> rows =
            jdbc.query(normalized, bind, NotificationAttributeQuerySqlSupport.runtimeAttributeSelectRowMapper());
        assertFalse(rows.isEmpty(), "ожидались строки по тестовому organ_unit_id");
        assertEquals("shahanov_ov@nlmk.com", rows.get(0).get("available_registrar_email"));
    }

    @Test
    void duplicateColumnLabel_prefersNonNullOverFirstNull() {
        DriverManagerDataSource ds = new DriverManagerDataSource();
        ds.setUrl("jdbc:postgresql://localhost:5432/nlmk_test");
        ds.setUsername("roman");
        ds.setPassword("");
        NamedParameterJdbcTemplate jdbc = new NamedParameterJdbcTemplate(ds);
        List<Map<String, Object>> rows =
            jdbc.query(
                "select null::varchar as available_registrar_email, 'ok@x'::varchar as available_registrar_email",
                EmptySqlParameterSource.INSTANCE,
                NotificationAttributeQuerySqlSupport.runtimeAttributeSelectRowMapper());
        assertEquals("ok@x", rows.get(0).get("available_registrar_email"));
    }
}
