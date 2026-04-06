package com.notification.worker;

/**
 * Dot-путь к коду типа уведомления в JSON тела сообщения Kafka. Задаётся только в NB в форме
 * «Подключение к Kafka» (секция воркера → {@code notificationWorker.eventTypeJsonPath} в файле профилей,
 * свойство {@code app.notification.worker.event-type-json-path}). Не связан с полем «Тип события»
 * в настройках источника параметров.
 */
public final class NotificationWorkerEventTypePathResolver {

    private static final String FALLBACK_PATH = "eventType";

    private final NotificationWorkerBootProperties props;

    public NotificationWorkerEventTypePathResolver(NotificationWorkerBootProperties props) {
        this.props = props;
    }

    public String resolvePath() {
        String p = props.getEventTypeJsonPath();
        if (p != null && !p.isBlank()) {
            return p.trim();
        }
        return FALLBACK_PATH;
    }
}
