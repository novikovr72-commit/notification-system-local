package com.notificationbuilder.backend.apiingest;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.notificationbuilder.backend.notification.NotificationIncomingEventLogProperties;
import com.notificationbuilder.backend.notification.NotificationSchemaRepository;
import com.notificationbuilder.backend.kafka.AdminkaKafkaProfilesService;
import com.notificationbuilder.backend.notification.NotificationProcessingDisabledMessages;
import com.notificationbuilder.backend.notification.runtime.NotificationIncomingEventRuntimeService;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * Приём события по HTTP: JSON в {@code sp_incoming_event_log} и тот же рантайм, что после Kafka.
 */
@Service
public class ApiIngestEventService {

    private static final Logger log = LoggerFactory.getLogger(ApiIngestEventService.class);

    /** Отрицательные offset не пересекаются с реальными смещениями Kafka. */
    private static final String HTTP_SYNTHETIC_TOPIC = "__http_ingest__";

    private static final int HTTP_SYNTHETIC_PARTITION = 0;

    /**
     * Раньше считали -1, -2, … от одного и того же старта: после перезапуска NL снова -1 и срабатывал
     * {@code ON CONFLICT (kafka_topic, kafka_partition, kafka_offset)} — в журнале не появлялась новая строка.
     */
    private final long httpSyntheticOffsetBase;

    private final AtomicLong httpSyntheticSeq = new AtomicLong(0);

    private final NotificationSchemaRepository schemaRepository;
    private final NotificationIncomingEventRuntimeService incomingEventRuntimeService;
    private final NotificationIncomingEventLogProperties incomingEventLogUrlProperties;
    private final AdminkaKafkaProfilesService kafkaProfilesService;
    private final ObjectMapper objectMapper;

    public ApiIngestEventService(
        NotificationSchemaRepository schemaRepository,
        NotificationIncomingEventRuntimeService incomingEventRuntimeService,
        NotificationIncomingEventLogProperties incomingEventLogUrlProperties,
        AdminkaKafkaProfilesService kafkaProfilesService,
        ObjectMapper objectMapper
    ) {
        this.schemaRepository = schemaRepository;
        this.incomingEventRuntimeService = incomingEventRuntimeService;
        this.incomingEventLogUrlProperties = incomingEventLogUrlProperties;
        this.kafkaProfilesService = kafkaProfilesService;
        this.objectMapper = objectMapper;
        this.httpSyntheticOffsetBase = uniqueNegativeOffsetBase();
    }

    private static long uniqueNegativeOffsetBase() {
        long x = UUID.randomUUID().getMostSignificantBits();
        if (x == Long.MIN_VALUE) {
            return -1;
        }
        return x > 0 ? -x : x;
    }

    public record IngestOutcome(boolean ok, String logId, boolean newlyInserted, String errorMessage) {}

    public IngestOutcome ingestJsonBody(String rawJsonUtf8) {
        if (rawJsonUtf8 == null || rawJsonUtf8.isBlank()) {
            return new IngestOutcome(false, null, false, "Пустое тело запроса");
        }
        final JsonNode root;
        try {
            root = objectMapper.readTree(rawJsonUtf8);
        } catch (Exception e) {
            log.warn("api-ingest: невалидный JSON: {}", e.getMessage());
            return new IngestOutcome(false, null, false, "Тело запроса не является JSON");
        }
        if (root == null || !root.isObject()) {
            return new IngestOutcome(false, null, false, "Ожидается JSON-объект");
        }
        String eventType = extractEventType(root);
        if (eventType.isEmpty()) {
            return new IngestOutcome(false, null, false, "Обязателен непустой атрибут eventType (или event_type) в корне JSON");
        }
        String eventId = extractOptionalId(root);
        String platformCtx = extractPlatformContext(root);
        long offset = httpSyntheticOffsetBase - httpSyntheticSeq.getAndIncrement();
        boolean pipelineOn = kafkaProfilesService.isNotificationWorkerProcessingEnabled();
        String ingestStatus = pipelineOn ? "RECEIVED" : "FAILED";
        String ingestError = pipelineOn ? null : NotificationProcessingDisabledMessages.JOURNAL_ERROR_PROCESSING_OFF;
        var row =
            new NotificationSchemaRepository.IncomingEventLogRow(
                HTTP_SYNTHETIC_TOPIC,
                HTTP_SYNTHETIC_PARTITION,
                offset,
                eventId.isEmpty() ? null : eventId,
                null,
                eventType,
                rawJsonUtf8,
                ingestStatus,
                ingestError,
                platformCtx.isEmpty() ? null : platformCtx);
        NotificationSchemaRepository.IncomingEventLogInsertResult insertResult;
        try {
            insertResult = schemaRepository.insertIncomingEventLogIfAbsent(row);
        } catch (Exception e) {
            log.error("api-ingest: ошибка вставки в журнал", e);
            return new IngestOutcome(false, null, false, "Ошибка записи в журнал событий");
        }
        String logIdStr = insertResult.id();
        if (logIdStr == null || logIdStr.isBlank()) {
            log.error("api-ingest: нет id журнала после вставки offset={}", offset);
            return new IngestOutcome(false, null, false, "Не удалось получить id записи журнала");
        }
        UUID logUuid;
        try {
            logUuid = UUID.fromString(logIdStr);
        } catch (Exception e) {
            return new IngestOutcome(false, null, false, "Некорректный id журнала");
        }
        if (incomingEventLogUrlProperties.hasViewerUrlTemplate()) {
            String urlToStore = incomingEventLogUrlProperties.expandRecordUrl(logIdStr);
            if (urlToStore != null && !urlToStore.isBlank()) {
                schemaRepository.updateIncomingEventLogRecordUrlIfBlank(logUuid, urlToStore);
            }
        }
        if (!pipelineOn) {
            log.info(
                "api-ingest: запись журнала FAILED (обработка выключена), eventType={} logId={}",
                eventType,
                logIdStr);
            return new IngestOutcome(true, logIdStr, insertResult.newlyInserted(), null);
        }
        try {
            incomingEventRuntimeService.processAfterIncomingLogInsert(
                logUuid,
                eventType,
                rawJsonUtf8,
                platformCtx.isEmpty() ? null : platformCtx);
        } catch (Exception e) {
            log.error("api-ingest: ошибка рантайма logId={}", logIdStr, e);
            return new IngestOutcome(false, logIdStr, insertResult.newlyInserted(), "Событие записано, ошибка обработки");
        }
        log.info("api-ingest: принято eventType={} logId={} newRow={}", eventType, logIdStr, insertResult.newlyInserted());
        return new IngestOutcome(true, logIdStr, insertResult.newlyInserted(), null);
    }

    private static String extractEventType(JsonNode root) {
        for (String key : new String[] {"eventType", "event_type"}) {
            JsonNode n = root.get(key);
            if (n == null || n.isNull()) {
                continue;
            }
            if (n.isTextual()) {
                String t = n.asText("").trim();
                if (!t.isEmpty()) {
                    return t;
                }
            }
            if (n.isNumber()) {
                String t = n.asText().trim();
                if (!t.isEmpty()) {
                    return t;
                }
            }
        }
        return "";
    }

    private static String extractOptionalId(JsonNode root) {
        JsonNode n = root.get("id");
        if (n != null && !n.isNull() && n.isTextual()) {
            return n.asText("").trim();
        }
        if (n != null && !n.isNull() && n.isNumber()) {
            return n.asText().trim();
        }
        return "";
    }

    /** Необязательный контекст платформы в корне JSON (вместо Kafka header). */
    private static String extractPlatformContext(JsonNode root) {
        for (String key : new String[] {"platformContextCode", "platform_context_code"}) {
            JsonNode n = root.get(key);
            if (n == null || n.isNull()) {
                continue;
            }
            if (n.isTextual()) {
                String t = n.asText("").trim();
                if (!t.isEmpty()) {
                    return t;
                }
            }
        }
        return "";
    }
}
