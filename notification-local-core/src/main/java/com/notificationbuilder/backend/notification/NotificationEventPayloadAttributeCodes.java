package com.notificationbuilder.backend.notification;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashSet;
import java.util.Objects;
import java.util.Set;

/**
 * Коды «прямых» атрибутов события по тому же правилу, что и фронт
 * {@code notificationEventAttributeCodes.js}: пустой algorithm и в nameRu есть маркер «атрибута события».
 */
public final class NotificationEventPayloadAttributeCodes {

    private static final String RESOURCE = "notification/notification-attributes-parsed.json";
    private static final String EVENT_MARKER = "атрибута события";

    private NotificationEventPayloadAttributeCodes() {}

    public static Set<String> loadUnmodifiableSet(ObjectMapper objectMapper) {
        Objects.requireNonNull(objectMapper, "objectMapper");
        ClassLoader cl = NotificationEventPayloadAttributeCodes.class.getClassLoader();
        try (InputStream in = cl.getResourceAsStream(RESOURCE)) {
            if (in == null) {
                throw new IllegalStateException("Нет ресурса на classpath: " + RESOURCE);
            }
            String raw = new String(in.readAllBytes(), StandardCharsets.UTF_8);
            JsonNode arr = objectMapper.readTree(raw);
            if (arr == null || !arr.isArray()) {
                throw new IllegalStateException("Ожидается JSON-массив в " + RESOURCE);
            }
            Set<String> out = new HashSet<>();
            for (JsonNode el : arr) {
                if (el == null || !el.isObject()) {
                    continue;
                }
                String algo = el.path("algorithm").asText("").trim();
                if (!algo.isEmpty()) {
                    continue;
                }
                String nameRu = el.path("nameRu").asText("");
                if (!nameRu.contains(EVENT_MARKER)) {
                    continue;
                }
                String code = el.path("code").asText("").trim();
                if (!code.isEmpty()) {
                    out.add(code);
                }
            }
            return Collections.unmodifiableSet(out);
        } catch (RuntimeException e) {
            throw e;
        } catch (Exception e) {
            throw new IllegalStateException("Не удалось прочитать " + RESOURCE, e);
        }
    }
}
