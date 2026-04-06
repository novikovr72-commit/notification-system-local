package com.notificationbuilder.backend.notification;

import java.nio.file.Path;
import java.nio.file.Paths;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * Каталог для дневных log-файлов пользовательского аудита ({@link NotificationUserAuditService}).
 */
@Component
@ConfigurationProperties(prefix = "app.notification.audit")
public class NotificationAuditProperties {

    /**
     * Абсолютный или относительный путь каталога. Пусто — {@code <user.dir>/logs/notification-user-audit}.
     */
    private String logDirectory = "";

    public Path resolveLogDirectory() {
        String raw = logDirectory == null ? "" : logDirectory.trim();
        if (raw.isEmpty()) {
            return Paths.get(System.getProperty("user.dir", "."))
                .resolve("logs")
                .resolve("notification-user-audit");
        }
        return Paths.get(raw);
    }

    public String getLogDirectory() {
        return logDirectory;
    }

    public void setLogDirectory(String logDirectory) {
        this.logDirectory = logDirectory;
    }
}
