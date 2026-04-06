package com.notificationbuilder.backend.notification.runtime;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * Человекочитаемое отображение атрибута в теме/теле: JSON-массивы без квадратных скобок,
 * элементы через запятую; {@code null} и пустые элементы не показываются.
 */
public final class AttributeScalarDisplay {

    private AttributeScalarDisplay() {}

    public static String fromJsonNode(JsonNode n, ObjectMapper om) {
        if (n == null || n.isNull()) {
            return "";
        }
        if (n.isArray()) {
            return joinJsonArrayElements(n, om);
        }
        if (n.isValueNode()) {
            return n.asText("");
        }
        try {
            return om.writeValueAsString(n);
        } catch (JsonProcessingException e) {
            return n.toString();
        }
    }

    public static String fromString(String raw, ObjectMapper om) {
        if (raw == null || raw.isBlank()) {
            return "";
        }
        String t = raw.trim();
        if ("null".equalsIgnoreCase(t)) {
            return "";
        }
        try {
            JsonNode n = om.readTree(t);
            if (n.isNull()) {
                return "";
            }
            if (n.isArray()) {
                return joinJsonArrayElements(n, om);
            }
            if (n.isValueNode()) {
                return n.asText("");
            }
            return om.writeValueAsString(n);
        } catch (Exception e) {
            return raw;
        }
    }

    public static String fromJavaValue(Object val, ObjectMapper om) {
        if (val == null) {
            return "";
        }
        if (val instanceof String s) {
            return fromString(s, om);
        }
        if (val instanceof Number || val instanceof Boolean) {
            return String.valueOf(val);
        }
        try {
            JsonNode n = om.valueToTree(val);
            return fromJsonNode(n, om);
        } catch (IllegalArgumentException e) {
            return String.valueOf(val);
        }
    }

    private static String joinJsonArrayElements(JsonNode arr, ObjectMapper om) {
        StringBuilder sb = new StringBuilder();
        for (JsonNode el : arr) {
            if (el == null || el.isNull()) {
                continue;
            }
            String piece = elementFlatText(el, om);
            if (piece == null || piece.isEmpty()) {
                continue;
            }
            if (sb.length() > 0) {
                sb.append(", ");
            }
            sb.append(piece);
        }
        return sb.toString();
    }

    private static String elementFlatText(JsonNode el, ObjectMapper om) {
        if (el.isValueNode()) {
            return el.asText("").trim();
        }
        try {
            return om.writeValueAsString(el);
        } catch (JsonProcessingException e) {
            return el.toString();
        }
    }
}
