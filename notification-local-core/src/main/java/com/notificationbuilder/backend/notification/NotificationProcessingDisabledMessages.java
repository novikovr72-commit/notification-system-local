package com.notificationbuilder.backend.notification;

/** Текст {@code sp_incoming_event_log.error_text}, когда пайплайн уведомлений выключен переключателем NB. */
public final class NotificationProcessingDisabledMessages {

    public static final String JOURNAL_ERROR_PROCESSING_OFF =
        "Обработка событий отключена в настройках подключения Kafka (notificationWorker.enabled=false). "
            + "Запись журнала создана без формирования уведомлений.";

    private NotificationProcessingDisabledMessages() {}
}
