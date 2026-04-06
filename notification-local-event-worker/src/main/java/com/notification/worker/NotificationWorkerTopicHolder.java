package com.notification.worker;

import com.notificationbuilder.backend.kafka.AdminkaKafkaProfilesService;

/** Топики подписки consumer по активному профилю Kafka (поле {@code topics} или {@code topic}). */
public final class NotificationWorkerTopicHolder {

    private final AdminkaKafkaProfilesService profiles;

    public NotificationWorkerTopicHolder(AdminkaKafkaProfilesService profiles) {
        this.profiles = profiles;
    }

    /** Для {@link org.springframework.kafka.annotation.KafkaListener#topics()}. */
    public String[] getTopics() {
        return profiles.getActiveProfileCopy().resolveConsumerSubscriptionTopics();
    }
}
