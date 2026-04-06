package com.notificationbuilder.backend.notification;

import java.util.Locale;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * Публичная ссылка на запись журнала приёма ({@code incoming_event_log}): шаблон с плейсхолдером {@code {id}}.
 */
@Component
@ConfigurationProperties(prefix = "app.notification.incoming-event-log")
public class NotificationIncomingEventLogProperties {

    /** Например {@code https://nb.example.com/#/monitoring/incoming?focus=} или REST URL; подставляется UUID строки. */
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

    /** Развёрнутый URL или {@code null}, если шаблон/идентификатор пусты. */
    public String expandRecordUrl(String logId) {
        if (!hasViewerUrlTemplate() || logId == null) {
            return null;
        }
        String id = logId.strip();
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
