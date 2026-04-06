package com.notificationbuilder.backend.notification;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.namedparam.BeanPropertySqlParameterSource;
import org.springframework.jdbc.core.namedparam.EmptySqlParameterSource;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class NotificationSpSettingsRepository {

    private final NamedParameterJdbcTemplate jdbc;
    private final String tblSettings;
    private volatile boolean settingsInfrastructureEnsured;

    public NotificationSpSettingsRepository(
        NamedParameterJdbcTemplate namedParameterJdbcTemplate,
        NotificationDataSchemaProperties notificationDataSchemaProperties
    ) {
        this.jdbc = namedParameterJdbcTemplate;
        this.tblSettings = notificationDataSchemaProperties.qualify("settings");
    }

    public void ensureSpSettingsInfrastructureExists() {
        if (settingsInfrastructureEnsured) {
            return;
        }
        synchronized (this) {
            if (settingsInfrastructureEnsured) {
                return;
            }
            String schema = tblSettings.contains(".") ? tblSettings.substring(0, tblSettings.indexOf('.')) : "sp_notification";
            jdbc.getJdbcTemplate().execute("create schema if not exists " + schema);
            jdbc.getJdbcTemplate()
                .execute(
                    "create table if not exists "
                        + tblSettings
                        + """
                         (
                          id uuid not null default gen_random_uuid(),
                          user_audit_enabled boolean not null default false,
                          updated_at timestamptz not null default CURRENT_TIMESTAMP,
                          primary key (id)
                        )
                        """);
            Integer c =
                jdbc.queryForObject(
                    "select count(*)::int from " + tblSettings,
                    EmptySqlParameterSource.INSTANCE,
                    Integer.class);
            if (c == null || c == 0) {
                jdbc.update(
                    "insert into " + tblSettings + " default values",
                    EmptySqlParameterSource.INSTANCE);
            }
            jdbc.getJdbcTemplate()
                .execute(
                    "alter table "
                        + tblSettings
                        + " add column if not exists incoming_log_policy_json jsonb not null default '{}'::jsonb");
            jdbc.getJdbcTemplate()
                .execute(
                    "alter table "
                        + tblSettings
                        + " add column if not exists sidebar_sections_as_menu boolean not null default false");
            settingsInfrastructureEnsured = true;
        }
    }

    public boolean isUserAuditEnabled() {
        ensureSpSettingsInfrastructureExists();
        Boolean v =
            jdbc.queryForObject(
                "select user_audit_enabled from " + tblSettings + " order by id limit 1",
                EmptySqlParameterSource.INSTANCE,
                Boolean.class);
        return Boolean.TRUE.equals(v);
    }

    public Map<String, Object> getSettingsRowForApi() {
        ensureSpSettingsInfrastructureExists();
        List<Map<String, Object>> rows =
            jdbc.queryForList(
                "select id::text as id, user_audit_enabled as user_audit_enabled, "
                    + "coalesce(incoming_log_policy_json::text, '{}') as incoming_log_policy_json, "
                    + "sidebar_sections_as_menu as sidebar_sections_as_menu from "
                    + tblSettings
                    + " order by id limit 1",
                EmptySqlParameterSource.INSTANCE);
        if (rows.isEmpty()) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", null);
            m.put("userAuditEnabled", false);
            m.put("incomingLogPolicyJson", "{}");
            m.put("sidebarSectionsAsMenu", false);
            return m;
        }
        Map<String, Object> row = rows.get(0);
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", row.get("id"));
        Object uae = row.get("user_audit_enabled");
        m.put("userAuditEnabled", Boolean.TRUE.equals(uae) || "t".equals(String.valueOf(uae)));
        m.put("incomingLogPolicyJson", row.get("incoming_log_policy_json"));
        Object sam = row.get("sidebar_sections_as_menu");
        m.put("sidebarSectionsAsMenu", Boolean.TRUE.equals(sam) || "t".equals(String.valueOf(sam)));
        return m;
    }

    public int updateUserAuditEnabled(boolean userAuditEnabled) {
        ensureSpSettingsInfrastructureExists();
        SpSettingsUpdate bind = new SpSettingsUpdate(userAuditEnabled);
        return jdbc.update(
            "update "
                + tblSettings
                + " set user_audit_enabled = :userAuditEnabled, updated_at = CURRENT_TIMESTAMP"
                + " where id = (select id from "
                + tblSettings
                + " order by id limit 1)",
            new BeanPropertySqlParameterSource(bind));
    }

    /** JSON-объект политики журнала приёма (архив/удаление) — валидация на стороне сервиса. */
    public int updateIncomingLogPolicyJson(String jsonObjectText) {
        ensureSpSettingsInfrastructureExists();
        String raw = jsonObjectText == null || jsonObjectText.isBlank() ? "{}" : jsonObjectText.trim();
        return jdbc.update(
            "update "
                + tblSettings
                + " set incoming_log_policy_json = cast(:policy as jsonb), updated_at = CURRENT_TIMESTAMP"
                + " where id = (select id from "
                + tblSettings
                + " order by id limit 1)",
            new MapSqlParameterSource("policy", raw));
    }

    public int updateSidebarSectionsAsMenu(boolean sidebarSectionsAsMenu) {
        ensureSpSettingsInfrastructureExists();
        SpSidebarMenuUpdate bind = new SpSidebarMenuUpdate(sidebarSectionsAsMenu);
        return jdbc.update(
            "update "
                + tblSettings
                + " set sidebar_sections_as_menu = :sidebarSectionsAsMenu, updated_at = CURRENT_TIMESTAMP"
                + " where id = (select id from "
                + tblSettings
                + " order by id limit 1)",
            new BeanPropertySqlParameterSource(bind));
    }

    public boolean isSidebarSectionsAsMenu() {
        ensureSpSettingsInfrastructureExists();
        Boolean v =
            jdbc.queryForObject(
                "select sidebar_sections_as_menu from " + tblSettings + " order by id limit 1",
                EmptySqlParameterSource.INSTANCE,
                Boolean.class);
        return Boolean.TRUE.equals(v);
    }

    private record SpSettingsUpdate(boolean userAuditEnabled) {}

    private record SpSidebarMenuUpdate(boolean sidebarSectionsAsMenu) {}
}
