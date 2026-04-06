package com.notificationbuilder.backend.kafka;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

/**
 * Фрагмент файла {@code adminka-kafka-profiles.json}: воркер обработки событий (тот же файл, что профили Kafka в NB).
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public class NotificationWorkerFileSection {

    private Boolean enabled;
    private String consumerGroupId;
    /** Dot-путь к коду типа уведомления в JSON тела сообщения для воркера журнала, например {@code eventType} или {@code payload.type}. */
    private String eventTypeJsonPath;

    public Boolean getEnabled() {
        return enabled;
    }

    public void setEnabled(Boolean enabled) {
        this.enabled = enabled;
    }

    public String getConsumerGroupId() {
        return consumerGroupId;
    }

    public void setConsumerGroupId(String consumerGroupId) {
        this.consumerGroupId = consumerGroupId;
    }

    public String getEventTypeJsonPath() {
        return eventTypeJsonPath;
    }

    public void setEventTypeJsonPath(String eventTypeJsonPath) {
        this.eventTypeJsonPath = eventTypeJsonPath;
    }
}
