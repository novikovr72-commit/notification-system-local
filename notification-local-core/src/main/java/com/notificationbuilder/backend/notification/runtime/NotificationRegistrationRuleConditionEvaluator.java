package com.notificationbuilder.backend.notification.runtime;

import com.notificationbuilder.backend.kafka.KafkaEventProducerService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * Разбор {@code conditions_json} правил регистрации относительно AttributeBag и JSON события.
 *
 * <p>{@code match_mode}: {@code ALWAYS} (или пусто) — без проверок; {@code ANY_CONDITION} /
 * {@code ANY_CONDITIONS} — достаточно одного выполнившегося условия (ИЛИ); иначе — конъюнкция (И).
 *
 * <p>Элемент условия: либо поле {@code op} (и операнды), либо устаревшие поля {@code equals},
 * {@code contains}, {@code isNull}, {@code isEmpty} без {@code op}.
 *
 * <p>{@code op}: {@code EQ} (=), {@code NE} (не равно), {@code IS_NULL}, {@code IS_NOT_NULL},
 * {@code LIKE}, {@code NOT_LIKE} ({@code NOT LIKE}), {@code GT}, {@code LT}, {@code BETWEEN},
 * {@code IN}, {@code NOT_IN} ({@code NOT IN}). Допустимы алиасы {@code =},
 * {@code <>}, {@code !=} и т.д. (см. {@link #normalizeOp(String)}).
 */
public final class NotificationRegistrationRuleConditionEvaluator {

    private NotificationRegistrationRuleConditionEvaluator() {
    }

    public static boolean ruleMatches(
        String matchMode,
        String conditionsJson,
        Map<String, String> attributeBagUpper,
        JsonNode payloadRoot,
        ObjectMapper objectMapper
    ) {
        String mode = matchMode == null ? "" : matchMode.trim();
        if (mode.isEmpty() || "ALWAYS".equalsIgnoreCase(mode)) {
            return true;
        }
        String raw = conditionsJson == null ? "[]" : conditionsJson.trim();
        if (raw.isEmpty()
            || "[]".equals(raw)
            || "null".equalsIgnoreCase(raw)
            || "{}".equals(raw)) {
            return true;
        }
        try {
            JsonNode arr = objectMapper.readTree(raw);
            if (!arr.isArray()) {
                return false;
            }
            if (arr.isEmpty()) {
                return true;
            }
            if (isAnyConditionMode(mode)) {
                for (JsonNode cond : arr) {
                    if (cond != null
                        && cond.isObject()
                        && evalOne(cond, attributeBagUpper, payloadRoot, objectMapper)) {
                        return true;
                    }
                }
                return false;
            }
            for (JsonNode cond : arr) {
                if (cond == null || !cond.isObject() || !evalOne(cond, attributeBagUpper, payloadRoot, objectMapper)) {
                    return false;
                }
            }
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    /** Режим «хотя бы одно условие» (дизайн: {@code ANY_CONDITION}). */
    private static boolean isAnyConditionMode(String mode) {
        if (mode == null || mode.isBlank()) {
            return false;
        }
        String m = mode.trim();
        return "ANY_CONDITION".equalsIgnoreCase(m) || "ANY_CONDITIONS".equalsIgnoreCase(m);
    }

    private static boolean evalOne(
        JsonNode cond,
        Map<String, String> bag,
        JsonNode root,
        ObjectMapper objectMapper
    ) {
        if (cond.has("path")) {
            String path = cond.path("path").asText("").trim();
            if (path.isEmpty()) {
                return false;
            }
            String dot = jsonPathToDot(path);
            JsonNode got = KafkaEventProducerService.resolveKafkaSyncPath(root, dot, objectMapper);
            if (hasExplicitOp(cond)) {
                return evalPathWithOp(got, cond);
            }
            if (cond.path("isNull").asBoolean(false)) {
                return got == null || got.isNull();
            }
            if (cond.path("isEmpty").asBoolean(false)) {
                return got == null || got.isNull() || (got.isTextual() && got.asText("").isBlank());
            }
            String want = cond.path("equals").asText(null);
            if (want != null) {
                return nodeTextEquals(got, want);
            }
            String contains = cond.path("contains").asText(null);
            if (contains != null) {
                String t = got == null || got.isNull() ? "" : got.asText("");
                return t.contains(contains);
            }
            return got != null && !got.isNull();
        }
        String ac = cond.path("attributeCode").asText("").trim().toUpperCase(Locale.ROOT);
        if (ac.isEmpty()) {
            return false;
        }
        String actual = bag.getOrDefault(ac, "");
        if (hasExplicitOp(cond)) {
            return evalStringWithOp(actual, cond);
        }
        if (cond.path("isNull").asBoolean(false) || cond.path("isEmpty").asBoolean(false)) {
            return actual.isEmpty();
        }
        if (cond.has("equals")) {
            return actual.equals(cond.path("equals").asText(""));
        }
        if (cond.has("contains")) {
            return actual.contains(cond.path("contains").asText(""));
        }
        return !actual.isEmpty();
    }

    private static boolean hasExplicitOp(JsonNode cond) {
        return cond.hasNonNull("op") && !cond.path("op").asText("").isBlank();
    }

    private static boolean evalPathWithOp(JsonNode got, JsonNode cond) {
        String op = normalizeOp(cond.path("op").asText(""));
        if (op.isEmpty()) {
            return false;
        }
        return switch (op) {
            case "IS_NULL" -> got == null || got.isNull();
            case "IS_NOT_NULL" -> got != null && !got.isNull();
            case "EQ" -> nodeTextEquals(got, scalarText(cond, "value"));
            case "NE" -> !nodeTextEquals(got, scalarText(cond, "value"));
            case "LIKE" -> sqlLike(nodeText(got), scalarText(cond, "value"));
            case "NOT_LIKE" -> !sqlLike(nodeText(got), scalarText(cond, "value"));
            case "GT" -> compareScalar(got, scalarText(cond, "value")) > 0;
            case "LT" -> compareScalar(got, scalarText(cond, "value")) < 0;
            case "BETWEEN" -> betweenInclusive(nodeText(got), cond.path("between"));
            case "IN" -> inSet(nodeText(got), cond.path("in"));
            case "NOT_IN" -> !inSet(nodeText(got), cond.path("in"));
            default -> false;
        };
    }

    private static boolean evalStringWithOp(String actual, JsonNode cond) {
        String op = normalizeOp(cond.path("op").asText(""));
        if (op.isEmpty()) {
            return false;
        }
        String nullSafe = actual == null ? "" : actual;
        return switch (op) {
            case "IS_NULL" -> nullSafe.isEmpty();
            case "IS_NOT_NULL" -> !nullSafe.isEmpty();
            case "EQ" -> nullSafe.equals(scalarText(cond, "value"));
            case "NE" -> !nullSafe.equals(scalarText(cond, "value"));
            case "LIKE" -> sqlLike(nullSafe, scalarText(cond, "value"));
            case "NOT_LIKE" -> !sqlLike(nullSafe, scalarText(cond, "value"));
            case "GT" -> compareNumericOrLex(nullSafe, scalarText(cond, "value")) > 0;
            case "LT" -> compareNumericOrLex(nullSafe, scalarText(cond, "value")) < 0;
            case "BETWEEN" -> betweenInclusive(nullSafe, cond.path("between"));
            case "IN" -> inSet(nullSafe, cond.path("in"));
            case "NOT_IN" -> !inSet(nullSafe, cond.path("in"));
            default -> false;
        };
    }

    /** Нормализация оператора: поддержка {@code =}, {@code <>}, {@code IS NULL} и т.д. */
    static String normalizeOp(String raw) {
        if (raw == null || raw.isBlank()) {
            return "";
        }
        String s = raw.trim().toUpperCase(Locale.ROOT).replace(' ', '_');
        return switch (s) {
            case "=":
            case "==":
            case "EQ":
                yield "EQ";
            case "<>":
            case "!=":
            case "NE":
                yield "NE";
            case "IS_NULL":
                yield "IS_NULL";
            case "IS_NOT_NULL":
                yield "IS_NOT_NULL";
            case "LIKE":
                yield "LIKE";
            case "NOT_LIKE":
                yield "NOT_LIKE";
            case ">":
            case "GT":
                yield "GT";
            case "<":
            case "LT":
                yield "LT";
            case "BETWEEN":
                yield "BETWEEN";
            case "IN":
                yield "IN";
            case "NOT_IN":
                yield "NOT_IN";
            default:
                yield "";
        };
    }

    private static String scalarText(JsonNode cond, String field) {
        JsonNode v = cond.get(field);
        if (v == null || v.isNull()) {
            return null;
        }
        if (v.isValueNode()) {
            return v.asText();
        }
        return null;
    }

    private static String nodeText(JsonNode got) {
        if (got == null || got.isNull()) {
            return "";
        }
        if (got.isValueNode()) {
            return got.asText("");
        }
        return "";
    }

    private static boolean betweenInclusive(String actual, JsonNode betweenNode) {
        if (betweenNode == null || !betweenNode.isArray() || betweenNode.size() < 2) {
            return false;
        }
        String lo = betweenNode.get(0).asText("");
        String hi = betweenNode.get(1).asText("");
        int c1 = compareNumericOrLex(actual, lo);
        int c2 = compareNumericOrLex(actual, hi);
        return c1 >= 0 && c2 <= 0;
    }

    private static boolean inSet(String actual, JsonNode inNode) {
        if (inNode == null || !inNode.isArray() || inNode.isEmpty()) {
            return false;
        }
        for (JsonNode x : inNode) {
            if (x != null && !x.isNull() && actual.equals(x.asText(""))) {
                return true;
            }
        }
        return false;
    }

    private static int compareScalar(JsonNode got, String rightRaw) {
        return compareNumericOrLex(nodeText(got), rightRaw == null ? "" : rightRaw);
    }

    /**
     * Сравнение строк: если обе парсятся как {@link BigDecimal}, сравнение числовое, иначе
     * лексикографическое по {@link String#compareTo(String)}.
     */
    static int compareNumericOrLex(String left, String right) {
        String l = left == null ? "" : left;
        String r = right == null ? "" : right;
        try {
            BigDecimal bl = new BigDecimal(l.trim());
            BigDecimal br = new BigDecimal(r.trim());
            return bl.compareTo(br);
        } catch (Exception ignored) {
            return l.compareTo(r);
        }
    }

    /** SQL LIKE: {@code %} — любая последовательность, {@code _} — один символ. */
    static boolean sqlLike(String text, String pattern) {
        if (pattern == null) {
            return false;
        }
        String t = text == null ? "" : text;
        StringBuilder sb = new StringBuilder();
        sb.append('^');
        for (int i = 0; i < pattern.length(); i++) {
            char c = pattern.charAt(i);
            if (c == '%') {
                sb.append(".*");
            } else if (c == '_') {
                sb.append('.');
            } else if ("\\.[]{}()*+?^$|".indexOf(c) >= 0) {
                sb.append('\\').append(c);
            } else {
                sb.append(c);
            }
        }
        sb.append('$');
        try {
            return Pattern.compile(sb.toString(), Pattern.DOTALL).matcher(t).matches();
        } catch (Exception e) {
            return false;
        }
    }

    private static boolean nodeTextEquals(JsonNode got, String want) {
        if (got == null || got.isNull()) {
            return want == null || want.isEmpty();
        }
        if (got.isValueNode()) {
            return want != null && want.equals(got.asText());
        }
        return false;
    }

    private static String jsonPathToDot(String jsonPath) {
        if (jsonPath == null || jsonPath.isBlank()) {
            return "";
        }
        String p = jsonPath.trim();
        if (p.startsWith("$.")) {
            return p.substring(2);
        }
        if ("$".equals(p)) {
            return "";
        }
        return p;
    }
}
