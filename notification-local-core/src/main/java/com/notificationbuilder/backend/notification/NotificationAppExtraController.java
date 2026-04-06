package com.notificationbuilder.backend.notification;

import com.notificationbuilder.backend.AdminkaDatabaseProfilesService;
import com.notificationbuilder.backend.kafka.AdminkaKafkaProfilesService;
import com.notificationbuilder.backend.notification.runtime.NotificationIncomingEventRuntimeService;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Дополнительные настройки NB ({@code sp_settings}) и приём событий аудита в log-файлы.
 */
@RestController
@RequestMapping({"/api/notification", "/api/admin/notification"})
public class NotificationAppExtraController {

    private final NotificationAppSettingsService appSettingsService;
    private final NotificationUserAuditService userAuditService;
    private final NotificationSchemaRepository notificationSchemaRepository;
    private final NotificationIncomingEventRuntimeService notificationIncomingEventRuntimeService;
    private final Environment environment;
    private final NotificationDataSchemaProperties notificationDataSchemaProperties;
    private final AdminkaKafkaProfilesService adminkaKafkaProfilesService;
    private final AdminkaDatabaseProfilesService adminkaDatabaseProfilesService;
    private final NotificationIncomingEventLogProperties notificationIncomingEventLogProperties;
    private final NotificationPreparedNotificationProperties notificationPreparedNotificationProperties;

    public NotificationAppExtraController(
        NotificationAppSettingsService appSettingsService,
        NotificationUserAuditService userAuditService,
        NotificationSchemaRepository notificationSchemaRepository,
        NotificationIncomingEventRuntimeService notificationIncomingEventRuntimeService,
        Environment environment,
        NotificationDataSchemaProperties notificationDataSchemaProperties,
        AdminkaKafkaProfilesService adminkaKafkaProfilesService,
        AdminkaDatabaseProfilesService adminkaDatabaseProfilesService,
        NotificationIncomingEventLogProperties notificationIncomingEventLogProperties,
        NotificationPreparedNotificationProperties notificationPreparedNotificationProperties
    ) {
        this.appSettingsService = appSettingsService;
        this.userAuditService = userAuditService;
        this.notificationSchemaRepository = notificationSchemaRepository;
        this.notificationIncomingEventRuntimeService = notificationIncomingEventRuntimeService;
        this.environment = environment;
        this.notificationDataSchemaProperties = notificationDataSchemaProperties;
        this.adminkaKafkaProfilesService = adminkaKafkaProfilesService;
        this.adminkaDatabaseProfilesService = adminkaDatabaseProfilesService;
        this.notificationIncomingEventLogProperties = notificationIncomingEventLogProperties;
        this.notificationPreparedNotificationProperties = notificationPreparedNotificationProperties;
    }

    /**
     * Снимок того, куда NB реально пишет журнал и из какого топика читает Kafka (часто расходится с ожиданиями из‑за
     * {@code user.dir} и JSON профилей БД/Kafka).
     */
    @GetMapping("/runtime-diagnostics")
    public ResponseEntity<Map<String, Object>> runtimeDiagnostics() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("userDir", System.getProperty("user.dir", "."));
        m.put("databaseProfilesFile", environment.getProperty("app.database-profiles-file"));
        m.put("kafkaProfilesFile", environment.getProperty("app.kafka-profiles-file"));
        m.put("journalTable", notificationDataSchemaProperties.qualify("incoming_event_log"));
        m.put("notificationSchema", notificationDataSchemaProperties.getSchema());
        m.put("notificationTablePrefix", notificationDataSchemaProperties.getTablePrefix());
        m.put("workerEnabledYml", environment.getProperty("app.notification.worker.enabled"));
        m.put("workerEffectiveEnabled", environment.getProperty("app.notification.worker.effective-enabled"));
        m.put("workerKafkaListenerEffectiveActive", environment.getProperty("app.notification.worker.kafka-listener-effective-active"));
        m.put("workerConsumerGroupId", environment.getProperty("app.notification.worker.consumer-group-id"));
        m.put("workerProcessingEnabledLive", adminkaKafkaProfilesService.isNotificationWorkerProcessingEnabled());
        var k = adminkaKafkaProfilesService.getActiveProfileCopy();
        m.put("kafkaActiveBootstrapServers", k.getBootstrapServers());
        m.put("kafkaActiveTopic", k.getTopic());
        m.put("kafkaActiveSubscriptionTopics", java.util.List.of(k.resolveConsumerSubscriptionTopics()));
        var db = adminkaDatabaseProfilesService.getActiveDatabaseJdbc();
        m.put("activeJdbcUrl", db.jdbcUrl());
        m.put("activeDbUsername", db.username());
        return ResponseEntity.ok(m);
    }

    @GetMapping("/incoming-event-log/recent")
    public ResponseEntity<IncomingEventLogRecentResponse> recentIncomingEventLogs(
        @RequestParam(name = "limit", defaultValue = "20") int limit,
        @RequestParam(name = "offset", defaultValue = "0") int offset,
        @RequestParam(name = "createdAtOrder", defaultValue = "desc") String createdAtOrder,
        @RequestParam(name = "createdAtFromEpochMs", required = false) Long createdAtFromEpochMs,
        @RequestParam(name = "createdAtToEpochMs", required = false) Long createdAtToEpochMs,
        @RequestParam(name = "processingStatus", required = false) List<String> processingStatusRaw,
        @RequestParam(name = "eventTypeCode", required = false) List<String> eventTypeCodeRaw
    ) {
        Instant from =
            createdAtFromEpochMs != null ? Instant.ofEpochMilli(createdAtFromEpochMs) : null;
        Instant to = createdAtToEpochMs != null ? Instant.ofEpochMilli(createdAtToEpochMs) : null;
        if (from != null && to != null && from.isAfter(to)) {
            Instant swap = from;
            from = to;
            to = swap;
        }
        List<String> processingStatuses = normalizeIncomingEventLogMultiRequestParam(processingStatusRaw, 80);
        List<String> eventTypeCodes = normalizeIncomingEventLogMultiRequestParam(eventTypeCodeRaw, 128);
        long total =
            notificationSchemaRepository.countIncomingEventLogsInCreatedAtRange(
                from, to, processingStatuses, eventTypeCodes);
        boolean asc = "asc".equalsIgnoreCase(createdAtOrder != null ? createdAtOrder.strip() : "");
        var items =
            notificationSchemaRepository.listRecentIncomingEventLogs(
                limit, offset, asc, from, to, processingStatuses, eventTypeCodes);
        for (Map<String, Object> item : items) {
            enrichIncomingLogRowRecordUrl(item);
        }
        return ResponseEntity.ok(new IncomingEventLogRecentResponse(items, total));
    }

    private void enrichIncomingLogRowRecordUrl(Map<String, Object> row) {
        if (row == null || row.isEmpty()) {
            return;
        }
        String existing = Objects.toString(row.get("recordUrl"), "").strip();
        if (!existing.isEmpty()) {
            return;
        }
        if (!notificationIncomingEventLogProperties.hasViewerUrlTemplate()) {
            return;
        }
        String id = Objects.toString(row.get("id"), "").strip();
        String u = notificationIncomingEventLogProperties.expandRecordUrl(id);
        if (u != null && !u.isBlank()) {
            row.put("recordUrl", u);
        }
    }

    private void enrichPreparedNotificationRowRecordUrl(Map<String, Object> row) {
        if (row == null || row.isEmpty()) {
            return;
        }
        String existing = Objects.toString(row.get("recordUrl"), "").strip();
        if (!existing.isEmpty()) {
            return;
        }
        if (!notificationPreparedNotificationProperties.hasViewerUrlTemplate()) {
            return;
        }
        String id = Objects.toString(row.get("id"), "").strip();
        String u = notificationPreparedNotificationProperties.expandRecordUrl(id);
        if (u != null && !u.isBlank()) {
            row.put("recordUrl", u);
        }
    }

    /** Несколько одинаковых query-параметров ({@code processingStatus}, {@code eventTypeCode}): порядок сохраняется, дубликаты убираем. */
    private static List<String> normalizeIncomingEventLogMultiRequestParam(List<String> raw, int maxLen) {
        if (raw == null || raw.isEmpty()) {
            return List.of();
        }
        LinkedHashSet<String> out = new LinkedHashSet<>();
        for (String s : raw) {
            if (s == null || s.isBlank()) {
                continue;
            }
            String t = s.strip();
            if (t.length() > maxLen) {
                t = t.substring(0, maxLen);
            }
            if (!t.isEmpty()) {
                out.add(t);
            }
        }
        return List.copyOf(out);
    }

    /** Явный сегмент вместо {@code /{id}}, чтобы не пересекаться с {@code /incoming-event-log/recent}. */
    @GetMapping("/incoming-event-log/by-id/{id}")
    public ResponseEntity<Map<String, Object>> incomingEventLogById(@PathVariable("id") UUID id) {
        return notificationSchemaRepository
            .findIncomingEventLogDetailById(id)
            .map(
                row -> {
                    enrichIncomingLogRowRecordUrl(row);
                    return row;
                })
            .map(ResponseEntity::ok)
            .orElseGet(() -> ResponseEntity.notFound().build());
    }

    @GetMapping("/prepared-notification/recent")
    public ResponseEntity<List<Map<String, Object>>> recentPreparedNotifications(
        @RequestParam(name = "limit", defaultValue = "50") int limit
    ) {
        var list = notificationSchemaRepository.listRecentPreparedNotifications(limit);
        for (Map<String, Object> item : list) {
            enrichPreparedNotificationRowRecordUrl(item);
        }
        return ResponseEntity.ok(list);
    }

    @GetMapping("/prepared-notification/by-id/{id}")
    public ResponseEntity<Map<String, Object>> preparedNotificationDetail(@PathVariable("id") UUID id) {
        return notificationSchemaRepository
            .findPreparedNotificationDetailById(id)
            .map(
                row -> {
                    enrichPreparedNotificationRowRecordUrl(row);
                    Map<String, Object> out = new LinkedHashMap<>();
                    out.put("notification", row);
                    out.put(
                        "recipients",
                        notificationSchemaRepository.listPreparedNotificationRecipients(id));
                    return out;
                })
            .map(ResponseEntity::ok)
            .orElseGet(() -> ResponseEntity.notFound().build());
    }

    @GetMapping("/app-settings")
    public ResponseEntity<Map<String, Object>> getAppSettings() {
        return ResponseEntity.ok(appSettingsService.getAppSettings());
    }

    @PutMapping("/app-settings")
    public ResponseEntity<Map<String, Object>> updateAppSettings(
        @RequestBody(required = false) Map<String, Object> body
    ) {
        return ResponseEntity.ok(appSettingsService.updateAppSettings(body != null ? body : new LinkedHashMap<>()));
    }

    @PostMapping("/audit/log")
    public ResponseEntity<Map<String, Object>> appendAuditLog(
        @RequestBody(required = false) Map<String, Object> body
    ) {
        userAuditService.appendFromRequestBody(body != null ? body : Map.of());
        return ResponseEntity.ok(Map.of("ok", true));
    }

    /**
     * Повторный запуск рантайма для строки журнала (обход зависшего RECEIVED / проверка, что JVM доходит до
     * {@link NotificationIncomingEventRuntimeService}). Не трогать уже обработанные строки.
     */
    @PostMapping("/incoming-event-log/{id}/reprocess")
    public ResponseEntity<Map<String, Object>> reprocessIncomingEventLog(@PathVariable("id") UUID id) {
        var fieldsOpt = notificationSchemaRepository.findIncomingEventLogRuntimeFields(id);
        if (fieldsOpt.isEmpty()) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("ok", false, "message", "Строка не найдена"));
        }
        var f = fieldsOpt.get();
        if (!"RECEIVED".equalsIgnoreCase(f.processingStatus().strip())) {
            return ResponseEntity.status(HttpStatus.CONFLICT)
                .body(
                    Map.of(
                        "ok",
                        false,
                        "message",
                        "Допустимо только для RECEIVED, сейчас: " + f.processingStatus()));
        }
        String type = f.eventTypeCode() == null || f.eventTypeCode().isBlank() ? "UNKNOWN" : f.eventTypeCode().trim();
        String payload = f.payloadJson() == null || f.payloadJson().isBlank() ? "{}" : f.payloadJson();
        String pctx = f.platformContextCode() == null || f.platformContextCode().isBlank() ? null : f.platformContextCode().trim();
        notificationIncomingEventRuntimeService.processAfterIncomingLogInsert(id, type, payload, pctx);
        var after = notificationSchemaRepository.findIncomingEventLogProcessingStatus(id).orElse("");
        return ResponseEntity.ok(
            Map.of(
                "ok",
                true,
                "logId",
                id.toString(),
                "processingStatusAfter",
                after));
    }

    /**
     * Повтор обработки после {@code FAILED} или {@code NO_MATCHING_RULE}: сброс в {@code RECEIVED} и тот же рантайм,
     * что и при первичной вставке (иные правила / исправленные условия).
     */
    @PostMapping("/incoming-event-log/{id}/reprocess-other-rules")
    public ResponseEntity<Map<String, Object>> reprocessIncomingEventLogOtherRules(@PathVariable("id") UUID id) {
        var fieldsOpt = notificationSchemaRepository.findIncomingEventLogRuntimeFields(id);
        if (fieldsOpt.isEmpty()) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("ok", false, "message", "Строка не найдена"));
        }
        var f = fieldsOpt.get();
        String st = f.processingStatus() == null ? "" : f.processingStatus().strip();
        String stUp = st.toUpperCase();
        if (!"FAILED".equals(stUp) && !"NO_MATCHING_RULE".equals(stUp)) {
            return ResponseEntity.status(HttpStatus.CONFLICT)
                .body(
                    Map.of(
                        "ok",
                        false,
                        "message",
                        "Допустимо только для FAILED или NO_MATCHING_RULE, сейчас: " + st));
        }
        int upd = notificationSchemaRepository.resetIncomingEventLogToReceivedForRetryAfterFailure(id);
        if (upd != 1) {
            return ResponseEntity.status(HttpStatus.CONFLICT)
                .body(Map.of("ok", false, "message", "Не удалось сбросить статус (нет строки или неверный статус)"));
        }
        String type = f.eventTypeCode() == null || f.eventTypeCode().isBlank() ? "UNKNOWN" : f.eventTypeCode().trim();
        String payload = f.payloadJson() == null || f.payloadJson().isBlank() ? "{}" : f.payloadJson();
        String pctx = f.platformContextCode() == null || f.platformContextCode().isBlank() ? null : f.platformContextCode().trim();
        notificationIncomingEventRuntimeService.processAfterIncomingLogInsert(id, type, payload, pctx);
        var after = notificationSchemaRepository.findIncomingEventLogProcessingStatus(id).orElse("");
        return ResponseEntity.ok(
            Map.of(
                "ok",
                true,
                "logId",
                id.toString(),
                "processingStatusAfter",
                after));
    }

    @PutMapping("/incoming-event-log/{id}/comment")
    public ResponseEntity<Map<String, Object>> updateIncomingEventLogComment(
        @PathVariable("id") UUID id,
        @RequestBody(required = false) Map<String, Object> body
    ) {
        var fieldsOpt = notificationSchemaRepository.findIncomingEventLogRuntimeFields(id);
        if (fieldsOpt.isEmpty()) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("ok", false, "message", "Строка не найдена"));
        }
        String comment =
            body == null || body.get("commentText") == null ? "" : String.valueOf(body.get("commentText"));
        notificationSchemaRepository.updateIncomingEventLogComment(id, comment);
        return ResponseEntity.ok(Map.of("ok", true, "logId", id.toString()));
    }

    /**
     * Удаление всех записей журнала приёма и подготовленных уведомлений (и получателей) в схеме NB.
     * Тело: {@code { "confirm": true }} — защита от случайного вызова.
     */
    @PostMapping("/incoming-event-log/purge-all")
    public ResponseEntity<Map<String, Object>> purgeAllIncomingEventLogAndPrepared(
        @RequestBody(required = false) Map<String, Object> body
    ) {
        if (!isTruthyConfirm(body)) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(
                    Map.of(
                        "ok",
                        false,
                        "message",
                        "Укажите в теле JSON \"confirm\": true для необратимого удаления всех записей."));
        }
        int deleted = notificationSchemaRepository.deleteAllIncomingEventLogCascadePrepared();
        Map<String, Object> audit = new LinkedHashMap<>();
        audit.put("action", "purge_incoming_event_log_and_prepared");
        audit.put("deletedIncomingEventLogRows", deleted);
        userAuditService.appendFromRequestBody(audit);
        Map<String, Object> ok = new LinkedHashMap<>();
        ok.put("ok", true);
        ok.put("deletedIncomingEventLogRows", deleted);
        return ResponseEntity.ok(ok);
    }

    private static boolean isTruthyConfirm(Map<String, Object> body) {
        if (body == null) {
            return false;
        }
        Object c = body.get("confirm");
        if (Boolean.TRUE.equals(c)) {
            return true;
        }
        if (c instanceof String s) {
            String t = s.trim();
            return "true".equalsIgnoreCase(t) || "1".equals(t) || "yes".equalsIgnoreCase(t);
        }
        if (c instanceof Number n) {
            return n.intValue() != 0;
        }
        return false;
    }
}
