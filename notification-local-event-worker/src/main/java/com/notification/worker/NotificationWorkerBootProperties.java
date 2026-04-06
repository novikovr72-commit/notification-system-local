package com.notification.worker;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "app.notification.worker")
public class NotificationWorkerBootProperties {

    /**
     * Включает воркер без JSON (например внешний артефакт {@code *-exec.jar}). Дублируется постпроцессором
     * в {@code app.notification.worker.effective-enabled}.
     */
    private boolean enabled;

    private String consumerGroupId = "notification-local-event-worker";

    /**
     * Dot-путь к коду типа уведомления в JSON тела сообщения; задаётся в форме Kafka NB
     * ({@code notificationWorker.eventTypeJsonPath}). Пусто — {@code eventType}.
     */
    private String eventTypeJsonPath = "";

    /**
     * Имя Kafka record header: непустой UTF-8 → {@code platform_context_code} в журнале.
     * Пусто — заголовок не читается (обратная совместимость).
     */
    private String platformContextKafkaHeader = "";

    public boolean isEnabled() {
        return enabled;
    }

    public void setEnabled(boolean enabled) {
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

    public String getPlatformContextKafkaHeader() {
        return platformContextKafkaHeader;
    }

    public void setPlatformContextKafkaHeader(String platformContextKafkaHeader) {
        this.platformContextKafkaHeader = platformContextKafkaHeader == null ? "" : platformContextKafkaHeader;
    }
}
