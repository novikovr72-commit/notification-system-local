package com.notificationbuilder.backend;

import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;

/** Разбор и сбор {@code jdbc:postgresql://…} для UI (хост, порт, имя БД). */
public final class PostgresJdbcUrlUtils {

    public static final int DEFAULT_PORT = 5432;

    private PostgresJdbcUrlUtils() {}

    public record Parsed(String host, int port, String database, String querySuffix) {}

    /**
     * Разбор URL вида {@code jdbc:postgresql://host:port/db?params}. Порт по умолчанию в ответе — 5432, если в URL не указан.
     */
    public static Parsed parse(String jdbcUrl) {
        if (jdbcUrl == null || jdbcUrl.isBlank()) {
            return null;
        }
        String t = jdbcUrl.trim();
        if (!t.regionMatches(true, 0, "jdbc:postgresql:", 0, "jdbc:postgresql:".length())) {
            return null;
        }
        String rest = t.substring("jdbc:postgresql:".length());
        if (!rest.startsWith("//")) {
            return null;
        }
        try {
            URI http = URI.create("http:" + rest);
            String host = http.getHost();
            if (host == null || host.isBlank()) {
                return null;
            }
            int port = http.getPort();
            if (port < 0) {
                port = DEFAULT_PORT;
            }
            String path = http.getRawPath();
            String database = "";
            if (path != null && path.length() > 1) {
                database = URLDecoder.decode(path.substring(1), StandardCharsets.UTF_8);
            }
            String rawQuery = http.getRawQuery();
            String querySuffix = rawQuery != null && !rawQuery.isBlank() ? "?" + rawQuery : "";
            return new Parsed(host, port, database, querySuffix);
        } catch (Exception exception) {
            return null;
        }
    }

    public static String build(String host, int port, String database, String querySuffix) {
        if (host == null || host.isBlank()) {
            throw new IllegalArgumentException("Укажите хост");
        }
        String h = host.trim();
        String hostPart = h.contains(":") && !h.startsWith("[") ? "[" + h + "]" : h;
        StringBuilder sb = new StringBuilder();
        sb.append("jdbc:postgresql://").append(hostPart);
        if (port > 0) {
            sb.append(":").append(port);
        }
        sb.append("/");
        if (database != null && !database.isBlank()) {
            sb.append(database.trim());
        }
        if (querySuffix != null && !querySuffix.isBlank()) {
            if (querySuffix.startsWith("?")) {
                sb.append(querySuffix);
            } else {
                sb.append("?").append(querySuffix);
            }
        }
        return sb.toString();
    }
}
