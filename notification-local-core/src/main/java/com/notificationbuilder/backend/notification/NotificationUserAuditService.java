package com.notificationbuilder.backend.notification;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.stereotype.Service;

@Service
public class NotificationUserAuditService {

    private static final DateTimeFormatter DAY_FILE = DateTimeFormatter.ISO_LOCAL_DATE;

    private final NotificationSpSettingsRepository settingsRepository;
    private final NotificationAuditProperties auditProperties;
    private final ObjectMapper objectMapper;
    private final Object fileLock = new Object();

    public NotificationUserAuditService(
        NotificationSpSettingsRepository settingsRepository,
        NotificationAuditProperties auditProperties,
        ObjectMapper objectMapper
    ) {
        this.settingsRepository = settingsRepository;
        this.auditProperties = auditProperties;
        this.objectMapper = objectMapper;
    }

    /**
     * Запись строки в файл за текущие сутки ({@code user-audit-yyyy-MM-dd.log}), если аудит включён в {@code sp_settings}.
     */
    public void append(String action, String path, Map<String, Object> meta) {
        if (!settingsRepository.isUserAuditEnabled()) {
            return;
        }
        LocalDate day = LocalDate.now(ZoneId.systemDefault());
        String metaJson = "";
        if (meta != null && !meta.isEmpty()) {
            try {
                metaJson = objectMapper.writeValueAsString(meta);
            } catch (Exception e) {
                metaJson = "\"\"";
            }
        }
        String line =
            Instant.now().toString()
                + "\t"
                + (action == null ? "" : action.trim())
                + "\t"
                + (path == null ? "" : path.trim())
                + "\t"
                + metaJson;
        Path file =
            auditProperties
                .resolveLogDirectory()
                .resolve("user-audit-" + DAY_FILE.format(day) + ".log");
        synchronized (fileLock) {
            try {
                Files.createDirectories(file.getParent());
                Files.writeString(
                    file,
                    line + System.lineSeparator(),
                    StandardCharsets.UTF_8,
                    StandardOpenOption.CREATE,
                    StandardOpenOption.APPEND);
            } catch (IOException ignored) {
                // не роняем запрос из-за лога
            }
        }
    }

    public void appendFromRequestBody(Map<String, Object> body) {
        if (body == null) {
            body = Map.of();
        }
        String action = str(body.get("action"), body.get("type"));
        String path = str(body.get("path"), body.get("url"));
        LinkedHashMap<String, Object> meta = new LinkedHashMap<>();
        for (Map.Entry<String, Object> e : body.entrySet()) {
            String k = e.getKey();
            if (k == null
                || "action".equalsIgnoreCase(k)
                || "type".equalsIgnoreCase(k)
                || "path".equalsIgnoreCase(k)
                || "url".equalsIgnoreCase(k)) {
                continue;
            }
            meta.put(k, e.getValue());
        }
        append(action, path, meta.isEmpty() ? null : meta);
    }

    private static String str(Object a, Object b) {
        if (a != null && !String.valueOf(a).isBlank()) {
            return String.valueOf(a).trim();
        }
        if (b != null && !String.valueOf(b).isBlank()) {
            return String.valueOf(b).trim();
        }
        return "";
    }
}
