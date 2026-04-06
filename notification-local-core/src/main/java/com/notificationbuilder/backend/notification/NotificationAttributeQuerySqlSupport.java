package com.notificationbuilder.backend.notification;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.OptionalInt;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.support.JdbcUtils;

/** Синтаксис и политика SQL для групп атрибутов уведомлений (только чтение, один оператор). */
final class NotificationAttributeQuerySqlSupport {

    private static final Pattern NAMED_SQL_PARAM_PATTERN = Pattern.compile("(?<!:):([a-zA-Z_][a-zA-Z0-9_]*)");

    private NotificationAttributeQuerySqlSupport() {
    }

    /**
     * Как {@link org.springframework.jdbc.core.ColumnMapRowMapper}, но если в результате несколько колонок с одним
     * label (допустимо в PostgreSQL), {@code putIfAbsent} оставляет первое значение — часто {@code null}.
     * Для рантайма предпочитаем не-null из дубликатов по тому же ключу.
     */
    static RowMapper<Map<String, Object>> runtimeAttributeSelectRowMapper() {
        return (rs, rowNum) -> {
            int columnCount = rs.getMetaData().getColumnCount();
            Map<String, Object> map = new LinkedHashMap<>(columnCount);
            for (int i = 1; i <= columnCount; i += 1) {
                String raw = JdbcUtils.lookupColumnName(rs.getMetaData(), i);
                if (raw == null) {
                    continue;
                }
                String column = raw.trim();
                if (column.isEmpty()) {
                    continue;
                }
                Object value = JdbcUtils.getResultSetValue(rs, i);
                if (!map.containsKey(column) || map.get(column) == null && value != null) {
                    map.put(column, value);
                }
            }
            return map;
        };
    }

    /** Каноническое имя именованного параметра (как в parameters_json.param). */
    static String normalizeSqlParamName(String raw) {
        if (raw == null) {
            return "";
        }
        String s = raw.trim();
        if (s.isEmpty()) {
            return "";
        }
        s = s.replaceAll("([a-z\\d])([A-Z])", "$1_$2");
        s = s.replaceAll("[^A-Za-z0-9]+", "_");
        s = s.replaceAll("_+", "_");
        s = s.replaceAll("^_+|_+$", "");
        return s.toUpperCase(Locale.ROOT);
    }

    static String normalizeSqlWhitespace(String value) {
        if (value == null || value.isEmpty()) {
            return value;
        }
        return value.replace('\u00A0', ' ').replace('\u2007', ' ').replace('\u202F', ' ');
    }

    static String normalizeSingleSqlStatement(String sqlQuery) {
        String normalized = sqlQuery == null ? "" : normalizeSqlWhitespace(sqlQuery).trim();
        while (normalized.endsWith(";")) {
            normalized = normalized.substring(0, normalized.length() - 1).trim();
        }
        return normalized;
    }

    /** Номер строки (1-based) по позиции символа в тексте SQL (1-based), как в сообщениях PostgreSQL. */
    static int lineAtOneBasedCharPosition(String sql, int oneBasedPosition) {
        if (sql == null || sql.isEmpty()) {
            return 1;
        }
        int idx = Math.min(Math.max(0, oneBasedPosition - 1), sql.length());
        int line = 1;
        for (int i = 0; i < idx; i += 1) {
            if (sql.charAt(i) == '\n') {
                line += 1;
            }
        }
        return line;
    }

    /** Первая строка, где ключевое слово встречается как отдельное «слово» (как в {@link #validateSelectOnlyPolicy}). */
    static int firstLineWithSqlKeyword(String sqlText, String keywordLower) {
        if (sqlText == null || keywordLower == null || keywordLower.isEmpty()) {
            return 1;
        }
        String[] lines = sqlText.split("\r\n|\n|\r", -1);
        for (int i = 0; i < lines.length; i += 1) {
            String lowered = lines[i].toLowerCase(Locale.ROOT);
            String normalizedWords = lowered.replaceAll("[^a-z_]+", " ");
            if ((" " + normalizedWords + " ").contains(" " + keywordLower + " ")) {
                return i + 1;
            }
        }
        return 1;
    }

    /**
     * Номер строки первого {@code ;}, после которого распознано более одного оператора (как в
     * {@link #hasMultipleSqlStatements}).
     */
    static OptionalInt lineOfSemicolonTriggeringMultipleStatements(String sqlText) {
        if (sqlText == null || sqlText.isBlank()) {
            return OptionalInt.empty();
        }
        boolean inSingleQuote = false;
        boolean inDoubleQuote = false;
        boolean inLineComment = false;
        boolean inBlockComment = false;
        String dollarQuoteTag = null;
        boolean currentStatementHasContent = false;
        int statementCount = 0;
        int line = 1;

        for (int index = 0; index < sqlText.length(); index += 1) {
            char current = sqlText.charAt(index);
            char next = index + 1 < sqlText.length() ? sqlText.charAt(index + 1) : '\0';

            if (current == '\n') {
                line += 1;
            }

            if (inLineComment) {
                if (current == '\n') {
                    inLineComment = false;
                }
                continue;
            }
            if (inBlockComment) {
                if (current == '*' && next == '/') {
                    inBlockComment = false;
                    index += 1;
                }
                continue;
            }
            if (dollarQuoteTag != null) {
                if (sqlText.startsWith(dollarQuoteTag, index)) {
                    index += dollarQuoteTag.length() - 1;
                    dollarQuoteTag = null;
                }
                continue;
            }
            if (inSingleQuote) {
                if (current == '\'') {
                    if (next == '\'') {
                        index += 1;
                    } else {
                        inSingleQuote = false;
                    }
                }
                continue;
            }
            if (inDoubleQuote) {
                if (current == '"') {
                    if (next == '"') {
                        index += 1;
                    } else {
                        inDoubleQuote = false;
                    }
                }
                continue;
            }

            if (current == '-' && next == '-') {
                inLineComment = true;
                index += 1;
                continue;
            }
            if (current == '/' && next == '*') {
                inBlockComment = true;
                index += 1;
                continue;
            }
            if (current == '\'') {
                inSingleQuote = true;
                currentStatementHasContent = true;
                continue;
            }
            if (current == '"') {
                inDoubleQuote = true;
                currentStatementHasContent = true;
                continue;
            }
            if (current == '$') {
                String detectedTag = detectDollarQuoteTag(sqlText, index);
                if (detectedTag != null) {
                    dollarQuoteTag = detectedTag;
                    currentStatementHasContent = true;
                    index += detectedTag.length() - 1;
                    continue;
                }
            }
            if (current == ';') {
                if (currentStatementHasContent) {
                    statementCount += 1;
                    if (statementCount > 1) {
                        return OptionalInt.of(line);
                    }
                    currentStatementHasContent = false;
                }
                continue;
            }
            if (!Character.isWhitespace(current)) {
                currentStatementHasContent = true;
            }
        }
        return OptionalInt.empty();
    }

    /** Ошибка политики или null, если допустимо. */
    static String validateSelectOnlyPolicy(String sqlQuery) {
        if (sqlQuery == null) {
            return null;
        }
        String normalizedSql = normalizeSingleSqlStatement(sqlQuery);
        if (normalizedSql.isEmpty()) {
            return "SQL-запрос пуст";
        }
        if (hasMultipleSqlStatements(normalizedSql)) {
            return "SQL-запрос должен содержать только один оператор";
        }
        String loweredSql = normalizedSql.toLowerCase(Locale.ROOT);
        if (!(loweredSql.startsWith("select") || loweredSql.startsWith("with"))) {
            return "Разрешены только SELECT или WITH (CTE)";
        }
        String normalizedWords = loweredSql.replaceAll("[^a-z_]+", " ");
        for (String forbidden : List.of(
            "insert",
            "update",
            "delete",
            "drop",
            "alter",
            "create",
            "truncate",
            "grant",
            "revoke",
            "execute",
            "call",
            "do"
        )) {
            if ((" " + normalizedWords + " ").contains(" " + forbidden + " ")) {
                return "SQL-запрос содержит недопустимую команду: " + forbidden;
            }
        }
        return null;
    }

    static LinkedHashMap<String, Object> buildNamedParameterBindMap(String sqlText) {
        LinkedHashMap<String, Object> m = new LinkedHashMap<>();
        Matcher mat = NAMED_SQL_PARAM_PATTERN.matcher(sqlText);
        while (mat.find()) {
            m.putIfAbsent(mat.group(1), null);
        }
        return m;
    }

    static void collectNormalizedParamNamesFromSql(String sqlText, java.util.Set<String> target) {
        Matcher mat = NAMED_SQL_PARAM_PATTERN.matcher(sqlText);
        while (mat.find()) {
            target.add(normalizeSqlParamName(mat.group(1)));
        }
    }

    /** Первая строка вхождения именованного параметра после нормализации имени (UPPER_SNAKE); иначе null. */
    static Integer lineOfFirstNormalizedNamedParam(String sqlText, String normalizedParam) {
        if (sqlText == null || normalizedParam == null || normalizedParam.isEmpty()) {
            return null;
        }
        Matcher mat = NAMED_SQL_PARAM_PATTERN.matcher(sqlText);
        while (mat.find()) {
            if (normalizeSqlParamName(mat.group(1)).equals(normalizedParam)) {
                return lineAtOneBasedCharPosition(sqlText, mat.start() + 1);
            }
        }
        return null;
    }

    private static boolean hasMultipleSqlStatements(String sqlText) {
        if (sqlText == null || sqlText.isBlank()) {
            return false;
        }
        boolean inSingleQuote = false;
        boolean inDoubleQuote = false;
        boolean inLineComment = false;
        boolean inBlockComment = false;
        String dollarQuoteTag = null;
        boolean currentStatementHasContent = false;
        int statementCount = 0;

        for (int index = 0; index < sqlText.length(); index += 1) {
            char current = sqlText.charAt(index);
            char next = index + 1 < sqlText.length() ? sqlText.charAt(index + 1) : '\0';

            if (inLineComment) {
                if (current == '\n') {
                    inLineComment = false;
                }
                continue;
            }
            if (inBlockComment) {
                if (current == '*' && next == '/') {
                    inBlockComment = false;
                    index += 1;
                }
                continue;
            }
            if (dollarQuoteTag != null) {
                if (sqlText.startsWith(dollarQuoteTag, index)) {
                    index += dollarQuoteTag.length() - 1;
                    dollarQuoteTag = null;
                }
                continue;
            }
            if (inSingleQuote) {
                if (current == '\'') {
                    if (next == '\'') {
                        index += 1;
                    } else {
                        inSingleQuote = false;
                    }
                }
                continue;
            }
            if (inDoubleQuote) {
                if (current == '"') {
                    if (next == '"') {
                        index += 1;
                    } else {
                        inDoubleQuote = false;
                    }
                }
                continue;
            }

            if (current == '-' && next == '-') {
                inLineComment = true;
                index += 1;
                continue;
            }
            if (current == '/' && next == '*') {
                inBlockComment = true;
                index += 1;
                continue;
            }
            if (current == '\'') {
                inSingleQuote = true;
                currentStatementHasContent = true;
                continue;
            }
            if (current == '"') {
                inDoubleQuote = true;
                currentStatementHasContent = true;
                continue;
            }
            if (current == '$') {
                String detectedTag = detectDollarQuoteTag(sqlText, index);
                if (detectedTag != null) {
                    dollarQuoteTag = detectedTag;
                    currentStatementHasContent = true;
                    index += detectedTag.length() - 1;
                    continue;
                }
            }
            if (current == ';') {
                if (currentStatementHasContent) {
                    statementCount += 1;
                    if (statementCount > 1) {
                        return true;
                    }
                    currentStatementHasContent = false;
                }
                continue;
            }
            if (!Character.isWhitespace(current)) {
                currentStatementHasContent = true;
            }
        }

        if (currentStatementHasContent) {
            statementCount += 1;
        }
        return statementCount > 1;
    }

    private static String detectDollarQuoteTag(String sqlText, int startIndex) {
        if (sqlText == null || startIndex < 0 || startIndex >= sqlText.length() || sqlText.charAt(startIndex) != '$') {
            return null;
        }
        int endIndex = sqlText.indexOf('$', startIndex + 1);
        if (endIndex < 0) {
            return null;
        }
        String tagBody = sqlText.substring(startIndex + 1, endIndex);
        if (!tagBody.matches("[a-zA-Z_][a-zA-Z0-9_]*") && !tagBody.isEmpty()) {
            return null;
        }
        return sqlText.substring(startIndex, endIndex + 1);
    }
}
