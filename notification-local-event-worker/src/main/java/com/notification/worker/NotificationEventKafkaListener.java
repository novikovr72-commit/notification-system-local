package com.notification.worker;

import com.notificationbuilder.backend.kafka.AdminkaKafkaProfilesService;
import com.notificationbuilder.backend.kafka.KafkaEventProducerService;
import com.notificationbuilder.backend.notification.NotificationIncomingEventLogProperties;
import com.notificationbuilder.backend.notification.NotificationProcessingDisabledMessages;
import com.notificationbuilder.backend.notification.NotificationSchemaRepository;
import com.notificationbuilder.backend.notification.runtime.NotificationIncomingEventRuntimeService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PostConstruct;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.kafka.annotation.KafkaListener;

/**
 * Kafka → {@code sp_incoming_event_log} → {@link NotificationIncomingEventRuntimeService} (правила, канал, {@code sp_prepared_notification}).
 */
public class NotificationEventKafkaListener {

    private static final Logger log = LoggerFactory.getLogger(NotificationEventKafkaListener.class);

    private final NotificationSchemaRepository schemaRepository;
    private final ObjectMapper objectMapper;
    private final NotificationWorkerEventTypePathResolver eventTypePathResolver;
    private final NotificationIncomingEventRuntimeService incomingEventRuntimeService;
    private final NotificationIncomingEventLogProperties incomingEventLogUrlProperties;
    private final AdminkaKafkaProfilesService kafkaProfilesService;
    private final NotificationWorkerBootProperties workerBootProperties;

    public NotificationEventKafkaListener(
        NotificationSchemaRepository schemaRepository,
        ObjectMapper objectMapper,
        NotificationWorkerEventTypePathResolver eventTypePathResolver,
        NotificationIncomingEventRuntimeService incomingEventRuntimeService,
        NotificationIncomingEventLogProperties incomingEventLogUrlProperties,
        AdminkaKafkaProfilesService kafkaProfilesService,
        NotificationWorkerBootProperties workerBootProperties
    ) {
        this.schemaRepository = schemaRepository;
        this.objectMapper = objectMapper;
        this.eventTypePathResolver = eventTypePathResolver;
        this.incomingEventRuntimeService = incomingEventRuntimeService;
        this.incomingEventLogUrlProperties = incomingEventLogUrlProperties;
        this.kafkaProfilesService = kafkaProfilesService;
        this.workerBootProperties = workerBootProperties;
    }

    @PostConstruct
    void logBeanReady() {
        log.info("notification-worker: бин слушателя Kafka создан (ожидаем сообщения)");
    }

    @KafkaListener(
        topics = "#{@notificationWorkerTopicHolder.getTopics()}",
        groupId = "${app.notification.worker.consumer-group-id:notification-local-event-worker}",
        containerFactory = "notificationWorkerKafkaListenerContainerFactory"
    )
    public void onRecord(ConsumerRecord<String, String> record) {
        if (record.value() == null) {
            return;
        }
        try {
            JsonNode root = objectMapper.readTree(record.value());
            String path = eventTypePathResolver.resolvePath();
            String eventType = resolveEventTypeCodeLogged(root, path, objectMapper);
            String eventId = "";
            JsonNode idNode = root.get("id");
            if (idNode != null && !idNode.isNull()) {
                eventId = idNode.asText().trim();
            }
            boolean pipelineOn = kafkaProfilesService.isNotificationWorkerProcessingEnabled();
            String journalStatus = pipelineOn ? "RECEIVED" : "FAILED";
            String journalError = pipelineOn ? null : NotificationProcessingDisabledMessages.JOURNAL_ERROR_PROCESSING_OFF;
            String platformContext = emptyToNull(resolvePlatformContextHeader(record));
            var row =
                new NotificationSchemaRepository.IncomingEventLogRow(
                    record.topic(),
                    record.partition(),
                    record.offset(),
                    eventId.isEmpty() ? null : eventId,
                    record.key(),
                    eventType.isEmpty() ? "UNKNOWN" : eventType,
                    record.value(),
                    journalStatus,
                    journalError,
                    platformContext);
            var insertResult = schemaRepository.insertIncomingEventLogIfAbsent(row);
            log.info(
                "notification-worker: sp_incoming_event_log topic={} partition={} offset={} eventType={} status={} new={}",
                record.topic(),
                record.partition(),
                record.offset(),
                eventType,
                journalStatus,
                insertResult.newlyInserted());
            String logIdStr = insertResult.id();
            if (logIdStr == null || logIdStr.isBlank()) {
                log.error(
                    "notification-worker: нет id журнала после вставки (возможен рассинхрон unique/conflict) topic={} partition={} offset={} newlyInserted={}",
                    record.topic(),
                    record.partition(),
                    record.offset(),
                    insertResult.newlyInserted());
                return;
            }
            UUID logUuid = UUID.fromString(logIdStr);
            if (incomingEventLogUrlProperties.hasViewerUrlTemplate()) {
                String urlToStore = incomingEventLogUrlProperties.expandRecordUrl(logIdStr);
                if (urlToStore != null && !urlToStore.isBlank()) {
                    schemaRepository.updateIncomingEventLogRecordUrlIfBlank(logUuid, urlToStore);
                }
            }
            String typeForRuntime = eventType.isEmpty() ? "UNKNOWN" : eventType;
            if (!pipelineOn) {
                return;
            }
            if (!insertResult.newlyInserted()) {
                log.warn(
                    "notification-worker: догон рантайма при повторной доставке Kafka, id={} topic={} partition={} offset={}",
                    logIdStr,
                    record.topic(),
                    record.partition(),
                    record.offset());
            }
            /*
             * Идемпотентность внутри {@link NotificationIncomingEventRuntimeService}: атомарный claim
             * RECEIVED→PROCESSING; повторная доставка и уже обработанные строки завершаются без эффекта.
             */
            incomingEventRuntimeService.processAfterIncomingLogInsert(
                logUuid,
                typeForRuntime,
                record.value(),
                platformContext);
        } catch (Throwable e) {
            log.error("notification-worker: ошибка обработки сообщения", e);
        }
    }

    /**
     * Код типа для правил: путь из настроек Kafka, иначе типичные имена из плоских JSON (выгрузки из таблицы {@code events}).
     */
    private String resolveEventTypeCodeLogged(JsonNode root, String configuredDotPath, ObjectMapper objectMapper) {
        JsonNode primary = KafkaEventProducerService.resolveKafkaSyncPath(root, configuredDotPath, objectMapper);
        String eventType = primary == null || primary.isNull() ? "" : primary.asText().trim();
        if (!eventType.isEmpty()) {
            return eventType;
        }
        for (String key : new String[] {"event_type", "type", "code"}) {
            JsonNode n = root.get(key);
            if (n != null && !n.isNull()) {
                String t = n.asText("").trim();
                if (!t.isEmpty()) {
                    log.info(
                        "notification-worker: поле типа по пути '{}' пусто — взят корень.{}={}",
                        configuredDotPath,
                        key,
                        t);
                    return t;
                }
            }
        }
        return "";
    }

    private String resolvePlatformContextHeader(ConsumerRecord<String, String> record) {
        String name = workerBootProperties.getPlatformContextKafkaHeader();
        if (name == null || name.isBlank()) {
            return null;
        }
        var h = record.headers().lastHeader(name.trim());
        if (h == null || h.value() == null || h.value().length == 0) {
            return null;
        }
        String v = new String(h.value(), StandardCharsets.UTF_8).trim();
        return v.isEmpty() ? null : v;
    }

    private static String emptyToNull(String s) {
        if (s == null || s.isBlank()) {
            return null;
        }
        return s;
    }
}
