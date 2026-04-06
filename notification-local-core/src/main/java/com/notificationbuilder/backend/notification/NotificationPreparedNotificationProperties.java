package com.notificationbuilder.backend.notification;

import java.util.Locale;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * Публичная ссылка на карточку подготовленного уведомления ({@code prepared_notification}): шаблон с
 * плейсхолдером {@code {id}}.
 */
@Component
@ConfigurationProperties(prefix = "app.notification.prepared-notification")
public class NotificationPreparedNotificationProperties {

    private String viewerUrlTemplate = "";

    public String getViewerUrlTemplate() {
        return viewerUrlTemplate;
    }

    public void setViewerUrlTemplate(String viewerUrlTemplate) {
        this.viewerUrlTemplate = viewerUrlTemplate == null ? "" : viewerUrlTemplate;
    }

    public boolean hasViewerUrlTemplate() {
        return viewerUrlTemplate != null && !viewerUrlTemplate.isBlank();
    }

    public String expandRecordUrl(String preparedNotificationId) {
        if (!hasViewerUrlTemplate() || preparedNotificationId == null) {
            return null;
        }
        String id = preparedNotificationId.strip();
        if (id.isEmpty()) {
            return null;
        }
        String t = viewerUrlTemplate.strip();
        if (t.isEmpty()) {
            return null;
        }
        if (!t.toLowerCase(Locale.ROOT).contains("{id}")) {
            return t;
        }
        return t.replace("{id}", id);
    }
}
