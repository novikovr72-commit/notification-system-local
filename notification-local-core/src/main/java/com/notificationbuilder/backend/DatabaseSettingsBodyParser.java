package com.notificationbuilder.backend;

import java.util.Map;

/** Разбор тела запроса настроек БД (поля формы или legacy jdbcUrl). */
public final class DatabaseSettingsBodyParser {

    private DatabaseSettingsBodyParser() {}

    public static String buildJdbcUrl(Map<String, Object> body) {
        String legacy = stringOrEmpty(body.get("jdbcUrl"));
        if (!legacy.isEmpty()) {
            String trimmed = legacy.trim();
            if (!trimmed.toLowerCase().startsWith("jdbc:postgresql:")) {
                throw new IllegalArgumentException("Поддерживается только подключение к PostgreSQL");
            }
            return trimmed;
        }
        String host = stringOrEmpty(body.get("host"));
        if (host.isEmpty()) {
            throw new IllegalArgumentException("Укажите хост");
        }
        String database = stringOrEmpty(body.get("database"));
        if (database.isEmpty()) {
            database = stringOrEmpty(body.get("databaseName"));
        }
        if (database.isEmpty()) {
            throw new IllegalArgumentException("Укажите имя базы данных");
        }
        int port = parsePort(body.get("port"));
        String urlQuery = stringOrEmpty(body.get("urlQuery"));
        String querySuffix = urlQuery.isEmpty() ? "" : (urlQuery.startsWith("?") ? urlQuery : "?" + urlQuery);
        return PostgresJdbcUrlUtils.build(host, port, database, querySuffix);
    }

    public static int parsePort(Object raw) {
        if (raw == null) {
            return PostgresJdbcUrlUtils.DEFAULT_PORT;
        }
        if (raw instanceof Number number) {
            int v = number.intValue();
            return v > 0 && v <= 65535 ? v : PostgresJdbcUrlUtils.DEFAULT_PORT;
        }
        String s = String.valueOf(raw).trim();
        if (s.isEmpty()) {
            return PostgresJdbcUrlUtils.DEFAULT_PORT;
        }
        try {
            int v = Integer.parseInt(s);
            return v > 0 && v <= 65535 ? v : PostgresJdbcUrlUtils.DEFAULT_PORT;
        } catch (NumberFormatException exception) {
            return PostgresJdbcUrlUtils.DEFAULT_PORT;
        }
    }

    public static String stringOrEmpty(Object value) {
        return value == null ? "" : String.valueOf(value).trim();
    }
}
