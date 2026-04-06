package com.notification.worker;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.Map;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.env.EnvironmentPostProcessor;
import org.springframework.core.Ordered;
import org.springframework.core.env.ConfigurableEnvironment;
import org.springframework.core.env.MapPropertySource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Подмешивает флаги воркера из того же JSON, что и профили Kafka NB ({@code app.kafka-profiles-file}),
 * плюс {@code app.notification.worker.enabled} из Spring Environment.
 * <p>Запускается {@linkplain Ordered#LOWEST_PRECEDENCE последним}, чтобы при расчёте {@code effective-enabled}
 * учесть уже подмешанный {@code application.yml}.
 */
public class NotificationWorkerEnvironmentPostProcessor implements EnvironmentPostProcessor, Ordered {

    private static final Logger log = LoggerFactory.getLogger(NotificationWorkerEnvironmentPostProcessor.class);
    private static final ObjectMapper MAPPER = new ObjectMapper();

    static boolean isWorkerEnabledJsonValue(JsonNode node) {
        if (node == null || node.isNull()) {
            return false;
        }
        if (node.isBoolean()) {
            return node.booleanValue();
        }
        if (node.isTextual()) {
            String t = node.asText().trim();
            return Boolean.parseBoolean(t) || "1".equals(t) || "yes".equalsIgnoreCase(t);
        }
        if (node.isIntegralNumber()) {
            return node.intValue() != 0;
        }
        if (node.isNumber()) {
            return node.doubleValue() != 0.0d;
        }
        return false;
    }

    @Override
    public void postProcessEnvironment(ConfigurableEnvironment environment, SpringApplication application) {
        boolean yml = environment.getProperty("app.notification.worker.enabled", Boolean.class, false);
        Path path = resolvePath(environment.getProperty("app.kafka-profiles-file", "config/adminka-kafka-profiles.json"));
        /** В {@code adminka-kafka-profiles.json} есть ключ {@code notificationWorker.enabled} — он важнее {@code application.yml}. */
        boolean jsonHasEnabledKey = false;
        boolean fileEnabledFromJson = false;
        String group = null;
        String eventPath = null;
        try {
            if (!Files.isRegularFile(path)) {
                log.warn(
                    "notification-worker: файл профилей Kafka не найден ({}). Включение только из JSON не сработает.",
                    path.toAbsolutePath().normalize());
            } else {
                JsonNode root = MAPPER.readTree(path.toFile());
                JsonNode nw = root.get("notificationWorker");
                if (nw != null && nw.isObject()) {
                    if (nw.has("enabled")) {
                        jsonHasEnabledKey = true;
                        fileEnabledFromJson = isWorkerEnabledJsonValue(nw.get("enabled"));
                    }
                    JsonNode g = nw.get("consumerGroupId");
                    if (g != null && g.isTextual() && !g.asText().isBlank()) {
                        group = g.asText().trim();
                    }
                    /* Путь к типу уведомления в JSON — только из этой секции (форма Kafka NB), не из источника параметров */
                    JsonNode et = nw.get("eventTypeJsonPath");
                    if (et != null && et.isTextual() && !et.asText().isBlank()) {
                        eventPath = et.asText().trim();
                    }
                }
            }
        } catch (Exception e) {
            log.warn("notification-worker: не удалось прочитать {}: {}", path.toAbsolutePath().normalize(), e.toString());
        }
        boolean effective = jsonHasEnabledKey ? fileEnabledFromJson : yml;
        /** Слушатель Kafka в NB остаётся активным, если обработка включена или явно выключена через JSON — тогда события пишутся в журнал как FAILED. */
        boolean kafkaListenerActive = effective || (jsonHasEnabledKey && !fileEnabledFromJson);
        Map<String, Object> map = new HashMap<>();
        map.put("app.notification.worker.effective-enabled", Boolean.toString(effective));
        map.put("app.notification.worker.kafka-listener-effective-active", Boolean.toString(kafkaListenerActive));
        if (group != null) {
            map.put("app.notification.worker.consumer-group-id", group);
        }
        if (eventPath != null) {
            map.put("app.notification.worker.event-type-json-path", eventPath);
        }
        environment.getPropertySources().addFirst(new MapPropertySource("notificationWorkerFileOverlay", map));
    }

    private static Path resolvePath(String relative) {
        Path path = Path.of(relative);
        if (!path.isAbsolute()) {
            path = Path.of(System.getProperty("user.dir", ".")).resolve(path).normalize();
        }
        return path;
    }

    @Override
    public int getOrder() {
        return Ordered.LOWEST_PRECEDENCE;
    }
}
