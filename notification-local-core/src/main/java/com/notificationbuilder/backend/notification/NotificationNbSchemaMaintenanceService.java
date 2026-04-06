package com.notificationbuilder.backend.notification;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.support.EncodedResource;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.EmptyResultDataAccessException;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.namedparam.EmptySqlParameterSource;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * Идемпотентное создание и учёт ревизии схемы NB ({@code sp_nb_schema_migration_state} + bundled SQL).
 * Актуальность: номер ревизии в БД vs {@link #EXPECTED_REVISION} + наличие обязательных таблиц.
 * Baseline разбит на фрагменты: DDL через {@link ScriptUtils}, тело {@code plpgsql} — одним {@link Statement#execute(String)},
 * т.к. {@link ScriptUtils} режет по {@code ;} внутри {@code $function$}.
 */
@Service
public class NotificationNbSchemaMaintenanceService {

    public static final int EXPECTED_REVISION = 4;

    private static final Pattern SAFE_SCHEMA = Pattern.compile("^[a-z_][a-z0-9_]*$");

    private static final String MIGRATION_1A_DDL = "nb-schema/migrations/1a_ddl.sql";

    private static final String MIGRATION_1B_FUNCTION = "nb-schema/migrations/1b_function.sql";

    private static final String MIGRATION_1C_TRIGGERS_SEED = "nb-schema/migrations/1c_triggers_seed.sql";

    private static final String MIGRATION_2_PLACEHOLDER_TABLE_WIDTH = "nb-schema/migrations/2_placeholder_table_column_width.sql";

    private static final String MIGRATION_3_INCOMING_LOG_PLATFORM_CONTEXT =
        "nb-schema/migrations/3_incoming_event_log_platform_context.sql";

    private static final String MIGRATION_4_REGISTRATION_RULE_PLATFORM_CONTEXT =
        "nb-schema/migrations/4_registration_rule_platform_context.sql";

    private static final List<String> REQUIRED_SP_TABLE_CORE_NAMES = List.of(
        "channel",
        "template",
        "template_channel",
        "template_placeholder",
        "template_channel_recipient_binding",
        "attribute_query_group",
        "resolved_attribute_definition",
        "direct_event_parameter",
        "direct_event_parameter_source",
        "direct_event_parameter_field_exclusion",
        "settings",
        "event_types",
        "direct_event_parameter_event_type",
        "registration_rule",
        "incoming_event_log",
        "prepared_notification",
        "prepared_notification_recipient"
    );

    private final NamedParameterJdbcTemplate jdbc;
    private final NotificationDataSchemaProperties schemaProperties;

    public NotificationNbSchemaMaintenanceService(
        NamedParameterJdbcTemplate namedParameterJdbcTemplate,
        NotificationDataSchemaProperties schemaProperties
    ) {
        this.jdbc = namedParameterJdbcTemplate;
        this.schemaProperties = schemaProperties;
    }

    public NbSchemaDiagnostic diagnose() {
        String schema = schemaProperties.getSchema();
        if (schema == null || schema.isBlank() || !SAFE_SCHEMA.matcher(schema).matches()) {
            throw new IllegalStateException("app.notification.data.schema must be a simple PostgreSQL identifier");
        }
        boolean schemaExists = schemaExists(schema);
        List<String> missing = new ArrayList<>();
        if (schemaExists) {
            for (String qualified : requiredQualifiedTables()) {
                if (!tableExists(qualified)) {
                    missing.add(qualified);
                }
            }
        } else {
            missing.addAll(requiredQualifiedTables());
        }
        int applied = schemaExists ? readAppliedRevisionSafe(schema) : 0;
        /*
         * Готовность: все нужные таблицы + колонки актуальной схемы (напр. table_column_auto_width) +
         * ревизия миграции или «legacy» без строки в sp_nb_schema_migration_state при полной схеме.
         */
        boolean sizingColumnsOk = !schemaExists || placeholderTableSizingColumnsExist(schema);
        boolean platformContextOk = !schemaExists || incomingEventLogPlatformContextColumnExists(schema);
        boolean regRulePlatformOk = !schemaExists || registrationRulePlatformContextColumnExists(schema);
        boolean legacyFullSchemaUnstamped =
            applied == 0
                && schemaExists
                && missing.isEmpty()
                && sizingColumnsOk
                && platformContextOk
                && regRulePlatformOk;
        boolean ready =
            schemaExists
                && missing.isEmpty()
                && sizingColumnsOk
                && platformContextOk
                && regRulePlatformOk
                && (applied >= EXPECTED_REVISION || legacyFullSchemaUnstamped);
        return new NbSchemaDiagnostic(schemaExists, applied, EXPECTED_REVISION, List.copyOf(missing), ready);
    }

    /**
     * Выполняет встроенные миграции до {@link #EXPECTED_REVISION} (baseline 1a/1b/1c, затем при необходимости 2+).
     */
    public void applyPendingMigrations() {
        String schema = schemaProperties.getSchema();
        if (schema == null || schema.isBlank() || !SAFE_SCHEMA.matcher(schema).matches()) {
            throw new IllegalStateException("app.notification.data.schema must be a simple PostgreSQL identifier");
        }
        ensureMigrationStateTable(schema);
        int applied = readAppliedRevisionSafe(schema);
        if (applied >= EXPECTED_REVISION) {
            return;
        }
        if (applied < 1) {
            String ddl = loadMigrationSql(MIGRATION_1A_DDL, schema);
            String functionSql = loadMigrationSql(MIGRATION_1B_FUNCTION, schema);
            String triggersSeed = loadMigrationSql(MIGRATION_1C_TRIGGERS_SEED, schema);
            jdbc.getJdbcTemplate().execute((ConnectionCallback<Void>) con -> {
                con.setAutoCommit(true);
                runWithScriptUtils(con, ddl);
                try (Statement st = con.createStatement()) {
                    st.execute(functionSql);
                }
                runWithScriptUtils(con, triggersSeed);
                return null;
            });
            upsertAppliedRevision(schema, 1);
            applied = 1;
        }
        if (applied < 2) {
            String m2 = loadMigrationSql(MIGRATION_2_PLACEHOLDER_TABLE_WIDTH, schema);
            jdbc.getJdbcTemplate().execute((ConnectionCallback<Void>) con -> {
                con.setAutoCommit(true);
                runWithScriptUtils(con, m2);
                return null;
            });
            upsertAppliedRevision(schema, 2);
            applied = 2;
        }
        if (applied < 3) {
            String m3 = loadMigrationSql(MIGRATION_3_INCOMING_LOG_PLATFORM_CONTEXT, schema);
            jdbc.getJdbcTemplate().execute((ConnectionCallback<Void>) con -> {
                con.setAutoCommit(true);
                runWithScriptUtils(con, m3);
                return null;
            });
            upsertAppliedRevision(schema, 3);
            applied = 3;
        }
        if (applied < 4) {
            String m4 = loadMigrationSql(MIGRATION_4_REGISTRATION_RULE_PLATFORM_CONTEXT, schema);
            jdbc.getJdbcTemplate().execute((ConnectionCallback<Void>) con -> {
                con.setAutoCommit(true);
                runWithScriptUtils(con, m4);
                return null;
            });
            upsertAppliedRevision(schema, 4);
        }
    }

    private boolean incomingEventLogPlatformContextColumnExists(String schema) {
        String prefix = schemaProperties.getTablePrefix();
        String tableName = prefix + "incoming_event_log";
        Boolean ok =
            jdbc.queryForObject(
                """
                select exists(
                  select 1 from information_schema.columns
                  where table_schema = lower(:schema)
                    and table_name = lower(:tableName)
                    and column_name = 'platform_context_code'
                )
                """,
                new MapSqlParameterSource("schema", schema).addValue("tableName", tableName),
                Boolean.class);
        return Boolean.TRUE.equals(ok);
    }

    private boolean registrationRulePlatformContextColumnExists(String schema) {
        String prefix = schemaProperties.getTablePrefix();
        String tableName = prefix + "registration_rule";
        Boolean ok =
            jdbc.queryForObject(
                """
                select exists(
                  select 1 from information_schema.columns
                  where table_schema = lower(:schema)
                    and table_name = lower(:tableName)
                    and column_name = 'platform_context_code'
                )
                """,
                new MapSqlParameterSource("schema", schema).addValue("tableName", tableName),
                Boolean.class);
        return Boolean.TRUE.equals(ok);
    }

    private boolean placeholderTableSizingColumnsExist(String schema) {
        String prefix = schemaProperties.getTablePrefix();
        String tableName = prefix + "template_placeholder";
        Boolean ok =
            jdbc.queryForObject(
                """
                select exists(
                  select 1 from information_schema.columns
                  where table_schema = lower(:schema)
                    and table_name = lower(:tableName)
                    and column_name = 'table_column_auto_width'
                )
                """,
                new MapSqlParameterSource("schema", schema).addValue("tableName", tableName),
                Boolean.class);
        return Boolean.TRUE.equals(ok);
    }

    private static void runWithScriptUtils(Connection con, String sql) {
        EncodedResource encoded =
            new EncodedResource(new ByteArrayResource(sql.getBytes(StandardCharsets.UTF_8)), StandardCharsets.UTF_8);
        ScriptUtils.executeSqlScript(
            con,
            encoded,
            false,
            false,
            ScriptUtils.DEFAULT_COMMENT_PREFIXES,
            ScriptUtils.DEFAULT_STATEMENT_SEPARATOR,
            ScriptUtils.DEFAULT_BLOCK_COMMENT_START_DELIMITER,
            ScriptUtils.DEFAULT_BLOCK_COMMENT_END_DELIMITER);
    }

    private void ensureMigrationStateTable(String schema) {
        jdbc.getJdbcTemplate().execute("create schema if not exists " + schema);
        jdbc.getJdbcTemplate()
            .execute(
                "create table if not exists "
                    + schema
                    + """
                    .sp_nb_schema_migration_state (
                        id smallint not null default 1 primary key,
                        applied_revision integer not null default 0,
                        updated_at timestamp with time zone not null default CURRENT_TIMESTAMP,
                        constraint sp_nb_schema_migration_state_singleton check (id = 1)
                    )
                    """
            );
    }

    private int readAppliedRevisionSafe(String schema) {
        try {
            Integer v =
                jdbc.queryForObject(
                    "select applied_revision from "
                        + schema
                        + ".sp_nb_schema_migration_state where id = 1",
                    EmptySqlParameterSource.INSTANCE,
                    Integer.class);
            return v != null ? v : 0;
        } catch (EmptyResultDataAccessException e) {
            return 0;
        } catch (DataAccessException e) {
            return 0;
        }
    }

    private void upsertAppliedRevision(String schema, int revision) {
        jdbc.update(
            "insert into "
                + schema
                + """
                .sp_nb_schema_migration_state (id, applied_revision, updated_at)
                values (1, :revision, CURRENT_TIMESTAMP)
                on conflict (id) do update
                set applied_revision = excluded.applied_revision,
                    updated_at = excluded.updated_at
                """,
            new MapSqlParameterSource("revision", revision)
        );
    }

    private boolean schemaExists(String schema) {
        Boolean ok =
            jdbc.queryForObject(
                """
                select exists(
                  select 1 from information_schema.schemata where schema_name = lower(:s)
                )
                """,
                new MapSqlParameterSource("s", schema),
                Boolean.class);
        return Boolean.TRUE.equals(ok);
    }

    private boolean tableExists(String qualifiedLowercaseNames) {
        int dot = qualifiedLowercaseNames.indexOf('.');
        if (dot < 0) {
            return false;
        }
        String sch = qualifiedLowercaseNames.substring(0, dot);
        String tbl = qualifiedLowercaseNames.substring(dot + 1);
        Boolean ok =
            jdbc.queryForObject(
                """
                select exists(
                  select 1 from information_schema.tables
                  where table_schema = lower(:schema) and table_name = lower(:table)
                )
                """,
                new MapSqlParameterSource("schema", sch).addValue("table", tbl),
                Boolean.class);
        return Boolean.TRUE.equals(ok);
    }

    private List<String> requiredQualifiedTables() {
        List<String> out = new ArrayList<>();
        for (String core : REQUIRED_SP_TABLE_CORE_NAMES) {
            String q = schemaProperties.qualify(core);
            out.add(q.toLowerCase(Locale.ROOT));
        }
        String sch = schemaProperties.getSchema().toLowerCase(Locale.ROOT);
        out.add(sch + ".notification_term");
        out.add(sch + ".adminka_database_profiles_store");
        return out;
    }

    private static String loadMigrationSql(String classpathResource, String schema) {
        ClassLoader cl = NotificationNbSchemaMaintenanceService.class.getClassLoader();
        try (InputStream in = cl != null ? cl.getResourceAsStream(classpathResource) : null) {
            if (in == null) {
                throw new IllegalStateException("Classpath resource missing: " + classpathResource);
            }
            String raw = new String(in.readAllBytes(), StandardCharsets.UTF_8);
            if (raw.isBlank()) {
                throw new IllegalStateException("Classpath resource empty: " + classpathResource);
            }
            return raw.replace("__NB_DATA_SCHEMA__", schema);
        } catch (IOException e) {
            throw new IllegalStateException("Cannot read " + classpathResource, e);
        }
    }

    public record NbSchemaDiagnostic(
        boolean schemaExists,
        int appliedRevision,
        int expectedRevision,
        List<String> missingTables,
        boolean ready
    ) {
        public Map<String, Object> toBootstrapMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("nbSchemaSchemaExists", schemaExists);
            m.put("nbSchemaAppliedRevision", appliedRevision);
            m.put("nbSchemaExpectedRevision", expectedRevision);
            m.put("nbSchemaMissingTables", missingTables);
            m.put("nbSchemaReady", ready);
            return m;
        }
    }
}
