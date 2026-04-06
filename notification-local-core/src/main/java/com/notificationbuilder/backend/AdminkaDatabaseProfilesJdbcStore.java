package com.notificationbuilder.backend;

import java.util.List;
import java.util.Optional;
import java.util.regex.Pattern;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.namedparam.BeanPropertySqlParameterSource;
import org.springframework.jdbc.core.namedparam.EmptySqlParameterSource;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Component;
import com.notificationbuilder.backend.notification.NotificationDataSchemaProperties;

/**
 * Хранение JSON профилей подключения к СУБД в таблице схемы конструктора уведомлений
 * ({@code app.notification.data.schema}, по умолчанию {@code sp_notification}), создаётся при первом сохранении.
 * Ранее таблица создавалась в {@code public}; при старте данные переносятся и legacy-таблица удаляется.
 */
@Component
public class AdminkaDatabaseProfilesJdbcStore {

    private static final String TABLE_NAME = "adminka_database_profiles_store";

    private static final Pattern SAFE_SCHEMA = Pattern.compile("^[a-z_][a-z0-9_]*$");

    private final NamedParameterJdbcTemplate namedJdbc;

    private final String qualifiedTable;

    public AdminkaDatabaseProfilesJdbcStore(
        NamedParameterJdbcTemplate namedJdbc,
        NotificationDataSchemaProperties notificationDataSchemaProperties
    ) {
        this.namedJdbc = namedJdbc;
        String schema = notificationDataSchemaProperties.getSchema();
        if (schema == null || schema.isBlank() || !SAFE_SCHEMA.matcher(schema).matches()) {
            throw new IllegalStateException(
                "app.notification.data.schema must be a simple PostgreSQL identifier, got: " + schema
            );
        }
        this.qualifiedTable = schema + "." + TABLE_NAME;
    }

    private String createTableDdl() {
        return """
            CREATE TABLE IF NOT EXISTS %s (
              id smallint PRIMARY KEY DEFAULT 1,
              profiles_json text NOT NULL,
              updated_at timestamptz NOT NULL DEFAULT now(),
              CONSTRAINT adminka_database_profiles_store_singleton CHECK (id = 1)
            )
            """
            .formatted(qualifiedTable);
    }

    public void ensureTable() {
        String schema = qualifiedTable.substring(0, qualifiedTable.indexOf('.'));
        namedJdbc.getJdbcTemplate().execute("CREATE SCHEMA IF NOT EXISTS " + schema);
        namedJdbc.getJdbcTemplate().execute(createTableDdl());
        migrateLegacyPublicTableIfNeeded();
    }

    /**
     * Старый контур: {@code public.adminka_database_profiles_store}. Копируем в новую схему и удаляем legacy.
     */
    private void migrateLegacyPublicTableIfNeeded() {
        Boolean legacy =
            namedJdbc.queryForObject(
                """
                select exists (
                  select 1
                  from information_schema.tables
                  where table_schema = 'public'
                    and table_name = :tableName
                )
                """,
                new MapSqlParameterSource("tableName", TABLE_NAME),
                Boolean.class
            );
        if (!Boolean.TRUE.equals(legacy)) {
            return;
        }
        Long inNew =
            namedJdbc.queryForObject(
                "select count(*) from " + qualifiedTable,
                EmptySqlParameterSource.INSTANCE,
                Long.class
            );
        if (inNew == null || inNew == 0) {
            String insertMigrate =
                "insert into "
                    + qualifiedTable
                    + " (id, profiles_json, updated_at) select id, profiles_json, updated_at from public."
                    + TABLE_NAME
                    + " on conflict (id) do update set profiles_json = excluded.profiles_json, "
                    + "updated_at = excluded.updated_at";
            namedJdbc.getJdbcTemplate().execute(insertMigrate);
        }
        namedJdbc.getJdbcTemplate().execute("drop table if exists public." + TABLE_NAME);
    }

    public Optional<String> loadProfilesJson() {
        try {
            ensureTable();
            List<String> rows =
                namedJdbc.query(
                    "SELECT profiles_json FROM " + qualifiedTable + " WHERE id = :id",
                    new MapSqlParameterSource("id", 1),
                    (rs, rowNum) -> rs.getString("profiles_json")
                );
            if (rows.isEmpty()) {
                return Optional.empty();
            }
            return Optional.ofNullable(rows.get(0)).filter(s -> !s.isBlank());
        } catch (DataAccessException ignored) {
            return Optional.empty();
        }
    }

    public void upsertProfilesJson(String json) {
        if (json == null || json.isBlank()) {
            return;
        }
        ensureTable();
        UpsertRow row = new UpsertRow();
        row.setId((short) 1);
        row.setProfilesJson(json);
        namedJdbc.update(
            """
            INSERT INTO """
                + qualifiedTable
                + """
             (id, profiles_json, updated_at)
            VALUES (:id, :profilesJson, CURRENT_TIMESTAMP)
            ON CONFLICT (id) DO UPDATE SET
              profiles_json = EXCLUDED.profiles_json,
              updated_at = CURRENT_TIMESTAMP
            """,
            new BeanPropertySqlParameterSource(row)
        );
    }

    public static final class UpsertRow {
        private short id;
        private String profilesJson;

        public short getId() {
            return id;
        }

        public void setId(short id) {
            this.id = id;
        }

        public String getProfilesJson() {
            return profilesJson;
        }

        public void setProfilesJson(String profilesJson) {
            this.profilesJson = profilesJson;
        }
    }
}
